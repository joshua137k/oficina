// Ambiente: o céu, a névoa, a luz geral e a qualidade da imagem.
import { No3D, P } from "./no3d.js";
import { cacheDe } from "./materiais.js";
import { malhaDe } from "./malha.js";
import { corLinear } from "../core/mat.js";

/** A abertura com que o céu se vê numa câmara sem perspetiva, que não tem uma: 55 graus, a de origem da Camara. */
const LENTE_DO_CEU = (1 / Math.tan((55 * Math.PI) / 360)).toFixed(5);

const VS_CEU = `#include <motor>
out vec3 vDir;
// Sem perspetiva, os raios são todos paralelos: a esfera projetada mostrava a metade que está atrás da câmara, e o sol
// enorme. O céu desenha-se então como uma lente normal o via, virada para o mesmo lado.
vec4 ceuSemPerspetiva(vec3 p){
  vec3 x = vec3(uVP[0][0], uVP[1][0], uVP[2][0]);
  vec3 y = vec3(uVP[0][1], uVP[1][1], uVP[2][1]);
  vec3 frente = normalize(vec3(uVP[0][2], uVP[1][2], uVP[2][2]));
  float formato = length(x) / length(y);
  float w = dot(p, frente);
  return vec4(dot(p, normalize(x)) * formato * ${LENTE_DO_CEU}, dot(p, normalize(y)) * ${LENTE_DO_CEU}, w * 0.99999, w);
}
void main(){
  vDir = aVert;
  // à volta de quem olha: no reflexo da água é a câmara espelhada, e não a do jogo
  gl_Position = uVP * vec4(aVert * iEsc.xyz + uCamara.xyz, 1.0);
  gl_Position.z = gl_Position.w * 0.99999; // sempre atrás de tudo
  if (abs(uVP[0][3]) + abs(uVP[1][3]) + abs(uVP[2][3]) < 1e-6) gl_Position = ceuSemPerspetiva(aVert);
}`;

const FS_CEU = `#include <motor>
uniform vec3 uTopo, uHorizonte, uBaixo, uDiscoCor;
uniform float uDisco, uFisico, uTurbidez;
#ifdef MAPA_AMBIENTE
uniform float uMapaNoCeu;
#endif
in vec3 vDir;
layout(location=0) out vec4 saida_;
vec3 ceuFisico(vec3 d) {
  vec3 sol = normalize(uSolDir.xyz);
  float solAlt = clamp(sol.y, -0.25, 1.0);
  float dia = smoothstep(-0.14, 0.16, solAlt);
  float ocaso = smoothstep(-0.16, 0.06, solAlt) * (1.0 - smoothstep(0.08, 0.44, solAlt));
  float zen = max(d.y, 0.0);
  float turb = clamp((uTurbidez - 1.0) / 9.0, 0.0, 1.0);
  vec3 zeniteDia = mix(vec3(0.09, 0.30, 0.78), vec3(0.14, 0.20, 0.46), ocaso);
  zeniteDia = mix(zeniteDia, vec3(0.32, 0.44, 0.58), turb * 0.55);
  vec3 horizonteDia = mix(vec3(0.56, 0.80, 1.02), vec3(1.32, 0.50, 0.18), ocaso);
  horizonteDia = mix(horizonteDia, vec3(0.76, 0.80, 0.84), turb * 0.45 * (1.0 - ocaso));
  float fatorRayleigh = pow(1.0 - zen, 2.6);
  vec3 corDia = mix(zeniteDia, horizonteDia, fatorRayleigh);
  float cosAng = max(dot(d, sol), 0.0);
  float g = 0.78;
  float mie = (1.0 - g * g) / pow(max(1.0 + g * g - 2.0 * g * cosAng, 0.04), 1.5);
  vec3 corMie = mix(vec3(1.05, 0.94, 0.78), vec3(1.45, 0.52, 0.16), ocaso);
  corDia += corMie * mie * (0.042 * (0.7 + turb * 1.4)) * (0.4 + 0.6 * fatorRayleigh);
  vec3 noite = mix(vec3(0.015, 0.025, 0.055), vec3(0.006, 0.01, 0.028), pow(zen, 0.6));
  if (dia < 0.8 && d.y > 0.05) {
    vec2 cel = floor(d.xz / max(d.y, 0.05) * 140.0);
    float h = fract(sin(dot(cel, vec2(127.1, 311.7))) * 43758.5453);
    noite += vec3(0.8, 0.88, 1.0) * smoothstep(0.994, 0.999, h) * (1.0 - dia) * smoothstep(0.05, 0.28, d.y) * 1.4;
  }
  vec3 c = mix(noite, corDia, dia);
  c = mix(c, mix(uBaixo * 0.25, uBaixo, dia), smoothstep(-0.01, -0.45, d.y));
  c += uDiscoCor * smoothstep(1.0 - 0.0005 * uDisco, 1.0 - 0.00022 * uDisco, cosAng) * 5.0 * dia;
  return max(c, vec3(0.0));
}
void main(){
  vec3 d = normalize(vDir);
  vec3 c;
  if (uFisico > 0.5) {
    c = ceuFisico(d);
  } else {
    c = mix(uHorizonte, uTopo, pow(clamp(d.y, 0.0, 1.0), 0.55));
    c = mix(c, uBaixo, smoothstep(-0.02, -0.6, d.y));
    float s = max(dot(d, uSolDir.xyz), 0.0);
    c += uDiscoCor * (smoothstep(1.0 - 0.0006 * uDisco, 1.0 - 0.0003 * uDisco, s) * 4.0 + pow(s, 14.0) * 0.14);
  }
#ifdef MAPA_AMBIENTE
  if (uMapaNoCeu > 0.5) c = mapaEm(d, 0.0);
#endif
#if !defined(LEVE) || defined(ALTURA)
  if (uAr.x > 0.0) c = mix(c, corDaNevoa(uCamara.xyz + d), nevoaAltura(uCamara.xyz + d * 400.0));
#endif
  saida_ = vec4(uQual.y > 0.5 ? c : pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)), uQual.y > 0.5 ? 0.0 : 1.0);
}`;

