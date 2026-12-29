// Peças 3D para os mundos da VIDA: chão, água, árvores, erva e bichos simples.
// O aspeto é só um ponto de partida. As medidas vêm da biblioteca: massa, altura da anca, posição das patas, ramos das árvores.
// cena = { render, mate (um material sem brilho), origem: [x, y, z] (opcional: onde fica o canto do mapa) }
import { corLinear } from "../core/mat.js";

const mistura = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const ruidoCasa = (i, j) => {
  const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

// ---------- malhas com cor por vértice ----------
export class Geo {
  constructor() {
    this.p = [];
    this.n = [];
    this.c = [];
  }
  triangulo(a, b, c, cor) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const l = Math.hypot(...n) || 1;
    for (const q of [a, b, c]) {
      this.p.push(...q);
      this.n.push(n[0] / l, n[1] / l, n[2] / l);
      this.c.push(cor[0], cor[1], cor[2], 1);
    }
  }
  tubo(de, ate, r0, r1, lados, cor) {
    const d = de.map((v, i) => ate[i] - v);
    const l = Math.hypot(...d) || 1;
    const e = d.map((v) => v / l);
    const t = Math.abs(e[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const cruz = (a, b) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
    let u = cruz(t, e);
    const lu = Math.hypot(...u);
    u = u.map((v) => v / lu);
    const v = cruz(e, u);
    const pt = (o, r, k) => {
      const a = (k / lados) * Math.PI * 2;
      const c = Math.cos(a) * r;
      const s = Math.sin(a) * r;
      return o.map((x, i) => x + u[i] * c + v[i] * s);
    };
    for (let k = 0; k < lados; k++) {
      const a = pt(de, r0, k);
      const b = pt(de, r0, k + 1);
      const c = pt(ate, r1, k + 1);
      const f = pt(ate, r1, k);
      this.triangulo(a, b, c, cor);
      if (r1 > 1e-4) this.triangulo(a, c, f, cor);
    }
  }
  bola([x, y, z], [rx, ry, rz], cor, lados = 6, aneis = 3) {
    const pt = (i, j) => {
      const f = -Math.PI / 2 + (i / aneis) * Math.PI;
      const a = ((j + (i % 2) * 0.5) / lados) * Math.PI * 2;
      return [
        x + Math.cos(f) * Math.sin(a) * rx,
        y + Math.sin(f) * ry,
        z + Math.cos(f) * Math.cos(a) * rz,
      ];
    };
    for (let i = 0; i < aneis; i++)
      for (let j = 0; j < lados; j++) {
        const a = pt(i, j);
        const b = pt(i, j + 1);
        const c = pt(i + 1, j + 1);
        const d = pt(i + 1, j);
        const m = cor.map((v) => v * (0.8 + 0.4 * (i / aneis)));
        if (i) this.triangulo(a, b, i % 2 ? c : d, m);
        if (i < aneis - 1) this.triangulo(i % 2 ? a : b, c, d, m);
        else if (!i) this.triangulo(b, c, d, m);
      }
  }
  fim() {
    const v = this.p.length / 3;
    return {
      posicao: new Float32Array(this.p),
      normal: new Float32Array(this.n),
      uv: new Float32Array(v * 2),
      cor: new Float32Array(this.c),
      indices: Uint32Array.from({ length: v }, (_, i) => i),
    };
  }
}

/** Chão a partir de `altura(x, z)`, com faces lisas. `corDe(x, z, y, plano)` devolve uma cor linear [r, g, b]. */
export function malhaChao({ tamanho, divisoes, altura, corDe, escalaY = 1, x0 = 0, z0 = 0 }) {
  const g = new Geo();
  const n = divisoes + 1;
  const p = tamanho / divisoes;
  const h = new Float32Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) h[j * n + i] = altura(i * p, j * p) * escalaY;
  const pt = (i, j) => [x0 + i * p, h[j * n + i], z0 + j * p];
  for (let j = 0; j < divisoes; j++)
    for (let i = 0; i < divisoes; i++) {
      const a = pt(i, j);
      const b = pt(i + 1, j);
      const c = pt(i + 1, j + 1);
      const d = pt(i, j + 1);
      const tom = 0.94 + ruidoCasa(i, j) * 0.12;
      const cor = corDe((i + 0.5) * p, (j + 0.5) * p, (a[1] + c[1]) / 2).map((v) => v * tom);
      g.triangulo(a, c, b, cor);
      g.triangulo(a, d, c, cor);
    }
  return g.fim();
}
/** Superfície da água: um quadrado por casa com água, e pelas vizinhas, onde o chão a tapa. */
export function malhaAgua(lugar, escalaY = 1) {
  const g = new Geo();
  const n = lugar.casas;
  const t = lugar.celula;
  const agua = lugar.camada("agua").valores;
  const lago = lugar.camada("lago").valores;
  const alt = lugar.camada("altura").valores;
  const cor = corLinear("#3f86a8");
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      let y = null;
      for (let b = -1; b <= 1; b++)
        for (let a = -1; a <= 1; a++) {
          const x = i + a;
          const z = j + b;
          const c = z * n + x;
          if (x < 0 || z < 0 || x >= n || z >= n || !agua[c]) continue;
          const v = agua[c] === 2 ? 0 : lago[c] > 0 ? alt[c] + lago[c] : null;
          if (v !== null && (y === null || v > y)) y = v;
        }
      if (y === null) continue;
      y *= escalaY;
      const a = [i * t, y, j * t];
      const b = [(i + 1) * t, y, j * t];
      const c = [(i + 1) * t, y, (j + 1) * t];
      const d = [i * t, y, (j + 1) * t];
      g.triangulo(a, c, b, cor);
      g.triangulo(a, d, c, cor);
    }
  return g.p.length ? g.fim() : null;
}

