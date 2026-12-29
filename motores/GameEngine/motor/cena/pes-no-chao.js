// PesNoChao: os pés de um Modelo assentam na rampa e no degrau em que estão, e a anca baixa o que for preciso.
import {
  cruzar,
  direcaoDe,
  distanciaEntre,
  escalar,
  juntarRotacoes,
  medida,
  parteDaRotacao,
  rodarVetor,
  rotacaoContraria,
  rotacaoEntre,
  semEixo,
  tirar,
} from "../core/vetores.js";
import { corpoHumano } from "../r3d/corpo-humano.js";
import { dobrarMembro } from "../r3d/ik.js";
import { lugarDe, moverNos, rodarNos, rotacaoDe } from "../r3d/ossos.js";
import { AjusteDoModelo, lugarDoModelo, nomesDoTexto, virarDirecao } from "./ajuste-do-modelo.js";
import { ponto } from "./contas.js";
import { P } from "./no3d.js";
import { frenteDoCorpo } from "./ragdoll-plano.js";

/** @typedef {import("../core/vetores.js").Vetor} Vetor */

/**
 * @typedef {object} Perna
 * @property {import("../r3d/ik.js").Membro} membro
 * @property {number} dedos A ponta do pé. -1: não há.
 * @property {number} alturaDoPe Do tornozelo ao chão, em repouso.
 * @property {Vetor} dobraPara Para onde sai o joelho, em repouso.
 * @property {ChaoDoPe | null} chao O que tem debaixo, já alisado.
 */

/**
 * @typedef {object} ChaoDoPe
 * @property {number} altura No mundo.
 * @property {Vetor} normal
 * @property {import("../core/fisica.js").Corpo | null} corpo
 * @property {number} corpoEm A altura do corpo da última vez: uma plataforma que sobe leva o pé.
 */

/** Rapidez com que cada coisa chega ao sítio, por segundo. */
const PE_SOBE = 25;
const PE_DESCE = 14;
const PE_RODA = 14;
const ANCA = 10;
const DEGRAU = 12;
/** Um salto do corpo maior do que isto num fotograma, sem ir a andar para lá, é um degrau: alisa-se. */
const E_DEGRAU = 0.05;
const GRAU = Math.PI / 180;

/** @param {number} rapidez @param {number} dt @returns {number} Que parte do caminho se anda neste tempo. */
const parteDe = (rapidez, dt) => 1 - Math.exp(-rapidez * dt);

export class PesNoChao extends AjusteDoModelo {
  static descricao =
    "Assenta os pés de um Modelo no chão a sério: rampas, degraus, pedras. Põe-no dentro do Modelo. " +
    "Conhece os esqueletos humanoides comuns; noutro qualquer, escreve os nomes dos ossos em «Pernas».";
  static ordem = 10;
  static noEditor = false;
  static props = {
    pernas: P.texto("", {
      grupo: "Pernas",
      dica:
        "Vazio: as duas de uma pessoa. Senão, os ossos de cada perna, de cima para baixo: " +
        "«coxa, canela, pé, dedos; coxa, canela, pé, dedos». Os dedos podem faltar. Vale para 4 ou 8 pernas.",
    }),
    ossoDaAnca: P.texto("", {
      grupo: "Pernas",
      rotulo: "Osso da anca",
      dica: "O que baixa quando um pé tem de descer. Vazio: o que segura as pernas.",
    }),
    sobe: P.numero(0.45, {
      grupo: "Chão",
      min: 0,
      max: 5,
      passo: 0.05,
      unidade: "m",
      dica: "Um pé sobe até aqui, para um degrau ou uma pedra.",
    }),
    desce: P.numero(0.4, {
      grupo: "Chão",
      min: 0,
      max: 5,
      passo: 0.05,
      unidade: "m",
      dica: "Um pé desce até aqui. Mais fundo do que isto, fica no ar.",
    }),
    inclina: P.numero(40, {
      grupo: "Chão",
      min: 0,
      max: 80,
      passo: 1,
      unidade: "°",
      dica: "Quanto o pé roda, no máximo, para ficar a par do chão. 0 não roda.",
    }),
    naoPisa: P.texto("", {
      grupo: "Chão",
      rotulo: "Não pisa as camadas",
      dica:
        "Nomes separados por vírgulas. Numa escada, o corpo sobe por uma rampa que não se vê (camada «rampas»), " +
        "e os pés pisam os degraus, que o corpo atravessa.",
    }),
    ateLonge: P.numero(30, {
      grupo: "Desempenho",
      min: 0,
      max: 1000,
      passo: 1,
      unidade: "m",
      rotulo: "Até esta distância",
      dica: "Mais longe da câmara do que isto não se faz: não se via. 0 faz sempre.",
    }),
  };

