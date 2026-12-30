// Nós de física 2D: CorpoFixo2D, CorpoDinamico2D, CorpoAnimado2D, Personagem2D e Area2D.
import { GRAUS } from "../core/mat.js";
import { P } from "./no3d.js";
import { No2D } from "./no2d.js";

const LA = ["L", "A"];

/** Base partilhada pelos nós com corpo na física 2D. */
class CorpoBase2D extends No2D {
  static marca = "fisica";
  static sinais = ["entrou", "saiu"];

  construir() {
    this.corpo = null;
    if (this.editor || !this.jogo?.fisica || this.jogo.fisica.d3) return;
    const m = this.mundo2d;
    const opcoes = this._opcoesDoCorpo(m);
    this.corpo = this.jogo.fisica.criar({
      ...opcoes,
      pos: [m.x, m.y],
      angulo: m.rot,
      dados: { no: this, nome: this.nome, caminho: this.caminho },
    });
    this.corpo.aoTocar = (outro, comecou) => {
      const no = outro?.dados?.no ?? null;
      this.emitir(comecou ? "entrou" : "saiu", no, outro);
    };
    this._dito = [m.x, m.y, m.rot];
  }

  desconstruir() {
    this.corpo?.remover();
    this.corpo = null;
  }

  _opcoesDoCorpo() {
    return { tipo: "fixo", forma: "caixa", tamanho: [1, 1] };
  }

  /** Diz se pos ou rot no mundo mudaram fora da física (guião ou Animador). */
  _mudouMundo() {
    const m = this.mundo2d;
    const d = this._dito;
    return !d || Math.abs(m.x - d[0]) > 1e-6 || Math.abs(m.y - d[1]) > 1e-6 || Math.abs(m.rot - d[2]) > 1e-6;
  }

  /** Teletransporta o nó e o corpo 2D imediatamente para (x, y) no mundo (e ângulo em graus). */
  teleportar(x, y, graus = null) {
    this.porEm(x, y);
    if (graus !== null) {
      const basePai = this._pai2 ? this._pai2.mundo2d.rot : 0;
      this.rot = graus - basePai / GRAUS;
    }
    const m = this.mundo2d;
    if (this.corpo) {
      this.corpo.teleportar(m.x, m.y, m.rot);
      this.corpo.velocidade?.(0, 0);
    }
    this._dito = [m.x, m.y, m.rot];
    return this;
  }

  atualizar() {
    if (!this.corpo || this.editor || !this._mudouMundo()) return;
    const m = this.mundo2d;
    this.corpo.teleportar(m.x, m.y, m.rot);
    this._dito = [m.x, m.y, m.rot];
  }
}

/** Chão, parede ou plataforma fixa em 2D. */
export class CorpoFixo2D extends CorpoBase2D {
  static descricao = "Corpo fixo 2D (chão, parede, plataforma). Não cai nem se mexe sozinho.";
  static props = {
    forma: P.opcao("caixa", ["caixa", "bola"], { grupo: "Física", rotulo: "Forma" }),
    tamanho: P.vetor([2, 1], { eixos: LA, min: 0.05, passo: 0.1, unidade: "m", grupo: "Física", rotulo: "Tamanho" }),
    raio: P.numero(0.5, { min: 0.05, passo: 0.05, unidade: "m", grupo: "Física", rotulo: "Raio (bola)" }),
    atrito: P.numero(0.6, { min: 0, max: 2, passo: 0.05, grupo: "Física", rotulo: "Atrito" }),
    ressalto: P.numero(0, { min: 0, max: 1, passo: 0.05, grupo: "Física", rotulo: "Ressalto" }),
  };

  _opcoesDoCorpo(m) {
    return {
      tipo: "fixo",
      forma: this.forma,
      tamanho: [Math.abs(this.tamanho[0] * m.sx), Math.abs(this.tamanho[1] * m.sy)],
      raio: this.raio * Math.max(Math.abs(m.sx), Math.abs(m.sy)),
      atrito: this.atrito,
      ressalto: this.ressalto,
    };
  }

  caixa2d() {
    return this.forma === "bola"
      ? [this.raio * 2, this.raio * 2]
      : [Math.abs(this.tamanho[0]), Math.abs(this.tamanho[1])];
  }
}

