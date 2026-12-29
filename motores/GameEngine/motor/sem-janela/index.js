// Um jogo sem browser e sem janela, para um servidor teu mandar nele:
//   import { abrirJogo } from "./motor/sem-janela/index.js";
//   const jogo = await abrirJogo({ pasta: ".", cena: "cenas/arena.cena.json" });
//   jogo.obter("Jogador").comandar({ x: 0, y: 1, botoes: ["correr"] });
//   jogo.avancar(60);                       // um segundo de jogo
//   jogo.fechar();
// O que funciona aqui e o que fica parado está no guia, secção 26.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { porBase, porRust } from "./ambiente.js";
import { ArvoreDeCenas, PROJETO } from "../cena/index.js";
import { Registo } from "../core/erros.js";
import { criarEstado } from "../core/estado.js";
import { Fisica } from "../core/fisica.js";
import { Input } from "../core/input.js";
import { Som } from "../core/som.js";
import { Desenho3D } from "../r3d/desenho3d.js";
import { Tela, semEscutar } from "./documento.js";
import { RecursosDoDisco } from "./ficheiros.js";
import "./inertes.js";
import { JogoSemJanela } from "./jogo.js";
import { abrirRust } from "./rust.js";

export { DT } from "../core/passo.js";
export { JogoSemJanela } from "./jogo.js";

const ESTE_MOTOR = fileURLToPath(new URL("../", import.meta.url));

/**
 * @typedef {object} Opcoes
 * @property {string} pasta A pasta do projeto, onde está o projeto.json.
 * @property {string} [cena] A cena a abrir. Sem isto, a principal do projeto.
 * @property {boolean} [pararNoErro] true: um erro num guião sai por avancar(). Sem isto, a peça que falhou
 *   desliga-se, o erro vai para a consola e para aoErro, e o jogo continua.
 * @property {(erro: Error, onde: string) => void} [aoErro] Recebe cada erro que o jogo aguentou.
 * @property {string} [rust] A pasta com o Rust compilado (backoffice.js e backoffice_bg.wasm), se não for a do costume.
 */

/** Os erros ficam em jogo.registo.erros. Num servidor não se gravam em lado nenhum. */
class RegistoEmMemoria extends Registo {
  async _gravar() {}
}

/**
 * @param {string} pasta
 * @returns {object} O projeto.json, com o que lá faltar.
 */
function lerProjeto(pasta) {
  const ficheiro = join(pasta, "projeto.json");
  if (!existsSync(ficheiro))
    throw new Error(`${pasta} não é um projeto com cenas: falta o projeto.json`);
  return { ...PROJETO, ...JSON.parse(readFileSync(ficheiro, "utf8")) };
}

/**
 * O motor que o projeto traz lá dentro, se não for este. Os guiões dele importam esse, e não se podem misturar dois.
 * @param {string} pasta
 * @returns {string | null} O sem-janela/index.js desse motor.
 */
function outroMotor(pasta) {
  const motor = join(pasta, "motor");
  if (!existsSync(join(motor, "index.js"))) return null;
  if (realpathSync(motor) === realpathSync(ESTE_MOTOR)) return null;
  const entrada = join(motor, "sem-janela", "index.js");
  if (existsSync(entrada)) return entrada;
  throw new Error(
    `${pasta} tem a sua própria cópia do motor, de antes de haver jogos sem janela. ` +
      "Tira-a com «motor.mjs passar», ou atualiza-a com «motor.mjs atualizar».",
  );
}

/**
 * Os guiões importam «./motor/…». Se o projeto não o tem, passa a vir deste motor.
 * @param {string} pasta
 */
async function darOMotor(pasta) {
  if (existsSync(join(pasta, "motor", "index.js"))) return;
  const ligacao = new URL("../../ferramentas/ligar-ao-motor.mjs", import.meta.url);
  if (!existsSync(ligacao))
    throw new Error(`${pasta} não tem o motor lá dentro, e este motor é o de outro projeto exportado`);
  await import(ligacao.href);
}

/**
 * O objeto «jogo» que os guiões recebem.
 * @param {object} projeto O projeto.json.
 * @param {object | null} rust
 * @param {boolean} pararNoErro
 * @returns {object}
 */
function montarEstado(projeto, rust, pararNoErro) {
  const canvas = new Tela();
  const { input, som } = semEscutar(() => ({ input: new Input(canvas), som: new Som() }));
  const estado = criarEstado({
    canvas,
    modo: "3d",
    desenvolvimento: pararNoErro,
    registo: new RegistoEmMemoria(),
    render: new Desenho3D(canvas),
    input,
    recursos: new RecursosDoDisco(),
    som,
  });
  /** Para um guião saber que está num servidor: if (this.jogo.semJanela) … */
  estado.semJanela = true;
  for (const [nome, teclas] of Object.entries(projeto.entradas ?? {})) input.acao(nome, teclas);
  if (rust) {
    estado.rust = rust;
    estado.fisica = new Fisica(rust, {
      d3: true,
      gravidade: projeto.gravidade,
      motor: projeto.fisica,
    });
    estado.render.fisica = estado.fisica;
  }
  return estado;
}

/**
 * Abre um projeto e uma cena, prontos a avançar.
 * @param {Opcoes} opcoes
 * @returns {Promise<JogoSemJanela>}
 */
export async function abrirJogo(opcoes) {
  const pasta = resolve(opcoes.pasta);
  const projeto = lerProjeto(pasta);
  const outro = outroMotor(pasta);
  if (outro) return (await import(pathToFileURL(outro).href)).abrirJogo({ ...opcoes, pasta });
  await darOMotor(pasta);
  const base = pathToFileURL(pasta).href + "/";
  porBase(base);
  const temFisica = projeto.fisica !== "nenhuma";
  const rust = temFisica ? await abrirRust(pasta, opcoes.rust) : null;
  if (rust) porRust(rust);
  // os tipos de nó do projeto (registarTipo)
  for (const modulo of projeto.modulos ?? []) await import(new URL(modulo, base).href);
  const estado = montarEstado(projeto, rust, opcoes.pararNoErro === true);
  const arvore = new ArvoreDeCenas(estado, { base }).ligarAo(estado);
  const jogo = new JogoSemJanela(estado, arvore, opcoes.aoErro);
  try {
    await jogo.irPara(opcoes.cena ?? projeto.cenaPrincipal);
  } catch (erro) {
    jogo.fechar();
    throw erro;
  }
  return jogo;
}
