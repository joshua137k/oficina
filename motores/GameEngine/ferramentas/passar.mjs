// Passar um projeto que tem uma cópia do motor a usar o motor da Oficina.
//
// Antes de tirar a cópia confirma-se que ninguém mexeu nela. Cada ficheiro é uma destas coisas:
//   igual      o mesmo que o motor tem agora
//   antigo     uma versão que o motor já teve (vê-se no histórico do Git da Oficina)
//   mudado     existe no motor, mas nunca foi assim: alguém o mudou, ou veio de uma versão que não chegou ao Git
//   so         só existe no projeto
// Com «mudado» ou «so» a passagem recusa, a não ser que se aceite.
//
// Nada se apaga: a cópia vai para o lixo da Oficina (~/.oficina/lixo). O jogo.rs, e outros ficheiros que o projeto
// tenha em backoffice/, ficam onde estão. A escolha da física passa do Cargo.toml para o motor.json.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import * as M from "./partilhado.mjs";

/** @typedef {{ igual: string[], antigo: string[], mudado: string[], so: string[] }} Comparacao */

/** @param {Buffer} dados O nome que o Git dá a este conteúdo. */
const nomeNoGit = (dados) =>
  createHash("sha1").update(`blob ${dados.length}\0`).update(dados).digest("hex");

/**
 * Todas as versões que cada ficheiro do motor já teve.
 * @returns {Map<string, Set<string>> | null} «motor/index.js» -> nomes no Git. null se não houver Git
 */
export function historiaDoMotor() {
  const pastas = ["GameEngine/motor", "GameEngine/rust", "Fisica/nucleo"].map(
    (nome) => `:(top)*${nome}/*`,
  );
  let registo;
  try {
    registo = execFileSync(
      "git",
      ["log", "--all", "-m", "--raw", "--no-renames", "--no-abbrev", "--format=", "--", ...pastas],
      { cwd: M.RAIZ, encoding: "utf8", maxBuffer: 1e9, stdio: ["ignore", "pipe", "ignore"] },
    );
  } catch {
    return null;
  }
  const versoes = new Map();
  for (const linha of registo.split("\n")) {
    const mudanca = linha.match(/^:\d+ \d+ [0-9a-f]+ ([0-9a-f]+) \w+\t(.+)$/);
    const lugar = mudanca?.[2].match(/(?:^|\/)(?:GameEngine|Fisica)\/((?:motor|rust|nucleo)\/.+)$/);
    if (!lugar) continue;
    if (!versoes.has(lugar[1])) versoes.set(lugar[1], new Set());
    versoes.get(lugar[1]).add(mudanca[1]);
  }
  return versoes;
}

/** Um Cargo.toml sem a escolha da física, para se comparar com o do motor. @param {Buffer} cargo */
function cargoSemEscolha(cargo) {
  const texto = cargo.toString("utf8");
  return Buffer.from(
    texto
      .replace(/^default = \[.*\]$/m, 'default = ["fisica2d"]')
      .replace('fisicareal = ["dep:fisica"]', "fisicareal = []")
      .replace('fisica = { path = "fisica-real", optional = true }\n', ""),
  );
}

/**
 * Os ficheiros do projeto que vieram do motor.
 * @param {string} pasta
 * @returns {{ caminho: string, chave: string, atual: string }[]} chave: o nome no histórico; atual: o ficheiro no motor
 */
function vindosDoMotor(pasta) {
  const lista = [];
  const juntar = (de, chave, atual) => {
    for (const nome of M.ficheirosDe(join(pasta, de), (um) => !["target", "pkg"].includes(um)))
      lista.push({
        caminho: `${de}/${nome}`,
        chave: `${chave}/${nome}`,
        atual: join(atual, nome),
      });
  };
  juntar("motor", "motor", M.MOTOR);
  juntar("backoffice/fisica-real", "nucleo", M.FISICA_REAL);
  for (const nome of [
    ...M.RUST_DO_MOTOR.map((um) => "src/" + um),
    "Cargo.toml",
    ".cargo/config.toml",
  ])
    if (existsSync(join(pasta, "backoffice", nome)))
      lista.push({
        caminho: "backoffice/" + nome,
        chave: "rust/" + nome,
        atual: join(M.RUST, nome),
      });
  return lista;
}

