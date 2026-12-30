// Um formulário a partir de uma lista de campos.
// Diz o que está mal ao lado de cada campo e só guarda quando está tudo certo.
import { criar } from "./base.js";
import { erroNoTexto, textoDoValor, valorDoTexto } from "./validar.js";

/**
 * @typedef {import("./validar.js").Regras & {
 *   nome: string, rotulo: string, ajuda?: string, linhas?: number, sugestoes?: string[],
 *   opcoes?: { valor: string, texto: string }[], largo?: boolean
 * }} Campo
 */

/** O teclado do telemóvel para cada tipo de campo. */
const TECLADO = { numero: "decimal", euros: "decimal", inteiro: "numeric", email: "email" };

/** Um erro que pertence a um campo. O formulário mostra-o ao lado dele. */
export class ErroDeCampo extends Error {
  /**
   * Um erro que se mostra junto de um campo do formulário.
   *
   * @param {string} campo @param {string} mensagem
   */
  constructor(campo, mensagem) {
    super(mensagem);
    /** @type {string} */
    this.campo = campo;
  }
}

export class Formulario {
  /**
   * Monta o formulário a partir da lista de campos.
   * @param {{
   *   campos: Campo[], valores?: Record<string, any>, botao: string,
   *   aoGuardar: (valores: Record<string, any>) => Promise<void>, outros?: HTMLElement[]
   * }} opcoes outros: botões ao lado do de guardar.
   */
  constructor({ campos, valores = {}, botao, aoGuardar, outros = [] }) {
    /** @type {Campo[]} */
    this.campos = campos;
    /** @type {(valores: Record<string, any>) => Promise<void>} */
    this.aoGuardar = aoGuardar;
    /** @type {Map<string, { entrada: HTMLInputElement, erro: HTMLElement }>} */
    this.partes = new Map();
    /** @type {HTMLElement} O erro que não é de nenhum campo. */
    this.geral = criar("p.erro", { role: "alert", hidden: true });
    /** @type {HTMLElement} */
    this.guardar = criar("button.forte", { type: "submit" }, botao);
    /** @type {HTMLElement} O que se põe na página. */
    this.elemento = criar(
      "form.formulario",
      { noValidate: true, onsubmit: (evento) => this.enviar(evento) },
      ...campos.map((campo) => this.campo(campo, valores[campo.nome])),
      this.geral,
      criar("div.botoes", {}, this.guardar, ...outros),
    );
    /** @type {string} O que estava escrito ao abrir, para saber se mudou. */
    this.inicio = this.textos();
  }

  /**
   * Faz um campo com o rótulo, a ajuda e o sítio do erro.
   *
   * @param {Campo} campo @param {any} valor
   */
  campo(campo, valor) {
    const id = "campo-" + campo.nome;
    const texto = textoDoValor(valor, campo.aceita);
    const entrada = this.entrada(campo, id, texto);
    const erro = criar("p.erro", { id: id + "-erro", hidden: true });
    const ajuda = campo.ajuda ? criar("p.ajuda", { id: id + "-ajuda" }, campo.ajuda) : null;
    entrada.setAttribute("aria-describedby", `${id}-erro${ajuda ? ` ${id}-ajuda` : ""}`);
    if (campo.obrigatorio) entrada.setAttribute("aria-required", "true");
    entrada.addEventListener("blur", () => entrada.value.trim() && this.conferir(campo));
    entrada.addEventListener("input", () => !erro.hidden && this.conferir(campo));
    this.partes.set(campo.nome, { entrada, erro });
    const rotulo = criar("label", { htmlFor: id }, campo.rotulo);
    if (!campo.obrigatorio) rotulo.append(criar("small", {}, " (opcional)"));
    return criar(campo.largo ? "div.campo.largo" : "div.campo", {}, rotulo, entrada, ajuda, erro);
  }

  /**
   * Faz a caixa de escrever, a área de texto ou a escolha que o campo pede.
   *
   * @param {Campo} campo @param {string} id @param {string} texto
   */
  entrada(campo, id, texto) {
    const { nome, opcoes, linhas, aceita, sugestoes } = campo;
    if (opcoes) {
      const lista = opcoes.map((opcao) => criar("option", { value: opcao.valor }, opcao.texto));
      const escolha = criar("select", { id, name: nome }, ...lista);
      if (texto) escolha.value = texto;
      return escolha;
    }
    if (linhas) return criar("textarea", { id, name: nome, rows: linhas, value: texto });
    const entrada = criar("input", { id, name: nome, value: texto, autocomplete: "off" });
    if (TECLADO[aceita]) entrada.inputMode = TECLADO[aceita];
    if (sugestoes) {
      const lista = sugestoes.map((sugestao) => criar("option", { value: sugestao }));
      document.querySelector(`#${id}-lista`)?.remove();
      document.body.append(criar("datalist", { id: id + "-lista" }, ...lista));
      entrada.setAttribute("list", id + "-lista");
    }
    return entrada;
  }

  /** Junta o que está escrito em todos os campos, para saber se algo mudou. */
  textos() {
    return JSON.stringify([...this.partes.values()].map(({ entrada }) => entrada.value));
  }

  /** Há coisas escritas por guardar. */
  get mudou() {
    return this.textos() !== this.inicio;
  }

  /**
   * Mostra ou apaga o erro de um campo.
   *
   * @param {string} nome @param {string} mensagem
   */
  mostrarErro(nome, mensagem) {
    const { entrada, erro } = this.partes.get(nome);
    erro.textContent = mensagem;
    erro.hidden = !mensagem;
    entrada.setAttribute("aria-invalid", String(!!mensagem));
  }

  /**
   * Confere o que está escrito num campo. Devolve se está bem.
   *
   * @param {Campo} campo @returns {boolean}
   */
  conferir(campo) {
    const mensagem = erroNoTexto(this.partes.get(campo.nome).entrada.value, campo);
    this.mostrarErro(campo.nome, mensagem);
    return !mensagem;
  }

  /**
   * Os valores de todos os campos, já no tipo que cada um aceita.
   *
   * @returns {Record<string, any>}
   */
  valores() {
    const pares = this.campos.map(({ nome, aceita = "texto" }) => [
      nome,
      valorDoTexto(this.partes.get(nome).entrada.value, aceita),
    ]);
    return Object.fromEntries(pares);
  }

  /**
   * Confere tudo e guarda. Se houver erros, leva o cursor ao primeiro.
   *
   * @param {SubmitEvent} evento
   */
  async enviar(evento) {
    evento.preventDefault();
    if (this.guardar.disabled) return;
    this.geral.hidden = true;
    const errados = this.campos.filter((campo) => !this.conferir(campo));
    if (errados.length) {
      this.partes.get(errados[0].nome).entrada.focus();
      return;
    }
    this.guardar.disabled = true;
    const antes = this.inicio;
    this.inicio = this.textos();
    try {
      await this.aoGuardar(this.valores());
    } catch (erro) {
      this.inicio = antes;
      this.falhou(erro);
    } finally {
      this.guardar.disabled = false;
    }
  }

  /**
   * Mostra porque é que não ficou guardado.
   *
   * @param {Error} erro
   */
  falhou(erro) {
    if (erro instanceof ErroDeCampo) {
      this.mostrarErro(erro.campo, erro.message);
      this.partes.get(erro.campo).entrada.focus();
      return;
    }
    this.geral.textContent = "Não ficou guardado: " + erro.message;
    this.geral.hidden = false;
  }
}
