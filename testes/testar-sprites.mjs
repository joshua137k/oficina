// Sprite: a imagem fica direita, a luz dá-lhe volume pelo mapa de normais, vira-se para a câmara e anima-se.
//   node testes/testar-sprites.mjs [pasta para as imagens, ou -] [parte]
import { abrirCena, correrPartes, fotografar, semErros, verifica } from "./jogo-de-prova.mjs";
import { QUADROS, animacoes } from "./cenas-dos-sprites.mjs";
import {
  erroNasAnimacoesDoSprite,
  quadroEm,
} from "../motores/GameEngine/motor/cena/sprite-animacoes.js";
import { validarProps } from "../programa/nucleo/cenas.mjs";

function provarContas() {
  const andar = { primeiro: 2, quadros: 3, fps: 10 };
  const vistos = [0, 0.1, 0.2, 0.3, 0.45].map((segundos) => quadroEm(andar, segundos).quadro);
  verifica("repete pela ordem", vistos.join() === "2,3,4,2,3", vistos);
  const uma = { ...andar, repetir: false };
  verifica("sem repetir, acaba no fim do último", !quadroEm(uma, 0.29).acabou);
  const fim = quadroEm(uma, 0.3);
  verifica("e fica no último quadro", fim.acabou && fim.quadro === 4, fim);
  let soma = 0;
  for (let i = 0; i < 6; i++) soma += 1 / 60;
  verifica("somar passos de 1/60 não atrasa um quadro", quadroEm(andar, soma).quadro === 3, soma);
  verifica("animações certas passam", erroNasAnimacoesDoSprite(animacoes) === null);
  for (const mal of [[], { a: {} }, { a: { quadros: 0 } }, { a: { quadros: 2, fsp: 3 } }])
    verifica(`apanha ${JSON.stringify(mal)}`, typeof erroNasAnimacoesDoSprite(mal) === "string");
  let recusa = "";
  try {
    validarProps("Sprite", { animacoes: { a: { quadros: -1 } } });
  } catch (erro) {
    recusa = erro.message;
  }
  verifica("o MCP e o editor recusam", /quadros/.test(recusa), recusa);
}

/** O nome da cor de um píxel. @param {number[]} cor */
function nomeDaCor([r, g, b]) {
  const alto = Math.max(r, g, b);
  if (alto - Math.min(r, g, b) < 25)
    return alto > 160 ? "branco" : alto > 60 ? "cinzento" : "escuro";
  const tem = [r, g, b].map((valor) => (valor > alto * 0.6 ? 1 : 0)).join("");
  const nomes = { 100: "vermelho", "010": "verde", "001": "azul", 110: "amarelo" };
  return { ...nomes, "011": "ciano", 101: "magenta" }[tem];
}

/** Onde um ponto do mundo cai no ecrã. */
const noEcra = (pagina, ponto) =>
  pagina.avaliar(
    `(({ x, y }) => [Math.round(x), Math.round(y)])(render.projetar(${JSON.stringify(ponto)}, {}))`,
  );
/**
 * A cor nos pontos do mundo, juntas num texto.
 * @param {object} pagina
 * @param {object} foto
 * @param {number[][]} pontos
 */
async function cores(pagina, foto, pontos) {
  const nomes = [];
  for (const ponto of pontos) nomes.push(nomeDaCor(foto.cor(...(await noEcra(pagina, ponto)))));
  return nomes.join();
}
/** Os quatro cantos de um retângulo virado para +Z. */
const cantosDe = ([x, y, z], largura, altura) =>
  [
    [-1, 1],
    [1, 1],
    [-1, -1],
    [1, -1],
  ].map(([lado, cima]) => [x + (lado * largura) / 4, y + (cima * altura) / 4, z]);
const CERTOS = "vermelho,verde,azul,amarelo";

async function provarDireita() {
  const pagina = await abrirCena("direita", 1000, 600);
  const foto = await fotografar(pagina, "sprites-direita");
  const direito = await cores(pagina, foto, cantosDe([0, 0, 0], 4, 2));
  verifica("a imagem fica direita e com a proporção dela", direito === CERTOS, direito);
  const fora = await cores(pagina, foto, [
    [2.15, 0, 0],
    [1.85, 0.8, 0],
    [0, 1.15, 0],
  ]);
  verifica("e não passa do tamanho", fora === "escuro,verde,escuro", fora);
  const pixeis = await cores(pagina, foto, [...cantosDe([0, -2.5, 0], 2, 1), [1.15, -2.5, 0]]);
  verifica("píxeis por metro", pixeis === `${CERTOS},escuro`, pixeis);
  const espelho = await cores(pagina, foto, cantosDe([-4, 0, 0], 3, 1.5));
  verifica("espelhar nas duas direções", espelho === "amarelo,azul,verde,vermelho", espelho);
  const pes = await cores(pagina, foto, [...cantosDe([4, 0.75, 0], 3, 1.5), [4, -0.3, 0]]);
  verifica("o apoio nos pés põe-no em cima do ponto", pes === `${CERTOS},escuro`, pes);
  semErros(pagina, "direita");
  await pagina.fechar();
}

