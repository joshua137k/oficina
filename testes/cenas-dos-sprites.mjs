// As imagens e as cenas do testar-sprites.mjs: tudo feito no próprio teste.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { criarNo, escreverCenas, pasta } from "./jogo-de-prova.mjs";
import { png as escreverPng } from "../motores/GameEngine/ferramentas/sprites/png.mjs";

/**
 * Grava uma imagem feita ponto a ponto.
 * @param {string} nome
 * @param {number} largura
 * @param {number} altura
 * @param {(x: number, y: number) => number[]} cor
 */
function imagem(nome, largura, altura, cor) {
  const pontos = Buffer.alloc(largura * altura * 4);
  for (let y = 0; y < altura; y++)
    for (let x = 0; x < largura; x++) pontos.set(cor(x, y), (y * largura + x) * 4);
  writeFileSync(join(pasta, `recursos/${nome}.png`), escreverPng(largura, altura, pontos));
}

/** Os quatro cantos: vermelho e verde em cima, azul e amarelo em baixo. */
const CANTOS = [
  [255, 0, 0, 255],
  [0, 255, 0, 255],
  [0, 0, 255, 255],
  [255, 255, 0, 255],
];
/** As cores dos oito quadros da folha, pela ordem. */
export const QUADROS = [
  "vermelho",
  "verde",
  "azul",
  "amarelo",
  "ciano",
  "magenta",
  "branco",
  "cinzento",
];
const COR_DE_CADA = {
  vermelho: [230, 0, 0],
  verde: [0, 230, 0],
  azul: [0, 0, 230],
  amarelo: [230, 230, 0],
  ciano: [0, 230, 230],
  magenta: [230, 0, 230],
  branco: [235, 235, 235],
  cinzento: [90, 90, 90],
};
/** Um mapa de normais com a superfície virada para um lado (verde para cima). */
const normal = (x, y) => {
  const z = Math.sqrt(1 - x * x - y * y);
  return [x, y, z].map((valor) => Math.round((valor * 0.5 + 0.5) * 255)).concat(255);
};

