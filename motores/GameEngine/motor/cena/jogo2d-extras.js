// Nós de jogabilidade 2D inspirados na Godot:
// Paralaxe2D, Raio2D, Caminho2D, SeguirCaminho2D, Marcador2D, Som2D e Projetil2D.
import { GRAUS } from "../core/mat.js";
import { P } from "./no3d.js";
import { No2D, render2dDe } from "./no2d.js";
import { textura2dDe } from "./visuais2d.js";
import { lerPontos2D } from "./efeitos2d.js";

/**
 * Camada de paralaxe 2D (Parallax2D da Godot): move-se a uma fração da câmara e pode repetir infinitamente.
 * Funciona com a sua própria textura OU com filhos No2D lá dentro.
 */
export class Paralaxe2D extends No2D {
  static marca = "no3d";
  static descricao =
    "Camada de paralaxe 2D (Parallax2D): fundos com profundidade, nuvens em movimento contínuo e repetição infinita.";
  static props = {
    fator: P.vetor([0.3, 0.1], {
      eixos: ["X", "Y"],
      passo: 0.05,
      grupo: "Paralaxe",
      rotulo: "Fator de movimento",
      dica: "[0, 0] fica fixo ao ecrã; [0.3, 0.1] move-se devagar ao fundo; [1, 1] move-se com o mundo.",
    }),
    velocidade: P.vetor([0, 0], {
      eixos: ["X", "Y"],
      passo: 0.1,
      unidade: "m/s",
      grupo: "Paralaxe",
      rotulo: "Deslocamento contínuo",
      dica: "Move sozinho (ex.: nuvens, estrelas, névoa).",
    }),
    repetirX: P.numero(0, {
      min: 0,
      max: 500,
      passo: 0.5,
      unidade: "m",
      grupo: "Paralaxe",
      rotulo: "Repetir em X",
      dica: "0 não repete. Maior que 0 repete o fundo de tantos em tantos metros.",
    }),
    textura: P.recurso(".png,.jpg,.jpeg,.webp", { grupo: "Fundo", rotulo: "Textura (opcional)" }),
    tamanho: P.vetor([24, 12], {
      eixos: ["L", "A"],
      min: 0.1,
      passo: 0.5,
      unidade: "m",
      grupo: "Fundo",
      rotulo: "Tamanho",
    }),
    cor: P.cor("#ffffff", { grupo: "Fundo", rotulo: "Cor" }),
    alfa: P.numero(1, { min: 0, max: 1, passo: 0.05, grupo: "Fundo", rotulo: "Opacidade" }),
    semLuz: P.sim(true, { grupo: "Fundo", rotulo: "Sem luz" }),
  };
  static leves = [...No2D.leves, "fator", "velocidade", "repetirX", "tamanho", "cor", "alfa", "semLuz"];
  static recursos(p) {
    return p.textura ? [p.textura] : [];
  }

  constructor(nome, props) {
    super(nome, props);
    this._tempo = 0;
  }

  construir() {
    this._tex = null;
    this._tempo = 0;
    const r = render2dDe(this);
    if (r && this.textura && this.jogo?.recursos?.tem(this.textura)) {
      this._tex = textura2dDe(r, this.jogo.recursos.get(this.textura), null, "linear", true);
    }
  }

  desconstruir() {
    this._tex = null;
  }

  /** Desloca a transformação efetiva para que os filhos No2D também ganhem paralaxe. */
  get mundo2d() {
    const base = super.mundo2d;
    const r = render2dDe(this);
    if (!r || this.editor) return base;
    const fx = this.fator?.[0] ?? 0.3;
    const fy = this.fator?.[1] ?? 0.1;
    let x = base.x + r.camara.x * (1 - fx) + (this.velocidade?.[0] ?? 0) * this._tempo;
    const y = base.y + r.camara.y * (1 - fy) + (this.velocidade?.[1] ?? 0) * this._tempo;
    if (this.repetirX > 0) {
      const span = this.repetirX;
      const dif = ((x - r.camara.x) % span + span * 1.5) % span - span * 0.5;
      x = r.camara.x + dif;
    }
    base.x = x;
    base.y = y;
    return base;
  }

  atualizar(dt) {
    if (!this.editor) this._tempo += dt;
  }

