// Ragdoll: um Modelo com ossos passa a ser corpos ligados por juntas, e cai com a física. E volta a levantar-se.
import { decompor, compor, multiplicar } from "../core/mat.js";
import {
  direcaoDe,
  distanciaEntre,
  entre,
  entreRotacoes,
  escalar,
  esticar,
  rodarVetor,
  somar,
  tirar,
} from "../core/vetores.js";
import { lugarDe, rotacaoDe } from "../r3d/ossos.js";
import { AjusteDoModelo, lugarDoModelo, nomesDoTexto } from "./ajuste-do-modelo.js";
import { inversa, ponto } from "./contas.js";
import { P } from "./no3d.js";
import { CorposDoRagdoll } from "./ragdoll-corpos.js";
import { frenteDoCorpo, planoDoRagdoll } from "./ragdoll-plano.js";

/** @typedef {import("../core/vetores.js").Vetor} Vetor */

/** Um empurrão conta todo a esta distância do sítio onde bateu, e metade no resto do corpo. */
const RAIO_DO_EMPURRAO = 0.4;
const NO_CORPO_TODO = 0.6;
/** Está quieto abaixo desta velocidade (m/s), durante este tempo. Ao fim de muito tempo contenta-se com mais. */
const QUIETO = 0.1;
const TEMPO_QUIETO = 0.5;
const PACIENCIA = 0.02;
const GRAUS = 180 / Math.PI;

export class Ragdoll extends AjusteDoModelo {
  static descricao =
    "Um Modelo com ossos cai como um corpo, com juntas que dobram até onde dobra uma pessoa. " +
    "Põe-no dentro do Modelo. Num Personagem cai sozinho ao morrer. Num guião: " +
    "ragdoll.cair({ empurrao: [0, 2, 5] }) e ragdoll.levantar().";
  static ordem = 100;
  static noEditor = false;
  static props = {
    aoMorrer: P.sim(true, {
      grupo: "Queda",
      rotulo: "Cai ao morrer",
      dica: "Quando o Personagem ou o Inimigo que leva o modelo emite «morreu». Leva o empurrão do golpe.",
    }),
    massa: P.numero(70, {
      grupo: "Queda",
      min: 0.1,
      max: 100000,
      passo: 1,
      unidade: "kg",
      rotulo: "Peso",
    }),
    atrito: P.numero(0.8, { grupo: "Queda", min: 0, max: 2, passo: 0.05 }),
    travao: P.numero(3, {
      grupo: "Queda",
      min: 0,
      max: 30,
      passo: 0.5,
      unidade: "1/s",
      rotulo: "Travão das juntas",
      dica: "Quanto custa rodar cada peça: pouco é um boneco de trapos, muito é um corpo pesado.",
    }),
    congela: P.sim(true, {
      grupo: "Queda",
      rotulo: "Fica quieto no fim",
      dica: "Depois de assentar, os corpos saem da física e fica só a pose: não gasta. Outro empurrão acorda-o.",
    }),
    ossos: P.texto("", {
      grupo: "Ossos",
      dica:
        "Vazio: as partes de uma pessoa. Senão, os ossos que passam a ser corpos, separados por vírgulas: serve para " +
        "um animal ou uma máquina. As juntas ficam entre cada um e o que o segura.",
    }),
  };
  static sinais = ["caiu", "assentou", "levantou"];

