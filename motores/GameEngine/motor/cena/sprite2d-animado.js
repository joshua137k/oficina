// SpriteAnimado2D (AnimatedSprite2D da Godot): folhas de sprites com animações por nome, fps, ciclo e sinais.
import { P } from "./no3d.js";
import { No2D, ancoraNoMundo, render2dDe } from "./no2d.js";
import { textura2dDe } from "./visuais2d.js";
import { FPS_POR_OMISSAO, quadroEm } from "./sprite-animacoes.js";

const LA = ["L", "A"];

/**
 * @typedef {object} OpcoesDeTocar
 * @property {boolean} [reiniciar] Começa do princípio, mesmo que já esteja a tocar a mesma.
 * @property {boolean} [ciclo] true repete, false toca uma vez. Sem isto vale o «repetir» da animação.
 * @property {number} [velocidade] A multiplicar pela do nó. Negativa anda para trás, a partir do fim.
 * @property {number} [fase] Onde começa: 0 é o princípio, 0.5 o meio.
 * Serve para trocar de andar para correr sem perder o passo.
 */

/** Quantos segundos dura uma volta. @param {import("./sprite-animacoes.js").AnimacaoDoSprite} animacao */
const segundosDe = ({ quadros, fps = FPS_POR_OMISSAO }) => quadros / fps;

/** Sprite 2D animado por folha de quadros (colunas × linhas) e animações com nome. */
export class SpriteAnimado2D extends No2D {
  static marca = "sprite";
  static vivoNoEditor = true;
  static sinais = ["acabou", "quadroMudou"];
  static descricao =
    "Sprite 2D animado por folha de quadros (AnimatedSprite2D): tocar(nome, { ciclo, velocidade, fase }), parar(), " +
    "irPara(quadro) e sinais «acabou» e «quadroMudou».";
  static props = {
    textura: P.recurso(".png,.jpg,.jpeg,.webp", { grupo: "Folha", rotulo: "Folha (imagem)" }),
    normais: P.recurso(".png,.jpg,.jpeg,.webp", {
      grupo: "Normais",
      rotulo: "Mapa de normais",
      dica: "Folha de normais com a mesma grelha da folha principal.",
    }),
    normaisAuto: P.opcao("nenhum", ["nenhum", "relevo", "arredondado"], {
      grupo: "Normais",
      rotulo: "Normais automáticas",
    }),
    forcaNormais: P.numero(1, {
      min: 0,
      max: 3,
      passo: 0.1,
      grupo: "Normais",
      rotulo: "Força dos normais",
    }),
    colunas: P.inteiro(1, { min: 1, max: 256, grupo: "Folha", rotulo: "Colunas" }),
    linhas: P.inteiro(1, { min: 1, max: 256, grupo: "Folha", rotulo: "Linhas" }),
    quadro: P.inteiro(0, { min: 0, grupo: "Folha", rotulo: "Quadro atual" }),
    animacoes: {
      tipo: "quadros",
      valor: {},
      grupo: "Animação",
      rotulo: "Animações",
      dica: '{ "correr": { "primeiro": 0, "quadros": 4, "fps": 10, "repetir": true } }',
    },
    animacao: P.animacao({ grupo: "Animação", de: "eu", rotulo: "Toca ao começar" }),
    velocidade: P.numero(1, { min: 0, max: 10, passo: 0.1, grupo: "Animação", rotulo: "Velocidade" }),
    tamanho: P.vetor([1, 1], { eixos: LA, min: 0.01, passo: 0.1, unidade: "m", grupo: "Aspeto", rotulo: "Tamanho" }),
    cor: P.cor("#ffffff", { grupo: "Aspeto", rotulo: "Cor" }),
    alfa: P.numero(1, { min: 0, max: 1, passo: 0.05, grupo: "Aspeto", rotulo: "Opacidade" }),
    espelhar: P.sim(false, { grupo: "Aspeto", rotulo: "Espelhar X" }),
    pixelado: P.sim(true, { grupo: "Aspeto", rotulo: "Pixel art (nearest)" }),
    ancora: P.vetor([0.5, 0.5], { eixos: ["X", "Y"], min: 0, max: 1, passo: 0.05, grupo: "Aspeto", rotulo: "Âncora" }),
    semLuz: P.sim(false, { grupo: "Aspeto", rotulo: "Sem luz" }),
    sombra: P.sim(false, { grupo: "Aspeto", rotulo: "Faz sombra" }),
  };
  static leves = [
    ...No2D.leves,
    "colunas",
    "linhas",
    "quadro",
    "animacoes",
    "velocidade",
    "tamanho",
    "cor",
    "alfa",
    "espelhar",
    "ancora",
    "semLuz",
    "sombra",
  ];
  static recursos(p) {
    return [p.textura, p.normais].filter(Boolean);
  }

