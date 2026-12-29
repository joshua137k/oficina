// Contas pequenas do nó Liquido: a forma dos corpos, de onde sai um jato, e as gotas a andar de mansinho no ecrã.

/**
 * Uma forma que serve para todos os corpos: uma caixa com os cantos redondos.
 * @param {import("./no3d.js").No3D} no Do grupo «_mexe»: corpos com física e Agitador.
 * @returns {{ centro: number[], quat: number[], meio: number[], raio: number }}
 */
export function formaDoCorpo(no) {
  if (!no._lugar) {
    const { pe, raio, altura } = no.agita();
    const meia = Math.max(0, altura / 2 - raio);
    return {
      centro: [pe[0], pe[1] + altura / 2, pe[2]],
      quat: [0, 0, 0, 1],
      meio: [0, meia, 0],
      raio,
    };
  }
  const { centro, quat, t: tamanho } = no._lugar();
  const [largura, altura, fundo] = tamanho;
  const raio = largura / 2;
  if (no.forma === "bola") return { centro, quat, meio: [0, 0, 0], raio };
  if (no.forma === "capsula")
    return { centro, quat, meio: [0, Math.max(0, altura / 2 - raio), 0], raio };
  if (no.forma === "cilindro") {
    const canto = Math.min(raio, altura / 2) * 0.5;
    return {
      centro,
      quat,
      meio: [(raio - canto) * 0.8, altura / 2 - canto, (raio - canto) * 0.8],
      raio: canto,
    };
  }
  return { centro, quat, meio: [largura / 2, altura / 2, fundo / 2], raio: 0 };
}

/**
 * Um ponto ao acaso num disco virado para esta direção.
 * @param {number[]} centro
 * @param {number[]} direcao
 * @param {number} raio
 * @param {number} avanco Metros à frente do disco.
 * @returns {number[]}
 */
export function pontoNoDisco(centro, direcao, raio, avanco) {
  const [x, y, z] = direcao;
  // dois lados que fazem ângulo reto com a direção
  const lado = Math.abs(y) < 0.9 ? [z, 0, -x] : [0, -z, y];
  const tamanho = Math.hypot(...lado) || 1;
  const [ladoX, ladoY, ladoZ] = lado.map((valor) => valor / tamanho);
  const outro = [y * ladoZ - z * ladoY, z * ladoX - x * ladoZ, x * ladoY - y * ladoX];
  const angulo = Math.random() * 2 * Math.PI;
  const longe = Math.sqrt(Math.random()) * raio;
  const ao = Math.cos(angulo) * longe;
  const aoOutro = Math.sin(angulo) * longe;
  return centro.map(
    (valor, i) => valor + [ladoX, ladoY, ladoZ][i] * ao + outro[i] * aoOutro + direcao[i] * avanco,
  );
}

/**
 * As gotas vistas vão atrás das contas de mansinho: as contas andam a 60 passos por segundo e o ecrã pode andar a mais.
 * @param {Float32Array} vistas
 * @param {Float32Array} certas
 * @param {number} quantos Números, 4 por gota.
 * @param {number} parte De 0 a 1: quanto do caminho se faz agora.
 */
export function seguir(vistas, certas, quantos, parte) {
  for (let k = 0; k < quantos; k += 4) {
    const andou =
      Math.abs(certas[k] - vistas[k]) +
      Math.abs(certas[k + 1] - vistas[k + 1]) +
      Math.abs(certas[k + 2] - vistas[k + 2]);
    // acabou de nascer noutro sítio: salta logo para lá
    const quanto = vistas[k + 3] > 0 && andou < 6 ? parte : 1;
    vistas[k] += (certas[k] - vistas[k]) * quanto;
    vistas[k + 1] += (certas[k + 1] - vistas[k + 1]) * quanto;
    vistas[k + 2] += (certas[k + 2] - vistas[k + 2]) * quanto;
    vistas[k + 3] =
      certas[k + 3] > 0 ? Math.max(1, vistas[k + 3] + (certas[k + 3] - vistas[k + 3]) * quanto) : 0;
  }
}
