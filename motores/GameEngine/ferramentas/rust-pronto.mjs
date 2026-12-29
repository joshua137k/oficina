// Onde está o Rust compilado de um projeto, neste PC. Usa-o o motor sem janela (motor/sem-janela/rust.js).
// Se o projeto tem Rust seu que ainda não foi compilado, compila-o, como o «Jogar» da Oficina.
import { join } from "node:path";
import { modulo } from "../../../programa/nucleo/rust.mjs";
import { rustDoProjeto, usaRustDaOficina } from "./partilhado.mjs";

/**
 * @param {string} pasta A do projeto.
 * @returns {Promise<string>} A pasta com o backoffice.js e o backoffice_bg.wasm.
 */
export function pastaDoRust(pasta) {
  const fonte = usaRustDaOficina(pasta) ? rustDoProjeto(pasta) : join(pasta, "backoffice");
  return modulo(fonte, "backoffice", console.log);
}