  /** @param {string} nome */
  _mudarLeve(nome) {
    return ["ligado", "peso", "sobe", "desce", "inclina", "naoPisa", "ateLonge"].includes(nome);
  }

  preparar() {
    const ossos = this._ossos;
    const pessoa = corpoHumano(ossos);
    /** @type {Perna[]} */
    this._pernas = this.pernas.trim() ? this._pernasDoTexto() : this._pernasDaPessoa(pessoa);
    /** @type {number} */
    this._anca = this.ossoDaAnca ? this._osso(this.ossoDaAnca) : this._quemSegura(pessoa.anca);
    /** @type {{ corpo: Vetor, anca: number, degrau: number } | null} O que ficou do fotograma anterior. */
    this._antes = null;
  }

  /** @param {string} nome @returns {number} */
  _osso(nome) {
    const no = this._ossos.indice(nome.trim());
    if (no < 0) throw new Error(`o osso «${nome}» não existe no modelo`);
    return no;
  }
  _pernasDoTexto() {
    const escritas = this.pernas.split(";").map(nomesDoTexto);
    return escritas
      .filter((nomes) => nomes.length)
      .map((nomes) => {
        if (nomes.length < 3)
          throw new Error(`cada perna pede três ossos: coxa, canela e pé. «${nomes}» não chega`);
        const [cima, meio, pontaDoMembro, dedos] = nomes.map((nome) => this._osso(nome));
        return this._perna({ cima, meio, ponta: pontaDoMembro }, dedos ?? -1, true);
      });
  }
  /** @param {import("../r3d/corpo-humano.js").CorpoHumano} pessoa */
  _pernasDaPessoa({ esquerda, direita }) {
    const lados = [esquerda, direita].filter(
      ({ coxa, canela, pe }) => coxa !== undefined && canela !== undefined && pe !== undefined,
    );
    if (lados.length < 2)
      throw new Error(
        "não encontrei as pernas deste modelo. Escreve em «Pernas» os ossos de cada uma: coxa, canela, pé",
      );
    return lados.map(({ coxa, canela, pe, dedos }) =>
      this._perna({ cima: coxa, meio: canela, ponta: pe }, dedos ?? -1, false),
    );
  }
  /**
   * @param {import("../r3d/ik.js").Membro} membro
   * @param {number} dedos
   * @param {boolean} comoEmRepouso O joelho dobra para onde já está dobrado: nem todos dobram para a frente.
   * @returns {Perna}
   */
  _perna(membro, dedos, comoEmRepouso) {
    const { repouso } = this._ossos;
    const [coxa, joelho, pe] = [membro.cima, membro.meio, membro.ponta].map((no) =>
      lugarDe(repouso, no),
    );
    const sai = semEixo(tirar(joelho, coxa), direcaoDe(tirar(pe, coxa)));
    const jaDobrado = medida(sai) > distanciaEntre(coxa, pe) * 0.03;
    const dobraPara = comoEmRepouso && jaDobrado ? direcaoDe(sai) : frenteDoCorpo(this._ossos);
    return { membro, dedos, alturaDoPe: Math.max(0, pe[1]), dobraPara, chao: null };
  }
  /** @param {number | undefined} anca @returns {number} */
  _quemSegura(anca) {
    if (anca !== undefined) return anca;
    const { nos } = this._ossos;
    const serve = (no) => this._pernas.every(({ membro }) => this._ossos.desceDe(membro.cima, no));
    let no = nos[this._pernas[0].membro.cima].pai;
    while (no >= 0 && !serve(no)) no = nos[no].pai;
    if (no < 0)
      throw new Error("não há um osso que segure todas as pernas: escreve-o em «Osso da anca»");
    return no;
  }

