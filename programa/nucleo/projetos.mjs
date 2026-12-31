// Projetos: a lista, criar, ler e gravar ficheiros. Nada sai da pasta do projeto.
import { PROJETOS } from "./pasta-projetos.mjs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import * as M from "../../motores/GameEngine/ferramentas/partilhado.mjs";
import { passar } from "../../motores/GameEngine/ferramentas/passar.mjs";
import { CASA, FISICA, MOTOR, NUCLEO, OFICINA, SIMULACAO } from "./caminhos.mjs";

const LISTA = join(CASA, "projetos.json");
const FORA = new Set([".git", "node_modules", "target", ".oficina"]);
export class Erro extends Error {
  constructor(m, codigo = 400) {
    super(m);
    this.codigo = codigo;
  }
}

const lerJson = (f, senao = null) => {
  try {
    return JSON.parse(readFileSync(f, "utf8"));
  } catch {
    return senao;
  }
};
export const idDe = (pasta) =>
  createHash("sha1").update(resolve(pasta).toLowerCase()).digest("hex").slice(0, 10);
export const marcaDe = (dados) => createHash("sha1").update(dados).digest("hex").slice(0, 16);

const guardadas = () => lerJson(LISTA, { pastas: [], recentes: {} });
const guardar = (l) => writeFileSync(LISTA, JSON.stringify(l, null, 2));

function descobrir() {
  const pastas = new Set();
  const ver = (raiz) => {
    try {
      for (const d of readdirSync(raiz, { withFileTypes: true }))
        if (d.isDirectory() && existsSync(join(raiz, d.name, "app.json")))
          pastas.add(join(raiz, d.name));
    } catch {
      /* não há */
    }
  };
  ver(PROJETOS);
  ver(resolve(OFICINA, ".."));
  ver(join(MOTOR, "exemplos"));
  if (existsSync(join(FISICA, "laboratorio", "app.json"))) pastas.add(join(FISICA, "laboratorio"));
  return pastas;
}

/** @param {string} pasta */
function temRust(pasta) {
  if (existsSync(join(pasta, "backoffice", "Cargo.toml"))) return true;
  try {
    return M.usaRustDaOficina(pasta);
  } catch {
    return false; // um motor.json estragado: o projeto tem de aparecer na lista na mesma
  }
}

export function descrever(pasta) {
  const app = lerJson(join(pasta, "app.json"));
  if (!app) return null;
  const cenas = existsSync(join(pasta, "projeto.json"));
  return {
    id: idDe(pasta),
    pasta,
    nome: app.name ?? basename(pasta),
    versao: app.version ?? "",
    app,
    tipo: cenas ? "jogo" : M.usaMotor(pasta) ? "jogo-codigo" : "app",
    simulacao: existsSync(join(pasta, "sim", "painel.js")),
    rust: temRust(pasta),
    icone: ["icon.png", "icone.png"].find((f) => existsSync(join(pasta, f))) ?? null,
    exemplo: pasta.startsWith(join(MOTOR, "exemplos")) || pasta.startsWith(FISICA),
  };
}

export function listar() {
  const l = guardadas();
  return [...new Set([...l.pastas, ...descobrir()])]
    .map(descrever)
    .filter(Boolean)
    .map((p) => ({ ...p, aberto: l.recentes[p.id] ?? 0 }))
    .sort((a, b) => b.aberto - a.aberto || a.exemplo - b.exemplo || a.nome.localeCompare(b.nome));
}
export function projeto(id) {
  const p = [...guardadas().pastas, ...descobrir()].find((x) => idDe(x) === id);
  const d = p && descrever(p);
  if (!d) throw new Erro("esse projeto já não existe", 404);
  return d;
}
/** Aceita um id, um caminho ou o nome da pasta (para as IA). */
export function achar(q) {
  if (!q) throw new Erro("falta dizer o projeto");
  if (isAbsolute(q)) return juntarPasta(q);
  const t = listar();
  const n = String(q).toLowerCase();
  const p =
    t.find((x) => x.id === q) ??
    t.find((x) => basename(x.pasta).toLowerCase() === n) ??
    t.find((x) => x.nome.toLowerCase() === n);
  if (!p)
    throw new Erro(
      `não encontrei o projeto «${q}». Há: ${t.map((x) => basename(x.pasta)).join(", ")}`,
      404,
    );
  return p;
}
export function marcarAberto(id) {
  const l = guardadas();
  l.recentes[id] = Date.now();
  guardar(l);
}
export function juntarPasta(pasta) {
  pasta = resolve(pasta);
  if (!existsSync(join(pasta, "app.json")))
    throw new Erro("essa pasta não tem app.json: não é um projeto do AppBuilder");
  const l = guardadas();
  if (!l.pastas.includes(pasta)) {
    l.pastas.push(pasta);
    guardar(l);
  }
  return descrever(pasta);
}

