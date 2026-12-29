// OlharPara: a cabeça de um Modelo vira-se para um alvo, até onde um pescoço dá, e volta quando ele sai da vista.
import { juntarRotacoes, rodarVetor, rotacaoContraria, somar, tirar } from "../core/vetores.js";
import { corpoHumano } from "../r3d/corpo-humano.js";
import { angulosDe, virarCabeca } from "../r3d/ik.js";
import { lugarDe, rotacaoDe } from "../r3d/ossos.js";
import { AjusteDoModelo, lugarDoModelo, nomesDoTexto } from "./ajuste-do-modelo.js";
import { ponto } from "./contas.js";
import { P } from "./no3d.js";
import { frenteDoCorpo } from "./ragdoll-plano.js";

/** @typedef {import("../core/vetores.js").Vetor} Vetor */

const GRAU = Math.PI / 180;
/** O pescoço dá esta parte da volta, e a cabeça o resto. */
const DO_PESCOCO = 0.45;
/** Desiste do alvo quando ele passa isto para lá do limite, e volta a ele quando fica a menos do segundo. */
const DESISTE = 35 * GRAU;
const VOLTA_A_OLHAR = 12 * GRAU;
/** Trava a chegar ao sítio, em vez de parar de repente. */
const A_CHEGAR = 9;
/** Num Personagem olha-se para a cara, não para os pés. */
const ALTURA_DA_CARA = 0.9;

/** @param {number} valor @param {number} de @param {number} ate */
const dentro = (valor, de, ate) => Math.max(de, Math.min(ate, valor));

export class OlharPara extends AjusteDoModelo {
  static descricao =
    "A cabeça de um Modelo olha para um alvo, por cima da animação, sem passar do que um pescoço dá. " +
    "Põe-no dentro do Modelo. Num guião: olhar.olhar(no ou [x, y, z]) e olhar.desviar().";
  static ordem = 20;
  static props = {
    alvo: P.no({
      grupo: "Olhar",
      dica: "O nó para onde olha. Vazio: nada, até um guião chamar olhar().",
    }),
    desvio: P.vetor([0, 0, 0], {
      grupo: "Olhar",
      unidade: "m",
      dica: "Para onde, a contar da origem do alvo. A zeros, num Personagem olha para a cara.",
    }),
    virar: P.numero(70, {
      grupo: "Limites",
      min: 0,
      max: 180,
      passo: 1,
      unidade: "°",
      rotulo: "Vira até",
      dica: "Para cada lado, a contar do peito.",
    }),
    levantar: P.numero(35, {
      grupo: "Limites",
      min: 0,
      max: 90,
      passo: 1,
      unidade: "°",
      rotulo: "Levanta até",
    }),
    baixar: P.numero(40, {
      grupo: "Limites",
      min: 0,
      max: 90,
      passo: 1,
      unidade: "°",
      rotulo: "Baixa até",
    }),
    rapidez: P.numero(260, {
      grupo: "Limites",
      min: 1,
      max: 3000,
      passo: 10,
      unidade: "°/s",
    }),
    ossos: P.texto("", {
      grupo: "Olhar",
      dica:
        "Vazio: o pescoço e a cabeça. Senão, os nomes de baixo para cima, com a cabeça no fim: " +
        "«spine_03, neck_01, head». Cada um dá uma parte da volta.",
    }),
  };

  construir() {
    super.construir();
    /** @type {object | Vetor | null} */
    this._pedido = null;
    /** @type {[number, number] | null} Para onde está a olhar, em radianos, a contar do peito. */
    this._angulos = null;
    /** @type {Vetor} Quanto a cabeça saiu do sítio por o pescoço se virar. */
    this._desviou = [0, 0, 0];
    /** @type {boolean} O alvo está fora da vista. */
    this._desistiu = false;
  }
  /** @param {string} nome */
  _mudarLeve(nome) {
    return ["ligado", "peso", "alvo", "desvio", "virar", "levantar", "baixar", "rapidez"].includes(
      nome,
    );
  }

  preparar() {
    const ossos = this._ossos;
    const { pescoco, cabeca } = corpoHumano(ossos);
    const nomes = nomesDoTexto(this.ossos);
    const nos = nomes.length
      ? nomes.map((nome) => ossos.indice(nome))
      : [pescoco, cabeca].filter((no) => no !== undefined);
    if (!nos.length || nos.includes(-1) || (!nomes.length && cabeca === undefined))
      throw new Error(
        "não encontrei a cabeça deste modelo. Escreve em «Ossos» o pescoço e a cabeça",
      );
    /** @type {{ no: number, ate: number }[]} */
    this._cadeia = nos.map((no, qual) => {
      const daPessoa = !nomes.length && nos.length === 2 && qual === 0;
      return { no, ate: daPessoa ? DO_PESCOCO : (qual + 1) / nos.length };
    });
    /** @type {number} O que não vira: o peito. */
    this._peito = Math.max(0, ossos.nos[nos[0]].pai);
    /** @type {Vetor} */
    this._frente = frenteDoCorpo(ossos);
  }

