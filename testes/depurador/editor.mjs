// O editor como uma pessoa o usa: jogar uma cena, carregar nos botões e mexer no painel do depurador.
import { abrir, pausa, projeto, servidor } from "../jogo-de-prova.mjs";

/** O endereço do quadro onde o jogo corre. */
export const JOGO = /\/p\/\w+\/index/;

/** O editor aberto num ecrã normal, com o que o teste lhe pede. */
export class Editor {
  static async abrir() {
    const editor = new Editor();
    editor.pagina = await abrir(`${servidor.url}#${projeto.id}`, {
      largura: 1440,
      altura: 900,
      quadros: true,
    });
    await editor.pagina.ate("!!window.__oficina?.E.vista && !!__oficina.E.p", 40000);
    return editor;
  }

  /** @param {string} codigo */
  js(codigo) {
    return this.pagina.avaliar(codigo);
  }

  /** @param {string} codigo */
  noJogo(codigo) {
    return this.pagina.em(JOGO, codigo);
  }

  /** @param {string} cena @param {string} [opcoes] */
  async jogar(cena, opcoes = "{}") {
    await this.js(`void __oficina.jogar("cenas/${cena}.cena.json", ${opcoes})`);
    return this.pagina.ate("window.__motor?.tempo > 0.3", 30000, JOGO);
  }

  /** Carrega com o rato a sério: um botão tapado não conta. @param {string} elemento */
  async carregar(elemento) {
    const [x, y] = await this.js(`(() => {
      const caixa = (${elemento}).getBoundingClientRect();
      return [caixa.x + caixa.width / 2, caixa.y + caixa.height / 2];
    })()`);
    for (const tipo of ["mover", "descer", "subir"]) await this.pagina.rato(tipo, x, y);
    await pausa(450);
  }

  /** @param {string} texto */
  botao(texto) {
    return this.carregar(
      `[...document.querySelectorAll(".jogar button")].find((b) => b.textContent === "${texto}")`,
    );
  }

  /** @param {string} nome */
  async escolherNo(nome) {
    await this.carregar(
      `[...document.querySelectorAll(".depurador .item")].find((l) => l.innerText.trim() === "${nome}")`,
    );
  }

  /** O que se lê no campo de um valor. @param {string} caminho */
  valor(caminho) {
    return this.js(`(() => {
      const campo = document.querySelector('.depurador .rotulo[title="${caminho}"]')?.nextElementSibling;
      const caixas = [...(campo?.parentElement.querySelectorAll("input:not([type=range])") ?? [])];
      return caixas.length ? caixas.map((c) => c.value).join(" ") : campo?.textContent;
    })()`);
  }

  /** @param {string} caminho @param {string} novo @param {number} [qual] */
  async escrever(caminho, novo, qual = 0) {
    await this.js(`(() => {
      const linha = document.querySelector('.depurador .rotulo[title="${caminho}"]').parentElement;
      const caixa = linha.querySelectorAll("input:not([type=range])")[${qual}];
      caixa.value = "${novo}";
      caixa.dispatchEvent(new Event("change"));
    })()`);
    await pausa(450);
  }

  /** @param {string} seletor */
  texto(seletor) {
    return this.js(`document.querySelector('${seletor}')?.innerText ?? ""`);
  }

  async fechar() {
    await this.js("__oficina.parar()");
    await pausa(300);
    await this.pagina.fechar();
  }
}
