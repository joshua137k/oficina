// A janela 3D do editor. Corre dentro de um iframe com o motor do próprio projeto: o que se vê aqui é o que o jogo mostra.
// Está numa origem própria (v-<id>.localhost): não vê o editor nem a API. O editor pede por mensagens o que está em window.vista
// (ver ponte.js), e a vista avisa-o pelas funções de vista.ao. Sozinha numa página (MCP, testes) funciona na mesma.
const dizer = (m) => {
  if (parent === window) return;
  try {
    parent.postMessage(m, "*");
  } catch {
    parent.postMessage(JSON.parse(JSON.stringify(m)), "*");
  }
};
const { criarJogo, Desenho2D } = await import(new URL("./motor/index.js", document.baseURI));
let C;
try {
  C = await import(new URL("./motor/cena/index.js", document.baseURI));
} catch (e) {
  dizer({ oficina: "falhou", erro: e.message });
  throw e;
}
// tipos de nó próprios do projeto (por exemplo o Habitat, da biblioteca VIDA)
try {
  for (const m of (await (await fetch(new URL("projeto.json", document.baseURI))).json()).modulos ??
    [])
    try {
      await import(new URL(m, document.baseURI).href);
    } catch (e) {
      console.error(`módulo do projeto ${m}: ${e.message}`);
    }
} catch (e) {
  console.error("módulos do projeto: " + e.message);
}
const {
  ArvoreDeCenas,
  TIPOS,
  GRUPOS_DE_TIPOS,
  esquemaDe,
  sinaisDe,
  esquemaDoGuiao,
  Guiao,
  contas,
} = C;
const { idDeDentro, partirId } = await import("./dentro.js");
const { ossosDe, porNoEsqueleto } = await import("./esqueleto.js");
const { provaDeEstados } = await import("./vista-estados.js");
const { EditorDePoses } = await import("./vista-poses.js");
const { interpretarGltf } = await import(new URL("./motor/r3d/gltf.js", document.baseURI));
const { inversa, multiplicar, partes, grausDeQuat, deTransformacao, ponto } = contas;

const jogo = await criarJogo({ modo: "3d", fisica: false, maxDpr: 2 });
const { render, canvas } = jogo;
const cam = render.camara;
const arvore = new ArvoreDeCenas(jogo, { editor: true }).ligarAo(jogo);
document.body.style.background = "#1b1f26";

// ---------- operações com vetores ----------
const soma = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const menos = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const esc = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cruz = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norma = (a) => Math.hypot(...a);
const unit = (a) => {
  const l = norma(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

// ---------- estado ----------
const nos = new Map(); // id -> nó
let raiz = null;
let escolhidos = [];
let ferramenta = "mover";
let local = false;
let encaixe = false;
let passos = { mover: 0.5, rodar: 15, escalar: 0.1 };
let comGrelha = true;
let comMarcas = true;
let comEtiquetas = false;
let todasColisoes = false;
let montagem = 0;
let porCamara = null;
const vista = { ao: {}, jogo, arvore };

// ---------- câmara do editor ----------
const orb = { alvo: [0, 0.5, 0], dist: 14, volta: 35, subida: 28 };
let destino = null;
const direcaoOrb = () => {
  const v = (orb.volta * Math.PI) / 180;
  const s = (orb.subida * Math.PI) / 180;
  return [Math.sin(v) * Math.cos(s), Math.sin(s), Math.cos(v) * Math.cos(s)];
};
// a mesma conta do motor (olharPara): se divergirem, de cima escolhe-se o nó do lado oposto
const base = () => {
  const f = unit(menos(cam.alvo, cam.pos));
  const r = Math.hypot(f[0], f[2]) < 1e-6 ? [1, 0, 0] : unit(cruz(f, [0, 1, 0]));
  return { f, r, u: cruz(r, f) };
};
function porCam() {
  if (porCamara && nos.get(porCamara)?.arvore) {
    const daCena = nos.get(porCamara);
    daCena.aplicar(cam, daCena.matriz);
    daCena.focar(cam);
    return;
  }
  const d = direcaoOrb();
  cam.naoVe = null;
  cam.foco = null;
  cam.fov = 55;
  cam.ortografica = orb.orto ? orb.dist * 1.04 : null;
  cam.perto = Math.max(0.02, Math.min(1, orb.dist * 0.01));
  cam.longe = Math.max(1500, orb.dist * 12);
  cam.alvo = [...orb.alvo];
  const l = orb.orto ? Math.max(orb.dist, 400) : orb.dist;
  cam.pos = soma(orb.alvo, d, l);
}
function raioDoRato(x, y) {
  const { f, r, u } = base();
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const a = w / h;
  const nx = (x / w) * 2 - 1;
  const ny = 1 - (y / h) * 2;
  if (cam.ortografica) {
    const m = cam.ortografica / 2;
    return { o: soma(soma(cam.pos, r, nx * m * a), u, ny * m), d: f };
  }
  const t = Math.tan((cam.fov * Math.PI) / 360);
  return { o: [...cam.pos], d: unit(soma(soma(f, r, nx * t * a), u, ny * t)) };
}
// tamanho no mundo de um píxel do ecrã, à distância de p
const pixelEm = (p) =>
  (cam.ortografica
    ? cam.ortografica
    : 2 * Math.max(0.05, esc(menos(p, cam.pos), base().f)) * Math.tan((cam.fov * Math.PI) / 360)) /
  canvas.clientHeight;

// ---------- que objetos tem um nó, e onde estão ----------
const geoDe = (o) => (o._niveis ? o._niveis[0].lote : o._lote).malha.geo;
function matrizDe(o, m = new Float32Array(16)) {
  contas.compor(m, o.t, o.t, o.e, 0, 4, 0);
  return m;
}
function caixaDaMalha(geo) {
  if (geo._cx) return geo._cx;
  const p = geo.posicao;
  const a = [Infinity, Infinity, Infinity];
  const b = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i++) {
    const k = i % 3;
    if (p[i] < a[k]) a[k] = p[i];
    if (p[i] > b[k]) b[k] = p[i];
  }
  return (geo._cx = [a, b]);
}
function limitesDe(no, soEste = false) {
  const a = [Infinity, Infinity, Infinity];
  const b = [-Infinity, -Infinity, -Infinity];
  const junta = (p) => {
    for (let k = 0; k < 3; k++) {
      if (p[k] < a[k]) a[k] = p[k];
      if (p[k] > b[k]) b[k] = p[k];
    }
  };
  const ver = (n) => {
    if (n.modelo) {
      const l = n.modelo.limitesAtuais();
      if (Number.isFinite(l.min[0])) {
        junta(l.min);
        junta(l.max);
      }
    } else if (n.objetos && !(n instanceof C.Ambiente)) {
      for (const o of n.objetos.length > 400
        ? n.objetos.filter((_, i) => i % 5 === 0)
        : n.objetos) {
        const [p, q] = caixaDaMalha(geoDe(o));
        const m = matrizDe(o);
        for (let i = 0; i < 8; i++)
          junta(ponto(m, [i & 1 ? q[0] : p[0], i & 2 ? q[1] : p[1], i & 4 ? q[2] : p[2]]));
      }
    } else if (n._camadas?.length || n._camada) {
      const camadas = n._camadas ?? [n._camada];
      for (const camM of camadas) {
        const esf = camM?.esferaGeral;
        if (esf && Number.isFinite(esf.centroX)) {
          junta([esf.centroX - esf.raio, esf.centroY - esf.raio, esf.centroZ - esf.raio]);
          junta([esf.centroX + esf.raio, esf.centroY + esf.raio, esf.centroZ + esf.raio]);
        }
      }
    } else if (n.constructor.fisico) for (const c of cantosDaForma(n)) junta(c);
    if (!soEste) n.filhos.forEach(ver);
  };
  ver(no);
  return Number.isFinite(a[0]) ? [a, b] : null;
}
const limitesDeVarios = (l) =>
  l
    .map((n) => limitesDe(n))
    .filter(Boolean)
    .reduce(
      (s, q) =>
        s
          ? [s[0].map((v, k) => Math.min(v, q[0][k])), s[1].map((v, k) => Math.max(v, q[1][k]))]
          : q,
      null,
    );
/** Tudo o que está desenhado, sem a grelha nem o céu: para as cenas em que o nó desenha por conta própria e não se sabe o que é dele. */
function limitesDoDesenho() {
  const a = [Infinity, Infinity, Infinity];
  const b = [-Infinity, -Infinity, -Infinity];
  for (const l of render._ordem ?? [])
    if (!l.material.fundo && l.material !== matGrelha)
      for (const o of l.objetos) {
        const [p, q] = caixaDaMalha(l.malha.geo);
        const m = matrizDe(o);
        for (let i = 0; i < 8; i++)
          ponto(m, [i & 1 ? q[0] : p[0], i & 2 ? q[1] : p[1], i & 4 ? q[2] : p[2]]).forEach(
            (v, k) => {
              if (v < a[k]) a[k] = v;
              if (v > b[k]) b[k] = v;
            },
          );
      }
  return Number.isFinite(a[0]) ? [a, b] : null;
}
function cantosDaForma(n) {
  const m = n.matriz;
  const t = n.tamanho;
  const c = n.centro;
  const s = [];
  const [x, y, z] =
    n.forma === "bola" ? [t[0], t[0], t[0]] : n.forma === "caixa" ? t : [t[0], t[1], t[0]];
  for (let i = 0; i < 8; i++)
    s.push(
      ponto(m, [
        c[0] + (i & 1 ? x : -x) / 2,
        c[1] + (i & 2 ? y : -y) / 2,
        c[2] + (i & 4 ? z : -z) / 2,
      ]),
    );
  return s;
}

// ---------- isolar e esconder só no editor ----------
let isolados = null; // ids, ou null quando se vê tudo
let escondidosEditor = new Set(); // ids escondidos só no editor, sem mudar a cena
const isolado = (n) => {
  for (; n; n = n.pai) if (n._id !== undefined && isolados.includes(n._id)) return true;
  return false;
};
const escondidoNoEditor = (n) => {
  for (; n; n = n.pai) if (n._id !== undefined && escondidosEditor.has(n._id)) return true;
  return false;
};
function aplicarEscondidosEditorUi() {
  if (!raiz) return;
  (function ver(n) {
    if (n.el?.style)
      n.el.style.visibility =
        escondidoNoEditor(n) || (isolados && !isolado(n)) ? "hidden" : "";
    n.filhos.forEach(ver);
  })(raiz);
}
function esconderOsDoEditor() {
  if (!escondidosEditor.size || !raiz) return null;
  const sai = [];
  const vistos = new Set();
  (function ver(n) {
    if (escondidoNoEditor(n)) {
      const objs = new Set();
      objetosDe(n, objs);
      for (const o of objs) {
        if (!vistos.has(o) && o.visivel) {
          vistos.add(o);
          sai.push(o);
        }
      }
    }
    n.filhos.forEach(ver);
  })(raiz);
  for (const o of sai) o.visivel = false;
  return sai.length ? () => { for (const o of sai) o.visivel = true; } : null;
}
const DO_MOTOR = new Set(Object.values(C));
/** Os objetos desenhados que um nó tem guardados: em «objetos», num modelo, ou dentro de um ajudante (partículas, animais). */
function objetosDe(no, saida) {
  const vistos = new Set();
  const ver = (v, fundo) => {
    if (!v || typeof v !== "object" || vistos.has(v)) return;
    vistos.add(v);
    if (v._lote && v.t) return void saida.add(v);
    if (Array.isArray(v._partes)) {
      for (const p of v._partes) saida.add(p.obj);
      return;
    }
    if (
      ArrayBuffer.isView(v) ||
      v instanceof C.NoCena ||
      v instanceof Node ||
      v === render ||
      v.render === render ||
      v === arvore ||
      v === arvore.cenas
    )
      return;
    if (Array.isArray(v) || v instanceof Set || v instanceof Map) {
      for (const x of v.values()) {
        if (x === null || typeof x !== "object") break;
        ver(x, fundo);
      }
      return;
    }
    if (fundo < 3) for (const x of Object.values(v)) ver(x, fundo + 1);
  };
  for (const [k, v] of Object.entries(no))
    if (!["pai", "filhos", "arvore", "guiao", "_pai3", "_sinais"].includes(k)) ver(v, 1);
}
/** Tira da imagem tudo o que não é dos nós isolados e devolve a função que o põe de volta. As luzes ficam: são as da cena. */
function esconderOsOutros() {
  const dele = new Set([grelha]);
  const dosOutros = new Set();
  const sai = [];
  let solto = false; // há um nó do projeto que desenha sem guardar os objetos: mostra-se também o que não é de ninguém
  (function ver(n) {
    if (n.el?.style) n.el.style.visibility = isolado(n) ? "" : "hidden"; // letreiros e botões
    if (isolado(n)) {
      const antes = dele.size;
      objetosDe(n, dele);
      if (
        n instanceof C.No3D &&
        dele.size === antes &&
        !DO_MOTOR.has(n.constructor) &&
        !Array.isArray(n.objetos)
      )
        solto = true;
    }
    n.filhos.forEach(ver);
  })(raiz);
  if (solto)
    (function ver(n) {
      if (!isolado(n)) objetosDe(n, dosOutros);
      n.filhos.forEach(ver);
    })(raiz);
  const vistos = new Set();
  const um = (o) => {
    if (vistos.has(o)) return;
    vistos.add(o);
    if (o.visivel && !dele.has(o) && !(solto && !dosOutros.has(o))) sai.push(o);
  };
  for (const l of render._ordem) for (const o of l.objetos) um(o.dono ?? o);
  for (const o of render._lods) um(o);
  for (const o of sai) o.visivel = false;
  return () => {
    for (const o of sai) o.visivel = true;
  };
}

// ---------- apontar: o raio do rato contra os triângulos ----------
function raioNaMalha(geo, m, { o, d }) {
  const i = inversa(m);
  const lo = ponto(i, o);
  const ld = contas.direcao(i, d);
  const [a, b] = caixaDaMalha(geo);
  let t0 = 0;
  let t1 = Infinity;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(ld[k]) < 1e-12) {
      if (lo[k] < a[k] - 1e-4 || lo[k] > b[k] + 1e-4) return Infinity;
      continue;
    }
    let p = (a[k] - 1e-4 - lo[k]) / ld[k];
    let q = (b[k] + 1e-4 - lo[k]) / ld[k];
    if (p > q) [p, q] = [q, p];
    if (p > t0) t0 = p;
    if (q < t1) t1 = q;
    if (t0 > t1) return Infinity;
  }
  const v = geo.posicao;
  const ix = geo.indices;
  let melhor = Infinity;
  for (let k = 0; k < ix.length; k += 3) {
    const A = ix[k] * 3;
    const B = ix[k + 1] * 3;
    const D = ix[k + 2] * 3;
    const e1x = v[B] - v[A];
    const e1y = v[B + 1] - v[A + 1];
    const e1z = v[B + 2] - v[A + 2];
    const e2x = v[D] - v[A];
    const e2y = v[D + 1] - v[A + 1];
    const e2z = v[D + 2] - v[A + 2];
    const px = ld[1] * e2z - ld[2] * e2y;
    const py = ld[2] * e2x - ld[0] * e2z;
    const pz = ld[0] * e2y - ld[1] * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-14) continue;
    const tx = lo[0] - v[A];
    const ty = lo[1] - v[A + 1];
    const tz = lo[2] - v[A + 2];
    const u = (tx * px + ty * py + tz * pz) / det;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y;
    const qy = tz * e1x - tx * e1z;
    const qz = tx * e1y - ty * e1x;
    const w = (ld[0] * qx + ld[1] * qy + ld[2] * qz) / det;
    if (w < 0 || u + w > 1) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) / det;
    if (t > 0 && t < melhor) melhor = t;
  }
  return melhor;
}
// cenas de interface: uma vista 2D própria
const donoDe = (n) => {
  while (n && n._id === undefined) n = n.pai;
  return n ?? null;
};
function apontar(raio, menosEstes = null) {
  let t = Infinity;
  let quem = null;
  const ver = (n) => {
    if (menosEstes?.has(n)) return;
    if (
      n.objetos &&
      !(n instanceof C.Ambiente) &&
      n.visivelNoMundo !== false &&
      (menosEstes || !isolados || isolado(n))
    )
      for (const o of n.objetos) {
        if (o._ossos) {
          const l = (n._lim ??= n.modelo.limitesAtuais());
          const m = new Float32Array([
            l.max[0] - l.min[0],
            0,
            0,
            0,
            0,
            l.max[1] - l.min[1],
            0,
            0,
            0,
            0,
            l.max[2] - l.min[2],
            0,
            (l.min[0] + l.max[0]) / 2,
            (l.min[1] + l.max[1]) / 2,
            (l.min[2] + l.max[2]) / 2,
            1,
          ]);
          const q = raioNaMalha(CUBO, m, raio);
          if (q < t) {
            t = q;
            quem = n;
          }
          continue;
        }
        const q = raioNaMalha(geoDe(o), matrizDe(o), raio);
        if (q < t) {
          t = q;
          quem = n;
        }
      }
    n._lim = null;
    n.filhos.forEach(ver);
  };
  if (raiz) ver(raiz);
  return quem ? { no: donoDe(quem), t, ponto: soma(raio.o, raio.d, t) } : null;
}
const CUBO = render.malha.caixa(1, 1, 1);

