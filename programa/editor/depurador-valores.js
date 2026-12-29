// Os valores do nó escolhido no depurador: propriedades e variáveis do guião, a mudar com o jogo a correr.
import { ICONE_DE_TIPO, el, icone } from "./base.js";
import { campoDe } from "./inspetor.js";

/** @typedef {import("../../motores/GameEngine/motor/cena/depurador.js").Ficha} Ficha */
/** @typedef {import("../../motores/GameEngine/motor/cena/depurador-valores.js").Linha} Linha */
/**
 * O que está no ecrã para uma linha.
 * @typedef {object} Campo
 * @property {HTMLElement} el
 * @property {(linha: Linha) => void} por
 */

/** Os tipos que se mudam com o mesmo campo do Inspetor. Os outros escrevem-se por extenso. */
const DO_INSPETOR = new Set(["numero", "inteiro", "vetor", "sim", "cor", "opcao"]);

/**
 * Um texto que só vai para o jogo quando se acaba de escrever: a meio, o caminho de um ficheiro ainda não existe.
 * @param {(valor: string) => void} mudar
 * @returns {Campo}
 */
function campoDeTexto(mudar) {
  const caixa = el("input.campo", { spellcheck: false, onchange: () => mudar(caixa.value) });
  return {
    el: caixa,
    por({ valor, estranho }) {
      if (document.activeElement !== caixa) caixa.value = valor ?? "";
      caixa.classList.toggle("estranho", !!estranho);
    },
  };
}

/**
 * O que só se lê. Se for outro nó, carrega-se para ir para ele.
 * @param {(id: number) => void} aoEscolher
 * @returns {Campo}
 */
function campoDeVer(aoEscolher) {
  const caixa = el("div.so-ver");
  return {
    el: caixa,
    por({ texto, no }) {
      if (caixa.title === texto) return;
      caixa.title = texto;
      const ligacao = el(
        "button.medir-no",
        { type: "button", onclick: () => aoEscolher(no) },
        texto,
      );
      caixa.replaceChildren(no ? ligacao : texto);
    },
  };
}

export class ValoresDoNo {
  /**
   * @param {(id: number, caminho: string, valor: any) => void} aoMudar
   * @param {(id: number) => void} aoEscolher Quando se carrega numa variável que guarda outro nó.
   */
  constructor(aoMudar, aoEscolher) {
    /** @type {(id: number, caminho: string, valor: any) => void} */
    this.aoMudar = aoMudar;
    /** @type {(id: number) => void} */
    this.aoEscolher = aoEscolher;
    /** @type {Map<string, Campo>} O campo de cada linha, pelo caminho. */
    this.campos = new Map();
    /** @type {string} O nó e as linhas que estão no ecrã. Enquanto forem as mesmas, só mudam os valores. */
    this.feito = "";
    /** @type {HTMLElement} */
    this.el = el("div.rolar", { role: "region", "aria-label": "Valores do nó" });
    this.vazio("Escolhe um nó em cima para veres os valores dele.");
  }

  /** @param {string} texto */
  vazio(texto) {
    this.feito = "";
    this.campos.clear();
    this.el.replaceChildren(el("p.vazio", texto));
  }

  /** @param {Ficha} ficha */
  por(ficha) {
    const linhas = [...ficha.doGuiao, ...ficha.variaveis, ...ficha.props];
    const feito = JSON.stringify([
      ficha.id,
      ficha.desligado,
      linhas.map(({ caminho, tipo }) => caminho + tipo),
    ]);
    if (feito !== this.feito) this.montar(ficha);
    this.feito = feito;
    for (const linha of linhas) this.campos.get(linha.caminho).por(linha);
  }

  /** @param {Ficha} ficha */
  montar(ficha) {
    this.campos.clear();
    /** @type {Map<string, Linha[]>} */
    const grupos = new Map();
    if (ficha.guiao) grupos.set(`Guião: ${ficha.guiao}`, ficha.doGuiao);
    if (ficha.variaveis.length) grupos.set("Variáveis do nó", ficha.variaveis);
    for (const linha of ficha.props) {
      const nome = linha.esquema.grupo ?? ficha.tipo;
      if (!grupos.has(nome)) grupos.set(nome, []);
      grupos.get(nome).push(linha);
    }
    this.el.replaceChildren(
      el(
        "div.quem",
        icone(ICONE_DE_TIPO[ficha.tipo] ?? "no3d"),
        el("span", { title: ficha.caminho }, el("strong", ficha.nome), ` (${ficha.tipo})`),
      ),
      ...(ficha.desligado ? [el("p.nota-tema.medir-aviso", "Falhou e deixou de correr.")] : []),
      ...[...grupos].map(([nome, linhas]) => this.criarGrupo(ficha.id, nome, linhas)),
    );
  }

  /**
   * @param {number} id
   * @param {string} nome
   * @param {Linha[]} linhas
   */
  criarGrupo(id, nome, linhas) {
    return el(
      "details.grupo",
      { open: true },
      el("summary", nome),
      el(
        "div.props",
        linhas.map((linha) => this.criarLinha(id, linha)),
        !linhas.length && el("span.fraco", "Não guarda nada."),
      ),
    );
  }

  /**
   * @param {number} id
   * @param {Linha} linha
   */
  criarLinha(id, linha) {
    const { caminho, esquema } = linha;
    const nome = esquema?.rotulo ?? caminho.replace(/^guiao\./, "");
    const campo = this.criarCampo(id, linha);
    this.campos.set(caminho, campo);
    campo.el.querySelector?.("input, select")?.setAttribute("aria-label", nome);
    return el("div.prop", el("div.rotulo", { title: caminho }, el("span", nome)), campo.el);
  }

  /**
   * @param {number} id
   * @param {Linha} linha
   * @returns {Campo}
   */
  criarCampo(id, { caminho, tipo, valor, esquema }) {
    const mudar = (novo) => this.aoMudar(id, caminho, novo);
    if (tipo === "ver") return campoDeVer(this.aoEscolher);
    if (!DO_INSPETOR.has(tipo)) return campoDeTexto(mudar);
    const campo = campoDe({ passo: 0.1, ...esquema, tipo, valor }, mudar);
    return { el: campo.el, por: (linha) => campo.por(linha.valor) };
  }
}
