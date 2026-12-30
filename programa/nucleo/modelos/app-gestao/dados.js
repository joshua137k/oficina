// O que esta app guarda: artigos, e o que entra e sai de cada um.
// O stock não se guarda: é a soma dos movimentos. Assim nunca fica diferente do histórico.
import { ErroDeCampo } from "./pecas/formulario.js";
import { atualizarTabelas, ler, lerUma, mudar } from "./pecas/base-de-dados.js";

/** @type {string[][]} */
const VERSOES = [
  [
    `CREATE TABLE IF NOT EXISTS artigos (
      id INTEGER PRIMARY KEY,
      nome TEXT NOT NULL,
      referencia TEXT NOT NULL UNIQUE COLLATE NOCASE,
      categoria TEXT NOT NULL DEFAULT '',
      preco INTEGER NOT NULL,
      minimo INTEGER NOT NULL DEFAULT 0,
      arquivado INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE TABLE IF NOT EXISTS movimentos (
      id INTEGER PRIMARY KEY,
      artigo INTEGER NOT NULL REFERENCES artigos (id),
      quantos INTEGER NOT NULL,
      nota TEXT NOT NULL DEFAULT '',
      momento TEXT NOT NULL
    )`,
    "CREATE INDEX IF NOT EXISTS movimentos_do_artigo ON movimentos (artigo)",
    "CREATE TABLE IF NOT EXISTS definicoes (nome TEXT PRIMARY KEY, valor TEXT NOT NULL)",
  ],
];

/** Cria ou atualiza as tabelas da base de dados até à versão mais recente. */
export const prepararDados = () => atualizarTabelas(VERSOES);

/**
 * @typedef {object} Artigo
 * @property {number} id
 * @property {string} nome
 * @property {string} referencia
 * @property {string} categoria
 * @property {number} preco Em cêntimos.
 * @property {number} minimo Abaixo disto, está a acabar.
 * @property {number} stock
 */

const ARTIGOS = `
  SELECT a.id, a.nome, a.referencia, a.categoria, a.preco, a.minimo,
    coalesce((SELECT sum(m.quantos) FROM movimentos m WHERE m.artigo = a.id), 0) AS stock
  FROM artigos a WHERE a.arquivado = 0`;

/**
 * Lê todos os artigos que não estão arquivados.
 *
 * @returns {Promise<Artigo[]>}
 */
export const lerArtigos = () => ler(ARTIGOS);
/**
 * Lê um artigo pelo número. Devolve null se não houver.
 *
 * @param {number} id @returns {Promise<Artigo | null>}
 */
export const lerArtigo = (id) => lerUma(ARTIGOS + " AND a.id = ?", [id]);
/**
 * Diz se o artigo já chegou à quantidade mínima.
 *
 * @param {Artigo} artigo
 */
export const estaAAcabar = (artigo) => artigo.stock <= artigo.minimo;

/** Lê as categorias usadas nos artigos, sem repetir, por ordem. */
export async function lerCategorias() {
  const linhas = await ler(
    "SELECT DISTINCT categoria FROM artigos WHERE categoria <> '' AND arquivado = 0 ORDER BY categoria",
  );
  return linhas.map((linha) => linha.categoria);
}

/**
 * Guarda um artigo novo, ou muda um que já existe.
 * @param {Omit<Artigo, "id" | "stock">} artigo
 * @param {number | null} id null: é novo.
 * @returns {Promise<number>} O id.
 */
export async function guardarArtigo(artigo, id = null) {
  const { nome, referencia, categoria, preco, minimo } = artigo;
  const valores = [nome, referencia, categoria, preco, minimo ?? 0];
  try {
    if (id === null) {
      const { lastId } = await mudar(
        "INSERT INTO artigos (nome, referencia, categoria, preco, minimo) VALUES (?, ?, ?, ?, ?)",
        valores,
      );
      return lastId;
    }
    await mudar(
      "UPDATE artigos SET nome = ?, referencia = ?, categoria = ?, preco = ?, minimo = ? WHERE id = ?",
      [...valores, id],
    );
    return id;
  } catch (erro) {
    if (/unique/i.test(erro.message))
      throw new ErroDeCampo("referencia", "Já há um artigo com esta referência.");
    throw erro;
  }
}

/** Tira o artigo das listas. Os movimentos dele ficam no histórico, e a referência fica livre. @param {number} id */
export const arquivarArtigo = (id) =>
  mudar("UPDATE artigos SET arquivado = 1, referencia = referencia || ' #' || id WHERE id = ?", [
    id,
  ]);

/**
 * Regista uma entrada (positiva) ou uma saída (negativa). A conta e o registo são uma só instrução:
 * o stock nunca fica abaixo de zero, nem com dois cliques seguidos.
 * @param {{ artigo: number, quantos: number, nota: string }} movimento
 */
export async function registarMovimento({ artigo, quantos, nota }) {
  const { changes } = await mudar(
    `INSERT INTO movimentos (artigo, quantos, nota, momento)
     SELECT ?, ?, ?, ?
     WHERE coalesce((SELECT sum(quantos) FROM movimentos WHERE artigo = ?), 0) + ? >= 0`,
    [artigo, quantos, nota, new Date().toISOString(), artigo, quantos],
  );
  if (!changes) throw new ErroDeCampo("quantos", "Não há tantos em stock.");
}

const MOVIMENTOS = `
  SELECT m.id, m.artigo, a.nome, m.quantos, m.nota, m.momento
  FROM movimentos m JOIN artigos a ON a.id = m.artigo`;

/** Lê todos os movimentos, do mais recente para o mais antigo. */
export const lerMovimentos = () => ler(MOVIMENTOS + " ORDER BY m.id DESC");
/**
 * Lê os movimentos de um artigo, do mais recente para o mais antigo.
 *
 * @param {number} id
 */
export const lerMovimentosDoArtigo = (id) =>
  ler(MOVIMENTOS + " WHERE m.artigo = ? ORDER BY m.id DESC", [id]);

/**
 * Lê uma definição da app. Sem ela, devolve o valor dado.
 *
 * @param {string} nome @param {string} seNao
 */
export async function lerDefinicao(nome, seNao) {
  const linha = await lerUma("SELECT valor FROM definicoes WHERE nome = ?", [nome]);
  return linha?.valor ?? seNao;
}

/**
 * Grava uma definição da app, por cima da que houver.
 *
 * @param {string} nome @param {string} valor
 */
export const guardarDefinicao = (nome, valor) =>
  mudar("INSERT OR REPLACE INTO definicoes (nome, valor) VALUES (?, ?)", [nome, valor]);

/** Uns artigos para experimentar a app. */
export async function juntarExemplos() {
  const exemplos = [
    ["Café em grão 1 kg", "CAF-001", "Mercearia", 1290, 6, 14],
    ["Azeite virgem extra 75 cl", "AZE-075", "Mercearia", 849, 8, 5],
    ["Caderno A5 pautado", "CAD-A5", "Papelaria", 320, 10, 42],
    ["Pilhas AA, 4 unidades", "PIL-AA4", "Eletricidade", 499, 12, 12],
    ["Lâmpada LED E27 9 W", "LED-E27", "Eletricidade", 375, 10, 27],
  ];
  for (const [nome, referencia, categoria, preco, minimo, quantos] of exemplos) {
    const artigo = await guardarArtigo({ nome, referencia, categoria, preco, minimo });
    await registarMovimento({ artigo, quantos, nota: "Stock inicial" });
  }
}
