// Contas das cenas: matrizes afins, ângulos em graus e triângulos.
import {
  compor,
  decompor,
  GRAUS,
  identidade,
  multiplicar,
  quatEixo,
  quatEuler,
  quatMultiplicar,
} from "../core/mat.js";

export {
  compor,
  decompor,
  GRAUS,
  identidade,
  multiplicar,
  quatEixo,
  quatEuler,
  quatMultiplicar,
};

const q = [0, 0, 0, 1];
/** Matriz local a partir de posição, rotação em graus (X, depois Y, depois Z) e escala. */
export function deTransformacao(o, pos, rot, escala) {
  quatEuler(rot[0] * GRAUS, rot[1] * GRAUS, rot[2] * GRAUS, q);
  return compor(o, pos, q, escala);
}

/** Inversa de uma matriz afim (rotação, escala e translação). */
export function inversa(m, o = new Float32Array(16)) {
  const a = m[0];
  const b = m[4];
  const c = m[8];
  const d = m[1];
  const e = m[5];
  const f = m[9];
  const g = m[2];
  const h = m[6];
  const i = m[10];
  const A = e * i - f * h;
  const B = f * g - d * i;
  const C = d * h - e * g;
  const det = a * A + b * B + c * C || 1e-20;
  o[0] = A / det;
  o[4] = (c * h - b * i) / det;
  o[8] = (b * f - c * e) / det;
  o[1] = B / det;
  o[5] = (a * i - c * g) / det;
  o[9] = (c * d - a * f) / det;
  o[2] = C / det;
  o[6] = (b * g - a * h) / det;
  o[10] = (a * e - b * d) / det;
  o[3] = o[7] = o[11] = 0;
  o[15] = 1;
  const x = m[12];
  const y = m[13];
  const z = m[14];
  o[12] = -(o[0] * x + o[4] * y + o[8] * z);
  o[13] = -(o[1] * x + o[5] * y + o[9] * z);
  o[14] = -(o[2] * x + o[6] * y + o[10] * z);
  return o;
}

/** Quaternião [x, y, z, w] para graus, na mesma ordem de quatEuler. */
export function grausDeQuat([x, y, z, w], o = [0, 0, 0]) {
  const s = 2 * (w * y - x * z);
  if (Math.abs(s) > 0.999999) {
    o[0] = 0;
    o[1] = Math.sign(s) * 90;
    o[2] = Math.atan2(-2 * (x * y - w * z), 1 - 2 * (x * x + z * z)) / GRAUS;
    return o;
  }
  o[0] = Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)) / GRAUS;
  o[1] = Math.asin(s) / GRAUS;
  o[2] = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)) / GRAUS;
  return o;
}

/** Quaternião para [eixo * ângulo], como a física pede. */
export function eixoDeQuat([x, y, z, w]) {
  if (w < 0) {
    x = -x;
    y = -y;
    z = -z;
    w = -w;
  }
  const s = Math.hypot(x, y, z);
  if (s < 1e-9) return [0, 0, 0];
  const k = (2 * Math.atan2(s, w)) / s;
  return [x * k, y * k, z * k];
}

/** Separa uma matriz em { pos, quat, escala }. */
export function partes(m) {
  const p = [0, 0, 0];
  const r = [0, 0, 0, 1];
  const s = [1, 1, 1];
  decompor(m, p, r, s);
  return { pos: p, quat: r, escala: s };
}

/** Um ponto passado por uma matriz. */
export const ponto = (m, [x, y, z]) => [
  m[0] * x + m[4] * y + m[8] * z + m[12],
  m[1] * x + m[5] * y + m[9] * z + m[13],
  m[2] * x + m[6] * y + m[10] * z + m[14],
];
/** Uma direção passada por uma matriz (sem a translação). */
export const direcao = (m, [x, y, z]) => [
  m[0] * x + m[4] * y + m[8] * z,
  m[1] * x + m[5] * y + m[9] * z,
  m[2] * x + m[6] * y + m[10] * z,
];
export const unitario = (v) => {
  const l = Math.hypot(...v) || 1;
  return v.map((x) => x / l);
};

/** Os triângulos de uma malha no mundo, para a física (criarMalha). */
export function triangulosDe(geo, m) {
  const p = geo.posicao;
  const vertices = new Float32Array(p.length);
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i];
    const y = p[i + 1];
    const z = p[i + 2];
    vertices[i] = m[0] * x + m[4] * y + m[8] * z + m[12];
    vertices[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    vertices[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  }
  return { vertices, indices: Uint32Array.from(geo.indices) };
}

/**
 * As 12 arestas de uma caixa, como o editor as desenha: [de, para].
 * @param {ArrayLike<number>} matriz Da caixa para o mundo.
 * @param {number[]} meio Meio tamanho.
 * @param {number[]} [centro]
 * @returns {number[][][]}
 */
export function arestasDaCaixa(matriz, meio, centro = [0, 0, 0]) {
  const canto = (qual) =>
    ponto(
      matriz,
      centro.map((metros, eixo) => metros + (qual & (1 << eixo) ? meio[eixo] : -meio[eixo])),
    );
  const arestas = [];
  for (let qual = 0; qual < 8; qual++) {
    for (const eixo of [1, 2, 4])
      if (!(qual & eixo)) arestas.push([canto(qual), canto(qual | eixo)]);
  }
  return arestas;
}
