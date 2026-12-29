// As formas dos modelos (caras, «shape keys»): a conta dos vértices, os pesos por cópia, as animações e as sombras.
//   node testes/testar-formas.mjs [pasta para as imagens, ou -] [parte]
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  abrir,
  abrirCena,
  correrPartes,
  criarNo,
  escreverCenas,
  fotografar,
  pasta,
  pausa,
  projeto,
  semErros,
  servidor,
  verifica,
} from "./jogo-de-prova.mjs";
import { erroNasFormas, formasDoGlb } from "../programa/nucleo/formas.mjs";
import * as Cenas from "../programa/nucleo/cenas.mjs";
import { verificarProjeto } from "../programa/nucleo/verificar.mjs";
import { valorEm } from "../motores/GameEngine/motor/cena/animador.js";

const [BYTE_SEM_SINAL, CURTO, REAL] = [5121, 5123, 5126];
const TIPO_DE = new Map([
  [Uint8Array, BYTE_SEM_SINAL],
  [Uint16Array, CURTO],
  [Float32Array, REAL],
]);
const NUMEROS = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 };

/** Um .gltf que se escreve bocado a bocado. */
class Escritor {
  json = {
    asset: { version: "2.0" },
    accessors: [],
    bufferViews: [],
    buffers: [],
    scenes: [{ nodes: [0] }],
  };

  /** @param {ArrayBufferView} dados @returns {number} */
  vista(dados) {
    const { buffers, bufferViews } = this.json;
    const bytes = Buffer.from(dados.buffer, dados.byteOffset, dados.byteLength);
    const uri = `data:application/octet-stream;base64,${bytes.toString("base64")}`;
    buffers.push({ byteLength: bytes.length, uri });
    bufferViews.push({ buffer: buffers.length - 1, byteLength: bytes.length });
    return bufferViews.length - 1;
  }

  /** @param {Float32Array | Uint16Array | Uint8Array} dados @param {string} type @returns {number} */
  leitor(dados, type) {
    const { accessors } = this.json;
    accessors.push({
      bufferView: this.vista(dados),
      componentType: TIPO_DE.get(dados.constructor),
      count: dados.length / NUMEROS[type],
      type,
    });
    return accessors.length - 1;
  }

  /**
   * Só os vértices que mexem, como o Blender escreve.
   * @param {number} count @param {number[]} quais @param {number[]} valores
   */
  esparso(count, quais, valores) {
    const sparse = {
      count: quais.length,
      indices: { bufferView: this.vista(Uint16Array.from(quais)), componentType: CURTO },
      values: { bufferView: this.vista(Float32Array.from(valores)) },
    };
    this.json.accessors.push({ componentType: REAL, count, type: "VEC3", sparse });
    return this.json.accessors.length - 1;
  }

  /** @param {string} caminho */
  gravar(caminho) {
    writeFileSync(join(pasta, caminho), JSON.stringify(this.json));
  }
}

// um quadrado de 2 m, de pé. «alto» sobe os dois de cima 1 m; «largo» afasta os da direita 1 m
const QUADRADO = Float32Array.from([-1, 0, 0, 1, 0, 0, 1, 2, 0, -1, 2, 0]);
const DE_FRENTE = Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
const PARADO = Float32Array.from({ length: 16 }, (_, i) => (i % 5 === 0 ? 1 : 0));

/**
 * @param {string} caminho
 * @param {number} peso O que o ficheiro dá à forma «largo».
 * @param {boolean} comOssos Com um esqueleto de um osso, que a animação «subir» leva 1 m para cima.
 */
