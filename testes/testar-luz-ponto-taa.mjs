// Testa em WebGL2 real (Chrome):
// 1) Sombra omnidirecional 360° de LuzPonto (atlas 3×2 em uMapaPonto)
// 2) Nitidez (render.cinema.nitidez): não muda superfícies lisas
// 3) Névoa volumétrica iluminada por luzes de ponto/foco (fsRaios)
//   node Oficina/testes/testar-luz-ponto-taa.mjs -
import {
  abrirCena,
  correrPartes,
  criarNo,
  escreverCenas,
  fotografar,
  semErros,
  verifica,
} from "./jogo-de-prova.mjs";
import { assentar } from "./pessoas/comum.mjs";

const pxMundo = async (pagina, img, ponto) => {
  const [x, y] = await pagina.avaliar(
    `(({ x, y }) => [Math.round(x), Math.round(y)])(render.projetar(${JSON.stringify(ponto)}, {}))`,
  );
  return img.cor(x, y);
};

escreverCenas({
  pontoSombra: [
    criarNo("Ambiente", "Ar", {
      qualidade: "alta",
      ceu: "cor",
      horizonte: "#000000",
      luzCeu: "#000000",
      luzChao: "#000000",
      halo: 0,
      vinheta: 0,
      oclusao: 0,
    }),
    criarNo("Sol", "Sol", { intensidade: 0, sombra: false }),
    criarNo("Camara", "Camara", { pos: [0, 5.5, 8.5], rot: [-34, 0, 0] }),
    criarNo("Malha", "Chao", { pos: [0, -0.1, 0], tamanho: [14, 0.2, 10], cor: "#eeeeee", sombra: false }),
    criarNo("LuzPonto", "Lampada", {
      pos: [0, 2.2, 0],
      cor: "#ffffff",
      intensidade: 5,
      alcance: 10,
      sombra: true,
    }),
    // Dois bloqueadores em direções opostas (+X e -X) para provar 360° reais
    criarNo("Malha", "BlocoEsq", { pos: [-1.4, 1.1, 0], tamanho: [0.6, 0.6, 0.6], cor: "#222222", sombra: true }),
    criarNo("Malha", "BlocoDir", { pos: [1.4, 1.1, 0], tamanho: [0.6, 0.6, 0.6], cor: "#222222", sombra: true }),
  ],
  taaVol: [
    criarNo("Ambiente", "Ar", {
      qualidade: "alta",
      ceu: "cor",
      horizonte: "#020202",
      luzCeu: "#020202",
      luzChao: "#020202",
      halo: 0,
      vinheta: 0,
      oclusao: 0,
      rasteira: 0.25,
      rasteiraBase: 0,
      rasteiraAltura: 6,
      raios: 3.0,
    }),
    criarNo("Sol", "Sol", { intensidade: 0, sombra: false }),
    criarNo("Camara", "Camara", { pos: [0, 1.5, 7], rot: [-6, 0, 0] }),
    criarNo("Malha", "Fundo", { pos: [0, 2, -6], tamanho: [16, 8, 0.2], cor: "#111111" }),
    criarNo("LuzPonto", "Azul", {
      pos: [0, 1.8, 0],
      cor: "#3388ff",
      intensidade: 6,
      alcance: 7,
    }),
  ],
});

async function provarPontoSombra() {
  const pagina = await abrirCena("pontoSombra");
  await assentar(pagina);
  const info = await pagina.avaliar("({ ativa: !!render._pontoComSombra, l: render._mapaPonto.larg, a: render._mapaPonto.alt })");
  verifica("LuzPonto com sombra ativa atlas 3×2 (1536×1024)", info.ativa && info.l === 1536 && info.a === 1024, info);

  const img = await fotografar(pagina, "ponto-sombra");
  // Sombras projetadas em x ≈ ±2.8, z = 0; zonas iluminadas em x ≈ ±2.8, z = 1.6
  const sEsq = await pxMundo(pagina, img, [-2.8, 0, 0]);
  const lEsq = await pxMundo(pagina, img, [-2.8, 0, 1.6]);
  const sDir = await pxMundo(pagina, img, [2.8, 0, 0]);
  const lDir = await pxMundo(pagina, img, [2.8, 0, 1.6]);
  verifica("sombra omnidirecional à esquerda (-X)", lEsq[0] > sEsq[0] + 40, { sEsq, lEsq });
  verifica("sombra omnidirecional à direita (+X)", lDir[0] > sDir[0] + 40, { sDir, lDir });
  semErros(pagina, "pontoSombra");
  await pagina.fechar();
}

async function provarNitidezVol() {
  const pagina = await abrirCena("taaVol");
  await assentar(pagina);
  const imgSem = await fotografar(pagina, "vol-off");
  await pagina.avaliar(`(async () => {
    render.cinema.nitidez = 1;
    await quadros(4);
  })()`);
  const imgCom = await fotografar(pagina, "vol-nitidez");
  const pxMeio = imgCom.cor(501, 220);
  // um ponto no meio do céu liso e outro no chão: a nitidez não lhes pode mudar a cor
  const desvio = Math.max(...[[60, 40], [900, 470]].flatMap(([x, y]) => imgCom.cor(x, y).slice(0, 3).map((v, i) => Math.abs(v - imgSem.cor(x, y)[i]))));
  verifica("a nitidez não muda a cor das superfícies lisas", desvio <= 3, { desvio });
  verifica("os raios das luzes correm", await pagina.avaliar("!!render._pos?.raios"));
  verifica("névoa volumétrica espalha luz azul no ar à volta da lâmpada", pxMeio[2] > pxMeio[0] + 15, { pxMeio, sem: imgSem.cor(501, 220) });
  semErros(pagina, "taaVol");
  await pagina.fechar();
}

await correrPartes({
  pontoSombra: provarPontoSombra,
  nitidezVol: provarNitidezVol,
});
