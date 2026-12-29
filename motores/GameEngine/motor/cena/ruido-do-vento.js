// O ruído da turbulência: vetores ao acaso numa grelha, lidos com passagens suaves. Dá x, y e z de uma vez,
// e lê e escreve na conta do Ar, para não criar lixo.
import { CONTA } from "./ar.js";
import { criarAcaso } from "../extras/acaso.js";

const LADO = 256;

/**
 * A tabela de uma semente: três números de -1 a 1 por casa, com média zero.
 * @param {number} semente
 */
export function tabelaDeRuido(semente) {
  const acaso = criarAcaso("vento" + semente);
  const baralhada = acaso.baralhar(Array.from({ length: LADO }, (_, i) => i));
  const trocas = new Uint8Array(LADO * 2);
  for (let i = 0; i < trocas.length; i++) trocas[i] = baralhada[i % LADO];
  const valores = new Float32Array(LADO * 3);
  for (let eixo = 0; eixo < 3; eixo++) {
    let soma = 0;
    for (let i = 0; i < LADO; i++) {
      valores[i * 3 + eixo] = acaso.n() * 2 - 1;
      soma += valores[i * 3 + eixo];
    }
    for (let i = 0; i < LADO; i++) valores[i * 3 + eixo] -= soma / LADO;
  }
  return { trocas, valores };
}

/**
 * Soma ao vento da conta o ruído no sítio CONTA.EM_X, EM_Y, EM_Z, vezes CONTA.GANHO.
 * @param {ReturnType<typeof tabelaDeRuido>} tabela
 * @param {Float64Array} conta
 */
export function somarRuido({ trocas, valores }, conta) {
  const baseX = Math.floor(conta[CONTA.EM_X]);
  const baseY = Math.floor(conta[CONTA.EM_Y]);
  const baseZ = Math.floor(conta[CONTA.EM_Z]);
  const restoX = conta[CONTA.EM_X] - baseX;
  const restoY = conta[CONTA.EM_Y] - baseY;
  const restoZ = conta[CONTA.EM_Z] - baseZ;
  const pesoX = restoX * restoX * (3 - 2 * restoX);
  const pesoY = restoY * restoY * (3 - 2 * restoY);
  const pesoZ = restoZ * restoZ * (3 - 2 * restoZ);
  const ganho = conta[CONTA.GANHO];
  for (let canto = 0; canto < 8; canto++) {
    const emX = canto & 1;
    const emY = (canto >> 1) & 1;
    const emZ = canto >> 2;
    const peso =
      ganho * (emX ? pesoX : 1 - pesoX) * (emY ? pesoY : 1 - pesoY) * (emZ ? pesoZ : 1 - pesoZ);
    const casa =
      trocas[trocas[trocas[(baseX + emX) & 255] + ((baseY + emY) & 255)] + ((baseZ + emZ) & 255)] *
      3;
    conta[CONTA.X] += valores[casa] * peso;
    conta[CONTA.Y] += valores[casa + 1] * peso;
    conta[CONTA.Z] += valores[casa + 2] * peso;
  }
}
