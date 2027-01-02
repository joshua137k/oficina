// Nós de paisagem e de apoio: terreno, dispersão, som, temporizador e letras no ecrã.
import { NoCena, P } from "./no3d.js";
import { NoDeInterface } from "./interface.js";
import { t } from "../core/lingua.js";

export { Terreno } from "./terreno.js";
export { Dispersao } from "./dispersao.js";
export { MultiMalha } from "./multimalha.js";
export { Relva } from "./relva.js";
export { Som } from "./som.js";

export class Temporizador extends NoCena {
  static descricao = "Conta segundos e emite o sinal «fim».";
  static props = {
    espera: P.numero(1, { grupo: "Tempo", min: 0.01, max: 3600, unidade: "s" }),
    umaVez: P.sim(false, { grupo: "Tempo", rotulo: "Só uma vez" }),
    auto: P.sim(true, { grupo: "Tempo", rotulo: "Começar sozinho" }),
  };
  static sinais = ["fim"];
  construir() {
    this.resta = this.auto ? this.espera : 0;
  }
  comecar(s = this.espera) {
    this.resta = Math.max(1e-6, s);
    return this;
  }
  parar() {
    this.resta = 0;
    return this;
  }
  _mudarLeve(nome) {
    return nome !== "auto";
  }
  atualizar(dt) {
    if (this.resta <= 0) return;
    this.resta -= dt;
    if (this.resta > 1e-9) return;
    this.resta = this.umaVez ? 0 : this.resta + this.espera;
    this.emitir("fim");
  }
}

// ---------- letras e botões no ecrã ----------
const CANTOS = [
  "cima-esquerda",
  "cima",
  "cima-direita",
  "esquerda",
  "centro",
  "direita",
  "baixo-esquerda",
  "baixo",
  "baixo-direita",
];

export class Letreiro extends NoDeInterface {
  static descricao =
    "Texto por cima do jogo, com cor e tamanho próprios. Num ecrã com tema, usa o Texto.";
  static marca = "letreiro";
  static preparar = null; // não precisa de motor/ui
  static props = {
    texto: P.texto("Texto", { grupo: "Texto", linhas: 2 }),
    tamanho: P.numero(24, { grupo: "Texto", min: 6, max: 300, passo: 1, unidade: "px" }),
    cor: P.cor("#ffffff", { grupo: "Texto" }),
    fundo: P.sim(false, { grupo: "Texto", rotulo: "Caixa atrás" }),
    desvio: P.vetor([24, 24], {
      grupo: "Lugar",
      passo: 1,
      unidade: "px",
      rotulo: "Distância à borda",
    }),
  };
  _precisa() {
    return false;
  }
  get _larguraLivre() {
    return "";
  }
  _vestir() {
    const e = this.el;
    const i = CANTOS.indexOf(this.canto);
    e.textContent = t(this.texto);
    e.style.cssText =
      `white-space:pre-line;pointer-events:none;font:700 ${this.tamanho}px/1.25 system-ui,sans-serif;color:${this.cor};text-shadow:0 1px 3px #000a;text-align:${["left", "center", "right"][i % 3] ?? "center"};` +
      (this.fundo
        ? "background:#0b1020b8;padding:.35em .7em;border-radius:.4em;text-shadow:none;"
        : "");
    this._lugar();
  }
  /** Muda o texto (barato: não refaz nada se for igual). */
  escrever(texto) {
    texto = String(texto);
    if (texto !== this.texto) {
      this.texto = texto;
      if (this.el) this.el.textContent = t(texto);
    }
    return this;
  }
  mostrar(v = true) {
    super.mostrar(v);
    return this;
  }
}
