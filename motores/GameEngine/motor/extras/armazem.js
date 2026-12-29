// Onde o progresso fica escrito. No browser: localStorage. Numa app compilada: ficheiros da app (AppBridge.fs).
// O localStorage de uma app do Windows depende da porta em que ela abriu: por isso não serve para guardar o progresso.
import { compilado } from "../core/erros.js";

const PASTA = "guardados/";
const FICHEIROS = ["progresso-a.json", "progresso-b.json"];
const VEZ = "motor#vez";
const PRIMEIRA_ESPERA = 5000;
const MAIOR_ESPERA = 60000;

/** Quanto se espera pelos ficheiros da app, em milissegundos. */
export const LIMITE = 4000;

const local = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

/** As gravações que estão no localStorage, por chave. */
const noLocal = () => {
  const guardado = local();
  const dados = new Map();
  for (let i = 0; guardado && i < guardado.length; i++) {
    const chave = guardado.key(i);
    if (chave.startsWith("motor:")) dados.set(chave, guardado.getItem(chave));
  }
  return dados;
};

/** O número da última gravação de que o localStorage tem cópia. */
const vezDoLocal = () => Number(local()?.getItem(VEZ)) || 0;

/**
 * O resultado da promessa, ou um erro se ela demorar de mais.
 * @template T
 * @param {Promise<T>} promessa
 * @param {number} limite Em milissegundos.
 * @returns {Promise<T>}
 */
async function comLimite(promessa, limite) {
  let relogio;
  const demais = new Promise((_, falhar) => {
    relogio = setTimeout(() => falhar(new Error("não responderam")), limite);
  });
  try {
    return await Promise.race([promessa, demais]);
  } finally {
    clearTimeout(relogio);
  }
}

/**
 * O que se usa de AppBridge.fs.
 * @typedef {object} FicheirosDaApp
 * @property {(ficheiro: string) => Promise<string | null>} read
 * @property {(ficheiro: string, texto: string) => Promise<unknown>} write
 */

class NoBrowser {
  /** @param {string} chave @returns {string | null} */
  ler(chave) {
    return local()?.getItem(chave) ?? null;
  }
  /** @param {string} chave @param {string} texto */
  escrever(chave, texto) {
    const guardado = local();
    if (!guardado) throw new Error("este browser não deixa gravar");
    guardado.setItem(chave, texto);
  }
  /** @param {string} chave */
  apagar(chave) {
    local()?.removeItem(chave);
  }
  chaves() {
    return [...noLocal().keys()];
  }
  async gravado() {
    return true;
  }
}

/**
 * Lê tudo ao arrancar e responde logo, da memória. Grava à vez em dois ficheiros: se a luz faltar a
 * meio, o outro está inteiro.
 * O localStorage leva uma cópia, porque é imediato: serve se a app fechar antes de o ficheiro ficar escrito.
 * Se os ficheiros não abrirem ou não gravarem, continua a tentar: o progresso acaba sempre no ficheiro.
 */
export class EmFicheiros {
  /** @type {Map<string, string>} */
  dados = new Map();
  /** @type {number} Sobe a cada mudança: diz qual das gravações é a mais nova. */
  vez = 0;
  /** @type {Set<(erro: Error) => void>} */
  aoFalhar = new Set();
  /** @type {boolean} */
  _aberto = false;
  /** @type {Set<string>} As chaves que o jogo escreveu ou apagou antes de os ficheiros abrirem. */
  _mexidas = new Set();
  /** @type {number} */
  _vezAoArrancar = 0;
  /** @type {number} O último ficheiro que ficou bem: 0 ou 1. */
  _qual = 1;
  /** @type {boolean} */
  _sujo = false;
  /** @type {Promise<boolean> | null} */
  _aGravar = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  _relogio = null;
  /** @type {number} Quanto se espera até à próxima tentativa, em milissegundos. */
  _espera = PRIMEIRA_ESPERA;
  /** @type {number} */
  _limite = LIMITE;

  /** @param {FicheirosDaApp} fs */
  constructor(fs) {
    this.fs = fs;
  }

  /**
   * Lê os ficheiros. Se não responderem, arranca com a cópia do localStorage e volta a tentar.
   * @param {number} [limite] Em milissegundos.
   */
  async abrir(limite = LIMITE) {
    this._limite = limite;
    try {
      this._comecar(await comLimite(this._lerFicheiros(), limite));
    } catch (erro) {
      console.warn(
        `os ficheiros da app ainda não abriram (${erro.message}): ` +
          "o progresso passa para lá assim que abrirem",
      );
      this.dados = noLocal();
      this.vez = this._vezAoArrancar = vezDoLocal();
      this._sujo = this.dados.size > 0;
      this._tentarMaisTarde();
    }
    return this;
  }

