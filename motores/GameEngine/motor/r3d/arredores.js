// Sondas de reflexo: tiram uma imagem do que está à volta de um sítio, e o que brilha perto dele reflete-a.
// Cada sonda é uma camada de uma só textura. A imagem tira-se com seis câmaras, uma para cada lado de um cubo.
import { VS_ECRA, programa } from "../gl/gl.js";
import { corLinear, multiplicar, olharPara } from "../core/mat.js";
import { UNIDADE_ARREDORES } from "./desenho-partilhado.js";
import { FS_PREPARAR, MAX_SITIOS, NIVEIS_DO_SITIO } from "./arredores-glsl.js";

/** Para onde olha cada face do cubo, e o que fica em cima, pela ordem do WebGL. */
const FACES = [
  { para: [1, 0, 0], cima: [0, -1, 0] },
  { para: [-1, 0, 0], cima: [0, -1, 0] },
  { para: [0, 1, 0], cima: [0, 0, 1] },
  { para: [0, -1, 0], cima: [0, 0, -1] },
  { para: [0, 0, 1], cima: [0, -1, 0] },
  { para: [0, 0, -1], cima: [0, -1, 0] },
];
/** Fotogramas até à segunda imagem: as texturas e os modelos que chegaram tarde já lá estão. */
const ATE_CONFIRMAR = 45;
const PERTO = 0.05;
/** A luz mais forte que conta numa sonda. */
const TETO = 30;

/**
 * @typedef {object} Sonda
 * @property {ArrayLike<number>} caixa Matriz do mundo para dentro da caixa (-1 a 1).
 * @property {number[]} centro De onde se tira a imagem, no mundo.
 * @property {number[]} meio Meio tamanho da caixa, em metros.
 * @property {number} margem Metros para fora da caixa em que o reflexo se desvanece.
 * @property {number} forca
 * @property {boolean} naCaixa O reflexo bate nas paredes da caixa. false: está tudo muito longe.
 * @property {number} longe Até onde se vê na imagem, em metros.
 * @property {number} lado Lado da imagem, em píxeis.
 * @property {number} cada Fotogramas entre imagens. 0: não se repete.
 * @property {boolean} visivel
 * @property {number} camada
 * @property {boolean} pronta Já tem imagem.
 * @property {number} espera Fotogramas até à próxima imagem. Infinity: não há próxima.
 */

/**
 * As seis imagens de um cubo passam para um quadrado por nível, cada um mais desfocado do que o anterior.
 * @param {WebGL2RenderingContext} gl
 * @param {object} pecas
 * @param {{ textura: WebGLTexture, lado: number }} pecas.cubo
 * @param {object} pecas.preparar O programa de FS_PREPARAR.
 * @param {WebGLVertexArrayObject} pecas.vao
 * @param {number} pecas.lado Do quadrado do primeiro nível, em píxeis.
 * @param {number} pecas.comoNoEcra 1: as cores do cubo estão guardadas como no ecrã.
 * @param {number} pecas.teto A luz mais forte que conta: acima disto um ponto pequeno faz manchas nos desfoques.
 * @param {(nivel: number) => void} porNivel Liga o nível à imagem onde se está a desenhar.
 */
export function desfocarCubo(gl, { cubo, preparar, vao, lado, comoNoEcra, teto }, porNivel) {
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_CUBE_MAP, cubo.textura);
  gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.CULL_FACE);
  gl.disable(gl.BLEND);
  gl.useProgram(preparar.p);
  gl.uniform1i(preparar.u("uCubo"), 0);
  gl.uniform1f(preparar.u("uTeto"), teto);
  gl.bindVertexArray(vao);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  for (let nivel = 0; nivel < NIVEIS_DO_SITIO; nivel++) {
    porNivel(nivel);
    gl.viewport(0, 0, lado >> nivel, lado >> nivel);
    const aspereza = nivel / (NIVEIS_DO_SITIO - 1);
    gl.uniform4f(preparar.u("uNivel"), lado >> nivel, aspereza, cubo.lado, comoNoEcra);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  gl.deleteFramebuffer(fbo);
  gl.bindVertexArray(null);
  gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
}