/** Plataforma móvel ou porta 2D (corpo cinemático movido por guião ou Animador). */
export class CorpoAnimado2D extends CorpoBase2D {
  static descricao = "Corpo cinemático 2D (plataforma móvel, porta): muda pos no guião ou Animador e empurra outros corpos.";
  static props = {
    forma: P.opcao("caixa", ["caixa", "bola"], { grupo: "Física", rotulo: "Forma" }),
    tamanho: P.vetor([3, 0.6], { eixos: LA, min: 0.05, passo: 0.1, unidade: "m", grupo: "Física", rotulo: "Tamanho" }),
    raio: P.numero(0.5, { min: 0.05, passo: 0.05, unidade: "m", grupo: "Física", rotulo: "Raio (bola)" }),
    atrito: P.numero(0.8, { min: 0, max: 2, passo: 0.05, grupo: "Física", rotulo: "Atrito" }),
  };

  _opcoesDoCorpo(m) {
    return {
      tipo: "cinematico",
      forma: this.forma,
      tamanho: [Math.abs(this.tamanho[0] * m.sx), Math.abs(this.tamanho[1] * m.sy)],
      raio: this.raio * Math.max(Math.abs(m.sx), Math.abs(m.sy)),
      atrito: this.atrito,
    };
  }

  caixa2d() {
    return this.forma === "bola"
      ? [this.raio * 2, this.raio * 2]
      : [Math.abs(this.tamanho[0]), Math.abs(this.tamanho[1])];
  }

  atualizar() {
    if (!this.corpo || this.editor) return;
    const m = this.mundo2d;
    this.corpo.moverPara(m.x, m.y);
    this._dito = [m.x, m.y, m.rot];
  }
}

/** Caixa, bola ou objeto 2D que cai com a gravidade e reage a empurrões. */
export class CorpoDinamico2D extends CorpoBase2D {
  static descricao = "Corpo dinâmico 2D que cai com a gravidade e colide com outros corpos.";
  static props = {
    forma: P.opcao("caixa", ["caixa", "bola", "capsula"], { grupo: "Física", rotulo: "Forma" }),
    tamanho: P.vetor([1, 1], { eixos: LA, min: 0.05, passo: 0.1, unidade: "m", grupo: "Física", rotulo: "Tamanho" }),
    raio: P.numero(0.5, { min: 0.05, passo: 0.05, unidade: "m", grupo: "Física", rotulo: "Raio" }),
    altura: P.numero(1.4, { min: 0.2, passo: 0.1, unidade: "m", grupo: "Física", rotulo: "Altura (cápsula)" }),
    densidade: P.numero(1, { min: 0.01, max: 100, passo: 0.1, grupo: "Física", rotulo: "Densidade" }),
    atrito: P.numero(0.6, { min: 0, max: 2, passo: 0.05, grupo: "Física", rotulo: "Atrito" }),
    ressalto: P.numero(0.1, { min: 0, max: 1, passo: 0.05, grupo: "Física", rotulo: "Ressalto" }),
    travarRotacao: P.sim(false, { grupo: "Física", rotulo: "Travar rotação" }),
  };

  _opcoesDoCorpo(m) {
    return {
      tipo: "dinamico",
      forma: this.forma,
      tamanho: [Math.abs(this.tamanho[0] * m.sx), Math.abs(this.tamanho[1] * m.sy)],
      raio: this.raio * Math.max(Math.abs(m.sx), Math.abs(m.sy)),
      altura: this.altura * Math.abs(m.sy),
      densidade: this.densidade,
      atrito: this.atrito,
      ressalto: this.ressalto,
      travarRotacao: this.travarRotacao,
    };
  }

  /** Aplica um impulso linear [x, y] ao centro do corpo. */
  empurrar(x, y) {
    this.corpo?.impulso(x, y);
    return this;
  }

  get velocidade() {
    const e = this.corpo?.estado();
    return e ? [e.vx, e.vy] : [0, 0];
  }

  set velocidade(v) {
    this.corpo?.velocidade(v[0], v[1]);
  }

  caixa2d() {
    if (this.forma === "bola") return [this.raio * 2, this.raio * 2];
    if (this.forma === "capsula") return [this.raio * 2, this.altura];
    return [Math.abs(this.tamanho[0]), Math.abs(this.tamanho[1])];
  }

  atualizar() {
    if (!this.corpo || this.editor) return;
    if (this._mudouMundo()) {
      const m = this.mundo2d;
      this.corpo.teleportar(m.x, m.y, m.rot);
      this.corpo.velocidade(0, 0);
      this._dito = [m.x, m.y, m.rot];
      this._saltou = true;
    }
  }

  desenhar() {
    if (!this.corpo || this.editor) return;
    if (this._saltou) {
      this._saltou = false;
      return;
    }
    this.porEm(this.corpo.x, this.corpo.y);
    const basePai = this._pai2 ? this._pai2.mundo2d.rot : 0;
    this.rot = (this.corpo.angulo - basePai) / GRAUS;
    const m = this.mundo2d;
    this._dito = [m.x, m.y, m.rot];
  }
}

