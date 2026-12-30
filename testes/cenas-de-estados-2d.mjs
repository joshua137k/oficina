// As cenas de testar-estados-2d.mjs: um herói com uma folha de quadros e um boneco feito por peças.
import { deflateSync, crc32 } from "node:zlib";
import { criarNo } from "./jogo-de-prova.mjs";

const LADO = 32;
const COLUNAS = 4;
const LINHAS = 2;
/** Uma cor por quadro: vê-se nas imagens que animação está a tocar. */
const CORES = ["94a3b8", "64748b", "38bdf8", "0284c7", "fbbf24", "d97706", "a78bfa", "f87171"];

/** @param {string} tipo @param {Buffer} dados */
function bocado(tipo, dados) {
  const corpo = Buffer.concat([Buffer.from(tipo, "latin1"), dados]);
  const tamanho = Buffer.alloc(4);
  const soma = Buffer.alloc(4);
  tamanho.writeUInt32BE(dados.length);
  soma.writeUInt32BE(crc32(corpo));
  return Buffer.concat([tamanho, corpo, soma]);
}

/** Uma folha de 4 × 2 quadros. Cada um tem um olho à direita, para se ver para onde está virado. */
export function folhaDeProva() {
  const largura = LADO * COLUNAS;
  const altura = LADO * LINHAS;
  const linhas = [];
  for (let y = 0; y < altura; y++) {
    const linha = Buffer.alloc(1 + largura * 4);
    for (let x = 0; x < largura; x++) {
      const quadro = Math.floor(y / LADO) * COLUNAS + Math.floor(x / LADO);
      const [dentroX, dentroY] = [x % LADO, y % LADO];
      const olho = dentroX > 20 && dentroX < 26 && dentroY > 7 && dentroY < 13;
      const corpo = dentroX > 3 && dentroX < 28 && dentroY > 2;
      const cor = olho ? "0f172a" : CORES[quadro];
      Buffer.from(cor + (corpo ? "ff" : "00"), "hex").copy(linha, 1 + x * 4);
    }
    linhas.push(linha);
  }
  const cabeca = Buffer.alloc(13);
  cabeca.writeUInt32BE(largura, 0);
  cabeca.writeUInt32BE(altura, 4);
  cabeca.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    bocado("IHDR", cabeca),
    bocado("IDAT", deflateSync(Buffer.concat(linhas))),
    bocado("IEND", Buffer.alloc(0)),
  ]);
}

/** Todas de 2 quadros. «correr» é duas vezes mais rápida do que «andar»; «saltar» e «atacar» tocam uma vez. */
export const DA_FOLHA = {
  parado: { primeiro: 0, quadros: 2, fps: 2 },
  andar: { primeiro: 2, quadros: 2, fps: 5 },
  correr: { primeiro: 4, quadros: 2, fps: 10 },
  saltar: { primeiro: 6, quadros: 1, fps: 5, repetir: false },
  atacar: { primeiro: 7, quadros: 1, fps: 5, repetir: false },
};
export const folha = (props = {}, filhos = []) =>
  criarNo(
    "SpriteAnimado2D",
    "Folha",
    {
      textura: "recursos/folha.png",
      colunas: COLUNAS,
      linhas: LINHAS,
      animacoes: DA_FOLHA,
      tamanho: [1.3, 1.3],
      ...props,
    },
    filhos,
  );

/** O grafo do herói: anda, salta e ataca. */
export const DO_HEROI = {
  valores: { atacar: "gatilho" },
  camadas: [
    {
      nome: "Corpo",
      inicial: "chao",
      estados: {
        chao: {
          mistura: "velocidade",
          pontos: [
            { em: 0, anim: "parado" },
            { em: 3, anim: "andar" },
            { em: 6, anim: "correr" },
          ],
        },
        ar: { anim: "saltar", ciclo: false },
        ataque: { anim: "atacar", ciclo: false },
        escada: { anim: "andar", velocidade: 0.5 },
      },
      passagens: [
        { de: "*", para: "escada", quando: "trepa" },
        { de: "escada", para: "chao", quando: "nao trepa" },
        { de: "chao", para: "ataque", quando: "atacar" },
        { de: "ataque", para: "chao", noFim: true },
        { de: "chao", para: "ar", quando: "nao noChao" },
        { de: "ar", para: "chao", quando: "noChao" },
      ],
    },
  ],
};