  construir() {
    super.construir();
    /** @type {CorposDoRagdoll | null} Enquanto está na física. */
    this._corpos = null;
    /** @type {Float32Array | null} Os ossos no mundo, quando já não está na física. */
    this._pose = null;
    /** @type {{ passou: number, dura: number, lugares: Float32Array, rotacoes: Float32Array } | null} */
    this._aLevantar = null;
    /** @type {number} Há quanto tempo está quieto. */
    this._quieto = 0;
    /** @type {number} */
    this._desde = 0;
    /** @type {boolean} Já disse que assentou. */
    this._assentou = false;
    /** @type {boolean} Caiu por o Personagem ter morrido: se ele reviver, levanta-se. */
    this._porMorte = false;
  }
  desconstruir() {
    this._esquecer();
    super.desconstruir();
  }
  pronto() {
    super.pronto();
    if (this.editor) return;
    const quem = this._acharQuem();
    if (!quem) return;
    this.ligar(quem.sinal("morreu"), () => {
      if (!this.aoMorrer || !this.ligado) return;
      this.cair({ empurrao: this._doGolpe(quem) });
      this._porMorte = this.caido;
    });
  }
  /** O Personagem de cima, mesmo antes de haver modelo. */
  _acharQuem() {
    let no = this.alvoDoModelo ?? this.pai;
    while (no && !no.aAndarA) no = no.pai;
    return no;
  }
  /** O empurrão do golpe que matou, com um pouco para cima. @param {import("./personagem.js").Personagem} quem */
  _doGolpe(quem) {
    const [x, z] = quem._empurrado;
    return [x, Math.hypot(x, z) * 0.2, z];
  }
  /** @param {string} nome */
  _mudarLeve(nome) {
    return ["ligado", "peso", "aoMorrer", "congela", "massa", "atrito", "travao"].includes(nome);
  }

  preparar() {
    const nomes = nomesDoTexto(this.ossos);
    /** @type {import("./ragdoll-plano.js").Peca[]} */
    this._pecas = planoDoRagdoll(this._emQual.gltf, nomes);
  }

  /** Está caído (na física, ou já quieto)? */
  get caido() {
    return !!(this._corpos || this._pose);
  }
  /** Os corpos na física: [{ nome, corpo }]. Vazio quando não está a cair. */
  get pecas() {
    return (this._corpos?.corpos ?? []).map((corpo, qual) => ({
      nome: this._pecas[qual].nome,
      corpo,
    }));
  }
  /** Onde está a anca (a primeira peça), no mundo. De pé, onde está o modelo. @returns {Vetor} */
  get mundo() {
    if (!this._corpos)
      return this._pose ? lugarDe(this._pose, this._pecas[0].no) : (this._dono?.mundo ?? [0, 0, 0]);
    const { x, y, z } = this._corpos.corpos[0].estado();
    return [x, y, z];
  }

  /**
   * Cai já, da pose em que está. Se já caiu, só leva o empurrão.
   * @param {{ empurrao?: Vetor, osso?: string, ponto?: Vetor }} [opcoes] empurrao: em m/s, no mundo. osso: a peça
   *   em que bate («cabeca», «mao direita», «coxa esquerda», ou o nome do osso). ponto: o sítio, no mundo.
   * @returns {boolean} false: não há física, ou o modelo não serve (o erro está na consola).
   */
  cair({ empurrao = [0, 0, 0], osso = "", ponto: onde } = {}) {
    if (!this.jogo.fisica || !this._achar()) return false;
    if (this._corpos) {
      this._corpos.empurrar(this._campo(empurrao, this._sitioDe(osso, onde)));
      this._quieto = 0;
      this._assentou = false;
      return true;
    }
    const jaCaido = !!this._pose;
    const modelo = this._emQual;
    this._dono.matriz;
    modelo._atualizar();
    const quem = this.personagem;
    const jaIa =
      quem && !jaCaido ? [quem.aAndarA[0], quem.noChao ? 0 : quem.vy, quem.aAndarA[1]] : [0, 0, 0];
    const doEmpurrao = this._campo(empurrao, this._sitioDe(osso, onde));
    this._corpos = new CorposDoRagdoll(this.jogo.fisica, modelo, this._pecas, {
      massa: this.massa,
      travao: this.travao,
      atrito: this.atrito,
      dados: this,
      velocidade: (lugar) => somar(jaIa, doEmpurrao(lugar)),
    });
    this._pose = null;
    this._aLevantar = null;
    this._quieto = 0;
    this._desde = 0;
    this._assentou = false;
    this._dono.emQueda = true;
    quem?.suspender(true);
    modelo.juntarAjuste(this);
    if (!jaCaido) this.emitir("caiu");
    return true;
  }

