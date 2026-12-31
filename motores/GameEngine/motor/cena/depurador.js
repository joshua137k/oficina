// O depurador: vê e muda o jogo que está a correr, nó a nó, e pára-o. Serve o editor (depurador-editor.js)
// e o oficina_jogar. Um jogo que corre fora da Oficina não carrega este ficheiro.
import { DT } from "../core/passo.js";
import { TIPOS } from "./cenas.js";
import { converter, linhaDe, linhasDe, resumir } from "./depurador-valores.js";
import { esquemaDoGuiao } from "./guiao.js";
import { esquemaDe, NoCena, noDoErro } from "./no3d.js";

/** @typedef {import("./depurador-valores.js").Linha} Linha */
/**
 * Um nó da árvore.
 * @typedef {object} Resumo
 * @property {number} id
 * @property {number} pai 0: está no cimo.
 * @property {string} nome
 * @property {string} tipo
 * @property {string} guiao O ficheiro, ou "".
 */
/**
 * Um nó com os valores.
 * @typedef {object} Ficha
 * @property {number} id
 * @property {string} nome
 * @property {string} caminho
 * @property {string} tipo
 * @property {string} guiao O ficheiro, ou "".
 * @property {boolean} desligado O nó ou o guião falhou e deixou de correr.
 * @property {Linha[]} props
 * @property {Linha[]} doGuiao As propriedades e as variáveis do guião.
 * @property {Linha[]} variaveis O que o nó guarda e não é uma propriedade.
 */

/** @type {number} Numa cena com mais nós, a árvore do depurador fica por estes. */
const MAIS_NOS = 5000;
/** @type {number} Quantos nomes se dizem quando um nó ou um valor não existe. */
const MAIS_NOMES = 25;
/** O que todos os nós têm, e que não diz nada a quem depura. */
const DE_TODOS = new Set(Object.keys(new NoCena()));
/** O que o motor põe em cada guião. */
const DO_MOTOR = new Set(["no", "ficheiro", "_desligado"]);
/** Destas propriedades só se mostra o resumo: têm editores próprios, que precisam da cena aberta. */
const SO_VER = new Set(["animacoes", "eventosAnimacao", "grafo", "quadros", "materiais", "formas"]);
/** O que o editor precisa de saber de uma propriedade para mostrar o campo dela. */
const DO_ESQUEMA = [
  "rotulo",
  "grupo",
  "opcoes",
  "min",
  "max",
  "passo",
  "unidade",
  "eixos",
  "linhas",
];

/** @param {any} esquema */
const sobreOCampo = (esquema) =>
  Object.fromEntries(
    DO_ESQUEMA.filter((nome) => nome in esquema).map((nome) => [nome, esquema[nome]]),
  );

/**
 * @param {string} caminho
 * @param {any} valor
 * @param {object} esquema
 * @returns {Linha}
 */
function linhaDaPropriedade(caminho, valor, esquema) {
  const tipo = SO_VER.has(esquema.tipo) ? "ver" : esquema.tipo;
  return { ...linhaDe(caminho, valor, tipo), esquema: sobreOCampo(esquema) };
}

/** @param {object} no */
function tipoDoNo(no) {
  for (const [nome, Classe] of TIPOS) if (no.constructor === Classe) return nome;
  return no.constructor.name || "No";
}

export class Depurador {
  /**
   * @param {object} jogo
   * @param {import("./index.js").ArvoreDeCenas | null} arvore null: um jogo sem nós. Só se pára e avança.
   */
  constructor(jogo, arvore) {
    /** @type {object} */
    this.jogo = jogo;
    /** @type {import("./index.js").ArvoreDeCenas | null} */
    this.arvore = arvore;
    /** @type {WeakMap<object, number>} O número de cada nó. */
    this.numeros = new WeakMap();
    /** @type {number} */
    this.ultimoNumero = 0;
    /** @type {number} Sobe quando um nó entra ou sai. */
    this.versao = 1;
    const mudou = () => this.versao++;
    arvore?.noJuntado.ligar(mudou);
    arvore?.noTirado.ligar(mudou);
  }

  // ---------- o tempo ----------

  /** Como está o jogo. */
  get estado() {
    const { relogio, tempo, pausado } = this.jogo;
    return {
      parado: relogio.parado,
      velocidade: relogio.velocidade,
      tempo,
      passo: Math.round(tempo / DT),
      pausado,
      erro: this.erro,
    };
  }

  /** O erro que parou o jogo, com o nó de onde veio. */
  get erro() {
    const { erro, falhas, retomar } = this.jogo.relogio;
    if (erro === null) return null;
    const no = erro instanceof Error ? noDoErro.get(erro) : null;
    return {
      vez: falhas,
      mensagem: String(erro?.message ?? erro),
      pilha: String(erro?.stack ?? ""),
      no: no ? this.numeroDe(no) : 0,
      podeSeguir: !!retomar,
    };
  }

