// Conta as moedas da cena e escreve no ecrã.
import { Guiao } from "../motor/cena/index.js";

export default class Pontos extends Guiao {
  /** @type {number} Pontos ganhos até agora. */
  pontos = 0;
  /** @type {number} Moedas que a cena tinha no início. */
  total = 0;

  pronto() {
    this.total = this.grupo("moedas").length;
    this.escrever();
  }

  /**
   * Ligado ao sinal «apanhada» de cada moeda.
   * @param {number} valor
   */
  somar(valor) {
    this.pontos += valor;
    this.escrever();
  }

  escrever() {
    const acabou = this.total > 0 && this.pontos >= this.total;
    this.no.escrever(acabou ? "Apanhaste tudo!" : `Moedas: ${this.pontos}/${this.total}`);
  }
}