// ---------- ficheiros ----------
export function dentro(p, caminho) {
  if (typeof caminho !== "string" || caminho.includes("\0")) throw new Erro("caminho inválido");
  const f = resolve(p.pasta, caminho);
  const r = relative(p.pasta, f);
  if (r === ".." || r.startsWith(".." + sep) || isAbsolute(r))
    throw new Erro("esse caminho sai da pasta do projeto", 403);
  // uma ligação dentro do projeto também não pode levar para fora
  let existe = f;
  while (!existsSync(existe)) existe = dirname(existe);
  const real = relative(realpathSync(p.pasta), realpathSync(existe));
  if (real === ".." || real.startsWith(".." + sep) || isAbsolute(real))
    throw new Erro("esse caminho sai da pasta do projeto", 403);
  return f;
}
/**
 * Onde está mesmo um ficheiro do projeto. O motor/ de um projeto que não o tem é o da Oficina.
 * @param {{ pasta: string }} p
 * @param {string} caminho
 */
export function resolver(p, caminho) {
  const f = dentro(p, caminho);
  const c = relative(p.pasta, f).replaceAll(sep, "/");
  return (M.usaMotorDaOficina(p.pasta) && M.ficheiroDoMotor(c)) || f;
}
const doMotor = (c) => /^(motor|dist|\.git)([\\/]|$)/i.test(c.replace(/^[.\\/]+/, ""));
export function paraEscrever(p, caminho) {
  const f = dentro(p, caminho);
  const c = relative(p.pasta, f);
  if (!c) throw new Erro("falta o nome do ficheiro");
  if (doMotor(c))
    throw new Erro(
      `«${c.split(sep)[0]}» não se edita: é substituído pelo motor ou pela compilação`,
      403,
    );
  return f;
}
const E_GUIAO = /\bexport\s+default\s+class(?:\s+[\p{L}\p{N}_$]+)?\s+extends\s+Guiao\b/u;

export function ficheiros(p) {
  const saida = [];
  const ver = (d, prefixo) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (FORA.has(e.name) || (prefixo === "" && (e.name === "motor" || e.name === "dist")))
        continue;
      const c = prefixo + e.name;
      if (e.isDirectory()) {
        saida.push({ caminho: c, pasta: true });
        if (saida.length < 5000) ver(join(d, e.name), c + "/");
      } else {
        const caminhoReal = join(d, e.name);
        const item = { caminho: c, tamanho: statSync(caminhoReal).size };
        if (c.startsWith("guioes/") && c.endsWith(".js")) {
          try {
            item.guiao = E_GUIAO.test(readFileSync(caminhoReal, "utf8"));
          } catch {
            item.guiao = false;
          }
        }
        saida.push(item);
      }
    }
  };
  ver(p.pasta, "");
  return saida;
}
export function ler(p, caminho) {
  const f = resolver(p, caminho);
  if (!existsSync(f) || !statSync(f).isFile()) throw new Erro(`não existe: ${caminho}`, 404);
  const d = readFileSync(f);
  return { texto: d.toString("utf8"), marca: marcaDe(d) };
}
/** marca: a do conteúdo que se leu. Se o ficheiro mudou entretanto, recusa em vez de apagar o trabalho de outro. */
export function gravar(p, caminho, dados, marca) {
  const f = paraEscrever(p, caminho);
  if (marca !== undefined && existsSync(f) && marcaDe(readFileSync(f)) !== marca)
    throw new Erro("o ficheiro mudou no disco desde que o abriste", 409);
  mkdirSync(dirname(f), { recursive: true });
  const novo = Buffer.isBuffer(dados) ? dados : Buffer.from(String(dados), "utf8");
  const tmp = f + ".oficina-tmp";
  writeFileSync(tmp, novo);
  try {
    renameSync(tmp, f);
  } catch (e) {
    if (e.code !== "EPERM" && e.code !== "EBUSY") throw e;
    writeFileSync(f, novo);
    try {
      rmSync(tmp, { force: true });
    } catch {
      /* ignora */
    }
  }
  return { marca: marcaDe(novo) };
}
export function criarPasta(p, caminho) {
  mkdirSync(paraEscrever(p, caminho), { recursive: true });
}
/** Não apaga: muda para o lixo da Oficina, de onde se pode tirar. */
export function paraOLixo(p, caminho) {
  const f = paraEscrever(p, caminho);
  if (!existsSync(f)) throw new Erro("não existe: " + caminho, 404);
  const d = join(
    CASA,
    "lixo",
    new Date().toISOString().replace(/[:.]/g, "-") + "-" + basename(p.pasta),
  );
  mkdirSync(d, { recursive: true });
  const destino = join(d, basename(f));
  try {
    renameSync(f, destino);
  } catch {
    throw new Erro("não consegui mover para o lixo (o ficheiro está em uso, ou noutro disco)");
  }
  return { destino };
}

