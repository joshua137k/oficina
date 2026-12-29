// O depurador, como a pessoa o usa no editor e como a IA o usa pelo oficina_jogar.
//   node testes/testar-depurador.mjs [pasta para as fotos ou -] [editor|erros|abertura|dois|mcp|semJanela|motorAntigo]
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  correrPartes,
  criarNo,
  escreverCenas,
  fotografar,
  pasta,
  pausa,
  verifica,
} from "./jogo-de-prova.mjs";
import { Editor, JOGO } from "./depurador/editor.mjs";
import { Filho } from "../programa/nucleo/filho.mjs";
import { abrirJogo } from "../motores/GameEngine/motor/sem-janela/index.js";
import { Depurador } from "../motores/GameEngine/motor/cena/depurador.js";

/** Conta os passos, guarda valores de todos os feitios, cria um nó e parte-se quando lhe pedem. */
const GUIAO = `
import { Guiao, No3D } from "../motor/cena/index.js";
export default class extends Guiao {
  static propriedades = { vida: { tipo: "numero", valor: 3, min: 0, max: 10 }, partir: false, falhar: false };
  passos = 0;
  estado = { nome: "parado", forca: 2 };
  alvo = null;
  divisao = NaN;
  pronto() {
    this.alvo = this.no.pai.juntar(new No3D("PorCodigo", { pos: [1, 2, 3] }));
  }
  atualizar(dt) {
    this.passos++;
    if (this.falhar) this.falharDepois();
    if (this.partir) this.naoHa.vida = 1;
  }
  async falharDepois() {
    this.falhar = false;
    await this.esperar(0.1);
    this.no.chamar("rebentar");
  }
  async rebentar() {
    await null;
    this.naoHa.depois = 1;
  }
}
`;
const GUIAO_QUE_NAO_ABRE = `
import { Guiao } from "../motor/cena/index.js";
export default class extends Guiao {
  pontos = 7;
  pronto() {
    this.naoHa.pontos = 1;
  }
}
`;

const comGuiao = (no, ficheiro) => ({ ...no, guiao: { ficheiro } });
const heroi = criarNo("Malha", "Heroi", { forma: "caixa", pos: [0, 1, 0], cor: "#d08040" });
const deSempre = [
  criarNo("Ambiente", "Ar"),
  criarNo("Sol", "Sol", { rot: [-50, 35, 0] }),
  criarNo("Camara", "Camara", { pos: [0, 4, 9], rot: [-18, 0, 0] }),
  criarNo("Malha", "Chao", { forma: "caixa", pos: [0, -0.5, 0], tamanho: [12, 1, 12] }),
];
mkdirSync(join(pasta, "guioes"), { recursive: true });
writeFileSync(join(pasta, "guioes/heroi.js"), GUIAO);
writeFileSync(join(pasta, "guioes/nao-abre.js"), GUIAO_QUE_NAO_ABRE);
escreverCenas({
  prova: [
    ...deSempre,
    criarNo("CorpoDinamico", "Caixote", { pos: [2, 30, 0] }, [
      criarNo("Malha", "Lados", { forma: "caixa", cor: "#7090c0" }),
    ]),
    comGuiao(heroi, "guioes/heroi.js"),
  ],
  naoabre: [...deSempre, comGuiao(heroi, "guioes/nao-abre.js")],
});

const CENA = join(pasta, "cenas/prova.cena.json");
/** A linha do guião onde está o erro. */
const LINHA_DO_ERRO = GUIAO.split("\n").findIndex((linha) => linha.includes("naoHa.vida")) + 1;

const HEROI = `__arvore.cena.obter("Heroi")`;

/** @param {Editor} editor */
async function provarOTempo(editor) {
  const passos = () => editor.noJogo(`${HEROI}.guiao.passos`);
  await editor.botao("Pausar");
  const parado = await passos();
  const altura = await editor.noJogo(`__arvore.cena.obter("Caixote").mundo[1]`);
  await pausa(500);
  verifica("«Pausar» pára os guiões", (await passos()) === parado, await passos());
  verifica(
    "e a física",
    (await editor.noJogo(`__arvore.cena.obter("Caixote").mundo[1]`)) === altura,
  );
  verifica(
    "a barra diz em que passo está",
    /Parado no passo \d+/.test(await editor.texto(".jogar .barra")),
  );
  await editor.botao("Avançar um passo");
  await editor.botao("Avançar um passo");
  verifica("«Avançar um passo», duas vezes, dá dois passos", (await passos()) === parado + 2, [
    parado,
    await passos(),
  ]);
  verifica("não é a pausa do jogo", (await editor.noJogo("__motor.pausado")) === false);
  await editor.botao("Continuar");
  verifica("«Continuar» põe tudo a andar", (await passos()) > parado + 10, await passos());

  const emUmSegundo = async (velocidade) => {
    await editor.js(`(() => {
      const lista = document.querySelector('[aria-label="Velocidade do tempo"]');
      lista.value = "${velocidade}";
      lista.dispatchEvent(new Event("change"));
    })()`);
    await pausa(200);
    return editor.noJogo(`(async () => {
      const antes = { passos: ${HEROI}.guiao.passos, agora: performance.now() };
      await new Promise((pronto) => setTimeout(pronto, 1000));
      const segundos = (performance.now() - antes.agora) / 1000;
      return (${HEROI}.guiao.passos - antes.passos) / segundos;
    })()`);
  };
  const devagar = await emUmSegundo("0.25");
  const depressa = await emUmSegundo("2");
  const normal = await emUmSegundo("1");
  verifica(
    "a velocidade muda o tempo: 25 %, 2 vezes e normal",
    Math.abs(devagar - 15) < 5 && Math.abs(depressa - 120) < 25 && Math.abs(normal - 60) < 12,
    { devagar, depressa, normal },
  );
}

