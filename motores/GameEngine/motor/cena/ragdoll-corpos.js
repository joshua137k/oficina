// Os corpos e as juntas de um ragdoll na física, e o caminho de volta: dos corpos para os ossos.
import { compor, decompor, multiplicar } from "../core/mat.js";
import {
  anguloEntre,
  cruzar,
  direcaoDe,
  entre,
  entreRotacoes,
  escalar,
  esticar,
  juntarRotacoes,
  medida,
  rodarVetor,
  rotacaoContraria,
  rotacaoEntre,
  semEixo,
  somar,
  tirar,
} from "../core/vetores.js";
import { lugarDe, ossosDe, rotacaoDe } from "../r3d/ossos.js";
import { eixoDeQuat, inversa, ponto } from "./contas.js";

/** @typedef {import("../core/vetores.js").Vetor} Vetor */
/** @typedef {import("../core/vetores.js").Rotacao} Rotacao */
/** @typedef {import("./ragdoll-plano.js").Peca} Peca */

const GRAU = Math.PI / 180;
/** O braço de alavanca das cordas que fazem os limites das rótulas, em relação à altura do modelo. */
const ALAVANCA = 0.12;
/** Uma corda deste tamanho nunca estica: só serve para duas peças não chocarem. */
const FOLGADA = 1000;
/** Uma junta que já começa dobrada de mais volta ao limite devagar, em segundos. */
const TEMPO_PARA_O_LIMITE = 0.4;
/** O que trava as dobradiças, em N·m por quilo do corpo: um joelho não abana como uma porta. */
const ATRITO_DA_DOBRADICA = 0.02;

/**
 * Uma peça vista como um segmento com grossura, para saber se duas já se tocam.
 * @param {Peca} peca
 * @param {{ lugar: Vetor, rotacao: Rotacao, medidas: Vetor }} onde
 */
function segmentoDe(peca, { lugar, rotacao, medidas }) {
  const ordem = [0, 1, 2].sort((um, outro) => medidas[outro] - medidas[um]);
  const raio = (medidas[ordem[1]] + medidas[ordem[2]]) / 4;
  const eixo = [0, 0, 0];
  eixo[ordem[0]] = Math.max(0, medidas[ordem[0]] / 2 - raio);
  const ponta = rodarVetor(rotacao, eixo);
  return { de: tirar(lugar, ponta), ate: somar(lugar, ponta), raio };
}

/**
 * @typedef {object} Segmento
 * @property {Vetor} de
 * @property {Vetor} ate
 * @property {number} raio
 */

/**
 * O menos que há entre dois segmentos, vendo-os aos bocados.
 * @param {Segmento} este
 * @param {Segmento} outro
 */
function folgaEntre(este, outro) {
  const BOCADOS = 6;
  let menos = Infinity;
  for (let i = 0; i <= BOCADOS; i++) {
    const daqui = entre(este.de, este.ate, i / BOCADOS);
    for (let j = 0; j <= BOCADOS; j++) {
      const dali = entre(outro.de, outro.ate, j / BOCADOS);
      menos = Math.min(menos, medida(tirar(daqui, dali)));
    }
  }
  return menos - este.raio - outro.raio;
}

/**
 * @typedef {object} Queda Como o ragdoll começa.
 * @property {number} massa O peso todo, em quilos.
 * @property {(lugar: Vetor) => Vetor} velocidade Com que cada peça começa, em m/s, conforme o sítio dela.
 * @property {number} travao Do ar e das juntas, por segundo.
 * @property {number} atrito
 * @property {object} dados O nó a quem os corpos pertencem.
 */

/**
 * @typedef {object} Seguir Como se acha o lugar de um nó.
 * @property {number} no
 * @property {number} peca O nó é o osso desta peça, ou vai agarrado a ela.
 * @property {Float32Array} daPeca O lugar do nó visto do osso da peça.
 * @property {number} outra Um osso entre duas peças também segue a outra. -1: não.
 * @property {Float32Array | null} daOutra
 * @property {number} quanto Quanto segue a outra: 0 nada, 1 só ela.
 */

