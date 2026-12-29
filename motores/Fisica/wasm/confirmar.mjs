// Impressão digital de cada cena no browser (WASM). Tem de ser igual à do PC (cargo test -p fisica-wasm -- --nocapture).
import { readFileSync } from "node:fs";
const { instance: { exports: f } } = await WebAssembly.instantiate(readFileSync(new URL("../laboratorio/fisica.wasm", import.meta.url)));
for (let i = 0; i < f.cenas(); i++) {
  const t = performance.now(), h = f.impressao(i, 60) >>> 0;
  console.log(i, h.toString(16).padStart(8, "0"), ((performance.now() - t) / 60).toFixed(2) + " ms");
}
