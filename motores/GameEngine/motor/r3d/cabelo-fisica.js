// A física do cabelo: simulam-se algumas centenas de guias, e os fios seguem-nas na placa (ver cabelo-fios-glsl.js).
// Cada guia é uma cadeia de pontos que não estica, presa à cabeça pelos dois primeiros. O passo é fixo: com os mesmos
// tempos, o mesmo resultado.
import { ArDoCabelo } from "./cabelo-ar.js";
import { ChoqueDoCabelo } from "./cabelo-choque.js";
import {
  acertarCadeia,
  copiarPose,
  levar,
  matrizDoGiro,
  misturarPose,
  movimentoEntre,
  novaPose,
  poseDaMatriz,
} from "./cabelo-contas.js";
import { FogoNoCabelo } from "./cabelo-fogo.js";
import {
  alisar,
  darForma,
  escreverGuias,
  fecharGuia,
  medirGiros,
  moverGuia,
} from "./cabelo-guias.js";

/** @typedef {import("./cabelo-ar.js").Ar} Ar */
/** @typedef {import("./cabelo-contas.js").Pose} Pose */

/**
 * O que se afina num penteado.
 * @typedef {object} PropriedadesDaFisica
 * @property {number} rigidez De 0 (só cai) a 1 (volta logo ao penteado).
 * @property {number} peso 1 é cabelo normal. Mais pesado, o vento leva-o menos.
 * @property {number} vento Quanto liga ao vento: 0 nada, 1 o normal.
 * @property {number} molhado De 0 a 1.
 * @property {number} amortecimento Quanto demora a sossegar: 1 é o normal.
 * @property {number} atrito Nas cápsulas, de 0 a 1.
 * @property {boolean} queima Arde perto de muito calor.
 */

/** Um passo, em segundos. */
export const PASSO = 1 / 60;
const GRAVIDADE = 9.81;
/**
 * Um fotograma que peça mais passos do que isto não os dá todos: o cabelo perde esse tempo. Com mais, num jogo que já
 * vai devagar a física pedia cada vez mais passos e atrasava-o ainda mais.
 */
const PASSOS_POR_FOTOGRAMA = 3;
/** Andar mais do que isto num passo (em metros) é ser posto noutro sítio, e não mexer-se. */
const SALTO = 0.45;
/** O mesmo, em voltas: o cosseno de metade do ângulo. */
const SALTO_DE_GIRO = 0.8;
/** Depois de tantos passos sem nada mexer, a conta pára. */
const PASSOS_ATE_DORMIR = 45;
/** Mais devagar do que isto, em m/s, é estar quieto. */
const QUIETO = 0.004;

/** O que o peso de uma guia a pode fazer andar num meio passo, em partes de um bocado. */
const PUXA_NO_MAXIMO = 0.5;
/** A partir deste comprimento, em metros, um fio já não se aguenta sozinho em pé. */
const COMPRIDO = 0.2;
/** Com que ritmo um fio muito curto e rijo volta ao lugar, em radianos por segundo. */
const CURTO_A_SEGURAR = 40;

/** Quanto cada ponto se aproxima da velocidade dos vizinhos em cada meio passo (ver alisar). */
const ALISA = 0.25;

const giroDaCabeca = new Float64Array(9);
const movimento = new Float64Array(12);