/** Presets visuais de 1 clique (realistas/cinematográficos e estilizados/AA). */
export const ESTILOS_AMBIENTE = {
  cinematico: {
    ceu: "fisico",
    turbidez: 2.6,
    qualidade: "alta",
    tom: "agx",
    exposicao: 1.05,
    oclusao: 1.15,
    sombraContacto: 0.65,
    halo: 0.45,
    suavizar: "fxaa",
    nitidez: 0.25,
    vinheta: 0.28,
    saturacao: 1.04,
    contraste: 1.06,
    nevoa: true,
    corNevoa: "#b8cee3",
    nevoaPerto: 45,
    nevoaLonge: 240,
  },
  dia_sol: {
    ceu: "fisico",
    turbidez: 2.0,
    qualidade: "alta",
    tom: "agx",
    exposicao: 1.08,
    oclusao: 1.0,
    sombraContacto: 0.55,
    halo: 0.35,
    suavizar: "fxaa",
    nitidez: 0.2,
    vinheta: 0.18,
    luzCeu: "#9ec5f5",
    luzChao: "#665643",
    nevoa: true,
    corNevoa: "#c8dff5",
    nevoaPerto: 60,
    nevoaLonge: 280,
  },
  por_do_sol: {
    ceu: "fisico",
    turbidez: 4.6,
    qualidade: "alta",
    tom: "agx",
    exposicao: 1.1,
    oclusao: 1.05,
    sombraContacto: 0.6,
    halo: 0.65,
    raios: 0.85,
    rasteira: 0.014,
    rasteiraAltura: 6,
    suavizar: "fxaa",
    nitidez: 0.2,
    vinheta: 0.3,
    temperatura: 0.26,
    saturacao: 1.08,
    luzCeu: "#e8a87c",
    luzChao: "#4c352a",
    nevoa: true,
    corNevoa: "#e39f72",
    nevoaPerto: 35,
    nevoaLonge: 190,
  },
  nevoeiro: {
    ceu: "fisico",
    turbidez: 7.0,
    qualidade: "alta",
    tom: "agx",
    exposicao: 0.96,
    oclusao: 1.1,
    sombraContacto: 0.5,
    halo: 0.5,
    raios: 1.1,
    rasteira: 0.042,
    rasteiraAltura: 8,
    temperatura: -0.1,
    contraste: 1.05,
    luzCeu: "#a6b7c7",
    luzChao: "#4c545c",
    nevoa: true,
    corNevoa: "#aebec9",
    nevoaPerto: 14,
    nevoaLonge: 95,
  },
  noite_neon: {
    ceu: "gradiente",
    topo: "#060916",
    horizonte: "#131c36",
    baixo: "#080b14",
    luzCeu: "#2c4170",
    luzChao: "#161224",
    qualidade: "alta",
    tom: "agx",
    exposicao: 1.12,
    oclusao: 1.15,
    sombraContacto: 0.5,
    halo: 1.1,
    reflexos: 0.85,
    luzRebatida: 0.5,
    suavizar: "fxaa",
    nitidez: 0.2,
    vinheta: 0.35,
    saturacao: 1.18,
    contraste: 1.12,
    nevoa: true,
    corNevoa: "#111930",
    nevoaPerto: 25,
    nevoaLonge: 130,
  },
  estilizado: {
    ceu: "gradiente",
    topo: "#2c82e0",
    horizonte: "#a8e0ff",
    baixo: "#6fa882",
    luzCeu: "#b9e0ff",
    luzChao: "#6a6e4c",
    qualidade: "alta",
    tom: "agx",
    exposicao: 1.08,
    oclusao: 0.65,
    sombraContacto: 0.35,
    halo: 0.4,
    suavizar: "fxaa",
    nitidez: 0.15,
    vinheta: 0.12,
    saturacao: 1.18,
    contraste: 1.04,
    temperatura: 0.08,
    nevoa: true,
    corNevoa: "#b8e4ff",
    nevoaPerto: 55,
    nevoaLonge: 240,
  },
  ghibli: {
    ceu: "fisico",
    turbidez: 3.1,
    qualidade: "alta",
    tom: "agx",
    exposicao: 1.12,
    oclusao: 0.6,
    sombraContacto: 0.3,
    halo: 0.55,
    suavizar: "fxaa",
    vinheta: 0.14,
    saturacao: 1.14,
    contraste: 1.02,
    temperatura: 0.14,
    luzCeu: "#b8dcff",
    luzChao: "#6b7346",
    nevoa: true,
    corNevoa: "#cde6f5",
    nevoaPerto: 50,
    nevoaLonge: 230,
  },
};

