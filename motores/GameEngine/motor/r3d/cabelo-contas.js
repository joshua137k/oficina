// As contas do cabelo: o lugar de um osso, rodar pontos, e esticar uma cadeia de pontos ao comprimento certo.
import { decompor } from "../core/mat.js";

/**
 * O lugar de um osso no mundo, a partir da pose de repouso.
 * @typedef {object} Pose
 * @property {Float64Array} p Posição.
 * @property {Float64Array} q Rotação (x, y, z, w).
 * @property {number} e Escala, igual para os três eixos.
 */

const lugar = new Float32Array(3);
const rotacao = new Float32Array(4);
const escala = new Float32Array(3);

/** @returns {Pose} */
export function novaPose() {
  return { p: new Float64Array(3), q: Float64Array.of(0, 0, 0, 1), e: 1 };
}

/**
 * @param {Pose} pose
 * @param {Float32Array} matriz 4 por 4, por colunas.
 */
export function poseDaMatriz(pose, matriz) {
  decompor(matriz, lugar, rotacao, escala);
  pose.p.set(lugar);
  pose.q.set(rotacao);
  const [x, y, z, w] = rotacao;
  const tamanho = Math.hypot(x, y, z, w) || 1;
  for (let i = 0; i < 4; i++) pose.q[i] /= tamanho;
  pose.e = (Math.abs(escala[0]) + Math.abs(escala[1]) + Math.abs(escala[2])) / 3 || 1;
}

/**
 * @param {Pose} para
 * @param {Pose} de
 */
export function copiarPose(para, de) {
  para.p.set(de.p);
  para.q.set(de.q);
  para.e = de.e;
}

/**
 * Entre duas poses: t = 0 é a primeira, 1 é a segunda.
 * @param {Pose} para
 * @param {Pose} uma
 * @param {Pose} outra
 * @param {number} t
 */
export function misturarPose(para, uma, outra, t) {
  let igual = 0;
  for (let i = 0; i < 4; i++) igual += uma.q[i] * outra.q[i];
  const lado = igual < 0 ? -1 : 1;
  // com ângulos grandes, a mistura simples anda mais depressa a meio
  const angulo = Math.acos(Math.min(1, Math.abs(igual)));
  const seno = Math.sin(angulo);
  const deUma = seno > 1e-4 ? Math.sin((1 - t) * angulo) / seno : 1 - t;
  const deOutra = (seno > 1e-4 ? Math.sin(t * angulo) / seno : t) * lado;
  let soma = 0;
  for (let i = 0; i < 4; i++) {
    para.q[i] = uma.q[i] * deUma + outra.q[i] * deOutra;
    soma += para.q[i] * para.q[i];
  }
  const tamanho = Math.sqrt(soma) || 1;
  for (let i = 0; i < 4; i++) para.q[i] /= tamanho;
  for (let i = 0; i < 3; i++) para.p[i] = uma.p[i] + (outra.p[i] - uma.p[i]) * t;
  para.e = uma.e + (outra.e - uma.e) * t;
}

/**
 * A rotação em nove números, por linhas.
 * @param {ArrayLike<number>} q
 * @param {Float64Array} para
 */
export function matrizDoGiro(q, para) {
  const x = q[0];
  const y = q[1];
  const z = q[2];
  const w = q[3];
  para[0] = 1 - 2 * (y * y + z * z);
  para[1] = 2 * (x * y - w * z);
  para[2] = 2 * (x * z + w * y);
  para[3] = 2 * (x * y + w * z);
  para[4] = 1 - 2 * (x * x + z * z);
  para[5] = 2 * (y * z - w * x);
  para[6] = 2 * (x * z - w * y);
  para[7] = 2 * (y * z + w * x);
  para[8] = 1 - 2 * (x * x + y * y);
}

const matrizUma = new Float64Array(9);
const matrizOutra = new Float64Array(9);

/**
 * O movimento que leva o que estava preso a uma pose para a outra: nove números de rotação (com a escala) e três de
 * posição.
 * @param {Pose} antes
 * @param {Pose} agora
 * @param {Float64Array} para
 */
