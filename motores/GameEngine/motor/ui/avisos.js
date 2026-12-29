// Mensagens que não param o jogo: aviso curto, anúncio grande e cortina de transição.
import { deHtml, el } from "./dom.js";
import { icone } from "./icones.js";

export class Avisos {
  constructor() {
    this.raiz = el("div", "ui-avisos ui-raiz");
    this.cortina = el("div", "ui-cortina");
    this._anuncio = null;
  }
  desligar() {
    this._anuncio?.remove();
    this.raiz.remove();
    this.cortina.remove();
  }

  aviso(texto, { icone: nome, segundos = 2 } = {}) {
    const a = el("div", "ui-aviso", nome && deHtml(icone(nome)), el("span", "", texto));
    this.raiz.append(a);
    while (this.raiz.children.length > 3) this.raiz.firstChild.remove();
    setTimeout(() => a.classList.add("some"), segundos * 1000);
    setTimeout(() => a.remove(), segundos * 1000 + 400);
  }

  anuncio(titulo, subtitulo = "", { segundos = 2 } = {}) {
    this._anuncio?.remove();
    const a = el(
      "div",
      "ui-anuncio ui-raiz",
      el("h2", "", titulo),
      subtitulo && el("p", "", subtitulo),
    );
    this._anuncio = a;
    document.body.append(a);
    setTimeout(() => a.classList.add("some"), segundos * 1000);
    setTimeout(() => a.remove(), segundos * 1000 + 450);
  }

  async transicao(fn) {
    const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
    this.cortina.classList.add("fechada");
    await esperar(230);
    try {
      return await fn?.();
    } finally {
      this.cortina.classList.remove("fechada");
    }
  }
}
