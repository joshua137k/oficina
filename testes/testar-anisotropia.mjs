// Anisotropia nos modelos: a textura fica nítida quando se vê de lado, só em quem a pede.
//   node testes/testar-anisotropia.mjs [pasta para as imagens, ou -] [parte]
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
import { fazerGlb } from "../programa/nucleo/glb.mjs";

const LADO = 256;
/** Riscas pretas e brancas ao comprido do chão: de raspão, um filtro fraco mistura-as em cinzento. */
function fazerRiscas() {
  const pontos = Buffer.alloc(LADO * LADO * 4);
  for (let i = 0; i < LADO * LADO; i++) {
    const claro = i % 32 < 16 ? 255 : 0;
    pontos.set([claro, claro, claro, 255], i * 4);
  }
  return escreverPng(LADO, LADO, pontos);
}

/** Um chão de 4 por 60 m com a imagem repetida a cada 2 m. */
function fazerChao() {
  const pecas = [
    Float32Array.from([-2, 0, 0, 2, 0, 0, 2, 0, -60, -2, 0, -60]),
    Float32Array.from([0, 0, 2, 0, 2, 30, 0, 30]),
    Uint16Array.from([0, 1, 2, 0, 2, 3]),
  ].map(({ buffer }) => Buffer.from(buffer));
  pecas.push(fazerRiscas());
  let onde = 0;
  const bufferViews = pecas.map((peca) => {
    const vista = { buffer: 0, byteOffset: onde, byteLength: peca.length };
    onde += Math.ceil(peca.length / 4) * 4;
    return vista;
  });
  const dados = Buffer.alloc(onde);
  pecas.forEach((peca, i) => peca.copy(dados, bufferViews[i].byteOffset));
  const pbrMetallicRoughness = { baseColorTexture: { index: 0 }, roughnessFactor: 1 };
  const attributes = { POSITION: 0, TEXCOORD_0: 1 };
  const json = {
    asset: { version: "2.0" },
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes, indices: 2, material: 0 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 4, type: "VEC3" },
      { bufferView: 1, componentType: 5126, count: 4, type: "VEC2" },
      { bufferView: 2, componentType: 5123, count: 6, type: "SCALAR" },
    ],
    images: [{ bufferView: 3, mimeType: "image/png" }],
    textures: [{ source: 0 }],
    materials: [{ name: "chao", doubleSided: true, pbrMetallicRoughness }],
    bufferViews,
    buffers: [{ byteLength: dados.length }],
  };
  return fazerGlb(json, dados);
}
writeFileSync(join(pasta, "recursos/chao.glb"), fazerChao());

const chao = (nome, x, props = {}) =>
  criarNo("Modelo", nome, { ficheiro: "recursos/chao.glb", pos: [x, 0, 0], ...props });
const cenario = [
  criarNo("Ambiente", "Ar", { qualidade: "normal", luzCeu: "#ffffff", luzChao: "#ffffff" }),
  criarNo("Camara", "Camara", { pos: [0, 0.8, 1], rot: [0, 0, 0] }),
];
escreverCenas({
  so: [...cenario, chao("Esquerda", -2.2)],
  dois: [...cenario, chao("Esquerda", -2.2), chao("Direita", 2.2, { anisotropia: 16 })],
});

const [LARGURA, ALTURA] = [1000, 600];
/** Abaixo do horizonte: o chão entre 8 e 20 m, onde se vê mais de raspão. */
const LINHAS = [322, 330, 338];
/**
 * Quanto as riscas se distinguem: o desvio à volta da média de cada linha.
 * @param {{ cor: (x: number, y: number) => number[] }} imagem
 * @param {number} lado -1: o chão da esquerda. 1: o da direita, nos pontos espelhados.
 */
