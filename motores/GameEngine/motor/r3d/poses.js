// As poses de um esqueleto: ler uma animação num instante e misturar duas.
import { slerp } from "../core/mat.js";

/**
 * @typedef {object} Pose
 * @property {Float32Array} t As posições: três números por nó.
 * @property {Float32Array} r As rotações: quatro por nó.
 * @property {Float32Array} s As escalas: três por nó.
 * @property {Float32Array} f Os pesos das formas de todos os nós.
 */

const QUANTOS = { t: 3, r: 4, s: 3 };

/** @type {WeakMap<object, Pose[]>} */
const rascunhos = new WeakMap();

/**
 * Três poses para fazer contas (a passagem, a camada e a mistura), as mesmas para todas as cópias do
 * modelo: só valem até ao fim da conta.
 * @param {object} g O glTF.
 * @returns {Pose[]}
 */
export function posesDeRascunho(g) {
  if (!rascunhos.has(g)) {
    const nova = () => pose(g.nos.length, g.totalDeFormas);
    rascunhos.set(g, [nova(), nova(), nova()]);
  }
  return rascunhos.get(g);
}

/** @param {Pose} uma @returns {Pose} */

/** @param {Pose} de @param {Pose} para */
export function passarPose(de, para) {
  para.t.set(de.t);
  para.r.set(de.r);
  para.s.set(de.s);
  para.f.set(de.f);
}

/**
 * a = a + (b - a) * k, só nos ossos da máscara (ou em todos, sem máscara).
 * @param {object} g O glTF.
 * @param {Pose} a
 * @param {Pose} b
 * @param {number} k
 * @param {Uint8Array | null} [mascara] Um número por nó.
 */
export function misturarPoses(g, a, b, k, mascara) {
  for (let i = 0; i < g.nos.length; i++) {
    if (mascara && !mascara[i]) continue;
    for (let e = 0; e < 3; e++) {
      a.t[i * 3 + e] += (b.t[i * 3 + e] - a.t[i * 3 + e]) * k;
      a.s[i * 3 + e] += (b.s[i * 3 + e] - a.s[i * 3 + e]) * k;
    }
    slerp(a.r, i * 4, a.r, i * 4, b.r, i * 4, k);
    const { formas } = g.nos[i];
    for (let e = formas?.de, fim = e + formas?.nomes.length; e < fim; e++)
      a.f[e] += (b.f[e] - a.f[e]) * k;
  }
}

/**
 * @param {number} n Quantos nós.
 * @param {number} formas Quantas formas, em todos os nós.
 * @returns {Pose}
 */
export function pose(n, formas) {
  return {
    t: new Float32Array(n * 3),
    r: new Float32Array(n * 4),
    s: new Float32Array(n * 3),
    f: new Float32Array(formas),
  };
}

/**
 * Escreve em p a pose de uma animação num instante. Sem animação, a de repouso.
 * @param {object} g O glTF.
 * @param {{ duracao: number, canais: object[] } | null} anim
 * @param {number} tempo Em segundos.
 * @param {Pose} p
 */
export function amostrar(g, anim, tempo, p) {
  for (let i = 0; i < g.nos.length; i++) {
    const n = g.nos[i];
    p.t[i * 3] = n.t[0];
    p.t[i * 3 + 1] = n.t[1];
    p.t[i * 3 + 2] = n.t[2];
    p.r[i * 4] = n.r[0];
    p.r[i * 4 + 1] = n.r[1];
    p.r[i * 4 + 2] = n.r[2];
    p.r[i * 4 + 3] = n.r[3];
    p.s[i * 3] = n.s[0];
    p.s[i * 3 + 1] = n.s[1];
    p.s[i * 3 + 2] = n.s[2];
    if (n.formas) p.f.set(n.formas.pesos, n.formas.de);
  }
  if (!anim) return;
  for (const c of anim.canais) {
    const ts = c.tempos;
    const v = c.valores;
    const formas = c.alvo === "f" ? g.nos[c.no].formas : null;
    const n = formas ? formas.nomes.length : QUANTOS[c.alvo];
    const destino = p[c.alvo];
    const o = formas ? formas.de : c.no * n;
    // último instante <= tempo
    let a = 0;
    let b = ts.length - 1;
    while (a < b) {
      const m = (a + b + 1) >> 1;
      if (ts[m] <= tempo) a = m;
      else b = m - 1;
    }
    const seg = Math.min(a + 1, ts.length - 1);
    const intervalo = ts[seg] - ts[a];
    const k = intervalo > 0 ? Math.min(1, Math.max(0, (tempo - ts[a]) / intervalo)) : 0;
    if (c.modo === "CUBICSPLINE") {
      const k2 = k * k;
      const k3 = k2 * k;
      const p0 = a * n * 3 + n;
      const m0 = a * n * 3 + 2 * n;
      const m1 = seg * n * 3;
      const p1 = seg * n * 3 + n;
      for (let i = 0; i < n; i++)
        destino[o + i] =
          (2 * k3 - 3 * k2 + 1) * v[p0 + i] +
          (k3 - 2 * k2 + k) * intervalo * v[m0 + i] +
          (-2 * k3 + 3 * k2) * v[p1 + i] +
          (k3 - k2) * intervalo * v[m1 + i];
      if (c.alvo === "r") {
        const l = Math.hypot(destino[o], destino[o + 1], destino[o + 2], destino[o + 3]) || 1;
        for (let i = 0; i < 4; i++) destino[o + i] /= l;
      }
    } else if (c.modo === "STEP") {
      for (let i = 0; i < n; i++) destino[o + i] = v[a * n + i];
    } else if (c.alvo === "r") {
      slerp(destino, o, v, a * 4, v, seg * 4, k);
    } else {
      for (let i = 0; i < n; i++)
        destino[o + i] = v[a * n + i] + (v[seg * n + i] - v[a * n + i]) * k;
    }
  }
}
