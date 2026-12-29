// A árvore de nós do jogo a correr, no painel do depurador. Abre-se ramo a ramo: um jogo pode ter milhares de nós.
import { ICONE_DE_TIPO, el, icone } from "./base.js";

/** @typedef {import("../../motores/GameEngine/motor/cena/depurador.js").Resumo} Resumo */

/** @type {number} Quanto entra cada nível, em píxeis. */
const RECUO = 14;

export class ArvoreDoJogo {
  /** @param {(id: number) => void} aoEscolher */
  constructor(aoEscolher) {
    /** @type {(id: number) => void} */
    this.aoEscolher = aoEscolher;
    /** @type {Map<number, Resumo>} */
    this.nos = new Map();
    /** @type {Map<number, Resumo[]>} Os filhos de cada nó. 0: os do cimo. */
    this.filhos = new Map();
    /** @type {Set<number>} */
    this.abertos = new Set();
    /** @type {number} 0: nenhum. */
    this.escolhido = 0;
    /** @type {HTMLElement} */
    this.el = el("div.arvore.rolar", {
      role: "tree",
      "aria-label": "Nós do jogo a correr",
      onkeydown: (tecla) => this.andar(tecla),
    });
  }

  /** @param {Resumo[]} nos Os pais antes dos filhos. */
  por(nos) {
    const primeiraVez = !this.nos.size;
    this.nos = new Map(nos.map((no) => [no.id, no]));
    this.filhos = new Map();
    for (const no of nos) {
      if (!this.filhos.has(no.pai)) this.filhos.set(no.pai, []);
      this.filhos.get(no.pai).push(no);
    }
    if (primeiraVez) for (const no of this.filhos.get(0) ?? []) this.abertos.add(no.id);
    if (this.escolhido) this.abrirAte(this.escolhido);
    this.desenhar();
    if (primeiraVez) this.linhaDe(this.escolhido)?.scrollIntoView({ block: "nearest" });
  }

  limpar() {
    this.escolhido = 0;
    this.abertos.clear();
    this.por([]);
  }

  /** @param {number} id */
  abrirAte(id) {
    for (let pai = this.nos.get(id)?.pai; pai; pai = this.nos.get(pai)?.pai) this.abertos.add(pai);
  }

  /** @param {number} id */
  escolher(id) {
    this.escolhido = id;
    this.abrirAte(id);
    this.desenhar();
    this.linhaDe(id)?.scrollIntoView({ block: "nearest" });
  }

  /**
   * @param {number} id
   * @param {boolean} abrir
   */
  dobrar(id, abrir) {
    if (abrir) this.abertos.add(id);
    else this.abertos.delete(id);
    this.desenhar();
  }

  /** @param {number} id */
  linhaDe(id) {
    return this.el.querySelector(`[data-id="${id}"]`);
  }

  desenhar() {
    const comFoco = Number(document.activeElement?.closest?.("[data-id]")?.dataset.id);
    const tinhaFoco = this.el.contains(document.activeElement);
    const alto = this.el.scrollTop;
    const linhas = [];
    const ver = (no, nivel) => {
      linhas.push(this.criarLinha(no, nivel));
      if (!this.abertos.has(no.id)) return;
      for (const filho of this.filhos.get(no.id) ?? []) ver(filho, nivel + 1);
    };
    for (const no of this.filhos.get(0) ?? []) ver(no, 0);
    this.el.replaceChildren(...linhas);
    this.el.scrollTop = alto;
    if (tinhaFoco) this.linhaDe(comFoco)?.focus({ preventScroll: true });
  }

  /**
   * @param {Resumo} no
   * @param {number} nivel
   */
  criarLinha(no, nivel) {
    const temFilhos = this.filhos.has(no.id);
    const aberto = this.abertos.has(no.id);
    const dobra = (clique) => {
      clique.stopPropagation();
      this.dobrar(no.id, !aberto);
    };
    const seta = el(
      "span.seta",
      { class: aberto ? "aberta" : "", onclick: temFilhos ? dobra : null },
      temFilhos && icone("seta"),
    );
    const linha = el(
      "div.item",
      {
        class: no.id === this.escolhido ? "sel" : "",
        role: "treeitem",
        tabindex: 0,
        title: `${no.nome} (${no.tipo})`,
        "aria-level": nivel + 1,
        "aria-selected": String(no.id === this.escolhido),
        "aria-expanded": temFilhos ? String(aberto) : null,
        style: { "padding-left": `${nivel * RECUO}px` },
        onclick: () => this.aoEscolher(no.id),
      },
      seta,
      icone(ICONE_DE_TIPO[no.tipo] ?? "no3d"),
      el("span.texto", no.nome || no.tipo),
      no.guiao && el("span.fraco", { title: no.guiao }, icone("guiao")),
    );
    linha.dataset.id = String(no.id);
    return linha;
  }

  /** As setas andam na árvore, Enter escolhe. @param {KeyboardEvent} tecla */
  andar(tecla) {
    const linha = tecla.target.closest("[data-id]");
    if (!linha) return;
    const id = Number(linha.dataset.id);
    const fazer = {
      ArrowDown: () => linha.nextElementSibling?.focus(),
      ArrowUp: () => linha.previousElementSibling?.focus(),
      ArrowRight: () => this.filhos.has(id) && this.dobrar(id, true),
      ArrowLeft: () => this.dobrar(id, false),
      Enter: () => this.aoEscolher(id),
    }[tecla.key];
    if (!fazer) return;
    tecla.preventDefault();
    fazer();
  }
}