function fazerModelo(caminho, comOssos, peso = 0) {
  const escritor = new Escritor();
  const { json } = escritor;
  const atributos = {
    POSITION: escritor.leitor(QUADRADO, "VEC3"),
    NORMAL: escritor.leitor(DE_FRENTE, "VEC3"),
  };
  if (comOssos) {
    atributos.JOINTS_0 = escritor.leitor(new Uint8Array(16), "VEC4");
    const pesos = Float32Array.from({ length: 16 }, (_, i) => (i % 4 ? 0 : 1));
    atributos.WEIGHTS_0 = escritor.leitor(pesos, "VEC4");
    json.skins = [{ joints: [1], inverseBindMatrices: escritor.leitor(PARADO, "MAT4") }];
  }
  const alto = Float32Array.from([0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0]);
  const targets = [
    { POSITION: escritor.leitor(alto, "VEC3") },
    { POSITION: escritor.esparso(4, [1, 2], [1, 0, 0, 1, 0, 0]) },
  ];
  const indices = escritor.leitor(Uint16Array.from([0, 1, 2, 0, 2, 3]), "SCALAR");
  json.meshes = [
    {
      primitives: [{ attributes: atributos, indices, targets, material: 0 }],
      extras: { targetNames: ["alto", "largo"] },
      weights: [0, peso],
    },
  ];
  json.materials = [{ name: "pele", doubleSided: true }];
  json.nodes = comOssos
    ? [{ children: [1, 2] }, { name: "osso" }, { mesh: 0, skin: 0 }]
    : [{ mesh: 0 }];
  const naMalha = comOssos ? 2 : 0;
  const input = escritor.leitor(Float32Array.from([0, 1, 2]), "SCALAR");
  const output = escritor.leitor(Float32Array.from([0, 0, 1, 0, 0, 0]), "SCALAR");
  json.animations = [
    {
      name: "esticar",
      channels: [{ sampler: 0, target: { node: naMalha, path: "weights" } }],
      samplers: [{ input, output }],
    },
  ];
  if (comOssos) {
    const sobe = escritor.leitor(Float32Array.from([0, 1, 0, 0, 1, 0, 0, 1, 0]), "VEC3");
    json.animations.push({
      name: "subir",
      channels: [{ sampler: 0, target: { node: 1, path: "translation" } }],
      samplers: [{ input, output: sobe }],
    });
  }
  escritor.gravar(caminho);
}
fazerModelo("recursos/cara.gltf", false);
fazerModelo("recursos/boneco.gltf", true);
fazerModelo("recursos/larga.gltf", false, 1);

const cenario = [
  criarNo("Ambiente", "Ar", { qualidade: "normal", ceu: "cor", horizonte: "#000000" }),
  criarNo("Sol", "Sol", { rot: [-40, 0, 0] }),
  criarNo("Camara", "Camara", { pos: [0, 1.5, 9], rot: [0, 0, 0] }),
];
const cara = (nome, x, props = {}) =>
  criarNo("Modelo", nome, { ficheiro: "recursos/cara.gltf", pos: [x, 0, 0], ...props });
const boneco = (nome, x, props = {}) =>
  cara(nome, x, { ficheiro: "recursos/boneco.gltf", ...props });
escreverCenas({
  caras: [...cenario, cara("Uma", -4), cara("Duas", 0), cara("Tres", 4)],
  ossos: [...cenario, boneco("Uma", -4), boneco("Duas", 0), boneco("Tres", 4)],
  linha: [
    ...cenario,
    cara("Uma", 0),
    criarNo("Animador", "Rosto", {
      inicial: "falar",
      animacoes: {
        falar: {
          duracao: 1,
          ciclo: "nao",
          pistas: [
            {
              no: "../Uma",
              prop: "formas",
              chaves: [
                { t: 0, v: {} },
                { t: 0.3, v: { alto: 1 } },
              ],
            },
          ],
        },
      },
    }),
  ],
  editor: [...cenario, cara("Uma", 0, { ficheiro: "recursos/larga.gltf" })],
  daCena: [...cenario, cara("Uma", -3, { formas: { alto: 1 } }), cara("Duas", 3)],
  sombra: [
    criarNo("Ambiente", "Ar", { qualidade: "normal" }),
    criarNo("Sol", "Sol", { rot: [-45, 0, 0] }),
    criarNo("Camara", "Camara", { pos: [0, 9, 0.01], rot: [-90, 0, 0] }),
    criarNo("Malha", "Chao", { forma: "caixa", tamanho: [20, 0.1, 20], pos: [0, -0.05, 0] }),
    cara("Uma", 0),
  ],
});

