// O que o ar faz ao cabelo: o vento que chega a cada guia, com a da frente a abrigar a de trás, e o calor.
/** @typedef {import("./cabelo-fisica.js").FisicaDoCabelo} FisicaDoCabelo */

/**
 * O ar da cena (ver cena/ar.js).
 * @typedef {object} Ar
 * @property {boolean} ha false: não há vento nem calor em lado nenhum.
 * @property {(ponto: ArrayLike<number>, saida: Float32Array) => void} em Velocidade em m/s e temperatura em graus.
 */

/** Quantas casas tem a grelha, no lado maior. */
const CASAS = 18;
/** Uma casa nunca é mais pequena do que isto, em metros: mais pequena, ficava vazia entre duas guias. */
const CASA_MINIMA = 0.025;
/** Quantas vezes se lê o ar em cada guia. */
export const LEITURAS = 3;
/** A quantas casas se olha contra o vento, à procura de cabelo que abrigue. */
const PARA_TRAS = [1, 2, 4, 7];
/** O que uma cabeça ou um ombro tapa, em casas cheias de cabelo. */
const TAPA_O_CORPO = 1.2;
/** Mesmo todo abrigado, um fio sente isto do vento. */
const ABRIGO_MAXIMO = 0.93;

const saida = new Float32Array(4);
const ponto = [0, 0, 0];

/** O ar à volta de um penteado. */
export class ArDoCabelo {
  /** @param {FisicaDoCabelo} fisica */
  constructor(fisica) {
    /** @type {FisicaDoCabelo} */
    this.fisica = fisica;
    const { guias, pontosDaGuia } = fisica.penteado;
    /** @type {Float64Array} Quanto cabelo há em cada casa e a velocidade dele: quatro números cada uma. */
    this.casas = new Float64Array(0);
    /** @type {Float64Array} O canto da grelha e o lado de uma casa. */
    this.canto = new Float64Array(4);
    /** @type {Int32Array} Quantas casas para cada lado. */
    this.lados = new Int32Array(3);
    /** @type {Int32Array} A casa de cada ponto. */
    this.casaDe = new Int32Array(guias * pontosDaGuia);
    /** @type {Float64Array} O vento em cada leitura, já com o abrigo: três números e a força que ele faz (0 a 1). */
    this.vento = new Float64Array(guias * LEITURAS * 4);
    /** @type {Float64Array} A temperatura em cada leitura. */
    this.calor = new Float64Array(guias * LEITURAS).fill(20);
    /** @type {boolean} */
    this.ha = false;
    /** @type {number} As guias pares ou as ímpares. */
    this._vez = 0;
  }

  /** Conta o cabelo que há em cada casa, e para onde vai. */
  encher() {
    const { x, ant, meioPasso } = this.fisica;
    this._porGrelha(x);
    const { canto, lados, casaDe } = this;
    const total = lados[0] * lados[1] * lados[2] * 4;
    if (this.casas.length < total) this.casas = new Float64Array(total);
    const { casas } = this;
    casas.fill(0, 0, total);
    for (let i = 0, o = 0; i < casaDe.length; i++, o += 3) {
      const casa = this._casaEm(x[o], x[o + 1], x[o + 2]);
      casaDe[i] = casa;
      casas[casa]++;
      for (let eixo = 0; eixo < 3; eixo++) casas[casa + 1 + eixo] += x[o + eixo] - ant[o + eixo];
    }
    const lado = canto[3];
    const tapa = this.fisica.larguraDaGuia / (lado * lado);
    for (let casa = 0; casa < total; casa += 4) {
      const quantos = casas[casa];
      if (!quantos) continue;
      casas[casa] = quantos * tapa;
      for (let eixo = 1; eixo < 4; eixo++) casas[casa + eixo] /= quantos * meioPasso;
    }
  }
  /** @param {Float64Array} x */
  _porGrelha(x) {
    const { canto, lados } = this;
    const maior = [-Infinity, -Infinity, -Infinity];
    canto.fill(Infinity);
    for (let o = 0; o < x.length; o += 3) {
      for (let eixo = 0; eixo < 3; eixo++) {
        if (x[o + eixo] < canto[eixo]) canto[eixo] = x[o + eixo];
        if (x[o + eixo] > maior[eixo]) maior[eixo] = x[o + eixo];
      }
    }
    const tamanho = Math.max(maior[0] - canto[0], maior[1] - canto[1], maior[2] - canto[2]);
    canto[3] = Math.max(CASA_MINIMA * this.fisica.escala, tamanho / (CASAS - 1));
    for (let eixo = 0; eixo < 3; eixo++) {
      lados[eixo] = Math.min(CASAS, Math.floor((maior[eixo] - canto[eixo]) / canto[3]) + 1);
    }
  }
  /**
   * @param {number} x
   * @param {number} y
   * @param {number} z
   * @returns {number} Onde está nas casas, ou -1 se ficar fora.
   */
  _casaEm(x, y, z) {
    const { canto, lados } = this;
    const a = Math.floor((x - canto[0]) / canto[3]);
    const b = Math.floor((y - canto[1]) / canto[3]);
    const c = Math.floor((z - canto[2]) / canto[3]);
    if (a < 0 || b < 0 || c < 0 || a >= lados[0] || b >= lados[1] || c >= lados[2]) return -1;
    return (a + lados[0] * (b + lados[1] * c)) * 4;
  }

