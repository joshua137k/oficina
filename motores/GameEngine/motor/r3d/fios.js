// Para que lado corre o fio em cada sítio de uma imagem de cabelo, tirado da própria imagem.
// Nem todos os cabelos têm o fio direito na imagem: um corte curto é um couro cabeludo desdobrado, com fios em leque.

/** O lado maior da imagem onde se procuram os fios, e quantos pontos dela fazem um ponto do mapa. */
const LADO_DA_IMAGEM = 512;
const PONTOS_POR_CASA = 4;

/** Só contam os sítios com cabelo: a borda de um recorte não é um fio. */
const ALFA_DE_CABELO = 128;

/**
 * Lê da placa um nível pequeno da textura.
 * @param {WebGL2RenderingContext} gl
 * @param {{ t: WebGLTexture, largura: number, altura: number, opcoes: { mipmaps: boolean } }} textura
 */
function lerPequena(gl, { t, largura, altura, opcoes }) {
  const vezes = Math.max(largura, altura) / LADO_DA_IMAGEM;
  const nivel = opcoes.mipmaps ? Math.max(0, Math.ceil(Math.log2(vezes))) : 0;
  const [larguraDela, alturaDela] = [largura, altura].map((lado) => Math.max(1, lado >> nivel));
  const pontos = new Uint8Array(larguraDela * alturaDela * 4);
  const antes = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
  const leitura = gl.createFramebuffer();
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, leitura);
  gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, nivel);
  gl.readPixels(0, 0, larguraDela, alturaDela, gl.RGBA, gl.UNSIGNED_BYTE, pontos);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, antes);
  gl.deleteFramebuffer(leitura);
  return { pontos, largura: larguraDela, altura: alturaDela };
}

/**
 * A luz de cada ponto, ou -1 onde não há cabelo.
 * @param {Uint8Array} pontos Em RGBA.
 */
function luzDosPontos(pontos) {
  const luz = new Float32Array(pontos.length / 4);
  for (let i = 0; i < luz.length; i++) {
    const [vermelho, verde, azul, alfa] = pontos.subarray(i * 4, i * 4 + 4);
    luz[i] = alfa < ALFA_DE_CABELO ? -1 : vermelho * 0.3 + verde * 0.59 + azul * 0.11;
  }
  return luz;
}

/**
 * As riscas finas, somadas por casa: quanto cada ponto é mais claro ou escuro do que os dois lados dele, ao baixo, ao
 * alto e em cruz. Um brilho largo pintado na imagem muda devagar, e assim não conta como fio.
 * @param {{ pontos: Uint8Array, largura: number, altura: number }} imagem
 * @returns {{ somas: Float32Array, largura: number, altura: number }} Três números por casa: ao baixo menos ao alto,
 *   em cruz, e tudo.
 */
function somarRiscas({ pontos, largura, altura }) {
  const casasX = Math.max(1, Math.floor(largura / PONTOS_POR_CASA));
  const casasY = Math.max(1, Math.floor(altura / PONTOS_POR_CASA));
  const somas = new Float32Array(casasX * casasY * 3);
  const luz = luzDosPontos(pontos);
  for (let y = 1; y < altura - 1; y++) {
    for (let x = 1; x < largura - 1; x++) {
      const aqui = y * largura + x;
      const [acima, abaixo] = [aqui - largura, aqui + largura];
      const cantos = [luz[acima - 1], luz[acima + 1], luz[abaixo - 1], luz[abaixo + 1]];
      const lados = [luz[aqui - 1], luz[aqui + 1], luz[acima], luz[abaixo]];
      if (Math.min(luz[aqui], ...cantos, ...lados) < 0) continue;
      const aoBaixo = lados[0] + lados[1] - 2 * luz[aqui];
      const aoAlto = lados[2] + lados[3] - 2 * luz[aqui];
      const emCruz = (cantos[0] + cantos[3] - cantos[1] - cantos[2]) / 4;
      const casaX = Math.min(casasX - 1, Math.floor(x / PONTOS_POR_CASA));
      const casaY = Math.min(casasY - 1, Math.floor(y / PONTOS_POR_CASA));
      const casa = (casaY * casasX + casaX) * 3;
      const risca = aoBaixo + aoAlto;
      somas[casa] += (aoBaixo - aoAlto) * risca;
      somas[casa + 1] += 2 * emCruz * risca;
      somas[casa + 2] += (aoBaixo - aoAlto) ** 2 + 4 * emCruz ** 2 + risca ** 2;
    }
  }
  return { somas, largura: casasX, altura: casasY };
}

/**
 * Mistura cada casa com as que tem à volta: um fio sozinho engana, uma madeixa não.
 * @param {{ somas: Float32Array, largura: number, altura: number }} riscas
 */
function alisar({ somas, largura, altura }) {
  const lisas = new Float32Array(somas.length);
  const alcance = 2;
  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < largura; x++) {
      for (let dy = -alcance; dy <= alcance; dy++) {
        for (let dx = -alcance; dx <= alcance; dx++) {
          const [deX, deY] = [x + dx, y + dy];
          if (deX < 0 || deY < 0 || deX >= largura || deY >= altura) continue;
          for (let k = 0; k < 3; k++) {
            lisas[(y * largura + x) * 3 + k] += somas[(deY * largura + deX) * 3 + k];
          }
        }
      }
    }
  }
  return lisas;
}

/**
 * O mapa dos fios de uma imagem. Cada ponto guarda o dobro do ângulo do fio (em vermelho e verde), para que dois
 * sentidos do mesmo fio sejam iguais e a placa os possa misturar. Quanto mais longe do meio, mais certeza.
 * @param {WebGL2RenderingContext} gl
 * @param {{ t: WebGLTexture, largura: number, altura: number, opcoes: { mipmaps: boolean } }} textura
 * @returns {{ width: number, height: number, data: Uint8Array }} Uma imagem de dados, para render.textura().
 */
export function mapaDosFios(gl, textura) {
  const riscas = somarRiscas(lerPequena(gl, textura));
  const { largura, altura } = riscas;
  const somas = alisar(riscas);
  const data = new Uint8Array(largura * altura * 4).fill(255);
  for (let casa = 0; casa < largura * altura; casa++) {
    const [direita, emCruz, tudo] = somas.subarray(casa * 3, casa * 3 + 3);
    // a risca muda mais atravessada ao fio: o fio está a 90 graus, e no dobro do ângulo isso é trocar o sinal
    const certeza = 255 / Math.max(tudo, 1e-3);
    data[casa * 4] = Math.round(127.5 - certeza * direita);
    data[casa * 4 + 1] = Math.round(127.5 - certeza * emCruz);
  }
  return { width: largura, height: altura, data };
}
