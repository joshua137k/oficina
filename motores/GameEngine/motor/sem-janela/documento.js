// Uma página que não se vê: o mínimo do «document» para o motor e os guiões não rebentarem num servidor.
// Aceita tudo e não mostra nada. Os elementos guardam os filhos e o texto; não há medidas, nem teclas, nem cliques.
import { contextoInerte } from "./placa.js";

/** @type {boolean} true: quem se puser à escuta agora não fica registado. */
let surdos = false;

/**
 * Corre uma função sem que ela se possa pôr à escuta da página. Num servidor ninguém carrega em teclas, e cada
 * sala aberta deixava lá as suas funções para sempre.
 * @template Resultado
 * @param {() => Resultado} fazer
 * @returns {Resultado}
 */
export function semEscutar(fazer) {
  surdos = true;
  try {
    return fazer();
  } finally {
    surdos = false;
  }
}

/** Quem emite eventos: a janela, o documento e os elementos. */
export class Alvo extends EventTarget {
  /** @param {...any} pedido Os argumentos do addEventListener. */
  addEventListener(...pedido) {
    if (!surdos) super.addEventListener(...pedido);
  }
}

/** O «style» de um elemento: guarda o que lhe puserem. */
class Estilo {
  /**
   * @param {string} nome
   * @param {string} valor
   */
  setProperty(nome, valor) {
    this[nome] = valor;
  }

  /** @param {string} nome */
  removeProperty(nome) {
    delete this[nome];
  }

  /**
   * @param {string} nome
   * @returns {string}
   */
  getPropertyValue(nome) {
    return this[nome] ?? "";
  }
}

/** O «classList» de um elemento. */
class Classes {
  constructor() {
    /** @type {Set<string>} */
    this.nomes = new Set();
  }

  /** @param {...string} nomes */
  add(...nomes) {
    for (const nome of nomes) this.nomes.add(nome);
  }

  /** @param {...string} nomes */
  remove(...nomes) {
    for (const nome of nomes) this.nomes.delete(nome);
  }

  /**
   * @param {string} nome
   * @returns {boolean}
   */
  contains(nome) {
    return this.nomes.has(nome);
  }

  /**
   * @param {string} nome
   * @param {boolean} [quer]
   * @returns {boolean}
   */
  toggle(nome, quer = !this.nomes.has(nome)) {
    if (quer) this.nomes.add(nome);
    else this.nomes.delete(nome);
    return quer;
  }
}

/** Um elemento da página. */
export class Elemento extends Alvo {
  /** @param {string} [etiqueta] */
  constructor(etiqueta = "div") {
    super();
    /** @type {string} */
    this.tagName = etiqueta.toUpperCase();
    /** @type {Elemento[]} */
    this.childNodes = [];
    /** @type {Elemento | null} */
    this.parentNode = null;
    /** @type {Estilo} */
    this.style = new Estilo();
    /** @type {Classes} */
    this.classList = new Classes();
    /** @type {Record<string, string>} */
    this.dataset = {};
    /** @type {Map<string, string>} */
    this.atributos = new Map();
    /** @type {Map<string, Elemento>} O que já se procurou cá dentro. */
    this.achados = new Map();
    /** @type {string} */
    this.texto = "";
    /** @type {number} */
    this.clientWidth = 0;
    /** @type {number} */
    this.clientHeight = 0;
  }

  get children() {
    return this.childNodes;
  }
  get firstChild() {
    return this.childNodes[0] ?? null;
  }
  get lastChild() {
    return this.childNodes.at(-1) ?? null;
  }
  get parentElement() {
    return this.parentNode;
  }
  get isConnected() {
    return false;
  }
  get textContent() {
    return this.texto;
  }
  /** @param {string} texto */
  set textContent(texto) {
    this.replaceChildren();
    this.texto = String(texto);
  }
  get innerHTML() {
    return this.texto;
  }
  /** @param {string} texto */
  set innerHTML(texto) {
    this.textContent = texto;
  }

  get src() {
    return this.atributos.get("src") ?? "";
  }
  /**
   * Uma imagem ou um som «acaba de carregar» logo a seguir, para quem espera pelo onload não ficar parado.
   * @param {string} endereco
   */
  set src(endereco) {
    this.atributos.set("src", String(endereco));
    queueMicrotask(() => this.carregou());
  }

  carregou() {
    const evento = new Event("load");
    this.onload?.(evento);
    this.dispatchEvent(evento);
  }

  /** @param {...(Elemento | string)} novos */
  append(...novos) {
    for (const novo of novos) this.insertBefore(novo, null);
  }

  /** @param {...(Elemento | string)} novos */
  prepend(...novos) {
    const primeiro = this.firstChild;
    for (const novo of novos) this.insertBefore(novo, primeiro);
  }

  /**
   * @param {Elemento} novo
   * @returns {Elemento}
   */
  appendChild(novo) {
    return this.insertBefore(novo, null);
  }

  /**
   * @param {Elemento | string} novo
   * @param {Elemento | null} antesDe
   * @returns {Elemento | string}
   */
  insertBefore(novo, antesDe) {
    if (!(novo instanceof Elemento)) return novo;
    novo.remove();
    const lugar = antesDe ? this.childNodes.indexOf(antesDe) : -1;
    this.childNodes.splice(lugar < 0 ? this.childNodes.length : lugar, 0, novo);
    novo.parentNode = this;
    // uma folha de estilos: há quem espere por ela
    if (novo.tagName === "LINK") queueMicrotask(() => novo.carregou());
    return novo;
  }

