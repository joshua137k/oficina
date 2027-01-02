// Contas auxiliares da MultiMalhaGpu: quaterniões, VAOs com deslocamento, baralhamento e esferas dos blocos.
import { GRAUS } from "../core/mat.js";

export const FLOATS_INSTANCIA = 8;
export const BYTES_INSTANCIA = 32;

/**
 * Converte ângulos de Euler em graus (YXZ) para quaternião [x, y, z, w].
 * @param {number[]} graus
 * @returns {number[]}
 */
export function eulerParaQuat(graus) {
  const radX = (graus[0] ?? 0) * GRAUS * 0.5;
  const radY = (graus[1] ?? 0) * GRAUS * 0.5;
  const radZ = (graus[2] ?? 0) * GRAUS * 0.5;
  const senX = Math.sin(radX);
  const cosX = Math.cos(radX);
  const senY = Math.sin(radY);
  const cosY = Math.cos(radY);
  const senZ = Math.sin(radZ);
  const cosZ = Math.cos(radZ);
  return [
    cosY * senX * cosZ + senY * cosX * senZ,
    senY * cosX * cosZ - cosY * senX * senZ,
    cosY * cosX * senZ - senY * senX * cosZ,
    cosY * cosX * cosZ + senY * senX * senZ,
  ];
}

/**
 * Cria um VAO de instâncias com deslocamento em bytes nos buffers partilhados.
 * @param {WebGL2RenderingContext} contexto
 * @param {object} malhaGpu
 * @param {WebGLBuffer} bufT
 * @param {WebGLBuffer} bufE
 * @param {number} deslocamentoBytes
 * @returns {WebGLVertexArrayObject}
 */
export function criarVaoInstanciado(contexto, malhaGpu, bufT, bufE, deslocamentoBytes) {
  const vao = contexto.createVertexArray();
  contexto.bindVertexArray(vao);
  for (const [local, buf, comp, tipo, normalizado, inteiro] of malhaGpu.atributos) {
    contexto.bindBuffer(contexto.ARRAY_BUFFER, buf);
    contexto.enableVertexAttribArray(local);
    if (inteiro) contexto.vertexAttribIPointer(local, comp, tipo, 0, 0);
    else contexto.vertexAttribPointer(local, comp, tipo, normalizado, 0, 0);
  }
  contexto.bindBuffer(contexto.ELEMENT_ARRAY_BUFFER, malhaGpu.indices);
  const pares = [
    [bufT, 4],
    [bufE, 6],
  ];
  for (const [buf, primeiro] of pares) {
    contexto.bindBuffer(contexto.ARRAY_BUFFER, buf);
    for (let i = 0; i < 2; i++) {
      contexto.enableVertexAttribArray(primeiro + i);
      contexto.vertexAttribPointer(
        primeiro + i,
        4,
        contexto.FLOAT,
        false,
        BYTES_INSTANCIA,
        deslocamentoBytes + i * 16,
      );
      contexto.vertexAttribDivisor(primeiro + i, 1);
    }
  }
  contexto.bindVertexArray(null);
  return vao;
}

/**
 * Baralha uma lista de índices de forma determinística para redução uniforme de densidade.
 * @param {number[]} indices
 * @param {number} semente
 */
export function baralharIndices(indices, semente) {
  let estado = (semente | 0) ^ 0x9e3779b9;
  for (let i = indices.length - 1; i > 0; i--) {
    estado = Math.imul(estado ^ (estado >>> 16), 0x85ebca6b);
    estado = Math.imul(estado ^ (estado >>> 13), 0xc2b2ae35);
    const destino = ((estado ^ (estado >>> 16)) >>> 0) % (i + 1);
    const temp = indices[i];
    indices[i] = indices[destino];
    indices[destino] = temp;
  }
}

/**
 * Calcula a esfera envolvente de um subconjunto contíguo de instâncias.
 * @param {Float32Array} posicoes
 * @param {Float32Array} escalas
 * @param {number} inicio
 * @param {number} quantidade
 * @param {number} raioMalha
 * @param {number} folga
 * @returns {{ centroX: number, centroY: number, centroZ: number, raio: number }}
 */
export function esferaDoBloco(posicoes, escalas, inicio, quantidade, raioMalha, folga) {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  let maiorEscala = 0;
  for (let i = inicio; i < inicio + quantidade; i++) {
    const off = i * FLOATS_INSTANCIA;
    const posX = posicoes[off];
    const posY = posicoes[off + 1];
    const posZ = posicoes[off + 2];
    const esc = Math.max(Math.abs(escalas[off]), Math.abs(escalas[off + 1]), Math.abs(escalas[off + 2]));
    if (esc <= 0) continue;
    if (posX < minX) minX = posX;
    if (posY < minY) minY = posY;
    if (posZ < minZ) minZ = posZ;
    if (posX > maxX) maxX = posX;
    if (posY > maxY) maxY = posY;
    if (posZ > maxZ) maxZ = posZ;
    if (esc > maiorEscala) maiorEscala = esc;
  }
  if (!Number.isFinite(minX)) return { centroX: 0, centroY: 0, centroZ: 0, raio: 0 };
  const centroX = (minX + maxX) * 0.5;
  const centroY = (minY + maxY) * 0.5;
  const centroZ = (minZ + maxZ) * 0.5;
  const meiaDiagonal = Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) * 0.5;
  return { centroX, centroY, centroZ, raio: meiaDiagonal + raioMalha * maiorEscala + folga };
}