const v2 = (await import("./vista2d.js")).criarVista2D({
  C,
  arvore,
  nos,
  vista,
  cores: { sel: "#ff9d3c", ativo: "#ffd84a", livre: "#e8ecf2", fisica: "#5ed0ff" },
  donoDe,
  encaixe: () => encaixe,
});
const v2j = (await import("./vista-jogo2d.js")).criarVistaJogo2D({
  C,
  Desenho2D,
  arvore,
  nos,
  vista,
  cores: { sel: "#ff9d3c", ativo: "#ffd84a", livre: "#e8ecf2", fisica: "#5ed0ff" },
  donoDe,
  encaixe: () => encaixe,
  antesDoArrasto: (n, valores) => antesDoArrasto(n, valores),
});

// ---------- grelha ----------
const grelha = render.criar(
  render.malha.plano(1, 1),
  render.material({
    cor: "#ffffff",
    brilho: 0,
    transparente: true,
    duplaFace: true,
    superficie: `
float linhaG(vec2 p, float g){ vec2 w = fwidth(p), d = abs(fract(p - 0.5) - 0.5) / max(w, vec2(1e-6)); float l = 1.0 - min(min(d.x, d.y) / g, 1.0); return l * (1.0 - smoothstep(0.2, 0.7, max(w.x, w.y))); }
void superficie(inout Superficie s){
  vec2 p = vMundo.xz; vec2 w = fwidth(p); float f = max(w.x, w.y);
  float fina = linhaG(p, 1.0) * 0.30, grossa = linhaG(p / 10.0, 1.2) * 0.45;
  vec3 c = vec3(0.62, 0.67, 0.75); float a = max(fina, grossa);
  float ex = 1.0 - min(abs(p.y) / w.y / 1.4, 1.0), ez = 1.0 - min(abs(p.x) / w.x / 1.4, 1.0);
  if (ex > 0.0) { c = mix(c, vec3(0.95, 0.25, 0.28), ex); a = max(a, ex * 0.85); }
  if (ez > 0.0) { c = mix(c, vec3(0.25, 0.48, 0.98), ez); a = max(a, ez * 0.85); }
  float longe = distance(vMundo, uCamara.xyz);
  s.cor = vec3(0.0); s.emissivo = c; s.brilho = 0.0; s.alfa = a * (1.0 - smoothstep(vParam_, vParam_ * 2.6, longe));
}`
      .replaceAll("vParam_", "uLonge")
      .replace("\nfloat linhaG", "\nuniform float uLonge;\nfloat linhaG"),
    uniforms: { uLonge: 60 },
    ferramenta: true,
  }),
  { sombra: false },
);
const matGrelha = grelha._lote.material;

// ---------- marcas por cima da imagem (gizmos, ícones, contornos) ----------
const tela = document.createElement("canvas");
const g = tela.getContext("2d");
tela.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:3";
document.body.appendChild(tela);
const CORES = {
  x: "#ff5a62",
  y: "#7ed957",
  z: "#4f8dff",
  livre: "#e8ecf2",
  ativo: "#ffd84a",
  sel: "#ff9d3c",
  fisica: "#5ed0ff",
  luz: "#ffd84a",
  camara: "#d6a6ff",
  area: "#66e0c2",
  som: "#ffa3c7",
};
const ecra = (p) => {
  const s = render.projetar(p, {});
  return s.visivel || cam.ortografica ? s : null;
};
function linha(a, b, cor, larg = 1.5) {
  // corta a linha pelo plano da câmara para não se inverter
  const f = base().f;
  const da = esc(menos(a, cam.pos), f);
  const db = esc(menos(b, cam.pos), f);
  const n = cam.perto * 1.01;
  if (!cam.ortografica) {
    if (da < n && db < n) return;
    if (da < n) a = soma(a, menos(b, a), (n - da) / (db - da));
    else if (db < n) b = soma(b, menos(a, b), (n - db) / (da - db));
  }
  const p = render.projetar(a, {});
  const q = render.projetar(b, {});
  g.strokeStyle = cor;
  g.lineWidth = larg;
  g.beginPath();
  g.moveTo(p.x, p.y);
  g.lineTo(q.x, q.y);
  g.stroke();
}
const ARESTAS = [
  [0, 1],
  [2, 3],
  [4, 5],
  [6, 7],
  [0, 2],
  [1, 3],
  [4, 6],
  [5, 7],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];
const caixa = (c, cor, larg) => {
  for (const [a, b] of ARESTAS) linha(c[a], c[b], cor, larg);
};
function circulo(centro, u, v, r, cor, larg = 1.5, partes_ = 40) {
  let a = soma(centro, u, r);
  for (let i = 1; i <= partes_; i++) {
    const t = (i / partes_) * Math.PI * 2;
    const b = soma(soma(centro, u, Math.cos(t) * r), v, Math.sin(t) * r);
    linha(a, b, cor, larg);
    a = b;
  }
}
function forma(n, cor) {
  const m = n.matriz;
  const t = n.tamanho;
  const c = ponto(m, n.centro);
  const X = contas.direcao(m, [1, 0, 0]);
  const Y = contas.direcao(m, [0, 1, 0]);
  const Z = contas.direcao(m, [0, 0, 1]);
  if (n.forma === "caixa") return caixa(cantosDaForma(n), cor);
  const ux = unit(X);
  const uy = unit(Y);
  const uz = unit(Z);
  const r = (t[0] / 2) * norma(X);
  if (n.forma === "bola") {
    circulo(c, ux, uy, r, cor);
    circulo(c, uy, uz, r, cor);
    return circulo(c, uz, ux, r, cor);
  }
  const meia = Math.max(0, (t[1] * norma(Y)) / 2 - (n.forma === "capsula" ? r : 0));
  const a = soma(c, uy, meia);
  const b = soma(c, uy, -meia);
  circulo(a, ux, uz, r, cor);
  circulo(b, ux, uz, r, cor);
  for (const [d, k] of [
    [ux, 1],
    [ux, -1],
    [uz, 1],
    [uz, -1],
  ])
    linha(soma(a, d, r * k), soma(b, d, r * k), cor);
  if (n.forma === "capsula")
    for (const d of [ux, uz])
      for (const [p, s] of [
        [a, 1],
        [b, -1],
      ]) {
        let q = soma(p, d, r);
        for (let i = 1; i <= 14; i++) {
          const w = (i / 14) * Math.PI;
          const e = soma(soma(p, d, Math.cos(w) * r), uy, Math.sin(w) * r * s);
          linha(q, e, cor);
          q = e;
        }
      }
}
// ícones de quem não se vê (desenhados em 20 × 20)
const DESENHOS = {
  luz: (c) => {
    c.arc(0, -1.5, 4.5, 0, 7);
    c.moveTo(-2, 5);
    c.lineTo(2, 5);
    c.moveTo(-1.5, 7.5);
    c.lineTo(1.5, 7.5);
  },
  sol: (c) => {
    c.arc(0, 0, 3.6, 0, 7);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      c.moveTo(Math.cos(a) * 6, Math.sin(a) * 6);
      c.lineTo(Math.cos(a) * 8.5, Math.sin(a) * 8.5);
    }
  },
  camara: (c) => {
    c.rect(-7.5, -4.5, 10, 9);
    c.moveTo(2.5, -1.5);
    c.lineTo(7.5, -4.5);
    c.lineTo(7.5, 4.5);
    c.lineTo(2.5, 1.5);
  },
  som: (c) => {
    c.moveTo(-6, -2.5);
    c.lineTo(-3, -2.5);
    c.lineTo(1, -6);
    c.lineTo(1, 6);
    c.lineTo(-3, 2.5);
    c.lineTo(-6, 2.5);
    c.closePath();
    c.moveTo(4, -3);
    c.arc(1, 0, 4.4, -0.75, 0.75);
  },
  particulas: (c) => {
    for (const [x, y, r] of [
      [-3, 3, 2.4],
      [3, 0, 1.8],
      [-1, -5, 1.4],
    ]) {
      c.moveTo(x + r, y);
      c.arc(x, y, r, 0, 7);
    }
  },
  sonda: (c) => {
    c.arc(0, 0, 4.2, 0, 7);
    for (const [x, y] of [
      [-7, -7],
      [7, -7],
      [7, 7],
      [-7, 7],
    ]) {
      c.moveTo(x, y - Math.sign(y) * 3);
      c.lineTo(x, y);
      c.lineTo(x - Math.sign(x) * 3, y);
    }
  },
  sprite: (c) => {
    c.rect(-5, -6.5, 10, 13);
    c.moveTo(-5, 3.5);
    c.lineTo(-1.5, -0.5);
    c.lineTo(1, 2);
    c.lineTo(2.5, 0.5);
    c.lineTo(5, 3.5);
  },
  bocados: (c) => {
    for (const v of [-7, -2.5, 2.5, 7]) {
      c.moveTo(v, -7);
      c.lineTo(v, 7);
      c.moveTo(-7, v);
      c.lineTo(7, v);
    }
  },
  decalque: (c) => {
    c.moveTo(-7, 3);
    c.lineTo(0, 0);
    c.lineTo(7, 3);
    c.lineTo(0, 6.5);
    c.closePath();
    c.moveTo(0, -7);
    c.lineTo(0, 0);
    c.moveTo(-2.5, -2.5);
    c.lineTo(0, 0);
    c.lineTo(2.5, -2.5);
  },
  nevoa: (c) => {
    for (const [y, l] of [
      [-4, 4],
      [0, 7],
      [4, 5],
    ]) {
      c.moveTo(-l, y);
      c.quadraticCurveTo(-l / 2, y - 3, 0, y);
      c.quadraticCurveTo(l / 2, y + 3, l, y);
    }
  },
  fogo: (c) => {
    c.moveTo(0, 7);
    c.bezierCurveTo(-7, 6, -5, 0, -2.5, -2.5);
    c.bezierCurveTo(-1, -1, -1, 0, -0.5, 1);
    c.bezierCurveTo(1.5, -2, 1, -5, 0, -8);
    c.bezierCurveTo(7, -4, 8, 6, 0, 7);
  },
  inimigo: (c) => {
    c.arc(0, -3, 3, 0, 7);
    c.moveTo(-6, 7);
    c.quadraticCurveTo(-6, 1.5, 0, 1.5);
    c.quadraticCurveTo(6, 1.5, 6, 7);
    c.moveTo(-2, -6);
    c.lineTo(-3.5, -8);
    c.moveTo(2, -6);
    c.lineTo(3.5, -8);
  },
  escada: (c) => {
    c.moveTo(-3, -7);
    c.lineTo(-3, 7);
    c.moveTo(3, -7);
    c.lineTo(3, 7);
    for (const y of [-4, 0, 4]) {
      c.moveTo(-3, y);
      c.lineTo(3, y);
    }
  },
  ligacao: (c) => {
    c.moveTo(-7, 5);
    c.quadraticCurveTo(0, -11, 7, 5);
    c.moveTo(7, 0);
    c.lineTo(7, 5);
    c.lineTo(2.5, 3.5);
  },
  navegacao: (c) => {
    c.moveTo(-7, 6);
    c.lineTo(-3, 6);
    c.lineTo(-3, 1);
    c.lineTo(1, 1);
    c.lineTo(1, -4);
    c.lineTo(6, -4);
    c.moveTo(3.5, -7);
    c.lineTo(6.5, -4);
    c.lineTo(3.5, -1);
  },
  projetil: (c) => {
    c.arc(3, -3, 3, 0, 7);
    c.moveTo(-1, 1);
    c.lineTo(-7, 7);
    c.moveTo(-3, -1);
    c.lineTo(-6, 2);
    c.moveTo(1, 3);
    c.lineTo(-2, 6);
  },
  vento: (c) => {
    c.moveTo(-7, -3);
    c.lineTo(2, -3);
    c.arc(2, -5, 2, Math.PI / 2, -Math.PI / 2, true);
    c.moveTo(-7, 0);
    c.lineTo(5, 0);
    c.arc(5, 2, 2, -Math.PI / 2, Math.PI / 2);
    c.moveTo(-7, 4);
    c.lineTo(-1, 4);
  },
  agitador: (c) => {
    c.arc(0, 0, 3, 0, 7);
    c.moveTo(7, 0);
    c.arc(0, 0, 7, 0, 1.9);
    c.moveTo(-7, 0);
    c.arc(0, 0, 7, 3.14, 5);
  },
  ambiente: (c) => {
    c.arc(0, 0, 7, 0, 7);
    c.moveTo(-7, 0);
    c.lineTo(7, 0);
    c.moveTo(3, 0);
    c.ellipse(0, 0, 3, 7, 0, 0, 7);
  },
  junta: (c) => {
    c.arc(0, 0, 2.6, 0, 7);
    c.moveTo(-8, 5);
    c.lineTo(-2.2, 1.4);
    c.moveTo(2.2, -1.4);
    c.lineTo(8, -5);
  },
  mao: (c) => {
    c.moveTo(-4, 7);
    c.lineTo(-6.5, 0);
    c.moveTo(-4, 7);
    c.lineTo(4, 7);
    c.lineTo(5.5, -3);
    for (const x of [-3, 0, 3]) {
      c.moveTo(x, 1);
      c.lineTo(x, -6.5);
    }
  },
  no: (c) => {
    c.moveTo(-6, 0);
    c.lineTo(6, 0);
    c.moveTo(0, -6);
    c.lineTo(0, 6);
  },
};
function marcaDe(n) {
  if (n instanceof C.Sol) return ["sol", CORES.luz];
  if (n instanceof C.LuzPonto || n instanceof C.LuzFoco) return ["luz", n.cor];
  if (n instanceof C.Camara) return ["camara", CORES.camara];
  if (n instanceof C.Som) return ["som", CORES.som];
  if (n instanceof C.Particulas) return ["particulas", CORES.sel];
  if (n instanceof C.Ambiente) return ["ambiente", CORES.fisica];
  if (DESENHOS[n.constructor.marca])
    return [n.constructor.marca, typeof n.cor === "string" ? n.cor : CORES.fisica];
  return null;
}
let marcas = []; // { id, x, y }
function desenharMarcas() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const w = innerWidth;
  const h = innerHeight;
  if (tela.width !== Math.round(w * dpr) || tela.height !== Math.round(h * dpr)) {
    tela.width = Math.round(w * dpr);
    tela.height = Math.round(h * dpr);
  }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  g.lineCap = "round";
  g.lineJoin = "round";
  marcas = [];
  if (!raiz) return;
  if (porCamara && !comEtiquetas && !todasColisoes) return;
  const sel = new Set(escolhidos.map((i) => nos.get(i)).filter(Boolean));
  poses.desenhar(g, ecra);
  const desenharFormaColisao = (n) => {
    const corF = n.desligada
      ? "#ff6b72aa"
      : n.pai instanceof C.Area || n.sensor || n instanceof C.Area
        ? "#66e0c2cc"
        : (n.corDebug || CORES.fisica) + "cc";
    forma(n, corF);
  };
  if ((comMarcas || todasColisoes) && !poses.aberto) {
    const ver = (n) => {
      const m = !porCamara && comMarcas ? marcaDe(n) : null;
      if (m && n.matriz && (!isolados || isolado(n))) {
        const p = ecra(n.mundo);
        const dono = donoDe(n);
        if (p && dono) {
          marcas.push({ id: dono._id, x: p.x, y: p.y });
          g.save();
          g.translate(p.x, p.y);
          g.fillStyle = "#14181fd0";
          g.beginPath();
          g.arc(0, 0, 13, 0, 7);
          g.fill();
          g.strokeStyle = sel.has(dono) ? CORES.sel : m[1];
          g.lineWidth = sel.has(dono) ? 2 : 1.6;
          if (sel.has(dono)) {
            g.beginPath();
            g.arc(0, 0, 13, 0, 7);
            g.stroke();
          }
          g.beginPath();
          DESENHOS[m[0]](g);
          g.stroke();
          g.restore();
        }
      }
      if (n.matriz && (!isolados || isolado(n))) {
        if (n.constructor.formaColisao && !sel.has(n)) desenharFormaColisao(n);
        else if (todasColisoes && n.constructor.fisico && !sel.has(n)) {
          const temFilhas = n.filhos?.some((f) => f.constructor.formaColisao);
          if (!temFilhas) desenharFormaColisao(n);
        }
      }
      n.filhos.forEach(ver);
    };
    ver(raiz);
  }
  if (comEtiquetas && !poses.aberto) {
    const ocupados = [];
    g.save();
    g.font = "600 11px system-ui, -apple-system, sans-serif";
    g.textBaseline = "middle";
    const etiquetar = (n) => {
      if (n !== raiz && n.matriz && n.visivel !== false && (!isolados || isolado(n))) {
        const lim = limitesDe(n, true);
        const topo = lim
          ? [(lim[0][0] + lim[1][0]) * 0.5, lim[1][1] + 0.15, (lim[0][2] + lim[1][2]) * 0.5]
          : n.mundo;
        const p = ecra(topo);
        if (p && p.x > 8 && p.x < w - 8 && p.y > 10 && p.y < h - 10) {
          const rotulo = n.nome;
          const larg = Math.ceil(g.measureText(rotulo).width) + 10;
          const alt = 18;
          const rx = Math.round(Math.max(4, Math.min(w - larg - 4, p.x - larg * 0.5)));
          const ry = Math.round(Math.max(4, Math.min(h - alt - 4, p.y - alt)));
          const choca = ocupados.some(
            ([ox, oy, ow, oh]) => rx < ox + ow + 2 && rx + larg + 2 > ox && ry < oy + oh + 2 && ry + alt + 2 > oy,
          );
          if (!choca && ocupados.length < 40) {
            ocupados.push([rx, ry, larg, alt]);
            g.fillStyle = "rgba(12, 16, 24, 0.82)";
            g.strokeStyle = sel.has(n) ? CORES.sel : "rgba(148, 197, 255, 0.65)";
            g.lineWidth = 1;
            g.fillRect(rx, ry, larg, alt);
            g.strokeRect(rx + 0.5, ry + 0.5, larg - 1, alt - 1);
            g.fillStyle = "#f1f5f9";
            g.fillText(rotulo, rx + 5, ry + alt * 0.5 + 0.5);
          }
        }
      }
      n.filhos.forEach(etiquetar);
    };
    etiquetar(raiz);
    g.restore();
  }
  if (porCamara) return;
  for (const n of sel) {
    if (!n.matriz) continue;
    if (n.constructor.fisico) {
      const temFilhas = !n.constructor.formaColisao && n.filhos?.some((f) => f.constructor.formaColisao);
      if (!temFilhas) {
        const corF = n.constructor.formaColisao
          ? n.desligada
            ? "#ff6b72"
            : n.pai instanceof C.Area || n.sensor
              ? CORES.area
              : n.corDebug || CORES.fisica
          : n instanceof C.Area
            ? CORES.area
            : CORES.fisica;
        forma(n, corF);
      }
    }
    if (sel.size === 1 && n.constructor.fisico) desenharPegasForma(n);
    else if (sel.size !== 1) pegasForma = [];
    const l = n === raiz ? null : limitesDe(n);
    if (l) {
      const [a, b] = l;
      caixa(
        Array.from({ length: 8 }, (_, i) => [
          i & 1 ? b[0] : a[0],
          i & 2 ? b[1] : a[1],
          i & 4 ? b[2] : a[2],
        ]),
        CORES.sel,
        1,
      );
    }
    const p = n.mundo;
    for (const [a, b, cor] of n.riscos?.() ?? []) linha(a, b, cor ?? CORES.sel, 2);
    if (n instanceof C.LuzPonto) {
      circulo(p, [1, 0, 0], [0, 1, 0], n.alcance, CORES.luz, 1);
      circulo(p, [0, 1, 0], [0, 0, 1], n.alcance, CORES.luz, 1);
      circulo(p, [1, 0, 0], [0, 0, 1], n.alcance, CORES.luz, 1);
    }
    if (n instanceof C.LuzFoco || n instanceof C.Sol) {
      const f = n.frente;
      const u = unit(cruz(f, Math.abs(f[1]) > 0.99 ? [1, 0, 0] : [0, 1, 0]));
      const v = cruz(u, f);
      const d = n instanceof C.Sol ? 3 : n.alcance;
      const r = n instanceof C.Sol ? 0.7 : Math.tan((Math.min(n.angulo, 160) * Math.PI) / 360) * d;
      const fim = soma(p, f, d);
      if (n instanceof C.Sol)
        for (const [a, b] of [
          [0, 0],
          [r, 0],
          [-r, 0],
          [0, r],
          [0, -r],
        ]) {
          const o = soma(soma(p, u, a), v, b);
          linha(o, soma(o, f, d), CORES.luz);
        }
      else {
        circulo(fim, u, v, r, CORES.luz, 1);
        for (const [a, b] of [
          [r, 0],
          [-r, 0],
          [0, r],
          [0, -r],
        ])
          linha(p, soma(soma(fim, u, a), v, b), CORES.luz, 1);
      }
    }
    if (n instanceof C.Camara) {
      const m = n.matriz;
      const t = Math.tan((n.fov * Math.PI) / 360);
      const d = 2.2;
      const a = w / h;
      const c = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([x, y]) => ponto(m, [x * t * a * d, y * t * d, -d]));
      c.forEach((q, i) => {
        linha(p, q, CORES.camara, 1);
        linha(q, c[(i + 1) % 4], CORES.camara, 1);
      });
    }
    if (n instanceof C.Dispersao && n.clareira > 0)
      circulo(p, [1, 0, 0], [0, 0, 1], n.clareira, CORES.area, 1);
    if (n instanceof C.Som && n.espacial) circulo(p, [1, 0, 0], [0, 0, 1], n.alcance, CORES.som, 1);
  }
  if (pincel) {
    giz = null;
    desenharPincel();
  } else desenharGizmo();
  desenharBussola(w);
}