  /** A gravação mais nova dos dois ficheiros, e em qual está. Atira se nenhum deles se deixar ler. */
  async _lerFicheiros() {
    let melhor = null;
    let qual = 1;
    let falhas = 0;
    for (const [i, ficheiro] of FICHEIROS.entries()) {
      let texto = null;
      try {
        texto = await this.fs.read(PASTA + ficheiro);
      } catch (erro) {
        if (++falhas === FICHEIROS.length) throw erro;
      }
      try {
        const lido = JSON.parse(texto ?? "null");
        if (lido?.dados && lido.vez > (melhor?.vez ?? 0)) {
          melhor = lido;
          qual = i;
        }
      } catch {
        /* estragado: vale o outro */
      }
    }
    return { melhor, qual };
  }

  /** @param {{ melhor: { vez: number, dados: Record<string, string> } | null, qual: number }} lido */
  _comecar({ melhor, qual }) {
    this._qual = qual;
    this._aberto = true;
    const vez = vezDoLocal();
    if (melhor && vez <= melhor.vez) {
      this.dados = new Map(Object.entries(melhor.dados));
      this.vez = melhor.vez;
      return;
    }
    // primeira vez com ficheiros (vêm as gravações antigas), ou a app fechou antes de acabar de escrever
    this.dados = new Map([...Object.entries(melhor?.dados ?? {}), ...noLocal()]);
    this.vez = Math.max(vez, melhor?.vez ?? 0);
    if (this.dados.size) this._marcar();
  }

  /** Os ficheiros abriram com o jogo já a andar: junta o que lá estava ao que o jogo fez entretanto. */
  async _abrirTarde() {
    const { melhor, qual } = await comLimite(this._lerFicheiros(), this._limite);
    if (melhor && melhor.vez > this._vezAoArrancar) {
      // o jogo arrancou sem ver esta gravação: fica uma cópia dela antes de se escrever por cima
      const copia = `${PASTA}nao-visto-${melhor.vez}.json`;
      await comLimite(this.fs.write(copia, JSON.stringify(melhor)), this._limite);
      const juntos = new Map(Object.entries(melhor.dados));
      for (const chave of this._mexidas) {
        if (this.dados.has(chave)) juntos.set(chave, this.dados.get(chave));
        else juntos.delete(chave);
      }
      this.dados = juntos;
      this.vez = Math.max(this.vez, melhor.vez);
    }
    this._qual = qual;
    this._aberto = true;
    this._mexidas.clear();
    this._marcar();
  }

  _tentarMaisTarde() {
    if (this._relogio) return;
    this._relogio = setTimeout(async () => {
      this._relogio = null;
      try {
        if (!this._aberto) await this._abrirTarde();
        else if (this._sujo) this._comecarAGravar();
      } catch {
        this._tentarMaisTarde();
      }
    }, this._espera);
    this._espera = Math.min(this._espera * 2, MAIOR_ESPERA);
  }

  /** @param {string} chave @returns {string | null} */
  ler(chave) {
    return this.dados.get(chave) ?? null;
  }
  /** @param {string} chave @param {string} texto */
  escrever(chave, texto) {
    this.dados.set(chave, texto);
    this._marcar(chave, texto);
  }
  /** @param {string} chave */
  apagar(chave) {
    if (this.dados.delete(chave)) this._marcar(chave, null);
  }
  chaves() {
    return [...this.dados.keys()];
  }

  /**
   * Há coisas por gravar.
   * @param {string} [chave] A que mudou.
   * @param {string | null} [texto] O valor novo. null: foi apagada.
   */
  _marcar(chave, texto) {
    this.vez++;
    const guardado = local();
    try {
      if (chave && texto === null) guardado?.removeItem(chave);
      else if (chave) guardado?.setItem(chave, texto);
      guardado?.setItem(VEZ, String(this.vez));
    } catch {
      guardado?.removeItem(chave); /* não coube: vale o ficheiro */
    }
    this._sujo = true;
    if (this._aberto) this._comecarAGravar();
    else if (chave) this._mexidas.add(chave);
  }

  _comecarAGravar() {
    this._aGravar ??= Promise.resolve().then(() => this._gravar());
  }

  async _gravar() {
    let certo = true;
    try {
      while (this._sujo) {
        this._sujo = false;
        const outro = 1 - this._qual;
        const texto = JSON.stringify({ vez: this.vez, dados: Object.fromEntries(this.dados) });
        await this.fs.write(PASTA + FICHEIROS[outro], texto);
        this._qual = outro;
        this._espera = PRIMEIRA_ESPERA;
      }
    } catch (erro) {
      certo = false;
      this._sujo = true;
      for (const avisar of this.aoFalhar) avisar(erro);
      this._tentarMaisTarde();
    }
    this._aGravar = null;
    return certo;
  }

  /** Espera pelo disco. true se está lá tudo o que se escreveu. */
  async gravado() {
    return this._aGravar ? await this._aGravar : !this._sujo;
  }
}

/**
 * O armazém desta aplicação. Espera-se por ele uma vez, quando o motor é importado: depois, ler e
 * escrever é imediato.
 */
export async function abrirArmazem() {
  const fs = compilado() && globalThis.AppBridge?.fs;
  return fs ? new EmFicheiros(fs).abrir() : new NoBrowser();
}
