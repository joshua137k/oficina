// A lente: o que se faz à imagem já pronta, antes do efeito de ecrã do jogo. O desfoque de foco, e a correção de
// cor nas qualidades sem HDR (com HDR a cor vai no acabamento, sem mais uma passagem). Trabalha em 8 bits:
// não pede nada à placa além do WebGL2.
import { programa, VS_ECRA } from "../gl/gl.js";
import { porCorrecao } from "./cor-da-imagem.js";
import { FS_ALISAR, FS_REDUZIR, fsEspalhar, fsJuntar } from "./lente-glsl.js";

/**
 * @typedef {{ desfoque: number, distancia: number, zona: number }} Foco
 *   desfoque: 0 a 1, o tamanho do desfoque. distancia: metros até ao que está nítido, para a frente da câmara.
 *   zona: quantos metros à volta disso ficam nítidos.
 * @typedef {{ t: WebGLTexture[], fbo: WebGLFramebuffer, largura: number, altura: number }} Tela
 * @typedef {{ entrada: Tela, metade: Tela | null, espalhada: Tela | null, lisa: Tela | null }} Telas
 * @typedef {{ perto: number, longe: number, ortografica: number | null }} Olho
 */

/** O raio do desfoque com «desfoque» a 1, em partes da altura da imagem. */
const RAIO_MAXIMO = 0.022;

/** As passagens da lente de um Desenho3D. Só nasce quando alguém a usa. */
export class Lente {
  /** @param {WebGL2RenderingContext} placa */
  constructor(placa) {
    /** @type {WebGL2RenderingContext} */
    this.gl = placa;
    /** @type {Telas | null} */
    this.telas = null;
    /** @type {Map<string, object>} */
    this.programas = new Map();
    /** @type {WebGLVertexArrayObject} */
    this.vao = placa.createVertexArray();
  }

  /**
   * Onde a cena tem de ficar escrita para passar pela lente.
   * @param {number} largura
   * @param {number} altura
   * @returns {WebGLFramebuffer}
   */
  entrada(largura, altura) {
    const antes = this.telas?.entrada;
    if (antes?.largura !== largura || antes.altura !== altura) {
      this.apagarTelas();
      const entrada = this.criarTela(largura, altura, 1);
      this.telas = { entrada, metade: null, espalhada: null, lisa: null };
    }
    return this.telas.entrada.fbo;
  }

