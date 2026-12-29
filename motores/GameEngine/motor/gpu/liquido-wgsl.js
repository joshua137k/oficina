// As contas da água feita de gotas, em WGSL. A mesma conta, em JavaScript, está em liquido-processador.js.
//
// O método chama-se MLS-MPM. Em cada passo:
//   1. «massa»: cada gota entrega a sua massa e o seu movimento às 27 casas da grelha à volta dela;
//   2. «forcas»: onde há gotas a mais, a pressão empurra-as para fora;
//   3. «grelha»: cada casa soma a gravidade e não deixa entrar água nas paredes;
//   4. «andar»: cada gota vai buscar a velocidade às casas e anda.
//
// As medidas são em casas da grelha, e as velocidades em casas por passo.

/** Gotas que há numa casa com a água em repouso. */
export const GOTAS_POR_CASA = 4;
/** A que velocidade a pressão se propaga, em casas por passo. Mais do que isto rebenta a conta. */
export const VELOCIDADE_DO_SOM = 0.35;
/** Quanto mais alto, menos a água se deixa apertar no fundo. */
export const DUREZA = 7;
/** Uma gota nunca anda mais do que isto num passo. */
export const VELOCIDADE_MAXIMA = 0.9;
/** A que distância da parede fica o centro de uma gota, em casas. */
export const FOLGA = 0.2;
/** Mesmo em cima da borda, uma gota já entregava massa a uma casa que não existe. */
export const BORDA = 0.001;
/** As somas entre gotas fazem-se com inteiros: este é o tamanho de uma unidade. */
const INTEIROS = "4194304.0";

const COMUM = `
fn casaDe(q: vec3i) -> u32 {
  return (u32(q.x) * v.casas.y + u32(q.y)) * v.casas.z + u32(q.z);
}
fn pesosEm(p: vec3f) -> array<vec3f, 3> {
  let d = p - floor(p) - 0.5;
  return array<vec3f, 3>(0.5 * (0.5 - d) * (0.5 - d), 0.75 - d * d, 0.5 * (0.5 + d) * (0.5 + d));
}
`;

// Para cada uma das 27 casas à volta da gota: k é a casa, peso é quanto lhe toca, ate é o vetor da gota ao centro dela.
const PARA_CADA_CASA = `
  let base = vec3i(floor(p.xyz)) - 1;
  var pesos = pesosEm(p.xyz);
  for (var a = 0; a < 3; a++) { for (var b = 0; b < 3; b++) { for (var c = 0; c < 3; c++) {
    let q = base + vec3i(a, b, c);
    let k = casaDe(q);
    let peso = pesos[a].x * pesos[b].y * pesos[c].z;
    let ate = vec3f(q) + 0.5 - p.xyz;
`;
const FIM_DAS_CASAS = "  } } }\n";

// Uma forma são 4 vec4: centro e tipo (0 sólida, 1 jato); rotação; metade do tamanho e raio dos cantos; velocidade.
const FORMAS = `
fn rodar(r: vec4f, u: vec3f) -> vec3f { return u + 2.0 * cross(r.xyz, cross(r.xyz, u) + r.w * u); }
// a direção para fora da forma (xyz) e a que distância está (w, menos de 0 lá dentro)
fn distanciaA(f: u32, p: vec3f) -> vec4f {
  let r = formas[f * 4u + 1u];
  let meio = formas[f * 4u + 2u];
  let d = rodar(vec4f(-r.xyz, r.w), p - formas[f * 4u].xyz);
  let fora = abs(d) - meio.xyz;
  let lado = select(vec3f(-1.0), vec3f(1.0), d >= vec3f(0.0));
  let longe = length(max(fora, vec3f(0.0)));
  if (longe > 1e-4) { return vec4f(rodar(r, lado * max(fora, vec3f(0.0)) / longe), longe - meio.w); }
  let m = max(fora.x, max(fora.y, fora.z));
  let eixo = select(select(vec3f(0.0, 0.0, 1.0), vec3f(0.0, 1.0, 0.0), fora.y >= m), vec3f(1.0, 0.0, 0.0), fora.x >= m);
  return vec4f(rodar(r, lado * eixo), m - meio.w);
}
`;