  /**
   * Os fios roçam nos do lado: cada ponto aproxima-se da velocidade da casa dele.
   * @param {number} quanto De 0 a 1.
   */
  rocar(quanto) {
    const { x, ant, meioPasso } = this.fisica;
    const { casas, casaDe } = this;
    for (let i = 0, o = 0; i < casaDe.length; i++, o += 3) {
      for (let eixo = 0; eixo < 3; eixo++) {
        const dela = x[o + eixo] - ant[o + eixo];
        ant[o + eixo] -= (casas[casaDe[i] + 1 + eixo] * meioPasso - dela) * quanto;
      }
    }
  }

  /**
   * Quanto do vento chega a um ponto: o cabelo e o corpo que estão do lado de onde ele vem tapam-no.
   * @param {number} x
   * @param {number} y
   * @param {number} z
   * @param {ArrayLike<number>} vento
   * @param {number} forca A velocidade dele.
   * @returns {number} De 0 (todo) a 1 (nada).
   */
  abrigo(x, y, z, vento, forca) {
    const lado = this.canto[3];
    let tapado = 0;
    for (let i = 0; i < PARA_TRAS.length; i++) {
      const anda = (-PARA_TRAS[i] * lado) / forca;
      const a = x + vento[0] * anda;
      const b = y + vento[1] * anda;
      const c = z + vento[2] * anda;
      const casa = this._casaEm(a, b, c);
      if (casa >= 0) tapado += this.casas[casa];
      if (this.fisica.choque.dentro(a, b, c)) tapado += TAPA_O_CORPO;
    }
    return ABRIGO_MAXIMO * (1 - Math.exp(-0.7 * tapado));
  }

  /**
   * Lê o ar ao longo de cada guia.
   * @param {Ar | null} ar
   * @param {number} tempo Em segundos.
   */
  ler(ar, tempo) {
    this.ha = !!ar?.ha;
    if (!this.ha) {
      this.vento.fill(0);
      return;
    }
    const { x, penteado, propriedades } = this.fisica;
    const { guias, pontosDaGuia } = penteado;
    // metade das guias em cada passo: o vento não muda tão depressa que se note
    this._vez = 1 - this._vez;
    for (let guia = this._vez; guia < guias; guia += 2) {
      for (let k = 0; k < LEITURAS; k++) {
        const o = (guia * pontosDaGuia + this.pontoDaLeitura(k)) * 3;
        ponto[0] = x[o];
        ponto[1] = x[o + 1];
        ponto[2] = x[o + 2];
        ar.em(ponto, saida);
        const qual = guia * LEITURAS + k;
        this.calor[qual] = saida[3];
        for (let eixo = 0; eixo < 3; eixo++) saida[eixo] *= propriedades.vento;
        this._porVento(qual * 4, guia, tempo);
      }
    }
  }
  /** @param {number} k @returns {number} O ponto da guia onde se faz a leitura k. */
  pontoDaLeitura(k) {
    return Math.round(((k + 1) * (this.fisica.penteado.pontosDaGuia - 1)) / LEITURAS);
  }
  /**
   * Junta ao vento os redemoinhos que a própria cabeça faz (um vento liso levava tudo como um pano) e o abrigo.
   * @param {number} onde
   * @param {number} guia
   * @param {number} tempo
   */
  _porVento(onde, guia, tempo) {
    const forca = Math.hypot(saida[0], saida[1], saida[2]);
    if (forca < 0.02) {
      this.vento.fill(0, onde, onde + 4);
      return;
    }
    const chega = 1 - this.abrigo(ponto[0], ponto[1], ponto[2], saida, forca);
    // passam com o vento: quanto mais forte, mais depressa batem
    const ritmo = 3 + forca * 1.3;
    const fase = guia * 0.7;
    const torce = (a, b, c) =>
      Math.sin(ponto[0] * a + ponto[1] * b + ponto[2] * c - tempo * ritmo * 1.7 + fase * 0.13) *
        0.6 +
      Math.sin(ponto[0] * b - ponto[1] * c + ponto[2] * a - tempo * ritmo * 2.9 + fase) * 0.4;
    const redemoinho = forca * 0.38 * chega;
    this.vento[onde] = saida[0] * chega + torce(17, 23, 11) * redemoinho;
    this.vento[onde + 1] = saida[1] * chega + torce(-13, 19, 29) * redemoinho * 0.8;
    this.vento[onde + 2] = saida[2] * chega + torce(31, -7, 19) * redemoinho;
    this.vento[onde + 3] = Math.min(1, (forca * chega) / 9);
  }
}
