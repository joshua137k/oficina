// Decalque: uma imagem colada às superfícies que apanha dentro da caixa dele.
import { No3D, P } from "./no3d.js";
import { doMaterial, materialDe, PROPS_MATERIAL } from "./materiais.js";
import {
  arestasDaCaixa,
  compor,
  decompor,
  GRAUS,
  grausDeQuat,
  inversa,
  multiplicar,
} from "./contas.js";
import { bolaDe } from "../r3d/objetos.js";
import { Pedacos, colarMalha } from "../r3d/colar.js";

const { cor, textura, normais, rugosidade, metal, brilho, emissivo, alfa } = PROPS_MATERIAL;
/** O que um material tem e um decalque não deixa escolher. */
const POR_OMISSAO = Object.fromEntries(
  Object.entries(PROPS_MATERIAL).map(([nome, { valor }]) => [nome, valor]),
);
/** No editor a cena está sempre a mudar: cola-se outra vez de vez em quando (em fotogramas). */
const NO_EDITOR = 30;
/** Segundos que demora a desaparecer, no fim de «dura». */
const A_DESAPARECER = 0.5;

/** A rotação à volta de um eixo (0 é X, 1 é Y). @param {number} eixo @param {number} graus */
function rotacao(eixo, graus) {
  const quat = [0, 0, 0, Math.cos((graus * GRAUS) / 2)];
  quat[eixo] = Math.sin((graus * GRAUS) / 2);
  return quat;
}
/** Uma rotação depois da outra. @param {number[]} uma @param {number[]} outra */
function seguidas([ax, ay, az, aw], [bx, by, bz, bw]) {
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}
/** A malha de uma peça. Com níveis de detalhe, a de mais perto. @param {object} peca */
const malhaDaPeca = (peca) => (peca._niveis?.[0].lote ?? peca._lote)?.malha;
/** Uma imagem não se cola ao que é transparente, ao que tem ossos, nem ao que se dobra na placa. @param {object} peca */
function levaImagem(peca) {
  if (!peca?.vivo || !peca._lote || peca.visivel === false || peca._lote.juntas) return false;
  const { transparente, fundo, particulas, ferramenta, vertice, fragmento, semDecalque } =
    peca._lote.material;
  return !(
    transparente ||
    fundo ||
    particulas ||
    ferramenta ||
    vertice ||
    fragmento ||
    semDecalque
  );
}
/**
 * A peça está toda fora da caixa?
 * @param {ArrayLike<number>} bola Centro e raio, no espaço da peça.
 * @param {ArrayLike<number>} matriz Da peça para o decalque.
 * @param {number[]} meio
 */
function longe([x, y, z, raio], matriz, meio) {
  const escala = Math.max(...[0, 4, 8].map((i) => Math.hypot(...matriz.slice(i, i + 3))));
  return meio.some((metros, eixo) => {
    const onde = matriz[eixo] * x + matriz[4 + eixo] * y + matriz[8 + eixo] * z + matriz[12 + eixo];
    return Math.abs(onde) > metros + raio * escala;
  });
}

export class Decalque extends No3D {
  static marca = "decalque";
  static descricao =
    "Cola uma imagem ao chão ou à parede que apanhar dentro da caixa: buracos de bala, sangue, cartazes, setas. " +
    "O lado de cima do nó (+Y) fica virado para fora da superfície.";
  static props = {
    tamanho: P.vetor([1, 0.5, 1], {
      grupo: "Decalque",
      min: 0.01,
      unidade: "m",
      dica: "Largura, grossura e altura da caixa. Só leva imagem o que estiver dentro dela.",
    }),
    inclinacao: P.numero(70, {
      grupo: "Decalque",
      min: 1,
      max: 180,
      passo: 1,
      unidade: "°",
      rotulo: "Inclinação máxima",
      dica: "Uma superfície mais virada do que isto fica sem imagem: não escorre pelas arestas.",
    }),
    soNoPai: P.sim(false, {
      grupo: "Decalque",
      rotulo: "Só no pai",
      dica: "Cola-se só ao nó de cima e aos filhos dele, e vai com ele. Para caixas e portas que se mexem.",
    }),
    dura: P.numero(0, {
      grupo: "Decalque",
      min: 0,
      max: 3600,
      passo: 0.5,
      unidade: "s",
      dica: "Ao fim deste tempo desaparece e o nó apaga-se. 0: fica para sempre.",
    }),
    cor: { ...cor, valor: "#ffffff" },
    textura,
    normais,
    rugosidade,
    brilho,
    metal,
    emissivo,
    alfa,
  };
  static recursos = (props) => doMaterial(props);

  /**
   * Onde pôr um decalque num sítio onde um raio bateu.
   *   const tiro = fisica.raio(olho, frente, 100); // frente com comprimento 1
   *   const ponto = olho.map((metros, eixo) => metros + frente[eixo] * tiro.distancia);
   *   const buraco = new Decalque("Buraco", { textura, tamanho: [0.2, 0.2, 0.2], dura: 20 });
   *   buraco.encostar(ponto, tiro.normal, Math.random() * 360);
   *   this.no.arvore.cena.juntar(buraco);
   * @param {number[]} ponto
   * @param {number[]} normal Para fora da superfície.
   * @param {number} [giro] Graus à volta da normal.
   */
  encostar(ponto, normal, giro = 0) {
    const [x, y, z] = normal;
    const comprimento = Math.hypot(x, y, z) || 1;
    const inclinado = Math.acos(Math.max(-1, Math.min(1, y / comprimento))) / GRAUS;
    const virado = Math.atan2(x, z) / GRAUS;
    const deitado = seguidas(rotacao(1, virado), rotacao(0, inclinado));
    this.pos = [...ponto];
    this.rot = grausDeQuat(seguidas(deitado, rotacao(1, giro)));
    return this;
  }

