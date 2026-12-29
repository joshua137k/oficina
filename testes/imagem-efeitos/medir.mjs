// O que os testes dos efeitos medem numa imagem: a claridade, o contraste das riscas e quanto uma linha muda.

/** @typedef {ReturnType<typeof import("../imagens.mjs").lerPng>} Imagem */

/** @param {number[]} cor */
export const claridade = ([vermelho, verde, azul]) => (vermelho * 2 + verde * 5 + azul) / 8;

/**
 * @param {Imagem} imagem
 * @param {(cor: number[]) => number} valor
 * @returns {number} A média, num ponto em cada nove.
 */
export function media(imagem, valor) {
  let soma = 0;
  let quantos = 0;
  for (let y = 0; y < imagem.altura; y += 3) {
    for (let x = 0; x < imagem.largura; x += 3) {
      soma += valor(imagem.cor(x, y));
      quantos++;
    }
  }
  return soma / quantos;
}

/**
 * O contraste das riscas de pé: a maior diferença de claridade, da mais escura à mais clara, numa linha.
 * @param {Imagem} imagem
 * @param {{ x: number, y: number, largura: number }} onde Em pontos.
 * @returns {number}
 */
export function contrasteEm(imagem, { x, y, largura }) {
  const linha = Array.from({ length: largura }, (_, i) => claridade(imagem.cor(x + i, y)));
  return Math.max(...linha) - Math.min(...linha);
}

/**
 * Quanto a linha muda de um ponto para outro, a esta distância.
 * @param {number[]} linha
 * @param {number} pontos
 */
export function mudaEm(linha, pontos) {
  const diferencas = linha.slice(pontos).map((valor, i) => Math.abs(valor - linha[i]));
  return diferencas.reduce((soma, valor) => soma + valor, 0) / diferencas.length;
}