/** As peças que entortam o que está entre elas e quem as segura: as costas e o pescoço. Um ombro não. */
const ENTORTAM = new Set(["barriga", "peito", "cabeca", "qualquer"]);

const doCorpo = new Float32Array(16);
const deUma = new Float32Array(16);
const deOutra = new Float32Array(16);

/** Um ragdoll na física. */
export class CorposDoRagdoll {
  /**
   * @param {import("../core/fisica.js").Fisica} fisica
   * @param {import("../r3d/modelo.js").Modelo} modelo Já com a pose em que cai.
   * @param {Peca[]} pecas
   * @param {Queda} queda
   */
  constructor(fisica, modelo, pecas, queda) {
    /** @type {import("../core/fisica.js").Fisica} */
    this.fisica = fisica;
    /** @type {Peca[]} */
    this.pecas = pecas;
    /** @type {import("../r3d/ossos.js").Ossos} */
    this.ossos = ossosDe(modelo.gltf);
    /** @type {Float32Array} Onde estava cada nó no mundo quando caiu. */
    this.noInicio = new Float32Array(modelo._mundo.length);
    /** @type {{ corda: object, agora: number, fim: number }[]} Os limites que ainda se estão a apertar. */
    this.porApertar = [];
    /** @type {number} */
    this.tempo = 0;
    const raiz = compor(new Float32Array(16), modelo._p, modelo._q, modelo._e);
    for (const no of this.ossos.ordem)
      multiplicar(this.noInicio, raiz, modelo._mundo, 0, no * 16, no * 16);
    /** @type {number} A altura do modelo no mundo: dá a medida às cordas. */
    this.altura = this._medirAltura();
    /** @type {{ lugar: Vetor, rotacao: Rotacao, medidas: Vetor }[]} */
    const onde = pecas.map((peca) => this._ondeFica(peca));
    /** @type {import("../core/fisica.js").Corpo[]} */
    this.corpos = pecas.map((peca, qual) => this._criarCorpo(peca, onde[qual], queda));
    /** @type {Float32Array[]} De cada corpo para o osso dele. */
    this.paraOOsso = pecas.map((peca, qual) => this._doCorpoAoOsso(peca, onde[qual]));
    pecas.forEach((peca, qual) => this._prender(peca, qual, queda));
    this._separar(onde);
    /** @type {Seguir[]} O que cada nó segue, com os pais primeiro. */
    this.seguem = this.ossos.ordem.map((no) => this._oQueSegue(no));
    /** @type {Float32Array[]} Onde está agora o osso de cada peça, no mundo. */
    this.agora = pecas.map(() => new Float32Array(16));
  }

  _medirAltura() {
    let baixo = Infinity;
    let alto = -Infinity;
    for (const { no } of this.pecas) {
      const altura = lugarDe(this.noInicio, no);
      baixo = Math.min(baixo, ...altura);
      alto = Math.max(alto, ...altura);
    }
    const [de, ate] = [this.pecas[0], this.pecas.at(-1)].map(({ no }) =>
      lugarDe(this.noInicio, no),
    );
    return Math.max(medida(tirar(ate, de)), Math.min(alto - baixo, 2), 0.2);
  }

  /** @param {Peca} peca */
  _ondeFica({ no, centro, rotacao, medidas }) {
    const matriz = this.noInicio.subarray(no * 16, no * 16 + 16);
    const escala = [1, 1, 1];
    decompor(matriz, [0, 0, 0], [0, 0, 0, 1], escala);
    const tamanho = Math.abs(escala[1]);
    return {
      lugar: ponto(matriz, centro),
      rotacao: juntarRotacoes(rotacaoDe(this.noInicio, no), rotacao),
      medidas: medidas.map((valor) => Math.max(0.02, valor * tamanho)),
    };
  }

