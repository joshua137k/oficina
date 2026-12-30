// Onde fica no mundo a caixa de um nó 2D, com a rotação e a âncora. É por ela que a vista 2D o escolhe e o contorna.

/** Os cantos, em volta: em cima à esquerda, em cima à direita, em baixo à direita, em baixo à esquerda. */
export const CANTOS = [
  [-1, 1],
  [1, 1],
  [1, -1],
  [-1, -1],
];
/** Um nó sem tamanho também se tem de poder agarrar. */
const MENOR = 0.3;

/**
 * @typedef {object} Caixa2D
 * @property {number} x O ponto do nó: é à volta dele que roda.
 * @property {number} y
 * @property {number} l A largura.
 * @property {number} a A altura.
 * @property {[number, number]} meio Do ponto do nó até ao meio da caixa, antes de rodar.
 * @property {number} cosseno
 * @property {number} seno
 */

/** @param {object} no Um No2D. @returns {Caixa2D} */
export function caixaDe(no) {
  // um nó que sabe onde está (o Mapa2D, que cresce a partir do canto e não roda) diz ele a caixa
  const sua = no.caixaNoMundo2d?.();
  if (sua) {
    const l = Math.max(MENOR, sua.l);
    const a = Math.max(MENOR, sua.a);
    return { x: sua.x, y: sua.y, l, a, meio: [0, 0], cosseno: 1, seno: 0 };
  }
  const { x, y, sx, sy, rot } = no.mundo2d;
  const [largura, altura] = no.caixa2d ? no.caixa2d() : [0.8, 0.8];
  const l = Math.max(MENOR, largura * Math.abs(sx));
  const a = Math.max(MENOR, altura * Math.abs(sy));
  const [ax, ay] = Array.isArray(no.ancora) ? no.ancora : [0.5, 0.5];
  const deLado = sx < 0 ? 1 - ax : ax;
  const meio = [(0.5 - deLado) * l, (0.5 - ay) * a];
  return { x, y, l, a, meio, cosseno: Math.cos(rot), seno: Math.sin(rot) };
}

/**
 * Um ponto da caixa no mundo.
 * @param {Caixa2D} caixa
 * @param {number} lado -1 é a esquerda, 1 a direita.
 * @param {number} alto -1 é em baixo, 1 em cima.
 * @returns {[number, number]}
 */
export function pontoDaCaixa({ x, y, l, a, meio, cosseno, seno }, lado, alto) {
  const dx = meio[0] + (lado * l) / 2;
  const dy = meio[1] + (alto * a) / 2;
  return [x + dx * cosseno - dy * seno, y + dx * seno + dy * cosseno];
}

/** @param {Caixa2D} caixa @returns {[number, number][]} */
export const cantosDa = (caixa) => CANTOS.map(([lado, alto]) => pontoDaCaixa(caixa, lado, alto));

/** Este ponto do mundo está na caixa? @param {Caixa2D} caixa @param {number} px @param {number} py */
export function dentroDa({ x, y, l, a, meio, cosseno, seno }, px, py) {
  const dx = px - x;
  const dy = py - y;
  const deLado = dx * cosseno + dy * seno - meio[0];
  const paraCima = dy * cosseno - dx * seno - meio[1];
  return Math.abs(deLado) <= l / 2 && Math.abs(paraCima) <= a / 2;
}

/**
 * Quanto rodou o rato à volta de um ponto, sem dar saltos de 360 graus ao passar para o outro lado.
 * @param {number} de Em radianos.
 * @param {number} ate
 */
export function anguloAndado(de, ate) {
  const volta = 2 * Math.PI;
  return ((((ate - de + Math.PI) % volta) + volta) % volta) - Math.PI;
}
