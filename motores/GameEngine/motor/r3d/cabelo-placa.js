// As texturas de um penteado e as de cada pessoa que o usa, e as passagens que as enchem.
import { FS_DESVIO, FS_SEGUIR, MAX_CAPSULAS, VS_TUDO } from "./cabelo-fios-glsl.js";

/** @typedef {import("./fios-ficheiro.js").Penteado} Penteado */
/** @typedef {import("./cabelo-fisica.js").FisicaDoCabelo} FisicaDoCabelo */

/** Onde se ligam as nossas texturas: são os lugares dos materiais, que os voltam a encher. */
export const UNIDADE_DOS_FIOS = 5;
const LARGURA_MAXIMA = 4096;

/**
 * Uma textura sem filtro.
 * @param {WebGL2RenderingContext} gl
 * @param {number} formato
 * @param {number} largura
 * @param {number} altura
 */
export function texturaDeNumeros(gl, formato, largura, altura) {
  const t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + UNIDADE_DOS_FIOS);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texStorage2D(gl.TEXTURE_2D, 1, formato, largura, altura);
  for (const filtro of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) {
    gl.texParameteri(gl.TEXTURE_2D, filtro, gl.NEAREST);
  }
  for (const lado of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) {
    gl.texParameteri(gl.TEXTURE_2D, lado, gl.CLAMP_TO_EDGE);
  }
  return t;
}

/**
 * @param {WebGL2RenderingContext} gl
 * @param {WebGLTexture} t
 */
export function alvoPara(gl, t) {
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
  return fbo;
}

/**
 * Liga texturas aos leitores de um programa, a partir de UNIDADE_DOS_FIOS.
 * @param {WebGL2RenderingContext} gl
 * @param {{ u: (nome: string) => WebGLUniformLocation | null }} p
 * @param {Record<string, WebGLTexture>} texturas
 */
export function ligarTexturas(gl, p, texturas) {
  Object.entries(texturas).forEach(([nome, t], i) => {
    gl.activeTexture(gl.TEXTURE0 + UNIDADE_DOS_FIOS + i);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.uniform1i(p.u(nome), UNIDADE_DOS_FIOS + i);
  });
}

/**
 * @param {WebGL2RenderingContext} gl
 * @param {{ u: (nome: string) => WebGLUniformLocation | null }} p
 * @param {Float32Array} capsulas Oito números cada uma: uma ponta e o raio, o vetor até à outra e 0.
 */
export function enviarCapsulas(gl, p, capsulas) {
  // uma lista vazia é um erro para a placa
  if (capsulas.length) gl.uniform4fv(p.u("uCapsulas"), capsulas);
  gl.uniform1i(p.u("uQuantasCapsulas"), capsulas.length / 8);
}

/**
 * As cápsulas em repouso, como o GLSL as lê.
 * @param {Penteado} penteado
 */
function capsulasDe({ choque }) {
  const quantas = Math.min(MAX_CAPSULAS, choque.length);
  const lista = new Float32Array(quantas * 8);
  choque.slice(0, quantas).forEach(({ de, ate, raio }, i) => {
    lista.set([...de, raio, ate[0] - de[0], ate[1] - de[1], ate[2] - de[2], 0], i * 8);
  });
  return lista;
}

/**
 * O comprimento de cada fio, em metros.
 * @param {Penteado} penteado
 */
function comprimentosDe({ fios, pontos, posicoes, caixa }) {
  const lado = [0, 1, 2].map((eixo) => (caixa.max[eixo] - caixa.min[eixo]) / 65535);
  const lista = new Float32Array(fios);
  for (let fio = 0; fio < fios; fio++) {
    let soma = 0;
    for (let i = 1; i < pontos; i++) {
      const o = (fio * pontos + i) * 4;
      const x = (posicoes[o] - posicoes[o - 4]) * lado[0];
      const y = (posicoes[o + 1] - posicoes[o - 3]) * lado[1];
      const z = (posicoes[o + 2] - posicoes[o - 2]) * lado[2];
      soma += Math.sqrt(x * x + y * y + z * z);
    }
    lista[fio] = soma;
  }
  return lista;
}