// ---------- as setas de mover, rodar e escalar ----------
const EIXOS = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
let giz = null;
let sobre = null;
let arrasto = null;
function principal() {
  if (poses.aberto) return poses.osso;
  const n = nos.get(escolhidos.at(-1));
  return n?.matriz ? n : null;
}
function eixosDe(n) {
  if (!local && !n.eOsso && ferramenta !== "escalar") return EIXOS;
  const q = partes(n.matriz).quat;
  const m = new Float32Array(16);
  contas.compor(m, [0, 0, 0], q, [1, 1, 1]);
  return {
    x: contas.direcao(m, EIXOS.x),
    y: contas.direcao(m, EIXOS.y),
    z: contas.direcao(m, EIXOS.z),
  };
}
function desenharGizmo() {
  giz = null;
  const n = principal();
  if (!n || ferramenta === "escolher") return;
  const o = n.mundo;
  const p = ecra(o);
  if (!p) return;
  const px = pixelEm(o);
  const L = 88 * px;
  const E = arrasto?.eixos ?? eixosDe(n);
  const partesG = [];
  const f = base().f;
  const corDe = (k) =>
    sobre === k || arrasto?.parte === k
      ? CORES.ativo
      : k.length === 1
        ? CORES[k]
        : k === "tudo"
          ? CORES.livre
          : CORES["xyz".replace(/[xyz]/g, (c) => (k.includes(c) ? "" : c))];
  if (ferramenta === "rodar") {
    for (const k of "xyz") {
      const u = unit(cruz(E[k], Math.abs(E[k][1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
      const v = cruz(E[k], u);
      const pts = [];
      const olho = cam.ortografica ? f.map((x) => -x) : unit(menos(cam.pos, o));
      for (let i = 0; i <= 64; i++) {
        const t = (i / 64) * Math.PI * 2;
        const d = soma(
          u.map((x) => x * Math.cos(t)),
          v,
          Math.sin(t),
        );
        const q = soma(o, d, L);
        const s = ecra(q);
        pts.push(s && { x: s.x, y: s.y, frente: esc(d, olho) > -0.12 });
      }
      g.strokeStyle = corDe(k);
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        if (!a || !b) continue;
        const fr = a.frente && b.frente;
        g.globalAlpha = fr ? 1 : 0.18;
        g.lineWidth = fr ? 3 : 1.5;
        g.beginPath();
        g.moveTo(a.x, a.y);
        g.lineTo(b.x, b.y);
        g.stroke();
        if (fr) partesG.push({ k, a, b });
      }
      g.globalAlpha = 1;
    }
  } else {
    if (ferramenta === "mover")
      for (const k of ["xy", "yz", "xz"]) {
        const a = E[k[0]];
        const b = E[k[1]];
        const q = [
          [0.28, 0.28],
          [0.5, 0.28],
          [0.5, 0.5],
          [0.28, 0.5],
        ].map(([i, j]) => ecra(soma(soma(o, a, L * i), b, L * j)));
        if (q.some((x) => !x) || Math.abs(esc(cruz(a, b), f)) < 0.15) continue;
        g.fillStyle = corDe(k);
        g.globalAlpha = sobre === k || arrasto?.parte === k ? 0.85 : 0.45;
        g.beginPath();
        q.forEach((s, i) => (i ? g.lineTo(s.x, s.y) : g.moveTo(s.x, s.y)));
        g.closePath();
        g.fill();
        g.globalAlpha = 1;
        partesG.push({ k, poli: q });
      }
    for (const k of "xyz") {
      if (Math.abs(esc(E[k], f)) > 0.985) continue;
      const q = ecra(soma(o, E[k], L));
      if (!q) continue;
      g.strokeStyle = g.fillStyle = corDe(k);
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(q.x, q.y);
      g.stroke();
      const an = Math.atan2(q.y - p.y, q.x - p.x);
      g.save();
      g.translate(q.x, q.y);
      g.rotate(an);
      g.beginPath();
      if (ferramenta === "mover") {
        g.moveTo(13, 0);
        g.lineTo(-2, 6);
        g.lineTo(-2, -6);
      } else g.rect(-5.5, -5.5, 11, 11);
      g.fill();
      g.restore();
      partesG.push({ k, a: p, b: { x: q.x + Math.cos(an) * 12, y: q.y + Math.sin(an) * 12 } });
    }
    g.fillStyle = corDe("tudo");
    g.beginPath();
    g.arc(p.x, p.y, 6.5, 0, 7);
    g.fill();
    g.strokeStyle = "#14181f";
    g.lineWidth = 1.5;
    g.stroke();
    partesG.push({ k: "tudo", centro: p });
  }
  giz = { n, o, E, partesG };
  if (arrasto?.texto) {
    g.font = "600 12px 'Segoe UI', system-ui, sans-serif";
    const t = arrasto.texto;
    const l = g.measureText(t).width;
    g.fillStyle = "#14181fe8";
    g.fillRect(p.x + 16, p.y + 18, l + 14, 23);
    g.fillStyle = "#fff";
    g.fillText(t, p.x + 23, p.y + 34);
  }
}
let pegasForma = [];
let pegaFormaAtiva = null;
let sobrePega = null;

/** Calcula e desenha pegas laranjas arrastáveis para editar o tamanho de uma FormaColisao/Fisico na Vista 3D. */
function desenharPegasForma(n) {
  pegasForma = [];
  if (!n || !n.constructor?.fisico || !n.matriz) return;
  if (!n.constructor.formaColisao && n.filhos?.some((f) => f.constructor.formaColisao)) return;
  const m = n.matriz;
  const t = n.tamanho;
  const c = n.centro ?? [0, 0, 0];
  const X = contas.direcao(m, [1, 0, 0]);
  const Y = contas.direcao(m, [0, 1, 0]);
  const Z = contas.direcao(m, [0, 0, 1]);
  const sx = norma(X) || 1;
  const sy = norma(Y) || 1;
  const sz = norma(Z) || 1;
  const ux = unit(X);
  const uy = unit(Y);
  const uz = unit(Z);
  const origem = ponto(m, c);
  const defs =
    n.forma === "caixa"
      ? [
          { eixo: 0, sinal: 1, dir: ux, dist: (t[0] / 2) * sx, esc: sx, rotulo: "L" },
          { eixo: 0, sinal: -1, dir: ux.map((v) => -v), dist: (t[0] / 2) * sx, esc: sx, rotulo: "L" },
          { eixo: 1, sinal: 1, dir: uy, dist: (t[1] / 2) * sy, esc: sy, rotulo: "A" },
          { eixo: 1, sinal: -1, dir: uy.map((v) => -v), dist: (t[1] / 2) * sy, esc: sy, rotulo: "A" },
          { eixo: 2, sinal: 1, dir: uz, dist: (t[2] / 2) * sz, esc: sz, rotulo: "P" },
          { eixo: 2, sinal: -1, dir: uz.map((v) => -v), dist: (t[2] / 2) * sz, esc: sz, rotulo: "P" },
        ]
      : n.forma === "bola"
        ? [
            { eixo: 0, sinal: 1, dir: ux, dist: (t[0] / 2) * sx, esc: sx, simetrico: true, rotulo: "Ø" },
            { eixo: 1, sinal: 1, dir: uy, dist: (t[0] / 2) * sx, esc: sx, simetrico: true, rotulo: "Ø" },
          ]
        : [
            { eixo: 0, sinal: 1, dir: ux, dist: (t[0] / 2) * sx, esc: sx, simetrico: true, rotulo: "Ø" },
            { eixo: 1, sinal: 1, dir: uy, dist: (t[1] / 2) * sy, esc: sy, simetrico: true, rotulo: "A" },
            { eixo: 1, sinal: -1, dir: uy.map((v) => -v), dist: (t[1] / 2) * sy, esc: sy, simetrico: true, rotulo: "A" },
          ];

  for (let idx = 0; idx < defs.length; idx++) {
    const d = defs[idx];
    const p3 = soma(origem, d.dir, d.dist);
    const p2 = ecra(p3);
    if (!p2) continue;
    const ativa =
      (pegaFormaAtiva && pegaFormaAtiva.idx === idx) ||
      (sobrePega && sobrePega.idx === idx);
    g.save();
    g.translate(p2.x, p2.y);
    g.rotate(Math.PI / 4);
    const tam = ativa ? 5.5 : 4.2;
    g.fillStyle = ativa ? "#ffd166" : "#ffa64d";
    g.strokeStyle = "#171a20";
    g.lineWidth = 1.5;
    g.fillRect(-tam, -tam, tam * 2, tam * 2);
    g.strokeRect(-tam, -tam, tam * 2, tam * 2);
    g.restore();
    pegasForma.push({ idx, n, p3, x: p2.x, y: p2.y, ...d });
  }
  if (pegaFormaAtiva?.texto) {
    const p = ecra(pegaFormaAtiva.p3) ?? { x: pegaFormaAtiva.x, y: pegaFormaAtiva.y };
    g.font = "600 12px 'Segoe UI', system-ui, sans-serif";
    const l = g.measureText(pegaFormaAtiva.texto).width;
    g.fillStyle = "#14181fe8";
    g.fillRect(p.x + 14, p.y - 12, l + 14, 22);
    g.fillStyle = "#ffa64d";
    g.fillText(pegaFormaAtiva.texto, p.x + 21, p.y + 3);
  }
}

const naPegaForma = (x, y) =>
  pegasForma.findLast((p) => Math.hypot(p.x - x, p.y - y) < 10) ?? null;

function comecarPegaForma(pega, x, y) {
  const n = pega.n;
  const r = raioDoRato(x, y);
  pegaFormaAtiva = {
    ...pega,
    t0: noEixo(r, pega.p3, pega.dir),
    antesTamanho: [...n.tamanho],
    antesCentro: [...(n.centro ?? [0, 0, 0])],
    mexeu: false,
    texto: "",
  };
}

function arrastarPegaForma(x, y, ctrl, shift) {
  const a = pegaFormaAtiva;
  if (!a) return;
  const r = raioDoRato(x, y);
  let delta = (noEixo(r, a.p3, a.dir) - a.t0) / a.esc;
  if (encaixe !== ctrl) delta = arred(delta, passos.mover);
  if (Math.abs(delta) > 1e-4) a.mexeu = true;
  const n = a.n;
  const novoTam = [...a.antesTamanho];
  const novoCen = [...a.antesCentro];
  const sim = a.simetrico || shift;
  const limpa = (v) => +v.toFixed(3);
  if (n.forma === "bola") {
    const d = Math.max(0.05, limpa(a.antesTamanho[0] + delta * 2));
    novoTam[0] = novoTam[1] = novoTam[2] = d;
    a.texto = `Ø ${d.toFixed(2)} m`;
  } else if (n.forma !== "caixa" && a.eixo === 0) {
    const d = Math.max(0.05, limpa(a.antesTamanho[0] + delta * 2));
    novoTam[0] = novoTam[2] = d;
    a.texto = `Ø ${d.toFixed(2)} m`;
  } else if (sim) {
    const d = Math.max(0.05, limpa(a.antesTamanho[a.eixo] + delta * 2));
    novoTam[a.eixo] = d;
    a.texto = `${a.rotulo} ${d.toFixed(2)} m`;
  } else {
    const d = Math.max(0.05, limpa(a.antesTamanho[a.eixo] + delta));
    const real = d - a.antesTamanho[a.eixo];
    novoTam[a.eixo] = d;
    novoCen[a.eixo] = limpa(a.antesCentro[a.eixo] + (real / 2) * a.sinal);
    a.texto = `${a.rotulo} ${d.toFixed(2)} m`;
  }
  n.tamanho = novoTam;
  n.centro = novoCen;
}

function acabarPegaForma(cancelar = false) {
  const a = pegaFormaAtiva;
  pegaFormaAtiva = null;
  if (!a) return;
  if (cancelar || !a.mexeu) {
    a.n.tamanho = a.antesTamanho;
    a.n.centro = a.antesCentro;
    return;
  }
  vista.ao.formaMudou?.(a.n._id, {
    antes: { tamanho: a.antesTamanho, centro: a.antesCentro },
    depois: { tamanho: [...a.n.tamanho], centro: [...a.n.centro] },
  });
}

function noGizmo(x, y) {
  if (!giz) return null;
  const seg = ({ a, b }) => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(
      0,
      Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)),
    );
    return Math.hypot(a.x + dx * t - x, a.y + dy * t - y);
  };
  let melhor = null;
  let d = 9;
  for (const q of giz.partesG) {
    if (q.centro && Math.hypot(q.centro.x - x, q.centro.y - y) < 10) return q.k;
    if (q.poli) {
      let dentro = false;
      for (let i = 0, j = 3; i < 4; j = i++) {
        const a = q.poli[i];
        const b = q.poli[j];
        if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x)
          dentro = !dentro;
      }
      if (dentro && d > 5) {
        melhor = q.k;
        d = 5;
      }
    }
    if (q.a) {
      const s = seg(q);
      if (s < d) {
        d = s;
        melhor = q.k;
      }
    }
  }
  return melhor;
}
const noPlano = (raio, o, n) => {
  const k = esc(raio.d, n);
  return Math.abs(k) < 1e-6 ? null : soma(raio.o, raio.d, esc(menos(o, raio.o), n) / k);
};
function noEixo({ o: ro, d }, o, e) {
  const w = menos(ro, o);
  const b = esc(d, e);
  const den = 1 - b * b;
  return Math.abs(den) < 1e-6 ? 0 : (esc(w, e) - b * esc(w, d)) / den;
}
const arred = (v, p) => Math.round(v / p) * p;