  constructor(nome, props) {
    super(nome, props);
    this._toca = null;
    this._tempo = 0;
    this._quadroAtual = 0;
    this._terminou = false;
    /** @type {number} A velocidade que se pediu em tocar(). A do nó multiplica-a. */
    this._ritmo = 1;
    /** @type {boolean | null} Repete? null: o que disser a animação. */
    this._ciclo = null;
    /** @type {boolean} Posto num instante por pose(): o tempo não anda sozinho. */
    this._parado = false;
  }

  construir() {
    this._tex = null;
    const r = render2dDe(this);
    if (r) {
      const rec = this.jogo?.recursos;
      const img = this.textura && rec?.tem(this.textura) ? rec.get(this.textura) : null;
      const norm = this.normais && rec?.tem(this.normais) ? rec.get(this.normais) : null;
      this._tex = textura2dDe(r, img, norm, this.pixelado ? "nearest" : "linear", false, {
        normaisAuto: this.normaisAuto,
        forcaNormais: this.forcaNormais,
      });
    }
    if (this._estados && this._toca) return; // com uma ArvoreDeAnimacao, manda ela
    this._quadroAtual = this.quadro;
    if (this.animacao && Object.hasOwn(this.animacoes ?? {}, this.animacao)) {
      this.tocar(this.animacao, true);
    }
  }

  desconstruir() {
    this._tex = null;
  }

  /** Nome da animação a tocar agora, ou null. */
  get aTocar() {
    return this._toca;
  }

  /** A que toca chegou ao fim? Uma que repete nunca chega. */
  get terminou() {
    return this._terminou;
  }

  /** Onde vai a animação: 0 é o princípio, 1 o fim. */
  get fase() {
    const animacao = this.animacoes?.[this._toca];
    if (!animacao) return 0;
    const segundos = segundosDe(animacao);
    return this._repete(animacao) ? (this._tempo % segundos) / segundos : Math.min(1, this._tempo / segundos);
  }

  /** @param {import("./sprite-animacoes.js").AnimacaoDoSprite} animacao */
  _repete({ repetir = true }) {
    return this._ciclo ?? repetir;
  }

  /**
   * Toca uma animação da lista «animacoes». Com a mesma já a tocar, só muda a velocidade.
   * @param {string} nome
   * @param {boolean | OpcoesDeTocar} [opcoes] true é o mesmo que { reiniciar: true }.
   */
  tocar(nome, opcoes = false) {
    if (!Object.hasOwn(this.animacoes ?? {}, nome)) return this;
    const pedido = opcoes && typeof opcoes === "object" ? opcoes : { reiniciar: opcoes === true };
    const { reiniciar = false, ciclo = null, velocidade = 1, fase = 0 } = pedido;
    const aMesma = this._toca === nome && !reiniciar && !this._terminou;
    this._ritmo = velocidade;
    this._ciclo = ciclo;
    this._parado = false;
    if (aMesma) return this;
    const animacao = this.animacoes[nome];
    const segundos = segundosDe(animacao);
    this._toca = nome;
    this._terminou = false;
    // para trás e sem fase, começa a meio do último quadro
    this._tempo = velocidade < 0 && !fase ? segundos - segundos / animacao.quadros / 2 : fase * segundos;
    this._quadroAtual = this._quadroDe(animacao).quadro;
    return this;
  }

