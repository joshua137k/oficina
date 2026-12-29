// MaoAgarra: uma mão de um Modelo vai a um ponto e fica lá: um volante, um corrimão, a pega de uma porta.
import {
  anguloEntre,
  cruzar,
  distanciaEntre,
  entre,
  escalar,
  esticar,
  juntarRotacoes,
  rodarVetor,
  rotacaoContraria,
  somar,
  tirar,
} from "../core/vetores.js";
import { corpoHumano } from "../r3d/corpo-humano.js";
import { dobrarMembro } from "../r3d/ik.js";
import { lugarDe, rotacaoDe } from "../r3d/ossos.js";
import { AjusteDoModelo, lugarDoModelo, nomesDoTexto } from "./ajuste-do-modelo.js";
import { ponto } from "./contas.js";
import { P } from "./no3d.js";
import { frenteDoCorpo } from "./ragdoll-plano.js";

/** @typedef {import("../core/vetores.js").Vetor} Vetor */

/** A palma fica a meio entre o pulso e a raiz dos dedos. */
const PALMA = 0.6;
/** Entre estas partes do braço esticado, a mão vai desistindo de um alvo que está longe. */
const ALCANCE = [1.02, 1.25];
/** E entre estes ângulos (graus, a contar da frente), de um que está atrás das costas. */
const ATRAS = [115, 140];
/** A palma só acerta à segunda ou à terceira: ao mexer o antebraço, a mão roda. */
const TENTATIVAS = 4;
const RAPIDEZ_A_DESISTIR = 6;
const RAPIDEZ_A_TROCAR = 9;
const GRAU = Math.PI / 180;

/** @param {number} valor @param {number[]} limites @returns {number} 1 antes do primeiro, 0 depois do segundo. */
const ateAcabar = (valor, [de, ate]) => 1 - Math.max(0, Math.min(1, (valor - de) / (ate - de)));

export class MaoAgarra extends AjusteDoModelo {
  static descricao =
    "Leva uma mão de um Modelo a um ponto, por cima da animação: segurar um volante, um corrimão, uma arma a duas " +
    "mãos. Põe-no dentro do Modelo, um por mão. Num guião: mao.agarrar(no ou [x, y, z]) e mao.largar().";
  static ordem = 30;
  static props = {
    mao: P.opcao("direita", ["direita", "esquerda"], { grupo: "Mão", rotulo: "Mão" }),
    alvo: P.no({
      grupo: "Mão",
      dica: "O nó que ela agarra. Vazio: nada, até um guião chamar agarrar().",
    }),
    desvio: P.vetor([0, 0, 0], {
      grupo: "Mão",
      passo: 0.01,
      unidade: "m",
      dica: "Onde se agarra, a contar da origem do alvo e virado com ele.",
    }),
    larga: P.sim(true, {
      grupo: "Mão",
      rotulo: "Larga o que não alcança",
      dica: "O que está longe de mais ou atrás das costas não se agarra: o braço volta à animação.",
    }),
    ossos: P.texto("", {
      grupo: "Mão",
      dica: "Vazio: o braço de uma pessoa. Senão, três nomes: «braço, antebraço, mão». Serve para uma pata.",
    }),
  };

  construir() {
    super.construir();
    /** @type {object | Vetor | null} O que um guião mandou agarrar. */
    this._pedido = null;
    /** @type {Vetor | null} O último ponto agarrado, no mundo. */
    this._ultimo = null;
    /** @type {Vetor} De um alvo para o outro a mão vai, não salta. */
    this._resto = [0, 0, 0];
    /** @type {number} 1 alcança, 0 desistiu. */
    this._alcanca = 0;
    /** @type {boolean} Acabou de receber outro alvo. */
    this._trocou = false;
  }
  /** @param {string} nome */
  _mudarLeve(nome) {
    return ["ligado", "peso", "alvo", "desvio", "larga"].includes(nome);
  }

  preparar() {
    const ossos = this._ossos;
    const pessoa = corpoHumano(ossos);
    const nomes = nomesDoTexto(this.ossos);
    const lado = pessoa[this.mao];
    const nos = nomes.length
      ? nomes.map((nome) => ossos.indice(nome))
      : [lado.braco, lado.antebraco, lado.mao];
    if (nos.length !== 3 || nos.some((no) => no === undefined || no < 0))
      throw new Error("não encontrei este braço. Escreve em «Ossos» o braço, o antebraço e a mão");
    const [cima, meio, pontaDoMembro] = nos;
    /** @type {import("../r3d/ik.js").Membro} */
    this._membro = { cima, meio, ponta: pontaDoMembro };
    /** @type {number} O que segura o braço: o ombro, ou o peito. */
    this._tronco = pessoa.costas.at(-1) ?? ossos.nos[cima].pai;
    /** @type {number[]} */
    this._dedos = ossos.nos.flatMap((no, qual) => (no.pai === pontaDoMembro ? [qual] : []));
    /** @type {Vetor} */
    this._frente = frenteDoCorpo(ossos);
    const deLado = cruzar([0, 1, 0], this._frente);
    const fora = escalar(
      tirar(lugarDe(ossos.repouso, meio), lugarDe(ossos.repouso, this._tronco)),
      deLado,
    );
    /** @type {Vetor} O cotovelo sai para trás, para baixo e um pouco para fora. */
    this._cotovelo = [0, 1, 2].map(
      (e) => -this._frente[e] + deLado[e] * Math.sign(fora) * 0.35 - (e === 1 ? 0.7 : 0),
    );
  }