  /**
   * @param {Peca} peca
   * @param {{ lugar: Vetor, rotacao: Rotacao, medidas: Vetor }} onde
   * @param {Queda} queda
   */
  _criarCorpo({ forma, parte }, { lugar, rotacao, medidas }, queda) {
    const [largura, altura, fundo] = medidas;
    const raio = largura / 2;
    const meio = Math.max(0, altura - 2 * raio);
    const daCapsula = Math.PI * raio * raio * (meio + (4 / 3) * raio);
    const volume = forma === "caixa" ? largura * altura * fundo : daCapsula;
    const corpo = this.fisica.criar({
      tipo: "dinamico",
      forma,
      pos: lugar,
      rotacao: eixoDeQuat(rotacao),
      tamanho: medidas,
      raio,
      altura: Math.max(altura, largura * 1.002),
      densidade: (queda.massa * parte) / volume,
      atrito: queda.atrito,
      ccd: true,
      dados: queda.dados,
    });
    corpo.amortecer(queda.travao * 0.1, queda.travao);
    corpo.velocidade(...queda.velocidade(lugar));
    return corpo;
  }

  /** @param {Peca} peca @param {{ lugar: Vetor, rotacao: Rotacao }} onde */
  _doCorpoAoOsso({ no }, { lugar, rotacao }) {
    const doCorpo = compor(new Float32Array(16), lugar, rotacao, [1, 1, 1]);
    return multiplicar(new Float32Array(16), inversa(doCorpo), this.noInicio, 0, no * 16);
  }

  /** Quanto um osso rodou desde a pose de repouso. @param {number} no @returns {Rotacao} */
  _rodou(no) {
    return juntarRotacoes(
      rotacaoDe(this.noInicio, no),
      rotacaoContraria(rotacaoDe(this.ossos.repouso, no)),
    );
  }

  /** @param {Peca} peca @param {number} qual @param {Queda} queda */
  _prender(peca, qual, queda) {
    if (!peca.junta) return;
    const dono = this.pecas[peca.pai];
    const sitio = {
      a: this.corpos[peca.pai],
      b: this.corpos[qual],
      ponto: lugarDe(this.noInicio, peca.no),
    };
    const doDono = this._rodou(dono.no);
    const dele = this._rodou(peca.no);
    if (peca.junta.tipo === "dobradica") {
      this._dobradica(peca.junta, sitio, { doDono, dele }, queda);
      return;
    }
    this.fisica.junta({ ...sitio, tipo: "rotula" });
    this._cone(peca.junta, sitio, { doDono, dele });
  }

  /**
   * Um joelho ou um cotovelo: só dobra para um lado.
   * @param {import("./ragdoll-plano.js").JuntaDaPeca} junta
   * @param {object} sitio Os dois corpos e o ponto.
   * @param {{ doDono: Rotacao, dele: Rotacao }} rodaram Quanto cada osso rodou desde o repouso.
   * @param {Queda} queda
   */
  _dobradica(junta, sitio, { doDono, dele }, queda) {
    const eixo = rodarVetor(doDono, junta.eixo);
    const doDonoAponta = rodarVetor(doDono, junta.centro);
    const deleAponta = semEixo(rodarVetor(dele, junta.centro), eixo);
    const seno = escalar(eixo, cruzar(doDonoAponta, deleAponta));
    const jaDobrou = Math.atan2(seno, escalar(doDonoAponta, deleAponta));
    const feita = this.fisica.junta({
      ...sitio,
      tipo: "dobradica",
      eixo,
      motor: { velocidade: 0, forca: ATRITO_DA_DOBRADICA * queda.massa },
    });
    // uma pose com o joelho já para lá do limite não leva um esticão
    const menos = Math.min(0, jaDobrou) - jaDobrou;
    const mais = Math.max(junta.abre * GRAU, jaDobrou) - jaDobrou;
    feita.limites(menos - 0.03, mais);
  }