/** Um penteado a mexer-se numa pessoa. */
export class FisicaDoCabelo {
  /**
   * @param {import("./fios-ficheiro.js").Penteado} penteado
   * @param {Partial<PropriedadesDaFisica>} [propriedades]
   */
  constructor(penteado, propriedades = {}) {
    const { guias, pontosDaGuia, repouso, fisica, choque } = penteado;
    const pontos = guias * pontosDaGuia;
    /** @type {import("./fios-ficheiro.js").Penteado} */
    this.penteado = penteado;
    /** @type {PropriedadesDaFisica} */
    this.propriedades = {
      rigidez: fisica.rigidez,
      peso: fisica.peso,
      vento: 1,
      molhado: 0,
      amortecimento: 1,
      atrito: 0.4,
      queima: false,
      ...propriedades,
    };
    /** @type {number} Meios passos em cada passo: mais, para movimentos mais rápidos. */
    this.meios = 3;
    /** @type {number} Segundos de um meio passo. */
    this.meioPasso = PASSO / 3;
    /** @type {number} O tamanho da pessoa. */
    this.escala = 1;
    /** @type {Float64Array} Os pontos no mundo. */
    this.x = Float64Array.from(repouso);
    /** @type {Float64Array} Onde estavam no meio passo anterior: a diferença é a velocidade. */
    this.ant = Float64Array.from(repouso);
    /** @type {Float64Array} Onde cada ponto estaria se o cabelo fosse rijo como a cabeça. */
    this.alvo = Float64Array.from(repouso);
    this._medirRepouso();
    /** @type {ChoqueDoCabelo} */
    this.choque = new ChoqueDoCabelo(choque, repouso);
    /** @type {ArDoCabelo} */
    this.ar = new ArDoCabelo(this);
    /** @type {FogoNoCabelo} */
    this.fogo = new FogoNoCabelo(this);
    /** @type {Float64Array} A rotação de cada bocado, no mundo. */
    this.giros = new Float64Array(pontos * 4);
    this._porSaida(pontos * 4);
    this._porTempo();
    this.repousar();
  }
  /**
   * O que a placa lê, e as contas que se fazem para lá chegar.
   * @param {number} numeros
   */
  _porSaida(numeros) {
    const lista = () => new Float32Array(numeros);
    /** @type {Float32Array} O que a placa lê: x, y, z presos à cabeça, e a força do vento ali. */
    this.lugares = lista();
    /** @type {Float32Array} A rotação de cada ponto em relação ao repouso, presa à cabeça. */
    this.rotacoes = lista();
    /** @type {Float32Array[]} Os dois do passo anterior, para passar de um passo para o outro sem saltos. */
    this._anteriores = [lista(), lista()];
    /** @type {Float32Array[]} Os dois do último passo. */
    this._ultimos = [lista(), lista()];
    /** @type {number} Muda quando estes números mudam. */
    this.versao = 1;
  }
  /** Onde está a cabeça, e em que ponto vai o tempo. */
  _porTempo() {
    /** @type {Pose} */
    this.cabecaAntes = novaPose();
    /** @type {Pose} */
    this.cabecaAgora = novaPose();
    /** @type {Pose} */
    this.cabeca = novaPose();
    /** @type {number} O tempo pedido, e o que já se simulou. */
    this.pedido = 0;
    /** @type {number} */
    this.simulado = 0;
    /** @type {number} */
    this._quietos = 0;
    /** @type {boolean} Já sabe onde está a cabeça. */
    this._colocado = false;
  }

  /** O que não muda: comprimentos, direções, e a força que segura o penteado contra o seu próprio peso. */
  _medirRepouso() {
    const { guias, pontosDaGuia, repouso, fios, grossura } = this.penteado;
    const pontos = guias * pontosDaGuia;
    /** @type {Float64Array} De cada ponto ao anterior. */
    this.comprimentos = new Float64Array(pontos);
    /** @type {Float64Array} A direção de cada bocado. */
    this.direcoes = new Float64Array(pontos * 3);
    /** @type {Float64Array} O comprimento de cada guia. */
    this.tamanhos = new Float64Array(guias);
    for (let i = 0; i < pontos; i++) {
      if (i % pontosDaGuia === 0) continue;
      const o = i * 3;
      const d = [0, 1, 2].map((eixo) => repouso[o + eixo] - repouso[o - 3 + eixo]);
      const tamanho = Math.hypot(...d) || 1e-6;
      this.comprimentos[i] = tamanho;
      this.tamanhos[Math.floor(i / pontosDaGuia)] += tamanho;
      this.direcoes.set(
        d.map((valor) => valor / tamanho),
        o,
      );
    }
    /** @type {Float64Array} De 0 a 1: quanto o peso conta em cada guia (ver _porTamanho). */
    this.pesa = new Float64Array(guias).fill(1);
    /** @type {Float64Array} A mola que segura no lugar uma guia curta inteira, de 0 a 1. */
    this.curto = new Float64Array(guias);
    const media = this.tamanhos.reduce((soma, valor) => soma + valor, 0) / pontos;
    /** @type {number} A área que tapam os fios de um ponto de uma guia: comprimento vezes grossura. */
    this.larguraDaGuia = media * (fios / guias) * (grossura.raiz + grossura.ponta);
    /** @type {Float64Array} Quanto cada bocado puxa em repouso, em vezes o peso de um ponto. */
    this.tensao = new Float64Array(pontos);
    /** @type {Float64Array} O que segura cada ponto em repouso, em vezes o peso dele. */
    this.segura = this._medirSegura();
  }
  /**
   * Uma madeixa pendurada aguenta-se pela raiz. O que não está a direito para baixo está assim porque o penteado o
   * segura (a cabeça por baixo, a laca, os fios do lado): essa força tem de lá estar, senão tudo descaía ao começar.
   * @returns {Float64Array}
   */
  _medirSegura() {
    const { guias, pontosDaGuia } = this.penteado;
    const segura = new Float64Array(guias * pontosDaGuia * 3);
    for (let guia = 0; guia < guias; guia++) {
      let puxa = [0, 0, 0];
      for (let i = pontosDaGuia - 1; i > 1; i--) {
        const o = (guia * pontosDaGuia + i) * 3;
        const d = this.direcoes.subarray(o, o + 3);
        puxa[1] -= 1;
        const aoLongo = Math.max(0, puxa[0] * d[0] + puxa[1] * d[1] + puxa[2] * d[2]);
        this.tensao[o / 3] = aoLongo;
        for (let eixo = 0; eixo < 3; eixo++) segura[o + eixo] = d[eixo] * aoLongo - puxa[eixo];
        puxa = [d[0] * aoLongo, d[1] * aoLongo, d[2] * aoLongo];
      }
    }
    return segura;
  }