// ---------- árvores ----------
const FOLHA = {
  carvalho: "#5c7f3a",
  faia: "#5f9245",
  betula: "#86a84c",
  sobreiro: "#5a6e41",
  azinheira: "#4d6140",
  pinheiroBravo: "#4a6f40",
  pinheiroSilvestre: "#4d7350",
  abeto: "#2f5843",
  acacia: "#8a9448",
  embondeiro: "#7f9550",
  ceiba: "#3f7d3d",
  mogno: "#3b7340",
};
const CASCA = {
  betula: "#d9d6cc",
  sobreiro: "#7a4a35",
  pinheiroSilvestre: "#a5673f",
  embondeiro: "#9a8b7e",
  acacia: "#6d5a45",
};
/** Uma árvore em tamanho real, feita do esqueleto calculado (tronco, ramos e copa). folhas = false mostra só a madeira. */
export function malhaArvore(
  vida,
  especie,
  { diametro = 40, altura, semente = "1", niveis = 4, folhas = true, lados = 5 } = {},
) {
  const e = vida.esqueleto(especie, { diametro, altura, semente, niveis });
  const g = new Geo();
  const casca = corLinear(CASCA[especie] ?? "#6b5443");
  const folha = corLinear(FOLHA[especie] ?? "#4f7a3c");
  const ultimo = Math.max(...e.ramos.map((r) => r.nivel));
  const conica = ["abeto", "pinheiroSilvestre", "pinheiroBravo"].includes(especie);
  const chata = especie === "acacia" ? 0.35 : 0.75;
  for (const r of e.ramos) {
    if (r.raioDe < (0.004 * e.altura) / 10) continue;
    g.tubo(
      r.de,
      r.ate,
      r.raioDe,
      r.raioAte,
      r.nivel === 0 ? lados + 2 : r.nivel === 1 ? lados : 3,
      casca,
    );
    if (folhas && r.nivel === ultimo) {
      const l = Math.hypot(...r.ate.map((v, i) => v - r.de[i]));
      const t = Math.max(l * (conica ? 0.55 : 0.7), e.altura * 0.035);
      g.bola(
        r.ate,
        [t, t * chata, t],
        folha.map((v) => v * (0.8 + ruidoCasa(r.ate[0], r.ate[2]) * 0.4)),
        5,
        2,
      );
    }
  }
  return { geo: g.fim(), altura: e.altura, ramos: e.ramos.length };
}
/** Planta a floresta toda de um habitat, com três formas por espécie e menos detalhe ao longe. */
export function plantar(
  cena,
  vida,
  h,
  { porCasa = 6, minimo = 0, perto = 45, longe: fim = 320 } = {},
) {
  const formas = {};
  const sitios = [];
  const objetos = [];
  const malhas = [];
  const [X, Y, Z] = cena.origem ?? [0, 0, 0];
  let total = 0;
  const forma = (e) =>
    (formas[e] ??= [40, 41, 42].map((d, k) => {
      const alta = malhaArvore(vida, e, { diametro: d, semente: "f" + k, niveis: 3 });
      const g = new Geo();
      const f = corLinear(FOLHA[e]);
      const H = alta.altura;
      const c = ["abeto", "pinheiroSilvestre", "pinheiroBravo"].includes(e);
      g.tubo([0, 0, 0], [0, H * 0.6, 0], H * 0.012, H * 0.008, 4, corLinear(CASCA[e] ?? "#6b5443"));
      if (c) g.tubo([0, H * 0.25, 0], [0, H, 0], H * 0.17, 0, 6, f);
      else
        g.bola(
          [0, H * (e === "acacia" ? 0.85 : 0.68), 0],
          [H * 0.27, H * (e === "acacia" ? 0.1 : 0.27), H * 0.27],
          f,
          6,
          3,
        );
      const longe = g.fim();
      malhas.push(alta.geo, longe);
      return {
        H,
        lod: cena.render.lod([
          { malha: alta.geo, ate: perto },
          { malha: longe, ate: fim, sombra: false },
        ]),
      };
    }));
  for (let c = 0; c < h.casas * h.casas; c++)
    for (const a of h.arvoresDaCasa(c, porCasa)) {
      if (a.altura < minimo) continue;
      const f = forma(a.especie)[total % 3];
      const k = a.altura / f.H;
      objetos.push(
        cena.render.criar(f.lod, cena.mate, {
          pos: [a.x + X, h.altura(a.x, a.z) - 0.1 + Y, a.z + Z],
          rot: [0, ruidoCasa(a.x, a.z) * 6.28, 0],
          escala: k,
        }),
      );
      total++;
      sitios.push(a);
    }
  return { total, sitios, objetos, malhas };
}
/** Erva à volta de quem anda: o mesmo grupo de tufos vai sendo mudado de sítio. A altura vem da camada «erva» (g/m²). */
export function criarErva(cena, h, cor = "#8a9a4e", raio = 26, passo = 1.1) {
  const g = new Geo();
  const c = corLinear("#ffffff");
  for (let k = 0; k < 9; k++) {
    const a = k * 0.7 + (k % 3) * 0.4;
    const d = 0.1 + (k % 3) * 0.16;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    const s = [Math.cos(a + 1.5) * 0.02, Math.sin(a + 1.5) * 0.02];
    const p = [x * 1.7, 0.7 + (k % 4) * 0.1, z * 1.7];
    const e = [x - s[0], 0, z - s[1]];
    const f = [x + s[0], 0, z + s[1]];
    g.triangulo(e, f, p, c);
    g.triangulo(f, e, p, c);
  }
  const malha = g.fim();
  for (let i = 0; i < malha.normal.length; i += 3) malha.normal.set([0, 1, 0], i); // luz igual à do chão
  const m = cena.render.material({ brilho: 0 });
  const n = Math.ceil((raio * 2) / passo);
  const base = cor;
  const tufos = Array.from({ length: n * n }, () => ({
    o: cena.render.criar(malha, m, { cor: base, sombra: false }),
    i: NaN,
    j: NaN,
    a: 0,
    b: 0,
    sorte: 0, // com menos erva, só fica a de número baixo
    fora: false,
  }));
  const [X, Y, Z] = cena.origem ?? [0, 0, 0];
  let camada = h.camada("erva");
  let agua = h.camada("agua").valores;
  return {
    remover() {
      for (const t of tufos) t.o.remover();
      cena.render.libertarMalha(malha);
    },
    refazer() {
      camada = h.camada("erva");
      for (const t of tufos) t.i = NaN;
    },
    atualizar(x, z) {
      const op = cena.render.opcoesNivel ?? {};
      const distancia = op.ervaDistancia ?? 1;
      const densidade = op.ervaDensidade ?? 1;
      const ate2 = distancia < 1 ? (raio * distancia) ** 2 : Infinity;
      const ci = Math.floor(x / passo);
      const cj = Math.floor(z / passo);
      const meio = n >> 1;
      const mod = (v) => ((v % n) + n) % n;
      for (let j = cj - meio; j < cj - meio + n; j++)
        for (let i = ci - meio; i < ci - meio + n; i++) {
          const t = tufos[mod(j) * n + mod(i)];
          const mudou = t.i !== i || t.j !== j;
          if (mudou) {
            t.i = i;
            t.j = j;
            t.a = ruidoCasa(i, j);
            t.b = ruidoCasa(j + 7, i);
            t.sorte = ruidoCasa(i * 3 + 11, j * 5 + 17);
          }
          const { a, b } = t;
          const px = (i + a) * passo;
          const pz = (j + b) * passo;
          const longe = (px - x) * (px - x) + (pz - z) * (pz - z) > ate2;
          const fora = longe || (densidade < 1 && t.sorte > densidade);
          if (!mudou && t.fora === fora) continue;
          t.fora = fora;
          if (fora) {
            t.o.visivel = false;
            continue;
          }
          const dentro = px > 0 && pz > 0 && px < h.tamanho && pz < h.tamanho;
          const casa = dentro ? Math.floor(pz / h.celula) * h.casas + Math.floor(px / h.celula) : 0;
          const q = dentro && !agua[casa] ? camada.valores[casa] : 0;
          const alto = Math.min(1.1, q / 330) * (0.6 + b * 0.8);
          if (alto < 0.03) {
            t.o.visivel = false;
            continue;
          }
          t.o.visivel = true;
          t.o.pos(px + X, h.altura(px, pz) - 0.02 + Y, pz + Z);
          t.o.rodar(0, a * 6.28, 0);
          t.o.escala(0.6 + alto * 0.7, alto, 0.6 + alto * 0.7);
        }
    },
  };
}

