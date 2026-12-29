// Cabelo em fios verdadeiros: render.cabelos.juntar(modelo, penteado, opcoes).
// Em cada fotograma: simulam-se as guias (cabelo-fisica.js), a placa leva os fios atrás delas (cabelo-placa.js),
// segue as luzes para dentro do cabelo (cabelo-volume.js) e desenha uma fita por fio.
// Sem nenhum cabelo na cena, nada disto corre. Na qualidade «baixa» ficam as tiras do modelo.
import { corLinear, GRAUS } from "../core/mat.js";
import { programa } from "../gl/gl.js";
import { CabeloDaPessoa, conferirOssos, presoA } from "./cabelo-da-pessoa.js";
import { FisicaDoCabelo } from "./cabelo-fisica.js";
import { FS_SOMBRA, VS_SOMBRA, vsDosFios } from "./cabelo-fios-glsl.js";
import { FS_VOLUME, fsDosFios, LUZES_NO_VOLUME } from "./cabelo-luz-glsl.js";
import { FS_SEGUIR, ligarTexturas, PenteadoNaPlaca, VS_TUDO } from "./cabelo-placa.js";
import { dentroDosPlanos, UNIDADE_MAPA, VARIANTE } from "./desenho-partilhado.js";

/** @typedef {import("./cabelo-da-pessoa.js").OpcoesDoCabelo} OpcoesDoCabelo */

/** Os cortes de cada fita no mapa de sombra. */
const NIVEIS_DA_SOMBRA = 12;
/** Nunca menos fios do que isto a fazer sombra. */
const FIOS_DA_SOMBRA = 600;

const luzes = new Float32Array(LUZES_NO_VOLUME * 4);

/** Os cabelos de um Desenho3D. */
export class Cabelos {
  /** @param {import("./desenho3d.js").Desenho3D} render */
  constructor(render) {
    /** @type {import("./desenho3d.js").Desenho3D} */
    this.render = render;
    /** @type {WebGL2RenderingContext} */
    this.gl = render.gl;
    /** @type {boolean} Sem escrever em texturas com vírgulas não há fios: ficam as tiras. */
    this.possivel = !!render.gl.getExtension("EXT_color_buffer_float");
    /** @type {Set<CabeloDaPessoa>} */
    this.lista = new Set();
    /** @type {Map<object, PenteadoNaPlaca>} Os penteados já na placa. */
    this.penteados = new Map();
    /** @type {Map<string, object>} */
    this._programas = new Map();
    /** @type {WebGLVertexArrayObject | null} Os fios não têm vértices: saem todos das texturas. */
    this._vazio = null;
    /** @type {{ ms: number, fios: number, guias: number }} O que custou o último fotograma, no processador. */
    this.gasto = { ms: 0, fios: 0, guias: 0 };
  }

  /** Há cabelo à vista? */
  get ha() {
    for (const { nivel } of this.lista) if (nivel.fios) return true;
    return false;
  }
  get qualidade() {
    return this.possivel ? this.render._nivel : "baixa";
  }
  /** Muda quando a sombra de algum cabelo muda. */
  get versao() {
    let soma = 0;
    for (const { versao, nivel, visivel } of this.lista) {
      if (nivel.fios && visivel) soma = (soma * 31 + versao + 1) % 9007199254;
    }
    return soma;
  }

  /**
   * Põe um penteado numa pessoa.
   * @param {import("./modelo.js").Modelo} modelo O que render.modelo() devolveu.
   * @param {import("./fios-ficheiro.js").Penteado} penteado O que recursos.carregar("x.fios") devolveu.
   * @param {OpcoesDoCabelo & { ar?: import("./cabelo-ar.js").Ar }} [opcoes]
   * @returns {CabeloDaPessoa} Muda-se com mudar({ molhado: 1 }) e tira-se com remover().
   */
  juntar(modelo, penteado, { ar = null, ...opcoes } = {}) {
    conferirOssos(modelo, penteado);
    const fisica = new FisicaDoCabelo(penteado);
    let repouso = this.penteados.get(penteado);
    if (!repouso) {
      this._preparar();
      repouso = new PenteadoNaPlaca(this, penteado, fisica.tamanhos);
      this._acabar();
      this.penteados.set(penteado, repouso);
    }
    const cabelo = new CabeloDaPessoa(this, modelo, repouso, fisica);
    this.gl.activeTexture(this.gl.TEXTURE0);
    repouso.usos++;
    cabelo.ar = ar;
    cabelo.mudar(opcoes);
    this.lista.add(cabelo);
    return cabelo;
  }
  /** @param {CabeloDaPessoa} cabelo */
  tirar(cabelo) {
    if (!this.lista.delete(cabelo)) return;
    cabelo.libertar();
    const { repouso } = cabelo;
    repouso.usos--;
    if (repouso.usos) return;
    repouso.libertar();
    this.penteados.delete(repouso.penteado);
  }
  /** Tira todos e devolve o que está na placa. */
  libertar() {
    for (const cabelo of [...this.lista]) this.tirar(cabelo);
    for (const { p } of this._programas.values()) this.gl.deleteProgram(p);
    this._programas.clear();
    if (this._vazio) this.gl.deleteVertexArray(this._vazio);
    this._vazio = null;
  }

