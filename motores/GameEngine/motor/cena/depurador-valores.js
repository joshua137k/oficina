// Como o depurador mostra os valores de um nó ou de um guião, e como aceita os que se escrevem.
import { No } from "../nos/no.js";

/**
 * Um valor numa linha do depurador.
 * @typedef {object} Linha
 * @property {string} caminho Como se lhe chama ao mudar: "pos", "guiao.vida", "guiao.estado.vida".
 * @property {string} texto O valor por escrito, curto.
 * @property {string} tipo O de uma propriedade ("numero", "vetor", "cor"…) ou "ver", se só se pode ler.
 * @property {any} [valor] O valor, quando se pode mudar.
 * @property {object} [esquema] O que o Inspetor sabe da propriedade: rótulo, limites, opções.
 * @property {number} [no] O número do nó para onde aponta.
 * @property {boolean} [estranho] Um número que não é número (NaN ou infinito).
 */

/** @type {number} Um texto mais comprido corta-se. */
const MAIS_LETRAS = 160;
/** @type {number} De uma lista ou de um objeto mostram-se os primeiros. */
const MAIS_PECAS = 6;
/** @type {number} Um objeto com mais campos do que isto não se abre em linhas. */
const MAIS_CAMPOS = 20;
/** @type {number} Uma lista de números até este tamanho muda-se como um vetor. */
const MAIOR_VETOR = 4;

/** @param {any} valor */
const eLista = (valor) =>
  Array.isArray(valor) || (ArrayBuffer.isView(valor) && !(valor instanceof DataView));

/** @param {any} valor */
function eSimples(valor) {
  if (!valor || typeof valor !== "object") return false;
  const molde = Object.getPrototypeOf(valor);
  return molde === Object.prototype || molde === null;
}

/** @param {any} valor */
export const eVetor = (valor) =>
  eLista(valor) &&
  valor.length > 0 &&
  valor.length <= MAIOR_VETOR &&
  [...valor].every((numero) => typeof numero === "number");

/** @param {string} texto */
const cortar = (texto) => (texto.length > MAIS_LETRAS ? `${texto.slice(0, MAIS_LETRAS)}…` : texto);

/**
 * @param {any[]} pecas
 * @param {number} quantas Quantas há ao todo.
 */
const juntar = (pecas, quantas) => pecas.join(", ") + (quantas > pecas.length ? ", …" : "");

/**
 * @param {object} objeto
 * @param {number} fundo
 */
function resumirCampos(objeto, fundo) {
  const nomes = Object.keys(objeto);
  const campos = nomes
    .slice(0, MAIS_PECAS)
    .map((nome) => `${nome}: ${resumirPeca(objeto[nome], fundo + 1)}`);
  return `{${juntar(campos, nomes.length)}}`;
}

/**
 * @param {object} objeto
 * @param {number} fundo Quantos objetos já se abriram para chegar a este.
 * @returns {string}
 */
function resumirObjeto(objeto, fundo) {
  if (objeto instanceof No)
    return `→ ${objeto.caminho ?? objeto.nome} (${objeto.constructor.name})`;
  if (eLista(objeto)) {
    if (fundo > 1) return `lista de ${objeto.length}`;
    const pecas = [...objeto.slice(0, MAIS_PECAS)].map((peca) => resumirPeca(peca, fundo + 1));
    const quantas = objeto.length > MAIS_PECAS ? ` (${objeto.length})` : "";
    return `[${juntar(pecas, objeto.length)}]${quantas}`;
  }
  const nome = objeto.constructor?.name ?? "";
  if (objeto instanceof Map || objeto instanceof Set) return `${nome} de ${objeto.size}`;
  if (eSimples(objeto)) return fundo > 1 ? "{…}" : resumirCampos(objeto, fundo);
  return fundo > 0 ? nome : `${nome} ${resumirCampos(objeto, fundo + 1)}`;
}

/**
 * @param {any} valor
 * @param {number} fundo
 * @returns {string}
 */