/**
 * Só uma luz acesa, e a luminosidade nos pontos pedidos.
 * @param {object} pagina
 * @param {string} qual
 * @param {number[][]} pontos
 * @param {string} nome
 */
async function comLuz(pagina, qual, pontos, nome) {
  await pagina.avaliar(`void ["Esquerda", "Direita", "Cima", "Baixo"].forEach((outra) => {
    if (no(outra)) no(outra).visivel = outra === "${qual}";
  })`);
  // acender a primeira luz compila outro programa: até ele estar pronto, a imagem sai sem ela
  await pagina.avaliar(`(async () => {
    do await quadros(4);
    while (render._aCompilar);
  })()`);
  const foto = await fotografar(pagina, `sprites-${nome}`);
  const valores = [];
  for (const ponto of pontos) valores.push(foto.cor(...(await noEcra(pagina, ponto)))[1]);
  return valores;
}

async function provarVolume() {
  const pagina = await abrirCena("volume", 1100, 500);
  // o meio de cada metade de «Duas», os dois lados de «Sem», e o meio dos outros
  const pontos = [
    [-4.4, 0, 0],
    [-3.6, 0, 0],
    [-2.4, 0, 0],
    [-1.6, 0, 0],
    [0, 0, 0],
    [2, 0, 0],
    [4, 0, 0],
  ];
  const esquerda = await comLuz(pagina, "Esquerda", pontos, "luz-esquerda");
  const direita = await comLuz(pagina, "Direita", pontos, "luz-direita");
  const cima = await comLuz(pagina, "Cima", pontos, "luz-cima");
  const baixo = await comLuz(pagina, "Baixo", pontos, "luz-baixo");
  const vistos = { esquerda, direita, cima, baixo };
  verifica("luz da esquerda acende o lado esquerdo", esquerda[0] > esquerda[1] + 30, vistos);
  verifica("luz da direita acende o lado direito", direita[1] > direita[0] + 30, vistos);
  // sem mapa, os dois lados só diferem pela distância à luz
  verifica("sem mapa de normais não há lados", Math.abs(esquerda[2] - esquerda[3]) < 20, vistos);
  verifica("virado para a esquerda: acende pela esquerda", esquerda[4] > direita[4] + 30, vistos);
  verifica("espelhado: acende pela direita", direita[5] > esquerda[5] + 30, vistos);
  verifica("virado para cima: acende por cima", cima[6] > baixo[6] + 30, vistos);
  await pagina.avaliar(`void (no("Alto").espelharV = true)`);
  const emBaixo = await comLuz(pagina, "Baixo", pontos, "luz-baixo-espelhado");
  const emCima = await comLuz(pagina, "Cima", pontos, "luz-cima-espelhado");
  verifica("espelhado na vertical: acende por baixo", emBaixo[6] > emCima[6] + 30, [
    emBaixo,
    emCima,
  ]);
  semErros(pagina, "volume");
  await pagina.fechar();
}

/**
 * Os quatro cantos de um sprite virado para uma câmara rodada «graus» à volta de Y.
 * @param {number[]} ponto
 * @param {number} graus
 * @param {number} largura
 * @param {number} altura
 */
function cantosRodados([x, y, z], graus, largura, altura) {
  const radianos = (graus * Math.PI) / 180;
  return cantosDe([0, y, 0], largura, altura).map(([lado, cima]) => [
    x + lado * Math.cos(radianos),
    cima,
    z - lado * Math.sin(radianos),
  ]);
}

