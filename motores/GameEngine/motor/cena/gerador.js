// Nós geradores: conteúdo criado por código a partir de uma semente.
// A cena guarda apenas os parâmetros (como tema, nível e semente); no editor os nós gerados veem-se na árvore só para leitura.
import { criarAcaso } from "../extras/acaso.js";
import { No } from "../nos/no.js";
import { No3D, P } from "./no3d.js";

const ALFABETO = "abcdefghjkmnpqrstuvwxyz23456789";

/** Gera uma semente curta e legível (ex.: "k4m9x2"). */
export function novaSemente(tamanho = 6) {
  let s = "";
  for (let i = 0; i < tamanho; i++) s += ALFABETO[(Math.random() * ALFABETO.length) | 0];
  return s;
}

/** Números com semente: rng() dá 0..1, e tem entre, inteiro, escolher, chance, baralhar e pesado, como criarAcaso (extras/acaso.js). */
export function criarRng(semente) {
  const a = criarAcaso(String(semente ?? ""));
  return Object.assign(() => a.n(), a);
}

function marcarGerado(no) {
  no._gerado = true;
  for (const f of no.filhos ?? []) marcarGerado(f);
}

/**
 * Nó base para conteúdo gerado por código (dungeons, cidades, salas).
 * Redefine gerar(semente, rng) numa subclasse, ou dá ao nó um guião com esse método. Pode ser async.
 * Junta filhos com this.juntar(...) ou devolve um nó ou uma lista. await this.criar({ tipo, props, filhos }) carrega os ficheiros e dá o nó.
 *
 * Só corre uma geração de cada vez: se a semente mudar a meio, a que está a correr acaba, deita-se fora e começa outra.
 * Num gerar() demorado, sai mais cedo com: if (this.velha) return;
 */
export class Gerador extends No3D {
  static gerador = true;
  static descricao =
    "Nó cujo conteúdo é gerado por código a partir de uma semente. No editor, os filhos gerados aparecem na árvore só para leitura.";
  static props = {
    semente: P.texto("a1", {
      grupo: "Gerador",
      rotulo: "Semente",
      dica: "A mesma semente gera sempre o mesmo resultado.",
    }),
  };
  static sinais = ["gerado"];

  constructor(nome = "Gerador", props = null) {
    super(nome, props);
    this.aGerar = false;
    /** O que está a ser gerado já não serve: a semente mudou ou o nó saiu. */
    this.velha = false;
    this._gerados = [];
    this._outraVez = false;
    this._promessaGerar = null;
  }

  /** Números a partir de uma semente (por omissão, a do nó). */
  rng(semente = this.semente) {
    return criarRng(semente);
  }

  /** Redefine nas subclasses, ou põe este método num guião ligado ao nó. */
  gerar(semente, rng) {
    if (typeof this.guiao?.gerar === "function") return this.guiao.gerar(semente, rng);
  }

  /** Cria nós a partir de uma descrição como a das cenas ({ tipo, nome, props, guiao, filhos } ou { cena }), já com os ficheiros lidos. Uma lista dá uma lista. */
  async criar(dados) {
    if (Array.isArray(dados)) return Promise.all(dados.map((d) => this.criar(d)));
    const { cenas } = this.arvore;
    await cenas.preparar(dados);
    return cenas.criar(dados);
  }

  construir() {
    this.regerar();
  }

  desconstruir() {
    this.velha = this.aGerar;
    this._outraVez = false;
    this._limpar();
    if (!this.aGerar) this._avisarGerador("pronto");
  }

  _limpar() {
    for (const n of this._gerados) if (!n.libertado) n._destruir();
    this._gerados = [];
  }

  _avisarGerador(estado, erro = null) {
    this.arvore?._aoGerador?.(this, estado, erro);
  }

  /** Volta a gerar com a semente de agora. Devolve uma promessa com os nós gerados. */
  regerar() {
    if (this.aGerar) {
      this.velha = this._outraVez = true;
      return this._promessaGerar;
    }
    this.separarMalhas();
    this._limpar();
    const fixos = new Set(this.filhos);
    this.aGerar = true;
    this.velha = false;
    this._avisarGerador("aGerar");
    let r;
    try {
      r = this.gerar(this.semente, criarRng(this.semente));
    } catch (e) {
      this._acabou(fixos, null, e);
      return Promise.resolve(this._gerados);
    }
    if (typeof r?.then !== "function") {
      this._acabou(fixos, r);
      return Promise.resolve(this._gerados);
    }
    const p = (this._promessaGerar = r
      .then(
        (x) => this._acabou(fixos, x),
        (e) => this._acabou(fixos, null, e),
      )
      .then(() => (this.aGerar ? this._promessaGerar : this._gerados)));
    // no arranque, o jogo só começa com isto pronto
    if (!this.editor && this.arvore && !this.arvore._aCorrer) this.arvore.esperarPor?.(p);
    return p;
  }

  _acabou(fixos, resultado, erro = null) {
    this.aGerar = false;
    const dados = (Array.isArray(resultado) ? resultado : [resultado]).filter(
      (n) => n instanceof No && !n.libertado,
    );
    const serve = !this.velha && !!this.arvore && !this.libertado;
    if (serve && !erro) for (const n of dados) if (!n.pai) this.juntar(n);
    // o que nasceu aqui dentro, também de uma geração que falhou ou que já não serve
    this._gerados = this.filhos.filter((f) => !fixos.has(f));
    if (!serve || erro) {
      for (const n of dados) if (!n.pai) n._destruir();
      this._limpar();
    }
    if (this._outraVez && this.arvore) {
      this._outraVez = false;
      this.regerar();
      return;
    }
    if (!serve) return;
    if (erro) {
      this._avisarGerador("erro", String(erro?.message ?? erro));
      if (this.editor) console.error(`Gerador «${this.nome}»:`, erro);
      else if (!this._falhou(erro, "gerar()")) throw erro;
      return;
    }
    this._gerados.forEach(marcarGerado);
    for (let n = this; n; n = n.pai)
      if (n.juntarNoJogo) {
        n._pedirJuntar?.();
        break;
      }
    this._avisarGerador("pronto");
    this.emitir("gerado", this._gerados);
  }
}
