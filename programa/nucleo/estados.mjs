// A árvore de animação vista de fora do jogo: o modelo que ela anima, e as animações e os ossos que ele tem.
import {
  animacoesDoGrafo,
  ossosDoGrafo,
} from "../../motores/GameEngine/motor/cena/estados-validar.js";
import { lerCabecalho } from "./materiais.mjs";

/** O primeiro Modelo de uma lista de nós, ou dentro deles. @param {object[]} nos @returns {object | null} */
function primeiroModelo(nos = []) {
  for (const no of nos) {
    if (no.tipo === "Modelo") return no;
    const dentro = primeiroModelo(no.filhos);
    if (dentro) return dentro;
  }
  return null;
}

/**
 * O nó Modelo que uma ArvoreDeAnimacao vai animar, se estiver no mesmo ficheiro.
 * @param {object | undefined} pai
 * @returns {object | null}
 */
export const modeloDaArvore = (pai) => (pai?.tipo === "Modelo" ? pai : primeiroModelo(pai?.filhos));

/**
 * O que um grafo pede e o modelo não tem.
 * @param {object} grafo
 * @param {string} caminho O do .glb.
 * @returns {string[]} Uma frase por cada coisa.
 */
export function faltasNoModelo(grafo, caminho) {
  const { animations = [], nodes = [] } = lerCabecalho(caminho);
  const animacoes = animations.map(({ name }, i) => name ?? `animacao${i}`);
  const ossos = new Set(nodes.map(({ name }) => name));
  const ha = animacoes.join(", ") || "nenhuma";
  return [
    ...animacoesDoGrafo(grafo)
      .filter((nome) => !animacoes.includes(nome))
      .map((nome) => `não tem a animação «${nome}» (tem: ${ha})`),
    ...ossosDoGrafo(grafo)
      .filter((nome) => !ossos.has(nome))
      .map((nome) => `não tem o osso «${nome}»`),
  ];
}
