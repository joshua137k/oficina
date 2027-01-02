// O motor que os projetos usam sem o terem lá dentro.
//
// Um projeto só tem o que é dele. O código importa «./motor/…», e quem o corre vai buscar essa pasta aqui:
//   no browser   o servidor da Oficina (programa/nucleo/servidor.mjs) ou o «motor.mjs servir»
//   no Node      ligar-ao-motor.mjs
//   no Rust      rustDoProjeto(), que junta o jogo.rs do projeto ao Rust do motor
//   na app       montar(), que faz uma cópia completa para compilar ou exportar
//
// O que o projeto diz do motor está no motor.json dele:
//   versao    a versão do motor com que ele foi visto pela última vez (vem do conteúdo, não é um número à mão)
//   desde     o dia em que essa versão foi anotada
//   rust      o que se compila: ["fisica2d"], ["fisica3d"], ["fisicareal"], [] (só voxels e o jogo.rs), ou null (nada)
//   modulos   módulos grandes a juntar sempre ("audio3d", "vida"). Os que o código usa descobrem-se sozinhos
//
// Um projeto que ainda tenha a pasta motor/ usa a dele. Para passar a usar esta: passar.mjs.
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const MOTOR = join(RAIZ, "motor");
export const RUST = join(RAIZ, "rust");
/** A física da Oficina: só vai para os jogos que a escolheram. */
export const FISICA_REAL = resolve(RAIZ, "..", "Fisica", "nucleo");
/** A pasta da Oficina neste PC: definições, compilados e lixo. */
export const CASA = process.env.OFICINA_CASA || join(homedir(), ".oficina");

export const NOTA = "motor.json";
/** Módulos grandes que só vão para as apps que os usam. */
export const OPCIONAIS = ["audio3d", "vida", "descodificadores"];
/** Os ficheiros de backoffice/src que são do motor. O jogo.rs, e outros que lá estejam, são do projeto. */
export const RUST_DO_MOTOR = ["lib.rs", "fisica2d.rs", "fisica3d.rs", "fisicareal.rs", "varredura.rs", "voxel.rs"];

const FISICAS = ["fisica2d", "fisica3d", "fisicareal"];
const TEXTO = new Set([".js", ".mjs", ".html", ".json", ".css", ".rs", ".toml", ".md", ".glsl"]);
/** O que não é do projeto, ou que se volta a fazer: não vai numa cópia. */
const NAO_VAI = new Set([".git", ".oficina", "node_modules", "target", "dist", "build"]);

/**
 * O que um projeto diz do motor que usa.
 * @typedef {object} Nota
 * @property {string | null} versao
 * @property {string | null} desde
 * @property {string[] | null} rust
 * @property {string[]} modulos
 */

// ---------- o que um projeto tem ----------

/** @param {string} pasta */
export const temMotorProprio = (pasta) => existsSync(join(pasta, "motor", "index.js"));

/** Um jogo feito com este motor, com cópia dele ou sem ela. @param {string} pasta */
export const usaMotor = (pasta) =>
  temMotorProprio(pasta) ||
  existsSync(join(pasta, NOTA)) ||
  existsSync(join(pasta, "projeto.json"));

/** Usa o motor desta pasta, porque não tem outro. @param {string} pasta */
export const usaMotorDaOficina = (pasta) => usaMotor(pasta) && !temMotorProprio(pasta);

/**
 * A escolha escrita num Cargo.toml antigo: «default = ["fisica3d"]».
 * @param {string} pasta
 * @returns {string[] | null} null se o projeto não tem esse ficheiro
 */
export function rustDoCargo(pasta) {
  const cargo = join(pasta, "backoffice", "Cargo.toml");
  if (!existsSync(cargo)) return null;
  const escolha = readFileSync(cargo, "utf8").match(/^default = (\[.*?\])/m)?.[1] ?? "[]";
  return soFisicas(JSON.parse(escolha));
}

/** @param {unknown[]} lista */
const soFisicas = (lista) => lista.filter((nome) => FISICAS.includes(nome));

