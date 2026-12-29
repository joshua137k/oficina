// Path tracer do Light Render. NEE + MIS nas duas direções, GGX (VNDF), vidro, névoa, texturas.
// Modo físico: dispersão por comprimento de onda, películas finas e Fresnel exato.

struct Cena {
  cam_o: vec4f,   // origem, raio da lente
  cam_ll: vec4f,  // canto inferior esquerdo do plano de foco
  cam_h: vec4f,
  cam_v: vec4f,
  cam_r: vec4f,
  cam_u: vec4f,
  dims: vec4u,    // largura, altura, amostra inicial, amostras neste envio
  cont: vec4u,    // nº de triângulos, nº de luzes, nº de triângulos emissivos, ressaltos
  ceu: vec4f,     // rgb, modo (0 imagem, 1 sondas)
  chao: vec4f,    // rgb, potência total emissiva
  fundo: vec4f,   // rgb, há fundo próprio
  nevoa: vec4f,   // rgb, densidade
  sonda_o: vec4f, // origem da grelha, limite de luminância
  sonda_p: vec4f, // passo
  sonda_n: vec4u,
  faixa: vec4u,   // linha inicial, linha final, modo físico
};

@group(0) @binding(0) var<uniform> c: Cena;
@group(0) @binding(1) var<storage, read> tris: array<vec4f>;   // 7 por triângulo
@group(0) @binding(2) var<storage, read> nos: array<vec4f>;    // 2 por nó
@group(0) @binding(3) var<storage, read> mats: array<vec4f>;   // 4 por material
@group(0) @binding(4) var<storage, read> tex: array<u32>;      // cabeçalhos (4 por textura) + texéis
@group(0) @binding(5) var<storage, read> emis: array<vec4f>;   // triângulo, probabilidade acumulada, área
@group(0) @binding(6) var<storage, read> luzes: array<vec4f>;  // 4 por luz
@group(0) @binding(7) var<storage, read_write> accum: array<vec4f>;
@group(0) @binding(8) var<storage, read_write> aux: array<vec4f>; // 2 por píxel: albedo+distância, normal+costas

const PI = 3.14159265359;
const LONGE = 1e20;

var<private> semente: u32;
fn acaso() -> f32 {
  semente = semente * 747796405u + 2891336453u;
  let w = ((semente >> ((semente >> 28u) + 4u)) ^ semente) * 277803737u;
  return f32((w >> 22u) ^ w) * (1.0 / 4294967296.0);
}
fn lum(v: vec3f) -> f32 { return dot(v, vec3f(0.2126, 0.7152, 0.0722)); }
fn base_de(n: vec3f) -> mat3x3f {
  let s = select(-1.0, 1.0, n.z >= 0.0);
  let a = -1.0 / (s + n.z);
  let b = n.x * n.y * a;
  return mat3x3f(vec3f(1.0 + s * n.x * n.x * a, s * b, -s * n.x), vec3f(b, s + n.y * n.y * a, -n.y), n);
}
fn esfera_acaso() -> vec3f {
  let z = 1.0 - 2.0 * acaso();
  let r = sqrt(max(0.0, 1.0 - z * z));
  let f = 2.0 * PI * acaso();
  return vec3f(r * cos(f), r * sin(f), z);
}

struct Toque { t: f32, u: f32, v: f32, tri: i32 };

fn texel(k: i32, x: i32, y: i32) -> vec4f {
  let h = u32(k) * 4u;
  let w = i32(tex[h + 1u]);
  let a = i32(tex[h + 2u]);
  let px = ((x % w) + w) % w;
  let py = ((y % a) + a) % a;
  return unpack4x8unorm(tex[tex[h] + u32(py * w + px)]);
}
fn amostrar_textura(k: i32, uv: vec2f) -> vec4f {
  let h = u32(k) * 4u;
  let p = uv * vec2f(f32(tex[h + 1u]), f32(tex[h + 2u])) - 0.5;
  let i = vec2i(floor(p));
  let f = p - floor(p);
  let t = mix(mix(texel(k, i.x, i.y), texel(k, i.x + 1, i.y), f.x), mix(texel(k, i.x, i.y + 1), texel(k, i.x + 1, i.y + 1), f.x), f.y);
  return vec4f(pow(t.rgb, vec3f(2.2)), t.a);
}
fn uv_de(tri: i32, u: f32, v: f32) -> vec2f {
  let b = u32(tri) * 7u;
  let uv0 = vec2f(tris[b + 1u].w, tris[b + 2u].w);
  let uv1 = vec2f(tris[b + 3u].w, tris[b + 4u].w);
  let uv2 = vec2f(tris[b + 5u].w, tris[b + 6u].x);
  return uv0 * (1.0 - u - v) + uv1 * u + uv2 * v;
}

