// Imagens para os rastos, feitas aqui, sem ficheiros. Da esquerda (o mais antigo) para a direita (junto à arma),
// repetem sem se ver a emenda. Em cima é a ponta, em baixo é a base. Cada uma faz-se na primeira vez que é pedida.
import { criarRuido } from "./ruido.js";

/**
 * @typedef {{ width: number, height: number, data: Uint8ClampedArray }} Imagem
 * @typedef {(aoLongo: number, altura: number) => number[]} Pintor
 *   aoLongo e altura de 0 a 1. Devolve [r, g, b, a] de 0 a 1.
 */

const LARGURA = 512;
const ALTURA = 128;

const ruido = criarRuido("rastos");

/**
 * Passa de 0 a 1 entre dois valores, sem quinas.
 * @param {number} inicio
 * @param {number} fim
 * @param {number} valor
 */
function entre(inicio, fim, valor) {
  const parte = Math.min(1, Math.max(0, (valor - inicio) / (fim - inicio)));
  return parte * parte * (3 - 2 * parte);
}

/**
 * Ruído que repete ao longo da imagem: dá a volta a um círculo.
 * @param {number} aoLongo 0 a 1.
 * @param {number} altura
 * @param {number} voltas O tamanho do círculo: quantas manchas cabem no comprimento.
 */
function emVolta(aoLongo, altura, voltas) {
  const angulo = aoLongo * Math.PI * 2;
  return ruido.d3(Math.cos(angulo) * voltas + 40, Math.sin(angulo) * voltas + 40, altura);
}

/** @param {Pintor} pintor @returns {Imagem} */
function pintar(pintor) {
  const data = new Uint8ClampedArray(LARGURA * ALTURA * 4);
  for (let linha = 0; linha < ALTURA; linha++) {
    const altura = 1 - (linha + 0.5) / ALTURA;
    for (let coluna = 0; coluna < LARGURA; coluna++) {
      const cor = pintor((coluna + 0.5) / LARGURA, altura);
      data.set(
        cor.map((valor) => valor * 255),
        (linha * LARGURA + coluna) * 4,
      );
    }
  }
  return { width: LARGURA, height: ALTURA, data };
}

/**
 * Línguas de fogo deitadas para trás, com o branco junto ao fio e o vermelho nas pontas.
 * @param {number} aoLongo De 0 a 1, ao comprido.
 * @param {number} altura De 0 (a base) a 1 (a ponta).
 */
function chama(aoLongo, altura) {
  const torce = emVolta(aoLongo, altura * 1.5, 1.1) * 0.22;
  const onde = altura + torce;
  const grande = emVolta(aoLongo, onde * 4.5, 0.9);
  const fina = emVolta(aoLongo, onde * 11 + 7, 2.2);
  const corpo = entre(-0.05, 0.6, altura) * entre(1.03, 0.9, altura);
  const calor = Math.max(0, corpo * 0.75 + (grande * 0.75 + fina * 0.35) * (1.15 - corpo * 0.45));
  const verde = 0.16 + 0.84 * entre(0.3, 0.95, calor);
  const azul = 0.03 + 0.75 * entre(0.7, 1.15, calor);
  return [1, verde, azul, entre(0.12, 0.62, calor)];
}

/**
 * Fios de luz ao longo do golpe, uns finos e outros grossos, e um clarão no fio da lâmina.
 * @param {number} aoLongo De 0 a 1, ao comprido.
 * @param {number} altura De 0 (a base) a 1 (a ponta).
 */
function energia(aoLongo, altura) {
  const ondula = emVolta(aoLongo, altura * 2, 0.8) * 0.05;
  const onde = altura + ondula;
  const fios = emVolta(aoLongo, onde * 16, 0.35);
  const finos = emVolta(aoLongo, onde * 44 + 3, 0.5);
  const riscas = entre(-0.12, 0.4, fios) * 0.7 + entre(0, 0.42, finos) * 0.55;
  const fio = Math.exp(-(((altura - 0.92) / 0.04) ** 2));
  const veu = 0.3 * entre(0.2, 0.95, altura);
  const alfa = (riscas * entre(0, 0.6, altura) + veu) * entre(1, 0.94, altura) + fio;
  return [1, 1, 1, Math.min(1, alfa)];
}

/**
 * Fumo ralo, mais denso a meio.
 * @param {number} aoLongo De 0 a 1, ao comprido.
 * @param {number} altura De 0 (a base) a 1 (a ponta).
 */
function fumo(aoLongo, altura) {
  const torce = emVolta(aoLongo, altura * 2 + 11, 0.9) * 0.16;
  const onde = altura + torce;
  const grande = emVolta(aoLongo, onde * 3 + 5, 1.6);
  const media = emVolta(aoLongo, onde * 7 + 9, 3.4);
  const fina = emVolta(aoLongo, onde * 15 + 2, 7);
  const denso = 0.8 + grande * 0.55 + media * 0.45 + fina * 0.25;
  const margem = entre(0, 0.42, onde) * entre(1, 0.58, onde);
  const claro = 0.72 + 0.28 * entre(-0.3, 0.5, media + fina * 0.5);
  const pontas = entre(0, 0.08, altura) * entre(1, 0.92, altura);
  return [claro, claro, claro, entre(0.1, 1.05, denso * margem) * pontas];
}

/** @type {Record<string, Pintor>} */
const PINTORES = { chama, energia, fumo };

/** @type {Map<string, Imagem>} */
const feitas = new Map();

/** Os nomes das imagens que já vêm feitas. */
export const IMAGENS_DE_RASTO = Object.keys(PINTORES);

/**
 * @param {string} nome
 * @returns {Imagem}
 */
export function imagemDeRasto(nome) {
  if (!PINTORES[nome])
    throw new Error(`rasto: não há a imagem «${nome}». Há: ${IMAGENS_DE_RASTO.join(", ")}`);
  if (!feitas.has(nome)) feitas.set(nome, pintar(PINTORES[nome]));
  return feitas.get(nome);
}