/**
 * A caixa do que não é preto, em metros no plano z = 0, entre dois x.
 * @param {object} pagina
 * @param {ReturnType<import("./imagens.mjs").lerPng>} imagem
 * @param {number} deX
 * @param {number} ateX
 */
async function caixaEntre(pagina, imagem, deX, ateX) {
  const { origem, porMetro } = await pagina.avaliar(`(() => {
    const zero = render.projetar([0, 0, 0]), um = render.projetar([1, 0, 0]);
    return { origem: [zero.x, zero.y], porMetro: um.x - zero.x };
  })()`);
  const caixa = { esquerda: Infinity, direita: -Infinity, baixo: Infinity, cima: -Infinity };
  for (let y = 0; y < imagem.altura; y++) {
    for (let x = 0; x < imagem.largura; x++) {
      const [mx, my] = [(x + 0.5 - origem[0]) / porMetro, (origem[1] - y - 0.5) / porMetro];
      if (mx < deX || mx > ateX || Math.max(...imagem.cor(x, y)) < 40) continue;
      caixa.esquerda = Math.min(caixa.esquerda, mx);
      caixa.direita = Math.max(caixa.direita, mx);
      caixa.baixo = Math.min(caixa.baixo, my);
      caixa.cima = Math.max(caixa.cima, my);
    }
  }
  return Object.fromEntries(
    Object.entries(caixa).map(([lado, metros]) => [lado, +metros.toFixed(2)]),
  );
}
const perto = (visto, certo) => Math.abs(visto - certo) < 0.05;

/** @param {string} cena */
async function provarPesos(cena) {
  const pagina = await abrirCena(cena);
  const formas = await pagina.avaliar(`no("Uma").nomesDasFormas.join()`);
  verifica("os nomes vêm do modelo", formas === "alto,largo", formas);
  await pagina.avaliar(`void (no("Uma").forma("alto", 1), no("Duas").forma("largo", 0.5))`);
  await pagina.avaliar("quadros(3)");
  const imagem = await fotografar(pagina, `formas-${cena}`);
  const [uma, duas, tres] = [
    await caixaEntre(pagina, imagem, -5.5, -2.2),
    await caixaEntre(pagina, imagem, -1.8, 2.2),
    await caixaEntre(pagina, imagem, 2.5, 6.5),
  ];
  verifica("a primeira fica com 3 m de altura", perto(uma.cima, 3) && perto(uma.direita, -3), uma);
  verifica(
    "a segunda meio metro mais larga",
    perto(duas.direita, 1.5) && perto(duas.cima, 2),
    duas,
  );
  verifica("e a terceira na mesma", perto(tres.cima, 2) && perto(tres.direita, 5), tres);
  const lotes = await pagina.avaliar(
    `new Set(["Uma", "Duas", "Tres"].map((n) => no(n).objetos[0]._lote)).size`,
  );
  verifica("as três são uma só chamada de desenho", lotes === 1, lotes);
  const erro = await pagina.avaliar(
    `(() => { try { no("Uma").forma("riso", 1); } catch (erro) { return erro.message; } })()`,
  );
  verifica("um nome errado diz os que há", /alto, largo/.test(erro), erro);
  semErros(pagina, cena);
  await pagina.fechar();
}

async function provarAnimacao() {
  const pagina = await abrirCena("caras");
  const ver = (js) => pagina.avaliar(js);
  await ver(`void no("Uma").modelo.instante("esticar", 0.5)`);
  const aMeio = await ver(`no("Uma").modelo.pesoDaForma("alto")`);
  verifica("a animação mexe as formas", perto(aMeio, 0.5), aMeio);
  await ver(`void no("Uma").forma("alto", 0.2)`);
  await ver("quadros(2)");
  const mandado = await ver(`no("Uma").modelo.pesoDaForma("alto")`);
  verifica("o que o jogo manda vale por cima", mandado === 0.2, mandado);
  await ver(`void no("Uma").forma("alto", null)`);
  await ver("quadros(2)");
  const solta = await ver(`no("Uma").modelo.pesoDaForma("alto")`);
  verifica("e com null a animação volta a mandar", perto(solta, 0.5), solta);
  await ver(
    `void no("Duas").modelo.pose("esticar", 1, { de: { nome: "esticar", tempo: 0 }, k: 0.25 })`,
  );
  await ver("quadros(2)");
  const misturada = await ver(`no("Duas").modelo.pesoDaForma("alto")`);
  verifica("a transição entre animações também as mistura", perto(misturada, 0.25), misturada);
  semErros(pagina, "caras");
  await pagina.fechar();
}

