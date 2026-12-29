// Sprite: uma imagem dentro da cena 3D, iluminada pelas luzes dela, com mapa de normais e folha de quadros.
import { No3D, P } from "./no3d.js";
import { PROPS_MATERIAL } from "./materiais.js";
import { decompor, GRAUS } from "./contas.js";
import { malhaDoQuadro, materialDoSprite } from "./sprite-desenho.js";
import { quadroEm } from "./sprite-animacoes.js";

const { normais, cor, emissivo, alfa, duplaFace, corte } = PROPS_MATERIAL;

/** Para onde a imagem olha. */
export const ORIENTACOES = ["fixo", "camara", "emPe"];

/** Mudam sem refazer o nó: são lidas antes de cada fotograma. */
const LIDAS = [
  "tamanho",
  "pixeisPorMetro",
  "orientacao",
  "espelharH",
  "espelharV",
  "quadro",
  "animacoes",
  "cor",
  "emissivo",
];
/** Mudam a forma dos retângulos: os objetos já feitos deixam de servir. */
const DE_FORMA = ["colunas", "linhas", "apoio"];

/**
 * A rotação de quem está virado para a câmara.
 * @param {number[]} frente Para onde a câmara olha, com comprimento 1.
 * @param {boolean} emPe Só roda à volta de Y.
 * @param {number} giro Graus à volta do eixo que aponta para a câmara.
 * @returns {number[]} Um quaternião [x, y, z, w].
 */
function paraACamara([x, y, z], emPe, giro) {
  // a olhar a direito para baixo não há rumo: fica o de quem olha para -Z
  const rumo = Math.hypot(x, z) > 1e-6 ? Math.atan2(-x, -z) : 0;
  const inclinado = emPe ? 0 : Math.asin(Math.max(-1, Math.min(1, y)));
  const rolar = emPe ? 0 : giro * GRAUS;
  const [sr, cr] = [Math.sin(rumo / 2), Math.cos(rumo / 2)];
  const [si, ci] = [Math.sin(inclinado / 2), Math.cos(inclinado / 2)];
  const [sg, cg] = [Math.sin(rolar / 2), Math.cos(rolar / 2)];
  // primeiro o giro, depois a inclinação e por fim o rumo
  const [ax, ay, az, aw] = [cr * si, sr * ci, -sr * si, cr * ci];
  return [ax * cg + ay * sg, ay * cg - ax * sg, az * cg + aw * sg, aw * cg - az * sg];
}

export class Sprite extends No3D {
  static marca = "sprite";
  /** Muda de malha e vira-se: não se funde com as peças paradas. */
  static juntavel = false;
  static descricao =
    "Uma imagem dentro da cena 3D, iluminada pelas luzes dela. Com um mapa de normais ganha volume. " +
    "Com uma folha de quadros é animada: tocar(nome), parar() e o sinal «acabou».";
  static sinais = ["acabou"];
  static props = {
    textura: { ...PROPS_MATERIAL.textura, grupo: "Imagem", rotulo: "Imagem" },
    normais: { ...normais, grupo: "Imagem" },
    forcaNormais: P.numero(1, {
      grupo: "Imagem",
      min: 0,
      max: 4,
      passo: 0.05,
      rotulo: "Força das normais",
    }),
    tamanho: {
      tipo: "vetor",
      valor: [0, 1],
      passo: 0.1,
      min: 0,
      grupo: "Imagem",
      unidade: "m",
      dica: "Largura e altura de um quadro. Um 0 tira-se do outro, para a imagem não se deformar.",
    },
    pixeisPorMetro: P.numero(0, {
      grupo: "Imagem",
      min: 0,
      max: 4096,
      passo: 1,
      rotulo: "Píxeis por metro",
      dica: "Maior que 0: o tamanho vem da imagem e «tamanho» deixa de contar.",
    }),
    apoio: {
      tipo: "vetor",
      valor: [0.5, 0.5],
      passo: 0.05,
      grupo: "Imagem",
      rotulo: "Ponto de apoio",
      dica: "O ponto da imagem que fica na posição do nó. [0.5, 0.5] é o meio, [0.5, 1] são os pés.",
    },
    orientacao: P.opcao("fixo", ORIENTACOES, {
      grupo: "Imagem",
      rotulo: "Para onde olha",
      dica: "«fixo» usa a rotação do nó. «camara» fica sempre de frente. «emPe» só roda à volta de Y.",
    }),
    espelharH: P.sim(false, { grupo: "Imagem", rotulo: "Espelhar na horizontal" }),
    espelharV: P.sim(false, { grupo: "Imagem", rotulo: "Espelhar na vertical" }),
    colunas: P.inteiro(1, { grupo: "Folha", min: 1, max: 256 }),
    linhas: P.inteiro(1, { grupo: "Folha", min: 1, max: 256 }),
    quadro: P.inteiro(0, {
      grupo: "Folha",
      min: 0,
      dica: "Da esquerda para a direita e de cima para baixo.",
    }),
    animacoes: {
      tipo: "quadros",
      valor: {},
      grupo: "Folha",
      rotulo: "Animações",
      dica: '{ "andar": { "primeiro": 0, "quadros": 8, "fps": 10, "repetir": true } }',
    },
    animacao: P.animacao({ grupo: "Folha", de: "eu", rotulo: "Toca ao começar" }),
    cor: { ...cor, valor: "#ffffff", grupo: "Aspeto", rotulo: "Tom" },
    alfa: { ...alfa, grupo: "Aspeto" },
    emissivo: { ...emissivo, grupo: "Aspeto" },
    comLuz: P.sim(true, {
      grupo: "Aspeto",
      rotulo: "Leva luz",
      dica: "Desligado, a imagem sai com as cores dela e as normais não contam.",
    }),
    pixelArt: P.sim(false, { grupo: "Aspeto", rotulo: "Píxeis nítidos" }),
    corte: {
      ...corte,
      valor: 0.5,
      grupo: "Aspeto",
      dica: "0 mistura as bordas suaves, e deixa de fazer sombra.",
    },
    duplaFace: { ...duplaFace, valor: true, grupo: "Aspeto" },
    sombra: P.sim(true, { grupo: "Aspeto", rotulo: "Faz sombra" }),
  };
  static recursos = (props) => [props.textura, props.normais].filter(Boolean);

