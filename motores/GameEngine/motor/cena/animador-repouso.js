// O repouso de um Animador: como estavam as propriedades antes de as animações lhes mexerem.
// Com uma ArvoreDeAnimacao, um estado que não mexe no braço devolve-o ao sítio, em vez de o deixar como o estado
// anterior o pôs. É o modo «deterministic» do AnimationTree do Godot.
import { lerProp, porProp } from "./animador.js";

/**
 * @typedef {object} EmRepouso Uma propriedade e o valor dela em repouso, na forma de uma pista com uma só chave.
 * @property {string} no O caminho a partir do Animador.
 * @property {string} prop
 * @property {{ t: number, v: unknown }[]} chaves
 */

/**
 * Guarda o valor de agora de tudo o que estas animações mudam. O que já estava guardado fica.
 * @param {import("./animador.js").Animador} animador
 * @param {string[]} nomes
 */
export function guardarRepouso(animador, nomes) {
  const pistas = nomes.flatMap((nome) => animador.animacoes[nome]?.pistas ?? []);
  for (const { no, prop, tipo = "prop", chaves } of pistas) {
    const chave = `${no}|prop|${prop}`;
    if (tipo !== "prop" || !chaves?.length || animador._repouso.has(chave)) continue;
    const alvo = animador.obter(no);
    const valor = alvo && lerProp(alvo, prop);
    if (valor === undefined || valor === null) continue;
    animador._repouso.set(chave, { no, prop, chaves: [{ t: 0, v: structuredClone(valor) }] });
  }
}

/**
 * As partes de uma camada que não mexem numa propriedade contam com o valor dela em repouso.
 * @param {Map<string, { k: string, no: string, prop: string, fontes: [number, object][] }>} pistas As da camada.
 * @param {Map<string, EmRepouso>} repouso
 * @param {number} quantas As partes da camada: uma, ou as da mistura.
 */
export function juntarRepouso(pistas, repouso, quantas) {
  for (const [chave, parada] of repouso) {
    if (!pistas.has(chave)) {
      pistas.set(chave, { k: chave, no: parada.no, prop: parada.prop, fontes: [] });
    }
    const { fontes } = pistas.get(chave);
    const com = new Set(fontes.map(([parte]) => parte));
    for (let parte = 0; parte < quantas; parte++) if (!com.has(parte)) fontes.push([parte, parada]);
  }
}

/**
 * Volta a pôr tudo em repouso e esquece-o. É como o editor acaba uma experiência.
 * @param {import("./animador.js").Animador} animador
 */
export function reporRepouso(animador) {
  for (const { no, prop, chaves } of animador._repouso.values()) {
    const alvo = animador.obter(no);
    if (alvo) porProp(alvo, prop, chaves[0].v);
  }
  animador._repouso.clear();
}

/**
 * O valor da cena mudou durante a experiência (alguém mexeu no Inspetor): é esse que passa a ser o de repouso.
 * @param {import("./animador.js").Animador} animador
 * @param {object} alvo
 * @param {string} prop
 * @param {unknown} valor
 */
export function acertarRepouso(animador, alvo, prop, valor) {
  for (const parada of animador._repouso.values()) {
    if (parada.prop === prop && animador.obter(parada.no) === alvo) {
      parada.chaves[0].v = structuredClone(valor);
    }
  }
}