export class Ambiente extends No3D {
  static juntavel = false;
  static descricao =
    "O mundo à volta: céu (incluindo atmosfera física), luz ambiente, névoa, qualidade gráfica e presets de cinema. Só um por cena.";
  static props = {
    estilo: P.opcao("personalizado", ["personalizado", ...Object.keys(ESTILOS_AMBIENTE)], {
      grupo: "Céu",
      rotulo: "Estilo pronto",
      dica: "Aplica num clique um visual calibrado (cinematográfico ou estilizado). Qualquer valor que mudares à mão vence o estilo.",
    }),
    ceu: P.opcao("gradiente", ["gradiente", "fisico", "cor"], { grupo: "Céu", rotulo: "Tipo" }),
    turbidez: P.numero(2.5, {
      grupo: "Céu",
      min: 1,
      max: 10,
      passo: 0.1,
      rotulo: "Turbidez atmosférica",
      dica: "Só no céu «fisico»: 2 é ar limpo, 5+ dá neblina quente de fim de tarde.",
    }),
    topo: P.cor("#3f78b8", { grupo: "Céu", rotulo: "Cor no alto" }),
    horizonte: P.cor("#c3d9ea", { grupo: "Céu", rotulo: "Cor no horizonte" }),
    baixo: P.cor("#7f8d99", { grupo: "Céu", rotulo: "Cor em baixo" }),
    disco: P.numero(1, { grupo: "Céu", min: 0, max: 10, passo: 0.1, rotulo: "Tamanho do sol" }),
    luzCeu: P.cor("#a9c4e8", { grupo: "Luz ambiente", rotulo: "De cima" }),
    luzChao: P.cor("#5a5040", { grupo: "Luz ambiente", rotulo: "De baixo" }),
    nevoa: P.sim(false, { grupo: "Névoa", rotulo: "Ligada" }),
    corNevoa: P.cor("#c3d9ea", { grupo: "Névoa", rotulo: "Cor" }),
    nevoaPerto: P.numero(30, {
      grupo: "Névoa",
      min: 0,
      max: 5000,
      passo: 1,
      unidade: "m",
      rotulo: "Começa a",
    }),
    nevoaLonge: P.numero(140, {
      grupo: "Névoa",
      min: 1,
      max: 5000,
      passo: 1,
      unidade: "m",
      rotulo: "Tapa tudo a",
    }),
    rasteira: P.numero(0, {
      grupo: "Névoa",
      min: 0,
      max: 1,
      passo: 0.005,
      rotulo: "Névoa rasteira",
      dica: "Densidade por metro. Enche os vales e enterra o fundo das falésias. 0.03 já se nota.",
    }),
    rasteiraBase: P.numero(0, {
      grupo: "Névoa",
      min: -500,
      max: 500,
      passo: 0.5,
      unidade: "m",
      rotulo: "Altura da base",
    }),
    rasteiraAltura: P.numero(4, {
      grupo: "Névoa",
      min: 0.1,
      max: 500,
      passo: 0.5,
      unidade: "m",
      rotulo: "Grossura",
    }),
    raios: P.numero(0, {
      grupo: "Névoa",
      min: 0,
      max: 10,
      passo: 0.05,
      rotulo: "Raios de sol",
      dica: "Ao ar livre chega 0,5 a 1; numa sala com frestas usa 3 a 8. A luz vê-se no ar e pára nas sombras. Só com a qualidade «alta» ou «ultra».",
    }),
    qualidade: P.opcao("normal", ["baixa", "normal", "alta", "ultra", "auto"], {
      grupo: "Imagem",
      dica: "«alta» liga HDR, sombras suaves e brilho. «ultra» junta reflexos. «auto» adapta-se ao aparelho, e num ecrã de toque não passa de «normal».",
    }),
    exposicao: P.numero(1, { grupo: "Imagem", min: 0.1, max: 5, passo: 0.05, rotulo: "Exposição" }),
    halo: P.numero(0.5, {
      grupo: "Imagem",
      min: 0,
      max: 3,
      passo: 0.05,
      rotulo: "Brilho das luzes",
    }),
    oclusao: P.numero(1, {
      grupo: "Imagem",
      min: 0,
      max: 3,
      passo: 0.05,
      rotulo: "Sombra nos cantos",
    }),
    reflexos: P.numero(1, {
      grupo: "Imagem",
      min: 0,
      max: 1,
      passo: 0.05,
      rotulo: "Reflexos (ultra)",
    }),
    luzRebatida: P.numero(0, {
      grupo: "Imagem",
      min: 0,
      max: 2,
      passo: 0.05,
      rotulo: "Luz rebatida (tempo real)",
      dica: "Luz indireta colorida calculada no ecrã (SSGI): chão e paredes iluminadas tingem o que está perto. Só em «alta» ou «ultra».",
    }),
    vinheta: P.numero(0.25, { grupo: "Imagem", min: 0, max: 1, passo: 0.05 }),
    tom: P.opcao("aces", ["aces", "agx"], {
      grupo: "Imagem",
      rotulo: "Curva de cinema",
      dica: "«agx» preserva melhor cores vivas e luzes fortes sem queimar para amarelo.",
    }),
    sombraContacto: P.numero(0, {
      grupo: "Imagem",
      min: 0,
      max: 1,
      passo: 0.05,
      rotulo: "Sombras de contacto",
      dica: "Micro-sombras no ecrã junto aos pés, relva e frestas. Só em «alta» ou «ultra».",
    }),
    suavizar: P.opcao("", ["", "fxaa"], {
      grupo: "Imagem",
      rotulo: "Suavizar arestas",
      dica: "FXAA em pós-processamento para reduzir serrilhado.",
    }),
    nitidez: P.numero(0, {
      grupo: "Imagem",
      min: 0,
      max: 1,
      passo: 0.05,
      rotulo: "Nitidez (CAS)",
      dica: "Realça detalhe fino nas bordas (estilo FidelityFX CAS).",
    }),
    movimento: P.numero(0, {
      grupo: "Imagem",
      min: 0,
      max: 1,
      passo: 0.05,
      rotulo: "Arrasto de movimento",
    }),
    grao: P.numero(0, {
      grupo: "Imagem",
      min: 0,
      max: 1,
      passo: 0.05,
      rotulo: "Grão de cinema",
    }),
    saturacao: P.numero(1, {
      grupo: "Correção de cor",
      min: 0,
      max: 2,
      passo: 0.05,
      rotulo: "Saturação",
      dica: "0 é a preto e branco, 1 é como está, 1,3 já é muito viva. Vale em todas as qualidades.",
    }),
    contraste: P.numero(1, {
      grupo: "Correção de cor",
      min: 0,
      max: 2,
      passo: 0.05,
      dica: "1 é como está. Acima, escurece os escuros e aclara os claros; abaixo, fica lavada.",
    }),
    temperatura: P.numero(0, {
      grupo: "Correção de cor",
      min: -1,
      max: 1,
      passo: 0.05,
      dica: "Abaixo de 0 é fria (azul, noite, gelo). Acima é quente (fim de tarde, fogueira). 0,2 já se nota.",
    }),
    efeito: P.recurso("glsl", { grupo: "Imagem", rotulo: "Efeito de ecrã próprio" }),
    alcance: P.numero(48, {
      grupo: "O que reage",
      min: 12,
      max: 256,
      passo: 4,
      unidade: "m",
      rotulo: "Alcance",
      dica: "Lado do quadrado à volta do jogador onde o fumo, a água e o chão reagem. Maior chega mais longe, mas perde pormenor.",
    }),
    marcasDuram: P.numero(120, {
      grupo: "O que reage",
      min: 0,
      max: 3600,
      passo: 5,
      unidade: "s",
      rotulo: "As pegadas duram",
      dica: "0: ficam enquanto o jogador andar por perto.",
    }),
    luzAssada: P.recurso("json", {
      grupo: "Luz ambiente",
      rotulo: "Luz assada (sondas)",
      dica: "Feita pelo Light Render: menu Luz → Assar luz indireta.",
    }),
    mapaDeLuz: P.recurso("hdr", {
      grupo: "Luz ambiente",
      rotulo: "Mapa de luz (.hdr)",
      dica:
        "Uma fotografia do que está à volta, em .hdr: ilumina tudo e vê-se refletida nos olhos, no metal e no que brilha. " +
        "Fica no lugar das cores «De cima» e «De baixo». Há grátis em polyhaven.com (1K chega).",
    }),
    forcaDoMapa: P.numero(1, {
      grupo: "Luz ambiente",
      min: 0,
      max: 20,
      passo: 0.05,
      rotulo: "Força do mapa",
      dica: "Cada mapa tem a sua luz: um estúdio costuma pedir 0,25 e uma rua 1.",
    }),
    rodarMapa: P.numero(0, {
      grupo: "Luz ambiente",
      min: -360,
      max: 360,
      passo: 5,
      unidade: "°",
      rotulo: "Rodar o mapa",
      dica: "Muda o lado de onde vem a luz.",
    }),
    mapaNoCeu: P.sim(false, {
      grupo: "Luz ambiente",
      rotulo: "Mostrar o mapa como céu",
      dica: "Vê-se atrás da cena, no lugar do céu. Um mapa de 1K fica desfocado: para fundo usa 2K ou mais.",
    }),
  };
  static recursos = (p) => [p.efeito, p.luzAssada, p.mapaDeLuz].filter(Boolean);

