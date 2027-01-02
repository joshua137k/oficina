// Exportar um projeto para a Web: uma pasta com HTML, JavaScript e a física já compilada, e a mesma pasta num .zip.
// Serve em qualquer alojamento de ficheiros, também dentro de uma subpasta: todos os caminhos são relativos.
// É também daqui que parte a compilação para Windows e Android neste PC (compilar-aqui.mjs).
import { createHash } from "node:crypto";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  copiarMotor,
  ficheirosDe,
  modulosUsados,
  rustDoProjeto,
  usaMotorDaOficina,
  usaRustDaOficina,
} from "../../motores/GameEngine/ferramentas/partilhado.mjs";
import { APPBUILDER } from "./caminhos.mjs";
import { prepararDestino } from "./exportar.mjs";
import { Erro } from "./projetos.mjs";
import {
  auditarRecursosExportados,
  otimizarModelosExportados,
  otimizarTexturasExportadas,
} from "./otimizar-export.mjs";
import { podeSair } from "./rede.mjs";
import { modulo } from "./rust.mjs";
import { escreverZip } from "./zip.mjs";

/** Diz que a pasta foi feita por uma exportação, e por isso outra a pode refazer. */
const MARCA = join("ab-runtime", "exportado.json");
/** Pastas da raiz que não são do jogo: o código em Rust e o que já se exportou. */
const PASTAS_DE_FORA = new Set(["backoffice", "modulos", "nativo", "build", "dist", "node_modules", "target", "ensaios"]);
/** Notas para a Oficina e para o compilador. O jogo não as lê. */
const FICHEIROS_DE_FORA = new Set(["app.json", "motor.json", "correr.mjs", "recursos.uid.json"]);
/** O que uma página num browser não tem, por mais que o app.json o peça. */
const SO_NAS_APPS = {
  sqlite: "os dados em SQLite",
  native: "os módulos nativos",
  sync: "a sincronização entre aparelhos",
  bluetooth: "o Bluetooth",
};

/**
 * Um browser recusa módulos de JavaScript numa página aberta com dois cliques. Sem isto, via-se um ecrã vazio.
 */
const AVISO_SEM_SERVIDOR = `<script>
if (location.protocol === "file:") {
  addEventListener("DOMContentLoaded", () => {
    document.body.innerHTML =
      '<p style="max-width:34em;margin:20vh auto;padding:0 1em;font:18px/1.5 system-ui;color:#222;background:#fff">' +
      "Este jogo tem de estar num site. Aberto com dois cliques, o browser bloqueia-o. " +
      "Na Oficina, carrega em «Exportar» e depois em «Abrir no browser», ou envia a pasta para um alojamento.</p>";
  });
}
</script>`;

/** @typedef {{ pasta: string, zip: string | null, texto: string, avisos: string[], bytes: number }} Exportado */

/** @param {string} pasta */
export const destinoDoHtml = (pasta) => join(pasta, "dist", "html");

/**
 * Um nome de ficheiro sem acentos nem espaços: «Máquinas» fica «Maquinas».
 * @param {string} nome
 */
function nomeDeFicheiro(nome) {
  const semAcentos = nome.normalize("NFKD").replace(/\p{M}/gu, "");
  return semAcentos.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "jogo";
}

/**
 * Lê a lista «naoExportar» do projeto.json, normalizada com barras «/».
 * @param {string} pasta
 * @returns {string[]}
 */
