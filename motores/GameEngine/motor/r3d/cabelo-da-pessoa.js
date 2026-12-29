// O cabelo em fios de uma pessoa: segue os ossos do modelo, simula-se, e troca de lugar com as tiras do .glb.
import { compor, identidade, multiplicar } from "../core/mat.js";
import { FisicaDoCabelo } from "./cabelo-fisica.js";
import { nivelDoCabelo } from "./cabelo-distancia.js";
import { FiosDaPessoa } from "./cabelo-placa.js";
import { VolumeDoCabelo } from "./cabelo-volume.js";
import { MAX_CAPSULAS } from "./cabelo-fios-glsl.js";
import { serve } from "./fios-ficheiro.js";

/**
 * O que se afina no desenho. O que fica por dizer vem do penteado.
 * @typedef {object} PropriedadesDoCabelo
 * @property {number[] | null} cor A da raiz, linear, de 0 a 1.
 * @property {number[] | null} corDaPonta
 * @property {number} brilho A força do reflexo: 1 é o normal.
 * @property {number} grossura Vezes a do penteado.
 * @property {number} quantidade De 0 a 1.
 * @property {boolean} video Tudo no máximo, à distância que for.
 * @property {boolean} parado O penteado como veio, sem física.
 */

/** @typedef {import("./cabelo-fisica.js").PropriedadesDaFisica} PropriedadesDaFisica */
/** @typedef {Partial<PropriedadesDoCabelo & PropriedadesDaFisica>} OpcoesDoCabelo */

/** Metade da altura de uma cabeça, em metros. */
const MEIA_CABECA = 0.12;

const raiz = identidade();
const doOsso = identidade();

/** @type {(keyof PropriedadesDaFisica)[]} */
const DA_FISICA = ["rigidez", "peso", "vento", "molhado", "amortecimento", "atrito", "queima"];

/**
 * A inversa de uma matriz de rodar, escalar por igual e mudar de sítio, aplicada a um ponto ou a uma direção.
 * @param {Float32Array} m
 * @param {ArrayLike<number>} de
 * @param {number} w 1: ponto; 0: direção.
 * @returns {number[]}
 */
function presoA(m, de, w) {
  const x = de[0] - m[12] * w;
  const y = de[1] - m[13] * w;
  const z = de[2] - m[14] * w;
  const escala = m[0] * m[0] + m[1] * m[1] + m[2] * m[2];
  return [0, 4, 8].map((o) => (m[o] * x + m[o + 1] * y + m[o + 2] * z) / escala);
}

/**
 * O nó de um osso do modelo.
 * @param {import("./modelo.js").Modelo} modelo
 * @param {string} nome
 * @returns {number}
 */
function ossoDe({ gltf: { nos } }, nome) {
  const no = nos.findIndex((outro) => outro.nome === nome);
  if (no >= 0) return no;
  const ha = nos.map((outro) => outro.nome).filter(Boolean);
  throw new Error(
    `o penteado prende-se ao osso «${nome}», que este modelo não tem. Há: ${ha.join(", ")}`,
  );
}
/**
 * O modelo tem os ossos de que o penteado precisa? Senão, falha antes de pôr seja o que for na placa.
 * @param {import("./modelo.js").Modelo} modelo
 * @param {import("./fios-ficheiro.js").Penteado} penteado
 */
export function conferirOssos(modelo, penteado) {
  for (const { osso } of [penteado, ...penteado.choque]) ossoDe(modelo, osso);
}

