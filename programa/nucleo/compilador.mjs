// Quem compila os projetos deste PC. Há três maneiras, e escolhe-se pelo que cá está:
//   extra      há um programa em programa/compilador/extra/compilar.mjs (junta-se à parte: ver CompiladorExtra)
//   servidor   há o comando pc/appbuilder.ps1, que envia para um servidor de compilação próprio
//   aqui       nenhum dos dois: compila neste PC, com as ferramentas que a pessoa instalar (compilador/aqui/)
// Para experimentar outra: OFICINA_COMPILAR=aqui.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { emFalta, estaPronto } from "../compilador/aqui/ferramentas.mjs";
import { APPBUILDER, PS1 } from "./caminhos.mjs";

const EXTRA = join(APPBUILDER, "extra", "compilar.mjs");
const AQUI = join(APPBUILDER, "aqui");
const POWERSHELL = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"];

/** @typedef {"extra" | "servidor" | "aqui"} Modo */

/**
 * Um extra é um programa que recebe «<pasta> <alvo> [--teste]», deixa o resultado em <pasta>/dist e escreve o que faz.
 * Com «--estado» diz só se está pronto. Acaba com o código 0 se correu bem.
 * @typedef {string} CompiladorExtra
 */

/** @returns {Modo} */
export function modoDeCompilar() {
  if (process.env.OFICINA_COMPILAR === "aqui") return "aqui";
  if (existsSync(EXTRA)) return "extra";
  return existsSync(join(APPBUILDER, "pc", "appbuilder.ps1")) ? "servidor" : "aqui";
}

/** O que a janela «Exportar» precisa de saber: para onde se compila, e o que falta instalar. */
export function infoDoCompilador() {
  const modo = modoDeCompilar();
  const alvos = modo === "aqui" ? ["windows", "android"] : ["windows", "android", "linux"];
  return {
    modo,
    alvos: alvos.map((alvo) => ({
      alvo,
      pronto: modo !== "aqui" || estaPronto(alvo),
      falta: modo === "aqui" ? emFalta(alvo).map(({ nome, megas }) => ({ nome, megas })) : [],
    })),
  };
}

/**
 * O programa a correr para compilar.
 * @param {string} pasta
 * @param {string} alvo
 * @param {boolean} teste Android: a versão de teste, que se instala ao lado da verdadeira
 * @returns {{ programa: string, argumentos: string[] }}
 */
export function comandoDeCompilar(pasta, alvo, teste) {
  const modo = modoDeCompilar();
  const deTeste = teste && alvo === "android";
  if (modo === "servidor")
    return {
      programa: "powershell.exe",
      argumentos: [...POWERSHELL, PS1, alvo, ...(deTeste ? ["-Test"] : [])],
    };
  const guiao = modo === "extra" ? EXTRA : join(AQUI, "compilar.mjs");
  return {
    programa: process.execPath,
    argumentos: [guiao, pasta, alvo, ...(deTeste ? ["--teste"] : [])],
  };
}

/** Abre uma janela de comandos com o instalador das ferramentas: é lá que se diz que sim. @param {string} alvo */
export function abrirInstalador(alvo) {
  if (!["windows", "android"].includes(alvo)) throw new Error("alvo desconhecido: " + alvo);
  const comando = `start "Oficina" "${process.execPath}" "${join(AQUI, "instalar.mjs")}" ${alvo} --janela`;
  spawn("cmd.exe", ["/d", "/s", "/c", `"${comando}"`], {
    windowsVerbatimArguments: true,
    detached: true,
    stdio: "ignore",
  }).unref();
  return true;
}

/** @returns {{ dePe: boolean, linhas: string[] }} */
function estadoDaqui() {
  const linhas = infoDoCompilador().alvos.map(({ alvo, pronto, falta }) => {
    const nomes = falta.map(({ nome }) => nome).join(", ") || "o SDK do Android";
    return `${alvo}: ${pronto ? "pronto" : `falta ${nomes}. Corre o install-compiler.cmd`}`;
  });
  return { dePe: true, linhas: ["Compila neste PC, sem servidor.", ...linhas] };
}

/**
 * Pergunta a quem compila se está pronto.
 * @returns {Promise<{ dePe: boolean, linhas: string[] }>}
 */
export function estadoDoCompilador() {
  const modo = modoDeCompilar();
  if (modo === "aqui") return Promise.resolve(estadoDaqui());
  const [programa, argumentos] =
    modo === "extra"
      ? [process.execPath, [EXTRA, "--estado"]]
      : ["powershell.exe", [...POWERSHELL, PS1, "doctor"]];
  return new Promise((ok) => {
    const filho = spawn(programa, argumentos, { windowsHide: true });
    const pedacos = [];
    filho.stdout.on("data", (dados) => pedacos.push(dados));
    filho.stderr.on("data", (dados) => pedacos.push(dados));
    const limite = setTimeout(() => filho.kill(), 30000);
    const acabar = (codigo) => {
      clearTimeout(limite);
      const saida = Buffer.concat(pedacos)
        .toString("utf8")
        .replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
      ok({ dePe: codigo === 0, linhas: saida.split(/\r?\n/).filter((linha) => linha.trim()) });
    };
    filho.on("error", () => acabar(1));
    filho.on("close", acabar);
  });
}
