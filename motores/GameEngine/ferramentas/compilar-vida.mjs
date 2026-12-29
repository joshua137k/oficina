#!/usr/bin/env node
// Compila vida-rust/ para WebAssembly e põe o resultado em motor/vida/vida.wasm.
//   node ferramentas/compilar-vida.mjs
// Precisa de Rust com o alvo wasm32-unknown-unknown (rustup target add wasm32-unknown-unknown).
// Só é preciso quando se muda vida-rust/: os jogos usam o ficheiro já compilado.
import { execFileSync } from "node:child_process";
import { copyFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const alvo = process.env.CARGO_TARGET_DIR ?? join(tmpdir(), "gameengine-vida"); // fora do projeto, para não o encher
execFileSync("cargo", ["build", "--release", "--lib", "--target", "wasm32-unknown-unknown"], {
  cwd: join(raiz, "vida-rust"),
  stdio: "inherit",
  env: { ...process.env, CARGO_TARGET_DIR: alvo },
});
const destino = join(raiz, "motor", "vida", "vida.wasm");
copyFileSync(join(alvo, "wasm32-unknown-unknown", "release", "vida.wasm"), destino);
console.log(`${destino} (${(statSync(destino).size / 1024).toFixed(0)} KB)`);