  /** Muda a velocidade da que está a tocar, sem a recomeçar. @param {number} velocidade */
  mudarRitmo(velocidade) {
    this._ritmo = velocidade;
    return this;
  }

  /**
   * Fica como uma animação o deixa num instante. É o que a linha do tempo de um Animador precisa.
   * @param {string} nome
   * @param {number} tempo Em segundos. Pode passar da duração.
   * @param {{ ciclo?: boolean, velocidade?: number }} [opcoes] velocidade 0 fica parado; outra continua a partir daqui.
   */
  pose(nome, tempo, { ciclo, velocidade = 0 } = {}) {
    const animacao = this.animacoes?.[nome];
    if (!animacao) return this;
    this.tocar(nome, { reiniciar: true, ciclo, velocidade });
    this._tempo = Math.max(0, tempo * this.velocidade);
    this._parado = velocidade === 0;
    this._quadroAtual = this._quadroDe(animacao).quadro;
    return this;
  }

  /** @param {import("./sprite-animacoes.js").AnimacaoDoSprite} animacao */
  _quadroDe(animacao) {
    return quadroEm({ ...animacao, repetir: this._repete(animacao) }, this._tempo);
  }

  parar() {
    this._toca = null;
    this._terminou = false;
    return this;
  }

  irPara(quadro) {
    this._toca = null;
    this._quadroAtual = Math.max(0, Math.floor(quadro));
    this.quadro = this._quadroAtual;
    return this;
  }

  caixa2d() {
    return [Math.abs(this.tamanho[0]), Math.abs(this.tamanho[1])];
  }

  atualizar(dt) {
    if (!this._toca || this._terminou || this._parado) return;
    const anim = this.animacoes?.[this._toca];
    if (!anim) return;
    const passo = dt * Math.max(0, this.velocidade) * this._ritmo;
    const paraTras = passo < 0;
    this._tempo += passo;
    if (this._tempo < 0) {
      const segundos = segundosDe(anim);
      this._tempo = this._repete(anim) ? segundos + (this._tempo % segundos) : 0;
    }
    const { quadro, acabou } = this._quadroDe(anim);
    if (quadro !== this._quadroAtual) {
      this._quadroAtual = quadro;
      if (!this.editor) this.emitir("quadroMudou", quadro);
    }
    const chegou = paraTras ? !this._repete(anim) && this._tempo === 0 : acabou;
    if (chegou && !this._terminou) {
      this._terminou = true;
      const nome = this._toca;
      if (!this.editor) this.emitir("acabou", nome);
    }
  }

  desenhar() {
    if (!this.visivelNoMundo) return;
    const r = render2dDe(this);
    if (!r) return;
    if (!this._tex) this.construir();
    const tex = this._tex ?? r.branco;
    const cols = Math.max(1, Math.round(this.colunas));
    const lins = Math.max(1, Math.round(this.linhas));
    const qIdx = this._toca ? this._quadroAtual : Math.max(0, Math.floor(this.quadro));
    const col = qIdx % cols;
    const lin = Math.floor(qIdx / cols) % lins;
    const uv = [col / cols, lin / lins, (col + 1) / cols, (lin + 1) / lins];
    const m = this.mundo2d;
    const l = Math.abs(this.tamanho[0] * m.sx);
    const a = Math.abs(this.tamanho[1] * m.sy);
    const esp = m.sx < 0 ? !this.espelhar : this.espelhar;
    r.sprite(tex, m.x, m.y, l, a, {
      uv,
      rot: m.rot,
      cor: this.cor,
      alfa: this.alfa,
      espelhar: esp,
      ancora: ancoraNoMundo(m, this.ancora),
      camada: m.camada,
      semLuz: this.semLuz,
    });
    if (this.sombra) r.oclusor(m.x, m.y, l, a, m.rot);
  }
}
