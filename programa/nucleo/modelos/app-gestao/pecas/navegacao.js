// Vários ecrãs numa só página. O endereço diz o ecrã (#/artigos/12), por isso o botão de voltar funciona.
import { confirmar, criar } from "./base.js";

/**
 * @typedef {object} Ecra
 * @property {string} endereco "artigos" ou "artigos/:id". O que começa por «:» chega ao desenhar.
 * @property {string} [menu] O nome no menu. Sem isto, não aparece lá.
 * @property {(partes: Record<string, string>) => Promise<Desenho>} desenhar
 */

/**
 * @typedef {object} Desenho
 * @property {string} titulo
 * @property {HTMLElement[]} elementos
 * @property {() => boolean} [porGuardar] Se há coisas escritas que se perdem ao sair.
 */

export class Navegacao {
  /**
   * Liga o menu e o endereço da janela aos ecrãs da app.
   * @param {{
   *   menu: HTMLElement, palco: HTMLElement, nome: string, ecras: Ecra[],
   *   aoFalhar: (erro: Error) => void
   * }} opcoes
   */
  constructor({ menu, palco, nome, ecras, aoFalhar }) {
    /** @type {HTMLElement} */
    this.palco = palco;
    /** @type {string} */
    this.nome = nome;
    /** @type {Ecra[]} */
    this.ecras = ecras;
    /** @type {() => boolean} */
    this.porGuardar = () => false;
    /** @type {string | null} */
    this.atual = null;
    /** @type {number} O último pedido de mudar de ecrã: os que chegarem atrasados deitam-se fora. */
    this.pedido = 0;
    /** @type {HTMLElement[]} */
    this.ligacoes = ecras
      .filter((ecra) => ecra.menu)
      .map((ecra) => criar("a", { href: "#/" + ecra.endereco }, ecra.menu));
    menu.replaceChildren(criar("strong", {}, nome), ...this.ligacoes);
    addEventListener("hashchange", () => this.mudar().catch(aoFalhar));
    /** @type {(erro: Error) => void} */
    this.aoFalhar = aoFalhar;
    addEventListener("beforeunload", (evento) => this.porGuardar() && evento.preventDefault());
  }

  /**
   * Vai para um ecrã, mesmo que já se esteja nele.
   *
   * @param {string} endereco
   */
  ir(endereco) {
    this.porGuardar = () => false;
    if (location.hash === "#/" + endereco) return void this.mudar(true).catch(this.aoFalhar);
    location.hash = "#/" + endereco;
  }

  /**
   * Encontra o ecrã de um endereço e as partes que ele traz, como o número do artigo.
   *
   * @param {string} endereco @returns {{ ecra: Ecra, partes: Record<string, string> } | null}
   */
  achar(endereco) {
    const pedacos = endereco.split("/").map(decodeURIComponent);
    for (const ecra of this.ecras) {
      const modelo = ecra.endereco.split("/");
      const serve = (pedaco, i) => pedaco.startsWith(":") || pedaco === pedacos[i];
      if (modelo.length !== pedacos.length || !modelo.every(serve)) continue;
      const nomes = modelo.map((pedaco, i) => [pedaco, pedacos[i]]);
      const partes = nomes.filter(([nome]) => nome.startsWith(":"));
      return { ecra, partes: Object.fromEntries(partes.map(([nome, v]) => [nome.slice(1), v])) };
    }
    return null;
  }

  /**
   * Desenha o ecrã do endereço atual. Antes pergunta se há algo por guardar.
   * Se entretanto se pediu outro ecrã, deita este fora.
   *
   * @param {boolean} [forca] Desenha outra vez o mesmo ecrã.
   */
  async mudar(forca = false) {
    const endereco = location.hash.replace(/^#\//, "");
    if (endereco === this.atual && !forca) return;
    if (this.porGuardar() && !(await this.deixarPerder())) {
      history.pushState(null, "", "#/" + this.atual);
      return;
    }
    const achado = this.achar(endereco);
    if (!achado) return this.ir(this.ecras[0].endereco);
    const pedido = ++this.pedido;
    const { titulo, elementos, porGuardar } = await achado.ecra.desenhar(achado.partes);
    if (pedido !== this.pedido) return;
    this.atual = endereco;
    this.porGuardar = porGuardar ?? (() => false);
    document.title = `${titulo} | ${this.nome}`;
    this.palco.replaceChildren(...elementos);
    this.palco.scrollTop = 0;
    this.marcar(endereco);
    this.palco.focus({ preventScroll: true });
  }

  /** Pergunta se se pode sair sem guardar. */
  deixarPerder() {
    return confirmar({
      titulo: "Sair sem guardar?",
      texto: "O que escreveste neste ecrã perde-se.",
      botao: "Sair sem guardar",
    });
  }

  /**
   * Assinala no menu o ecrã em que se está.
   *
   * @param {string} endereco
   */
  marcar(endereco) {
    for (const ligacao of this.ligacoes) {
      const alvo = ligacao.getAttribute("href").slice(2);
      if (endereco.split("/")[0] === alvo) ligacao.setAttribute("aria-current", "page");
      else ligacao.removeAttribute("aria-current");
    }
  }
}
