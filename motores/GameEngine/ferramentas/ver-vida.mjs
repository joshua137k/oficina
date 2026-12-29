#!/usr/bin/env node
// Abre as páginas da biblioteca VIDA no browser, para andar por elas e julgar cada parte.
//   node ferramentas/ver-vida.mjs                 abre http://127.0.0.1:8130
//   node ferramentas/ver-vida.mjs --porta 9000 --sem-abrir
// Serve exemplos/vida com o motor/ da raiz (sem copiar). Só este PC lhe chega. Ctrl+C para parar.
import { join } from "node:path";
import { MOTOR, RAIZ } from "./partilhado.mjs";
import { servirPelaLinha } from "./servir.mjs";

await servirPelaLinha({
  pasta: join(RAIZ, "exemplos", "vida"),
  motor: MOTOR,
  porta: 8130,
  argumentos: process.argv.slice(2),
});
