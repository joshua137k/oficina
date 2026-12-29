// Cópias de cenas: uma cena metida dentro de outra, com o que se muda nela sem mexer no original.
// Muda-se a raiz da cópia (props, guiao, grupos, ligacoes) e os nós lá de dentro («mudancas»).
// São os «editable children» do Godot.
//
//   { "nome": "Casa2", "cena": "cenas/casa.cena.json", "props": { "pos": [9, 0, 0] },
//     "mudancas": { "Corpo/Porta": { "props": { "cor": "#aa3322" } } } }
//
// Este ficheiro é igual em motor/cena/ e em programa/editor/: o jogo, o editor e o verificador fazem as mesmas contas.

/**
 * Um nó como está escrito no ficheiro da cena.
 * @typedef {object} No
 * @property {string} [nome]
 * @property {string} [tipo]
 * @property {string} [cena] numa cópia: a cena de onde vem
 * @property {Object<string, any>} [props]
 * @property {string[]} [grupos]
 * @property {{ ficheiro?: string, props?: Object<string, any> } | null} [guiao]
 * @property {object[]} [ligacoes]
 * @property {No[]} [filhos]
 * @property {Object<string, Mudanca>} [mudancas] numa cópia: caminho do nó lá dentro → o que muda
 */
/**
 * O que se muda num nó de dentro de uma cópia. Só se escreve o que for diferente.
 * @typedef {Pick<No, "props" | "grupos" | "guiao" | "ligacoes">} Mudanca
 */
/**
 * Dá a raiz de uma cena, ou nada se ela não estiver lida.
 * @typedef {(ficheiro: string) => No | null | undefined} LerRaiz
 */

/** As partes de um nó que uma mudança pode ter. */
export const PARTES_DA_MUDANCA = ["props", "grupos", "guiao", "ligacoes"];

/** Quantas cenas umas dentro das outras se seguem, antes de se dizer que é um ciclo. */
const FUNDO_MAXIMO = 16;

/**
 * Um guião com ficheiro troca o que lá estava. Só com propriedades, muda as do que lá estava.
 * @param {No["guiao"]} guiao
 * @param {No["guiao"]} mudanca
 * @returns {No["guiao"]}
 */
function juntarGuiao(guiao, mudanca) {
  if (!mudanca || mudanca.ficheiro) return mudanca ?? guiao ?? null;
  return { ...guiao, props: { ...guiao?.props, ...mudanca.props } };
}

/**
 * Um nó com uma mudança por cima. O nó dado não se altera.
 * @param {No} no
 * @param {Mudanca} mudanca
 * @returns {No}
 */
export function comMudanca(no, mudanca) {
  return {
    ...no,
    props: { ...no.props, ...mudanca.props },
    grupos: [...new Set([...(no.grupos ?? []), ...(mudanca.grupos ?? [])])],
    guiao: juntarGuiao(no.guiao, mudanca.guiao),
    ligacoes: [...(no.ligacoes ?? []), ...(mudanca.ligacoes ?? [])],
  };
}

/**
 * As mudanças que são de dentro de um filho, com o caminho a partir dele.
 * @param {string} nome o nome do filho
 * @param {Object<string, Mudanca>} mudancas
 * @returns {Object<string, Mudanca> | null} null se não houver nenhuma
 */
function mudancasDentroDe(nome, mudancas) {
  const principio = nome + "/";
  const deDentro = Object.entries(mudancas).filter(([caminho]) => caminho.startsWith(principio));
  if (!deDentro.length) return null;
  return Object.fromEntries(
    deDentro.map(([caminho, mudanca]) => [caminho.slice(principio.length), mudanca]),
  );
}

/**
 * Duas tabelas de mudanças numa só. As de fora ganham.
 * @param {Object<string, Mudanca> | undefined} deDentro
 * @param {Object<string, Mudanca>} deFora
 * @returns {Object<string, Mudanca>}
 */
function juntarTabelas(deDentro, deFora) {
  const todas = { ...deDentro };
  for (const [caminho, mudanca] of Object.entries(deFora))
    todas[caminho] = todas[caminho] ? comMudanca(todas[caminho], mudanca) : mudanca;
  return todas;
}

/**
 * Os filhos com as mudanças aplicadas. Os que não mudam são os mesmos objetos.
 * @param {No[]} filhos
 * @param {Object<string, Mudanca>} [mudancas] caminho a partir do pai destes filhos: "Corpo/Porta"
 * @returns {No[]}
 */
export function comMudancas(filhos, mudancas) {
  if (!mudancas || !Object.keys(mudancas).length) return filhos;
  return filhos.map((filho) => {
    const propria = mudancas[filho.nome];
    const deDentro = mudancasDentroDe(filho.nome, mudancas);
    if (!propria && !deDentro) return filho;
    const mudado = propria ? comMudanca(filho, propria) : { ...filho };
    if (!deDentro) return mudado;
    // um filho que também é uma cópia aplica-as quando ele próprio se montar
    if (filho.cena) mudado.mudancas = juntarTabelas(filho.mudancas, deDentro);
    else mudado.filhos = comMudancas(filho.filhos ?? [], deDentro);
    return mudado;
  });
}

/**
 * A raiz de uma cena com as mudanças de quem a usa por cima.
 * @param {No} raiz a raiz da cena, já completa (ver raizCompleta)
 * @param {No} copia o nó que a usa
 * @returns {No}
 */
export function juntarCena(raiz, copia) {
  return {
    ...comMudanca(raiz, copia),
    nome: copia.nome ?? raiz.nome,
    filhos: comMudancas([...(raiz.filhos ?? []), ...(copia.filhos ?? [])], copia.mudancas),
  };
}

/**
 * A raiz de uma cena. Se ela própria for uma cópia de outra (uma cena herdada), já com a outra por baixo.
 * @param {string} ficheiro
 * @param {LerRaiz} lerRaiz
 * @param {number} [fundo] quantas cenas já se seguiram
 * @returns {No | null} null se faltar alguma cena
 */
export function raizCompleta(ficheiro, lerRaiz, fundo = 0) {
  const raiz = lerRaiz(ficheiro);
  if (!raiz?.cena) return raiz ?? null;
  const base = fundo < FUNDO_MAXIMO ? raizCompleta(raiz.cena, lerRaiz, fundo + 1) : null;
  return base && juntarCena(base, raiz);
}

/**
 * Os filhos de um nó como o jogo os monta: numa cópia, os da cena dela com as mudanças, e depois os próprios.
 * @param {No} no
 * @param {LerRaiz} lerRaiz
 * @returns {No[] | null} null se faltar a cena
 */
export function filhosMontados(no, lerRaiz) {
  if (!no.cena) return no.filhos ?? [];
  const raiz = raizCompleta(no.cena, lerRaiz);
  return raiz && juntarCena(raiz, no).filhos;
}

/**
 * O nó num caminho dentro de outro, como o jogo o monta.
 * @param {No} no
 * @param {string} caminho "Corpo/Porta"
 * @param {LerRaiz} lerRaiz
 * @returns {{ no: No | null, falta?: string, porLer?: boolean }}
 *   falta: o nome que não há; porLer: uma cena que não se leu
 */
export function seguirMontado(no, caminho, lerRaiz) {
  let atual = no;
  for (const nome of caminho.split("/")) {
    const filhos = filhosMontados(atual, lerRaiz);
    if (!filhos) return { no: null, porLer: true };
    const filho = filhos.find((outro) => outro.nome === nome);
    if (!filho) return { no: null, falta: nome };
    atual = filho;
  }
  return { no: atual };
}