function comecarArrasto(parte, x, y) {
  if (previa?.toca) {
    previa.toca = null;
    vista.ao.instante?.(mostrarPrevia(previa.t), false);
  }
  const { n, o, E } = giz;
  if (n.eOsso) poses.comecarArrasto();
  const deFora = (no) => {
    for (let p = no.pai; p; p = p.pai) if (escolhidos.includes(p._id)) return false;
    return !!no.matriz;
  };
  const topo = n.eOsso ? [n] : escolhidos.map((i) => nos.get(i)).filter((no) => no && deFora(no));
  arrasto = {
    parte,
    o,
    eixos: E,
    x,
    y,
    raio: raioDoRato(x, y),
    topo: topo.map((k) => ({
      n: k,
      m: Float32Array.from(k.matriz),
      pos: [...k.pos],
      rot: [...k.rot],
      escala: [...k.escala],
    })),
    texto: "",
    mexeu: false,
    tipo: ferramenta,
  };
  const eixo = parte.length === 1 ? E[parte] : null;
  if (ferramenta === "rodar") {
    arrasto.normal = eixo;
    const q = noPlano(arrasto.raio, o, eixo) ?? o;
    arrasto.de = unit(menos(q, o));
    arrasto.angulo = 0;
    arrasto.ultimo = 0;
  } else if (eixo) arrasto.t0 = noEixo(arrasto.raio, o, eixo);
  else {
    arrasto.normal = parte === "tudo" ? base().f : unit(cruz(E[parte[0]], E[parte[1]]));
    arrasto.p0 = noPlano(arrasto.raio, o, arrasto.normal) ?? o;
  }
}
function arrastar(x, y, ctrl) {
  const a = arrasto;
  const r = raioDoRato(x, y);
  const comPasso = encaixe !== ctrl;
  const eixo = a.parte.length === 1 ? a.eixos[a.parte] : null;
  a.mexeu ||= Math.hypot(x - a.x, y - a.y) > 2;
  if (!a.mexeu) return;
  let D = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  let fator = null;
  if (a.tipo === "mover") {
    let d;
    if (eixo) {
      let t = noEixo(r, a.o, eixo) - a.t0;
      if (comPasso) t = arred(t, passos.mover);
      d = eixo.map((v) => v * t);
      a.texto = `${a.parte.toUpperCase()}  ${t.toFixed(2)} m`;
    } else {
      const q = noPlano(r, a.o, a.normal);
      if (!q) return;
      d = menos(q, a.p0);
      if (a.parte !== "tudo") {
        const [i, j] = a.parte;
        let u = esc(d, a.eixos[i]);
        let v = esc(d, a.eixos[j]);
        if (comPasso) {
          u = arred(u, passos.mover);
          v = arred(v, passos.mover);
        }
        d = soma(
          a.eixos[i].map((k) => k * u),
          a.eixos[j],
          v,
        );
        a.texto = `${i.toUpperCase()} ${u.toFixed(2)}  ${j.toUpperCase()} ${v.toFixed(2)} m`;
      } else {
        if (comPasso) d = d.map((v) => arred(v, passos.mover));
        a.texto = d.map((v) => v.toFixed(2)).join("  ") + " m";
      }
    }
    D[12] = d[0];
    D[13] = d[1];
    D[14] = d[2];
  } else if (a.tipo === "rodar") {
    const q = noPlano(r, a.o, a.normal);
    if (!q) return;
    const v = unit(menos(q, a.o));
    const agora = (Math.atan2(esc(cruz(a.de, v), a.normal), esc(a.de, v)) * 180) / Math.PI;
    a.angulo += ((agora - a.ultimo + 540) % 360) - 180;
    a.ultimo = agora;
    const an = comPasso ? arred(a.angulo, passos.rodar) : a.angulo;
    a.texto = `${an.toFixed(1)}°`;
    const w = (an * Math.PI) / 360;
    const s = Math.sin(w);
    const R = new Float32Array(16);
    contas.compor(
      R,
      [0, 0, 0],
      [a.normal[0] * s, a.normal[1] * s, a.normal[2] * s, Math.cos(w)],
      [1, 1, 1],
    );
    const c = contas.direcao(R, a.o);
    R[12] = a.o[0] - c[0];
    R[13] = a.o[1] - c[1];
    R[14] = a.o[2] - c[2];
    D = R;
  } else {
    const L = 88 * pixelEm(a.o);
    let k = eixo ? 1 + (noEixo(r, a.o, eixo) - a.t0) / L : 1 + (x - a.x - (y - a.y)) / 140;
    if (comPasso) k = arred(k, passos.escalar);
    k = Math.max(0.01, k);
    fator = eixo ? "xyz".split("").map((c) => (c === a.parte ? k : 1)) : [k, k, k];
    a.texto = `× ${k.toFixed(2)}`;
  }
  const limpa = (v, c) => +v.toFixed(c);
  for (const t of a.topo) {
    if (fator) {
      t.n.escala = t.escala.map((v, i) => limpa(v * fator[i], 4));
    } else {
      const novo = multiplicar(new Float32Array(16), D, t.m);
      const l = t.n._pai3
        ? multiplicar(new Float32Array(16), inversa(t.n._pai3.matriz), novo)
        : novo;
      const q = partes(l);
      t.n.pos = q.pos.map((v) => limpa(v, 4));
      if (a.tipo === "rodar") t.n.rot = grausDeQuat(q.quat).map((v) => limpa(v, 3) || 0);
    }
    if (t.n.eOsso) continue; // o que muda é a animação, não a cena
    vista.ao.transformar?.(
      t.n._id,
      { pos: [...t.n.pos], rot: [...t.n.rot], escala: [...t.n.escala] },
      false,
    );
  }
}
/**
 * Com um instante à vista, o que a cena tem é o valor de antes do arrasto.
 * Se isto virar uma chave, é a esse que se volta.
 * @param {object} n
 * @param {Record<string, unknown>} valores
 */
function antesDoArrasto(n, valores) {
  if (!previa) return;
  if (!previa.antes.has(n)) previa.antes.set(n, new Map());
  const guardados = previa.antes.get(n);
  for (const [prop, valor] of Object.entries(valores)) {
    if (!guardados.has(prop)) guardados.set(prop, copiaDe(valor));
  }
}
function acabarArrasto(cancelar = false) {
  const a = arrasto;
  arrasto = null;
  if (a?.topo[0]?.n.eOsso) return poses.acabarArrasto(cancelar || !a.mexeu);
  if (!a?.mexeu) return;
  for (const t of a.topo) antesDoArrasto(t.n, { pos: t.pos, rot: t.rot, escala: t.escala });
  if (cancelar)
    for (const t of a.topo) {
      t.n.pos = t.pos;
      t.n.rot = t.rot;
      t.n.escala = t.escala;
    }
  vista.ao.transformou?.(
    a.topo.map((t) => ({
      id: t.n._id,
      antes: { pos: t.pos, rot: t.rot, escala: t.escala },
      depois: { pos: [...t.n.pos], rot: [...t.n.rot], escala: [...t.n.escala] },
    })),
    cancelar,
  );
}

// ---------- esculpir o terreno ----------
let pincel = null;
let traco = null;
let rato = null; // pincel: { id, modo, raio, forca, suave, tinta }. rato: { x, y, shift, ctrl }
const doPincel = () => {
  const n = pincel && nos.get(pincel.id);
  return n?.raio && n.dados ? n : null;
};
const esculturas = new Map(); // ficheiro -> o texto que lá está
function comecarTraco(x, y) {
  const n = doPincel();
  const r = raioDoRato(x, y);
  const q = n?.raio(r.o, r.d);
  if (!q) return false;
  traco = { id: pincel.id, antes: n.lerEscultura(), alvo: q.ponto[1], de: q.ponto, mudou: false };
  n._semCorpo = true;
  return true;
}
/** Uma vez por imagem: parado com o botão em baixo, continua a subir. */
function esculpirAgora(dt) {
  const n = doPincel();
  if (!traco || !rato || !n) return;
  const r = raioDoRato(rato.x, rato.y);
  const q = n.raio(r.o, r.d)?.ponto;
  if (!q) {
    traco.de = null;
    return;
  }
  const p = pincel;
  const de = traco.de ?? q;
  const anda = Math.hypot(q[0] - de[0], q[2] - de[2]);
  const vezes = Math.max(1, Math.min(8, Math.ceil(anda / Math.max(0.01, p.raio * 0.35))));
  const t = Math.min(dt, 0.1) / vezes;
  const modo = rato.ctrl
    ? "alisar"
    : rato.shift
      ? ({ subir: "descer", descer: "subir" }[p.modo] ?? p.modo)
      : p.modo;
  // em metros, a força acompanha o tamanho do pincel: o monte cresce com o mesmo feitio
  const forca =
    modo === "subir" || modo === "descer" || modo === "rugoso"
      ? p.forca * p.raio * 1.5 * t
      : 1 - Math.exp(-p.forca * 14 * t);
  for (let i = 1; i <= vezes; i++) {
    const k = i / vezes;
    if (
      n.esculpir(de[0] + (q[0] - de[0]) * k, de[2] + (q[2] - de[2]) * k, {
        modo,
        raio: p.raio,
        forca,
        suave: p.suave,
        alvo: traco.alvo,
        tinta: p.tinta,
      })
    )
      traco.mudou = true;
  }
  traco.de = q;
  if (traco.mudou) {
    delete n.geo._cx;
    acertar();
  }
}
/** O traço acabou: a colisão e o que está espalhado acertam-se, e o editor grava o ficheiro. */
function esculpido(n, nome) {
  n._semCorpo = false;
  delete n.geo._cx;
  acertar();
  n._porCorpo();
  for (const d of arvore.raiz.filhos) refazerDispersoes(d);
  const texto = JSON.stringify(n.lerEscultura());
  (n._enviados ??= []).push(texto);
  vista.ao.esculpiu?.(n._id, nome, texto);
}
const NOMES_DO_PINCEL = {
  subir: "Subir o terreno",
  descer: "Descer o terreno",
  alisar: "Alisar o terreno",
  aplanar: "Aplanar o terreno",
  rugoso: "Terreno rugoso",
  pintar: "Pintar o terreno",
  repor: "Repor o terreno",
};
function acabarTraco(cancelar = false) {
  const t = traco;
  const n = t && nos.get(t.id);
  traco = null;
  if (!n?.dados) return;
  if (!t.mudou) {
    n._semCorpo = false;
    return;
  }
  if (cancelar) {
    n.porEscultura(t.antes);
    n._semCorpo = false;
    delete n.geo._cx;
    acertar();
    n._porCorpo();
    return;
  }
  esculpido(n, NOMES_DO_PINCEL[pincel?.modo] ?? "Esculpir");
}
function largarPincel() {
  if (!pincel) return;
  if (traco) acabarTraco();
  pincel = null;
  canvas.style.cursor = "";
  vista.ao.pincel?.(null);
}
function desenharPincel() {
  const n = doPincel();
  if (!n || !rato || (gesto && gesto.tipo !== "esculpir")) return;
  const r = raioDoRato(rato.x, rato.y);
  const q = n.raio(r.o, r.d)?.ponto;
  const cor = pincel.modo === "pintar" && pincel.tinta?.[0] === "#" ? pincel.tinta : CORES.sel;
  if (!q) return;
  for (const [R, larg] of [
    [pincel.raio, 2],
    [pincel.raio * (1 - pincel.suave), 1],
  ]) {
    if (R < pincel.raio * 0.04) continue;
    let a = null;
    for (let i = 0; i <= 48; i++) {
      const t = (i / 48) * Math.PI * 2;
      const x = q[0] + Math.cos(t) * R;
      const z = q[2] + Math.sin(t) * R;
      const y = n.alturaEm(x, z);
      const b = Number.isFinite(y) ? [x, y + 0.04, z] : null;
      if (a && b) linha(a, b, cor, larg);
      a = b;
    }
  }
}

// bússola no canto: carregar numa ponta vira a câmara para esse lado
let pontas = [];
function desenharBussola(w) {
  const cx = w - 46;
  const cy = 50;
  const { r, u, f } = base();
  pontas = [];
  const l = [];
  for (const k of "xyz")
    for (const s of [1, -1]) {
      const d = EIXOS[k].map((v) => v * s);
      l.push({ k, s, x: cx + esc(d, r) * 28, y: cy - esc(d, u) * 28, z: -esc(d, f) });
    }
  g.fillStyle = "#14181f8c";
  g.beginPath();
  g.arc(cx, cy, 40, 0, 7);
  g.fill();
  for (const p of l.sort((a, b) => a.z - b.z)) {
    g.globalAlpha = 0.55 + 0.45 * ((p.z + 1) / 2);
    g.strokeStyle = g.fillStyle = CORES[p.k];
    if (p.s > 0) {
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(p.x, p.y);
      g.stroke();
      g.beginPath();
      g.arc(p.x, p.y, 9, 0, 7);
      g.fill();
      g.fillStyle = "#14181f";
      g.font = "700 11px 'Segoe UI', system-ui";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(p.k.toUpperCase(), p.x, p.y + 0.5);
      g.textAlign = "start";
      g.textBaseline = "alphabetic";
    } else {
      g.fillStyle = "#14181f";
      g.beginPath();
      g.arc(p.x, p.y, 6.5, 0, 7);
      g.fill();
      g.lineWidth = 1.5;
      g.stroke();
    }
    pontas.push({ ...p });
  }
  g.globalAlpha = 1;
}
const LADOS = {
  x: [90, 0],
  "-x": [-90, 0],
  y: [0, 89.9],
  "-y": [0, -89.9],
  z: [0, 0],
  "-z": [180, 0],
};

