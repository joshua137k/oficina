// Compila um projeto neste PC, sem servidor:  node compilar.mjs <pasta> <windows|android> [--teste]
// Parte da exportação para a Web, que já traz o motor e a física compilada: por isso não é preciso ter o Rust.
// Quem compila é o bin/appbuilder, o mesmo programa que corre num servidor de compilação.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { exportarHtml } from "../../nucleo/exportar-html.mjs";
import { COMPILADOR_DAQUI, FERRAMENTAS, ambiente, emFalta, estaPronto } from "./ferramentas.mjs";

const APPBUILDER = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "appbuilder");

/** @param {string} alvo */
function confirmarFerramentas(alvo) {
  if (!["windows", "android"].includes(alvo)) throw new Error("neste PC só se compila para windows ou android");
  if (estaPronto(alvo)) return;
  const nomes = emFalta(alvo).map(({ nome }) => nome);
  throw new Error(`Faltam ferramentas (${nomes.join(", ") || "SDK do Android"}): corre o install-compiler.cmd.`);
}

/**
 * Junta numa pasta o que o compilador precisa.
 * @param {string} pasta
 * @param {string} obra
 */
async function preparar(pasta, obra) {
  await exportarHtml(pasta, obra, console.log, { comZip: false });
  cpSync(join(pasta, "app.json"), join(obra, "app.json"));
  if (existsSync(join(pasta, "nativo"))) cpSync(join(pasta, "nativo"), join(obra, "nativo"), { recursive: true });
}

/**
 * @param {string} pasta
 * @param {string} alvo
 * @param {boolean} teste
 */
async function compilar(pasta, alvo, teste) {
  confirmarFerramentas(alvo);
  const obras = join(COMPILADOR_DAQUI, "obras");
  mkdirSync(obras, { recursive: true });
  // um nome curto: as ferramentas do Android param nos 260 caracteres que o Windows aceita num caminho
  const temporaria = mkdtempSync(join(obras, "o"));
  const obra = join(temporaria, "a");
  try {
    await preparar(pasta, obra);
    const argumentos = ["-X", "utf8", "-u", APPBUILDER, alvo, "-C", obra, "--no-share", ...(teste ? ["--test"] : [])];
    const python = join(FERRAMENTAS.python.pasta, FERRAMENTAS.python.prova);
    const feito = spawnSync(python, argumentos, { env: ambiente(), stdio: ["ignore", "inherit", "inherit"] });
    if (feito.status !== 0) throw new Error("a compilação falhou");
    const saida = join(pasta, "dist");
    cpSync(join(obra, "dist"), saida, { recursive: true });
    for (const nome of readdirSync(join(obra, "dist"))) console.log("Ficou em " + join(saida, nome));
  } finally {
    rmSync(temporaria, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

try {
  const [pasta, alvo, ...opcoes] = process.argv.slice(2);
  if (!pasta || !alvo) throw new Error("uso: node compilar.mjs <pasta> <windows|android> [--teste]");
  await compilar(resolve(pasta), alvo, opcoes.includes("--teste"));
} catch (erro) {
  console.error(erro.message);
  process.exitCode = 1;
}
