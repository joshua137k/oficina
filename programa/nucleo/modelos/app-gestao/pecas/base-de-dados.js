// A base de dados da app (SQLite), e as mudanças de versão para quem já a tem instalada.

const sql = globalThis.AppBridge.db("dados");

/**
 * Corre uma instrução que muda a base de dados.
 * @param {string} instrucao Nunca lhe juntes texto do utilizador: usa «?».
 * @param {any[]} [valores] Um por cada «?».
 */
export const mudar = (instrucao, valores = []) => sql.exec(instrucao, valores);
/**
 * Corre uma consulta e devolve as linhas.
 *
 * @param {string} instrucao @param {any[]} [valores] @returns {Promise<Record<string, any>[]>}
 */
export const ler = (instrucao, valores = []) => sql.query(instrucao, valores);
/** Só a primeira linha, ou null. @param {string} instrucao @param {any[]} [valores] */
export const lerUma = async (instrucao, valores = []) => (await ler(instrucao, valores))[0] ?? null;

/**
 * Leva a base até à última versão. Corre ao abrir a app.
 * Para mudar as tabelas numa app já publicada, junta uma versão no fim.
 * Nunca mudes as antigas: já correram nos clientes.
 * @param {string[][]} versoes Cada versão é uma lista de instruções. Têm de poder correr duas vezes (IF NOT EXISTS).
 */
export async function atualizarTabelas(versoes) {
  await mudar("CREATE TABLE IF NOT EXISTS versao (numero INTEGER NOT NULL)");
  const { atual } = await lerUma("SELECT coalesce(max(numero), 0) AS atual FROM versao");
  if (atual > versoes.length)
    throw new Error("Estes dados são de uma versão mais nova da app. Atualiza a app.");
  for (let numero = atual + 1; numero <= versoes.length; numero++) {
    for (const instrucao of versoes[numero - 1]) await mudar(instrucao);
    await mudar("INSERT INTO versao (numero) VALUES (?)", [numero]);
  }
}
