// A Oficina abre sempre na mesma porta: o que os jogos guardam no browser é de cada endereço, e o endereço tem a porta.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CASA } from "./caminhos.mjs";
import { criarServidor } from "./servidor.mjs";

const CONFIG = join(CASA, "config.json");
// fora das portas que o sistema dá ao acaso a outros programas (no Windows a partir de 49152, no Linux de 32768)
const PRIMEIRA = 21730;
const QUANTAS = 20;
export const lerConfig = () => {
  try {
    return JSON.parse(readFileSync(CONFIG, "utf8"));
  } catch {
    return {};
  }
};
/** Junta estes campos ao config.json, sem perder os outros. */
export function gravarConfig(mais) {
  const c = { ...lerConfig(), ...mais };
  writeFileSync(CONFIG, JSON.stringify(c, null, 2));
  return c;
}

/** O servidor na porta de sempre. Se ela estiver ocupada, usa outra só desta vez e diz porquê em portaMudou. */
export async function servidorEstavel(opcoes = {}) {
  const sempre = lerConfig().porta;
  const portas = [
    ...new Set([sempre, ...Array.from({ length: QUANTAS }, (_, i) => PRIMEIRA + i)]),
  ].filter(Number.isInteger);
  for (const porta of portas) {
    const portaMudou =
      sempre && porta !== sempre
        ? `A porta ${sempre}, a de sempre, está ocupada (talvez por outra Oficina aberta). Desta vez uso a ${porta}: ao correr, os jogos não veem o que guardaram na outra.`
        : false;
    try {
      const s = await criarServidor({ ...opcoes, porta, portaMudou });
      if (!sempre) gravarConfig({ porta });
      return Object.assign(s, { portaMudou });
    } catch (e) {
      if (!["EADDRINUSE", "EACCES"].includes(e.code)) throw e;
    }
  }
  const s = await criarServidor({
    ...opcoes,
    porta: 0,
    portaMudou:
      "Não encontrei uma porta livre das de sempre. Desta vez os jogos não veem o que guardaram antes.",
  });
  return Object.assign(s, { portaMudou: true });
}
