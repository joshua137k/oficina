// Uma árvore de animação já feita, a partir dos nomes das animações do modelo: parado, andar, correr, saltar e trepar.

/** Como se costumam chamar as animações, em português e em inglês. */
const NOMES = {
  parado: /^(parado|idle|descanso|respirar)|idle/i,
  andar: /^(andar|walk|caminhar)|walk/i,
  correr: /^(correr|run|sprint)|run|sprint/i,
  saltar: /^(saltar|jump|salto)|jump/i,
  trepar: /^(trepar|climb|escalar)|climb|ladder/i,
};

/**
 * A animação de um modelo que serve para uma coisa.
 * @param {"parado" | "andar" | "correr" | "saltar" | "trepar"} qual
 * @param {string[]} animacoes As que o modelo tem.
 * @returns {string | null}
 */
export const acharAnimacao = (qual, animacoes) =>
  animacoes.find((nome) => NOMES[qual].test(nome)) ?? null;

/**
 * Um grafo que já anda, salta e trepa com as animações que houver.
 * @param {string[]} animacoes As que o modelo tem.
 * @param {{ velocidade?: number, corrida?: number }} [passo] Metros por segundo a andar, e quantas vezes mais a correr.
 * @returns {object | null} null se o modelo não tem animações.
 */
export function grafoPronto(animacoes, { velocidade = 3.2, corrida = 1.7 } = {}) {
  if (!animacoes.length) return null;
  const [parado, andar, correr, saltar, trepar] = Object.keys(NOMES).map((qual) =>
    acharAnimacao(qual, animacoes),
  );
  const pontos = [
    { em: 0, anim: parado },
    { em: velocidade, anim: andar },
    { em: +(velocidade * corrida).toFixed(2), anim: correr },
  ].filter(({ anim }) => anim);
  const [primeiro] = pontos;
  const estados = {
    chao:
      pontos.length > 1
        ? { mistura: "velocidade", pontos }
        : { anim: primeiro?.anim ?? animacoes[0] },
  };
  const passagens = [];
  if (trepar) {
    estados.escada = { anim: trepar };
    passagens.push(
      { de: "*", para: "escada", quando: "trepa" },
      { de: "escada", para: "chao", quando: "nao trepa" },
    );
  }
  if (saltar) {
    estados.ar = { anim: saltar, ciclo: false };
    passagens.push(
      { de: "chao", para: "ar", quando: "nao noChao", fade: 0.1 },
      { de: "ar", para: "chao", quando: "noChao", fade: 0.15 },
    );
  }
  return { valores: {}, camadas: [{ nome: "Corpo", inicial: "chao", estados, passagens }] };
}