async function provarVirar() {
  const pagina = await abrirCena("virar", 900, 700);
  let foto = await fotografar(pagina, "sprites-frente");
  for (const [nome, y] of [
    ["Fixo", 2],
    ["Virado", 0],
    ["EmPe", -2],
  ]) {
    const vistas = await cores(pagina, foto, cantosDe([0, y, 0], 3, 1.5));
    verifica(`${nome}: de frente vê-se direito`, vistas === CERTOS, vistas);
  }
  await pagina.avaliar(`void (no("Camara").pos = [10, 0, 0], no("Camara").rot = [0, 90, 0])`);
  await pagina.avaliar("quadros(4)");
  foto = await fotografar(pagina, "sprites-lado");
  const fixo = await cores(pagina, foto, cantosRodados([0, 2, 0], 90, 3, 1.5));
  verifica("fixo: de lado não se vê", fixo === "escuro,escuro,escuro,escuro", fixo);
  for (const [nome, y] of [
    ["camara", 0],
    ["emPe", -2],
  ]) {
    const vistas = await cores(pagina, foto, cantosRodados([0, y, 0], 90, 3, 1.5));
    verifica(`${nome}: a câmara roda e continua de frente`, vistas === CERTOS, vistas);
  }
  // de cima, a 50 graus: «camara» inclina-se com ela; «emPe» fica ao alto e vê-se achatado
  await pagina.avaliar(`void (no("Camara").pos = [0, 7.66, 6.43], no("Camara").rot = [-50, 0, 0])`);
  await pagina.avaliar("quadros(4)");
  await fotografar(pagina, "sprites-de-cima");
  const lidos = await pagina.avaliar(
    `[...["Virado", "EmPe"].map((nome) => [...no(nome).objetos[0].t].slice(4, 8))]`,
  );
  const [daCamara, emPe] = lidos;
  verifica(
    "camara: inclina-se com a câmara",
    Math.abs(daCamara[0] + Math.sin(25 * (Math.PI / 180))) < 0.01,
    daCamara,
  );
  verifica("emPe: não se inclina", Math.abs(emPe[0]) < 1e-6 && Math.abs(emPe[2]) < 1e-6, emPe);
  semErros(pagina, "virar");
  await pagina.fechar();

  const deLado = await abrirCena("volumeACamara", 500, 500);
  const meio = [[0, 0, 0]];
  const [daEsquerda] = await comLuz(deLado, "Esquerda", meio, "camara-luz-esquerda");
  const [daDireita] = await comLuz(deLado, "Direita", meio, "camara-luz-direita");
  verifica("virado à câmara, as normais rodam com ele", daEsquerda > daDireita + 30, [
    daEsquerda,
    daDireita,
  ]);
  semErros(deLado, "virado à câmara");
  await deLado.fechar();
}

async function provarFolha() {
  const pagina = await abrirCena("folha", 800, 500);
  const vistos = [];
  for (let quadro = 0; quadro < 8; quadro++) {
    await pagina.avaliar(`void (no("Boneco").quadro = ${quadro})`);
    await pagina.avaliar("quadros(3)");
    const foto = await fotografar(pagina, `sprites-quadro-${quadro}`);
    vistos.push(await cores(pagina, foto, [[0, 0, 0]]));
  }
  verifica("cada quadro mostra a sua parte, pela ordem", vistos.join() === QUADROS.join(), vistos);
  const antes = await pagina.avaliar(`[no("Ja").aTocar, render.estatisticas.malhas]`);
  verifica("«Toca ao começar» começa sozinha", antes[0] === "andar", antes);

  // a ordem dos quadros a correr, apanhada em todos os passos do jogo
  await pagina.avaliar(`void (() => {
    const boneco = no("Boneco");
    globalThis.fins = [];
    boneco.sinal("acabou").ligar((nome) => fins.push(nome));
    globalThis.ordem = [];
    const passo = boneco.atualizar.bind(boneco);
    boneco.atualizar = (dt) => { passo(dt); if (ordem.at(-1) !== boneco.quadro) ordem.push(boneco.quadro); };
    boneco.tocar("cair");
  })()`);
  await pagina.avaliar("new Promise((pronto) => setTimeout(pronto, 900))");
  const cair = await pagina.avaliar(
    `[ordem.join(), fins.join(), no("Boneco").aTocar, no("Boneco").quadro]`,
  );
  verifica("tocar() passa pelos quadros por ordem", cair[0] === "4,5,6,7", cair);
  verifica(
    "acaba uma vez, com o sinal, no último",
    cair[1] === "cair" && cair[2] === null && cair[3] === 7,
    cair,
  );
  const foto = await fotografar(pagina, "sprites-acabou");
  const fim = await cores(pagina, foto, [[0, 0, 0]]);
  verifica("e é o que se vê", fim === "cinzento", fim);

  await pagina.avaliar(`void (ordem.length = 0, no("Boneco").tocar("andar"))`);
  await pagina.avaliar("new Promise((pronto) => setTimeout(pronto, 700))");
  const andar = await pagina.avaliar(`[ordem.join(), fins.length]`);
  verifica("uma que repete volta ao princípio", andar[0].startsWith("0,1,2,3,0,1"), andar);
  verifica("e não emite «acabou»", andar[1] === 1, andar);
  await pagina.avaliar(`void no("Boneco").parar()`);
  const parado = await pagina.avaliar(`no("Boneco").quadro`);
  await pagina.avaliar("new Promise((pronto) => setTimeout(pronto, 300))");
  verifica(
    "parar() fica onde está",
    (await pagina.avaliar(`no("Boneco").quadro`)) === parado,
    parado,
  );
  const erro = await pagina.avaliar(
    `(() => { try { no("Boneco").tocar("voar"); } catch (e) { return e.message; } })()`,
  );
  verifica("um nome errado diz o que há", /andar, cair/.test(erro), erro);
  semErros(pagina, "folha");
  await pagina.fechar();
}

