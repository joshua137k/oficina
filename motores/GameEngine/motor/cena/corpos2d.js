// Nós de física 2D: CorpoFixo2D, CorpoDinamico2D, CorpoAnimado2D, Personagem2D, Inimigo2D, Area2D, Junta2D e MaoDoRato2D.
import { GRAUS } from "../core/mat.js";
import { P } from "./no3d.js";
import { No2D, render2dDe } from "./no2d.js";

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

/**
 * Inimigo 2D pronto a usar: faz patrulha, vira em paredes ou beiras, deteta e persegue o jogador,
 * ataca e tem vida + ferir(dano) com sinais «viu», «perdeu», «atacou», «ferido» e «morreu».
 */
export class Inimigo2D extends CorpoBase2D {
  static marca = "inimigo";
  static sinais = ["entrou", "saiu", "viu", "perdeu", "atacou", "ferido", "morreu"];
  static descricao =
    "Inimigo 2D pronto a usar: patrulha, evita beiras, deteta e persegue o jogador, ataca e reage a ferir(dano).";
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
      const lista = this.arvore.doGrupo?.(grupo) ?? [];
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
    const m = this.mundo2d;
    if (!this._origem) this._origem = [m.x, m.y];
    if (this._esperaAtaque > 0) this._esperaAtaque = Math.max(0, this._esperaAtaque - dt);

    const alvo = this._acharAlvo();
    this._alvoAtual = alvo;
    let ve = false;
    let dist = Infinity;
    let dxAlvo = 0;
    let dyAlvo = 0;
    if (alvo && this.visao > 0) {
      const ma = alvo.mundo2d ?? { x: alvo.mundo[0], y: alvo.mundo[1] };
      dxAlvo = ma.x - m.x;
      dyAlvo = ma.y - m.y;
      dist = Math.hypot(dxAlvo, dyAlvo);
      if (dist <= this.visao) {
        ve = true;
        // linha de vista quando há física 2D
        const fisica = this.jogo?.fisica;
        if (fisica && !fisica.d3 && typeof fisica.raio === "function" && dist > 0.2) {
          const hit = fisica.raio([m.x, m.y], [dxAlvo / dist, dyAlvo / dist], dist - 0.1, this.corpo);
          if (hit && hit.corpo?.dados?.no && hit.corpo.dados.no !== alvo) ve = false;
        }
      }
    }

    if (ve && !this._viaAlvo) {
      this._viaAlvo = true;
      this.emitir("viu", alvo);
    } else if (!ve && this._viaAlvo) {
      this._viaAlvo = false;
      this.emitir("perdeu", alvo);
    }

    if (ve && dist <= this.alcanceAtaque) {
      this._estado = "atacar";
      this.vx = 0;
      if (this.vistaDeCima) this.vy = 0;
      if (Math.abs(dxAlvo) > 0.05) this.direcao = dxAlvo >= 0 ? 1 : -1;
      if (this._esperaAtaque <= 0) {
        this._esperaAtaque = this.cadencia;
        this.emitir("atacou", alvo, this.dano);
      }
    } else if (ve) {
      this._estado = "perseguir";
      if (this.vistaDeCima) {
        const len = Math.max(1e-4, dist);
        this.vx = (dxAlvo / len) * this.velocidade;
        this.vy = (dyAlvo / len) * this.velocidade;
        if (Math.abs(dxAlvo) > 0.05) this.direcao = dxAlvo >= 0 ? 1 : -1;
      } else {
        this.direcao = dxAlvo >= 0 ? 1 : -1;
        if (this.evitarBeiras && this.noChao && !this._temChaoAFrente(m, this.direcao)) {
          this.vx = 0;
        } else {
          this.vx = this.direcao * this.velocidade;
        }
      }
    } else if (this.patrulha > 0) {
      this._estado = "patrulha";
      if (m.x > this._origem[0] + this.patrulha) this.direcao = -1;
      else if (m.x < this._origem[0] - this.patrulha) this.direcao = 1;
      else if (this._temParedeAFrente(m, this.direcao)) this.direcao = -this.direcao;
      else if (!this.vistaDeCima && this.evitarBeiras && this.noChao && !this._temChaoAFrente(m, this.direcao)) {
        this.direcao = -this.direcao;
      }
      this.vx = this.direcao * this.velocidade * 0.65;
      if (this.vistaDeCima) this.vy = 0;
    } else {
      this._estado = "patrulha";
      this.vx = 0;
      if (this.vistaDeCima) this.vy = 0;
    }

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
    if (tocou && this.vy < 0) this.vy = 0;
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
