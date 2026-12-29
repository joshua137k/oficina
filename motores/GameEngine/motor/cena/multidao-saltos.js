// Os bonecos de uma Multidao que vão no ar: saltam buracos, caem de beiras e usam as ligações da cena.
// Enquanto voam, saem das contas da multidão (gpu/enxame.js): o arco faz-se aqui, igual com e sem WebGPU.
import { contaDoSalto } from "./travessias.js";

/** Para saltar tomam balanço: a velocidade no ar, em relação à de andar do mais rápido. */
const BALANCO = 1.5;
/** Quanto se espera na fila, logo atrás de um salto, até saltar dali mesmo. Em segundos. */
const PACIENCIA = 0.4;

/**
 * @typedef {object} Voo
 * @property {number[]} de Onde começou.
 * @property {number[]} ate Onde vai cair.
 * @property {number} tempo Que demora, em segundos.
 * @property {number} passou
 * @property {number} forca A velocidade para cima no princípio. 0: vai a direito, pelo chão.
 * @property {number} rapidez Na horizontal, em m/s.
 * @property {number} virado Para onde olha, em radianos.
 * @property {number[]} onde Onde vai agora.
 */

/** @typedef {import("../extras/navegacao-saltos.js").Passagem} Passagem */

/**
 * O que uma multidão consegue fazer.
 * @typedef {object} Medidas
 * @property {number} salto A maior força, em m/s. 0: não saltam.
 * @property {number} velocidade A do mais rápido, em m/s.
 * @property {number} gravidade Em m/s².
 */

/** Os saltos de uma multidão. */
export class SaltosDaMultidao {
  /**
   * @param {number} quantos Os bonecos que cabem na multidão.
   * @param {Medidas} medidas
   */
  constructor(quantos, medidas) {
    /** @type {Medidas} */
    this.medidas = medidas;
    /** @type {Uint8Array} Por boneco: 1 se vai no ar. */
    this.noAr = new Uint8Array(quantos);
    /** @type {Float32Array} Por boneco: há quanto tempo está na fila, em segundos. */
    this.naFila = new Float32Array(quantos);
    /** @type {Map<number, Voo>} */
    this.voos = new Map();
  }

  /**
   * A força e o tempo de uma passagem, ou null se não a conseguem usar. Não sobem escadas.
   * @param {Passagem} passagem
   * @returns {{ forca: number, tempo: number } | null}
   */
  conta({ tipo, a: partida, b: chegada, teto }) {
    const { salto, velocidade, gravidade } = this.medidas;
    const distancia = Math.hypot(chegada[0] - partida[0], chegada[2] - partida[2]);
    if (tipo === "andar") return { forca: 0, tempo: Math.max(0.1, distancia / velocidade) };
    if (tipo !== "salto") return null;
    const sobe = chegada[1] - partida[1];
    const medidas = { velocidade: velocidade * BALANCO, gravidade, salto, teto };
    return contaDoSalto({ distancia, sobe, ...medidas });
  }

  /**
   * A passagem que este boneco pode usar agora, se houver. Quem espera na fila, logo atrás, acaba
   * por saltar dali: senão empurravam-se à volta de um ponto a que ninguém chegava.
   * @param {number} boneco
   * @param {object} mapa O que Multidao dá ao Enxame: o de Navegacao.fluxo(), com min e celula.
   * @param {Float32Array} pos O sítio de cada um: x, y, z, raio.
   * @param {number} dt
   * @returns {Passagem | null}
   */
  passagemPara(boneco, mapa, pos, dt) {
    const { min, celula, nx, nz, andares, dados, degrau, marcas } = mapa;
    const i = Math.floor((pos[boneco * 4] - min[0]) / celula);
    const k = Math.floor((pos[boneco * 4 + 2] - min[1]) / celula);
    if (i < 0 || k < 0 || i >= nx || k >= nz) return null;
    for (let casa = (i * nz + k) * andares, voltas = andares; voltas > 0; casa++, voltas--) {
      if (!marcas[casa]) continue;
      if (Math.abs(dados[casa * 4 + 2] - pos[boneco * 4 + 1]) >= degrau) continue;
      if (marcas[casa] === 1) return mapa.saltos.get(casa);
      this.naFila[boneco] += dt;
      return this.naFila[boneco] > PACIENCIA ? mapa.filas.get(casa) : null;
    }
    this.naFila[boneco] = 0;
    return null;
  }

  /**
   * @param {number} boneco
   * @param {Passagem} passagem
   * @param {number[]} de Onde ele está.
   * @returns {boolean} false se não consegue.
   */
  comecar(boneco, passagem, de) {
    const conta = this.conta(passagem);
    if (!conta) return false;
    const ate = passagem.b;
    const [longeX, longeZ] = [ate[0] - de[0], ate[2] - de[2]];
    const virado = Math.atan2(longeX, longeZ);
    const rapidez = Math.hypot(longeX, longeZ) / conta.tempo;
    const voo = { ...conta, de: [...de], ate, passou: 0, rapidez, virado, onde: [...de] };
    this.voos.set(boneco, voo);
    this.noAr[boneco] = 1;
    return true;
  }

  /**
   * @param {number} boneco Um que vai no ar.
   * @param {number} dt
   * @returns {Voo | null} O voo que acabou agora, ou null se ainda vai no ar.
   */
  passo(boneco, dt) {
    const voo = this.voos.get(boneco);
    const { de, ate, tempo, forca, onde } = voo;
    voo.passou = Math.min(tempo, voo.passou + dt);
    const parte = voo.passou / tempo;
    // o que falta para o arco acabar mesmo na altura da chegada reparte-se pelo caminho
    const arco = (agora) => (forca ? forca * agora - (this.medidas.gravidade / 2) * agora ** 2 : 0);
    const acerto = ate[1] - de[1] - arco(tempo);
    onde[0] = de[0] + (ate[0] - de[0]) * parte;
    onde[1] = de[1] + arco(voo.passou) + acerto * parte;
    onde[2] = de[2] + (ate[2] - de[2]) * parte;
    if (parte < 1) return null;
    this.largar(boneco);
    return voo;
  }

  /** @param {number} boneco Deixa de voar, esteja onde estiver. */
  largar(boneco) {
    this.voos.delete(boneco);
    this.noAr[boneco] = 0;
    this.naFila[boneco] = 0;
  }
}