  /** @param {...(Elemento | string)} novos */
  replaceChildren(...novos) {
    for (const filho of [...this.childNodes]) filho.remove();
    this.append(...novos);
  }

  /**
   * @param {Elemento} filho
   * @returns {Elemento}
   */
  removeChild(filho) {
    filho.remove();
    return filho;
  }

  remove() {
    const irmaos = this.parentNode?.childNodes;
    irmaos?.splice(irmaos.indexOf(this), 1);
    this.parentNode = null;
  }

  /**
   * Há sempre um elemento: o que está escrito no index.html existe no jogo, mas aqui ninguém o leu.
   * @param {string} seletor
   * @returns {Elemento}
   */
  querySelector(seletor) {
    if (!this.achados.has(seletor)) this.achados.set(seletor, new Elemento());
    return this.achados.get(seletor);
  }

  /** @returns {Elemento[]} */
  querySelectorAll() {
    return [];
  }

  /** @returns {Elemento[]} */
  getElementsByTagName() {
    return [];
  }

  /**
   * @param {Elemento} outro
   * @returns {boolean}
   */
  contains(outro) {
    for (let elemento = outro; elemento; elemento = elemento.parentNode) {
      if (elemento === this) return true;
    }
    return false;
  }

  /** @returns {null} */
  closest() {
    return null;
  }

  /**
   * @param {string} nome
   * @param {string} valor
   */
  setAttribute(nome, valor) {
    this.atributos.set(nome, String(valor));
  }

  /**
   * @param {string} nome
   * @returns {string | null}
   */
  getAttribute(nome) {
    return this.atributos.get(nome) ?? null;
  }

  /** @param {string} nome */
  removeAttribute(nome) {
    this.atributos.delete(nome);
  }

  /**
   * @param {string} nome
   * @returns {boolean}
   */
  hasAttribute(nome) {
    return this.atributos.has(nome);
  }

  getBoundingClientRect() {
    return { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
  }

  /** Uma animação que já acabou. */
  animate() {
    return { finished: Promise.resolve(), cancel() {}, finish() {}, play() {}, pause() {} };
  }

  focus() {}
  blur() {}
  click() {}
  scrollIntoView() {}
  setPointerCapture() {}
  releasePointerCapture() {}
  requestPointerLock() {}

  /** Um <audio> ou um <video>. */
  play() {
    return Promise.resolve();
  }
  pause() {}
  load() {}

  /** Uma imagem. */
  decode() {
    return Promise.resolve();
  }
}

/** Um <canvas>. O que lá se desenhar perde-se. */
export class Tela extends Elemento {
  constructor() {
    super("canvas");
    /** @type {number} */
    this.width = 1280;
    /** @type {number} */
    this.height = 720;
    /** @type {number} */
    this.clientWidth = this.width;
    /** @type {number} */
    this.clientHeight = this.height;
    /** @type {Map<string, object>} */
    this.contextos = new Map();
  }

  /**
   * @param {string} tipo
   * @returns {object}
   */
  getContext(tipo) {
    if (!this.contextos.has(tipo)) this.contextos.set(tipo, contextoInerte(this));
    return this.contextos.get(tipo);
  }

  toDataURL() {
    return "data:,";
  }
}

/** O «document». */
export class Documento extends Elemento {
  /** @param {string} base O endereço da pasta do projeto, acabado em «/». */
  constructor(base) {
    super("html");
    /** @type {string} */
    this.baseURI = base;
    /** @type {Elemento} */
    this.body = new Elemento("body");
    /** @type {Elemento} */
    this.head = new Elemento("head");
    /** @type {boolean} */
    this.hidden = false;
    /** @type {string} */
    this.title = "";
    /** @type {Elemento | null} */
    this.activeElement = null;
    /** @type {Elemento | null} */
    this.pointerLockElement = null;
    /** @type {object} */
    this.fonts = { ready: Promise.resolve(), add() {}, load: () => Promise.resolve([]) };
  }

  get documentElement() {
    return this;
  }

  /**
   * @param {string} etiqueta
   * @returns {Elemento}
   */
  createElement(etiqueta) {
    return etiqueta.toLowerCase() === "canvas" ? new Tela() : new Elemento(etiqueta);
  }

  /**
   * @param {string} _espaco
   * @param {string} etiqueta
   * @returns {Elemento}
   */
  createElementNS(_espaco, etiqueta) {
    return this.createElement(etiqueta);
  }

  /**
   * @param {string} texto
   * @returns {Elemento}
   */
  createTextNode(texto) {
    const no = new Elemento("#text");
    no.textContent = texto;
    return no;
  }

  /** @returns {Elemento} */
  createDocumentFragment() {
    return new Elemento("#document-fragment");
  }

  createTreeWalker() {
    return { nextNode: () => null };
  }

  /**
   * @param {string} id
   * @returns {Elemento}
   */
  getElementById(id) {
    return this.querySelector(`#${id}`);
  }

  exitPointerLock() {}
}