// ---------- rato e teclas ----------
const teclas = new Set();
let gesto = null;
canvas.addEventListener("pointerdown", (e) => {
  focus();
  const x = e.offsetX;
  const y = e.offsetY;
  if (e.button === 0) {
    const p = pontas.findLast((q) => Math.hypot(q.x - x, q.y - y) < 11);
    if (p) return vista.lado((p.s < 0 ? "-" : "") + p.k);
  }
  if (e.button === 1 || (e.button === 0 && e.altKey))
    gesto = { tipo: e.shiftKey ? "pan" : e.ctrlKey ? "zoom" : "orbita" };
  else if (e.button === 2) gesto = { tipo: "voar", mexeu: 0 };
  else {
    const pf = pincel ? null : naPegaForma(x, y);
    const k = pincel || pf ? null : noGizmo(x, y);
    if (pincel) {
      rato = { x, y, shift: e.shiftKey, ctrl: e.ctrlKey };
      gesto = comecarTraco(x, y) ? { tipo: "esculpir" } : { tipo: "clique", x, y, junta: false };
    } else if (pf) {
      comecarPegaForma(pf, x, y);
      gesto = { tipo: "pegaForma" };
    } else if (k) {
      comecarArrasto(k, x, y);
      gesto = { tipo: "gizmo" };
    } else gesto = { tipo: "clique", x, y, junta: e.shiftKey || e.ctrlKey };
  }
  Object.assign(gesto, { px: x, py: y });
  canvas.setPointerCapture(e.pointerId);
  e.preventDefault();
});
canvas.addEventListener("pointermove", (e) => {
  const x = e.offsetX;
  const y = e.offsetY;
  if (pincel) {
    rato = { x, y, shift: e.shiftKey, ctrl: e.ctrlKey };
    if (!gesto) {
      canvas.style.cursor = "crosshair";
      return;
    }
  }
  if (!gesto) {
    sobrePega = naPegaForma(x, y);
    sobre = sobrePega ? null : noGizmo(x, y);
    canvas.style.cursor = sobrePega ? "grab" : sobre ? "grab" : "";
    return;
  }
  const dx = x - gesto.px;
  const dy = y - gesto.py;
  gesto.px = x;
  gesto.py = y;
  if (gesto.tipo === "pegaForma") return arrastarPegaForma(x, y, e.ctrlKey, e.shiftKey);
  if (gesto.tipo === "gizmo") return arrastar(x, y, e.ctrlKey);
  if (gesto.tipo === "clique" && Math.hypot(x - gesto.x, y - gesto.y) > 5) gesto.tipo = "orbita";
  if (gesto.tipo === "orbita") {
    porCamara && vista.pelaCamara(null);
    orb.orto = false;
    orb.volta -= dx * 0.35;
    orb.subida = Math.max(-89.9, Math.min(89.9, orb.subida + dy * 0.35));
    destino = null;
  }
  if (gesto.tipo === "pan") {
    const { r, u } = base();
    const k = pixelEm(orb.alvo);
    orb.alvo = soma(soma(orb.alvo, r, -dx * k), u, dy * k);
    destino = null;
  }
  if (gesto.tipo === "zoom") orb.dist = Math.max(0.1, orb.dist * Math.exp(dy * 0.008));
  if (gesto.tipo === "voar") {
    gesto.mexeu += Math.abs(dx) + Math.abs(dy);
    const p = soma(orb.alvo, direcaoOrb(), orb.dist);
    orb.orto = false;
    orb.volta -= dx * 0.22;
    orb.subida = Math.max(-89.9, Math.min(89.9, orb.subida + dy * 0.22));
    orb.alvo = soma(p, direcaoOrb(), -orb.dist);
    destino = null;
  }
});
const soltar = (e) => {
  const q = gesto;
  gesto = null;
  if (q?.tipo === "esculpir") acabarTraco();
  if (q?.tipo === "pegaForma") acabarPegaForma();
  if (q?.tipo === "gizmo") acabarArrasto();
  if (q?.tipo === "clique" && poses.aberto) poses.carregar(q.x, q.y);
  else if (q?.tipo === "clique") {
    const m = marcas.findLast((k) => Math.hypot(k.x - q.x, k.y - q.y) < 14);
    const a = m ? null : apontar(raioDoRato(q.x, q.y));
    vista.ao.escolher?.(m?.id ?? (a?.no === raiz ? null : a?.no?._id) ?? null, q.junta);
  }
  if (q?.tipo === "voar" && q.mexeu < 5 && e.type === "pointerup") {
    const a = apontar(raioDoRato(q.px, q.py));
    const m = marcas.findLast((k) => Math.hypot(k.x - q.px, k.y - q.py) < 14);
    const id = m?.id ?? a?.no?._id;
    vista.ao.menu?.(id ?? null, e.clientX, e.clientY, pontoLivre(q.px, q.py));
  }
};
canvas.addEventListener("pointerup", soltar);
canvas.addEventListener("pointercancel", () => {
  gesto = null;
  if (traco) acabarTraco();
  acabarPegaForma(true);
  acabarArrasto(true);
});
canvas.addEventListener("pointerleave", () => {
  if (!gesto) rato = null;
});
canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    // com o Shift, o browser troca a roda para o lado
    if (pincel && (e.ctrlKey || e.shiftKey)) {
      const k = Math.exp(-(e.deltaY || e.deltaX) * 0.0015);
      if (e.ctrlKey) pincel.raio = +Math.max(0.2, Math.min(200, pincel.raio * k)).toFixed(2);
      else pincel.forca = +Math.max(0.02, Math.min(1, pincel.forca * k)).toFixed(2);
      vista.ao.pincel?.({ raio: pincel.raio, forca: pincel.forca });
      return;
    }
    if (gesto?.tipo === "voar") {
      voo = Math.max(0.5, Math.min(200, voo * Math.exp(-e.deltaY * 0.0015)));
      return;
    }
    if (porCamara) return;
    destino = null;
    orb.dist = Math.max(0.1, Math.min(8000, orb.dist * Math.exp(e.deltaY * 0.0012)));
  },
  { passive: false },
);
canvas.addEventListener("dblclick", () => {
  if (escolhidos.length) vista.focar(escolhidos.at(-1));
});
addEventListener("contextmenu", (e) => e.preventDefault());
let voo = 8;
addEventListener("keydown", (e) => {
  if (v2.tecla(e) || v2j.tecla(e)) return;
  teclas.add(e.code);
  if (rato && (e.key === "Shift" || e.key === "Control"))
    rato[e.key === "Shift" ? "shift" : "ctrl"] = true;
  if (e.code === "Escape" && pincel) {
    if (traco) {
      gesto = null;
      acabarTraco(true);
    } else largarPincel();
    return;
  }
  if (traco) return e.preventDefault();
  if (e.code === "Escape" && arrasto) {
    acabarArrasto(true);
    gesto = null;
    return;
  }
  if (gesto?.tipo === "voar") return e.preventDefault();
  // as teclas do editor vão para ele. O browser não pode fazer nada com elas aqui (Ctrl+S, F5)
  const c = e.ctrlKey || e.metaKey;
  if (
    c
      ? /^Key[SWZYDCVAXP]$/.test(e.code) || (e.shiftKey && e.code === "KeyF") || e.code === "F5"
      : /^(F2|F5|F6|F8|Delete|End|Escape)$/.test(e.code) ||
        (e.altKey ? /^Digit[1-4]$/.test(e.code) : /^[qwerftygi137]$/i.test(e.key))
  ) {
    if (!(c && e.code === "F5")) e.preventDefault();
    vista.ao.tecla?.({
      code: e.code,
      key: e.key,
      ctrlKey: e.ctrlKey,
      shiftKey: e.shiftKey,
      altKey: e.altKey,
      metaKey: e.metaKey,
    });
  }
});
addEventListener("keyup", (e) => {
  v2j.tecla(e); // o Espaço, que faz a mão de andar na vista, tem de se largar
  teclas.delete(e.code);
  if (rato && (e.key === "Shift" || e.key === "Control"))
    rato[e.key === "Shift" ? "shift" : "ctrl"] = false;
});
addEventListener("blur", () => {
  teclas.clear();
});
function voar(dt) {
  if (gesto?.tipo !== "voar") return;
  const { f, r } = base();
  const v = voo * dt * (teclas.has("ShiftLeft") ? 3 : 1);
  const t = (a, b) => (teclas.has(a) ? 1 : 0) - (teclas.has(b) ? 1 : 0);
  const a = t("KeyW", "KeyS");
  const b = t("KeyD", "KeyA");
  const c = t("KeyE", "KeyQ");
  if (a || b || c) {
    gesto.mexeu += 5;
    orb.alvo = soma(soma(soma(orb.alvo, f, a * v), r, b * v), [0, 1, 0], c * v);
  }
}

// largar ficheiros do painel Ficheiros
const pontoLivre = (x, y) => {
  const r = raioDoRato(x, y);
  const a = apontar(r);
  if (a) return a.ponto;
  const q = noPlano(r, [0, 0, 0], [0, 1, 0]);
  return q && esc(menos(q, r.o), r.d) > 0 && norma(menos(q, r.o)) < orb.dist * 8
    ? q
    : [...orb.alvo];
};
// (os do computador. Os do painel Ficheiros largam-se numa camada do editor, que pergunta sitioEm: o browser não os deixa passar entre origens)
addEventListener("dragover", (e) => {
  if ([...e.dataTransfer.types].includes("Files")) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  }
});
addEventListener("drop", (e) => {
  e.preventDefault();
  if (e.dataTransfer.files.length)
    vista.ao.importar?.([...e.dataTransfer.files], vista.sitioEm(e.clientX, e.clientY));
});

// ---------- o que o editor pode pedir ----------
const comId = (no, dados, dentro) => {
  no._deDentro = !!dentro; // vem da cena de uma cópia: só tem número quando essa cópia está aberta
  if (dados?._id !== undefined && !dentro) {
    no._id = dados._id;
    nos.set(dados._id, no);
  }
};
/** @type {Set<number>} As cópias em que o rato escolhe os nós de dentro, e não a cópia inteira. */
let copiasAbertas = new Set();
/** Dá (ou tira) números aos nós que uma cópia traz da cena dela: "12>Corpo/Porta". */
function numerarDentro(copia, abrir) {
  const ver = (pai, principio) => {
    for (const no of pai.filhos) {
      if (!no._deDentro) continue;
      const caminho = principio + no.nome;
      const id = idDeDentro(copia._id, caminho);
      if (abrir) {
        no._id = id;
        nos.set(id, no);
      } else {
        delete no._id;
        nos.delete(id);
      }
      ver(no, caminho + "/");
    }
  };
  ver(copia, "");
}
const numerarAbertas = () => {
  for (const id of copiasAbertas) if (nos.has(id)) numerarDentro(nos.get(id), true);
};
/** O nó com este número. Um de dentro de uma cópia fechada também se encontra. */
function noDe(id) {
  const dentro = nos.has(id) ? null : partirId(id);
  if (!dentro) return nos.get(id);
  let no = nos.get(dentro.copia);
  for (const nome of dentro.caminho.split("/"))
    no = no?.filhos.find((filho) => filho._deDentro && filho.nome === nome);
  return no;
}
const falhas = [];
const tolera = (e, dados) => {
  falhas.push({ id: dados._id, erro: e.message });
};
const criar = (dados) => arvore.cenas.criar(semGuioes(dados), comId);
// no editor os guiões não correm (exceto gerar() num Gerador), e um ficheiro que falta não pode impedir de abrir a cena
function semGuioes(d) {
  const C_ = d.cena ? null : TIPOS.get(d.tipo ?? "No3D");
  const r = { ...d, guiao: C_?.gerador ? (d.guiao ?? null) : null, ligacoes: [] };
  if (d.cena) {
    if (!arvore.cenas.cenas.has(d.cena))
      return {
        tipo: "No3D",
        nome: d.nome,
        props: soLugar(d.props),
        _id: d._id,
        filhos: (d.filhos ?? []).map(semGuioes),
      };
    if (d.mudancas) r.mudancas = mudancasQueSePodemVer(d);
  } else if (d.props) {
    const p = (r.props = { ...d.props });
    if (!C_) return { ...r, tipo: "No3D", props: soLugar(p) };
    for (const [n, e] of Object.entries(esquemaDe(C_)))
      if (e.tipo === "recurso" && p[n] && !arvore.cenas.tem(p[n])) p[n] = "";
      else if (e.tipo === "materiais" && p[n]) p[n] = soLidos(p[n]);
  }
  if (d.filhos) r.filhos = d.filhos.map(semGuioes);
  return r;
}
/** O que uma cópia muda lá dentro, sem os guiões, que aqui não correm, nem os ficheiros que faltam. */
function mudancasQueSePodemVer(copia) {
  const lerRaiz = (ficheiro) => arvore.cenas.cenas.get(ficheiro)?.raiz;
  const vistas = {};
  for (const [caminho, { props }] of Object.entries(copia.mudancas)) {
    const { no } = C.seguirMontado?.({ cena: copia.cena }, caminho, lerRaiz) ?? {};
    if (!no || !props) continue;
    const montado = no.cena ? arvore.cenas.raizDe(no.cena) : no;
    const { tipo = "No3D" } = montado ?? {};
    vistas[caminho] = { props: semGuioes({ tipo, props }).props };
  }
  return vistas;
}
/** De uma tabela de materiais, os ficheiros que se conseguiram ler. */
const soLidos = (tabela) =>
  Object.fromEntries(
    Object.entries(tabela).filter(([, ficheiro]) => ficheiro && arvore.cenas.tem(ficheiro)),
  );
const soLugar = (p = {}) =>
  Object.fromEntries(
    ["pos", "rot", "escala", "visivel"].filter((k) => p[k] !== undefined).map((k) => [k, p[k]]),
  );
const acertar = () => {
  arvore._acabar();
};

function resumoGerados(lista, limite = { n: 0 }) {
  const saida = [];
  for (const n of lista ?? []) {
    if (limite.n >= 1500) break;
    limite.n++;
    const tipo = n.constructor?.name ?? "No";
    const props = {};
    for (const [k, e] of Object.entries(esquemaDe(n.constructor))) {
      if (
        k === "pos" ||
        k === "rot" ||
        k === "escala" ||
        k === "visivel" ||
        e.tipo === "animacoes" ||
        e.tipo === "grafo" ||
        e.tipo === "materiais"
      )
        continue;
      if (JSON.stringify(n[k]) !== JSON.stringify(e.valor))
        props[k] = Array.isArray(n[k]) ? [...n[k]] : n[k];
    }
    saida.push({
      nome: n.nome,
      tipo,
      ...(n.pos ? { pos: [...n.pos], rot: [...n.rot], escala: [...n.escala] } : null),
      ...(Object.keys(props).length ? { props } : null),
      ...(n.filhos?.length ? { filhos: resumoGerados(n.filhos, limite) } : null),
    });
  }
  return saida;
}
arvore._aoGerador = (no, estado, erro) => {
  if (no._id === undefined) return;
  vista.ao.gerador?.(no._id, {
    estado,
    erro: erro ?? null,
    filhos: estado === "pronto" ? resumoGerados(no._gerados) : [],
  });
};

// ---------- a linha do tempo de um Animador: vê-se na cena sem a mudar ----------
// ---------- um movimento ainda por juntar, visto num boneco (painel Movimentos) ----------
// Só muda o modelo desenhado: a cena e o ficheiro ficam como estavam. Se o nó se refizer, o movimento volta a pôr-se sozinho.
const ENSAIO = "(a ver)";
let ensaio = null; // { id, clip, t, toca, ciclo, velocidade }
function porEnsaio(dt) {
  const n = nos.get(ensaio.id);
  const m = n?.modelo;
  if (!n) {
    ensaio = null;
    return vista.ao.ensaio?.(null, false);
  }
  if (!m) return; // o ficheiro ainda está a chegar
  if (m.gltf.animacoes[ENSAIO] !== ensaio.clip) m.juntarAnimacao(ENSAIO, ensaio.clip);
  if (ensaio.toca) {
    const d = ensaio.clip.duracao;
    ensaio.t += dt * ensaio.velocidade;
    if (ensaio.t >= d) {
      ensaio.t = ensaio.ciclo && d > 0 ? ensaio.t % d : d;
      ensaio.toca = ensaio.ciclo;
    }
    vista.ao.ensaio?.(ensaio.t, ensaio.toca);
  }
  m.camadas.clear();
  m.pose(ENSAIO, ensaio.t, { ciclo: false });
}

