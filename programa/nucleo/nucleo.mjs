#!/usr/bin/env node
// Arranca a Oficina.
//   node nucleo.mjs            abre o editor no browser
//   node nucleo.mjs --janela   (usado pelo programa) escreve o endereço em JSON e fecha quando a janela fechar
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CASA, OFICINA } from "./caminhos.mjs";
import { gravarConfig, servidorEstavel } from "./porta.mjs";
import { abrirBrowser } from "./servidor.mjs";
import { fechar } from "./ver.mjs";

const VIVO = join(CASA, "vivo.json");
const janela = process.argv.includes("--janela");
gravarConfig({ oficina: OFICINA, node: process.execPath });
if (janela) console.log = (...a) => console.error(...a); // a saída é só para o endereço

// se já estiver aberta, usa essa
let outra = null;
try {
  const v = JSON.parse(readFileSync(VIVO, "utf8"));
  if ((await fetch(v.url + "api/estado", { method: "POST", signal: AbortSignal.timeout(800) })).ok)
    outra = v;
} catch {
  /* não há */
}
if (outra && !janela) {
  console.log("A Oficina já está aberta: " + outra.url);
  if (!process.argv.includes("--sem-browser")) abrirBrowser(outra.url);
} else {
  const s = await servidorEstavel();
  if (s.portaMudou) console.log(s.portaMudou);
  writeFileSync(VIVO, JSON.stringify({ url: s.url, pid: process.pid }), { mode: 0o600 });
  const sair = () => {
    try {
      if (JSON.parse(readFileSync(VIVO, "utf8")).pid === process.pid) rmSync(VIVO);
    } catch {
      /* já não é minha */
    }
    fechar();
    s.parar();
    setTimeout(() => process.exit(0), 200);
  };
  process.on("SIGINT", sair);
  process.on("SIGTERM", sair);
  if (janela) {
    process.stdout.write(JSON.stringify({ url: s.url }) + "\n");
    process.stdin.resume();
    process.stdin.on("end", sair);
    process.stdin.on("error", sair);
  } else {
    console.log("Oficina aberta em " + s.url + "\nCtrl+C para fechar.");
    if (!process.argv.includes("--sem-browser")) abrirBrowser(s.url);
  }
}