  /** Olha para um nó ou para um ponto do mundo. @param {object | Vetor} alvo */
  olhar(alvo) {
    this._pedido = alvo;
    return this;
  }
  /** Deixa de olhar: a cabeça volta à animação. */
  desviar() {
    this._pedido = null;
    this.definir("alvo", "");
    return this;
  }
  /** O ponto para onde olha, no mundo, ou null. @returns {Vetor | null} */
  get sitio() {
    const alvo = this._pedido ?? (this.alvo ? this.obter(this.alvo) : null);
    if (!alvo || alvo.libertado) return null;
    if (Array.isArray(alvo)) return alvo;
    const semDesvio = this.desvio.every((valor) => valor === 0);
    if (semDesvio && alvo.aAndarA)
      return ponto(alvo.matriz, [0, alvo.tamanho[1] * ALTURA_DA_CARA, 0]);
    return ponto(alvo.matriz, this.desvio);
  }
  _quer() {
    return super._quer() && !!this.sitio;
  }
  desenhar(dt) {
    super.desenhar(dt);
    if (this._quanto <= 0) this._angulos = null;
  }

  /** Quanto um osso rodou desde o repouso. @param {Float32Array} mundo @param {number} no */
  _rodou(mundo, no) {
    return juntarRotacoes(
      rotacaoDe(mundo, no),
      rotacaoContraria(rotacaoDe(this._ossos.repouso, no)),
    );
  }

  /** @param {import("../r3d/modelo.js").Modelo} modelo @param {number} dt */
  mexer(modelo, dt) {
    const mundo = modelo._mundo;
    const cabeca = this._cadeia.at(-1).no;
    const doPeito = this._rodou(mundo, this._peito);
    const eixos = {
      cima: rodarVetor(doPeito, [0, 1, 0]),
      frente: rodarVetor(doPeito, this._frente),
    };
    const daAnimacao = angulosDe(rodarVetor(this._rodou(mundo, cabeca), this._frente), eixos);
    const sitio = this.sitio;
    let para = daAnimacao;
    if (sitio) {
      const [x, y, z] = ponto(lugarDoModelo(modelo).noModelo, sitio);
      const [dx, dy, dz] = somar(lugarDe(mundo, cabeca), this._desviou);
      para = this._ateOndeDa(angulosDe([x - dx, y - dy, z - dz], eixos), daAnimacao);
    }
    this._angulos = this._aCaminho(this._angulos ?? daAnimacao, para, dt);
    const quanto = this._quanto;
    const fica = daAnimacao.map((de, qual) => de + (this._angulos[qual] - de) * quanto);
    const antes = lugarDe(mundo, cabeca);
    virarCabeca(mundo, this._ossos, this._cadeia, { de: daAnimacao, para: fica, eixos });
    if (dt > 0 || this.editor) this._desviou = tirar(lugarDe(mundo, cabeca), antes);
  }

  /** @param {[number, number]} alvo @param {[number, number]} daAnimacao @returns {[number, number]} */
  _ateOndeDa([vira, levanta], daAnimacao) {
    const passa = Math.abs(vira) - this.virar * GRAU;
    if (passa > DESISTE) this._desistiu = true;
    else if (passa < VOLTA_A_OLHAR) this._desistiu = false;
    if (this._desistiu) return daAnimacao;
    return [
      dentro(vira, -this.virar * GRAU, this.virar * GRAU),
      dentro(levanta, -this.baixar * GRAU, this.levantar * GRAU),
    ];
  }

  /** @param {[number, number]} de @param {[number, number]} para @param {number} dt */
  _aCaminho(de, para, dt) {
    if (this.editor) return para;
    const falta = [para[0] - de[0], para[1] - de[1]];
    const longe = Math.hypot(...falta);
    if (longe < 1e-5) return para;
    const passo = Math.min(this.rapidez * GRAU * dt, longe * (1 - Math.exp(-A_CHEGAR * dt)));
    return [de[0] + (falta[0] * passo) / longe, de[1] + (falta[1] * passo) / longe];
  }
}
