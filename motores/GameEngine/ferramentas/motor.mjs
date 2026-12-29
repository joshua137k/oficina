#!/usr/bin/env node
// Os projetos deste motor, pela linha de comandos. Um projeto não tem o motor lá dentro: usa este (ver partilhado.mjs).
//
//   node motor.mjs novo <pasta> [--3d] [--estilo consola] [--nome "O Meu Jogo"] [--id pt.exemplo.jogo]
//   node motor.mjs atualizar <pasta>              anota no projeto a versão do motor de agora
//   node motor.mjs passar <pasta> [--ver] [--aceitar]
//                                                 um projeto com cópia do motor passa a usar este. --ver só compara
//   node motor.mjs exportar <pasta> [destino]     um projeto completo, com o motor, que corre e compila sozinho
//   node motor.mjs montar <pasta> <destino>       o mesmo, só com o que é preciso para compilar (usa-o o appbuilder)
//   node motor.mjs servir <pasta> [--porta 8765] [--sem-abrir]
//                                                 mostra o projeto no browser, sem a Oficina (e sem física)
//   node motor.mjs correr <ficheiro.mjs> [...]    corre no Node um ficheiro do projeto que importa o motor
//   node motor.mjs versao                         a versão do motor
//
//   novo e atualizar aceitam:
//     --fisica jogo|real     num jogo 3D, o Rapier ou a física da Oficina
//     --audio3d, --vida      módulos grandes que vão sempre na app, mesmo que o código não os nomeie
//
// Num projeto que ainda tem a pasta motor/, «atualizar» troca essa cópia pela de agora, como sempre fez.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { ESTILOS } from "../motor/ui/estilos.js";
import * as M from "./partilhado.mjs";
import { passar } from "./passar.mjs";
import { servirPelaLinha } from "./servir.mjs";

const [comando, destino, ...resto] = process.argv.slice(2);

/** @param {string} nome O valor escrito a seguir a uma opção. */
const opcao = (nome) => {
  const lugar = resto.indexOf(nome);
  return lugar >= 0 ? resto[lugar + 1] : undefined;
};

/** @param {string} mensagem @returns {never} */
function falhar(mensagem) {
  console.error(mensagem);
  process.exit(1);
}

/** A física pedida na linha de comandos, ou undefined. @returns {string[] | undefined} */
function fisicaPedida() {
  if (!resto.includes("--fisica")) return undefined;
  const nome = { jogo: "fisica3d", real: "fisicareal" }[opcao("--fisica")];
  return nome ? [nome] : falhar("--fisica: jogo ou real");
}

const modulosPedidos = () => M.OPCIONAIS.filter((nome) => resto.includes("--" + nome));

/** Troca a cópia do motor que um projeto tem pela de agora. @param {string} pasta */
function trocarCopia(pasta) {
  const modulos = M.OPCIONAIS.filter(
    (nome) => modulosPedidos().includes(nome) || existsSync(join(pasta, "motor", nome, "index.js")),
  );
  const backoffice = join(pasta, "backoffice");
  // um projeto sem backoffice (sem física, por exemplo só raytracing) continua sem Rust
  const rust =
    existsSync(backoffice) &&
    M.juntarRust(pasta, fisicaPedida() ?? M.rustEscolhido(pasta) ?? ["fisica2d"]);
  rmSync(join(pasta, "motor"), { recursive: true, force: true });
  M.copiarMotor(pasta, modulos);
  if (!rust) return;
  rmSync(join(backoffice, "fisica-real"), { recursive: true, force: true });
  M.escreverRust(rust, backoffice);
}

/** @param {string} pasta */
function atualizar(pasta) {
  if (!existsSync(join(pasta, "app.json"))) falhar("não há app.json em " + pasta);
  if (!M.usaMotor(pasta)) falhar("este projeto não usa o motor de jogos: " + pasta);
  if (M.temMotorProprio(pasta)) {
    trocarCopia(pasta);
    return console.log("motor atualizado em " + pasta);
  }
  const antes = M.lerNota(pasta);
  const modulos = M.OPCIONAIS.filter((nome) =>
    [...antes.modulos, ...modulosPedidos()].includes(nome),
  );
  const nota = M.anotar(pasta, { rust: fisicaPedida() ?? antes.rust, modulos });
  console.log(
    `${pasta} usa o motor da Oficina, versão ${nota.versao}` +
      (antes.versao && antes.versao !== nota.versao ? ` (antes ${antes.versao})` : ""),
  );
}