// ---------- bichos ----------
// c: pelo, b: barriga e focinho, p: pescoço (comprimento em ancas), f: focinho, extras
const Q = (c, b, o = {}) => ({ c, b, ...o });
export const ASPETO = {
  ratoCampo: Q("#8a6f52", "#c9b79c", { orelha: 1.2, cauda: 1 }),
  coelho: Q("#9b8a72", "#e8e0d2", { orelha: 2.6 }),
  lebre: Q("#a88a5e", "#e8dcc4", { orelha: 3 }),
  lebreAmericana: Q("#d8d2c6", "#f2efe8", { orelha: 2.4 }),
  corco: Q("#a5673a", "#d9b48a", { p: 0.7, chifre: "reto", tc: 0.5 }),
  veado: Q("#8f5a36", "#c9a279", { p: 0.75, chifre: "ramos" }),
  javali: Q("#4c423a", "#6b5d50", { f: 1.6, presas: 1, crina: "#2f2924" }),
  ourico: Q("#6b5a48", "#cbb594", { espinhos: 1 }),
  raposa: Q("#c4602a", "#efe6da", { f: 1.3, cauda: 1.3, caudaG: 1, orelha: 1.4 }),
  lobo: Q("#77736c", "#c9c2b6", { f: 1.4, cauda: 0.9, caudaG: 0.6, orelha: 1.1 }),
  linceIberico: Q("#b08a58", "#e2d2b4", { orelha: 1.6, manchas: 1 }),
  linceCanada: Q("#a39a8c", "#ddd6ca", { orelha: 1.6 }),
  urso: Q("#5c4030", "#7a5a44", { f: 1.2, largo: 1.15 }),
  alce: Q("#4e3a2c", "#77604c", { p: 0.5, f: 1.7, chifre: "pas" }),
  rena: Q("#8d7c69", "#ddd3c4", { p: 0.6, chifre: "ramos" }),
  lemingue: Q("#8a6a3e", "#cdb388"),
  boiAlmiscarado: Q("#41332a", "#5c4a3c", { largo: 1.2, chifre: "curvo", saia: 1 }),
  raposaArtica: Q("#eceae4", "#ffffff", { cauda: 1.2, caudaG: 1 }),
  gazela: Q("#c98f52", "#f1e8d8", { p: 0.75, chifre: "reto", faixa: "#3d2c20" }),
  gnu: Q("#5e5a58", "#3b3735", { p: 0.45, f: 1.6, chifre: "curvo", crina: "#262322" }),
  zebra: Q("#ece8e0", "#f6f3ec", { p: 0.65, f: 1.4, crina: "#1f1c1b", riscas: 1, cauda: 0.6 }),
  facochero: Q("#7a6554", "#94806e", { f: 1.6, presas: 1, crina: "#5a3f2c" }),
  girafa: Q("#d8a860", "#f0dcb4", { p: 1.35, manchas: 2, chifre: "botao", cauda: 0.5 }),
  elefante: Q("#88837e", "#96918b", { tromba: 1, orelhaG: 1, presas: 1.6 }),
  leao: Q("#c99a58", "#e6cda0", { cauda: 0.9, juba: "#7a4a24" }),
  hiena: Q("#a08a68", "#5c4c3c", { f: 1.3, manchas: 1, crina: "#5c4c3c" }),
  chita: Q("#d8a558", "#f3e6c8", { cauda: 1.1, manchas: 1, fino: 1 }),
  onca: Q("#cc9244", "#f0e0bc", { cauda: 0.8, manchas: 1 }),
  saiga: Q("#c2a274", "#e8dcc6", { f: 1.8, chifre: "reto" }),
  cavaloPrzewalski: Q("#b5854e", "#e0c89c", {
    p: 0.7,
    f: 1.4,
    crina: "#3a2a1e",
    cauda: 0.8,
    caudaG: 0.8,
  }),
  gerbo: Q("#c9a672", "#f0e4cc", { orelha: 1.5, cauda: 1.8 }),
  gazelaDorcas: Q("#d2a870", "#f4ead6", { p: 0.75, chifre: "reto" }),
  orix: Q("#d8cdbb", "#f1ebdf", { p: 0.6, chifre: "longo", cauda: 0.6 }),
  feneco: Q("#e0c08e", "#f8efdc", { orelha: 3.4, cauda: 1.2, caudaG: 0.8 }),
  capivara: Q("#8a6440", "#a88560", { f: 1.3, largo: 1.1 }),
  anta: Q("#4b4541", "#6d6560", { f: 1.8 }),
  queixada: Q("#4a443f", "#d5cfc5", { f: 1.4 }),
  cutia: Q("#94602f", "#c49560"),
  coruja: Q("#a98c66", "#e8dcc6"),
  perdiz: Q("#97816a", "#c9b096"),
  aguiaReal: Q("#5a3e28", "#8a6a44"),
  escalo: Q("#8f9a92", "#d5d9d2"),
  truta: Q("#6f7a55", "#d8c39a"),
  slime: Q("#7bd66a", "#b9f3a4", { forma: "slime" }),
  dragao: Q("#8d2f28", "#d8a45a", {
    p: 1.0,
    f: 1.7,
    chifre: "longo",
    cauda: 2,
    caudaG: 0.7,
    asas: 1,
    crina: "#4c1614",
  }),
  wyvern: Q("#4d6b58", "#a9b98a", {
    p: 0.9,
    f: 1.6,
    cauda: 1.8,
    caudaG: 0.5,
    asas: 1,
    chifre: "reto",
  }),
  grifo: Q("#c39a5c", "#f0e6d2", { p: 0.5, bico: 1, asas: 1, cauda: 0.9 }),
  fenix: Q("#f0702a", "#ffd35c", { brilha: 0.8, caudaAve: 2.5 }),
  unicornio: Q("#f3efe9", "#ffffff", {
    p: 0.7,
    f: 1.4,
    crina: "#c9b2e2",
    cauda: 0.9,
    caudaG: 0.9,
    chifre: "unico",
  }),
  golem: Q("#8d8a80", "#6f7a5c", { bloco: 1 }),
  fada: Q("#f2d9b8", "#bfe6f5", { brilha: 0.6, gente: 1, asas: 1 }),
  basilisco: Q("#6c7f3a", "#c8c27a", { f: 1.4, cauda: 1.8, caudaG: 0.6, crina: "#c0392b" }),
  hidra: Q("#3e6b63", "#9ec0a4", { p: 1.1, cabecas: 5, cauda: 1.4, caudaG: 0.8 }),
  wargo: Q("#3d3a3c", "#6a6366", { f: 1.5, cauda: 0.9, caudaG: 0.7, crina: "#1e1c1d" }),
  troll: Q("#6f7d6a", "#8c9a84", { gordo: 1.25 }),
  salamandraFogo: Q("#1e1c1a", "#f2b32c", { cauda: 1.4, caudaG: 0.6, manchas: 3 }),
  ent: Q("#5b4634", "#5c8a3f", { bloco: 1, copa: 1 }),
  serpenteLago: Q("#3f5a5c", "#a3b8a8", { serpente: 1 }),
  goblin: Q("#7a9a4a", "#5c4630", { orelha: 2, roupa: "#5c4630" }),
  centauro: Q("#8a5a38", "#d8a888", { centauro: 1, crina: "#2e211a", cauda: 0.9, caudaG: 0.9 }),
  harpia: Q("#7a5c46", "#e2bfa0", {}),
  sereia: Q("#3f8f8a", "#e0b596", { sereia: 1 }),
  kraken: Q("#a0463e", "#d98a72", { kraken: 1 }),
  gigante: Q("#d0a07c", "#6b4e34", { roupa: "#6b4e34", gordo: 1.1 }),
  minotauro: Q("#6a4532", "#8d6248", { chifre: "curvo", gordo: 1.15, focinho: 1 }),
  vampiro: Q("#e4dcd8", "#1c181d", { roupa: "#1c181d", capa: "#6a1420" }),
  lobisomem: Q("#5a4c40", "#7d6c5c", { focinho: 1, orelha: 1.5, cauda: 0.5 }),
  zombie: Q("#8c9c7a", "#4a4d55", { roupa: "#4a4d55", bracos: 1 }),
  peGrande: Q("#5c4632", "#7c6248", { gordo: 1.1 }),
  fogoFatuo: Q("#7fe8ff", "#d6fbff", { forma: "fogo", brilha: 1.6 }),
};
const GERAL = {
  mamifero: Q("#8f7355", "#c4ab8c"),
  ave: Q("#7d6d5c", "#d9cdbb"),
  reptil: Q("#5f7a4a", "#b5bd86", { cauda: 1.4 }),
  peixe: Q("#7f8f98", "#d2d9da"),
  amorfo: Q("#9a9a9a", "#bdbdbd", { bloco: 1 }),
};