fn caixa(i: u32, o: vec3f, inv: vec3f, tmax: f32) -> f32 {
  let a = (nos[i * 2u].xyz - o) * inv;
  let b = (nos[i * 2u + 1u].xyz - o) * inv;
  let mn = min(a, b);
  let mx = max(a, b);
  let t0 = max(max(mn.x, mn.y), max(mn.z, 0.0));
  let t1 = min(min(mx.x, mx.y), min(mx.z, tmax));
  return select(LONGE, t0, t0 <= t1);
}

fn tracar(o: vec3f, d: vec3f, tmax: f32) -> Toque {
  var r = Toque(tmax, 0.0, 0.0, -1);
  if (c.cont.x == 0u) { return r; }
  let inv = 1.0 / d;
  var pilha: array<u32, 64>;
  var sp = 0;
  var no = 0u;
  if (caixa(0u, o, inv, r.t) >= LONGE) { return r; }
  loop {
    let quantos = bitcast<u32>(nos[no * 2u + 1u].w);
    let a = bitcast<u32>(nos[no * 2u].w);
    if (quantos > 0u) {
      for (var i = a; i < a + quantos; i++) {
        let b = i * 7u;
        let e1 = tris[b + 1u].xyz;
        let e2 = tris[b + 2u].xyz;
        let p = cross(d, e2);
        let det = dot(e1, p);
        if (abs(det) < 1e-12) { continue; }
        let id = 1.0 / det;
        let s = o - tris[b].xyz;
        let u = dot(s, p) * id;
        if (u < 0.0 || u > 1.0) { continue; }
        let q = cross(s, e1);
        let v = dot(d, q) * id;
        if (v < 0.0 || u + v > 1.0) { continue; }
        let t = dot(e2, q) * id;
        if (t <= 1e-4 || t >= r.t) { continue; }
        // recorte por transparência da textura (folhas, grades)
        let m = u32(tris[b].w) * 4u;
        if (mats[m + 2u].w > 0.0 && mats[m + 2u].z >= 0.0) {
          if (amostrar_textura(i32(mats[m + 2u].z), uv_de(i32(i), u, v)).a < mats[m + 2u].w) { continue; }
        }
        r = Toque(t, u, v, i32(i));
      }
    } else {
      var e = no + 1u;
      var f = a;
      var te = caixa(e, o, inv, r.t);
      var tf = caixa(f, o, inv, r.t);
      if (tf < te) { let x = e; e = f; f = x; let y = te; te = tf; tf = y; }
      if (te < LONGE) {
        if (tf < LONGE && sp < 64) { pilha[sp] = f; sp++; }
        no = e;
        continue;
      }
    }
    if (sp == 0) { break; }
    sp--;
    no = pilha[sp];
  }
  return r;
}

// quanto da luz passa entre dois pontos (o vidro tinge em vez de tapar)
fn visivel(o: vec3f, d: vec3f, dist: f32, malha: bool) -> vec3f {
  var passa = vec3f(1.0);
  var p = o;
  var resta = dist;
  for (var k = 0; k < 6; k++) {
    let h = tracar(p, d, resta);
    if (h.tri < 0) { return passa; }
    let m = u32(tris[u32(h.tri) * 7u].w) * 4u;
    let vidro = mats[m + 2u].x;
    // lâmpadas e outras superfícies que brilham não fazem sombra (a luz do jogo costuma estar lá dentro)
    if (lum(mats[m + 1u].rgb) <= 0.0) {
      // no modo físico a luz que atravessa vidro chega pelo caminho refratado, e só por ele
      if (vidro < 0.5 || (malha && c.faixa.z == 1u)) { return vec3f(0.0); }
      passa *= mix(vec3f(1.0), mats[m].rgb, 0.5) * vidro;
    }
    p += d * (h.t + 1e-4);
    resta -= h.t + 1e-4;
  }
  return vec3f(0.0);
}

struct Mat { base: vec3f, rugo: f32, metal: f32 };