  construir() {
    const { render, recursos } = this.jogo;
    const material = { ...POR_OMISSAO, colado: true };
    for (const nome of Object.keys(PROPS_MATERIAL)) if (nome in this) material[nome] = this[nome];
    /** @type {object} */
    this._material = materialDe(render, recursos, material);
    /** @type {number} Segundos de vida. */
    this._idade = 0;
    /** @type {number} Fotogramas até colar. */
    this._espera = 0;
  }
  /** @param {string} nome */
  _mudarLeve(nome) {
    if (nome === "dura") return true;
    if (nome in PROPS_MATERIAL && !["cor", "emissivo", "alfa"].includes(nome)) return false;
    if (nome in PROPS_MATERIAL) this._pintar();
    else this.colar();
    return true;
  }
  colocado() {
    this._porNoSitio();
    if (!this.soNoPai) this.colar();
  }
  /** Volta a colar no próximo fotograma. Chama-o se o que está por baixo mudou. */
  colar() {
    this._espera = 0;
  }
  /** @param {number} dt */
  desenhar(dt) {
    super.desenhar(dt);
    if (this._espera-- <= 0) {
      this._espera = this.arvore.editor ? NO_EDITOR : Infinity;
      this._criarNoGrupo(() => this._colar());
    }
    if (!(this.dura > 0) || this.arvore.editor) return;
    this._idade += dt;
    if (this._idade > this.dura - A_DESAPARECER) this._pintar();
    if (this._idade >= this.dura) this.libertar();
  }

  /** As peças da cena onde a imagem pode cair. @returns {object[]} */
  _pecas() {
    const pecas = [];
    const ver = (no) => {
      if (no.visivelNoMundo === false) return;
      if (!(no instanceof Decalque)) pecas.push(...(no.objetos ?? []));
      no.filhos.forEach(ver);
    };
    ver(this.soNoPai ? this.pai : this.arvore.cena);
    return pecas.filter(levaImagem);
  }
  _colar() {
    const meio = this.tamanho.map((metros) => Math.max(0.005, metros / 2));
    const doMundo = inversa(this._m);
    const pedacos = new Pedacos();
    const cosseno = Math.cos(this.inclinacao * GRAUS);
    const matriz = new Float32Array(16);
    const daPeca = new Float32Array(16);
    for (const peca of this._pecas()) {
      const malha = malhaDaPeca(peca);
      multiplicar(matriz, doMundo, compor(daPeca, peca.t, peca.t, peca.e, 0, 4, 0));
      if (longe(bolaDe(malha), matriz, meio)) continue;
      colarMalha(pedacos, malha.geo, matriz, meio, cosseno);
    }
    this._mostrar(pedacos);
  }
  /** @param {Pedacos} pedacos */
  _mostrar({ posicao, normal, uv, indices }) {
    const { render } = this.jogo;
    const vertices = posicao.length / 3;
    const cabe =
      this._geo?.posicao.length >= posicao.length && this._geo.indices.length >= indices.length;
    if (!cabe) {
      this._largarMalha();
      if (!indices.length) return;
      const folga = this.arvore.editor || !this.soNoPai ? 1.5 : 1;
      this._geo = render.malhaViva({
        vertices: Math.ceil(vertices * folga),
        indices: Math.ceil(indices.length * folga),
      });
      this._objeto = render.criar(this._geo, this._material, { sombra: false });
      this._porNoSitio();
      this._pintar();
      this.mostrar(this.visivelNoMundo);
    }
    this._geo.posicao.set(posicao);
    this._geo.normal.set(normal);
    // meio píxel para dentro: na borda, o filtro ia buscar cor ao lado oposto da imagem
    const { largura = 1, altura = 1 } = this._material.textura ?? {};
    const encolher = [1 - 1 / largura, 1 - 1 / altura];
    uv.forEach((valor, i) => (this._geo.uv[i] = 0.5 + (valor - 0.5) * encolher[i % 2]));
    this._geo.indices.set(indices);
    render.atualizarMalha(this._geo, { vertices, indices: indices.length });
  }
  _porNoSitio() {
    const objeto = this._objeto;
    if (!objeto) return;
    decompor(this._m, objeto.t, objeto.t, objeto.e, 0, 0, 4, 0);
    objeto._escrever();
  }
  _pintar() {
    const falta = this.dura > 0 ? (this.dura - this._idade) / A_DESAPARECER : 1;
    const opaco = this.alfa * Math.max(0, Math.min(1, falta));
    this._objeto?.cor(this.cor, opaco).emissivo(this.emissivo);
  }
  /** Quantos triângulos tem colados. */
  get triangulos() {
    return this._geo ? (this._geo.usados ?? 0) / 3 : 0;
  }
  /** O que o editor desenha quando está escolhido. */
  riscos() {
    return arestasDaCaixa(
      this._m,
      this.tamanho.map((metros) => metros / 2),
    );
  }
  /** @param {boolean} visivel */
  mostrar(visivel) {
    if (this._objeto) this._objeto.visivel = visivel;
  }
  _largarMalha() {
    this._objeto?.remover();
    if (this._geo) this.jogo.render.libertarMalha(this._geo);
    this._objeto = this._geo = null;
  }
  desconstruir() {
    this._largarMalha();
  }
}
