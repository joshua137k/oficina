// SondaDeReflexo: o que brilha reflete a sala onde está, com a cor certa do lado certo.
//   node testes/testar-sondas-reflexo.mjs [pasta para as imagens, ou -] [parte]
import {
  abrirCena,
  correrPartes,
  criarNo,
  escreverCenas,
  fotografar,
  semErros,
  verifica,
} from "./jogo-de-prova.mjs";

const caixa = (nome, pos, tamanho, cor, props = {}) =>
  criarNo("Malha", nome, { forma: "caixa", pos, tamanho, cor, brilho: 0, ...props });
/** Uma sala de 6 por 4 por 6 m: vermelha à esquerda, verde à direita, sem parede do lado da câmara. */
const sala = (qualidade) => [
  criarNo("Ambiente", "Ar", { qualidade, luzCeu: "#ffffff", luzChao: "#ffffff", topo: "#2040ff" }),
  criarNo("Camara", "Camara", { pos: [0, 2, 7], rot: [0, 0, 0] }),
  caixa("Esquerda", [-3.1, 2, 0], [0.2, 4, 6], "#ff2020"),
  caixa("Direita", [3.1, 2, 0], [0.2, 4, 6], "#20ff20"),
  caixa("Fundo", [0, 2, -3.1], [6, 4, 0.2], "#ffffff"),
  caixa("Teto", [0, 4.1, 0], [6, 0.2, 6], "#ffffff"),
];
const bola = criarNo("Malha", "Bola", {
  forma: "esfera",
  pos: [0, 2, 0],
  tamanho: [2, 2, 2],
  cor: "#ffffff",
  metal: 1,
  brilho: 1,
});
const chao = (props) => caixa("Chao", [0, -0.1, 0], [6, 0.2, 6], "#202020", props);
const sonda = (props) =>
  criarNo("SondaDeReflexo", "Sonda", {
    pos: [0, 2, 0],
    tamanho: [6, 4, 6],
    ponto: [0, 0, 1.6],
    ...props,
  });
escreverCenas({
  alta: [...sala("alta"), chao(), bola, sonda()],
  normal: [...sala("normal"), chao(), bola, sonda()],
  chao: [
    ...sala("alta"),
    chao({ metal: 1, brilho: 1, cor: "#ffffff" }),
    sonda({ ponto: [0, 0, 0] }),
  ],
});

/** A cor média de um quadradinho. @param {{ cor: (x: number, y: number) => number[] }} imagem @param {number} x @param {number} y */
function corEm(imagem, x, y) {
  const soma = [0, 0, 0];
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++)
      imagem
        .cor(x + dx, y + dy)
        .slice(0, 3)
        .forEach((valor, canal) => (soma[canal] += valor / 25));
  return soma.map(Math.round);
}
/** Quanto um canal ganha aos outros. @param {number[]} cor @param {number} canal */
const ganha = (cor, canal) => cor[canal] - Math.max(...cor.filter((_, i) => i !== canal));
/** Onde um ponto do mundo está na imagem. @param {object} pagina @param {number[]} ponto */
const sitioDe = (pagina, ponto) =>
  pagina.avaliar(`(() => {
    const { x, y } = render.projetar(${JSON.stringify(ponto)}, {});
    const parte = render.canvas.clientWidth / render.canvas.width;
    return [Math.round(x * parte), Math.round(y * parte)];
  })()`);