  /**
   * Agarra um nó ou um ponto do mundo.
   * @param {object | Vetor} alvo
   * @param {{ desvio?: Vetor }} [opcoes]
   */
  agarrar(alvo, { desvio } = {}) {
    this._pedido = alvo;
    if (desvio) this.definir("desvio", desvio);
    this._trocou = true;
    return this;
  }
  /** O braço volta à animação. */
  largar() {
    this._pedido = null;
    this.definir("alvo", "");
    return this;
  }
  /** O ponto que está a agarrar, no mundo, ou null. @returns {Vetor | null} */
  get sitio() {
    const alvo = this._pedido ?? (this.alvo ? this.obter(this.alvo) : null);
    if (!alvo || alvo.libertado) return null;
    if (Array.isArray(alvo)) return alvo;
    return ponto(alvo.matriz, this.desvio);
  }
  /** Onde está a palma da mão, no mundo. @returns {Vetor | null} */
  get palma() {
    const modelo = this._emQual;
    return modelo ? ponto(lugarDoModelo(modelo).noMundo, this._palma(modelo._mundo)) : null;
  }

  _quer() {
    return super._quer() && !!this.sitio;
  }

  /** @param {Float32Array} mundo @returns {Vetor} */
  _palma(mundo) {
    const pulso = lugarDe(mundo, this._membro.ponta);
    if (!this._dedos.length) return pulso;
    const soma = this._dedos.map((no) => lugarDe(mundo, no)).reduce(somar);
    return entre(pulso, esticar(soma, 1 / this._dedos.length), PALMA);
  }

  /** O ponto a agarrar agora, no mundo. @param {number} dt @returns {Vetor | null} */
  _irAoSitio(dt) {
    const sitio = this.sitio;
    if (!sitio) return this._ultimo;
    if (this._trocou && this._ultimo && this._quanto > 0.2)
      this._resto = tirar(this._ultimo, sitio);
    this._trocou = false;
    this._resto = esticar(this._resto, Math.exp(-RAPIDEZ_A_TROCAR * dt));
    this._ultimo = somar(sitio, this._resto);
    return this._ultimo;
  }

  /** Quanto se chega a este ponto: 1 bem, 0 nada. @param {Float32Array} mundo @param {Vetor} alvo */
  _chega(mundo, alvo) {
    if (!this.larga) return 1;
    const { cima, meio, ponta: pulso } = this._membro;
    const [ombro, cotovelo, punho] = [cima, meio, pulso].map((no) => lugarDe(mundo, no));
    const braco = distanciaEntre(ombro, cotovelo) + distanciaEntre(cotovelo, punho);
    const palma = distanciaEntre(punho, this._palma(mundo));
    const longe = distanciaEntre(ombro, alvo) / (braco + palma);
    const frente = rodarVetor(this._rodouOTronco(mundo), this._frente);
    const deLado = anguloEntre(
      [frente[0], 0, frente[2]],
      [alvo[0] - ombro[0], 0, alvo[2] - ombro[2]],
    );
    const perto = Math.hypot(alvo[0] - ombro[0], alvo[2] - ombro[2]) < braco * 0.25;
    return ateAcabar(longe, ALCANCE) * (perto ? 1 : ateAcabar(deLado / GRAU, ATRAS));
  }
  /** @param {Float32Array} mundo */
  _rodouOTronco(mundo) {
    const emRepouso = rotacaoContraria(rotacaoDe(this._ossos.repouso, this._tronco));
    return juntarRotacoes(rotacaoDe(mundo, this._tronco), emRepouso);
  }

  /** @param {import("../r3d/modelo.js").Modelo} modelo @param {number} dt */
  mexer(modelo, dt) {
    const mundo = modelo._mundo;
    const sitio = this._irAoSitio(dt);
    if (!sitio) return;
    const alvo = ponto(lugarDoModelo(modelo).noModelo, sitio);
    const chega = this._chega(mundo, alvo);
    const passo = this.editor ? 1 : 1 - Math.exp(-RAPIDEZ_A_DESISTIR * dt);
    this._alcanca += (chega - this._alcanca) * passo;
    const peso = this._quanto * this._alcanca;
    if (peso < 1e-3) return;
    const dobraPara = rodarVetor(this._rodouOTronco(mundo), this._cotovelo);
    const doBraco = this._ossos.ramo(this._membro.cima);
    const antes = doBraco.map((no) => mundo.slice(no * 16, no * 16 + 16));
    let pulso = alvo;
    for (let i = 0; i < TENTATIVAS; i++) {
      dobrarMembro(mundo, this._ossos, this._membro, pulso, { dobraPara });
      pulso = somar(pulso, tirar(alvo, this._palma(mundo)));
      doBraco.forEach((no, qual) => mundo.set(antes[qual], no * 16));
    }
    dobrarMembro(mundo, this._ossos, this._membro, pulso, { dobraPara, peso });
  }
}