let previa = null; // { id, nome, t, antes: nó → (propriedade → valor que a cena tem), clips: modelos postos numa pose, toca: { fase } }
const copiaDe = (v) => (Array.isArray(v) ? [...v] : v);
const refazerModelo = (n) => {
  if (!n.modelo) n.parar?.(); // um sprite sem animação de começo volta ao quadro que a cena diz
  n.desconstruir();
  n.construir();
  n._refeito();
};
const provaEstados = provaDeEstados({
  obter: (id) => nos.get(id),
  refazerModelo,
  avisar: (onde) => vista.ao.estados?.(onde),
});
const poses = new EditorDePoses({
  obter: (id) => nos.get(id),
  refazerModelo,
  ossosDe,
  multiplicar,
  avisar: (estado) => vista.ao.poses?.(estado),
});
/** Volta a pôr o que a cena tem. serve: só nestes (nó, propriedade). */
function reporPrevia(serve = () => true) {
  const ha = (n) => n.arvore && !n.libertado;
  for (const [n, m] of previa.antes)
    for (const [prop, v] of m)
      if (serve(n, prop)) {
        m.delete(prop);
        if (ha(n)) C.porProp(n, prop, v);
      }
  for (const n of previa.clips)
    if (serve(n, null)) {
      previa.clips.delete(n);
      if (ha(n)) refazerModelo(n);
    }
}
function mostrarPrevia(t) {
  const p = previa;
  const a = nos.get(p.id);
  const tocados = new Map();
  if (!a?.animacoes?.[p.nome]) {
    reporPrevia();
    previa = null;
    return null;
  }
  p.t = t;
  const l = C.mostrarInstante(a, p.nome, t, (n, prop) => {
    if (!tocados.has(n)) tocados.set(n, new Set());
    tocados.get(n).add(prop);
    if (prop === null) return p.clips.add(n);
    if (!p.antes.has(n)) p.antes.set(n, new Map());
    if (!p.antes.get(n).has(prop)) p.antes.get(n).set(prop, copiaDe(n[prop]));
  });
  for (const x of l) if (x?.clip === false) tocados.get(x.no).delete(null); // antes do primeiro clip: o modelo está como na cena
  reporPrevia((n, prop) => !tocados.get(n)?.has(prop));
  return { t, valores: l.map((x) => copiaDe(x?.valor)), falta: l.map((x) => !x) };
}
function avancarPrevia(dt) {
  const a = nos.get(previa.id);
  const an = a?.animacoes?.[previa.nome];
  const k = previa.toca;
  if (!an) {
    previa.toca = null;
    return vista.ao.instante?.(null, false);
  }
  const D = an.duracao;
  const ciclo = an.ciclo ?? "nao";
  const total = ciclo === "vaivem" ? 2 * D : D;
  k.fase += dt * a.velocidade;
  let fim = false;
  if (ciclo === "nao") {
    fim = a.velocidade < 0 ? k.fase <= 0 : k.fase >= D;
    k.fase = Math.max(0, Math.min(D, k.fase));
  } else k.fase = ((k.fase % total) + total) % total;
  if (fim) previa.toca = null;
  vista.ao.instante?.(mostrarPrevia(k.fase > D ? 2 * D - k.fase : k.fase), !fim);
}

