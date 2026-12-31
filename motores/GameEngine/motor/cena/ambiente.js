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
uniform float uDisco;
#ifdef MAPA_AMBIENTE
uniform float uMapaNoCeu;
#endif
in vec3 vDir;
layout(location=0) out vec4 saida_;
void main(){
  vec3 d = normalize(vDir);
  vec3 c = mix(uHorizonte, uTopo, pow(clamp(d.y, 0.0, 1.0), 0.55));
  c = mix(c, uBaixo, smoothstep(-0.02, -0.6, d.y));
  float s = max(dot(d, uSolDir.xyz), 0.0);
  c += uDiscoCor * (smoothstep(1.0 - 0.0006 * uDisco, 1.0 - 0.0003 * uDisco, s) * 4.0 + pow(s, 14.0) * 0.14);
#ifdef MAPA_AMBIENTE
  if (uMapaNoCeu > 0.5) c = mapaEm(d, 0.0);
#endif
#ifdef ALTURA
  c = mix(c, corDaNevoa(uCamara.xyz + d), nevoaAltura(uCamara.xyz + d * 400.0));
#endif
  saida_ = vec4(uQual.y > 0.5 ? c : pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)), uQual.y > 0.5 ? 0.0 : 1.0);
}`;

export class Ambiente extends No3D {
  static juntavel = false;
  static descricao =
    "O mundo à volta: céu, luz ambiente, névoa, qualidade gráfica e efeitos de cinema. Só um por cena.";
  static props = {
    ceu: P.opcao("gradiente", ["gradiente", "cor"], { grupo: "Céu", rotulo: "Tipo" }),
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

  construir() {
    const r = this.jogo.render;
    this._mapa = this.mapaDeLuz
      ? r.prepararAmbiente(this.jogo.recursos.get(this.mapaDeLuz))
      : null;
    this._ar();
    r.qualidadeDaCena(this.qualidade);
    r.efeito = this.efeito ? this.jogo.recursos.get(this.efeito) : null;
    if (this.luzAssada)
      r.carregarSondas(this.jogo.recursos.enderecoDe(this.luzAssada)).catch((e) =>
        console.error("luz assada:", e.message),
      );
    else r.tirarSondas();
    if (this.ceu !== "gradiente" && !this._mapaNoFundo) return;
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
    r.fundo = this.horizonte;
    r.ceu = this.ceu === "gradiente" ? { topo: this.topo, horizonte: this.horizonte } : null;
    r.ambiente = { ceu: this.luzCeu, chao: this.luzChao };
    if (this._mapa) {
      Object.assign(r.ambiente, {
        mapa: this._mapa,
        intensidade: this.forcaDoMapa,
        rodar: this.rodarMapa,
      });
    }
    r.nevoa = this.nevoa
      ? {
          cor: this.corNevoa,
          perto: this.nevoaPerto,
          longe: Math.max(this.nevoaLonge, this.nevoaPerto + 0.1),
        }
      : null;
    r.ar =
      this.rasteira > 0 || this.raios > 0
        ? {
            cor: this.corNevoa,
            densidade: this.rasteira,
            base: this.rasteiraBase,
            altura: this.rasteiraAltura,
            raios: this.raios,
          }
        : null;
    if (r._campo || this.alcance !== 48 || this.marcasDuram !== 120) {
      r.campo.tamanho = this.alcance;
      r.campo.duracaoMarcas = this.marcasDuram;
    }
    r.cinema = {
      ...r.cinema,
      exposicao: this.exposicao,
      halo: this.halo,
      oclusao: this.oclusao,
      reflexos: this.reflexos,
      luzRebatida: this.luzRebatida,
      vinheta: this.vinheta,
      saturacao: this.saturacao,
      contraste: this.contraste,
      temperatura: this.temperatura,
    };
  }
  _mudarLeve(nome) {
    const refazem = ["ceu", "qualidade", "efeito", "luzAssada", "mapaDeLuz", "mapaNoCeu"];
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
      ["uTopo", this.topo],
      ["uHorizonte", this.horizonte],
      ["uBaixo", this.baixo],
    ])
      u[n] = corLinear(v);
    u.uDiscoCor = corLinear(r.sol.cor).map((v) =>
      this.disco > 0 ? v * Math.min(2, r.sol.intensidade) : 0,
    );
    u.uDisco = Math.max(0.01, this.disco);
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
