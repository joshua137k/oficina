// Uma Camara num canto (mapa, retrovisor): fica no sítio, vê o que deve, e não estraga a imagem de baixo.
// node testes/testar-camara-no-canto.mjs [pasta para as fotos ou -] [só esta parte]
import { comparar } from "./imagens.mjs";
import {
  abrirCena,
  correrPartes,
  criarNo,
  escreverCenas,
  fotografar,
  pausa,
  projeto,
  semErros,
  verifica,
} from "./jogo-de-prova.mjs";
import { lugarNoCanto } from "../motores/GameEngine/motor/cena/dividido.js";
import { emPixeis } from "../motores/GameEngine/motor/r3d/vistas.js";
import { verificarProjeto } from "../programa/nucleo/verificar.mjs";

const LARGURA = 1000;
const ALTURA = 500;
const TUDO = { x: 0, y: 0, largura: LARGURA, altura: ALTURA };

// ---------- as cenas ----------

const criarCaixa = (nome, pos, tamanho, cor) =>
  criarNo("Malha", nome, { forma: "caixa", pos, tamanho, cor, colisao: "fixa" });
const mundo = (qualidade) => [
  criarNo("Ambiente", "Ar", { qualidade }),
  criarNo("Sol", "Sol", { rot: [-50, 35, 0], sombra: true, longe: 200 }),
  criarCaixa("Chao", [0, -0.5, 0], [60, 1, 60], "#7b8088"),
  // vista de cima: vermelho a norte, azul a sul
  criarCaixa("Norte", [0, 0.5, -6], [8, 1, 4], "#d02020"),
  criarCaixa("Sul", [0, 0.5, 6], [8, 1, 4], "#2040d0"),
  criarNo("Agua", "Lago", { pos: [9, 0.15, 0], tamanho: [8, 8], espelho: true, ondas: 0 }),
];
const boneco = (jogador, x) =>
  criarNo("Personagem", `Boneco${jogador}`, { pos: [x, 0, 0], jogador });
const principal = criarNo("Camara", "Principal", { pos: [-9, 5, 14], rot: [-18, -20, 0] });
const mapa = (props = {}, nome = "Mapa") =>
  criarNo("Camara", nome, {
    pos: [0, 40, 0],
    rot: [-90, 0, 0],
    ortografica: 20,
    canto: "em cima à direita",
    tamanhoNoCanto: 40,
    margem: 4,
    aCada: 1,
    ...props,
  });
const efeitos = [
  criarNo("Fogo", "Fogueira", { pos: [-3, 0, -3] }),
  criarNo("Fumo", "Fumaca", { pos: [3, 0, -3] }),
  criarNo("Liquido", "Poca", { pos: [-6, 1, 4], tamanho: [2, 2, 2] }),
  criarNo("Particulas", "Faiscas", { pos: [0, 1, 3], imagem: "brilho" }),
];
const cenas = {
  jogo: [...mundo("alta"), principal, mapa()],
  tudo: [
    ...mundo("alta"),
    ...efeitos,
    principal,
    mapa(),
    mapa({ canto: "em baixo à esquerda" }, "Outro"),
  ],
  dividida: [
    ...mundo("normal"),
    boneco(1, -5),
    boneco(2, 5),
    criarNo("Camara", "Camara1", { jogador: 1, seguir: "../Boneco1" }),
    criarNo("Camara", "Camara2", { jogador: 2, seguir: "../Boneco2" }),
    mapa({ jogador: 2 }),
  ],
};
// quem move a câmara é um guião, em render.camara: não há nó Camara principal
cenas.semPrincipal = [...mundo("normal"), mapa()];
// um telhado que o mapa não vê, e uma marca que só o mapa vê
const telhado = (props) =>
  criarNo("No3D", "Casa", { grupoVisual: "telhados", ...props }, [
    criarCaixa("Telhado", [0, 4, -6], [10, 0.5, 6], "#20c040"),
  ]);