  /**
   * Os limites de uma rótula, com duas cordas: uma da ponta do cone à ponta da peça, a outra de lado, para
   * ela não torcer. Uma corda dá o mesmo nas duas físicas.
   * @param {import("./ragdoll-plano.js").JuntaDaPeca} junta
   * @param {object} sitio Os dois corpos e o ponto.
   * @param {{ doDono: Rotacao, dele: Rotacao }} rodaram
   */
  _cone(junta, sitio, { doDono, dele }) {
    const alavanca = this.altura * ALAVANCA;
    const aoCentro = rotacaoEntre(junta.eixo, junta.centro);
    const deLado = direcaoDe(
      cruzar(junta.eixo, Math.abs(junta.eixo[1]) < 0.8 ? [0, 1, 0] : [1, 0, 0]),
    );
    const limites = [
      [junta.eixo, junta.abre],
      [deLado, Math.max(junta.abre, junta.torce)],
    ];
    for (const [sentido, graus] of limites) {
      const doMeio = rodarVetor(doDono, rodarVetor(aoCentro, sentido));
      const daPeca = rodarVetor(dele, sentido);
      const fim = 2 * alavanca * Math.sin((graus * GRAU) / 2);
      const agora = 2 * alavanca * Math.sin(anguloEntre(doMeio, daPeca) / 2);
      const corda = this.fisica.junta({
        a: sitio.a,
        b: sitio.b,
        tipo: "corda",
        ponto: somar(sitio.ponto, esticar(doMeio, alavanca)),
        ponto2: somar(sitio.ponto, esticar(daPeca, alavanca)),
        comprimento: Math.max(fim, agora),
      });
      if (agora > fim) this.porApertar.push({ corda, agora, fim });
    }
  }

  /**
   * As peças que já se tocam na pose em que cai não chocam: senão saltavam umas das outras.
   * @param {{ lugar: Vetor, rotacao: Rotacao, medidas: Vetor }[]} onde
   */
  _separar(onde) {
    const segmentos = this.pecas.map((peca, qual) => segmentoDe(peca, onde[qual]));
    for (let i = 0; i < this.pecas.length; i++) {
      for (let j = i + 1; j < this.pecas.length; j++) {
        if (this.pecas[j].pai === i || folgaEntre(segmentos[i], segmentos[j]) > 0.01) continue;
        const [um, outro] = [this.corpos[i], this.corpos[j]];
        this.fisica.junta({ a: um, b: outro, tipo: "corda", comprimento: FOLGADA });
      }
    }
  }

  /** @param {number} no @returns {Seguir} */
  _oQueSegue(no) {
    const { nos } = this.ossos;
    const pecaDe = (qual) => this.pecas.findIndex((peca) => peca.no === qual);
    let dono = no;
    while (dono >= 0 && pecaDe(dono) < 0) dono = nos[dono].pai;
    // o que está acima da primeira peça vai com ela
    const peca = Math.max(0, pecaDe(dono));
    const vistoDe = (qual) => {
      const doOsso = this.pecas[qual].no * 16;
      const contraria = inversa(this.noInicio.subarray(doOsso, doOsso + 16));
      return multiplicar(new Float32Array(16), contraria, this.noInicio, 0, no * 16);
    };
    const segue = { no, peca, daPeca: vistoDe(peca), outra: -1, daOutra: null, quanto: 0 };
    if (dono < 0 || dono === no) return segue;
    const outra = this.pecas.findIndex(
      ({ no: ponta, pai, tipo }) =>
        pai === peca && ENTORTAM.has(tipo) && this.ossos.desceDe(ponta, no),
    );
    if (outra < 0) return segue;
    const passos = (de, ate) => {
      let quantos = 0;
      for (let i = de; i !== ate; i = nos[i].pai) quantos++;
      return quantos;
    };
    const quanto = passos(no, dono) / passos(this.pecas[outra].no, dono);
    return { ...segue, outra, daOutra: vistoDe(outra), quanto };
  }

