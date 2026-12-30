#!/usr/bin/env node
// Código que uma pessoa consegue ler: arruma ficheiros .js e diz o que os torna difíceis.
// Linha de comandos: node programa/nucleo/legivel.mjs <projeto> [ficheiro] [--arrumar]
import { fileURLToPath } from "node:url";
import * as P from "./projetos.mjs";
import { fazemOMesmo, separar } from "./separar.mjs";
import * as babel from "./terceiros/prettier/babel.mjs";
import * as estree from "./terceiros/prettier/estree.mjs";
import { format } from "./terceiros/prettier/standalone.mjs";

export const LIMITES = { letrasPorLinha: 120, linhasPorFuncao: 60, linhasPorFicheiro: 500 };
const FUNCOES = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
  "ClassMethod",
  "ClassPrivateMethod",
  "ObjectMethod",
]);
/** Um comentário que só diz um tipo pode ficar dentro de uma função. */
const SO_TIPO = /^\*\s*@(type|satisfies)\b/;

/** Nomes curtos que toda a gente percebe. */
const NOMES_CURTOS = new Set([
  "x",
  "y",
  "z",
  "i",
  "j",
  "k",
  "n",
  "t",
  "e",
  "_",
  "dt",
  "dx",
  "dy",
  "dz",
  "nx",
  "ny",
  "nz",
  "id",
  "ui",
  "no",
  "de",
  "em",
  "eu",
  "ao",
]);

const ESTILO = {
  parser: "babel",
  printWidth: 100,
  tabWidth: 2,
  semi: true,
  singleQuote: false,
  trailingComma: "all",
};

/**
 * O mesmo código, indentado e com uma instrução por linha. Não muda o que ele faz, nem os nomes.
 * Indenta duas vezes, porque às vezes o Prettier ainda muda o que ele próprio escreveu.
 *
 * @param {string} texto
 * @returns {Promise<string>}
 */
export async function arrumar(texto) {
  const indentar = (codigo) => format(codigo, { ...ESTILO, plugins: [babel, estree] });
  const saida = await indentar(await indentar(separar(texto)));
  if (!fazemOMesmo(texto, saida)) throw new Error("arrumar mudava o que o código faz: ficou igual");
  return texto.includes("\r\n") ? saida.replace(/\r?\n/g, "\r\n") : saida;
}

/**
 * O erro de sintaxe de um guião, ou "" se estiver bem.
 * @param {string} texto
 * @returns {string}
 */
export function erroDeSintaxe(texto) {
  try {
    babel.parsers.babel.parse(texto, { filepath: "x.mjs" });
    return "";
  } catch (erro) {
    return erro.message.split("\n")[0];
  }
}

/**
 * O que torna um ficheiro difícil de ler. Um erro de sintaxe não conta: quem corre o código diz qual é.
 *
 * @param {string} texto
 * @returns {{ regra: string, mensagem: string, linhas: number[], n: number }[]} Vazio: está bem.
 */
export function problemas(texto) {
  let arvore;
  try {
    arvore = babel.parsers.babel.parse(texto, { filepath: "x.mjs" });
  } catch {
    return [];
  }

  const achados = new Map();
  const junta = (regra, linha) => {
    if (!achados.has(regra)) achados.set(regra, new Set());
    achados.get(regra).add(linha);
  };

  const linhas = texto.split(/\r?\n/);
  linhas.forEach((linha, i) => {
    if (linha.length > LIMITES.letrasPorLinha) junta("compridas", i + 1);
  });
  if (linhas.length > LIMITES.linhasPorFicheiro) junta("ficheiro", linhas.length);

  const comentarios = arvore.comments ?? [];
  if (!comentarios.some((c) => c.loc.start.line <= 3)) junta("cabecalho", 1);

  verComentarios(arvore.program ?? arvore, comentarios, junta);
  visitar(arvore.program ?? arvore, null, (no, pai) => {
    verInstrucoesJuntas(no, pai, junta);
    verNomes(no, junta);
    verFuncao(no, pai, comentarios, junta);
    if (no.type === "ClassDeclaration" || no.type === "ClassExpression")
      verCampos(no, comentarios, junta);
  });

  return Object.entries(MENSAGENS)
    .filter(([regra]) => achados.has(regra))
    .map(([regra, diz]) => {
      const onde = [...achados.get(regra)].sort((a, b) => a - b);
      return { regra, mensagem: diz(onde.length, onde), linhas: onde.slice(0, 8), n: onde.length };
    });
}

