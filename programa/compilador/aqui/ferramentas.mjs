// As ferramentas para compilar neste PC, sem servidor: o que são, de onde vêm e se já cá estão.
// Vêm sempre do site de quem as faz. Cada descarregamento confere-se com a marca (hash) escrita aqui.
// Ficam todas em ~/.oficina/compilador: para as tirar, apaga essa pasta.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { CASA } from "../../nucleo/caminhos.mjs";

export const COMPILADOR_DAQUI = join(CASA, "compilador");
const TOOLS = join(COMPILADOR_DAQUI, "tools");
const TAR = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
const PARTES_DO_ANDROID = ["platforms;android-34", "build-tools;34.0.0"];

/**
 * @typedef {object} Ferramenta
 * @property {string} nome
 * @property {string} para O que faz, para quem a vai descarregar
 * @property {string[]} alvos
 * @property {number} megas
 * @property {string} endereco
 * @property {[string, string]} marca O tipo de hash e o valor, publicados por quem faz a ferramenta
 * @property {string} pasta Onde fica
 * @property {string} prova Um ficheiro que só existe se ela estiver completa
 * @property {boolean} [solta] O .zip não traz uma pasta à volta de tudo
 */

/** @type {Record<string, Ferramenta>} */
export const FERRAMENTAS = {
  python: {
    nome: "Python 3.13",
    para: "corre o compilador",
    alvos: ["windows", "android"],
    megas: 11,
    endereco: "https://www.python.org/ftp/python/3.13.9/python-3.13.9-embed-amd64.zip",
    marca: ["sha256", "91d828c2da3a029b41699e918674a0cb379c02cf20dab9c501306885f837402a"],
    pasta: join(TOOLS, "python"),
    prova: "python.exe",
    solta: true,
  },
  go: {
    nome: "Go 1.27",
    para: "faz o .exe",
    alvos: ["windows"],
    megas: 79,
    endereco: "https://go.dev/dl/go1.27.5.windows-amd64.zip",
    marca: ["sha256", "d32fac0b088b92c35df5c230fd5e8a71f3b68c5196c5c53dd349cbcb989e1847"],
    pasta: join(TOOLS, "go"),
    prova: "bin/go.exe",
  },
  java: {
    nome: "Java 17 (Eclipse Temurin)",
    para: "corre as ferramentas do Android",
    alvos: ["android"],
    megas: 191,
    endereco:
      "https://github.com/adoptium/temurin17-binaries/releases/download/jdk-17.0.21.1%2B2/OpenJDK17U-jdk_x64_windows_hotspot_17.0.21.1_2.zip",
    marca: ["sha256", "eafba0944f777abdc74d5aad16049c9b5a1275b6ce99e2939ba9f7f3e6f08c87"],
    pasta: join(TOOLS, "jdk-17"),
    prova: "bin/javac.exe",
  },
  gradle: {
    nome: "Gradle 8.7",
    para: "faz o .apk",
    alvos: ["android"],
    megas: 134,
    endereco: "https://services.gradle.org/distributions/gradle-8.7-bin.zip",
    marca: ["sha256", "544c35d6bd849ae8a5ed0bcea39ba677dc40f49df7d1835561582da2009b961d"],
    pasta: join(TOOLS, "gradle-8.7"),
    prova: "bin/gradle.bat",
  },
  linhaDoAndroid: {
    nome: "Ferramentas de linha de comandos do Android (Google)",
    para: "vão buscar o SDK do Android",
    alvos: ["android"],
    megas: 148,
    endereco: "https://dl.google.com/android/repository/commandlinetools-win-17093898_latest.zip",
    marca: ["sha1", "967ec3b35648fec8bb5720e2745b04073767a1ce"],
    pasta: join(TOOLS, "android-sdk", "cmdline-tools", "latest"),
    prova: "bin/sdkmanager.bat",
  },
};

/** @param {Ferramenta} ferramenta */
const estaCa = ({ pasta, prova }) => existsSync(join(pasta, prova));

/** Os SDK do Android que este PC pode ter: o do Android Studio, ou o que a Oficina instalou. */
function sdksPossiveis() {
  const doStudio = join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "Android", "Sdk");
  return [process.env.ANDROID_HOME, doStudio, join(TOOLS, "android-sdk")].filter(Boolean);
}

/** @returns {string | null} A pasta de um SDK com o que é preciso */
export function sdkDoAndroid() {
  const completo = (sdk) => PARTES_DO_ANDROID.every((parte) => existsSync(join(sdk, ...parte.split(";"))));
  return sdksPossiveis().find(completo) ?? null;
}

/**
 * O que falta para compilar para um alvo.
 * @param {string} alvo "windows" ou "android"
 * @returns {Ferramenta[]}
 */