  /** Onde bate o empurrão. Sem osso nem ponto, no peito. @param {string} nome @param {Vetor} [onde] */
  _sitioDe(nome, onde) {
    if (onde) return onde;
    const qual = nome
      ? this._qualPeca(nome)
      : this._pecas.findIndex(({ tipo }) => tipo === "peito");
    const { no } = this._pecas[Math.max(0, qual)];
    return ponto(lugarDoModelo(this._emQual).noMundo, lugarDe(this._emQual._mundo, no));
  }
  /** @param {string} nome */
  _qualPeca(nome) {
    const { nos } = this._ossos;
    const qual = this._pecas.findIndex((peca) => peca.nome === nome || nos[peca.no].nome === nome);
    if (qual >= 0) return qual;
    const existem = this._pecas.map((peca) => peca.nome).join(", ");
    throw new Error(`${this.caminho}: não há a peça «${nome}». Há: ${existem}`);
  }
  /**
   * A velocidade que um empurrão dá a cada sítio do corpo.
   * @param {Vetor} empurrao
   * @param {Vetor} bateu
   * @returns {(lugar: Vetor) => Vetor}
   */
  _campo(empurrao, bateu) {
    return (lugar) => {
      const perto = Math.exp(-((distanciaEntre(lugar, bateu) / RAIO_DO_EMPURRAO) ** 2));
      return esticar(empurrao, NO_CORPO_TODO + (1 - NO_CORPO_TODO) * perto);
    };
  }

  atualizar(dt) {
    if (!this.caido) return;
    const reviveu = this._porMorte && !this.personagem?.morto;
    if (reviveu || this._emQual !== this._dono?.modelo) return void this._esquecer();
    if (!this._corpos) return;
    this._corpos.passo(dt);
    this._levarAPersonagem();
    this._desde += dt;
    const lento = this._corpos.rapidez < QUIETO + this._desde * PACIENCIA;
    this._quieto = lento ? this._quieto + dt : 0;
    if (this._quieto < TEMPO_QUIETO || this._assentou) return;
    if (this.congela) this._congelar();
    this._assentou = true;
    this.emitir("assentou");
  }

  /** O Personagem vai com o corpo: é ele que a câmara segue. Fica no chão, por baixo da anca. */
  _levarAPersonagem() {
    const quem = this.personagem;
    if (!quem) return;
    const [x, y, z] = this.mundo;
    const filtro = { fixos: true };
    const chao = this.jogo.fisica.raio([x, y, z], [0, -1, 0], 3, null, filtro);
    const pes = chao ? y - chao.distancia : y - 1;
    if (!quem.corpo) return void quem.porEm(x, pes, z);
    const { centro } = quem._lugar();
    const origem = quem.mundo;
    quem.corpo.moverPara(
      x + centro[0] - origem[0],
      pes + centro[1] - origem[1],
      z + centro[2] - origem[2],
    );
  }

  /** Guarda a pose e tira os corpos da física. */
  _congelar() {
    this._pose = this._ossosNoMundo();
    this._corpos.remover();
    this._corpos = null;
  }
  _ossosNoMundo() {
    const { noMundo } = lugarDoModelo(this._emQual);
    const pose = new Float32Array(this._emQual._mundo.length);
    this._corpos?.escrever(this._emQual);
    for (const no of this._ossos.ordem)
      multiplicar(pose, noMundo, this._emQual._mundo, 0, no * 16, no * 16);
    return pose;
  }
  _esquecer() {
    this._corpos?.remover();
    this._corpos = null;
    this._pose = null;
    this._aLevantar = null;
    this._porMorte = false;
    if (this._dono) this._dono.emQueda = false;
    if (this.personagem?.suspenso) this.personagem.suspender(false);
    this._emQual?.tirarAjuste(this);
  }

  /**
   * Volta à animação, de pé no sítio onde caiu.
   * @param {{ segundos?: number }} [opcoes] Quanto demora a levantar-se.
   */
  levantar({ segundos = 0.7 } = {}) {
    if (!this.caido) return this;
    const pose = this._corpos ? this._ossosNoMundo() : this._pose;
    const quem = this.personagem;
    if (quem) {
      this._virarQuem(quem, pose);
      quem.suspender(false);
    }
    this._corpos?.remover();
    this._corpos = null;
    this._pose = null;
    this._porMorte = false;
    this._dono.matriz;
    this._aLevantar = { passou: 0, dura: Math.max(0.01, segundos), ...this._posesLocais(pose) };
    return this;
  }