/** As sondas de reflexo de um Desenho3D. */
export class Arredores {
  /** @param {object} desenho */
  constructor(desenho) {
    /** @type {object} */
    this.desenho = desenho;
    /** @type {WebGL2RenderingContext} */
    this.gl = desenho.gl;
    /** @type {Sonda[]} */
    this.sondas = [];
    /** @type {{ textura: WebGLTexture, lado: number } | null} Uma camada por sonda. */
    this.mapa = null;
    /** @type {{ textura: WebGLTexture, fundo: WebGLRenderbuffer, fbo: WebGLFramebuffer, lado: number } | null} */
    this.cubo = null;
    /** @type {{ sonda: Sonda, face: number } | null} A imagem que se está a tirar aos bocados. */
    this.aMeio = null;
    /** @type {object | null} */
    this.preparar = null;
    /** @type {WebGLVertexArrayObject | null} */
    this.vao = null;
    /** @type {boolean} Está a desenhar numa sonda: ninguém a pode ler. */
    this.aTirar = false;
  }

  get ha() {
    return this.sondas.length > 0;
  }

  /**
   * @param {Partial<Sonda>} dados
   * @returns {Sonda | null} null: já há o máximo.
   */
  juntar(dados) {
    const ocupadas = new Set(this.sondas.map(({ camada }) => camada));
    let camada = 0;
    while (ocupadas.has(camada)) camada++;
    if (camada >= MAX_SITIOS) return null;
    const sonda = { visivel: true, pronta: false, espera: 0, ...dados, camada };
    this.sondas.push(sonda);
    return sonda;
  }
  /** @param {Sonda} sonda */
  tirar(sonda) {
    this.sondas = this.sondas.filter((outra) => outra !== sonda);
    if (this.aMeio?.sonda === sonda) this.aMeio = null;
    if (!this.ha) this.largar();
  }
  /** Tira outra vez a imagem de todas, sem pressa. */
  refazer() {
    for (const sonda of this.sondas) sonda.espera = Math.min(sonda.espera, 1);
  }
  largar() {
    const { gl, mapa, cubo } = this;
    if (mapa) gl.deleteTexture(mapa.textura);
    if (cubo) {
      gl.deleteTexture(cubo.textura);
      gl.deleteRenderbuffer(cubo.fundo);
      gl.deleteFramebuffer(cubo.fbo);
    }
    if (this.preparar) gl.deleteProgram(this.preparar.p);
    if (this.vao) gl.deleteVertexArray(this.vao);
    this.mapa = this.cubo = this.preparar = this.vao = this.aMeio = null;
  }

  // ---------- em cada fotograma ----------
  /**
   * Antes de desenhar a cena: tira a imagem que faltar.
   * A primeira de cada sonda vai de uma vez; as outras, um lado por fotograma.
   */
  passar() {
    if (!this.ha || this.desenho._modo || this.desenho.mostrar) return;
    this._texturas();
    const nova = this.sondas.find(({ pronta, visivel }) => !pronta && visivel);
    if (nova) {
      this.aMeio = null;
      for (let face = 0; face < 6; face++) this._tirarFace(nova, face);
      this._guardar(nova);
      nova.espera = ATE_CONFIRMAR;
      return;
    }
    for (const sonda of this.sondas) sonda.espera--;
    if (!this.aMeio) {
      const sonda = this.sondas.find(({ espera, visivel }) => espera <= 0 && visivel);
      if (!sonda) return;
      this.aMeio = { sonda, face: 0 };
    }
    const { sonda, face } = this.aMeio;
    this._tirarFace(sonda, face);
    this.aMeio.face++;
    if (face < 5) return;
    this._guardar(sonda);
    sonda.espera = sonda.cada || Infinity;
    this.aMeio = null;
  }

