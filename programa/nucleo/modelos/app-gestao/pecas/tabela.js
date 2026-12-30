// Uma tabela que ordena, procura e abre a linha escolhida.
// Só desenha as linhas que se veem: aguenta dezenas de milhares.
// Num ecrã estreito, cada linha passa a um cartão (estilo.css).
import { criar, escreverNumero, simplificar } from "./base.js";

const LINHAS_A_MAIS = 8;
const ALTURA_PROVAVEL = 45;

/**
 * @typedef {object} Coluna
 * @property {string} campo O nome nos dados.
 * @property {string} titulo
 * @property {(valor: any, linha: object) => string} [mostrar] Como se escreve. Sem isto, tal como está.
 * @property {(linha: object) => string} [marca] Uma etiqueta ao lado do valor, ou "".
 */

/** O que está vazio fica sempre no fim. @param {number} sentido 1 ou -1 */
function comparador(sentido) {
  const textos = new Intl.Collator("pt-PT", { numeric: true, sensitivity: "base" });
  const vazio = (valor) => valor === null || valor === undefined || valor === "";
  return (um, outro) => {
    if (vazio(um) || vazio(outro)) return vazio(um) - vazio(outro);
    if (typeof um === "number" && typeof outro === "number") return (um - outro) * sentido;
    return textos.compare(String(um), String(outro)) * sentido;
  };
}

export class Tabela {
  /**
   * Monta uma tabela com procura, ordenação e linhas que se abrem.
   * @param {{
   *   titulo: string, colunas: Coluna[], ordem?: string, vazia?: string,
   *   aoAbrir?: (linha: object) => void
   * }} opcoes ordem: um campo; com «-» antes, do maior para o menor.
   */
  constructor({ titulo, colunas, ordem = "", vazia = "Nada para mostrar.", aoAbrir = null }) {
    /** @type {Coluna[]} */
    this.colunas = colunas;
    /** @type {string} */
    this.ordem = ordem;
    /** @type {((linha: object) => void) | null} */
    this.aoAbrir = aoAbrir;
    /** @type {string} */
    this.filtro = "";
    /** @type {object[]} */
    this.dados = [];
    /** @type {object[]} As linhas que passam no filtro, por ordem. */
    this.linhas = [];
    /** @type {number} */
    this.altura = ALTURA_PROVAVEL;
    /** @type {HTMLElement[]} */
    this.titulos = colunas.map((coluna) => this.cabecalho(coluna));
    /** @type {HTMLElement} */
    this.corpo = criar("tbody");
    /** @type {HTMLElement} */
    this.nada = criar("p.vazia", {}, vazia);
    /** @type {HTMLElement} O que se põe na página. */
    this.elemento = criar(
      "div.tabela",
      { onscroll: () => this.desenhar(), tabIndex: 0, role: "region", "aria-label": titulo },
      criar("table", {}, criar("thead", {}, criar("tr", {}, ...this.titulos)), this.corpo),
      this.nada,
    );
    new ResizeObserver(() => this.desenhar()).observe(this.elemento);
  }

  /**
   * Faz o cabeçalho de uma coluna, que ordena quando se carrega.
   *
   * @param {Coluna} coluna
   */
  cabecalho({ campo, titulo }) {
    const ordenar = () => {
      this.ordem = this.ordem === campo ? "-" + campo : campo;
      this.arrumar();
    };
    const botao = criar("button", { type: "button", onclick: ordenar }, titulo);
    return criar("th", { scope: "col" }, botao);
  }

  /**
   * Recebe os dados e desenha-os.
   *
   * @param {object[]} dados
   */
  porLinhas(dados) {
    this.dados = dados;
    this.colunas.forEach(({ campo }, i) => {
      const numerica = dados.some((linha) => typeof linha[campo] === "number");
      this.titulos[i].classList.toggle("numero", numerica);
    });
    this.arrumar();
  }

  /** Só mostra as linhas com estas palavras, com ou sem acentos. @param {string} texto */
  filtrar(texto) {
    this.filtro = texto;
    this.elemento.scrollTop = 0;
    this.arrumar();
  }