  /**
   * @param {string} nome
   * @param {string} vertices
   * @param {string} pontos
   */
  programa(nome, vertices, pontos) {
    let p = this._programas.get(nome);
    if (p) return p;
    p = programa(this.gl, vertices, pontos, `cabelo em fios (${nome})`);
    this._programas.set(nome, p);
    return p;
  }

  /** As passagens que só escrevem números não querem profundidade, mistura nem cortes. */
  _preparar() {
    const { gl } = this;
    for (const nome of ["DEPTH_TEST", "BLEND", "CULL_FACE", "POLYGON_OFFSET_FILL"])
      gl.disable(gl[nome]);
    gl.bindVertexArray((this._vazio ||= gl.createVertexArray()));
  }
  _acabar() {
    const { gl } = this;
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
  }

  /**
   * O que mede um píxel num sítio, na câmara que o vê maior.
   * @param {number[]} onde
   */
  _pixelEm(onde) {
    const { render } = this;
    const camaras =
      render.vistas?.length > 1 ? render.vistas.map((vista) => vista.camara) : [render.camara];
    const altura = render.canvas.height || 1;
    const medidas = camaras.map(({ pos, fov, ortografica }) => {
      if (ortografica) return ortografica / altura;
      const longe = Math.hypot(onde[0] - pos[0], onde[1] - pos[1], onde[2] - pos[2]);
      return (2 * Math.max(longe, 0.05) * Math.tan((fov * GRAUS) / 2)) / altura;
    });
    return Math.min(...medidas);
  }

  /**
   * Um fotograma. Chama-se com os modelos já no lugar e antes das sombras.
   * @param {number} dt
   */
  avancar(dt) {
    const antes = performance.now();
    this.gasto.fios = 0;
    this.gasto.guias = 0;
    for (const cabelo of this.lista) {
      if (!cabelo.visivel) continue;
      cabelo.avancar(dt, (onde) => this._pixelEm(onde));
      const { fios } = cabelo.nivel;
      if (!fios) continue;
      this.gasto.fios += fios;
      if (cabelo.nivel.meios) this.gasto.guias += cabelo.repouso.penteado.guias;
      this._preparar();
      const p = this.programa("seguir", VS_TUDO, FS_SEGUIR);
      if (cabelo.fios.seguir(p, cabelo.fisica, fios, cabelo.capsulas)) {
        const { pontosDaGuia } = cabelo.repouso.penteado;
        cabelo.volume.encher(cabelo.fisica.lugares, pontosDaGuia, cabelo.area);
        cabelo.versao++;
      }
      this._acabar();
    }
    this.gasto.ms = performance.now() - antes;
  }

  /** Segue as luzes desta vista para dentro de cada cabelo. */
  iluminar() {
    const { render } = this;
    if (render._modo) return;
    const p = this.programa("volume", VS_TUDO, FS_VOLUME);
    for (const cabelo of this.lista) {
      if (!cabelo.nivel.fios || !cabelo.visivel) continue;
      const usadas = render._luzesUsadas.slice(0, LUZES_NO_VOLUME - 4);
      luzes.fill(0);
      const paraOSol = render.sol ? render.sol.direcao.map((valor) => -valor) : [0, 1, 0];
      luzes.set(presoA(cabelo.cabeca, paraOSol, 0), 0);
      usadas.forEach((luz, i) => luzes.set([...presoA(cabelo.cabeca, luz.pos, 1), 1], (i + 2) * 4));
      this._preparar();
      cabelo.volume.iluminar(p, luzes, 2 + usadas.length, cabelo.capsulas);
      this._acabar();
    }
  }

