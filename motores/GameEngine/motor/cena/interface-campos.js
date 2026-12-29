// Onde o jogador escolhe ou escreve um valor: deslizar, caixa de texto, interruptor e seletor.
import { NoDeInterface, VALOR, UI, novo, linhasDe } from "./interface-base.js";
import { P } from "./no3d.js";
import { regiao, t } from "../core/lingua.js";

// ---------- campos ----------
class Campo extends NoDeInterface {
  static marca = "campo";
  static folha = true;
  static props = {
    rotulo: P.texto("", { grupo: "Campo", rotulo: "Rótulo" }),
    vemDe: P.texto("", {
      grupo: "Campo",
      rotulo: "Vem de",
      dica: VALOR + " O que o jogador mudar também vai para lá.",
    }),
  };
  static sinais = ["mudou"];
  static refaz = ["rotulo", "valor"];
  get _larguraLivre() {
    return "280px";
  }
  _criar() {
    return UI ? this._campo() : novo("div");
  }
  _mudou(v) {
    if (this.editor || v === this.valor) return;
    this.valor = v;
    this._visto = v;
    this._escrever(this.vemDe, v);
    this.emitir("mudou", v);
  }
  desenhar() {
    if (this.editor || !this.vemDe || !this.el) return;
    const v = this._ler(this.vemDe);
    if (
      v === undefined ||
      v === this.valor ||
      (this.el.contains(document.activeElement) && this instanceof CampoDeTexto)
    )
      return;
    this.definir("valor", v);
  }
}

export class Deslizar extends Campo {
  static descricao = "Uma barra para arrastar, como a do volume. Emite «mudou» com o valor.";
  static marca = "deslizar";
  static props = {
    rotulo: P.texto("Volume", { grupo: "Campo", rotulo: "Rótulo" }),
    valor: P.numero(50, { grupo: "Campo" }),
    de: P.numero(0, { grupo: "Campo", rotulo: "Mínimo" }),
    ate: P.numero(100, { grupo: "Campo", rotulo: "Máximo" }),
    passo: P.numero(1, { grupo: "Campo", min: 0.001 }),
    unidade: P.texto("", { grupo: "Campo" }),
    textoMin: P.texto("", { grupo: "Campo", rotulo: "Texto no mínimo" }),
    textoMax: P.texto("", { grupo: "Campo", rotulo: "Texto no máximo" }),
    mostrarValor: P.sim(true, { grupo: "Campo", rotulo: "Mostrar valor" }),
  };
  static refaz = ["rotulo", "valor", "de", "ate", "passo", "unidade", "textoMin", "textoMax", "mostrarValor"];
  _campo() {
    return UI.pecas.deslizador(this._ui, this.rotulo, {
      min: this.de,
      max: this.ate,
      passo: this.passo,
      valor: this.valor,
      textoMin: t(this.textoMin),
      textoMax: t(this.textoMax),
      mostrarValor: this.mostrarValor,
      formato: (v) => v.toLocaleString(regiao()) + this.unidade,
      ao: (v) => this._mudou(v),
    });
  }
}

export class CampoDeTexto extends Campo {
  static descricao =
    "Uma caixa para escrever. Emite «mudou» a cada letra e «confirmou» com o Enter.";
  static props = {
    rotulo: P.texto("Nome", { grupo: "Campo", rotulo: "Rótulo" }),
    valor: P.texto("", { grupo: "Campo" }),
    exemplo: P.texto("", { grupo: "Campo", dica: "Aparece com a caixa vazia." }),
    maxLetras: P.inteiro(40, { grupo: "Campo", min: 1, max: 5000, rotulo: "Máximo de letras" }),
  };
  static sinais = ["mudou", "confirmou"];
  static refaz = ["rotulo", "valor", "exemplo", "maxLetras"];
  _campo() {
    const c = UI.pecas.campo(this.rotulo, {
      valor: this.valor,
      max: this.maxLetras,
      ao: (v) => this._mudou(v),
    });
    const i = c.querySelector("input");
    i.placeholder = t(this.exemplo);
    i.addEventListener("keydown", (e) => {
      if (e.key === "Enter") this.emitir("confirmou", i.value);
    });
    return c;
  }
}

export class Interruptor extends Campo {
  static descricao = "Ligado ou desligado. Emite «mudou» com sim ou não.";
  static marca = "interruptor";
  static props = {
    rotulo: P.texto("Opção", { grupo: "Campo", rotulo: "Rótulo" }),
    valor: P.sim(false, { grupo: "Campo", rotulo: "Ligado" }),
  };
  _campo() {
    return UI.pecas.interruptor(this._ui, this.rotulo, {
      valor: this.valor,
      ao: (v) => this._mudou(v),
    });
  }
}

export class Seletor extends Campo {
  static descricao = "Escolher uma de várias opções. Emite «mudou» com a opção.";
  static marca = "seletor";
  static props = {
    rotulo: P.texto("Dificuldade", { grupo: "Campo", rotulo: "Rótulo" }),
    opcoes: P.texto("Fácil\nNormal\nDifícil", {
      grupo: "Campo",
      linhas: 3,
      rotulo: "Opções",
      dica: "Uma por linha.",
    }),
    valor: P.texto("Normal", { grupo: "Campo" }),
  };
  get _larguraLivre() {
    return "max-content";
  }
  static refaz = ["rotulo", "valor", "opcoes"];
  _campo() {
    return UI.pecas.escolha(
      this._ui,
      this.rotulo,
      linhasDe(this.opcoes).map((o) => [o, o]),
      { valor: this.valor, ao: (v) => this._mudou(v) },
    );
  }
}