const donoDoFluem = (K) => {
  let p = K.prototype;
  while (p && !Object.hasOwn(p, "fluem")) p = Object.getPrototypeOf(p);
  return p ?? {};
};
Object.assign(vista, {
  /** Os tipos de nó deste projeto, para o Inspetor e para o menu «Juntar nó». */
  tipos() {
    return {
      tipos: Object.fromEntries(
        [...TIPOS].map(([n, K]) => [
          n,
          {
            props: esquemaDe(K),
            sinais: sinaisDe(K),
            descricao: K.descricao ?? "",
            fisico: !!K.fisico,
            gerador: !!K.gerador,
            marca: K.marca,
            interface: !!K.interface,
            folha: !!K.folha,
            fluem:
              !!K.interface &&
              !!Object.getOwnPropertyDescriptor(donoDoFluem(K), "fluem")?.get.call({}),
            espaco: K.prototype instanceof C.No3D || K === C.No3D,
            doisD: K.prototype instanceof C.No2D || K === C.No2D,
            prontos: K.prontos,
          },
        ]),
      ),
      grupos: GRUPOS_DE_TIPOS,
      tema: C.TEMA ?? null,
      material: C.MATERIAL ?? null,
      mudaDentro: !!C.seguirMontado, // o motor deste jogo já sabe mudar os nós de dentro de uma cópia
    };
  },
  /** O que se pode escrever num guião com este motor, para o editor de código completar (ver api-motor.js). */
  async api() {
    const { apiDoMotor } = await import("./api-motor.js");
    const ler = async (f) => {
      const r = await fetch(new URL("./motor/" + f, document.baseURI));
      if (!r.ok) throw new Error(f);
      return r.text();
    };
    return {
      ...(await apiDoMotor({ jogo, arvore, TIPOS, Guiao, ler })),
      acoes: [...(jogo.input.acoes ?? Object.keys(jogo.input.mapa ?? {}))],
    };
  },
  async guiao(ficheiro) {
    const m = await import(new URL(ficheiro, document.baseURI).href + "?v=" + Date.now());
    const K = m.default;
    if (typeof K !== "function") throw new Error("falta «export default class extends Guiao»");
    const base_ = new Set(["constructor", "pronto", "atualizar", "desenhar", "sair"]);
    return {
      props: esquemaDoGuiao(K),
      sinais: K.sinais ?? [],
      metodos: Object.getOwnPropertyNames(K.prototype).filter(
        (n) =>
          !base_.has(n) &&
          typeof Object.getOwnPropertyDescriptor(K.prototype, n).value === "function",
      ),
      guiao: K.prototype instanceof Guiao,
    };
  },
  /** Mostra a cena como esta animação a deixa no instante t. Devolve { t, valores, falta }, por pista. Sem id, a cena volta ao que é. */
  instante(id = null, nome = "", t = 0) {
    if (previa && (previa.id !== id || previa.nome !== nome)) {
      reporPrevia();
      previa = null;
    }
    if (id === null || !C.mostrarInstante) return null;
    previa ??= { id, nome, t, antes: new Map(), clips: new Set(), toca: null };
    previa.toca = null;
    return mostrarPrevia(t);
  },
  /** Toca-a a partir de t. A vista avisa em cada fotograma: ao.instante({ t, valores, falta }, aTocar). */
  tocarLinha(id, nome, t) {
    if (!vista.instante(id, nome, t)) return;
    const n = nos.get(id);
    const D = n.animacoes[nome].duracao;
    previa.toca = { fase: n.velocidade >= 0 && t >= D ? 0 : n.velocidade < 0 && t <= 0 ? D : t };
  },
  /** Pontos de uma curva, para a desenhar. */
  ossos(id) {
    const m = nos.get(id)?.modelo;
    if (!m) throw new Error("o modelo não está na cena");
    return ossosDe(m.gltf);
  },
  /** Mostra num Modelo um movimento lido de um .glb (ArrayBuffer), sem o juntar. Sem id, o modelo volta ao que é. */
  async ensaiar(id = null, dados = null, { ciclo = true, velocidade = 1 } = {}) {
    const era = ensaio && nos.get(ensaio.id);
    if (id === null) {
      ensaio = null;
      if (era?.modelo) refazerModelo(era);
      return;
    }
    const fonte = await interpretarGltf(dados);
    const n = nos.get(id);
    if (!n?.modelo) throw new Error("o modelo não está na cena");
    if (era && era !== n && era.modelo) refazerModelo(era);
    const { clip, ossos } = porNoEsqueleto(n.modelo.gltf, fonte);
    ensaio = { id, clip, t: 0, toca: true, ciclo, velocidade };
    porEnsaio(0);
    return { duracao: clip.duracao, ossos };
  },
  /**
   * Editar a animação de um Modelo: um método do EditorDePoses.
   * @param {string} qual
   * @param {...unknown} dados
   */
  poses(qual, ...dados) {
    if (qual === "abrir") {
      if (ensaio) vista.ensaiar(null);
      provaEstados.parar();
    }
    return poses[qual](...dados);
  },
  /**
   * As animações de um .glb e os ossos dele. Sem esqueleto, as peças servem de ossos.
   * @param {string} ficheiro
   * @returns {Promise<{ animacoes: string[], ossos: string[] }>}
   */
  async animacoesEOssos(ficheiro) {
    const modelo = await arvore.cenas.ler(ficheiro).catch(() => null);
    if (!modelo) return { animacoes: [], ossos: [] };
    const ossos = modelo.peles.length ? ossosDe(modelo) : modelo.nos.map(({ nome }) => nome);
    return { animacoes: Object.keys(modelo.animacoes), ossos: ossos.filter(Boolean) };
  },
  /** Experimenta uma ArvoreDeAnimacao com valores à mão. Sem id, para. */
  provarEstados(id = null) {
    if (id === null) return provaEstados.parar();
    if (ensaio) vista.ensaiar(null);
    provaEstados.comecar(id);
  },
  /** Onde está o anel mais à vista, para os testes o arrastarem. */
  anel: () => giz?.partesG.find(({ a, b }) => a && b) ?? null,
  valorDaProva: (nome, valor) => provaEstados.porValor(nome, valor),
  irNaProva: (estado, camada) => provaEstados.ir(estado, camada),
  /** O que está mal num grafo, ou "". */
  erroNoGrafo: (grafo) => C.erroNoGrafo?.(grafo) ?? "",
  /** Um grafo já feito, pelos nomes das animações. */
  grafoPronto: (animacoes, passo) => C.grafoPronto?.(animacoes, passo) ?? null,
  /** O que uma árvore já sabe por estar num Personagem: { nome: explicação }. */
  valoresDoPersonagem: () => C.DO_PERSONAGEM ?? {},
  ensaioEm(t, toca, velocidade = 1) {
    if (!ensaio) return;
    if (t !== null) ensaio.t = t;
    else if (toca && ensaio.t >= ensaio.clip.duracao) ensaio.t = 0;
    Object.assign(ensaio, { toca, velocidade });
    porEnsaio(0);
  },
  curva: (c, n = 32) => Array.from({ length: n + 1 }, (_, i) => +C.pelaCurva(c, i / n).toFixed(4)),
  /**
   * Os materiais de um .glb. Os que não se conseguem ler dão uma lista vazia.
   * @param {string} ficheiro
   * @returns {Promise<{ nome: string, comImagem: boolean }[]>}
   */
  async materiaisDoModelo(ficheiro) {
    const modelo = await arvore.cenas.ler(ficheiro).catch(() => null);
    const materiais = new Map();
    for (const { material } of modelo?.malhas.flat() ?? []) {
      const { nome, imagem, imagemNormais, imagemRugosidade } = material;
      const comImagem = !!(imagem || imagemNormais || imagemRugosidade);
      if (!materiais.has(nome)) materiais.set(nome, { nome, comImagem });
    }
    return [...materiais.values()];
  },
  /**
   * As formas («shape keys») de um .glb, e o peso com que o ficheiro as deixa.
   * @param {string} ficheiro
   * @returns {Promise<Record<string, number>>}
   */
  async formasDoModelo(ficheiro) {
    const modelo = await arvore.cenas.ler(ficheiro).catch(() => null);
    const pesos = {};
    for (const { formas } of modelo?.nos ?? []) {
      formas?.nomes.forEach((nome, i) => (pesos[nome] ??= formas.pesos[i]));
    }
    return pesos;
  },
  async animacoes(ficheiro) {
    try {
      return Object.keys((await arvore.cenas.ler(ficheiro)).animacoes);
    } catch {
      return [];
    }
  },
  /** Mostra uma cena inteira. dados: a raiz, com um _id em cada nó. sos: os nós que ficam isolados, se ainda existirem. */
  async montar(dados, sos = null) {
    const vez = ++montagem;
    falhas.length = 0;
    await arvore.cenas.preparar(dados, [], tolera);
    if (vez !== montagem) return null;
    const era = previa;
    previa = null; // os nós que ela mudou vão desaparecer
    raiz?._destruir();
    nos.clear();
    raiz = criar(dados);
    arvore.raiz.juntar(raiz);
    arvore.cena = raiz;
    numerarAbertas();
    acertar();
    if (era && nos.has(era.id)) {
      previa = { ...era, antes: new Map(), clips: new Set(), toca: null };
      mostrarPrevia(era.t);
    }
    v2.entrar(raiz);
    v2j.entrar(raiz);
    vista.isolar(sos);
    return [...falhas];
  },
  async juntar(paiId, dados) {
    falhas.length = 0;
    const vez = montagem;
    await arvore.cenas.preparar(dados, [], tolera);
    const pai = nos.get(paiId);
    if (vez !== montagem || !pai || nos.has(dados._id)) return [];
    pai.juntar(criar(dados));
    numerarAbertas();
    acertar();
    if (isolados && !isolado(nos.get(dados._id))) vista.isolar([...isolados, dados._id]); // um nó acabado de juntar tem de se ver
    return [...falhas];
  },
  tirar(id) {
    const n = nos.get(id);
    if (!n || n === raiz) return;
    const esquece = (k) => {
      if (k._id !== undefined) nos.delete(k._id);
      k.filhos.forEach(esquece);
    };
    esquece(n);
    n._destruir();
    if (isolados) vista.isolar(isolados);
  },
  /** ids: as cópias em que se mexe nos nós de dentro. As outras escolhem-se inteiras. */
  abrirCopias(ids) {
    for (const id of copiasAbertas)
      if (!ids.includes(id) && nos.has(id)) numerarDentro(nos.get(id), false);
    copiasAbertas = new Set(ids);
    numerarAbertas();
  },
  async definir(id, nome, valor) {
    const n = noDe(id);
    if (!n) return;
    if (valor === undefined) valor = structuredClone(esquemaDe(n.constructor)[nome]?.valor);
    const e = esquemaDe(n.constructor)[nome];
    if (!e) return;
    if (e.tipo === "recurso" && valor) {
      try {
        await arvore.cenas.ler(valor);
      } catch (x) {
        console.error(x.message);
        valor = "";
      }
      if (!n.arvore) return;
    }
    if (e.tipo === "materiais") {
      const ler = (ficheiro) =>
        arvore.cenas.ler(ficheiro).catch((erro) => console.error(erro.message));
      await Promise.all(Object.values(valor).filter(Boolean).map(ler));
      valor = soLidos(valor);
    }
    if (nome === "animacoes" && C.Animador && n instanceof C.Animador)
      for (const f of C.Animador.recursos({ animacoes: valor }))
        try {
          await arvore.cenas.ler(f);
        } catch (x) {
          console.error(x.message);
        }
    if (!n.arvore) return;
    if (nome === "escultura" && n instanceof C.Terreno && valor && n._enviados) {
      // é o ficheiro que nasceu desta própria escultura: o terreno já está assim
      const i = n._enviados.indexOf(esculturas.get(valor));
      if (i >= 0) {
        n._enviados.splice(0, i + 1);
        n.escultura = valor;
        return;
      }
    }
    const guardado = previa?.antes.get(n);
    if (guardado?.has(nome)) guardado.set(nome, copiaDe(valor));
    provaEstados.mudouNaCena(n, nome, valor);
    n.definir(nome, valor);
    if (previa && (id === previa.id || previa.clips.has(n))) mostrarPrevia(previa.t);
    if (n instanceof C.Terreno) for (const d of arvore.raiz.filhos) refazerDispersoes(d);
  },
  nome(id, nome) {
    const n = nos.get(id);
    if (n) {
      n.nome = nome;
      n.pai?._filhosMudaram?.();
    }
  }, // os separadores mostram os nomes dos filhos
  async guiaoMudou(id, guiao) {
    const n = noDe(id);
    if (!n?.constructor.gerador) return;
    if (!guiao?.ficheiro) {
      n.guiao = null;
      return n.regerar?.();
    }
    try {
      arvore.cenas.esquecer(guiao.ficheiro);
      arvore.cenas.versao = Date.now().toString(36);
      const G = await arvore.cenas.guiao(guiao.ficheiro);
      if (!n.arvore) return;
      const g = (n.guiao = new G(n));
      g.ficheiro = guiao.ficheiro;
      for (const [k, e] of Object.entries(esquemaDoGuiao(G))) {
        const v = guiao.props?.[k] ?? e.valor;
        g[k] = Array.isArray(v) ? [...v] : v;
      }
      n.regerar?.();
    } catch (e) {
      console.error(e.message);
      arvore._aoGerador?.(n, "erro", e.message);
    }
  },
  regerar(id) {
    const n = nos.get(id);
    return n?.regerar ? n.regerar() : null;
  },
  focarGerado(id, caminho) {
    let n = nos.get(id);
    if (!n) return;
    for (const parte of String(caminho ?? "")
      .split("/")
      .filter(Boolean))
      n = (n.filhos ?? []).find((f) => f._gerado && f.nome === parte);
    if (!n) return;
    porCamara = null;
    const l = limitesDe(n);
    const c = l ? soma(l[0], menos(l[1], l[0]), 0.5) : (n.mundo ?? [0, 0, 0]);
    const r = l ? Math.max(0.6, norma(menos(l[1], l[0])) / 2) : 2;
    destino = { ...destino, alvo: c, dist: r * 2.3 };
  },
  /** Os filhos de um nó passam a ter esta ordem (na interface, a ordem na árvore é a ordem no ecrã). */
  ordem(paiId, ids) {
    const p = nos.get(paiId);
    if (!p) return;
    const onde = (n) => {
      const i = ids.indexOf(n._id);
      return n._id === undefined || i < 0 ? -1 : i;
    };
    p.filhos.sort((a, b) => onde(a) - onde(b));
    for (const f of [...p.filhos].reverse()) f._encaixar?.(); // do fim para o princípio: cada um fica antes de um que já está no sítio
  },
  /** Cenas de interface: { qual: "pc" | "deitado" | "alto" | "tablet", todos: ver os quatro ao mesmo tempo }. */
  aparelho: (o) => v2.aparelho(o),
  /** Um tema mudou no Inspetor: vê-se já, antes de o ficheiro estar gravado. */
  porTema(ficheiro, tema) {
    arvore.cenas._valores.set(ficheiro, tema);
    for (const n of nos.values()) if (n.tema === ficheiro) n._vestir?.();
    v2.sujar();
  },
  /** Liga o pincel do terreno: { id, modo, raio, forca, suave, tinta }. null desliga-o. */
  pincel(o) {
    if (!o) return largarPincel();
    if (!nos.get(o.id)?.raio) return;
    pincel = { modo: "subir", raio: 5, forca: 0.4, suave: 0.7, tinta: null, ...o };
    canvas.style.cursor = "crosshair";
  },
  /** O pincel dos mosaicos de um Mapa2D: { id, ferramenta, letra }. null larga-o. */
  pincelDoMapa: (escolha) => v2j.pincelDoMapa(escolha),
  /** As letras de um Mapa2D, para a paleta, e o que está mal no tileset. propriedades: as do nó, já com as de origem. */
  letrasDoMapa: (propriedades) => C.letrasDoMapa?.(propriedades) ?? null,
  /** A propriedade «mosaicos» com o mosaico de uma letra trocado, junto ou tirado (null). */
  comMosaico: (texto, letra, mosaico) => C.comMosaico(texto, letra, mosaico),
  /** Uma pincelada que cobre o terreno todo. */
  esculpirTudo(id, o) {
    const n = nos.get(id);
    if (!n?.dados) return;
    const [x, , z] = n.mundo;
    if (
      n.esculpir(x, z, {
        raio: n.tamanho * 2 * Math.max(...n.escala.map(Math.abs), 1),
        suave: 0,
        ...o,
      })
    )
      esculpido(n, NOMES_DO_PINCEL[o.modo]);
  },
  /** O ficheiro de uma escultura mudou no editor (gravado, desfeito): os terrenos que o usam ficam iguais a ele. */
  porEscultura(ficheiro, texto) {
    const v = JSON.parse(texto);
    esculturas.set(ficheiro, texto);
    arvore.cenas._valores.set(ficheiro, v);
    arvore.cenas._aLer.set(ficheiro, Promise.resolve(v));
    for (const n of nos.values())
      if (n instanceof C.Terreno && n.escultura === ficheiro && n.porEscultura) {
        const i = n._enviados?.indexOf(texto) ?? -1;
        if (i >= 0) {
          n._enviados.splice(0, i + 1);
          continue;
        }
        n.porEscultura(v);
        delete n.geo._cx;
        acertar();
        for (const d of arvore.raiz.filhos) refazerDispersoes(d);
      }
  },
  /** Um material partilhado mudou no Inspetor: todas as peças que o usam mudam já. */
  porMaterial: (ficheiro, m) => arvore.mudarMaterial?.(ficheiro, m),
  /** Mostra os botões como ficam: "" | "cima" | "premido" | "desligado". */
  estadoDosBotoes(e) {
    for (const b of document.querySelectorAll(".ui-botao"))
      for (const x of ["cima", "premido", "desligado"]) b.classList.toggle("uc-" + x, x === e);
  },
  escolher(ids) {
    if (pincel && !ids.includes(pincel.id)) largarPincel();
    escolhidos = ids.filter((i) => nos.has(i));
    sobre = null;
    v2.escolher(escolhidos);
    v2j.escolher(escolhidos);
  },
  ferramenta(f) {
    largarPincel();
    v2j.ferramenta(f);
    ferramenta = f;
  },
  espaco(l) {
    local = l;
  },
  encaixar(v, p) {
    encaixe = v;
    Object.assign(passos, p);
  },
  mostrar(o) {
    if ("grelha" in o) comGrelha = o.grelha;
    if ("marcas" in o) comMarcas = o.marcas;
  },
  /** Como se desenha: { modo: "arame" | "solido" | "textura" | "completo", sem: ["sombras", "nevoa", "particulas", "acabamento", "luzes", "interface"] }. */
  verComo({ modo = "completo", sem = [] } = {}) {
    if (!["arame", "solido", "textura", "completo"].includes(modo))
      throw new Error(
        `modo de vista desconhecido: «${modo}». Há: arame, solido, textura, completo`,
      );
    const mau = sem.find((s) => !PARTES.includes(s));
    if (mau) throw new Error(`não sei tirar «${mau}» da vista. Há: ${PARTES.join(", ")}`);
    // a vista corre com o motor do próprio projeto, que pode ser de antes disto
    if (
      !("modo" in render) &&
      (modo !== "completo" || sem.includes("particulas") || sem.includes("acabamento"))
    )
      throw new Error(
        "o motor deste projeto é antigo e não tem os modos de vista. Menu Projeto, Atualizar o motor",
      );
    if ("modo" in render) {
      render.modo = modo === "completo" ? null : modo;
      render.acabamento = !sem.includes("acabamento");
    }
    semPartes = new Set(sem);
    document.body.classList.toggle("sem-interface", semPartes.has("interface"));
  },
  // lado() diz para onde se roda e focar() para onde se vai: cada um junta a sua parte ao destino, e podem vir por qualquer ordem
  lado(k) {
    const [v, s] = LADOS[k];
    porCamara = null;
    orb.orto = true;
    destino = {
      ...destino,
      volta: orb.volta + ((((v - orb.volta) % 360) + 540) % 360) - 180,
      subida: s,
    };
  },
  perspetiva() {
    orb.orto = false;
  },
  visaoIa({ etiquetas = false, colisoes = false } = {}) {
    comEtiquetas = !!etiquetas;
    todasColisoes = !!colisoes;
  },
  camaraEm({ de, para = [0, 0, 0] } = {}) {
    if (!Array.isArray(de) || de.length < 3) throw new Error("camara.de precisa de [x, y, z]");
    const alvo = Array.isArray(para) && para.length >= 3 ? para : [0, 0, 0];
    const vec = menos(de, alvo);
    const dist = Math.max(0.2, norma(vec));
    const sy = Math.max(-1, Math.min(1, vec[1] / dist));
    porCamara = null;
    destino = null;
    orb.orto = false;
    orb.alvo = [alvo[0], alvo[1], alvo[2]];
    orb.dist = dist;
    orb.subida = Math.max(-89, Math.min(89, (Math.asin(sy) * 180) / Math.PI));
    orb.volta = (Math.atan2(vec[0], vec[2]) * 180) / Math.PI;
    porCam();
  },
  mapaEspacial({ no: filtroNo = null, pertoDe = null, limite = 80 } = {}) {
    const arr = (v) => v.map((x) => +Number(x).toFixed(2));
    if (!raiz) return { modo: "vazio", nos: [], alertas: { flutuando: [], sobrepostos: [], foraDaCamara: [] } };
    const eh2d = !!v2j.ativo;
    const terrenoNo = !eh2d ? arvore.grupo("_terreno")[0] : null;
    const w = canvas.clientWidth || innerWidth;
    const h = canvas.clientHeight || innerHeight;
    let camJogo = null;
    const acharCam = (n) => {
      if (camJogo) return;
      if ((n instanceof C.Camara || n instanceof C.Camara2D) && n.ativa !== false && (n.canto ?? "nenhum") === "nenhum")
        camJogo = n;
      for (const f of n.filhos) acharCam(f);
    };
    acharCam(raiz);
    const camRef = camJogo?.matriz ? camJogo : null;
    const camPos = camRef ? camRef.mundo : cam.pos;
    const naCam = (pontoMundo) => {
      if (eh2d) return true;
      const p = ecra(pontoMundo);
      return !!p && p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= h;
    };
    const IGNORA_FLUTUAR = new Set([
      "No3D",
      "Sol",
      "Ambiente",
      "Camara",
      "LuzPonto",
      "LuzFoco",
      "Terreno",
      "Agua",
      "Particulas",
      "Som",
      "Animador",
      "ArvoreDeAnimacao",
      "SondaDeReflexo",
      "Vento",
      "Area",
      "Relva",
      "MultiMalha",
      "Dispersao",
      "Caminho3D",
    ]);
    const IGNORA_SOBREPOR = new Set([
      "No3D",
      "Terreno",
      "Agua",
      "Relva",
      "MultiMalha",
      "Dispersao",
      "Area",
      "Particulas",
      "Decalque",
      "Ambiente",
      "Sol",
      "Camara",
      "LuzPonto",
      "LuzFoco",
      "Som",
    ]);
    const todos = [];
    const percorre = (n, caminhoPai) => {
      const caminho = caminhoPai ? `${caminhoPai}/${n.nome}` : n.nome;
      const tipo = n.constructor?.name ?? "No";
      const pos = eh2d ? (n.mundo2d ? [n.mundo2d.x, n.mundo2d.y, 0] : [0, 0, 0]) : n.matriz ? n.mundo : [0, 0, 0];
      const lim = !eh2d && n !== raiz ? limitesDe(n, true) : null;
      const caixa = lim
        ? {
            min: arr(lim[0]),
            max: arr(lim[1]),
            centro: arr([(lim[0][0] + lim[1][0]) * 0.5, (lim[0][1] + lim[1][1]) * 0.5, (lim[0][2] + lim[1][2]) * 0.5]),
            tamanho: arr([lim[1][0] - lim[0][0], lim[1][1] - lim[0][1], lim[1][2] - lim[0][2]]),
          }
        : null;
      let chaoY = null;
      if (!eh2d && terrenoNo?.alturaEm) {
        const cx = caixa ? caixa.centro[0] : pos[0];
        const cz = caixa ? caixa.centro[2] : pos[2];
        const alt = terrenoNo.alturaEm(cx, cz);
        if (Number.isFinite(alt)) chaoY = +alt.toFixed(2);
      }
      const distCamara = +Math.hypot(pos[0] - camPos[0], pos[1] - camPos[1], pos[2] - camPos[2]).toFixed(2);
      const visCam = caixa
        ? naCam(caixa.centro) || naCam(caixa.min) || naCam(caixa.max)
        : naCam(pos);
      todos.push({
        id: n._id,
        noRef: n,
        caminho,
        nome: n.nome,
        tipo,
        pos: eh2d ? arr([pos[0], pos[1]]) : arr(pos),
        rot: Array.isArray(n.rot) ? arr(n.rot) : typeof n.rot === "number" ? +n.rot.toFixed(1) : undefined,
        escala: Array.isArray(n.escala) ? arr(n.escala) : undefined,
        caixa,
        chaoY,
        distCamara,
        naCamara: visCam,
        colisor: !!n.constructor?.fisico,
        visivel: n.visivel !== false,
        nota: typeof n.nota === "string" && n.nota.trim() ? n.nota.trim() : undefined,
      });
      for (const f of n.filhos) percorre(f, caminho);
    };
    percorre(raiz, "");
    const eAncestral = (a, b) => a.startsWith(b + "/") || b.startsWith(a + "/");
    const solidos = todos.filter((x) => x.caixa && x.visivel && !IGNORA_SOBREPOR.has(x.tipo));
    const flutuando = [];
    const sobrepostos = [];
    const foraDaCamara = [];
    if (!eh2d) {
      for (const item of todos) {
        if (!item.caixa || !item.visivel || IGNORA_FLUTUAR.has(item.tipo)) continue;
        let chaoRef = item.chaoY;
        const cx = item.caixa.centro[0];
        const cz = item.caixa.centro[2];
        for (const outro of solidos) {
          if (outro === item || eAncestral(item.caminho, outro.caminho)) continue;
          const om = outro.caixa;
          if (cx >= om.min[0] - 0.1 && cx <= om.max[0] + 0.1 && cz >= om.min[2] - 0.1 && cz <= om.max[2] + 0.1) {
            if (om.max[1] <= item.caixa.min[1] + 0.15 && (chaoRef === null || om.max[1] > chaoRef)) {
              chaoRef = om.max[1];
            }
          }
        }
        const alturaChao = chaoRef !== null ? +(item.caixa.min[1] - chaoRef).toFixed(2) : null;
        item.alturaDoChao = alturaChao;
        if (alturaChao !== null && alturaChao > 0.35) {
          flutuando.push({ caminho: item.caminho, tipo: item.tipo, acimaDoChao: alturaChao, chaoY: chaoRef });
        }
        if (!item.naCamara && item.caminho.split("/").length <= 2) {
          foraDaCamara.push(item.caminho);
        }
      }
      for (let i = 0; i < solidos.length && sobrepostos.length < 15; i++) {
        const a = solidos[i];
        for (let j = i + 1; j < solidos.length && sobrepostos.length < 15; j++) {
          const b = solidos[j];
          if (eAncestral(a.caminho, b.caminho)) continue;
          const ox = Math.min(a.caixa.max[0], b.caixa.max[0]) - Math.max(a.caixa.min[0], b.caixa.min[0]);
          const oy = Math.min(a.caixa.max[1], b.caixa.max[1]) - Math.max(a.caixa.min[1], b.caixa.min[1]);
          const oz = Math.min(a.caixa.max[2], b.caixa.max[2]) - Math.max(a.caixa.min[2], b.caixa.min[2]);
          if (ox > 0.15 && oy > 0.15 && oz > 0.15) {
            sobrepostos.push({
              a: a.caminho,
              b: b.caminho,
              penetracao: arr([ox, oy, oz]),
            });
          }
        }
      }
    }
    let filtrados = todos.slice(1);
    if (filtroNo) {
      const alvo = String(filtroNo).replace(/^\/+/, "");
      filtrados = filtrados.filter((x) => {
        const semRaiz = x.caminho.replace(/^[^/]+\//, "");
        return semRaiz === alvo || semRaiz.startsWith(alvo + "/") || x.nome === alvo;
      });
    }
    if (pertoDe?.pos) {
      const p0 = pertoDe.pos;
      const raio = Number(pertoDe.raio) || 10;
      filtrados = filtrados
        .map((x) => ({
          ...x,
          distAlvo: +Math.hypot(
            (x.pos[0] ?? 0) - (p0[0] ?? 0),
            (x.pos[1] ?? 0) - (p0[1] ?? 0),
            (x.pos[2] ?? 0) - (p0[2] ?? 0),
          ).toFixed(2),
        }))
        .filter((x) => x.distAlvo <= raio)
        .sort((a, b) => a.distAlvo - b.distAlvo);
    }
    const maxN = Math.max(1, Math.min(300, Number(limite) || 80));
    const limScene = !eh2d ? limitesDe(raiz) : null;
    return {
      modo: eh2d ? "2d" : "3d",
      totalNos: todos.length,
      camaraAtiva: camRef ? { nome: camRef.nome, pos: arr(camPos) } : { nome: "editor", pos: arr(camPos) },
      limitesCena: limScene ? { min: arr(limScene[0]), max: arr(limScene[1]) } : null,
      nos: filtrados.slice(0, maxN).map(({ noRef, id, ...resto }) => resto),
      cortados: Math.max(0, filtrados.length - maxN),
      alertas: {
        flutuando: flutuando.slice(0, 15),
        sobrepostos: sobrepostos.slice(0, 15),
        foraDaCamara: foraDaCamara.slice(0, 15),
      },
    };
  },
  pelaCamara(id) {
    if (porCamara && !id) {
      const n = nos.get(porCamara);
      if (n) {
        const p = n.mundo;
        const f = n.frente;
        orb.alvo = soma(p, f, orb.dist);
        orb.volta = (Math.atan2(-f[0], -f[2]) * 180) / Math.PI;
        orb.subida = (Math.asin(-f[1]) * 180) / Math.PI;
      }
    }
    if (v2j.ativo) {
      v2j.pelaCamara(id);
      porCamara = id;
      vista.ao.camara?.(id);
      return;
    }
    porCamara = id;
    vista.ao.camara?.(id);
  },
  focar(id) {
    if (v2.ativo) return v2.enquadrar(nos.has(id) && nos.get(id) !== raiz ? nos.get(id) : null);
    if (v2j.ativo) return v2j.enquadrar(nos.has(id) && nos.get(id) !== raiz ? nos.get(id) : null);
    const n = nos.get(id) ?? (isolados ? nos.get(isolados[0]) : raiz);
    if (!n) return;
    porCamara = null;
    let l =
      !nos.has(id) && isolados
        ? limitesDeVarios(isolados.map((i) => nos.get(i)))
        : (limitesDe(n) ?? (n === raiz ? limitesDoDesenho() : null));
    if (l && n === raiz) l = [l[0].map((v) => Math.max(v, -60)), l[1].map((v) => Math.min(v, 60))];
    const c = l ? soma(l[0], menos(l[1], l[0]), 0.5) : (n.mundo ?? [0, 0, 0]);
    const r = l ? Math.max(0.6, norma(menos(l[1], l[0])) / 2) : 2;
    destino = { ...destino, alvo: c, dist: r * 2.3 };
  },
  /** Mostra só estes nós (um id ou uma lista), com os filhos e as luzes da cena. null mostra tudo. */
  isolar(ids = null) {
    const l = (Array.isArray(ids) ? ids : [ids]).filter((i) => nos.has(i));
    isolados = l.length && !l.includes(raiz?._id) ? l : null;
    v2j.isolar(isolados);
    aplicarEscondidosEditorUi();
    vista.ao.isolou?.(isolados && [...isolados]);
  },
  /** Esconde estes nós só na vista do editor (não muda o ficheiro da cena). */
  esconderEditor(ids = []) {
    escondidosEditor = new Set(ids ?? []);
    aplicarEscondidosEditorUi();
  },
  /** Para tirar imagens: espera que os nós que se montam aos poucos acabem, enquadra outra vez e vai já para lá, sem animação. */
  async assentar(id = null, ms = 10000) {
    if (v2.ativo) {
      await document.fonts.ready;
      await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
      if (id) v2.enquadrar(nos.get(id));
      return;
    }
    if (v2j.ativo) {
      if (id) v2j.enquadrar(nos.get(id));
      return;
    }
    const fim = performance.now() + ms;
    const sinal = () =>
      `${render._ordem?.length} ${!!limitesDe(nos.get(id) ?? raiz)} ${[...nos.values()].some((n) => n.aGerar)}`;
    for (let antes = null, iguais = 0; iguais < 3 && performance.now() < fim;) {
      await new Promise((r) => setTimeout(r, 200));
      const aGerar = [...nos.values()].some((n) => n.aGerar);
      const s = sinal();
      iguais = !aGerar && s === antes ? iguais + 1 : 0;
      antes = s;
    }
    if (!porCamara) vista.focar(id);
    if (destino) {
      Object.assign(orb, destino);
      destino = null;
    }
  },
  /** Pousa os nós no que está por baixo deles. Devolve as posições novas. */
  pousar(ids) {
    const saida = [];
    for (const id of ids) {
      const n = nos.get(id);
      if (!n?.matriz) continue;
      const l = limitesDe(n);
      const p = n.mundo;
      const fundo = l ? l[0][1] : p[1];
      const topo = l ? l[1][1] : p[1];
      const fora = new Set();
      const junta = (k) => {
        fora.add(k);
        k.filhos.forEach(junta);
      };
      junta(n);
      const x = l ? (l[0][0] + l[1][0]) / 2 : p[0];
      const z = l ? (l[0][2] + l[1][2]) / 2 : p[2];
      const a = apontar({ o: [x, topo + 0.01, z], d: [0, -1, 0] }, fora);
      const chao = a ? a.ponto[1] : 0;
      const antes = [...n.pos];
      n.porEm(p[0], p[1] + chao - fundo, p[2]);
      n.pos = n.pos.map((v) => +v.toFixed(4));
      saida.push({ id, antes, depois: [...n.pos] });
    }
    return saida;
  },
  /** O ponto da cena por baixo deste sítio do ecrã. */
  sitioEm: (x, y) =>
    v2.ativo
      ? v2.sitioEm(x, y)
      : v2j.ativo
        ? v2j.sitioEm(x, y)
        : pontoLivre(x, y).map((v) => +v.toFixed(3)),
  lugar(id) {
    const n = nos.get(id);
    return n?.pos ? { pos: [...n.pos], rot: [...n.rot], escala: [...n.escala] } : null;
  },
  /** O lugar que um nó tem de ter dentro de outro pai para não se mexer no mundo. */
  lugarEm(id, paiId) {
    const n = nos.get(id);
    let p = nos.get(paiId);
    while (p && !p.matriz) p = p.pai;
    if (!n?.matriz) return null;
    const l = p ? multiplicar(new Float32Array(16), inversa(p.matriz), n.matriz) : n.matriz;
    const q = partes(l);
    return {
      pos: q.pos.map((v) => +v.toFixed(4)),
      rot: grausDeQuat(q.quat).map((v) => +v.toFixed(3) || 0),
      escala: q.escala.map((v) => +v.toFixed(4)),
    };
  },
  /** O lugar da câmara do editor, para «pôr a câmara aqui». */
  olhar() {
    if (v2j.ativo) return v2j.olhar();
    const f = base().f;
    return {
      pos: cam.pos.map((v) => +v.toFixed(3)),
      rot: [
        +((Math.asin(f[1]) * 180) / Math.PI).toFixed(2),
        +((Math.atan2(-f[0], -f[2]) * 180) / Math.PI).toFixed(2),
        0,
      ],
    };
  },
  centro: () => (v2j.ativo ? v2j.centro() : orb.alvo.map((v) => +v.toFixed(2))),
  /** O ficheiro mudou: da próxima vez lê-se outra vez. Até lá fica o que havia, porque um nó pode refazer-se antes de o novo chegar. */
  esquecer(ficheiro) {
    const c = arvore.cenas;
    const v = c._valores?.get(ficheiro);
    c.esquecer(ficheiro);
    if (v) c._valores.set(ficheiro, v);
    arvore.cenas.versao = Date.now().toString(36);
  },
  estatisticas: () =>
    v2j.ativo
      ? {
          ...v2j.estatisticas(),
          memoriaJs: performance.memory?.usedJSHeapSize ?? null,
          fps: jogo.estatisticas.fps,
          msCpu: jogo.estatisticas.msCpu,
          msFisica: jogo.estatisticas.msFisica,
        }
      : {
          ...render.estatisticas,
          memoriaJs: performance.memory?.usedJSHeapSize ?? null,
          fps: jogo.estatisticas.fps,
          msCpu: jogo.estatisticas.msCpu,
          msFisica: jogo.estatisticas.msFisica,
          nos: nos.size,
        },
  /** Quanto gasta a cena e cada nó, no editor (sem guiões). O jogo a correr mede-se nele próprio. */
  diagnostico() {
    if (!arvore.diagnostico) return { ...vista.estatisticas(), porNo: null }; // motor antigo
    return arvore.diagnostico();
  },
  /** A cena para o Light Render. soParado: sem o que se mexe (para assar a luz). */
  async exportar({ soParado = false, largura = 1280, altura = 720 } = {}) {
    const { criarGravador } = await import(new URL("./motor/extras/index.js", document.baseURI));
    const era = grelha.visivel;
    const ceus = [];
    grelha.visivel = false;
    if (previa) reporPrevia(); // o que se exporta é a cena
    if (ensaio) vista.ensaiar(null);
    provaEstados.parar();
    poses.fechar();
    (function ver(n) {
      if (n instanceof C.Ambiente && n.objeto) ceus.push(n.objeto);
      n.filhos.forEach(ver);
    })(raiz);
    ceus.forEach((o) => (o.visivel = false));
    try {
      const gr = criarGravador(render, { largura, altura, soParado });
      gr.capturar();
      return JSON.stringify(gr.cena());
    } finally {
      grelha.visivel = era;
      ceus.forEach((o) => (o.visivel = true));
      if (previa) mostrarPrevia(previa.t);
    }
  },
  /** Imagem do que se vê, sem as marcas do editor. */
  async fotografia() {
    await new Promise(requestAnimationFrame);
    render.comecar(jogo.tempo);
    render.apresentar(0);
    return canvas.toDataURL("image/png");
  },
});
function refazerDispersoes(n) {
  if (n instanceof C.Dispersao) n._espalhar();
  else if (typeof n._refazerEspalhamento === "function") n._refazerEspalhamento();
  n.filhos.forEach(refazerDispersoes);
}

// ---------- ciclo ----------
const desenhar = jogo.desenhar;
let mudou = 0;
jogo.desenhar = (dt, alfa) => {
  if (previa?.toca) avancarPrevia(dt);
  provaEstados.passar(dt);
  if (v2.ativo) return v2.desenhar();
  if (v2j.ativo) {
    v2j.desenhar(dt);
    if (++mudou % 20 === 0) vista.ao.estatisticas?.(vista.estatisticas());
    return;
  }
  voar(dt);
  if (traco) esculpirAgora(dt);
  if (ensaio) porEnsaio(dt);
  poses.passar(dt);
  if (destino) {
    const k = 1 - Math.exp(-dt * 14);
    let falta = 0;
    for (const n of ["dist", "volta", "subida"])
      if (destino[n] !== undefined) {
        const d = destino[n] - orb[n];
        orb[n] += d * k;
        falta += Math.abs(d);
      }
    if (destino.alvo) {
      const d = menos(destino.alvo, orb.alvo);
      orb.alvo = soma(orb.alvo, d, k);
      falta += norma(d);
    }
    if (falta < 0.005) {
      Object.assign(orb, destino);
      destino = null;
    }
  }
  porCam();
  grelha.visivel = comGrelha && !porCamara;
  grelha
    .pos(orb.alvo[0], 0, orb.alvo[2])
    .escala(Math.max(400, orb.dist * 16), 1, Math.max(400, orb.dist * 16));
  matGrelha.uniforms.uLonge = Math.max(40, orb.dist * 3);
  desenhar(dt, alfa);
  // sem Ambiente nem Sol na cena vê-se à mesma: luz de trabalho
  luzDeTrabalho();
  if (++mudou % 20 === 0) vista.ao.estatisticas?.(vista.estatisticas());
};
const PARTES = ["sombras", "nevoa", "particulas", "acabamento", "luzes", "interface"];
let semPartes = new Set();
const SOL_DE_TRABALHO = {
  direcao: [-0.45, -1, -0.55],
  cor: "#ffffff",
  intensidade: 0.9,
  sombra: false,
  area: 30,
  centro: null,
  longe: 0,
};
const CEU_DE_TRABALHO = { ceu: "#98a6bc", chao: "#4b4a4c" };
/** Tira da imagem o que está desligado e devolve quem repõe tudo. */
function tirarPartes() {
  if (!semPartes.size) return null;
  const { sol, ambiente, nevoa, ar, _sondas } = render;
  const luzes = [];
  const mats = [];
  if (semPartes.has("nevoa")) render.nevoa = render.ar = null;
  if (semPartes.has("sombras")) {
    if (sol) render.sol = { ...sol, sombra: false, longe: 0 };
    for (const l of render.luzes)
      if (l.sombra) {
        luzes.push([l, "sombra", true]);
        l.sombra = false;
      }
  }
  if (semPartes.has("luzes")) {
    render.sol = SOL_DE_TRABALHO;
    render.ambiente = CEU_DE_TRABALHO;
    render._sondas = null;
    for (const l of render.luzes)
      if (l.visivel) {
        luzes.push([l, "visivel", true]);
        l.visivel = false;
      }
  }
  if (semPartes.has("particulas"))
    for (const l of render._ordem)
      if (l.material.particulas && l.material.visivel !== false) {
        mats.push([l.material, l.material.visivel]);
        l.material.visivel = false;
      }
  return () => {
    Object.assign(render, { sol, ambiente, nevoa, ar, _sondas });
    for (const [l, k, v] of luzes) l[k] = v;
    for (const [m, v] of mats) m.visivel = v;
  };
}
let tinha = null;
function luzDeTrabalho() {
  let sol = false;
  let amb = false;
  (function ver(n) {
    if (!n) return;
    if (n instanceof C.Sol) sol = true;
    if (n instanceof C.Ambiente) amb = true;
    if (n.constructor.temLuz) sol = amb = true;
    n.filhos.forEach(ver);
  })(raiz);
  const k = sol + "|" + amb;
  if (!sol) render.sol = { ...SOL_DE_TRABALHO };
  if (!amb && tinha !== k) {
    render.fundo = "#2a303a";
    render.ambiente = { ...CEU_DE_TRABALHO };
    render.nevoa = null;
    render.efeito = null;
    render.qualidade = "normal";
  }
  tinha = k;
}
const apresentar = render.apresentar.bind(render);
// vista de longe, a névoa do jogo taparia a cena toda. De frente, de cima e dos lados também: aí a câmara está sempre a 400 m ou mais.
// Com um nó isolado não há névoa nem céu: um fundo liso, para se ver o feitio dele.
render.apresentar = (dt) => {
  if (v2.ativo || v2j.ativo) return;
  const { nevoa, ar, fundo } = render;
  const longe = (d) => isolados || (!porCamara && (orb.orto || orb.dist > d));
  const volta = isolados && raiz ? esconderOsOutros() : null;
  const voltaEditor = esconderOsDoEditor();
  if (nevoa && longe(nevoa.perto * 0.6)) render.nevoa = null;
  if (longe(60)) render.ar = null;
  // liso e em arame não há céu: o fundo é o do editor
  if (volta || render.modo === "solido" || render.modo === "arame") render.fundo = "#2a303a";
  const partes = tirarPartes();
  try {
    apresentar(dt);
  } finally {
    partes?.();
    Object.assign(render, { nevoa, ar, fundo });
    voltaEditor?.();
    volta?.();
  }
  desenharMarcas();
};
jogo.iniciar();
window.vista = vista;

// ---------- a conversa com o editor (ponte.js) ----------
if (parent !== window) {
  for (const nome of [
    "escolher",
    "transformar",
    "transformou",
    "formaMudou",
    "menu",
    "tecla",
    "importar",
    "estatisticas",
    "camara",
    "isolou",
    "instante",
    "ensaio",
    "estados",
    "poses",
    "mudouProps",
    "ordenou",
    "modo2d",
    "gerador",
    "esculpiu",
    "pincel",
    "pintouMapa",
    "pincelDoMapa",
  ])
    vista.ao[nome] = (...a) => dizer({ oficina: "ao", nome, a });
  const PEDIDOS = new Set(Object.keys(vista).filter((k) => typeof vista[k] === "function"));
  addEventListener("message", async (e) => {
    if (e.source !== parent || !PEDIDOS.has(e.data?.nome)) return;
    const { pedido, nome, a } = e.data;
    try {
      dizer({ oficina: "resposta", resposta: pedido, valor: await vista[nome](...a) });
    } catch (x) {
      dizer({ oficina: "resposta", resposta: pedido, erro: String(x?.message ?? x) });
    }
  });
  dizer({ oficina: "pronta", tipos: vista.tipos() });
}