function contraste(imagem, lado) {
  let soma = 0;
  for (const y of LINHAS) {
    const valores = [];
    for (let x = 30; x < 60; x++) valores.push(imagem.cor(LARGURA / 2 + lado * x, y)[0]);
    const media = valores.reduce((total, valor) => total + valor, 0) / valores.length;
    const quadrados = valores.reduce((total, valor) => total + (valor - media) ** 2, 0);
    soma += Math.sqrt(quadrados / valores.length) / LINHAS.length;
  }
  return Math.round(soma * 10) / 10;
}
/** @param {object} imagem @param {object} outra @returns {number} Quantos pontos da metade esquerda mudaram. */
function mudaram(imagem, outra) {
  let quantos = 0;
  for (let y = 0; y < ALTURA; y++) {
    for (let x = 0; x < LARGURA / 2 - 10; x++) {
      const [uma, duas] = [imagem.cor(x, y), outra.cor(x, y)];
      if (uma.some((valor, canal) => valor !== duas[canal])) quantos++;
    }
  }
  return quantos;
}

async function provarNitidez() {
  const pagina = await abrirCena("so", LARGURA, ALTURA);
  const sozinho = await fotografar(pagina, "anisotropia-so");
  await pagina.fechar();
  const outra = await abrirCena("dois", LARGURA, ALTURA);
  const dois = await fotografar(outra, "anisotropia-dois");
  const [sem, com] = [contraste(dois, -1), contraste(dois, 1)];
  verifica("de raspão, as riscas veem-se muito melhor com anisotropia", com > sem + 40, {
    sem,
    com,
  });
  console.log(`         contraste: ${sem} sem, ${com} com 16`);
  verifica("quem não a pede fica igual, píxel a píxel", mudaram(sozinho, dois) === 0);

  const texturas = await outra.avaliar(`(() => {
    const { gl } = render;
    const extensao = gl.getExtension("EXT_texture_filter_anisotropic");
    return ["Esquerda", "Direita"].map((nome) => {
      const { textura } = no(nome).modelo._partes[0].obj._lote.material;
      gl.bindTexture(gl.TEXTURE_2D, textura.t);
      return gl.getTexParameter(gl.TEXTURE_2D, extensao.TEXTURE_MAX_ANISOTROPY_EXT);
    });
  })()`);
  verifica(
    "cada um tem a sua textura, com o seu valor",
    texturas[0] === 1 && texturas[1] === 16,
    texturas,
  );
  await outra.avaliar(`void no("Direita").definir("anisotropia", 1)`);
  await outra.avaliar("quadros(5)");
  const igual = contraste(await fotografar(outra, "anisotropia-desligada"), 1);
  verifica("desligada no nó, volta ao que era", Math.abs(igual - sem) < 3, { igual, sem });
  semErros(outra, "nitidez");
  await outra.fechar();
}

/** Uma imagem pintada de outra cor tem de mudar em todas as texturas dela, e sair da placa em todas. */
async function provarImagem() {
  const pagina = await abrirCena("dois", LARGURA, ALTURA);
  const contas = await pagina.avaliar(`(async () => {
    const imagem = document.createElement("canvas");
    imagem.width = imagem.height = 8;
    const pincel = imagem.getContext("2d");
    const pintar = (cor) => { pincel.fillStyle = cor; pincel.fillRect(0, 0, 8, 8); };
    pintar("#ff0000");
    const antes = render.estatisticas.texturas;
    const [uma, outra] = [1, 8].map((anisotropia) => render._texturaDe(imagem, false, anisotropia));
    const feitas = render.estatisticas.texturas - antes;
    pintar("#0000ff");
    const mudou = render.atualizarTextura(imagem);
    const { gl } = render;
    const folha = gl.createFramebuffer();
    const cores = [uma, outra].map(({ t }) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, folha);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      const ponto = new Uint8Array(4);
      gl.readPixels(4, 4, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, ponto);
      return [...ponto];
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(folha);
    render.libertarTextura(imagem);
    return { feitas, mudou, cores, sobram: render.estatisticas.texturas - antes };
  })()`);
  verifica("duas anisotropias são duas texturas", contas.feitas === 2, contas);
  const azuis = contas.cores.every((cor) => cor[2] === 255 && cor[0] === 0);
  verifica("atualizarTextura() muda as duas", contas.mudou && azuis, contas);
  verifica("libertarTextura() devolve as duas", contas.sobram === 0, contas);
  semErros(pagina, "imagem");
  await pagina.fechar();
}

await correrPartes({ nitidez: provarNitidez, imagem: provarImagem });
