// Os tilesets que o testar-mosaicos.mjs usa, desenhados aqui: um para medir píxeis e outro com aspeto de jogo.
import { deflateSync } from "node:zlib";

/** Lado de um mosaico, em píxeis. */
export const LADO = 16;
export const COLUNAS = 8;
export const LINHAS = 4;

/** @param {Buffer} dados @returns {number} */
function crc(dados) {
  let soma = ~0;
  for (const byte of dados) {
    soma ^= byte;
    for (let i = 0; i < 8; i++) soma = (soma >>> 1) ^ (soma & 1 ? 0xedb88320 : 0);
  }
  return ~soma >>> 0;
}

/** @param {(x: number, y: number) => number[]} corEm RGBA de cada píxel. @returns {Buffer} Um .png com o tileset. */
function desenhar(corEm) {
  const largura = COLUNAS * LADO;
  const altura = LINHAS * LADO;
  const bruto = Buffer.alloc((largura * 4 + 1) * altura);
  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < largura; x++)
      bruto.set(corEm(x, y), y * (largura * 4 + 1) + 1 + x * 4);
  }
  const bloco = (tipo, dados) => {
    const corpo = Buffer.concat([Buffer.from(tipo, "latin1"), dados]);
    const pontas = Buffer.alloc(8);
    pontas.writeUInt32BE(dados.length, 0);
    pontas.writeUInt32BE(crc(corpo), 4);
    return Buffer.concat([pontas.subarray(0, 4), corpo, pontas.subarray(4)]);
  };
  const cabeca = Buffer.alloc(13);
  cabeca.writeUInt32BE(largura, 0);
  cabeca.writeUInt32BE(altura, 4);
  cabeca.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    bloco("IHDR", cabeca),
    bloco("IDAT", deflateSync(bruto)),
    bloco("IEND", Buffer.alloc(0)),
  ]);
}

/** A cor lisa de cada mosaico do tileset de medir. @param {number} coluna @param {number} linha */
export const corDaPeca = (coluna, linha) => [30 + coluna * 30, 40 + linha * 60, 90];

/** Cada mosaico é de uma cor só, diferente de todas as outras. */
export const tilesetDeMedir = () =>
  desenhar((x, y) => [...corDaPeca(Math.floor(x / LADO), Math.floor(y / LADO)), 255]);

/** Normais: os mosaicos da metade esquerda virados para a esquerda, e os da direita para a direita. */
export const normaisDeMedir = () =>
  desenhar((x) => [x < (COLUNAS * LADO) / 2 ? 38 : 218, 128, 218, 255]);

const ruido = (x, y) => {
  const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return n - Math.floor(n);
};
const tom = ([r, g, b], quanto) => [r, g, b].map((n) => Math.max(0, Math.min(255, n + quanto)));

/** Uma peça de terra com relva: a borda vê-se nos lados que não têm vizinho. */
function terra(px, py, coluna, linha) {
  const longe = {
    esquerda: coluna === 0 || coluna === 3 ? px : 99,
    direita: coluna === 2 || coluna === 3 ? LADO - 1 - px : 99,
    cima: linha === 0 || linha === 3 ? py : 99,
    baixo: linha === 2 || linha === 3 ? LADO - 1 - py : 99,
  };
  const lado = Math.min(longe.esquerda, longe.direita);
  const alto = Math.min(longe.cima, longe.baixo);
  if (lado + alto < 2) return [0, 0, 0, 0]; // canto cortado
  const variacao = Math.round((ruido(px, py) - 0.5) * 16);
  if (longe.cima < 4 + Math.round(ruido(px, 3) * 2)) {
    const relva = longe.cima === 0 ? [164, 214, 94] : [92, 168, 72];
    return [...tom(relva, variacao), 255];
  }
  if (Math.min(lado, longe.baixo) === 0) return [74, 48, 40, 255];
  const pedra = ruido(Math.floor(px / 3), Math.floor(py / 2)) > 0.86 ? 22 : 0;
  return [...tom([134, 90, 62], variacao + pedra), 255];
}

/** Os mosaicos soltos, por "coluna,linha". Os que faltam ficam transparentes. */
const SOLTOS = {
  "4,0": (px, py) => {
    if (py > 9) return [0, 0, 0, 0];
    return [...tom([196, 140, 78], py === 0 ? 34 : py === 9 ? -70 : px % 8 === 0 ? -46 : 0), 255];
  },
  "5,0": (px, py) => {
    const petala = Math.hypot(px - 7.5, py - 6.5);
    if (petala < 1.8) return [255, 214, 90, 255];
    if (petala < 4.4) return [236, 98, 128, 255];
    return Math.abs(px - 7.5) < 1 && py > 9 ? [78, 150, 66, 255] : [0, 0, 0, 0];
  },
  "6,0": (px, py) => {
    const junta = py % 8 === 7 || (px + (py < 8 ? 0 : 8)) % 16 === 15;
    return [...tom([128, 134, 148], junta ? -58 : Math.round(ruido(px, py) * 14)), 255];
  },
  "7,0": (px, py) => [...tom([58, 134, 204], py < 2 ? 80 : (px + py * 3) % 11 === 0 ? 26 : 0), 255],
};

/** Um tileset com ar de jogo: 0,0 é um bloco de terra com relva; 4,0 tábua; 5,0 flor; 6,0 pedra; 7,0 água. */
export const tilesetBonito = () =>
  desenhar((x, y) => {
    const [coluna, linha] = [Math.floor(x / LADO), Math.floor(y / LADO)];
    const [px, py] = [x % LADO, y % LADO];
    if (coluna < 4) return terra(px, py, coluna, linha);
    return SOLTOS[`${coluna},${linha}`]?.(px, py) ?? [0, 0, 0, 0];
  });
