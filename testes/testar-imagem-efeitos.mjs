// Os efeitos de imagem, vistos: correção de cor, desfoque de foco, rasto com imagem e a troca de nível ao longe.
// node testes/testar-imagem-efeitos.mjs [pasta para as fotos ou -] [só esta parte]
//   As partes: tipos, cor, foco, dividido, rasto, longe, esqueleto, semJanela, arrumacao.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { comparar } from "./imagens.mjs";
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
import { bonecoDeProva } from "./imagem-efeitos/boneco.mjs";
import { claridade, contrasteEm, media, mudaEm } from "./imagem-efeitos/medir.mjs";
import { abrirJogo } from "../motores/GameEngine/motor/sem-janela/index.js";
import { DO_MOTOR } from "../programa/nucleo/cenas.mjs";

const LARGURA = 800;
const ALTURA = 450;

// ---------- as cenas ----------

const criarCaixa = (nome, pos, tamanho, cor, mais = {}) =>
  criarNo("Malha", nome, { forma: "caixa", pos, tamanho, cor, ...mais });
const luz = (props = {}) => [
  criarNo("Ambiente", "Ar", { qualidade: "normal", ...props }),
  criarNo("Sol", "Sol", { rot: [-50, 35, 0], sombra: true, longe: 200 }),
];
const chao = criarCaixa("Chao", [0, -0.5, 0], [200, 1, 200], "#7b8088");
/** Riscas brancas e pretas de pé: com desfoque, o contraste entre elas desce. */
const riscas = (nome, x, z, passo) =>
  Array.from({ length: 12 }, (_, i) =>
    criarCaixa(
      `${nome}${i}`,
      [x + (i - 5.5) * passo, passo * 6, z],
      [passo, passo * 12, passo],
      i % 2 ? "#ffffff" : "#101010",
    ),
  );
const PERTO = 4;
const LONGE = 30;
const comRiscas = (qualidade, props = {}) => [
  ...luz({ qualidade }),
  chao,
  ...riscas("Perto", -0.9, -PERTO, 0.1),
  ...riscas("Longe", 6, -LONGE, 0.6),
  criarNo("Camara", "Camara", { pos: [0, 0.7, 0], fov: 45, ...props }),
];
const deCores = (qualidade) => [
  ...luz({ qualidade }),
  chao,
  criarCaixa("Vermelha", [-2.4, 1, -6], [1.8, 2, 1], "#c0503a"),
  criarCaixa("Verde", [0, 1, -6], [1.8, 2, 1], "#4f9a4a"),
  criarCaixa("Azul", [2.4, 1, -6], [1.8, 2, 1], "#3f7fd0"),
  criarNo("Camara", "Camara", { pos: [0, 1.6, 0], rot: [-5, 0, 0], fov: 45 }),
];
const comRasto = (props) => [
  ...luz(),
  criarCaixa("Fundo", [0, 0, -3], [40, 40, 0.2], "#101216"),
  criarNo("Rasto", "Rasto", { ligado: false, dura: 10, brilho: 1, ...props }),
  criarNo("Camara", "Camara", { pos: [0, 0.5, 6], fov: 45 }),
];
const FRONTEIRA = 14;
const mata = (props) => [
  ...luz(),
  chao,
  criarNo("Dispersao", "Mata", { oque: "pinheiro", quantas: 120, area: 90, clareira: 6, ...props }),
  criarNo("Camara", "Camara", { pos: [0, 1.7, 0], fov: 50 }),
];
const comBoneco = (props) => [
  ...luz(),
  chao,
  criarNo("Modelo", "Boneco", { ficheiro: "recursos/perto.glb", animacao: "dobrar", ...props }),
  criarNo("Camara", "Camara", { pos: [0, 1, 5], fov: 45 }),
];
const LONGE_DO_BONECO = { ficheiroLonge: "recursos/longe.glb", longeDesde: 8, trocaSuave: 0.5 };