  desenhar() {
    if (!this.visivelNoMundo || !this.textura) return;
    const r = render2dDe(this);
    if (!r) return;
    if (!this._tex) this.construir();
    if (!this._tex) return;
    const m = this.mundo2d;
    const l = Math.abs(this.tamanho[0] * m.sx);
    const a = Math.abs(this.tamanho[1] * m.sy);
    const opcoes = { rot: m.rot, cor: this.cor, alfa: this.alfa, camada: m.camada, semLuz: this.semLuz };
    if (this.repetirX > 0) {
      const [meiaL] = r.meiaVista();
      const span = this.repetirX;
      const copias = Math.ceil((meiaL * 2 + l) / span) + 1;
      for (let i = -copias; i <= copias; i++) {
        r.sprite(this._tex, m.x + i * span, m.y, l, a, opcoes);
      }
    } else {
      r.sprite(this._tex, m.x, m.y, l, a, opcoes);
    }
  }
}

/** Raio de deteção 2D (RayCast2D da Godot): visão de inimigos, beiras de plataformas, lasers e mira. */
export class Raio2D extends No2D {
  static marca = "raio";
  static sinais = ["acertou", "largou"];
  static descricao =
    "Raio de deteção 2D (RayCast2D): deteta o primeiro corpo no caminho (acertou, colisor, ponto, normal, distancia) e emite «acertou»/«largou».";
  static props = {
    alvo: P.vetor([0, -2], {
      eixos: ["X", "Y"],
      passo: 0.1,
      unidade: "m",
      grupo: "Raio",
      rotulo: "Destino local",
      dica: "Vetor relativo ao nó (como target_position na Godot). Ex.: [0, -2] aponta 2 m para baixo.",
    }),
    ligado: P.sim(true, { grupo: "Raio", rotulo: "Ligado" }),
    ignorarPai: P.sim(true, { grupo: "Raio", rotulo: "Ignorar o pai" }),
  };
  static leves = [...No2D.leves, "alvo", "ligado", "ignorarPai"];

  constructor(nome, props) {
    super(nome, props);
    this.acertou = false;
    this.colisor = null;
    this.ponto = [0, 0];
    this.normal = [0, 1];
    this.distancia = 0;
  }

  /** Corre o raio agora e devolve { colisor, ponto, normal, distancia } ou null. */
  lancar() {
    const f = this.jogo?.fisica;
    if (!f || f.d3) return null;
    const m = this.mundo2d;
    const cos = Math.cos(m.rot);
    const sin = Math.sin(m.rot);
    const dx = cos * (this.alvo[0] * m.sx) - sin * (this.alvo[1] * m.sy);
    const dy = sin * (this.alvo[0] * m.sx) + cos * (this.alvo[1] * m.sy);
    const max = Math.hypot(dx, dy);
    if (max < 1e-5) return null;
    const ignorar = this.ignorarPai ? (this.pai?.corpo ?? null) : null;
    const hit = f.raio([m.x, m.y], [dx, dy], max, ignorar);
    const antes = this.acertou;
    if (hit) {
      const no = hit.corpo?.dados?.no ?? null;
      this.acertou = true;
      this.colisor = no;
      this.distancia = hit.distancia;
      this.ponto = [m.x + (dx / max) * hit.distancia, m.y + (dy / max) * hit.distancia];
      this.normal = [hit.normal[0] ?? 0, hit.normal[1] ?? 1];
      if (!antes && !this.editor) this.emitir("acertou", no, this.ponto, this.normal);
      return { colisor: no, ponto: this.ponto, normal: this.normal, distancia: this.distancia };
    }
    this.acertou = false;
    this.colisor = null;
    this.distancia = max;
    this.ponto = [m.x + dx, m.y + dy];
    this.normal = [0, 0];
    if (antes && !this.editor) this.emitir("largou");
    return null;
  }

  atualizar() {
    if (!this.editor && this.ligado) this.lancar();
  }

  caixa2d() {
    return [Math.max(0.6, Math.abs(this.alvo[0]) * 2), Math.max(0.6, Math.abs(this.alvo[1]) * 2)];
  }
}

/** Caminho 2D (Path2D da Godot): rota por pontos com interpolação linear ou curva Catmull-Rom suave. */
export class Caminho2D extends No2D {
  static marca = "caminho";
  static descricao =
    "Caminho 2D (Path2D) por pontos, reto ou curvo, para patrulhas, plataformas móveis e padrões de chefes. Usa com SeguirCaminho2D.";
  static props = {
    pontos: P.texto("0,0; 4,2; 8,0", {
      grupo: "Caminho",
      rotulo: "Pontos",
      dica: "Pares x,y separados por ponto e vírgula.",
    }),
    fechado: P.sim(false, { grupo: "Caminho", rotulo: "Fechado (circuito)" }),
    suave: P.sim(true, { grupo: "Caminho", rotulo: "Curva suave" }),
    corEditor: P.cor("#38bdf8", { grupo: "Caminho", rotulo: "Cor no editor" }),
  };
  static leves = [...No2D.leves, "pontos", "fechado", "suave", "corEditor"];