fn d_ggx(nh: f32, a: f32) -> f32 {
  let k = nh * nh * (a * a - 1.0) + 1.0;
  return a * a / (PI * k * k + 1e-20);
}
fn g1(nv: f32, a: f32) -> f32 { return 2.0 * nv / (nv + sqrt(a * a + (1.0 - a * a) * nv * nv)); }
fn f0_de(m: Mat) -> vec3f { return mix(vec3f(0.04), m.base, m.metal); }
fn prob_espec(m: Mat, nv: f32) -> f32 {
  let f0 = f0_de(m);
  let f = lum(f0 + (1.0 - f0) * pow(1.0 - nv, 5.0));
  let dif = lum(m.base) * (1.0 - m.metal);
  return clamp(f / (f + dif + 1e-4), 0.1, 0.95);
}
// devolve f*cos em rgb e a densidade de probabilidade em w
fn avaliar(m: Mat, n: vec3f, v: vec3f, l: vec3f) -> vec4f {
  let nl = dot(n, l);
  let nv = max(dot(n, v), 1e-4);
  if (nl <= 0.0) { return vec4f(0.0); }
  let h = normalize(v + l);
  let nh = max(dot(n, h), 0.0);
  let vh = max(dot(v, h), 0.0);
  let a = max(m.rugo * m.rugo, 0.002);
  let f0 = f0_de(m);
  let F = f0 + (1.0 - f0) * pow(1.0 - vh, 5.0);
  let D = d_ggx(nh, a);
  let vis = 0.5 / (nl * sqrt(nv * nv * (1.0 - a * a) + a * a) + nv * sqrt(nl * nl * (1.0 - a * a) + a * a) + 1e-10);
  let dif = (1.0 - F) * (1.0 - m.metal) * m.base / PI;
  let ps = prob_espec(m, nv);
  let pdf = ps * D * g1(nv, a) / (4.0 * nv) + (1.0 - ps) * nl / PI;
  return vec4f((dif + D * vis * F) * nl, pdf);
}
fn amostrar(m: Mat, n: vec3f, v: vec3f) -> vec3f {
  let t = base_de(n);
  let nv = max(dot(n, v), 1e-4);
  if (acaso() < prob_espec(m, nv)) {
    // normais visíveis (Heitz 2018)
    let a = max(m.rugo * m.rugo, 0.002);
    let ve = vec3f(dot(v, t[0]), dot(v, t[1]), nv);
    let vh = normalize(vec3f(a * ve.x, a * ve.y, ve.z));
    let q = vh.x * vh.x + vh.y * vh.y;
    var t1 = vec3f(1.0, 0.0, 0.0);
    if (q > 0.0) { t1 = vec3f(-vh.y, vh.x, 0.0) / sqrt(q); }
    let t2 = cross(vh, t1);
    let r = sqrt(acaso());
    let f = 2.0 * PI * acaso();
    let p1 = r * cos(f);
    let s = 0.5 * (1.0 + vh.z);
    let p2 = (1.0 - s) * sqrt(max(0.0, 1.0 - p1 * p1)) + s * r * sin(f);
    let nh = p1 * t1 + p2 * t2 + sqrt(max(0.0, 1.0 - p1 * p1 - p2 * p2)) * vh;
    let h = t * normalize(vec3f(a * nh.x, a * nh.y, max(0.0, nh.z)));
    return reflect(-v, h);
  }
  let r = sqrt(acaso());
  let f = 2.0 * PI * acaso();
  return t * vec3f(r * cos(f), r * sin(f), sqrt(max(0.0, 1.0 - r * r)));
}

fn mis(a: f32, b: f32) -> f32 { return a * a / (a * a + b * b + 1e-20); }