  /**
   * O texto de uma célula.
   *
   * @param {Coluna} coluna @param {object} linha
   */
  escrever({ campo, mostrar }, linha) {
    const valor = linha[campo];
    if (mostrar) return mostrar(valor, linha);
    if (typeof valor === "number") return escreverNumero(valor);
    return String(valor ?? "");
  }

  /** Filtra e ordena as linhas, e desenha-as. */
  arrumar() {
    const palavras = simplificar(this.filtro).split(/\s+/).filter(Boolean);
    const passa = (linha) => {
      const celulas = this.colunas.map((coluna) => this.escrever(coluna, linha));
      const texto = simplificar(celulas.join(" "));
      return palavras.every((palavra) => texto.includes(palavra));
    };
    this.linhas = palavras.length ? this.dados.filter(passa) : [...this.dados];
    const campo = this.ordem.replace(/^-/, "");
    if (campo) {
      const comparar = comparador(this.ordem.startsWith("-") ? -1 : 1);
      this.linhas.sort((uma, outra) => comparar(uma[campo], outra[campo]));
    }
    this.colunas.forEach((coluna, i) => {
      const sentidos = { [coluna.campo]: "ascending", ["-" + coluna.campo]: "descending" };
      this.titulos[i].setAttribute("aria-sort", sentidos[this.ordem] ?? "none");
    });
    this.nada.hidden = this.linhas.length > 0;
    this.desenhar();
  }

  /** Desenha as linhas que se veem, e deixa em branco a altura das outras. */
  desenhar() {
    const visivel = this.elemento.clientHeight || window.innerHeight;
    const cabem = Math.ceil(visivel / this.altura) + LINHAS_A_MAIS * 2;
    const primeira = Math.floor(this.elemento.scrollTop / this.altura) - LINHAS_A_MAIS;
    const de = Math.max(0, Math.min(primeira, this.linhas.length - cabem));
    const quais = this.linhas.slice(de, de + cabem);
    const comFoco = this.corpo.contains(document.activeElement);
    const lugar = comFoco ? document.activeElement.closest("tr").dataset.lugar : null;
    this.corpo.replaceChildren(
      this.espaco(de),
      ...quais.map((linha, i) => this.linha(linha, de + i)),
      this.espaco(this.linhas.length - de - quais.length),
    );
    if (lugar) this.corpo.querySelector(`[data-lugar="${lugar}"] a`)?.focus();
    this.medir();
  }

  /**
   * Faz uma linha da tabela.
   *
   * @param {object} linha @param {number} lugar
   */
  linha(linha, lugar) {
    const abrir = (evento) => {
      evento.preventDefault();
      this.aoAbrir(linha);
    };
    const celulas = this.colunas.map((coluna, i) => {
      const texto = this.escrever(coluna, linha);
      const marca = coluna.marca?.(linha);
      const principal = i === 0 && this.aoAbrir;
      const conteudo = principal ? criar("a", { href: "#" }, texto) : texto;
      const celula = criar("td", {}, conteudo, marca ? criar("span.marca", {}, marca) : null);
      celula.dataset.titulo = coluna.titulo;
      celula.classList.toggle("numero", typeof linha[coluna.campo] === "number");
      return celula;
    });
    const elemento = criar("tr", this.aoAbrir ? { onclick: abrir } : {}, ...celulas);
    elemento.classList.toggle("abre", !!this.aoAbrir);
    elemento.dataset.lugar = String(lugar);
    return elemento;
  }

  /**
   * Uma linha vazia que ocupa o lugar das que não se desenharam.
   *
   * @param {number} linhas Quantas ficam por desenhar aqui.
   */
  espaco(linhas) {
    const elemento = criar("tr.espaco", { "aria-hidden": "true" });
    elemento.style.height = linhas * this.altura + "px";
    return elemento;
  }

  /** A altura de uma linha depende da letra e do ecrã: mede-se numa verdadeira. */
  medir() {
    const altura = this.corpo.children[1]?.offsetHeight;
    if (!this.linhas.length || !altura || Math.abs(altura - this.altura) < 1) return;
    this.altura = altura;
    this.desenhar();
  }
}