  /**
   * Diz onde estão agora a cabeça e os ossos das cápsulas. Chama-se antes de avancar().
   * @param {Float32Array} cabeca Da pose de repouso para o mundo, 4 por 4.
   * @param {Float32Array[]} ossos O mesmo, para o osso de cada cápsula.
   */
  colocar(cabeca, ossos) {
    poseDaMatriz(this.cabecaAgora, cabeca);
    ossos.slice(0, this.choque.quantas).forEach((matriz, i) => {
      poseDaMatriz(this.choque.agora[i], matriz);
    });
    if (this._colocado) return;
    this._colocado = true;
    copiarPose(this.cabecaAntes, this.cabecaAgora);
    this.choque.guardar();
    this.repousar();
  }

  /** O penteado como veio do ficheiro, sem velocidade, onde a cabeça está agora. */
  repousar() {
    copiarPose(this.cabeca, this.cabecaAgora);
    this.escala = this.cabeca.e;
    this._porAlvos();
    this.x.set(this.alvo);
    this.ant.set(this.alvo);
    for (let i = 0; i < this.giros.length; i += 4) this.giros.set(this.cabeca.q, i);
    this.ar.vento.fill(0);
    escreverGuias(this);
    this._anteriores.forEach((lista, i) => lista.set(this._ultimos[i]));
    this._misturar(1);
  }
  /** O penteado em repouso, levado para onde a cabeça está neste instante. */
  _porAlvos() {
    const { alvo } = this;
    const { repouso } = this.penteado;
    const { p, q, e } = this.cabeca;
    const g = giroDaCabeca;
    matrizDoGiro(q, g);
    for (let o = 0; o < repouso.length; o += 3) {
      const a = repouso[o] * e;
      const b = repouso[o + 1] * e;
      const c = repouso[o + 2] * e;
      alvo[o] = g[0] * a + g[1] * b + g[2] * c + p[0];
      alvo[o + 1] = g[3] * a + g[4] * b + g[5] * c + p[1];
      alvo[o + 2] = g[6] * a + g[7] * b + g[8] * c + p[2];
    }
  }

  /**
   * Avança o tempo. O cabelo fica sempre onde a cabeça está, mesmo que o tempo pedido não chegue a um passo inteiro.
   * @param {number} dt Em segundos.
   * @param {Ar | null} [ar]
   * @returns {number} Quantos passos se fizeram.
   */
  avancar(dt, ar = null) {
    if (dt > 0) this.pedido += dt;
    const faltam = Math.ceil((this.pedido - this.simulado) / PASSO - 1e-6);
    const passos = Math.min(PASSOS_POR_FOTOGRAMA, Math.max(0, faltam));
    this.simulado += (Math.max(0, faltam) - passos) * PASSO;
    this._saltar(Math.max(1, passos));
    if (this._podeDormir(ar)) {
      this.simulado += passos * PASSO;
      this._acabarFotograma();
      return 0;
    }
    for (let passo = 0; passo < passos; passo++) {
      this._passo(passo / passos, (passo + 1) / passos, ar);
      this.simulado += PASSO;
    }
    if (dt > 0) this._misturar(1 - (this.simulado - this.pedido) / PASSO);
    // sem tempo a passar (o jogo em pausa), o cabelo vai atrás da cabeça como está
    if (passos || dt <= 0) this._acabarFotograma();
    return passos;
  }
  _acabarFotograma() {
    copiarPose(this.cabecaAntes, this.cabecaAgora);
    this.choque.guardar();
  }