// Luz direta num ponto. mat_ou_nevoa: false = meio (névoa), função de fase uniforme.
fn direta(p: vec3f, n: vec3f, v: vec3f, m: Mat, superficie: bool) -> vec3f {
  var soma = vec3f(0.0);
  // luzes do jogo (ponto, foco, sol): mesma conta que o motor, mas com sombras verdadeiras
  for (var i = 0u; i < c.cont.y; i++) {
    let a = luzes[i * 4u];
    let cor = luzes[i * 4u + 1u];
    let dr = luzes[i * 4u + 2u];
    let ex = luzes[i * 4u + 3u];
    var l: vec3f;
    var dist = LONGE;
    var k = 1.0;
    if (cor.w > 1.5) {
      l = normalize(dr.xyz + esfera_acaso() * ex.x);
    } else {
      let d = a.xyz + esfera_acaso() * ex.x - p;
      dist = length(d);
      let q = clamp(1.0 - dist / a.w, 0.0, 1.0);
      if (q <= 0.0) { continue; }
      l = d / max(dist, 1e-4);
      k = q * q;
      if (cor.w > 0.5) { k *= smoothstep(dr.w, ex.y, dot(-l, dr.xyz)); }
    }
    if (k <= 0.0) { continue; }
    var f = vec3f(0.25);
    if (superficie) { f = avaliar(m, n, v, l).rgb * PI; }
    if (lum(f) <= 0.0) { continue; }
    soma += f * cor.rgb * k * visivel(p, l, dist, false);
  }
  // malhas emissivas
  if (c.cont.z > 0u) {
    let x = acaso();
    var lo = 0u;
    var hi = c.cont.z - 1u;
    while (lo < hi) {
      let meio = (lo + hi) / 2u;
      if (emis[meio].y < x) { lo = meio + 1u; } else { hi = meio; }
    }
    let ti = bitcast<u32>(emis[lo].x) * 7u;
    var u = acaso();
    var w = acaso();
    if (u + w > 1.0) { u = 1.0 - u; w = 1.0 - w; }
    let ponto = tris[ti].xyz + tris[ti + 1u].xyz * u + tris[ti + 2u].xyz * w;
    let ng = normalize(cross(tris[ti + 1u].xyz, tris[ti + 2u].xyz));
    let d = ponto - p;
    let dist = length(d);
    let l = d / max(dist, 1e-6);
    let cl = abs(dot(ng, l));
    if (cl > 1e-4 && dist > 1e-3) {
      let le = mats[u32(tris[ti].w) * 4u + 1u].rgb;
      let pdf = lum(le) / c.chao.w * dist * dist / cl;
      var f = vec3f(1.0 / (4.0 * PI));
      var pb = 1.0 / (4.0 * PI);
      if (superficie) { let e = avaliar(m, n, v, l); f = e.rgb; pb = e.w; }
      if (lum(f) > 0.0 && pdf > 0.0) { soma += f * le * mis(pdf, pb) / pdf * visivel(p, l, dist - 2e-3, true); }
    }
  }
  return soma;
}

fn ambiente(d: vec3f) -> vec3f { return mix(c.chao.rgb, c.ceu.rgb, d.y * 0.5 + 0.5); }

// ---------- ótica de comprimento de onda (as mesmas contas de nucleo/src/otica.rs) ----------
fn sino(l: f32, m: f32, a: f32, b: f32) -> f32 { let t = (l - m) / select(b, a, l < m); return exp(-0.5 * t * t); }
// peso RGB de um comprimento de onda sorteado por igual entre 390 e 720 nm; a média é branco
fn peso_onda(l: f32) -> vec3f {
  let x = 1.056 * sino(l, 599.8, 37.9, 31.0) + 0.362 * sino(l, 442.0, 16.0, 26.7) - 0.065 * sino(l, 501.1, 20.4, 26.2);
  let y = 0.821 * sino(l, 568.8, 46.9, 40.5) + 0.286 * sino(l, 530.9, 16.3, 31.1);
  let z = 1.217 * sino(l, 437.0, 11.8, 36.0) + 0.681 * sino(l, 459.0, 26.0, 13.8);
  return vec3f(3.2404542 * x - 1.5371385 * y - 0.4985314 * z, -0.9692660 * x + 1.8760108 * y + 0.0415560 * z,
               0.0556434 * x - 0.2040259 * y + 1.0572252 * z) * vec3f(2.570038, 3.250515, 3.404366);
}
fn airy(a: f32, b: f32, fase: f32) -> f32 {
  let k = 2.0 * a * b * fase;
  return (a * a + b * b + k) / (1.0 + a * a * b * b + k);
}
// refletância exata entre n0 e n2, com uma película de índice n1 e espessura e (nm) pelo meio (e = 0: nenhuma)
fn refletancia(l: f32, c0: f32, n0: f32, n1: f32, n2: f32, e: f32) -> f32 {
  let s2 = (1.0 - c0 * c0) * n0 * n0;
  let q2 = 1.0 - s2 / (n2 * n2);
  if (q2 <= 0.0) { return 1.0; }
  let c2 = sqrt(q2);
  if (e <= 0.0) {
    let rs = (n0 * c0 - n2 * c2) / (n0 * c0 + n2 * c2);
    let rp = (n2 * c0 - n0 * c2) / (n2 * c0 + n0 * c2);
    return 0.5 * (rs * rs + rp * rp);
  }
  let c1 = sqrt(max(1.0 - s2 / (n1 * n1), 1e-8));
  let fase = cos(4.0 * PI * n1 * e * c1 / l);
  return 0.5 * (airy((n0 * c0 - n1 * c1) / (n0 * c0 + n1 * c1), (n1 * c1 - n2 * c2) / (n1 * c1 + n2 * c2), fase)
              + airy((n1 * c0 - n0 * c1) / (n1 * c0 + n0 * c1), (n2 * c1 - n1 * c2) / (n2 * c1 + n1 * c2), fase));
}

