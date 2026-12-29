// Modelos 3D: a página que os mostra e a conversão para .glb pelo Blender.
// Também corre sozinho, noutro processo (o Blender pode demorar minutos e não pode prender o servidor):
//   node modelos3d.mjs <modelo.fbx> <saida.glb>
import { spawn } from "node:child_process";
import { existsSync, renameSync, rmSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { EDITOR, MOTOR } from "./caminhos.mjs";
import * as P from "./projetos.mjs";

export const CONVERTE = /\.(fbx|obj|stl|ply|dae|usd|usdc|usda)$/i;

/** O que a origem isolada de um projeto serve para o visualizador. Devolve false se o caminho não é daqui. */
export function servirModelo(c, { base, id, res, servir, espia }) {
  if (c === `modelo/${id}/`) {
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    });
    res.end(
      `<!doctype html><html lang="pt"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><base href="${base}/p/${id}/">${espia}<link rel="stylesheet" href="${base}/modelo.css"><title>Modelo 3D</title></head><body><script type="module" src="${base}/modelo.js"></script></body></html>`,
    );
    return true;
  }
  if (["modelo.js", "modelo.css", "esqueleto.js"].includes(c)) {
    servir(res, join(EDITOR, c));
    return true;
  }
  if (c.startsWith("oficina-motor/")) {
    const raiz = join(MOTOR, "motor");
    const f = join(raiz, c.slice(14));
    if (relative(raiz, f).startsWith("..")) throw new P.Erro("esse caminho sai do motor", 403);
    servir(res, f);
    return true;
  }
  return false;
}

/** Do que o Blender escreve só a última linha explica alguma coisa. */
const porque = (t) =>
  `o Blender não converteu o modelo. O ficheiro pode estar estragado ou ser de uma versão que ele não lê. Ele disse: ${String(t).trim().split("\n").at(-1).trim().slice(0, 300) || "nada"}`;
const aCorrer = new Map(); // destino -> promessa: dois cliques não lançam dois Blenders
/** Converte um modelo do projeto para .glb, na mesma pasta. O original fica como está. */
export function converterModelo(p, caminho, { substituir = false } = {}) {
  if (!CONVERTE.test(caminho)) throw new P.Erro("só converto fbx, obj, stl, ply, dae e usd");
  const origem = P.dentro(p, caminho);
  const novo = caminho.replace(CONVERTE, ".glb");
  const destino = P.paraEscrever(p, novo);
  if (!existsSync(origem)) throw new P.Erro("não existe: " + caminho, 404);
  if (aCorrer.has(destino)) return aCorrer.get(destino);
  if (existsSync(destino) && !substituir) throw new P.Erro("já existe " + novo, 409);
  const provisorio = destino.replace(/\.glb$/, `.oficina-${process.pid}.glb`);
  const t = new Promise((ok, mal) => {
    const f = spawn(process.execPath, [fileURLToPath(import.meta.url), origem, provisorio], {
      windowsHide: true,
    });
    let sai = "";
    let erro = "";
    f.stdout.on("data", (d) => (sai += d));
    f.stderr.on("data", (d) => (erro += d));
    f.on("error", mal);
    f.on("exit", (cod) => {
      try {
        const rel = JSON.parse(sai.trim().split("\n").at(-1) || "null");
        if (cod !== 0 || !rel?.ok || !existsSync(provisorio))
          throw new P.Erro(porque(rel?.erro ?? erro), 500);
        renameSync(provisorio, destino);
        ok({
          caminho: novo,
          triangulos: rel.modelo.triangulos,
          ossos: rel.modelo.ossos,
          animacoes: rel.modelo.animacoes,
          avisos: rel.modelo.avisos,
        });
      } catch (e) {
        rmSync(provisorio, { force: true });
        mal(e instanceof P.Erro ? e : new P.Erro(porque(erro || e.message), 500));
      }
    });
  }).finally(() => aCorrer.delete(destino));
  aCorrer.set(destino, t);
  return t;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { executarBlender } =
    await import("../../motores/GameEngine/ferramentas/blender/blender.mjs");
  try {
    const r = executarBlender({ importar: process.argv[2], saida: process.argv[3] });
    console.log(JSON.stringify(r));
    process.exitCode = r.ok ? 0 : 1;
  } catch (e) {
    console.log(JSON.stringify({ ok: false, erro: e.message }));
    process.exitCode = 1;
  }
}