/** @param {string} pasta @returns {string[] | null} */
function rustPorOmissao(pasta) {
  const noCargo = rustDoCargo(pasta);
  const cenas = join(pasta, "projeto.json");
  if (noCargo || !existsSync(cenas)) return noCargo;
  const { fisica = "jogo" } = JSON.parse(readFileSync(cenas, "utf8"));
  if (fisica === "nenhuma") return null;
  return [fisica === "jogo" ? "fisica3d" : "fisicareal"];
}

/**
 * O que o projeto diz do motor. Sem motor.json, vê-se pelo que lá está.
 * @param {string} pasta
 * @returns {Nota}
 */
export function lerNota(pasta) {
  const ficheiro = join(pasta, NOTA);
  if (!existsSync(ficheiro))
    return { versao: null, desde: null, rust: rustPorOmissao(pasta), modulos: [] };
  let escrita;
  try {
    escrita = JSON.parse(readFileSync(ficheiro, "utf8"));
  } catch (erro) {
    throw new Error(`o ${NOTA} de ${pasta} tem um erro: ${erro.message}`);
  }
  return {
    versao: escrita.versao ?? null,
    desde: escrita.desde ?? null,
    rust: Array.isArray(escrita.rust) ? soFisicas(escrita.rust) : null,
    modulos: OPCIONAIS.filter((nome) => (escrita.modulos ?? []).includes(nome)),
  };
}

/** Escreve o motor.json, com a versão de agora. @param {string} pasta @param {Partial<Nota>} mais */
export function anotar(pasta, mais = {}) {
  const versao = versaoDoMotor();
  const antes = lerNota(pasta);
  const desde = antes.versao === versao ? antes.desde : new Date().toISOString().slice(0, 10);
  const nota = { ...antes, ...mais, versao, desde };
  writeFileSync(join(pasta, NOTA), JSON.stringify(nota, null, 2) + "\n");
  return nota;
}

/** Tem cópia do motor e também do Rust dele. @param {string} pasta */
const temRustProprio = (pasta) => temMotorProprio(pasta) && rustDoCargo(pasta) !== null;

/** O que se compila neste projeto, tenha ele a sua cópia ou não. @param {string} pasta @returns {string[] | null} */
export const rustEscolhido = (pasta) =>
  temRustProprio(pasta) ? rustDoCargo(pasta) : lerNota(pasta).rust;

/** O Rust do motor vem desta pasta. Pode vir mesmo que o projeto tenha a pasta motor/. @param {string} pasta */
export const usaRustDaOficina = (pasta) =>
  usaMotor(pasta) && !temRustProprio(pasta) && rustEscolhido(pasta) !== null;

/** Falta-lhe alguma coisa do motor: para o compilar é preciso montar(). @param {string} pasta */
export const estaIncompleto = (pasta) => usaMotorDaOficina(pasta) || usaRustDaOficina(pasta);

// ---------- a versão ----------

/**
 * Todos os ficheiros de uma pasta, por ordem, com «/» nos caminhos.
 * @param {string} pasta
 * @param {(nome: string, caminho: string) => boolean} serve
 * @returns {string[]} Relativos à pasta
 */
export function ficheirosDe(pasta, serve = () => true, prefixo = "") {
  if (!existsSync(pasta)) return [];
  const nomes = readdirSync(pasta, { withFileTypes: true });
  nomes.sort((a, b) => (a.name < b.name ? -1 : 1));
  return nomes
    .filter(({ name }) => serve(name, prefixo + name))
    .flatMap((nome) =>
      nome.isDirectory()
        ? ficheirosDe(join(pasta, nome.name), serve, `${prefixo}${nome.name}/`)
        : [prefixo + nome.name],
    );
}

/** O conteúdo sem os fins de linha do Windows: o Git muda-os, e o ficheiro é o mesmo. @param {string} ficheiro */
export function conteudo(ficheiro) {
  const dados = readFileSync(ficheiro);
  if (!TEXTO.has(extname(ficheiro).toLowerCase()) || !dados.includes("\r\n")) return dados;
  return Buffer.from(dados.toString("latin1").replaceAll("\r\n", "\n"), "latin1");
}