/** @type {Record<string, (quantas: number, onde: number[]) => string>} */
const MENSAGENS = {
  juntas: (n) => `${n} ${n === 1 ? "linha" : "linhas"} com mais de uma instrução`,
  compridas: (n) =>
    `${n} ${n === 1 ? "linha" : "linhas"} com mais de ${LIMITES.letrasPorLinha} letras`,
  tipos: (n) =>
    `${n} ${n === 1 ? "função" : "funções"} sem dizer o tipo dos parâmetros (@param {tipo} nome)`,
  campos: (n) =>
    `${n} ${n === 1 ? "campo" : "campos"} da classe sem tipo (/** @type {tipo} */ nome;)`,
  nomes: (n) => `${n} ${n === 1 ? "linha" : "linhas"} com nomes de uma ou duas letras`,
  funcoes: (n) =>
    `${n} ${n === 1 ? "função" : "funções"} com mais de ${LIMITES.linhasPorFuncao} linhas`,
  ficheiro: (_, onde) => `o ficheiro tem ${onde[0]} linhas: divide-o por assunto`,
  cabecalho: () => "falta dizer no início para que serve o ficheiro",
  bloco: (n) => `${n} ${n === 1 ? "função" : "funções"} sem um bloco /** */ por cima a dizer o que faz`,
  dentro: (n) =>
    `${n} ${n === 1 ? "comentário" : "comentários"} dentro de funções: o que importa vai no bloco por cima`,
};

/**
 * Passa por todos os nós da árvore do código.
 * @param {object} no
 * @param {object | null} pai
 * @param {(no: object, pai: object | null) => void} visita
 */
function visitar(no, pai, visita) {
  if (!no || typeof no.type !== "string") return;
  visita(no, pai);
  for (const [chave, valor] of Object.entries(no)) {
    if (chave === "loc" || chave.endsWith("omments") || chave === "tokens" || chave === "extra")
      continue;
    if (Array.isArray(valor)) valor.forEach((filho) => visitar(filho, no, visita));
    else if (valor && typeof valor === "object") visitar(valor, no, visita);
  }
}

/**
 * Cada função com nome, que não esteja dentro de outra, leva um bloco por cima. Dentro das funções
 * não há comentários.
 *
 * @param {object} programa A árvore do código (Babel).
 * @param {object[]} comentarios
 * @param {(regra: string, linha: number) => void} junta
 */
function verComentarios(programa, comentarios, junta) {
  const pais = new Map();
  const funcoes = [];
  visitar(programa, null, (no, pai) => {
    pais.set(no, pai);
    if (FUNCOES.has(no.type)) funcoes.push(no);
  });
  const corpos = funcoes.map((funcao) => funcao.body).filter((corpo) => corpo.type === "BlockStatement");
  const dentroDeUma = (algo) =>
    corpos.some((corpo) => algo.start > corpo.start && algo.end < corpo.end);

  for (const comentario of comentarios) {
    if (dentroDeUma(comentario) && !SO_TIPO.test(comentario.value)) {
      junta("dentro", comentario.loc.start.line);
    }
  }
  for (const funcao of funcoes) {
    const inicio = comecoDaDeclaracao(funcao, pais);
    if (inicio && !dentroDeUma(funcao) && !explica(comentarioAntes(inicio, comentarios))) {
      junta("bloco", inicio.loc.start.line);
    }
  }
}

/**
 * Onde começa o que declara esta função: o método, ou a linha do «function», do «const» ou do campo.
 *
 * @param {object} funcao
 * @param {Map<object, object | null>} pais
 * @returns {object | null} null quando a função não tem nome: a que se passa a outra não pede bloco.
 */
function comecoDaDeclaracao(funcao, pais) {
  const pai = pais.get(funcao);
  const eMetodo = funcao.type.endsWith("Method");
  const comNome = eMetodo || funcao.type === "FunctionDeclaration";
  if (!comNome && !["VariableDeclarator", "ClassProperty"].includes(pai?.type)) return null;

  let inicio = comNome ? funcao : pai;
  const porCima = () => pais.get(inicio)?.type;
  while (porCima() === "VariableDeclaration" || porCima()?.startsWith("Export")) {
    inicio = pais.get(inicio);
  }
  return inicio;
}

