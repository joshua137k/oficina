// Cabelo: fios verdadeiros numa pessoa, com física. Vai dentro do Modelo, ou diz-se qual é.
import { NoCena, P } from "./no3d.js";
import { arDe } from "./ar.js";
import { corLinear } from "../core/mat.js";

/** @typedef {import("../r3d/cabelo-da-pessoa.js").CabeloDaPessoa} CabeloDaPessoa */
/** @typedef {import("../r3d/cabelo-da-pessoa.js").OpcoesDoCabelo} OpcoesDoCabelo */

/** O que passa tal e qual para o cabelo, com o mesmo nome. */
const IGUAIS = [
  "brilho",
  "grossura",
  "quantidade",
  "vento",
  "molhado",
  "amortecimento",
  "atrito",
  "queima",
  "parado",
  "video",
];
/** Só com a física ligada. */
const COM_FISICA = { so: { parado: [false] } };

export class Cabelo extends NoCena {
  static folha = true;
  static descricao =
    "Cabelo em fios verdadeiros numa pessoa: mexe-se com a cabeça e com o vento da cena, arde e molha-se. " +
    "Põe-se dentro do Modelo. Usa um ficheiro .fios. Ao longe e na qualidade «baixa» ficam as tiras do .glb.";
  static props = {
    ligado: P.sim(true, {
      grupo: "Cabelo",
      dica: "Desligado, a pessoa fica com o cabelo do .glb, e nada disto corre.",
    }),
    ficheiro: P.recurso("fios", { grupo: "Cabelo", rotulo: "Penteado" }),
    modelo: P.no({
      grupo: "Cabelo",
      rotulo: "Modelo",
      dica: "A pessoa que leva o cabelo. Vazio: o pai, ou o primeiro Modelo que houver dentro dele.",
    }),
    quantidade: P.numero(1, {
      grupo: "Cabelo",
      min: 0.05,
      max: 1,
      passo: 0.05,
      dica: "A parte dos fios que se desenha. Com menos, o cabelo fica mais ralo e custa menos.",
    }),
    grossura: P.numero(1, {
      grupo: "Cabelo",
      min: 0.2,
      max: 4,
      passo: 0.05,
      rotulo: "Grossura dos fios",
      dica: "Vezes a do penteado.",
    }),
    brilho: P.numero(1, { grupo: "Cor e brilho", min: 0, max: 3, passo: 0.05 }),
    outraCor: P.sim(false, {
      grupo: "Cor e brilho",
      rotulo: "Escolher a cor",
      dica: "Desligado, vale a cor que vem no penteado.",
    }),
    cor: P.cor("#3b2314", {
      grupo: "Cor e brilho",
      rotulo: "Cor da raiz",
      so: { outraCor: [true] },
    }),
    corDaPonta: P.cor("#6b4426", {
      grupo: "Cor e brilho",
      rotulo: "Cor da ponta",
      so: { outraCor: [true] },
    }),
    parado: P.sim(false, {
      grupo: "Física",
      rotulo: "Sem física",
      dica: "O cabelo vai com a cabeça, sem se mexer. Poupa o processador.",
    }),
    rigidez: P.numero(1, {
      grupo: "Física",
      min: 0,
      max: 5,
      passo: 0.05,
      dica: "Vezes a do penteado. Com mais, volta mais depressa ao lugar.",
      ...COM_FISICA,
    }),
    peso: P.numero(1, {
      grupo: "Física",
      min: 0.1,
      max: 5,
      passo: 0.05,
      dica: "Vezes o do penteado. Com mais, o vento leva-o menos.",
      ...COM_FISICA,
    }),
    vento: P.numero(1, {
      grupo: "Física",
      min: 0,
      max: 5,
      passo: 0.05,
      rotulo: "Liga ao vento",
      dica: "Segue os nós Vento da cena, e o ar quente dos nós Fogo. 0: não liga.",
      ...COM_FISICA,
    }),
    amortecimento: P.numero(1, {
      grupo: "Física",
      min: 0,
      max: 5,
      passo: 0.05,
      rotulo: "Sossega",
      dica: "Com mais, pára de balançar mais depressa.",
      ...COM_FISICA,
    }),
    atrito: P.numero(0.4, {
      grupo: "Física",
      min: 0,
      max: 1,
      passo: 0.05,
      dica: "Quanto se agarra aos ombros e às costas.",
      ...COM_FISICA,
    }),
    molhado: P.numero(0, {
      grupo: "Água e fogo",
      min: 0,
      max: 1,
      passo: 0.05,
      dica: "Molhado cai, junta-se, escurece e brilha mais.",
    }),
    queima: P.sim(false, {
      grupo: "Água e fogo",
      rotulo: "Arde",
      dica: "Perto de um nó Fogo, encolhe e fica em brasa. Num guião: refazer() devolve-o inteiro.",
      ...COM_FISICA,
    }),
    video: P.sim(false, {
      grupo: "Para vídeo",
      rotulo: "Tudo no máximo",
      dica: "Todos os fios, a qualquer distância. Para gravar, e não para jogar.",
    }),
  };