  // ---------- os nós ----------

  /** @param {object} no */
  numeroDe(no) {
    if (!this.numeros.has(no)) this.numeros.set(no, ++this.ultimoNumero);
    return this.numeros.get(no);
  }

  /**
   * Todos os nós que estão no jogo, também os criados por código. Os pais vêm antes dos filhos.
   * @returns {Resumo[]}
   */
  nos() {
    const lista = [];
    const ver = (no, pai) => {
      if (lista.length >= MAIS_NOS) return;
      const id = this.numeroDe(no);
      lista.push({ id, pai, nome: no.nome, tipo: tipoDoNo(no), guiao: no.guiao?.ficheiro ?? "" });
      for (const filho of no.filhos) ver(filho, id);
    };
    for (const no of this.arvore?.raiz.filhos ?? []) ver(no, 0);
    return lista;
  }

  /**
   * @param {number | string} qual O número, o caminho ("Salas/Porta") ou só o nome. "" é a raiz da cena.
   * @returns {object | null}
   */
  achar(qual) {
    const { raiz, cena } = this.arvore ?? {};
    if (!raiz) return null;
    if (typeof qual === "number") return raiz.encontrar((no) => this.numeros.get(no) === qual);
    if (!qual) return cena;
    return cena?.obter(qual) ?? raiz.obter(qual) ?? raiz.encontrar(qual);
  }

  /** @param {number | string} qual */
  exigir(qual) {
    const no = this.achar(qual);
    if (no) return no;
    if (typeof qual === "number") throw new Error("esse nó já saiu do jogo");
    const nomes = [...new Set(this.nos().map((um) => um.nome))];
    const mais = nomes.length > MAIS_NOMES ? ", …" : "";
    throw new Error(
      `não há nenhum nó «${qual}». Há: ${nomes.slice(0, MAIS_NOMES).join(", ")}${mais}`,
    );
  }

  // ---------- ler ----------

  /**
   * Um nó com todos os valores.
   * @param {number | string} qual
   * @returns {Ficha}
   */
  ler(qual) {
    const no = this.exigir(qual);
    const esquema = esquemaDe(no.constructor);
    const props = Object.entries(esquema).map(([nome, um]) =>
      linhaDaPropriedade(nome, no[nome], um),
    );
    const outras = Object.keys(no).filter(
      (nome) => !(nome in esquema) && !DE_TODOS.has(nome) && !nome.startsWith("_"),
    );
    return {
      id: this.numeroDe(no),
      nome: no.nome,
      caminho: no.caminho ?? no.nome,
      tipo: tipoDoNo(no),
      guiao: no.guiao?.ficheiro ?? "",
      desligado: no._desligado || !!no.guiao?._desligado,
      props,
      doGuiao: no.guiao ? this.lerGuiao(no.guiao) : [],
      variaveis: this.comOsNos(
        no,
        "",
        outras.flatMap((nome) => linhasDe(nome, no[nome])),
      ),
    };
  }

  /** @param {object} guiao */
  lerGuiao(guiao) {
    const esquema = esquemaDoGuiao(guiao.constructor);
    const props = Object.entries(esquema).map(([nome, um]) =>
      linhaDaPropriedade(`guiao.${nome}`, guiao[nome], um),
    );
    const variaveis = Object.keys(guiao)
      .filter((nome) => !(nome in esquema) && !DO_MOTOR.has(nome))
      .flatMap((nome) => linhasDe(`guiao.${nome}`, guiao[nome]));
    return [...props, ...this.comOsNos(guiao, "guiao.", variaveis)];
  }

  /**
   * Junta o número do nó às variáveis que guardam um.
   * @param {object} dono
   * @param {string} antes O que o caminho tem antes do nome da variável.
   * @param {Linha[]} linhas
   */
  comOsNos(dono, antes, linhas) {
    for (const linha of linhas) {
      const valor = dono[linha.caminho.slice(antes.length)];
      if (linha.tipo === "ver" && typeof valor?._entrarNa === "function")
        linha.no = this.numeroDe(valor);
    }
    return linhas;
  }

  // ---------- mudar ----------

  /**
   * Muda um valor no jogo que está a correr. A cena e o guião, em ficheiro, ficam como estão.
   * @param {number | string} qual
   * @param {string} caminho "pos", "guiao.vida" ou "guiao.estado.vida".
   * @param {any} valor
   * @returns {Promise<string>} Como ficou, por escrito.
   */
  async mudar(qual, caminho, valor) {
    const no = this.exigir(qual);
    if (caminho in esquemaDe(no.constructor)) await this.mudarPropriedade(no, caminho, valor);
    else this.mudarVariavel(no, caminho, valor);
    return resumir(this.seguir(no, caminho).valor);
  }

