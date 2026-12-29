// Um material novo feito a partir de um .glb: as imagens saem do modelo e o aspeto fica igual.
//   node testes/testar-imagens-do-modelo.mjs [pasta para as imagens, ou -] [parte]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { comparar } from "./imagens.mjs";
import {
  abrir,
  abrirCena,
  correrPartes,
  criarNo,
  escreverCenas,
  fotografar,
  pasta,
  projeto,
  semErros,
  servidor,
  verifica,
} from "./jogo-de-prova.mjs";
import { png as escreverPng } from "../motores/GameEngine/ferramentas/sprites/png.mjs";
import { fazerMaterial, imagensDoMaterial } from "../programa/nucleo/imagens-do-modelo.mjs";

const LADO = 64;
const FOLHA = "recursos/folha.material.json";

/**
 * Uma imagem quadrada, ponto a ponto.
 * @param {(x: number, y: number) => number[]} pintar As quatro cores de um ponto, de 0 a 255.
 */
function fazerImagem(pintar) {
  const pontos = Buffer.alloc(LADO * LADO * 4);
  for (let i = 0; i < LADO * LADO; i++) pontos.set(pintar(i % LADO, Math.floor(i / LADO)), i * 4);
  return escreverPng(LADO, LADO, pontos);
}

// uma folha: verde às riscas, recortada em círculo. De cima para baixo muda de cor: vê-se se virou
const cor = fazerImagem((x, y) => {
  const dentro = Math.hypot(x - 32, y - 32) < 30;
  return [y < 32 ? 220 : 30, x % 16 < 8 ? 200 : 120, 40, dentro ? 255 : 0];
});
const normais = fazerImagem((x) => (x % 16 < 8 ? [90, 128, 230, 255] : [166, 128, 230, 255]));
const rugosidade = fazerImagem((_, y) => [0, y < 32 ? 40 : 230, 0, 255]);

/** Um quadrado de pé, com 2 m, e um material com três imagens. */
function fazerModelo() {
  const vertices = Float32Array.from([-1, 0, 0, 1, 0, 0, 1, 2, 0, -1, 2, 0]);
  const imagemEm = Float32Array.from([0, 1, 1, 1, 1, 0, 0, 0]);
  const indices = Uint16Array.from([0, 1, 2, 0, 2, 3]);
  const bocados = [vertices, imagemEm, indices].map(({ buffer }) => Buffer.from(buffer));
  bocados.push(cor, normais, rugosidade);
  let onde = 0;
  const bufferViews = bocados.map((bocado) => {
    const vista = { buffer: 0, byteOffset: onde, byteLength: bocado.length };
    onde += Math.ceil(bocado.length / 4) * 4;
    return vista;
  });
  const binario = Buffer.alloc(onde);
  bocados.forEach((bocado, i) => bocado.copy(binario, bufferViews[i].byteOffset));
  const json = {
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
    images: [3, 4, 5].map((bufferView) => ({ bufferView, mimeType: "image/png" })),
    textures: [0, 1, 2].map((source) => ({ source })),
    materials: [
      {
        name: "folha",
        alphaMode: "MASK",
        doubleSided: true,
        normalTexture: { index: 1 },
        pbrMetallicRoughness: {
          baseColorTexture: { index: 0 },
          metallicRoughnessTexture: { index: 2 },
          baseColorFactor: [0.8, 1, 0.6, 1],
          roughnessFactor: 0.5,
        },
      },
      { name: "lisa" },
    ],
    bufferViews,
    buffers: [{ byteLength: binario.length }],
  };
  return { json, binario };
}

/** @param {object} json @param {Buffer} binario */
function emGlb(json, binario) {
  const escrito = Buffer.from(JSON.stringify(json));
  const texto = Buffer.concat([escrito, Buffer.alloc((4 - (escrito.length % 4)) % 4, " ")]);
  const cabecalho = Buffer.alloc(20);
  const total = 28 + texto.length + binario.length;
  [0x46546c67, 2, total, texto.length, 0x4e4f534a].forEach((n, i) =>
    cabecalho.writeUInt32LE(n, i * 4),
  );
  const meio = Buffer.alloc(8);
  meio.writeUInt32LE(binario.length, 0);
  meio.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([cabecalho, texto, meio, binario]);
}