/** @param {Editor} editor */
async function provarOsValores(editor) {
  await editor.botao("Pausar");
  await editor.botao("Nós e valores");
  const arvore = await editor.texto(".depurador .arvore");
  verifica(
    "a árvore tem os nós da cena e o criado por código",
    /Heroi/.test(arvore) && /PorCodigo/.test(arvore),
    arvore,
  );
  await editor.escolherNo("Heroi");
  const visto = {};
  for (const caminho of ["pos", "guiao.vida", "guiao.estado.forca", "guiao.divisao", "guiao.alvo"])
    visto[caminho] = await editor.valor(caminho);
  verifica(
    "mostra as propriedades e as variáveis do guião",
    visto.pos === "0 1 0" && visto["guiao.vida"] === "3" && visto["guiao.estado.forca"] === "2",
    visto,
  );
  verifica("um NaN vê-se como NaN", visto["guiao.divisao"] === "NaN", visto);
  verifica("uma variável que guarda um nó diz qual", /PorCodigo/.test(visto["guiao.alvo"]), visto);
  await fotografar(editor.pagina, "depurador-valores");
}

/** Com o herói escolhido e o jogo parado. @param {Editor} editor */
async function provarAsMudancas(editor) {
  const antes = readFileSync(CENA, "utf8");
  await editor.escrever("guiao.vida", "8");
  await editor.escrever("guiao.estado.forca", "5");
  await editor.escrever("pos", "2", 0);
  const mudado = await editor.noJogo(
    `(() => { const no = ${HEROI}; return [no.guiao.vida, no.guiao.estado.forca, no.pos[0], no.mundo[0]]; })()`,
  );
  verifica("mudar um valor muda o jogo", mudado.join() === "8,5,2,2", mudado);
  verifica("e não muda a cena em ficheiro", readFileSync(CENA, "utf8") === antes);

  await editor.carregar(`document.querySelector(".depurador .so-ver button")`);
  verifica(
    "carregar no nó de uma variável vai para ele",
    /PorCodigo/.test(await editor.texto(".depurador .quem")),
  );
  verifica(
    "com a posição que o código lhe deu",
    (await editor.valor("pos")) === "1 2 3",
    await editor.valor("pos"),
  );

  await editor.noJogo(`__arvore.cena.obter("PorCodigo").libertar()`);
  await editor.botao("Avançar um passo");
  verifica(
    "um nó que sai do jogo sai da árvore",
    !/PorCodigo/.test(await editor.texto(".depurador .arvore")),
  );
  verifica("e o painel di-lo", /já saiu/.test(await editor.texto(".depurador")));

  await editor.escolherNo("Caixote");
  await editor.escrever("pos", "9", 1);
  await editor.botao("Continuar");
  const altura = await editor.noJogo(`__arvore.cena.obter("Caixote").mundo[1]`);
  verifica(
    "mudar a posição de um corpo leva-o para lá na física",
    altura < 9 && altura > 0,
    altura,
  );
}

async function provarEditor() {
  const editor = await Editor.abrir();
  await editor.js(`localStorage.removeItem("oficina.depuradorAberto")`);
  verifica("o jogo abre", await editor.jogar("prova"));
  await pausa(700);
  await provarOTempo(editor);
  await provarOsValores(editor);
  await provarAsMudancas(editor);
  await editor.botao("Recomeçar");
  await editor.pagina.ate("window.__motor?.tempo > 0.3", 20000, JOGO);
  await pausa(800);
  verifica(
    "depois de recomeçar, a árvore é a do jogo novo",
    /PorCodigo/.test(await editor.texto(".depurador .arvore")),
  );
  const erros = editor.pagina.consola.filter((l) => l.tipo === "erro" && !/favicon/.test(l.texto));
  verifica("sem erros na consola", !erros.length, erros.slice(0, 3));
  await editor.fechar();
}

