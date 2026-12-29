// Decalque: a imagem cola-se à superfície certa, direita, sem escorrer pelas arestas, e vai com o que se mexe.
//   node testes/testar-decalques.mjs [pasta para as imagens, ou -] [parte]
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  abrirCena,
  correrPartes,
  criarNo,
  escreverCenas,
  fotografar,
  pasta,
  semErros,
  verifica,
} from "./jogo-de-prova.mjs";
import { png as escreverPng } from "../motores/GameEngine/ferramentas/sprites/png.mjs";
import { Pedacos, colarMalha } from "../motores/GameEngine/motor/r3d/colar.js";
import { caixa as malhaDeCaixa } from "../motores/GameEngine/motor/r3d/malhas.js";

const LADO = 32;
/** Os quatro cantos com cores diferentes: vermelho em cima à esquerda, verde em cima à direita, azul e amarelo em baixo. */
const CANTOS = [
  [255, 0, 0, 255],
  [0, 255, 0, 255],
  [0, 0, 255, 255],
  [255, 255, 0, 255],
];
const pontos = Buffer.alloc(LADO * LADO * 4);
for (let i = 0; i < LADO * LADO; i++) {
  const direita = i % LADO >= LADO / 2 ? 1 : 0;
  const baixo = i >= (LADO * LADO) / 2 ? 2 : 0;
  pontos.set(CANTOS[direita + baixo], i * 4);
}
writeFileSync(join(pasta, "recursos/cantos.png"), escreverPng(LADO, LADO, pontos));

const decalque = (nome, props) =>
  criarNo("Decalque", nome, { textura: "recursos/cantos.png", brilho: 0, ...props });
const caixa = (nome, pos, tamanho, props, filhos) =>
  criarNo(
    "Malha",
    nome,
    { forma: "caixa", pos, tamanho, cor: "#808080", brilho: 0, ...props },
    filhos,
  );
const cenario = [
  criarNo("Ambiente", "Ar", { qualidade: "normal", luzCeu: "#ffffff", luzChao: "#ffffff" }),
  criarNo("Camara", "Camara", { pos: [0, 5, 9], rot: [-25, 0, 0] }),
  caixa("Chao", [0, -0.5, 0], [20, 1, 20]),
];
escreverCenas({
  colados: [
    ...cenario,
    caixa("Parede", [0, 2, -3.5], [8, 4, 1]),
    decalque("NoChao", { pos: [-2, 0, 1], tamanho: [2, 0.5, 2] }),
    decalque("NaParede", { pos: [0, 2, -3], rot: [90, 0, 0], tamanho: [2, 0.5, 2] }),
    caixa("Porta", [3, 1, 0], [2, 2, 0.5], {}, [
      decalque("NaPorta", {
        pos: [0, 0, 0.25],
        rot: [90, 0, 0],
        tamanho: [1, 0.2, 1],
        soNoPai: true,
      }),
    ]),
  ],
});

const IGUAL = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
/** A área dos triângulos. @param {Pedacos} pedacos */
function area({ posicao, indices }) {
  let soma = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [uma, duas, tres] = indices
      .slice(i, i + 3)
      .map((qual) => posicao.slice(qual * 3, qual * 3 + 3));
    const a = duas.map((valor, eixo) => valor - uma[eixo]);
    const b = tres.map((valor, eixo) => valor - uma[eixo]);
    soma +=
      Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]) /
      2;
  }
  return soma;
}
const cola = (geo, matriz, meio, graus) => {
  const pedacos = new Pedacos();
  colarMalha(pedacos, geo, matriz, meio, Math.cos((graus * Math.PI) / 180));
  return pedacos;
};
const quase = (visto, certo) => Math.abs(visto - certo) < 1e-4;

function provarContas() {
  const cubo = malhaDeCaixa(2, 2, 2);
  const topo = [...IGUAL];
  topo[13] = -1; // o cimo do cubo fica em y = 0
  const inteiro = cola(cubo, topo, [0.5, 0.25, 0.5], 70);
  verifica("só fica o que está dentro da caixa", quase(area(inteiro), 1), area(inteiro));
  verifica(
    "a imagem vai de ponta a ponta",
    Math.min(...inteiro.uv) === 0 && Math.max(...inteiro.uv) === 1,
  );
  const cimo = inteiro.normal.every((valor, i) => quase(valor, i % 3 === 1 ? 1 : 0));
  verifica("com a normal da superfície", cimo, inteiro.normal.slice(0, 6));

  const borda = [...topo];
  borda[12] = -1; // a aresta do cubo passa pelo meio da imagem
  const meia = cola(cubo, borda, [0.5, 0.5, 0.5], 70);
  verifica("na aresta, a imagem acaba", quase(area(meia), 0.5), area(meia));
  const dobrada = cola(cubo, borda, [0.5, 0.5, 0.5], 100);
  verifica("com mais inclinação, dobra-se para o lado", quase(area(dobrada), 1), area(dobrada));

  const espelhada = [...topo];
  espelhada[0] = -1;
  const doOutroLado = cola(cubo, espelhada, [0.5, 0.25, 0.5], 70);
  verifica("numa malha ao espelho também", quase(area(doOutroLado), 1), area(doOutroLado));
  const esticada = [...IGUAL];
  esticada[0] = 3;
  esticada[13] = -1;
  const comEscala = cola(cubo, esticada, [2, 0.25, 0.5], 70);
  verifica("e numa malha esticada", quase(area(comEscala), 4), area(comEscala));
  const longe = [...IGUAL];
  longe[13] = -9;
  verifica("longe da caixa não fica nada", cola(cubo, longe, [1, 1, 1], 70).indices.length === 0);
}

