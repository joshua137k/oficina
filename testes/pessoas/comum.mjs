// O que as provas das pessoas partilham: a cena vazia, a espera pelos programas e a leitura da luz.
import { criarNo } from "../jogo-de-prova.mjs";

export const PRETO = "#000000";
/**
 * Uma câmara sem perspetiva, de frente, e o sol na direção pedida.
 * @param {string} qualidade
 * @param {number[]} rotDoSol
 * @param {object} [sol]
 */
export const cenario = (qualidade, rotDoSol, sol = {}) => [
  criarNo("Ambiente", "Ar", {
    qualidade,
    ceu: "cor",
    horizonte: PRETO,
    luzCeu: PRETO,
    luzChao: PRETO,
    halo: 0,
    vinheta: 0,
  }),
  criarNo("Sol", "Sol", { rot: rotDoSol, cor: "#ffffff", area: 6, ...sol }),
  criarNo("Camara", "Camara", { pos: [0, 0, 5], ortografica: 2.6 }),
];
export const DO_LADO = [0, -90, 0];
export const POR_TRAS = [0, 180, 0];

/**
 * A cor de um ponto do mundo, em luz (sem a curva do ecrã).
 * @param {object} pagina
 * @param {object} imagem
 * @param {number[]} ponto
 */
export async function luzEm(pagina, imagem, ponto) {
  const [x, y] = await pagina.avaliar(
    `(({ x, y }) => [Math.round(x), Math.round(y)])(render.projetar(${JSON.stringify(ponto)}, {}))`,
  );
  return imagem.cor(x, y).map((valor) => (valor / 255) ** 2.2);
}

/** Espera que os programas novos fiquem prontos: compilam ao lado e só entram todos juntos. @param {object} pagina */
export async function assentar(pagina) {
  await pagina.avaliar(`(async () => {
    do await quadros(4); while (render._aCompilar || render._variante !== render._varianteCerta());
    await quadros(5);
  })()`);
}

export const redondo = (valor, casas = 3) => +valor.toFixed(casas);
export const fio = (valores) => valores.map((valor) => redondo(valor));

/**
 * Um .gltf com uma malha só.
 * @param {{ posicao: Float32Array, normal: Float32Array, uv: Float32Array, indices: Uint32Array }} malha
 * @param {object} material
 */
export function fazerModelo(malha, material) {
  const listas = [malha.posicao, malha.normal, malha.uv, malha.indices];
  const buffers = listas.map(({ buffer, byteLength }) => ({
    byteLength,
    uri: `data:application/octet-stream;base64,${Buffer.from(buffer).toString("base64")}`,
  }));
  const tipos = ["VEC3", "VEC3", "VEC2", "SCALAR"];
  const quantos = [3, 3, 2, 1];
  return JSON.stringify({
    asset: { version: "2.0" },
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [
      {
        primitives: [
          { attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 },
        ],
      },
    ],
    accessors: listas.map((lista, i) => ({
      bufferView: i,
      componentType: i === 3 ? 5125 : 5126,
      count: lista.length / quantos[i],
      type: tipos[i],
    })),
    bufferViews: buffers.map(({ byteLength }, buffer) => ({ buffer, byteLength })),
    buffers,
    materials: [material],
  });
}
