// A árvore de animação (ArvoreDeAnimacao): as condições, as misturas, as passagens, as camadas e o Personagem.
//   node testes/testar-estados.mjs [pasta para as imagens, ou -] [parte]
import { copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  abrirCena,
  correrPartes,
  criarNo,
  escreverCenas,
  pasta,
  projeto,
  semErros,
  verifica,
} from "./jogo-de-prova.mjs";
import {
  Valores,
  lerCondicao,
  passagemAFazer,
  pesosDaMistura,
} from "../motores/GameEngine/motor/cena/estados-contas.js";
import { grafoPronto } from "../motores/GameEngine/motor/cena/estados-prontos.js";
import { erroNoGrafo } from "../motores/GameEngine/motor/cena/estados-validar.js";
import {
  linhaDaSeta,
  mudarNomeDoEstado,
  mudarNomeDoValor,
  sitiosDe,
  tirarEstado,
} from "../programa/editor/estados-grafo.js";
import * as Cenas from "../programa/nucleo/cenas.mjs";
import { verificarProjeto } from "../programa/nucleo/verificar.mjs";

const aqui = dirname(fileURLToPath(import.meta.url));
copyFileSync(
  join(aqui, "../motores/GameEngine/exemplos/blender/robo.glb"),
  join(pasta, "recursos/robo.glb"),
);

const ROBO = { ficheiro: "recursos/robo.glb" };
/** Anda e para conforme a velocidade; os braços acenam uma vez com o gatilho. */
const GRAFO = {
  valores: { acenar: "gatilho", cansado: false, ritmo: 1 },
  camadas: [
    {
      nome: "Corpo",
      inicial: "chao",
      estados: {
        chao: {
          mistura: "velocidade",
          pontos: [
            { em: 0, anim: "parado" },
            { em: 4, anim: "andar" },
          ],
        },
        caido: { anim: "parado", ciclo: false, velocidade: "ritmo" },
      },
      passagens: [
        { de: "chao", para: "caido", quando: "cansado", fade: 0.1 },
        { de: "caido", para: "chao", noFim: true, quando: "nao cansado" },
      ],
    },
    {
      nome: "Bracos",
      ossos: ["braco_e", "braco_d"],
      inicial: "nada",
      estados: { nada: {}, acena: { anim: "andar", ciclo: false } },
      passagens: [
        { de: "nada", para: "acena", quando: "acenar", fade: 0.1 },
        { de: "acena", para: "nada", noFim: true, fade: 0.1 },
      ],
    },
  ],
};
const chao = criarNo("CorpoFixo", "Chao", { tamanho: [40, 1, 40], pos: [0, -0.5, 0] });
const vista = [
  criarNo("Ambiente", "Ar", { qualidade: "normal" }),
  criarNo("Camara", "Camara", { pos: [0, 3, 9], rot: [-10, 0, 0] }),
];
const arvoreDe = (props = {}) => criarNo("ArvoreDeAnimacao", "Estados", { grafo: GRAFO, ...props });
escreverCenas({
  heroi: [
    ...vista,
    chao,
    criarNo("Personagem", "Heroi", { pos: [0, 0, 0] }, [
      criarNo("Modelo", "Corpo", ROBO, [arvoreDe()]),
    ]),
  ],
  solto: [...vista, criarNo("Modelo", "Corpo", ROBO), arvoreDe({ modelo: "../Corpo" })],
});

const igual = (um, outro) => JSON.stringify(um) === JSON.stringify(outro);
const eIgual = (nome, visto, certo) => verifica(nome, igual(visto, certo), visto);
const perto = (um, outro) => Math.abs(um - outro) < 1e-6;

