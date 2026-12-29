// O ecrã partido entre jogadores. Cada parte é desenhada num quadro do tamanho dela e copiada para o seu sítio:
// a água, o fumo, o halo e os outros efeitos trabalham como se fosse um ecrã só.
//   render.vistas = [{ camara: camaraDoPrimeiro }, { camara: camaraDoSegundo }];   // null volta ao ecrã inteiro
// Uma vista com «lugar» não entra na divisão: fica por cima das outras (um mapa num canto).
//   render.vistas = [{ camara }, { camara: deCima, lugar: { x: 0.7, y: 0.02, largura: 0.28, altura: 0.3 } }];
import { programa, textura, VS_ECRA } from "../gl/gl.js";
import { identidade } from "../core/mat.js";
import { ImagensDoTamanho } from "./imagens-do-tamanho.js";

/** A risca preta entre as partes, em píxeis da imagem. */
const RISCA = 2;
export const ARRUMACOES = ["auto", "lado a lado", "um por cima do outro"];

const FS_MOSTRAR = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 saida;
uniform sampler2D uCena;
void main() { saida = texture(uCena, vUv); }`;

/**
 * Uma câmara e o que é só dela.
 * @typedef {{ pos: number[], alvo: number[], fov: number, perto: number, longe: number,
 *   ortografica: number | null, naoVe?: string[] }} Olho naoVe: os grupos visuais que não desenha.
 * @typedef {{ x: number, y: number, largura: number, altura: number }} Lugar x, y: o canto de cima à esquerda.
 * @typedef {{ camara: Olho, antes?: () => void, lugar?: Lugar, aCada?: number }} Vista
 *   antes: corre mesmo antes de se desenhar esta parte.
 *   lugar: por cima das outras, neste sítio. Em partes do ecrã, de 0 a 1.
 *   aCada: com «lugar», só se desenha de novo a cada tantos fotogramas.
 */

/**
 * Reparte um ecrã em partes todas do mesmo tamanho: com tamanhos iguais as imagens de trabalho servem para todas.
 * @param {number} quantas De 1 a 4.
 * @param {number} largura
 * @param {number} altura
 * @param {string} [arrumacao] Uma das ARRUMACOES. Só conta com duas partes; com três ou quatro são quatro cantos.
 * @returns {Lugar[]}
 */
export function repartir(quantas, largura, altura, arrumacao = "auto") {
  if (quantas < 2) return [{ x: 0, y: 0, largura, altura }];
  const aoLado = arrumacao === "auto" ? largura >= altura : arrumacao === "lado a lado";
  const colunas = quantas > 2 || aoLado ? 2 : 1;
  const linhas = quantas > 2 || !aoLado ? 2 : 1;
  const cada = {
    largura: Math.max(1, Math.floor((largura - RISCA * (colunas - 1)) / colunas)),
    altura: Math.max(1, Math.floor((altura - RISCA * (linhas - 1)) / linhas)),
  };
  return Array.from({ length: quantas }, (_, i) => ({
    x: (i % colunas) * (largura - cada.largura),
    y: Math.floor(i / colunas) * (altura - cada.altura),
    ...cada,
  }));
}

/**
 * Um lugar em partes do ecrã, em píxeis da imagem. Fica sempre lá dentro.
 * @param {Lugar} lugar De 0 a 1.
 * @param {number} largura
 * @param {number} altura
 * @returns {Lugar}
 */
export function emPixeis(lugar, largura, altura) {
  const entre = (valor, menor, maior) => Math.min(maior, Math.max(menor, Math.round(valor)));
  const x = entre(lugar.x * largura, 0, largura - 1);
  const y = entre(lugar.y * altura, 0, altura - 1);
  return {
    x,
    y,
    largura: entre(lugar.largura * largura, 1, largura - x),
    altura: entre(lugar.altura * altura, 1, altura - y),
  };
}

/**
 * A câmara mais perto de um ponto.
 * @param {number[][]} olhos
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @returns {number[]}
 */
export function olhoPerto(olhos, x, y, z) {
  let melhor = olhos[0];
  let menor = Infinity;
  for (const olho of olhos) {
    const longe = (olho[0] - x) ** 2 + (olho[1] - y) ** 2 + (olho[2] - z) ** 2;
    if (longe < menor) {
      menor = longe;
      melhor = olho;
    }
  }
  return melhor;
}

/** @typedef {{ fbo: WebGLFramebuffer, imagem: WebGLTexture, largura: number, altura: number }} Tela */

/**
 * O que cada parte guarda de um fotograma para o outro.
 * A sombra de longe é de cada câmara: partilhada, refazia-se sempre.
 */
class Parte {
  /** @param {Vista} vista */
  constructor(vista) {
    /** @type {Vista} */
    this.vista = vista;
    /** @type {Lugar} */
    this.lugar = { x: 0, y: 0, largura: 1, altura: 1 };
    /** @type {Float32Array} */
    this.vp = identidade();
    /** @type {Float32Array} Os seis lados do que ela vê. */
    this.planos = new Float32Array(24);
    /** @type {{ mapa: object | null, vp: Float32Array, dados?: object, ligado: boolean, velha: boolean }} */
    this.longe = { mapa: null, vp: identidade(), dados: undefined, ligado: false, velha: true };
    /** @type {Tela | null} Só de uma parte com «lugar»: a última imagem dela. */
    this.tela = null;
    /** @type {number} Fotogramas até se desenhar outra vez. */
    this.espera = 0;
  }
}

/** Trata das partes de um Desenho3D. Só existe quando alguém divide o ecrã. */
export class Vistas {
  /** @param {object} render O Desenho3D. */
  constructor(render) {
    /** @type {object} */
    this.render = render;
    /** @type {WebGL2RenderingContext} */
    this.gl = render.gl;
    /** @type {Parte[]} */
    this.partes = [];
    /** @type {Tela | null} A das partes que dividem o ecrã: são todas do mesmo tamanho. */
    this.tela = null;
    /** @type {Map<string, ImagensDoTamanho>} As imagens de trabalho de cada tamanho a mais. */
    this.imagens = new Map();
    /** @type {object | null} */
    this.mostrador = null;
    /** @type {WebGLVertexArrayObject | null} */
    this.vazio = null;
  }

  /**
   * Prepara este fotograma: os lugares, as câmaras e o que cada uma vê.
   * @param {Vista[]} vistas
   * @param {string} arrumacao
   */
  comecar(vistas, arrumacao) {
    const { render } = this;
    const { width, height } = render.canvas;
    while (this.partes.length > vistas.length) this.largarParte(this.partes.pop());
    const quantas = vistas.filter(({ lugar }) => !lugar).length;
    const lugares = repartir(quantas, width, height, arrumacao);
    this.tela = quantas ? this.telaPara(this.tela, lugares[0]) : this.largarTela(this.tela);
    vistas.forEach((vista, i) => {
      const parte = (this.partes[i] ??= new Parte(vista));
      if (parte.vista.camara !== vista.camara) parte.espera = 0;
      parte.vista = vista;
      parte.lugar = vista.lugar ? emPixeis(vista.lugar, width, height) : lugares.shift();
      parte.longe.velha ||= render._sombraLongeVelha;
      const antes = parte.tela;
      parte.tela = vista.lugar ? this.telaPara(antes, parte.lugar) : this.largarTela(antes);
      if (parte.tela !== antes) parte.espera = 0;
    });
    this.largarImagens();
    const antes = render.camara;
    for (const parte of this.partes) {
      this.apontar(parte);
      render._camara();
      parte.vp.set(render._vp);
      render._planosDe(parte.vp, parte.planos);
    }
    this.voltar(antes);
  }

  /**
   * O desenho passa a ser o desta parte.
   * @param {Parte} parte
   */
  apontar(parte) {
    this.render.camara = parte.vista.camara;
    this.render._lugar = parte.lugar;
  }

  /** @param {Olho} camara A que estava antes de dividir. */
  voltar(camara) {
    this.render.camara = camara;
    this.render._lugar = null;
  }

  /**
   * Desenha todas as partes e põe-nas no ecrã.
   * @param {(qual: number, fbo: WebGLFramebuffer) => void} desenhar Desenha uma parte inteira.
   */
  desenhar(desenhar) {
    const { gl, render } = this;
    const antes = render.camara;
    try {
      this.partes.forEach((parte, i) => {
        if (!i) this.limparEcra();
        const tela = parte.tela ?? this.tela;
        if (this.eAVez(parte)) this.desenharParte(parte, () => desenhar(i, tela.fbo));
        if (parte.tela) this.emoldurar(parte.lugar);
        this.mostrar(parte.lugar, tela);
      });
    } finally {
      this.voltar(antes);
    }
    render._sombraLongeVelha = false;
    gl.viewport(0, 0, render.canvas.width, render.canvas.height);
  }

  /**
   * Um canto pode desenhar-se só de vez em quando. As outras partes são sempre.
   * @param {Parte} parte
   */
  eAVez(parte) {
    if (!parte.tela) return true;
    if (parte.espera > 0) {
      parte.espera--;
      return false;
    }
    parte.espera = Math.max(1, parte.vista.aCada ?? 1) - 1;
    return true;
  }

  /**
   * Desenha uma parte com a câmara, a sombra de longe e as imagens de trabalho dela.
   * @param {Parte} parte
   * @param {() => void} desenhar
   */
  desenharParte(parte, desenhar) {
    this.apontar(parte);
    parte.vista.antes?.();
    // o que mudou de sítio para esta câmara (o céu) tem de chegar à placa
    for (const lote of this.render._ordem) lote._subir();
    this.trocarSombra(parte);
    const imagens = this.imagensPara(parte.lugar);
    if (imagens) imagens.usar(desenhar);
    else desenhar();
    this.trocarSombra(parte);
  }

  /**
   * As imagens de trabalho deste tamanho. null: servem as do desenho, que são do primeiro.
   * @param {Lugar} lugar
   * @returns {ImagensDoTamanho | null}
   */
  imagensPara({ largura, altura }) {
    const primeiro = this.partes[0].lugar;
    if (largura === primeiro.largura && altura === primeiro.altura) return null;
    const chave = `${largura}x${altura}`;
    const imagens = this.imagens.get(chave) ?? new ImagensDoTamanho(this.render);
    this.imagens.set(chave, imagens);
    return imagens;
  }

  /** Larga as imagens dos tamanhos que já ninguém usa. */
  largarImagens() {
    const usados = new Set(this.partes.map(({ lugar }) => `${lugar.largura}x${lugar.altura}`));
    for (const [chave, imagens] of this.imagens) {
      if (usados.has(chave)) continue;
      imagens.apagar();
      this.imagens.delete(chave);
    }
  }

  /**
   * Troca a sombra de longe do desenho pela desta parte. Chamada outra vez, destroca.
   * @param {Parte} parte
   */
  trocarSombra(parte) {
    const { render } = this;
    const { longe } = parte;
    longe.mapa ??= render._mapaSombra(1);
    [render._mapaLonge, longe.mapa] = [longe.mapa, render._mapaLonge];
    [render._vpLonge, longe.vp] = [longe.vp, render._vpLonge];
    [render._longe, longe.dados] = [longe.dados, render._longe];
    [render._longeLigado, longe.ligado] = [longe.ligado, render._longeLigado];
    [render._sombraLongeVelha, longe.velha] = [longe.velha, render._sombraLongeVelha];
  }

  /**
   * Uma tela deste tamanho: a que havia, se servir.
   * @param {Tela | null} antes
   * @param {Lugar} lugar
   * @returns {Tela}
   */
  telaPara(antes, { largura, altura }) {
    const { gl } = this;
    if (antes?.largura === largura && antes.altura === altura) return antes;
    this.largarTela(antes);
    const imagem = textura(gl, null, { largura, altura }).t;
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, imagem, 0);
    return { fbo, imagem, largura, altura };
  }

  /** O fundo das riscas, e do canto que sobra com três jogadores. */
  limparEcra() {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  /**
   * A risca preta à volta de um canto.
   * @param {Lugar} lugar
   */
  emoldurar({ x, y, largura, altura }) {
    const { gl, render } = this;
    const baixo = render.canvas.height - y - altura;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x - RISCA, baixo - RISCA, largura + RISCA * 2, altura + RISCA * 2);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.SCISSOR_TEST);
  }

  /**
   * Copia uma tela para o sítio dela no ecrã.
   * @param {Lugar} lugar
   * @param {Tela} tela
   */
  mostrar({ x, y, largura, altura }, tela) {
    const { gl, render } = this;
    this.mostrador ??= programa(gl, VS_ECRA, FS_MOSTRAR, "mostrar uma parte do ecrã");
    this.vazio ??= gl.createVertexArray();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(x, render.canvas.height - y - altura, largura, altura);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.useProgram(this.mostrador.p);
    gl.bindVertexArray(this.vazio);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tela.imagem);
    gl.uniform1i(this.mostrador.u("uCena"), 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindVertexArray(null);
  }

  /**
   * A parte que está debaixo de um ponto do ecrã. Um canto ganha a quem está por baixo. Numa risca, a mais perto.
   * @param {number} x Em píxeis CSS.
   * @param {number} y
   * @returns {number}
   */
  qualEm(x, y) {
    const { canvas } = this.render;
    const naImagemX = (x / (canvas.clientWidth || 1)) * canvas.width;
    const naImagemY = (y / (canvas.clientHeight || 1)) * canvas.height;
    const longe = ({ lugar }) =>
      Math.max(lugar.x - naImagemX, naImagemX - lugar.x - lugar.largura, 0) +
      Math.max(lugar.y - naImagemY, naImagemY - lugar.y - lugar.altura, 0);
    const todas = this.partes.map(longe);
    const deCima = todas.lastIndexOf(0);
    return deCima >= 0 ? deCima : todas.indexOf(Math.min(...todas));
  }

  /**
   * O lugar de uma parte em píxeis CSS.
   * @param {number} qual
   * @returns {Lugar}
   */
  emCss(qual) {
    const { canvas } = this.render;
    const { x, y, largura, altura } = (this.partes[qual] ?? this.partes[0]).lugar;
    const porX = canvas.clientWidth / canvas.width;
    const porY = canvas.clientHeight / canvas.height;
    return { x: x * porX, y: y * porY, largura: largura * porX, altura: altura * porY };
  }

  /** @param {Parte} parte */
  largarSombra(parte) {
    const { mapa } = parte.longe;
    if (!mapa) return;
    this.gl.deleteFramebuffer(mapa.fbo);
    this.gl.deleteTexture(mapa.t);
    parte.longe.mapa = null;
  }

  /**
   * @param {Tela | null} tela
   * @returns {null}
   */
  largarTela(tela) {
    if (!tela) return null;
    this.gl.deleteFramebuffer(tela.fbo);
    this.gl.deleteTexture(tela.imagem);
    return null;
  }

  /** @param {Parte} parte */
  largarParte(parte) {
    this.largarSombra(parte);
    parte.tela = this.largarTela(parte.tela);
  }

  /** Volta a haver um só ecrã: larga tudo o que está na placa. */
  apagar() {
    for (const parte of this.partes.splice(0)) this.largarParte(parte);
    this.largarImagens();
    this.tela = this.largarTela(this.tela);
    if (this.mostrador) this.gl.deleteProgram(this.mostrador.p);
    if (this.vazio) this.gl.deleteVertexArray(this.vazio);
    this.mostrador = this.vazio = null;
  }
}
