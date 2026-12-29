// O metal dos materiais: a cor que reflete, o mapa que diz onde é metal, e o que vem de um .glb.
//   node testes/testar-metal.mjs [pasta para as imagens, ou -] [parte]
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
  projeto,
  semErros,
  verifica,
} from "./jogo-de-prova.mjs";
import { png as escreverPng } from "../motores/GameEngine/ferramentas/sprites/png.mjs";
import { fazerMaterial } from "../programa/nucleo/imagens-do-modelo.mjs";

const LADO = 16;
const OURO = "#ffc24a";

/**
 * Uma imagem quadrada, ponto a ponto.
 * @param {(x: number, y: number) => number[]} pintar As quatro cores de um ponto, de 0 a 255.
 */
function fazerImagem(pintar) {
  const pontos = Buffer.alloc(LADO * LADO * 4);
  for (let i = 0; i < LADO * LADO; i++) pontos.set(pintar(i % LADO, Math.floor(i / LADO)), i * 4);
  return escreverPng(LADO, LADO, pontos);
}
const gravar = (caminho, dados) => writeFileSync(join(pasta, caminho), dados);

// metade de cima metal, metade de baixo não. O verde é a rugosidade: igual em todo o lado
const meioMetal = fazerImagem((_, y) => [0, 70, y < LADO / 2 ? 255 : 0, 255]);
const acende = fazerImagem((x) => (x < LADO / 2 ? [255, 40, 40, 255] : [0, 0, 0, 255]));
gravar("recursos/meio.png", meioMetal);

/** Um quadrado de pé com 2 m. @param {object} material @param {Buffer[]} imagens */
function fazerModelo(material, imagens) {
  const vertices = Float32Array.from([-1, 0, 0, 1, 0, 0, 1, 2, 0, -1, 2, 0]);
  const imagemEm = Float32Array.from([0, 1, 1, 1, 1, 0, 0, 0]);
  const indices = Uint16Array.from([0, 1, 2, 0, 2, 3]);
  const em64 = (dados, tipo) => `data:${tipo};base64,${Buffer.from(dados).toString("base64")}`;
  const buffers = [vertices, imagemEm, indices].map(({ buffer }) => ({
    byteLength: buffer.byteLength,
    uri: em64(buffer, "application/octet-stream"),
  }));
  return JSON.stringify({
    asset: { version: "2.0" },
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [
      { primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, indices: 2, material: 0 }] },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 4, type: "VEC3" },
      { bufferView: 1, componentType: 5126, count: 4, type: "VEC2" },
      { bufferView: 2, componentType: 5123, count: 6, type: "SCALAR" },
    ],
    bufferViews: buffers.map(({ byteLength }, buffer) => ({ buffer, byteLength })),
    buffers,
    images: imagens.map((dados) => ({ uri: em64(dados, "image/png") })),
    textures: imagens.map((_, source) => ({ source })),
    materials: [material],
  });
}
const DOURADO = {
  name: "dourado",
  pbrMetallicRoughness: {
    baseColorFactor: [1, 0.54, 0.07, 1],
    metallicRoughnessTexture: { index: 0 },
  },
};
gravar("recursos/chapa.gltf", fazerModelo(DOURADO, [meioMetal]));
const LAMPADA = {
  name: "lampada",
  pbrMetallicRoughness: { baseColorFactor: [0.1, 0.1, 0.1, 1], metallicFactor: 0 },
  emissiveFactor: [1, 1, 1],
  emissiveTexture: { index: 0 },
};
gravar("recursos/lampada.gltf", fazerModelo(LAMPADA, [acende]));
gravar(
  "recursos/codigo.glsl",
  "void superficie(inout Superficie s){ s.metal = vUv.y > 0.5 ? 1.0 : 0.0; }",
);

const cenario = (qualidade) => [
  criarNo("Ambiente", "Ar", { qualidade, luzCeu: "#8fb4ff", luzChao: "#3a2a18" }),
  criarNo("Sol", "Sol", { rot: [-35, 30, 0] }),
  criarNo("Camara", "Camara", { pos: [0, 1, 6], rot: [0, 0, 0] }),
];
const bola = (nome, x, props) =>
  criarNo("Malha", nome, { forma: "esfera", pos: [x, 1, 0], tamanho: [1.6, 1.6, 1.6], ...props });
const bolas = [
  bola("Plastico", -2, { cor: OURO, brilho: 0.7 }),
  bola("Polido", 0, { cor: OURO, brilho: 0.85, metal: 1 }),
  bola("Fosco", 2, { cor: OURO, brilho: 0.3, metal: 1 }),
];
const quadro = (tipo, nome, x, props) => criarNo(tipo, nome, { pos: [x, 0, 0], ...props });
escreverCenas({
  bolasAlta: [...cenario("alta"), ...bolas],
  bolasNormal: [...cenario("normal"), ...bolas],
  zero: [...cenario("alta"), bola("Bola", 0, { cor: OURO, brilho: 0.7 })],
  mapas: [
    ...cenario("alta"),
    quadro("Modelo", "SemMapas", -2.4, { ficheiro: "recursos/chapa.gltf" }),
    quadro("Modelo", "Chapa", 0, { ficheiro: "recursos/chapa.gltf", mapas: true }),
    quadro("Modelo", "Lampada", 2.4, { ficheiro: "recursos/lampada.gltf" }),
  ],
  codigo: [...cenario("alta"), bola("Bola", 0, { cor: OURO, shader: "recursos/codigo.glsl" })],
});

/**
 * A cor média à volta de um ponto da imagem.
 * @param {ReturnType<import("./imagens.mjs").lerPng>} imagem
 * @param {number} x
 * @param {number} y
 */
