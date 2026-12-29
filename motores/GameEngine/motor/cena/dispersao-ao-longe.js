// O que as cópias de uma Dispersao fazem ao longe: desaparecer, ou passar a uma imagem, aos poucos.
import { criarImpostor } from "../r3d/impostor.js";
import { corLinear } from "../core/mat.js";
import { P } from "./no3d.js";

/** @typedef {import("../r3d/impostor.js").Peca} Peca */

/** A passagem de uma malha para a imagem dela nunca é seca: via-se sempre. */
const TROCA_MINIMA = 0.3;
/** Pontos de cada fotografia. */
const LADOS = [64, 96, 128, 192];
/** Quantos pontos do ecrã tem um metro a um metro de distância (55 graus num ecrã de 1080). */
const PONTOS_POR_METRO = 1040;

export const PROPS_AO_LONGE = {
  verAte: P.numero(0, {
    grupo: "Ao longe",
    min: 0,
    max: 5000,
    passo: 5,
    unidade: "m",
    rotulo: "Ver até",
    dica: "0 vê sempre. No telemóvel, um limite poupa muito.",
  }),
  imagemDesde: P.numero(0, {
    grupo: "Ao longe",
    min: 0,
    max: 5000,
    passo: 5,
    unidade: "m",
    rotulo: "Imagem a partir de",
    dica:
      "A partir daqui cada cópia desenha-se como uma imagem dela, com a mesma luz e quase de graça. 0 não usa " +
      "imagens. Bom começo: 40 m. Se se vir a troca, afasta-a. As pedras prontas não a usam: já são simples.",
  }),
  trocaSuave: P.numero(0, {
    grupo: "Ao longe",
    min: 0,
    max: 5,
    passo: 0.1,
    unidade: "s",
    rotulo: "Troca suave",
    dica:
      "Segundos que uma cópia demora a aparecer, a desaparecer ou a passar a imagem. 0 é de repente " +
      "(para imagem, nunca menos de 0,3 s). 0,5 já não se nota.",
  }),
};

/** Os níveis de detalhe das cópias de uma Dispersao. */
export class AoLonge {
  /**
   * @param {object} render
   * @param {{ verAte: number, imagemDesde: number, trocaSuave: number, sombra: boolean }} pedido
   * @param {Peca[] | null} pecas O que faz uma cópia, para a imagem. null: não leva imagem.
   * @param {string[]} cores As que as cópias podem ter.
   */
  constructor(render, { verAte, imagemDesde, trocaSuave, sombra }, pecas, cores) {
    /** @type {object} */
    this.render = render;
    /** @type {boolean} */
    this.sombra = sombra;
    /** @type {number} */
    this.fim = verAte > 0 ? verAte : Infinity;
    const comImagem = imagemDesde > 0 && imagemDesde < this.fim && !!pecas?.length;
    /** @type {number | null} */
    this.desde = comImagem ? imagemDesde : null;
    const segundos = comImagem ? Math.max(TROCA_MINIMA, trocaSuave) : trocaSuave;
    /** @type {number | null} Sem segundos, a troca é a de sempre. */
    this.suave = segundos > 0 ? segundos : null;
    /** @type {Map<object, object>} */
    this.feitos = new Map();
    /** @type {import("../r3d/impostor.js").Impostor | null} */
    this.impostor = null;
    /** @type {object | null} Os níveis da imagem: escondida ao perto, à vista ao longe. */
    this.daImagem = null;
    if (!comImagem) return;
    const lado = ladoPara(pecas, imagemDesde);
    this.impostor = criarImpostor(render, pecas, { lado, corDaCopia: corDoMeio(cores) });
  }

  /**
   * A malha de uma peça, com os níveis dela.
   * @param {object} geo
   */
  malhaDe(geo) {
    const { fim, desde, suave } = this;
    if (fim === Infinity && desde === null) return geo;
    let malha = this.feitos.get(geo);
    if (!malha) {
      const niveis =
        desde === null
          ? [{ malha: geo, ate: fim }]
          : [
              { malha: geo, ate: desde },
              // a sombra continua a ser a da malha
              { malha: geo, ate: fim, escondido: true },
            ];
      malha = this.render.lod(niveis, { suave });
      this.feitos.set(geo, malha);
    }
    return malha;
  }

  /**
   * A imagem de uma cópia, ou null se não a leva.
   * @param {number[]} sitio [x, y, z, escala]
   * @param {number} volta Radianos à volta de Y.
   * @param {string | null} cor
   * @returns {object | null}
   */
  criarImagem(sitio, volta, cor) {
    if (!this.impostor) return null;
    const { malha, material } = this.impostor;
    this.daImagem ??= this.render.lod(
      [
        { malha, ate: this.desde, escondido: true, sombra: false },
        { malha, ate: this.fim, imagem: true, sombra: false },
      ],
      { suave: this.suave },
    );
    const objeto = this.render.criar(this.daImagem, material, { sombra: false, ancora: sitio });
    objeto
      .pos(sitio[0], sitio[1], sitio[2])
      .rotacao([0, Math.sin(volta / 2), 0, Math.cos(volta / 2)])
      .escala(sitio[3]);
    if (cor) objeto.cor(cor);
    return objeto;
  }

  largar() {
    this.impostor?.apagar();
    this.impostor = null;
  }
}

/**
 * A média de várias cores, linear.
 * @param {string[]} cores
 */
function corDoMeio(cores) {
  const lineares = cores.map((cor) => corLinear(cor));
  const media = (qual) => lineares.reduce((soma, cor) => soma + cor[qual], 0) / cores.length;
  return [0, 1, 2].map((qual) => Math.max(0.01, media(qual)));
}

/**
 * Os pontos que chegam para a imagem não se ver desfocada quando aparece.
 * @param {Peca[]} pecas
 * @param {number} desde
 */
function ladoPara(pecas, desde) {
  let maior = 0;
  for (const { geo, matriz } of pecas) {
    const escala = Math.max(
      ...[0, 4, 8].map((i) => Math.hypot(matriz[i], matriz[i + 1], matriz[i + 2])),
    );
    const centro = Math.hypot(matriz[12], matriz[13], matriz[14]);
    let raio = 0;
    for (let i = 0; i < geo.posicao.length; i += 3) {
      raio = Math.max(raio, Math.hypot(geo.posicao[i], geo.posicao[i + 1], geo.posicao[i + 2]));
    }
    maior = Math.max(maior, centro + raio * escala);
  }
  const pontos = (maior * PONTOS_POR_METRO) / desde;
  return LADOS.find((lado) => lado >= pontos) ?? LADOS.at(-1);
}

/**
 * Uma peça para a fotografia.
 * @param {object} geo
 * @param {object} material
 * @param {ArrayLike<number>} matriz Da peça para a cópia.
 * @param {string | null} cor Do nó ou da tabela de materiais.
 * @param {boolean} tinge A cor muda de cópia para cópia.
 * @returns {Peca}
 */
export const pecaDaFoto = (geo, material, matriz, cor, tinge) => ({
  geo,
  material,
  matriz: Float32Array.from(matriz),
  cor: tinge || !cor ? null : corLinear(cor),
  tinge,
});
