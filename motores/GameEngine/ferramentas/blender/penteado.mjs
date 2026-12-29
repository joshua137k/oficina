#!/usr/bin/env node
// Põe cabelo em fios verdadeiros numa pessoa .glb, com os nós de cabelo do Blender, e grava um .fios.
//   node ferramentas/blender/penteado.mjs <pessoa.glb> --penteado cacheado --fios 40000 -o cabelo.fios
//   node ferramentas/blender/penteado.mjs --lista
//   node ferramentas/blender/penteado.mjs <pessoa.glb> --desenhar cabelo.fios --fotos <pasta>
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { acharBlender } from "./blender.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const ESTILOS = join(AQUI, "penteados", "estilos.py");
const TEMPO_MAXIMO = 600000;
const FRANJAS = ["direita", "lado"];
const VISTAS = ["frente", "lado", "tras", "tres-quartos", "cima"];

const USO = `uso:
  penteado.mjs <pessoa.glb> --penteado <nome> -o <cabelo.fios> [opções]
  penteado.mjs --lista
  penteado.mjs <pessoa.glb> --desenhar <cabelo.fios> --fotos <pasta>
opções:
  --fios 40000            quantos fios (sem isto, os que o penteado pede)
  --guias 400             quantas guias mexem os fios
  --cor castanho          um nome da lista, ou #rrggbb (sem isto, a do cabelo que a pessoa já traz)
  --comprimento 0.5       em metros
  --testa 0.72            altura da testa, em partes do nariz (sem isto, escolhe pela pessoa)
  --cantos 0              cantos da testa: 0 redondos, 1 com entradas
  --franja direita        ou «lado»: só no liso, no ondulado e no cacheado
  --semente 1             a mesma semente dá o mesmo ficheiro
  --fotos <pasta>         fotografa o resultado
  --vistas frente,lado,tras,tres-quartos,cima
  --lado 700              tamanho das fotografias, em píxeis`;

/** As opções que levam um valor à frente: são as que o texto de ajuda diz. */
const OPCOES = new Set(USO.match(/--[a-z]+/g).filter((opcao) => opcao !== "--lista"));

/**
 * @typedef {object} Pedido
 * @property {string} pessoa O .glb da pessoa.
 * @property {string} saida O .fios a gravar, ou a fotografar.
 * @property {string} [penteado] Um dos nomes de `listar()`. Sem ele, só fotografa.
 * @property {number} [fios]
 * @property {number} [guias]
 * @property {string} [cor]
 * @property {number} [comprimento] Em metros.
 * @property {number} [testa] A altura da testa, em partes do nariz.
 * @property {number} [cantos] Os cantos da testa: 0 redondos, 1 com entradas.
 * @property {"direita" | "lado"} [franja]
 * @property {number} [semente]
 * @property {string} [fotos] A pasta das fotografias.
 * @property {string[]} [vistas]
 * @property {number} [lado] O tamanho das fotografias, em píxeis.
 */

/**
 * Os penteados e as cores que há, lidos do ficheiro deles: não precisa de abrir o Blender.
 * @returns {{ penteados: { nome: string, descricao: string }[], cores: string[] }}
 */
export function listar() {
  const texto = readFileSync(ESTILOS, "utf8");
  const [estilos, cores] = texto.split("\nCORES = ");
  const penteados = [];
  for (const achado of estilos.matchAll(/^ {4}"([\w-]+)": \{\s+"descricao": "([^"]+)"/gm)) {
    penteados.push({ nome: achado[1], descricao: achado[2] });
  }
  const nomes = [...cores.matchAll(/^ {4}"([\w-]+)":/gm)].map((achado) => achado[1]);
  return { penteados, cores: nomes };
}

/**
 * O caminho por inteiro: o Blender não entende os nomes curtos do Windows (UTILIZ~1).
 * @param {string} caminho
 * @returns {string}
 */
function porInteiro(caminho) {
  const inteiro = resolve(caminho);
  return existsSync(inteiro) ? realpathSync.native(inteiro) : inteiro;
}

/**
 * Faz o penteado (ou só as fotografias) num Blender próprio, sem janela.
 * @param {Pedido} pedido
 * @returns {{ ok: boolean, fios?: number, pontos?: number, guias?: number, bytes?: number, testa?: number,
 *   nariz?: number, fotos?: string[] }}
 */
