// O que um Personagem faz quando não anda: um salto com sítio certo para cair, e subir ou descer uma escada.
// Enquanto dura, manda nele quem está aqui, e não o caminho nem o guião. Usado por corpos.js e andar.js.
import { ALTO_DO_ARCO } from "../extras/navegacao-saltos.js";

/** Quantas forças de salto se experimentam, da mais fraca à mais forte. */
const TENTATIVAS = 12;
/** Um salto que não acaba neste tempo a mais, em segundos, desiste. */
const TEMPO_A_MAIS = 3;
/** Sem sair do sítio durante este tempo, em segundos, quem está na escada volta para trás. */
const PACIENCIA = 1.5;
/** Os pés passam um pouco acima da beira para ela não os prender, em metros. */
const ACIMA_DA_BEIRA = 0.05;
/** Mais alto do que isto acima do alvo, em metros, ainda não chegou. */
const DESNIVEL = 0.5;
/** A força com que se salta de uma escada, em relação ao salto normal. */
const LARGAR_A_SALTAR = 0.5;

/**
 * A força e o tempo de um salto. Escolhe o mais baixo que lá chega.
 * @param {object} opcoes
 * @param {number} opcoes.distancia Na horizontal, em metros.
 * @param {number} opcoes.sobe Em metros. Menos de 0: cai.
 * @param {number} opcoes.velocidade A maior de quem salta, em m/s.
 * @param {number} opcoes.gravidade Em m/s².
 * @param {number} opcoes.salto A maior força, em m/s.
 * @param {number} [opcoes.teto] A altura livre por cima, em metros.
 * @returns {{ forca: number, tempo: number } | null} null se não consegue.
 */
export function contaDoSalto({ distancia, sobe, velocidade, gravidade, salto, teto = Infinity }) {
  if (!(salto > 0 && gravidade > 0 && velocidade > 0)) return null;
  const maisBaixa = Math.sqrt(2 * gravidade * (Math.max(sobe, 0) + ALTO_DO_ARCO));
  for (let vez = 0; vez <= TENTATIVAS; vez++) {
    const forca = Math.min(salto, maisBaixa + ((salto - maisBaixa) * vez) / TENTATIVAS);
    if (forca ** 2 / (2 * gravidade) > teto) return null;
    // para subir a uma beira é preciso passar um pouco acima dela
    const aoQuadrado = forca ** 2 - 2 * gravidade * (sobe > 0 ? sobe + 0.1 : sobe);
    if (aoQuadrado < 0) continue;
    const tempo = (forca + Math.sqrt(aoQuadrado)) / gravidade;
    if (distancia / tempo <= velocidade) return { forca, tempo };
  }
  return null;
}

/**
 * @param {number[]} de
 * @param {number[]} ate
 * @returns {number} A distância na horizontal.
 */
const longe = (de, ate) => Math.hypot(ate[0] - de[0], ate[2] - de[2]);

/** Um salto até um ponto. Acerta o voo a cada passo, para cair no sítio. */
export class Voo {
  /**
   * @param {import("./corpos.js").Personagem} quem
   * @param {number[]} alvo
   * @param {number} tempo Que o voo demora, em segundos.
   */
  constructor(quem, alvo, tempo) {
    /** @type {import("./corpos.js").Personagem} */
    this.quem = quem;
    /** @type {number[]} */
    this.alvo = alvo;
    /** @type {number} */
    this.tempo = tempo;
    /** @type {number} */
    this.passou = 0;
  }

