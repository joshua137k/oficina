// O ar da cena: o que mexe e aquece o ar num ponto. São fórmulas, não há simulação de fluidos.
// Quem sopra ou aquece junta-se aqui (nó Vento, nó Fogo, Agitador, ou o código de um jogo).

/** Temperatura do ar sem nada que o aqueça, em graus Celsius. */
export const AMBIENTE = 20;
/** A chama não passa muito disto acima do ambiente (McCaffrey): o limite quando se somam fogos. */
const SUBIDA_MAXIMA = 900;

/** Os lugares da conta: o que as fontes somam e o que se lhes pergunta. Vai tudo num Float64Array. */
export const CONTA = Object.freeze({
  /** m/s em x, y e z. */
  X: 0,
  Y: 1,
  Z: 2,
  /** Soma de (graus acima do ambiente) elevado a 1,5: nas plumas, é a potência dos fogos que se soma. */
  CALOR: 3,
  /** Soma do cubo da velocidade a subir, pela mesma razão. */
  SUBIDA: 4,
  /** O ponto perguntado e o tempo do jogo. */
  PX: 5,
  PY: 6,
  PZ: 7,
  TEMPO: 8,
  /** Rascunho das fontes: passar números por aqui, e não entre funções, não cria lixo. */
  QUANTO: 9,
  EM_X: 10,
  EM_Y: 11,
  EM_Z: 12,
  GANHO: 13,
  POTENCIA: 14,
  DIAMETRO: 15,
  TAMANHO: 16,
});

/**
 * @typedef {object} FonteDeVento
 * @property {boolean} sopra Falso: nem se pergunta.
 * @property {(conta: Float64Array) => void} somarVento Lê o ponto e o tempo da conta e soma em X, Y e Z.
 */
/**
 * @typedef {object} FonteDeCalor
 * @property {boolean} aquece Falso: nem se pergunta.
 * @property {(conta: Float64Array) => void} somarCalor Lê o ponto e soma em CALOR e SUBIDA.
 *   Na conta já está o vento do ponto: serve para inclinar a pluma.
 */

/**
 * Põe uma fonte numa lista, uma só vez, e devolve o que a tira.
 * @param {object[]} lista
 * @param {object} fonte
 */
function juntar(lista, fonte) {
  if (!lista.includes(fonte)) lista.push(fonte);
  return () => {
    const onde = lista.indexOf(fonte);
    if (onde >= 0) lista.splice(onde, 1);
    return onde >= 0;
  };
}

/**
 * O ar de uma árvore. A ArvoreDeCenas já o traz; numa árvore feita só em código nasce aqui.
 * @param {{ jogo: { tempo: number }, ar?: Ar }} arvore
 * @returns {Ar}
 */
export function arDe(arvore) {
  return (arvore.ar ??= new Ar(arvore));
}

/** O ar no sítio de um nó, para quem o segue: cada um guarda a sua leitura e não cria lixo. */
export class ArNoNo {
  constructor() {
    /** @type {number[]} */
    this.ponto = [0, 0, 0];
    /** @type {Float32Array} */
    this.saida = new Float32Array(4);
  }
  /**
   * @param {import("./no3d.js").No3D} no
   * @param {number} acima Metros por cima do nó.
   * @returns {Float32Array} [vx, vy, vz, graus].
   */
  ler(no, acima = 0) {
    const matriz = no.matriz;
    this.ponto[0] = matriz[12];
    this.ponto[1] = matriz[13] + acima;
    this.ponto[2] = matriz[14];
    return arDe(no.arvore).em(this.ponto, this.saida);
  }
}

/**
 * O ar de uma árvore de cenas: arvore.ar.
 *   const saida = new Float32Array(4);
 *   arvore.ar.em([0, 1.6, 0], saida); // [vx, vy, vz em m/s, graus Celsius]
 */
export class Ar {
  /** @param {{ jogo: { tempo: number } }} arvore */
  constructor(arvore) {
    /** @type {{ jogo: { tempo: number } }} */
    this.arvore = arvore;
    /** @type {FonteDeVento[]} */
    this.ventos = [];
    /** @type {FonteDeCalor[]} */
    this.calores = [];
    /** @type {Float64Array} A conta do ponto que se está a ver: não se cria lixo. */
    this.conta = new Float64Array(Object.keys(CONTA).length);
  }

  /** Há vento ou calor nalgum lado? Falso: escusa de perguntar. */
  get ha() {
    return this.ventos.some((fonte) => fonte.sopra) || this.calores.some((fonte) => fonte.aquece);
  }

  /**
   * Junta quem sopra.
   * @param {FonteDeVento} fonte
   * @returns {() => void} Tira-a.
   */
  juntarVento(fonte) {
    return juntar(this.ventos, fonte);
  }

  /**
   * Junta quem aquece. Num jogo: arvore.ar.juntarCalor(new Pluma({ pos: [0, 0, 0], potencia: 200 })).
   * @param {FonteDeCalor} fonte
   * @returns {() => void} Tira-a.
   */
  juntarCalor(fonte) {
    return juntar(this.calores, fonte);
  }

  /**
   * O vento e a temperatura num ponto do mundo, no tempo do jogo.
   * @param {ArrayLike<number>} ponto [x, y, z] em metros.
   * @param {Float32Array} saida Quatro lugares, de quem chama: m/s em x, y, z e graus Celsius.
   * @returns {Float32Array} A própria saída.
   */
  em(ponto, saida) {
    const conta = this.conta;
    conta.fill(0);
    conta[CONTA.PX] = ponto[0];
    conta[CONTA.PY] = ponto[1];
    conta[CONTA.PZ] = ponto[2];
    conta[CONTA.TEMPO] = this.arvore.jogo?.tempo ?? 0;
    for (let i = 0; i < this.ventos.length; i++)
      if (this.ventos[i].sopra) this.ventos[i].somarVento(conta);
    for (let i = 0; i < this.calores.length; i++)
      if (this.calores[i].aquece) this.calores[i].somarCalor(conta);
    saida[0] = conta[CONTA.X];
    saida[1] = conta[CONTA.Y] + Math.cbrt(conta[CONTA.SUBIDA]);
    saida[2] = conta[CONTA.Z];
    saida[3] = AMBIENTE + Math.min(SUBIDA_MAXIMA, Math.cbrt(conta[CONTA.CALOR]) ** 2);
    return saida;
  }
}
