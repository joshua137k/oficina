// O que está mal numa árvore de animação, dito a quem a escreve. Usam-no o editor, o MCP e o verificador.
import { DO_PERSONAGEM, lerCondicao } from "./estados-contas.js";

const eTabela = (valor) => !!valor && typeof valor === "object" && !Array.isArray(valor);
const eTexto = (valor) => typeof valor === "string" && valor !== "";

/** @param {object} estado @param {boolean} doCorpo @returns {string} */
function erroNoEstado(estado, doCorpo) {
  if (!eTabela(estado)) return "tem de ser { anim } ou { mistura, pontos }";
  if (estado.mistura !== undefined) return erroNaMistura(estado);
  if (estado.anim !== undefined && !eTexto(estado.anim)) return "«anim» tem de ser um nome";
  if (!estado.anim && doCorpo)
    return "falta «anim» (só as outras camadas podem ter estados vazios)";
  const { velocidade } = estado;
  if (velocidade !== undefined && !Number.isFinite(velocidade) && !eTexto(velocidade))
    return "«velocidade» tem de ser um número ou o nome de um valor";
  return "";
}

/** @param {{ mistura: unknown, pontos: unknown }} estado @returns {string} */
function erroNaMistura({ mistura, pontos }) {
  const noPlano = Array.isArray(mistura);
  if (!(noPlano ? mistura.length === 2 && mistura.every(eTexto) : eTexto(mistura)))
    return "«mistura» tem de ser o nome de um valor, ou dois numa lista";
  if (!Array.isArray(pontos) || !pontos.length) return "a mistura precisa de «pontos»";
  for (const ponto of pontos) {
    if (!eTexto(ponto?.anim)) return "cada ponto precisa de «anim»";
    const { em } = ponto;
    const certo = noPlano
      ? Array.isArray(em) && em.length === 2 && em.every(Number.isFinite)
      : Number.isFinite(em);
    if (!certo) return `«em» tem de ser ${noPlano ? "[número, número]" : "um número"}`;
  }
  const sitios = pontos.map(({ em }) => String(em));
  if (new Set(sitios).size < sitios.length) return "há dois pontos no mesmo sítio";
  return "";
}

/** @param {object} passagem @param {Record<string, object>} estados @param {Set<string>} valores */
function erroNaPassagem(passagem, estados, valores) {
  if (!eTabela(passagem)) return "tem de ser { de, para, quando }";
  const { de, para, quando, noFim, fade } = passagem;
  const ha = Object.keys(estados).join(", ");
  if (de !== "*" && !(de in estados)) return `o estado «${de}» não existe (há: ${ha})`;
  if (!(para in estados)) return `o estado «${para}» não existe (há: ${ha})`;
  if (de === para) return "sai e entra no mesmo estado";
  if (!quando && !noFim) return "falta «quando» (uma condição) ou «noFim»";
  if (fade !== undefined && !(fade >= 0)) return "«fade» são segundos, de 0 para cima";
  if (noFim && de !== "*") {
    const { anim, ciclo = true, mistura } = estados[de];
    if (mistura || (anim && ciclo))
      return `«${de}» anda em ciclo e nunca chega ao fim (ciclo: false)`;
  }
  if (!quando) return "";
  try {
    const falta = [...lerCondicao(quando).nomes].find((nome) => !valores.has(nome));
    if (!falta) return "";
    return `«${falta}» não está nos valores (há: ${[...valores].join(", ")})`;
  } catch (erro) {
    return `«${quando}»: ${erro.message}`;
  }
}

/** @param {object} camada @param {number} qual @param {Set<string>} valores @returns {string} */
function erroNaCamada(camada, qual, valores) {
  if (!eTabela(camada) || !eTexto(camada.nome)) return `a camada ${qual + 1} precisa de «nome»`;
  const mau = (erro) => `camada «${camada.nome}»: ${erro}`;
  const { estados, passagens = [], inicial, ossos } = camada;
  if (!eTabela(estados) || !Object.keys(estados).length) return mau("precisa de «estados»");
  if (!(inicial in estados)) return mau("«inicial» tem de ser um dos estados");
  if (qual > 0 && !(Array.isArray(ossos) && ossos.length && ossos.every(eTexto)))
    return mau("precisa de «ossos», a lista dos que mexe");
  for (const [nome, estado] of Object.entries(estados)) {
    const erro = erroNoEstado(estado, qual === 0);
    if (erro) return mau(`estado «${nome}»: ${erro}`);
    const { mistura, velocidade } = estado;
    const usa = [mistura ?? [], eTexto(velocidade) ? velocidade : []].flat();
    const falta = usa.find((valor) => !valores.has(valor));
    if (falta) return mau(`estado «${nome}»: «${falta}» não está nos valores`);
  }
  if (!Array.isArray(passagens)) return mau("«passagens» tem de ser uma lista");
  for (const passagem of passagens) {
    const erro = erroNaPassagem(passagem, estados, valores);
    if (erro) return mau(`passagem ${passagem?.de} → ${passagem?.para}: ${erro}`);
  }
  return "";
}

/**
 * Diz o que está mal num «grafo», ou "".
 * @param {unknown} grafo
 * @returns {string}
 */
export function erroNoGrafo(grafo) {
  if (!eTabela(grafo)) return "tem de ser { valores, camadas }";
  if (!Object.keys(grafo).length) return ""; // por estrear
  const { valores = {}, camadas } = grafo;
  if (!eTabela(valores)) return '«valores» tem de ser { nome: número, true, false ou "gatilho" }';
  for (const [nome, valor] of Object.entries(valores)) {
    if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(nome)) return `«${nome}» não serve de nome a um valor`;
    if (!Number.isFinite(valor) && typeof valor !== "boolean" && valor !== "gatilho")
      return `valor «${nome}»: tem de ser um número, true, false ou "gatilho"`;
  }
  if (!Array.isArray(camadas) || !camadas.length) return "«camadas» tem de ser uma lista";
  const sabidos = new Set([...Object.keys(DO_PERSONAGEM), ...Object.keys(valores)]);
  const nomes = camadas.map((camada) => camada?.nome);
  if (new Set(nomes).size < nomes.length) return "há duas camadas com o mesmo nome";
  for (let i = 0; i < camadas.length; i++) {
    const erro = erroNaCamada(camadas[i], i, sabidos);
    if (erro) return erro;
  }
  return "";
}

/** As animações que um grafo usa. @param {object} grafo @returns {string[]} */
export function animacoesDoGrafo({ camadas = [] }) {
  const estados = camadas.flatMap((camada) => Object.values(camada.estados));
  const nomes = estados.flatMap(({ anim, pontos = [] }) => [anim, ...pontos.map((p) => p.anim)]);
  return [...new Set(nomes.filter(Boolean))];
}

/** Os ossos que um grafo usa. @param {object} grafo @returns {string[]} */
export const ossosDoGrafo = ({ camadas = [] }) => [
  ...new Set(camadas.flatMap(({ ossos = [] }) => ossos)),
];