  /**
   * @param {number} dt
   * @returns {boolean} Ainda vai no ar?
   */
  passo(dt) {
    const { quem, alvo } = this;
    this.passou += dt;
    const pes = quem.agita().pe;
    const falta = Math.max(this.tempo - this.passou, dt);
    const maior = quem.velocidade * Math.max(1, quem.corrida) * 1.2;
    // numa queda sai logo da beira à velocidade de andar: devagar, o corpo voltava a pousar nela
    const aCair = pes[1] > alvo[1] + DESNIVEL;
    const precisa = Math.max(longe(pes, alvo) / falta, aCair ? quem.velocidade : 0);
    const rapidez = Math.min(precisa, maior, longe(pes, alvo) / dt);
    const comprimento = longe(pes, alvo) || 1;
    const anda = [0, 2].map((eixo) => ((alvo[eixo] - pes[eixo]) / comprimento) * rapidez);
    quem.vy = Math.max(-50, quem.vy - quem.gravidade * dt);
    quem.moverCorpo(anda, quem.vy, dt);
    quem.virarPara(anda, dt);
    // ainda na beira de cima: continua a andar até cair
    const pousou = quem.noChao && this.passou > 0.1 && !(aCair && this.passou < this.tempo + 1);
    if (pousou) quem.emitir("aterrou");
    return !pousou && this.passou < this.tempo + TEMPO_A_MAIS;
  }

  /** Um salto não se larga a meio. */
  largar() {}
}

/** Subir ou descer uma escada, desde que se agarra até ficar de pé no outro lado. */
export class Subida {
  /**
   * @param {import("./corpos.js").Personagem} quem
   * @param {import("./ligacoes.js").Escada} escada
   * @param {object} opcoes
   * @param {1 | -1} opcoes.sentido 1: para cima. -1: para baixo.
   * @param {number[] | null} [opcoes.ate] Onde fica de pé no fim. null: logo a seguir à escada.
   * @param {number[] | null} [opcoes.puxou] Para onde o jogador andava quando a agarrou. null: vai sozinho.
   */
  constructor(quem, escada, { sentido, ate = null, puxou = null }) {
    /** @type {import("./corpos.js").Personagem} */
    this.quem = quem;
    /** @type {import("./ligacoes.js").Escada} */
    this.escada = escada;
    /** @type {number} Para onde vai agora: 1, -1, ou 0 parado. */
    this.sentido = sentido;
    /** @type {number} O sentido em que a agarrou. */
    this.agarrou = sentido;
    /** @type {number[] | null} */
    this.ate = ate;
    /** @type {number[] | null} */
    this.puxou = puxou;
    /** @type {"entra" | "sobe" | "sai"} */
    this.fase = "entra";
    /** @type {number} Segundos sem sair do sítio. */
    this.parado = 0;
    /** @type {number[]} Onde estava no passo anterior. */
    this.estava = [Infinity, 0, 0];
    /** @type {boolean} O boneco usa a animação de trepar? */
    this.trepa = true;
  }

  /** @returns {number} A velocidade da animação de trepar: -1 a descer, 0 parado. */
  get ritmo() {
    return this.fase === "sobe" ? this.sentido : 1;
  }

  /**
   * @param {number} dt
   * @param {number[]} quer Para onde o jogador empurra, [x, z].
   * @returns {boolean} Ainda está na escada?
   */
  passo(dt, quer) {
    const { quem, escada } = this;
    if (!escada.arvore || quem._empurrado[0] || quem._empurrado[1]) return false;
    if (this.puxou && quem.comandos.premido("saltar")) return this.saltarFora();
    const pes = quem.agita().pe;
    this.lerSentido(quer);
    this.verSePrendeu(dt, pes);
    const continua = this[this.fase](dt, pes);
    quem.virarPara(
      escada.fora().map((valor) => -valor),
      dt,
    );
    return continua;
  }

  /**
   * Para o jogador: a tecla com que agarrou a escada continua, a contrária volta atrás.
   * @param {number[]} quer Para onde empurra, [x, z].
   */
  lerSentido(quer) {
    if (!this.puxou || this.fase !== "sobe") return;
    const igual = quer[0] * this.puxou[0] + quer[1] * this.puxou[1];
    this.sentido = Math.abs(igual) < 0.3 ? 0 : Math.sign(igual) * this.agarrou;
  }