/** As peças de um corpo com a massa certa: um elipsoide para o tronco, e o resto em proporção. z = frente, y = cima. */
function pecas(e) {
  const A = ASPETO[e.id] ?? GERAL[e.classe] ?? GERAL.mamifero;
  const a = e.anca;
  const V = e.massa / 1000;
  const r = Math.cbrt(V);
  const l = [];
  const c = A.c;
  const b = A.b;
  const por = (m, p, t, cor, rot = [0, 0, 0], papel = "") => l.push({ m, p, t, cor, rot, papel });
  const olhos = (x, y, z, t) => {
    for (const s of [-1, 1]) por("esf", [s * x, y, z], [t, t, t], "#15120f", [0, 0, 0], "cabeca");
  };
  if (A.forma === "slime") {
    const t = r * 1.45;
    por("esf", [0, t * 0.42, 0], [t, t * 0.85, t], c, [0, 0, 0], "mole");
    por("esf", [0, t * 0.4, 0], [t * 0.45, t * 0.4, t * 0.45], b, [0, 0, 0], "mole");
    olhos(t * 0.2, t * 0.55, t * 0.42, t * 0.12);
    return { l, tam: t };
  }
  if (A.forma === "fogo") {
    por("esf", [0, 1, 0], [0.22, 0.3, 0.22], b, [0, 0, 0], "fogo");
    por("cone", [0, 1.2, 0], [0.2, 0.4, 0.2], c, [0, 0, 0], "fogo");
    return { l, tam: 1.4 };
  }
  if (e.classe === "peixe") {
    const L = r * (A.serpente ? 5 : 2.9);
    const h = Math.sqrt((V * 1.9) / L);
    if (A.kraken) {
      por("esf", [0, 0, -L * 0.1], [h * 1.1, h * 1.1, L * 0.5], c);
      olhos(h * 0.45, h * 0.1, L * 0.12, h * 0.3);
      for (let k = 0; k < 8; k++) {
        const g = (k / 8) * 6.28;
        por(
          "cone",
          [Math.cos(g) * h * 0.35, Math.sin(g) * h * 0.35, L * 0.35],
          [h * 0.3, L * 0.55, h * 0.3],
          b,
          [1.57 + Math.sin(g) * 0.35, 0, Math.cos(g) * -0.35],
          "cauda",
        );
      }
      return { l, tam: L };
    }
    if (A.sereia) {
      por("esf", [0, 0.1, 0.25], [0.36, 0.3, 0.6], b);
      por("esf", [0, 0.2, 0.66], [0.22, 0.25, 0.22], b, [0, 0, 0], "cabeca");
      por("esf", [0, 0.24, 0.6], [0.27, 0.28, 0.24], "#7a2f22", [0, 0, 0], "cabeca");
      por("esf", [0, 0, -0.35], [0.36, 0.28, 1.0], c);
      por("esf", [0, 0, -0.95], [0.6, 0.05, 0.3], c, [0, 0, 0], "cauda");
      return { l, tam: 1.8 };
    }
    if (A.serpente) {
      for (let k = 0; k < 7; k++)
        por(
          "esf",
          [0, Math.sin(k * 1.2) * h * 0.8, L * (0.4 - k * 0.14)],
          [h * (1.1 - k * 0.1), h * (1.1 - k * 0.1), L * 0.2],
          k % 2 ? c : b,
          [0, 0, 0],
          "cauda",
        );
      por("cil", [0, h * 1.3, L * 0.48], [h * 0.6, h * 2.6, h * 0.6], c, [0.25, 0, 0]);
      por("esf", [0, h * 2.7, L * 0.55], [h * 0.8, h * 0.7, h * 1.4], c, [0, 0, 0], "cabeca");
      olhos(h * 0.35, h * 2.85, L * 0.6, h * 0.16);
      return { l, tam: L };
    }
    por("esf", [0, 0, 0], [h * 0.7, h * 1.15, L * 0.85], c);
    por("esf", [0, -h * 0.2, 0.05 * L], [h * 0.6, h * 0.8, L * 0.7], b);
    por("esf", [0, 0, -L * 0.48], [h * 0.1, h * 1.2, L * 0.2], c, [0, 0, 0], "cauda");
    olhos(h * 0.3, h * 0.15, L * 0.33, h * 0.14);
    return { l, tam: L };
  }
  if ((e.pernas === 2 && e.classe !== "ave" && !A.asas) || A.gente || A.bloco) {
    // de pé, como uma pessoa
    const T = a * 0.78;
    const w = Math.sqrt((V * 0.62 * 1.9) / T) * (A.gordo ?? 1);
    const roupa = A.roupa ?? c;
    const forma = A.bloco ? "cx" : "esf";
    const R = a * 0.27;
    por(forma, [0, a + T * 0.42, 0], [w * 1.15, T * 1.12, w * 0.78], roupa);
    if (!A.bloco) por("esf", [0, a * 1.0, 0], [w * 1.0, a * 0.42, w * 0.75], roupa);
    por(forma, [0, a + T + R * 0.55, a * 0.02], [R, R * 1.15, R], c, [0, 0, 0], "cabeca");
    olhos(R * 0.24, a + T + R * 0.65, R * 0.5, R * 0.14);
    if (A.focinho)
      por(
        "esf",
        [0, a + T + R * 0.4, R * 0.65],
        [R * 0.55, R * 0.45, R * 0.8],
        A.b,
        [0, 0, 0],
        "cabeca",
      );
    if (A.orelha)
      for (const s of [-1, 1])
        por(
          "cone",
          [s * R * 0.6, a + T + R * 0.8, 0],
          [R * 0.3, R * 0.5 * A.orelha, R * 0.2],
          c,
          [0, 0, -s * 0.9],
          "cabeca",
        );
    if (A.chifre)
      for (const s of [-1, 1])
        por(
          "cone",
          [s * R * 0.7, a + T + R * 1.1, 0],
          [R * 0.25, R * 1.1, R * 0.25],
          "#e6dcc4",
          [0, 0, -s * 0.7],
          "cabeca",
        );
    if (A.copa) {
      por("esf", [0, a + T + R * 2.2, 0], [w * 2.2, a * 0.7, w * 2.2], b);
      por("esf", [w * 0.7, a + T + R * 1.4, 0], [w * 1.2, a * 0.4, w * 1.2], b);
    }
    if (A.capa)
      por("cx", [0, a + T * 0.2, -w * 0.5], [w * 1.5, T * 1.6, w * 0.08], A.capa, [0.12, 0, 0]);
    if (A.asas)
      for (const s of [-1, 1])
        por(
          "esf",
          [0, a + T * 0.7, -w * 0.4],
          [T * 1.6, T * 0.9, T * 0.05],
          b,
          [0, 0, 0],
          s < 0 ? "asaE" : "asaD",
        );
    const G = w * (A.bloco ? 0.46 : 0.36); // braços
    for (const s of [-1, 1])
      por(
        "membro",
        [s * w * 0.62, a + T * 0.85, 0],
        [G * 0.8, a * 0.86, G * 0.8],
        c,
        [0, 0, 0],
        A.bracos ? "bracoFrente" : s < 0 ? "bracoE" : "bracoD",
      );
    for (const s of [-1, 1])
      por("membro", [s * w * 0.3, a, 0], [G, a, G], roupa, [0, 0, 0], s < 0 ? "perna0" : "perna1");
    if (A.cauda)
      por("cone", [0, a, -w * 0.4], [a * 0.12, a * A.cauda, a * 0.12], c, [-2.2, 0, 0], "cauda");
    return { l, tam: a + T + R * 1.2 };
  }
  if (e.classe === "ave" && e.pernas === 2) {
    const L = r * 2.3;
    const h = Math.sqrt((V * 0.85 * 1.9) / L);
    const y = a * 0.75 + h * 0.3;
    por("esf", [0, y, 0], [h * 0.95, h, L], c, [-0.25, 0, 0], "tronco");
    por("esf", [0, y - h * 0.08, L * 0.08], [h * 0.8, h * 0.9, L * 0.8], b, [-0.25, 0, 0]);
    por(
      "esf",
      [0, y + h * 0.62, L * 0.42],
      [h * 0.62, h * 0.6, h * 0.62],
      e.id === "harpia" ? b : c,
      [0, 0, 0],
      "cabeca",
    );
    por(
      "cone",
      [0, y + h * 0.58, L * 0.42 + h * 0.3],
      [h * 0.16, h * 0.34, h * 0.16],
      "#d9a531",
      [1.7, 0, 0],
      "cabeca",
    );
    olhos(h * 0.2, y + h * 0.7, L * 0.42 + h * 0.2, h * 0.12);
    por(
      "esf",
      [0, y + h * 0.05, -L * 0.6],
      [h * 0.6, h * 0.12, L * 0.6 * (A.caudaAve ?? 1)],
      c,
      [0.15, 0, 0],
      "cauda",
    );
    for (const s of [-1, 1]) {
      por(
        "esf",
        [s * h * 0.4, y + h * 0.25, 0],
        [L * 1.35, h * 0.12, L * 0.6],
        c,
        [0, 0, 0],
        s < 0 ? "asaE" : "asaD",
      );
      por(
        "membro",
        [s * h * 0.25, a * 0.75, 0],
        [a * 0.09, a * 0.75, a * 0.09],
        "#c9963c",
        [0, 0, 0],
        s < 0 ? "perna0" : "perna1",
      );
    }
    return { l, tam: y + h };
  }
  // quadrúpedes (e wyvern): tronco com 80 % da massa
  const L = r * (A.fino ? 2.35 : 2.1);
  const hw = (0.8 * V * 1.91) / L;
  const h = Math.sqrt(hw * 1.32);
  const w = (hw / h) * (A.largo ?? 1);
  const y = a - h * 0.1;
  const rep = e.classe === "reptil" && !A.asas ? 0.72 : 1;
  const Y = y * rep;
  const P = Math.max(a, 0.02) * rep;
  por("esf", [0, Y, 0], [w, h, L], c, [0, 0, 0], "tronco");
  por("esf", [0, Y - h * 0.1, 0], [w * 0.92, h * 0.86, L * 0.86], b, [0, 0, 0], "tronco");
  por("esf", [0, Y + h * 0.04, L * 0.26], [w * 1.02, h * 0.98, L * 0.45], c);
  por("esf", [0, Y + h * 0.03, -L * 0.28], [w * 1.02, h * 0.95, L * 0.42], c);
  if (A.saia) por("esf", [0, Y - h * 0.25, 0], [w * 1.08, h * 0.9, L * 0.95], c);
  const pesc = (A.p ?? 0.28) * a;
  const H = r * (e.massa > 2000 ? 0.62 : 0.68);
  const ang = A.p ? 0.65 - Math.min(0.35, A.p * 0.22) : 0.95;
  const nc = A.cabecas ?? 1;
  const zs = L * 0.4;
  const ys = Y + h * 0.18;
  for (let k = 0; k < nc; k++) {
    const dx = (k - (nc - 1) / 2) * w * 0.55;
    const cp = pesc + H * 0.35;
    const cy = ys + Math.cos(ang) * cp;
    const cz = zs + Math.sin(ang) * cp;
    const T = nc > 1 ? H * 0.55 : H;
    const f = A.f ?? 1;
    if (A.centauro) {
      por("esf", [0, Y + a * 0.42, L * 0.42], [w * 0.72, a * 0.75, w * 0.5], b);
      por("esf", [0, Y + a * 0.93, L * 0.44], [0.24, 0.28, 0.24], b, [0, 0, 0], "cabeca");
      por("esf", [0, Y + a * 0.97, L * 0.42], [0.27, 0.27, 0.26], A.crina, [0, 0, 0], "cabeca");
      olhos(0.055, Y + a * 0.94, L * 0.44 + 0.12, 0.035);
      for (const s of [-1, 1])
        por(
          "membro",
          [s * w * 0.4, Y + a * 0.68, L * 0.42],
          [0.11, 0.62, 0.11],
          b,
          [0, 0, 0],
          s < 0 ? "bracoE" : "bracoD",
        );
      break;
    }
    por(
      "cil",
      [dx * 0.6, (ys + cy) / 2, (zs + cz) / 2],
      [T * 0.62, cp * 1.25, T * 0.62],
      c,
      [ang, 0, nc > 1 ? -dx * 0.5 : 0],
      "pescoco",
    );
    if (A.juba)
      por(
        "esf",
        [dx, cy - T * 0.05, cz - T * 0.12],
        [T * 1.5, T * 1.55, T * 0.9],
        A.juba,
        [0, 0, 0],
        "juba",
      );
    if (A.crina)
      por(
        "esf",
        [dx * 0.6, (ys + cy) / 2 + T * 0.22, (zs + cz) / 2 - T * 0.28],
        [T * 0.16, cp * 1.35 + T * 0.3, T * 0.4],
        A.crina,
        [ang, 0, 0],
        "pescoco",
      );
    por("esf", [dx, cy, cz + T * 0.1], [T * 0.72, T * 0.74, T * 0.9], c, [0.15, 0, 0], "cabeca");
    por(
      "esf",
      [dx, cy - T * 0.14, cz + T * 0.45 * f],
      [T * 0.42, T * 0.42, T * 0.62 * f],
      A.bico ? "#d9a531" : b,
      [0.25, 0, 0],
      "cabeca",
    );
    olhos(T * 0.3, cy + T * 0.1, cz + T * 0.38, T * 0.13);
    if (dx) for (const q of l.slice(-2)) q.p[0] += dx;
    if (!A.orelhaG)
      for (const s of [-1, 1])
        por(
          "cone",
          [dx + s * T * 0.26, cy + T * (0.36 + 0.1 * (A.orelha ?? 1)), cz - T * 0.05],
          [T * 0.24, T * 0.36 * (A.orelha ?? 1), T * 0.14],
          c,
          [-0.15, 0, -s * 0.35],
          "cabeca",
        );
    else
      for (const s of [-1, 1])
        por(
          "esf",
          [s * T * 0.62, cy + T * 0.05, cz - T * 0.12],
          [T * 0.85, T * 1.15, T * 0.1],
          b,
          [0, 0, s * 0.3],
          "cabeca",
        );
    if (A.tromba)
      por(
        "membro",
        [0, cy - T * 0.1, cz + T * 0.55],
        [T * 0.32, cy * 0.82, T * 0.32],
        c,
        [-0.12, 0, 0],
        "cabeca",
      );
    const osso = "#e4dac0";
    const ch = A.chifre;
    if (ch === "unico")
      por(
        "cone",
        [0, cy + T * 0.75, cz + T * 0.4],
        [T * 0.12, T * 1.3, T * 0.12],
        "#f4e3a8",
        [0.5, 0, 0],
        "cabeca",
      );
    else if (ch)
      for (const s of [-1, 1]) {
        const tc =
          T * { reto: 0.9, longo: 1.8, curvo: 0.75, ramos: 1.25, pas: 0.9, botao: 0.35 }[ch];
        const inc = { curvo: 1.1, ramos: 0.45, pas: 0.9 }[ch] ?? 0.2;
        por(
          "cone",
          [
            dx + s * (T * 0.18 + Math.sin(inc) * tc * 0.5),
            cy + T * 0.32 + Math.cos(inc) * tc * 0.5,
            cz - T * 0.05,
          ],
          [T * 0.14, tc, T * 0.14],
          osso,
          [-0.25, 0, -s * inc],
          "macho" + (["ramos", "reto", "pas"].includes(ch) && !A.asas ? "" : "0"),
        );
        if (ch === "ramos")
          for (const q of [0.45, 0.75])
            por(
              "cone",
              [
                dx + s * (T * 0.18 + Math.sin(inc) * tc * q),
                cy + T * 0.32 + Math.cos(inc) * tc * q + T * 0.1,
                cz + T * 0.15,
              ],
              [T * 0.09, T * 0.5, T * 0.09],
              osso,
              [0.8, 0, 0],
              "macho",
            );
        if (ch === "pas")
          por(
            "esf",
            [dx + s * T * 1.15, cy + T * 0.85, cz - T * 0.05],
            [T * 0.9, T * 0.7, T * 0.12],
            osso,
            [-0.3, 0, -s * 0.5],
            "macho",
          );
      }
    if (A.presas)
      for (const s of [-1, 1])
        por(
          "cone",
          [s * T * 0.26, cy - T * 0.3, cz + T * 0.6 * f],
          [T * 0.12, T * 0.4 * A.presas, T * 0.12],
          "#f1ead6",
          [A.presas > 1 ? 1.9 : 0.3, 0, -s * 0.4],
          "cabeca",
        );
  }
  const cc = (A.cauda ?? 0.3) * L * 0.55;
  por(
    A.caudaG ? "esf" : "cone",
    [
      0,
      Y + h * 0.12 - cc * (A.cauda > 1.3 ? 0.15 : 0.35),
      -L * 0.47 - cc * (A.cauda > 1.3 ? 0.45 : 0.25),
    ],
    A.caudaG ? [h * 0.45 * A.caudaG, h * 0.45 * A.caudaG, cc * 1.25] : [h * 0.16, cc, h * 0.16],
    A.caudaG && !A.crina ? c : (A.crina ?? c),
    A.caudaG ? [-0.45, 0, 0] : [A.cauda > 1.3 ? -1.8 : -2.7, 0, 0],
    "cauda",
  );
  if (A.riscas)
    for (let k = 0; k < 7; k++)
      por(
        "esf",
        [0, Y + h * 0.03, L * (0.38 - k * 0.125)],
        [w * 1.06, h * 1.03, L * 0.035],
        "#1f1c1b",
      );
  if (A.faixa)
    for (const s of [-1, 1])
      por("esf", [s * w * 0.4, Y - h * 0.12, 0], [w * 0.28, h * 0.14, L * 0.7], A.faixa);
  if (A.manchas)
    for (let k = 0; k < 16; k++) {
      const g = ruidoCasa(k, 3) * 6.28;
      const z = (ruidoCasa(k, 9) - 0.5) * 0.8;
      const q = Math.sqrt(1 - z * z * 1.3);
      por(
        "esf",
        [Math.cos(g) * w * 0.49 * q, Y + Math.abs(Math.sin(g)) * h * 0.46 * q, z * L],
        [w * 0.2, h * 0.16, L * 0.07],
        A.manchas === 3 ? b : A.manchas === 2 ? "#9a6230" : "#3a2a1c",
      );
    }
  if (A.espinhos) por("esf", [0, Y + h * 0.15, -L * 0.08], [w * 1.2, h * 1.1, L * 0.95], "#4a3d31");
  if (A.asas)
    for (const s of [-1, 1])
      por(
        "esf",
        [s * w * 0.3, Y + h * 0.35, L * 0.12],
        [a * 2.3, h * 0.08, L * 0.62],
        A.bico ? b : (A.crina ?? b),
        [0, 0, 0],
        s < 0 ? "asaE" : "asaD",
      );
  const g = Math.max(r * 0.15, a * 0.1) * (e.massa > 2000 ? 1.35 : 1);
  const alto = rep < 1 ? Y : a;
  const pz = [-L * 0.31, L * 0.3];
  [
    [-1, pz[0]],
    [1, pz[0]],
    [-1, pz[1]],
    [1, pz[1]],
  ].forEach(([s, z], i) => {
    if (e.pernas === 2 && i > 1) return;
    por(
      "membro",
      [s * w * (rep < 1 ? 0.45 : 0.3), alto, e.pernas === 2 ? 0 : z],
      [g, alto, g],
      c,
      [0, 0, 0],
      "perna" + i,
    );
  });
  return {
    l,
    tam: Math.max(...l.filter((q) => q.papel === "cabeca").map((q) => q.p[1])) + H * 0.4,
  };
}