function provarContas() {
  const conta = (texto, valores = {}) => lerCondicao(texto).conta(valores);
  verifica("maior do que", conta("vida > 3", { vida: 4 }) && !conta("vida > 3", { vida: 3 }));
  verifica("«e» é mais forte do que «ou»", conta("sim ou sim e false") === true);
  verifica("parêntesis", conta("(sim ou sim) e false") === false);
  verifica("nao nega só o que está a seguir", conta("nao a e b", { a: false, b: true }) === true);
  verifica("números negativos", conta("sobe < -2.5", { sobe: -3 }) === true);
  verifica("igual a sim ou nao", conta("a = nao", { a: false }) && conta("a != sim", { a: false }));
  eIgual("diz os valores que usa", [...lerCondicao("a > 1 e nao b").nomes], ["a", "b"]);
  const erroEm = (texto) => {
    try {
      lerCondicao(texto);
      return "";
    } catch (erro) {
      return erro.message;
    }
  };
  const erradas = ["", "a >", "(a", "a b", "a ; b", "> 3", "a e"];
  verifica(
    "as mal escritas dão erro",
    erradas.every(erroEm),
    erradas.filter((t) => !erroEm(t)),
  );

  const pontos = [
    { em: 5, anim: "correr" },
    { em: 0, anim: "parado" },
    { em: 2, anim: "andar" },
  ];
  const linha = (velocidade) => pesosDaMistura({ mistura: "velocidade", pontos }, { velocidade });
  eIgual("no meio de dois pontos, metade de cada", linha(1), { parado: 0.5, andar: 0.5 });
  eIgual("abaixo do primeiro só conta ele", linha(-3), { parado: 1 });
  eIgual("acima do último também", linha(9), { correr: 1 });
  const rosa = [
    { em: [0, 0], anim: "parado" },
    { em: [0, 3], anim: "frente" },
    { em: [0, -3], anim: "tras" },
    { em: [3, 0], anim: "direita" },
  ];
  const plano = (lado, frente) =>
    pesosDaMistura({ mistura: ["lado", "frente"], pontos: rosa }, { lado, frente });
  eIgual("num plano, em cima de um ponto só conta ele", plano(0, 3), { frente: 1 });
  const canto = plano(1.5, 1.5);
  const soma = Object.values(canto).reduce((total, peso) => total + peso, 0);
  verifica("os pesos somam 1", perto(soma, 1), canto);
  verifica("na diagonal, tanto de um como do outro", perto(canto.frente, canto.direita), canto);
  verifica("e nada do que está para trás", !canto.tras, canto);

  const valores = new Valores({ atacar: "gatilho", vida: 3 });
  const camada = { passagens: [{ de: "*", para: "ataque", quando: "atacar" }] };
  verifica("sem gatilho não passa", !passagemAFazer(camada, "chao", valores.agora, false));
  valores.ligar("atacar");
  const passagem = passagemAFazer(camada, "chao", valores.agora, false);
  verifica("com ele passa", passagem?.para === "ataque");
  verifica(
    "de «*» não volta a entrar em si",
    !passagemAFazer(camada, "ataque", valores.agora, false),
  );
  valores.gastar(passagem.quando);
  verifica("e gasta-se", valores.agora.atacar === false && valores.agora.vida === 3);
  valores.ligar("atacar");
  valores.passar(0.31);
  verifica("um que ninguém usa apaga-se sozinho", valores.agora.atacar === false);
}

function provarErros() {
  eIgual("o grafo do teste está certo", erroNoGrafo(GRAFO), "");
  /** Muda uma coisa no grafo e diz o erro. */
  const com = (mudar) => {
    const grafo = structuredClone(GRAFO);
    mudar(grafo, grafo.camadas[0], grafo.camadas[1]);
    return erroNoGrafo(grafo);
  };
  const espera = (nome, frase, mudar) => verifica(nome, com(mudar).includes(frase), com(mudar));
  espera(
    "estado que não existe",
    "«voar» não existe",
    (_, corpo) => (corpo.passagens[0].para = "voar"),
  );
  espera(
    "valor que não existe",
    "«fome» não está",
    (_, corpo) => (corpo.passagens[0].quando = "fome"),
  );
  espera(
    "condição mal escrita",
    "falta o fim",
    (_, corpo) => (corpo.passagens[0].quando = "ritmo >"),
  );
  espera(
    "esperar pelo fim de um ciclo",
    "nunca chega ao fim",
    (_, corpo) => (corpo.estados.caido.ciclo = true),
  );
  espera("camada sem ossos", "«ossos»", (_, corpo, bracos) => delete bracos.ossos);
  espera("corpo com um estado vazio", "falta «anim»", (_, corpo) => (corpo.estados.nada = {}));
  espera(
    "dois pontos no mesmo sítio",
    "mesmo sítio",
    (_, corpo) => (corpo.estados.chao.pontos[1].em = 0),
  );
  espera(
    "um valor com um nome impossível",
    "não serve de nome",
    (grafo) => (grafo.valores["a b"] = 1),
  );
}

