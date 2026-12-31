// Nós visuais 2D: Sprite2D, Forma2D, Camara2D, Luz2D, LuzDirecional2D e Mapa2D.
import { cor as lerCor } from "../core/mat.js";
import { Mapa } from "../r2d/mapa.js";
import { lerMapaDeCores, lerMosaicos, mosaicosDaImagem } from "../r2d/mosaicos.js";
import {
  ajustarForcaNormais,
  gerarNormaisDeImagem,
  gerarNormaisForma2D,
} from "../r2d/normais2d.js";
import { P } from "./no3d.js";
import { No2D, ancoraNoMundo, render2dDe } from "./no2d.js";

/** Cache de texturas WebGL2 por (Desenho2D, imagem, normais, filtro, repetir, normaisAuto, forcaNormais). */
export function textura2dDe(
  render,
  imagem,
  normais = null,
  filtro = "linear",
  repetir = false,
  { normaisAuto = "nenhum", forcaNormais = 1 } = {},
) {
  if (!imagem) return render.branco;
  const cache = (render._cacheTex2d ??= new Map());
  const f = Math.round(Math.max(0, Number(forcaNormais ?? 1)) * 100) / 100;
  const modo = normais ? "ficheiro" : normaisAuto || "nenhum";
  const chave = `${filtro}:${repetir ? 1 : 0}:${modo}:${f}`;
  let porImg = cache.get(imagem);
  if (!porImg) cache.set(imagem, (porImg = new Map()));
  let sub = porImg.get(normais ?? null);
  if (!sub) porImg.set(normais ?? null, (sub = new Map()));
  let tex = sub.get(chave);
  if (!tex) {
    let imgNormais = null;
    if (normais) {
      imgNormais = ajustarForcaNormais(normais, f);
    } else if (modo !== "nenhum") {
      imgNormais = gerarNormaisDeImagem(imagem, { modo, forca: f });
    }
    if (!repetir && !imgNormais && render.noAtlas) {
      tex = render.noAtlas(imagem, filtro);
    }
    if (!tex) tex = render.textura(imagem, { normais: imgNormais, filtro, repetir });
    sub.set(chave, tex);
  }
  return tex;
}

/** Cache de texturas de forma geométrica com normais automáticas (sem imagem). */
export function texturaForma2dDe(render, forma = "retangulo", forcaNormais = 1) {
  const cache = (render._cacheForma2d ??= new Map());
  const f = Math.round(Math.max(0, Number(forcaNormais ?? 1)) * 100) / 100;
  const chave = `${forma}:${f}`;
  let tex = cache.get(chave);
  if (!tex) {
    const base = forma === "circulo" ? render.disco : render.branco;
    const normImg = gerarNormaisForma2D(forma, f);
    if (!normImg) return base;
    const normTex = render.textura(normImg, { filtro: "linear" });
    // partilha o albedo base e guarda só a textura de normais (apagamos a duplicada do albedo criada em render.textura)
    tex = { t: base.t, n: normTex.t, largura: base.largura, altura: base.altura };
    cache.set(chave, tex);
  }
  return tex;
}

const LA = ["L", "A"];

