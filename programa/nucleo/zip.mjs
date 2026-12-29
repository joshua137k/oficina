// Escrever um .zip sem programas de fora: o tar do Windows sabe, mas o de outros sistemas nem sempre.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";

const NOMES_EM_UTF8 = 0x0800;
const VERSAO = 20;
const COMPRIMIDO = 8;
const GUARDADO = 0;
/** 1 de janeiro de 1980, a data mais antiga que um .zip aceita: o mesmo conteúdo dá sempre o mesmo ficheiro. */
const DATA_FIXA = 0x0021;
const LIMITE = 0xffffffff;

/**
 * O que se escreve sobre um ficheiro, no princípio dele e no índice do fim.
 * @typedef {{ nome: Buffer, metodo: number, marca: number, dados: Buffer, tamanho: number, lugar: number }} Entrada
 */

/**
 * @param {Entrada} entrada
 * @param {boolean} noIndice
 * @returns {Buffer}
 */
function cabecalho({ nome, metodo, marca, dados, tamanho, lugar }, noIndice) {
  const antes = noIndice ? 6 : 4;
  const bloco = Buffer.alloc(noIndice ? 46 : 30);
  bloco.writeUInt32LE(noIndice ? 0x02014b50 : 0x04034b50, 0);
  if (noIndice) bloco.writeUInt16LE(VERSAO, 4);
  bloco.writeUInt16LE(VERSAO, antes);
  bloco.writeUInt16LE(NOMES_EM_UTF8, antes + 2);
  bloco.writeUInt16LE(metodo, antes + 4);
  bloco.writeUInt16LE(DATA_FIXA, antes + 8);
  bloco.writeUInt32LE(marca, antes + 10);
  bloco.writeUInt32LE(dados.length, antes + 14);
  bloco.writeUInt32LE(tamanho, antes + 18);
  bloco.writeUInt16LE(nome.length, antes + 22);
  if (noIndice) bloco.writeUInt32LE(lugar, 42);
  return Buffer.concat([bloco, nome]);
}

/** @param {number} quantos @param {number} tamanho Do índice @param {number} lugar Do índice */
function fimDoZip(quantos, tamanho, lugar) {
  const bloco = Buffer.alloc(22);
  bloco.writeUInt32LE(0x06054b50, 0);
  bloco.writeUInt16LE(quantos, 8);
  bloco.writeUInt16LE(quantos, 10);
  bloco.writeUInt32LE(tamanho, 12);
  bloco.writeUInt32LE(lugar, 16);
  return bloco;
}

/**
 * Junta ficheiros de uma pasta num .zip.
 * @param {string} pasta
 * @param {string[]} caminhos Relativos à pasta, com «/»
 * @param {string} destino
 * @param {string} [prefixo] Uma pasta dentro do .zip, acabada em «/»
 */
export function escreverZip(pasta, caminhos, destino, prefixo = "") {
  const partes = [];
  const indice = [];
  let lugar = 0;
  for (const caminho of caminhos) {
    const inteiro = readFileSync(join(pasta, caminho));
    const apertado = deflateRawSync(inteiro, { level: 9 });
    const compensa = apertado.length < inteiro.length;
    const entrada = {
      nome: Buffer.from(prefixo + caminho, "utf8"),
      metodo: compensa ? COMPRIMIDO : GUARDADO,
      marca: crc32(inteiro),
      dados: compensa ? apertado : inteiro,
      tamanho: inteiro.length,
      lugar,
    };
    const cabeca = cabecalho(entrada, false);
    partes.push(cabeca, entrada.dados);
    indice.push(cabecalho(entrada, true));
    lugar += cabeca.length + entrada.dados.length;
  }
  const fecho = Buffer.concat(indice);
  if (lugar + fecho.length > LIMITE || caminhos.length > 0xffff)
    throw new Error("o projeto é grande demais para um .zip: usa a pasta");
  writeFileSync(destino, Buffer.concat([...partes, fecho, fimDoZip(caminhos.length, fecho.length, lugar)]));
}