const marca = criarNo("Malha", "Marca", {
  forma: "caixa",
  pos: [0, 6, 0],
  tamanho: [3, 0.2, 3],
  cor: "#f0f000",
  grupoVisual: "marcas",
});
const semMarcas = criarNo("Camara", "Principal", { ...principal.props, naoVe: "marcas" });
cenas.grupos = [
  ...mundo("alta"),
  telhado(),
  marca,
  criarNo("Particulas", "Faiscas", { pos: [0, 5, 6], imagem: "brilho", grupoVisual: "telhados" }),
  criarNo("Fumo", "Fumaca", { pos: [0, 5, 6], grupoVisual: "telhados" }),
  semMarcas,
  mapa({ naoVe: "telhados , nada disto" }),
];
// as mesmas imagens, com os nós tirados em vez de escondidos
cenas.semMarca = [...mundo("alta"), telhado(), semMarcas];
cenas.semTelhado = [...mundo("alta"), marca, mapa({ canto: "nenhum" })];
for (const qualidade of ["normal", "alta", "ultra"]) {
  cenas[`com-${qualidade}`] = [...mundo(qualidade), principal, mapa()];
  cenas[`sem-${qualidade}`] = [...mundo(qualidade), principal];
  cenas[`mapa-${qualidade}`] = [...mundo(qualidade), mapa({ canto: "nenhum" })];
}
escreverCenas(cenas);

// ---------- as provas ----------

function provarContas() {
  const no = { canto: "em baixo à direita", tamanhoNoCanto: 40, formato: 1.5, margem: 4 };
  const lugar = emPixeis(lugarNoCanto(no, TUDO, LARGURA, ALTURA), LARGURA, ALTURA);
  const certo = { x: 680, y: 280, largura: 300, altura: 200 };
  verifica("o lugar de um canto", JSON.stringify(lugar) === JSON.stringify(certo), lugar);
  const metade = { x: 502, y: 0, largura: 498, altura: 500 };
  const esquerda = { ...no, canto: "em cima à esquerda", formato: 6 };
  const dele = emPixeis(lugarNoCanto(esquerda, metade, LARGURA, ALTURA), LARGURA, ALTURA);
  verifica(
    "não sai da parte do jogador",
    dele.x === 522 && dele.y === 20 && dele.x + dele.largura <= 980,
    dele,
  );
  const fora = emPixeis({ x: 0.9, y: -1, largura: 3, altura: 9 }, 100, 50);
  verifica("nem do ecrã", fora.x + fora.largura <= 100 && fora.y + fora.altura <= 50, fora);
}

/** Um bocado de uma imagem, para comparar. */
const bocado = (imagem, { x, y, largura, altura }) => ({
  largura,
  altura,
  cor: (coluna, linha) => imagem.cor(x + coluna, y + linha),
});

/** @param {string} qualidade */
async function provarImagem(qualidade) {
  const fotos = {};
  for (const [nome, largura, altura] of [
    ["com", LARGURA, ALTURA],
    ["sem", LARGURA, ALTURA],
    ["mapa", 200, 200],
  ]) {
    const pagina = await abrirCena(`${nome}-${qualidade}`, largura, altura);
    fotos[nome] = await fotografar(pagina, `canto-${nome}-${qualidade}`);
    semErros(pagina, `${nome}-${qualidade}`);
    await pagina.fechar();
  }
  const lado = { x: 0, y: 0, largura: 770, altura: ALTURA };
  const baixo = comparar(bocado(fotos.sem, lado), bocado(fotos.com, lado), 0);
  verifica(`«${qualidade}»: por baixo fica igual a não haver mapa`, baixo.media < 1.5, baixo);
  const canto = { x: 780, y: 20, largura: 200, altura: 200 };
  const visto = comparar(fotos.mapa, bocado(fotos.com, canto), 0);
  verifica(`«${qualidade}»: o mapa é igual a um ecrã desse tamanho`, visto.media < 1.5, visto);
}

async function provarJogo() {
  const pagina = await abrirCena("jogo", LARGURA, ALTURA);
  const imagem = await fotografar(pagina, "canto-jogo");
  const [norte, sul, risca] = [imagem.cor(880, 60), imagem.cor(880, 180), imagem.cor(779, 120)];
  verifica("de cima, o norte em cima e o sul em baixo", norte[0] > norte[2] && sul[2] > sul[0], {
    norte,
    sul,
  });
  verifica("com uma risca preta à volta", Math.max(...risca) < 12, risca);
  const pontos = await pagina.avaliar(`({
    noMapa: render.vistaEm(880, 100), fora: render.vistaEm(300, 100),
    projetado: render.projetar([0, 1, -6], {}, 1),
    camara: __arvore.camara.nome, dividem: __arvore.dividido.camaras.length,
  })`);
  verifica("vistaEm() sabe que o canto está por cima", pontos.noMapa === 1 && !pontos.fora, pontos);
  verifica(
    "projetar() dá o ponto dentro do mapa",
    Math.abs(pontos.projetado.x - 880) < 2 && Math.abs(pontos.projetado.y - 60) < 6,
    pontos,
  );
  verifica("a câmara do jogo não muda", pontos.camara === "Principal" && !pontos.dividem, pontos);
  semErros(pagina, "jogo");
  await pagina.fechar();
}