// ---------- criar ----------
const TIPOS = ["jogo", "jogo2d", "jogo-3d", "jogo-2d", "app", "app-gestao", "app-rust", "simulacao"];
/** A pasta de modelos/ de onde nasce cada tipo. O «app-rust» junta a dele por cima da «app». */
const MODELOS = { simulacao: "simulacao", "app-gestao": "app-gestao" };
export function criar({
  tipo = "jogo",
  nome,
  pasta = null,
  estilo = "limpo",
  vida = false,
  audio3d = false,
  fisica = "jogo",
  toque = true,
}) {
  if (!TIPOS.includes(tipo)) throw new Erro("tipo desconhecido: " + tipo);
  nome = String(nome ?? "").trim();
  if (!nome) throw new Erro("dá um nome ao projeto");
  const simples =
    nome
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Za-z0-9]+/g, "") || "Projeto";
  pasta = resolve(pasta || join(PROJETOS, simples));
  if (existsSync(join(pasta, "app.json"))) throw new Erro("já existe um projeto em " + pasta, 409);
  if (tipo.startsWith("jogo")) {
    motorMjs(
      "novo",
      pasta,
      ...(tipo === "jogo-2d" || tipo === "jogo2d" ? [] : ["--3d"]),
      "--nome",
      nome,
      "--estilo",
      estilo,
      ...(vida ? ["--vida"] : []),
      ...(audio3d ? ["--audio3d"] : []),
    );
    if (tipo === "jogo" || tipo === "jogo2d") {
      cpSync(join(NUCLEO, "modelos", tipo), pasta, { recursive: true });
      if (vida) juntarVida({ pasta });
      if (toque === false) mudarProjetoJson(pasta, { toque: false });
    }
  } else {
    cpSync(join(NUCLEO, "modelos", MODELOS[tipo] ?? "app"), pasta, {
      recursive: true,
    });
    if (tipo === "simulacao")
      cpSync(join(SIMULACAO, "sim"), join(pasta, "sim"), { recursive: true });
    if (tipo === "app-rust")
      cpSync(join(NUCLEO, "modelos", "app-rust"), pasta, { recursive: true });
    const id = simples.toLowerCase().replace(/^[^a-z]/, "a");
    for (const f of ["app.json", "index.html", tipo === "simulacao" ? "estudo.js" : "app.js"])
      writeFileSync(
        join(pasta, f),
        readFileSync(join(pasta, f), "utf8")
          .replaceAll(
            "NOME_DA_APP",
            f === "index.html" ? nome.replace(/[<>&"]/g, "") : nome.replace(/["\\]/g, ""),
          )
          .replaceAll("ID_DA_APP", id),
      );
  }
  if (tipo === "jogo" && fisica !== "jogo") {
    // quem pede a física real quer números certos: a gravidade de jogo (20) dava pêndulos e quedas errados sem aviso
    mudarProjetoJson(pasta, { gravidade: [0, -9.81, 0] });
    escolherFisica({ pasta }, fisica);
  }
  return juntarPasta(pasta);
}
/**
 * Muda campos do projeto.json, sem tocar nos outros.
 * @param {string} pasta
 * @param {object} campos
 */
function mudarProjetoJson(pasta, campos) {
  const { texto, marca } = ler({ pasta }, "projeto.json");
  const dados = { ...JSON.parse(texto), ...campos };
  gravar({ pasta }, "projeto.json", JSON.stringify(dados, null, 2) + "\n", marca);
}
/** Corre o motor.mjs, e devolve o que ele escreveu. @param {string[]} argumentos */
function motorMjs(...argumentos) {
  const r = spawnSync(process.execPath, [join(MOTOR, "ferramentas", "motor.mjs"), ...argumentos], {
    encoding: "utf8",
    windowsHide: true,
  });
  if (r.status !== 0) throw new Erro((r.stderr || r.stdout).trim());
  return r.stdout.trim();
}
/**
 * Num projeto com cópia do motor, troca-a pela de agora. Nos outros, anota que ele já foi visto com o motor de agora.
 * @param {{ pasta: string }} p
 */
export const atualizarMotor = (p) => motorMjs("atualizar", p.pasta);

/**
 * Um projeto com cópia do motor passa a usar o da Oficina.
 * @param {{ pasta: string }} p
 * @param {{ aceitar?: boolean, experimentar?: boolean }} opcoes
 */