  static recursos = ({ ficheiro }) => [ficheiro].filter(Boolean);

  /**
   * @param {string} [nome]
   * @param {object | null} [props]
   */
  constructor(nome, props) {
    super(nome, props);
    /** @type {CabeloDaPessoa | null} */
    this.cabelo = null;
    /** @type {import("../r3d/modelo.js").Modelo | null} O modelo onde já se tentou pôr. */
    this._visto = null;
  }

  /** O nó Modelo que leva este cabelo. */
  get alvo() {
    if (this.modelo) return this.obter(this.modelo);
    const eModelo = (no) => "modelo" in no && !!no.tocar;
    return eModelo(this.pai) ? this.pai : this.pai?.encontrar(eModelo);
  }

  construir() {
    this._seguirModelo();
  }
  desconstruir() {
    this.cabelo?.remover();
    this.cabelo = null;
    this._visto = null;
  }
  /**
   * O Modelo refaz-se quando se muda o ficheiro ou um material: o cabelo passa para o novo.
   * @param {number} dt
   * @param {number} alfa
   */
  _desenho(dt, alfa) {
    this._seguirModelo();
    super._desenho(dt, alfa);
  }
  _seguirModelo() {
    const modelo = (this.ligado && this.ficheiro && this.alvo?.modelo) || null;
    if (modelo === this._visto) return;
    this.desconstruir();
    this._visto = modelo;
    if (!modelo) return;
    const { render, recursos } = this.jogo;
    try {
      const penteado = recursos.get(this.ficheiro);
      const opcoes = { ar: arDe(this.arvore), ...this._opcoes(penteado) };
      this.cabelo = render.cabelos.juntar(modelo, penteado, opcoes);
    } catch (erro) {
      // um penteado de outra pessoa não pode parar a cena: ela fica com o cabelo do .glb
      console.warn(`${this.caminho}: ${erro.message}`);
    }
  }

  /**
   * @param {import("../r3d/fios-ficheiro.js").Penteado} penteado
   * @returns {OpcoesDoCabelo}
   */
  _opcoes({ fisica }) {
    const opcoes = Object.fromEntries(IGUAIS.map((nome) => [nome, this[nome]]));
    return {
      ...opcoes,
      cor: this.outraCor ? corLinear(this.cor) : null,
      corDaPonta: this.outraCor ? corLinear(this.corDaPonta) : null,
      rigidez: Math.min(1, fisica.rigidez * this.rigidez),
      peso: fisica.peso * this.peso,
    };
  }
  /** @param {string} nome */
  _mudarLeve(nome) {
    if (["ligado", "ficheiro", "modelo"].includes(nome)) return false;
    if (this.cabelo) this.cabelo.mudar(this._opcoes(this.cabelo.repouso.penteado));
    return true;
  }

  /** O cabelo que ardeu volta a estar inteiro. */
  refazer() {
    this.cabelo?.fisica.fogo.refazer();
  }
}