imagem("cantos", 64, 32, (x, y) => CANTOS[(x >= 32 ? 1 : 0) + (y >= 16 ? 2 : 0)]);
imagem("lisa", 32, 32, () => [180, 180, 180, 255]);
imagem("duas", 32, 32, (x) => normal(x < 16 ? -0.7 : 0.7, 0));
imagem("esquerda", 32, 32, () => normal(-0.7, 0));
imagem("cima", 32, 32, () => normal(0, 0.7));
imagem("folha", 128, 64, (x, y) => [
  ...COR_DE_CADA[QUADROS[Math.floor(x / 32) + 4 * Math.floor(y / 32)]],
  255,
]);
imagem("xadrez", 4, 4, (x, y) => ((x + y) % 2 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
imagem("bola", 64, 64, (x, y) =>
  Math.hypot(x - 31.5, y - 31.5) < 30 ? [200, 120, 80, 255] : [0, 0, 0, 0],
);

const sprite = (nome, props) => criarNo("Sprite", nome, props);
const plano = (nome, props) => sprite(nome, { comLuz: false, sombra: false, ...props });
const ambiente = (luz = "#ffffff") =>
  criarNo("Ambiente", "Ar", {
    qualidade: "normal",
    luzCeu: luz,
    luzChao: luz,
    ceu: "cor",
    topo: "#202830",
    horizonte: "#202830",
    baixo: "#202830",
  });
const camara = (pos = [0, 0, 10], rot = [0, 0, 0]) => criarNo("Camara", "Camara", { pos, rot });
const luz = (nome, pos, props = {}) =>
  criarNo("LuzPonto", nome, {
    pos,
    cor: "#ffffff",
    intensidade: 3,
    alcance: 12,
    visivel: false,
    ...props,
  });

const volume = (nome, x, props) =>
  sprite(nome, {
    textura: "recursos/lisa.png",
    pos: [x, 0, 0],
    tamanho: [1.6, 1.6],
    sombra: false,
    ...props,
  });

export const animacoes = {
  andar: { primeiro: 0, quadros: 4, fps: 10 },
  cair: { primeiro: 4, quadros: 4, fps: 10, repetir: false },
};

/** As imagens já estão feitas; faltam as cenas que as usam. */
escreverCenas({
  direita: [
    ambiente(),
    camara(),
    plano("Cantos", { textura: "recursos/cantos.png", tamanho: [0, 2] }),
    plano("PorPixeis", {
      textura: "recursos/cantos.png",
      pos: [0, -2.5, 0],
      pixeisPorMetro: 32,
    }),
    plano("Espelhada", {
      textura: "recursos/cantos.png",
      pos: [-4, 0, 0],
      tamanho: [0, 1.5],
      espelharH: true,
      espelharV: true,
    }),
    plano("Pes", {
      textura: "recursos/cantos.png",
      pos: [4, 0, 0],
      tamanho: [0, 1.5],
      apoio: [0.5, 1],
    }),
  ],
  volume: [
    ambiente("#303030"),
    camara([0, 0, 9]),
    luz("Esquerda", [-6, 0, 2]),
    luz("Direita", [6, 0, 2]),
    luz("Cima", [0, 5, 2]),
    luz("Baixo", [0, -5, 2]),
    volume("Duas", -4, { normais: "recursos/duas.png" }),
    volume("Sem", -2, {}),
    volume("Vira", 0, { normais: "recursos/esquerda.png" }),
    volume("Espelhado", 2, { normais: "recursos/esquerda.png", espelharH: true }),
    volume("Alto", 4, { normais: "recursos/cima.png" }),
  ],
  virar: [
    ambiente("#404040"),
    camara([0, 0, 10]),
    luz("Lado", [0, 0, 0], { alcance: 20 }),
    plano("Fixo", { textura: "recursos/cantos.png", pos: [0, 2, 0], tamanho: [0, 1.5] }),
    plano("Virado", {
      textura: "recursos/cantos.png",
      pos: [0, 0, 0],
      tamanho: [0, 1.5],
      orientacao: "camara",
    }),
    plano("EmPe", {
      textura: "recursos/cantos.png",
      pos: [0, -2, 0],
      tamanho: [0, 1.5],
      orientacao: "emPe",
    }),
  ],
  volumeACamara: [
    ambiente("#303030"),
    camara([9, 0, 0], [0, 90, 0]),
    luz("Esquerda", [2, 0, 6]),
    luz("Direita", [2, 0, -6]),
    volume("Vira", 0, { normais: "recursos/esquerda.png", orientacao: "camara" }),
  ],
  folha: [
    ambiente(),
    camara([0, 0, 5]),
    plano("Boneco", {
      textura: "recursos/folha.png",
      colunas: 4,
      linhas: 2,
      tamanho: [2, 2],
      animacoes,
    }),
    plano("Ja", {
      textura: "recursos/folha.png",
      colunas: 4,
      linhas: 2,
      pos: [3, 0, 0],
      animacoes,
      animacao: "andar",
    }),
  ],
  nitido: [
    ambiente(),
    camara([0, 0, 5]),
    plano("Nitido", {
      textura: "recursos/xadrez.png",
      pos: [-1.2, 0, 0],
      tamanho: [2, 2],
      pixelArt: true,
    }),
    plano("Suave", { textura: "recursos/xadrez.png", pos: [1.2, 0, 0], tamanho: [2, 2] }),
  ],
  um: [
    ambiente(),
    camara([0, 5, 22], [-12, 0, 0]),
    criarNo("Sol", "Sol", { rot: [-45, 30, 0] }),
    sprite("S0", { textura: "recursos/bola.png", orientacao: "emPe" }),
  ],
  muitos: [
    ambiente(),
    camara([0, 5, 22], [-12, 0, 0]),
    criarNo("Sol", "Sol", { rot: [-45, 30, 0] }),
    ...Array.from({ length: 200 }, (_, i) =>
      sprite(`S${i}`, {
        textura: "recursos/bola.png",
        orientacao: "emPe",
        pos: [(i % 20) - 9.5, 0, -Math.floor(i / 20)],
      }),
    ),
  ],
  sombra: [
    ambiente("#808080"),
    camara([0, 5, 8], [-30, 0, 0]),
    criarNo("Sol", "Sol", { rot: [-45, 20, 0] }),
    criarNo("Malha", "Chao", {
      forma: "caixa",
      pos: [0, -0.5, 0],
      tamanho: [20, 1, 20],
      cor: "#a0a0a0",
      brilho: 0,
    }),
    sprite("Bola", { textura: "recursos/bola.png", tamanho: [0, 2], apoio: [0.5, 1] }),
  ],
});