struct Saida { cor: vec3f, albedo: vec3f, normal: vec3f, dist: f32, costas: f32 };

fn caminho(origem: vec3f, direcao: vec3f) -> Saida {
  var s = Saida(vec3f(0.0), vec3f(1.0), vec3f(0.0), 0.0, 0.0);
  var o = origem;
  var d = direcao;
  var peso = vec3f(1.0);
  var pdf_ant = -1.0; // -1: vem da câmara ou de um ressalto perfeito (sem MIS)
  var guardado = false;
  var onda = 0.0; // comprimento de onda do raio em nm; 0 enquanto levar todas as cores
  let sondas = c.ceu.w > 0.5;
  for (var prof = 0u; prof < c.cont.w; prof++) {
    let h = tracar(o, d, LONGE);
    var junta = vec3f(0.0);
    if (c.nevoa.w > 0.0) {
      let passo = -log(max(1e-7, 1.0 - acaso())) / c.nevoa.w;
      if (passo < min(h.t, 80.0)) {
        o += d * passo;
        peso *= c.nevoa.rgb;
        junta = peso * direta(o, d, -d, Mat(vec3f(0.0), 1.0, 0.0), false);
        s.cor += limitar(junta, prof);
        d = esfera_acaso();
        pdf_ant = 1.0 / (4.0 * PI);
        continue;
      }
    }
    if (h.tri < 0) {
      var ceu = ambiente(d);
      if (prof == 0u && c.fundo.w > 0.5 && !sondas) { ceu = c.fundo.rgb; }
      s.cor += limitar(peso * ceu, prof);
      break;
    }
    let b = u32(h.tri) * 7u;
    let mi = u32(tris[b].w) * 4u;
    var m = Mat(mats[mi].rgb * tris[b + 6u].yzw, mats[mi].w, mats[mi + 1u].w);
    if (mats[mi + 2u].z >= 0.0) { m.base *= amostrar_textura(i32(mats[mi + 2u].z), uv_de(h.tri, h.u, h.v)).rgb; }
    var ng = normalize(cross(tris[b + 1u].xyz, tris[b + 2u].xyz));
    var n = normalize(tris[b + 3u].xyz * (1.0 - h.u - h.v) + tris[b + 4u].xyz * h.u + tris[b + 5u].xyz * h.v);
    if (dot(ng, n) < 0.0) { ng = -ng; }
    let dentro = dot(d, ng) > 0.0;
    if (dentro) { n = -n; ng = -ng; }
    if (dot(n, -d) <= 0.0) { n = ng; }
    let p = o + d * h.t;
    if (prof == 0u) { s.dist = h.t; s.costas = select(0.0, 1.0, dentro); }

    let le = mats[mi + 1u].rgb;
    if (max(le.x, max(le.y, le.z)) > 0.0) {
      var w = 1.0;
      if (pdf_ant >= 0.0 && c.cont.z > 0u) {
        let pl = lum(le) / c.chao.w * h.t * h.t / max(abs(dot(ng, d)), 1e-4);
        w = mis(pdf_ant, pl);
      }
      s.cor += limitar(peso * le * w, prof);
    }

    if (acaso() < mats[mi + 2u].x) {
      // vidro e água
      var ior = mats[mi + 2u].y;
      let oti = mats[mi + 3u]; // dispersão (µm²), índice da película, espessura em cima e em baixo (nm)
      if (onda == 0.0 && (oti.x > 0.0 || oti.y > 0.0)) {
        onda = 390.0 + 330.0 * acaso();
        peso *= peso_onda(onda);
      }
      if (oti.x > 0.0) { ior += oti.x * (1e6 / (onda * onda) - 2.8962); }
      let eta = select(1.0 / ior, ior, dentro);
      let ci = min(dot(-d, n), 1.0);
      var fr: f32;
      if (c.faixa.z == 1u || oti.y > 0.0) {
        // a película escorre: mais fina em cima, mais grossa em baixo
        let fora = select(n.y, -n.y, dentro);
        let e = select(0.0, mix(oti.w, oti.z, fora * 0.5 + 0.5), oti.y > 0.0);
        fr = refletancia(max(onda, 1.0), ci, select(1.0, ior, dentro), oti.y, select(ior, 1.0, dentro), e);
      } else {
        let r0 = pow((1.0 - ior) / (1.0 + ior), 2.0);
        fr = r0 + (1.0 - r0) * pow(1.0 - ci, 5.0);
      }
      let t = refract(d, n, eta);
      if (dot(t, t) < 0.5 || acaso() < fr) {
        d = reflect(d, n);
        o = p + ng * 1e-4;
      } else {
        d = normalize(t);
        o = p - ng * 1e-4;
        peso *= m.base;
      }
      pdf_ant = -1.0;
      continue;
    }

    if (!guardado) { guardado = true; s.albedo = m.base; s.normal = n; }
    let v = -d;
    let alto = p + ng * 1e-4;
    s.cor += limitar(peso * direta(alto, n, v, m, true), prof);
    let l = amostrar(m, n, v);
    if (dot(ng, l) <= 0.0) { break; }
    let e = avaliar(m, n, v, l);
    if (e.w <= 1e-8) { break; }
    peso *= e.rgb / e.w;
    pdf_ant = e.w;
    o = alto;
    d = normalize(l);
    if (prof > 2u) {
      let q = clamp(max(peso.x, max(peso.y, peso.z)), 0.05, 1.0);
      if (acaso() > q) { break; }
      peso /= q;
    }
  }
  return s;
}

