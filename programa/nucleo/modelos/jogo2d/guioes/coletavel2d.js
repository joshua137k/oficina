// coletavel2d.js: roda suavemente e desaparece quando o jogador lhe toca.
import { Guiao } from "../motor/cena/index.js";

export default class Coletavel2d extends Guiao {
  static propriedades = {
    velocidadeGiro: { tipo: "numero", valor: 90, min: 0, max: 360, rotulo: "Rotação (°/s)" },
  };

  /** @type {boolean} */
  apanhado = false;

  /** Liga o toque: quando o jogador encosta, toca um som e o objeto desaparece. */
  pronto() {
    this.no.sinal("entrou").ligar((quem) => {
      if (this.apanhado || quem?.nome !== "Jogador") return;
      this.apanhado = true;
      this.jogo.som.tom(720, 0.14, { tipo: "triangle", ate: 1280 });
      this.no.libertar();
    });
  }

  /**
   * Roda o objeto devagar.
   *
   * @param {number} dt
   */
  atualizar(dt) {
    this.no.rot = (this.no.rot + this.velocidadeGiro * dt) % 360;
  }
}
