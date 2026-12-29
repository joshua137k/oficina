// O ecrã dividido, visto: a parte de cada jogador é igual ao mesmo jogo num ecrã inteiro desse tamanho.
// node testes/testar-dividido-imagem.mjs [pasta para as fotos ou -] [só esta parte]
import { comparar } from "./imagens.mjs";
import {
  abrirCena,
  correrPartes,
  criarNo,
  escreverCenas,
  fotografar,
  pausa,
  semErros,
  verifica,
} from "./jogo-de-prova.mjs";

// ---------- as cenas ----------

const criarCaixa = (nome, pos, tamanho, cor) =>
  criarNo("Malha", nome, { forma: "caixa", pos, tamanho, cor, colisao: "fixa" });
const criarBoneco = (jogador, pos, cor) =>
  criarNo("Personagem", `Boneco${jogador}`, { pos, jogador }, [
    criarNo("Malha", "Corpo", {
      forma: "capsula",
      tamanho: [0.6, 1.8, 0.6],
      pos: [0, 0.9, 0],
      cor,
    }),
  ]);
const luz = (props = {}) => [
  criarNo("Ambiente", "Ar", { qualidade: "alta", ...props }),
  criarNo("Sol", "Sol", { rot: [-50, 35, 0], sombra: true, longe: 200 }),
];
const chao = criarCaixa("Chao", [0, -0.5, 0], [60, 1, 60], "#7b8088");
const caixas = Array.from({ length: 14 }, (_, i) => {
  const pos = [((i * 7) % 24) - 12, 0.75, ((i * 5) % 16) - 8];
  return criarCaixa(`Caixa${i}`, pos, [1.5, 1.5, 1.5], ["#c0503a", "#3f7fd0", "#d9a13a"][i % 3]);
});
// as mesmas duas câmaras paradas, para comparar com o ecrã inteiro
const paradas = [
  { pos: [-9, 5, 14], rot: [-18, -20, 0] },
  { pos: [12, 4, 9], rot: [-14, 60, 0] },
];
const quieta = (qualidade) => [
  ...luz({ qualidade }),
  chao,
  ...caixas,
  criarNo("LuzPonto", "Lampada", { pos: [-4, 3, 2], cor: "#ffcc88", intensidade: 6, alcance: 9 }),
  criarNo("Agua", "Lago", { pos: [6, 0.15, -2], tamanho: [10, 10], espelho: true, ondas: 0 }),
];
const seguir = (jogador, volta) =>
  criarNo("Camara", `Camara${jogador}`, {
    jogador,
    seguir: `../Boneco${jogador}`,
    rot: [0, volta, 0],
    distancia: 8,
  });
const bonecos = [criarBoneco(1, [-6, 0, 0], "#d2553a"), criarBoneco(2, [6, 0, 0], "#3f7fd0")];
const cenas = {
  longe: [
    ...luz(),
    criarCaixa("ChaoA", [0, -0.5, 0], [40, 1, 40], "#7b8088"),
    criarCaixa("ChaoB", [2000, -0.5, 0], [40, 1, 40], "#7b8088"),
    criarNo("Camara", "Camara1", { jogador: 1, pos: [0, 3, 10] }),
    criarNo("Camara", "Camara2", { jogador: 2, pos: [2000, 3, 10] }),
  ],
  tudo: [
    ...quieta("alta"),
    ...bonecos,
    seguir(1, 0),
    seguir(2, 90),
    criarNo("Fogo", "Fogueira", { pos: [-3, 0, -3] }),
    criarNo("Liquido", "Poca", { pos: [-6, 1, 4], tamanho: [3, 2, 3] }),
    criarNo("Fumo", "Fumaca", { pos: [3, 0, -3] }),
    criarNo("Particulas", "Faiscas", { pos: [0, 1, 3], imagem: "brilho" }),
    criarNo("Particulas", "Chuva", {
      pos: [0, 6, 0],
      imagem: "gota",
      naPlaca: true,
      quantas: 20000,
      emissor: "caixa",
      caixa: [20, 1, 20],
      bate: "morre",
    }),
    criarNo("Dispersao", "Mata", { oque: "pinheiro", quantas: 300, area: 50 }),
  ],
};
for (const qualidade of ["normal", "alta", "ultra"]) {
  cenas[`par-${qualidade}`] = [
    ...quieta(qualidade),
    ...paradas.map((props, i) => criarNo("Camara", `Camara${i}`, { ...props, jogador: i + 1 })),
  ];
  paradas.forEach((props, i) => {
    cenas[`so${i}-${qualidade}`] = [...quieta(qualidade), criarNo("Camara", "Camara", props)];
  });
}

escreverCenas(cenas);

// ---------- as provas ----------

/** @param {string} qualidade */
async function provarImagem(qualidade) {
  const pagina = await abrirCena(`par-${qualidade}`);
  const dividida = await fotografar(pagina, `par-${qualidade}`);
  semErros(pagina, `par-${qualidade}`);
  await pagina.fechar();
  for (const qual of [0, 1]) {
    const inteira = await abrirCena(`so${qual}-${qualidade}`, 500, 500);
    const imagem = await fotografar(inteira, `so${qual}-${qualidade}`);
    const visto = comparar(imagem, dividida, qual * 502);
    const nome = `«${qualidade}»: a parte do jogador ${qual + 1} é igual ao ecrã inteiro`;
    console.log(`  média ${visto.media} em 255, ${visto.diferentes * 100}% de pontos diferentes`);
    verifica(nome, visto.media < 1.5 && visto.diferentes < 0.01, visto);
    await inteira.fechar();
  }
}

async function provarLonge() {
  const pagina = await abrirCena("longe");
  const imagem = await fotografar(pagina, "longe");
  const [um, dois] = [imagem.cor(250, 60), imagem.cor(752, 60)];
  const longe = Math.max(...um.map((valor, i) => Math.abs(valor - dois[i])));
  verifica("a 2 km um do outro, os dois têm céu", longe < 4 && um[2] > 60, [um, dois]);
  semErros(pagina, "longe");
  await pagina.fechar();
}

async function provarTudo() {
  const pagina = await abrirCena("tudo");
  for (const qualidade of ["baixa", "normal", "alta", "ultra"]) {
    await pagina.avaliar(`void (render.qualidade = "${qualidade}")`);
    await pausa(1200);
    await fotografar(pagina, `tudo-${qualidade}`);
  }
  await pagina.avaliar(
    "void (render.efeito = 'vec4 efeito(vec2 uv) { return texture(uCena, uv).bgra; }')",
  );
  await pausa(500);
  await fotografar(pagina, "tudo-efeito");
  const erroGl = await pagina.avaliar("render.gl.getError()");
  verifica(
    "fogo, fumo, chuva, água e floresta nas quatro qualidades, sem erros da placa",
    erroGl === 0,
    erroGl,
  );
  semErros(pagina, "tudo");
  await pagina.fechar();
}

await correrPartes({
  normal: () => provarImagem("normal"),
  alta: () => provarImagem("alta"),
  ultra: () => provarImagem("ultra"),
  longe: provarLonge,
  tudo: provarTudo,
});
