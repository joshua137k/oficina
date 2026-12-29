// A luz que um mapa manda para uma superfície baça, resumida em nove números por cor (harmónicos esféricos).
// Somar o mapa inteiro para cada ponto do ecrã era impossível; assim é uma conta curta, com um erro pequeno.

/** @typedef {import("./hdr.js").ImagemDeLuz} ImagemDeLuz */

/** Quantas funções: uma constante, três com a direção, cinco com os quadrados dela. */
export const NUMEROS_DA_LUZ = 9;

// o quadrado da normalização de cada grupo, vezes o que um hemisfério deixa passar dele (1, 2/3 e 1/4)
const DE_TODOS = 1 / (4 * Math.PI);
const DA_DIRECAO = (3 / (4 * Math.PI)) * (2 / 3);
const DOS_PRODUTOS = (15 / (4 * Math.PI)) * (1 / 4);
const DO_EIXO = (5 / (16 * Math.PI)) * (1 / 4);
const DA_DIFERENCA = (15 / (16 * Math.PI)) * (1 / 4);
const PESOS = [
  DE_TODOS,
  DA_DIRECAO,
  DA_DIRECAO,
  DA_DIRECAO,
  DOS_PRODUTOS,
  DOS_PRODUTOS,
  DO_EIXO,
  DOS_PRODUTOS,
  DA_DIFERENCA,
];

/**
 * As nove funções numa direção. Têm de bater certo com luzDoMapa() em mapa-de-luz-glsl.js.
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {Float64Array | number[]} destino
 */
function funcoesEm(x, y, z, destino) {
  destino[0] = 1;
  destino[1] = y;
  destino[2] = z;
  destino[3] = x;
  destino[4] = x * y;
  destino[5] = y * z;
  destino[6] = 3 * z * z - 1;
  destino[7] = x * z;
  destino[8] = x * x - y * y;
}

/**
 * Para onde olha um ponto do mapa. O meio da imagem é a frente (-Z), a direita dela é +X, a linha de cima é o alto.
 * @param {number} deLado De 0 a 1, da esquerda para a direita.
 * @param {number} deCima De 0 a 1, de cima para baixo.
 * @returns {number[]}
 */
export function direcaoNoMapa(deLado, deCima) {
  const volta = (deLado - 0.5) * 2 * Math.PI;
  const raio = Math.sin(deCima * Math.PI);
  return [Math.sin(volta) * raio, Math.cos(deCima * Math.PI), -Math.cos(volta) * raio];
}

/**
 * Soma o mapa todo. Um mapa todo de uma cor dá essa cor em todas as direções.
 * @param {ImagemDeLuz} imagem
 * @returns {Float32Array} Três cores por cada uma das nove funções, já com os pesos.
 */
export function somarLuz({ largura, altura, dados }) {
  const soma = new Float64Array(NUMEROS_DA_LUZ * 3);
  const funcoes = new Float64Array(NUMEROS_DA_LUZ);
  const colunas = Array.from({ length: largura }, (_, x) =>
    direcaoNoMapa((x + 0.5) / largura, 0.5),
  );
  let angulo = 0;
  for (let y = 0; y < altura; y++) {
    const descida = ((y + 0.5) / altura) * Math.PI;
    const [raio, alto] = [Math.sin(descida), Math.cos(descida)];
    // ao pé dos polos os pontos da imagem ocupam menos céu
    for (let x = 0; x < largura; x++) {
      const [lado, , frente] = colunas[x];
      funcoesEm(lado * raio, alto, frente * raio, funcoes);
      const ponto = (y * largura + x) * 3;
      for (let i = 0; i < NUMEROS_DA_LUZ; i++) {
        const quanto = funcoes[i] * raio;
        soma[i * 3] += dados[ponto] * quanto;
        soma[i * 3 + 1] += dados[ponto + 1] * quanto;
        soma[i * 3 + 2] += dados[ponto + 2] * quanto;
      }
      angulo += raio;
    }
  }
  const porPonto = (4 * Math.PI) / angulo;
  return Float32Array.from(soma, (valor, i) => valor * porPonto * PESOS[Math.floor(i / 3)]);
}

/**
 * A luz que chega a uma superfície baça virada para uma direção: a mesma conta que a placa faz.
 * @param {Float32Array} numeros
 * @param {number[]} normal De comprimento 1.
 * @returns {number[]}
 */
export function luzPara(numeros, [x, y, z]) {
  const funcoes = new Float64Array(NUMEROS_DA_LUZ);
  funcoesEm(x, y, z, funcoes);
  return [0, 1, 2].map((canal) =>
    Math.max(
      0,
      funcoes.reduce((soma, valor, i) => soma + valor * numeros[i * 3 + canal], 0),
    ),
  );
}
