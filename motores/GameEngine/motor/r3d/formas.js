// As formas de um modelo («shape keys» no Blender, «blend shapes» na Unreal, «morph targets» no glTF): um sorriso,
// um olho a fechar, uma barriga maior. Cada forma diz quanto anda cada vértice. A placa soma-as; cada cópia tem os seus pesos.
import { textura } from "../gl/gl.js";

/** Quantas formas de uma peça podem estar a mexer ao mesmo tempo. Com mais, ficam as de maior peso. */
export const FORMAS_AO_MESMO_TEMPO = 16;

/** Os números que cada cópia leva à placa: linha e peso de cada forma a mexer. */
export const NUMEROS_DAS_FORMAS = FORMAS_AO_MESMO_TEMPO * 2;

const MAIOR_LARGURA = 4096;
const PESO_MINIMO = 0.0005;

/**
 * @typedef {object} FormasDaMalha
 * @property {number} quantas
 * @property {Float32Array} posicao Quanto anda cada vértice, forma a forma: x, y, z.
 * @property {Float32Array} normal Quanto muda a normal de cada vértice, pela mesma ordem.
 */

/**
 * As formas de uma parte de uma malha do glTF.
 * @param {{ POSITION?: number, NORMAL?: number }[]} alvos
 * @param {{ posicao: Float32Array, normal: Float32Array, indices: Uint32Array }} geo A malha sem formas.
 * @param {(leitor: number) => ArrayLike<number>} ler Lê um accessor.
 * @param {(posicao: Float32Array, indices: Uint32Array) => Float32Array} fazerNormais
 * @returns {FormasDaMalha}
 */
export function lerFormas(alvos, geo, ler, fazerNormais) {
  const numeros = geo.posicao.length;
  const posicao = new Float32Array(alvos.length * numeros);
  const normal = new Float32Array(alvos.length * numeros);
  let lisas = null;
  alvos.forEach((alvo, qual) => {
    const de = qual * numeros;
    if (alvo.POSITION !== undefined) posicao.set(ler(alvo.POSITION), de);
    if (alvo.NORMAL !== undefined) {
      normal.set(ler(alvo.NORMAL), de);
      return;
    }
    // o ficheiro não traz as normais desta forma: a diferença entre as da malha mexida e as da malha parada
    lisas ??= fazerNormais(geo.posicao, geo.indices);
    const mexida = geo.posicao.map((valor, i) => valor + posicao[de + i]);
    fazerNormais(mexida, geo.indices).forEach((valor, i) => (normal[de + i] = valor - lisas[i]));
  });
  return { quantas: alvos.length, posicao, normal };
}

/**
 * Os nomes das formas de uma malha e o peso com que começam.
 * @param {object} malha Como está escrita no glTF.
 * @returns {{ nomes: string[], pesos: number[] } | null}
 */
export function nomesDasFormas(malha) {
  const quantas = Math.max(0, ...malha.primitives.map(({ targets }) => targets?.length ?? 0));
  if (!quantas) return null;
  const escritos = malha.extras?.targetNames ?? [];
  const nomes = Array.from({ length: quantas }, (_, i) => escritos[i] ?? `forma${i + 1}`);
  return { nomes, pesos: nomes.map((_, i) => malha.weights?.[i] ?? 0) };
}

/** Quantas linhas da imagem ocupa cada forma, e a largura dela. @param {number} vertices */
function tamanhoDaImagem(vertices) {
  const largura = Math.min(MAIOR_LARGURA, vertices * 2);
  return { largura, linhas: Math.ceil((vertices * 2) / largura) };
}

/**
 * A imagem que a placa lê: por cada vértice de cada forma, quanto anda e quanto muda a normal.
 * @param {WebGL2RenderingContext} gl
 * @param {FormasDaMalha} formas
 * @returns {WebGLTexture}
 */
