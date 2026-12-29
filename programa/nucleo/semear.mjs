// Deixa pronto em nucleo/pronto/ o Rust dos projetos novos (física 2D, 3D e real), para «Jogar» não esperar.
// Corre isto quando mudares motores/GameEngine/rust ou motores/Fisica/nucleo:  node programa/nucleo/semear.mjs
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { rustDoProjeto } from "../../motores/GameEngine/ferramentas/partilhado.mjs";
import { CASA, MOTOR, PRONTO } from "./caminhos.mjs";
import { hashDe, modulo } from "./rust.mjs";

export const MOLDES = { "2d": [], "3d": ["--3d"], real: ["--3d", "--fisica", "real"] };

/**
 * Faz um projeto novo desse tipo numa pasta temporária, usa o Rust dele e apaga-o.
 * @template T
 * @param {string} tipo
 * @param {(rust: import("./rust.mjs").Fonte) => T | Promise<T>} usar
 * @returns {Promise<T>}
 */
async function comRustNovo(tipo, usar) {
  const tmp = mkdtempSync(join(tmpdir(), "oficina-"));
  const p = join(tmp, "x");
  try {
    const r = spawnSync(
      process.execPath,
      [join(MOTOR, "ferramentas", "motor.mjs"), "novo", p, ...MOLDES[tipo]],
      { encoding: "utf8" },
    );
    if (r.status) throw new Error(r.stderr);
    return await usar(rustDoProjeto(p));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Módulo compilado de um projeto novo desse tipo: a pasta com backoffice.js e backoffice_bg.wasm. */
export const molde = (tipo, registo) =>
  comRustNovo(tipo, async (rust) => ({
    pasta: await modulo(rust, "backoffice", registo),
    hash: hashDe(rust),
  }));

/** Com que nome fica em pronto/ o módulo de um projeto novo desse tipo. @param {string} tipo */
export const hashDoMolde = (tipo) => comRustNovo(tipo, hashDe);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const novos = [];
  for (const t of Object.keys(MOLDES)) {
    const { pasta, hash } = await molde(
      t,
      (l) => /pronto|instalar|error/i.test(l) && console.log(l),
    );
    if (!existsSync(join(PRONTO, hash))) cpSync(pasta, join(PRONTO, hash), { recursive: true });
    novos.push(hash);
    console.log(t, hash);
  }
  // os que já não servem a nenhum molde continuam a poder ser compilados: só ocupam lugar aqui
  for (const d of readdirSync(PRONTO))
    if (/^[0-9a-f]{16}$/.test(d) && !novos.includes(d)) {
      cpSync(join(PRONTO, d), join(CASA, "compilados", d), { recursive: true });
      rmSync(join(PRONTO, d), { recursive: true, force: true });
    }
}