const ORDEM = [0, 2, 1, 3]; // a biblioteca dá trás, frente, trás, frente
/** Desenha animais com cópias baratas. uma = manada.criar(especie); uma.por({ x, y, z, rumo, massa, patas, fase, voa, acao, macho }) */
export function criarBichos(cena) {
  const { render } = cena;
  const [X, Y, Z] = cena.origem ?? [0, 0, 0];
  const M = render.malha;
  const malhas = {
    esf: M.esfera(0.5, 10),
    cil: M.cilindro(0.5, 1, 7, 0.42),
    cone: M.cilindro(0.5, 1, 6, 0.04),
    cx: M.caixa(1, 1, 1),
  };
  malhas.membro = (() => {
    const g = new Geo();
    const b = [1, 1, 1];
    g.tubo([0, 0, 0], [0, -1, 0], 0.62, 0.34, 6, b);
    g.tubo([0, -0.95, 0], [0, -1, 0], 0.42, 0.44, 6, [0.45, 0.4, 0.36]);
    return g.fim();
  })();
  const modelos = new Map();
  const quat = (cy, sy, rx, rz, o) => {
    // guinada (já em meio ângulo) · X · Z
    const a = Math.sin(rx / 2);
    const b = Math.cos(rx / 2);
    const c = Math.sin(rz / 2);
    const d = Math.cos(rz / 2);
    const x = a * d;
    const y = -a * c;
    const z = b * c;
    const w = b * d;
    o[4] = cy * x + sy * z;
    o[5] = cy * y + sy * w;
    o[6] = cy * z - sy * x;
    o[7] = cy * w - sy * y;
  };
  return {
    criar(especie) {
      if (!modelos.has(especie.id)) modelos.set(especie.id, pecas(especie));
      const mod = modelos.get(especie.id);
      const A = ASPETO[especie.id] ?? {};
      const objs = mod.l.map((q) =>
        render.criar(malhas[q.m], cena.mate, { cor: q.cor, emissivo: A.brilha ?? 0 }),
      );
      let foi = 0;
      return {
        tam: mod.tam,
        remover() {
          for (const o of objs) o.remover();
        },
        visivel(v) {
          for (const o of objs) o.visivel = v;
        },
        por(b) {
          const k = Math.cbrt((b.massa ?? especie.massa) / especie.massa);
          const yaw = Math.PI / 2 - b.rumo;
          const cy = Math.cos(yaw / 2);
          const sy = Math.sin(yaw / 2);
          const C = Math.cos(yaw);
          const S = Math.sin(yaw);
          const an = especie.anca * k;
          const deitado = b.acao === "dormir";
          const bebe = b.acao === "pastar" || b.acao === "beber" || b.acao === "comerCarne";
          const t = b.tempo ?? 0;
          foi += ((bebe ? 1 : 0) - foi) * 0.12;
          // a passo o tronco sobe um pouco duas vezes por passada; a galope balança mais
          const salto =
            b.velocidade > 0.05 && !b.voa
              ? Math.sin(b.fase * Math.PI * 4) * 0.02 * an * Math.min(3, 1 + b.velocidade / 4)
              : 0;
          const baixo = deitado && !b.voa ? -an * 0.62 : salto;
          const corp = b.voa ? 0.05 : 0;
          objs.forEach((o, i) => {
            const q = mod.l[i];
            let [x, y, z] = q.p;
            let [ex, ey, ez] = q.t;
            let [rx, , rz] = q.rot;
            const papel = q.papel;
            if (papel === "macho" && !b.macho) {
              o.visivel = false;
              return;
            }
            let sobe = baixo;
            if (papel.startsWith("perna")) {
              const n = +papel[5];
              const p = b.voa
                ? [-0.3 * especie.anca, 0.4 * especie.anca]
                : b.patas
                  ? [b.patas[ORDEM[n]][0] / k, b.patas[ORDEM[n]][1] / k]
                  : [0, 0];
              if (deitado && !b.voa) {
                ey *= 0.4;
              } else {
                const alto = Math.max(ey * 0.3, ey - p[1] + salto / k);
                const c = Math.hypot(alto, p[0]);
                ey = c;
                rx = -Math.atan2(p[0], alto);
              }
            } else if (
              papel === "cabeca" ||
              papel === "pescoco" ||
              papel === "juba" ||
              papel.startsWith("macho")
            ) {
              if (
                foi > 0.01 &&
                especie.pernas === 4 &&
                !ASPETO[especie.id]?.tromba &&
                !ASPETO[especie.id]?.centauro
              ) {
                // baixa o pescoço até ao chão, à volta do ombro
                const oy = (mod.ombroY ??= Math.min(
                  ...mod.l
                    .filter((u) => u.papel === "pescoco")
                    .map((u) => u.p[1] - Math.cos(u.rot[0]) * u.t[1] * 0.4),
                ));
                const oz = (mod.ombroZ ??= Math.min(
                  ...mod.l
                    .filter((u) => u.papel === "pescoco")
                    .map((u) => u.p[2] - Math.sin(u.rot[0]) * u.t[1] * 0.4),
                ));
                if (mod.dobra === undefined) {
                  const cab = mod.l.find((u) => u.papel === "cabeca");
                  const dy = cab.p[1] - oy;
                  const dz = cab.p[2] - oz;
                  const l = Math.hypot(dy, dz);
                  const alvo = Math.max(-0.95, -(oy - cab.t[1] * 0.4) / l);
                  mod.dobra = Math.atan2(dy, dz) - Math.asin(alvo);
                }
                const g = mod.dobra * foi;
                const dy = y - oy;
                const dz = z - oz;
                const c = Math.cos(g);
                const s = Math.sin(g);
                y = oy + dy * c - dz * s;
                z = oz + dy * s + dz * c;
                rx += g;
              }
            } else if (papel === "cauda") rx += Math.sin(t * 2.3 + i) * 0.06;
            else if (papel === "asaE" || papel === "asaD") {
              const s = papel === "asaE" ? -1 : 1;
              if (b.voa) {
                const g =
                  0.25 +
                  Math.sin(t * Math.min(40, 9 / Math.cbrt(Math.max(0.02, especie.massa)) + 3)) *
                    0.65;
                rz = s * g;
                x += s * ex * 0.46 * Math.cos(g);
                y += ex * 0.46 * Math.sin(g);
              } else {
                ex *= 0.34;
                ez *= 1.35;
                z -= ez * 0.2;
                rz = -s * 1.1;
                x += s * ex * 0.35;
              }
            } else if (papel === "bracoE" || papel === "bracoD")
              rx =
                Math.sin(b.fase * Math.PI * 2 + (papel === "bracoE" ? 0 : Math.PI)) *
                Math.min(0.7, b.velocidade * 0.35);
            else if (papel === "bracoFrente") rx = -1.45 + Math.sin(t * 2 + i) * 0.08;
            else if (papel === "mole") {
              const m = 1 + Math.sin(t * 3 + b.velocidade * 4) * 0.06 * (1 + b.velocidade);
              ey *= m;
              ex /= Math.sqrt(m);
              ez /= Math.sqrt(m);
              y *= m;
              sobe = 0;
            } else if (papel === "fogo") {
              const m = 1 + Math.sin(t * 9 + i) * 0.15;
              ey *= m;
              y += Math.sin(t * 1.3) * 0.2;
            }
            x *= k;
            y = y * k + sobe + corp;
            z *= k;
            o.t[0] = b.x + x * C + z * S + X;
            o.t[1] = b.y + y + Y;
            o.t[2] = b.z - x * S + z * C + Z;
            quat(cy, sy, rx, rz, o.t);
            o.visivel = true;
            o.escala(ex * k, ey * k, ez * k); // escala() também envia a posição e a rotação
          });
        },
      };
    },
  };
}

export { corLinear, mistura, ruidoCasa };
