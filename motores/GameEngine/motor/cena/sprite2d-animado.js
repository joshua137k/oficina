// SpriteAnimado2D (AnimatedSprite2D da Godot): folhas de sprites com animações por nome, fps, ciclo e sinais.
import { P } from "./no3d.js";
import { No2D, render2dDe } from "./no2d.js";
import { textura2dDe } from "./visuais2d.js";
import { quadroEm } from "./sprite-animacoes.js";

const LA = ["L", "A"];

/** Sprite 2D animado por folha de quadros (colunas × linhas) e animações com nome. */
export class SpriteAnimado2D extends No2D {
  static marca = "sprite";
  static vivoNoEditor = true;
  static sinais = ["acabou", "quadroMudou"];
  static descricao =
    "Sprite 2D animado por folha de quadros (AnimatedSprite2D): tocar(nome), parar(), irPara(quadro) e sinais «acabou» e «quadroMudou».";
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

  /** Toca uma animação da lista «animacoes». reiniciar: false mantém o tempo se já estiver a tocar a mesma. */
  tocar(nome, reiniciar = false) {
    if (!Object.hasOwn(this.animacoes ?? {}, nome)) return this;
    if (this._toca === nome && !reiniciar && !this._terminou) return this;
    this._toca = nome;
    this._tempo = 0;
    this._terminou = false;
    const anim = this.animacoes[nome];
    this._quadroAtual = anim.primeiro ?? 0;
    return this;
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
    if (!this._toca || this._terminou) return;
    const anim = this.animacoes?.[this._toca];
    if (!anim) return;
    this._tempo += dt * Math.max(0, this.velocidade);
    const { quadro, acabou } = quadroEm(anim, this._tempo);
    if (quadro !== this._quadroAtual) {
      this._quadroAtual = quadro;
      if (!this.editor) this.emitir("quadroMudou", quadro);
    }
    if (acabou && !this._terminou) {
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
      ancora: this.ancora,
      camada: m.camada,
      semLuz: this.semLuz,
    });
    if (this.sombra) r.oclusor(m.x, m.y, l, a, m.rot);
  }
}