escreverCenas({
  "cor-normal": deCores("normal"),
  "cor-alta": deCores("alta"),
  "foco-normal": comRiscas("normal"),
  "foco-alta": comRiscas("alta"),
  dividido: [
    ...comRiscas("normal", { jogador: 1 }),
    criarNo("Camara", "Camara2", { pos: [0, 0.7, 0], fov: 45, jogador: 2 }),
  ],
  "rasto-liso": comRasto({}),
  "rasto-repetido": comRasto({ imagem: "chama", repeteACada: 1 }),
  "rasto-esticado": comRasto({ imagem: "chama", modo: "esticada" }),
  "mata-malha": mata({}),
  "mata-seca": mata({ verAte: FRONTEIRA }),
  "mata-suave": mata({ verAte: FRONTEIRA, trocaSuave: 3 }),
  "mata-imagem": mata({ imagemDesde: FRONTEIRA, trocaSuave: 3 }),
  boneco: comBoneco(LONGE_DO_BONECO),
  "boneco-sem-osso": comBoneco({ ...LONGE_DO_BONECO, ficheiroLonge: "recursos/estranho.glb" }),
});
writeFileSync(join(pasta, "recursos/perto.glb"), bonecoDeProva({ lados: 24 }));
writeFileSync(join(pasta, "recursos/longe.glb"), bonecoDeProva({ lados: 6 }));
writeFileSync(join(pasta, "recursos/estranho.glb"), bonecoDeProva({ lados: 6, ossos: ["um", "z"] }));

// ---------- ajudas ----------

/**
 * @param {object} pagina
 * @param {string} codigo Corre na página, e a seguir espera-se uns fotogramas.
 */
const mudar = (pagina, codigo) =>
  pagina.avaliar(`(async () => { ${codigo}; await quadros(4); return 0; })()`);

/**
 * Onde um ponto do mundo está no ecrã, com a câmara das riscas (na origem, a olhar para -Z).
 * @param {number} x
 * @param {number} y
 * @param {number} z Metros para a frente.
 */
function noEcra(x, y, z) {
  const metade = Math.tan((45 / 2) * (Math.PI / 180)) * z;
  return {
    x: Math.round(LARGURA / 2 + ((x / metade) * ALTURA) / 2),
    y: Math.round(ALTURA / 2 - (((y - 0.7) / metade) * ALTURA) / 2),
  };
}
const zonaDasRiscas = (x, y, z, passo) => {
  const inicio = noEcra(x - passo * 4, y, z);
  const fim = noEcra(x + passo * 4, y, z);
  return { x: inicio.x, y: inicio.y, largura: fim.x - inicio.x };
};
const RISCAS_PERTO = zonaDasRiscas(-0.9, 0.9, PERTO, 0.1);
const RISCAS_LONGE = zonaDasRiscas(6, 4.5, LONGE, 0.6);

// ---------- as partes ----------

function tipos() {
  const tem = (tipo, props) => {
    const esquema = JSON.stringify(DO_MOTOR.tipos.get(tipo)?.props ?? {});
    return props.every((prop) => esquema.includes(`"${prop}"`));
  };
  verifica("Camara: o foco", tem("Camara", ["desfoque", "focarNo", "distanciaDeFoco", "zonaNitida"]));
  verifica("Ambiente: a cor", tem("Ambiente", ["saturacao", "contraste", "temperatura"]));
  verifica("Rasto", tem("Rasto", ["imagem", "textura", "modo", "repeteACada", "base", "ponta"]));
  verifica("Dispersao: ao longe", tem("Dispersao", ["verAte", "imagemDesde", "trocaSuave"]));
  verifica("Modelo: ao longe", tem("Modelo", ["ficheiroLonge", "longeDesde", "trocaSuave"]));
}