/**
 * Um bloco de documentação explica quando tem texto antes das etiquetas, e não só tipos.
 *
 * @param {string} comentario O interior do comentário.
 * @returns {boolean}
 */
function explica(comentario) {
  if (!comentario.startsWith("*")) return false;
  return comentario.split("@")[0].replaceAll("*", "").trim() !== "";
}

/**
 * Apanha duas instruções na mesma linha, incluindo várias constantes declaradas de uma vez.
 *
 * @param {object} no Um nó da árvore do código (Babel).
 * @param {object | null} pai
 * @param {(regra: string, linha: number) => void} junta
 */
function verInstrucoesJuntas(no, pai, junta) {
  const lista = Array.isArray(no.body) ? no.body : no.type === "SwitchCase" ? no.consequent : [];
  for (let i = 1; i < lista.length; i++) {
    const linha = lista[i].loc.start.line;
    if (linha === lista[i - 1].loc.end.line) junta("juntas", linha);
  }
  if (
    pai?.type !== "ForStatement" &&
    no.type === "VariableDeclaration" &&
    no.declarations.length > 1 &&
    no.loc.start.line === no.loc.end.line
  ) {
    if (no.declarations.some((d) => d.init)) junta("juntas", no.loc.start.line);
  }
}

/**
 * Apanha nomes de uma ou duas letras. Numa função de uma linha, como (a, b) => a - b, percebem-se.
 *
 * @param {object} no Um nó da árvore do código (Babel).
 * @param {(regra: string, linha: number) => void} junta
 */
function verNomes(no, junta) {
  const verNome = (alvo) => {
    if (alvo?.type !== "Identifier") return;
    if (alvo.name.length <= 2 && !NOMES_CURTOS.has(alvo.name)) junta("nomes", alvo.loc.start.line);
  };
  if (no.type === "VariableDeclarator") verNome(no.id);
  if (no.type === "FunctionDeclaration" || no.type === "ClassMethod") {
    no.params.forEach((parametro) => verNome(parametro.left ?? parametro));
  }
}

/**
 * Apanha funções compridas de mais e parâmetros sem tipo. O `atualizar`, o `desenhar` e o
 * `constructor` não pedem tipos: é o motor que os chama, sempre com os mesmos valores.
 *
 * @param {object} no Um nó da árvore do código (Babel).
 * @param {object | null} pai
 * @param {object[]} comentarios
 * @param {(regra: string, linha: number) => void} junta
 */
