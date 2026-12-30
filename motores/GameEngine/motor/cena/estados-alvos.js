// O que uma ArvoreDeAnimacao anima: um Modelo, um SpriteAnimado2D ou um Animador.
// Cada um tem aqui um adaptador com os mesmos métodos. A árvore fala com o adaptador e não precisa de saber qual é.
import { Animador } from "./animador.js";
import { animacoesDoGrafo } from "./estados-validar.js";
import { SpriteAnimado2D } from "./sprite2d-animado.js";

/**
 * @typedef {object} ComoToca
 * @property {boolean} [ciclo] O do estado. Sem ele, cada alvo sabe o que faz.
 * @property {number} fade Segundos de passagem.
 * @property {number} velocidade
 */
/** @typedef {string | Record<string, number> | null} OQueToca Uma animação, várias com pesos, ou nada. */
/** @typedef {{ nome: string, ossos?: string[], peso?: number }} CamadaDoGrafo */

/**
 * A animação com mais peso. Num empate fica a de agora.
 * @param {Record<string, number>} pesos
 * @param {string} [agora]
 */
function maiorPeso(pesos, agora) {
  let melhor = agora in pesos ? agora : Object.keys(pesos)[0];
  for (const nome of Object.keys(pesos)) if (pesos[nome] > pesos[melhor]) melhor = nome;
  return melhor;
}

/** O que os três adaptadores têm em comum. */
class Alvo {
  /** Tem camadas por cima da primeira? */
  static comCamadas = false;

  /** Muda quando o nó se monta outra vez, e a árvore recomeça. null: ainda não está pronto. @param {object} no */
  static montagemDe(no) {
    return no._montagem ?? no;
  }

  /** @param {object} no @param {object} grafo */
  constructor(no, grafo) {
    this.no = no;
    this.grafo = grafo;
  }

  /** O nó mudou de dono: o que a árvore lhe pôs por cima sai. */
  largar() {}

  /** Diz uma vez o que o grafo pede e este nó não tem. @returns {string} */
  get falta() {
    const ha = Object.keys(this.no.animacoes ?? {});
    const faltam = animacoesDoGrafo(this.grafo).filter((nome) => !ha.includes(nome));
    if (!faltam.length) return "";
    const pedidas = faltam.map((nome) => `«${nome}»`).join(", ");
    return `«${this.no.caminho}» não tem a animação ${pedidas}. Há: ${ha.join(", ") || "nenhuma"}`;
  }
}

/** Um Modelo com esqueleto: mistura as poses dos ossos e aceita camadas. */
class AlvoModelo extends Alvo {
  static comCamadas = true;
  static serve = (no) => "modelo" in no && !!no.tocar;
  static montagemDe = (no) => no.modelo;

  constructor(no, grafo) {
    super(no, grafo);
    this.modelo = no.modelo;
  }
  /** O próprio modelo diz o que lhe falta, quando se entra no estado. */
  get falta() {
    return "";
  }

  /** @param {number} qual @returns {import("../r3d/leitor.js").Leitor | undefined} */
  _leitor(qual) {
    if (qual === 0) return this.modelo.leitor;
    return this.modelo.camadas.get(this.grafo.camadas[qual].nome)?.leitor;
  }

  /** @param {number} qual A camada. @param {OQueToca} oque @param {ComoToca} como */
  tocar(qual, oque, { ciclo = true, ...como }) {
    const opcoes = { ciclo, reiniciar: true, ...como };
    if (qual > 0) {
      const { nome, ossos, peso = 1 } = this.grafo.camadas[qual];
      this.modelo.camada(oque, { ...opcoes, ossos, peso, qual: nome });
    } else if (oque && typeof oque === "object") this.modelo.misturar(oque, opcoes);
    else this.modelo.tocar(oque, opcoes);
  }
  /** @param {number} qual */
  acabou(qual) {
    return !!this._leitor(qual)?.acabou;
  }
  /** @param {number} qual @param {Record<string, number> | null} pesos @param {number} velocidade */
  acertar(qual, pesos, velocidade) {
    const leitor = this._leitor(qual);
    if (!leitor) return;
    if (pesos) leitor.misturar(pesos);
    leitor.velocidade = velocidade;
  }
  largar() {
    for (const { nome } of this.grafo.camadas?.slice(1) ?? []) this.modelo.camada(null, { qual: nome });
  }
}