/** @param {string} qualidade */
async function corEm(qualidade) {
  const pagina = await abrirCena(`cor-${qualidade}`, LARGURA, ALTURA);
  const comeco = await fotografar(pagina, `cor-${qualidade}-antes`);
  const colorido = ([vermelho, verde, azul]) =>
    Math.max(vermelho, verde, azul) - Math.min(vermelho, verde, azul);
  const quente = ([vermelho, , azul]) => vermelho - azul;
  const com = async (props, nome) => {
    const texto = JSON.stringify({ saturacao: 1, contraste: 1, temperatura: 0, ...props });
    const cada = `for (const [nome, valor] of Object.entries(${texto})) no("Ar").definir(nome, valor)`;
    await mudar(pagina, cada);
    return fotografar(pagina, `cor-${qualidade}-${nome}`);
  };
  const cinzenta = await com({ saturacao: 0 }, "cinzenta");
  let pior = 0;
  for (let x = 0; x < LARGURA; x += 7) pior = Math.max(pior, colorido(cinzenta.cor(x, 220)));
  verifica(`${qualidade}: saturação 0 é cinzento em toda a linha`, pior <= 2, pior);
  const claro = [comeco, cinzenta].map((imagem) => media(imagem, claridade));
  verifica(`${qualidade}: e não muda a claridade`, Math.abs(claro[0] - claro[1]) < 8, claro);
  const viva = await com({ saturacao: 1.5 }, "viva");
  const cores = [comeco, viva].map((imagem) => media(imagem, colorido));
  verifica(`${qualidade}: saturação 1,5 é mais viva`, cores[1] > cores[0] * 1.2, cores);
  const fria = await com({ temperatura: -0.5 }, "fria");
  const morna = await com({ temperatura: 0.5 }, "quente");
  const calor = [fria, comeco, morna].map((imagem) => media(imagem, quente));
  verifica(
    `${qualidade}: a temperatura vai do azul ao laranja`,
    calor[0] < calor[1] - 10 && calor[2] > calor[1] + 10,
    calor,
  );
  const forte = await com({ contraste: 1.4 }, "contraste");
  const meio = media(comeco, claridade);
  const espalho = (imagem) => media(imagem, (cor) => Math.abs(claridade(cor) - meio));
  const espalhos = [comeco, forte].map(espalho);
  verifica(`${qualidade}: o contraste afasta claros e escuros`, espalhos[1] > espalhos[0], espalhos);
  const volta = comparar(comeco, await com({}, "depois"), 0);
  verifica(`${qualidade}: desligada, a imagem é a mesma, ponto por ponto`, !volta.media, volta);
  semErros(pagina, `cor-${qualidade}`);
  await pagina.fechar();
}

/** @param {string} qualidade */
async function focoEm(qualidade) {
  const pagina = await abrirCena(`foco-${qualidade}`, LARGURA, ALTURA);
  const comeco = await fotografar(pagina, `foco-${qualidade}-antes`);
  const nitido = [RISCAS_PERTO, RISCAS_LONGE].map((onde) => contrasteEm(comeco, onde));
  verifica(`${qualidade}: sem desfoque, as riscas veem-se`, Math.min(...nitido) > 60, nitido);
  verifica(
    `${qualidade}: e a lente não existe`,
    await pagina.avaliar("render._lente === null || !render._lente.telas"),
  );
  const com = async (props, nome) => {
    await mudar(pagina, `Object.assign(no("Camara"), { rapidezDoFoco: 0 }, ${JSON.stringify(props)})`);
    const imagem = await fotografar(pagina, `foco-${qualidade}-${nome}`);
    return [RISCAS_PERTO, RISCAS_LONGE].map((onde, i) => contrasteEm(imagem, onde) / nitido[i]);
  };
  const noPerto = await com({ desfoque: 1, distanciaDeFoco: PERTO, zonaNitida: 1 }, "perto");
  verifica(`${qualidade}: foco ao perto`, noPerto[0] > 0.93 && noPerto[1] < 0.6, noPerto);
  const noLonge = await com({ distanciaDeFoco: LONGE, zonaNitida: 4 }, "longe");
  verifica(`${qualidade}: foco ao longe`, noLonge[0] < 0.6 && noLonge[1] > 0.93, noLonge);
  const noNo = await com({ focarNo: "../Perto5" }, "no");
  verifica(`${qualidade}: focar um nó vale mais do que a distância`, noNo[0] > 0.93, noNo);
  await mudar(pagina, `no("Camara").desfoque = 0`);
  const volta = comparar(comeco, await fotografar(pagina, `foco-${qualidade}-depois`), 0);
  verifica(`${qualidade}: desligado, a imagem é a mesma, ponto por ponto`, !volta.media, volta);
  verifica(`${qualidade}: e devolve a memória`, await pagina.avaliar("!render._lente.telas"));
  semErros(pagina, `foco-${qualidade}`);
  await pagina.fechar();
}