/** @param {string} pasta @param {string} nome */
function idDe(pasta) {
  const simples =
    basename(pasta)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "") || "jogo";
  return `pt.exemplo.${/^[a-z]/.test(simples) ? simples : "j" + simples}`;
}

/** @param {string} pasta */
function novo(pasta) {
  if (existsSync(join(pasta, "app.json")))
    falhar("já existe um projeto em " + pasta + " (usa «atualizar»)");
  const tresDimensoes = resto.includes("--3d");
  const estilo = opcao("--estilo") ?? "limpo";
  if (!Object.hasOwn(ESTILOS, estilo))
    falhar("estilo desconhecido: " + estilo + " (há: " + Object.keys(ESTILOS).join(", ") + ")");
  const nome = opcao("--nome") ?? basename(pasta);
  const rust = fisicaPedida() ?? [tresDimensoes ? "fisica3d" : "fisica2d"];
  const app = {
    id: opcao("--id") ?? idDe(pasta),
    name: nome,
    version: "0.1.0",
    orientation: "landscape",
    background_color: "#080a14",
    fullscreen: true,
  };
  mkdirSync(join(pasta, "backoffice", "src"), { recursive: true });
  writeFileSync(join(pasta, "app.json"), JSON.stringify(app, null, 2) + "\n");
  cpSync(join(M.RAIZ, "modelos", tresDimensoes ? "3d" : "2d"), pasta, { recursive: true });
  const pagina = join(pasta, "index.html");
  const titulo = nome.replace(/[<>&]/g, "");
  writeFileSync(pagina, readFileSync(pagina, "utf8").replaceAll("NOME_DO_JOGO", titulo));
  const jogo = join(pasta, "jogo.js");
  const codigo = readFileSync(jogo, "utf8");
  writeFileSync(jogo, codigo.replace('estilo: "limpo"', `estilo: "${estilo}"`));
  cpSync(join(M.RUST, "src", "jogo.rs"), join(pasta, "backoffice", "src", "jogo.rs"));
  M.anotar(pasta, { rust, modulos: modulosPedidos() });
  console.log(
    `projeto ${tresDimensoes ? "3D" : "2D"} criado em ${pasta}\n` +
      "usa o motor da Oficina: compila-o com a Oficina, ou exporta-o para teres um projeto completo",
  );
}

/** @param {string} pasta */
function passarPelaLinha(pasta) {
  const { feito, texto } = passar(pasta, {
    aceitar: resto.includes("--aceitar"),
    experimentar: resto.includes("--ver"),
  });
  console.log(texto);
  if (!feito && !resto.includes("--ver")) process.exitCode = 1;
}

/** Corre um ficheiro do projeto no Node, com o «./motor/…» dele ligado a este motor. @param {string} ficheiro */
function correr(ficheiro) {
  const ligar = pathToFileURL(join(M.RAIZ, "ferramentas", "ligar-ao-motor.mjs")).href;
  const { status } = spawnSync(process.execPath, ["--import", ligar, ficheiro, ...resto], {
    stdio: "inherit",
    cwd: dirname(ficheiro),
  });
  process.exitCode = status ?? 1;
}

/** @param {string} pasta */
function montar(pasta) {
  if (!resto[0]) falhar("falta a pasta de destino");
  const para = resolve(resto[0]);
  if (existsSync(join(para, "app.json"))) falhar("já existe um projeto em " + para);
  M.montar(pasta, para);
  console.log("projeto completo em " + para);
}

/** Vive no núcleo da Oficina, porque também compila o Rust. @param {string} pasta */
async function exportar(pasta) {
  const nucleo = resolve(M.RAIZ, "..", "..", "programa", "nucleo", "exportar.mjs");
  const { exportarProjeto } = await import(pathToFileURL(nucleo).href);
  const para = resto[0]?.startsWith("--") ? undefined : resto[0];
  const { texto } = await exportarProjeto(pasta, para && resolve(para), console.log);
  console.log(texto);
}

const COMANDOS = {
  novo,
  atualizar,
  montar,
  exportar,
  correr,
  passar: passarPelaLinha,
  servir: (pasta) => servirPelaLinha({ pasta, motor: M.MOTOR, argumentos: resto }),
};

if (comando === "versao") console.log(M.versaoDoMotor());
else if (!destino || !Object.hasOwn(COMANDOS, comando))
  falhar(
    readFileSync(import.meta.filename, "utf8")
      .split("\n")
      .slice(3, 19)
      .map((linha) => linha.replace(/^\/\/ ?/, ""))
      .join("\n"),
  );
else
  try {
    await COMANDOS[comando](resolve(destino));
  } catch (erro) {
    falhar(erro.message);
  }
