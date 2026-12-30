// Navegacao2D: o mapa de por onde se anda numa vista de cima, lido das paredes da cena.
import { Navegador2D } from "../extras/navegacao2d.js";
import { CorpoFixo2D } from "./corpos2d.js";
import { P } from "./no3d.js";
import { No2D, render2dDe } from "./no2d.js";
import { Mapa2D } from "./visuais2d.js";

/** @typedef {import("../extras/navegacao2d.js").Obstaculo} Obstaculo */
/** @typedef {import("../extras/navegacao2d.js").Corpo} Corpo */

// no jogo, volta a ver se as paredes mudaram quando o mapa lido já tem esta idade, em segundos
const VALIDADE = 0.5;

/**
 * Os blocos sólidos de um Mapa2D (já juntos em retângulos pelo próprio mapa).
 * @param {Mapa2D} no
 * @returns {Obstaculo[]}
 */
function doMapa(no) {
  const lugar = no.mundo2d;
  return (no._mapa?._solidos ?? []).map((bloco) => ({
    x: lugar.x + bloco.x,
    y: lugar.y + bloco.y,
    meiaLargura: bloco.l / 2,
    meiaAltura: bloco.a / 2,
    angulo: 0,
    raio: 0,
  }));
}

/**
 * Um CorpoFixo2D, com as mesmas medidas que dá à física.
 * @param {CorpoFixo2D} no
 * @returns {Obstaculo}
 */
function doCorpo(no) {
  const lugar = no.mundo2d;
  const bola = no.forma === "bola";
  return {
    x: lugar.x,
    y: lugar.y,
    meiaLargura: bola ? 0 : Math.abs(no.tamanho[0] * lugar.sx) / 2,
    meiaAltura: bola ? 0 : Math.abs(no.tamanho[1] * lugar.sy) / 2,
    angulo: lugar.rot,
    raio: bola ? no.raio * Math.max(Math.abs(lugar.sx), Math.abs(lugar.sy)) : 0,
  };
}

/**
 * Tudo o que é parede debaixo deste nó.
 * @param {import("./no3d.js").NoCena} raiz
 * @returns {{ obstaculos: Obstaculo[], origem: number[] }} origem: o canto do primeiro Mapa2D.
 */
function paredesDe(raiz) {
  const obstaculos = [];
  let origem = null;
  const ver = (no) => {
    if (no instanceof Mapa2D) {
      origem ??= [...no.mundo];
      obstaculos.push(...doMapa(no));
    } else if (no instanceof CorpoFixo2D) obstaculos.push(doCorpo(no));
    for (const filho of no.filhos ?? []) ver(filho);
  };
  ver(raiz);
  return { obstaculos, origem: origem ?? [0, 0] };
}

/** Aceita um ponto [x, y] ou um nó 2D. */
const pontoDe = (alvo) => (Array.isArray(alvo) ? alvo : alvo.mundo);

export class Navegacao2D extends No2D {
  static marca = "navegacao";
  static descricao =
    "Mapa de por onde se anda numa vista de cima, lido dos sólidos do Mapa2D e dos CorpoFixo2D. " +
    "Com ele, o Inimigo2D em «vista de cima» contorna as paredes. Num guião: caminho(de, para).";
  static props = {
    casa: P.numero(0.25, {
      min: 0.05,
      max: 2,
      passo: 0.05,
      unidade: "m",
      grupo: "Navegação",
      rotulo: "Tamanho da casa",
      dica: "Uma passagem só se vê se for uma casa mais larga do que quem anda.",
    }),
    raio: P.numero(0.4, {
      min: 0,
      max: 10,
      passo: 0.05,
      unidade: "m",
      grupo: "Navegação",
      rotulo: "Raio de quem anda",
      dica: "Para caminho() sem corpo e para o desenho. O Inimigo2D usa o tamanho dele.",
    }),
    area: P.vetor([0, 0], {
      eixos: ["L", "A"],
      min: 0,
      passo: 1,
      unidade: "m",
      grupo: "Navegação",
      rotulo: "Área (0 = automática)",
      dica: "0: à volta das paredes, e por fora anda-se livremente. Com medidas: centrada no nó, fora não se anda.",
    }),
    mostrarNoEditor: P.sim(true, { grupo: "Navegação", rotulo: "Mostrar no editor" }),
    pintar: P.sim(false, {
      grupo: "Navegação",
      rotulo: "Mostrar no jogo",
      dica: "Verde: onde cabe o centro de quem anda. Vermelho: onde não cabe.",
    }),
  };
  static leves = [...No2D.leves, "raio", "mostrarNoEditor", "pintar"];

