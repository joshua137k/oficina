// Os comandos de uma personagem quando não vêm do teclado deste aparelho: chegam pela rede ou de um guião.
// O jogador lê os dele com lerComandos(personagem) e envia-os. Quem os recebe faz personagem.comandar(dados).

/** @type {number} Quantos botões se aceitam de uma vez. */
const MAIS_BOTOES = 32;
const RADIANOS = Math.PI / 180;

/**
 * O que um jogador faz agora. É JSON simples, para ir pela rede.
 * @typedef {object} DadosDeComandos
 * @property {number} [x] Para o lado: -1 (esquerda) a 1 (direita).
 * @property {number} [y] Para a frente: -1 (trás) a 1 (frente).
 * @property {number} [rumo] Para onde olha a câmara dele, em graus à volta do eixo de cima. 0 é -Z.
 * @property {string[]} [botoes] As ações com o botão em baixo: ["saltar", "correr"].
 */

/**
 * Um número entre -1 e 1. O que não é número conta como 0.
 * @param {unknown} valor
 * @returns {number}
 */
const deUmLado = (valor) => Math.max(-1, Math.min(1, Number(valor) || 0));

/** Tem as mesmas perguntas que o input: eixo, botao, premido e vibrar. */
export class Comandos {
  constructor() {
    /** @type {{ x: number, y: number }} */
    this.eixos = { x: 0, y: 0 };
    /** @type {number} */
    this.rumo = 0;
    /** @type {Set<string>} Os que estão em baixo. */
    this.ativos = new Set();
    /** @type {Set<string>} Os que desceram desde o último passo. */
    this.novos = new Set();
    /** @type {Set<string>} Os que desceram neste passo. */
    this.premidos = new Set();
  }

  /**
   * Muda os comandos. Ficam assim até à próxima mudança. O que vier mal feito conta como nada.
   * @param {DadosDeComandos} dados
   */
  mudar(dados) {
    this.eixos.x = deUmLado(dados?.x);
    this.eixos.y = deUmLado(dados?.y);
    const rumo = Number(dados?.rumo);
    if (Number.isFinite(rumo)) this.rumo = rumo % 360;
    const lista = Array.isArray(dados?.botoes) ? dados.botoes.slice(0, MAIS_BOTOES) : [];
    const ativos = new Set(lista.filter((nome) => typeof nome === "string"));
    for (const nome of ativos) {
      if (!this.ativos.has(nome)) this.novos.add(nome);
    }
    this.ativos = ativos;
  }

  /** A personagem chama-o no início de cada passo. Um toque mais curto do que um passo também conta. */
  _passo() {
    this.premidos = this.novos;
    this.novos = new Set();
  }

  /**
   * @param {"x" | "y"} qual
   * @returns {number}
   */
  eixo(qual) {
    return this.eixos[qual] ?? 0;
  }

  /**
   * true enquanto o botão está em baixo.
   * @param {string} nome
   * @returns {boolean}
   */
  botao(nome) {
    return this.ativos.has(nome);
  }

  /**
   * true só no passo em que o botão desceu.
   * @param {string} nome
   * @returns {boolean}
   */
  premido(nome) {
    return this.premidos.has(nome);
  }

  /** Quem manda está noutro aparelho: aqui não há nada para vibrar. */
  vibrar() {}

  /** @returns {number[]} Para onde é «em frente», [x, z]. */
  get frente() {
    const angulo = this.rumo * RADIANOS;
    return [-Math.sin(angulo), -Math.cos(angulo)];
  }
}

/**
 * Para onde olha uma câmara, em graus à volta do eixo de cima.
 * @param {{ pos: number[], alvo: number[] }} camara
 * @returns {number}
 */
export function rumoDaCamara({ pos, alvo }) {
  return Math.atan2(pos[0] - alvo[0], pos[2] - alvo[2]) / RADIANOS;
}

/**
 * O que o jogador deste aparelho está a fazer agora, pronto a enviar.
 * @param {object} personagem A Personagem que ele controla.
 * @returns {DadosDeComandos}
 */
export function lerComandos(personagem) {
  const { comandos, arvore, jogo } = personagem;
  const camara = arvore.dividido?.olhoDoJogador(personagem.jogador) ?? jogo.render.camara;
  return {
    x: comandos.eixo("x"),
    y: comandos.eixo("y"),
    rumo: Math.round(rumoDaCamara(camara) * 10) / 10,
    botoes: comandos.acoes.filter((nome) => comandos.botao(nome)),
  };
}