  construir() {
    const { recursos } = this.jogo;
    /** @type {object | null} */
    this._imagem = this.textura ? recursos.get(this.textura) : null;
    /** @type {object | null} */
    this._material = this._imagem ? this._fazerMaterial() : null;
    /** @type {Map<string, object>} Um objeto por cada retângulo já mostrado. */
    this._feitos = new Map();
    /** @type {object | null} O que está à vista. */
    this._objeto = null;
    /** @type {object[]} */
    this.objetos = [];
    /** @type {string} O que o objeto à vista já sabe: se mudar, escreve-se outra vez. */
    this._visto3 = "";
    if (this._toca === undefined) {
      /** @type {string | null} A animação a correr. */
      this._toca = null;
      /** @type {number} Segundos desde que começou. */
      this._tempo = 0;
      if (this.animacao && !this.editor) this.tocar(this.animacao);
    }
    this.arvore._porNoGrupo("_sprites", this);
  }
  _fazerMaterial() {
    const { render, recursos } = this.jogo;
    return materialDoSprite(render, {
      imagem: this._imagem,
      normais: this.normais ? recursos.get(this.normais) : null,
      forcaNormais: this.forcaNormais,
      pixelArt: this.pixelArt,
      comLuz: this.comLuz,
      corte: this.corte,
      transparente: this.alfa < 1,
      duplaFace: this.duplaFace,
    });
  }
  desconstruir() {
    this.arvore?._tirarDoGrupo("_sprites", this);
    this._largarObjetos();
  }
  _largarObjetos() {
    for (const objeto of this._feitos?.values() ?? []) objeto.remover();
    this._feitos?.clear();
    this._objeto = null;
    this.objetos = [];
    this._visto3 = "";
  }
  /**
   * @param {string} nome
   * @param {unknown} antes
   */
  _mudarLeve(nome, antes) {
    if (nome === "animacao") {
      if (this.editor) return true;
      if (this.animacao) this.tocar(this.animacao);
      else this.parar();
      return true;
    }
    if (nome === "alfa") return antes < 1 === this.alfa < 1;
    if (DE_FORMA.includes(nome)) this._largarObjetos();
    else if (!LIDAS.includes(nome)) return false;
    this._visto3 = "";
    return true;
  }

  /** A animação que está a correr, ou null. */
  get aTocar() {
    return this._toca;
  }
  /**
   * Começa uma animação. Se já for a que corre, continua onde vai.
   * @param {string} nome
   * @param {{ doInicio?: boolean }} [opcoes]
   */
  tocar(nome, { doInicio = false } = {}) {
    const animacao = this.animacoes[nome];
    if (!animacao) {
      const nomes = Object.keys(this.animacoes).join(", ") || "nenhuma";
      throw new Error(`${this.caminho}: não há a animação «${nome}». Há: ${nomes}`);
    }
    if (this._toca === nome && !doInicio) return this;
    this._toca = nome;
    /** @type {string} */
    this.animacao = nome;
    this._tempo = 0;
    /** @type {number} */
    this.quadro = quadroEm(animacao, 0).quadro;
    return this;
  }
  /** Pára no quadro em que está. */
  parar() {
    this._toca = null;
    return this;
  }
  /** @param {number} dt */
  atualizar(dt) {
    const nome = this._toca;
    if (nome === null || nome === undefined) return;
    const animacao = this.animacoes[nome];
    if (!animacao) return void this.parar();
    this._tempo += dt;
    const { quadro, acabou } = quadroEm(animacao, this._tempo);
    this.quadro = quadro;
    if (!acabou) return;
    this._toca = null;
    this.emitir("acabou", nome);
  }