/** Um cabelo na cena. Cria-se com render.cabelos.juntar(). */
export class CabeloDaPessoa {
  /**
   * @param {import("./cabelos.js").Cabelos} cabelos
   * @param {import("./modelo.js").Modelo} modelo
   * @param {import("./cabelo-placa.js").PenteadoNaPlaca} repouso
   * @param {FisicaDoCabelo} fisica
   */
  constructor(cabelos, modelo, repouso, fisica) {
    const { penteado } = repouso;
    /** @type {import("./cabelos.js").Cabelos} */
    this.cabelos = cabelos;
    /** @type {import("./modelo.js").Modelo} */
    this.modelo = modelo;
    /** @type {import("./cabelo-placa.js").PenteadoNaPlaca} */
    this.repouso = repouso;
    /** @type {FisicaDoCabelo} */
    this.fisica = fisica;
    /** @type {PropriedadesDoCabelo} */
    this.propriedades = {
      cor: null,
      corDaPonta: null,
      brilho: 1,
      grossura: 1,
      quantidade: 1,
      video: false,
      parado: false,
    };
    /** @type {import("./cabelo-ar.js").Ar | null} */
    this.ar = null;
    /** @type {FiosDaPessoa} */
    this.fios = new FiosDaPessoa(repouso);
    /** @type {VolumeDoCabelo} */
    this.volume = new VolumeDoCabelo(cabelos.gl);
    /** @type {Float32Array} De preso à cabeça para o mundo. */
    this.cabeca = identidade();
    /** @type {number} O osso da cabeça, e o de cada cápsula. */
    this._osso = ossoDe(modelo, penteado.osso);
    /** @type {number[]} */
    this._ossos = penteado.choque.map(({ osso }) => ossoDe(modelo, osso));
    /** @type {Float32Array[]} */
    this._matrizes = penteado.choque.map(() => identidade());
    /** @type {Float32Array} As cápsulas presas à cabeça, como estão agora. */
    this.capsulas = new Float32Array(Math.min(MAX_CAPSULAS, penteado.choque.length) * 8);
    /** @type {{ obj: { visivel: boolean }, material: { nome: string } }[]} As tiras que estes fios substituem. */
    this.tiras = modelo._partes.filter(({ material }) =>
      serve(material.nome ?? "", penteado.esconder),
    );
    /** @type {boolean} */
    this._semTiras = false;
    /** @type {number[]} O meio da cabeça, em repouso. */
    this.meio = this._meioDaCabeca();
    /** @type {import("./cabelo-distancia.js").NivelDoCabelo} */
    this.nivel = { fios: 0, conta: 0, engrossa: 1, niveis: 0, meios: 0, tiras: true };
    /** @type {number} De 0 (como a física diz) a 1 (como no penteado): ao longe assenta. */
    this._assente = 0;
    /** @type {number} Muda quando a imagem dele muda. */
    this.versao = 0;
  }

  _meioDaCabeca() {
    const { choque, repouso, osso } = this.repouso.penteado;
    const dela = choque.find((capsula) => capsula.osso === osso);
    if (dela) return dela.de.map((valor, i) => (valor + dela.ate[i]) / 2);
    return [...repouso.subarray(0, 3)];
  }

  /**
   * Muda uma ou mais propriedades.
   * @param {OpcoesDoCabelo} opcoes
   */
  mudar(opcoes) {
    for (const [nome, valor] of Object.entries(opcoes)) {
      const onde = DA_FISICA.includes(nome) ? this.fisica.propriedades : this.propriedades;
      if (!(nome in onde)) throw new Error(`o cabelo não tem a propriedade «${nome}»`);
      if (valor === undefined || onde[nome] === valor) continue;
      onde[nome] = valor;
      this.fisica.acordar();
      this.versao++;
    }
    return this;
  }

  /** O modelo está à vista? Contam as partes que não são tiras nossas. */
  get visivel() {
    const { _partes: partes } = this.modelo;
    return partes.some((parte) => !this.tiras.includes(parte) && parte.obj.visivel);
  }

  /** Faz sombra se o cabelo do .glb a fazia. Sem tiras, se o resto da pessoa a faz. */
  get fazSombra() {
    const partes = this.tiras.length ? this.tiras : this.modelo._partes;
    return partes.some(({ obj }) => obj._lote?.sombra);
  }

