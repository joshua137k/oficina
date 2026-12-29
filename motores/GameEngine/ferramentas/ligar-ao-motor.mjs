// Para correr no Node código de um projeto que não tem a pasta motor/: um «import "./motor/…"» vai ao motor da Oficina.
//   node --import <esta pasta, como file:///>/ligar-ao-motor.mjs ensaio.mjs
//   node motor.mjs correr ensaio.mjs        (o mesmo, sem escrever o endereço)
//   import("…/ligar-ao-motor.mjs")          dentro de um programa, antes de importar o código do projeto
// Um projeto que tenha a sua própria pasta motor/ continua a usar a dele.
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { MOTOR, ficheiroDoMotor } from "./partilhado.mjs";

const AQUI = pathToFileURL(MOTOR).href + "/";

/**
 * O ficheiro do motor da Oficina a que um endereço corresponde, se ele apontar para o motor/ que um projeto não tem.
 * @param {string} endereco file:///…/Dobre/motor/cena/index.js
 * @returns {string | null} O endereço no motor da Oficina
 */
function noMotorDaOficina(endereco) {
  // o que o motor importa de si próprio já está certo, e quem corre sem licença para ler à volta dele não pode perguntar
  if (!endereco.startsWith("file:") || endereco.startsWith(AQUI)) return null;
  const partes = endereco.match(/^(file:.*)\/motor\/([^?#]+)(.*)$/);
  if (!partes) return null;
  const [, projeto, caminho, resto] = partes;
  const pasta = fileURLToPath(projeto + "/");
  if (!existsSync(join(pasta, "app.json")) || existsSync(join(pasta, "motor", "index.js")))
    return null;
  const ficheiro = ficheiroDoMotor("motor/" + decodeURIComponent(caminho));
  return ficheiro && pathToFileURL(ficheiro).href + resto;
}

registerHooks({
  resolve(pedido, contexto, seguinte) {
    const relativo = /^\.{0,2}\//.test(pedido);
    if (!relativo && !pedido.startsWith("file:")) return seguinte(pedido, contexto);
    const { href } = new URL(pedido, contexto.parentURL);
    return seguinte(noMotorDaOficina(href) ?? pedido, contexto);
  },
});