/** A cor mais forte num ponto do mundo. @param {object} pagina @param {object} imagem @param {number[]} ponto */
async function nomeDaCor(pagina, imagem, ponto) {
  const [x, y] = await pagina.avaliar(
    `(({ x, y }) => [Math.round(x), Math.round(y)])(render.projetar(${JSON.stringify(ponto)}, {}))`,
  );
  const [r, g, b] = imagem.cor(x, y);
  if (Math.max(r, g, b) - Math.min(r, g, b) < 30) return "cinzento";
  if (r > 120 && g > 120) return "amarelo";
  return ["vermelho", "verde", "azul"][[r, g, b].indexOf(Math.max(r, g, b))];
}

async function provarImagem() {
  const pagina = await abrirCena("colados", 900, 600);
  let imagem = await fotografar(pagina, "decalques");
  const cores = async (pontosDoMundo) => {
    const nomes = [];
    for (const ponto of pontosDoMundo) nomes.push(await nomeDaCor(pagina, imagem, ponto));
    return nomes.join();
  };
  const cantos = "vermelho,verde,azul,amarelo";
  const noChao = await cores([
    [-2.5, 0, 0.5],
    [-1.5, 0, 0.5],
    [-2.5, 0, 1.5],
    [-1.5, 0, 1.5],
  ]);
  verifica("no chão, a imagem fica direita", noChao === cantos, noChao);
  const naParede = await cores([
    [-0.5, 2.5, -3],
    [0.5, 2.5, -3],
    [-0.5, 1.5, -3],
    [0.5, 1.5, -3],
  ]);
  verifica("na parede também", naParede === cantos, naParede);
  const borda = await cores([
    [-2.97, 0, 0.6],
    [-1.03, 0, 1.4],
  ]);
  verifica("a borda não traz a cor do lado oposto", borda === "vermelho,amarelo", borda);
  const fora = await cores([[-3.3, 0, 1]]);
  verifica("à volta fica a cor da superfície", fora === "cinzento", fora);

  const triangulos = await pagina.avaliar(`no("Porta/NaPorta").triangulos`);
  await pagina.avaliar(`void (no("Porta").pos = [3, 2.5, 0])`);
  await pagina.avaliar("quadros(4)");
  imagem = await fotografar(pagina, "decalques-porta");
  const naPorta = await cores([
    [2.75, 2.75, 0.25],
    [3.25, 2.25, 0.25],
  ]);
  verifica("vai com a porta", naPorta === "vermelho,amarelo" && triangulos > 0, {
    naPorta,
    triangulos,
  });

  // um buraco de bala: onde o raio bateu, virado para fora, e some-se sozinho
  await pagina.avaliar(`void (async () => {
    const { Decalque } = await import("./motor/cena/index.js");
    const tiro = new Decalque("Tiro", { textura: "recursos/cantos.png", tamanho: [1, 0.3, 1], brilho: 0, dura: 1.2 });
    __arvore.cena.juntar(tiro.encostar([-2.5, 1.5, -3], [0, 0, 1]));
  })()`);
  await pagina.avaliar("quadros(20)");
  imagem = await fotografar(pagina, "decalques-tiro");
  const tiro = await cores([
    [-2.75, 1.75, -3],
    [-2.25, 1.25, -3],
  ]);
  verifica("encostar() põe-no virado para fora da parede", tiro === "vermelho,amarelo", tiro);
  await pagina.avaliar("new Promise((pronto) => setTimeout(pronto, 1500))");
  verifica("e desaparece no fim do tempo", await pagina.avaliar(`!no("Tiro")`));

  const malhas = await pagina.avaliar("render.estatisticas.malhas");
  await pagina.avaliar(`void no("NoChao").libertar()`);
  await pagina.avaliar("quadros(5)");
  const depois = await pagina.avaliar("render.estatisticas.malhas");
  verifica("tirar um devolve a malha", depois === malhas - 1, [malhas, depois]);
  verifica("sem erros da placa", (await pagina.avaliar("render.gl.getError()")) === 0);
  semErros(pagina, "decalques");
  await pagina.fechar();
}

await correrPartes({ contas: provarContas, imagem: provarImagem });