function verFuncao(no, pai, comentarios, junta) {
  const linhas = no.loc.end.line - no.loc.start.line + 1;
  const comNome = no.type === "FunctionDeclaration" || no.type === "ClassMethod";
  if (comNome && linhas > LIMITES.linhasPorFuncao) junta("funcoes", no.loc.start.line);
  if (!comNome || !no.params.length) return;
  if (no.type === "ClassMethod" && ["atualizar", "desenhar", "constructor"].includes(no.key.name))
    return;
  const inicio = pai?.type.startsWith("Export") ? pai : no;
  const antes = comentarioAntes(inicio, comentarios);
  if ((antes.match(/@param\s*\{/g) ?? []).length < no.params.length)
    junta("tipos", no.loc.start.line);
}

/**
 * Apanha um `this.vida = 10` sem o campo declarado, com o tipo, no cimo da classe. O tipo também pode
 * estar no construtor. Cada campo conta uma vez.
 *
 * @param {object} classe
 * @param {object[]} comentarios
 * @param {(regra: string, linha: number) => void} junta
 */
function verCampos(classe, comentarios, junta) {
  const comTipo = new Set();
  const outros = new Set();
  for (const membro of classe.body.body) {
    const nome = membro.key?.name;
    if (membro.type !== "ClassProperty") {
      outros.add(nome);
    } else if (nome === "propriedades" && membro.static) {
      (membro.value?.properties ?? []).forEach((q) => comTipo.add(q.key?.name ?? q.key?.value));
    } else if (!membro.static) {
      const temTipo = /@type\s*\{/.test(comentarioAntes(membro, comentarios));
      if (temTipo) comTipo.add(nome);
      else junta("campos", membro.loc.start.line);
      outros.add(nome);
    }
  }
  visitar(classe.body, classe, (no) => {
    if (no.type !== "AssignmentExpression" || no.left.object?.type !== "ThisExpression") return;
    const nome = no.left.property?.name;
    if (no.left.computed || !nome || comTipo.has(nome) || outros.has(nome)) return;
    outros.add(nome);
    if (/@type\s*\{/.test(comentarioAntes(no, comentarios))) return;
    junta("campos", no.loc.start.line);
  });
}

/**
 * Vai buscar o comentário que está logo por cima de um nó.
 *
 * @param {object} no
 * @param {object[]} comentarios
 * @returns {string} O interior do comentário, ou vazio.
 */
function comentarioAntes(no, comentarios) {
  const linha = no.loc.start.line;
  const achado = comentarios.findLast((c) => c.end <= no.start && c.loc.end.line >= linha - 1);
  return achado?.value ?? "";
}

/**
 * Os ficheiros .js que são do projeto: sem o motor, o que se compila e o que vem de fora.
 * @param {{ pasta: string }} projeto
 * @returns {string[]}
 */
export function codigoDo(projeto) {
  return P.ficheiros(projeto)
    .filter((f) => !f.pasta && /\.m?js$/.test(f.caminho))
    .map((f) => f.caminho)
    .filter(
      (c) => !/^(motor|backoffice|dist|node_modules|terceiros)\//.test(c) && !c.endsWith(".min.js"),
    );
}

/**
 * Os problemas de leitura de cada ficheiro do projeto.
 *
 * @param {{ pasta: string }} projeto
 * @param {string | null} [soEste] Só este ficheiro.
 * @returns {{ ficheiro: string, problemas: ReturnType<typeof problemas> }[]} Os piores primeiro.
 */
export function relatorio(projeto, soEste = null) {
  const lista = soEste ? [soEste] : codigoDo(projeto);
  const peso = (r) => r.problemas.reduce((soma, q) => soma + q.n, 0);
  return lista
    .map((ficheiro) => ({ ficheiro, problemas: problemas(P.ler(projeto, ficheiro).texto) }))
    .filter((r) => r.problemas.length)
    .sort((a, b) => peso(b) - peso(a));
}

/**
 * Escreve a queixa de um ficheiro para uma pessoa ler.
 *
 * @param {ReturnType<typeof relatorio>[number]} queixa
 * @returns {string} Uma linha para mostrar.
 */
export function emTexto(queixa) {
  const partes = queixa.problemas.map(({ regra, mensagem, linhas }) => {
    const doFicheiroTodo = regra === "ficheiro" || regra === "cabecalho";
    return doFicheiroTodo ? mensagem : `${mensagem}, a começar na ${linhas[0]}`;
  });
  return `${queixa.ficheiro}: ${partes.join("; ")}.`;
}

/**
 * Arruma e grava. Devolve os ficheiros que mudaram e os que não se conseguiram ler.
 * @param {{ pasta: string }} projeto
 * @param {string | null} [soEste]
 */
export async function arrumarProjeto(projeto, soEste = null) {
  const mudaram = [];
  const falharam = [];
  for (const ficheiro of soEste ? [soEste] : codigoDo(projeto)) {
    const { texto } = P.ler(projeto, ficheiro);
    try {
      const novo = await arrumar(texto);
      if (novo === texto) continue;
      P.gravar(projeto, ficheiro, novo);
      mudaram.push(ficheiro);
    } catch (e) {
      falharam.push(`${ficheiro}: ${e.message.split("\n")[0]}`);
    }
  }
  return { mudaram, falharam };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [alvo, ficheiro] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  if (!alvo) {
    console.error("Uso: node programa/nucleo/legivel.mjs <projeto> [ficheiro] [--arrumar]");
    process.exit(2);
  }
  const projeto = P.achar(alvo);
  if (process.argv.includes("--arrumar")) console.log(await arrumarProjeto(projeto, ficheiro));
  const lista = relatorio(projeto, ficheiro);
  console.log(lista.length ? lista.map(emTexto).join("\n") : "Nada a dizer.");
}