async function provarSemPrincipal() {
  const pagina = await abrirCena("semPrincipal", LARGURA, ALTURA);
  const visto = await pagina.avaliar(`(async () => {
    Object.assign(render.camara, { pos: [-9, 5, 14], alvo: [0, 0, 0] });
    await quadros(4);
    return { vistas: render.vistas?.length, aMesma: render.vistas?.[0].camara === render.camara };
  })()`);
  verifica("sem Camara principal, o mapa vê-se na mesma", visto.vistas === 2, visto);
  verifica("e por baixo fica a câmara do guião", visto.aMesma, visto);
  const imagem = await fotografar(pagina, "canto-sem-principal");
  const norte = imagem.cor(880, 60);
  verifica("com o norte em cima", norte[0] > norte[2], norte);
  semErros(pagina, "semPrincipal");
  await pagina.fechar();
}

async function provarCusto() {
  const pagina = await abrirCena("jogo", LARGURA, ALTURA);
  const vezes = await pagina.avaliar(`(async () => {
    const contar = async (aCada) => {
      no("Mapa").definir("aCada", aCada);
      await quadros(4);
      const deOrigem = render._desenharVista;
      let mapas = 0, todas = 0;
      render._desenharVista = function (qual, ecra) {
        if (qual) mapas++; else todas++;
        return deOrigem.call(this, qual, ecra);
      };
      await quadros(24);
      delete render._desenharVista;
      return +(todas / mapas).toFixed(1);
    };
    return [await contar(1), await contar(4)];
  })()`);
  verifica("«Desenhar a cada»", vezes[0] === 1 && Math.abs(vezes[1] - 4) < 0.7, vezes);

  const memoria = await pagina.avaliar(`(async () => {
    const lerMemoria = () => render.memoriaGpu?.() ?? render._memoria.total();
    const mapa = no("Mapa");
    mapa.ativa = false;
    await quadros(4);
    const antes = lerMemoria();
    for (let i = 0; i < 5; i++) {
      mapa.ativa = true;
      await quadros(3);
      mapa.definir("tamanhoNoCanto", 30 + i);
      await quadros(3);
      mapa.ativa = false;
      await quadros(3);
    }
    return { antes, depois: lerMemoria(), vistas: render.vistas };
  })()`);
  verifica(
    "ligar, mudar de tamanho e desligar 5 vezes não deixa memória na placa",
    memoria.antes === memoria.depois && memoria.vistas === null,
    memoria,
  );
  semErros(pagina, "custo");
  await pagina.fechar();
}

async function provarGrupos() {
  const pagina = await abrirCena("grupos", LARGURA, ALTURA);
  const imagem = await fotografar(pagina, "canto-grupos");
  // o norte vermelho por baixo do telhado verde, e a marca amarela no meio
  const [norte, meio] = [imagem.cor(880, 60), imagem.cor(880, 120)];
  verifica("o mapa não vê o telhado, que está num pai", norte[0] > norte[1] * 1.5, norte);
  verifica("e vê a marca", meio[0] > 120 && meio[1] > 120 && meio[2] < 90, meio);
  const visto = await pagina.avaliar(`(async () => {
    const lotes = () => render._ordem.filter((lote) => lote.n && lote.grupoVisual)
      .map((lote) => lote.grupoVisual).sort().join();
    const antes = lotes();
    no("Casa").definir("grupoVisual", "");
    await quadros(3);
    const sem = lotes();
    no("Casa").definir("grupoVisual", "telhados");
    await quadros(3);
    // o que cada câmara desenhou de partículas e de fumo
    const vistas = {};
    const deOrigem = render._desenharVista;
    render._desenharVista = function (qual, ecra) {
      deOrigem.call(this, qual, ecra);
      vistas[qual] = [render.enxames._ver.length, render.volumes._ver.length].join();
    };
    await quadros(3);
    delete render._desenharVista;
    return { antes, sem, depois: lotes(), vistas };
  })()`);
  verifica("o filho herda o grupo do pai", visto.antes === "marcas,telhados", visto);
  verifica("e segue-o quando ele muda a meio do jogo", visto.sem === "marcas", visto);
  verifica("nos dois sentidos", visto.depois === visto.antes, visto);
  const { vistas } = visto;
  verifica("também o fumo e as partículas", vistas[0] === "1,1" && vistas[1] === "0,0", vistas);
  semErros(pagina, "grupos");
  await pagina.fechar();
  await provarGruposNaImagem();
}