/** O grafo de quem não é um personagem: os valores vêm do guião. */
export const POR_VALORES = {
  valores: { passo: 0, ritmo: 1, acenar: "gatilho" },
  camadas: [
    {
      nome: "Corpo",
      inicial: "chao",
      estados: {
        chao: {
          mistura: "passo",
          velocidade: "ritmo",
          pontos: [
            { em: 0, anim: "parado" },
            { em: 1, anim: "andar" },
          ],
        },
        aceno: { anim: "acenar", ciclo: false },
      },
      passagens: [
        { de: "chao", para: "aceno", quando: "acenar", fade: 0.1 },
        { de: "aceno", para: "chao", noFim: true, fade: 0.1 },
      ],
    },
  ],
};

const peca = (nome, pos, tamanho, cor, filhos = [], ancora = [0.5, 1]) =>
  criarNo("Sprite2D", nome, { pos, tamanho, cor, ancora }, filhos);
const roda = (no, ...chaves) => ({ no, prop: "rot", chaves: chaves.map(([t, v]) => ({ t, v })) });

/** O boneco: cada membro roda à volta da ponta de cima, e a mão vai atrás do braço. */
export const DO_BONECO = {
  parado: { duracao: 1, ciclo: "repete", pistas: [roda("../Tronco/Perna", [0, 0])] },
  andar: {
    duracao: 1,
    ciclo: "repete",
    pistas: [
      roda("../Tronco/Perna", [0, 40]),
      { no: "../Tronco", prop: "pos", chaves: [{ t: 0, v: [0, 0.2] }] },
    ],
  },
  acenar: {
    duracao: 0.4,
    pistas: [
      roda("../Tronco/Braco", [0, 0], [0.2, 90], [0.4, 90]),
      { no: "../Balao", tipo: "clip", chaves: [{ t: 0.1, v: "atacar" }] },
    ],
  },
};
/** @param {object[]} [filhos] O que se junta ao boneco. @param {object} [props] */
export const boneco = (filhos = [], props = {}) =>
  criarNo("No2D", "Boneco", props, [
    peca(
      "Tronco",
      [0, 0],
      [0.8, 1.2],
      "#38bdf8",
      [
        peca("Braco", [0.35, 0.5], [0.22, 0.9], "#fbbf24", [
          criarNo("Sprite2D", "Mao", { pos: [0, -0.9], tamanho: [0.3, 0.3], cor: "#f87171" }),
        ]),
        peca("Perna", [0, -0.6], [0.28, 1], "#64748b"),
      ],
      [0.5, 0.5],
    ),
    criarNo("SpriteAnimado2D", "Balao", { ...folha().props, pos: [1.4, 1.4], tamanho: [0.6, 0.6] }),
    criarNo("Animador", "Anim", { animacoes: DO_BONECO }),
    ...filhos,
  ]);

const vista = criarNo("Camara2D", "Vista", { altura: 8, fundo: "#101828", ambiente: "#ffffff" });
const chao = criarNo("CorpoFixo2D", "Chao", { pos: [0, -1.5], tamanho: [60, 1] }, [
  criarNo("Forma2D", "Terra", { tamanho: [60, 1], cor: "#334155" }),
]);
const arvore = (grafo, props = {}) => criarNo("ArvoreDeAnimacao", "Estados", { grafo, ...props });

export const CENAS = {
  heroi: [
    vista,
    chao,
    criarNo("Personagem2D", "Heroi", { velocidade: 6 }, [folha(), arvore(DO_HEROI)]),
  ],
  "de-cima": [
    vista,
    criarNo("Personagem2D", "Heroi", { velocidade: 6, vistaDeCima: true }, [
      folha(),
      arvore(DO_HEROI),
    ]),
    { ...criarNo("Personagem2D", "Guarda", { controlado: false, pos: [0, 3], vistaDeCima: true }) },
  ],
  inimigo: [
    vista,
    chao,
    criarNo("Inimigo2D", "Vigia", { velocidade: 6, patrulha: 3 }, [folha(), arvore(DO_HEROI)]),
  ],
  sprite: [vista, folha({}, [arvore({ ...DO_HEROI, valores: { ...DO_HEROI.valores, x: 0 } })])],
  boneco: [vista, boneco([arvore(POR_VALORES, { modelo: "../Anim" })])],
  virado: [
    vista,
    criarNo("No2D", "Virado", { escala: [-1, 1] }, [boneco()]),
    criarNo("No2D", "Direito", {}, [boneco()]),
  ],
  editor: [
    vista,
    criarNo("Personagem2D", "Heroi", { pos: [-3, 0] }, [folha(), criarNo("ArvoreDeAnimacao", "Estados")]),
    boneco([arvore(POR_VALORES, { modelo: "../Anim" })], { pos: [2, 0] }),
  ],
};
