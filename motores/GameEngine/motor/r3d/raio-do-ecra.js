// Do ecrã para o mundo: o raio que sai de uma câmara por um ponto do ecrã, e onde ele toca num plano deitado.

/** @typedef {{ origem: number[], direcao: number[] }} RaioDoEcra */

/**
 * O mesmo vetor com comprimento 1.
 * @param {number[]} vetor
 * @returns {number[]}
 */
function unitario(vetor) {
  const comprimento = Math.hypot(...vetor) || 1;
  return vetor.map((valor) => valor / comprimento);
}

/**
 * O produto vetorial: um vetor perpendicular aos dois.
 * @param {number[]} vetor
 * @param {number[]} outro
 * @returns {number[]}
 */
function cruzar([ax, ay, az], [bx, by, bz]) {
  return [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
}

/**
 * O raio que sai de uma câmara por um ponto do ecrã. Serve com e sem perspetiva.
 * @param {{ pos: number[], alvo: number[], cima?: number[], fov: number, ortografica?: number | null }} camara
 * @param {{ x: number, y: number, largura: number, altura: number }} lugar Onde ela se vê, em píxeis CSS.
 * @param {number} x Em píxeis CSS, a partir da esquerda.
 * @param {number} y Em píxeis CSS, a partir de cima.
 * @returns {RaioDoEcra}
 */
export function raioDaCamara(camara, lugar, x, y) {
  const largura = lugar.largura || 1;
  const altura = lugar.altura || 1;
  const frente = unitario(camara.alvo.map((valor, eixo) => valor - camara.pos[eixo]));
  const direita = unitario(cruzar(frente, camara.cima ?? [0, 1, 0]));
  const cima = cruzar(direita, frente);
  const meiaAltura = camara.ortografica
    ? camara.ortografica / 2
    : Math.tan((camara.fov * Math.PI) / 360);
  const paraOLado = (((x - lugar.x) / largura) * 2 - 1) * meiaAltura * (largura / altura);
  const paraCima = (1 - ((y - lugar.y) / altura) * 2) * meiaAltura;
  const desviar = (vetor) =>
    vetor.map((valor, eixo) => valor + direita[eixo] * paraOLado + cima[eixo] * paraCima);
  if (camara.ortografica) return { origem: desviar(camara.pos), direcao: frente };
  return { origem: [...camara.pos], direcao: unitario(desviar(frente)) };
}

/**
 * Onde um raio toca num plano deitado.
 * @param {RaioDoEcra} raio
 * @param {number} altura O y do plano, em metros.
 * @returns {number[] | null} [x, y, z], ou null se o raio não lhe chega (vai ao lado dele ou para longe dele).
 */
export function tocarNoPlanoY({ origem, direcao }, altura) {
  if (Math.abs(direcao[1]) < 1e-6) return null;
  const distancia = (altura - origem[1]) / direcao[1];
  if (distancia < 0) return null;
  return [origem[0] + direcao[0] * distancia, altura, origem[2] + direcao[2] * distancia];
}