/** Um penteado em repouso, na placa. Várias pessoas partilham-no. */
export class PenteadoNaPlaca {
  /**
   * @param {import("./cabelos.js").Cabelos} cabelos
   * @param {Penteado} penteado
   * @param {Float64Array} tamanhos O comprimento de cada guia.
   */
  constructor(cabelos, penteado, tamanhos) {
    const { gl } = cabelos;
    const { fios, pontos } = penteado;
    /** @type {WebGL2RenderingContext} */
    this.gl = gl;
    /** @type {Penteado} */
    this.penteado = penteado;
    /** @type {number} Quantas pessoas o usam. */
    this.usos = 0;
    /** @type {number} Fios lado a lado em cada linha: assim os primeiros N ficam nas primeiras linhas. */
    this.porLinha = Math.min(fios, Math.floor(LARGURA_MAXIMA / pontos));
    /** @type {number} */
    this.linhas = Math.ceil(fios / this.porLinha);
    const comprimentos = comprimentosDe(penteado);
    /** @type {number} O comprimento do fio maior. */
    this.maior = comprimentos.reduce((maior, valor) => Math.max(maior, valor), 0);
    /** @type {WebGLTexture} */
    this.quais = this._porFio(gl.RGBA16UI, gl.RGBA_INTEGER, gl.UNSIGNED_SHORT, (lista) => {
      lista.set(penteado.quais);
      for (let i = 0; i < fios; i++) {
        lista[i * 4 + 3] = Math.round((comprimentos[i] / this.maior) * 65535);
      }
    });
    /** @type {WebGLTexture} */
    this.pesos = this._porFio(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, (lista) =>
      lista.set(penteado.pesos),
    );
    /** @type {WebGLTexture} */
    this.desvios = texturaDeNumeros(gl, gl.RGBA16F, this.porLinha * pontos, this.linhas);
    this._medirDesvios(cabelos.programa("desvios", VS_TUDO, FS_DESVIO), tamanhos);
  }

  /**
   * Uma textura com quatro números por fio.
   * @param {number} formato
   * @param {number} ordem
   * @param {number} tipo
   * @param {(lista: Uint16Array | Uint8Array) => void} encher
   */
  _porFio(formato, ordem, tipo, encher) {
    const { gl, porLinha, linhas } = this;
    const Lista = tipo === gl.UNSIGNED_BYTE ? Uint8Array : Uint16Array;
    const lista = new Lista(porLinha * linhas * 4);
    encher(lista);
    const t = texturaDeNumeros(gl, formato, porLinha, linhas);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, porLinha, linhas, ordem, tipo, lista);
    return t;
  }

  /**
   * A placa faz a conta com o mesmo código que depois leva os fios: em repouso, dão exatamente o que veio no ficheiro.
   * @param {object} p O programa.
   * @param {Float64Array} tamanhos
   */
  _medirDesvios(p, tamanhos) {
    const { gl, porLinha, linhas, penteado } = this;
    const { pontos, guias, pontosDaGuia, caixa } = penteado;
    const posicoes = texturaDeNumeros(gl, gl.RGBA16UI, porLinha * pontos, linhas);
    const todas = new Uint16Array(porLinha * linhas * pontos * 4);
    todas.set(penteado.posicoes);
    const [ordem, tipo] = [gl.RGBA_INTEGER, gl.UNSIGNED_SHORT];
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, porLinha * pontos, linhas, ordem, tipo, todas);
    const lugares = new Float32Array(guias * pontosDaGuia * 4);
    for (let i = 0; i < guias * pontosDaGuia; i++) {
      lugares.set(penteado.repouso.subarray(i * 3, i * 3 + 3), i * 4);
    }
    const texGuias = texturaDeNumeros(gl, gl.RGBA32F, pontosDaGuia, guias);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, pontosDaGuia, guias, gl.RGBA, gl.FLOAT, lugares);
    const estados = Float32Array.from({ length: guias * 4 }, (_, i) =>
      i % 4 === 3 ? tamanhos[(i - 3) / 4] : 1 - Math.min(1, i % 4),
    );
    const texTamanhos = texturaDeNumeros(gl, gl.RGBA32F, 1, guias);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, guias, gl.RGBA, gl.FLOAT, estados);
    const fbo = alvoPara(gl, this.desvios);
    gl.useProgram(p.p);
    const { quais, pesos } = this;
    ligarTexturas(gl, p, {
      uQuais: quais,
      uPesos: pesos,
      uGuias: texGuias,
      uTamanhos: texTamanhos,
      uPosicoes: posicoes,
    });
    this.porForma(p);
    gl.uniform3fv(p.u("uCanto"), caixa.min);
    gl.uniform3fv(
      p.u("uTamanho"),
      caixa.max.map((valor, i) => valor - caixa.min[i]),
    );
    enviarCapsulas(gl, p, capsulasDe(penteado));
    gl.viewport(0, 0, porLinha * pontos, linhas);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo);
    for (const t of [posicoes, texGuias, texTamanhos]) gl.deleteTexture(t);
  }

  /**
   * Como as texturas estão arrumadas.
   * @param {object} p
   */
  porForma(p) {
    const { pontos, pontosDaGuia } = this.penteado;
    this.gl.uniform4i(p.u("uForma"), this.porLinha, pontos, pontosDaGuia, 0);
    this.gl.uniform1f(p.u("uMaior"), this.maior);
  }

  libertar() {
    for (const t of [this.quais, this.pesos, this.desvios]) this.gl.deleteTexture(t);
  }
}

