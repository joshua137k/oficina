// Mapa de luz: uma imagem .hdr à volta da cena que a ilumina e se vê refletida nela (render.ambiente.mapa).
// Prepara-se uma vez, ao carregar. A luz baça são nove cores; o reflexo é uma textura com seis versões da imagem, da
// nítida à desfocada, guardada como a das sondas de reflexo (arredores.js).
import { VS_ECRA, programa } from "../gl/gl.js";
import { desfocarCubo } from "./arredores.js";
import { FS_PREPARAR, NIVEIS_DO_SITIO } from "./arredores-glsl.js";
import { UNIDADE_MAPA } from "./desenho-partilhado.js";
import { luzPara, NUMEROS_DA_LUZ, somarLuz } from "./luz-difusa.js";
import { FS_CUBO_DO_MAPA } from "./mapa-de-luz-glsl.js";

/** @typedef {import("./hdr.js").ImagemDeLuz} ImagemDeLuz */

const LADO_MENOR = 128;
const LADO_MAIOR = 1024;
/** A luz mais forte que conta no reflexo. As lâmpadas de estúdio passam muito do branco. */
const TETO = 400;
const GRAUS = Math.PI / 180;

/** Uma imagem .hdr pronta a iluminar uma cena. Faz-se com render.prepararAmbiente() ou carregarAmbiente(). */
export class MapaDeLuz {
  /**
   * @param {WebGL2RenderingContext} gl
   * @param {ImagemDeLuz} imagem
   */
  constructor(gl, imagem) {
    /** @type {WebGL2RenderingContext} */
    this.gl = gl;
    /** @type {ImagemDeLuz} */
    this.imagem = imagem;
    /** @type {Float32Array} A luz para uma superfície baça (ver luz-difusa.js). */
    this.numeros = somarLuz(imagem);
    const lado = 2 ** Math.round(Math.log2(imagem.largura / 2));
    /** @type {number} Lado da textura do reflexo, em píxeis. */
    this.lado = Math.max(LADO_MENOR, Math.min(LADO_MAIOR, lado));
    /** @type {WebGLTexture | null} null: não está na placa. Volta sozinha se voltar a ser usada. */
    this.textura = null;
  }

  /** Faz a textura do reflexo, se ainda não estiver na placa. */
  preparar() {
    if (this.textura) return;
    const { gl, lado } = this;
    const emHdr =
      gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float");
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);
    const cubo = this._fazerCubo(lado / 2, !!emHdr);
    this.textura = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.textura);
    const formato = emHdr ? gl.RGBA16F : gl.SRGB8_ALPHA8;
    gl.texStorage2D(gl.TEXTURE_2D, NIVEIS_DO_SITIO, formato, lado, lado);
    this._filtros(gl.LINEAR_MIPMAP_NEAREST, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    const preparar = programa(gl, VS_ECRA, FS_PREPARAR, "mapa de luz (desfocar)");
    const pecas = { cubo, preparar, vao, lado, comoNoEcra: emHdr ? 0 : 1, teto: TETO };
    desfocarCubo(gl, pecas, (nivel) => this._porNivel(nivel));
    gl.deleteProgram(preparar.p);
    gl.deleteTexture(cubo.textura);
    gl.deleteVertexArray(vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  /** @param {number} nivel */
  _porNivel(nivel) {
    const { gl, textura } = this;
    const alvo = [gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, textura, nivel];
    gl.framebufferTexture2D(gl.FRAMEBUFFER, ...alvo);
  }
  /** @param {number} pequeno @param {number} naBorda */
  _filtros(pequeno, naBorda) {
    const { gl } = this;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, pequeno);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, naBorda);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /**
   * A imagem deitada passa para as seis faces de um cubo, que é de onde se fazem os desfoques.
   * @param {number} lado
   * @param {boolean} emHdr
   * @returns {{ textura: WebGLTexture, lado: number }}
   */
  _fazerCubo(lado, emHdr) {
    const { gl } = this;
    const { largura, altura, dados } = this.imagem;
    const deitada = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, deitada);
    // este formato não precisa de extensões para ser lido com filtro
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGB9_E5, largura, altura);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, largura, altura, gl.RGB, gl.FLOAT, dados);
    this._filtros(gl.LINEAR, gl.REPEAT);

    const textura = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, textura);
    const formato = emHdr ? gl.RGBA16F : gl.RGBA8;
    gl.texStorage2D(gl.TEXTURE_CUBE_MAP, Math.log2(lado) + 1, formato, lado, lado);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
    gl.activeTexture(gl.TEXTURE0);

    const virar = programa(gl, VS_ECRA, FS_CUBO_DO_MAPA, "mapa de luz (cubo)");
    gl.useProgram(virar.p);
    gl.uniform1i(virar.u("uImagem"), 0);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, lado, lado);
    const leituras = Math.max(1, Math.ceil(largura / (lado * 4)));
    for (let face = 0; face < 6; face++) {
      const qual = gl.TEXTURE_CUBE_MAP_POSITIVE_X + face;
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, qual, textura, 0);
      gl.uniform4f(virar.u("uFace"), face, lado, leituras, emHdr ? 0 : 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.deleteFramebuffer(fbo);
    gl.deleteProgram(virar.p);
    gl.deleteTexture(deitada);
    return { textura, lado };
  }

  /** A luz para uma superfície baça virada para uma direção, sem a rotação. @param {number[]} normal */
  luzPara(normal) {
    return luzPara(this.numeros, normal);
  }
  /** Devolve a textura à placa. */
  libertar() {
    if (this.textura) this.gl.deleteTexture(this.textura);
    this.textura = null;
  }
}

/**
 * Escreve o mapa no bloco comum (ver BLOCO_MAPA) e põe a textura onde os materiais a leem.
 * @param {{ mapa: MapaDeLuz, intensidade?: number, rodar?: number }} ambiente rodar: graus à volta de Y.
 * @param {Float32Array} dados
 * @param {number} onde
 * @param {boolean} comReflexo
 */
export function enviarMapa({ mapa, intensidade = 1, rodar = 0 }, dados, onde, comReflexo) {
  for (let i = 0; i < NUMEROS_DA_LUZ; i++) {
    for (let canal = 0; canal < 3; canal++) {
      dados[onde + i * 4 + canal] = mapa.numeros[i * 3 + canal] * intensidade;
    }
  }
  const mais = [Math.cos(rodar * GRAUS), Math.sin(rodar * GRAUS), intensidade, comReflexo ? 1 : 0];
  dados.set(mais, onde + NUMEROS_DA_LUZ * 4);
  const { gl } = mapa;
  gl.activeTexture(gl.TEXTURE0 + UNIDADE_MAPA);
  gl.bindTexture(gl.TEXTURE_2D, mapa.textura);
  gl.activeTexture(gl.TEXTURE0);
}
