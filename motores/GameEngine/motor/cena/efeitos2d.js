// Nós de efeitos, desenho vetorial, sombras, texto e pós-processamento em 2D:
// Particulas2D, Linha2D, Rasto2D, Poligono2D, OclusorLuz2D, Texto2D e Ambiente2D.
import { cor as lerCor, GRAUS } from "../core/mat.js";
import { gerarNormaisDeImagem } from "../r2d/normais2d.js";
import { P } from "./no3d.js";
import { No2D, render2dDe } from "./no2d.js";
import { textura2dDe } from "./visuais2d.js";

/** Interpreta "0,0; 2,1; 4,0" ou JSON [[0,0],[2,1]] numa lista de pares [x, y]. */
export function lerPontos2D(texto) {
  if (Array.isArray(texto)) {
    return texto
      .filter((p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(+p[0]) && Number.isFinite(+p[1]))
      .map((p) => [+p[0], +p[1]]);
  }
  const s = String(texto ?? "").trim();
  if (!s) return [];
  if (s.startsWith("[")) {
    try {
      return lerPontos2D(JSON.parse(s));
    } catch {
      /* continua como texto */
    }
  }
  const saida = [];
  for (const parte of s.split(/[;\n]+/)) {
    const pedacos = parte.trim().split(/[\s,]+/).filter(Boolean);
    if (pedacos.length >= 2) {
      const x = Number(pedacos[0]);
      const y = Number(pedacos[1]);
      if (Number.isFinite(x) && Number.isFinite(y)) saida.push([x, y]);
    }
  }
  return saida;
}

function misturarCor(a, b, t, saida = [0, 0, 0]) {
  saida[0] = a[0] + (b[0] - a[0]) * t;
  saida[1] = a[1] + (b[1] - a[1]) * t;
  saida[2] = a[2] + (b[2] - a[2]) * t;
  return saida;
}

/** Efeitos prontos para Particulas2D (como no Particulas 3D). */
const PRONTOS_2D = {
  fogo: {
    porSegundo: 45,
    vida: 0.7,
    angulo: 90,
    abertura: 35,
    velocidadeMin: 1.5,
    velocidadeMax: 3.4,
    gravidade: [0, 1.5],
    tamanhoInicio: 0.42,
    tamanhoFim: 0.05,
    corInicio: "#ffe066",
    corFim: "#dc2626",
    alfaInicio: 0.95,
    alfaFim: 0,
    forma: "circulo",
    semLuz: true,
    umaVez: false,
  },
  faiscas: {
    porSegundo: 60,
    vida: 0.45,
    angulo: 90,
    abertura: 140,
    velocidadeMin: 4,
    velocidadeMax: 9,
    gravidade: [0, -18],
    tamanhoInicio: 0.14,
    tamanhoFim: 0.03,
    corInicio: "#fef08a",
    corFim: "#f97316",
    alfaInicio: 1,
    alfaFim: 0,
    forma: "quadrado",
    semLuz: true,
    umaVez: false,
  },
  explosao: {
    porSegundo: 0,
    maximo: 60,
    vida: 0.55,
    angulo: 0,
    abertura: 360,
    velocidadeMin: 2.5,
    velocidadeMax: 10,
    gravidade: [0, -8],
    tamanhoInicio: 0.5,
    tamanhoFim: 0.05,
    corInicio: "#fff7ed",
    corFim: "#ea580c",
    alfaInicio: 1,
    alfaFim: 0,
    forma: "circulo",
    semLuz: true,
    umaVez: true,
  },
  poeira: {
    porSegundo: 0,
    maximo: 24,
    vida: 0.4,
    angulo: 90,
    abertura: 140,
    velocidadeMin: 0.8,
    velocidadeMax: 2.6,
    gravidade: [0, -2],
    tamanhoInicio: 0.25,
    tamanhoFim: 0.02,
    corInicio: "#cbd5e1",
    corFim: "#64748b",
    alfaInicio: 0.7,
    alfaFim: 0,
    forma: "circulo",
    semLuz: false,
    umaVez: true,
  },
  chuva: {
    porSegundo: 80,
    maximo: 160,
    vida: 1.2,
    angulo: 255,
    abertura: 6,
    velocidadeMin: 12,
    velocidadeMax: 16,
    gravidade: [0, -6],
    raioEmissao: 6,
    tamanhoInicio: 0.14,
    tamanhoFim: 0.14,
    corInicio: "#93c5fd",
    corFim: "#60a5fa",
    alfaInicio: 0.75,
    alfaFim: 0.2,
    forma: "quadrado",
    semLuz: true,
    umaVez: false,
  },
  neve: {
    porSegundo: 25,
    maximo: 120,
    vida: 3.5,
    angulo: 265,
    abertura: 30,
    velocidadeMin: 0.8,
    velocidadeMax: 1.8,
    gravidade: [0, -0.3],
    raioEmissao: 7,
    tamanhoInicio: 0.16,
    tamanhoFim: 0.12,
    corInicio: "#ffffff",
    corFim: "#e0f2fe",
    alfaInicio: 0.9,
    alfaFim: 0,
    forma: "circulo",
    semLuz: true,
    umaVez: false,
  },
  magia: {
    porSegundo: 32,
    vida: 0.9,
    angulo: 90,
    abertura: 360,
    velocidadeMin: 0.6,
    velocidadeMax: 2.4,
    gravidade: [0, 1.2],
    tamanhoInicio: 0.28,
    tamanhoFim: 0.02,
    corInicio: "#c084fc",
    corFim: "#38bdf8",
    alfaInicio: 0.95,
    alfaFim: 0,
    forma: "circulo",
    semLuz: true,
    umaVez: false,
  },
};

/** Emissor de partículas 2D (CPUParticles2D da Godot): fogo, faíscas, explosão, poeira, chuva, neve, magia. */
export class Particulas2D extends No2D {
  static marca = "particulas";
  static vivoNoEditor = true;
  static prontos = PRONTOS_2D;
  static sinais = ["acabou"];
  static descricao =
    "Emissor de partículas 2D (CPUParticles2D): fogo, explosão, faíscas, poeira, chuva, neve, magia. Métodos: disparar(n), usar(nome), limpar().";
  static props = {
    ativa: P.sim(true, { grupo: "Emissor", rotulo: "Ativa" }),
    umaVez: P.sim(false, {
      grupo: "Emissor",
      rotulo: "Uma vez (rajada)",
      dica: "Emite uma rajada com disparar() e avisa no sinal «acabou».",
    }),
    porSegundo: P.numero(30, { min: 0, max: 1000, passo: 1, grupo: "Emissor", rotulo: "Por segundo" }),
    maximo: P.inteiro(120, { min: 1, max: 2000, grupo: "Emissor", rotulo: "Máximo" }),
    vida: P.numero(0.8, { min: 0.05, max: 20, passo: 0.05, unidade: "s", grupo: "Emissor", rotulo: "Vida" }),
    raioEmissao: P.numero(0.15, { min: 0, max: 30, passo: 0.05, unidade: "m", grupo: "Emissor", rotulo: "Raio de emissão" }),
    angulo: P.numero(90, { min: -360, max: 360, passo: 1, unidade: "°", grupo: "Movimento", rotulo: "Direção" }),
    abertura: P.numero(45, { min: 0, max: 360, passo: 1, unidade: "°", grupo: "Movimento", rotulo: "Abertura" }),
    velocidadeMin: P.numero(1.5, { min: 0, max: 100, passo: 0.1, unidade: "m/s", grupo: "Movimento", rotulo: "Velocidade mín." }),
    velocidadeMax: P.numero(3.5, { min: 0, max: 100, passo: 0.1, unidade: "m/s", grupo: "Movimento", rotulo: "Velocidade máx." }),
    gravidade: P.vetor([0, -5], { eixos: ["X", "Y"], passo: 0.5, unidade: "m/s²", grupo: "Movimento", rotulo: "Gravidade" }),
    espacoLocal: P.sim(false, { grupo: "Movimento", rotulo: "Seguir o nó" }),
    forma: P.opcao("circulo", ["circulo", "quadrado"], { grupo: "Aspeto", rotulo: "Forma" }),
    textura: P.recurso(".png,.jpg,.jpeg,.webp", { grupo: "Aspeto", rotulo: "Textura (opcional)" }),
    tamanhoInicio: P.numero(0.3, { min: 0.01, max: 20, passo: 0.02, unidade: "m", grupo: "Aspeto", rotulo: "Tamanho início" }),
    tamanhoFim: P.numero(0.05, { min: 0, max: 20, passo: 0.02, unidade: "m", grupo: "Aspeto", rotulo: "Tamanho fim" }),
    corInicio: P.cor("#ffcf56", { grupo: "Aspeto", rotulo: "Cor início" }),
    corFim: P.cor("#ef4444", { grupo: "Aspeto", rotulo: "Cor fim" }),
    alfaInicio: P.numero(1, { min: 0, max: 1, passo: 0.05, grupo: "Aspeto", rotulo: "Opacidade início" }),
    alfaFim: P.numero(0, { min: 0, max: 1, passo: 0.05, grupo: "Aspeto", rotulo: "Opacidade fim" }),
    semLuz: P.sim(true, { grupo: "Aspeto", rotulo: "Sem luz" }),
  };
  static leves = [
    ...No2D.leves,
    "ativa",
    "umaVez",
    "porSegundo",
    "maximo",
    "vida",
    "raioEmissao",
    "angulo",
    "abertura",
    "velocidadeMin",
    "velocidadeMax",
    "gravidade",
    "espacoLocal",
    "forma",
    "tamanhoInicio",
    "tamanhoFim",
    "corInicio",
    "corFim",
    "alfaInicio",
    "alfaFim",
    "semLuz",
  ];
  static recursos(p) {
    return p.textura ? [p.textura] : [];
  }

  constructor(nome, props) {
    super(nome, props);
    this._lista = [];
    this._acum = 0;
    this._disparouUmaVez = false;
  }

  construir() {
    this._tex = null;
    const r = render2dDe(this);
    if (r && this.textura && this.jogo?.recursos?.tem(this.textura)) {
      this._tex = textura2dDe(r, this.jogo.recursos.get(this.textura));
    }
    this._lista = [];
    this._acum = 0;
    this._disparouUmaVez = false;
    if (this.ativa && this.umaVez && !this.editor) this.disparar(Math.min(this.maximo, 24));
  }

  desconstruir() {
    this._lista = [];
    this._tex = null;
  }

  /** Aplica um efeito pronto (fogo, faiscas, explosao, poeira, chuva, neve, magia). */
  usar(nome) {
    const p = PRONTOS_2D[nome];
    if (!p) throw new Error(`efeito 2D desconhecido: «${nome}». Há: ${Object.keys(PRONTOS_2D).join(", ")}`);
    for (const [k, v] of Object.entries(p)) this[k] = Array.isArray(v) ? [...v] : v;
    return this;
  }

  /** Emite uma rajada imediata de N partículas. */
  disparar(quantidade = 20) {
    const m = this.mundo2d;
    const quantas = Math.min(quantidade, Math.max(0, this.maximo - this._lista.length));
    for (let i = 0; i < quantas; i++) this._nascer(m);
    this._disparouUmaVez = true;
    return this;
  }

  limpar() {
    this._lista.length = 0;
    return this;
  }

  get vivas() {
    return this._lista.length;
  }

  _nascer(m) {
    const baseAng = (this.angulo * GRAUS) + (this.espacoLocal ? 0 : m.rot);
    const meio = (this.abertura * GRAUS) / 2;
    const ang = baseAng + (Math.random() * 2 - 1) * meio;
    const vel = this.velocidadeMin + Math.random() * Math.max(0, this.velocidadeMax - this.velocidadeMin);
    const rr = Math.sqrt(Math.random()) * this.raioEmissao;
    const ra = Math.random() * Math.PI * 2;
    const ox = (this.espacoLocal ? 0 : m.x) + Math.cos(ra) * rr;
    const oy = (this.espacoLocal ? 0 : m.y) + Math.sin(ra) * rr;
    this._lista.push({
      x: ox,
      y: oy,
      vx: Math.cos(ang) * vel,
      vy: Math.sin(ang) * vel,
      idade: 0,
      vida: this.vida * (0.8 + Math.random() * 0.4),
    });
  }

  atualizar(dt) {
    const m = this.mundo2d;
    const [gx, gy] = this.gravidade;
    for (let i = this._lista.length - 1; i >= 0; i--) {
      const p = this._lista[i];
      p.idade += dt;
      if (p.idade >= p.vida) {
        this._lista.splice(i, 1);
        continue;
      }
      p.vx += gx * dt;
      p.vy += gy * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    if (this.ativa && !this.umaVez && this.porSegundo > 0) {
      this._acum += this.porSegundo * dt;
      const quantas = Math.floor(this._acum);
      this._acum -= quantas;
      for (let i = 0; i < quantas && this._lista.length < this.maximo; i++) this._nascer(m);
    } else if (this.ativa && this.umaVez && this.editor && this._lista.length === 0) {
      this.disparar(Math.min(this.maximo, 20));
    } else if (this.umaVez && this._disparouUmaVez && this._lista.length === 0 && !this.editor) {
      this._disparouUmaVez = false;
      this.emitir("acabou");
    }
  }

  desenhar() {
    if (!this.visivelNoMundo || !this._lista.length) return;
    const r = render2dDe(this);
    if (!r) return;
    const m = this.mundo2d;
    const c0 = lerCor(this.corInicio, [1, 1, 1]);
    const c1 = lerCor(this.corFim, [1, 1, 1]);
    const corTmp = [1, 1, 1];
    const tex = this._tex ?? (this.forma === "circulo" ? r.disco : r.branco);
    const cos = this.espacoLocal ? Math.cos(m.rot) : 1;
    const sin = this.espacoLocal ? Math.sin(m.rot) : 0;
    for (const p of this._lista) {
      const t = Math.min(1, p.idade / p.vida);
      const tam = this.tamanhoInicio + (this.tamanhoFim - this.tamanhoInicio) * t;
      const alfa = this.alfaInicio + (this.alfaFim - this.alfaInicio) * t;
      if (tam <= 0.001 || alfa <= 0.004) continue;
      misturarCor(c0, c1, t, corTmp);
      const px = this.espacoLocal ? m.x + cos * p.x - sin * p.y : p.x;
      const py = this.espacoLocal ? m.y + sin * p.x + cos * p.y : p.y;
      r.sprite(tex, px, py, tam, tam, {
        cor: corTmp,
        alfa,
        camada: m.camada,
        semLuz: this.semLuz,
      });
    }
  }
}

/** Linha 2D poligonal (Line2D da Godot): lasers, cordas, trajetórias, raios. */
export class Linha2D extends No2D {
  static marca = "rasto";
  static descricao = "Linha poligonal 2D (Line2D): lasers, cordas, trajetórias. Métodos: definirPontos(lista), juntarPonto(x, y), limpar().";
  static props = {
    pontos: P.texto("0,0; 2,1; 4,0", {
      grupo: "Linha",
      rotulo: "Pontos",
      dica: "Pares x,y separados por ponto e vírgula (ex.: 0,0; 2,1; 4,0).",
    }),
    largura: P.numero(0.15, { min: 0.01, max: 20, passo: 0.02, unidade: "m", grupo: "Linha", rotulo: "Largura" }),
    cor: P.cor("#38bdf8", { grupo: "Linha", rotulo: "Cor" }),
    alfa: P.numero(1, { min: 0, max: 1, passo: 0.05, grupo: "Linha", rotulo: "Opacidade" }),
    fechada: P.sim(false, { grupo: "Linha", rotulo: "Fechada" }),
    juntasSuaves: P.sim(true, { grupo: "Linha", rotulo: "Juntas redondas" }),
    semLuz: P.sim(true, { grupo: "Linha", rotulo: "Sem luz" }),
  };
  static leves = [...No2D.leves, "pontos", "largura", "cor", "alfa", "fechada", "juntasSuaves", "semLuz"];

  constructor(nome, props) {
    super(nome, props);
    this._pts = null;
  }

  definirPontos(lista) {
    this._pts = lista.map((p) => [+p[0], +p[1]]);
    this.pontos = this._pts.map((p) => `${p[0]},${p[1]}`).join("; ");
    return this;
  }

  juntarPonto(x, y) {
    const lista = this._lerLista();
    lista.push([+x, +y]);
    return this.definirPontos(lista);
  }

  limpar() {
    return this.definirPontos([]);
  }

  _lerLista() {
    if (this._pts && this._ptsStr === this.pontos) return this._pts;
    this._ptsStr = this.pontos;
    this._pts = lerPontos2D(this.pontos);
    return this._pts;
  }

  caixa2d() {
    const pts = this._lerLista();
    if (!pts.length) return [1, 1];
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
    return [Math.max(0.5, x1 - x0 + this.largura), Math.max(0.5, y1 - y0 + this.largura)];
  }

  desenhar() {
    if (!this.visivelNoMundo) return;
    const r = render2dDe(this);
    if (!r) return;
    const pts = this._lerLista();
    if (pts.length < 2) return;
    const m = this.mundo2d;
    const cos = Math.cos(m.rot);
    const sin = Math.sin(m.rot);
    const mundo = pts.map(([lx, ly]) => [
      m.x + cos * (lx * m.sx) - sin * (ly * m.sy),
      m.y + sin * (lx * m.sx) + cos * (ly * m.sy),
    ]);
    const total = this.fechada ? mundo.length : mundo.length - 1;
    const opcoes = { alfa: this.alfa, camada: m.camada, semLuz: this.semLuz };
    for (let i = 0; i < total; i++) {
      const a = mundo[i];
      const b = mundo[(i + 1) % mundo.length];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const comp = Math.hypot(dx, dy);
      if (comp < 1e-5) continue;
      r.retangulo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, comp, this.largura, this.cor, {
        ...opcoes,
        rot: Math.atan2(dy, dx),
      });
    }
    if (this.juntasSuaves) {
      for (const p of mundo) r.circulo(p[0], p[1], this.largura / 2, this.cor, opcoes);
    }
  }
}

/** Rasto 2D contínuo atrás de espadas, dashes, projéteis ou personagens em movimento. */
export class Rasto2D extends No2D {
  static marca = "rasto";
  static descricao = "Rasto luminoso 2D que segue o movimento do nó (cortes de espada, dashes, balas).";
  static props = {
    ligado: P.sim(true, { grupo: "Rasto", rotulo: "Ligado" }),
    duracao: P.numero(0.35, { min: 0.05, max: 5, passo: 0.05, unidade: "s", grupo: "Rasto", rotulo: "Duração" }),
    larguraInicio: P.numero(0.35, { min: 0.01, max: 10, passo: 0.02, unidade: "m", grupo: "Rasto", rotulo: "Largura início" }),
    larguraFim: P.numero(0.02, { min: 0, max: 10, passo: 0.02, unidade: "m", grupo: "Rasto", rotulo: "Largura fim" }),
    corInicio: P.cor("#38bdf8", { grupo: "Rasto", rotulo: "Cor início" }),
    corFim: P.cor("#818cf8", { grupo: "Rasto", rotulo: "Cor fim" }),
    alfaInicio: P.numero(0.85, { min: 0, max: 1, passo: 0.05, grupo: "Rasto", rotulo: "Opacidade início" }),
    alfaFim: P.numero(0, { min: 0, max: 1, passo: 0.05, grupo: "Rasto", rotulo: "Opacidade fim" }),
    distanciaMinima: P.numero(0.08, { min: 0.01, max: 2, passo: 0.02, unidade: "m", grupo: "Rasto", rotulo: "Passo mínimo" }),
    semLuz: P.sim(true, { grupo: "Rasto", rotulo: "Sem luz" }),
  };
  static leves = [
    ...No2D.leves,
    "ligado",
    "duracao",
    "larguraInicio",
    "larguraFim",
    "corInicio",
    "corFim",
    "alfaInicio",
    "alfaFim",
    "distanciaMinima",
    "semLuz",
  ];

  constructor(nome, props) {
    super(nome, props);
    this._trilho = [];
  }

  limpar() {
    this._trilho.length = 0;
    return this;
  }

  atualizar(dt) {
    if (this.editor) return;
    for (let i = this._trilho.length - 1; i >= 0; i--) {
      this._trilho[i].idade += dt;
      if (this._trilho[i].idade >= this.duracao) this._trilho.splice(i, 1);
    }
    if (!this.ligado) return;
    const m = this.mundo2d;
    const ult = this._trilho[0];
    if (!ult || Math.hypot(m.x - ult.x, m.y - ult.y) >= this.distanciaMinima) {
      this._trilho.unshift({ x: m.x, y: m.y, idade: 0 });
      if (this._trilho.length > 120) this._trilho.pop();
    }
  }

  desenhar() {
    if (!this.visivelNoMundo || this._trilho.length < 2) return;
    const r = render2dDe(this);
    if (!r) return;
    const c0 = lerCor(this.corInicio, [1, 1, 1]);
    const c1 = lerCor(this.corFim, [1, 1, 1]);
    const corTmp = [1, 1, 1];
    const camada = this.mundo2d.camada;
    for (let i = 0; i < this._trilho.length - 1; i++) {
      const a = this._trilho[i];
      const b = this._trilho[i + 1];
      const t = Math.min(1, ((a.idade + b.idade) / 2) / this.duracao);
      const larg = this.larguraInicio + (this.larguraFim - this.larguraInicio) * t;
      const alfa = this.alfaInicio + (this.alfaFim - this.alfaInicio) * t;
      if (larg <= 0.002 || alfa <= 0.004) continue;
      misturarCor(c0, c1, t, corTmp);
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const comp = Math.hypot(dx, dy);
      if (comp < 1e-5) continue;
      r.retangulo((a.x + b.x) / 2, (a.y + b.y) / 2, comp + larg * 0.35, larg, corTmp, {
        rot: Math.atan2(dy, dx),
        alfa,
        camada,
        semLuz: this.semLuz,
      });
    }
  }
}

/** Gera vértices prontos para Poligono2D (triângulo, losango, pentágono, hexágono, estrela). */
function pontosDaFormaPronta(forma, raio) {
  if (forma === "triangulo") {
    return [
      [0, raio],
      [-raio * 0.866, -raio * 0.5],
      [raio * 0.866, -raio * 0.5],
    ];
  }
  if (forma === "losango") {
    return [
      [0, raio],
      [-raio * 0.7, 0],
      [0, -raio],
      [raio * 0.7, 0],
    ];
  }
  if (forma === "estrela") {
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? raio : raio * 0.45;
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      pts.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    return pts;
  }
  const lados = forma === "pentagono" ? 5 : 6;
  const pts = [];
  for (let i = 0; i < lados; i++) {
    const a = Math.PI / 2 + (i * Math.PI * 2) / lados;
    pts.push([Math.cos(a) * raio, Math.sin(a) * raio]);
  }
  return pts;
}

/** Polígono 2D arbitrário (Polygon2D da Godot) com borda opcional e projeção de sombra poligonal real. */
export class Poligono2D extends No2D {
  static marca = "malha";
  static descricao =
    "Polígono 2D arbitrário (Polygon2D): formas prontas (triângulo, hexágono, estrela) ou vértices livres, com sombra poligonal.";
  static props = {
    formaPronta: P.opcao("livre", ["livre", "triangulo", "losango", "pentagono", "hexagono", "estrela"], {
      grupo: "Polígono",
      rotulo: "Forma",
    }),
    raio: P.numero(1, {
      min: 0.05,
      max: 50,
      passo: 0.1,
      unidade: "m",
      grupo: "Polígono",
      rotulo: "Raio",
      menos: { formaPronta: ["livre"] },
    }),
    pontos: P.texto("-1,-0.8; 1,-0.8; 0,1", {
      grupo: "Polígono",
      rotulo: "Vértices",
      dica: "Pares x,y separados por ponto e vírgula.",
      so: { formaPronta: ["livre"] },
    }),
    cor: P.cor("#34d399", { grupo: "Aspeto", rotulo: "Cor" }),
    borda: P.numero(0, { min: 0, max: 20, passo: 1, unidade: "px", grupo: "Aspeto", rotulo: "Borda" }),
    corBorda: P.cor("#ffffff", { grupo: "Aspeto", rotulo: "Cor da borda" }),
    alfa: P.numero(1, { min: 0, max: 1, passo: 0.05, grupo: "Aspeto", rotulo: "Opacidade" }),
    normaisAuto: P.opcao("nenhum", ["nenhum", "relevo", "arredondado"], {
      grupo: "Normais",
      rotulo: "Normais automáticas",
      dica: "Gera relevo 3D na silhueta do polígono para reagir a Luz2D e LuzDirecional2D.",
    }),
    forcaNormais: P.numero(1, {
      min: 0,
      max: 3,
      passo: 0.1,
      grupo: "Normais",
      rotulo: "Força dos normais",
      menos: { normaisAuto: ["nenhum"] },
    }),
    semLuz: P.sim(false, { grupo: "Aspeto", rotulo: "Sem luz" }),
    sombra: P.sim(false, { grupo: "Aspeto", rotulo: "Faz sombra" }),
  };

  _verticesLocais() {
    return this.formaPronta === "livre" ? lerPontos2D(this.pontos) : pontosDaFormaPronta(this.formaPronta, this.raio);
  }

  _construirTextura(render) {
    const pts = this._verticesLocais();
    if (pts.length < 3 || typeof document === "undefined") {
      this._tex = null;
      return;
    }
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
    const l = Math.max(0.05, x1 - x0);
    const a = Math.max(0.05, y1 - y0);
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const res = 256;
    const pad = Math.max(4, this.borda + 2);
    const wPx = Math.max(32, Math.round(l >= a ? res : (res * l) / a));
    const hPx = Math.max(32, Math.round(a >= l ? res : (res * a) / l));
    const c = document.createElement("canvas");
    c.width = wPx;
    c.height = hPx;
    const ctx = c.getContext("2d");
    const sx = (wPx - pad * 2) / l;
    const sy = (hPx - pad * 2) / a;
    ctx.beginPath();
    pts.forEach(([x, y], i) => {
      const px = pad + (x - x0) * sx;
      const py = hPx - pad - (y - y0) * sy;
      i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fillStyle = this.cor;
    ctx.fill();
    if (this.borda > 0) {
      ctx.lineWidth = this.borda;
      ctx.strokeStyle = this.corBorda;
      ctx.lineJoin = "round";
      ctx.stroke();
    }
    if (this._tex && render.gl) {
      render.gl.deleteTexture(this._tex.t);
      if (this._tex.n && this._tex.n !== render._normalPlana) render.gl.deleteTexture(this._tex.n);
    }
    const normais =
      this.normaisAuto && this.normaisAuto !== "nenhum"
        ? gerarNormaisDeImagem(c, { modo: this.normaisAuto, forca: this.forcaNormais })
        : null;
    this._tex = render.textura(c, { normais });
    this._caixa = { cx, cy, l: l * (wPx / (wPx - pad * 2)), a: a * (hPx / (hPx - pad * 2)) };
    this._pts = pts;
  }

  construir() {
    this._tex = null;
    this._caixa = { cx: 0, cy: 0, l: 1, a: 1 };
    const r = render2dDe(this);
    if (r) this._construirTextura(r);
  }

  desconstruir() {
    const r = render2dDe(this);
    if (this._tex && r?.gl) {
      r.gl.deleteTexture(this._tex.t);
      if (this._tex.n && this._tex.n !== r._normalPlana) r.gl.deleteTexture(this._tex.n);
    }
    this._tex = null;
  }

  caixa2d() {
    const pts = this._verticesLocais();
    if (pts.length < 3) return [1, 1];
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
    return [Math.max(0.3, x1 - x0), Math.max(0.3, y1 - y0)];
  }

  desenhar() {
    if (!this.visivelNoMundo) return;
    const r = render2dDe(this);
    if (!r) return;
    if (!this._tex) this._construirTextura(r);
    if (!this._tex) return;
    const m = this.mundo2d;
    const cos = Math.cos(m.rot);
    const sin = Math.sin(m.rot);
    const { cx, cy, l, a } = this._caixa;
    const wx = m.x + cos * (cx * m.sx) - sin * (cy * m.sy);
    const wy = m.y + sin * (cx * m.sx) + cos * (cy * m.sy);
    r.sprite(this._tex, wx, wy, Math.abs(l * m.sx), Math.abs(a * m.sy), {
      rot: m.rot,
      alfa: this.alfa,
      camada: m.camada,
      semLuz: this.semLuz,
    });
    if (this.sombra && this._pts?.length >= 3) {
      const mundoPts = this._pts.map(([x, y]) => [
        m.x + cos * (x * m.sx) - sin * (y * m.sy),
        m.y + sin * (x * m.sx) + cos * (y * m.sy),
      ]);
      r.oclusorPoligono(mundoPts);
    }
  }
}

/** Oclusor de luz 2D invisível (LightOccluder2D da Godot): projeta sombras 2D sem desenhar nada. */
export class OclusorLuz2D extends No2D {
  static marca = "luz";
  static descricao = "Oclusor de luz 2D invisível (LightOccluder2D): projeta sombras 2D de um retângulo ou polígono.";
  static props = {
    forma: P.opcao("retangulo", ["retangulo", "poligono"], { grupo: "Oclusor", rotulo: "Forma" }),
    camadaSombra: P.inteiro(1, {
      min: 1,
      max: 255,
      grupo: "Oclusor",
      rotulo: "Camada de sombra",
      dica: "Máscara de bits (1..255). Só bloqueia luzes cuja «Máscara de sombra» inclua esta camada.",
    }),
    tamanho: P.vetor([1, 1], {
      eixos: ["L", "A"],
      min: 0.05,
      passo: 0.1,
      unidade: "m",
      grupo: "Oclusor",
      rotulo: "Tamanho",
      so: { forma: ["retangulo"] },
    }),
    pontos: P.texto("-1,-0.5; 1,-0.5; 0,1", {
      grupo: "Oclusor",
      rotulo: "Vértices",
      so: { forma: ["poligono"] },
    }),
  };
  static leves = [...No2D.leves, "forma", "tamanho", "pontos"];

  verticesLocais() {
    return lerPontos2D(this.pontos);
  }

  caixa2d() {
    if (this.forma === "retangulo") return [Math.abs(this.tamanho[0]), Math.abs(this.tamanho[1])];
    const pts = this.verticesLocais();
    if (pts.length < 3) return [1, 1];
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
    return [Math.max(0.3, x1 - x0), Math.max(0.3, y1 - y0)];
  }

  desenhar() {
    if (!this.visivelNoMundo) return;
    const r = render2dDe(this);
    if (!r) return;
    const m = this.mundo2d;
    if (this.forma === "retangulo") {
      r.oclusor(m.x, m.y, Math.abs(this.tamanho[0] * m.sx), Math.abs(this.tamanho[1] * m.sy), m.rot, this.camadaSombra);
      return;
    }
    const pts = this.verticesLocais();
    if (pts.length < 3) return;
    const cos = Math.cos(m.rot);
    const sin = Math.sin(m.rot);
    r.oclusorPoligono(
      pts.map(([x, y]) => [
        m.x + cos * (x * m.sx) - sin * (y * m.sy),
        m.y + sin * (x * m.sx) + cos * (y * m.sy),
      ]),
      this.camadaSombra,
    );
  }
}

/** Texto 2D no mundo do jogo (números de dano, placas, balões de fala, nomes por cima de NPCs). */
export class Texto2D extends No2D {
  static marca = "texto";
  static descricao =
    "Texto 2D no mundo do jogo (placas, dano flutuante, nomes de NPCs). Com «vemDe», {} é trocado pelo valor do jogo.";
  static props = {
    texto: P.texto("Olá 2D", { grupo: "Texto", rotulo: "Texto" }),
    vemDe: P.texto("", {
      grupo: "Texto",
      rotulo: "Vem de",
      dica: "Opcional: nome em arvore.valores (ex.: pontos) para trocar {} no texto.",
    }),
    altura: P.numero(0.7, { min: 0.1, max: 20, passo: 0.05, unidade: "m", grupo: "Texto", rotulo: "Altura no mundo" }),
    cor: P.cor("#ffffff", { grupo: "Texto", rotulo: "Cor" }),
    corFundo: P.cor("#0f172a", { grupo: "Texto", rotulo: "Cor de fundo" }),
    opacidadeFundo: P.numero(0, { min: 0, max: 1, passo: 0.05, grupo: "Texto", rotulo: "Fundo" }),
    negrito: P.sim(true, { grupo: "Texto", rotulo: "Negrito" }),
    semLuz: P.sim(true, { grupo: "Texto", rotulo: "Sem luz" }),
  };
  static leves = [...No2D.leves, "texto", "vemDe", "altura", "cor", "corFundo", "opacidadeFundo", "negrito", "semLuz"];

  _textoAtual() {
    let t = String(this.texto ?? "");
    if (this.vemDe && this.arvore?.valores) {
      const v = this.arvore.valores[this.vemDe];
      if (v !== undefined) t = t.includes("{}") ? t.replace("{}", String(v)) : `${t}${v}`;
    }
    return t;
  }

  _garantirTextura(render, texto) {
    const chave = `${texto}|${this.cor}|${this.corFundo}|${this.opacidadeFundo}|${this.negrito}`;
    if (this._tex && this._chave === chave) return;
    if (typeof document === "undefined") return;
    const c = document.createElement("canvas");
    const ctx = c.getContext("2d");
    const fonte = `${this.negrito ? "700 " : ""}56px system-ui, -apple-system, sans-serif`;
    ctx.font = fonte;
    const padX = 24;
    const padY = 16;
    const med = ctx.measureText(texto || " ");
    c.width = Math.max(32, Math.ceil(med.width + padX * 2));
    c.height = 88;
    ctx.font = fonte;
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    if (this.opacidadeFundo > 0) {
      ctx.globalAlpha = this.opacidadeFundo;
      ctx.fillStyle = this.corFundo;
      ctx.beginPath();
      ctx.roundRect(2, 2, c.width - 4, c.height - 4, 14);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.lineWidth = 6;
    ctx.strokeStyle = "rgba(0,0,0,0.65)";
    ctx.lineJoin = "round";
    ctx.strokeText(texto, c.width / 2, c.height / 2);
    ctx.fillStyle = this.cor;
    ctx.fillText(texto, c.width / 2, c.height / 2);
    if (this._tex && render.gl) render.gl.deleteTexture(this._tex.t);
    this._tex = render.textura(c);
    this._aspeto = c.width / c.height;
    this._chave = chave;
  }

  construir() {
    this._tex = null;
    this._chave = "";
    this._aspeto = 2;
  }

  desconstruir() {
    const r = render2dDe(this);
    if (this._tex && r?.gl) r.gl.deleteTexture(this._tex.t);
    this._tex = null;
  }

  caixa2d() {
    return [this.altura * (this._aspeto || 2), this.altura];
  }

  desenhar() {
    if (!this.visivelNoMundo) return;
    const r = render2dDe(this);
    if (!r) return;
    const txt = this._textoAtual();
    if (!txt) return;
    this._garantirTextura(r, txt);
    if (!this._tex) return;
    const m = this.mundo2d;
    const a = Math.abs(this.altura * m.sy);
    const l = Math.abs(a * this._aspeto * (m.sx / (m.sy || 1)));
    r.sprite(this._tex, m.x, m.y, l, a, {
      rot: m.rot,
      camada: m.camada,
      semLuz: this.semLuz,
    });
  }
}

/** Constrói o shader GLSL de pós-processamento 2D para o nó Ambiente2D. */
function shaderDeAmbiente2D(no) {
  const f = (v) => Number(v ?? 0).toFixed(4);
  const efeito = no.efeito || "nenhum";
  const brilho = Number(no.brilho ?? 1);
  const contraste = Number(no.contraste ?? 1);
  const saturacao = Number(no.saturacao ?? 1);
  const vinheta = Math.max(0, Math.min(1, Number(no.vinheta ?? 0)));
  const pix = Math.max(0, Math.round(Number(no.pixelizacao ?? 0)));
  const neutro =
    efeito === "nenhum" &&
    Math.abs(brilho - 1) < 0.005 &&
    Math.abs(contraste - 1) < 0.005 &&
    Math.abs(saturacao - 1) < 0.005 &&
    pix <= 0;
  if (neutro) return null;

  const linhas = [
    "vec4 efeito(vec2 uv) {",
    "  vec2 p = uv;",
  ];
  if (efeito === "crt") {
    linhas.push(
      "  vec2 cc = p * 2.0 - 1.0;",
      "  p = cc * (1.0 + dot(cc, cc) * 0.06) * 0.5 + 0.5;",
      "  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0) return vec4(0.0, 0.0, 0.0, 1.0);",
    );
  }
  const fatorPix = pix > 0 ? pix : efeito === "retro" ? 3 : 0;
  if (fatorPix > 0) {
    linhas.push(
      `  vec2 grade = max(vec2(16.0), floor(uResolucao / ${f(fatorPix)}));`,
      "  p = (floor(p * grade) + 0.5) / grade;",
    );
  }
  if (efeito === "crt") {
    linhas.push(
      "  float off = 1.2 / max(uResolucao.x, 1.0);",
      "  vec3 col = vec3(texture(uCena, p + vec2(off, 0.0)).r, texture(uCena, p).g, texture(uCena, p - vec2(off, 0.0)).b);",
    );
  } else {
    linhas.push("  vec3 col = texture(uCena, p).rgb;");
  }
  if (efeito === "noite") {
    linhas.push("  col = mix(col, col * vec3(0.58, 0.74, 1.12), 0.75);");
  } else if (efeito === "sepia") {
    linhas.push(
      "  col = vec3(dot(col, vec3(0.393, 0.769, 0.189)), dot(col, vec3(0.349, 0.686, 0.168)), dot(col, vec3(0.272, 0.534, 0.131)));",
    );
  } else if (efeito === "retro") {
    linhas.push("  col = floor(col * 12.0 + 0.5) / 12.0;");
  }
  if (Math.abs(brilho - 1) >= 0.005) {
    linhas.push(`  col *= ${f(brilho)};`);
  }
  if (Math.abs(contraste - 1) >= 0.005) {
    linhas.push(`  col = (col - 0.5) * ${f(contraste)} + 0.5;`);
  }
  if (Math.abs(saturacao - 1) >= 0.005) {
    linhas.push(
      "  float lum = dot(col, vec3(0.299, 0.587, 0.114));",
      `  col = mix(vec3(lum), col, ${f(saturacao)});`,
    );
  }
  if (efeito === "crt") {
    linhas.push("  float scan = 0.88 + 0.12 * sin(p.y * uResolucao.y * 1.5); col *= scan;");
  }
  const vFinal = efeito === "vinheta" || efeito === "crt" || efeito === "noite" ? Math.max(0.25, vinheta) : 0;
  if (vFinal > 0.001) {
    linhas.push(
      "  float distV = length((uv - 0.5) * vec2(1.15, 1.0));",
      `  col *= smoothstep(0.95, 0.25, distV * ${f(0.85 + vFinal * 0.9)});`,
    );
  }
  linhas.push("  return vec4(clamp(col, 0.0, 1.0), 1.0);", "}");
  return linhas.join("\n");
}

/** Atmosfera e pós-processamento 2D (WorldEnvironment 2D): vinheta, CRT, retro, noite, sépia, cor e shader próprio. */
export class Ambiente2D extends No2D {
  static marca = "ambiente";
  static descricao =
    "Atmosfera e pós-processamento 2D: filtros de ecrã (vinheta, retro, CRT, noite, sépia, shader .glsl), brilho, contraste, saturação e pixelização.";
  static props = {
    ligado: P.sim(true, { grupo: "Ambiente", rotulo: "Ligado" }),
    aplicarCores: P.sim(false, {
      grupo: "Ambiente",
      rotulo: "Substituir fundo e luz",
      dica: "Quando ligado, sobrepõe a cor de fundo e a luz ambiente da Camara2D.",
    }),
    fundo: P.cor("#101828", { grupo: "Ambiente", rotulo: "Cor de fundo", so: { aplicarCores: [true] } }),
    ambiente: P.cor("#808599", { grupo: "Ambiente", rotulo: "Luz ambiente", so: { aplicarCores: [true] } }),
    efeito: P.opcao("nenhum", ["nenhum", "vinheta", "retro", "crt", "noite", "sepia", "shader"], {
      grupo: "Pós-processamento",
      rotulo: "Filtro de ecrã",
    }),
    shader: P.recurso(".glsl", {
      grupo: "Pós-processamento",
      rotulo: "Shader (.glsl)",
      dica: "Escreve vec4 efeito(vec2 uv) usando uCena, uTempo e uResolucao.",
      so: { efeito: ["shader"] },
    }),
    vinheta: P.numero(0.4, {
      min: 0,
      max: 1,
      passo: 0.05,
      grupo: "Pós-processamento",
      rotulo: "Vinheta",
      so: { efeito: ["vinheta", "crt", "noite"] },
    }),
    brilho: P.numero(1, { min: 0.2, max: 2.5, passo: 0.05, grupo: "Cor", rotulo: "Brilho" }),
    contraste: P.numero(1, { min: 0.2, max: 2.5, passo: 0.05, grupo: "Cor", rotulo: "Contraste" }),
    saturacao: P.numero(1, { min: 0, max: 2.5, passo: 0.05, grupo: "Cor", rotulo: "Saturação" }),
    pixelizacao: P.inteiro(0, {
      min: 0,
      max: 8,
      grupo: "Cor",
      rotulo: "Pixelização",
      dica: "0 desliga; 2 a 6 dá aspeto pixel-art ao ecrã inteiro.",
    }),
  };
  static leves = [
    ...No2D.leves,
    "ligado",
    "aplicarCores",
    "fundo",
    "ambiente",
    "efeito",
    "vinheta",
    "brilho",
    "contraste",
    "saturacao",
    "pixelizacao",
  ];
  static recursos(p) {
    return p.efeito === "shader" && p.shader ? [p.shader] : [];
  }

  construir() {
    this._chaveEfeito = "";
    this._codigoEfeito = null;
  }

  desconstruir() {
    const r = render2dDe(this);
    if (r && r.efeito === this._codigoEfeito) r.efeito = null;
    this._codigoEfeito = null;
    this._chaveEfeito = "";
  }

  caixa2d() {
    return [1.2, 1.2];
  }

  desenhar() {
    const r = render2dDe(this);
    if (!r) return;
    if (!this.ligado || !this.visivelNoMundo) {
      if (r.efeito === this._codigoEfeito) r.efeito = null;
      return;
    }
    if (this.aplicarCores) {
      r.fundo = this.fundo;
      r.ambiente = lerCor(this.ambiente);
    }
    if (this.efeito === "shader") {
      const rec = this.jogo?.recursos;
      const texto = this.shader && rec?.tem(this.shader) ? String(rec.get(this.shader)) : null;
      this._codigoEfeito = texto;
      r.efeito = texto;
      return;
    }
    const chave = `${this.efeito}|${this.vinheta}|${this.brilho}|${this.contraste}|${this.saturacao}|${this.pixelizacao}`;
    if (chave !== this._chaveEfeito) {
      this._chaveEfeito = chave;
      this._codigoEfeito = shaderDeAmbiente2D(this);
    }
    r.efeito = this._codigoEfeito;
  }
}
