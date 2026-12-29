// Abrir a app compilada num ambiente de teste (Windows, emulador Android, Linux). Usa o mesmo código do MCP «appbuilder», mas compila pelo caminho da Oficina.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { createTests } from "../compilador/mcp/testes.mjs";
import { Erro } from "./projetos.mjs";

/** O que se pode fazer com a app de teste, e a ferramenta do AppBuilder que o faz. */
export const ACOES = {
  abrir: "appbuilder_testar",
  verificar: "appbuilder_verificar",
  ecra: "appbuilder_ecra",
  tocar: "appbuilder_tocar",
  js: "appbuilder_js",
  registos: "appbuilder_registos",
  fechar: "appbuilder_fechar",
};

/** Como o compilador dá o nome ao ficheiro de cada alvo. */
const FICHEIRO = {
  windows: /-windows-amd64\.exe$/,
  linux: /-linux-amd64$/,
  android: /-teste\.apk$/,
};

/**
 * @typedef {object} Resposta
 * @property {Array<{ type: string, text?: string, data?: string, mimeType?: string }>} content
 * @property {boolean} [isError]
 */

/**
 * @param {string} texto
 * @param {boolean} [erro]
 * @returns {Resposta}
 */
const resposta = (texto, erro = false) => ({
  content: [{ type: "text", text: texto }],
  ...(erro ? { isError: true } : {}),
});

/**
 * @param {string} pasta
 * @returns {object} O app.json, depois de confirmar que dá para compilar.
 */
function lerApp(pasta) {
  if (!existsSync(join(pasta, "app.json"))) throw new Error("A pasta não tem app.json.");
  const app = JSON.parse(readFileSync(join(pasta, "app.json"), "utf8").replace(/^\uFEFF/, ""));
  for (const campo of ["name", "id", "version"])
    if (!app[campo]) throw new Error(`app.json: falta o campo "${campo}".`);
  return app;
}

/**
 * O que já está em dist/ para este alvo, o mais novo primeiro.
 * @param {string} pasta
 * @param {string} alvo
 * @returns {string}
 */
function jaCompilado(pasta, alvo) {
  const dist = join(pasta, "dist");
  const achados = existsSync(dist)
    ? readdirSync(dist)
        .filter((nome) => FICHEIRO[alvo].test(nome))
        .map((nome) => join(dist, nome))
        .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
    : [];
  if (!achados.length) throw new Error(`Não há nada em dist/ para ${alvo}. Compila primeiro.`);
  return achados[0];
}

/**
 * @param {object} oficina
 * @param {(projeto: object, alvo: string, teste: boolean) => object} oficina.compilar Devolve o trabalho.
 * @param {(pasta: string) => object} oficina.achar O projeto de uma pasta.
 */
export function criarEnsaios({ compilar, achar }) {
  /**
   * @param {string} pasta
   * @param {string} alvo
   * @param {boolean} compilarAgora
   * @returns {Promise<string>} O ficheiro a abrir.
   */
  async function construir(pasta, alvo, compilarAgora) {
    if (!compilarAgora) return jaCompilado(pasta, alvo);
    // no Android compila-se a versão de teste: instala-se ao lado da verdadeira e deixa inspecionar
    const trabalho = compilar(achar(pasta), alvo, alvo === "android");
    await trabalho.acabou;
    if (trabalho.estado !== "pronto")
      throw new Error("A compilação falhou.\n" + trabalho.registo.slice(-15).join("\n"));
    return trabalho.ficheiros[0].caminho;
  }

  const testes = createTests({ check: lerApp, build: construir, text: resposta });

  return {
    /**
     * @param {object} projeto
     * @param {string} acao Uma das chaves de ACOES.
     * @param {object} [argumentos] Os da ferramenta: alvo, seletor, texto, x, y, codigo…
     * @returns {Promise<Resposta>}
     */
    pedir(projeto, acao, argumentos = {}) {
      if (!ACOES[acao])
        throw new Erro(`ação desconhecida: ${acao} (há: ${Object.keys(ACOES).join(", ")})`);
      return testes.call(ACOES[acao], { ...argumentos, pasta: projeto.pasta });
    },
    fechar: () => testes.closeAll(),
  };
}
