// O cabelo a arder: com muito calor a ponta de cada guia pega, fica em brasa e a madeixa encurta.
import { LEITURAS } from "./cabelo-ar.js";

/** A partir daqui, em graus, o cabelo queima. */
const PEGA = 220;
/** Segundos com o calor mesmo em cima até pegar. */
const ATE_PEGAR = 0.35;
/** Quanto encurta por segundo, em metros, com um fogo normal. */
const ENCURTA = 0.045;
/** Segundos que a brasa dura depois de o calor se ir embora. */
const BRASA = 1.4;
/** Fica sempre isto do fio. */
const SOBRA = 0.08;

const saida = new Float32Array(4);
const ponto = [0, 0, 0];

/** O que já ardeu de um penteado. */
export class FogoNoCabelo {
  /** @param {import("./cabelo-fisica.js").FisicaDoCabelo} fisica */
  constructor(fisica) {
    /** @type {import("./cabelo-fisica.js").FisicaDoCabelo} */
    this.fisica = fisica;
    const { guias } = fisica.penteado;
    /** @type {Float32Array} De cada guia: que parte resta, a brasa (0 a 1), o chamuscado (0 a 1), o comprimento. */
    this.estado = new Float32Array(guias * 4);
    for (let guia = 0; guia < guias; guia++) {
      this.estado.set([1, 0, 0, fisica.tamanhos[guia]], guia * 4);
    }
    /** @type {Float64Array} Quanto calor já levou cada guia, em partes do que é preciso para pegar. */
    this.levou = new Float64Array(guias);
    /** @type {number} Quantas guias ardem agora. */
    this.acesas = 0;
    /** @type {number[]} O meio do que arde, no mundo. */
    this.onde = [0, 0, 0];
    /** @type {boolean} Há brasas: a conta não pode dormir. */
    this.ha = false;
    /** @type {number} Muda quando o estado muda. */
    this.versao = 1;
  }

  /** O cabelo volta a estar inteiro. */
  refazer() {
    const { estado } = this;
    for (let o = 0; o < estado.length; o += 4) estado.set([1, 0, 0], o);
    this.levou.fill(0);
    this.acesas = 0;
    this.ha = false;
    this.versao++;
  }

  /**
   * A temperatura mais alta no que resta de uma guia.
   * @param {number} guia
   * @param {import("./cabelo-ar.js").Ar | null} ar
   */
  _calorEm(guia, ar) {
    const { x, penteado, ar: lido } = this.fisica;
    const { pontosDaGuia } = penteado;
    const resta = this.estado[guia * 4];
    const o = (guia * pontosDaGuia + Math.round(resta * (pontosDaGuia - 1))) * 3;
    for (let eixo = 0; eixo < 3; eixo++) ponto[eixo] = x[o + eixo];
    ar.em(ponto, saida);
    let maior = saida[3];
    for (let k = 0; k < LEITURAS; k++) {
      if ((k + 1) / LEITURAS <= resta) maior = Math.max(maior, lido.calor[guia * LEITURAS + k]);
    }
    return maior;
  }

  /**
   * @param {number} dt
   * @param {import("./cabelo-ar.js").Ar | null} ar
   */
  passo(dt, ar) {
    const { propriedades } = this.fisica;
    const quente = propriedades.queima && !!ar?.ha;
    if (!quente && !this.ha) return;
    const { estado, levou } = this;
    this.acesas = 0;
    this.ha = false;
    this.onde.fill(0);
    // molhado, o calor gasta-se primeiro a secar
    const custa = ATE_PEGAR * (1 + 12 * propriedades.molhado);
    for (let guia = 0; guia < levou.length; guia++) {
      const o = guia * 4;
      const calor = quente ? this._calorEm(guia, ar) : 20;
      const forca = Math.min(2, (calor - PEGA) / 250);
      levou[guia] = Math.max(0, Math.min(1.5, levou[guia] + (forca > 0 ? forca / custa : -1) * dt));
      if (levou[guia] >= 1 && forca > 0 && estado[o] > SOBRA) this._arder(guia, dt, forca);
      else estado[o + 1] = Math.max(0, estado[o + 1] - dt / BRASA);
      if (estado[o + 1] > 0) this.ha = true;
    }
    if (this.acesas) this.onde = this.onde.map((soma) => soma / this.acesas);
    if (this.ha || this.acesas) this.versao++;
  }
  /**
   * @param {number} guia
   * @param {number} dt
   * @param {number} forca
   */
  _arder(guia, dt, forca) {
    const { estado } = this;
    const o = guia * 4;
    // nem todas ardem ao mesmo ritmo: o corte fica irregular
    const ritmo = 0.6 + 0.8 * ((guia * 0.618034) % 1);
    estado[o] = Math.max(SOBRA, estado[o] - (ENCURTA * (0.5 + forca) * ritmo * dt) / estado[o + 3]);
    estado[o + 1] = Math.min(1, estado[o + 1] + dt * 4);
    estado[o + 2] = Math.min(1, estado[o + 2] + dt * 3);
    this.acesas++;
    for (let eixo = 0; eixo < 3; eixo++) this.onde[eixo] += ponto[eixo];
  }
}
