// Os nós que vêm de outra cena, vistos na cena que a usa. No editor mexe-se neles como nos outros,
// mas o que muda fica escrito em «mudancas» da cópia: o ficheiro da outra cena não muda.
import { comMudanca, filhosMontados, seguirMontado } from "./mudancas.js";

/** @typedef {import("./mudancas.js").No} No */
/** @typedef {import("./mudancas.js").LerRaiz} LerRaiz */
/**
 * O nó que os painéis recebem. É como os outros, e ainda diz de onde vem.
 * original: como está na cena dele; montado: já com o que esta cópia muda.
 * @typedef {{ _id: string, deDentro: true, copia: No, caminho: string }} DeOndeVem
 * @typedef {No & DeOndeVem & { original: No, montado: No, mudado: boolean }} NoDeDentro
 */

const SEPARADOR = ">";
/** As partes de um nó de dentro que se podem mudar na cópia. As outras são da cena dele. */
const MUDAM = new Set(["props", "grupos", "guiao", "ligacoes"]);

/** @type {WeakMap<No, Map<string, object>>} O lugar de um nó enquanto se arrasta: não é da cena, não se grava. */
const lugaresAoVivo = new WeakMap();

/**
 * O número de um nó de dentro: o da cópia e o caminho, "12>Corpo/Porta".
 * @param {number} copia
 * @param {string} caminho
 */
export const idDeDentro = (copia, caminho) => `${copia}${SEPARADOR}${caminho}`;

/**
 * @param {number | string} id
 * @returns {{ copia: number, caminho: string } | null} null se for o número de um nó desta cena
 */
export function partirId(id) {
  if (typeof id !== "string") return null;
  const onde = id.indexOf(SEPARADOR);
  return { copia: +id.slice(0, onde), caminho: id.slice(onde + 1) };
}

/**
 * Escreve uma parte da mudança de um nó de dentro. O que fica vazio sai do ficheiro.
 * @param {No} copia
 * @param {string} caminho
 * @param {string} parte "props", "guiao"...
 * @param {any} valor
 */
function escrever(copia, caminho, parte, valor) {
  const mudanca = { ...copia.mudancas?.[caminho] };
  if (valor && Object.keys(valor).length) mudanca[parte] = valor;
  else delete mudanca[parte];
  const todas = { ...copia.mudancas };
  if (Object.keys(mudanca).length) todas[caminho] = mudanca;
  else delete todas[caminho];
  if (Object.keys(todas).length) copia.mudancas = todas;
  else delete copia.mudancas;
}

/**
 * @param {No} copia
 * @param {string} caminho
 * @param {object | undefined} lugar
 */
function porAoVivo(copia, caminho, lugar) {
  const lugares = lugaresAoVivo.get(copia) ?? new Map();
  if (lugar) lugares.set(caminho, lugar);
  else lugares.delete(caminho);
  lugaresAoVivo.set(copia, lugares);
}

/** Acabou o arrasto: os nós de dentro desta cópia voltam a ler-se da cena. */
export const esquecerAoVivo = (copia) => lugaresAoVivo.delete(copia);

/** O que se lê de um nó de dentro, além do que se pode mudar. */
const LEITURAS = {
  _id: ({ copia, caminho }) => idDeDentro(copia._id, caminho),
  _aoVivo: ({ copia, caminho }) => lugaresAoVivo.get(copia)?.get(caminho),
  deDentro: () => true,
  copia: ({ copia }) => copia,
  caminho: ({ caminho }) => caminho,
  original: ({ original }) => original,
  mudado: ({ copia, caminho }) => !!copia.mudancas?.[caminho],
  montado: ({ copia, caminho, original }) => comMudanca(original, copia.mudancas?.[caminho] ?? {}),
  nome: ({ original }) => original.nome,
  tipo: ({ original }) => original.tipo,
  cena: ({ original }) => original.cena,
  filhos: ({ copia, caminho, original, lerRaiz }) =>
    (filhosMontados(original, lerRaiz) ?? []).map((filho) =>
      criarNoDeDentro(copia, `${caminho}/${filho.nome}`, filho, lerRaiz),
    ),
};

/** O que faz ler, escrever e apagar partes de um nó de dentro irem parar à cópia. */
const ACESSOS = {
  get(dados, parte) {
    if (MUDAM.has(parte)) return dados.copia.mudancas?.[dados.caminho]?.[parte];
    return LEITURAS[parte]?.(dados);
  },
  set({ copia, caminho }, parte, valor) {
    if (parte === "_aoVivo") porAoVivo(copia, caminho, valor);
    else if (MUDAM.has(parte)) escrever(copia, caminho, parte, valor);
    else throw new Error(`«${caminho}» vem de ${copia.cena}: «${parte}» só se muda nessa cena`);
    return true;
  },
  deleteProperty({ copia, caminho }, parte) {
    if (parte === "_aoVivo") porAoVivo(copia, caminho, undefined);
    else if (MUDAM.has(parte)) escrever(copia, caminho, parte, undefined);
    return true;
  },
};

/**
 * @param {No} copia
 * @param {string} caminho
 * @param {No} original o nó como está na outra cena, sem o que esta cópia lhe muda
 * @param {LerRaiz} lerRaiz
 * @returns {NoDeDentro}
 */
function criarNoDeDentro(copia, caminho, original, lerRaiz) {
  return new Proxy({ copia, caminho, original, lerRaiz }, ACESSOS);
}

/** A cópia sem o que ela muda lá dentro: o que se vê dela é o original. */
const semMudancas = (copia) => ({ cena: copia.cena, nome: copia.nome });

/**
 * O nó num caminho dentro de uma cópia.
 * @param {No} copia
 * @param {string} caminho
 * @param {LerRaiz} lerRaiz
 * @returns {NoDeDentro | null} null se não o houver, ou se a cena ainda não estiver lida
 */
export function noDeDentro(copia, caminho, lerRaiz) {
  if (!copia?.cena) return null;
  const { no } = seguirMontado(semMudancas(copia), caminho, lerRaiz);
  return no && criarNoDeDentro(copia, caminho, no, lerRaiz);
}

/**
 * Os nós que uma cópia traz da cena dela. Os que esta cena lhe juntou não vêm aqui.
 * @param {No} copia
 * @param {LerRaiz} lerRaiz
 * @returns {NoDeDentro[]}
 */
export function filhosDeDentro(copia, lerRaiz) {
  if (!copia.cena) return [];
  const filhos = filhosMontados(semMudancas(copia), lerRaiz) ?? [];
  return filhos.map((filho) => criarNoDeDentro(copia, filho.nome, filho, lerRaiz));
}