function resumirPeca(valor, fundo) {
  if (typeof valor === "number") return String(Number.isFinite(valor) ? +valor.toFixed(4) : valor);
  if (typeof valor === "string") return JSON.stringify(valor);
  if (typeof valor === "function") return "função";
  if (valor === null || typeof valor !== "object") return String(valor);
  try {
    return resumirObjeto(valor, fundo);
  } catch {
    // um objeto do jogo com um campo que atira um erro ao ser lido
    return "(não se consegue ler)";
  }
}

/**
 * Um valor por escrito, numa linha.
 * @param {any} valor
 * @returns {string}
 */
export const resumir = (valor) => cortar(resumirPeca(valor, 0));

/**
 * O tipo do campo com que se muda um valor. "ver": só se lê.
 * @param {any} valor
 * @returns {string}
 */
function tipoDoValor(valor) {
  if (typeof valor === "number") return "numero";
  if (typeof valor === "boolean") return "sim";
  if (typeof valor === "string") return "texto";
  return eVetor(valor) ? "vetor" : "ver";
}

/** @param {any} valor */
const temNaoNumero = (valor) =>
  typeof valor === "number"
    ? !Number.isFinite(valor)
    : eVetor(valor) && ![...valor].every(Number.isFinite);

/**
 * @param {string} caminho
 * @param {any} valor
 * @param {string} [tipo] O da propriedade, se é uma.
 * @returns {Linha}
 */
export function linhaDe(caminho, valor, tipo = tipoDoValor(valor)) {
  const linha = { caminho, texto: resumir(valor), tipo };
  if (temNaoNumero(valor)) return { ...linha, tipo: "texto", valor: linha.texto, estranho: true };
  if (tipo !== "ver") linha.valor = eLista(valor) ? [...valor] : valor;
  return linha;
}

/**
 * As linhas de um valor. Um objeto simples abre-se: cada campo é uma linha, que se pode mudar.
 * @param {string} caminho
 * @param {any} valor
 * @param {number} [fundo]
 * @returns {Linha[]}
 */
export function linhasDe(caminho, valor, fundo = 0) {
  const nomes = eSimples(valor) ? Object.keys(valor) : [];
  const abre = nomes.length > 0 && nomes.length <= MAIS_CAMPOS && fundo < 2;
  if (!abre) return [linhaDe(caminho, valor)];
  return nomes.flatMap((nome) => linhasDe(`${caminho}.${nome}`, valor[nome], fundo + 1));
}

/**
 * @param {number[]} antes
 * @param {any} novo Uma lista, ou "[1, 2, 3]".
 * @param {string} caminho
 */
function converterVetor(antes, novo, caminho) {
  let lista = novo;
  if (typeof novo === "string") {
    try {
      lista = JSON.parse(novo);
    } catch {
      lista = null;
    }
  }
  const serve =
    Array.isArray(lista) && lista.length === antes.length && lista.every(Number.isFinite);
  if (!serve) throw new Error(`«${caminho}» precisa de ${antes.length} números: [1, 2, 3]`);
  return lista;
}

/**
 * O valor novo no tipo do que lá está. Atira um erro se não servir.
 * @param {any} antes
 * @param {any} novo
 * @param {string} caminho Para a mensagem.
 * @returns {any}
 */
export function converter(antes, novo, caminho) {
  if (typeof antes === "number") {
    const numero = typeof novo === "string" && novo.trim() ? Number(novo) : novo;
    if (!Number.isFinite(numero)) throw new Error(`«${caminho}» precisa de um número`);
    return numero;
  }
  if (typeof antes === "boolean") {
    if (typeof novo !== "boolean") throw new Error(`«${caminho}» precisa de true ou false`);
    return novo;
  }
  if (typeof antes === "string") {
    if (typeof novo !== "string") throw new Error(`«${caminho}» precisa de um texto`);
    return novo;
  }
  if (eVetor(antes)) return converterVetor(antes, novo, caminho);
  if (antes === null || antes === undefined) return novo;
  throw new Error(
    `«${caminho}» é ${resumir(antes)}: só se mudam números, textos, sim/não e vetores`,
  );
}