/** Uma folha de quadros: não se misturam imagens, por isso uma mistura mostra a animação com mais peso. */
class AlvoSprite extends Alvo {
  static serve = (no) => no instanceof SpriteAnimado2D;

  /** @param {number} _ @param {OQueToca} oque @param {ComoToca} como */
  tocar(_, oque, { ciclo, velocidade }) {
    if (!oque) return void this.no.parar();
    const eMistura = typeof oque === "object";
    const nome = eMistura ? maiorPeso(oque) : oque;
    this.no.tocar(nome, { reiniciar: true, ciclo: eMistura ? true : ciclo, velocidade });
  }
  acabou() {
    return this.no.terminou;
  }
  /** @param {number} _ @param {Record<string, number> | null} pesos @param {number} velocidade */
  acertar(_, pesos, velocidade) {
    const { aTocar, fase } = this.no;
    const nome = pesos ? maiorPeso(pesos, aTocar) : aTocar;
    // ao trocar dentro da mistura, a fase passa para a outra: o pé que ia à frente continua à frente
    if (nome !== aTocar) this.no.tocar(nome, { ciclo: true, velocidade, fase });
    else this.no.mudarRitmo(velocidade);
  }
}

/** Uma linha do tempo: mistura os valores das propriedades. Serve para bonecos por peças, portas, luzes e interface. */
class AlvoAnimador extends Alvo {
  static serve = (no) => no instanceof Animador;

  constructor(no, grafo) {
    super(no, grafo);
    no.guardarRepouso(animacoesDoGrafo(grafo));
  }

  /** Sem as que não existem: já se disse que faltam. @param {Record<string, number>} pesos */
  _soAsQueHa(pesos) {
    const nomes = Object.keys(pesos).filter((nome) => nome in this.no.animacoes);
    return nomes.length ? Object.fromEntries(nomes.map((nome) => [nome, pesos[nome]])) : null;
  }

  /** @param {number} _ @param {OQueToca} oque @param {ComoToca} como */
  tocar(_, oque, { ciclo, ...como }) {
    if (!oque) return void this.no.parar();
    const opcoes = { ...como, reiniciar: true, repouso: true };
    if (typeof oque === "object") {
      const pesos = this._soAsQueHa(oque);
      if (pesos) this.no.misturar(pesos, { ...opcoes, ciclo: true });
    } else if (oque in this.no.animacoes) this.no.tocar(oque, { ...opcoes, ciclo });
  }
  acabou() {
    return this.no.atual === null;
  }
  /** @param {number} _ @param {Record<string, number> | null} pesos @param {number} velocidade */
  acertar(_, pesos, velocidade) {
    if (this.no.pausado || this.acabou()) return;
    const ha = pesos && this._soAsQueHa(pesos);
    if (ha) this.no.misturar(ha, { velocidade, ciclo: true, repouso: true });
    else this.no.mudarRitmo(velocidade);
  }
}

/** Pela ordem em que se procuram: o primeiro tipo que houver é o que conta. */
const ALVOS = [AlvoModelo, AlvoSprite, AlvoAnimador];

/** O adaptador para um nó, ou undefined se não se pode animar. @param {object} no */
export const adaptadorDe = (no) => ALVOS.find((Tipo) => Tipo.serve(no));

/**
 * O que há para animar num nó e dentro dele: primeiro um Modelo, depois um SpriteAnimado2D, depois um Animador.
 * @param {object | null} pai
 * @returns {object | null}
 */
export function procurarAlvo(pai) {
  let achado = null;
  let ordem = ALVOS.length;
  /** @param {object} no */
  const ver = (no) => {
    const dele = ALVOS.findIndex((Tipo) => Tipo.serve(no));
    if (dele >= 0 && dele < ordem) {
      achado = no;
      ordem = dele;
    }
    for (const filho of no.filhos) {
      if (ordem === 0) return;
      ver(filho);
    }
  };
  if (pai) ver(pai);
  return achado;
}
