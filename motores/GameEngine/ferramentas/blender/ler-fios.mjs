// Lê um .fios (cabelo em fios) em Node, para os testes e para as ferramentas. O formato está no GUIA.md, secção 19.
import { readFileSync } from "node:fs";

const VERSAO = 1;
const CABECA = 12;

/**
 * @typedef {object} Penteado
 * @property {Record<string, any>} cabecalho O JSON do ficheiro.
 * @property {Float32Array} posicoes x, y, z de cada ponto, em metros: fios × pontos × 3.
 * @property {Uint16Array} cruas Os uint16 como estão no ficheiro: fios × pontos × 4.
 * @property {Float32Array} guias guias × pontosDaGuia × 3.
 * @property {Uint16Array} quais fios × 4.
 * @property {Uint8Array} pesos fios × 4.
 */

/** Quantos bytes tem de ter cada lista. @param {Record<string, any>} cabecalho @returns {Record<string, number>} */
export function tamanhosCertos(cabecalho) {
  return {
    posicoes: cabecalho.fios * cabecalho.pontos * 4 * 2,
    guias: cabecalho.guias * cabecalho.pontosDaGuia * 3 * 4,
    quais: cabecalho.fios * 4 * 2,
    pesos: cabecalho.fios * 4,
  };
}

/**
 * @param {string} caminho
 * @returns {Penteado}
 */
export function lerFios(caminho) {
  const dados = readFileSync(caminho);
  const inteiro = dados.buffer.slice(dados.byteOffset, dados.byteOffset + dados.length);
  if (dados.toString("latin1", 0, 4) !== "FIOS") throw new Error(`${caminho} não é um .fios`);
  if (dados.readUInt32LE(4) !== VERSAO) throw new Error(`${caminho}: versão desconhecida`);
  const tamanho = dados.readUInt32LE(8);
  if (tamanho % 4) throw new Error(`${caminho}: o JSON não acaba num múltiplo de 4`);
  const cabecalho = JSON.parse(dados.toString("utf8", CABECA, CABECA + tamanho));
  for (const [nome, bytes] of Object.entries(tamanhosCertos(cabecalho))) {
    const lista = cabecalho.listas[nome];
    const cabe = CABECA + tamanho + lista.onde + lista.bytes <= dados.length;
    if (lista.bytes !== bytes || lista.onde % 4 || !cabe) {
      throw new Error(`${caminho}: a lista «${nome}» não tem o tamanho certo`);
    }
  }
  const inicio = (nome) => CABECA + tamanho + cabecalho.listas[nome].onde;
  const { fios, pontos, guias, pontosDaGuia, caixa } = cabecalho;
  const cruas = new Uint16Array(inteiro, inicio("posicoes"), fios * pontos * 4);
  const posicoes = new Float32Array(fios * pontos * 3);
  for (let ponto = 0; ponto < fios * pontos; ponto++) {
    for (let eixo = 0; eixo < 3; eixo++) {
      const parte = cruas[ponto * 4 + eixo] / 65535;
      posicoes[ponto * 3 + eixo] = caixa.min[eixo] + parte * (caixa.max[eixo] - caixa.min[eixo]);
    }
  }
  return {
    cabecalho,
    posicoes,
    cruas,
    guias: new Float32Array(inteiro, inicio("guias"), guias * pontosDaGuia * 3),
    quais: new Uint16Array(inteiro, inicio("quais"), fios * 4),
    pesos: new Uint8Array(inteiro, inicio("pesos"), fios * 4),
  };
}
