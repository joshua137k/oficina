// O Rust dos projetos (física e o que for) compilado neste PC, para «Jogar» não precisar do servidor.
// O resultado fica guardado pelo conteúdo do código: só se compila quando ele muda.
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { escreverRust, ficheirosDe } from "../../motores/GameEngine/ferramentas/partilhado.mjs";
import { CASA, PRONTO } from "./caminhos.mjs";

const EXE = process.platform === "win32" ? ".exe" : "";
const cargo = () => {
  const c = join(homedir(), ".cargo", "bin", "cargo" + EXE);
  return existsSync(c) ? c : "cargo";
};

function correr(cmd, args, opcoes, registo) {
  return new Promise((ok, mal) => {
    const f = spawn(cmd, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"], ...opcoes });
    let texto = "";
    const juntar = (d) => {
      texto = (texto + d).slice(-20000);
      for (const l of String(d).split(/\r?\n/)) if (l.trim()) registo?.(l);
    };
    f.stdout.on("data", juntar);
    f.stderr.on("data", juntar);
    f.on("error", (e) =>
      mal(
        new Error(e.code === "ENOENT" ? "este PC não tem o Rust instalado (rustup.rs)" : e.message),
      ),
    );
    f.on("close", (c) =>
      c === 0
        ? ok(texto)
        : mal(
            new Error(
              texto
                .split("\n")
                .filter((l) => /error|erro/i.test(l))
                .slice(0, 12)
                .join("\n") || texto.slice(-1500),
            ),
          ),
    );
  });
}

/** Por pastas, e dentro de cada uma pelo nome. @param {string} a @param {string} b */
function porOrdem(a, b) {
  const deA = a.split("/");
  const deB = b.split("/");
  const lugar = deA.findIndex((parte, i) => parte !== deB[i]);
  return deA[lugar] < deB[lugar] ? -1 : 1;
}

/**
 * O código de um módulo: uma pasta, ou o que rustDoProjeto() juntou de um projeto sem cópia do motor.
 * @typedef {string | Map<string, Buffer>} Fonte
 */

/** @param {Fonte} fonte @returns {string} O mesmo código dá sempre o mesmo, venha de onde vier */
export function hashDe(fonte) {
  const conta = createHash("sha1");
  const naPasta = typeof fonte === "string";
  const nomes = naPasta
    ? ficheirosDe(fonte, (nome) => !["target", "pkg", "Cargo.lock"].includes(nome))
    : [...fonte.keys()];
  for (const nome of nomes.sort(porOrdem)) {
    const dados = naPasta ? readFileSync(join(fonte, nome)) : fonte.get(nome);
    conta.update(nome + "\0");
    conta.update(dados.toString("utf8").replaceAll("\r\n", "\n"));
  }
  return conta.digest("hex").slice(0, 16);
}

const aCompilar = new Map();
/** Devolve a pasta com <nome>.js e <nome>_bg.wasm. @param {Fonte} fonte */
export async function modulo(fonte, nome, registo) {
  const h = hashDe(fonte);
  for (const d of [join(PRONTO, h), join(CASA, "compilados", h)])
    if (existsSync(join(d, nome + ".js"))) return d;
  if (!aCompilar.has(h))
    aCompilar.set(
      h,
      compilar(fonte, nome, h, registo).finally(() => aCompilar.delete(h)),
    );
  return aCompilar.get(h);
}

async function compilar(fonte, nome, h, registo) {
  registo?.(`A compilar o Rust de «${nome}» neste PC (só acontece quando o código muda)...`);
  const obra = join(CASA, "obra", h);
  const saida = join(CASA, "compilados", h);
  const alvo = join(CASA, "alvo");
  rmSync(obra, { recursive: true, force: true });
  if (typeof fonte === "string")
    cpSync(fonte, obra, { recursive: true, filter: (f) => !/[\\/](target|pkg)$/.test(f) });
  else escreverRust(fonte, obra);
  await correr(
    cargo(),
    ["build", "--release", "--target", "wasm32-unknown-unknown"],
    { cwd: obra, env: { ...process.env, CARGO_TARGET_DIR: alvo, CARGO_TERM_COLOR: "never" } },
    registo,
  );
  const versao = readFileSync(join(obra, "Cargo.lock"), "utf8").match(
    /name = "wasm-bindgen"\r?\nversion = "([^"]+)"/,
  )?.[1];
  if (!versao) throw new Error("o módulo não usa wasm-bindgen");
  const raiz = join(CASA, "ferramentas", "wasm-bindgen-" + versao);
  const wb = join(raiz, "bin", "wasm-bindgen" + EXE);
  if (!existsSync(wb)) {
    registo?.(
      "A instalar a ferramenta wasm-bindgen " + versao + " (só uma vez, cerca de 2 minutos)...",
    );
    await correr(
      cargo(),
      ["install", "wasm-bindgen-cli", "--version", versao, "--locked", "--root", raiz],
      {},
      registo,
    );
  }
  const pacote = readFileSync(join(obra, "Cargo.toml"), "utf8")
    .match(/^\s*name\s*=\s*"([^"]+)"/m)[1]
    .replaceAll("-", "_");
  const tmp = saida + ".tmp";
  rmSync(tmp, { recursive: true, force: true });
  await correr(
    wb,
    [
      "--target",
      "web",
      "--no-typescript",
      "--out-name",
      nome,
      "--out-dir",
      tmp,
      join(alvo, "wasm32-unknown-unknown", "release", pacote + ".wasm"),
    ],
    {},
    registo,
  );
  mkdirSync(join(CASA, "compilados"), { recursive: true });
  rmSync(saida, { recursive: true, force: true });
  renameSync(tmp, saida);
  rmSync(obra, { recursive: true, force: true });
  registo?.("Rust pronto.");
  return saida;
}