export function pentear(pedido) {
  const pasta = mkdtempSync(join(tmpdir(), "motor-penteado-"));
  const relatorio = join(realpathSync.native(pasta), "relatorio.json");
  const completo = {
    guias: 400,
    semente: 1,
    ...pedido,
    pessoa: porInteiro(pedido.pessoa),
    saida: porInteiro(pedido.saida),
    fotos: pedido.fotos && porInteiro(pedido.fotos),
    relatorio,
  };
  try {
    const corrida = spawnSync(
      acharBlender(),
      ["-b", "--factory-startup", "--python", join(AQUI, "penteado.py")],
      {
        encoding: "utf8",
        timeout: TEMPO_MAXIMO,
        windowsHide: true,
        maxBuffer: 20e6,
        env: { ...process.env, MOTOR_PENTEADO: JSON.stringify(completo) },
      },
    );
    if (!existsSync(relatorio)) {
      const fim = (corrida.stderr || corrida.stdout || String(corrida.error)).slice(-1500);
      throw new Error(`o Blender acabou sem relatório:\n${fim}`);
    }
    const lido = JSON.parse(readFileSync(relatorio, "utf8"));
    if (!lido.ok) throw new Error(lido.erro);
    return lido;
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
}

/**
 * @param {string[]} lista
 * @returns {{ soltos: string[], opcoes: Record<string, string> }}
 */
function lerArgumentos(lista) {
  const soltos = [];
  const opcoes = {};
  for (let i = 0; i < lista.length; i++) {
    const texto = lista[i];
    if (texto === "--lista") opcoes.lista = "sim";
    else if (texto === "-o") opcoes.saida = lista[++i];
    else if (OPCOES.has(texto)) opcoes[texto.slice(2)] = lista[++i];
    else if (texto.startsWith("-")) throw new Error(`não conheço a opção «${texto}»`);
    else soltos.push(texto);
  }
  return { soltos, opcoes };
}

/**
 * O número pedido, ou um erro que se perceba.
 * @param {Record<string, string>} opcoes
 * @param {string} nome
 * @param {number} minimo
 * @param {number} maximo
 * @returns {number | undefined}
 */
function numero(opcoes, nome, minimo, maximo) {
  if (opcoes[nome] === undefined) return undefined;
  const valor = Number(opcoes[nome]);
  if (!(valor >= minimo && valor <= maximo)) {
    throw new Error(`--${nome} tem de ser um número entre ${minimo} e ${maximo}`);
  }
  return valor;
}

/**
 * Transforma as opções escritas num pedido, e recusa o que não existe.
 * @param {string} pessoa
 * @param {Record<string, string>} opcoes
 * @returns {Pedido}
 */
function lerPedido(pessoa, opcoes) {
  const { penteados, cores } = listar();
  const nomes = penteados.map((penteado) => penteado.nome);
  if (!existsSync(pessoa)) throw new Error(`não existe: ${pessoa}`);
  if (!opcoes.desenhar && !nomes.includes(opcoes.penteado)) {
    throw new Error(`não conheço o penteado «${opcoes.penteado}». Há: ${nomes.join(", ")}`);
  }
  if (opcoes.cor && !cores.includes(opcoes.cor) && !/^#[0-9a-f]{6}$/i.test(opcoes.cor)) {
    throw new Error(`não conheço a cor «${opcoes.cor}». Usa #rrggbb ou: ${cores.join(", ")}`);
  }
  if (opcoes.franja && !FRANJAS.includes(opcoes.franja)) {
    throw new Error(`não conheço a franja «${opcoes.franja}». Há: ${FRANJAS.join(", ")}`);
  }
  const vistas = opcoes.vistas?.split(",");
  const semVista = vistas?.find((vista) => !VISTAS.includes(vista));
  if (semVista) throw new Error(`não conheço a vista «${semVista}». Há: ${VISTAS.join(", ")}`);
  if (opcoes.desenhar && !existsSync(opcoes.desenhar)) {
    throw new Error(`não existe: ${opcoes.desenhar}`);
  }
  if (opcoes.fotos) mkdirSync(opcoes.fotos, { recursive: true });
  const saida = opcoes.desenhar ?? opcoes.saida;
  mkdirSync(dirname(resolve(saida)), { recursive: true });
  const pedido = {
    pessoa,
    saida,
    penteado: opcoes.desenhar ? undefined : opcoes.penteado,
    fios: numero(opcoes, "fios", 500, 200000),
    guias: numero(opcoes, "guias", 30, 3000),
    cor: opcoes.cor,
    comprimento: numero(opcoes, "comprimento", 0.01, 1.2),
    testa: numero(opcoes, "testa", 0.4, 1.5),
    cantos: numero(opcoes, "cantos", 0, 1),
    franja: opcoes.franja,
    semente: numero(opcoes, "semente", 0, 2 ** 31 - 100),
    fotos: opcoes.fotos,
    vistas,
    lado: numero(opcoes, "lado", 64, 4096),
  };
  return Object.fromEntries(Object.entries(pedido).filter(([, valor]) => valor !== undefined));
}

/** Escreve os penteados e as cores que há. */
function mostrarLista() {
  const { penteados, cores } = listar();
  for (const { nome, descricao } of penteados) console.log(`${nome.padEnd(12)} ${descricao}`);
  console.log(`\ncores: ${cores.join(", ")}, ou #rrggbb`);
}

/** A linha de comandos. */
function principal() {
  const { soltos, opcoes } = lerArgumentos(process.argv.slice(2));
  if (opcoes.lista) return mostrarLista();
  if (!soltos.length || !(opcoes.saida || opcoes.desenhar)) {
    console.log(USO);
    process.exitCode = 2;
    return;
  }
  const pedido = lerPedido(soltos[0], opcoes);
  const feito = pentear(pedido);
  if (pedido.penteado) {
    const megas = (statSync(pedido.saida).size / 1e6).toFixed(1);
    console.log(
      `${pedido.saida}: ${feito.fios} fios de ${feito.pontos} pontos, ${feito.guias} guias, ${megas} MB`,
    );
    const milimetros = [feito.testa, feito.nariz].map((metros) => (metros * 1000).toFixed(0));
    console.log(`testa de ${milimetros[0]} mm, nariz de ${milimetros[1]} mm`);
  }
  for (const foto of feito.fotos ?? []) console.log(foto);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    principal();
  } catch (erro) {
    console.error(erro.message);
    process.exitCode = 1;
  }
}
