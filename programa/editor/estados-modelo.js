// O que uma árvore de animação anima, visto do editor, e o Personagem de onde vem a velocidade.
import { infoDe, valorDe } from "./estado.js";

/** Os tipos que se podem animar, pela ordem em que a árvore os procura (estados-alvos.js, no motor). */
const TIPOS = ["Modelo", "SpriteAnimado2D", "Animador"];

/** O nome de cada um nas frases do painel. */
export const NOME_DO_ALVO = { Modelo: "modelo", SpriteAnimado2D: "sprite", Animador: "animador" };

/**
 * O que há para animar num nó e dentro dele.
 * @param {object} documento
 * @param {object} pai
 * @returns {object | null}
 */
function procurar(documento, pai) {
  let achado = null;
  let ordem = TIPOS.length;
  const ver = (no) => {
    const dele = TIPOS.indexOf(infoDe(no).tipo);
    if (dele >= 0 && dele < ordem) {
      achado = no;
      ordem = dele;
    }
    for (const filho of documento.filhosDe(no) ?? []) {
      if (ordem === 0) return;
      ver(filho);
    }
  };
  ver(pai);
  return achado;
}

/**
 * O nó que uma árvore anima: um Modelo, um SpriteAnimado2D ou um Animador.
 * @param {object} documento
 * @param {object} no A ArvoreDeAnimacao.
 * @returns {object | null}
 */
export function alvoDaArvore(documento, no) {
  const pedido = valorDe(no, "modelo");
  if (!pedido) {
    const pai = documento.paiDe(no._id);
    return pai ? procurar(documento, pai) : null;
  }
  const alvo = documento.seguir(no._id, pedido);
  return alvo && TIPOS.includes(infoDe(alvo).tipo) ? alvo : null;
}

/**
 * As animações de um SpriteAnimado2D ou de um Animador, e se cada uma repete.
 * Estão na cena: não é preciso ler ficheiros.
 * @param {object} no
 * @returns {Record<string, boolean>}
 */
export function repeticoesDe(no) {
  const animacoes = valorDe(no, "animacoes") ?? {};
  const eSprite = infoDe(no).tipo === "SpriteAnimado2D";
  /** @param {{ repetir?: boolean, ciclo?: string }} animacao */
  const repete = ({ repetir = true, ciclo = "nao" }) => (eSprite ? repetir : ciclo !== "nao");
  return Object.fromEntries(
    Object.entries(animacoes).map(([nome, animacao]) => [nome, repete(animacao)]),
  );
}

/**
 * A que velocidades anda o Personagem onde a árvore está. Um Personagem2D só tem uma: a andar vai a metade.
 * @param {object} documento
 * @param {object} no
 */
export function passoDoPersonagem(documento, no) {
  for (let pai = documento.paiDe(no._id); pai; pai = documento.paiDe(pai._id)) {
    const { tipo } = infoDe(pai);
    if (tipo === "Personagem") {
      return { velocidade: valorDe(pai, "velocidade"), corrida: valorDe(pai, "corrida") };
    }
    if (tipo === "Personagem2D") return { velocidade: valorDe(pai, "velocidade") / 2, corrida: 2 };
  }
  return undefined;
}