export function emFalta(alvo) {
  const temSdk = sdkDoAndroid() !== null;
  return Object.entries(FERRAMENTAS)
    .filter(([chave]) => !(chave === "linhaDoAndroid" && temSdk))
    .map(([, ferramenta]) => ferramenta)
    .filter((ferramenta) => ferramenta.alvos.includes(alvo) && !estaCa(ferramenta));
}

/** @param {string} alvo */
export const estaPronto = (alvo) =>
  emFalta(alvo).length === 0 && (alvo !== "android" || sdkDoAndroid() !== null);

/** As variáveis de ambiente com que as ferramentas correm: tudo o que guardam fica na pasta delas. */
export function ambiente() {
  const java = FERRAMENTAS.java.pasta;
  const sdk = sdkDoAndroid();
  const caminho = [join(java, "bin"), join(FERRAMENTAS.go.pasta, "bin"), process.env.PATH].join(";");
  return {
    ...process.env,
    PATH: caminho,
    Path: caminho,
    JAVA_HOME: java,
    APPBUILDER_CASA: COMPILADOR_DAQUI,
    GOPATH: join(COMPILADOR_DAQUI, "go"),
    GOCACHE: join(COMPILADOR_DAQUI, "go", "cache"),
    GOMODCACHE: join(COMPILADOR_DAQUI, "go", "mod"),
    GRADLE_USER_HOME: join(COMPILADOR_DAQUI, "gradle"),
    ...(sdk ? { ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk } : {}),
  };
}

/** @param {string} ficheiro @param {string} tipo */
async function hashDoFicheiro(ficheiro, tipo) {
  const conta = createHash(tipo);
  await pipeline(createReadStream(ficheiro), conta);
  return conta.digest("hex");
}

/**
 * @param {Ferramenta} ferramenta
 * @param {string} destino
 * @param {(percentagem: number) => void} progresso
 */
async function descarregar({ nome, endereco, marca: [tipo, certa] }, destino, progresso) {
  const resposta = await fetch(endereco);
  if (!resposta.ok) throw new Error(`${nome}: o site respondeu ${resposta.status} (${endereco})`);
  const total = Number(resposta.headers.get("content-length"));
  let vindos = 0;
  const contar = new Transform({
    transform(bocado, _codificacao, seguir) {
      vindos += bocado.length;
      if (total) progresso(Math.floor((vindos / total) * 100));
      seguir(null, bocado);
    },
  });
  await pipeline(Readable.fromWeb(resposta.body), contar, createWriteStream(destino));
  const veio = await hashDoFicheiro(destino, tipo);
  if (veio === certa) return;
  rmSync(destino, { force: true });
  throw new Error(`${nome}: o ficheiro não é o que se esperava (${tipo} ${veio}). Não o instalei.`);
}

/**
 * Descarrega, confere e abre uma ferramenta. Só fica no lugar dela se tudo correr bem.
 * @param {Ferramenta} ferramenta
 * @param {(percentagem: number) => void} progresso
 */
export async function instalar(ferramenta, progresso) {
  mkdirSync(TOOLS, { recursive: true });
  const zip = join(TOOLS, "a-descarregar.zip");
  const aberto = join(TOOLS, "a-abrir");
  rmSync(aberto, { recursive: true, force: true });
  mkdirSync(aberto);
  try {
    await descarregar(ferramenta, zip, progresso);
    const feito = spawnSync(TAR, ["-xf", zip, "-C", aberto], { encoding: "utf8", windowsHide: true });
    if (feito.status !== 0) throw new Error(`${ferramenta.nome}: não consegui abrir o .zip. ${feito.stderr}`);
    const raiz = ferramenta.solta ? aberto : join(aberto, readdirSync(aberto)[0]);
    if (!existsSync(join(raiz, ferramenta.prova)))
      throw new Error(`${ferramenta.nome}: o .zip não traz ${ferramenta.prova}`);
    rmSync(ferramenta.pasta, { recursive: true, force: true });
    mkdirSync(dirname(ferramenta.pasta), { recursive: true });
    renameSync(raiz, ferramenta.pasta);
  } finally {
    rmSync(zip, { force: true });
    rmSync(aberto, { recursive: true, force: true });
  }
}

/** Vai buscar o SDK do Android. A Google mostra a licença nesta janela, e quem está ao teclado é que a aceita. */
export function instalarSdk() {
  const sdk = join(TOOLS, "android-sdk");
  const programa = join(FERRAMENTAS.linhaDoAndroid.pasta, "bin", "sdkmanager.bat");
  const partes = PARTES_DO_ANDROID.map((parte) => `"${parte}"`).join(" ");
  const feito = spawnSync(`"${programa}" --sdk_root="${sdk}" ${partes}`, {
    env: ambiente(),
    shell: true,
    stdio: "inherit",
  });
  if (feito.status !== 0 || sdkDoAndroid() === null)
    throw new Error("o SDK do Android não ficou instalado. É preciso aceitar a licença da Google.");
}
