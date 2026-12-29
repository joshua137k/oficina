// Colar uma imagem ao que já lá está: corta os triângulos de uma malha pela caixa do decalque.
// Só contas, sem placa gráfica.

/** Posição e normal de cada vértice de um pedaço. */
const NUMEROS = 6;

/** O que se vai juntando, em metros e no espaço do decalque. */
export class Pedacos {
  /** @type {number[]} */
  posicao = [];
  /** @type {number[]} */
  normal = [];
  /** @type {number[]} */
  uv = [];
  /** @type {number[]} */
  indices = [];
}

/**
 * Corta um polígono por um lado da caixa.
 * @param {number[]} poligono Vértices seguidos, com NUMEROS números cada um.
 * @param {number} eixo
 * @param {number} sentido 1 ou -1.
 * @param {number} limite
 * @returns {number[]}
 */
function cortar(poligono, eixo, sentido, limite) {
  const fica = [];
  const quantos = poligono.length;
  for (let este = 0; este < quantos; este += NUMEROS) {
    const outro = (este + NUMEROS) % quantos;
    const daqui = limite - poligono[este + eixo] * sentido;
    const dali = limite - poligono[outro + eixo] * sentido;
    if (daqui >= 0) for (let i = 0; i < NUMEROS; i++) fica.push(poligono[este + i]);
    if (daqui >= 0 === dali >= 0) continue;
    const parte = daqui / (daqui - dali);
    for (let i = 0; i < NUMEROS; i++) {
      fica.push(poligono[este + i] + (poligono[outro + i] - poligono[este + i]) * parte);
    }
  }
  return fica;
}

/**
 * A matriz que leva as normais: a dos cofatores, que acerta com escalas diferentes em cada eixo.
 * @param {ArrayLike<number>} m
 * @returns {{ matriz: number[], lado: number }} lado: -1 se a malha está virada ao espelho.
 */
function paraNormais(m) {
  const [a, b, c, , d, e, f, , g, h, i] = m;
  const matriz = [
    e * i - f * h,
    f * g - d * i,
    d * h - e * g,
    c * h - b * i,
    a * i - c * g,
    b * g - a * h,
    b * f - c * e,
    c * d - a * f,
    a * e - b * d,
  ];
  const lado = Math.sign(a * matriz[0] + b * matriz[1] + c * matriz[2]) || 1;
  return { matriz: matriz.map((valor) => valor * lado), lado };
}

/**
 * Junta a «pedacos» o que uma malha tem dentro da caixa, virado para cima (+Y do decalque).
 * A imagem fica deitada: a largura dela em X, a altura em Z.
 * @param {Pedacos} pedacos
 * @param {{ posicao: ArrayLike<number>, normal?: ArrayLike<number>, indices: ArrayLike<number> }} geo
 * @param {ArrayLike<number>} matriz Da malha para o decalque.
 * @param {number[]} meio Meio tamanho da caixa.
 * @param {number} cosseno O menor cosseno entre a superfície e o +Y que ainda leva a imagem.
 */
export function colarMalha(pedacos, geo, matriz, meio, cosseno) {
  const { posicao, normal, indices } = geo;
  const { matriz: deNormais, lado } = paraNormais(matriz);
  const nos = new Float32Array(posicao.length);
  for (let i = 0; i < posicao.length; i += 3) {
    for (let eixo = 0; eixo < 3; eixo++) {
      nos[i + eixo] =
        matriz[eixo] * posicao[i] +
        matriz[4 + eixo] * posicao[i + 1] +
        matriz[8 + eixo] * posicao[i + 2] +
        matriz[12 + eixo];
    }
  }
  const foraDaCaixa = (uma, duas, tres) => {
    for (let eixo = 0; eixo < 3; eixo++) {
      const [x, y, z] = [nos[uma + eixo], nos[duas + eixo], nos[tres + eixo]];
      const limite = meio[eixo];
      if ((x > limite && y > limite && z > limite) || (x < -limite && y < -limite && z < -limite))
        return true;
    }
    return false;
  };
  for (let i = 0; i < indices.length; i += 3) {
    const uma = indices[i] * 3;
    const duas = indices[lado > 0 ? i + 1 : i + 2] * 3;
    const tres = indices[lado > 0 ? i + 2 : i + 1] * 3;
    if (foraDaCaixa(uma, duas, tres)) continue;
    const face = normalDaFace(nos, uma, duas, tres);
    if (!face || face[1] < cosseno) continue;
    let poligono = [];
    for (const vertice of [uma, duas, tres]) {
      const doVertice = normal ? rodar(deNormais, normal, vertice) : face;
      poligono.push(nos[vertice], nos[vertice + 1], nos[vertice + 2], ...doVertice);
    }
    for (let eixo = 0; eixo < 3 && poligono.length; eixo++) {
      poligono = cortar(poligono, eixo, 1, meio[eixo]);
      if (poligono.length) poligono = cortar(poligono, eixo, -1, meio[eixo]);
    }
    if (poligono.length >= 3 * NUMEROS) guardar(pedacos, poligono, meio);
  }
}

/** @param {Float32Array} nos @param {number} uma @param {number} duas @param {number} tres */
function normalDaFace(nos, uma, duas, tres) {
  const [ax, ay, az] = [0, 1, 2].map((eixo) => nos[duas + eixo] - nos[uma + eixo]);
  const [bx, by, bz] = [0, 1, 2].map((eixo) => nos[tres + eixo] - nos[uma + eixo]);
  const face = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
  const comprimento = Math.hypot(...face);
  return comprimento > 1e-12 ? face.map((valor) => valor / comprimento) : null;
}

/** @param {number[]} matriz @param {ArrayLike<number>} normal @param {number} onde */
function rodar(matriz, normal, onde) {
  const [x, y, z] = [normal[onde], normal[onde + 1], normal[onde + 2]];
  const rodada = [0, 1, 2].map(
    (eixo) => matriz[eixo] * x + matriz[3 + eixo] * y + matriz[6 + eixo] * z,
  );
  const comprimento = Math.hypot(...rodada) || 1;
  return rodada.map((valor) => valor / comprimento);
}

/** Um polígono cortado passa a triângulos em leque. @param {Pedacos} pedacos @param {number[]} poligono @param {number[]} meio */
function guardar(pedacos, poligono, meio) {
  const primeiro = pedacos.posicao.length / 3;
  const quantos = poligono.length / NUMEROS;
  for (let i = 0; i < poligono.length; i += NUMEROS) {
    const [x, y, z, nx, ny, nz] = poligono.slice(i, i + NUMEROS);
    pedacos.posicao.push(x, y, z);
    pedacos.normal.push(nx, ny, nz);
    pedacos.uv.push(0.5 + x / (2 * meio[0]), 0.5 + z / (2 * meio[2]));
  }
  for (let i = 1; i < quantos - 1; i++) {
    pedacos.indices.push(primeiro, primeiro + i, primeiro + i + 1);
  }
}