  _quer() {
    if (!super._quer() || !this.jogo.fisica) return false;
    const quem = this.personagem;
    if (quem && (quem.noAr > 0.08 || quem.travessia)) return false;
    if (!this.ateLonge) return true;
    const olho = this.jogo.render.camara?.pos;
    return !olho || distanciaEntre(olho, this._emQual._p) < this.ateLonge;
  }
  desenhar(dt) {
    super.desenhar(dt);
    if (this._quanto <= 0) this.recomecar();
  }
  recomecar() {
    this._antes = null;
    for (const perna of this._pernas ?? []) perna.chao = null;
  }

  /** @param {import("../r3d/modelo.js").Modelo} modelo @param {number} dt */
  mexer(modelo, dt) {
    const { noMundo, noModelo, tamanho } = lugarDoModelo(modelo);
    const mundo = modelo._mundo;
    const base = noMundo[13];
    const corpo = [noMundo[12], base, noMundo[14]];
    if (this._antes && distanciaEntre(this._antes.corpo, corpo) > 2) this.recomecar();
    const comeca = !this._antes;
    const pes = this._pernas.map((perna) => {
      const lugar = ponto(noMundo, lugarDe(mundo, perna.membro.ponta));
      const dedos = perna.dedos < 0 ? null : ponto(noMundo, lugarDe(mundo, perna.dedos));
      this._sentirChao(perna, { lugar, dedos, base, dt, comeca });
      return lugar;
    });
    const anca = this._moverAnca(corpo, dt);
    const quanto = this._quanto;
    // a escala do modelo não conta para a direção, só para a medida
    const paraCima = virarDirecao(noModelo, [0, 1, 0]).map(
      (valor) => (valor * anca * quanto) / tamanho,
    );
    moverNos(mundo, this._ossos.ramo(this._anca), paraCima);
    this._pernas.forEach((perna, qual) =>
      this._assentar(modelo, perna, { lugar: pes[qual], base, noModelo, tamanho }),
    );
  }

  /** O que há debaixo de um ponto. @param {Vetor} lugar @param {number} base @returns {ChaoDoPe | null} */
  _debaixo([x, , z], base) {
    const de = base + this.sobe;
    const quem = this.personagem;
    const { fisica } = this.jogo;
    const filtro = this.naoPisa ? { atravessa: nomesDoTexto(this.naoPisa) } : null;
    const fundo = this.sobe + this.desce;
    const toque = fisica.raio([x, de, z], [0, -1, 0], fundo, quem?.corpo, filtro);
    // dentro de uma parede, ou em cima de alguém, não é chão
    if (!toque || toque.distancia < 1e-3 || toque.normal[1] < 0.3) return null;
    const dono = toque.corpo?.dados;
    if (dono?.aAndarA || dono instanceof AjusteDoModelo) return null;
    const corpo = toque.corpo ?? null;
    return { altura: de - toque.distancia, normal: toque.normal, corpo, corpoEm: corpo?.y ?? 0 };
  }

  /**
   * O chão de um pé. Com o tornozelo e os dedos no mesmo plano, é uma rampa. Senão é a borda de um degrau: o pé
   * fica a direito, no mais alto dos dois.
   * @param {Vetor} lugar
   * @param {Vetor | null} dedos
   * @param {number} base
   * @returns {ChaoDoPe}
   */
  _chaoDoPe(lugar, dedos, base) {
    const liso = { altura: base, normal: [0, 1, 0], corpo: null, corpoEm: 0 };
    const atras = this._debaixo(lugar, base);
    const aFrente = dedos ? this._debaixo(dedos, base) : atras;
    if (!atras && !aFrente) return liso;
    if (!atras || !aFrente) return { ...(atras ?? aFrente), normal: [0, 1, 0] };
    const { normal } = atras;
    const daRampa = (onde) =>
      atras.altura -
      (normal[0] * (onde[0] - lugar[0]) + normal[2] * (onde[2] - lugar[2])) / normal[1];
    const mesmaRampa = !dedos || Math.abs(daRampa(dedos) - aFrente.altura) < 0.03;
    if (mesmaRampa) return atras;
    return { ...(atras.altura > aFrente.altura ? atras : aFrente), normal: [0, 1, 0] };
  }