export const LIMPAR = `
fn cada(i: u32) {
  for (var c = 0u; c < 4u; c++) { atomicStore(&soma[i * 4u + c], 0); }
}`;

export const MASSA = `${COMUM}
fn cada(i: u32) {
  let p = pos[i];
  if (p.w <= 0.0) { return; }
  let giros = mat3x3f(giro[i * 3u].xyz, giro[i * 3u + 1u].xyz, giro[i * 3u + 2u].xyz);
  let anda = vel[i].xyz;
  ${PARA_CADA_CASA}
    let leva = peso * (anda + giros * ate) * ${INTEIROS};
    atomicAdd(&soma[k * 4u], i32(leva.x));
    atomicAdd(&soma[k * 4u + 1u], i32(leva.y));
    atomicAdd(&soma[k * 4u + 2u], i32(leva.z));
    atomicAdd(&soma[k * 4u + 3u], i32(peso * ${INTEIROS}));
  ${FIM_DAS_CASAS}
}`;

// Dentro da parede conta-se como se houvesse água: senão as gotas amontoavam-se contra ela.
export const FORCAS = `${COMUM}
fn cada(i: u32) {
  let p = pos[i];
  if (p.w <= 0.0) { return; }
  var densidade = 0.0;
  {
    ${PARA_CADA_CASA}
      let ha = f32(atomicLoad(&soma[k * 4u + 3u])) / ${INTEIROS};
      densidade += peso * select(ha, max(ha, ${GOTAS_POR_CASA}.0), solido[k].w < 0.0);
    ${FIM_DAS_CASAS}
  }
  let aperto = densidade / ${GOTAS_POR_CASA}.0;
  let forca = ${GOTAS_POR_CASA * VELOCIDADE_DO_SOM ** 2} / ${DUREZA}.0;
  let pressao = max(0.0, forca * (pow(aperto, ${DUREZA}.0) - 1.0));
  let giros = mat3x3f(giro[i * 3u].xyz, giro[i * 3u + 1u].xyz, giro[i * 3u + 2u].xyz);
  let arrasto = v.viscosidade * (giros + transpose(giros));
  let volume = 4.0 / max(densidade, 1.0);
  vel[i].w = aperto;
  {
    ${PARA_CADA_CASA}
      let leva = peso * volume * (pressao * ate - arrasto * ate) * ${INTEIROS};
      atomicAdd(&soma[k * 4u], i32(leva.x));
      atomicAdd(&soma[k * 4u + 1u], i32(leva.y));
      atomicAdd(&soma[k * 4u + 2u], i32(leva.z));
    ${FIM_DAS_CASAS}
  }
}`;

export const GRELHA = `${FORMAS}
fn cada(i: u32) {
  let massa = f32(atomicLoad(&soma[i * 4u + 3u])) / ${INTEIROS};
  if (massa <= 1e-6) { rede[i] = vec4f(0.0); return; }
  let leva = vec3f(vec3i(atomicLoad(&soma[i * 4u]), atomicLoad(&soma[i * 4u + 1u]), atomicLoad(&soma[i * 4u + 2u])));
  var anda = (leva / ${INTEIROS} / massa + v.gravidade) * v.trava;
  let sitio = vec3f(vec3u(i / (v.casas.y * v.casas.z), (i / v.casas.z) % v.casas.y, i % v.casas.z)) + 0.5;
  for (var f = 0u; f < v.quantasFormas; f++) {
    let d = distanciaA(f, sitio);
    let vai = formas[f * 4u + 3u].xyz;
    if (formas[f * 4u].w > 0.5) {
      anda = mix(anda, vai, clamp(-d.w * 0.5, 0.0, 1.0));
    } else if (d.w < 0.0) {
      anda -= min(0.0, dot(anda - vai, d.xyz)) * d.xyz;
    }
  }
  let parede = solido[i];
  if (parede.w < 0.0) {
    let para = normalize(parede.xyz);
    let entra = dot(anda, para);
    let fina = dot(parede.xyz, parede.xyz) < 0.6;
    anda -= select(min(0.0, entra), entra, fina) * para;
  }
  let rapidez = length(anda);
  if (rapidez > ${VELOCIDADE_MAXIMA}) { anda *= ${VELOCIDADE_MAXIMA} / rapidez; }
  rede[i] = vec4f(anda, massa);
}`;

