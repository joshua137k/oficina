// Nós de física 2D: CorpoFixo2D, CorpoDinamico2D, CorpoAnimado2D, Personagem2D, Inimigo2D, Area2D, Junta2D e MaoDoRato2D.
import { GRAUS } from "../core/mat.js";
import { Seguidor2D } from "../extras/navegacao2d.js";
import { P } from "./no3d.js";
import { No2D, render2dDe } from "./no2d.js";
import { mudouOToque } from "./toques.js";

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
    const corpo = this.corpo;
    corpo.aoTocar = (outro, comecou) => this._aoTocar(corpo, outro, comecou);
    this._dito = [m.x, m.y, m.rot];
  }

  /**
   * O corpo deste nó começou ou deixou de tocar noutro. Quem tem FormaColisao2D conta como o nó que as leva.
   * @param {import("../core/fisica.js").Corpo} meu
   * @param {import("../core/fisica.js").Corpo} outro
   * @param {boolean} comecou
   */
  _aoTocar(meu, outro, comecou) {
    const alvo = outro.dados?.no ?? null;
    if (alvo?._corpoDono?.() === this) return;
    const quem = alvo?._paiFisico ?? alvo;
    if (mudouOToque(this, quem ?? outro, meu, outro, comecou)) this.emitir(comecou ? "entrou" : "saiu", quem, outro);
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
  static movePelaFisica = true;
  static descricao = "Corpo dinâmico 2D que cai com a gravidade e colide com outros corpos.";
  static props = {
    forma: P.opcao("caixa", ["caixa", "bola", "capsula"], { grupo: "Física", rotulo: "Forma" }),
    tamanho: P.vetor([1, 1], { eixos: LA, min: 0.05, passo: 0.1, unidade: "m", grupo: "Física", rotulo: "Tamanho" }),
    raio: P.numero(0.5, { min: 0.05, passo: 0.05, unidade: "m", grupo: "Física", rotulo: "Raio" }),
    altura: P.numero(1.4, { min: 0.2, passo: 0.1, unidade: "m", grupo: "Física", rotulo: "Altura (cápsula)" }),
    densidade: P.numero(1, { min: 0.01, max: 100, passo: 0.1, grupo: "Física", rotulo: "Densidade" }),
    atrito: P.numero(0.6, { min: 0, max: 2, passo: 0.05, grupo: "Física", rotulo: "Atrito" }),
    ressalto: P.numero(0.1, { min: 0, max: 1, passo: 0.05, grupo: "Física", rotulo: "Ressalto" }),
    amortecimentoLinear: P.numero(0, { min: 0, max: 20, passo: 0.1, grupo: "Física", rotulo: "Arrasto linear" }),
    amortecimentoAngular: P.numero(0, { min: 0, max: 20, passo: 0.1, grupo: "Física", rotulo: "Arrasto angular" }),
    escalaGravidade: P.numero(1, {
      min: -5,
      max: 5,
      passo: 0.1,
      grupo: "Física",
      rotulo: "Escala de gravidade",
      dica: "0 flutua sem gravidade; negativo sobe como balão.",
    }),
    equipa: P.inteiro(0, {
      min: 0,
      max: 31,
      grupo: "Física",
      rotulo: "Equipa (sem autocolisão)",
      dica: "Corpos da mesma equipa (1..31) não chocam entre si (ótimo para carros e ragdolls).",
    }),
    travarRotacao: P.sim(false, { grupo: "Física", rotulo: "Travar rotação" }),
  };

  construir() {
    super.construir();
    if (!this.corpo) return;
    if (this.amortecimentoLinear > 0 || this.amortecimentoAngular > 0) {
      this.corpo.amortecer(this.amortecimentoLinear, this.amortecimentoAngular);
    }
    if (this.escalaGravidade !== 1) this.corpo.escalaGravidade(this.escalaGravidade);
    if (this.equipa > 0) this.corpo.equipa(this.equipa);
  }

  get massa() {
    return this.corpo?.massa ?? 0;
  }

  /** Aplica impulso num ponto do mundo [px, py] (causa também rotação). */
  empurrarEm(ix, iy, px, py) {
    this.corpo?.impulsoEm([ix, iy], [px, py]);
  }

  /** Aplica força contínua (N) durante este passo (no centro ou no ponto [px, py]). */
  aplicarForca(fx, fy, ponto = null) {
    this.corpo?.forca([fx, fy], ponto);
  }

  /** Aplica binário (torque em N·m) durante este passo. */
  aplicarBinario(b) {
    this.corpo?.binario(b);
  }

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
  static movePelaFisica = true;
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
    /** Está numa escada? Quem o sabe é o guião: põe aqui true e a ArvoreDeAnimacao fica com «trepa». */
    this.aTrepar = false;
    /** @type {[number, number]} O que se pediu a mover() neste passo, em metros. */
    this._pedido = [0, 0];
    /** @type {[number, number]} O mesmo, em metros por segundo. */
    this._velocidadePedida = [0, 0];
    /** @type {number} Há quantos segundos não toca no chão. */
    this._semChao = 0;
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
    this._pedido[0] += dx;
    this._pedido[1] += dy;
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
    if (this.controlado && this.jogo?.input) this._controlar(dt);
    this._medirPasso(dt);
  }

  /** @param {number} dt */
  _medirPasso(dt) {
    if (!(dt > 0)) return;
    this._velocidadePedida[0] = this._pedido[0] / dt;
    this._velocidadePedida[1] = this._pedido[1] / dt;
    this._pedido.fill(0);
    this._semChao = this.noChao ? 0 : this._semChao + dt;
  }

  /**
   * O que uma ArvoreDeAnimacao fica a saber.
   * A velocidade é a que se pede em mover(), seja pelo controlo pronto ou pelo guião.
   * Plataformas: «frente» é para onde está virado (direcao), «lado» é o eixo X (positivo: direita)
   * e «sobe» é o eixo Y.
   * Vista de cima: «frente» é o eixo Y (positivo: para cima no ecrã), «lado» é o eixo X
   * e está sempre no chão.
   * @returns {Record<string, number | boolean>}
   */
  valoresDaAnimacao() {
    const [x, y] = this._velocidadePedida;
    const trepa = !!this.aTrepar;
    if (this.vistaDeCima) {
      return { velocidade: Math.hypot(x, y), frente: y, lado: x, sobe: 0, noChao: true, trepa };
    }
    return {
      velocidade: Math.abs(x),
      frente: x * this.direcao,
      lado: x,
      sobe: this._semChao > 0 ? y : 0,
      noChao: !(this._semChao > 0.1),
      trepa,
    };
  }

  /** Anda com as teclas e salta. @param {number} dt */
  _controlar(dt) {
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

/**
 * Inimigo 2D pronto a usar: faz patrulha, vira em paredes ou beiras, deteta e persegue o jogador,
 * ataca e tem vida + ferir(dano) com sinais «viu», «perdeu», «atacou», «ferido» e «morreu».
 * Em vista de cima, com um nó Navegacao2D na cena, contorna paredes e volta ao posto.
 */
export class Inimigo2D extends CorpoBase2D {
  static movePelaFisica = true;
  static marca = "inimigo";
  static sinais = ["entrou", "saiu", "viu", "perdeu", "atacou", "ferido", "morreu"];
  static descricao =
    "Inimigo 2D pronto a usar: patrulha, evita beiras, deteta e persegue o jogador, ataca e reage a ferir(dano). " +
    "Em vista de cima, com um nó Navegacao2D na cena, contorna paredes.";
  static props = {
    forma: P.opcao("caixa", ["caixa", "capsula", "bola"], { grupo: "Física", rotulo: "Forma" }),
    tamanho: P.vetor([0.8, 1.1], { eixos: LA, min: 0.1, passo: 0.05, unidade: "m", grupo: "Física", rotulo: "Tamanho" }),
    raio: P.numero(0.4, { min: 0.05, passo: 0.05, unidade: "m", grupo: "Física", rotulo: "Raio" }),
    altura: P.numero(1.2, { min: 0.2, passo: 0.05, unidade: "m", grupo: "Física", rotulo: "Altura" }),
    vistaDeCima: P.sim(false, {
      grupo: "Movimento",
      rotulo: "Vista de cima (top-down)",
      dica: "Sem gravidade: persegue em X e Y.",
    }),
    vida: P.numero(30, { min: 1, max: 1e6, passo: 1, grupo: "Vida", rotulo: "Vida" }),
    destruirAoMorrer: P.sim(false, {
      grupo: "Vida",
      rotulo: "Remover ao morrer",
      dica: "Desliga para tocar animação de morte antes de remover num guião.",
    }),
    velocidade: P.numero(2.6, { min: 0, max: 50, passo: 0.2, unidade: "m/s", grupo: "Movimento", rotulo: "Velocidade" }),
    gravidade: P.numero(25, { min: 0, max: 100, passo: 1, unidade: "m/s²", grupo: "Movimento", rotulo: "Gravidade" }),
    patrulha: P.numero(4, {
      min: 0,
      max: 100,
      passo: 0.5,
      unidade: "m",
      grupo: "Patrulha",
      rotulo: "Alcance da patrulha",
      dica: "Distância para cada lado a partir da posição inicial. 0 fica de guarda.",
    }),
    evitarBeiras: P.sim(true, {
      grupo: "Patrulha",
      rotulo: "Virar nas beiras",
      dica: "Em plataformas, vira antes de cair da plataforma.",
    }),
    alvo: P.texto("jogador", {
      grupo: "Sentidos",
      rotulo: "Grupo do alvo",
      dica: "Se vazio ou sem nós no grupo, procura o primeiro Personagem2D controlado.",
    }),
    visao: P.numero(6, { min: 0, max: 100, passo: 0.5, unidade: "m", grupo: "Sentidos", rotulo: "Alcance da visão" }),
    precisaVer: P.sim(true, {
      grupo: "Sentidos",
      rotulo: "Precisa de ver o alvo",
      dica: "Desligado: sabe onde está o alvo dentro do alcance da visão, mesmo atrás de paredes.",
    }),
    memoria: P.numero(4, {
      min: 0,
      max: 120,
      passo: 0.5,
      unidade: "s",
      grupo: "Sentidos",
      rotulo: "Procura durante",
      dica: "Só com Navegacao2D: depois de perder o alvo de vista, vai até onde o viu.",
    }),
    alcanceAtaque: P.numero(1.1, { min: 0.2, max: 20, passo: 0.1, unidade: "m", grupo: "Ataque", rotulo: "Alcance do ataque" }),
    dano: P.numero(10, { min: 0, max: 1000, passo: 1, grupo: "Ataque", rotulo: "Dano" }),
    cadencia: P.numero(1, { min: 0.1, max: 10, passo: 0.1, unidade: "s", grupo: "Ataque", rotulo: "Tempo entre ataques" }),
  };

  constructor(nome, props) {
    super(nome, props);
    this.vx = 0;
    this.vy = 0;
    this.noChao = false;
    /** 1 = direita, -1 = esquerda */
    this.direcao = 1;
    this.morto = false;
    this._vida = 30;
    this._estado = "patrulha";
    this._origem = null;
    this._viaAlvo = false;
    this._esperaAtaque = 0;
    this._esquecerCaminho();
  }

  /** O que só serve com um nó Navegacao2D na cena. */
  _esquecerCaminho() {
    /** @type {number[] | null} onde o alvo foi visto pela última vez; null: não anda à procura */
    this._ultimoVisto = null;
    /** @type {number} segundos sem o ver */
    this._semVer = 0;
    /** @type {boolean} saiu do posto atrás de alguém e ainda não voltou */
    this._voltar = false;
    /** @type {Seguidor2D} */
    this._seguidor = new Seguidor2D();
  }

  get vidaAtual() {
    return this._vida;
  }

  get estado() {
    return this.morto ? "morto" : this._estado;
  }

  construir() {
    super.construir();
    this._vida = this.vida;
    this.morto = false;
    this._estado = "patrulha";
    this._viaAlvo = false;
    this._esperaAtaque = 0;
    this._esquecerCaminho();
    const m = this.mundo2d;
    this._origem = [m.x, m.y];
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

  /** Aplica dano ao inimigo e emite «ferido» (e «morreu» quando a vida chega a 0). */
  ferir(dano = 10) {
    if (this.morto) return this;
    const q = Math.max(0, Number(dano) || 0);
    this._vida = Math.max(0, this._vida - q);
    if (!this.editor) this.emitir("ferido", this._vida, q);
    if (this._vida <= 0) {
      this.morto = true;
      this.vx = 0;
      this.vy = 0;
      if (!this.editor) this.emitir("morreu");
      if (this.destruirAoMorrer) this.libertar();
    }
    return this;
  }

  _acharAlvo() {
    if (!this.arvore) return null;
    const grupo = String(this.alvo ?? "").trim();
    if (grupo) {
      const lista = this.arvore.grupo(grupo);
      const vivo = lista.find((n) => n !== this && n.mundo);
      if (vivo) return vivo;
    }
    // fallback: primeiro Personagem2D controlado na cena
    let achado = null;
    const procurar = (n) => {
      if (achado) return;
      if (n !== this && n instanceof Personagem2D && n.controlado) achado = n;
      for (const f of n.filhos ?? []) procurar(f);
    };
    if (this.arvore.raiz) procurar(this.arvore.raiz);
    return achado;
  }

  _temChaoAFrente(m, dir) {
    const fisica = this.jogo?.fisica;
    if (!fisica || fisica.d3 || typeof fisica.raio !== "function") return true;
    const [larg, alt] = this.caixa2d();
    const ox = m.x + dir * (larg * 0.55 + 0.15);
    const oy = m.y;
    const dist = alt * 0.5 + 0.65;
    const hit = fisica.raio([ox, oy], [0, -1], dist, this.corpo);
    return !!hit;
  }

  _temParedeAFrente(m, dir) {
    const fisica = this.jogo?.fisica;
    if (!fisica || fisica.d3 || typeof fisica.raio !== "function") return false;
    const [larg] = this.caixa2d();
    const hit = fisica.raio([m.x, m.y], [dir, 0], larg * 0.5 + 0.2, this.corpo);
    return !!(hit && hit.corpo?.dados?.no !== this._alvoAtual);
  }

  atualizar(dt) {
    if (this.editor || this.morto) return;
    if (this.corpo && this._mudouMundo()) {
      const m = this.mundo2d;
      this.corpo.teleportar(m.x, m.y, m.rot);
      this._dito = [m.x, m.y, m.rot];
    }
    const lugar = this.mundo2d;
    if (!this._origem) this._origem = [lugar.x, lugar.y];
    if (this._esperaAtaque > 0) this._esperaAtaque = Math.max(0, this._esperaAtaque - dt);

    const nav = this._navegacao();
    const sentido = this._sentir(this._acharAlvo(), lugar);
    const sabe = this._lembrar(sentido, nav, dt);
    // não se ataca através de uma parede, mesmo sabendo que o alvo lá está
    if (sentido.ve && sentido.linha && this._aoAlcance(sentido, nav)) this._atacar(sentido);
    else if (sabe && nav) this._perseguirPeloCaminho(nav, sentido, dt);
    else if (sabe) this._perseguirADireito(lugar, sentido);
    else if (!(nav && this._voltarAoPosto(nav, dt))) this._patrulhar(lugar);
    this._deslocar(dt);
  }

  /** O nó Navegacao2D que serve aqui, ou null. Só conta em vista de cima. */
  _navegacao() {
    if (!this.vistaDeCima || !this.arvore) return null;
    const onde = this.mundo;
    return this.arvore.grupo("_navegacao2d").find((no) => no.cobre(onde)) ?? null;
  }

  /**
   * Onde está o alvo, se está ao alcance e se há uma parede no meio.
   * @param {No2D | null} alvo
   * @param {{ x: number, y: number }} lugar
   */
  _sentir(alvo, lugar) {
    this._alvoAtual = alvo;
    const sentido = { alvo, ve: false, linha: false, dx: 0, dy: 0, dist: Infinity, onde: null };
    if (!alvo || !(this.visao > 0)) return sentido;
    const doAlvo = alvo.mundo2d ?? { x: alvo.mundo[0], y: alvo.mundo[1] };
    sentido.onde = [doAlvo.x, doAlvo.y];
    sentido.dx = doAlvo.x - lugar.x;
    sentido.dy = doAlvo.y - lugar.y;
    sentido.dist = Math.hypot(sentido.dx, sentido.dy);
    if (sentido.dist > this.visao) return sentido;
    sentido.linha = true;
    // linha de vista quando há física 2D
    const fisica = this.jogo?.fisica;
    const dist = sentido.dist;
    if (fisica && !fisica.d3 && typeof fisica.raio === "function" && dist > 0.2) {
      const hit = fisica.raio([lugar.x, lugar.y], [sentido.dx / dist, sentido.dy / dist], dist - 0.1, this.corpo);
      if (hit && hit.corpo?.dados?.no && hit.corpo.dados.no !== alvo) sentido.linha = false;
    }
    sentido.ve = sentido.linha || !this.precisaVer;
    return sentido;
  }

  /**
   * Diz se sabe do alvo, e emite «viu» e «perdeu». Com navegação, só o perde quando desiste de o procurar.
   * @param {object} sentido O que _sentir() viu.
   * @param {object | null} nav
   * @param {number} dt
   * @returns {boolean}
   */
  _lembrar(sentido, nav, dt) {
    let sabe = sentido.ve;
    if (!nav) this._ultimoVisto = null;
    else if (sentido.ve) {
      this._ultimoVisto = sentido.onde;
      this._semVer = 0;
    } else if (this._ultimoVisto) {
      this._semVer += dt;
      if (this._semVer > this.memoria || !sentido.alvo) this._ultimoVisto = null;
      sabe = !!this._ultimoVisto;
    }
    if (sabe && !this._viaAlvo) {
      this._viaAlvo = true;
      this.emitir("viu", sentido.alvo);
    } else if (!sabe && this._viaAlvo) {
      this._viaAlvo = false;
      this.emitir("perdeu", sentido.alvo);
    }
    return sabe;
  }

  /**
   * Ao alcance do golpe. Com navegação, encostar ao alvo também chega: os corpos não deixam ir mais perto.
   * @param {object} sentido
   * @param {object | null} nav
   */
  _aoAlcance(sentido, nav) {
    if (sentido.dist <= this.alcanceAtaque) return true;
    if (!nav) return false;
    const meu = this.mundo2d;
    const [largura, altura] = this.caixa2d();
    const meiaLargura = (largura * Math.abs(meu.sx)) / 2;
    const meiaAltura = (altura * Math.abs(meu.sy)) / 2;
    const dele = sentido.alvo.mundo2d;
    const [larguraDele, alturaDele] = sentido.alvo.caixa2d?.() ?? [0, 0];
    const foraX = Math.abs(sentido.dx) - meiaLargura - (larguraDele * Math.abs(dele?.sx ?? 1)) / 2;
    const foraY = Math.abs(sentido.dy) - meiaAltura - (alturaDele * Math.abs(dele?.sy ?? 1)) / 2;
    return Math.hypot(Math.max(0, foraX), Math.max(0, foraY)) <= 0.05;
  }

  /** @param {object} sentido */
  _atacar(sentido) {
    this._estado = "atacar";
    this.vx = 0;
    if (this.vistaDeCima) this.vy = 0;
    if (Math.abs(sentido.dx) > 0.05) this.direcao = sentido.dx >= 0 ? 1 : -1;
    if (this._esperaAtaque <= 0) {
      this._esperaAtaque = this.cadencia;
      this.emitir("atacou", sentido.alvo, this.dano);
    }
  }

  /**
   * @param {{ x: number, y: number }} lugar
   * @param {object} sentido
   */
  _perseguirADireito(lugar, sentido) {
    this._estado = "perseguir";
    const { dx, dy, dist } = sentido;
    if (this.vistaDeCima) {
      const len = Math.max(1e-4, dist);
      this.vx = (dx / len) * this.velocidade;
      this.vy = (dy / len) * this.velocidade;
      if (Math.abs(dx) > 0.05) this.direcao = dx >= 0 ? 1 : -1;
      return;
    }
    this.direcao = dx >= 0 ? 1 : -1;
    if (this.evitarBeiras && this.noChao && !this._temChaoAFrente(lugar, this.direcao)) this.vx = 0;
    else this.vx = this.direcao * this.velocidade;
  }

  /**
   * Segue o caminho até um sítio. false: não há caminho, ou já lá está.
   * @param {object} nav
   * @param {number[]} destino
   * @param {number} dt
   */
  _irPeloCaminho(nav, destino, dt) {
    const estado = this.corpo?.estado();
    const de = estado ? [estado.x, estado.y] : this.mundo;
    const rumo = this._seguidor.passo(nav, de, destino, this._medidasNoMapa(), this.velocidade, dt);
    this.vx = rumo?.[0] ?? 0;
    this.vy = rumo?.[1] ?? 0;
    if (Math.abs(this.vx) > 0.05) this.direcao = this.vx >= 0 ? 1 : -1;
    return !!rumo && !this._seguidor.chegou;
  }

  /**
   * @param {object} nav
   * @param {object} sentido
   * @param {number} dt
   */
  _perseguirPeloCaminho(nav, sentido, dt) {
    this._estado = "perseguir";
    this._voltar = true;
    const falta = this._irPeloCaminho(nav, this._ultimoVisto, dt);
    // chegou onde o viu e não o vê: desiste
    if (!falta && !sentido.ve && this._seguidor.chegou) this._ultimoVisto = null;
  }

  /**
   * @param {object} nav
   * @param {number} dt
   */
  _voltarAoPosto(nav, dt) {
    if (!this._voltar) return false;
    this._estado = "patrulha";
    this._voltar = this._irPeloCaminho(nav, this._origem, dt);
    return this._voltar;
  }

  /** O tamanho com que anda no mapa: o raio se é uma bola, senão as meias medidas da forma. */
  _medidasNoMapa() {
    const m = this.mundo2d;
    if (this.forma === "bola") return this.raio * Math.max(Math.abs(m.sx), Math.abs(m.sy));
    const [largura, altura] = this.caixa2d();
    return [(largura * Math.abs(m.sx)) / 2, (altura * Math.abs(m.sy)) / 2];
  }

  /** @param {{ x: number, y: number }} lugar */
  _patrulhar(lugar) {
    this._estado = "patrulha";
    if (!(this.patrulha > 0)) {
      this.vx = 0;
      if (this.vistaDeCima) this.vy = 0;
      return;
    }
    if (lugar.x > this._origem[0] + this.patrulha) this.direcao = -1;
    else if (lugar.x < this._origem[0] - this.patrulha) this.direcao = 1;
    else if (this._temParedeAFrente(lugar, this.direcao)) this.direcao = -this.direcao;
    else if (!this.vistaDeCima && this.evitarBeiras && this.noChao && !this._temChaoAFrente(lugar, this.direcao)) {
      this.direcao = -this.direcao;
    }
    this.vx = this.direcao * this.velocidade * 0.65;
    if (this.vistaDeCima) this.vy = 0;
  }

  /** @param {number} dt */
  _deslocar(dt) {
    if (this.vistaDeCima) {
      if (this.corpo) this.noChao = this.corpo.mover(this.vx * dt, this.vy * dt);
      else {
        this.pos[0] += this.vx * dt;
        this.pos[1] += this.vy * dt;
      }
      return;
    }

    this.vy -= this.gravidade * dt;
    const tocou = this.corpo ? this.corpo.mover(this.vx * dt, this.vy * dt) : false;
    if (!this.corpo) {
      this.pos[0] += this.vx * dt;
      this.pos[1] += this.vy * dt;
    }
    this.noChao = tocou;
    this._semChao = tocou ? 0 : (this._semChao ?? 0) + dt;
    if (tocou && this.vy < 0) this.vy = 0;
  }

  /**
   * O que a ArvoreDeAnimacao lê. Os mesmos nomes do Personagem2D, para o mesmo grafo servir aos dois.
   * @returns {{ velocidade: number, frente: number, lado: number, sobe: number, noChao: boolean, trepa: boolean }}
   */
  valoresDaAnimacao() {
    const x = this.morto ? 0 : this.vx;
    const y = this.morto ? 0 : this.vy;
    if (this.vistaDeCima) {
      return { velocidade: Math.hypot(x, y), frente: y, lado: x, sobe: 0, noChao: true, trepa: false };
    }
    // um instante sem tocar no chão não é um salto
    const noAr = this._semChao > 0.1;
    return {
      velocidade: Math.abs(x),
      frente: x * this.direcao,
      lado: x,
      sobe: noAr ? y : 0,
      noChao: !noAr,
      trepa: false,
    };
  }

  desenhar() {
    if (!this.corpo || this.editor) return;
    this.porEm(this.corpo.x, this.corpo.y);
    const m = this.mundo2d;
    this._dito = [m.x, m.y, m.rot];
  }
}

/**
 * Junta física 2D (dobradiça/pin, mola, calha/pistão, corda ou solda) para pêndulos, pontes,
 * carros com rodas motorizadas, catapultas, ragdolls e simulações físicas 2D.
 */
export class Junta2D extends No2D {
  static marca = "junta";
  static sinais = ["partiu"];
  static descricao =
    "Junta física 2D: dobradiça (PinJoint2D), mola (SpringJoint2D), calha/pistão, corda ou solda, com motor e limites.";
  static props = {
    tipo: P.opcao("dobradica", ["dobradica", "mola", "calha", "corda", "soldada"], {
      grupo: "Junta",
      rotulo: "Tipo",
    }),
    suporte: P.no({
      grupo: "Junta",
      rotulo: "Suporte (A)",
      dica: "Corpo que segura. Vazio: o corpo pai, ou o mundo fixo.",
    }),
    peca: P.no({
      grupo: "Junta",
      rotulo: "Peça (B)",
      dica: "Corpo ligado. Vazio: primeiro corpo filho dentro desta junta.",
    }),
    eixo: P.vetor([1, 0], {
      eixos: ["X", "Y"],
      passo: 0.1,
      grupo: "Junta",
      rotulo: "Eixo (calha)",
      so: { tipo: ["calha"] },
    }),
    ponta: P.vetor([0, 0], {
      eixos: ["X", "Y"],
      passo: 0.1,
      unidade: "m",
      grupo: "Corda e mola",
      rotulo: "Âncora na peça",
      so: { tipo: ["corda", "mola"] },
    }),
    comprimento: P.numero(0, {
      min: 0,
      max: 200,
      passo: 0.1,
      unidade: "m",
      grupo: "Corda e mola",
      rotulo: "Comprimento",
      dica: "0 usa a distância inicial entre a junta e a peça.",
      so: { tipo: ["corda", "mola"] },
    }),
    rigidez: P.numero(45, {
      min: 0.1,
      max: 1e5,
      passo: 5,
      grupo: "Corda e mola",
      rotulo: "Rigidez da mola",
      so: { tipo: ["mola"] },
    }),
    amortecimento: P.numero(4, {
      min: 0,
      max: 1e4,
      passo: 0.5,
      grupo: "Corda e mola",
      rotulo: "Amortecimento",
      so: { tipo: ["mola"] },
    }),
    chocam: P.sim(false, { grupo: "Junta", rotulo: "As duas peças chocam" }),
    limitada: P.sim(false, {
      grupo: "Limites",
      rotulo: "Tem limites",
      so: { tipo: ["dobradica", "calha"] },
    }),
    minimo: P.numero(-90, {
      passo: 1,
      grupo: "Limites",
      rotulo: "Mínimo",
      dica: "Graus na dobradiça; metros na calha.",
      so: { tipo: ["dobradica", "calha"], limitada: [true] },
    }),
    maximo: P.numero(90, {
      passo: 1,
      grupo: "Limites",
      rotulo: "Máximo",
      so: { tipo: ["dobradica", "calha"], limitada: [true] },
    }),
    motor: P.opcao("nenhum", ["nenhum", "velocidade", "posicao"], {
      grupo: "Motor",
      rotulo: "Motor",
      so: { tipo: ["dobradica", "calha"] },
    }),
    alvo: P.numero(0, {
      passo: 5,
      grupo: "Motor",
      rotulo: "Alvo (graus/s ou m/s)",
      so: { tipo: ["dobradica", "calha"], motor: ["velocidade", "posicao"] },
    }),
    forca: P.numero(80, {
      min: 0,
      max: 1e6,
      passo: 10,
      grupo: "Motor",
      rotulo: "Força máxima",
      so: { tipo: ["dobradica", "calha"], motor: ["velocidade", "posicao"] },
    }),
  };
  static leves = [
    ...No2D.leves,
    "limitada",
    "minimo",
    "maximo",
    "motor",
    "alvo",
    "forca",
  ];

  construir() {
    this.junta = null;
    this.partida = false;
    this._motorChave = "";
    this._limiteChave = "";
  }

  desconstruir() {
    this.junta?.remover();
    this.junta = null;
  }

  caixa2d() {
    return [0.7, 0.7];
  }

  _acharNo(caminho) {
    if (!caminho) return null;
    return this.obter(caminho) ?? this.arvore?.cena?.obter(caminho) ?? null;
  }

  /** Devolve [suporte ou null (mundo), peça ou null]. */
  corpos() {
    const eCorpo = (n) => (n instanceof CorpoBase2D ? n : null);
    let s = null;
    if (this.suporte) s = eCorpo(this._acharNo(this.suporte));
    else for (let p = this.pai; p && !s; p = p.pai) s = eCorpo(p);
    const p = this.peca
      ? eCorpo(this._acharNo(this.peca))
      : this.encontrar((n) => n !== this && n instanceof CorpoBase2D);
    return [s, p];
  }

  /** Solta a junta e emite «partiu». */
  partir() {
    if (!this.partida) {
      this.partida = true;
      this.desconstruir();
      if (!this.editor) this.emitir("partiu");
    }
    return this;
  }

  _ligar() {
    const f = this.jogo?.fisica;
    if (!f || f.d3 || !f.junta) return false;
    const [s, p] = this.corpos();
    if (!p?.corpo || (this.suporte && !s) || (s && !s.corpo)) return false;
    const m = this.mundo2d;
    const mp = p.mundo2d;
    const cosP = Math.cos(mp.rot);
    const sinP = Math.sin(mp.rot);
    const lx = this.ponta?.[0] ?? 0;
    const ly = this.ponta?.[1] ?? 0;
    const p2 = [mp.x + cosP * lx - sinP * ly, mp.y + sinP * lx + cosP * ly];
    const cosJ = Math.cos(m.rot);
    const sinJ = Math.sin(m.rot);
    const ex = this.eixo?.[0] ?? 1;
    const ey = this.eixo?.[1] ?? 0;
    const eixoMundo = [cosJ * ex - sinJ * ey, sinJ * ex + cosJ * ey];
    this.junta = f.junta({
      tipo: this.tipo,
      a: s?.corpo ?? null,
      b: p.corpo,
      ponto: [m.x, m.y],
      ponto2: p2,
      eixo: eixoMundo,
      comprimento: this.comprimento > 0 ? this.comprimento : null,
      rigidez: this.rigidez,
      amortecimento: this.amortecimento,
      chocam: this.chocam,
    });
    this._motorChave = "";
    this._limiteChave = "";
    return true;
  }

  atualizar() {
    if (this.editor || this.partida) return;
    if (this.junta && !this.junta.viva) this.junta = null;
    if (!this.junta && !this._ligar()) return;
    const j = this.junta;
    if (this.tipo === "dobradica" || this.tipo === "calha") {
      const fator = this.tipo === "dobradica" ? GRAUS : 1;
      const lim = this.limitada ? `${this.minimo}|${this.maximo}` : "";
      if (lim !== this._limiteChave) {
        this._limiteChave = lim;
        if (lim) j.limites(this.minimo * fator, this.maximo * fator);
        else j.limites();
      }
      const mot = `${this.motor}|${this.alvo}|${this.forca}`;
      if (mot !== this._motorChave) {
        this._motorChave = mot;
        if (this.motor === "nenhum") j.soltar();
        else if (this.motor === "velocidade")
          j.motor({ velocidade: this.alvo * fator, forca: this.forca, amortecimento: 8 });
        else j.motor({ posicao: this.alvo * fator, forca: this.forca });
      }
    }
  }
}

/**
 * Mão do rato 2D: permite agarrar, arrastar e atirar qualquer CorpoDinamico2D com o rato ou toque
 * (ideal para simulações de física 2D e jogos sandbox).
 */
export class MaoDoRato2D extends No2D {
  static marca = "mao";
  static sinais = ["agarrou", "largou"];
  static descricao =
    "Agarra, arrasta e atira corpos dinâmicos 2D com o rato ou toque (mola suave para simulações físicas 2D).";
  static props = {
    ligada: P.sim(true, { grupo: "Mão do rato", rotulo: "Ligada" }),
    forca: P.numero(250, { min: 1, max: 1e6, passo: 10, grupo: "Mão do rato", rotulo: "Força máxima (N)" }),
    rigidez: P.numero(180, { min: 1, max: 1e5, passo: 10, grupo: "Mão do rato", rotulo: "Rigidez da mola" }),
    amortecimento: P.numero(16, { min: 0, max: 1e4, passo: 1, grupo: "Mão do rato", rotulo: "Amortecimento" }),
    botao: P.inteiro(0, { min: 0, max: 2, grupo: "Mão do rato", rotulo: "Botão do rato (0 = esquerdo)" }),
  };

  construir() {
    this._presa = null;
    this._noPreso = null;
    this._escutas = null;
    if (this.editor || typeof window === "undefined") return;
    const r = render2dDe(this);
    const canvas = r?.canvas;
    if (!canvas) return;
    const posMundo = (e) => {
      const rect = canvas.getBoundingClientRect();
      return r.paraMundo(e.clientX - rect.left, e.clientY - rect.top);
    };
    const onDown = (e) => {
      if (!this.ligada || e.button !== this.botao) return;
      const f = this.jogo?.fisica;
      if (!f || f.d3 || !f.emPonto) return;
      const [wx, wy] = posMundo(e);
      const corpo = f.emPonto(wx, wy);
      if (!corpo) return;
      this.largar();
      this._presa = f.agarrar(corpo, [wx, wy], {
        forca: this.forca,
        rigidez: this.rigidez,
        amortecimento: this.amortecimento,
      });
      this._noPreso = corpo.dados?.no ?? null;
      if (this._presa) this.emitir("agarrou", this._noPreso, [wx, wy]);
    };
    const onMove = (e) => {
      if (!this._presa?.viva) return;
      const [wx, wy] = posMundo(e);
      this._presa.puxar(wx, wy);
    };
    const onUp = () => this.largar();
    canvas.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    this._escutas = { canvas, onDown, onMove, onUp };
  }

  /** Solta o corpo atualmente agarrado. */
  largar() {
    if (!this._presa) return;
    const no = this._noPreso;
    this._presa.remover();
    this._presa = null;
    this._noPreso = null;
    if (!this.editor) this.emitir("largou", no);
  }

  desconstruir() {
    this.largar();
    if (this._escutas) {
      const { canvas, onDown, onMove, onUp } = this._escutas;
      canvas.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      this._escutas = null;
    }
  }

  caixa2d() {
    return [0.8, 0.8];
  }
}

/** Forma de colisão 2D filha (estilo Godot CollisionShape2D). */
export class FormaColisao2D extends CorpoBase2D {
  static formaColisao = true;
  static descricao =
    "Forma de colisão 2D filha (estilo Godot CollisionShape2D). Coloca dentro de Area2D, CorpoFixo2D ou Personagem2D para colisores compostos ou hitboxes ativáveis.";
  static props = {
    forma: P.opcao("caixa", ["caixa", "bola"], { grupo: "Forma", rotulo: "Forma" }),
    tamanho: P.vetor([1, 1], { eixos: LA, min: 0.05, passo: 0.1, unidade: "m", grupo: "Forma", rotulo: "Tamanho" }),
    raio: P.numero(0.5, { min: 0.05, passo: 0.05, unidade: "m", grupo: "Forma", rotulo: "Raio (bola)" }),
    desligada: P.sim(false, { grupo: "Forma", rotulo: "Desligada" }),
    sensor: P.sim(false, { grupo: "Forma", rotulo: "Só deteta (sensor)" }),
  };

  /** @type {CorpoBase2D | null} O nó que a leva, se for físico. */
  _paiFisico;

  /** Uma forma desligada não tem corpo. O pai físico guarda-se para os sinais chegarem a ele. */
  construir() {
    if (this.desligada) {
      this.corpo = null;
      return;
    }
    this._paiFisico = this.pai instanceof CorpoBase2D ? this.pai : null;
    super.construir();
  }

  /**
   * O corpo a que esta forma pertence: o primeiro nó físico acima dela.
   * @returns {CorpoBase2D | null}
   */
  _corpoDono() {
    let no = this.pai;
    while (no && !(no instanceof CorpoBase2D)) no = no.pai;
    return no;
  }

  /**
   * Ignora o próprio corpo. O sinal sai na forma e, se for filha direta, também no nó que a leva.
   * @param {import("../core/fisica.js").Corpo} meu
   * @param {import("../core/fisica.js").Corpo} outro
   * @param {boolean} comecou
   */
  _aoTocar(meu, outro, comecou) {
    const alvo = outro.dados?.no ?? null;
    const dono = this._corpoDono();
    if (!alvo || (dono && (alvo === dono || alvo._corpoDono?.() === dono))) return;
    const quem = alvo._paiFisico ?? alvo;
    const sinal = comecou ? "entrou" : "saiu";
    if (mudouOToque(this, quem, meu, outro, comecou)) this.emitir(sinal, quem, outro);
    const pai = this._paiFisico;
    if (pai && mudouOToque(pai, quem, meu, outro, comecou)) pai.emitir(sinal, quem, this);
  }

  _opcoesDoCorpo(m) {
    const ehArea = this.pai?.constructor?.name === "Area2D";
    const ehFixo = this.pai?.constructor?.name === "CorpoFixo2D" && !this.sensor && !ehArea;
    const soDeteta = this.sensor || ehArea || !!this._corpoDono()?.constructor.movePelaFisica;
    return {
      tipo: ehFixo ? "fixo" : "cinematico",
      forma: this.forma,
      tamanho: [Math.abs(this.tamanho[0] * m.sx), Math.abs(this.tamanho[1] * m.sy)],
      raio: this.raio * Math.max(Math.abs(m.sx), Math.abs(m.sy)),
      sensor: soDeteta,
    };
  }

  caixa2d() {
    return this.forma === "bola"
      ? [this.raio * 2, this.raio * 2]
      : [Math.abs(this.tamanho[0]), Math.abs(this.tamanho[1])];
  }
}
