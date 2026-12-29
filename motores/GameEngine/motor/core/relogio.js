// O tempo do jogo no browser: quantos passos se dão em cada fotograma. É aqui que o depurador pára, avança e abranda.
import { DT } from "./passo.js";

/** @type {number} Num fotograma. Um aparelho lento abranda em vez de encravar. */
const MAIS_PASSOS = 5;

export class Relogio {
  /** @param {() => void} aoMudar Corre quando o jogo pára e quando continua. */
  constructor(aoMudar) {
    /** @type {() => void} */
    this.aoMudar = aoMudar;
    /** @type {boolean} Parado pelo depurador. Não é a pausa do jogo: essa é jogo.pausado. */
    this.parado = false;
    /** @type {number} 1 é o tempo de sempre, 0.5 é metade. */
    this.velocidade = 1;
    /** @type {unknown} O erro que parou o jogo. */
    this.erro = null;
    /** @type {number} Quantas vezes um erro parou o jogo. */
    this.falhas = 0;
    /** @type {boolean} Há um depurador a olhar: um erro fora do ciclo também pára o jogo. */
    this.vigiado = false;
    /** @type {(() => void) | null} Põe o ciclo a andar outra vez depois de um erro. null: não se pode. */
    this.retomar = null;
    /** @type {number} Segundos que ainda não chegaram para um passo. */
    this.resto = 0;
    /** @type {number} Passos pedidos com avancar() que ainda não se deram. */
    this.pedidos = 0;
    /** @type {(() => void)[]} Quem espera pelo fim de avancar(). */
    this.esperas = [];
  }

  /** Entre o passo anterior (0) e o último (1): é onde se desenha. */
  get alfa() {
    return this.resto / DT;
  }

  parar() {
    this.parado = true;
    this.aoMudar();
  }

  continuar() {
    this.sairDoErro();
    this.parado = false;
    this.pedidos = 0;
    this.acabarEsperas();
    this.aoMudar();
  }

  /**
   * Dá estes passos e fica parado.
   * @param {number} quantos
   * @returns {Promise<void>} Acaba quando estiverem dados e desenhados, ou se um erro parar o jogo antes.
   */
  avancar(quantos) {
    this.sairDoErro();
    this.parar();
    this.pedidos += quantos;
    return new Promise((acabou) => this.esperas.push(acabou));
  }

  /**
   * Um erro que parou o jogo.
   * @param {unknown} erro
   * @param {(() => void) | null} retomar Põe o ciclo a andar outra vez. null: o jogo não pode seguir.
   */
  pararNoErro(erro, retomar) {
    this.erro = erro;
    this.falhas++;
    this.retomar = retomar;
    this.resto = 0;
    this.pedidos = 0;
    this.parar();
    this.acabarEsperas();
  }

  sairDoErro() {
    if (this.erro === null) return;
    if (!this.retomar)
      throw new Error("o jogo não chegou a abrir: corrige o erro e recomeça o jogo");
    this.erro = null;
    this.retomar();
  }

  /**
   * O que se faz neste fotograma.
   * @param {number} passou Segundos desde o último.
   * @param {boolean} jogoEmPausa
   * @returns {{ passos: number, segundos: number }} Os passos a dar, e quanto tempo de jogo passou para o desenho.
   */
  repartir(passou, jogoEmPausa) {
    if (this.parado) {
      const quantos = Math.min(this.pedidos, MAIS_PASSOS);
      this.pedidos -= quantos;
      // um passo inteiro por gastar: desenha-se onde os nós estão, e ao continuar não se dá um salto
      this.resto = DT;
      return { passos: jogoEmPausa ? 0 : quantos, segundos: quantos * DT };
    }
    const segundos = passou * this.velocidade;
    if (jogoEmPausa) return { passos: 0, segundos };
    const maximo = Math.ceil(MAIS_PASSOS * Math.max(1, this.velocidade));
    let passos = 0;
    this.resto += segundos;
    while (this.resto >= DT && passos < maximo) {
      this.resto -= DT;
      passos++;
    }
    if (this.resto >= DT) this.resto = 0;
    return { passos, segundos };
  }

  /** O fotograma está desenhado. */
  acabarFotograma() {
    if (this.esperas.length && !this.pedidos) this.acabarEsperas();
  }

  acabarEsperas() {
    for (const acabou of this.esperas.splice(0)) acabou();
  }
}