async function provarBola(qualidade) {
  const pagina = await abrirCena(qualidade, 900, 600);
  await pagina.avaliar("quadros(90)");
  const imagem = await fotografar(pagina, `sonda-${qualidade}`);
  const [esquerda, direita] = [
    await sitioDe(pagina, [-0.8, 2, 0.6]),
    await sitioDe(pagina, [0.8, 2, 0.6]),
  ];
  const vermelho = corEm(imagem, ...esquerda);
  const verde = corEm(imagem, ...direita);
  verifica("a bola reflete a parede vermelha à esquerda", ganha(vermelho, 0) > 60, vermelho);
  verifica("e a verde à direita", ganha(verde, 1) > 60, verde);

  await pagina.avaliar(`void (no("Sonda").visivel = false)`);
  await pagina.avaliar("quadros(5)");
  const semSonda = corEm(await fotografar(pagina, `sonda-${qualidade}-sem`), ...esquerda);
  verifica("sem a sonda refletia o céu", ganha(semSonda, 0) < 20, semSonda);
  await pagina.avaliar(`void (no("Sonda").visivel = true)`);

  // baço: a cor da parede continua lá, mas espalhada
  await pagina.avaliar(`void no("Bola").definir("brilho", 0.3)`);
  await pagina.avaliar("quadros(30)");
  const baca = await fotografar(pagina, `sonda-${qualidade}-baca`);
  const misturado = corEm(baca, ...esquerda);
  verifica(
    "num metal baço o reflexo espalha-se",
    ganha(misturado, 0) > 10 && ganha(misturado, 0) < ganha(vermelho, 0),
    { misturado, vermelho },
  );
  verifica("sem erros da placa", (await pagina.avaliar("render.gl.getError()")) === 0);
  semErros(pagina, qualidade);
  return pagina;
}

async function provarAtualizar() {
  const pagina = await provarBola("alta");
  await pagina.avaliar(`void no("Bola").definir("brilho", 1)`);
  await pagina.avaliar("quadros(60)");
  const quieta = await pagina.avaliar(
    `quadros(2).then(() => render.estatisticas.trianguloReflexo)`,
  );
  verifica("parada, não volta a desenhar a cena", quieta === 0, quieta);
  await pagina.avaliar(`void no("Esquerda").definir("cor", "#2020ff")`);
  await pagina.avaliar(`void no("Sonda").refazer()`);
  await pagina.avaliar("quadros(20)");
  const esquerda = await sitioDe(pagina, [-0.8, 2, 0.6]);
  const azul = corEm(await fotografar(pagina, "sonda-refeita"), ...esquerda);
  verifica("refazer() mostra a parede com a cor nova", ganha(azul, 2) > 60, azul);

  await pagina.avaliar(`void no("Sonda").definir("viva", true)`);
  await pagina.avaliar("quadros(20)");
  await pagina.avaliar(`void no("Esquerda").definir("cor", "#ff2020")`);
  await pagina.avaliar("quadros(30)");
  const vermelho = corEm(await fotografar(pagina, "sonda-sempre"), ...esquerda);
  verifica("viva, muda sozinha", ganha(vermelho, 0) > 60, vermelho);

  const antes = await pagina.avaliar("render.estatisticas.texturas");
  await pagina.avaliar(`void no("Sonda").sair()`);
  await pagina.avaliar("quadros(5)");
  const depois = await pagina.avaliar("render.estatisticas.texturas");
  verifica("tirar a última sonda devolve as texturas", depois === antes - 2, [antes, depois]);
  await pagina.fechar();
}

/** O reflexo da parede do fundo no chão tem de começar mesmo onde ela toca no chão. */
async function provarChao() {
  const pagina = await abrirCena("chao", 900, 600);
  await pagina.avaliar("quadros(90)");
  const imagem = await fotografar(pagina, "sonda-chao");
  const perto = async (x, z) => corEm(imagem, ...(await sitioDe(pagina, [x, 0, z])));
  const [vermelho, verde] = [await perto(-2.7, 0), await perto(2.7, 0)];
  verifica("o chão polido mostra a parede vermelha ao pé dela", ganha(vermelho, 0) > 40, vermelho);
  verifica("e a verde ao pé da verde", ganha(verde, 1) > 40, verde);
  const meio = await perto(0, -1.5);
  verifica("no meio vê-se a do fundo, branca", Math.max(...meio) - Math.min(...meio) < 40, meio);
  await pagina.avaliar(`void no("Sonda").definir("paredes", false)`);
  await pagina.avaliar("quadros(30)");
  const longe = corEm(
    await fotografar(pagina, "sonda-chao-longe"),
    ...(await sitioDe(pagina, [-2.7, 0, 0])),
  );
  verifica(
    "sem «Bate nas paredes», o sítio do reflexo é outro",
    ganha(longe, 0) < ganha(vermelho, 0),
    longe,
  );
  semErros(pagina, "chão");
  await pagina.fechar();
}

await correrPartes({
  alta: provarAtualizar,
  normal: async () => (await provarBola("normal")).fechar(),
  chao: provarChao,
});
