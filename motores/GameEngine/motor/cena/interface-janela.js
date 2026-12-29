// Janela: um ecrã por cima do jogo, que abre, fecha e pode pô-lo em pausa.
import { NoDeInterface, LUGARES, LUGAR, ANIMAR, LA, novo, desenho } from "./interface-base.js";
import { P } from "./no3d.js";
import { t } from "../core/lingua.js";
import { Ecra } from "./interface-caixas.js";

// ---------- janela ----------
export class Janela extends NoDeInterface {
  static descricao =
    "Uma janela por cima de tudo, com título. Num guião: no.abrir() e no.fechar(). Esc também a fecha.";
  static marca = "janela";
  static props = {
    titulo: P.texto("Janela", { grupo: "Janela", rotulo: "Título" }),
    aberta: P.sim(false, { grupo: "Janela", rotulo: "Começa aberta" }),
    fechavel: P.sim(true, { grupo: "Janela", rotulo: "O jogador pode fechá-la" }),
    pausar: P.sim(true, { grupo: "Janela", rotulo: "Pára o jogo" }),
    tecla: P.texto("", { grupo: "Janela", dica: "Abre e fecha com esta tecla: KeyI, Tab." }),
    espaco: P.numero(10, {
      grupo: "Janela",
      min: 0,
      max: 100,
      passo: 1,
      unidade: "px",
      rotulo: "Espaço entre filhos",
    }),
    canto: P.opcao("centro", LUGARES, { ...LUGAR, rotulo: "Preso a" }),
    animacao: P.opcao(
      "crescer",
      ["nada", "aparecer", "crescer", "de cima", "de baixo", "da esquerda", "da direita"],
      { ...ANIMAR, rotulo: "Animação" },
    ),
    medida: P.vetor([420, 0], {
      eixos: LA,
      ...LUGAR,
      passo: 1,
      min: 0,
      unidade: "px",
      rotulo: "Tamanho",
    }),
  };
  static sinais = ["abriu", "fechou"];
  get fluem() {
    return true;
  }
  get estaAberta() {
    return !!this._aberto;
  }
  _mudarLeve(nome) {
    return super._mudarLeve(nome);
  }
  _mostra() {
    return this.editor ? this.visivel : !!this._aberto;
  }
  _criar() {
    this._x = Object.assign(novo("button", "ui-botao pequeno redondo", desenho("fechar")), {
      type: "button",
      title: "Fechar",
    });
    this._x.setAttribute("aria-label", "Fechar");
    this._x.addEventListener("click", () => this.fechar());
    const e = novo(
      "div",
      "uc-janela ui-lay-painel uc-tapa",
      novo("div", "uc-topo", (this._titulo = novo("h2")), this._x),
      (this._corpo = novo("div", "ui-lay ui-lay-v uc-corpo")),
    );
    e.setAttribute("role", "dialog");
    return e;
  }
  dentroDe() {
    return this._corpo;
  }
  construir() {
    super.construir();
    if (this.editor) return;
    if (this.aberta) this.arvore.depois(() => this.abrir());
    // Tab e as teclas de escrever não podem ir parar ao menu nem ao jogo
    addEventListener(
      "keydown",
      (this._tecla ??= (e) => {
        if (
          !this.tecla ||
          e.code !== this.tecla ||
          e.repeat ||
          e.target.closest?.("input, textarea")
        )
          return;
        const ui = this.arvore?._interface;
        if (!this._aberto && ui?.aberta) return;
        if (this._aberto && ui._pilha.at(-1) !== this._aberto) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        this._aberto ? this.fechar() : this.abrir();
      }),
      true,
    );
  }
  desconstruir() {
    if (this._tecla) removeEventListener("keydown", this._tecla, true);
    if (this._aberto) {
      const a = this._aberto;
      this._aberto = null;
      this._ui.tirarEcra(a);
    }
    super.desconstruir();
  }
  _vestir() {
    super._vestir();
    this._titulo.textContent = t(this.titulo);
    this.el.setAttribute("aria-label", t(this.titulo));
    this._x.hidden = !this.fechavel;
    this._corpo.style.gap = this.espaco + "px";
  }
  abrir() {
    if (this._aberto || !this.el || this.editor) return this;
    // a janela sai do seu ecrã: leva com ela o tema e a escala
    const topo = this._topo();
    const capa = novo("div", "ui-raiz ui-cena uc-capa");
    if (topo) {
      capa.style.cssText = topo.el.style.cssText;
      capa.className += topo.el.classList.contains("com-tema") ? " com-tema" : "";
      capa.style.display = "";
    }
    const dentro = novo("div", "uc-dentro");
    dentro.style.zoom = topo?._dentro?.style.zoom ?? "";
    capa.append(dentro);
    dentro.append(this.el);
    this._aberto = this._ui.abrir({
      nome: this.nome,
      tipo: "livre",
      elementoLivre: capa,
      pausar: this.pausar,
      aoVoltar: this.fechavel ? () => {} : false,
      aoSair: () => this._saiu(),
    });
    this._lugar();
    this._animar(true);
    this.emitir("abriu");
    return this;
  }
  _topo() {
    let t = null;
    for (let n = this.pai; n; n = n.pai) if (n instanceof Ecra) t = n;
    return t;
  }
  fechar() {
    if (this._aberto) this._ui.tirarEcra(this._aberto);
    return this;
  }
  alternar() {
    return this._aberto ? this.fechar() : this.abrir();
  }
  _saiu() {
    if (!this._aberto) return;
    this._aberto = null;
    if (this.el && this.arvore) {
      this._encaixar();
      this._lugar();
    }
    this.emitir("fechou");
  }
  mostrar(v = true) {
    v ? this.abrir() : this.fechar();
    return Promise.resolve();
  }
}
