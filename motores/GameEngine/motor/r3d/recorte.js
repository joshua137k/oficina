// O recorte de uma imagem (cabelo, folhas, redes): bordas suaves, e a mesma área coberta ao perto e ao longe.
import { VARIANTE } from "./desenho-partilhado.js";

/** Nos níveis mais pequenos do que isto já não há pontos que cheguem para contar: fica o acerto do nível anterior. */
const LADO_MINIMO = 8;

/** Até quanto se pode mudar o alfa de um nível, para um recorte muito fino não virar uma mancha. */
const ACERTO = { min: 0.5, max: 4 };

/**
 * Quantas vezes aparece cada alfa numa imagem, como a placa a lê: entre dois pontos há a média deles, e é aí que
 * um fio de um ponto só se perde. Contam-se os pontos, os meios e os cantos.
 * @param {Uint8Array} pontos Em RGBA.
 * @param {number} largura
 * @param {number} altura
 * @returns {Uint32Array} Uma conta para cada alfa, de 0 a 255.
 */
export function contarAlfas(pontos, largura, altura) {
  const quantosCom = new Uint32Array(256);
  for (let y = 0; y < altura; y++) {
    const linha = y * largura;
    const abaixo = ((y + 1) % altura) * largura;
    for (let x = 0; x < largura; x++) {
      const seguinte = (x + 1) % largura;
      const aqui = pontos[(linha + x) * 4 + 3];
      const lado = pontos[(linha + seguinte) * 4 + 3];
      const baixo = pontos[(abaixo + x) * 4 + 3];
      const canto = pontos[(abaixo + seguinte) * 4 + 3];
      quantosCom[aqui]++;
      quantosCom[(aqui + lado) >> 1]++;
      quantosCom[(aqui + baixo) >> 1]++;
      quantosCom[(aqui + lado + baixo + canto) >> 2]++;
    }
  }
  return quantosCom;
}

/**
 * A parte que passa o corte.
 * @param {Uint32Array} quantosCom
 * @param {number} corte De 0 a 255.
 */
export function parteCoberta(quantosCom, corte) {
  let acima = 0;
  let todos = 0;
  quantosCom.forEach((quantos, alfa) => {
    todos += quantos;
    if (alfa >= corte) acima += quantos;
  });
  return acima / todos;
}

/**
 * Por quanto se multiplica o alfa para que a parte acima do corte seja a pedida.
 * @param {Uint32Array} quantosCom
 * @param {number} corte De 0 a 255.
 * @param {number} parte De 0 a 1.
 */
export function acertoDoAlfa(quantosCom, corte, parte) {
  const pedidos = parte * quantosCom.reduce((soma, quantos) => soma + quantos, 0);
  let acima = 0;
  let alfa = 256;
  while (alfa > 1 && acima + quantosCom[alfa - 1] / 2 <= pedidos) acima += quantosCom[--alfa];
  return Math.min(ACERTO.max, Math.max(ACERTO.min, corte / alfa));
}

/**
 * A média dos pontos vizinhos apaga o alfa dos fios finos, e o cabelo emagrece ao longe. Aqui cada nível mais
 * pequeno da textura volta a ter a mesma parte acima do corte. A textura fica ligada, como estava.
 * @param {WebGL2RenderingContext} gl
 * @param {{ t: WebGLTexture, largura: number, altura: number }} textura Já com todos os níveis.
 * @param {number} corte De 0 a 1.
 */
export function manterRecorte(gl, { t, largura, altura }, corte) {
  const antes = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
  const leitura = gl.createFramebuffer();
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, leitura);
  gl.bindTexture(gl.TEXTURE_2D, t);
  const limite = corte * 255;
  const niveis = Math.floor(Math.log2(Math.max(largura, altura))) + 1;
  let parte = 0;
  let acerto = 1;
  for (let nivel = 0; nivel < niveis; nivel++) {
    const [larguraDele, alturaDele] = [largura, altura].map((lado) => Math.max(1, lado >> nivel));
    const pontos = new Uint8Array(larguraDele * alturaDele * 4);
    gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, nivel);
    gl.readPixels(0, 0, larguraDele, alturaDele, gl.RGBA, gl.UNSIGNED_BYTE, pontos);
    const alfas = contarAlfas(pontos, larguraDele, alturaDele);
    if (!nivel) {
      parte = parteCoberta(alfas, limite);
      continue;
    }
    if (Math.min(larguraDele, alturaDele) >= LADO_MINIMO)
      acerto = acertoDoAlfa(alfas, limite, parte);
    for (let i = 3; i < pontos.length; i += 4) pontos[i] = Math.min(255, pontos[i] * acerto);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      nivel,
      0,
      0,
      larguraDele,
      alturaDele,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      pontos,
    );
  }
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, antes);
  gl.deleteFramebuffer(leitura);
}

/**
 * Como se suaviza o recorte: com várias amostras por píxel o alfa diz quantas ficam pintadas; com uma só,
 * a borda reparte-se com um grão preso à imagem.
 * @param {import("./desenho3d.js").Desenho3D} desenho
 * @returns {number} VARIANTE.COBERTURA ou VARIANTE.RECORTE_GRAO.
 */
export function varianteDoRecorte(desenho) {
  const { gl } = desenho;
  // num fundo transparente o alfa é da imagem final: não pode ser também a cobertura
  if (!desenho.suave || desenho.transparente) return VARIANTE.RECORTE_GRAO;
  desenho._amostrasHdr ??=
    gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)?.[0] ?? 0;
  const varias = desenho._emHdr ? desenho._amostrasHdr > 1 : gl.getContextAttributes()?.antialias;
  return varias ? VARIANTE.COBERTURA : VARIANTE.RECORTE_GRAO;
}

/**
 * Liga ou desliga a cobertura pelo alfa. O alfa da imagem HDR é o brilho, para os reflexos de ecrã: a placa conta
 * a cobertura antes da mistura, e a mistura escreve o brilho no lugar dela.
 * @param {import("./desenho3d.js").Desenho3D} desenho
 * @param {{ brilho: number, pessoa: string[] | null } | null} material null: desliga.
 * @param {boolean} [umaAmostra] No espelho de água e nas sondas de reflexo não há amostras para repartir.
 */
export function ligarCobertura(desenho, material, umaAmostra = false) {
  const { gl } = desenho;
  if (!material) {
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.disable(gl.BLEND);
    return;
  }
  if (!umaAmostra) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
  gl.enable(gl.BLEND);
  if (desenho._emHdr) {
    const brilho = material.pessoa?.includes("CABELO") ? 0 : material.brilho;
    gl.blendColor(0, 0, 0, Math.min(1, Math.max(0, brilho)) * 0.9);
    gl.blendFuncSeparate(gl.ONE, gl.ZERO, gl.CONSTANT_ALPHA, gl.ZERO);
  } else gl.blendFuncSeparate(gl.ONE, gl.ZERO, gl.ONE, gl.ONE); // o fundo já tem 1, e fica 1
}