  _amostrar() {
    const chave = `${this.pontos}|${this.fechado}|${this.suave}`;
    if (this._cache && this._cacheChave === chave) return this._cache;
    const base = lerPontos2D(this.pontos);
    if (base.length < 2) {
      this._cache = { pts: base, dists: [0], total: 0 };
      this._cacheChave = chave;
      return this._cache;
    }
    const pts = [];
    const n = base.length;
    const segs = this.fechado ? n : n - 1;
    const sub = this.suave ? 12 : 1;
    const pegar = (i) => base[this.fechado ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i))];
    for (let s = 0; s < segs; s++) {
      const p0 = pegar(s - 1);
      const p1 = pegar(s);
      const p2 = pegar(s + 1);
      const p3 = pegar(s + 2);
      for (let k = 0; k < sub; k++) {
        const t = k / sub;
        if (!this.suave) {
          pts.push([p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t]);
        } else {
          const t2 = t * t;
          const t3 = t2 * t;
          const x =
            0.5 *
            (2 * p1[0] +
              (-p0[0] + p2[0]) * t +
              (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
              (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
          const y =
            0.5 *
            (2 * p1[1] +
              (-p0[1] + p2[1]) * t +
              (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
              (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
          pts.push([x, y]);
        }
      }
    }
    pts.push(this.fechado ? [...base[0]] : [...base[n - 1]]);
    const dists = [0];
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      dists.push(total);
    }
    this._cache = { pts, dists, total, controle: base };
    this._cacheChave = chave;
    return this._cache;
  }

  get comprimento() {
    return this._amostrar().total;
  }

  /** Ponto local [x, y] ao longo do caminho em t (0 a 1). */
  pontoLocalEm(t) {
    const { pts, dists, total } = this._amostrar();
    if (!pts.length) return [0, 0];
    if (pts.length === 1 || total < 1e-6) return [...pts[0]];
    const alvo = Math.max(0, Math.min(1, t)) * total;
    let i = 0;
    while (i < dists.length - 2 && dists[i + 1] < alvo) i++;
    const span = dists[i + 1] - dists[i] || 1;
    const f = (alvo - dists[i]) / span;
    return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f];
  }

  /** Ponto no mundo [x, y] em t (0 a 1). */
  pontoEm(t) {
    const [lx, ly] = this.pontoLocalEm(t);
    const m = this.mundo2d;
    const cos = Math.cos(m.rot);
    const sin = Math.sin(m.rot);
    return [
      m.x + cos * (lx * m.sx) - sin * (ly * m.sy),
      m.y + sin * (lx * m.sx) + cos * (ly * m.sy),
    ];
  }

  /** Direção unitária [dx, dy] no espaço local em t (0 a 1). */
  direcaoEm(t) {
    const e = 0.005;
    const a = this.pontoLocalEm(Math.max(0, t - e));
    const b = this.pontoLocalEm(Math.min(1, t + e));
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l];
  }

  caixa2d() {
    const { pts } = this._amostrar();
    if (!pts.length) return [2, 2];
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const [x, y] of pts) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    return [Math.max(1, x1 - x0), Math.max(1, y1 - y0)];
  }
}

/** Segue um Caminho2D pai automaticamente (PathFollow2D da Godot). */
export class SeguirCaminho2D extends No2D {
  static marca = "caminho";
  static sinais = ["chegou"];
  static descricao = "Segue o Caminho2D pai (PathFollow2D): velocidade em m/s, ciclo (repete/vaivem/nao) e rotação automática.";
  static props = {
    ligado: P.sim(true, { grupo: "Seguir", rotulo: "Ligado" }),
    progresso: P.numero(0, { min: 0, max: 1, passo: 0.01, grupo: "Seguir", rotulo: "Progresso (0..1)" }),
    velocidade: P.numero(2.5, { min: -50, max: 50, passo: 0.1, unidade: "m/s", grupo: "Seguir", rotulo: "Velocidade" }),
    ciclo: P.opcao("vaivem", ["repete", "vaivem", "nao"], { grupo: "Seguir", rotulo: "Ciclo" }),
    rodar: P.sim(false, { grupo: "Seguir", rotulo: "Alinhar rotação" }),
  };
  static leves = [...No2D.leves, "ligado", "progresso", "velocidade", "ciclo", "rodar"];

  constructor(nome, props) {
    super(nome, props);
    this._sentido = 1;
    this._chegou = false;
  }