/** Personagem 2D com física de cápsula/caixa, gravidade, salto duplo, tempo coiote, memória de salto e controlo pronto. */
export class Personagem2D extends CorpoBase2D {
  static marca = "personagem";
  static sinais = ["saltou", "aterrou"];
  static descricao =
    "Personagem 2D (CharacterBody2D) com colisão, gravidade, salto duplo, tempo coiote, memória de salto e modo plataformas ou vista de cima.";
  static props = {
    forma: P.opcao("capsula", ["capsula", "caixa", "bola"], { grupo: "Física", rotulo: "Forma" }),
    raio: P.numero(0.35, { min: 0.05, passo: 0.05, unidade: "m", grupo: "Física", rotulo: "Raio" }),
    altura: P.numero(1.3, { min: 0.2, passo: 0.1, unidade: "m", grupo: "Física", rotulo: "Altura" }),
    tamanho: P.vetor([0.8, 1.3], { eixos: LA, min: 0.1, passo: 0.1, unidade: "m", grupo: "Física", rotulo: "Tamanho (caixa)" }),
    controlado: P.sim(true, {
      grupo: "Movimento",
      rotulo: "Controlo pronto",
      dica: "Move com WASD/setas e salta com Espaço. Desliga para controlar tudo por guião.",
    }),
    vistaDeCima: P.sim(false, {
      grupo: "Movimento",
      rotulo: "Vista de cima (sem gravidade)",
      dica: "Move em X e Y livremente (ex.: masmorra top-down).",
    }),
    velocidade: P.numero(6, { min: 0, max: 50, passo: 0.5, unidade: "m/s", grupo: "Movimento", rotulo: "Velocidade" }),
    aceleracao: P.numero(0, {
      min: 0,
      max: 200,
      passo: 1,
      unidade: "m/s²",
      grupo: "Movimento",
      rotulo: "Aceleração",
      dica: "0 muda de velocidade logo. Valores como 45 dão arranque e travagem suaves.",
    }),
    salto: P.numero(11, { min: 0, max: 50, passo: 0.5, unidade: "m/s", grupo: "Movimento", rotulo: "Força do salto" }),
    saltosMaximos: P.inteiro(1, {
      min: 1,
      max: 5,
      grupo: "Movimento",
      rotulo: "Saltos seguidos",
      dica: "1 = salto normal, 2 = salto duplo.",
    }),
    tempoCoiote: P.numero(0.1, {
      min: 0,
      max: 0.5,
      passo: 0.01,
      unidade: "s",
      grupo: "Movimento",
      rotulo: "Tempo coiote",
      dica: "Folga para saltar logo depois de sair da beira de uma plataforma.",
    }),
    memoriaSalto: P.numero(0.1, {
      min: 0,
      max: 0.5,
      passo: 0.01,
      unidade: "s",
      grupo: "Movimento",
      rotulo: "Memória de salto",
      dica: "Carregar em saltar um pouco antes de tocar no chão salta assim que aterra.",
    }),
    gravidade: P.numero(25, { min: 0, max: 100, passo: 1, unidade: "m/s²", grupo: "Movimento", rotulo: "Gravidade" }),
  };

  constructor(nome, props) {
    super(nome, props);
    this.vx = 0;
    this.vy = 0;
    this.noChao = false;
    /** 1 = direita, -1 = esquerda */
    this.direcao = 1;
    this._coiote = 0;
    this._bufferSalto = 0;
    this._saltosFeitos = 0;
    this._estavaNoChao = false;
  }

  _opcoesDoCorpo(m) {
    return {
      tipo: "cinematico",
      forma: this.forma,
      raio: this.raio * Math.max(Math.abs(m.sx), Math.abs(m.sy)),
      altura: this.altura * Math.abs(m.sy),
      tamanho: [Math.abs(this.tamanho[0] * m.sx), Math.abs(this.tamanho[1] * m.sy)],
    };
  }

  caixa2d() {
    if (this.forma === "bola") return [this.raio * 2, this.raio * 2];
    if (this.forma === "capsula") return [this.raio * 2, this.altura];
    return [Math.abs(this.tamanho[0]), Math.abs(this.tamanho[1])];
  }

  /** Desloca o personagem respeitando paredes e chão. Atualiza noChao. */
  mover(dx, dy) {
    if (!this.corpo) {
      this.pos[0] += dx;
      this.pos[1] += dy;
      return false;
    }
    this.noChao = this.corpo.mover(dx, dy);
    return this.noChao;
  }