  /** @type {Navegador2D | null} o mapa lido; null: ainda por ler */
  _navegador;
  /** @type {string} o que se leu, para saber se mudou */
  _assinatura;
  /** @type {number} segundos de jogo desde a última leitura */
  _idade;

  construir() {
    this._navegador = null;
    this._assinatura = "";
    this._idade = 0;
  }

  desconstruir() {
    this._navegador = null;
  }

  entrar() {
    super.entrar();
    this.arvore._porNoGrupo("_navegacao2d", this);
  }

  sair() {
    this.arvore?._tirarDoGrupo("_navegacao2d", this);
    super.sair();
  }

  atualizar(dt) {
    this._idade += dt;
  }

  _area() {
    const [largura, altura] = this.area;
    if (!(largura > 0 && altura > 0)) return null;
    const [x, y] = this.mundo;
    return [x - largura / 2, y - altura / 2, x + largura / 2, y + altura / 2];
  }

  /** Lê as paredes. Só refaz as grelhas se alguma coisa mudou. */
  _ler() {
    this._idade = 0;
    const { obstaculos, origem } = paredesDe(this.arvore.raiz);
    const area = this._area();
    const assinatura = JSON.stringify([this.casa, area, origem, obstaculos]);
    if (this._navegador && assinatura === this._assinatura) return this._navegador;
    this._assinatura = assinatura;
    this._navegador = new Navegador2D(obstaculos, { casa: this.casa, area, origem });
    return this._navegador;
  }

  /** O mapa em dia: lido da primeira vez, e revisto de meio em meio segundo de jogo. */
  get navegador() {
    return this._navegador && this._idade < VALIDADE ? this._navegador : this._ler();
  }

  /** Lê já as paredes outra vez (depois de abrir uma porta ou mudar o mapa). */
  refazer() {
    this._navegador = null;
    return this;
  }

  /**
   * Este nó serve para este ponto? (com área marcada, só lá dentro)
   * @param {number[]} ponto
   */
  cobre(ponto) {
    const area = this._area();
    return !area || (ponto[0] >= area[0] && ponto[1] >= area[1] && ponto[0] <= area[2] && ponto[1] <= area[3]);
  }

  /**
   * Os pontos a seguir de «de» até «para» (o primeiro é «de»), à volta das paredes.
   * @param {number[] | No2D} de
   * @param {number[] | No2D} para
   * @param {Corpo} [corpo] Raio de quem anda, ou [meia largura, meia altura].
   * @returns {number[][] | null} null: não há caminho.
   */
  caminho(de, para, corpo = this.raio) {
    return this.navegador.caminho(pontoDe(de), pontoDe(para), corpo);
  }

  /**
   * O corpo pode ter o centro neste ponto?
   * @param {number[] | No2D} ponto
   * @param {Corpo} [corpo]
   */
  livre(ponto, corpo = this.raio) {
    return this.navegador.livre(pontoDe(ponto), corpo);
  }

  /**
   * O corpo vai de um ao outro em linha reta sem bater?
   * @param {number[] | No2D} de
   * @param {number[] | No2D} para
   * @param {Corpo} [corpo]
   */
  aDireito(de, para, corpo = this.raio) {
    return this.navegador.aDireito(pontoDe(de), pontoDe(para), corpo);
  }

  desenhar() {
    if (!this.visivelNoMundo || !(this.editor ? this.mostrarNoEditor : this.pintar)) return;
    const desenho = render2dDe(this);
    if (!desenho) return;
    // no editor as paredes mexem-se com o rato: vê-se a cada fotograma se alguma mudou
    const navegador = this.editor ? this._ler() : this.navegador;
    const camada = this.mundo2d.camada + 1000;
    navegador.percorrer(this.raio, (x, y, largura, altura, tapada) => {
      const cor = tapada ? "#ef4444" : "#22c55e";
      const alfa = tapada ? 0.32 : 0.14;
      desenho.sprite(desenho.branco, x, y, largura, altura, { cor, alfa, camada, semLuz: true });
    });
  }
}