/** Os fios de uma pessoa: as guias dela, e cada ponto de cada fio já no lugar. */
export class FiosDaPessoa {
  /**
   * @param {PenteadoNaPlaca} repouso
   */
  constructor(repouso) {
    const { gl, porLinha, linhas, penteado } = repouso;
    const { guias, pontosDaGuia, pontos } = penteado;
    /** @type {WebGL2RenderingContext} */
    this.gl = gl;
    /** @type {PenteadoNaPlaca} */
    this.repouso = repouso;
    /** @type {WebGLTexture} */
    this.guias = texturaDeNumeros(gl, gl.RGBA32F, pontosDaGuia, guias);
    /** @type {WebGLTexture} */
    this.giros = texturaDeNumeros(gl, gl.RGBA32F, pontosDaGuia, guias);
    /** @type {WebGLTexture} */
    this.tamanhos = texturaDeNumeros(gl, gl.RGBA32F, 1, guias);
    /** @type {WebGLTexture} */
    this.agora = texturaDeNumeros(gl, gl.RGBA32F, porLinha * pontos, linhas);
    /** @type {WebGLFramebuffer} */
    this.fbo = alvoPara(gl, this.agora);
    /** @type {string} O que está nas texturas, para não as encher outra vez com o mesmo. */
    this._tem = "";
    /** @type {number} */
    this._estado = -1;
  }

  /**
   * Põe os primeiros fios no lugar.
   * @param {object} p O programa.
   * @param {FisicaDoCabelo} fisica
   * @param {number} fios
   * @param {Float32Array} capsulas Presas à cabeça, como estão agora.
   * @returns {boolean} Mudou alguma coisa?
   */
  seguir(p, fisica, fios, capsulas) {
    const { gl, repouso } = this;
    const { guias, pontosDaGuia, pontos, fisica: feitio } = repouso.penteado;
    const linhas = Math.min(repouso.linhas, Math.ceil(fios / repouso.porLinha));
    const { molhado } = fisica.propriedades;
    const quer = [fisica.versao, fisica.fogo.versao, linhas, molhado].join();
    if (quer === this._tem) return false;
    this._tem = quer;
    const encher = (t, largura, lista) => {
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, largura, guias, gl.RGBA, gl.FLOAT, lista);
    };
    gl.activeTexture(gl.TEXTURE0 + UNIDADE_DOS_FIOS);
    encher(this.guias, pontosDaGuia, fisica.lugares);
    encher(this.giros, pontosDaGuia, fisica.rotacoes);
    if (this._estado !== fisica.fogo.versao) encher(this.tamanhos, 1, fisica.fogo.estado);
    this._estado = fisica.fogo.versao;
    gl.useProgram(p.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    ligarTexturas(gl, p, {
      uQuais: repouso.quais,
      uPesos: repouso.pesos,
      uGuias: this.guias,
      uTamanhos: this.tamanhos,
      uGiros: this.giros,
      uDesvios: repouso.desvios,
    });
    repouso.porForma(p);
    gl.uniform4f(p.u("uJeito"), fisica.pedido, molhado, feitio.aberto, 0);
    enviarCapsulas(gl, p, capsulas);
    gl.viewport(0, 0, repouso.porLinha * pontos, linhas);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return true;
  }

  libertar() {
    for (const t of [this.guias, this.giros, this.tamanhos, this.agora]) this.gl.deleteTexture(t);
    this.gl.deleteFramebuffer(this.fbo);
  }
}

export { FS_SEGUIR, VS_TUDO };