async function provarFerramentas() {
  const ficheiro = "cenas/solto.cena.json";
  const { cena, marca } = Cenas.lerCena(projeto, ficheiro);
  const mudar = (grafo) =>
    Cenas.mudar(cena, [{ op: "definir", no: "Estados", props: { grafo } }]).cena;
  let erro = "";
  try {
    mudar({ camadas: [{ nome: "Corpo", inicial: "x", estados: {} }] });
  } catch (recusa) {
    erro = recusa.message;
  }
  verifica("o MCP recusa um grafo mal feito", /precisa de «estados»/.test(erro), erro);
  const limpo = await verificarProjeto(projeto);
  verifica("o verificador aceita o certo", limpo.erros.length === 0, limpo.erros);
  const grafo = structuredClone(GRAFO);
  grafo.camadas[0].estados.caido.anim = "dormir";
  grafo.camadas[1].ossos = ["cauda"];
  Cenas.gravarCena(projeto, ficheiro, mudar(grafo), marca);
  const { erros } = await verificarProjeto(projeto);
  const frases = erros.map(({ mensagem }) => mensagem).join(" | ");
  verifica(
    "e diz a animação que o modelo não tem",
    /«dormir».*tem: parado, andar/.test(frases),
    frases,
  );
  verifica("e o osso", /«cauda»/.test(frases), frases);
  Cenas.gravarCena(projeto, ficheiro, cena, Cenas.lerCena(projeto, ficheiro).marca);
}

const PESOS = `(() => {
  const { mistura } = no("Corpo").modelo.leitor;
  return mistura && Object.fromEntries(mistura.nomes.map((nome, i) => [nome, mistura.pesos[i]]));
})()`;

const PESOS_DO_HEROI = PESOS.replace("Corpo", "Heroi/Corpo");

async function provarPersonagem() {
  const pagina = await abrirCena("heroi");
  const ver = (js) => pagina.avaliar(js);
  await ver(`void (globalThis.mudancas = [],
    no("Heroi/Corpo/Estados").sinal("mudou").ligar((...dados) => mudancas.push(dados)))`);
  await ver("quadros(5)");
  eIgual("parado, só conta «parado»", await ver(PESOS_DO_HEROI), { parado: 1 });
  await ver(`void window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW" }))`);
  await ver("quadros(20)");
  const valores = await ver(`(({ velocidade, frente, noChao }) => ({ velocidade, frente, noChao }))(
    no("Heroi/Corpo/Estados")._valores.agora)`);
  const andar = (await ver(PESOS_DO_HEROI))?.andar;
  verifica(
    "a andar, sabe a velocidade e o chão",
    valores.velocidade > 1 && valores.noChao,
    valores,
  );
  const certo = Math.min(1, valores.velocidade / 4);
  verifica("e os pesos seguem-na", Math.abs(andar - certo) < 0.05, { andar, certo });
  await ver(`void window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyW" }))`);
  await ver("quadros(10)");
  eIgual("larga-se a tecla e volta a parar", await ver(PESOS_DO_HEROI), { parado: 1 });

  const camada = `no("Heroi/Corpo").modelo.camadas.get("Bracos")`;
  verifica("a camada dos braços começa vazia", await ver(`!${camada}`));
  await ver(`void no("Heroi/Corpo/Estados").ligar("acenar")`);
  await ver("quadros(30)");
  eIgual(
    "o gatilho começa o aceno",
    await ver(`no("Heroi/Corpo/Estados").estado("Bracos")`),
    "acena",
  );
  verifica("só nos braços", await ver(`${camada}?.peso === 1`));
  await pagina.ate(`no("Heroi/Corpo/Estados").estado("Bracos") === "nada" && !${camada}`, 8000);
  eIgual("e no fim sai sozinho", await ver("mudancas.map((dados) => dados.slice(0, 3).join())"), [
    "acena,nada,Bracos",
    "nada,acena,Bracos",
  ]);
  const erro = await ver(
    `(() => { try { no("Heroi/Corpo/Estados").por("voar", 1); } catch (e) { return e.message; } })()`,
  );
  verifica("um valor que não existe diz os que há", /velocidade.*acenar/.test(erro), erro);
  semErros(pagina, "heroi");
  await pagina.fechar();
}

