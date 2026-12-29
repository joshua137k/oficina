#!/usr/bin/env node
// Faz um mapa de normais a partir de uma imagem, para as luzes darem volume a um sprite.
// A altura vem de duas coisas: o contorno (o que está longe da borda sobe) e a luminosidade (o claro sobe).
//   node ferramentas/sprites/normais.mjs heroi.png [heroi_normais.png] [--forca 4] [--raio 12] [--contorno 0.7]
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { lerPng } from "./ler-png.mjs";
import { png } from "./png.mjs";

/** Menos opaco do que isto é fundo. */
const FUNDO = 128;

/**
 * A distância de cada ponto ao fundo, em píxeis. A borda de cada quadro da folha também conta.
 * @param {(x: number, y: number) => boolean} cheio
 * @param {number} largura
 * @param {number} altura
 * @param {number[]} quadro A largura e a altura de um quadro, em píxeis.
 */
function distancias(cheio, largura, altura, quadro) {
  const longe = new Float32Array(largura * altura);
  for (let y = 0; y < altura; y++)
    for (let x = 0; x < largura; x++) longe[y * largura + x] = cheio(x, y) ? 1e9 : 0;
  const ver = (x, y, lado, cima) => {
    const [outroX, outroY] = [x + lado, y + cima];
    const mesmoQuadro =
      Math.floor(outroX / quadro[0]) === Math.floor(x / quadro[0]) &&
      Math.floor(outroY / quadro[1]) === Math.floor(y / quadro[1]) &&
      outroX >= 0 &&
      outroY >= 0 &&
      outroX < largura &&
      outroY < altura;
    const vizinha = mesmoQuadro ? longe[outroY * largura + outroX] : 0;
    const aqui = y * largura + x;
    longe[aqui] = Math.min(longe[aqui], vizinha + Math.hypot(lado, cima));
  };
  // duas passagens: de cima para baixo e de baixo para cima
  for (let y = 0; y < altura; y++)
    for (let x = 0; x < largura; x++)
      for (const [lado, cima] of [
        [-1, 0],
        [0, -1],
        [-1, -1],
        [1, -1],
      ])
        ver(x, y, lado, cima);
  for (let y = altura - 1; y >= 0; y--)
    for (let x = largura - 1; x >= 0; x--)
      for (const [lado, cima] of [
        [1, 0],
        [0, 1],
        [1, 1],
        [-1, 1],
      ])
        ver(x, y, lado, cima);
  return longe;
}

/**
 * A altura de cada ponto, de 0 a 1.
 * @param {{ largura: number, altura: number, rgba: Uint8Array }} imagem
 * @param {{ raio: number, contorno: number, quadro: number[] }} opcoes
 */
function alturas({ largura, altura, rgba }, { raio, contorno, quadro }) {
  const cheio = (x, y) => rgba[(y * largura + x) * 4 + 3] >= FUNDO;
  const longe = distancias(cheio, largura, altura, quadro);
  return Float32Array.from(longe, (distancia, i) => {
    if (!distancia) return 0;
    // um quarto de círculo: a borda desce a pique e o meio fica plano
    const perto = 1 - Math.min(1, distancia / raio);
    const redondo = Math.sqrt(1 - perto * perto);
    const luz = (rgba[i * 4] * 0.2126 + rgba[i * 4 + 1] * 0.7152 + rgba[i * 4 + 2] * 0.0722) / 255;
    return contorno * redondo + (1 - contorno) * luz;
  });
}

/**
 * @param {{ largura: number, altura: number, rgba: Uint8Array }} imagem
 * @param {object} [opcoes]
 * @param {number} [opcoes.forca] Quanto as inclinações se notam.
 * @param {number} [opcoes.raio] Até onde o contorno arredonda, em píxeis.
 * @param {number} [opcoes.contorno] De 0 (só a luminosidade) a 1 (só o contorno).
 * @param {number} [opcoes.colunas] Da folha de quadros.
 * @param {number} [opcoes.linhas]
 * @returns {Uint8Array} O mapa em RGBA, com o verde para cima.
 */
export function mapaDeNormais(
  imagem,
  { forca = 4, raio = 12, contorno = 0.7, colunas = 1, linhas = 1 } = {},
) {
  const { largura, altura } = imagem;
  const quadro = [largura / colunas, altura / linhas];
  const alto = alturas(imagem, { raio, contorno, quadro });
  const em = (x, y) =>
    alto[Math.max(0, Math.min(altura - 1, y)) * largura + Math.max(0, Math.min(largura - 1, x))];
  const mapa = new Uint8Array(largura * altura * 4);
  for (let y = 0; y < altura; y++)
    for (let x = 0; x < largura; x++) {
      const fundo = imagem.rgba[(y * largura + x) * 4 + 3] < FUNDO;
      // o y da imagem desce e o verde do mapa sobe: por isso os sinais dos dois são diferentes
      const nx = fundo ? 0 : ((em(x - 1, y) - em(x + 1, y)) / 2) * forca;
      const ny = fundo ? 0 : ((em(x, y + 1) - em(x, y - 1)) / 2) * forca;
      const comprimento = Math.hypot(nx, ny, 1);
      const cor = [nx, ny, 1].map((valor) => Math.round((valor / comprimento) * 127.5 + 127.5));
      mapa.set([...cor, 255], (y * largura + x) * 4);
    }
  return mapa;
}

const AJUDA =
  "uso: node normais.mjs imagem.png [saida.png] [--forca 4] [--raio 12] [--contorno 0.7] [--colunas 1] [--linhas 1]";

/** @param {string[]} pedido Os argumentos da linha de comandos. */
function correr(pedido) {
  const ficheiros = [];
  const opcoes = {};
  for (let i = 0; i < pedido.length; i++) {
    const nome = /^--(forca|raio|contorno|colunas|linhas)$/.exec(pedido[i])?.[1];
    if (nome) opcoes[nome] = Number(pedido[++i]);
    else if (pedido[i].startsWith("--")) throw new Error(AJUDA);
    else ficheiros.push(pedido[i]);
  }
  const [entrada, saida = entrada?.replace(/(\.png)?$/i, "_normais.png")] = ficheiros;
  if (!entrada || Object.values(opcoes).some((valor) => !Number.isFinite(valor)))
    throw new Error(AJUDA);
  const imagem = lerPng(readFileSync(entrada));
  writeFileSync(saida, png(imagem.largura, imagem.altura, mapaDeNormais(imagem, opcoes)));
  console.log(saida);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    correr(process.argv.slice(2));
  } catch (erro) {
    console.error(erro.message);
    process.exit(1);
  }
}