  _aplicarNoCaminho() {
    if (!(this.pai instanceof Caminho2D)) return;
    const p = this.pai.pontoLocalEm(this.progresso);
    this.pos[0] = p[0];
    this.pos[1] = p[1];
    if (this.rodar) {
      const [dx, dy] = this.pai.direcaoEm(this.progresso);
      this.rot = (Math.atan2(dy * this._sentido, dx * this._sentido) * 180) / Math.PI;
    }
  }

  construir() {
    this._sentido = 1;
    this._chegou = false;
    this._aplicarNoCaminho();
  }

  atualizar(dt) {
    if (this.editor || !this.ligado || !(this.pai instanceof Caminho2D)) return;
    const comp = this.pai.comprimento;
    if (comp < 1e-5) return;
    let p = this.progresso + ((this.velocidade * this._sentido) / comp) * dt;
    if (this.ciclo === "repete") {
      p = ((p % 1) + 1) % 1;
    } else if (this.ciclo === "vaivem") {
      if (p >= 1) {
        p = 1 - (p - 1);
        this._sentido = -1;
        this.emitir("chegou", 1);
      } else if (p <= 0) {
        p = -p;
        this._sentido = 1;
        this.emitir("chegou", 0);
      }
    } else {
      if (p >= 1 || p <= 0) {
        p = Math.max(0, Math.min(1, p));
        if (!this._chegou) {
          this._chegou = true;
          this.emitir("chegou", p);
        }
      } else {
        this._chegou = false;
      }
    }
    this.progresso = Math.max(0, Math.min(1, p));
    this._aplicarNoCaminho();
  }
}

/** Marcador 2D (Marker2D da Godot): ponto de nascimento, boca de arma, checkpoint. Invisível no jogo. */
export class Marcador2D extends No2D {
  static marca = "no3d";
  static descricao = "Marcador 2D (Marker2D): ponto de referência para spawn, boca de arma ou checkpoint. Só se vê no editor.";
  static props = {
    cor: P.cor("#fbbf24", { grupo: "Marcador", rotulo: "Cor no editor" }),
    raio: P.numero(0.4, { min: 0.1, max: 5, passo: 0.05, unidade: "m", grupo: "Marcador", rotulo: "Tamanho no editor" }),
  };
  static leves = [...No2D.leves, "cor", "raio"];

  caixa2d() {
    return [this.raio * 2, this.raio * 2];
  }
}

/** Som posicional 2D (AudioStreamPlayer2D da Godot): atenua com a distância e faz estéreo esquerda/direita pela câmara. */
export class Som2D extends No2D {
  static marca = "som";
  static descricao =
    "Som posicional 2D (AudioStreamPlayer2D): baixa o volume com a distância à câmara e faz estéreo esquerda/direita.";
  static props = {
    ficheiro: P.recurso(".mp3,.ogg,.wav,.m4a", { grupo: "Som", rotulo: "Ficheiro" }),
    volume: P.numero(1, { min: 0, max: 2, passo: 0.05, grupo: "Som", rotulo: "Volume" }),
    alcance: P.numero(18, { min: 1, max: 200, passo: 1, unidade: "m", grupo: "Som", rotulo: "Alcance" }),
    automatico: P.sim(false, { grupo: "Som", rotulo: "Tocar ao abrir" }),
    ciclo: P.sim(false, { grupo: "Som", rotulo: "Repetir" }),
  };
  static recursos(p) {
    return p.ficheiro ? [p.ficheiro] : [];
  }

  construir() {
    this._fonte = null;
    if (!this.editor && this.automatico && this.ficheiro) this.tocar();
  }

  desconstruir() {
    this.parar();
  }

  /** Calcula volume [0..volume] e panorama [-1..1] em relação à câmara 2D atual. */
  medirParaCamara() {
    const r = render2dDe(this);
    if (!r) return { ganho: this.volume, pan: 0 };
    const m = this.mundo2d;
    const dx = m.x - r.camara.x;
    const dy = m.y - r.camara.y;
    const dist = Math.hypot(dx, dy);
    const fator = Math.max(0, 1 - dist / Math.max(0.1, this.alcance));
    const [meiaL] = r.meiaVista();
    const pan = Math.max(-1, Math.min(1, dx / Math.max(1, meiaL)));
    return { ganho: this.volume * fator * fator, pan };
  }

  tocar() {
    if (this.editor || !this.ficheiro || !this.jogo?.som) return this;
    const buf = this.jogo.recursos?.tem(this.ficheiro) ? this.jogo.recursos.get(this.ficheiro) : null;
    if (!buf) return this;
    const { ganho, pan } = this.medirParaCamara();
    if (ganho <= 0.001 && !this.ciclo) return this;
    this.parar();
    this._fonte = this.jogo.som.tocar?.(buf, { volume: ganho, ciclo: this.ciclo, pan }) ?? null;
    return this;
  }