  /**
   * Quem vai sozinho e encontra alguém no caminho volta para trás.
   * @param {number} dt
   * @param {number[]} pes Onde tem os pés, no mundo.
   */
  verSePrendeu(dt, pes) {
    const andou = Math.hypot(...pes.map((valor, eixo) => valor - this.estava[eixo]));
    this.estava = pes;
    this.parado = this.puxou || andou > 0.2 * dt ? 0 : this.parado + dt;
    if (this.parado < PACIENCIA) return;
    this.parado = 0;
    this.sentido = -this.sentido;
    this.ate = null;
    this.fase = "sobe";
  }

  /**
   * Chega-se à escada, sem mudar de altura.
   * @param {number} dt
   * @param {number[]} pes Onde tem os pés, no mundo.
   * @returns {boolean}
   */
  entra(dt, pes) {
    const linha = this.escada.naLinha(pes[1], this.quem.agita().raio);
    if (longe(pes, linha) < 0.06) this.fase = "sobe";
    else this.irPara(pes, linha, ACIMA_DA_BEIRA, dt);
    return true;
  }

  /**
   * @param {number} dt
   * @param {number[]} pes Onde tem os pés, no mundo.
   * @returns {boolean}
   */
  sobe(dt, pes) {
    const { quem, escada, sentido } = this;
    const { baixo, cima } = escada.alturas();
    const linha = escada.naLinha(pes[1], quem.agita().raio);
    const anda = [0, 2].map((eixo) => (linha[eixo] - pes[eixo]) * 8);
    quem.moverCorpo(anda, sentido * escada.velocidade, dt);
    if (sentido > 0 && pes[1] >= cima + ACIMA_DA_BEIRA) this.fase = "sai";
    // chegou ao chão, em baixo
    return !(sentido < 0 && (pes[1] <= baixo + 0.03 || (quem.noChao && pes[1] < cima - 0.3)));
  }

  /**
   * Já em cima: um passo em frente, até ter chão debaixo dos pés.
   * @param {number} dt
   * @param {number[]} pes Onde tem os pés, no mundo.
   * @returns {boolean}
   */
  sai(dt, pes) {
    const fim = this.ate ?? this.escada.topo();
    this.irPara(pes, fim, 0, dt);
    return longe(pes, fim) > 0.12;
  }

  /**
   * @param {number[]} pes
   * @param {number[]} ate
   * @param {number} acima Quanto quer estar acima da altura de «ate».
   * @param {number} dt
   */
  irPara(pes, ate, acima, dt) {
    const rapidez = Math.min(this.escada.velocidade, longe(pes, ate) / dt);
    const comprimento = longe(pes, ate) || 1;
    const anda = [0, 2].map((eixo) => ((ate[eixo] - pes[eixo]) / comprimento) * rapidez);
    this.quem.moverCorpo(anda, (ate[1] + acima - pes[1]) * 2, dt);
  }

  /** @returns {false} */
  saltarFora() {
    const { quem, escada } = this;
    const [foraX, foraZ] = escada.fora();
    quem.saltar(quem.salto * LARGAR_A_SALTAR);
    quem.larguei = quem.jogo.tempo;
    quem._empurrado = [foraX * 4, foraZ * 4];
    return false;
  }
}

/**
 * A escada que este boneco agarra, se estiver a andar contra ela.
 * @param {import("./corpos.js").Personagem} quem
 * @param {number[]} quer Para onde anda, [x, z].
 * @returns {Subida | null}
 */
export function agarrarEscada(quem, quer) {
  const escadas = quem.arvore._grupos.get("_escadas");
  if (!escadas?.size || Math.hypot(...quer) < 0.3) return null;
  if (quem.jogo.tempo - (quem.larguei ?? -1) < 0.4) return null;
  const { pe: pes, raio } = quem.agita();
  for (const escada of escadas) {
    const sentido = escada.agarra(pes, raio, quer);
    if (sentido) return new Subida(quem, escada, { sentido, puxou: [...quer] });
  }
  return null;
}
