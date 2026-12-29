// Leitura de PNG sem dependências: 8 bits, cinzento, RGB ou RGBA, com ou sem paleta, sem entrelaçado.
import { inflateSync } from "node:zlib";

/** Os canais de cada tipo de cor do PNG. */
const CANAIS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** O pedaços de um PNG, pelo nome. @param {Buffer} ficheiro */
function pedacosDe(ficheiro) {
  /** @type {Record<string, Buffer[]>} */
  const pedacos = {};
  for (let onde = 8; onde < ficheiro.length;) {
    const tamanho = ficheiro.readUInt32BE(onde);
    const nome = ficheiro.toString("latin1", onde + 4, onde + 8);
    (pedacos[nome] ??= []).push(ficheiro.subarray(onde + 8, onde + 8 + tamanho));
    onde += tamanho + 12;
  }
  return pedacos;
}

/**
 * O que o filtro de um byte do PNG soma ao valor guardado.
 * @param {number} filtro
 * @param {number} lado
 * @param {number} cima
 * @param {number} canto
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
 * @param {Buffer} dados Já descomprimidos, com um byte de filtro em cada linha.
 * @param {number} porLinha
 * @param {number} altura
 * @param {number} canais
 */
function semFiltros(dados, porLinha, altura, canais) {
  const pontos = Buffer.alloc(porLinha * altura);
  for (let y = 0; y < altura; y++) {
    const filtro = dados[y * (porLinha + 1)];
    for (let x = 0; x < porLinha; x++) {
      const aqui = y * porLinha + x;
      const lado = x >= canais ? pontos[aqui - canais] : 0;
      const cima = y ? pontos[aqui - porLinha] : 0;
      const canto = x >= canais && y ? pontos[aqui - porLinha - canais] : 0;
      pontos[aqui] = dados[y * (porLinha + 1) + 1 + x] + prever(filtro, lado, cima, canto);
    }
  }
  return pontos;
}

/**
 * A cor de um ponto em RGBA, seja qual for o tipo do ficheiro.
 * @param {number} tipo
 * @param {Uint8Array} valores Os canais do ponto.
 * @param {Uint8Array | undefined} paleta
 * @param {Uint8Array | undefined} opacidades As da paleta.
 */
function rgbaDe(tipo, valores, paleta, opacidades) {
  if (tipo === 6) return valores;
  if (tipo === 2) return [...valores, 255];
  if (tipo === 0) return [valores[0], valores[0], valores[0], 255];
  if (tipo === 4) return [valores[0], valores[0], valores[0], valores[1]];
  const qual = valores[0];
  return [...paleta.subarray(qual * 3, qual * 3 + 3), opacidades?.[qual] ?? 255];
}

/**
 * @param {Buffer} ficheiro
 * @returns {{ largura: number, altura: number, rgba: Uint8Array }}
 */
export function lerPng(ficheiro) {
  if (ficheiro.toString("latin1", 1, 4) !== "PNG") throw new Error("não é um PNG");
  const [largura, altura] = [ficheiro.readUInt32BE(16), ficheiro.readUInt32BE(20)];
  const [bits, tipo, entrelacado] = [ficheiro[24], ficheiro[25], ficheiro[28]];
  if (bits !== 8 || entrelacado || !CANAIS[tipo])
    throw new Error("só sei ler PNG de 8 bits sem entrelaçado: volta a gravá-lo assim");
  const canais = CANAIS[tipo];
  const pedacos = pedacosDe(ficheiro);
  const dados = inflateSync(Buffer.concat(pedacos.IDAT));
  const pontos = semFiltros(dados, largura * canais, altura, canais);
  const rgba = new Uint8Array(largura * altura * 4);
  for (let i = 0; i < largura * altura; i++) {
    const valores = pontos.subarray(i * canais, (i + 1) * canais);
    rgba.set(rgbaDe(tipo, valores, pedacos.PLTE?.[0], pedacos.tRNS?.[0]), i * 4);
  }
  return { largura, altura, rgba };
}