// trava os píxeis isolados muito brilhantes, só na luz indireta
fn limitar(v: vec3f, prof: u32) -> vec3f {
  let l = lum(v);
  if (prof > 0u && l > c.sonda_o.w) { return v * (c.sonda_o.w / l); }
  return v;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let x = id.x;
  let y = id.y + c.faixa.x;
  if (x >= c.dims.x || y >= c.faixa.y) { return; }
  let i = y * c.dims.x + x;
  var soma = vec4f(0.0);
  var albedo = vec4f(0.0);
  var normal = vec4f(0.0);
  for (var k = 0u; k < c.dims.w; k++) {
    let a = c.dims.z + k;
    semente = (i * 1973u + a * 9277u * 7919u) ^ 0x5bd1e995u;
    acaso(); acaso();
    var o: vec3f;
    var d: vec3f;
    if (c.ceu.w > 0.5) {
      // sonda i/6, face i%6: cosseno à volta do eixo
      let sonda = i / 6u;
      let face = i % 6u;
      let g = vec3u(sonda % c.sonda_n.x, (sonda / c.sonda_n.x) % c.sonda_n.y, sonda / (c.sonda_n.x * c.sonda_n.y));
      o = c.sonda_o.xyz + vec3f(g) * c.sonda_p.xyz;
      var eixo = vec3f(0.0);
      eixo[face / 2u] = select(1.0, -1.0, (face & 1u) == 1u);
      let r = sqrt(acaso());
      let f = 2.0 * PI * acaso();
      d = base_de(eixo) * vec3f(r * cos(f), r * sin(f), sqrt(max(0.0, 1.0 - r * r)));
    } else {
      let u = (f32(x) + acaso()) / f32(c.dims.x);
      let v = 1.0 - (f32(y) + acaso()) / f32(c.dims.y);
      let r = sqrt(acaso()) * c.cam_o.w;
      let f = 2.0 * PI * acaso();
      o = c.cam_o.xyz + (c.cam_r.xyz * cos(f) + c.cam_u.xyz * sin(f)) * r;
      d = normalize(c.cam_ll.xyz + u * c.cam_h.xyz + v * c.cam_v.xyz - o);
    }
    let s = caminho(o, d);
    var cor = s.cor;
    // um só comprimento de onda pode dar componentes negativas; na média desaparecem
    if (!(abs(cor.x) + abs(cor.y) + abs(cor.z) < 1e9)) { cor = vec3f(0.0); }
    soma += vec4f(cor, 1.0);
    albedo += vec4f(s.albedo, s.dist);
    normal += vec4f(s.normal, s.costas);
  }
  if (c.dims.z == 0u) {
    accum[i] = soma;
    aux[i * 2u] = albedo;
    aux[i * 2u + 1u] = normal;
  } else {
    accum[i] += soma;
    aux[i * 2u] += albedo;
    aux[i * 2u + 1u] += normal;
  }
}
