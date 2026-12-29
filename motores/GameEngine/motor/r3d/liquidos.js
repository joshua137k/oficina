// Desenha gotas como uma superfície de água. São quatro passagens:
//   1. a distância da câmara a cada gota;
//   2. quanta água há em cada ponto do ecrã;
//   3. alisar a distância, para as gotas deixarem de se ver uma a uma;
//   4. juntar à imagem, com o fundo entortado, o reflexo e a espuma.
import { programa, VS_ECRA } from "../gl/gl.js";
import { corLinear } from "../core/mat.js";
import {
  FS_ALISAR,
  FS_COPIAR,
  FS_DISTANCIA,
  FS_GROSSURA,
  fsAgua,
  VS_GOTA,
} from "./liquidos-glsl.js";

/** Por qualidade: pontos do ecrã por cada ponto da água, e quantas vezes se alisa. */
const QUALIDADES = {
  baixa: { porPonto: 2, vezes: 2 },
  normal: { porPonto: 1, vezes: 3 },
  alta: { porPonto: 1, vezes: 3 },
  ultra: { porPonto: 1, vezes: 4 },
};
/** O raio com que uma gota se desenha, por cada metro da sua largura: um pouco maior, para se tocarem. */
const RAIO_DA_SUPERFICIE = 0.75;
/** O mesmo, para contar quanta água há: uma mancha larga e macia. */
const RAIO_DA_GROSSURA = 2;
/** As unidades da placa onde ficam as imagens que a água lê. */
const UNIDADES = {
  uCena: 0,
  uMapaSol: 1,
  uMapaSolLonge: 2,
  uFundo: 3,
  uDistancia: 4,
  uGrossura: 5,
};
/** Onde o motor tem sempre um mapa de sombra vazio, e as sondas de luz. */
const SOMBRA_VAZIA = 14;
const SONDAS = 15;

/**
 * Uma água para desenhar. Muda os valores à vontade entre fotogramas.
 * @typedef {object} Agua
 * @property {Float32Array} gotas Por gota: x, y, z em casas da grelha, e 0 (não existe) ou 1 mais a espuma.
 * @property {number} quantas
 * @property {number[]} origem O canto da grelha, no mundo.
 * @property {number} casa O lado de uma casa, em metros.
 * @property {number} gota A largura de cada uma, em metros.
 * @property {number[]} min A caixa onde está, no mundo.
 * @property {number[]} max
 * @property {string} cor
 * @property {number} fundura Metros até tapar o que está atrás.
 * @property {number} entorta
 * @property {number} brilho
 * @property {number} espuma
 * @property {boolean} visivel
 */

export class Liquidos {
  /** @param {import("./desenho3d.js").Render3D} render */
  constructor(render) {
    /** @type {import("./desenho3d.js").Render3D} */
    this.render = render;
    /** @type {WebGL2RenderingContext} */
    this.gl = render.gl;
    /** @type {Set<Agua>} */
    this.lista = new Set();
    /** @type {Agua[]} As que estão à vista neste fotograma. */
    this.aVista = [];
    /** @type {Record<string, ReturnType<typeof programa>>} */
    this.programas = {};
    /** @type {{ largura: number, altura: number, porPonto: number } | null} */
    this.telas = null;
    /** @type {WebGLVertexArrayObject | null} */
    this.vazio = null;
    /** @type {Float32Array} */
    this.planos = new Float32Array(24);
  }