async function dividido() {
  const pagina = await abrirCena("dividido", LARGURA * 2 + 2, ALTURA);
  const comeco = await fotografar(pagina, "dividido-antes");
  await mudar(
    pagina,
    `Object.assign(no("Camara2"), { desfoque: 1, distanciaDeFoco: ${PERTO}, zonaNitida: 1 })`,
  );
  const depois = await fotografar(pagina, "dividido-depois");
  const metade = (imagem, desdeX) => ({
    largura: LARGURA,
    altura: ALTURA,
    cor: (x, y) => imagem.cor(x + desdeX, y),
  });
  const uma = comparar(metade(comeco, 0), depois, 0);
  verifica("o jogador 1, sem desfoque, vê o mesmo", uma.media < 0.05, uma);
  const inicio = LARGURA + 2;
  const longe = [comeco, depois].map((imagem) => contrasteEm(metade(imagem, inicio), RISCAS_LONGE));
  verifica("o jogador 2 vê o longe desfocado", longe[1] < longe[0] * 0.6, longe);
  const perto = [comeco, depois].map((imagem) => contrasteEm(metade(imagem, inicio), RISCAS_PERTO));
  verifica("e o perto nítido", perto[1] > perto[0] * 0.93, perto);
  semErros(pagina, "dividido");
  await pagina.fechar();
}

/** Passa o rasto em linha reta, da esquerda para a direita, com 1 m de altura. */
const PASSAR = `(async () => {
  const rasto = no("Rasto");
  rasto.ligado = true;
  for (let passo = 0; passo <= 40; passo++) {
    const x = -3 + passo * 0.15;
    rasto.passarPor([x, 0, 0], [x, 1, 0]);
    await quadros(3);
  }
  return 0;
})()`;

/**
 * A claridade ao longo do rasto, à altura pedida.
 * @param {string} nome
 * @param {number} altura
 */
async function aoLongoDoRasto(nome, altura) {
  const pagina = await abrirCena(nome, LARGURA, ALTURA);
  await pagina.avaliar(PASSAR);
  const imagem = await fotografar(pagina, nome);
  const metro = ALTURA / 2 / (Math.tan((45 / 2) * (Math.PI / 180)) * 6);
  const y = Math.round(ALTURA / 2 - (altura - 0.5) * metro);
  const linha = [];
  for (let x = -2.4; x < 2.4; x += 0.02) {
    linha.push(claridade(imagem.cor(Math.round(LARGURA / 2 + x * metro), y)));
  }
  semErros(pagina, nome);
  await pagina.fechar();
  return linha;
}

async function rasto() {
  const liso = await aoLongoDoRasto("rasto-liso", 0.7);
  const repetido = await aoLongoDoRasto("rasto-repetido", 0.3);
  const esticado = await aoLongoDoRasto("rasto-esticado", 0.3);
  verifica("o liso vê-se", Math.max(...liso) > 60, Math.max(...liso));
  verifica("o liso é liso", mudaEm(liso, 5) < 5, mudaEm(liso, 5));
  verifica("a imagem dá-lhe desenho", mudaEm(repetido, 5) > 8, mudaEm(repetido, 5));
  const [meioMetro, umMetro] = [mudaEm(repetido, 25), mudaEm(repetido, 50)];
  verifica(
    "repetida: a imagem volta ao mesmo de metro em metro",
    umMetro < meioMetro * 0.5,
    [meioMetro, umMetro],
  );
  const [meio, inteiro] = [mudaEm(esticado, 25), mudaEm(esticado, 50)];
  verifica("esticada: não se repete", inteiro > meio * 0.6, [meio, inteiro]);
  const salto = Math.max(...esticado.slice(1).map((valor, i) => Math.abs(valor - esticado[i])));
  verifica("e não tem costuras", salto < 25, salto);
}