function corEm(imagem, x, y) {
  const soma = [0, 0, 0];
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      imagem.cor(Math.round(x) + dx, Math.round(y) + dy).forEach((valor, i) => (soma[i] += valor));
    }
  }
  return soma.map((valor) => Math.round(valor / 49));
}

/** Onde um ponto do mundo aparece na imagem. @param {object} pagina @param {number[]} ponto */
const noEcra = (pagina, ponto) =>
  pagina.avaliar(`(({ x, y }) => [x, y])(render.projetar(${JSON.stringify(ponto)}))`);

const cinza = ([r, g, b]) => (Math.max(r, g, b) - Math.min(r, g, b)) / Math.max(r, g, b, 1);

async function provarBolas(qualidade) {
  const cena = `bolas${qualidade}`;
  const pagina = await abrirCena(cena);
  const imagem = await fotografar(pagina, `metal-${cena}`);
  const ver = async (x, y) => corEm(imagem, ...(await noEcra(pagina, [x, y, 0.75])));
  const [plastico, polido] = [await ver(-2, 0.75), await ver(0, 0.75)];
  const mudou = plastico.some((valor, i) => Math.abs(valor - polido[i]) > 20);
  verifica("o metal não fica igual ao plástico", mudou, [plastico, polido]);
  const cima = await ver(0, 1.45);
  const baixo = await ver(0, 0.4);
  const soma = (cor) => cor[0] + cor[1] + cor[2];
  verifica("reflete o céu em cima e o chão em baixo", soma(cima) > soma(baixo) * 1.3, [cima, baixo]);
  verifica("nunca fica preto", soma(baixo) > 20, baixo);
  semErros(pagina, cena);
  await pagina.fechar();
}

async function provarSemMetal() {
  const pagina = await abrirCena("zero");
  const antes = await fotografar(pagina, "metal-zero");
  const defines = await pagina.avaliar(`no("Bola").objetos[0]._lote.material.defines.join()`);
  verifica("sem metal, o programa é o de sempre", !defines.includes("METAL"), defines);
  await pagina.avaliar(`void no("Bola").definir("metal", 1)`);
  await pagina.avaliar("quadros(20)");
  const comMetal = await fotografar(pagina, "metal-um");
  verifica("mudar a propriedade vê-se logo", comparar(antes, comMetal, 0).diferentes > 0.005);
  await pagina.avaliar(`void no("Bola").definir("metal", 0)`);
  await pagina.avaliar("quadros(20)");
  const depois = await fotografar(pagina, "metal-zero-outra-vez");
  verifica("e voltar atrás deixa tudo igual", comparar(antes, depois, 0).diferentes < 0.0005);
  semErros(pagina, "zero");
  await pagina.fechar();
}

async function provarMapas() {
  const pagina = await abrirCena("mapas");
  const imagem = await fotografar(pagina, "metal-mapas");
  const ver = async (x, y) => corEm(imagem, ...(await noEcra(pagina, [x, y, 0])));
  const semMapas = [await ver(-2.4, 1.6), await ver(-2.4, 0.4)];
  const chapa = [await ver(0, 1.6), await ver(0, 0.4)];
  const longe = ([a, b]) => Math.max(...a.map((valor, i) => Math.abs(valor - b[i])));
  verifica("sem «mapas», a chapa é toda igual", longe(semMapas) < 25, semMapas);
  verifica("com eles, só a metade de cima é metal", longe(chapa) > 40, chapa);
  const lampada = [await ver(1.9, 1), await ver(2.9, 1)];
  verifica(
    "o mapa de luz própria só acende onde manda",
    lampada[0][0] > 200 && lampada[1][0] < 120 && cinza(lampada[0]) > 0.3,
    lampada,
  );
  semErros(pagina, "mapas");
  await pagina.fechar();
}

async function provarMaterialDoModelo() {
  const { valores } = fazerMaterial(projeto, "recursos/chapa.gltf", "dourado");
  verifica(
    "o material feito do modelo traz o metal e o mapa",
    valores.metal === 1 && !!valores.mapaMetal && valores.mapaMetal === valores.rugosidade,
    valores,
  );
  const chapa = (props) => [
    ...cenario("alta"),
    criarNo("Modelo", "Chapa", { ficheiro: "recursos/chapa.gltf", mapas: true, ...props }),
  ];
  escreverCenas({
    doFicheiro: chapa({}),
    doMaterial: chapa({ materiais: { dourado: "recursos/dourado.material.json" } }),
  });
  const vistas = [];
  for (const cena of ["doFicheiro", "doMaterial"]) {
    const pagina = await abrirCena(cena);
    vistas.push(await fotografar(pagina, `metal-${cena}`));
    semErros(pagina, cena);
    await pagina.fechar();
  }
  const diferenca = comparar(...vistas, 0);
  verifica("e o aspeto fica igual", diferenca.diferentes < 0.0005, diferenca.diferentes);
}

async function provarCodigo() {
  const pagina = await abrirCena("codigo");
  await fotografar(pagina, "metal-codigo");
  const defines = await pagina.avaliar(`no("Bola").objetos[0]._lote.material.defines.join()`);
  verifica("um shader próprio pode escrever em s.metal", defines.includes("METAL"), defines);
  semErros(pagina, "codigo");
  await pagina.fechar();
}

await correrPartes({
  alta: () => provarBolas("Alta"),
  normal: () => provarBolas("Normal"),
  sem: provarSemMetal,
  mapas: provarMapas,
  material: provarMaterialDoModelo,
  codigo: provarCodigo,
});
