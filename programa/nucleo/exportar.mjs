// Exportar um projeto completo: uma pasta com o projeto, o motor e o Rust dele, que não precisa da Oficina para nada.
//   corre sozinha:   node correr.mjs
//   compila:         appbuilder windows | android | linux, dentro da pasta
// A pasta build/ leva a ponte do AppBuilder e o Rust já compilado, que o correr.mjs usa. O appbuilder não a põe na app.
// O projeto de origem não muda.
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { montar, versaoDoMotor } from "../../motores/GameEngine/ferramentas/partilhado.mjs";
import { APPBUILDER, MOTOR } from "./caminhos.mjs";
import { Erro } from "./projetos.mjs";
import { modulo } from "./rust.mjs";

/** Diz que uma pasta foi feita por uma exportação, e por isso outra a pode refazer. */
const MARCA = join("build", "exportado.json");

/** @param {string} pasta A pasta de um projeto */
export const destinoPorOmissao = (pasta) => join(pasta, "dist", "projeto-completo");

/**
 * O caminho de um lugar a partir de uma pasta, ou null se estiver fora dela (também noutro disco).
 * @param {string} pasta
 * @param {string} lugar
 * @returns {string | null} "" se for a própria pasta
 */
export function dentroDe(pasta, lugar) {
  const caminho = relative(pasta, lugar);
  const fora = caminho === ".." || caminho.startsWith(".." + sep) || isAbsolute(caminho);
  return fora ? null : caminho.replaceAll("\\", "/");
}

/**
 * Só se escreve numa pasta nova, numa vazia, ou por cima de outra exportação.
 * @param {string} pasta
 * @param {string} destino
 * @param {string} [marca] O ficheiro que diz que a pasta foi feita por uma exportação do mesmo género
 */
export function prepararDestino(pasta, destino, marca = MARCA) {
  const noProjeto = dentroDe(pasta, destino);
  if (noProjeto !== null && !noProjeto.startsWith("dist/"))
    throw new Erro("dentro do projeto, só se exporta para a pasta dist/");
  if (dentroDe(destino, pasta) !== null)
    throw new Erro("essa pasta tem o projeto lá dentro: escolhe outra");
  if (existsSync(join(destino, marca))) rmSync(destino, { recursive: true });
  else if (existsSync(destino) && readdirSync(destino).length)
    throw new Erro("essa pasta já tem coisas: escolhe uma nova ou vazia", 409);
}

/**
 * Os módulos em Rust de um projeto completo, como o AppBuilder os procura: backoffice/ e modulos/<nome>/.
 * @param {string} pasta
 * @returns {{ nome: string, codigo: string }[]}
 */
function modulosDeRust(pasta) {
  const soltos = join(pasta, "modulos");
  const nomes = existsSync(soltos) ? readdirSync(soltos) : [];
  return [
    { nome: "backoffice", codigo: join(pasta, "backoffice") },
    ...nomes.map((nome) => ({ nome, codigo: join(soltos, nome) })),
  ].filter(({ codigo }) => existsSync(join(codigo, "Cargo.toml")));
}

/**
 * Põe em build/ o que o correr.mjs precisa para o jogo ter a ponte e o Rust.
 * @param {string} destino
 * @param {(linha: string) => void} [registo]
 */
async function porParaCorrer(destino, registo) {
  const ponte = join(destino, "build", "ab-runtime");
  mkdirSync(ponte, { recursive: true });
  cpSync(join(APPBUILDER, "core", "bridge.js"), join(ponte, "bridge.js"));
  cpSync(join(MOTOR, "ferramentas", "servir.mjs"), join(destino, "correr.mjs"));
  for (const { nome, codigo } of modulosDeRust(destino))
    cpSync(await modulo(codigo, nome, registo), join(ponte, nome), { recursive: true });
}

/**
 * Exporta um projeto completo.
 * @param {string} pasta
 * @param {string} [destino] Por omissão, dist/projeto-completo dentro do projeto
 * @param {(linha: string) => void} [registo]
 * @returns {Promise<{ pasta: string, texto: string, corre: boolean }>}
 */
export async function exportarProjeto(pasta, destino, registo) {
  pasta = resolve(pasta);
  if (!existsSync(join(pasta, "app.json"))) throw new Erro("não há app.json em " + pasta);
  const para = resolve(destino || destinoPorOmissao(pasta));
  prepararDestino(pasta, para);
  montar(pasta, para);
  mkdirSync(join(para, "build"), { recursive: true });
  const marca = {
    projeto: basename(pasta),
    motor: versaoDoMotor(),
    quando: new Date().toISOString(),
  };
  writeFileSync(join(para, MARCA), JSON.stringify(marca, null, 2) + "\n");
  let porque = "";
  try {
    await porParaCorrer(para, registo);
  } catch (erro) {
    porque = erro.message;
  }
  const { name } = JSON.parse(readFileSync(join(para, "app.json"), "utf8"));
  const texto = [
    `Projeto completo de «${name}» em ${para}`,
    porque
      ? `Compila com o appbuilder, mas o correr.mjs fica sem o Rust, que não compilou aqui: ${porque}`
      : "Para o correr: node correr.mjs. Para o compilar: appbuilder windows, android ou linux, dentro dessa pasta.",
  ].join("\n");
  return { pasta: para, texto, corre: !porque };
}
