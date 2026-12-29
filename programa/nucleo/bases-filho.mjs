// Um processo só para as bases de dados de um projeto a correr na Oficina. Quem o arranca é o bases.mjs.
// Está à parte porque o SQL vem do código do projeto: uma consulta sem fim prende este processo, e não a Oficina.
//   node bases-filho.mjs <pasta das bases, ou :memory:>
import { join } from "node:path";
import { DatabaseSync, constants } from "node:sqlite";

const pasta = process.argv[2];
const NOME_CERTO = /^[A-Za-z0-9_-]{1,40}$/;
/** As mesmas três palavras que decidem isto no Windows, no Linux (sqlite_on.go) e no Android (NativeBridge.kt). */
const DEVOLVE_LINHAS = /^\s*(SELECT|PRAGMA|WITH)/i;
const SO_COMENTARIOS = /^(\s|;|--[^\n]*(\n|$)|\/\*[\s\S]*?\*\/)*$/;
/** Estes pragmas mudam pastas do processo inteiro. */
const PRAGMAS_PROIBIDOS = new Set(["temp_store_directory", "data_store_directory"]);

/** @type {Map<string, DatabaseSync>} */
const abertas = new Map();

/**
 * O código de um projeto só chega às bases dele: não abre outros ficheiros do PC (ATTACH, VACUUM INTO).
 * O VACUUM normal também passa por aqui, com um nome vazio.
 * @param {number} acao @param {string | null} primeiro
 */
function autorizar(acao, primeiro) {
  if (acao === constants.SQLITE_ATTACH && primeiro !== "" && primeiro !== ":memory:")
    return constants.SQLITE_DENY;
  if (acao === constants.SQLITE_PRAGMA && PRAGMAS_PROIBIDOS.has(String(primeiro).toLowerCase()))
    return constants.SQLITE_DENY;
  return constants.SQLITE_OK;
}

/** @param {string} nome @returns {DatabaseSync} */
function abrir(nome) {
  if (!NOME_CERTO.test(nome)) throw new Error("nome de base de dados inválido");
  const jaAberta = abertas.get(nome);
  if (jaAberta) return jaAberta;
  const onde = pasta === ":memory:" ? pasta : join(pasta, `ab_${nome}.db`);
  // nas apps compiladas as chaves estrangeiras vêm desligadas, e aspas duplas à volta de um texto são aceites
  const base = new DatabaseSync(onde, {
    enableForeignKeyConstraints: false,
    enableDoubleQuotedStringLiterals: true,
    timeout: 5000,
  });
  base.exec("PRAGMA journal_mode = WAL");
  base.setAuthorizer(autorizar);
  abertas.set(nome, base);
  return base;
}

/** @param {unknown} valor Um parâmetro, tal como veio do JSON. */
function paraSql(valor) {
  if (typeof valor === "boolean") return valor ? 1 : 0;
  if (Number.isSafeInteger(valor)) return BigInt(valor); // sem isto, um inteiro ia como 5.0
  if (valor !== null && typeof valor === "object")
    throw new Error("um parâmetro só pode ser texto, número, verdadeiro ou falso, ou nulo");
  return valor;
}

/** Um BLOB vai como texto, se o for; senão em base64. @param {unknown} valor */
function paraJson(valor) {
  if (typeof valor === "bigint") return Number(valor);
  if (!(valor instanceof Uint8Array)) return valor;
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(valor);
  } catch {
    return Buffer.from(valor).toString("base64");
  }
}

/**
 * @param {{ nome: string, sql: string, parametros: unknown[] }} pedido
 * @returns {{ rows: object[] } | { changes: number, lastId: number }} O contrato do AppBridge.db.
 */
function correr({ nome, sql, parametros }) {
  const instrucao = abrir(nome).prepare(sql);
  // o SQLite só corre a primeira e cala-se: nas apps compiladas, o resto perdia-se ou corria conforme o sistema
  if (!SO_COMENTARIOS.test(sql.slice(sql.indexOf(instrucao.sourceSQL) + instrucao.sourceSQL.length)))
    throw new Error("uma instrução por chamada: separa-as em vários db.exec()");
  instrucao.setReadBigInts(true);
  const valores = parametros.map(paraSql);
  if (!DEVOLVE_LINHAS.test(sql)) {
    const { changes, lastInsertRowid } = instrucao.run(...valores);
    return { changes: Number(changes), lastId: Number(lastInsertRowid) };
  }
  const linhas = instrucao.all(...valores);
  return {
    rows: linhas.map((linha) =>
      Object.fromEntries(Object.entries(linha).map(([coluna, valor]) => [coluna, paraJson(valor)])),
    ),
  };
}

process.on("message", ({ numero, ...pedido }) => {
  let resposta;
  try {
    resposta = correr(pedido);
  } catch (erro) {
    resposta = { error: erro.message };
  }
  process.send({ numero, resposta });
});
process.on("disconnect", () => {
  for (const base of abertas.values()) base.close();
  process.exit(0);
});
