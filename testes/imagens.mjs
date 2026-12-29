// Abrir e comparar as imagens que o browser tira, para os testes que olham para o ecrã.
import { inflateSync } from "node:zlib";

/**
 * Abre um PNG de 8 bits do browser.
 * @param {Buffer} ficheiro
 * @returns {{ largura: number, altura: number, cor: (x: number, y: number) => number[] }}
 */
export function lerPng(ficheiro) {
  const [largura, altura] = [ficheiro.readUInt32BE(16), ficheiro.readUInt32BE(20)];
  const canais = ficheiro[25] === 6 ? 4 : 3;
  const pedacos = [];
  for (let onde = 8; onde < ficheiro.length;) {
    const tamanho = ficheiro.readUInt32BE(onde);
    if (ficheiro.toString("latin1", onde + 4, onde + 8) === "IDAT") {
      pedacos.push(ficheiro.subarray(onde + 8, onde + 8 + tamanho));
    }
    onde += tamanho + 12;
  }
  const dados = inflateSync(Buffer.concat(pedacos));
  const porLinha = largura * canais;
  const pontos = Buffer.alloc(porLinha * altura);
  for (let y = 0; y < altura; y++) {
    const filtro = dados[y * (porLinha + 1)];
    for (let x = 0; x < porLinha; x++) {
      const aqui = y * porLinha + x;
      const lado = x >= canais ? pontos[aqui - canais] : 0;
      const cima = y ? pontos[aqui - porLinha] : 0;
      const canto = x >= canais && y ? pontos[aqui - porLinha - canais] : 0;
      const valor = dados[y * (porLinha + 1) + 1 + x];
      pontos[aqui] = valor + prever(filtro, lado, cima, canto);
    }
  }
  const cor = (x, y) => [
    ...pontos.subarray((y * largura + x) * canais, (y * largura + x) * canais + 3),
  ];
  return { largura, altura, cor };
}

/**
 * O que cada filtro do PNG soma ao valor guardado.
 * @param {number} filtro
 * @param {number} lado
 * @param {number} cima
 * @param {number} canto
 * @returns {number}
 */
function prever(filtro, lado, cima, canto) {
  if (filtro === 1) return lado;
  if (filtro === 2) return cima;
  if (filtro === 3) return (lado + cima) >> 1;
  if (filtro !== 4) return 0;
  const soma = lado + cima - canto;
  const [porLado, porCima, porCanto] = [lado, cima, canto].map((valor) => Math.abs(soma - valor));
  if (porLado <= porCima && porLado <= porCanto) return lado;
  return porCima <= porCanto ? cima : canto;
}

/**
 * Compara uma imagem inteira com um pedaço de outra.
 * @param {ReturnType<typeof lerPng>} inteira
 * @param {ReturnType<typeof lerPng>} outra
 * @param {number} desdeX Onde o pedaço começa.
 * @param {number} [desdeY]
 * @returns {{ media: number, diferentes: number }} A diferença média (0 a 255) e a parte dos pontos que se nota.
 */
export function comparar(inteira, outra, desdeX, desdeY = 0) {
  let soma = 0;
  let diferentes = 0;
  for (let y = 0; y < inteira.altura; y++) {
    for (let x = 0; x < inteira.largura; x++) {
      const uma = inteira.cor(x, y);
      const duas = outra.cor(x + desdeX, y + desdeY);
      const longe = Math.max(...uma.map((valor, i) => Math.abs(valor - duas[i])));
      soma += longe;
      if (longe > 12) diferentes++;
    }
  }
  const quantos = inteira.largura * inteira.altura;
  return { media: +(soma / quantos).toFixed(3), diferentes: +(diferentes / quantos).toFixed(4) };
}