/** Sprite 2D com textura, repetição (tiling), recorte de folha, mapa de normais e sombra opcional. */
export class Sprite2D extends No2D {
  static marca = "imagem";
  static descricao = "Imagem 2D no mundo (Sprite2D), com cor, recorte de folha, repetição, normais e sombra.";
  static props = {
    textura: P.recurso(".png,.jpg,.jpeg,.webp", { grupo: "Sprite", rotulo: "Textura" }),
    normais: P.recurso(".png,.jpg,.jpeg,.webp", {
      grupo: "Normais",
      rotulo: "Mapa de normais",
      dica: "Imagem de normais opcional (RGB tangent-space) para reagir a Luz2D e LuzDirecional2D.",
    }),
    normaisAuto: P.opcao("nenhum", ["nenhum", "relevo", "arredondado"], {
      grupo: "Normais",
      rotulo: "Normais automáticas",
      dica: "Gera normais a partir do próprio sprite sem precisar de segundo ficheiro.",
    }),
    forcaNormais: P.numero(1, {
      min: 0,
      max: 3,
      passo: 0.1,
      grupo: "Normais",
      rotulo: "Força dos normais",
      dica: "Intensidade do relevo sob luz 2D (0 = plano, 1 = normal, >1 = forte).",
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
    camadaLuz: P.inteiro(1, {
      min: 1,
      max: 255,
      grupo: "Sprite",
      rotulo: "Camada de luz",
      dica: "Máscara de bits (1..255) para filtrar que luzes 2D iluminam este sprite.",
    }),
    camadaSombra: P.inteiro(1, {
      min: 1,
      max: 255,
      grupo: "Sprite",
      rotulo: "Camada de sombra",
      dica: "Máscara de bits (1..255) para filtrar que luzes 2D são bloqueadas por este sprite.",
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
    "camadaLuz",
    "camadaSombra",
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
    this._tex = textura2dDe(r, img, norm, this.pixelado ? "nearest" : "linear", rep, {
      normaisAuto: this.normaisAuto,
      forcaNormais: this.forcaNormais,
    });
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
      ancora: ancoraNoMundo(m, this.ancora),
      camada: m.camada,
      semLuz: this.semLuz,
      camadaLuz: this.camadaLuz,
    });
    if (this.sombra) r.oclusor(m.x, m.y, l, a, m.rot, this.camadaSombra);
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
    normaisAuto: P.opcao("nenhum", ["nenhum", "arredondado"], {
      grupo: "Normais",
      rotulo: "Volume (normais)",
      dica: "«arredondado» dá relevo 3D à forma sob Luz2D e LuzDirecional2D.",
    }),
    forcaNormais: P.numero(1, {
      min: 0,
      max: 3,
      passo: 0.1,
      grupo: "Normais",
      rotulo: "Força dos normais",
      so: { normaisAuto: ["arredondado"] },
    }),
    semLuz: P.sim(false, { grupo: "Forma", rotulo: "Sem luz" }),
    sombra: P.sim(false, { grupo: "Forma", rotulo: "Faz sombra" }),
  };
  static leves = [
    ...No2D.leves,
    "forma",
    "tamanho",
    "cor",
    "alfa",
    "normaisAuto",
    "forcaNormais",
    "semLuz",
    "sombra",
  ];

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
    if (this.normaisAuto === "arredondado" && !this.semLuz) {
      const tex = texturaForma2dDe(r, this.forma, this.forcaNormais);
      const diam = this.forma === "circulo" ? Math.max(l, a) : null;
      r.sprite(tex, m.x, m.y, diam ?? l, diam ?? a, { ...opcoes, cor: this.cor });
    } else if (this.forma === "circulo") {
      r.circulo(m.x, m.y, Math.max(l, a) / 2, this.cor, opcoes);
    } else {
      r.retangulo(m.x, m.y, l, a, this.cor, opcoes);
    }
    if (this.sombra) r.oclusor(m.x, m.y, l, a, m.rot);
  }
}

/** Câmara 2D (Godot Camera2D): zoom, desvio, limites do nível, seguir nó com suavização e tremor de ecrã. */
export class Camara2D extends No2D {
  static marca = "camara";
  static sinais = ["ativada"];
  static descricao =
    "Câmara 2D (Camera2D): altura visível, zoom, zona morta, seguir nó, limites do nível, ativar(), tremor (tremer()), fundo e luz ambiente.";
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
    zonaMorta: P.vetor([0, 0], {
      eixos: ["X", "Y"],
      min: 0,
      max: 20,
      passo: 0.1,
      unidade: "m",
      grupo: "Câmara",
      rotulo: "Zona morta",
      dica: "Margem (drag margin) onde o alvo mexe sem puxar a câmara. [0, 0] segue sempre.",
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
    "zonaMorta",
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

  /** Torna esta a câmara ativa da cena (como make_current() na Godot), desligando as outras Camara2D. */
  ativar() {
    const raiz = this.arvore?.raiz;
    if (raiz) {
      const desligar = (n) => {
        if (n !== this && n instanceof Camara2D) n.ativa = false;
        for (const f of n.filhos ?? []) desligar(f);
      };
      desligar(raiz);
    }
    this.ativa = true;
    this._x = null;
    this._y = null;
    if (this.arvore && !this.editor) this.arvore.camara = this;
    if (!this.editor) this.emitir("ativada");
    return this;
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
    if (this._x === null) {
      this._x = alvoX;
      this._y = alvoY;
    } else {
      const zmX = Math.max(0, this.zonaMorta?.[0] ?? 0);
      const zmY = Math.max(0, this.zonaMorta?.[1] ?? 0);
      let destX = this._x;
      let destY = this._y;
      if (alvoX > this._x + zmX) destX = alvoX - zmX;
      else if (alvoX < this._x - zmX) destX = alvoX + zmX;
      if (alvoY > this._y + zmY) destY = alvoY - zmY;
      else if (alvoY < this._y - zmY) destY = alvoY + zmY;
      if (this.suavizar <= 0) {
        this._x = destX;
        this._y = destY;
      } else {
        const k = 1 - Math.exp(-this.suavizar * (dt || 1 / 60));
        this._x += (destX - this._x) * k;
        this._y += (destY - this._y) * k;
      }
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

/** Luz pontual ou foco/lanterna 2D com sombras projetadas pelos oclusores da cena. */
export class Luz2D extends No2D {
  static marca = "luz";
  static descricao =
    "Luz pontual ou foco 2D (PointLight2D): raio, cor, altura para normais, cone de lanterna (abertura < 360°) e sombras dinâmicas.";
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
    abertura: P.numero(360, {
      min: 5,
      max: 360,
      passo: 5,
      unidade: "°",
      grupo: "Cone",
      rotulo: "Abertura",
      dica: "360° ilumina em toda a volta. Menor que 360° cria um foco/lanterna apontado pela rotação.",
    }),
    suavidade: P.numero(0.25, {
      min: 0,
      max: 1,
      passo: 0.05,
      grupo: "Cone",
      rotulo: "Borda suave",
      dica: "Suavização lateral do cone quando abertura < 360°.",
    }),
    sombra: P.sim(true, { grupo: "Luz", rotulo: "Sombra" }),
    mascaraLuz: P.inteiro(255, {
      min: 1,
      max: 255,
      grupo: "Luz",
      rotulo: "Máscara de luz",
      dica: "Bits das camadas de sprites que esta luz ilumina (255 = todas).",
    }),
    mascaraSombra: P.inteiro(255, {
      min: 1,
      max: 255,
      grupo: "Luz",
      rotulo: "Máscara de sombra",
      dica: "Bits das camadas de oclusores que bloqueiam esta luz (255 = todas).",
    }),
  };
  static leves = [
    ...No2D.leves,
    "cor",
    "intensidade",
    "raio",
    "altura",
    "abertura",
    "suavidade",
    "sombra",
    "mascaraLuz",
    "mascaraSombra",
  ];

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
      direcao: m.rot,
      abertura: this.abertura,
      suavidade: this.suavidade,
      sombra: this.sombra,
      mascaraLuz: this.mascaraLuz,
      mascaraSombra: this.mascaraSombra,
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
    this._luz.direcao = m.rot;
    this._luz.abertura = this.abertura;
    this._luz.suavidade = this.suavidade;
    this._luz.sombra = this.sombra;
    this._luz.mascaraLuz = this.mascaraLuz;
    this._luz.mascaraSombra = this.mascaraSombra;
    this._luz.visivel = this.visivelNoMundo;
  }
}

/** Luz direcional global 2D (DirectionalLight2D da Godot): sol ou lua que ilumina todo o nível e reage aos normais dos sprites. */
export class LuzDirecional2D extends No2D {
  static marca = "sol";
  static descricao =
    "Luz direcional 2D (DirectionalLight2D): sol ou lua que ilumina toda a cena e revela o relevo dos mapas de normais.";
  static props = {
    ligada: P.sim(true, { grupo: "Luz", rotulo: "Ligada" }),
    cor: P.cor("#fff2d6", { grupo: "Luz", rotulo: "Cor" }),
    intensidade: P.numero(0.65, { min: 0, max: 5, passo: 0.05, grupo: "Luz", rotulo: "Intensidade" }),
    angulo: P.numero(45, {
      min: -360,
      max: 360,
      passo: 5,
      unidade: "°",
      grupo: "Luz",
      rotulo: "Direção (de onde vem)",
      dica: "0° = direita, 90° = cima, 180° = esquerda, -90° = baixo.",
    }),
    elevacao: P.numero(1.2, {
      min: 0.1,
      max: 5,
      passo: 0.1,
      grupo: "Luz",
      rotulo: "Elevação Z",
      dica: "Menor elevação acentua o relevo lateral dos mapas de normais.",
    }),
    mascaraLuz: P.inteiro(255, {
      min: 1,
      max: 255,
      grupo: "Luz",
      rotulo: "Máscara de luz",
      dica: "Bits das camadas de sprites que esta luz ilumina (255 = todas).",
    }),
  };
  static leves = [...No2D.leves, "ligada", "cor", "intensidade", "angulo", "elevacao", "mascaraLuz"];

  construir() {
    this._luzDir = null;
    const r = render2dDe(this);
    if (!r) return;
    this._luzDir = r.luzDirecional({
      angulo: this.angulo + this.rot,
      elevacao: this.elevacao,
      cor: this.cor,
      intensidade: this.intensidade,
      mascaraLuz: this.mascaraLuz,
    });
  }

  desconstruir() {
    const r = render2dDe(this);
    if (this._luzDir && r) r.removerLuzDirecional(this._luzDir);
    this._luzDir = null;
  }

  caixa2d() {
    return [1.4, 1.4];
  }

  desenhar() {
    const r = render2dDe(this);
    if (!r) return;
    if (!this._luzDir) this.construir();
    if (!this._luzDir) return;
    this._luzDir.angulo = this.angulo + (this.mundo2d.rot * 180) / Math.PI;
    this._luzDir.elevacao = this.elevacao;
    this._luzDir.cor = this.cor;
    this._luzDir.mascaraLuz = this.mascaraLuz;
    this._luzDir.intensidade = this.intensidade;
    this._luzDir.visivel = this.visivelNoMundo && this.ligada;
  }
}

/** Mapa de mosaicos 2D (TileMapLayer) escrito em texto, com tileset ou cores por letra, colisão e sombras automáticas. */
export class Mapa2D extends No2D {
  static marca = "terreno";
  static descricao =
    "Mapa de mosaicos 2D (TileMap): escreve-se em texto ou pinta-se no editor. Tileset com bordas automáticas (autotile) ou cores por letra, marcas (marcas('P')), colisão e sombras.";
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
    textura: P.recurso(".png,.jpg,.jpeg,.webp", {
      grupo: "Mapa",
      rotulo: "Textura",
      dica: "Uma imagem igual em todos os blocos, tingida pela cor. Para blocos diferentes usa o tileset.",
    }),
    pixelado: P.sim(false, { grupo: "Mapa", rotulo: "Pixel art (nearest)" }),
    tileset: P.recurso(".png,.jpg,.jpeg,.webp", {
      grupo: "Tileset",
      rotulo: "Imagem",
      dica: "Uma imagem com todos os mosaicos em grelha, do mesmo tamanho e sem espaços entre eles.",
    }),
    grelha: P.vetor([4, 4], {
      eixos: ["C", "L"],
      min: 1,
      max: 256,
      passo: 1,
      grupo: "Tileset",
      rotulo: "Colunas e linhas",
      dica: "Quantos mosaicos a imagem tem de lado e de alto.",
      menos: { tileset: [""] },
    }),
    mosaicos: P.texto("", {
      linhas: 4,
      formato: "mosaicos",
      grupo: "Tileset",
      rotulo: "Mosaico de cada letra",
      menos: { tileset: [""] },
      dica:
        "Uma letra por linha, com a coluna e a linha do mosaico na imagem, a contar de 0 do canto de cima à esquerda: «=: 4,0». " +
        "Com «auto» («#: auto 0,0») é um bloco de 4 × 4 peças que começa aí, e a borda escolhe-se pelos quatro vizinhos. " +
        "Colunas do bloco: borda esquerda, meio, borda direita, e a peça sem vizinho dos lados. " +
        "Linhas do bloco: borda de cima, meio, borda de baixo, e a peça sem vizinho em cima nem em baixo. " +
        "Assim, 0,0 é o canto de cima à esquerda, 1,1 é o miolo e 3,3 é um bloco sozinho. " +
        "Letras com o mesmo bloco ligam-se. Fora do mapa conta como vazio. " +
        "Uma letra com mosaico vê-se sempre; a cor só a tinge se estiver em «Cores por letra».",
    }),
    normais: P.recurso(".png,.jpg,.jpeg,.webp", {
      grupo: "Normais",
      rotulo: "Mapa de normais",
      dica:
        "Mapa de normais opcional dos blocos para reagir a Luz2D e LuzDirecional2D. " +
        "Com um tileset, é o mapa dele: a mesma grelha, com as peças nos mesmos sítios.",
    }),
    normaisAuto: P.opcao("nenhum", ["nenhum", "relevo", "arredondado"], {
      grupo: "Normais",
      rotulo: "Normais automáticas",
      dica: "Gera relevo ou chanfro automático nos blocos do mapa.",
    }),
    forcaNormais: P.numero(1, {
      min: 0,
      max: 3,
      passo: 0.1,
      grupo: "Normais",
      rotulo: "Força dos normais",
    }),
    semLuz: P.sim(false, { grupo: "Mapa", rotulo: "Sem luz" }),
  };
  static recursos(p) {
    return [p.textura, p.tileset, p.normais].filter(Boolean);
  }

  construir() {
    this._corpos = [];
    this._mapa = null;
    const linhas = String(this.linhas ?? "")
      .replaceAll("\r\n", "\n")
      .split("\n")
      .filter((l) => l.length > 0);
    if (!linhas.length) return;
    this._mapa = new Mapa({ linhas, mosaicos: this._mosaicos(), tamanho: this.tamanho });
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

  /** A imagem de uma propriedade, se já estiver lida. @param {string} nome */
  _imagem(nome) {
    const recursos = this.jogo?.recursos;
    return this[nome] && recursos?.tem(this[nome]) ? recursos.get(this[nome]) : null;
  }

  _texturaDe(render, imagem, normais) {
    const { normaisAuto, forcaNormais } = this;
    const filtro = this.pixelado ? "nearest" : "linear";
    return textura2dDe(render, imagem, normais, filtro, false, { normaisAuto, forcaNormais });
  }

  /** A textura igual em todos os blocos sem mosaico próprio, ou null (só cor). */
  _texturaDosBlocos(render) {
    const imagem = this._imagem("textura");
    const normais = this._imagem("tileset") ? null : this._imagem("normais"); // com tileset, são dele
    if (imagem) return this._texturaDe(render, imagem, normais);
    if (normais) {
      const comNormais = this._texturaDe(render, normais, normais);
      return { t: render.branco.t, n: comNormais.n, largura: 1, altura: 1 };
    }
    if (this.normaisAuto === "nenhum") return null;
    return texturaForma2dDe(render, "retangulo", this.forcaNormais);
  }

  /** Os mosaicos do tileset, por letra. */
  _mosaicosDaImagem(render) {
    const imagem = this._imagem("tileset");
    if (!render || !imagem) return {};
    return mosaicosDaImagem(this, this._texturaDe(render, imagem, this._imagem("normais")));
  }

  /** O que é cada letra visível: { textura, quadro, cor, solido, sombra }. As outras são só marcas. */
  _mosaicos() {
    const render = render2dDe(this);
    const daImagem = this._mosaicosDaImagem(render);
    const textura = render ? this._texturaDosBlocos(render) : null;
    const solidos = new Set(String(this.solido ?? ""));
    const sombras = new Set(String(this.sombra ?? ""));
    const comMosaico = this.tileset ? Object.keys(lerMosaicos(this.mosaicos).mosaicos) : [];
    const cores = lerMapaDeCores(this.cores);
    const mosaicos = {};
    for (const letra of [...solidos, ...sombras, ...String(this.decoracao ?? ""), ...comMosaico]) {
      mosaicos[letra] ??= {
        textura,
        cor: cores[letra] ?? (daImagem[letra] ? "#ffffff" : this.cor),
        solido: solidos.has(letra),
        sombra: sombras.has(letra),
        ...daImagem[letra],
      };
    }
    return mosaicos;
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

  /** Editor: o retângulo que o mapa ocupa no mundo. O nó está no canto de baixo à esquerda, e não no centro. */
  caixaNoMundo2d() {
    const { x, y } = this.mundo2d;
    const [l, a] = this.caixa2d();
    return { x: x + l / 2, y: y + a / 2, l, a };
  }

  /** Editor: há um mosaico visível neste ponto do mundo? Nos buracos do mapa, o rato escolhe o que está por trás. */
  temMosaicoEm(x, y) {
    if (!this._mapa) return true;
    const m = this.mundo2d;
    const t = this._mapa.tamanho;
    const letra = this._mapa._letra(Math.floor((x - m.x) / t), Math.floor((y - m.y) / t));
    return !!this._mapa.mosaicos[letra];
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
            quadro: this._mapa.quadroDe(bloco, k, f),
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


/** Painel 2D cortado em nove partes (NinePatchRect): estica sem deformar cantos nem bordas. */
export class Painel9Partes2D extends No2D {
  static marca = "painel";
  static descricao =
    "Imagem 2D cortada em 9 partes (NinePatchRect): os cantos mantêm-se nítidos em qualquer tamanho. Ideal para placas, balões, plataformas e molduras no mundo 2D.";
  static props = {
    textura: P.recurso(".png,.jpg,.jpeg,.webp", { grupo: "Painel", rotulo: "Textura" }),
    tamanho: P.vetor([3, 2], {
      eixos: LA,
      min: 0.05,
      passo: 0.1,
      unidade: "m",
      grupo: "Painel",
      rotulo: "Tamanho",
    }),
    margens: P.vetor([16, 16, 16, 16], {
      eixos: ["E", "C", "D", "B"],
      min: 0,
      passo: 1,
      unidade: "px",
      grupo: "Painel",
      rotulo: "Margens (E, C, D, B)",
      dica: "Largura em píxeis dos cantos esquerdo, cima, direito e baixo na imagem original.",
    }),
    escalaBorda: P.numero(0.02, {
      min: 0.001,
      max: 1,
      passo: 0.005,
      unidade: "m/px",
      grupo: "Painel",
      rotulo: "Tamanho da borda",
      dica: "Quantos metros no mundo vale cada píxel de margem.",
    }),
    cor: P.cor("#ffffff", { grupo: "Painel", rotulo: "Cor" }),
    alfa: P.numero(1, { min: 0, max: 1, passo: 0.05, grupo: "Painel", rotulo: "Opacidade" }),
    pixelado: P.sim(false, { grupo: "Painel", rotulo: "Pixel art (nearest)" }),
    semLuz: P.sim(false, { grupo: "Painel", rotulo: "Sem luz" }),
    camadaLuz: P.inteiro(1, { min: 1, max: 255, grupo: "Painel", rotulo: "Camada de luz" }),
  };
  static leves = [
    ...No2D.leves,
    "tamanho",
    "margens",
    "escalaBorda",
    "cor",
    "alfa",
    "semLuz",
    "camadaLuz",
  ];
  static recursos(p) {
    return p.textura ? [p.textura] : [];
  }

  construir() {
    this._tex = null;
    const r = render2dDe(this);
    if (!r) return;
    const rec = this.jogo?.recursos;
    const img = this.textura && rec?.tem(this.textura) ? rec.get(this.textura) : null;
    this._tex = textura2dDe(r, img, null, this.pixelado ? "nearest" : "linear", false);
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
    const tex = this._tex ?? r.branco;
    const m = this.mundo2d;
    const W = Math.abs(this.tamanho[0] * m.sx);
    const H = Math.abs(this.tamanho[1] * m.sy);
    const tw = Math.max(1, tex.largura || 1);
    const th = Math.max(1, tex.altura || 1);
    const [mE, mC, mD, mB] = this.margens;
    const esc = Math.max(0.0001, this.escalaBorda);
    // limita bordas para não se sobreporem em painéis muito pequenos
    const bE = Math.min(mE * esc, W * 0.5);
    const bD = Math.min(mD * esc, W - bE);
    const bC = Math.min(mC * esc, H * 0.5);
    const bB = Math.min(mB * esc, H - bC);
    const wCentro = Math.max(0, W - bE - bD);
    const hCentro = Math.max(0, H - bC - bB);

    const uE = Math.min(0.5, mE / tw);
    const uD = Math.max(uE, 1 - mD / tw);
    const vC = Math.min(0.5, mC / th);
    const vB = Math.max(vC, 1 - mB / th);

    const xs = [
      [-W / 2 + bE / 2, bE, 0, uE],
      [-W / 2 + bE + wCentro / 2, wCentro, uE, uD],
      [W / 2 - bD / 2, bD, uD, 1],
    ];
    // em Y para cima: cima fica em +H/2 (v 0..vC), baixo em -H/2 (v vB..1)
    const ys = [
      [H / 2 - bC / 2, bC, 0, vC],
      [H / 2 - bC - hCentro / 2, hCentro, vC, vB],
      [-H / 2 + bB / 2, bB, vB, 1],
    ];
    const cos = Math.cos(m.rot);
    const sin = Math.sin(m.rot);
    for (const [lx, pw, u0, u1] of xs) {
      if (pw <= 1e-5) continue;
      for (const [ly, ph, v0, v1] of ys) {
        if (ph <= 1e-5) continue;
        r.sprite(tex, m.x + cos * lx - sin * ly, m.y + sin * lx + cos * ly, pw, ph, {
          uv: [u0, v0, u1, v1],
          rot: m.rot,
          cor: this.cor,
          alfa: this.alfa,
          camada: m.camada,
          semLuz: this.semLuz,
          camadaLuz: this.camadaLuz,
        });
      }
    }
  }
}
