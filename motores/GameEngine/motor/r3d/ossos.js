// Os ossos de um modelo, por cima da animação: onde estão, e rodá-los ou movê-los com tudo o que levam.
// Os lugares são no espaço do modelo, em modelo._mundo (16 números por nó).
import { compor, decompor, multiplicar } from "../core/mat.js";
import { rodarVetor } from "../core/vetores.js";

/** @typedef {import("../core/vetores.js").Vetor} Vetor */
/** @typedef {import("../core/vetores.js").Rotacao} Rotacao */

/** @type {WeakMap<object[], Ossos>} Um por ficheiro: as cópias do modelo usam o mesmo. */
const jaFeitos = new WeakMap();

const lugar = [0, 0, 0];
const tamanho = [1, 1, 1];

/** Quem é filho de quem, e a pose de repouso. */
export class Ossos {
  /** @param {object} gltf */
  constructor(gltf) {
    /** @type {object[]} */
    this.nos = gltf.nos;
    /** @type {number[]} O pai vem sempre antes do filho. */
    this.ordem = gltf.ordem;
    /** @type {Map<number, number[]>} */
    this.ramos = new Map();
    /** @type {Float32Array} Onde está cada nó sem animação. */
    this.repouso = new Float32Array(gltf.nos.length * 16);
    const local = new Float32Array(16);
    for (const i of this.ordem) {
      const { t, r, s, pai } = this.nos[i];
      compor(local, t, r, s);
      if (pai < 0) this.repouso.set(local, i * 16);
      else multiplicar(this.repouso, this.repouso, local, pai * 16, 0, i * 16);
    }
  }

  /** @param {string} nome @returns {number} -1 se não houver. */
  indice(nome) {
    return this.nos.findIndex((no) => no.nome === nome);
  }

  /** O nó e todos os que ele leva. @param {number} no @returns {number[]} */
  ramo(no) {
    if (!this.ramos.has(no)) {
      const dentro = new Set([no]);
      for (const i of this.ordem) if (dentro.has(this.nos[i].pai)) dentro.add(i);
      this.ramos.set(no, [...dentro]);
    }
    return this.ramos.get(no);
  }

  /** @param {number} no @param {number} dentroDe @returns {boolean} */
  desceDe(no, dentroDe) {
    let i = no;
    while (i >= 0 && i !== dentroDe) i = this.nos[i].pai;
    return i === dentroDe;
  }
}

/** @param {object} gltf @returns {Ossos} */
export function ossosDe(gltf) {
  if (!jaFeitos.has(gltf.nos)) jaFeitos.set(gltf.nos, new Ossos(gltf));
  return jaFeitos.get(gltf.nos);
}

/**
 * @param {Float32Array} matrizes
 * @param {number} no
 * @returns {Vetor}
 */
export function lugarDe(matrizes, no) {
  const inicio = no * 16 + 12;
  return [matrizes[inicio], matrizes[inicio + 1], matrizes[inicio + 2]];
}

/**
 * @param {Float32Array} matrizes
 * @param {number} no
 * @returns {Rotacao}
 */
export function rotacaoDe(matrizes, no) {
  const rotacao = [0, 0, 0, 1];
  decompor(matrizes, lugar, rotacao, tamanho, no * 16);
  return rotacao;
}

/**
 * Roda uns nós à volta de um ponto.
 * @param {Float32Array} matrizes
 * @param {number[]} nos
 * @param {Vetor} centro
 * @param {Rotacao} rotacao
 */
export function rodarNos(matrizes, nos, centro, rotacao) {
  const eixos = [
    rodarVetor(rotacao, [1, 0, 0]),
    rodarVetor(rotacao, [0, 1, 0]),
    rodarVetor(rotacao, [0, 0, 1]),
  ];
  for (const no of nos) {
    for (let coluna = 0; coluna < 4; coluna++) {
      const inicio = no * 16 + coluna * 4;
      const fora = coluna === 3 ? centro : [0, 0, 0];
      const x = matrizes[inicio] - fora[0];
      const y = matrizes[inicio + 1] - fora[1];
      const z = matrizes[inicio + 2] - fora[2];
      for (let i = 0; i < 3; i++)
        matrizes[inicio + i] = eixos[0][i] * x + eixos[1][i] * y + eixos[2][i] * z + fora[i];
    }
  }
}

/**
 * @param {Float32Array} matrizes
 * @param {number[]} nos
 * @param {Vetor} quanto
 */
export function moverNos(matrizes, nos, quanto) {
  for (const no of nos) {
    for (let i = 0; i < 3; i++) matrizes[no * 16 + 12 + i] += quanto[i];
  }
}