/**
 * Compara a cópia do motor de um projeto com o motor da Oficina e com o que ele já foi.
 * @param {string} pasta
 * @returns {Comparacao & { comHistoria: boolean, diferencas: Record<string, string> }}
 */
export function comparar(pasta) {
  const historia = historiaDoMotor();
  const visto = { igual: [], antigo: [], mudado: [], so: [] };
  const diferencas = {};
  for (const { caminho, chave, atual } of vindosDoMotor(pasta)) {
    const cargo = caminho === "backoffice/Cargo.toml";
    const lido = M.conteudo(join(pasta, caminho));
    const dados = cargo ? cargoSemEscolha(lido) : lido;
    const versoes = historia?.get(chave);
    if (existsSync(atual) && M.conteudo(atual).equals(dados)) visto.igual.push(caminho);
    else if (jaFoiAssim(versoes, dados, cargo ? dados : readFileSync(join(pasta, caminho))))
      visto.antigo.push(caminho);
    else if (versoes || existsSync(atual)) {
      visto.mudado.push(caminho);
      diferencas[caminho] = emQueDifere(join(pasta, caminho), versoes, atual);
    } else visto.so.push(caminho);
  }
  return { ...visto, diferencas, comHistoria: historia !== null };
}

/**
 * O Git guardou alguns ficheiros com os fins de linha do Windows: por isso vê-se também o conteúdo tal como está.
 * @param {Set<string> | undefined} versoes
 * @param {Buffer[]} formas
 */
const jaFoiAssim = (versoes, ...formas) =>
  formas.some((dados) => versoes?.has(nomeNoGit(dados)) ?? false);

/** As linhas de um texto que não estão no outro. @param {string[]} linhas @param {string[]} outras */
function linhasAMais(linhas, outras) {
  const contagem = new Map();
  for (const linha of outras) contagem.set(linha, (contagem.get(linha) ?? 0) + 1);
  return linhas.filter((linha) => {
    const quantas = contagem.get(linha) ?? 0;
    contagem.set(linha, quantas - 1);
    return quantas <= 0;
  });
}

/** @param {string} nome Um conteúdo guardado no Git. */
const lerDoGit = (nome) =>
  execFileSync("git", ["cat-file", "blob", nome], { cwd: M.RAIZ, maxBuffer: 1e9 }).toString("utf8");

/**
 * Em que é que um ficheiro mudado difere da versão do motor mais parecida com ele.
 * @param {string} ficheiro
 * @param {Set<string> | undefined} versoes
 * @param {string} atual O ficheiro no motor de agora, que pode não existir
 * @returns {string} Vazio se não houver com que comparar
 */
function emQueDifere(ficheiro, versoes, atual) {
  const emLinhas = (texto) => texto.split(/\r?\n/).map((linha) => linha.trim());
  const minhas = emLinhas(readFileSync(ficheiro, "utf8"));
  const noGit = [...(versoes ?? [])].filter((versao) => !/^0+$/.test(versao)).map(lerDoGit);
  const deAgora = existsSync(atual) ? [readFileSync(atual, "utf8")] : [];
  let melhor = null;
  for (const texto of [...deAgora, ...noGit]) {
    const dela = emLinhas(texto);
    const amais = linhasAMais(minhas, dela);
    const faltam = linhasAMais(dela, minhas);
    const total = amais.length + faltam.length;
    if (!melhor || total < melhor.total) melhor = { total, amais, faltam };
  }
  if (!melhor) return "";
  const exemplos = melhor.amais.filter(Boolean).slice(0, 6);
  return [
    `    na versão mais parecida: ${melhor.amais.length} linhas a mais, ${melhor.faltam.length} a menos`,
    ...exemplos.map((linha) => `    + ${linha.slice(0, 110)}`),
  ].join("\n");
}

/** @param {string} titulo @param {string[]} lista */
const emLista = (titulo, lista) =>
  lista.length ? [`${titulo}:`, ...lista.map((caminho) => "  " + caminho)] : [];

