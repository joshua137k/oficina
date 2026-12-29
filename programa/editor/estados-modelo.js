// O boneco de uma árvore de animação: o Modelo que ela anima e o Personagem de onde vem a velocidade.
import { infoDe, valorDe } from "./estado.js";

/**
 * O primeiro nó Modelo dentro de outro.
 * @param {object} documento
 * @param {object} no
 * @returns {object | null}
 */
function modeloDentroDe(documento, no) {
  if (infoDe(no).tipo === "Modelo") return no;
  for (const filho of documento.filhosDe(no) ?? []) {
    const modelo = modeloDentroDe(documento, filho);
    if (modelo) return modelo;
  }
  return null;
}

/** O Modelo que uma árvore anima. @param {object} documento @param {object} no @returns {object | null} */
export function modeloDaArvore(documento, no) {
  const pedido = valorDe(no, "modelo");
  if (pedido) return documento.seguir(no._id, pedido) ?? null;
  const pai = documento.paiDe(no._id);
  return pai ? modeloDentroDe(documento, pai) : null;
}

/** A que velocidade anda o Personagem onde a árvore está. @param {object} documento @param {object} no */
export function passoDoPersonagem(documento, no) {
  for (let pai = documento.paiDe(no._id); pai; pai = documento.paiDe(pai._id)) {
    if (infoDe(pai).tipo !== "Personagem") continue;
    return { velocidade: valorDe(pai, "velocidade"), corrida: valorDe(pai, "corrida") };
  }
  return undefined;
}
