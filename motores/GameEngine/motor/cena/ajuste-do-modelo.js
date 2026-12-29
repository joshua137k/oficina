// A base dos nós que mexem nos ossos de um Modelo depois da animação: pés no chão, mão que agarra, cabeça que olha.
import { compor } from "../core/mat.js";
import { ossosDe } from "../r3d/ossos.js";
import { inversa } from "./contas.js";
import { NoCena, P } from "./no3d.js";

/** Segundos que demora a ligar-se ou a desligar-se, para o corpo não dar um salto. */
const TRANSICAO = 0.2;

/** O nó é um Modelo (ou outro que faça as vezes dele)? @param {object} no */
const eModelo = (no) => "modelo" in no && typeof no.tocar === "function";

/**
 * Os nomes escritos numa propriedade de texto, separados por vírgulas.
 * @param {string} texto
 * @returns {string[]}
 */
export function nomesDoTexto(texto) {
  const nomes = String(texto ?? "").split(",");
  return nomes.map((nome) => nome.trim()).filter(Boolean);
}

/** Quem redefine isto escreve preparar() e mexer(). Só gasta tempo enquanto está ligado. */
export class AjusteDoModelo extends NoCena {
  static marca = "animador";
  static folha = true;
  static props = {
    modelo: P.no({
      grupo: "Ossos",
      dica: "O Modelo em que mexe. Vazio: o pai, ou o primeiro Modelo que houver dentro dele.",
    }),
    ligado: P.sim(true, {
      grupo: "Ossos",
      dica: "Desligado, fica só a animação, e não gasta nada.",
    }),
    peso: P.numero(1, {
      grupo: "Ossos",
      min: 0,
      max: 1,
      passo: 0.05,
      dica: "0 fica a animação, 1 manda este nó.",
    }),
  };
  /** Por que ordem mexem os que estão no mesmo modelo: os de número mais baixo primeiro. */
  static ordem = 10;
  /** Também se vê no editor, sem o jogo a correr? */
  static noEditor = true;

  construir() {
    /** @type {number} Lido pelo modelo: ver Modelo.juntarAjuste(). */
    this.ordem = this.constructor.ordem;
    /** @type {import("./modelo.js").Modelo | null} O nó Modelo onde está a mexer. */
    this._dono = null;
    /** @type {import("../r3d/modelo.js").Modelo | null} */
    this._emQual = null;
    /** @type {import("../r3d/ossos.js").Ossos | null} */
    this._ossos = null;
    /** @type {string} Porque é que não consegue mexer neste modelo. */
    this._erro = "";
    /** @type {number} Quanto conta agora, a caminho de «peso». */
    this._quanto = 0;
    /** @type {number} O tempo que passou desde a última vez que mexeu nos ossos. */
    this._passou = 0;
  }
  desconstruir() {
    this._largar();
  }

  /** O nó Modelo em que este mexe. */
  get alvoDoModelo() {
    if (this.modelo) return this.obter(this.modelo);
    return eModelo(this.pai) ? this.pai : this.pai?.encontrar(eModelo);
  }
  /** O Personagem que leva o modelo, se houver um. */
  get personagem() {
    let no = this._dono;
    while (no && !no.aAndarA) no = no.pai;
    return no ?? null;
  }

  /** Prepara o que só depende do esqueleto. Um erro aqui diz o que falta no modelo. */
  preparar() {}
  /**
   * Mexe em modelo._mundo.
   * @param {import("../r3d/modelo.js").Modelo} modelo
   * @param {number} dt O tempo que passou. 0 se já mexeu neste fotograma: o resultado tem de ser o mesmo.
   */
  mexer(modelo, dt) {}
  /** Deve estar a contar agora? Para redefinir. @returns {boolean} */
  _quer() {
    return this.ligado && !this._dono?.emQueda;
  }

  _largar() {
    this._emQual?.tirarAjuste(this);
    this._emQual = null;
    this._quanto = 0;
  }

  /** Acha o modelo. Ele muda quando o Modelo se refaz. @returns {boolean} Pode mexer nele? */
  _achar() {
    const dono = this.alvoDoModelo;
    const modelo = dono?.modelo?.gltf ? dono.modelo : null;
    if (modelo === this._emQual) return !!modelo && !this._erro;
    this._largar();
    this._dono = dono;
    this._emQual = modelo;
    this._erro = "";
    if (!modelo) return false;
    this._ossos = ossosDe(modelo.gltf);
    try {
      this.preparar();
    } catch (erro) {
      this._erro = erro.message;
      console.error(`${this.caminho}: ${erro.message}`);
    }
    return !this._erro;
  }

  /** @param {number} dt */
  desenhar(dt) {
    if (this.editor && !this.constructor.noEditor) return;
    if (!this._emQual && !this.ligado) return;
    if (!this._achar()) return;
    const para = this._quer() ? this.peso : 0;
    const passo = this.editor ? 1 : dt / TRANSICAO;
    const falta = para - this._quanto;
    this._quanto += Math.max(-passo, Math.min(passo, falta));
    this._passou += dt;
    if (this._quanto > 0) this._emQual.juntarAjuste(this);
    else this._emQual.tirarAjuste(this);
  }

  /** Chamado pelo modelo, com a pose da animação já feita. @param {import("../r3d/modelo.js").Modelo} modelo */
  ajustar(modelo) {
    const dt = this._passou;
    this._passou = 0;
    if (this._quanto > 0) this.mexer(modelo, dt);
  }
  /** Começa do princípio: o que estava a ser alisado perde-se. Para quando a personagem muda de sítio. */
  recomecar() {}
}

/**
 * O lugar de um modelo no mundo, e o caminho de volta.
 * @param {import("../r3d/modelo.js").Modelo} modelo
 * @returns {{ noMundo: Float32Array, noModelo: Float32Array, tamanho: number }}
 */
export function lugarDoModelo(modelo) {
  const noMundo = compor(new Float32Array(16), modelo._p, modelo._q, modelo._e);
  return { noMundo, noModelo: inversa(noMundo), tamanho: Math.abs(modelo._e[1]) || 1 };
}

/**
 * Uma direção do mundo no espaço do modelo, com a medida 1.
 * @param {Float32Array} matriz
 * @param {number[]} direcao
 */
export function virarDirecao(matriz, [x, y, z]) {
  const saida = [0, 1, 2].map((e) => matriz[e] * x + matriz[4 + e] * y + matriz[8 + e] * z);
  const medida = Math.hypot(...saida) || 1;
  return saida.map((valor) => valor / medida);
}