  /**
   * O que é igual para desenhar e para a sombra.
   * @param {object} p
   * @param {CabeloDaPessoa} cabelo
   * @param {number} conta
   * @param {number} engrossa
   * @param {number} niveis
   */
  _porFios(p, cabelo, conta, engrossa, niveis) {
    const { gl } = this;
    const { repouso, propriedades } = cabelo;
    const { grossura, pontos } = repouso.penteado;
    gl.uniform4i(p.u("uForma"), repouso.porLinha, pontos, niveis, 0);
    const vezes = propriedades.grossura * engrossa;
    gl.uniform4f(p.u("uGrossura"), grossura.raiz, grossura.ponta, vezes, conta);
    gl.uniformMatrix4fv(p.u("uCabeca"), false, cabelo.cabeca);
  }

  /** Está dentro da vista? @param {CabeloDaPessoa} cabelo @param {Float32Array} planos */
  _aVista(cabelo, planos) {
    if (!cabelo.nivel.fios || !cabelo.visivel) return false;
    const { canto, lado } = cabelo.volume;
    const { cabeca: m } = cabelo;
    const [x, y, z] = canto.map((valor) => valor + lado / 2);
    const centro = [0, 1, 2].map((e) => m[e] * x + m[4 + e] * y + m[8 + e] * z + m[12 + e]);
    return dentroDosPlanos(planos, ...centro, -lado * 0.87 * cabelo.escala);
  }

