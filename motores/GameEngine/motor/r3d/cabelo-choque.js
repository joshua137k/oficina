// As cápsulas onde o cabelo bate: a cabeça, o pescoço, os ombros. Cada uma vai com o osso dela.
import {
  copiarPose,
  levar,
  matrizDoGiro,
  misturarPose,
  movimentoEntre,
  novaPose,
} from "./cabelo-contas.js";

/** @typedef {import("./cabelo-contas.js").Pose} Pose */

/** Até que distância da cápsula um ponto pode chegar a ela num passo, em metros. */
const MARGEM = 0.06;
/** Um ponto que em repouso já está dentro de uma cápsula fica com ela mais pequena, para não ser empurrado. */
const FOLGA = 0.97;

const giro = new Float64Array(9);
const tocado = new Float64Array(3);

/** As cápsulas de um penteado. */
export class ChoqueDoCabelo {
  /**
   * @param {import("./fios-ficheiro.js").CapsulaDoOsso[]} capsulas
   * @param {Float32Array} repouso Os pontos das guias em repouso.
   */
  constructor(capsulas, repouso) {
    /** @type {number} */
    this.quantas = Math.min(30, capsulas.length);
    /** @type {import("./fios-ficheiro.js").CapsulaDoOsso[]} */
    this.capsulas = capsulas.slice(0, this.quantas);
    const poses = () => this.capsulas.map(novaPose);
    /** @type {Pose[]} No fotograma anterior. */
    this.antes = poses();
    /** @type {Pose[]} Neste fotograma. */
    this.agora = poses();
    /** @type {Pose[]} No meio passo em que a conta vai. */
    this.aqui = poses();
    /** @type {Float64Array[]} O que cada uma andou neste meio passo (ver movimentoEntre). */
    this.andou = this.capsulas.map(() => new Float64Array(12));
    /** @type {Float64Array} No mundo, sete números cada: uma ponta, o vetor até à outra, 1 / o quadrado dele. */
    this.eixos = new Float64Array(this.quantas * 7);
    /** @type {number} */
    this.escala = 1;
    /** @type {Float64Array} Para fora da última cápsula em que um ponto tocou, com tamanho 1. */
    this.normal = new Float64Array(3);
    /** @type {Float64Array} O raio que cada ponto vê em cada cápsula. */
    this.raios = this._medirRaios(repouso);
    /** @type {Int32Array} As cápsulas a que cada ponto pode chegar neste passo, um bit cada uma. */
    this.perto = new Int32Array(repouso.length / 3);
  }

  /**
   * @param {Float32Array} repouso
   */
  _medirRaios(repouso) {
    const { quantas } = this;
    const raios = new Float64Array((repouso.length / 3) * quantas);
    this.capsulas.forEach(({ de, ate, raio }, qual) => {
      this._porEixo(qual, de, ate);
      for (let i = 0; i < repouso.length / 3; i++) {
        const [x, y, z] = repouso.subarray(i * 3, i * 3 + 3);
        const longe = this._distancia(qual, x, y, z);
        raios[i * quantas + qual] = longe < raio ? longe * FOLGA : raio;
      }
    });
    return raios;
  }

  /**
   * @param {number} qual
   * @param {ArrayLike<number>} de
   * @param {ArrayLike<number>} ate
   */
  _porEixo(qual, de, ate) {
    const o = qual * 7;
    let soma = 1e-12;
    for (let i = 0; i < 3; i++) {
      this.eixos[o + i] = de[i];
      this.eixos[o + 3 + i] = ate[i] - de[i];
      soma += (ate[i] - de[i]) ** 2;
    }
    this.eixos[o + 6] = 1 / soma;
  }

  /**
   * A distância de um ponto ao meio de uma cápsula. Deixa em «tocado» o vetor do meio dela para o ponto.
   * @param {number} qual
   * @param {number} x
   * @param {number} y
   * @param {number} z
   */
  _distancia(qual, x, y, z) {
    const { eixos } = this;
    const o = qual * 7;
    const dx = eixos[o + 3];
    const dy = eixos[o + 4];
    const dz = eixos[o + 5];
    const px = x - eixos[o];
    const py = y - eixos[o + 1];
    const pz = z - eixos[o + 2];
    let t = (px * dx + py * dy + pz * dz) * eixos[o + 6];
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const vx = px - dx * t;
    const vy = py - dy * t;
    const vz = pz - dz * t;
    tocado[0] = vx;
    tocado[1] = vy;
    tocado[2] = vz;
    return Math.sqrt(vx * vx + vy * vy + vz * vz);
  }

  /** O fotograma acabou: onde estão agora é de onde partem no próximo. */
  guardar() {
    this.agora.forEach((pose, i) => copiarPose(this.antes[i], pose));
  }

