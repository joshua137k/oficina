// A árvore de animação vista de fora do jogo: o que ela anima, e as animações e os ossos que isso tem.
import {
  animacoesDoGrafo,
  ossosDoGrafo,
} from "../../motores/GameEngine/motor/cena/estados-validar.js";
import { lerCabecalho } from "./materiais.mjs";

/** O que uma ArvoreDeAnimacao anima, pela ordem em que ela o procura. */
export const TIPOS_ANIMADOS = ["Modelo", "SpriteAnimado2D", "Animador"];

/**
 * O nó que uma ArvoreDeAnimacao vai animar, se estiver no mesmo ficheiro.
 * @param {object | undefined} pai
 * @returns {{ alvo: object | null, certo: boolean }} certo: false se há outras cenas lá dentro, que não se leram.
 */
export function alvoDaArvore(pai) {
  let alvo = null;
  let ordem = TIPOS_ANIMADOS.length;
  let certo = true;
  /** @param {object} no */
  const ver = (no) => {
    if (no.cena) certo = false;
    const dele = TIPOS_ANIMADOS.indexOf(no.tipo);
    if (dele >= 0 && dele < ordem) {
      alvo = no;
      ordem = dele;
    }
    no.filhos?.forEach(ver);
  };
  if (pai) ver(pai);
  return { alvo, certo: certo || ordem === 0 };
}

/**
 * O que um grafo pede a um SpriteAnimado2D ou a um Animador e ele não tem.
 * @param {object} grafo
 * @param {{ nome: string, tipo: string, props?: { animacoes?: object } }} alvo
 * @returns {string[]} Uma frase por cada coisa.
 */
export function faltasNoAlvo(grafo, { nome: quem, tipo, props }) {
  const ha = Object.keys(props?.animacoes ?? {});
  const faltas = animacoesDoGrafo(grafo)
    .filter((nome) => !ha.includes(nome))
    .map((nome) => `«${quem}» não tem a animação «${nome}» (tem: ${ha.join(", ") || "nenhuma"})`);
  const aMais = (grafo.camadas ?? []).slice(1).map(({ nome }) => `«${nome}»`);
  if (aMais.length) {
    faltas.push(
      `${aMais.join(", ")}: só um Modelo tem ossos para camadas, e «${quem}» é um ${tipo}. ` +
        "Usa outra ArvoreDeAnimacao com outro Animador",
    );
  }
  return faltas;
}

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