async function provarSolto() {
  const pagina = await abrirCena("solto");
  const ver = (js) => pagina.avaliar(js);
  await ver("quadros(3)");
  eIgual("fora de um Personagem também anima", await ver(PESOS), { parado: 1 });
  await ver(`void no("Estados").por("cansado", true).por("ritmo", 0.5)`);
  await ver("quadros(3)");
  eIgual("um valor do guião muda o estado", await ver(`no("Estados").estado()`), "caido");
  eIgual("a velocidade vem de um valor", await ver(`no("Corpo").modelo.leitor.velocidade`), 0.5);
  await ver(`void no("Estados").definir("ligada", false)`);
  await ver(`void no("Corpo").tocar("andar")`);
  await ver("quadros(3)");
  eIgual("desligada, manda o guião", await ver(`no("Corpo").modelo.animacao`), "andar");
  await ver(`void no("Estados").definir("ligada", true).ir("chao")`);
  await ver("quadros(2)");
  eIgual("ir() muda já", await ver(`no("Estados").estado()`), "caido");
  semErros(pagina, "solto");
  await pagina.fechar();
}

function provarGrafo() {
  const todas = ["Idle", "Walk", "Run", "Jump_Start", "Climb"];
  const inteiro = grafoPronto(todas, { velocidade: 3, corrida: 2 });
  eIgual("um grafo feito pelos nomes está certo", erroNoGrafo(inteiro), "");
  eIgual("com as velocidades do Personagem", inteiro.camadas[0].estados.chao.pontos, [
    { em: 0, anim: "Idle" },
    { em: 3, anim: "Walk" },
    { em: 6, anim: "Run" },
  ]);
  const soUma = grafoPronto(["dancar"]);
  eIgual("e serve com uma animação qualquer", soUma.camadas[0].estados, {
    chao: { anim: "dancar" },
  });
  eIgual("ou sem nada para saltar", erroNoGrafo(soUma), "");

  const grafo = structuredClone(GRAFO);
  const [corpo] = grafo.camadas;
  mudarNomeDoEstado(corpo, "caido", "no chão");
  eIgual("mudar o nome acerta as passagens", erroNoGrafo(grafo), "");
  eIgual("e guarda a ordem", Object.keys(corpo.estados), ["chao", "no chão"]);
  mudarNomeDoValor(grafo, "cansado", "exausto");
  mudarNomeDoValor(grafo, "ritmo", "passo");
  eIgual("mudar o nome a um valor acerta tudo", erroNoGrafo(grafo), "");
  eIgual("dentro das condições também", corpo.passagens[1].quando, "nao exausto");
  tirarEstado(corpo, "chao");
  eIgual("apagar o primeiro passa a vez a outro", corpo.inicial, "no chão");
  eIgual("e leva as passagens dele", corpo.passagens, []);

  const sitios = [...sitiosDe(inteiro.camadas[0]).values()].map(String);
  verifica("cada estado tem o seu sítio", new Set(sitios).size === sitios.length, sitios);
  const { inicio, fim } = linhaDaSeta([0, 0], [300, 0], 0);
  eIgual(
    "as setas vão de borda a borda",
    [inicio, fim],
    [
      [150, 23],
      [300, 23],
    ],
  );
}

await correrPartes({
  grafo: provarGrafo,
  contas: provarContas,
  erros: provarErros,
  ferramentas: provarFerramentas,
  personagem: provarPersonagem,
  solto: provarSolto,
});