/**
 * Quantos cinzentos diferentes há numa linha do ecrã.
 * @param {object} pagina
 * @param {object} foto
 * @param {number} x
 */
async function tonsNaLinha(pagina, foto, x) {
  const [desde, y] = await noEcra(pagina, [x - 0.9, 0.25, 0]);
  const [ate] = await noEcra(pagina, [x + 0.9, 0.25, 0]);
  const tons = new Set();
  for (let ponto = desde; ponto <= ate; ponto++) tons.add(foto.cor(ponto, y)[0]);
  return tons.size;
}

async function provarNitido() {
  const pagina = await abrirCena("nitido", 900, 500);
  const foto = await fotografar(pagina, "sprites-pixel-art");
  const nitido = await tonsNaLinha(pagina, foto, -1.2);
  const suave = await tonsNaLinha(pagina, foto, 1.2);
  verifica("pixel art: só as duas cores, sem borrões", nitido === 2, { nitido, suave });
  verifica("sem pixel art a imagem é alisada", suave > 20, { nitido, suave });
  semErros(pagina, "nítido");
  await pagina.fechar();
}

const CONTAS =
  "[render.estatisticas.chamadas, render._ordem.reduce((soma, lote) => soma + lote.n, 0)]";

async function provarMuitos() {
  let pagina = await abrirCena("um", 900, 500);
  const [chamadasDeUm] = await pagina.avaliar(CONTAS);
  await pagina.fechar();
  pagina = await abrirCena("muitos", 900, 500);
  await pagina.avaliar("quadros(10)");
  const [chamadas, copias] = await pagina.avaliar(CONTAS);
  await fotografar(pagina, "sprites-200");
  verifica("200 sprites iguais em poucas chamadas", chamadas <= chamadasDeUm + 2, {
    chamadasDeUm,
    chamadas,
    copias,
  });
  console.log(`         chamadas: 1 sprite ${chamadasDeUm}, 200 sprites ${chamadas}`);
  const esconder = `void __arvore.cena.filhos.filter((filho) => /^S[0-9]/.test(filho.nome))`;
  await pagina.avaliar(`${esconder}.forEach((filho) => (filho.visivel = false))`);
  await pagina.avaliar("quadros(5)");
  const [, escondidos] = await pagina.avaliar(CONTAS);
  verifica("escondidos, não se desenha nenhum", escondidos === 0, escondidos);
  await pagina.avaliar(`void (no("S3").visivel = true, no("S4").visivel = true)`);
  await pagina.avaliar("quadros(5)");
  const [, voltaram] = await pagina.avaliar(CONTAS);
  verifica("e voltam", voltaram === 2, voltaram);
  await pagina.avaliar(`void no("S3").libertar()`);
  await pagina.avaliar(`void no("S4").clonar({ nome: "Copia", pos: [0, 0, 2] })`);
  await pagina.avaliar("quadros(5)");
  const [, depois] = await pagina.avaliar(CONTAS);
  verifica("libertar() tira-o e clonar() junta outro", depois === 2, depois);
  semErros(pagina, "muitos");
  await pagina.fechar();
}

async function provarSombra() {
  const pagina = await abrirCena("sombra", 900, 600);
  const foto = await fotografar(pagina, "sprites-sombra");
  await pagina.avaliar(`void no("Bola").definir("sombra", false)`);
  await pagina.avaliar("quadros(5)");
  const sem = await fotografar(pagina, "sprites-sem-sombra");
  let mudados = 0;
  for (let y = 0; y < foto.altura; y += 2)
    for (let x = 0; x < foto.largura; x += 2)
      if (foto.cor(x, y)[1] < sem.cor(x, y)[1] - 25) mudados++;
  verifica("faz sombra no chão, e sem «sombra» não", mudados > 100, mudados);
  verifica("sem erros da placa", (await pagina.avaliar("render.gl.getError()")) === 0);
  semErros(pagina, "sombra");
  await pagina.fechar();
}

await correrPartes({
  contas: provarContas,
  direita: provarDireita,
  volume: provarVolume,
  virar: provarVirar,
  folha: provarFolha,
  nitido: provarNitido,
  muitos: provarMuitos,
  sombra: provarSombra,
});