  /** Corre em cada passo do jogo. @param {number} dt */
  passo(dt) {
    if (!this.porApertar.length) return;
    this.tempo += dt;
    const quanto = Math.min(1, this.tempo / TEMPO_PARA_O_LIMITE);
    for (const { corda, agora, fim } of this.porApertar)
      corda.comprimento(agora + (fim - agora) * quanto);
    if (quanto >= 1) this.porApertar.length = 0;
  }

  /**
   * Põe os ossos do modelo onde os corpos estão, entre os dois últimos passos.
   * @param {import("../r3d/modelo.js").Modelo} modelo
   */
  escrever(modelo) {
    const vista = this.fisica._vista();
    this.corpos.forEach(({ id }, qual) => {
      const inicio = id * 8;
      const lugar = vista.subarray(inicio, inicio + 3);
      compor(doCorpo, lugar, vista.subarray(inicio + 4, inicio + 8), [1, 1, 1]);
      multiplicar(this.agora[qual], doCorpo, this.paraOOsso[qual]);
    });
    const paraOModelo = inversa(compor(new Float32Array(16), modelo._p, modelo._q, modelo._e));
    for (const { no, peca, daPeca, outra, daOutra, quanto } of this.seguem) {
      multiplicar(deUma, this.agora[peca], daPeca);
      if (outra >= 0) {
        multiplicar(deOutra, this.agora[outra], daOutra);
        misturar(deUma, deOutra, quanto);
      }
      multiplicar(modelo._mundo, paraOModelo, deUma, 0, 0, no * 16);
    }
  }

  /** O corpo de uma peça: pelo nome dela («cabeca», «mao direita») ou do osso. @param {string} nome */
  corpoDe(nome) {
    const qual = this.pecas.findIndex(
      (peca) => peca.nome === nome || this.ossos.nos[peca.no].nome === nome,
    );
    return this.corpos[qual] ?? null;
  }

  /** O corpo mais perto de um ponto do mundo. @param {Vetor} sitio */
  maisPerto(sitio) {
    const distancia = (corpo) => {
      const { x, y, z } = corpo.estado();
      return medida(tirar([x, y, z], sitio));
    };
    return this.corpos.reduce((um, outro) => (distancia(outro) < distancia(um) ? outro : um));
  }

  /** A velocidade da peça mais rápida, em m/s. */
  get rapidez() {
    const rapidezes = this.corpos.map((corpo) => {
      const { vx, vy, vz } = corpo.estado();
      return Math.hypot(vx, vy, vz);
    });
    return Math.max(...rapidezes);
  }

  /** Junta velocidade a cada peça. @param {(lugar: Vetor) => Vetor} quanto Em m/s, conforme o sítio dela. */
  empurrar(quanto) {
    for (const corpo of this.corpos) {
      const { x, y, z, vx, vy, vz } = corpo.estado();
      corpo.velocidade(...somar([vx, vy, vz], quanto([x, y, z])));
    }
  }

  remover() {
    for (const corpo of this.corpos) corpo.remover();
  }
}

const lugares = [
  [0, 0, 0],
  [0, 0, 0],
];
const rotacoes = [
  [0, 0, 0, 1],
  [0, 0, 0, 1],
];
const tamanhos = [
  [1, 1, 1],
  [1, 1, 1],
];

/**
 * A primeira matriz passa a estar entre as duas.
 * @param {Float32Array} uma
 * @param {Float32Array} outra
 * @param {number} quanto
 */
function misturar(uma, outra, quanto) {
  decompor(uma, lugares[0], rotacoes[0], tamanhos[0]);
  decompor(outra, lugares[1], rotacoes[1], tamanhos[1]);
  const lugar = entre(lugares[0], lugares[1], quanto);
  compor(uma, lugar, entreRotacoes(rotacoes[0], rotacoes[1], quanto), tamanhos[0]);
}
