// O que um browser tem e o Node não: window, document, localStorage… Só se põe o que falta, e nada disto faz nada.
// Tem de ser o primeiro ficheiro a correr: o resto do motor já conta com isto quando é lido.
import { Alvo, Documento, Elemento } from "./documento.js";

/** @type {number} Quanto dura um fotograma, em milissegundos, para quem usar requestAnimationFrame. */
const FOTOGRAMA = 16;

/** Um ResizeObserver, MutationObserver ou IntersectionObserver que nunca vê nada. */
class Observador {
  observe() {}
  unobserve() {}
  disconnect() {}
  /** @returns {object[]} */
  takeRecords() {
    return [];
  }
}

/** O localStorage, só em memória: quem guarda alguma coisa num servidor é o servidor. */
class Memoria {
  constructor() {
    /** @type {Map<string, string>} */
    this.valores = new Map();
  }
  get length() {
    return this.valores.size;
  }
  /**
   * @param {number} lugar
   * @returns {string | null}
   */
  key(lugar) {
    return [...this.valores.keys()][lugar] ?? null;
  }
  /**
   * @param {string} chave
   * @returns {string | null}
   */
  getItem(chave) {
    return this.valores.get(chave) ?? null;
  }
  /**
   * @param {string} chave
   * @param {string} valor
   */
  setItem(chave, valor) {
    this.valores.set(chave, String(valor));
  }
  /** @param {string} chave */
  removeItem(chave) {
    this.valores.delete(chave);
  }
  clear() {
    this.valores.clear();
  }
}

/**
 * Um fotograma daqui a pouco. Não impede o programa de acabar.
 * @param {(agora: number) => void} fazer
 * @returns {object}
 */
const daquiAPouco = (fazer) => setTimeout(() => fazer(performance.now()), FOTOGRAMA).unref();

/** Uma imagem que ninguém descodificou. */
const imagemInerte = async () => ({ width: 1, height: 1, close() {} });

/** @param {string} base */
function enderecoDaPagina(base) {
  const { href, pathname } = new URL(base);
  const vazio = { origin: "null", host: "", hostname: "", port: "", search: "", hash: "" };
  return { href, pathname, protocol: "file:", ...vazio, reload() {}, assign() {}, replace() {} };
}

/** O que se acrescenta ao globalThis. */
function oQueFalta() {
  const janela = new Alvo();
  const base = new URL("./", import.meta.url).href;
  return {
    window: globalThis,
    self: globalThis,
    document: new Documento(base),
    location: enderecoDaPagina(base),
    addEventListener: janela.addEventListener.bind(janela),
    removeEventListener: janela.removeEventListener.bind(janela),
    dispatchEvent: janela.dispatchEvent.bind(janela),
    requestAnimationFrame: daquiAPouco,
    cancelAnimationFrame: clearTimeout,
    createImageBitmap: imagemInerte,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: (elemento) => elemento.style,
    devicePixelRatio: 1,
    innerWidth: 1280,
    innerHeight: 720,
    NodeFilter: { SHOW_TEXT: 4 },
    HTMLElement: Elemento,
    Image: Elemento,
    Audio: Elemento,
    ResizeObserver: Observador,
    MutationObserver: Observador,
    IntersectionObserver: Observador,
  };
}

/** @param {string} nome @param {unknown} valor */
function porGlobal(nome, valor) {
  Object.defineProperty(globalThis, nome, { value: valor, writable: true, configurable: true });
}

for (const [nome, valor] of Object.entries(oQueFalta())) {
  if (!(nome in globalThis)) porGlobal(nome, valor);
}
// o do Node só serve com --localstorage-file, e sem ele avisa ou falha
const doNode = process.execArgv.some((opcao) => opcao.startsWith("--localstorage-file"));
if (!doNode) porGlobal("localStorage", new Memoria());

/**
 * Diz a que projeto pertencem os endereços relativos: document.baseURI e location.
 * @param {string} base
 */
export function porBase(base) {
  document.baseURI = base;
  Object.assign(location, enderecoDaPagina(base));
}

/**
 * O AppBridge.module() do AppBuilder, para quem usa o Rust do projeto (os mundos de blocos).
 * @param {object} rust
 */
export function porRust(rust) {
  if (!("AppBridge" in globalThis)) porGlobal("AppBridge", {});
  AppBridge.module = async () => rust;
}