export const ANDAR = `${COMUM}${FORMAS}
// a parede mais perto de um ponto qualquer: a média das 8 casas à volta
fn paredeEm(p: vec3f) -> vec4f {
  let q = p - 0.5;
  let base = vec3i(floor(q));
  let f = q - floor(q);
  var r = vec4f(0.0);
  for (var a = 0; a < 2; a++) { for (var b = 0; b < 2; b++) { for (var c = 0; c < 2; c++) {
    let canto = vec3f(vec3i(a, b, c));
    let m = mix(1.0 - f, f, canto);
    r += m.x * m.y * m.z * solido[casaDe(clamp(base + vec3i(a, b, c), vec3i(0), vec3i(v.casas.xyz) - 1))];
  } } }
  let l = length(r.xyz);
  return vec4f(select(vec3f(0.0, 1.0, 0.0), r.xyz / l, l > 1e-4), r.w);
}
fn cada(i: u32) {
  let p = pos[i];
  if (p.w <= 0.0) { return; }
  var anda = vec3f(0.0);
  var giros = mat3x3f();
  ${PARA_CADA_CASA}
    let u = rede[k].xyz * peso;
    anda += u;
    giros += mat3x3f(u * ate.x, u * ate.y, u * ate.z) * 4.0;
  ${FIM_DAS_CASAS}
  var onde = p.xyz + anda;
  let parede = paredeEm(onde);
  if (parede.w < ${FOLGA}) {
    onde += parede.xyz * (${FOLGA} - parede.w);
    anda -= min(0.0, dot(anda, parede.xyz)) * parede.xyz;
  }
  for (var f = 0u; f < v.quantasFormas; f++) {
    if (formas[f * 4u].w > 0.5) { continue; }
    let d = distanciaA(f, onde);
    if (d.w < ${FOLGA}) {
      onde += d.xyz * (${FOLGA} - d.w);
      anda -= min(0.0, dot(anda - formas[f * 4u + 3u].xyz, d.xyz)) * d.xyz;
    }
  }
  let fim = vec3f(v.casas.xyz) - ${1 + BORDA};
  let saiu = any(onde < vec3f(1.0)) || any(onde > fim);
  if (saiu && v.abertas > 0u) { pos[i] = vec4f(0.0); return; }
  // a espuma nasce onde a água se rasga à superfície, e desfaz-se devagar
  let redemoinho = length(vec3f(giros[1].z - giros[2].y, giros[2].x - giros[0].z, giros[0].y - giros[1].x));
  let solta = 1.0 - smoothstep(0.55, 0.95, vel[i].w);
  let nova = smoothstep(v.espumaDe, v.espumaDe * 3.0, redemoinho + length(anda) * 0.35) * solta;
  let espuma = max(nova, clamp(p.w - 1.0, 0.0, 1.0) * v.espumaFica);
  pos[i] = vec4f(clamp(onde, vec3f(1.0), fim), 1.0 + espuma);
  vel[i] = vec4f(anda, vel[i].w);
  giro[i * 3u] = vec4f(giros[0], 0.0);
  giro[i * 3u + 1u] = vec4f(giros[1], 0.0);
  giro[i * 3u + 2u] = vec4f(giros[2], 0.0);
}`;
