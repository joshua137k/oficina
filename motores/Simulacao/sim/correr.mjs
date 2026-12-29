// Correr um estudo sem janela: node sim/correr.mjs estudo.js temperatura=42.4 tampao=false [--csv curvas.csv]
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { correr, seriesEmCsv } from "./estudo.js";
const a = process.argv.slice(2), i = a.indexOf("--csv"), csv = i < 0 ? null : a.splice(i, 2)[1], [f = "estudo.js", ...l] = a;
const e = (await import(pathToFileURL(resolve(f)))).default, p = Object.fromEntries(l.map((t) => { const [k, v = ""] = t.split(/=(.*)/s), d = e.parametros[k]?.valor; return [k, typeof d === "number" ? Number(v) : typeof d === "boolean" ? v === "true" : v]; }));
try { const { series, ...r } = correr(e, p); if (csv) writeFileSync(csv, seriesEmCsv({ series })); console.log(JSON.stringify(r, null, 2)); } catch (x) { console.error(x.message); process.exit(1); }