const gravar = (caminho, dados) => writeFileSync(join(pasta, caminho), dados);
const ler = (caminho) => readFileSync(join(pasta, caminho));

const { json, binario } = fazerModelo();
gravar("recursos/planta.glb", emGlb(json, binario));
gravar("recursos/planta.bin", binario);
const aoLado = { ...json, buffers: [{ byteLength: binario.length, uri: "planta.bin" }] };
gravar("recursos/aparte.gltf", JSON.stringify(aoLado));

const planta = (nome, props = {}) =>
  criarNo("Modelo", nome, { ficheiro: "recursos/planta.glb", mapas: true, ...props });
const cenario = [
  criarNo("Ambiente", "Ar", { qualidade: "alta" }),
  criarNo("Sol", "Sol", { rot: [-30, 25, 0] }),
  criarNo("Camara", "Camara", { pos: [0, 1, 4], rot: [0, 0, 0] }),
];
escreverCenas({
  doModelo: [...cenario, planta("Planta")],
  editor: [...cenario, planta("Planta")],
});

function provarFicheiros() {
  const tiradas = imagensDoMaterial(projeto, "recursos/planta.glb", "folha");
  const certas = {
    textura: "recursos/planta-folha-cor.png",
    normais: "recursos/planta-folha-normais.png",
    rugosidade: "recursos/planta-folha-rugosidade.png",
    mapaMetal: "recursos/planta-folha-rugosidade.png", // no glTF é a mesma imagem
  };
  verifica(
    "três ficheiros, com nomes que se percebem",
    JSON.stringify(tiradas) === JSON.stringify(certas),
    tiradas,
  );
  const iguais = [cor, normais, rugosidade].every((dados, i) =>
    ler(Object.values(certas)[i]).equals(dados),
  );
  verifica("iguais aos que estavam no modelo, byte a byte", iguais);
  const outraVez = imagensDoMaterial(projeto, "recursos/planta.glb", "folha");
  verifica("outra vez não faz cópias", outraVez.textura === certas.textura, outraVez);

  gravar(certas.textura, normais);
  const desviada = imagensDoMaterial(projeto, "recursos/planta.glb", "folha", false);
  verifica(
    "não escreve por cima de uma imagem diferente",
    desviada.textura === "recursos/planta-folha-cor-2.png" && ler(certas.textura).equals(normais),
    desviada,
  );
  verifica("sem «mapas», só a cor", Object.keys(desviada).join() === "textura", desviada);
  gravar(certas.textura, cor);

  const { textura } = imagensDoMaterial(projeto, "recursos/aparte.gltf", "folha");
  verifica("um .gltf com o binário ao lado", ler(textura).equals(cor), textura);
  const lisa = imagensDoMaterial(projeto, "recursos/planta.glb", "lisa");
  verifica("um material sem imagens não dá nada", !Object.keys(lisa).length, lisa);

  provarFicheiroDoMaterial();
  provarRecusas();
}

function provarFicheiroDoMaterial() {
  const { ficheiro, valores } = fazerMaterial(projeto, "recursos/planta.glb", "folha", {
    ficheiro: "recursos/da-ia.material.json",
  });
  const escrito = JSON.parse(ler(ficheiro).toString());
  verifica(
    "o ficheiro de uma IA traz o aspeto todo",
    escrito.cor === "#e7ffcb" && escrito.brilho === 0.5 && escrito.corte === 0.5,
    valores,
  );
  verifica("sem o que é igual à origem", !("alfa" in escrito), escrito);
  let repetido = "";
  try {
    fazerMaterial(projeto, "recursos/planta.glb", "lisa", { ficheiro });
  } catch (erro) {
    repetido = erro.message;
  }
  verifica("não escreve por cima de um material", /já existe/.test(repetido), repetido);
}