  parar() {
    this._fonte?.parar?.();
    this._fonte = null;
    return this;
  }

  caixa2d() {
    return [0.8, 0.8];
  }
}

/** Projétil 2D pronto (balas, flechas, bolas de fogo) com deteção contínua por raio para nunca atravessar paredes. */
export class Projetil2D extends No2D {
  static marca = "projetil";
  static sinais = ["acertou", "expirou"];
  static descricao =
    "Projétil 2D pronto (balas, flechas, magia): move-se na direção da rotação sem atravessar paredes finas, emite «acertou» e «expirou».";
  static props = {
    velocidade: P.numero(14, { min: 0, max: 200, passo: 0.5, unidade: "m/s", grupo: "Projétil", rotulo: "Velocidade" }),
    gravidade: P.numero(0, { min: -100, max: 100, passo: 0.5, unidade: "m/s²", grupo: "Projétil", rotulo: "Gravidade" }),
    vida: P.numero(3, { min: 0.05, max: 60, passo: 0.1, unidade: "s", grupo: "Projétil", rotulo: "Vida" }),
    dano: P.numero(10, { min: 0, max: 10000, passo: 1, grupo: "Projétil", rotulo: "Dano" }),
    apagarAoBater: P.sim(true, { grupo: "Projétil", rotulo: "Desaparecer ao bater" }),
    cor: P.cor("#fbbf24", { grupo: "Aspeto", rotulo: "Cor" }),
    tamanho: P.vetor([0.35, 0.18], { eixos: ["L", "A"], min: 0.02, passo: 0.02, unidade: "m", grupo: "Aspeto", rotulo: "Tamanho" }),
    semLuz: P.sim(true, { grupo: "Aspeto", rotulo: "Sem luz" }),
  };
  static leves = [...No2D.leves, "velocidade", "gravidade", "vida", "dano", "apagarAoBater", "cor", "tamanho", "semLuz"];

  constructor(nome, props) {
    super(nome, props);
    this._vx = 0;
    this._vy = 0;
    this._idade = 0;
    this._iniciado = false;
    /** Nó opcional a ignorar na colisão (ex.: quem disparou). */
    this.dono = null;
  }

  construir() {
    this._idade = 0;
    this._iniciado = false;
  }

  caixa2d() {
    return [Math.abs(this.tamanho[0]), Math.abs(this.tamanho[1])];
  }

  atualizar(dt) {
    if (this.editor) return;
    if (!this._iniciado) {
      const a = this.mundo2d.rot;
      this._vx = Math.cos(a) * this.velocidade;
      this._vy = Math.sin(a) * this.velocidade;
      this._iniciado = true;
    }
    this._idade += dt;
    if (this._idade >= this.vida) {
      this.emitir("expirou");
      this.libertar();
      return;
    }
    this._vy -= this.gravidade * dt;
    const dx = this._vx * dt;
    const dy = this._vy * dt;
    const dist = Math.hypot(dx, dy);
    const m = this.mundo2d;
    const f = this.jogo?.fisica;
    if (f && !f.d3 && dist > 1e-5) {
      const ignorar = this.dono?.corpo ?? null;
      const hit = f.raio([m.x, m.y], [dx, dy], dist, ignorar);
      if (hit) {
        const alvo = hit.corpo?.dados?.no ?? null;
        const ponto = [m.x + (dx / dist) * hit.distancia, m.y + (dy / dist) * hit.distancia];
        const normal = [hit.normal[0] ?? 0, hit.normal[1] ?? 1];
        this.porEm(ponto[0], ponto[1]);
        this.emitir("acertou", alvo, ponto, normal, this.dano);
        if (this.apagarAoBater) this.libertar();
        return;
      }
    }
    this.porEm(m.x + dx, m.y + dy);
    if (this.gravidade !== 0 && dist > 1e-5) {
      const basePai = this._pai2 ? this._pai2.mundo2d.rot : 0;
      this.rot = (Math.atan2(this._vy, this._vx) - basePai) / GRAUS;
    }
  }

  desenhar() {
    if (!this.visivelNoMundo) return;
    const r = render2dDe(this);
    if (!r) return;
    const m = this.mundo2d;
    r.retangulo(m.x, m.y, Math.abs(this.tamanho[0] * m.sx), Math.abs(this.tamanho[1] * m.sy), this.cor, {
      rot: m.rot,
      camada: m.camada,
      semLuz: this.semLuz,
    });
  }
}