export function usarMotorDaOficina(p, opcoes) {
  try {
    return passar(p.pasta, opcoes);
  } catch (erro) {
    throw new Erro(erro.message, 409);
  }
}

/**
 * O motor que um projeto usa, para o editor e para as IA.
 * @param {{ pasta: string }} p
 * @returns {{ proprio: boolean, mudou: boolean, antes: string | null, desde: string | null, agora: string } | null}
 */
export function estadoDoMotor(p) {
  if (!M.usaMotor(p.pasta)) return null;
  const { versao, desde } = M.lerNota(p.pasta);
  const proprio = M.temMotorProprio(p.pasta);
  const agora = M.versaoDoMotor();
  return { proprio, mudou: !proprio && versao !== agora, antes: versao, desde, agora };
}
/** O aviso para quem abre um projeto que ainda não foi visto com o motor de agora, ou "". @param {{ pasta: string }} p */
export function avisoDoMotor(p) {
  const motor = estadoDoMotor(p);
  if (!motor?.mudou) return "";
  const visto = motor.antes
    ? `Foi visto com a versão ${motor.antes}, em ${motor.desde}.`
    : "Nunca foi anotado.";
  return `O motor da Oficina mudou desde a última vez que este projeto foi visto. ${visto} Agora é a ${motor.agora}.`;
}
/** Texto a juntar quando a física é a real e a gravidade não é a da Terra. Não se muda sozinha: pode ser de propósito (a Lua, um jogo). */
export function avisoDaGravidade({ fisica = "jogo", gravidade = [0, -20, 0] }) {
  const g = Math.hypot(...gravidade);
  return fisica === "jogo" || Math.abs(g - 9.81) < 0.02
    ? ""
    : `. Aviso: a gravidade é ${String(+g.toFixed(3)).replace(".", ",")} m/s². Na Terra é 9,81: muda-a nas Definições se isto for um estudo`;
}
/** Troca o motor de física de um jogo com cenas: "jogo" (Rapier), "real" ou "preciso" (a física da Oficina). */
export function escolherFisica(p, qual) {
  if (!["jogo", "real", "preciso"].includes(qual))
    throw new Erro("física desconhecida: " + qual + " (há jogo, real e preciso)");
  const { texto, marca } = ler(p, "projeto.json");
  const j = JSON.parse(texto);
  const quer = qual === "jogo" ? "fisica3d" : "fisicareal";
  const rust = M.rustEscolhido(p.pasta);
  if (!rust) throw new Erro("este projeto não tem física");
  if (!rust.includes(quer))
    motorMjs("atualizar", p.pasta, "--fisica", qual === "jogo" ? "jogo" : "real");
  if ((j.fisica ?? "jogo") !== qual) {
    j.fisica = qual;
    gravar(p, "projeto.json", JSON.stringify(j, null, 2) + "\n", marca);
  }
  return "Física: " + qual + avisoDaGravidade(j);
}
/** Junta a biblioteca VIDA (animais, plantas, clima) a um jogo com cenas: passa a haver o nó Habitat. */
export function juntarVida(p) {
  const { texto, marca } = ler(p, "projeto.json");
  const j = JSON.parse(texto);
  // sem cópia do motor não há nada a juntar: a biblioteca está na Oficina, e vai na app porque o projeto.json a nomeia
  if (M.temMotorProprio(p.pasta)) motorMjs("atualizar", p.pasta, "--vida");
  j.modulos = [...new Set([...(j.modulos ?? []), "motor/vida/no.js"])];
  gravar(p, "projeto.json", JSON.stringify(j, null, 2) + "\n", marca);
  return "O nó Habitat já está disponível.";
}
/** Quantos ficheiros da cópia do motor deste projeto são diferentes dos do motor atual. 0 se ele não tem cópia. */
export function motorVelho(p) {
  if (!existsSync(join(p.pasta, "motor", "index.js"))) return 0;
  let n = 0;
  const ver = (a, b) => {
    for (const e of readdirSync(a, { withFileTypes: true })) {
      const x = join(a, e.name);
      const y = join(b, e.name);
      if (e.isDirectory()) {
        if (existsSync(y)) ver(x, y);
        else if (!["vida", "audio3d"].includes(e.name)) n++;
      } else if (
        !existsSync(y) ||
        statSync(x).size !== statSync(y).size ||
        !readFileSync(x).equals(readFileSync(y))
      )
        n++;
    }
  };
  ver(join(MOTOR, "motor"), join(p.pasta, "motor"));
  return n;
}
export const extensao = (f) => extname(f).slice(1).toLowerCase();
