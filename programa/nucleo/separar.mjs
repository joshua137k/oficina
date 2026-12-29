// Uma instrução por linha: separa «const a = 1, b = 2;» e «abrir(), fechar();» sem mudar o que fazem.
import * as babel from "./terceiros/prettier/babel.mjs";

/** O que não conta para saber se dois códigos fazem o mesmo. */
const SEM_IMPORTANCIA = new Set([
  "loc",
  "start",
  "end",
  "range",
  "extra",
  "tokens",
  "comments",
  "leadingComments",
  "trailingComments",
  "innerComments",
  "errors",
  "__contentEnd",
]);

/** @typedef {{ inicio: number, fim: number, texto: string }} Troca */

/** @param {string} texto */
const ler = (texto) => babel.parsers.babel.parse(texto, { filepath: "x.mjs" });

/**
 * As instruções que estão dentro de um nó, ou null se não for um sítio com uma lista delas.
 * @param {object | null} no Um nó da árvore do código (Babel).
 * @returns {object[] | null}
 */
function instrucoesDe(no) {
  if (no?.type === "SwitchCase") return no.consequent;
  return Array.isArray(no?.body) && no.type !== "ClassBody" ? no.body : null;
}

/**
 * Passa por todos os nós.
 * @param {object} no
 * @param {object[]} pais Do mais perto para o mais longe.
 * @param {(no: object, pais: object[]) => void} visita
 */
function visitar(no, pais, visita) {
  if (!no || typeof no.type !== "string") return;
  visita(no, pais);
  for (const [chave, valor] of Object.entries(no)) {
    if (SEM_IMPORTANCIA.has(chave)) continue;
    for (const filho of Array.isArray(valor) ? valor : [valor]) {
      if (filho && typeof filho === "object") visitar(filho, [no, ...pais], visita);
    }
  }
}

/**
 * O bocado entre duas peças separadas por uma vírgula: a vírgula passa a ponto e vírgula, e os
 * comentários que lá estão ficam.
 * @param {string} texto
 * @param {object[]} comentarios
 * @param {object} uma
 * @param {object} outra
 * @param {string} palavra O que se escreve antes da segunda: «const », ou nada.
 * @returns {Troca}
 */
function trocarVirgula(texto, comentarios, uma, outra, palavra) {
  const nosComentarios = (onde) => comentarios.some((c) => c.start <= onde && onde < c.end);
  let virgula = texto.indexOf(",", uma.end);
  while (nosComentarios(virgula)) virgula = texto.indexOf(",", virgula + 1);
  const depois = texto.slice(virgula + 1, outra.start).trimEnd();
  const antes = texto.slice(uma.end, virgula);
  // um comentário no fim da linha continua ao lado do que explica
  return { inicio: uma.end, fim: outra.start, texto: `${antes};${depois}\n${palavra}` };
}

/**
 * @param {string} texto
 * @param {object} arvore
 * @returns {Troca[]}
 */
function trocasPara(texto, arvore) {
  const comentarios = arvore.comments ?? [];
  const trocas = [];
  const separar = (pecas, palavra) => {
    for (let i = 1; i < pecas.length; i++)
      trocas.push(trocarVirgula(texto, comentarios, pecas[i - 1], pecas[i], palavra));
  };
  visitar(arvore.program ?? arvore, [], (no, [pai, avo]) => {
    if (no.type === "VariableDeclaration" && no.declarations.some(({ init }) => init)) {
      const exporta = pai?.type === "ExportNamedDeclaration";
      const numaLista = instrucoesDe(exporta ? avo : pai)?.includes(exporta ? pai : no);
      if (numaLista) separar(no.declarations, `${exporta ? "export " : ""}${no.kind} `);
    }
    const juntas = no.type === "ExpressionStatement" && no.expression;
    if (juntas?.type !== "SequenceExpression" || juntas.extra?.parenthesized) return;
    separar(juntas.expressions, "");
    if (instrucoesDe(pai)?.includes(no)) return;
    // «if (x) a(), b();» precisa de chavetas
    trocas.push({ inicio: no.start, fim: no.start, texto: "{ " });
    trocas.push({ inicio: no.end, fim: no.end, texto: " }" });
  });
  return trocas;
}

/**
 * O mesmo código com uma instrução de cada vez. Quem o indenta é o Prettier, a seguir.
 * @param {string} texto
 * @returns {string}
 */
export function separar(texto) {
  const trocas = trocasPara(texto, ler(texto));
  let saida = texto;
  // do fim para o princípio, para os sítios continuarem certos
  const ordem = trocas.map((troca, i) => ({ ...troca, i }));
  ordem.sort((uma, outra) => outra.inicio - uma.inicio || outra.fim - uma.fim || uma.i - outra.i);
  for (const { inicio, fim, texto: novo } of ordem)
    saida = saida.slice(0, inicio) + novo + saida.slice(fim);
  return saida;
}

/**
 * Uma instrução na forma em que se compara: uma lista, já separada.
 * @param {object} no
 * @returns {object[]}
 */
function emPartes(no) {
  if (no.type === "ExportNamedDeclaration" && no.declaration?.type === "VariableDeclaration")
    return emPartes(no.declaration).map((declaration) => ({ ...no, declaration }));
  if (no.type === "VariableDeclaration")
    return no.declarations.map((declaracao) => ({ ...no, declarations: [declaracao] }));
  if (no.type === "ExpressionStatement" && no.expression.type === "SequenceExpression")
    return no.expression.expressions.map((expression) => ({ ...no, expression }));
  return no.type === "EmptyStatement" ? [] : [no];
}

/**
 * O que um código faz, sem a forma como está escrito.
 * @param {unknown} valor
 * @param {string} [chave] O nome com que está no nó de cima.
 * @returns {unknown}
 */
function essencia(valor, chave = "") {
  if (Array.isArray(valor)) {
    const lista = chave === "body" || chave === "consequent" ? valor.flatMap(emPartes) : valor;
    return lista.map((parte) => essencia(parte));
  }
  if (typeof valor === "bigint" || valor instanceof RegExp) return String(valor);
  if (!valor || typeof valor !== "object") return valor;
  // «if (x) a();» e «if (x) { a(); }» são iguais, desde que lá dentro não se declare nada
  const eRamo = ["consequent", "alternate", "body"].includes(chave);
  if (eRamo && /Statement$/.test(valor.type) && valor.type !== "BlockStatement")
    return essencia({ type: "BlockStatement", directives: [], body: [valor] });
  const saida = {};
  for (const nome of Object.keys(valor).sort()) {
    if (!SEM_IMPORTANCIA.has(nome)) saida[nome] = essencia(valor[nome], nome);
  }
  return saida;
}

/**
 * Dois textos são o mesmo programa? Só pode mudar a forma: espaços, chavetas e uma instrução por
 * linha.
 * @param {string} texto
 * @param {string} outro
 * @returns {boolean}
 */
export function fazemOMesmo(texto, outro) {
  const [antes, depois] = [texto, outro].map((codigo) => {
    const arvore = ler(codigo);
    return JSON.stringify(essencia(arvore.program ?? arvore));
  });
  return antes === depois;
}