  /** As partes do programa que esta cena usa. */
  _partes() {
    const { render } = this;
    const partes = [];
    if (render._variante & VARIANTE.LEVE) partes.push("LEVE");
    if (render._sondas) partes.push("SONDAS");
    if (render._longeLigado) partes.push("LONGE");
    if (render._luzesUsadas.length) partes.push("LUZES");
    if (render.ar?.densidade > 0) partes.push("ALTURA");
    if (render.ambiente.mapa) partes.push("MAPA_AMBIENTE");
    if (render._modo) partes.push("SIMPLES");
    return partes;
  }
  /** Cada píxel tem várias amostras? Então uma fita pode ser mais fina do que ele. */
  get _variasAmostras() {
    const { render, gl } = this;
    if (!render.suave) return false;
    /** @type {number} */
    this._amostrasHdr ??=
      gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)?.[0] ?? 0;
    return render._emHdr ? this._amostrasHdr > 1 : !!gl.getContextAttributes()?.antialias;
  }

  /**
   * Desenha os que se veem no destino que está ligado.
   * @param {Float32Array} planos
   * @param {boolean} umaAmostra No espelho de água e nas sondas de reflexo.
   */
  desenhar(planos, umaAmostra) {
    const vistos = [...this.lista].filter((cabelo) => this._aVista(cabelo, planos));
    if (!vistos.length) return;
    const { gl } = this;
    const partes = this._partes();
    const p = this.programa(partes.join(" ") || "simples", vsDosFios(partes), fsDosFios(partes));
    gl.useProgram(p.p);
    gl.bindVertexArray((this._vazio ||= gl.createVertexArray()));
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.disable(gl.BLEND);
    this._porCena(p, !umaAmostra && this._variasAmostras ? 0.25 : 1);
    for (const cabelo of vistos) this._desenharUm(p, cabelo);
    gl.enable(gl.CULL_FACE);
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
  }
  /**
   * @param {object} p
   * @param {number} estreita A largura da fita mais fina, em píxeis.
   */
  _porCena(p, estreita) {
    const { gl, render } = this;
    const bloco = gl.getUniformBlockIndex(p.p, "Frame");
    if (bloco !== gl.INVALID_INDEX) gl.uniformBlockBinding(p.p, bloco, 0);
    const unidades = { uMapaSol: 1, uMapaFoco0: 2, uMapaPonto: 3, uMapaSolLonge: 14, uSondas: 15 };
    for (const [nome, unidade] of Object.entries(unidades)) gl.uniform1i(p.u(nome), unidade);
    gl.uniform1i(p.u("uMapaReflexo"), UNIDADE_MAPA);
    const { ortografica, fov } = render.camara;
    const meioPixel = (ortografica || 2 * Math.tan((fov * GRAUS) / 2)) / render.altura / 2;
    gl.uniform4f(p.u("uOlho"), meioPixel * estreita, ortografica ? 1 : 0, 0, 0);
  }
  /**
   * @param {object} p
   * @param {CabeloDaPessoa} cabelo
   */
  _desenharUm(p, cabelo) {
    const { gl, render } = this;
    const { nivel, propriedades, repouso, fisica, volume } = cabelo;
    const { cor } = repouso.penteado;
    this._porFios(p, cabelo, nivel.conta, nivel.engrossa, nivel.niveis);
    ligarTexturas(gl, p, {
      uFiosAgora: cabelo.fios.agora,
      uPesos: repouso.pesos,
      uLuzNoVolume: volume.luz,
    });
    volume.enviar(p);
    gl.uniform3fv(p.u("uEixo"), cabelo.meio);
    gl.uniform3fv(p.u("uCorDaRaiz"), propriedades.cor ?? cor.raiz);
    gl.uniform3fv(p.u("uCorDaPonta"), propriedades.corDaPonta ?? propriedades.cor ?? cor.ponta);
    const { molhado } = fisica.propriedades;
    gl.uniform4f(p.u("uAspeto"), molhado, 0.5, 0, 0);
    // molhado: o brilho junta-se numa faixa estreita e forte
    const largura = 0.34 - 0.14 * molhado;
    const forca = propriedades.brilho * (1 + 0.8 * molhado);
    gl.uniform4f(p.u("uCabelo"), largura, forca, 0.35 * propriedades.brilho, 0);
    gl.uniform1f(p.u("uSai"), volume.lado * 0.55 * cabelo.escala);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, nivel.niveis * 2, nivel.fios);
    const triangulos = (nivel.niveis * 2 - 2) * nivel.fios;
    render.estatisticas.chamadas++;
    render.estatisticas.triangulos += triangulos;
    render.estatisticas[render._passagem] += triangulos;
  }

  /**
   * Junta-os a um mapa de sombra. Bastam alguns fios, da grossura de um ponto do mapa.
   * @param {number} pontos O lado do mapa.
   * @param {Float32Array} vp A vista da luz.
   * @param {Float32Array} planos
   */
  sombra(pontos, vp, planos) {
    const vistos = [...this.lista].filter(
      (cabelo) => cabelo.fazSombra && this._aVista(cabelo, planos),
    );
    if (!vistos.length) return;
    const { gl, render } = this;
    const p = this.programa("sombra", VS_SOMBRA, FS_SOMBRA);
    gl.useProgram(p.p);
    gl.bindVertexArray((this._vazio ||= gl.createVertexArray()));
    gl.disable(gl.CULL_FACE);
    gl.uniformMatrix4fv(p.u("uLuzVP"), false, vp);
    gl.uniform1f(p.u("uPonto"), 1 / pontos);
    for (const cabelo of vistos) {
      const { conta, engrossa, fios } = cabelo.nivel;
      const { raiz, ponta } = cabelo.repouso.penteado.grossura;
      const doMapa = 2 / (Math.hypot(vp[0], vp[4], vp[8]) * pontos);
      const largura = (raiz + ponta) * cabelo.propriedades.grossura * engrossa * cabelo.escala;
      const bastam = Math.max(FIOS_DA_SOMBRA, ((fios * largura) / doMapa) * 1.3);
      const quantos = Math.min(fios, Math.ceil(bastam));
      this._porFios(
        p,
        cabelo,
        quantos === fios ? conta : quantos,
        (engrossa * fios) / quantos,
        NIVEIS_DA_SOMBRA,
      );
      ligarTexturas(gl, p, { uFiosAgora: cabelo.fios.agora });
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, NIVEIS_DA_SOMBRA * 2, quantos);
      render.estatisticas.chamadas++;
      render.estatisticas.triangulos += (NIVEIS_DA_SOMBRA * 2 - 2) * quantos;
      render.estatisticas.trianguloSombra += (NIVEIS_DA_SOMBRA * 2 - 2) * quantos;
    }
    gl.enable(gl.CULL_FACE);
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
  }
}