  /**
   * Guarda as propriedades definidas explicitamente na criação para que vençam o preset escolhido.
   * @param {string} [nome]
   * @param {object | null} [props]
   */
  constructor(nome = "", props = null) {
    super(nome, props);
    /** @type {Set<string>} */
    this._definidos = new Set(props ? Object.keys(props) : []);
  }

  /**
   * Regista uma alteração manual de propriedade e aplica-a.
   * @param {string} nome
   * @param {unknown} valor
   */
  definir(nome, valor) {
    if (nome !== "estilo") this._definidos.add(nome);
    return super.definir(nome, valor);
  }

  /**
   * Devolve o valor efetivo de uma propriedade, aplicando o preset quando não foi definida à mão.
   * @param {string} nome
   * @returns {unknown}
   */
  _v(nome) {
    const atual = this[nome];
    const preset = ESTILOS_AMBIENTE[this.estilo];
    if (!preset || !(nome in preset) || this._definidos?.has(nome)) return atual;
    const base = Ambiente.props[nome]?.valor;
    return atual === base ? preset[nome] : atual;
  }

  construir() {
    const r = this.jogo.render;
    this._mapa = this.mapaDeLuz
      ? r.prepararAmbiente(this.jogo.recursos.get(this.mapaDeLuz))
      : null;
    this._ar();
    r.qualidadeDaCena(this._v("qualidade"));
    r.efeito = this.efeito ? this.jogo.recursos.get(this.efeito) : null;
    if (this.luzAssada)
      r.carregarSondas(this.jogo.recursos.enderecoDe(this.luzAssada)).catch((e) =>
        console.error("luz assada:", e.message),
      );
    else r.tirarSondas();
    const tipoCeu = this._v("ceu");
    if (tipoCeu !== "gradiente" && tipoCeu !== "fisico" && !this._mapaNoFundo) return;
    this._mat = cacheDe(r).ceu ??= r.material({
      fundo: true,
      duplaFace: true,
      brilho: 0,
      fragmento: FS_CEU,
      vertice: VS_CEU,
      uniforms: {
        uTopo: [0, 0, 0],
        uHorizonte: [0, 0, 0],
        uBaixo: [0, 0, 0],
        uDiscoCor: [0, 0, 0],
        uDisco: 1,
        uFisico: 0,
        uTurbidez: 2.5,
        uMapaNoCeu: 0,
      },
    });
    this.objeto = r.criar(malhaDe(r, "esfera", 32), this._mat, { sombra: false });
    this.arvore._porNoGrupo("_ceus", this);
    this.desenhar();
  }
  get _mapaNoFundo() {
    return !!this._mapa && this.mapaNoCeu;
  }
  _ar() {
    const r = this.jogo.render;
    const tipoCeu = this._v("ceu");
    const topo = this._v("topo");
    const horizonte = this._v("horizonte");
    const corNevoa = this._v("corNevoa");
    const nevoa = this._v("nevoa");
    const nevoaPerto = this._v("nevoaPerto");
    const nevoaLonge = this._v("nevoaLonge");
    const rasteira = this._v("rasteira");
    const raios = this._v("raios");
    r.fundo = horizonte;
    r.ceu = tipoCeu === "gradiente" || tipoCeu === "fisico" ? { topo, horizonte } : null;
    r.ambiente = { ceu: this._v("luzCeu"), chao: this._v("luzChao") };
    if (this._mapa) {
      Object.assign(r.ambiente, {
        mapa: this._mapa,
        intensidade: this.forcaDoMapa,
        rodar: this.rodarMapa,
      });
    }
    r.nevoa = nevoa
      ? {
          cor: corNevoa,
          perto: nevoaPerto,
          longe: Math.max(nevoaLonge, nevoaPerto + 0.1),
        }
      : null;
    r.ar =
      rasteira > 0 || raios > 0
        ? {
            cor: corNevoa,
            densidade: rasteira,
            base: this._v("rasteiraBase"),
            altura: this._v("rasteiraAltura"),
            raios,
          }
        : null;
    if (r._campo || this.alcance !== 48 || this.marcasDuram !== 120) {
      r.campo.tamanho = this.alcance;
      r.campo.duracaoMarcas = this.marcasDuram;
    }
    r.cinema = {
      ...r.cinema,
      exposicao: this._v("exposicao"),
      halo: this._v("halo"),
      oclusao: this._v("oclusao"),
      reflexos: this._v("reflexos"),
      luzRebatida: this._v("luzRebatida"),
      vinheta: this._v("vinheta"),
      tom: this._v("tom"),
      sombraContacto: this._v("sombraContacto"),
      suavizar: this._v("suavizar"),
      nitidez: this._v("nitidez"),
      movimento: this._v("movimento"),
      grao: this._v("grao"),
      saturacao: this._v("saturacao"),
      contraste: this._v("contraste"),
      temperatura: this._v("temperatura"),
    };
  }
  _mudarLeve(nome) {
    const refazem = ["estilo", "ceu", "qualidade", "efeito", "luzAssada", "mapaDeLuz", "mapaNoCeu"];
    if (refazem.includes(nome)) return false;
    this._ar();
    return true;
  }
  desconstruir() {
    this.arvore?._tirarDoGrupo("_ceus", this);
    this.objeto?.remover();
    this.objeto = null;
    this._mapa?.libertar(); // se outro ambiente o usar, volta sozinho
    this._mapa = null;
  }
  desenhar() {
    if (!this.objeto) return;
    const r = this.jogo.render;
    const u = this._mat.uniforms;
    for (const [n, v] of [
      ["uTopo", this._v("topo")],
      ["uHorizonte", this._v("horizonte")],
      ["uBaixo", this._v("baixo")],
    ])
      u[n] = corLinear(v);
    u.uDiscoCor = corLinear(r.sol.cor).map((v) =>
      this.disco > 0 ? v * Math.min(2, r.sol.intensidade) : 0,
    );
    u.uDisco = Math.max(0.01, this.disco);
    u.uFisico = this._v("ceu") === "fisico" ? 1 : 0;
    u.uTurbidez = this._v("turbidez");
    u.uMapaNoCeu = this._mapaNoFundo ? 1 : 0;
    this.irCom(r.camara);
  }
  // com o ecrã dividido, antes de cada parte: o céu está sempre à volta de quem olha
  irCom(c) {
    this.objeto?.pos(c.pos[0], c.pos[1], c.pos[2]).escala(c.longe * 1.6);
  }
  mostrar(v) {
    if (this.objeto) this.objeto.visivel = v;
  }
}
