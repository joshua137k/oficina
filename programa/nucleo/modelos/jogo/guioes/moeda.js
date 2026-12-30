// Uma moeda que roda, flutua e desaparece quando o jogador lhe toca.
import { Guiao } from "../motor/cena/index.js";

export default class Moeda extends Guiao {
  // Aparecem no Inspetor. Cada moeda da cena guarda os seus valores.
  static propriedades = {
    valor: { tipo: "inteiro", valor: 1, min: 1, rotulo: "Pontos que dá" },
    voltas: { tipo: "numero", valor: 120, min: 0, max: 720, rotulo: "Graus por segundo" },
  };
  static sinais = ["apanhada"];

  /** @type {number} Altura à volta da qual flutua, em metros. */
  alturaBase = 0;
  /** @type {number} Segundos de vida. Começa ao acaso, para as moedas não flutuarem todas a par. */
  tempo = Math.random() * 6;

  /** Corre uma vez, quando a moeda entra na cena: guarda a altura e liga o toque. */
  pronto() {
    this.alturaBase = this.no.y;
    this.ligar("entrou", (quem) => this.tocada(quem));
  }

  /** Roda a moeda e fá-la flutuar, 60 vezes por segundo. */
  atualizar(dt) {
    this.tempo += dt;
    this.no.rot[1] += this.voltas * dt;
    this.no.y = this.alturaBase + Math.sin(this.tempo * 2.5) * 0.12;
  }

  /**
   * Alguém entrou na área da moeda.
   * @param {import("../motor/cena/index.js").No3D} quem
   */
  tocada(quem) {
    if (!quem.emGrupo("jogador")) return;
    this.emitir("apanhada", this.valor);
    this.no.libertar();
  }
}