/**
 * Com a câmara parada, muda a distância a que as árvores trocam, e fotografa a passagem.
 * @param {string} nome
 * @returns {Promise<{ maior: number, aMeio: number, depois: number }>} A maior parte da imagem que mudou entre duas
 *   fotografias, quantas coisas trocavam ao mesmo tempo, e o que ainda mexia no fim.
 */
async function saltosDe(nome) {
  const pagina = await abrirCena(nome, LARGURA, ALTURA);
  let antes = await fotografar(pagina, `${nome}-troca-0`);
  let maior = 0;
  let aMeio = 0;
  await pagina.avaliar("void (render.distanciaLod = 3)");
  for (let vez = 1; vez <= 24; vez++) {
    const imagem = await fotografar(pagina, `${nome}-troca-${vez}`);
    maior = Math.max(maior, comparar(antes, imagem, 0).diferentes);
    aMeio = Math.max(aMeio, await pagina.avaliar("render._aTrocar?.size ?? 0"));
    antes = imagem;
  }
  // em pausa, para o vento nas copas não contar
  await pagina.avaliar(`(async () => {
    while (render._aTrocar?.size) await quadros(1);
    __arvore.jogo.pausado = true;
    return quadros(4);
  })()`);
  const quieta = await fotografar(pagina, `${nome}-quieta`);
  await pagina.avaliar("quadros(7)");
  const depois = comparar(quieta, await fotografar(pagina, `${nome}-quieta-2`), 0).media;
  semErros(pagina, `${nome}, a trocar`);
  await pagina.fechar();
  return { maior, aMeio, depois };
}

async function longe() {
  const numeros = {};
  const imagens = {};
  for (const nome of ["mata-malha", "mata-imagem"]) {
    const pagina = await abrirCena(nome, LARGURA, ALTURA);
    await pagina.avaliar("quadros(60)");
    imagens[nome] = await fotografar(pagina, nome);
    numeros[nome] = await pagina.avaliar("render.estatisticas.triangulos");
    if (nome === "mata-imagem") {
      const naCamara = "render.estatisticas.trianguloImagem";
      const comImagens = await pagina.avaliar(naCamara);
      await mudar(pagina, `render.modo = "arame"`);
      await fotografar(pagina, "mata-arame");
      const emArame = await pagina.avaliar(naCamara);
      verifica("em arame não há imagens", emArame > comImagens, [comImagens, emArame]);
    }
    semErros(pagina, nome);
    await pagina.fechar();
  }
  const igual = comparar(imagens["mata-malha"], imagens["mata-imagem"], 0);
  verifica("as imagens parecem-se com as árvores", igual.diferentes < 0.05, igual);
  verifica("e gastam menos triângulos", numeros["mata-imagem"] < numeros["mata-malha"] * 0.6, numeros);
  const seca = await saltosDe("mata-seca");
  const suave = await saltosDe("mata-suave");
  verifica("a troca suave não dá saltos", suave.aMeio > 0 && suave.maior < seca.maior / 2, [seca, suave]);
  const daImagem = await saltosDe("mata-imagem");
  verifica("nem a da malha para a imagem", daImagem.aMeio > 0 && daImagem.maior < 0.02, daImagem);
  const mexem = [suave.depois, daImagem.depois];
  verifica("com a câmara parada nada cintila", Math.max(...mexem) === 0, mexem);
}