async function provarOssos() {
  const pagina = await abrirCena("ossos");
  await pagina.avaliar(`void (no("Uma").modelo.instante("subir", 1), no("Uma").forma("alto", 1))`);
  await pagina.avaliar("quadros(3)");
  const imagem = await fotografar(pagina, "formas-ossos-subir");
  const uma = await caixaEntre(pagina, imagem, -5.5, -2.2);
  verifica("ossos e formas somam-se", perto(uma.baixo, 1) && perto(uma.cima, 4), uma);
  semErros(pagina, "ossos");
  await pagina.fechar();
}

async function provarSombra() {
  const pagina = await abrirCena("sombra");
  /** Quantos pontos do chão estão à sombra. */
  const escuros = async (nome) => {
    const imagem = await fotografar(pagina, nome);
    const claro = imagem.cor(20, 20)[0];
    let quantos = 0;
    for (let y = 0; y < imagem.altura; y += 2)
      for (let x = 0; x < imagem.largura; x += 2) if (imagem.cor(x, y)[0] < claro * 0.75) quantos++;
    return quantos;
  };
  const antes = await escuros("formas-sombra-antes");
  await pagina.avaliar(`void no("Uma").forma("alto", 1)`);
  await pagina.avaliar("quadros(5)");
  const depois = await escuros("formas-sombra-depois");
  const certo = antes > 100 && Math.abs(depois / antes - 1.5) < 0.1;
  verifica("a sombra também estica: 3 m em vez de 2", certo, [antes, depois]);
  semErros(pagina, "sombra");
  await pagina.fechar();
}

async function provarNaCena() {
  const pagina = await abrirCena("daCena");
  const imagem = await fotografar(pagina, "formas-daCena");
  const [uma, duas] = [
    await caixaEntre(pagina, imagem, -5, -1),
    await caixaEntre(pagina, imagem, 1, 5),
  ];
  verifica("a cena diz o peso com que começa", perto(uma.cima, 3) && perto(duas.cima, 2), [
    uma,
    duas,
  ]);
  await pagina.avaliar(`void no("Uma").definir("formas", { largo: 1 })`);
  await pagina.avaliar("quadros(3)");
  const outra = await caixaEntre(pagina, await fotografar(pagina, "formas-daCena-2"), -5, -0.5);
  verifica("e muda-se com definir()", perto(outra.cima, 2) && perto(outra.direita, -1), outra);
  semErros(pagina, "daCena");
  await pagina.fechar();
}

function provarContas() {
  const chaves = [
    { t: 0, v: { alto: 0 } },
    { t: 1, v: { alto: 1, largo: 0.4 } },
  ];
  const aMeio = valorEm({ chaves }, 0.5);
  verifica(
    "entre duas chaves, cada forma faz o seu caminho",
    aMeio.alto === 0.5 && aMeio.largo === 0.2,
    aMeio,
  );
  const lidas = formasDoGlb(join(pasta, "recursos/cara.gltf"));
  verifica("o núcleo lê os nomes sem abrir o jogo", lidas.join() === "alto,largo", lidas);
  verifica("pesos certos passam", erroNasFormas({ alto: 0.5 }) === "");
  const erradas = [[], null, { alto: "muito" }, { alto: NaN }];
  verifica("mal feitos são recusados", erradas.every(erroNasFormas));
}

