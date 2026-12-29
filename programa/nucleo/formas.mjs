// A propriedade «formas» de um Modelo: { "nome da forma": peso }. São as «shape keys» do Blender.
import { lerCabecalho } from "./materiais.mjs";

/**
 * Diz o que está mal nos pesos, ou "".
 * @param {unknown} pesos
 * @returns {string}
 */
export function erroNasFormas(pesos) {
  if (!pesos || typeof pesos !== "object" || Array.isArray(pesos)) {
    return "tem de ser { nome da forma: peso, de 0 a 1 }";
  }
  const mau = Object.entries(pesos).find(([, peso]) => !Number.isFinite(peso));
  return mau ? `«${mau[0]}» tem de ser um número (0 não se vê, 1 vê-se toda)` : "";
}

/**
 * Os nomes das formas de um modelo, como o motor lhes chama (motor/r3d/formas.js).
 * @param {string} caminho
 * @returns {string[]}
 */
export function formasDoGlb(caminho) {
  const nomes = (lerCabecalho(caminho).meshes ?? []).flatMap((malha) => {
    const quantas = Math.max(0, ...malha.primitives.map(({ targets }) => targets?.length ?? 0));
    const escritos = malha.extras?.targetNames ?? [];
    return Array.from({ length: quantas }, (_, i) => escritos[i] ?? `forma${i + 1}`);
  });
  return [...new Set(nomes)];
}