function lerNaoExportar(pasta) {
  const f = join(pasta, "projeto.json");
  if (!existsSync(f)) return [];
  try {
    const pj = JSON.parse(readFileSync(f, "utf8").replace(/^\uFEFF/, ""));
    if (!Array.isArray(pj.naoExportar)) return [];
    return pj.naoExportar
      .filter((x) => typeof x === "string" && x.trim())
      .map((x) => x.trim().replaceAll("\\", "/").replace(/^\.?\//, "").replace(/\/+$/, ""))
      .filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * Diz se um caminho está excluído pela lista «naoExportar».
 * @param {string} caminho
 * @param {string[]} lista
 * @returns {boolean}
 */
function estaExcluido(caminho, lista) {
  for (const item of lista) {
    if (caminho === item || caminho.startsWith(item + "/")) return true;
  }
  return false;
}

/**
 * Os ficheiros do projeto que vão para o site, e os que ficam por não serem coisas de uma página.
 * @param {string} pasta
 * @param {string[]} naoExportar
 */
function escolherFicheiros(pasta, naoExportar = []) {
  const vao = [];
  const ficam = [];
  const candidatos = ficheirosDe(
    pasta,
    (nome, caminho) =>
      !nome.startsWith(".") &&
      !PASTAS_DE_FORA.has(caminho) &&
      !FICHEIROS_DE_FORA.has(caminho) &&
      !estaExcluido(caminho, naoExportar),
  );
  for (const caminho of candidatos)
    (podeSair({ pasta }, caminho, join(pasta, caminho)) ? vao : ficam).push(caminho);
  return { vao, ficam };
}

/**
 * Os módulos em Rust que o jogo carrega, com o código de cada um.
 * @param {string} pasta
 * @returns {{ nome: string, codigo: import("./rust.mjs").Fonte }[]}
 */
function modulosEmRust(pasta) {
  const soltos = join(pasta, "modulos");
  const lista = (existsSync(soltos) ? readdirSync(soltos) : []).map((nome) => ({
    nome,
    codigo: join(soltos, nome),
  }));
  if (!usaRustDaOficina(pasta)) lista.unshift({ nome: "backoffice", codigo: join(pasta, "backoffice") });
  const comCodigo = lista.filter(({ codigo }) => existsSync(join(codigo, "Cargo.toml")));
  if (usaRustDaOficina(pasta)) comCodigo.unshift({ nome: "backoffice", codigo: rustDoProjeto(pasta) });
  return comCodigo;
}

/**
 * Calcula um código curto de versão (SHA-1) para cada ficheiro .js/.mjs/.css exportado.
 * @param {string} para
 * @returns {Map<string, string>}
 */
function versoesDosFicheiros(para) {
  const mapa = new Map();
  for (const f of ficheirosDe(para)) {
    if (!/\.(?:m?js|css)$/i.test(f)) continue;
    const h = createHash("sha1").update(readFileSync(join(para, f))).digest("hex").slice(0, 8);
    mapa.set(f, h);
  }
  return mapa;
}

const IMPORTMAP = /<script[^>]*type=["']importmap["'][^>]*>([\s\S]*?)<\/script>/gi;

/**
 * O que a página já dizia no importmap dela (por exemplo, onde está uma biblioteca).
 * @param {string} texto Da página.
 * @param {string} caminho
 * @returns {{ imports?: Record<string, string>, scopes?: Record<string, Record<string, string>> }}
 */
function importmapDaPagina(texto, caminho) {
  const junto = {};
  for (const [, conteudo] of texto.matchAll(IMPORTMAP)) {
    let mapa;
    try {
      mapa = JSON.parse(conteudo);
    } catch (erro) {
      throw new Erro(`o importmap de ${caminho} não é JSON válido: ${erro.message}`);
    }
    for (const parte of ["imports", "scopes"])
      if (mapa[parte]) junto[parte] = { ...junto[parte], ...mapa[parte] };
  }
  return junto;
}

/**
 * O endereço para onde a página mandava um nome, relativo e com a versão do ficheiro, se ele for do projeto.
 * @param {string} endereco
 * @param {string} caminho Da página.
 * @param {Map<string, string> | null} versoes
 * @returns {string}
 */
function enderecoDoSite(endereco, caminho, versoes) {
  if (typeof endereco !== "string" || !/^(\/(?!\/)|\.\.?\/)/.test(endereco)) return endereco;
  const ficheiro = new URL(endereco, `http://site/${caminho}`).pathname.slice(1);
  const raiz = "../".repeat(caminho.split("/").length - 1) || "./";
  const versao = endereco.includes("?") ? null : versoes?.get(ficheiro);
  if (versao) return `${raiz}${ficheiro}?v=${versao}`;
  return endereco.startsWith("/") ? raiz + endereco.slice(1) : endereco;
}

/**
 * Monta a etiqueta <script type="importmap"> da página: o que ela já trazia, mais a versão de cada ficheiro.
 * Uma página só pode ter um, por isso juntam-se.
 * @param {string} texto Da página.
 * @param {string} caminho
 * @param {Map<string, string> | null} versoes
 * @returns {string}
 */
function etiquetaImportMap(texto, caminho, versoes) {
  const raiz = "../".repeat(caminho.split("/").length - 1) || "./";
  const mapa = importmapDaPagina(texto, caminho);
  const doSite = (endereco) => enderecoDoSite(endereco, caminho, versoes);
  const acertar = (nomes) =>
    Object.fromEntries(
      Object.entries(nomes).map(([nome, endereco]) => [
        nome.startsWith("/") ? raiz + nome.slice(1) : nome,
        doSite(endereco),
      ]),
    );
  const imports = {};
  for (const [ficheiro, versao] of versoes ?? [])
    if (/\.m?js$/i.test(ficheiro)) imports[raiz + ficheiro] = `${raiz}${ficheiro}?v=${versao}`;
  Object.assign(imports, acertar(mapa.imports ?? {}));
  const saida = { imports };
  if (mapa.scopes) {
    saida.scopes = {};
    for (const [ambito, nomes] of Object.entries(mapa.scopes))
      saida.scopes[ambito.startsWith("/") ? raiz + ambito.slice(1) : ambito] = acertar(nomes);
  }
  if (!Object.keys(imports).length && !saida.scopes) return "";
  // um «<» no meio podia fechar a etiqueta
  return `<script type="importmap">${JSON.stringify(saida).replaceAll("<", "\\u003c")}</script>`;
}

/**
 * Acerta uma página: junta-lhe o importmap com versões, a ponte e troca os caminhos que começam em «/» por relativos.
 * @param {string} texto
 * @param {string} caminho Da página, a partir da raiz do site
 * @param {Map<string, string> | null} [versoes]
 */
export function acertarPagina(texto, caminho, versoes = null) {
  const raiz = "../".repeat(caminho.split("/").length - 1) || "./";
  let pagina = texto
    .replace(IMPORTMAP, "")
    .replace(/<script[^>]*src=["'][^"']*ab-runtime\/bridge\.js["'][^>]*><\/script>/gi, "")
    .replace(/\b(src|href)=(["'])\/(?!\/)/gi, `$1=$2${raiz}`);
  if (versoes?.size) {
    pagina = pagina.replace(
      /\b(src|href)=(["'])(\.\/|\.\.\/)*([\w./-]+\.(?:m?js|css))\2/gi,
      (tudo, attr, aspa, pref, rel) => {
        if (rel === "ab-runtime/bridge.js") return tudo;
        const h = versoes.get(rel);
        return h ? `${attr}=${aspa}${pref ?? ""}${rel}?v=${h}${aspa}` : tudo;
      },
    );
  }
  const mapa = etiquetaImportMap(texto, caminho, versoes);
  const etiquetas = `${mapa}${AVISO_SEM_SERVIDOR}<script src="${raiz}ab-runtime/bridge.js"></script>`;
  return /<head[^>]*>/i.test(pagina)
    ? pagina.replace(/<head[^>]*>/i, (cabeca) => cabeca + etiquetas)
    : etiquetas + pagina;
}

/** A ponte procura os módulos na raiz do site. Aqui passa a procurá-los ao lado dela. @param {string} destino */
function escreverPonte(destino) {
  const original = readFileSync(join(APPBUILDER, "core", "bridge.js"), "utf8");
  const relativa = original.replaceAll("`/ab-runtime/", "`./");
  if (relativa === original) throw new Error("a ponte mudou: já não procura os módulos em /ab-runtime/");
  writeFileSync(join(destino, "ab-runtime", "bridge.js"), relativa);
}

/** @param {object} app O app.json @param {string[]} ficam Os ficheiros que não foram */
function avisosDe(app, ficam) {
  const semBrowser = (app.permissions ?? []).filter((nome) => SO_NAS_APPS[nome]);
  const avisos = semBrowser.map((nome) => `Num browser não funciona: ${SO_NAS_APPS[nome]}.`);
  if (ficam.length) {
    const alguns = ficam.slice(0, 6).join(", ") + (ficam.length > 6 ? "…" : "");
    avisos.push(`Ficaram de fora ${ficam.length} ficheiros que uma página não usa: ${alguns}`);
  }
  return avisos;
}

/**
 * Exporta um projeto para a Web.
 * @param {string} pasta
 * @param {string} [destino] Por omissão, dist/html dentro do projeto
 * @param {(linha: string) => void} [registo]
 * @param {{ comZip?: boolean }} [opcoes]
 * @returns {Promise<Exportado>}
 */
export async function exportarHtml(
  pasta,
  destino,
  registo,
  { comZip = true, otimizarImagens = true, otimizarModelos = true } = {},
) {
  pasta = resolve(pasta);
  if (!existsSync(join(pasta, "app.json"))) throw new Erro("não há app.json em " + pasta);
  if (!existsSync(join(pasta, "index.html"))) throw new Erro("não há index.html em " + pasta);
  const app = JSON.parse(readFileSync(join(pasta, "app.json"), "utf8").replace(/^\uFEFF/, ""));
  const para = resolve(destino || destinoDoHtml(pasta));
  // primeiro o Rust: se não compilar, a exportação anterior fica como estava
  const compilados = [];
  for (const { nome, codigo } of modulosEmRust(pasta))
    compilados.push({ nome, lugar: await modulo(codigo, nome, registo) });
  prepararDestino(pasta, para, MARCA);
  const naoExportar = lerNaoExportar(pasta);
  const { vao, ficam } = escolherFicheiros(pasta, naoExportar);
  for (const caminho of vao) {
    mkdirSync(dirname(join(para, caminho)), { recursive: true });
    copyFileSync(join(pasta, caminho), join(para, caminho));
  }
  const notasOtim = [...auditarRecursosExportados(para, vao).avisos];
  if (otimizarImagens) notasOtim.push(...otimizarTexturasExportadas(para, vao, registo).avisos);
  let comprimiuModelos = false;
  if (otimizarModelos) {
    const res = await otimizarModelosExportados(para, vao, registo);
    notasOtim.push(...res.avisos);
    comprimiuModelos = res.convertidos > 0;
  }
  if (usaMotorDaOficina(pasta)) {
    const modulos = modulosUsados(pasta);
    if (comprimiuModelos && !modulos.includes("descodificadores")) modulos.push("descodificadores");
    copiarMotor(para, modulos);
  }
  mkdirSync(join(para, "ab-runtime"), { recursive: true });
  for (const { nome, lugar } of compilados)
    cpSync(lugar, join(para, "ab-runtime", nome), { recursive: true });
  escreverPonte(para);
  const versoes = versoesDosFicheiros(para);
  for (const caminho of vao.filter((nome) => /\.html?$/i.test(nome)))
    writeFileSync(
      join(para, caminho),
      acertarPagina(readFileSync(join(para, caminho), "utf8"), caminho, versoes),
    );
  const marca = { nome: app.name, versao: app.version };
  writeFileSync(join(para, MARCA), JSON.stringify(marca, null, 2) + "\n");
  return acabar(app, para, { ficam, comZip, extras: notasOtim });
}

/**
 * Faz o .zip ao lado da pasta e diz o que saiu.
 * @param {object} app
 * @param {string} para
 * @param {{ ficam: string[], comZip: boolean, extras?: string[] }} opcoes
 * @returns {Exportado}
 */
function acabar(app, para, { ficam, comZip, extras = [] }) {
  const avisos = [...avisosDe(app, ficam), ...extras];
  const linhas = [`«${app.name}» para a Web, em ${para}`];
  let zip = null;
  let bytes = 0;
  if (comZip) {
    zip = join(dirname(para), `${nomeDeFicheiro(app.name)}-${app.version}-html.zip`);
    escreverZip(para, ficheirosDe(para), zip);
    bytes = statSync(zip).size;
    linhas.push(`O mesmo num .zip (${(bytes / 1048576).toFixed(1)} MB): ${zip}`);
    linhas.push("Envia a pasta, ou o .zip, para qualquer alojamento de sites. Também funciona dentro de uma subpasta.");
  }
  return { pasta: para, zip, texto: [...linhas, ...avisos].join("\n"), avisos, bytes };
}
