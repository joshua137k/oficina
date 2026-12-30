// As formas da navegação 2D: um obstáculo aumentado com o tamanho de quem anda é um retângulo de cantos
// redondos, onde o centro dele não pode entrar. As contas são exatas: um ponto e um segmento, sem amostras.

/**
 * @typedef {object} Obstaculo Uma caixa rodada (raio 0) ou uma bola (meias medidas 0 e um raio).
 * @property {number} x
 * @property {number} y
 * @property {number} meiaLargura
 * @property {number} meiaAltura
 * @property {number} angulo Em radianos.
 * @property {number} raio
 */

/**
 * @typedef {object} Forma Um obstáculo já aumentado com o tamanho de quem anda.
 * @property {number} x
 * @property {number} y
 * @property {number} cosseno
 * @property {number} seno
 * @property {number} meiaLargura
 * @property {number} meiaAltura
 * @property {number} canto Raio dos cantos.
 * @property {number[]} limites [x0, y0, x1, y1] no mundo.
 */

/**
 * O obstáculo aumentado com o tamanho de quem anda: um retângulo de cantos redondos onde o centro não entra.
 * @param {Obstaculo} obstaculo
 * @param {number} largura Meia largura a juntar (quem anda é uma caixa).
 * @param {number} altura Meia altura a juntar.
 * @param {number} raio Raio a juntar (quem anda é redondo).
 */
export function aumentar(obstaculo, largura, altura, raio) {
  const cosseno = Math.cos(obstaculo.angulo);
  const seno = Math.sin(obstaculo.angulo);
  const meiaLargura = obstaculo.meiaLargura + Math.abs(cosseno) * largura + Math.abs(seno) * altura;
  const meiaAltura = obstaculo.meiaAltura + Math.abs(seno) * largura + Math.abs(cosseno) * altura;
  const canto = obstaculo.raio + raio;
  const alcanceX = Math.abs(cosseno) * meiaLargura + Math.abs(seno) * meiaAltura + canto;
  const alcanceY = Math.abs(seno) * meiaLargura + Math.abs(cosseno) * meiaAltura + canto;
  const { x, y } = obstaculo;
  const limites = [x - alcanceX, y - alcanceY, x + alcanceX, y + alcanceY];
  return { x, y, cosseno, seno, meiaLargura, meiaAltura, canto, limites };
}

/**
 * Um ponto do mundo visto do obstáculo (centro na origem, sem rotação).
 * @param {Forma} forma
 * @param {number} x
 * @param {number} y
 */
function local(forma, x, y) {
  const desvioX = x - forma.x;
  const desvioY = y - forma.y;
  const { cosseno, seno } = forma;
  return [desvioX * cosseno + desvioY * seno, desvioY * cosseno - desvioX * seno];
}

/**
 * O ponto está dentro da forma?
 * @param {Forma} forma
 * @param {number} x
 * @param {number} y
 */
export function dentro(forma, x, y) {
  const [localX, localY] = local(forma, x, y);
  const foraX = Math.abs(localX) - forma.meiaLargura;
  const foraY = Math.abs(localY) - forma.meiaAltura;
  if (foraX < 0 && foraY < 0) return true;
  return Math.hypot(Math.max(foraX, 0), Math.max(foraY, 0)) < forma.canto;
}

/**
 * O segmento passa por dentro do retângulo centrado na origem?
 * @param {number[]} inicio
 * @param {number[]} fim
 * @param {number} meiaLargura
 * @param {number} meiaAltura
 */
function cortaRetangulo(inicio, fim, meiaLargura, meiaAltura) {
  let entra = 0;
  let sai = 1;
  for (let eixo = 0; eixo < 2; eixo++) {
    const meia = eixo ? meiaAltura : meiaLargura;
    const passo = fim[eixo] - inicio[eixo];
    if (Math.abs(passo) < 1e-12) {
      if (Math.abs(inicio[eixo]) >= meia) return false;
      continue;
    }
    const primeiro = (-meia - inicio[eixo]) / passo;
    const segundo = (meia - inicio[eixo]) / passo;
    entra = Math.max(entra, Math.min(primeiro, segundo));
    sai = Math.min(sai, Math.max(primeiro, segundo));
    if (entra >= sai) return false;
  }
  return true;
}

/**
 * @param {number} x
 * @param {number} y
 * @param {number[]} inicio
 * @param {number[]} fim
 */
function distanciaAoSegmento(x, y, inicio, fim) {
  const passoX = fim[0] - inicio[0];
  const passoY = fim[1] - inicio[1];
  const comprimento = passoX * passoX + passoY * passoY;
  const projecao = (x - inicio[0]) * passoX + (y - inicio[1]) * passoY;
  const parte = comprimento ? Math.max(0, Math.min(1, projecao / comprimento)) : 0;
  return Math.hypot(x - inicio[0] - passoX * parte, y - inicio[1] - passoY * parte);
}

/**
 * O segmento passa por dentro da forma? Conta exata, sem amostras.
 * @param {Forma} forma
 * @param {number[]} de
 * @param {number[]} para
 */
export function corta(forma, de, para) {
  const limites = forma.limites;
  if (Math.max(de[0], para[0]) < limites[0] || Math.min(de[0], para[0]) > limites[2]) return false;
  if (Math.max(de[1], para[1]) < limites[1] || Math.min(de[1], para[1]) > limites[3]) return false;
  const inicio = local(forma, de[0], de[1]);
  const fim = local(forma, para[0], para[1]);
  const { meiaLargura: largura, meiaAltura: altura, canto } = forma;
  if (cortaRetangulo(inicio, fim, largura + canto, altura)) return true;
  if (cortaRetangulo(inicio, fim, largura, altura + canto)) return true;
  if (!(canto > 0)) return false;
  const perto = (x, y) => distanciaAoSegmento(x, y, inicio, fim) < canto;
  return [-largura, largura].some((x) => [-altura, altura].some((y) => perto(x, y)));
}