  /**
   * @param {Perna} perna
   * @param {{ lugar: Vetor, dedos: Vetor | null, base: number, dt: number, comeca: boolean }} agora
   */
  _sentirChao(perna, { lugar, dedos, base, dt, comeca }) {
    const novo = this._chaoDoPe(lugar, dedos, base);
    const antes = perna.chao;
    if (comeca || !antes) {
      perna.chao = novo;
      return;
    }
    const levado = antes.corpo && antes.corpo === novo.corpo ? novo.corpoEm - antes.corpoEm : 0;
    const de = antes.altura + levado;
    const rapidez = novo.altura > de ? PE_SOBE : PE_DESCE;
    const altura = de + (novo.altura - de) * parteDe(rapidez, dt);
    const roda = parteDaRotacao(rotacaoEntre(antes.normal, novo.normal), parteDe(PE_RODA, dt));
    perna.chao = { ...novo, altura, normal: direcaoDe(rodarVetor(roda, antes.normal)) };
  }

  /**
   * A anca desce até o pé mais baixo chegar ao chão. Um degrau que o corpo sobe de repente alisa-se.
   * @param {Vetor} corpo Onde está a origem do modelo.
   * @param {number} dt
   * @returns {number} Quanto a anca sobe ou desce, em metros.
   */
  _moverAnca(corpo, dt) {
    const alturas = this._pernas.map(({ chao }) => chao.altura - corpo[1]);
    const para = Math.max(-this.desce, Math.min(this.sobe, Math.min(...alturas)));
    const antes = this._antes ?? { corpo, anca: para, degrau: 0 };
    const subiu = corpo[1] - antes.corpo[1];
    const andou = Math.hypot(corpo[0] - antes.corpo[0], corpo[2] - antes.corpo[2]);
    const foiDegrau = Math.abs(subiu) > Math.max(E_DEGRAU, andou * 1.3);
    const degrau = (antes.degrau - (foiDegrau ? subiu : 0)) * (1 - parteDe(DEGRAU, dt));
    const anca = antes.anca + (para - antes.anca) * parteDe(ANCA, dt);
    this._antes = { corpo, anca, degrau: Math.max(-this.sobe, Math.min(this.sobe, degrau)) };
    return anca + this._antes.degrau;
  }

  /**
   * @param {import("../r3d/modelo.js").Modelo} modelo
   * @param {Perna} perna
   * @param {{ lugar: Vetor, base: number, noModelo: Float32Array, tamanho: number }} onde
   */
  _assentar(modelo, { membro, alturaDoPe, dobraPara, chao }, { lugar, base, noModelo, tamanho }) {
    const mundo = modelo._mundo;
    const alturaAssente = alturaDoPe * tamanho;
    const levantado = lugar[1] - base - alturaAssente;
    const inclinado = this._inclinar(chao.normal);
    const cima = rodarVetor(inclinado, [0, 1, 0]);
    const alvo = [
      lugar[0],
      chao.altura + alturaAssente / Math.max(0.5, cima[1]) + levantado,
      lugar[2],
    ];
    const rodou = juntarRotacoes(
      rotacaoDe(mundo, this._anca),
      rotacaoContraria(rotacaoDe(this._ossos.repouso, this._anca)),
    );
    dobrarMembro(mundo, this._ossos, membro, ponto(noModelo, alvo), {
      dobraPara: rodarVetor(rodou, dobraPara),
      peso: this._quanto,
      pontaFica: true,
    });
    const eixoDoModelo = virarDirecao(noModelo, cima);
    const cimaDoModelo = virarDirecao(noModelo, [0, 1, 0]);
    const roda = parteDaRotacao(rotacaoEntre(cimaDoModelo, eixoDoModelo), this._quanto);
    const centro = lugarDe(mundo, membro.ponta);
    rodarNos(mundo, this._ossos.ramo(membro.ponta), centro, roda);
  }

  /**
   * Quanto o pé se inclina com o chão. No ar também: senão a biqueira passava por dentro da rampa.
   * @param {Vetor} normal
   */
  _inclinar(normal) {
    const angulo = Math.acos(Math.max(-1, Math.min(1, escalar([0, 1, 0], normal))));
    if (angulo < 1e-3 || !this.inclina) return [0, 0, 0, 1];
    const quanto = Math.min(1, (this.inclina * GRAU) / angulo);
    const eixo = direcaoDe(cruzar([0, 1, 0], normal), [1, 0, 0]);
    return parteDaRotacao(rotacaoEntre([0, 1, 0], normal, eixo), quanto);
  }
}
