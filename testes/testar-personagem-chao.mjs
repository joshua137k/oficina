// Um Personagem no chão, sem browser, nas duas físicas: não se afunda em chãos grandes, sobe rampas devagar e
// continua a escorregar nas íngremes.
// node testes/testar-personagem-chao.mjs [-] [jogo|real]
import {
  correrPartes,
  criarNo,
  escreverCenas,
  pasta,
  projeto,
  servidor,
  verifica,
} from "./jogo-de-prova.mjs";
import { abrirJogo } from "../motores/GameEngine/motor/sem-janela/index.js";

/** Lados dos chãos, em metros. Com 20 e 40 a física «jogo» atravessava-os; com 80, no meio exato, também. */
const LADOS = [6, 20, 40, 80, 500];
/** Onde o personagem começa, [x, z]: o meio exato do chão e um sítio qualquer. */
const PARTIDAS = [
  [0, 0],
  [0.7, -0.9],
];
/** Os pés ficam um pouco acima do chão: 0,018 m na física «jogo» e 0,010 m na «real». */
const PES_DE = 0.008;
const PES_ATE = 0.021;
/** As outras formas do Personagem, num chão médio e num enorme. */
const FORMAS = ["caixa", "cilindro"];
const LADOS_DAS_FORMAS = [40, 500];
/** Graus, e as velocidades a que têm de se subir, em m/s. */
const RAMPAS = [15, 35];
const DEVAGAR = [0.3, 0.9, 1.5];
/** Quanto a rampa deixa andar, em metros, antes de acabar o teste. */
const CAMINHO = 3;
const INGREME = 60;

/** @param {string} nome @param {number[]} pos @param {number[]} tamanho @param {number[]} [rot] */
const fixa = (nome, pos, tamanho, rot = [0, 0, 0]) =>
  criarNo("Malha", nome, { forma: "caixa", pos, rot, tamanho, cor: "#7b8088", colisao: "fixa" });

/** @param {number[]} pos @param {string} [forma] */
const jogador = (pos, forma = "capsula") =>
  criarNo("Personagem", "Jogador", { pos, forma, controlado: false }, [
    criarNo("Malha", "Corpo", { forma: "capsula", tamanho: [0.6, 1.8, 0.6], pos: [0, 0.9, 0] }),
  ]);

/** Uma rampa que começa em x = 1, à altura do chão, e sobe para +X. @param {number} graus */
function rampa(graus) {
  const angulo = (graus * Math.PI) / 180;
  const meio = 4;
  const x = 1 + Math.cos(angulo) * meio + Math.sin(angulo) * 0.5;
  const y = Math.sin(angulo) * meio - Math.cos(angulo) * 0.5;
  return fixa("Rampa", [x, y, 0], [meio * 2, 1, 4], [0, 0, graus]);
}

const cenas = {};
for (const lado of LADOS) {
  PARTIDAS.forEach(([x, z], indice) => {
    cenas[`chao-${lado}-${indice}`] = [fixa("Chao", [0, -0.5, 0], [lado, 1, lado]), jogador([x, 0.02, z])];
  });
}
for (const forma of FORMAS) {
  for (const lado of LADOS_DAS_FORMAS) {
    const [x, z] = PARTIDAS[1];
    cenas[`${forma}-${lado}`] = [fixa("Chao", [0, -0.5, 0], [lado, 1, lado]), jogador([x, 0.02, z], forma)];
  }
}
for (const graus of RAMPAS) {
  cenas[`rampa-${graus}`] = [fixa("Chao", [0.7, -0.5, 0.9], [18, 1, 18]), rampa(graus), jogador([0, 0.02, 0.1])];
}
cenas.ingreme = [
  fixa("Fundo", [0, -8.5, 0], [30, 1, 8]),
  fixa("Encosta", [-1.567, 0.196, 0], [12, 1, 4], [0, 0, INGREME]),
  jogador([-1, 2, 0.1]),
];
escreverCenas(cenas);

/** @param {string} cena */
async function abrir(cena) {
  const jogo = await abrirJogo({ pasta, cena: `cenas/${cena}.cena.json` });
  return { jogo, boneco: jogo.obter("Jogador") };
}

/**
 * Parado, depois a andar para um lado e para o outro, em cruz. Os pés não saem do sítio deles.
 * @param {string} cena
 * @param {string} nome
 */
async function provarPlano(cena, nome) {
  const { jogo, boneco } = await abrir(cena);
  // o primeiro segundo é para assentar
  jogo.avancar(60);
  let baixo = boneco.mundo[1];
  let alto = baixo;
  const sentidos = [
    [0, 0],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (const sentido of sentidos) {
    boneco.querer = sentido;
    // meio segundo para cada lado, que não chega à beira do chão mais pequeno
    for (let passo = 0; passo < 30; passo++) {
      jogo.avancar(1);
      baixo = Math.min(baixo, boneco.mundo[1]);
      alto = Math.max(alto, boneco.mundo[1]);
    }
  }
  verifica(`${nome}: os pés ficam no chão`, baixo > PES_DE && alto < PES_ATE, { baixo, alto });
  jogo.fechar();
}

/** @param {"jogo" | "real"} qual @param {number} graus @param {number} velocidade */
async function provarRampa(qual, graus, velocidade) {
  const { jogo, boneco } = await abrir(`rampa-${graus}`);
  boneco.velocidade = velocidade;
  jogo.avancar(30);
  boneco.querer = [1, 0];
  jogo.avancar(Math.round((CAMINHO / velocidade) * 60));
  const [, y] = boneco.mundo;
  // um metro de chão plano e dois de rampa; a física «jogo» avança um pouco menos a subir
  const minimo = 0.8 * Math.tan((graus * Math.PI) / 180);
  verifica(`${qual}, rampa de ${graus}° a ${velocidade} m/s: sobe`, y > minimo, { y, minimo });
  jogo.fechar();
}

/** @param {"jogo" | "real"} qual */
async function provarIngreme(qual) {
  const { jogo, boneco } = await abrir("ingreme");
  jogo.avancar(30);
  const antes = boneco.mundo[1];
  jogo.avancar(30);
  const desceu = antes - boneco.mundo[1];
  verifica(`${qual}, encosta de ${INGREME}°: escorrega`, desceu > 0.8, { antes, desceu });
  jogo.fechar();
}

/** @param {"jogo" | "real"} qual */
async function provar(qual) {
  const pedido = JSON.stringify({ id: projeto.id, qual });
  await fetch(servidor.url + "api/fisica", { method: "POST", body: pedido });
  for (const lado of LADOS) {
    for (const [indice, [x, z]] of PARTIDAS.entries()) {
      await provarPlano(`chao-${lado}-${indice}`, `${qual}, chão de ${lado} m, desde (${x}, ${z})`);
    }
  }
  for (const forma of FORMAS) {
    for (const lado of LADOS_DAS_FORMAS) await provarPlano(`${forma}-${lado}`, `${qual}, ${forma}, chão de ${lado} m`);
  }
  for (const graus of RAMPAS) {
    for (const velocidade of DEVAGAR) await provarRampa(qual, graus, velocidade);
  }
  await provarIngreme(qual);
}

await correrPartes({ jogo: () => provar("jogo"), real: () => provar("real") });