function provarRecusas() {
  const recusados = [
    ["recursos/planta.glb", "nada"],
    ["../fora.glb", "folha"],
  ].filter(([modelo, nome]) => {
    try {
      imagensDoMaterial(projeto, modelo, nome);
      return false;
    } catch {
      return true;
    }
  });
  verifica("recusa um nome que não há e um ficheiro de fora", recusados.length === 2, recusados);
  const fugida = structuredClone(json);
  fugida.images[0] = { uri: "../../../segredo.png" };
  gravar("recursos/fugida.gltf", JSON.stringify({ ...fugida, buffers: aoLado.buffers }));
  let recusou = "";
  try {
    imagensDoMaterial(projeto, "recursos/fugida.gltf", "folha");
  } catch (erro) {
    recusou = erro.message;
  }
  verifica("um modelo não lê ficheiros de fora do projeto", /sai da pasta/.test(recusou), recusou);
}

async function provarEditor() {
  const editor = await abrir(`${servidor.url}#${projeto.id}`, {
    largura: 1440,
    altura: 1000,
    quadros: true,
  });
  await editor.ate("!!window.__oficina?.E.vista", 35000);
  await editor.avaliar("void __oficina.acoes.abrir('cenas/editor.cena.json')");
  await editor.ate("__oficina.E.aba?.doc?.raiz.filhos.some((no) => no.nome === 'Planta')", 20000);
  await editor.avaliar(`void (() => {
    globalThis.planta = () => __oficina.E.aba.doc.raiz.filhos.find((no) => no.nome === "Planta");
    __oficina.acoes.escolher([planta()._id]);
  })()`);
  const novo = "document.querySelector('[aria-label^=\"Fazer um material com o aspeto\"]')";
  verifica("o botão diz que as imagens saem", !!(await editor.ate(`!!${novo}`, 15000)));
  await editor.avaliar(`${novo}.click()`);
  await editor.ate("!!document.querySelector('dialog')", 5000);
  await editor.avaliar(
    `[...document.querySelectorAll("dialog button")]
      .find((botao) => botao.textContent.trim() === "Criar").click()`,
  );
  await editor.ate("!!planta().props.materiais?.folha", 8000);
  await fotografar(editor, "imagens-do-modelo-editor");
  semErros(editor, "editor");
  await editor.fechar();

  verifica("fez o ficheiro do material", existsSync(join(pasta, FOLHA)));
  const feito = JSON.parse(ler(FOLHA).toString());
  verifica(
    "com as três imagens e o recorte",
    feito.textura && feito.normais && feito.rugosidade && feito.corte === 0.5 && feito.duplaFace,
    feito,
  );
  await provarAspeto();
}

/** A mesma cena com o material do .glb e com o ficheiro: as fotografias têm de ser iguais. */
async function provarAspeto() {
  escreverCenas({
    doFicheiro: [...cenario, planta("Planta", { materiais: { folha: FOLHA } })],
    semMaterial: [...cenario],
  });
  const fotos = {};
  for (const cena of ["doModelo", "doFicheiro", "semMaterial"]) {
    const pagina = await abrirCena(cena, 500, 500);
    fotos[cena] = await fotografar(pagina, `imagens-${cena}`);
    semErros(pagina, cena);
    await pagina.fechar();
  }
  const { doModelo, doFicheiro, semMaterial } = fotos;
  const visto = comparar(doModelo, doFicheiro, 0);
  verifica("no jogo fica igual ao do modelo", visto.media < 1 && visto.diferentes < 0.01, visto);
  const vazio = comparar(doModelo, semMaterial, 0);
  verifica("e a planta vê-se mesmo", vazio.diferentes > 0.1, vazio);
}

await correrPartes({ ficheiros: provarFicheiros, editor: provarEditor });
