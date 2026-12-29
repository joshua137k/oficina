// Quanto cabelo se desenha e quanto se simula, conforme o tamanho da cabeça no ecrã.

/** Abaixo disto (a altura da cabeça, em píxeis) os fios já não se distinguem: ficam só as tiras do modelo. */
const SEM_FIOS = 24;
/** As tiras aparecem um pouco antes de os fios saírem, para a troca não se ver. */
const COM_TIRAS = 28;
/** Abaixo disto o cabelo deixa de se simular. */
const SEM_FISICA = 45;
/** Nunca menos fios do que isto. */
const MENOS_FIOS = 400;
/** Que parte de um píxel tapa em média cada fio: abaixo disto, menos fios e mais grossos dão a mesma imagem. */
const PARTE_DO_PIXEL = { normal: 0.42, alta: 0.34, ultra: 0.27 };

/**
 * O que se faz com um cabelo neste fotograma.
 * @typedef {object} NivelDoCabelo
 * @property {number} fios Quantos se desenham.
 * @property {number} conta O mesmo com casas decimais, e às vezes mais: os últimos 15 % da conta vão afinando.
 * @property {number} engrossa Quanto engrossam os que ficam, para taparem o mesmo.
 * @property {number} niveis Quantas vezes se corta cada fita ao comprido.
 * @property {number} meios Meios passos da física em cada passo. 0: não se simula.
 * @property {boolean} tiras Desenham-se as tiras do modelo.
 */

/** Os últimos fios da conta afinam até nada, nesta parte dela. Tem de ser o mesmo que em cabelo-fios-glsl.js. */
export const AFINAM = 0.15;

/**
 * Quanto têm de engrossar os que ficam para taparem o mesmo que todos.
 * @param {number} todos
 * @param {number} conta
 */
function engrossar(todos, conta) {
  const inteiros = Math.min(todos, conta * (1 - AFINAM));
  const afinam = Math.min(todos, conta) - inteiros;
  const ultimo = Math.max(0, (conta - todos) / (conta * AFINAM));
  return todos / (inteiros + (afinam * (1 + Math.min(1, ultimo))) / 2);
}

/**
 * @param {object} opcoes
 * @param {number} opcoes.tamanho A altura da cabeça no ecrã, em píxeis (0: não se vê).
 * @param {number} opcoes.pixel O que um píxel mede à distância da cabeça, em metros do penteado.
 * @param {string} opcoes.qualidade
 * @param {number} opcoes.quantidade De 0 a 1.
 * @param {number} opcoes.grossura
 * @param {boolean} opcoes.video Tudo no máximo, à distância que for.
 * @param {import("./fios-ficheiro.js").Penteado} penteado
 * @returns {NivelDoCabelo}
 */
export function nivelDoCabelo(opcoes, penteado) {
  const { tamanho, pixel, qualidade, quantidade, grossura, video } = opcoes;
  const todos = Math.max(1, penteado.fios * Math.min(1, Math.max(0, quantidade)));
  const maisNiveis = Math.min(48, penteado.pontos + 8);
  if (qualidade === "baixa")
    return { fios: 0, conta: 0, engrossa: 1, niveis: 0, meios: 0, tiras: true };
  const inteira = todos / (1 - AFINAM);
  if (video) {
    const fios = Math.ceil(todos);
    return { fios, conta: inteira, engrossa: 1, niveis: maisNiveis, meios: 4, tiras: false };
  }
  const largura = (penteado.grossura.raiz + penteado.grossura.ponta) * grossura;
  const parte = largura / pixel / (PARTE_DO_PIXEL[qualidade] ?? PARTE_DO_PIXEL.ultra);
  const conta = Math.min(inteira, Math.max(MENOS_FIOS, todos * parte));
  return {
    fios: tamanho < SEM_FIOS ? 0 : Math.ceil(Math.min(todos, conta)),
    conta,
    engrossa: engrossar(todos, conta),
    niveis: Math.round(Math.min(maisNiveis, Math.max(7, tamanho / 11))),
    meios: tamanho < SEM_FISICA ? 0 : tamanho < 110 ? 1 : tamanho < 260 ? 2 : 3,
    tiras: tamanho < COM_TIRAS,
  };
}