/** Escondido tem de ser igual a não estar lá: no jogo sem marca, e no mapa sem telhado. */
async function provarGruposNaImagem() {
  const fotos = {};
  for (const [nome, largura, altura] of [
    ["semMarca", LARGURA, ALTURA],
    ["semTelhado", 200, 200],
  ]) {
    const pagina = await abrirCena(nome, largura, altura);
    fotos[nome] = await fotografar(pagina, `canto-${nome}`);
    await pagina.fechar();
  }
  const pagina = await abrirCena("grupos", LARGURA, ALTURA);
  await pagina.avaliar(`(async () => {
    no("Faiscas").visivel = false;
    no("Fumaca").visivel = false;
    await quadros(4);
  })()`);
  const todos = await fotografar(pagina, "canto-grupos-sem-fumo");
  await pagina.fechar();
  const lado = { x: 0, y: 0, largura: 770, altura: ALTURA };
  const jogo = comparar(bocado(fotos.semMarca, lado), bocado(todos, lado), 0);
  // a sombra fica, para um boneco escondido continuar a ter sombra: só se compara onde ela não cai
  verifica("no jogo, a marca não se vê", jogo.media < 2, jogo);
  const canto = { x: 780, y: 20, largura: 200, altura: 200 };
  const noMapa = comparar(fotos.semTelhado, bocado(todos, canto), 0);
  verifica("no mapa, o telhado não se vê: só a sombra dele", noMapa.media < 8, noMapa);
}

async function provarTudo() {
  const pagina = await abrirCena("tudo", LARGURA, ALTURA);
  for (const qualidade of ["baixa", "normal", "alta", "ultra"]) {
    await pagina.avaliar(`void (render.qualidade = "${qualidade}")`);
    await pausa(800);
    await fotografar(pagina, `canto-tudo-${qualidade}`);
  }
  const visto = await pagina.avaliar(`(async () => {
    const criadas = { n: 0 };
    const { gl } = render;
    const deOrigem = gl.createTexture;
    gl.createTexture = function () { criadas.n++; return deOrigem.call(this); };
    await quadros(20);
    delete gl.createTexture;
    return { erro: gl.getError(), criadas: criadas.n };
  })()`);
  verifica("fogo, fumo, água e gotas, sem erros da placa", visto.erro === 0, visto);
  verifica("e sem fazer imagens novas a cada fotograma", visto.criadas === 0, visto);
  semErros(pagina, "tudo");
  await pagina.fechar();
}

async function provarDividida() {
  const pagina = await abrirCena("dividida", 1002, ALTURA);
  await fotografar(pagina, "canto-dividida");
  const antes = await pagina.avaliar(
    `({ lugar: render.lugarDaVista(2), n: render.vistas.length })`,
  );
  const { x, largura } = antes.lugar;
  verifica("com o ecrã dividido, fica na parte do jogador", x > 502 && x + largura <= 1002, antes);
  const depois = await pagina.avaliar(`(async () => {
    no("Camara2").ativa = false;
    await quadros(3);
    return { vistas: render.vistas, cantos: __arvore.dividido.cantos.length };
  })()`);
  verifica("e sai com ele", depois.vistas === null && depois.cantos === 0, depois);
  semErros(pagina, "dividida");
  await pagina.fechar();
  const relatorio = await verificarProjeto(projeto);
  verifica("o verificador aceita as cenas", relatorio.ok, relatorio.erros);
  const mal = relatorio.avisos.filter(({ mensagem }) => mensagem.includes("grupo visual"));
  const so = mal.length === 1 && mal[0].mensagem.includes("«nada disto»");
  verifica("e avisa de um grupo visual que não existe", so, mal);
}

await correrPartes({
  contas: provarContas,
  jogo: provarJogo,
  semPrincipal: provarSemPrincipal,
  custo: provarCusto,
  grupos: provarGrupos,
  normal: () => provarImagem("normal"),
  alta: () => provarImagem("alta"),
  ultra: () => provarImagem("ultra"),
  tudo: provarTudo,
  dividida: provarDividida,
});
