// O que os Sprite partilham no desenho: os retângulos dos quadros, as texturas e os materiais.
// Sprites iguais recebem a mesma malha e o mesmo material: saem numa só chamada de desenho.
import { cacheDe } from "./materiais.js";

/** Sem luz: a imagem sai com as cores dela. O brilho negativo tira também o reflexo. */
const SEM_LUZ =
  "void superficie(inout Superficie s){ s.emissivo += s.cor; s.cor = vec3(0.0); s.brilho = -1.0; }";
/** Com transparência, o recorte conta com a opacidade da peça: só tira o que é mesmo invisível. */
const QUASE_NADA = 0.004;

/** @type {WeakMap<object, number>} Um número para cada imagem, para as chaves. */
const numeros = new WeakMap();
let ultimo = 0;
/** @param {object} imagem */
function numeroDe(imagem) {
  if (!numeros.has(imagem)) numeros.set(imagem, ++ultimo);
  return numeros.get(imagem);
}

/**
 * O retângulo de um quadro, virado para +Z, com o ponto de apoio na origem. Mede 1 por 1: o tamanho é a escala.
 * O espelho troca as coordenadas da imagem e não a escala: assim o mapa de normais continua certo sozinho.
 * @param {object} render
 * @param {object} quadro
 * @param {{ width: number, height: number }} quadro.imagem
 * @param {number} quadro.colunas
 * @param {number} quadro.linhas
 * @param {number} quadro.qual A contar de 0, da esquerda para a direita e de cima para baixo.
 * @param {number[]} quadro.apoio Em partes da imagem, de cima e da esquerda.
 * @param {boolean} quadro.espelharH
 * @param {boolean} quadro.espelharV
 * @param {boolean} quadro.pixelArt
 * @returns {object} A geometria, sempre a mesma para os mesmos valores.
 */
export function malhaDoQuadro(render, quadro) {
  const { imagem, colunas, linhas, qual, apoio, espelharH, espelharV, pixelArt } = quadro;
  const { malhas } = cacheDe(render);
  // para a borda não ir buscar cor ao quadro do lado: meio píxel com o filtro suave
  const dentro = pixelArt ? 0.01 : 0.5;
  const dentroU = dentro / imagem.width;
  const dentroV = dentro / imagem.height;
  const chave = [
    "sprite",
    colunas,
    linhas,
    qual,
    apoio,
    espelharH,
    espelharV,
    dentroU,
    dentroV,
  ].join("|");
  if (malhas.has(chave)) return malhas.get(chave);
  const coluna = qual % colunas;
  const linha = Math.floor(qual / colunas) % linhas;
  let [esquerda, direita] = [coluna / colunas + dentroU, (coluna + 1) / colunas - dentroU];
  let [cima, baixo] = [linha / linhas + dentroV, (linha + 1) / linhas - dentroV];
  if (espelharH) [esquerda, direita] = [direita, esquerda];
  if (espelharV) [cima, baixo] = [baixo, cima];
  const desdeX = espelharH ? apoio[0] - 1 : -apoio[0];
  const desdeY = espelharV ? -apoio[1] : apoio[1] - 1;
  const baixoEsquerda = [desdeX, desdeY, 0];
  const baixoDireita = [desdeX + 1, desdeY, 0];
  const cimaDireita = [desdeX + 1, desdeY + 1, 0];
  const cimaEsquerda = [desdeX, desdeY + 1, 0];
  const geo = {
    posicao: new Float32Array([...baixoEsquerda, ...baixoDireita, ...cimaDireita, ...cimaEsquerda]),
    normal: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
    uv: new Float32Array([esquerda, baixo, direita, baixo, direita, cima, esquerda, cima]),
    indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
    limites: { min: baixoEsquerda, max: cimaDireita },
  };
  malhas.set(chave, geo);
  return geo;
}

/**
 * A textura de um sprite: não se repete, e em pixel art não se mistura.
 * @param {object} render
 * @param {object} imagem
 * @param {boolean} pixelArt
 * @param {boolean} dados Um mapa de normais não é uma cor.
 */
function texturaDoSprite(render, imagem, pixelArt, dados) {
  const { materiais } = cacheDe(render);
  const chave = ["textura do sprite", numeroDe(imagem), pixelArt, dados].join("|");
  if (!materiais.has(chave)) {
    const filtro = pixelArt ? "nearest" : "linear";
    materiais.set(chave, render.textura(imagem, { repetir: false, filtro, dados, anisotropia: 4 }));
  }
  return materiais.get(chave);
}

/**
 * O material de um sprite. Com os mesmos valores é sempre o mesmo.
 * @param {object} render
 * @param {object} aspeto
 * @param {object} aspeto.imagem
 * @param {object | null} aspeto.normais
 * @param {number} aspeto.forcaNormais
 * @param {boolean} aspeto.pixelArt
 * @param {boolean} aspeto.comLuz
 * @param {number} aspeto.corte
 * @param {boolean} aspeto.transparente
 * @param {boolean} aspeto.duplaFace
 */
export function materialDoSprite(render, aspeto) {
  const { imagem, forcaNormais, pixelArt, comLuz, corte, duplaFace } = aspeto;
  const transparente = aspeto.transparente || !(corte > 0);
  const normais = comLuz ? aspeto.normais : null;
  const { materiais } = cacheDe(render);
  const chave = [
    "sprite",
    numeroDe(imagem),
    normais ? `${numeroDe(normais)}x${forcaNormais}` : "",
    [pixelArt, comLuz, transparente ? "t" : corte, duplaFace],
  ].join("|");
  if (!materiais.has(chave)) {
    const material = render.material({
      textura: texturaDoSprite(render, imagem, pixelArt, false),
      normais: normais ? texturaDoSprite(render, normais, pixelArt, true) : null,
      forcaNormais,
      brilho: 0,
      corte: transparente ? QUASE_NADA : corte,
      transparente,
      duplaFace,
      superficie: comLuz ? null : SEM_LUZ,
    });
    material.semDecalque = true; // um decalque pintava o retângulo todo, até onde a imagem é vazia
    materiais.set(chave, material);
  }
  return materiais.get(chave);
}
