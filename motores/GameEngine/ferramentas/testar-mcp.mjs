#!/usr/bin/env node
// Testes do MCP do motor: fala com ele por stdio como uma IA faria.   node ferramentas/testar-mcp.mjs
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const servidor = spawn(
  process.execPath,
  [join(dirname(fileURLToPath(import.meta.url)), "mcp.mjs")],
  { stdio: ["pipe", "pipe", "inherit"] },
);
const espera = new Map();
createInterface({ input: servidor.stdout }).on("line", (l) => {
  const m = JSON.parse(l);
  espera.get(m.id)?.(m);
});
let seq = 0;
const pedir = (method, params) =>
  new Promise((ok, falha) => {
    const id = ++seq;
    const t = setTimeout(() => falha(new Error("sem resposta a " + method)), 20000);
    espera.set(id, (m) => {
      clearTimeout(t);
      ok(m);
    });
    servidor.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
const chamar = async (name, args = {}) => {
  const { result } = await pedir("tools/call", { name, arguments: args });
  return {
    erro: result.isError === true,
    texto: result.content[0].text,
    imagem: result.content.some((c) => c.type === "image"),
  };
};

let bem = 0;
let mal = 0;
const ver = (nome, condicao) => {
  if (condicao) bem++;
  else {
    mal++;
    console.log("FALHOU: " + nome);
  }
};

const temp = mkdtempSync(join(tmpdir(), "motor-mcp-"));
try {
  const ini = await pedir("initialize", { protocolVersion: "2025-06-18" });
  ver(
    "initialize",
    ini.result.serverInfo.name === "gameengine" && ini.result.instructions.includes("motor_guia"),
  );
  const lista = (await pedir("tools/list")).result.tools;
  ver(
    "13 ferramentas",
    lista.length === 13 &&
      ["blender_modelo", "blender_validar", "blender_converter"].every((n) =>
        lista.some((t) => t.name === n),
      ),
  );

  const g = await chamar("motor_guia");
  ver(
    "guia base",
    !g.erro && g.texto.includes("Índice") && g.texto.includes("criarJogo") && g.texto.length < 8000,
  );
  ver(
    "secção por número",
    (await chamar("motor_guia", { seccao: "1" })).texto.startsWith("## 1. "),
  );
  ver(
    "secção por título",
    (await chamar("motor_guia", { seccao: "interface" })).texto.includes("criarInterface"),
  );
  ver("secção que não existe", (await chamar("motor_guia", { seccao: "xyzzy" })).erro);

  const ex = (await chamar("motor_exemplos")).texto;
  ver(
    "exemplos",
    ["modelos/2d", "modelos/3d", "exemplos/arena-3d", "exemplos/mundo-voxel"].every((n) =>
      ex.includes(n),
    ),
  );

  const p = (await chamar("motor_pesquisar", { texto: "criarInterface" })).texto;
  ver(
    "pesquisa",
    p.includes("motor/ui/index.js:") &&
      !/exemplos\/[^/]+\/motor\//.test(p) &&
      !p.includes("/dist/"),
  );
  ver("pesquisa vazia", (await chamar("motor_pesquisar", { texto: " " })).erro);

  const l = await chamar("motor_ler", { ficheiro: "motor/index.js", linhas: 2 });
  ver("ler", !l.erro && l.texto.includes("linhas 1-2"));
  for (const f of [
    "../../programa/compilador/README.md",
    "C:/Windows/win.ini",
    "motor/../../x",
    "ferramentas/../.git/config",
    "exemplos/arena-3d/dist",
  ]) {
    ver("recusa ler " + f, (await chamar("motor_ler", { ficheiro: f })).erro);
  }

  /** O que um jogo diz do motor. @param {string} pasta */
  const nota = (pasta) => JSON.parse(readFileSync(join(pasta, "motor.json"), "utf8"));
  for (const tipo of ["2d", "3d"]) {
    const pasta = join(temp, "jogo" + tipo);
    const r = await chamar("motor_novo", {
      pasta,
      tipo,
      estilo: "papel",
      nome: "Teste " + tipo,
      id: "pt.exemplo.teste" + tipo,
    });
    ver(
      "estilo " + tipo,
      !r.erro && readFileSync(join(pasta, "jogo.js"), "utf8").includes('estilo: "papel"'),
    );
    ver(
      "novo " + tipo,
      !r.erro &&
        ["app.json", "jogo.js", "index.html", "motor.json", "backoffice/src/jogo.rs"].every((f) =>
          existsSync(join(pasta, f)),
        ),
    );
    ver(
      "o motor não vai lá para dentro " + tipo,
      !existsSync(join(pasta, "motor")) &&
        readdirSync(join(pasta, "backoffice/src")).join() === "jogo.rs",
    );
    ver(
      "nome e física " + tipo,
      readFileSync(join(pasta, "app.json"), "utf8").includes("Teste " + tipo) &&
        nota(pasta).rust.join() === "fisica" + tipo,
    );
  }
  const jogo = join(temp, "jogo3d");
  writeFileSync(join(jogo, "jogo.js"), "// meu\n");
  ver(
    "novo não escreve por cima",
    (await chamar("motor_novo", { pasta: jogo, tipo: "2d", estilo: "limpo" })).erro,
  );
  ver(
    "novo pede um estilo que exista",
    (await chamar("motor_novo", { pasta: join(temp, "x"), tipo: "2d", estilo: "xyz" })).erro &&
      !existsSync(join(temp, "x")),
  );
  ver(
    "atualizar",
    !(await chamar("motor_atualizar", { pasta: jogo })).erro &&
      readFileSync(join(jogo, "jogo.js"), "utf8") === "// meu\n" &&
      nota(jogo).rust.join() === "fisica3d" &&
      !existsSync(join(jogo, "motor")),
  );

  // um projeto alheio com app.json e uma pasta motor/ não pode ser apagado
  const alheio = join(temp, "alheio");
  mkdirSync(join(alheio, "motor"), { recursive: true });
  writeFileSync(join(alheio, "app.json"), "{}");
  writeFileSync(join(alheio, "motor", "importante.txt"), "x");
  ver(
    "atualizar recusa projeto alheio",
    (await chamar("motor_atualizar", { pasta: alheio })).erro &&
      existsSync(join(alheio, "motor", "importante.txt")),
  );
  ver(
    "novo recusa projeto alheio",
    (await chamar("motor_novo", { pasta: alheio, tipo: "2d", estilo: "limpo" })).erro,
  );
  ver(
    "caminho relativo",
    (await chamar("motor_novo", { pasta: "jogo", tipo: "2d", estilo: "limpo" })).erro,
  );
  ver("ferramenta desconhecida", (await chamar("toString")).erro);

  // biblioteca VIDA
  ver(
    "vida_conhecimento calcula",
    (await chamar("vida_conhecimento", { lei: "froude", args: { v: 3, anca: 1 } })).texto.includes(
      "0.917",
    ),
  );
  ver(
    "vida_conhecimento procura",
    (await chamar("vida_conhecimento", { procurar: "erosão" })).texto.includes("erosaoFluvial"),
  );
  ver(
    "vida_conhecimento modelo",
    (
      await chamar("vida_conhecimento", {
        tema: "modelos",
        lei: "logistico",
        args: { N: 1, r: 1, K: 10, tempo: 30 },
      })
    ).texto.includes("fim"),
  );
  ver(
    "vida_conhecimento diz o que falta",
    (await chamar("vida_conhecimento", { lei: "froude", args: {} })).erro,
  );
  ver(
    "vida_especie",
    (await chamar("vida_especie", { especie: "dragao" })).texto.includes("inventado") &&
      (await chamar("vida_especie")).texto.includes("lobo"),
  );
  ver(
    "vida_especie nova",
    (
      await chamar("vida_especie", { ficha: { id: "x", massa: 30, dieta: { erva: 1 } } })
    ).texto.includes("derivados"),
  );
  ver(
    "vida_mundo",
    (await chamar("vida_mundo", { clima: "savana", geologia: { casas: 32 } })).texto.includes(
      "biomas",
    ),
  );
  ver(
    "vida_mundo recusa mapas enormes",
    (await chamar("vida_mundo", { geologia: { casas: 5000 } })).erro,
  );
  ver(
    "vida_simular",
    (
      await chamar("vida_simular", {
        clima: "temperadoOceanico",
        anos: 1,
        geologia: { casas: 20 },
        especies: ["veado", "lobo"],
      })
    ).texto.includes("persiste"),
  );
  const comVida = join(temp, "comvida");
  await chamar("motor_novo", { pasta: comVida, tipo: "3d", estilo: "limpo", vida: true });
  ver(
    "vida só vai para quem a pede",
    nota(comVida).modulos.join() === "vida" && nota(join(temp, "jogo3d")).modulos.length === 0,
  );
  await chamar("motor_atualizar", { pasta: comVida });
  ver("atualizar mantém a vida", nota(comVida).modulos.join() === "vida");

  // Blender: argumentos inválidos recusam-se sem abrir o Blender
  ver(
    "blender_modelo recusa saída que não é .glb",
    (await chamar("blender_modelo", { script: "x=1", saida: join(temp, "a.txt") })).erro,
  );
  ver(
    "blender_modelo recusa saída relativa",
    (await chamar("blender_modelo", { script: "x=1", saida: "a.glb" })).erro,
  );
  ver(
    "blender_modelo pede script ou ficheiro",
    (await chamar("blender_modelo", { saida: join(temp, "a.glb") })).erro,
  );
  ver(
    "blender_validar recusa ficheiro que não existe",
    (await chamar("blender_validar", { ficheiro: join(temp, "nao.glb") })).erro,
  );
  ver(
    "blender_converter recusa formato desconhecido",
    (
      await chamar("blender_converter", {
        ficheiro: join(temp, "x.exe"),
        saida: join(temp, "a.glb"),
      })
    ).erro,
  );
  // e, se o Blender existir neste PC, um modelo a sério
  const { acharBlender } = await import("./blender/blender.mjs");
  let temBlender = true;
  try {
    acharBlender();
  } catch {
    temBlender = false;
  }
  if (temBlender) {
    const glb = join(temp, "caixa.glb");
    const r = await chamar("blender_modelo", {
      saida: glb,
      vistas: ["frente", "3/4"],
      script: [
        "from motor_blender import *",
        "m = material('verde', (0.2, 0.8, 0.3))",
        "caixa('caixa', (1, 1, 1), pos=(0, 0, 0.5), mat=m)",
      ].join(String.fromCharCode(10)),
    });
    ver(
      "blender_modelo cria um .glb",
      !r.erro && existsSync(glb) && r.texto.includes("Triângulos: 12") && r.imagem,
    );
    const v = await chamar("blender_validar", { ficheiro: glb });
    ver("blender_validar lê o .glb", !v.erro && v.texto.includes("Triângulos: 12"));
    const mau = await chamar("blender_modelo", {
      saida: join(temp, "mau.glb"),
      script: "raise RuntimeError('de propósito')",
    });
    ver("erro no script dá erro claro", mau.erro && mau.texto.includes("de propósito"));
  }
} finally {
  servidor.stdin.end();
  rmSync(temp, { recursive: true, force: true });
}
console.log(`${bem} passaram, ${mal} falharam`);
process.exitCode = mal ? 1 : 0;