  /**
   * Ser posto noutro sítio (ou virado de repente) não é vento: leva-se tudo junto, com a velocidade que tinha.
   * @param {number} passos
   */
  _saltar(passos) {
    const { cabecaAntes: antes, cabecaAgora: agora } = this;
    const andou = Math.hypot(...[0, 1, 2].map((i) => agora.p[i] - antes.p[i]));
    const igual = Math.abs([0, 1, 2, 3].reduce((soma, i) => soma + agora.q[i] * antes.q[i], 0));
    const mudou = Math.abs(agora.e / antes.e - 1) > 0.01;
    // o lugar do osso conta a partir da origem do modelo, longe da cabeça: rodar também o faz andar
    const roda = Math.sqrt(Math.max(0, 1 - igual * igual)) * 2 * 1.8 * agora.e;
    const longe = andou > SALTO * agora.e * passos + roda || igual < SALTO_DE_GIRO ** passos;
    if (!longe && !mudou) return;
    this._levarTudo(antes, agora);
    copiarPose(antes, agora);
    this.choque.guardar();
    this.escala = agora.e;
  }
  /**
   * @param {Pose} de
   * @param {Pose} para
   */
  _levarTudo(de, para) {
    movimentoEntre(de, para, movimento);
    for (let o = 0; o < this.x.length; o += 3) {
      levar(movimento, this.x, o);
      levar(movimento, this.ant, o);
    }
    this._quietos = 0;
  }

  /** @param {Ar | null} ar */
  _podeDormir(ar) {
    const { cabecaAntes: antes, cabecaAgora: agora } = this;
    let mexeu = !!ar?.ha || this.fogo.ha;
    for (let i = 0; i < 3; i++) mexeu ||= Math.abs(antes.p[i] - agora.p[i]) > 1e-6;
    for (let i = 0; i < 4; i++) mexeu ||= Math.abs(antes.q[i] - agora.q[i]) > 1e-6;
    if (mexeu) this._quietos = 0;
    return this._quietos > PASSOS_ATE_DORMIR;
  }
  /** Uma propriedade mudou: se estava a dormir, volta a contar. */
  acordar() {
    this._quietos = 0;
  }

  /**
   * @param {number} de Onde o passo começa dentro do fotograma, de 0 a 1.
   * @param {number} ate
   * @param {Ar | null} ar
   */
  _passo(de, ate, ar) {
    this.meioPasso = PASSO / this.meios;
    this._acertarVelocidade();
    this.ar.encher();
    this.ar.rocar(1 - Math.exp(-7 * PASSO));
    this.ar.ler(ar, this.simulado);
    this.fogo.passo(PASSO, ar);
    let antes = de;
    for (let meio = 1; meio <= this.meios; meio++) {
      const instante = de + ((ate - de) * meio) / this.meios;
      this.choque.porNoInstante(antes, instante);
      if (meio === 1) this.choque.escolher(this.x);
      misturarPose(this.cabeca, this.cabecaAntes, this.cabecaAgora, instante);
      this.escala = this.cabeca.e;
      this._meioPasso();
      antes = instante;
    }
    this._anteriores.forEach((lista, i) => lista.set(this._ultimos[i]));
    const { guias, pontosDaGuia } = this.penteado;
    for (let guia = 0; guia < guias; guia++) medirGiros(this, guia * pontosDaGuia);
    escreverGuias(this);
    this._quietos = this._maisRapido() < QUIETO ? this._quietos + 1 : 0;
  }
  /** Se o número de meios passos mudou (ao longe são menos), a diferença guardada tem de valer a mesma velocidade. */
  _acertarVelocidade() {
    const { x, ant, meios } = this;
    const antes = this._meiosAntes ?? meios;
    /** @type {number} */
    this._meiosAntes = meios;
    if (antes === meios) return;
    for (let o = 0; o < x.length; o++) ant[o] = x[o] - ((x[o] - ant[o]) * antes) / meios;
  }
  _maisRapido() {
    const { x, ant } = this;
    let maior = 0;
    for (let o = 0; o < x.length; o++) maior = Math.max(maior, Math.abs(x[o] - ant[o]));
    return maior / this.meioPasso;
  }