  /**
   * @param {object} no
   * @param {string} nome
   * @param {any} valor
   */
  async mudarPropriedade(no, nome, valor) {
    const { opcoes } = esquemaDe(no.constructor)[nome];
    if (opcoes && !opcoes.includes(valor))
      throw new Error(`«${nome}» só pode ser: ${opcoes.join(", ")}`);
    const antes = no[nome];
    const novo = converter(antes, valor, nome);
    const tipo = tipoDoNo(no);
    // um modelo ou uma textura que o jogo ainda não leu
    if (TIPOS.has(tipo))
      await this.arvore.cenas.preparar({ tipo, props: { [nome]: novo } }, [], null);
    if (no.libertado) throw new Error("esse nó já saiu do jogo");
    try {
      no.definir(nome, novo);
    } catch (erro) {
      no.definir(nome, antes);
      throw erro;
    }
  }

  /**
   * @param {object} no
   * @param {string} caminho
   * @param {any} valor
   */
  mudarVariavel(no, caminho, valor) {
    const { dono, nome, valor: antes } = this.seguir(no, caminho);
    const novo = converter(antes, valor, caminho);
    // um Float32Array continua a ser o mesmo: pode estar noutras mãos
    if (ArrayBuffer.isView(antes)) antes.set(novo);
    else dono[nome] = novo;
  }

  /**
   * Segue "guiao.estado.vida" a partir do nó.
   * @param {object} no
   * @param {string} caminho
   * @returns {{ dono: object, nome: string, valor: any }}
   */
  seguir(no, caminho) {
    const partes = caminho.split(".");
    const nome = partes.pop();
    let dono = no;
    for (const parte of partes) dono = dono?.[parte];
    if (dono && typeof dono === "object" && nome in dono) return { dono, nome, valor: dono[nome] };
    const { props, doGuiao, variaveis } = this.ler(this.numeroDe(no));
    const nomes = [...doGuiao, ...variaveis, ...props].map((linha) => linha.caminho);
    throw new Error(
      `«${no.nome}» não tem «${caminho}». Tem: ${nomes.slice(0, MAIS_NOMES).join(", ")}`,
    );
  }

  // ---------- por escrito, para a IA ----------

  /**
   * Um nó numas poucas linhas: o que é diferente do costume, e tudo o que o guião guarda.
   * @param {number | string} qual
   * @param {string[]} [campos] Só estes: ["pos", "guiao.vida"].
   * @returns {string}
   */
  contar(qual, campos = []) {
    const no = this.exigir(qual);
    if (campos.length)
      return campos.map((nome) => `${nome} ${resumir(this.seguir(no, nome).valor)}`).join(", ");
    const ficha = this.ler(this.numeroDe(no));
    const esquema = esquemaDe(no.constructor);
    const mudadas = ficha.props.filter(
      ({ caminho }) => JSON.stringify(no[caminho]) !== JSON.stringify(esquema[caminho].valor),
    );
    const porEscrito = (linhas) =>
      linhas.map(({ caminho, texto }) => `${caminho.replace(/^guiao\./, "")} ${texto}`).join(", ");
    const filhos = no.filhos.map((filho) => filho.nome);
    const sobra = filhos.length > MAIS_NOMES ? `, … (${filhos.length})` : "";
    return [
      `${ficha.caminho} (${ficha.tipo})${ficha.desligado ? ", DESLIGADO" : ""}: ${porEscrito(mudadas)}`,
      ficha.guiao && `  guião ${ficha.guiao}: ${porEscrito(ficha.doGuiao) || "sem variáveis"}`,
      filhos.length && `  filhos: ${filhos.slice(0, MAIS_NOMES).join(", ")}${sobra}`,
    ]
      .filter(Boolean)
      .join("\n");
  }

  /** O erro que parou o jogo e os valores do nó dele. "" se não há erro. */
  contarErro() {
    const { erro } = this;
    if (!erro) return "";
    const valores = erro.no && this.achar(erro.no) ? `\n${this.contar(erro.no)}` : "";
    return `O jogo parou num erro, no passo ${this.estado.passo}: ${erro.mensagem}${valores}`;
  }
}

/** @type {Depurador | null} O desta página: há um só jogo em cada uma. */
let desta = null;

/**
 * O depurador do jogo que corre nesta página. A partir daqui, um erro num «await» de um guião também pára o jogo.
 * @returns {Depurador}
 */
export function depuradorDaPagina() {
  const jogo = globalThis.__motor;
  if (!jogo) throw new Error("o jogo ainda não abriu");
  const arvore = jogo.arvore ?? null;
  if (desta?.jogo !== jogo || desta.arvore !== arvore) desta = new Depurador(jogo, arvore);
  jogo.relogio.vigiado = true;
  return desta;
}
