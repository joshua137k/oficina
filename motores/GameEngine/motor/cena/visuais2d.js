// Nós visuais 2D: Sprite2D, Forma2D, Camara2D, Luz2D e Mapa2D.
import { cor as lerCor } from "../core/mat.js";
import { Mapa } from "../r2d/mapa.js";
import { P } from "./no3d.js";
import { No2D, render2dDe } from "./no2d.js";

/** Cache de texturas WebGL2 por (Desenho2D, imagem, normais, filtro, repetir) para partilhar lotes. */
export function textura2dDe(render, imagem, normais = null, filtro = "linear", repetir = false) {
  if (!imagem) return render.branco;
  const cache = (render._cacheTex2d ??= new Map());
  const chave = `${filtro}:${repetir ? 1 : 0}`;
  let porImg = cache.get(imagem);
  if (!porImg) cache.set(imagem, (porImg = new Map()));
  let sub = porImg.get(normais ?? null);
  if (!sub) porImg.set(normais ?? null, (sub = new Map()));
  let tex = sub.get(chave);
  if (!tex) {
    tex = render.textura(imagem, { normais, filtro, repetir });
    sub.set(chave, tex);
  }
  return tex;
}

const LA = ["L", "A"];

/** Interpreta "c:#rrggbb, =:#112233" num mapa de cores por carácter. */
function lerMapaDeCores(texto) {
  const mapa = {};
  for (const parte of String(texto ?? "").split(/[,;\n]+/)) {
    const m = /^\s*(.)\s*[:=]\s*(#[0-9a-f]{6})\s*$/i.exec(parte);
    if (m) mapa[m[1]] = m[2].toLowerCase();
  }
  return mapa;
}

/** Sprite 2D com textura, repetição (tiling), recorte de folha, mapa de normais e sombra opcional. */
export class Sprite2D extends No2D {
  static marca = "imagem";
  static descricao = "Imagem 2D no mundo (Sprite2D), com cor, recorte de folha, repetição, normais e sombra.";
  static props = {
    textura: P.recurso(".png,.jpg,.jpeg,.webp", { grupo: "Sprite", rotulo: "Textura" }),
    normais: P.recurso(".png,.jpg,.jpeg,.webp", {
      grupo: "Sprite",
      rotulo: "Normais",
      dica: "Mapa de normais opcional para reagir a Luz2D.",
    }),
    tamanho: P.vetor([1, 1], {
      eixos: LA,
      min: 0.01,
      passo: 0.1,
      unidade: "m",
      grupo: "Sprite",
      rotulo: "Tamanho",
    }),
    repetir: P.vetor([1, 1], {
      eixos: ["X", "Y"],
      min: 1,
      passo: 1,
      grupo: "Sprite",
      rotulo: "Repetir (mosaico)",
      dica: "[1, 1] desenha uma vez. Valores maiores repetem a textura pelo tamanho.",
    }),
    cor: P.cor("#ffffff", { grupo: "Sprite", rotulo: "Cor" }),
    alfa: P.numero(1, { min: 0, max: 1, passo: 0.05, grupo: "Sprite", rotulo: "Opacidade" }),
    espelhar: P.sim(false, { grupo: "Sprite", rotulo: "Espelhar X" }),
    pixelado: P.sim(false, { grupo: "Sprite", rotulo: "Pixel art (nearest)" }),
    ancora: P.vetor([0.5, 0.5], {
      eixos: ["X", "Y"],
      min: 0,
      max: 1,
      passo: 0.05,
      grupo: "Sprite",
      rotulo: "Âncora",
      dica: "[0.5, 0.5] é o centro; [0.5, 0] são os pés.",
    }),
    quadro: P.vetor([0, 0, 0, 0], {
      eixos: ["X", "Y", "L", "A"],
      passo: 1,
      grupo: "Sprite",
      rotulo: "Quadro (px)",
      dica: "Recorte [x, y, largura, altura] em píxeis. Tudo 0 usa a imagem inteira.",
    }),
    semLuz: P.sim(false, { grupo: "Sprite", rotulo: "Sem luz" }),
    sombra: P.sim(false, {
      grupo: "Sprite",
      rotulo: "Faz sombra",
      dica: "Bloqueia luzes 2D (oclusor).",
    }),
  };
  static leves = [
    ...No2D.leves,
    "tamanho",
    "cor",
    "alfa",
    "espelhar",
    "ancora",
    "quadro",
    "semLuz",
    "sombra",
  ];
  static recursos(p) {
    return [p.textura, p.normais].filter(Boolean);
  }

  construir() {
    this._tex = null;
    const r = render2dDe(this);
    if (!r) return;
    const rec = this.jogo?.recursos;
    const img = this.textura && rec?.tem(this.textura) ? rec.get(this.textura) : null;
    const norm = this.normais && rec?.tem(this.normais) ? rec.get(this.normais) : null;
    const rep = (this.repetir?.[0] ?? 1) > 1 || (this.repetir?.[1] ?? 1) > 1;
    this._tex = textura2dDe(r, img, norm, this.pixelado ? "nearest" : "linear", rep);
  }

  desconstruir() {
    this._tex = null;
  }

  caixa2d() {
    return [Math.abs(this.tamanho[0]), Math.abs(this.tamanho[1])];
  }

  desenhar() {
    if (!this.visivelNoMundo) return;
    const r = render2dDe(this);
    if (!r) return;
    if (!this._tex) this.construir();
    const m = this.mundo2d;
    const l = Math.abs(this.tamanho[0] * m.sx);
    const a = Math.abs(this.tamanho[1] * m.sy);
    const esp = m.sx < 0 ? !this.espelhar : this.espelhar;
    const q = this.quadro[2] > 0 && this.quadro[3] > 0 ? this.quadro : null;
    const rx = this.repetir?.[0] ?? 1;
    const ry = this.repetir?.[1] ?? 1;
    const uv = !q && (rx > 1 || ry > 1) ? [0, 0, rx, ry] : null;
    r.sprite(this._tex ?? r.branco, m.x, m.y, l, a, {
      quadro: q,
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

/** Forma geométrica simples em 2D (retângulo ou círculo), sem precisar de textura. */
export class Forma2D extends No2D {
  static marca = "malha";
  static descricao = "Retângulo ou círculo 2D colorido, sem precisar de imagem.";
  static props = {
    forma: P.opcao("retangulo", ["retangulo", "circulo"], { grupo: "Forma", rotulo: "Forma" }),
    tamanho: P.vetor([1, 1], {
      eixos: LA,
      min: 0.01,
      passo: 0.1,
      unidade: "m",
      grupo: "Forma",
      rotulo: "Tamanho",
    }),
    cor: P.cor("#4ea8de", { grupo: "Forma", rotulo: "Cor" }),
    alfa: P.numero(1, { min: 0, max: 1, passo: 0.05, grupo: "Forma", rotulo: "Opacidade" }),
    semLuz: P.sim(false, { grupo: "Forma", rotulo: "Sem luz" }),
    sombra: P.sim(false, { grupo: "Forma", rotulo: "Faz sombra" }),
  };
  static leves = [...No2D.leves, "forma", "tamanho", "cor", "alfa", "semLuz", "sombra"];

  caixa2d() {
    return [Math.abs(this.tamanho[0]), Math.abs(this.tamanho[1])];
  }

  desenhar() {
    if (!this.visivelNoMundo) return;
    const r = render2dDe(this);
    if (!r) return;
    const m = this.mundo2d;
    const l = Math.abs(this.tamanho[0] * m.sx);
    const a = Math.abs(this.tamanho[1] * m.sy);
    const opcoes = { rot: m.rot, alfa: this.alfa, camada: m.camada, semLuz: this.semLuz };
    if (this.forma === "circulo") r.circulo(m.x, m.y, Math.max(l, a) / 2, this.cor, opcoes);
    else r.retangulo(m.x, m.y, l, a, this.cor, opcoes);
    if (this.sombra) r.oclusor(m.x, m.y, l, a, m.rot);
  }
}

/** Câmara 2D (Godot Camera2D): zoom, desvio, limites do nível, seguir nó com suavização e tremor de ecrã. */
export class Camara2D extends No2D {
  static marca = "camara";
  static descricao =
    "Câmara 2D (Camera2D): altura visível, zoom, seguir nó, limites do nível, tremor (tremer()), fundo e luz ambiente.";
  static props = {
    ativa: P.sim(true, { grupo: "Câmara", rotulo: "Ativa" }),
    altura: P.numero(12, {
      min: 1,
      max: 200,
      passo: 0.5,
      unidade: "m",
      grupo: "Câmara",
      rotulo: "Altura visível",
    }),
    zoom: P.numero(1, {
      min: 0.1,
      max: 10,
      passo: 0.05,
      grupo: "Câmara",
      rotulo: "Zoom",
      dica: "Maior que 1 aproxima; menor que 1 afasta.",
    }),
    desvio: P.vetor([0, 0], {
      eixos: ["X", "Y"],
      passo: 0.1,
      unidade: "m",
      grupo: "Câmara",
      rotulo: "Desvio",
      dica: "Desloca o enquadramento em relação ao alvo (ex.: olhar um pouco à frente).",
    }),
    seguir: P.no({ grupo: "Câmara", rotulo: "Seguir nó" }),
    suavizar: P.numero(8, {
      min: 0,
      max: 40,
      passo: 0.5,
      grupo: "Câmara",
      rotulo: "Suavizar",
      dica: "0 segue sem atraso.",
    }),
    limitar: P.sim(false, {
      grupo: "Limites",
      rotulo: "Limitar ao nível",
      dica: "Impede a câmara de sair da área do mapa.",
    }),
    limitesX: P.vetor([-50, 50], {
      eixos: ["Min", "Max"],
      passo: 1,
      unidade: "m",
      grupo: "Limites",
      rotulo: "Limites X",
      so: { limitar: [true] },
    }),
    limitesY: P.vetor([-20, 20], {
      eixos: ["Min", "Max"],
      passo: 1,
      unidade: "m",
      grupo: "Limites",
      rotulo: "Limites Y",
      so: { limitar: [true] },
    }),
    fundo: P.cor("#101828", { grupo: "Ambiente", rotulo: "Cor de fundo" }),
    ambiente: P.cor("#808599", { grupo: "Ambiente", rotulo: "Luz ambiente" }),
  };
  static leves = [
    ...No2D.leves,
    "ativa",
    "altura",
    "zoom",
    "desvio",
    "seguir",
    "suavizar",
    "limitar",
    "limitesX",
    "limitesY",
    "fundo",
    "ambiente",
  ];

  construir() {
    this._x = null;
    this._y = null;
    this._tremorForca = 0;
    this._tremorResta = 0;
    this._tremorTotal = 0;
    if (this.ativa && this.arvore && !this.editor) this.arvore.camara = this;
  }

  desconstruir() {
    if (this.arvore?.camara === this) this.arvore.camara = null;
  }

  /** Abana a câmara (screen shake). forca em metros (ex.: 0.35), duracao em segundos (ex.: 0.25). */
  tremer(forca = 0.35, duracao = 0.25) {
    this._tremorForca = Math.max(this._tremorForca, Math.abs(forca));
    this._tremorResta = Math.max(this._tremorResta, duracao);
    this._tremorTotal = Math.max(this._tremorTotal, duracao);
    return this;
  }

  get alturaReal() {
    return this.altura / Math.max(0.05, this.zoom || 1);
  }

  caixa2d() {
    const h = this.alturaReal;
    return [h * (16 / 9), h];
  }

  desenhar(dt) {
    if (!this.ativa || this.editor) return;
    const r = render2dDe(this);
    if (!r) return;
    const m = this.mundo2d;
    const dx = this.desvio?.[0] ?? 0;
    const dy = this.desvio?.[1] ?? 0;
    let alvoX = m.x + dx;
    let alvoY = m.y + dy;
    if (this.seguir) {
      const no = this.obter(this.seguir) ?? this.arvore?.cena?.obter(this.seguir);
      if (no && no.mundo) {
        alvoX = no.mundo[0] + this.pos[0] + dx;
        alvoY = no.mundo[1] + this.pos[1] + dy;
      }
    }
    if (this._x === null || this.suavizar <= 0) {
      this._x = alvoX;
      this._y = alvoY;
    } else {
      const k = 1 - Math.exp(-this.suavizar * (dt || 1 / 60));
      this._x += (alvoX - this._x) * k;
      this._y += (alvoY - this._y) * k;
    }

    const hVis = this.alturaReal;
    r.camara.altura = hVis;
    let fx = this._x;
    let fy = this._y;
    if (this.limitar) {
      const [meiaL, meiaH] = r.meiaVista();
      const [minX, maxX] = this.limitesX;
      const [minY, maxY] = this.limitesY;
      if (maxX - minX > meiaL * 2) fx = Math.max(minX + meiaL, Math.min(maxX - meiaL, fx));
      else fx = (minX + maxX) / 2;
      if (maxY - minY > meiaH * 2) fy = Math.max(minY + meiaH, Math.min(maxY - meiaH, fy));
      else fy = (minY + maxY) / 2;
    }

    if (this._tremorResta > 0) {
      this._tremorResta = Math.max(0, this._tremorResta - (dt || 1 / 60));
      const fator = this._tremorTotal > 0 ? this._tremorResta / this._tremorTotal : 0;
      const amp = this._tremorForca * fator;
      fx += (Math.random() * 2 - 1) * amp;
      fy += (Math.random() * 2 - 1) * amp;
      if (this._tremorResta <= 0) this._tremorForca = this._tremorTotal = 0;
    }

    r.camara.x = fx;
    r.camara.y = fy;
    r.camara.rotacao = m.rot;
    r.fundo = this.fundo;
    r.ambiente = lerCor(this.ambiente);
  }
}

/** Luz pontual 2D com sombras projetadas pelos oclusores da cena. */
export class Luz2D extends No2D {
  static marca = "luz";
  static descricao = "Luz pontual 2D (PointLight2D) com raio, cor, altura virtual para normais e sombras dinâmicas.";
  static props = {
    cor: P.cor("#ffcf86", { grupo: "Luz", rotulo: "Cor" }),
    intensidade: P.numero(1.2, { min: 0, max: 10, passo: 0.1, grupo: "Luz", rotulo: "Intensidade" }),
    raio: P.numero(8, { min: 0.5, max: 100, passo: 0.5, unidade: "m", grupo: "Luz", rotulo: "Raio" }),
    altura: P.numero(2, {
      min: 0.1,
      max: 20,
      passo: 0.1,
      unidade: "m",
      grupo: "Luz",
      rotulo: "Altura",
      dica: "Altura virtual da luz sobre o plano 2D (afeta mapas de normais).",
    }),
    sombra: P.sim(true, { grupo: "Luz", rotulo: "Sombra" }),
  };
  static leves = [...No2D.leves, "cor", "intensidade", "raio", "altura", "sombra"];

  construir() {
    this._luz = null;
    const r = render2dDe(this);
    if (!r) return;
    const m = this.mundo2d;
    this._luz = r.luz({
      x: m.x,
      y: m.y,
      cor: this.cor,
      intensidade: this.intensidade,
      raio: this.raio,
      altura: this.altura,
      sombra: this.sombra,
    });
  }

  desconstruir() {
    const r = render2dDe(this);
    if (this._luz && r) r.removerLuz(this._luz);
    this._luz = null;
  }

  caixa2d() {
    return [1, 1];
  }

  desenhar() {
    const r = render2dDe(this);
    if (!r) return;
    if (!this._luz) this.construir();
    if (!this._luz) return;
    const m = this.mundo2d;
    this._luz.x = m.x;
    this._luz.y = m.y;
    this._luz.cor = this.cor;
    this._luz.intensidade = this.intensidade;
    this._luz.raio = this.raio;
    this._luz.altura = this.altura;
    this._luz.sombra = this.sombra;
    this._luz.visivel = this.visivelNoMundo;
  }
}

/** Mapa de mosaicos 2D (TileMapLayer) escrito em texto, com paleta de cores por carácter, colisão e sombras automáticas. */
export class Mapa2D extends No2D {
  static marca = "terreno";
  static descricao =
    "Mapa de mosaicos 2D (TileMap) escrito em texto, com cores por carácter, marcas (marcas('P')), colisão e sombras automáticas.";
  static props = {
    linhas: P.texto("############\n#..........#\n#....##....#\n############", {
      linhas: 6,
      grupo: "Mapa",
      rotulo: "Linhas",
      dica: "Cada linha é uma fila de mosaicos. Pontos e espaços são vazios.",
    }),
    tamanho: P.numero(1, { min: 0.1, max: 20, passo: 0.1, unidade: "m", grupo: "Mapa", rotulo: "Tamanho do bloco" }),
    solido: P.texto("#=", { grupo: "Mapa", rotulo: "Sólidos", dica: "Caracteres que têm colisão física." }),
    sombra: P.texto("#=", { grupo: "Mapa", rotulo: "Com sombra", dica: "Caracteres que bloqueiam luzes 2D." }),
    decoracao: P.texto("", {
      grupo: "Mapa",
      rotulo: "Só visíveis",
      dica: "Caracteres desenhados sem colisão nem sombra. As outras letras (como P, S, o) ficam só como marcas.",
    }),
    cor: P.cor("#5c6f8c", { grupo: "Mapa", rotulo: "Cor base" }),
    cores: P.texto("", {
      grupo: "Mapa",
      rotulo: "Cores por letra",
      dica: "Opcional: #:#475569, =:#ca8a04, ~:#0ea5e9",
    }),
    textura: P.recurso(".png,.jpg,.jpeg,.webp", { grupo: "Mapa", rotulo: "Textura" }),
    semLuz: P.sim(false, { grupo: "Mapa", rotulo: "Sem luz" }),
  };
  static recursos(p) {
    return p.textura ? [p.textura] : [];
  }

  construir() {
    this._corpos = [];
    this._mapa = null;
    const linhas = String(this.linhas ?? "")
      .replaceAll("\r\n", "\n")
      .split("\n")
      .filter((l) => l.length > 0);
    if (!linhas.length) return;
    const r = render2dDe(this);
    const rec = this.jogo?.recursos;
    const img = this.textura && rec?.tem(this.textura) ? rec.get(this.textura) : null;
    const tex = r && img ? textura2dDe(r, img) : null;
    const solidos = new Set([...String(this.solido ?? "")]);
    const sombras = new Set([...String(this.sombra ?? "")]);
    const visiveis = new Set([...solidos, ...sombras, ...String(this.decoracao ?? "")]);
    const paleta = lerMapaDeCores(this.cores);
    const mosaicos = {};
    for (const linha of linhas) {
      for (const ch of linha) {
        if (!visiveis.has(ch) || mosaicos[ch]) continue;
        mosaicos[ch] = {
          textura: tex,
          cor: paleta[ch] ?? this.cor,
          solido: solidos.has(ch),
          sombra: sombras.has(ch),
        };
      }
    }
    this._mapa = new Mapa({ linhas, mosaicos, tamanho: this.tamanho });
    if (!this.editor && this.jogo?.fisica && !this.jogo.fisica.d3) {
      const m = this.mundo2d;
      this._corpos = this._mapa._solidos.map((b) =>
        this.jogo.fisica.criar({
          tipo: "fixo",
          pos: [m.x + b.x, m.y + b.y],
          tamanho: [b.l, b.a],
          dados: { no: this, tipo: "mapa" },
        }),
      );
    }
  }

  desconstruir() {
    for (const c of this._corpos ?? []) c.remover();
    this._corpos = [];
    this._mapa = null;
  }

  /** Centros no mundo de todas as casas com esta letra (útil para spawn de inimigos/moedas). */
  marcas(letra) {
    if (!this._mapa) return [];
    const m = this.mundo2d;
    return this._mapa.marcas(letra).map(([x, y]) => [m.x + x, m.y + y]);
  }

  caixa2d() {
    if (!this._mapa) return [4, 4];
    return [this._mapa.largura, this._mapa.altura];
  }

  desenhar() {
    if (!this.visivelNoMundo || !this._mapa) return;
    const r = render2dDe(this);
    if (!r) return;
    const m = this.mundo2d;
    const t = this._mapa.tamanho;
    for (let f = 0; f < this._mapa.filas; f++) {
      for (let k = 0; k < this._mapa.colunas; k++) {
        const bloco = this._mapa.mosaicos[this._mapa._letra(k, f)];
        if (bloco) {
          r.sprite(bloco.textura ?? r.branco, m.x + (k + 0.5) * t, m.y + (f + 0.5) * t, t, t, {
            cor: bloco.cor,
            camada: m.camada,
            semLuz: this.semLuz,
          });
        }
      }
    }
    for (const s of this._mapa._sombras) r.oclusor(m.x + s.x, m.y + s.y, s.l, s.a);
  }
}