  /**
   * @param {number} largura
   * @param {number} altura
   * @param {number} quantas Imagens escritas ao mesmo tempo.
   * @returns {Tela}
   */
  criarTela(largura, altura, quantas) {
    const { gl } = this;
    const fbo = gl.createFramebuffer();
    const ligacoes = Array.from({ length: quantas }, (_, i) => gl.COLOR_ATTACHMENT0 + i);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    const imagens = ligacoes.map((ligacao) => {
      const imagem = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, imagem);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, largura, altura);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, ligacao, gl.TEXTURE_2D, imagem, 0);
      return imagem;
    });
    gl.drawBuffers(ligacoes);
    return { t: imagens, fbo, largura, altura };
  }

  /** Larga as imagens. Voltam a nascer se forem precisas. */
  apagarTelas() {
    const { gl } = this;
    for (const tela of Object.values(this.telas ?? {})) {
      if (!tela) continue;
      gl.deleteFramebuffer(tela.fbo);
      for (const imagem of tela.t) gl.deleteTexture(imagem);
    }
    this.telas = null;
  }

  /** Larga tudo o que está na placa. */
  apagar() {
    this.apagarTelas();
    for (const prog of this.programas.values()) this.gl.deleteProgram(prog.p);
    this.programas.clear();
    this.gl.deleteVertexArray(this.vao);
  }

  /**
   * Põe um programa em uso (compila-o na primeira vez).
   * @param {string} nome
   * @param {() => string} fragmentos
   */
  usar(nome, fragmentos) {
    let prog = this.programas.get(nome);
    if (!prog) {
      prog = programa(this.gl, VS_ECRA, fragmentos(), `lente (${nome})`);
      this.programas.set(nome, prog);
    }
    this.gl.useProgram(prog.p);
    return prog;
  }

  /**
   * @param {object} prog
   * @param {Record<string, WebGLTexture>} imagens O nome de cada leitor e a imagem dele.
   */
  ligar(prog, imagens) {
    const { gl } = this;
    Object.entries(imagens).forEach(([nome, imagem], unidade) => {
      gl.activeTexture(gl.TEXTURE0 + unidade);
      gl.bindTexture(gl.TEXTURE_2D, imagem);
      gl.uniform1i(prog.u(nome), unidade);
    });
  }

  /**
   * @param {WebGLFramebuffer | null} fbo
   * @param {number} largura
   * @param {number} altura
   */
  pintar(fbo, largura, altura) {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, largura, altura);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /**
   * Passa a imagem que está na entrada pela lente.
   * @param {WebGLFramebuffer | null} destino null é o ecrã.
   * @param {object} opcoes
   * @param {Foco | null} opcoes.foco
   * @param {import("./cor-da-imagem.js").Correcao | null} opcoes.cor
   * @param {WebGLTexture | null} opcoes.fundo A profundidade da cena. Só faz falta com foco.
   * @param {Olho} opcoes.camara
   * @param {boolean} opcoes.fino Mais leituras: discos mais lisos.
   */
  passar(destino, { foco, cor, fundo, camara, fino }) {
    const { gl } = this;
    const { largura, altura, t } = this.telas.entrada;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(this.vao);
    this.largarUnidades();
    if (foco) this.desfocar(foco, fundo, camara, fino);
    const nome = `juntar${foco ? " foco" : ""}${cor ? " cor" : ""}`;
    const prog = this.usar(nome, () => fsJuntar(!!foco, !!cor));
    const imagens = { uImagem: t[0] };
    if (foco) {
      imagens.uFundo = fundo;
      [imagens.uFundoDesfocado, imagens.uFrenteDesfocada] = this.telas.lisa.t;
      this.porFoco(prog, foco, camara);
      gl.uniform1f(prog.u("uPixeis"), raioDe(foco) * altura);
    }
    if (cor) porCorrecao(gl, prog, cor);
    this.ligar(prog, imagens);
    this.pintar(destino, largura, altura);
    this.largarUnidades();
    gl.bindVertexArray(null);
  }

  /** O que se vai escrever não pode estar ligado para ler. */
  largarUnidades() {
    const { gl } = this;
    for (let unidade = 3; unidade >= 0; unidade--) {
      gl.activeTexture(gl.TEXTURE0 + unidade);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
  }

  /**
   * @param {object} prog
   * @param {Foco} foco
   * @param {Olho} camara
   */
  porFoco(prog, { distancia, zona }, { perto, longe, ortografica }) {
    const { gl } = this;
    gl.uniform3f(prog.u("uPlanos"), perto, longe, ortografica ? 1 : 0);
    const comeca = Math.max(perto, distancia - zona / 2);
    gl.uniform2f(prog.u("uNitido"), comeca, Math.max(comeca, distancia + zona / 2));
  }

  /**
   * As passagens a metade do tamanho. O que sai fica em telas.lisa.
   * @param {Foco} foco
   * @param {WebGLTexture} fundo
   * @param {Olho} camara
   * @param {boolean} fino
   */
  desfocar(foco, fundo, camara, fino) {
    const { gl, telas } = this;
    const { entrada } = telas;
    const largura = Math.ceil(entrada.largura / 2);
    const altura = Math.ceil(entrada.altura / 2);
    telas.metade ??= this.criarTela(largura, altura, 1);
    telas.espalhada ??= this.criarTela(largura, altura, 2);
    telas.lisa ??= this.criarTela(largura, altura, 2);

    const reduzir = this.usar("reduzir", () => FS_REDUZIR);
    this.porFoco(reduzir, foco, camara);
    this.ligar(reduzir, { uImagem: entrada.t[0], uFundo: fundo });
    this.pintar(telas.metade.fbo, largura, altura);

    const espalhar = this.usar(`espalhar ${fino}`, () => fsEspalhar(fino ? 3 : 2));
    const raio = raioDe(foco);
    gl.uniform2f(espalhar.u("uRaio"), (raio * entrada.altura) / entrada.largura, raio);
    gl.uniform1f(espalhar.u("uMargem"), 1.5 / Math.max(1.5, raio * altura));
    this.ligar(espalhar, { uMetade: telas.metade.t[0] });
    this.pintar(telas.espalhada.fbo, largura, altura);

    const alisar = this.usar("alisar", () => FS_ALISAR);
    const [doFundo, daFrente] = telas.espalhada.t;
    this.ligar(alisar, { uFundoDesfocado: doFundo, uFrenteDesfocada: daFrente });
    this.pintar(telas.lisa.fbo, largura, altura);
  }
}

/**
 * O raio do maior círculo, em partes da altura da imagem.
 * @param {Foco} foco
 */
const raioDe = ({ desfoque }) => Math.min(2, desfoque) * RAIO_MAXIMO;
