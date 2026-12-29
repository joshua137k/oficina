// A física em Rust, no Node: o mesmo ficheiro .wasm que o browser usa.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** @type {string} Quem compila e guarda o Rust, quando este motor é o da Oficina. */
const DA_OFICINA = fileURLToPath(new URL("../../ferramentas/rust-pronto.mjs", import.meta.url));

/** @type {Map<string, Promise<object>>} Um por pasta: as salas partilham-no, e cada uma tem o seu mundo lá dentro. */
const ligados = new Map();

/**
 * A pasta com o backoffice.js e o backoffice_bg.wasm deste projeto.
 * @param {string} pasta
 * @returns {Promise<string>}
 */
async function acharRust(pasta) {
  const exportado = join(pasta, "build", "ab-runtime", "backoffice");
  if (existsSync(DA_OFICINA)) {
    const { pastaDoRust } = await import(pathToFileURL(DA_OFICINA).href);
    return pastaDoRust(pasta);
  }
  if (existsSync(join(exportado, "backoffice.js"))) return exportado;
  throw new Error(
    `falta a física compilada em ${exportado}. Exporta o projeto outra vez na Oficina ` +
      "(«Projeto completo»), que a põe lá, ou diz onde está com «rust: <pasta>».",
  );
}

/** @param {string} onde @returns {Promise<object>} */
async function ligar(onde) {
  const rust = await import(pathToFileURL(join(onde, "backoffice.js")).href);
  await rust.default({ module_or_path: readFileSync(join(onde, "backoffice_bg.wasm")) });
  return rust;
}

/**
 * O módulo de Rust do projeto, pronto a usar.
 * @param {string} pasta A do projeto.
 * @param {string | null} [onde] A pasta com o Rust compilado, se não for a do costume.
 * @returns {Promise<object>}
 */
export async function abrirRust(pasta, onde = null) {
  const escolhida = onde ?? (await acharRust(pasta));
  if (!ligados.has(escolhida)) {
    const aLigar = ligar(escolhida);
    ligados.set(escolhida, aLigar);
    aLigar.catch(() => ligados.delete(escolhida));
  }
  return ligados.get(escolhida);
}