async function provarFerramentas() {
  const ficheiro = "cenas/daCena.cena.json";
  /** Muda a cena como o MCP a muda. */
  const porFormas = (formas) => {
    const { cena, marca } = Cenas.lerCena(projeto, ficheiro);
    const operacoes = [{ op: "definir", no: "Uma", props: { formas } }];
    const saber = Cenas.saberDoProjeto(projeto, ficheiro);
    const feito = Cenas.mudar(cena, operacoes, undefined, saber);
    Cenas.gravarCena(projeto, ficheiro, feito.cena, marca);
  };
  let erro = "";
  try {
    porFormas({ alto: "x" });
  } catch (recusa) {
    erro = recusa.message;
  }
  verifica("o MCP recusa um peso que não é número", /alto/.test(erro), erro);
  porFormas({ alto: 1, riso: 1 });
  const { avisos } = await verificarProjeto(projeto);
  const aviso = avisos.find(({ mensagem }) => mensagem.includes("riso"));
  verifica("o verificador diz que o modelo não a tem", !!aviso, avisos.slice(0, 3));
  porFormas({ alto: 1 });
}

async function provarLinha() {
  const pagina = await abrirCena("linha");
  await pagina.ate(`no("Uma").modelo.pesoDaForma("alto") > 0.99`, 5000);
  const peso = await pagina.avaliar(`no("Uma").modelo.pesoDaForma("alto")`);
  verifica("uma linha do tempo mexe a cara", peso > 0.99, peso);
  semErros(pagina, "linha");
  await pagina.fechar();
}

async function provarEditor() {
  const editor = await abrir(`${servidor.url}#${projeto.id}`, {
    largura: 1400,
    altura: 850,
    quadros: true,
  });
  const ver = (js) => editor.avaliar(js);
  const uma = "__oficina.E.aba?.doc?.raiz.filhos.at(-1)";
  await editor.ate("!!window.__oficina?.E.tipos && !!window.__oficina?.E.vista", 40000);
  await ver(`void __oficina.acoes.abrir("cenas/editor.cena.json")`);
  await editor.ate(`${uma}?.nome === "Uma"`, 20000);
  await ver(`void __oficina.acoes.escolher([${uma}._id])`);
  const cursor = `document.querySelector('input[aria-label="alto"]')`;
  await editor.ate(`!!${cursor}`, 10000);
  verifica("o Inspetor tem um cursor por forma", await ver(`!!${cursor}`));
  /** Escreve num campo como quem usa o teclado. */
  const mexer = (qual, valor) => `void (() => {
    const campo = ${qual};
    campo.focus();
    campo.value = "${valor}";
    campo.dispatchEvent(new Event("input", { bubbles: true }));
    campo.dispatchEvent(new Event("change", { bubbles: true }));
    campo.blur();
  })()`;
  await ver(mexer(cursor, 0.6));
  await editor.ate(`${uma}.props.formas?.alto === 0.6`, 4000);
  const escrito = await ver(`JSON.stringify(${uma}.props.formas)`);
  verifica("mexer nele escreve na cena", escrito === '{"alto":0.6}', escrito);
  const largo = `document.querySelector('input[aria-label="largo"]')`;
  const deOrigem = await ver(`${largo}.value`);
  verifica("e o peso que o ficheiro já traz", deOrigem === "1", deOrigem);
  await ver(mexer(largo, 0));
  await editor.ate(`${uma}.props.formas?.largo === 0`, 4000);
  const aZero = await ver(`JSON.stringify(${uma}.props.formas)`);
  verifica("que se pode pôr a zero", aZero === '{"alto":0.6,"largo":0}', aZero);
  await pausa(1200);
  const naVista = await editor.em(
    /\/vista\//,
    `vista.arvore.cena.obter("Uma").modelo.pesoDaForma("alto")`,
  );
  verifica("e a vista mostra logo a cara", naVista === 0.6, naVista);
  await fotografar(editor, "formas-editor");
  semErros(editor, "editor");
  await editor.fechar();
}

await correrPartes({
  contas: provarContas,
  ferramentas: provarFerramentas,
  linha: provarLinha,
  editor: provarEditor,
  pesos: () => provarPesos("caras"),
  pesosComOssos: () => provarPesos("ossos"),
  animacao: provarAnimacao,
  ossos: provarOssos,
  sombra: provarSombra,
  naCena: provarNaCena,
});