  /**
   * @param {Agua} agua
   * @returns {Agua}
   */
  juntar(agua) {
    const { gl } = this;
    agua.vao = gl.createVertexArray();
    agua.buffer = gl.createBuffer();
    gl.bindVertexArray(agua.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, agua.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, agua.gotas.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.vertexAttribDivisor(0, 1);
    gl.bindVertexArray(null);
    agua.grupoVisual = this.render._grupoVisual;
    this.lista.add(agua);
    return agua;
  }

  /** @param {Agua} agua */
  tirar(agua) {
    if (!this.lista.delete(agua)) return;
    this.gl.deleteVertexArray(agua.vao);
    this.gl.deleteBuffer(agua.buffer);
    if (!this.lista.size) this.apagar();
  }

  /** Larga tudo o que está na placa. Volta a nascer quando for preciso. */
  apagar() {
    for (const velho of Object.values(this.programas)) this.gl.deleteProgram(velho.p);
    this.programas = {};
    this.apagarTelas();
    if (this.vazio) this.gl.deleteVertexArray(this.vazio);
    this.vazio = null;
  }

  /** @returns {boolean} Há água para desenhar neste fotograma? */
  get ha() {
    const { render } = this;
    this.aVista = [];
    if (!this.lista.size || render._modo || render.transparente || !render._hdrPossivel)
      return false;
    if (render.mostrar === "normais") return false;
    const planos = render._planosDe(render._vp, this.planos);
    this.aVista = [...this.lista].filter(
      (agua) => agua.visivel && agua.quantas > 0 && !render._naoSeVe(agua) && naVista(planos, agua),
    );
    return this.aVista.length > 0;
  }

  /**
   * Desenha a água por cima da imagem.
   * @param {WebGLTexture} imagem A cena já desenhada. Fica com a água.
   * @param {WebGLTexture} fundo A profundidade dela.
   */
  desenhar(imagem, fundo) {
    const { gl, render } = this;
    const { porPonto, vezes } = QUALIDADES[render.qualidade] ?? QUALIDADES.normal;
    const telas = this.prepararTelas(render.largura, render.altura, porPonto);
    const olho = render.camara.pos;
    const longe = (agua) =>
      Math.hypot(...olho.map((valor, i) => valor - (agua.min[i] + agua.max[i]) / 2));
    this.vazio ??= gl.createVertexArray();
    gl.disable(gl.CULL_FACE);
    this.soltarImagens();
    for (const agua of this.aVista.sort((a, b) => longe(b) - longe(a))) {
      gl.bindBuffer(gl.ARRAY_BUFFER, agua.buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, agua.gotas, 0, agua.quantas * 4);
      this.passarDistancia(agua, telas, fundo);
      this.passarGrossura(agua, telas, fundo);
      gl.bindVertexArray(this.vazio);
      for (let i = 0; i < vezes; i++) this.alisar(agua, telas, i);
      this.compor(agua, telas, imagem, fundo);
      this.soltarImagens();
      render.estatisticas.chamadas += 2;
      render.estatisticas.triangulos += agua.quantas * 4;
    }
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
  }

  /**
   * @param {string} nome
   * @param {string} vertices
   * @param {string} pontos
   */
  usar(nome, vertices, pontos) {
    const { gl } = this;
    const usado = (this.programas[nome] ??= programa(gl, vertices, pontos, "água: " + nome));
    gl.useProgram(usado.p);
    const bloco = gl.getUniformBlockIndex(usado.p, "Frame");
    if (bloco !== gl.INVALID_INDEX) gl.uniformBlockBinding(usado.p, bloco, 0);
    return usado;
  }

  /**
   * @param {ReturnType<typeof programa>} usado
   * @param {string} nome
   * @param {WebGLTexture} imagem
   */
  ler(usado, nome, imagem) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + UNIDADES[nome]);
    gl.bindTexture(gl.TEXTURE_2D, imagem);
    gl.uniform1i(usado.u(nome), UNIDADES[nome]);
  }

  soltarImagens() {
    const { gl } = this;
    for (const unidade of Object.values(UNIDADES)) {
      gl.activeTexture(gl.TEXTURE0 + unidade);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
  }

  /** @param {ReturnType<typeof programa>} usado */
  porCamara(usado) {
    const { camara, _proj: proj } = this.render;
    this.gl.uniform4f(usado.u("uProj"), proj[0], proj[5], camara.perto, camara.longe);
    this.gl.uniform1f(usado.u("uOrto"), camara.ortografica ? 1 : 0);
  }

  /**
   * @param {ReturnType<typeof programa>} usado
   * @param {Agua} agua
   * @param {object} telas
   * @param {WebGLTexture} fundo
   * @param {number} raio Em metros.
   */
  desenharGotas(usado, agua, telas, fundo, raio) {
    const { gl } = this;
    this.porCamara(usado);
    this.ler(usado, "uFundo", fundo);
    gl.uniform4f(usado.u("uOrigem"), ...agua.origem, agua.casa);
    gl.uniform1f(usado.u("uRaio"), raio);
    gl.uniform1f(usado.u("uLargura"), agua.gota);
    gl.uniform1f(usado.u("uPorPonto"), telas.porPonto);
    gl.bindVertexArray(agua.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, agua.quantas);
  }

  /**
   * @param {Agua} agua
   * @param {object} telas
   * @param {WebGLTexture} fundo
   */
  passarDistancia(agua, telas, fundo) {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, telas.distancia[0].fbo);
    gl.viewport(0, 0, telas.largura, telas.altura);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const usado = this.usar("distância", VS_GOTA, FS_DISTANCIA);
    this.desenharGotas(usado, agua, telas, fundo, agua.gota * RAIO_DA_SUPERFICIE);
    gl.disable(gl.DEPTH_TEST);
  }

  /**
   * @param {Agua} agua
   * @param {object} telas
   * @param {WebGLTexture} fundo
   */
  passarGrossura(agua, telas, fundo) {
    const { gl } = this;
    const meia = { ...telas, porPonto: telas.porPonto * 2 };
    gl.bindFramebuffer(gl.FRAMEBUFFER, telas.grossura.fbo);
    gl.viewport(0, 0, telas.grossura.largura, telas.grossura.altura);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    const usado = this.usar("grossura", VS_GOTA, FS_GROSSURA);
    this.desenharGotas(usado, agua, meia, fundo, agua.gota * RAIO_DA_GROSSURA);
    gl.disable(gl.BLEND);
  }

  /**
   * Alisa nos dois sentidos. O resultado volta à primeira tela.
   * @param {Agua} agua
   * @param {object} telas
   * @param {number} vez Cada vez alisa mais perto, para tapar os saltos da anterior.
   */
  alisar(agua, telas, vez) {
    const { gl, render } = this;
    const usado = this.usar("alisar", VS_ECRA, FS_ALISAR);
    gl.viewport(0, 0, telas.largura, telas.altura);
    gl.uniform1f(usado.u("uAlcance"), (agua.gota * 4) / 2.5 ** vez);
    gl.uniform1f(usado.u("uEscala"), render._proj[5] * telas.altura * 0.5);
    gl.uniform1f(usado.u("uOrto"), render.camara.ortografica ? 1 : 0);
    gl.uniform1f(usado.u("uDegrau"), agua.gota * 2);
    for (const lado of [0, 1]) {
      this.ler(usado, "uDistancia", telas.distancia[lado].imagem);
      gl.bindFramebuffer(gl.FRAMEBUFFER, telas.distancia[1 - lado].fbo);
      gl.uniform2f(usado.u("uSentido"), 1 - lado, lado);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }

  /**
   * @param {Agua} agua
   * @param {object} telas
   * @param {WebGLTexture} imagem
   * @param {WebGLTexture} fundo
   */
  compor(agua, telas, imagem, fundo) {
    const { gl, render } = this;
    const { largura: width, altura: height } = render;
    const longe = render._longeLigado;
    const altura = render.ar?.densidade > 0;
    this.soltarImagens();
    this.copiarImagem(telas, imagem);

    const defines = (longe ? "#define LONGE\n" : "") + (altura ? "#define ALTURA\n" : "");
    const usado = this.usar(
      `compor ${longe ? "L" : ""}${altura ? "A" : ""}`,
      VS_ECRA,
      fsAgua(defines),
    );
    this.porCamara(usado);
    this.ler(usado, "uCena", telas.copia.imagem);
    this.ler(usado, "uFundo", fundo);
    this.ler(usado, "uDistancia", telas.distancia[0].imagem);
    this.ler(usado, "uGrossura", telas.grossura.imagem);
    this.ler(usado, "uMapaSol", render._mapaSol.t);
    if (longe) this.ler(usado, "uMapaSolLonge", render._mapaLonge.t);
    else gl.uniform1i(usado.u("uMapaSolLonge"), SOMBRA_VAZIA);
    gl.uniform1i(usado.u("uMapaFoco0"), SOMBRA_VAZIA);
    gl.uniform1i(usado.u("uMapaPonto"), SOMBRA_VAZIA);
    gl.uniform1i(usado.u("uSondas"), SONDAS);
    gl.uniformMatrix4fv(usado.u("uProjecao"), false, render._proj);
    gl.uniform4f(usado.u("uCor"), ...corLinear(agua.cor, [0, 0, 0]), Math.max(0.01, agua.fundura));
    gl.uniform4f(usado.u("uAspeto"), agua.entorta, agua.brilho, agua.espuma, agua.gota);
    gl.uniform3f(usado.u("uLonge"), ...corLinear(render.fundo, [0, 0, 0]));
    gl.bindFramebuffer(gl.FRAMEBUFFER, telas.destino);
    gl.viewport(0, 0, width, height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /**
   * A água lê a imagem e escreve nela: precisa de uma cópia.
   * @param {object} telas
   * @param {WebGLTexture} imagem
   */
  copiarImagem(telas, imagem) {
    const { gl, render } = this;
    const { largura: width, altura: height } = render;
    gl.bindFramebuffer(gl.FRAMEBUFFER, telas.destino);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, imagem, 0);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, telas.destino);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, telas.copia.fbo);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }

  /**
   * Passa a imagem para o destino, tal como está. Só é preciso quando nada mais se desenha a seguir.
   * @param {WebGLFramebuffer | null} destino
   * @param {WebGLTexture} imagem
   */
  copiar(destino, imagem) {
    const { gl, render } = this;
    const usado = this.usar("copiar", VS_ECRA, FS_COPIAR);
    gl.bindVertexArray(this.vazio);
    gl.bindFramebuffer(gl.FRAMEBUFFER, destino);
    gl.viewport(0, 0, render.largura, render.altura);
    gl.disable(gl.DEPTH_TEST);
    this.ler(usado, "uCena", imagem);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindVertexArray(null);
  }

  /**
   * @param {number} largura Do ecrã.
   * @param {number} altura
   * @param {number} porPonto
   */
  prepararTelas(largura, altura, porPonto) {
    const { gl, render } = this;
    const hdr = render._emHdr;
    const antes = this.telas;
    const serve = antes?.ecraLargura === largura && antes.ecraAltura === altura;
    if (serve && antes.porPonto === porPonto && antes.hdr === hdr) return antes;
    this.apagarTelas();
    const daAgua = { largura: Math.ceil(largura / porPonto), altura: Math.ceil(altura / porPonto) };
    const metade = { largura: Math.ceil(daAgua.largura / 2), altura: Math.ceil(daAgua.altura / 2) };
    // sem números de 32 bits serve a de 16: a superfície fica com um pouco de degraus
    const preciso = gl.getExtension("EXT_color_buffer_float") ? gl.R32F : gl.RGBA16F;
    const distancia = [0, 1].map(() => this.criarTela(daAgua, preciso, gl.NEAREST));
    this.telas = {
      ...daAgua,
      ecraLargura: largura,
      ecraAltura: altura,
      porPonto,
      hdr,
      distancia,
      grossura: this.criarTela(metade, gl.RGBA16F, gl.LINEAR),
      copia: this.criarTela({ largura, altura }, hdr ? gl.RGBA16F : gl.RGBA8, gl.LINEAR),
      profundidade: gl.createRenderbuffer(),
      destino: gl.createFramebuffer(),
    };
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.telas.profundidade);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, daAgua.largura, daAgua.altura);
    gl.bindFramebuffer(gl.FRAMEBUFFER, distancia[0].fbo);
    gl.framebufferRenderbuffer(
      gl.FRAMEBUFFER,
      gl.DEPTH_ATTACHMENT,
      gl.RENDERBUFFER,
      this.telas.profundidade,
    );
    return this.telas;
  }

  /**
   * @param {{ largura: number, altura: number }} medidas
   * @param {number} formato
   * @param {number} filtro
   */
  criarTela({ largura, altura }, formato, filtro) {
    const { gl } = this;
    const imagem = gl.createTexture();
    const fbo = gl.createFramebuffer();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, imagem);
    gl.texStorage2D(gl.TEXTURE_2D, 1, formato, largura, altura);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filtro);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filtro);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, imagem, 0);
    return { imagem, fbo, largura, altura };
  }

  apagarTelas() {
    const { gl, telas } = this;
    if (!telas) return;
    for (const { imagem, fbo } of [...telas.distancia, telas.grossura, telas.copia]) {
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(imagem);
    }
    gl.deleteRenderbuffer(telas.profundidade);
    gl.deleteFramebuffer(telas.destino);
    this.telas = null;
  }
}

/**
 * @param {Float32Array} planos Os seis planos do que a câmara vê.
 * @param {Agua} agua
 * @returns {boolean}
 */
function naVista(planos, { min, max }) {
  for (let k = 0; k < 24; k += 4) {
    let maisDentro = planos[k + 3];
    for (let i = 0; i < 3; i++) maisDentro += planos[k + i] * (planos[k + i] > 0 ? max[i] : min[i]);
    if (maisDentro < 0) return false;
  }
  return true;
}