  /**
   * O que muda com o tamanho de cada guia. Um fio curto quase não dobra: aguenta-se em pé e volta ao lugar. E o peso de
   * uma guia puxa todo pela raiz: num fio curto andava num meio passo mais do que um bocado mede, e a conta explodia.
   * @param {ReturnType<FisicaDoCabelo["_contas"]>} contas
   */
  _porTamanho({ queda, firme, mola }) {
    const { pontosDaGuia } = this.penteado;
    this.tamanhos.forEach((tamanho, guia) => {
      const bocado = (tamanho * this.escala) / (pontosDaGuia - 1);
      this.pesa[guia] = Math.min(1, (PUXA_NO_MAXIMO * bocado) / (queda * pontosDaGuia));
      this.curto[guia] = mola(CURTO_A_SEGURAR * firme * Math.max(0, 1 - tamanho / COMPRIDO));
    });
  }

  _meioPasso() {
    const { guias, pontosDaGuia } = this.penteado;
    this._porAlvos();
    const contas = this._contas();
    this._porTamanho(contas);
    for (let guia = 0; guia < guias; guia++) {
      const primeiro = guia * pontosDaGuia;
      alisar(this, primeiro, ALISA);
      moverGuia(this, guia, contas);
      darForma(this, primeiro, contas);
      acertarCadeia(this.x, primeiro * 3, pontosDaGuia, this.comprimentos, primeiro, this.escala);
      fecharGuia(this, primeiro);
    }
  }
  /** Os números deste meio passo, iguais para todas as guias. */
  _contas() {
    const { rigidez, molhado, peso, amortecimento } = this.propriedades;
    const dt = this.meioPasso;
    const firme = rigidez * (1 - 0.7 * molhado);
    const mola = (ritmo) => (ritmo * dt) ** 2 / (1 + (ritmo * dt) ** 2);
    return {
      dt,
      firme,
      mola,
      queda: GRAVIDADE * dt * dt,
      fica: Math.exp(-(2.2 + 1.6 * molhado) * amortecimento * dt),
      // quanto do penteado ainda se segura: molhado cede, e de cabeça para baixo também
      segura: (1 - 0.75 * molhado) * Math.max(0, giroDaCabeca[4]),
      dobra: mola(6 + 95 * firme),
      volta: Float64Array.from({ length: this.penteado.pontosDaGuia }, (_, i) =>
        mola(26 * firme * (1 - i / (this.penteado.pontosDaGuia - 1)) ** 2),
      ),
      giro: giroDaCabeca,
      leve: 1 / (Math.max(0.05, peso) * (1 + 2 * molhado)),
    };
  }

  /**
   * O que a placa vai ler, entre o passo anterior e o último.
   * @param {number} t De 0 a 1.
   */
  _misturar(t) {
    const quanto = Math.max(0, Math.min(1, t));
    [this.lugares, this.rotacoes].forEach((lista, qual) => {
      const antes = this._anteriores[qual];
      const agora = this._ultimos[qual];
      for (let i = 0; i < lista.length; i++) lista[i] = antes[i] + (agora[i] - antes[i]) * quanto;
    });
    this.versao++;
  }

  /**
   * Aproxima do penteado o que a placa vai ler, sem mexer na simulação: ao longe, o cabelo assenta e pára.
   * @param {number} quanto De 0 (nada) a 1 (como no ficheiro).
   */
  assentar(quanto) {
    if (quanto <= 0) return;
    const { lugares, rotacoes } = this;
    const { repouso } = this.penteado;
    for (let i = 0; i < lugares.length / 4; i++) {
      for (let eixo = 0; eixo < 3; eixo++) {
        lugares[i * 4 + eixo] += (repouso[i * 3 + eixo] - lugares[i * 4 + eixo]) * quanto;
        rotacoes[i * 4 + eixo] *= 1 - quanto;
      }
      lugares[i * 4 + 3] *= 1 - quanto;
    }
    if (quanto < 1 || !this._assente) this.versao++;
    /** @type {boolean} */
    this._assente = quanto >= 1;
  }

  /** O maior desvio do comprimento de um bocado, em partes de um. Serve para as provas. */
  get estica() {
    const { x, comprimentos, escala } = this;
    let pior = 0;
    for (let i = 0; i < comprimentos.length; i++) {
      if (!comprimentos[i]) continue;
      const o = i * 3;
      const tamanho = Math.hypot(x[o] - x[o - 3], x[o + 1] - x[o - 2], x[o + 2] - x[o - 1]);
      pior = Math.max(pior, Math.abs(tamanho / (comprimentos[i] * escala) - 1));
    }
    return pior;
  }
}