const semCompilados = (nome) => nome !== "target" && nome !== "pkg" && nome !== "Cargo.lock";
/** Um documento que muda não muda os jogos. @param {string} nome */
const contaParaVersao = (nome) => semCompilados(nome) && !nome.endsWith(".md");

/** A versão do motor: muda quando muda o motor, o Rust dele ou a física real. @returns {string} */
export function versaoDoMotor() {
  const conta = createHash("sha1");
  for (const [nome, pasta] of [
    ["motor", MOTOR],
    ["rust", RUST],
    ["fisica", FISICA_REAL],
  ])
    for (const caminho of ficheirosDe(pasta, contaParaVersao)) {
      conta.update(`${nome}/${caminho}\0`);
      conta.update(conteudo(join(pasta, caminho)));
    }
  return conta.digest("hex").slice(0, 12);
}

// ---------- ficheiros ----------

/**
 * O ficheiro do motor a que corresponde um caminho de um projeto: «motor/r3d/gltf.js».
 * @param {string} caminho Relativo à pasta do projeto
 * @returns {string | null} null se não for do motor, ou se sair dele
 */
export function ficheiroDoMotor(caminho) {
  const limpo = caminho.replaceAll("\\", "/").replace(/^(\.?\/)+/, "");
  if (!limpo.startsWith("motor/")) return null;
  const ficheiro = join(MOTOR, limpo.slice("motor/".length));
  const fora = relative(MOTOR, ficheiro);
  return fora.startsWith("..") || isAbsolute(fora) ? null : ficheiro;
}

/**
 * Verifica pelo cabeçalho JSON se um .glb ou .gltf usa Draco, meshopt ou KTX2/BasisU.
 * @param {string} ficheiro
 * @returns {boolean}
 */
function gltfUsaDescodificadores(ficheiro) {
  try {
    const dados = readFileSync(ficheiro);
    let texto = "";
    if (dados.length >= 20 && dados.readUInt32LE(0) === 0x46546c67) {
      const tam = Math.min(dados.readUInt32LE(12), dados.length - 20);
      texto = dados.subarray(20, 20 + tam).toString("utf8");
    } else if (dados.length < 4e6) {
      texto = dados.toString("utf8");
    }
    return /KHR_draco_mesh_compression|EXT_meshopt_compression|KHR_texture_basisu|image\/ktx2/i.test(texto);
  } catch {
    return false;
  }
}

/**
 * Os módulos grandes que este projeto usa: os que ele anotou e os que o código ou modelos dele pedem.
 * @param {string} pasta
 */
export function modulosUsados(pasta) {
  const usados = new Set(lerNota(pasta).modulos);
  const lidos = ficheirosDe(pasta, (nome, caminho) => !NAO_VAI.has(nome) && caminho !== "motor");
  for (const caminho of lidos) {
    const ext = extname(caminho).toLowerCase();
    const ficheiro = join(pasta, caminho);
    if (ext === ".ktx2") {
      usados.add("descodificadores");
      continue;
    }
    if ((ext === ".glb" || ext === ".gltf") && !usados.has("descodificadores")) {
      if (gltfUsaDescodificadores(ficheiro)) usados.add("descodificadores");
      continue;
    }
    if (![".js", ".mjs", ".html", ".json"].includes(ext)) continue;
    if (statSync(ficheiro).size > 4e6) continue;
    for (const [, nome] of readFileSync(ficheiro, "utf8").matchAll(/motor\/(audio3d|vida|descodificadores)\b/g))
      usados.add(nome);
  }
  return OPCIONAIS.filter((nome) => usados.has(nome));
}

// ---------- o Rust ----------