/** @param {ReturnType<typeof comparar>} visto @returns {string} */
export function emTexto(visto) {
  return [
    `${visto.igual.length} ficheiros iguais ao motor de agora, ${visto.antigo.length} de versões antigas do motor.`,
    ...(visto.comHistoria ? [] : ["Não li o histórico do Git: não sei o que é antigo."]),
    ...emLista(
      `Mudados, sem explicação (${visto.mudado.length})`,
      visto.mudado.map((caminho) =>
        [caminho, visto.diferencas[caminho]].filter(Boolean).join("\n"),
      ),
    ),
    ...emLista(`Só existem no projeto (${visto.so.length})`, visto.so),
  ].join("\n");
}

/** @param {string} de @param {string} para */
function mover(de, para) {
  mkdirSync(dirname(para), { recursive: true });
  try {
    renameSync(de, para);
  } catch (erro) {
    if (erro.code !== "EXDEV") throw erro; // noutro disco não se muda o nome: copia-se
    cpSync(de, para, { recursive: true });
    rmSync(de, { recursive: true, force: true });
  }
}

/**
 * Tira do projeto o que é do motor. Ou tira tudo, ou não tira nada.
 * @param {string} pasta
 * @returns {string} Onde ficou
 */
function tirarCopia(pasta) {
  const hora = new Date().toISOString().replace(/[:.]/g, "-");
  const lixo = join(M.CASA, "lixo", `${hora}-${basename(pasta)}-motor`);
  const inteiras = ["motor", "backoffice/fisica-real"];
  const soltos = vindosDoMotor(pasta)
    .map(({ caminho }) => caminho)
    .filter((caminho) => !inteiras.some((nome) => caminho.startsWith(nome + "/")));
  const feitos = [];
  try {
    for (const caminho of [...inteiras, ...soltos]) {
      if (!existsSync(join(pasta, caminho))) continue;
      mover(join(pasta, caminho), join(lixo, caminho));
      feitos.push(caminho);
    }
  } catch (erro) {
    for (const caminho of feitos) mover(join(lixo, caminho), join(pasta, caminho));
    throw new Error(`não tirei a cópia do motor, e ficou tudo como estava: ${erro.message}`);
  }
  for (const vazia of ["backoffice/.cargo", "backoffice/src", "backoffice"]) {
    const lugar = join(pasta, vazia);
    if (existsSync(lugar) && !readdirSync(lugar).length) rmdirSync(lugar);
  }
  return lixo;
}

/**
 * Passa um projeto a usar o motor da Oficina.
 * @param {string} pasta
 * @param {{ aceitar?: boolean, experimentar?: boolean }} opcoes aceitar: também com ficheiros por explicar. experimentar: só mostra
 * @returns {{ feito: boolean, texto: string, copia: string | null, visto: Comparacao }}
 */
export function passar(pasta, { aceitar = false, experimentar = false } = {}) {
  pasta = resolve(pasta);
  if (!existsSync(join(pasta, "app.json"))) throw new Error("não há app.json em " + pasta);
  if (!M.temMotorProprio(pasta)) {
    const porque = M.usaMotor(pasta) ? "já usa o motor da Oficina" : "não usa o motor de jogos";
    throw new Error(`este projeto ${porque}: ${pasta}`);
  }
  const visto = comparar(pasta);
  const porExplicar = visto.mudado.length + visto.so.length;
  const texto = emTexto(visto);
  if (experimentar) return { feito: false, texto, copia: null, visto };
  if (porExplicar && !aceitar)
    return {
      feito: false,
      texto: `${texto}\nNão mudei nada: vê esses ficheiros primeiro. Se não fizerem falta, repete e aceita (--aceitar).`,
      copia: null,
      visto,
    };
  const nota = {
    rust: M.rustEscolhido(pasta),
    modulos: M.OPCIONAIS.filter((nome) => existsSync(join(pasta, "motor", nome))),
  };
  const copia = tirarCopia(pasta);
  M.anotar(pasta, nota);
  return {
    feito: true,
    texto: `${texto}\nO projeto usa agora o motor da Oficina.\nA cópia que ele tinha está em ${copia}\nPara voltar atrás: muda o que lá está para a pasta do projeto e tira o ${M.NOTA}.`,
    copia,
    visto,
  };
}
