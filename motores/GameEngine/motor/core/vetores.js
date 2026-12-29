// Contas com vetores [x, y, z] e rotações [x, y, z, w]. Devolvem sempre uma lista nova.

/** @typedef {number[]} Vetor Três números: x, y, z. */
/** @typedef {number[]} Rotacao Um quaternião: x, y, z, w. */

/** @type {Rotacao} */
export const SEM_RODAR = [0, 0, 0, 1];

/** @type {(um: Vetor, outro: Vetor) => Vetor} */
export const somar = (um, outro) => [um[0] + outro[0], um[1] + outro[1], um[2] + outro[2]];
/** @type {(um: Vetor, outro: Vetor) => Vetor} */
export const tirar = (um, outro) => [um[0] - outro[0], um[1] - outro[1], um[2] - outro[2]];
/** @type {(vetor: Vetor, vezes: number) => Vetor} */
export const esticar = (vetor, vezes) => [vetor[0] * vezes, vetor[1] * vezes, vetor[2] * vezes];
/** @type {(um: Vetor, outro: Vetor) => number} */
export const escalar = (um, outro) => um[0] * outro[0] + um[1] * outro[1] + um[2] * outro[2];
/** @type {(vetor: Vetor) => number} */
export const medida = (vetor) => Math.hypot(vetor[0], vetor[1], vetor[2]);
/** @type {(um: Vetor, outro: Vetor) => number} */
export const distanciaEntre = (um, outro) => medida(tirar(um, outro));
/** @type {(um: Vetor, outro: Vetor, quanto: number) => Vetor} */
export const entre = (um, outro, quanto) => somar(um, esticar(tirar(outro, um), quanto));
/** @type {(um: Vetor, outro: Vetor) => Vetor} */
export const cruzar = (um, outro) => [
  um[1] * outro[2] - um[2] * outro[1],
  um[2] * outro[0] - um[0] * outro[2],
  um[0] * outro[1] - um[1] * outro[0],
];

/**
 * Com a medida 1. Um vetor sem medida dá a reserva.
 * @param {Vetor} vetor
 * @param {Vetor} [reserva]
 * @returns {Vetor}
 */
export function direcaoDe(vetor, reserva = [0, 1, 0]) {
  const quanto = medida(vetor);
  return quanto > 1e-9 ? esticar(vetor, 1 / quanto) : [...reserva];
}

/**
 * A parte de um vetor que não vai ao longo do eixo.
 * @param {Vetor} vetor
 * @param {Vetor} eixo Com a medida 1.
 * @returns {Vetor}
 */
export const semEixo = (vetor, eixo) => tirar(vetor, esticar(eixo, escalar(vetor, eixo)));

/**
 * O ângulo entre dois vetores, em radianos.
 * @param {Vetor} um
 * @param {Vetor} outro
 * @returns {number}
 */
export const anguloEntre = (um, outro) => Math.atan2(medida(cruzar(um, outro)), escalar(um, outro));

// ---------- rotações ----------

/**
 * @param {Vetor} eixo Com a medida 1.
 * @param {number} angulo Em radianos.
 * @returns {Rotacao}
 */
export function rotacaoNoEixo(eixo, angulo) {
  const seno = Math.sin(angulo / 2);
  return [eixo[0] * seno, eixo[1] * seno, eixo[2] * seno, Math.cos(angulo / 2)];
}

/**
 * Primeiro a segunda, depois a primeira.
 * @param {Rotacao} depois
 * @param {Rotacao} antes
 * @returns {Rotacao}
 */
export function juntarRotacoes([ax, ay, az, aw], [bx, by, bz, bw]) {
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

/** @type {(rotacao: Rotacao) => Rotacao} */
export const rotacaoContraria = ([x, y, z, w]) => [-x, -y, -z, w];

/**
 * @param {Rotacao} rotacao
 * @param {Vetor} vetor
 * @returns {Vetor}
 */
export function rodarVetor([x, y, z, w], vetor) {
  const eixo = [x, y, z];
  const metade = cruzar(eixo, vetor);
  const volta = cruzar(eixo, metade);
  return [0, 1, 2].map((i) => vetor[i] + 2 * (w * metade[i] + volta[i]));
}

/**
 * A rotação mais curta que leva uma direção à outra.
 * @param {Vetor} de Com a medida 1.
 * @param {Vetor} para Com a medida 1.
 * @param {Vetor} [eixoSeOpostas] À volta de que eixo se roda, se forem opostas.
 * @returns {Rotacao}
 */
export function rotacaoEntre(de, para, eixoSeOpostas = [1, 0, 0]) {
  const iguais = escalar(de, para);
  if (iguais < -0.9999) return rotacaoNoEixo(direcaoDe(semEixo(eixoSeOpostas, de)), Math.PI);
  const eixo = cruzar(de, para);
  return normalizar([eixo[0], eixo[1], eixo[2], 1 + iguais]);
}

/** @param {Rotacao} rotacao @returns {Rotacao} */
export function normalizar(rotacao) {
  const quanto = Math.hypot(...rotacao) || 1;
  return rotacao.map((valor) => valor / quanto);
}

/**
 * Uma rotação feita só em parte: 0 não roda, 1 roda tudo.
 * @param {Rotacao} rotacao
 * @param {number} quanto
 * @returns {Rotacao}
 */
export function parteDaRotacao(rotacao, quanto) {
  if (quanto >= 1) return rotacao;
  const [x, y, z, w] = rotacao[3] < 0 ? rotacao.map((valor) => -valor) : rotacao;
  const seno = Math.hypot(x, y, z);
  if (seno < 1e-7 || quanto <= 0) return SEM_RODAR;
  const angulo = 2 * Math.atan2(seno, w);
  return rotacaoNoEixo([x / seno, y / seno, z / seno], angulo * quanto);
}

/**
 * Entre duas rotações, pelo caminho mais curto.
 * @param {Rotacao} de
 * @param {Rotacao} para
 * @param {number} quanto
 * @returns {Rotacao}
 */
export function entreRotacoes(de, para, quanto) {
  const falta = juntarRotacoes(para, rotacaoContraria(de));
  return normalizar(juntarRotacoes(parteDaRotacao(falta, quanto), de));
}

/**
 * Quantos radianos roda uma rotação, de 0 a π.
 * @param {Rotacao} rotacao
 * @returns {number}
 */
export const anguloDaRotacao = ([x, y, z, w]) => 2 * Math.atan2(Math.hypot(x, y, z), Math.abs(w));