export function imagemDasFormas(gl, { quantas, posicao, normal }) {
  const vertices = posicao.length / 3 / quantas;
  const { largura, linhas } = tamanhoDaImagem(vertices);
  const altura = linhas * quantas;
  if (altura > gl.getParameter(gl.MAX_TEXTURE_SIZE)) {
    throw new Error(`${quantas} formas numa malha com ${vertices} vértices não cabem na placa`);
  }
  const dados = new Float32Array(largura * altura * 4);
  for (let qual = 0; qual < quantas; qual++) {
    for (let vertice = 0; vertice < vertices; vertice++) {
      const de = (qual * vertices + vertice) * 3;
      const para = (qual * linhas * largura + vertice * 2) * 4;
      dados.set(posicao.subarray(de, de + 3), para);
      dados.set(normal.subarray(de, de + 3), para + 4);
    }
  }
  const { t } = textura(gl, null, { largura, altura, formato: gl.RGBA16F, filtro: "nearest" });
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, largura, altura, gl.RGBA, gl.FLOAT, dados);
  return t;
}

/**
 * Escreve as formas a mexer como a placa as lê: a linha onde cada uma começa na imagem, e o peso.
 * @param {ArrayLike<number>} pesos Um por forma.
 * @param {number} vertices Da malha.
 * @param {Float32Array} saida NUMEROS_DAS_FORMAS números.
 */
export function escreverPesos(pesos, vertices, saida) {
  let ativas = [];
  for (let i = 0; i < pesos.length; i++) if (Math.abs(pesos[i]) > PESO_MINIMO) ativas.push(i);
  if (ativas.length > FORMAS_AO_MESMO_TEMPO) {
    ativas.sort((uma, outra) => Math.abs(pesos[outra]) - Math.abs(pesos[uma]));
    ativas = ativas.slice(0, FORMAS_AO_MESMO_TEMPO);
  }
  const { linhas } = tamanhoDaImagem(vertices);
  saida.fill(0);
  ativas.forEach((qual, i) => {
    saida[i * 2] = qual * linhas;
    saida[i * 2 + 1] = pesos[qual];
  });
}

/**
 * A malha com as formas já somadas, para quem a quer no processador (exportar uma imagem, por exemplo).
 * @param {{ posicao: Float32Array, normal?: Float32Array, formas: FormasDaMalha }} geo
 * @param {Float32Array} escritos O que escreverPesos() deixou.
 */
export function comFormas(geo, escritos) {
  const { posicao, normal, formas } = geo;
  const { linhas } = tamanhoDaImagem(posicao.length / 3);
  const juntas = { ...geo, posicao: posicao.slice(), normal: normal?.slice() };
  for (let i = 0; i < escritos.length && escritos[i + 1]; i += 2) {
    const de = (escritos[i] / linhas) * posicao.length;
    const peso = escritos[i + 1];
    for (let k = 0; k < posicao.length; k++) {
      juntas.posicao[k] += formas.posicao[de + k] * peso;
      if (normal) juntas.normal[k] += formas.normal[de + k] * peso;
    }
  }
  return juntas;
}

/** O pedaço do shader dos vértices que soma as formas. Os pesos vêm no fim da linha dos ossos de cada cópia. */
export const VS_FORMAS = `
#ifdef FORMAS
uniform highp sampler2D uFormas;
void somarForma(ivec2 sitio, vec2 forma, inout vec3 p, inout vec3 n){
  sitio.y += int(forma.x);
  p += texelFetch(uFormas, sitio, 0).xyz * forma.y;
  n += texelFetch(uFormas, sitio + ivec2(1, 0), 0).xyz * forma.y;
}
void somarFormas(inout vec3 p, inout vec3 n){
  int largura = textureSize(uFormas, 0).x, aqui = gl_VertexID * 2;
  int pesos = textureSize(uOssos, 0).x - ${FORMAS_AO_MESMO_TEMPO / 2};
  ivec2 sitio = ivec2(aqui % largura, aqui / largura);
  for (int k = 0; k < ${FORMAS_AO_MESMO_TEMPO / 2}; k++) {
    vec4 par = texelFetch(uOssos, ivec2(pesos + k, gl_InstanceID), 0); // linha, peso, linha, peso
    if (par.y == 0.0) return;
    somarForma(sitio, par.xy, p, n);
    if (par.w == 0.0) return;
    somarForma(sitio, par.zw, p, n);
  }
}
#endif
`;