  /** O tamanho de um quadro em metros, sem a escala do nó. @returns {number[]} */
  get medidas() {
    if (!this._imagem) return [0, 0];
    const largo = this._imagem.width / this.colunas;
    const alto = this._imagem.height / this.linhas;
    if (this.pixeisPorMetro > 0) return [largo / this.pixeisPorMetro, alto / this.pixeisPorMetro];
    const [largura, altura] = this.tamanho;
    if (largura > 0 && altura > 0) return [largura, altura];
    if (largura > 0) return [largura, (largura * alto) / largo];
    const metros = altura > 0 ? altura : 1;
    return [(metros * largo) / alto, metros];
  }
  /** Para onde olha a câmara que manda (com o ecrã dividido, a primeira). @returns {number[]} */
  _frenteDaCamara() {
    const { render } = this.jogo;
    const { pos, alvo } = render.vistas?.[0]?.camara ?? render.camara;
    const comprimento = Math.hypot(alvo[0] - pos[0], alvo[1] - pos[1], alvo[2] - pos[2]) || 1;
    return [0, 1, 2].map((eixo) => (alvo[eixo] - pos[eixo]) / comprimento);
  }
  /** Ninguém o vê, nem à sombra dele: não vale a pena mexer-lhe. Com o ecrã dividido não se arrisca. */
  _foraDeVista() {
    const { render } = this.jogo;
    if (!this._objeto || render.vistas || !render.aVista) return false;
    const matriz = this._m;
    const escala = Math.max(
      Math.hypot(matriz[0], matriz[1], matriz[2]),
      Math.hypot(matriz[4], matriz[5], matriz[6]),
    );
    const raio = Math.max(...this.medidas) * escala * (this.sombra ? 6 : 2);
    return !render.aVista(matriz[12], matriz[13], matriz[14], raio);
  }
  /**
   * Antes de cada fotograma, depois de as câmaras se mexerem: o retângulo certo, no sítio certo.
   * Quem o chama é a árvore de cenas. Se nada mudou, não escreve nada.
   */
  _acertar() {
    if (!this._material || !this.visivelNoMundo || this._foraDeVista()) return;
    const frente = this.orientacao === "fixo" ? null : this._frenteDaCamara();
    const total = this.colunas * this.linhas;
    const qual = ((Math.floor(this.quadro) % total) + total) % total;
    const estado = [
      this._versao,
      qual,
      this.espelharH,
      this.espelharV,
      this.orientacao,
      this.tamanho,
      this.pixeisPorMetro,
      this.cor,
      this.alfa,
      this.emissivo,
      frente?.map((valor) => valor.toFixed(5)),
    ].join();
    if (estado === this._visto3) return;
    this._visto3 = estado;
    this._trocar(this._objetoDe(qual));
    this._colocarObjeto(frente);
  }
  /** O objeto de um quadro, criado na primeira vez. @param {number} qual */
  _objetoDe(qual) {
    const chave = `${qual} ${this.espelharH} ${this.espelharV}`;
    if (!this._feitos.has(chave)) {
      const { render } = this.jogo;
      const geo = malhaDoQuadro(render, {
        imagem: this._imagem,
        colunas: this.colunas,
        linhas: this.linhas,
        qual,
        apoio: this.apoio,
        espelharH: this.espelharH,
        espelharV: this.espelharV,
        pixelArt: this.pixelArt,
      });
      this._criarNoGrupo(() => {
        this._feitos.set(chave, render.criar(geo, this._material, { sombra: this.sombra }));
      });
    }
    return this._feitos.get(chave);
  }
  /** @param {object} objeto */
  _trocar(objeto) {
    if (this._objeto && this._objeto !== objeto) this._objeto.visivel = false;
    this._objeto = objeto;
    this.objetos = [objeto];
    objeto.visivel = true;
  }
  /** @param {number[] | null} frente A da câmara, ou null com a orientação fixa. */
  _colocarObjeto(frente) {
    const objeto = this._objeto;
    const [largura, altura] = this.medidas;
    const matriz = this._m;
    if (frente) {
      objeto.t.set([matriz[12], matriz[13], matriz[14]]);
      objeto.t.set(paraACamara(frente, this.orientacao === "emPe", this.rot[2]), 4);
      objeto.e[0] = Math.hypot(matriz[0], matriz[1], matriz[2]);
      objeto.e[1] = Math.hypot(matriz[4], matriz[5], matriz[6]);
      objeto.e[2] = 1;
    } else {
      decompor(matriz, objeto.t, objeto.t, objeto.e, 0, 0, 4, 0);
    }
    objeto.e[0] *= largura;
    objeto.e[1] *= altura;
    objeto.cor(this.cor, this.alfa).emissivo(this.emissivo);
  }
  /** @param {boolean} visivel */
  mostrar(visivel) {
    if (!this._objeto) return;
    this._objeto.visivel = visivel;
    this._visto3 = "";
  }
}