export function movimentoEntre(antes, agora, para) {
  matrizDoGiro(antes.q, matrizUma);
  matrizDoGiro(agora.q, matrizOutra);
  const cresce = agora.e / antes.e;
  for (let linha = 0; linha < 3; linha++) {
    for (let coluna = 0; coluna < 3; coluna++) {
      let soma = 0;
      for (let k = 0; k < 3; k++) soma += matrizOutra[linha * 3 + k] * matrizUma[coluna * 3 + k];
      para[linha * 3 + coluna] = soma * cresce;
    }
  }
  for (let linha = 0; linha < 3; linha++) {
    const o = linha * 3;
    const levado = para[o] * antes.p[0] + para[o + 1] * antes.p[1] + para[o + 2] * antes.p[2];
    para[9 + linha] = agora.p[linha] - levado;
  }
}

/**
 * Leva um ponto com um movimento (ver movimentoEntre).
 * @param {Float64Array} m
 * @param {Float64Array} pontos
 * @param {number} o Onde está o ponto.
 */
export function levar(m, pontos, o) {
  const x = pontos[o];
  const y = pontos[o + 1];
  const z = pontos[o + 2];
  pontos[o] = m[0] * x + m[1] * y + m[2] * z + m[9];
  pontos[o + 1] = m[3] * x + m[4] * y + m[5] * z + m[10];
  pontos[o + 2] = m[6] * x + m[7] * y + m[8] * z + m[11];
}

const MAIS_COMPRIDA = 128;
const normalX = new Float64Array(MAIS_COMPRIDA);
const normalY = new Float64Array(MAIS_COMPRIDA);
const normalZ = new Float64Array(MAIS_COMPRIDA);
const acima = new Float64Array(MAIS_COMPRIDA);
const falta = new Float64Array(MAIS_COMPRIDA);

/**
 * Põe todos os bocados de uma cadeia no comprimento certo, de uma vez: cada ponto cede metade, e o que um cede conta
 * para o seguinte. É um sistema com três diagonais. Os dois primeiros pontos estão presos.
 * @param {Float64Array} x Os pontos, três números cada um.
 * @param {number} base Onde começa a cadeia.
 * @param {number} pontos
 * @param {Float64Array} comprimentos O de cada bocado: o i vai do ponto i - 1 ao i.
 * @param {number} dela Onde começam os comprimentos desta cadeia.
 * @param {number} escala
 */
export function acertarCadeia(x, base, pontos, comprimentos, dela, escala) {
  let antes = 0;
  let faltaAntes = 0;
  for (let i = 2; i < pontos; i++) {
    const o = base + i * 3;
    const dx = x[o] - x[o - 3];
    const dy = x[o + 1] - x[o - 2];
    const dz = x[o + 2] - x[o - 1];
    const tamanho = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
    normalX[i] = dx / tamanho;
    normalY[i] = dy / tamanho;
    normalZ[i] = dz / tamanho;
    let abaixo = 0;
    if (i > 2) {
      abaixo = -(
        normalX[i] * normalX[i - 1] +
        normalY[i] * normalY[i - 1] +
        normalZ[i] * normalZ[i - 1]
      );
      acima[i - 1] = abaixo / antes;
    }
    // o segundo ponto não cede: o primeiro bocado solto só tem um lado
    const meio = (i > 2 ? 2 : 1) - (i > 2 ? abaixo * acima[i - 1] : 0) + 1e-6;
    faltaAntes = tamanho - comprimentos[dela + i] * escala - (i > 2 ? abaixo * faltaAntes : 0);
    faltaAntes /= meio;
    falta[i] = faltaAntes;
    antes = meio;
  }
  let forca = 0;
  for (let i = pontos - 1; i >= 2; i--) {
    forca = falta[i] - (i < pontos - 1 ? acima[i] * forca : 0);
    const o = base + i * 3;
    x[o] -= normalX[i] * forca;
    x[o + 1] -= normalY[i] * forca;
    x[o + 2] -= normalZ[i] * forca;
    if (i > 2) {
      x[o - 3] += normalX[i] * forca;
      x[o - 2] += normalY[i] * forca;
      x[o - 1] += normalZ[i] * forca;
    }
  }
}