  /**
   * Do espaço da pose de repouso para o mundo, pelo caminho de um osso.
   * @param {Float32Array} para
   * @param {number} no
   */
  _matrizDo(para, no) {
    const { gltf, _mundo: mundo } = this.modelo;
    multiplicar(doOsso, raiz, mundo, 0, no * 16, 0);
    const pele = gltf.peles.find(({ juntas }) => juntas.includes(no));
    if (pele) multiplicar(para, doOsso, pele.inversas, 0, pele.juntas.indexOf(no) * 16, 0);
    else para.set(doOsso);
  }
  _seguirOssos() {
    const { modelo } = this;
    if (modelo._sujo) modelo._atualizar();
    compor(raiz, modelo._p, modelo._q, modelo._e);
    this._matrizDo(this.cabeca, this._osso);
    this._ossos.forEach((no, i) => this._matrizDo(this._matrizes[i], no));
    this.fisica.colocar(this.cabeca, this._matrizes);
    const { choque } = this.repouso.penteado;
    for (let i = 0; i < this.capsulas.length / 8; i++) {
      const m = this._matrizes[i];
      const { de, ate, raio } = choque[i];
      const [uma, outra] = [de, ate].map((ponto) => {
        const noMundo = [0, 1, 2].map(
          (e) => m[e] * ponto[0] + m[4 + e] * ponto[1] + m[8 + e] * ponto[2] + m[12 + e],
        );
        return presoA(this.cabeca, noMundo, 1);
      });
      this.capsulas.set([...uma, raio, ...outra.map((valor, e) => valor - uma[e]), 0], i * 8);
    }
  }

  /** O meio da cabeça no mundo. */
  get onde() {
    const { cabeca: m, meio } = this;
    return [0, 1, 2].map(
      (e) => m[e] * meio[0] + m[4 + e] * meio[1] + m[8 + e] * meio[2] + m[12 + e],
    );
  }
  /** O tamanho da pessoa. */
  get escala() {
    return Math.hypot(this.cabeca[0], this.cabeca[1], this.cabeca[2]);
  }

  /**
   * Um fotograma: os ossos, a quantidade para esta distância, e a física.
   * @param {number} dt
   * @param {(onde: number[]) => number} pixelEm O que um píxel mede num sítio, na câmara que está mais perto.
   */
  avancar(dt, pixelEm) {
    this._seguirOssos();
    const { propriedades, fisica } = this;
    const { video, quantidade, grossura } = propriedades;
    const pixel = pixelEm(this.onde) / this.escala;
    const antes = this.nivel;
    this.nivel = nivelDoCabelo(
      {
        tamanho: (MEIA_CABECA * 2) / pixel,
        pixel,
        qualidade: this.cabelos.qualidade,
        quantidade,
        grossura,
        video,
      },
      this.repouso.penteado,
    );
    this._trocarTiras(this.nivel.tiras);
    if (!this.nivel.fios) return;
    if (antes.fios !== this.nivel.fios) this.versao++;
    if (propriedades.parado) {
      if (fisica.versao !== this._emRepouso) fisica.repousar();
      /** @type {number} A versão da física quando ficou em repouso. */
      this._emRepouso = fisica.versao;
      return;
    }
    fisica.meios = Math.max(1, this.nivel.meios);
    this._assentar(dt, this.nivel.meios > 0 ? -1 : 1);
    if (this._assente < 1) fisica.avancar(dt, this.ar);
    fisica.assentar(this._assente);
  }
  /**
   * @param {number} dt
   * @param {number} para 1: a caminho do repouso; -1: de volta à física.
   */
  _assentar(dt, para) {
    const antes = this._assente;
    this._assente = Math.min(1, Math.max(0, antes + para * dt * 1.5));
    // depois de muito tempo parado, a física não começa de onde a cabeça estava há uma hora
    if (antes === 1 && this._assente < 1) this.fisica.repousar();
  }
  /** @param {boolean} comTiras */
  _trocarTiras(comTiras) {
    if (!comTiras) {
      for (const { obj } of this.tiras) if (obj.visivel) obj.visivel = false;
      this._semTiras = true;
      return;
    }
    if (!this._semTiras) return;
    this._semTiras = false;
    if (this.visivel) for (const { obj } of this.tiras) obj.visivel = true;
  }

  /** O que tapam os fios de cada ponto das guias, em metros quadrados. */
  get area() {
    const { quantidade, grossura } = this.propriedades;
    return this.fisica.larguraDaGuia * quantidade * grossura;
  }

  /** Tira-o da cena: o modelo volta a ter as tiras dele. */
  remover() {
    this.cabelos.tirar(this);
  }
  libertar() {
    this._trocarTiras(true);
    this.fios.libertar();
    this.volume.libertar();
  }
}

export { presoA };
