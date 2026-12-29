// Mudar um nó que vem de outra cena, só na cópia que está nesta. O ficheiro da outra cena não muda.
// Fica escrito em «mudancas» do nó que usa a cena: ver motor/cena/mudancas.js.
import { seguirMontado } from "../../motores/GameEngine/motor/cena/mudancas.js";
import { Erro } from "./projetos.mjs";

/** @typedef {import("../../motores/GameEngine/motor/cena/mudancas.js").No} No */
/** @typedef {import("../../motores/GameEngine/motor/cena/mudancas.js").LerRaiz} LerRaiz */
/**
 * Um nó de dentro de uma cópia.
 * @typedef {object} Dentro
 * @property {No} copia o nó desta cena que usa a outra
 * @property {string} caminho a partir da cópia: "Corpo/Porta"
 * @property {No} original como está na outra cena, sem o que esta cópia lhe muda
 */

/**
 * Procura um nó dentro de uma cópia.
 * @param {No} copia
 * @param {string} caminho
 * @param {LerRaiz} lerRaiz
 * @returns {Dentro}
 */
export function dentroDaCopia(copia, caminho, lerRaiz) {
  const { no, falta, porLer } = seguirMontado({ ...copia, mudancas: undefined }, caminho, lerRaiz);
  if (porLer) throw new Erro(`não consegui ler ${copia.cena}, de onde vem «${copia.nome}»`, 404);
  if (!no)
    throw new Erro(
      `não há «${caminho}» em «${copia.nome}», que vem de ${copia.cena} (falta «${falta}»)`,
      404,
    );
  return { copia, caminho, original: no };
}

/**
 * Tira da cópia o que ficou vazio, para o ficheiro da cena só ter o que muda.
 * @param {No} copia
 */
function limparMudancas(copia) {
  const vazio = (valor) => !valor || !Object.keys(valor).length;
  for (const [caminho, mudanca] of Object.entries(copia.mudancas ?? {})) {
    for (const parte of Object.keys(mudanca)) if (vazio(mudanca[parte])) delete mudanca[parte];
    if (vazio(mudanca)) delete copia.mudancas[caminho];
  }
  if (vazio(copia.mudancas)) delete copia.mudancas;
}

/**
 * As propriedades, os grupos e o guião de um nó de dentro.
 * @param {import("../../motores/GameEngine/motor/cena/mudancas.js").Mudanca} mudanca
 * @param {{ props?: object, nome?: string, grupos?: string[], guiao?: string | object | null }} pedido
 */
function definirDentro(mudanca, { props, nome, grupos, guiao }) {
  if (nome) throw new Erro("o nome de um nó de dentro de uma cópia só se muda na cena dele");
  if (guiao === null)
    throw new Erro("o guião de um nó de dentro de uma cópia só se tira na cena dele");
  if (props) mudanca.props = { ...mudanca.props, ...props };
  if (grupos) mudanca.grupos = [...grupos];
  if (typeof guiao === "string") mudanca.guiao = { ficheiro: guiao };
  else if (guiao) mudanca.guiao = { ...mudanca.guiao, ...guiao };
}

/**
 * @param {import("../../motores/GameEngine/motor/cena/mudancas.js").Mudanca} mudanca
 * @param {{ op: string, sinal: string, para?: string, metodo: string }} pedido
 */
function ligarDentro(mudanca, { op, sinal, para = ".", metodo }) {
  if (!sinal || !metodo) throw new Erro("ligar: faltam «sinal» e «metodo»");
  const outras = (mudanca.ligacoes ?? []).filter(
    (ligacao) => ligacao.sinal !== sinal || ligacao.para !== para || ligacao.metodo !== metodo,
  );
  if (op === "desligar" && outras.length === (mudanca.ligacoes ?? []).length)
    throw new Erro(`desligar: esta cópia não ligou ${sinal} a ${para}.${metodo}()`);
  mudanca.ligacoes = op === "ligar" ? [...outras, { sinal, para, metodo }] : outras;
}

/**
 * Faz uma operação num nó de dentro de uma cópia.
 * @param {Dentro} dentro
 * @param {object} pedido a operação, como em mudar()
 * @param {(props: object) => void} validar rebenta se uma propriedade não servir
 * @returns {string} o que se fez, para mostrar
 */
export function mudarDentro({ copia, caminho }, pedido, validar) {
  const onde = `«${caminho}» em ${copia.nome}`;
  const mudanca = structuredClone(copia.mudancas?.[caminho] ?? {});
  let feito = `mudei ${onde}`;
  if (pedido.op === "definir") {
    if (pedido.props) validar(pedido.props);
    definirDentro(mudanca, pedido);
  } else if (pedido.op === "ligar" || pedido.op === "desligar") {
    ligarDentro(mudanca, pedido);
    feito = `${pedido.op === "ligar" ? "liguei" : "desliguei"} ${pedido.sinal} de ${onde}`;
  } else if (pedido.op === "repor") {
    for (const parte of Object.keys(mudanca)) delete mudanca[parte];
    feito = `repus ${onde}`;
  } else
    throw new Erro(
      `«${caminho}» vem de ${copia.cena}: numa cópia só há definir, ligar, desligar e repor. ` +
        `Para «${pedido.op}», muda essa cena`,
    );
  copia.mudancas = { ...copia.mudancas, [caminho]: mudanca };
  limparMudancas(copia);
  return feito;
}

/**
 * Uma cópia volta a ter por dentro o que a cena dela tem. O que se mudou na raiz da cópia fica.
 * @param {No} copia
 * @returns {string} o que se fez, para mostrar
 */
export function reporCopia(copia) {
  if (!copia.cena) throw new Erro(`repor: «${copia.nome}» não é uma cópia de outra cena`);
  delete copia.mudancas;
  return `repus o que estava mudado dentro de ${copia.nome}`;
}

/**
 * Rebenta se um nó, ou os filhos dele, tiver «mudancas» que não servem.
 * @param {No} no
 * @param {object} saber
 * @param {LerRaiz} saber.lerRaiz
 * @param {(no: No) => string | null} saber.tipoDe
 * @param {(tipo: string, props: object) => void} saber.validar
 */
export function validarMudancas(no, saber) {
  if (no.mudancas && !no.cena)
    throw new Erro(`«${no.nome}» tem «mudancas», mas não é uma cópia de outra cena`);
  for (const [caminho, mudanca] of Object.entries(no.mudancas ?? {})) {
    const { original } = dentroDaCopia(no, caminho, saber.lerRaiz);
    if (mudanca.props) saber.validar(saber.tipoDe(original), mudanca.props);
  }
  for (const filho of no.filhos ?? []) validarMudancas(filho, saber);
}