  /**
   * Põe as cápsulas num instante entre os dois fotogramas.
   * @param {number} antes O meio passo anterior, de 0 a 1.
   * @param {number} instante Este, de 0 a 1.
   */
  porNoInstante(antes, instante) {
    for (let i = 0; i < this.quantas; i++) {
      misturarPose(poseDeAntes, this.antes[i], this.agora[i], antes);
      const pose = this.aqui[i];
      misturarPose(pose, this.antes[i], this.agora[i], instante);
      movimentoEntre(poseDeAntes, pose, this.andou[i]);
      this._porPontas(i, pose);
    }
  }
  /**
   * @param {number} qual
   * @param {Pose} pose
   */
  _porPontas(qual, { p, q, e }) {
    const { de, ate } = this.capsulas[qual];
    this.escala = e;
    matrizDoGiro(q, giro);
    const roda = ([x, y, z]) =>
      [0, 3, 6].map((o, eixo) => (giro[o] * x + giro[o + 1] * y + giro[o + 2] * z) * e + p[eixo]);
    this._porEixo(qual, roda(de), roda(ate));
  }

  /**
   * Escolhe as cápsulas a que cada ponto pode chegar neste passo: nos meios passos só se veem essas.
   * @param {Float64Array} x
   */
  escolher(x) {
    const { quantas, perto, raios, escala, eixos } = this;
    perto.fill(0);
    for (let qual = 0; qual < quantas; qual++) {
      const o = qual * 7;
      // uma bola à volta da cápsula: chega para deitar fora quase tudo sem raízes quadradas
      const mx = eixos[o] + eixos[o + 3] / 2;
      const my = eixos[o + 1] + eixos[o + 4] / 2;
      const mz = eixos[o + 2] + eixos[o + 5] / 2;
      const meia = 0.5 / Math.sqrt(eixos[o + 6]);
      const bola = (meia + (this.capsulas[qual].raio + MARGEM) * escala) ** 2;
      for (let i = 0, onde = 0; i < perto.length; i++, onde += 3) {
        const dx = x[onde] - mx;
        const dy = x[onde + 1] - my;
        const dz = x[onde + 2] - mz;
        if (dx * dx + dy * dy + dz * dz > bola) continue;
        const longe = this._distancia(qual, x[onde], x[onde + 1], x[onde + 2]);
        if (longe < (raios[i * quantas + qual] + MARGEM) * escala) perto[i] |= 1 << qual;
      }
    }
  }

  /**
   * Empurra um ponto para fora das cápsulas.
   * @param {Float64Array} x
   * @param {number} ponto
   * @returns {number} A última que tocou, ou -1.
   */
  empurrar(x, ponto) {
    let quais = this.perto[ponto];
    let tocou = -1;
    const o = ponto * 3;
    for (let qual = 0; quais; qual++, quais >>= 1) {
      if (!(quais & 1)) continue;
      const raio = this.raios[ponto * this.quantas + qual] * this.escala;
      const longe = this._distancia(qual, x[o], x[o + 1], x[o + 2]);
      if (longe >= raio || longe < 1e-9) continue;
      const falta = raio / longe - 1;
      x[o] += tocado[0] * falta;
      x[o + 1] += tocado[1] * falta;
      x[o + 2] += tocado[2] * falta;
      for (let eixo = 0; eixo < 3; eixo++) this.normal[eixo] = tocado[eixo] / longe;
      tocou = qual;
    }
    return tocou;
  }

  /**
   * Onde estava, no meio passo anterior, o ponto da cápsula que se está a tocar agora: é contra ele que há atrito.
   * @param {number} qual
   * @param {Float64Array} para Entra o ponto de antes; sai onde ele estaria se fosse preso à cápsula.
   */
  arrastar(qual, para) {
    levar(this.andou[qual], para, 0);
  }

  /**
   * Quanto entram os pontos nas cápsulas agora, no pior caso, em metros.
   * @param {Float64Array} x
   */
  entrada(x) {
    let pior = 0;
    for (let i = 0; i < x.length / 3; i++) {
      for (let qual = 0; qual < this.quantas; qual++) {
        const raio = this.raios[i * this.quantas + qual] * this.escala;
        pior = Math.max(pior, raio - this._distancia(qual, x[i * 3], x[i * 3 + 1], x[i * 3 + 2]));
      }
    }
    return pior;
  }

  /**
   * Está dentro de uma cápsula?
   * @param {number} x
   * @param {number} y
   * @param {number} z
   */
  dentro(x, y, z) {
    for (let qual = 0; qual < this.quantas; qual++) {
      if (this._distancia(qual, x, y, z) < this.capsulas[qual].raio * this.escala) return true;
    }
    return false;
  }
}

const poseDeAntes = novaPose();