  /** As que se podem ler, com as mais pequenas primeiro: uma sala dentro de outra ganha. */
  _porOrdem() {
    const volume = ({ meio }) => meio[0] * meio[1] * meio[2];
    return this.sondas
      .filter(({ pronta, visivel }) => pronta && visivel)
      .sort((uma, outra) => volume(uma) - volume(outra));
  }
  /**
   * Escreve as sondas no bloco comum, a seguir ao que lá está (ver BLOCO_SITIOS).
   * @param {Float32Array} dados
   * @param {number} onde
   * @returns {number} Quantas são.
   */
  enviar(dados, onde) {
    if (this.aTirar || !this.mapa) return 0;
    const sondas = this._porOrdem();
    const centros = onde + MAX_SITIOS * 16;
    const bordas = centros + MAX_SITIOS * 4;
    const mais = bordas + MAX_SITIOS * 4;
    sondas.forEach(({ caixa, centro, meio, margem, forca, camada, naCaixa }, i) => {
      dados.set(caixa, onde + i * 16);
      dados.set([...centro, forca], centros + i * 4);
      dados.set(
        meio.map((metros) => metros / Math.max(margem, 0.01)),
        bordas + i * 4,
      );
      dados.set([camada, naCaixa ? 1 : 0], mais + i * 4);
    });
    return sondas.length;
  }
  /** Põe a textura onde os materiais a leem. Enquanto se escreve nela, não pode lá estar. */
  ligar() {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + UNIDADE_ARREDORES);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.aTirar ? null : (this.mapa?.textura ?? null));
    gl.activeTexture(gl.TEXTURE0);
  }

  // ---------- tirar a imagem ----------
  _texturas() {
    const { gl } = this;
    const lado = Math.max(...this.sondas.map((sonda) => sonda.lado));
    if (this.mapa?.lado === lado) return;
    this.largar();
    for (const sonda of this.sondas) sonda.pronta = false;
    const hdr = this.desenho._hdrPossivel;
    const textura = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, textura);
    const formato = hdr ? gl.RGBA16F : gl.SRGB8_ALPHA8;
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, NIVEIS_DO_SITIO, formato, lado, lado, MAX_SITIOS);
    this._filtros(gl.TEXTURE_2D_ARRAY, gl.LINEAR_MIPMAP_NEAREST);
    this.mapa = { textura, lado };
    this.cubo = this._fazerCubo(lado / 2, hdr ? gl.RGBA16F : gl.RGBA8);
    this.preparar = programa(gl, VS_ECRA, FS_PREPARAR, "sondas de reflexo");
    this.vao = gl.createVertexArray();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
  }
  /** @param {number} alvo @param {number} pequeno */
  _filtros(alvo, pequeno) {
    const { gl } = this;
    gl.texParameteri(alvo, gl.TEXTURE_MIN_FILTER, pequeno);
    gl.texParameteri(alvo, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(alvo, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(alvo, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  /** @param {number} lado @param {number} formato */
  _fazerCubo(lado, formato) {
    const { gl } = this;
    const textura = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, textura);
    gl.texStorage2D(gl.TEXTURE_CUBE_MAP, Math.log2(lado) + 1, formato, lado, lado);
    this._filtros(gl.TEXTURE_CUBE_MAP, gl.LINEAR_MIPMAP_LINEAR);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
    const fundo = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, fundo);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, lado, lado);
    return { textura, fundo, fbo: gl.createFramebuffer(), lado };
  }

  /**
   * Desenha a cena vista da sonda, para um dos lados.
   * @param {Sonda} sonda
   * @param {number} face
   */
  _tirarFace(sonda, face) {
    const { gl, desenho, cubo } = this;
    const { camara, _lugar: lugar, _emHdr: emHdr, _vista3: vista } = desenho;
    const { para, cima } = FACES[face];
    const { centro } = sonda;
    const alvo = centro.map((metros, eixo) => metros + para[eixo] * 0.01);
    this.aTirar = true;
    try {
      desenho.camara = { ...camara, pos: centro, alvo, fov: 90, ortografica: 0, perto: PERTO };
      desenho.camara.longe = sonda.longe;
      desenho._lugar = { x: 0, y: 0, largura: cubo.lado, altura: cubo.lado };
      desenho._emHdr = desenho._hdrPossivel;
      desenho._vista3 = 0;
      desenho._camara();
      olharPara(desenho._vista, centro, alvo, cima);
      multiplicar(desenho._vp, desenho._proj, desenho._vista);
      desenho._escolherLuzes();
      desenho._sombras(desenho._uniformsFotograma());
      gl.bindFramebuffer(gl.FRAMEBUFFER, cubo.fbo);
      const lado = gl.TEXTURE_CUBE_MAP_POSITIVE_X + face;
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, lado, cubo.textura, 0);
      const { fundo } = cubo;
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, fundo);
      gl.viewport(0, 0, cubo.lado, cubo.lado);
      const cor = corLinear(desenho.fundo);
      const doFundo = desenho._emHdr ? cor : cor.map((canal) => canal ** (1 / 2.2));
      gl.clearColor(...doFundo, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      desenho._desenharLotes(desenho._planosDe(desenho._vp, desenho._planos), 2);
    } finally {
      this.aTirar = false;
      Object.assign(desenho, { camara, _lugar: lugar, _emHdr: emHdr, _vista3: vista });
    }
  }

  /** As seis imagens passam para a camada da sonda, com todos os desfoques. @param {Sonda} sonda */
  _guardar(sonda) {
    const { gl, cubo, mapa, preparar, vao } = this;
    const comoNoEcra = this.desenho._hdrPossivel ? 0 : 1;
    const pecas = { cubo, preparar, vao, lado: mapa.lado, comoNoEcra, teto: TETO };
    desfocarCubo(gl, pecas, (nivel) => {
      const onde = [mapa.textura, nivel, sonda.camada];
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, ...onde);
    });
    sonda.pronta = true;
  }
}