async function esqueleto() {
  const pagina = await abrirCena("boneco", LARGURA, ALTURA);
  const estado = () =>
    pagina.avaliar(`(() => {
      const { modelo } = no("Boneco");
      const { longe } = modelo.aoLonge;
      return {
        perto: modelo._partes[0].obj.visivel,
        longe: longe._partes[0].obj.visivel,
        ponta: [modelo.ponto("dois", [0, 1, 0]), longe._mundo ? longe.ponto("dois", [0, 1, 0]) : null],
        triangulos: render.estatisticas.triangulos,
        passou: modelo.aoLonge.passou,
      };
    })()`);
  const antes = await estado();
  verifica("ao perto é o modelo dele", antes.perto && !antes.longe, antes);
  await fotografar(pagina, "boneco-perto");
  await pagina.avaliar(`(async () => {
    no("Camara").pos = [0, 1, 9];
    for (let vez = 0; vez < 200; vez++) {
      await quadros(1);
      const { passou } = no("Boneco").modelo.aoLonge;
      if (passou > 0.3 && passou < 0.8) break;
    }
    return 0;
  })()`);
  const aMeio = await estado();
  await fotografar(pagina, "boneco-meio");
  verifica("na passagem veem-se os dois", aMeio.perto && aMeio.longe && aMeio.passou < 1, aMeio);
  await pagina.avaliar("quadros(90)");
  const depois = await estado();
  await fotografar(pagina, "boneco-longe");
  verifica("ao longe é o simples", !depois.perto && depois.longe, depois);
  verifica("com menos triângulos", depois.triangulos < antes.triangulos, [antes, depois]);
  const [real, copia] = depois.ponta;
  const desvio = Math.hypot(...real.map((valor, eixo) => valor - copia[eixo]));
  verifica("o osso do simples está no sítio do outro", desvio < 1e-4, depois.ponta);
  const andou = (await estado()).ponta[1];
  await pagina.avaliar("quadros(20)");
  const mexeu = (await estado()).ponta[1];
  verifica("e continua animado", Math.hypot(...mexeu.map((v, i) => v - andou[i])) > 0.01, mexeu);
  await mudar(pagina, `no("Boneco").visivel = false`);
  const escondido = await estado();
  verifica("escondido, não se vê nenhum", !escondido.perto && !escondido.longe, escondido);
  semErros(pagina, "boneco");
  await pagina.fechar();
  await osso();
}

/** Um modelo de longe com outro esqueleto: o erro diz que osso falta. */
async function osso() {
  let texto = "";
  try {
    const pagina = await abrirCena("boneco-sem-osso", LARGURA, ALTURA);
    texto = JSON.stringify(pagina.consola);
    await pagina.fechar();
  } catch (erro) {
    texto = erro.message;
  }
  verifica("com um osso a mais, diz qual", /ossos que o de perto não tem: z/.test(texto), texto);
}

/** Em Node nada disto se desenha, e as cenas correm na mesma. */
async function semJanela() {
  for (const nome of ["foco-normal", "rasto-repetido", "mata-imagem", "boneco"]) {
    let erro = null;
    try {
      const jogo = await abrirJogo({ pasta, cena: `cenas/${nome}.cena.json` });
      jogo.avancar(30);
      if (nome === "rasto-repetido") jogo.obter("Rasto").cortar().passarPor([0, 0, 0], [0, 1, 0]);
      jogo.fechar();
    } catch (falha) {
      erro = falha.message;
    }
    verifica(`sem janela: ${nome}`, erro === null, erro);
  }
}

/** Ir e voltar entre cenas com tudo ligado não deixa nada na placa. */
async function arrumacao() {
  const pagina = await abrirCena("mata-malha", LARGURA, ALTURA);
  const irA = (nome) =>
    pagina.avaliar(`(async () => {
      await __arvore.irPara("cenas/${nome}.cena.json");
      await quadros(12);
      const { texturas, malhas, buffers } = render.estatisticas;
      return { texturas, malhas, buffers };
    })()`);
  const voltas = [];
  for (let volta = 0; volta < 4; volta++) {
    for (const nome of ["mata-imagem", "rasto-repetido", "boneco"]) await irA(nome);
    voltas.push(JSON.stringify(await irA("mata-malha")));
  }
  verifica("a placa fica igual em cada volta", voltas[1] === voltas[3], voltas);
  semErros(pagina, "arrumacao");
  await pagina.fechar();
}

await correrPartes({
  tipos,
  cor: async () => {
    for (const qualidade of ["normal", "alta"]) await corEm(qualidade);
  },
  foco: async () => {
    for (const qualidade of ["normal", "alta"]) await focoEm(qualidade);
  },
  dividido,
  rasto,
  longe,
  esqueleto,
  semJanela,
  arrumacao,
});