async function provarErros() {
  const editor = await Editor.abrir();
  await editor.jogar("prova");
  await pausa(700);
  await editor.js(`localStorage.removeItem("oficina.depuradorAberto")`);
  await editor.noJogo(`void (${HEROI}.guiao.partir = true)`);
  await pausa(1200);
  const erro = await editor.texto(".erro-do-jogo");
  verifica(
    "um erro num guião abre o painel e diz qual",
    /guioes\/heroi\.js em «Raiz\/Heroi»/.test(erro),
    erro,
  );
  verifica(
    "com o botão para a linha do guião",
    erro.includes(`guioes/heroi.js:${LINHA_DO_ERRO}`) && !/false/.test(erro),
    erro,
  );
  verifica("escolhe o nó e mostra os valores", (await editor.valor("guiao.vida")) === "3");
  verifica(
    "o jogo vê-se, sem o ecrã vermelho por cima",
    !(await editor.noJogo(`!!document.querySelector(".motor-erro")`)),
  );
  verifica(
    "e a última imagem não fica esticada",
    (await editor.noJogo(`getComputedStyle(__motor.canvas).objectFit`)) === "contain",
  );
  await fotografar(editor.pagina, "depurador-erro");
  await provarContinuar(editor);
  await provarErroDepois(editor);
  await editor.fechar();
}

/** Com o jogo parado num erro que vem de um valor. @param {Editor} editor */
async function provarContinuar(editor) {
  await editor.botao("Continuar");
  await pausa(600);
  verifica(
    "continuar sem corrigir pára outra vez no mesmo erro",
    /naoHa|undefined/.test(await editor.texto(".erro-do-jogo")),
  );
  verifica(
    "e o ecrã vermelho não volta",
    !(await editor.noJogo(`!!document.querySelector(".motor-erro")`)),
  );
  await editor.js(
    `document.querySelector('.depurador .rotulo[title="guiao.partir"]').parentElement.querySelector("input").click()`,
  );
  await pausa(400);
  await editor.botao("Continuar");
  const antes = await editor.noJogo(`${HEROI}.guiao.passos`);
  await pausa(400);
  const depois = await editor.noJogo(`${HEROI}.guiao.passos`);
  verifica("corrigido o valor, «Continuar» segue", depois > antes + 5, { antes, depois });
  verifica("a um só ritmo: não ficam dois ciclos", depois - antes < 45, { antes, depois });
  verifica(
    "e a caixa do erro desaparece",
    !(await editor.js(`!!document.querySelector(".erro-do-jogo:not([hidden])")`)),
  );
}

/** Um erro depois de um «await»: já não é do ciclo do jogo. @param {Editor} editor */
async function provarErroDepois(editor) {
  await editor.noJogo(`void (${HEROI}.guiao.falhar = true)`);
  await pausa(1200);
  verifica(
    "um erro depois de um «await» também pára, com o nó",
    /heroi\.js em «Raiz\/Heroi», rebentar\(\)/.test(await editor.texto(".erro-do-jogo")) &&
      (await editor.noJogo("__motor.relogio.parado")),
    await editor.texto(".erro-do-jogo"),
  );
}

async function provarAbertura() {
  const editor = await Editor.abrir();
  await editor.js(`void __oficina.jogar("cenas/naoabre.cena.json")`);
  await editor.pagina.ate(`!!document.querySelector(".erro-do-jogo:not([hidden])")`, 30000);
  await pausa(700);
  verifica(
    "um erro ao abrir a cena: diz que não abriu e mostra os valores",
    /Não chegou a abrir/.test(await editor.texto(".erro-do-jogo")) &&
      (await editor.valor("guiao.pontos")) === "7",
    [await editor.texto(".erro-do-jogo"), await editor.valor("guiao.pontos")],
  );
  await editor.botao("Continuar");
  verifica(
    "«Continuar» explica porque não pode",
    /recomeça o jogo/.test(await editor.texto("#avisos")),
  );
  await editor.fechar();
}

async function provarDois() {
  const editor = await Editor.abrir();
  await editor.jogar("prova", "{ dois: true }");
  await pausa(800);
  verifica(
    "com dois jogadores não há depurador, e o jogo corre",
    !/Pausar/.test(await editor.texto(".jogar .barra")),
  );
  await editor.fechar();
}

/** @typedef {(cena: string, passos: object[]) => Promise<string>} Jogar O oficina_jogar. Devolve o texto. */