/** O Cargo.toml com a física escolhida. @param {string[]} rust */
function cargoCom(rust) {
  const escolha = `default = [${rust.map((nome) => `"${nome}"`).join(", ")}]`;
  const cargo = conteudo(join(RUST, "Cargo.toml")).toString();
  const texto = cargo.replace(/^default = \[.*\]$/m, escolha);
  if (!rust.includes("fisicareal")) return texto;
  return texto
    .replace("fisicareal = []", 'fisicareal = ["dep:fisica"]')
    .replace(
      "[dependencies]\n",
      '[dependencies]\nfisica = { path = "fisica-real", optional = true }\n',
    );
}

/** O Rust de um projeto sem cópia do motor, ou null se ele não tem Rust. @param {string} pasta */
export function rustDoProjeto(pasta) {
  const { rust } = lerNota(pasta);
  return rust && juntarRust(pasta, rust);
}

/**
 * O que é do projeto em backoffice/ (o jogo.rs e outros), com o Rust do motor por cima.
 * @param {string} pasta
 * @param {string[]} rust As físicas escolhidas
 * @returns {Map<string, Buffer>} Caminho dentro de backoffice/ -> conteúdo
 */
export function juntarRust(pasta, rust) {
  const junto = new Map();
  const por = (raiz, caminhos, para = "") => {
    for (const caminho of caminhos) junto.set(para + caminho, readFileSync(join(raiz, caminho)));
  };
  const dele = join(pasta, "backoffice");
  por(RUST, ["src/jogo.rs", ".cargo/config.toml"]);
  por(
    dele,
    ficheirosDe(dele, (nome) => semCompilados(nome) && nome !== "fisica-real"),
  );
  por(RUST, [".cargo/config.toml", ...RUST_DO_MOTOR.map((nome) => "src/" + nome)]);
  if (rust.includes("fisicareal")) {
    if (!existsSync(FISICA_REAL)) throw new Error("falta a pasta da física: " + FISICA_REAL);
    por(
      FISICA_REAL,
      ["Cargo.toml", ...ficheirosDe(join(FISICA_REAL, "src")).map((nome) => "src/" + nome)],
      "fisica-real/",
    );
  }
  junto.set("Cargo.toml", Buffer.from(cargoCom(rust)));
  return junto;
}

/** Escreve numa pasta o que juntarRust() juntou. @param {Map<string, Buffer>} junto @param {string} destino */
export function escreverRust(junto, destino) {
  for (const [caminho, dados] of junto) {
    const ficheiro = join(destino, caminho);
    mkdirSync(dirname(ficheiro), { recursive: true });
    writeFileSync(ficheiro, dados);
  }
}

// ---------- o projeto completo ----------

/** Copia o motor para dentro de uma pasta. @param {string} destino @param {string[]} modulos */
export function copiarMotor(destino, modulos) {
  const fora = OPCIONAIS.filter((nome) => !modulos.includes(nome)).map((nome) => join(MOTOR, nome));
  cpSync(MOTOR, join(destino, "motor"), {
    recursive: true,
    filter: (origem) => !fora.includes(origem),
  });
}

/**
 * Faz um projeto completo noutra pasta: o que é do projeto, o motor e o Rust dele. O projeto não muda.
 * Um projeto que tem a sua própria cópia do motor vai com essa. Uma app sem motor vai como está.
 * @param {string} pasta
 * @param {string} destino Uma pasta nova ou vazia
 */
export function montar(pasta, destino, { semEnsaios = false } = {}) {
  const motorDaqui = usaMotorDaOficina(pasta);
  const rustDaqui = usaRustDaOficina(pasta);
  mkdirSync(destino, { recursive: true });
  for (const nome of readdirSync(pasta)) {
    if (NAO_VAI.has(nome) || (semEnsaios && nome === "ensaios") || (rustDaqui && nome === "backoffice")) continue;
    cpSync(join(pasta, nome), join(destino, nome), {
      recursive: true,
      filter: (origem) => !/[\\/](node_modules|target|\.git)$/.test(origem),
    });
  }
  if (rustDaqui) escreverRust(rustDoProjeto(pasta), join(destino, "backoffice"));
  if (!motorDaqui) return;
  copiarMotor(destino, modulosUsados(pasta));
  anotar(destino, lerNota(pasta));
}