  atualizar(dt) {
    if (this.editor) return;
    if (this.corpo && this._mudouMundo()) {
      const m = this.mundo2d;
      this.corpo.teleportar(m.x, m.y, m.rot);
      this._dito = [m.x, m.y, m.rot];
    }
    if (!this.controlado || !this.jogo?.input) return;
    const ex = this.jogo.input.eixo("x");
    const ey = this.jogo.input.eixo("y");
    if (Math.abs(ex) > 0.05) this.direcao = ex > 0 ? 1 : -1;
    if (this.vistaDeCima) {
      const len = Math.hypot(ex, ey);
      const nx = len > 1 ? ex / len : ex;
      const ny = len > 1 ? ey / len : ey;
      this.vx = nx * this.velocidade;
      this.vy = ny * this.velocidade;
      this.mover(this.vx * dt, this.vy * dt);
      return;
    }
    const alvoVx = ex * this.velocidade;
    if (this.aceleracao > 0) {
      const passo = this.aceleracao * dt;
      const dif = alvoVx - this.vx;
      this.vx = Math.abs(dif) <= passo ? alvoVx : this.vx + Math.sign(dif) * passo;
    } else {
      this.vx = alvoVx;
    }
    const yAtual = this.corpo ? this.corpo.estado().y : this.pos[1];
    if (this._subiuEsperado > 0 && this.vy > 0 && yAtual - this._yAntesSubida < this._subiuEsperado * 0.25)
      this.vy = 0;
    this._subiuEsperado = 0;

    if (this.noChao) {
      this._coiote = this.tempoCoiote;
      this._saltosFeitos = 0;
    } else {
      this._coiote = Math.max(0, this._coiote - dt);
    }
    if (this.jogo.input.premido("saltar")) this._bufferSalto = Math.max(dt, this.memoriaSalto);
    else this._bufferSalto = Math.max(0, this._bufferSalto - dt);

    const podePrimeiro = this._coiote > 0;
    const podeExtra = this._saltosFeitos < this.saltosMaximos && this._saltosFeitos > 0;
    const podeAr = !podePrimeiro && this._saltosFeitos === 0 && this.saltosMaximos > 1;
    if (this._bufferSalto > 0 && (podePrimeiro || podeExtra || podeAr)) {
      this.vy = this.salto;
      this._saltosFeitos = podePrimeiro ? 1 : Math.max(2, this._saltosFeitos + 1);
      this._coiote = 0;
      this._bufferSalto = 0;
      this.emitir("saltou", this._saltosFeitos);
    }

    this.vy -= this.gravidade * dt;
    const antesNoChao = this._estavaNoChao;
    const tocou = this.mover(this.vx * dt, this.vy * dt);
    this._estavaNoChao = tocou;
    if (tocou && !antesNoChao && this.vy <= 0) this.emitir("aterrou");
    if (tocou && this.vy < 0) this.vy = 0;
    else if (this.vy > 0) {
      this._subiuEsperado = this.vy * dt;
      this._yAntesSubida = yAtual;
    }
  }

  desenhar() {
    if (!this.corpo || this.editor) return;
    this.porEm(this.corpo.x, this.corpo.y);
    const m = this.mundo2d;
    this._dito = [m.x, m.y, m.rot];
  }
}

/** Sensor 2D: não bloqueia ninguém, mas emite os sinais «entrou» e «saiu». */
export class Area2D extends CorpoBase2D {
  static marca = "area";
  static descricao = "Área sensora 2D (moedas, portais, armadilhas): emite os sinais «entrou» e «saiu».";
  static props = {
    forma: P.opcao("caixa", ["caixa", "bola"], { grupo: "Física", rotulo: "Forma" }),
    tamanho: P.vetor([1, 1], { eixos: LA, min: 0.05, passo: 0.1, unidade: "m", grupo: "Física", rotulo: "Tamanho" }),
    raio: P.numero(0.5, { min: 0.05, passo: 0.05, unidade: "m", grupo: "Física", rotulo: "Raio (bola)" }),
  };

  _opcoesDoCorpo(m) {
    return {
      tipo: "fixo",
      forma: this.forma,
      tamanho: [Math.abs(this.tamanho[0] * m.sx), Math.abs(this.tamanho[1] * m.sy)],
      raio: this.raio * Math.max(Math.abs(m.sx), Math.abs(m.sy)),
      sensor: true,
    };
  }

  caixa2d() {
    return this.forma === "bola"
      ? [this.raio * 2, this.raio * 2]
      : [Math.abs(this.tamanho[0]), Math.abs(this.tamanho[1])];
  }
}