/** O oficina_jogar, como uma IA o chama. */
async function provarMcp() {
  const oficina = new Filho("oficina", join(import.meta.dirname, "../programa/nucleo/mcp.mjs"));
  /** @type {Jogar} */
  const jogar = async (cena, passos) => {
    const resposta = await oficina.chamar("oficina_jogar", {
      projeto: pasta,
      cena: `cenas/${cena}.cena.json`,
      passos,
    });
    return resposta.content.map((parte) => parte.text ?? "").join("\n");
  };
  await provarOsPassosDaIA(jogar);
  await provarOsErrosDaIA(jogar);
  oficina.fechar();
}

/** @param {Jogar} jogar */
async function provarOsPassosDaIA(jogar) {
  const PASSOS = "__arvore.cena.obter('Heroi').guiao.passos";
  const texto = await jogar("prova", [
    { pausar: true },
    { js: PASSOS },
    { avancar: 30 },
    { js: PASSOS },
    { ler: "Heroi" },
    { mudar: { no: "Heroi", valores: { pos: [4, 1, 0], "guiao.estado.forca": 9 } } },
    { ler: "Heroi", campos: ["pos", "guiao.estado.forca"] },
    { ler: "PorCodigo" },
    { ler: "NaoHa" },
    { mudar: { no: "Heroi", valores: { "guiao.vida": "muita" } } },
    { avancar: 0 },
    { pausar: false },
    { esperar: 300 },
    { js: PASSOS },
  ]);
  console.log(texto.replace(/^/gm, "    "));
  const [antes, depois, fim] = [...texto.matchAll(/passos = (\d+)/g)].map((um) => Number(um[1]));
  verifica("pausar e avançar 30 dá 30 passos certos", depois === antes + 30, { antes, depois });
  verifica("continuar", fim > depois + 5, { depois, fim });
  verifica("ler traz as variáveis do guião", /guioes\/heroi\.js: vida 3.*passos \d+/.test(texto));
  verifica("mudar e ler só o pedido", /^pos \[4, 1, 0\], guiao\.estado\.forca 9$/m.test(texto));
  verifica("lê um nó criado por código", /PorCodigo \(No3D\): pos \[1, 2, 3\]/.test(texto));
  verifica("um nó que não há: diz quais há", /não há nenhum nó «NaoHa»\. Há: .*Heroi/.test(texto));
  verifica("um valor que não serve é recusado", /«guiao\.vida» precisa de um número/.test(texto));
  verifica("avancar: 0 é recusado", /avancar precisa de um número inteiro/.test(texto));
  verifica("a resposta é curta", texto.length < 2500, texto.length);
}

/** @param {Jogar} jogar */
async function provarOsErrosDaIA(jogar) {
  const partido = await jogar("prova", [
    { mudar: { no: "Heroi", valores: { "guiao.partir": true } } },
    { avancar: 10 },
  ]);
  console.log(partido.replace(/^/gm, "    "));
  verifica(
    "um erro num guião vem com os valores do nó",
    /O jogo parou num erro, no passo \d+: .*Heroi/.test(partido) &&
      /vida 3, partir true/.test(partido),
  );
  const naoAbre = await jogar("naoabre", []);
  verifica(
    "e um erro ao abrir também",
    /O jogo parou num erro/.test(naoAbre) && /pontos 7/.test(naoAbre),
    naoAbre,
  );
}

/** O mesmo depurador lê e muda um jogo sem janela. */
async function provarSemJanela() {
  const jogo = await abrirJogo({ pasta, cena: "cenas/prova.cena.json" });
  jogo.avancar(20);
  const depurador = new Depurador(jogo.jogo, jogo.arvore);
  verifica("lê", /passos 20/.test(depurador.contar("Heroi")), depurador.contar("Heroi"));
  await depurador.mudar("Heroi", "guiao.vida", 6);
  verifica("e muda", jogo.obter("Heroi").guiao.vida === 6);
  jogo.fechar();
}

/** Um projeto de antes do motor partilhado, com um motor que ainda não tinha isto. Fica para o fim: muda o projeto. */
async function provarMotorAntigo() {
  const motor = join(pasta, "motor");
  cpSync(join(import.meta.dirname, "../motores/GameEngine/motor"), motor, { recursive: true });
  for (const nome of ["depurador", "depurador-editor", "depurador-valores"])
    rmSync(join(motor, "cena", `${nome}.js`));
  const editor = await Editor.abrir();
  verifica("o jogo corre na mesma", await editor.jogar("prova"));
  await pausa(900);
  await editor.botao("Nós e valores");
  verifica(
    "o painel diz porque não há depurador",
    /cópia antiga do motor/.test(await editor.texto(".depurador")),
    await editor.texto(".depurador"),
  );
  await editor.fechar();
}

await correrPartes({
  editor: provarEditor,
  erros: provarErros,
  abertura: provarAbertura,
  dois: provarDois,
  mcp: provarMcp,
  semJanela: provarSemJanela,
  motorAntigo: provarMotorAntigo,
});
