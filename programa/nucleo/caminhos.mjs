// Onde estão as coisas. Tudo parte da pasta Oficina.
import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const OFICINA = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const PROGRAMA = join(OFICINA, "programa");
export const NUCLEO = join(PROGRAMA, "nucleo");
export const MOTOR = join(OFICINA, "motores", "GameEngine");
export const FISICA = join(OFICINA, "motores", "Fisica");
export const SIMULACAO = join(OFICINA, "motores", "Simulacao");
export const TOOLS = join(OFICINA, "tools");
export const APPBUILDER = join(PROGRAMA, "compilador");
export const EDITOR = join(PROGRAMA, "editor");
export const PRONTO = join(NUCLEO, "pronto");
export const CASA = process.env.OFICINA_CASA || join(homedir(), ".oficina");
mkdirSync(CASA, { recursive: true });

const ativo = join(homedir(), ".appbuilder", "bin", "appbuilder.ps1");
export const PS1 = existsSync(ativo) ? ativo : join(APPBUILDER, "pc", "appbuilder.ps1");
const luzes = [
  process.env.LIGHTRENDER,
  join(OFICINA, "motores", "Luz", "lightrender.exe"),
  join(
    homedir(),
    "Desktop",
    "Projetos",
    "Light",
    "FASE3",
    "target",
    "release",
    "lightrender.exe",
  ),
];
export const LIGHTRENDER = luzes.find((c) => c && existsSync(c)) ?? null;