  /**
   * De barriga para o ar, levanta-se virado para os pés. De barriga para baixo, para a cabeça.
   * @param {import("./personagem.js").Personagem} quem
   * @param {Float32Array} pose
   */
  _virarQuem(quem, pose) {
    const cabeca = this._pecas.find(({ tipo }) => tipo === "cabeca");
    if (!cabeca) return;
    const anca = this._pecas[0].no;
    const paraACabeca = tirar(lugarDe(pose, cabeca.no), lugarDe(pose, anca));
    if (Math.abs(paraACabeca[1]) > Math.hypot(paraACabeca[0], paraACabeca[2])) return;
    const emRepouso = rotacaoDe(this._ossos.repouso, anca);
    const semRepouso = [-emRepouso[0], -emRepouso[1], -emRepouso[2], emRepouso[3]];
    const barriga = rodarVetor(
      rotacaoDe(pose, anca),
      rodarVetor(semRepouso, frenteDoCorpo(this._ossos)),
    );
    const sentido = direcaoDe(esticar(paraACabeca, barriga[1] > 0 ? -1 : 1));
    if (escalar(sentido, sentido) < 0.5) return;
    quem.rot[1] = Math.atan2(sentido[0], sentido[2]) * GRAUS + (quem.frenteZ ? 0 : 180);
  }

  /** A pose do mundo, vista por cada osso a partir do pai dele. @param {Float32Array} pose */
  _posesLocais(pose) {
    const { nos, ordem } = this._ossos;
    const { noModelo } = lugarDoModelo(this._emQual);
    const lugares = new Float32Array(nos.length * 3);
    const rotacoes = new Float32Array(nos.length * 4);
    const lugar = [0, 0, 0];
    const rotacao = [0, 0, 0, 1];
    const local = new Float32Array(16);
    for (const no of ordem) {
      const { pai } = nos[no];
      const doPai = pai < 0 ? noModelo : inversa(pose.subarray(pai * 16, pai * 16 + 16));
      multiplicar(local, doPai, pose, 0, no * 16);
      decompor(local, lugar, rotacao, [1, 1, 1]);
      lugares.set(lugar, no * 3);
      rotacoes.set(rotacao, no * 4);
    }
    return { lugares, rotacoes };
  }

  desenhar(dt) {
    if (!this._aLevantar) return;
    this._aLevantar.passou += dt;
    if (this._aLevantar.passou < this._aLevantar.dura) return;
    this._esquecer();
    this.emitir("levantou");
  }

  /** @param {import("../r3d/modelo.js").Modelo} modelo */
  ajustar(modelo) {
    if (this._corpos) this._corpos.escrever(modelo);
    else if (this._pose) {
      const { noModelo } = lugarDoModelo(modelo);
      for (const no of this._ossos.ordem)
        multiplicar(modelo._mundo, noModelo, this._pose, 0, no * 16, no * 16);
    } else if (this._aLevantar) this._misturar(modelo);
  }

  /** Entre a pose em que caiu e a da animação. @param {import("../r3d/modelo.js").Modelo} modelo */
  _misturar(modelo) {
    const { passou, dura, lugares, rotacoes } = this._aLevantar;
    const feito = Math.min(1, passou / dura);
    const quanto = feito * feito * (3 - 2 * feito);
    const [animada] = modelo._pose;
    const local = new Float32Array(16);
    for (const no of this._ossos.ordem) {
      const deLugar = lugares.subarray(no * 3, no * 3 + 3);
      const deRotacao = rotacoes.subarray(no * 4, no * 4 + 4);
      const lugar = entre(deLugar, animada.t.subarray(no * 3, no * 3 + 3), quanto);
      const rotacao = entreRotacoes(deRotacao, animada.r.subarray(no * 4, no * 4 + 4), quanto);
      compor(local, lugar, rotacao, animada.s.subarray(no * 3, no * 3 + 3));
      const { pai } = this._ossos.nos[no];
      if (pai < 0) modelo._mundo.set(local, no * 16);
      else multiplicar(modelo._mundo, modelo._mundo, local, pai * 16, 0, no * 16);
    }
  }
}
