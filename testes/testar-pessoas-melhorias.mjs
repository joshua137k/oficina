// Melhorias para personagens realistas: olhos, verniz (clearcoat), veludo (sheen), micro-poros,
// oclusão de ambiente glTF, pele por quaterniões duais (DQS), formas corretivas (formaPorOsso).
//   node Oficina/testes/testar-pessoas-melhorias.mjs [-]
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  abrirCena,
  correrPartes,
  criarNo,
  escreverCenas,
  pasta,
  semErros,
  verifica,
} from "./jogo-de-prova.mjs";
import {
  definicoesDePessoa,
  opcoesDoFicheiro,
} from "../motores/GameEngine/motor/r3d/pessoas.js";
import { partesDePessoas } from "../motores/GameEngine/motor/r3d/pessoas-glsl.js";
import { Modelo } from "../motores/GameEngine/motor/r3d/modelo.js";
import { quatEuler } from "../motores/GameEngine/motor/core/mat.js";
import { esfera } from "../motores/GameEngine/motor/r3d/malhas.js";
import { cenario, DO_LADO, fazerModelo } from "./pessoas/comum.mjs";

const gravar = (caminho, dados) => writeFileSync(join(pasta, caminho), dados);

// Cria um glTF mínimo com esqueleto (2 ossos: base + antebraço) e tubo simples para testar PELE_DUPLA.
function fazerTuboComEsqueleto() {
  const segs = 12;
  const aneis = 9;
  const pos = [];
  const norm = [];
  const uv = [];
  const ossos = [];
  const pesos = [];
  const idx = [];
  for (let a = 0; a <= aneis; a++) {
    const t = a / aneis;
    const y = (t - 0.5) * 1.6;
    const w1 = Math.max(0, Math.min(1, t));
    const w0 = 1 - w1;
    for (let s = 0; s <= segs; s++) {
      const ang = (s / segs) * Math.PI * 2;
      const cx = Math.cos(ang);
      const cz = Math.sin(ang);
      pos.push(cx * 0.16, y, cz * 0.16);
      norm.push(cx, 0, cz);
      uv.push(s / segs, t);
      ossos.push(0, 1, 0, 0);
      pesos.push(w0, w1, 0, 0);
    }
  }
  const stride = segs + 1;
  for (let a = 0; a < aneis; a++) {
    for (let s = 0; s < segs; s++) {
      const i0 = a * stride + s;
      const i1 = i0 + 1;
      const i2 = i0 + stride;
      const i3 = i2 + 1;
      idx.push(i0, i2, i1, i1, i2, i3);
    }
  }
  const posA = new Float32Array(pos);
  const normA = new Float32Array(norm);
  const uvA = new Float32Array(uv);
  const ossA = new Uint16Array(ossos);
  const pesA = new Float32Array(pesos);
  const idxA = new Uint32Array(idx);
  // Duas matrizes inversas identidade (4x4 column-major)
  const ibm = new Float32Array(32);
  ibm[0] = ibm[5] = ibm[10] = ibm[15] = 1;
  ibm[16] = ibm[21] = ibm[26] = ibm[31] = 1;

  const listas = [posA, normA, uvA, ossA, pesA, idxA, ibm];
  const buffers = listas.map(({ buffer, byteLength }) => ({
    byteLength,
    uri: `data:application/octet-stream;base64,${Buffer.from(buffer).toString("base64")}`,
  }));
  const compTypes = [5126, 5126, 5126, 5123, 5126, 5125, 5126];
  const types = ["VEC3", "VEC3", "VEC2", "VEC4", "VEC4", "SCALAR", "MAT4"];
  const counts = [
    posA.length / 3,
    normA.length / 3,
    uvA.length / 2,
    ossA.length / 4,
    pesA.length / 4,
    idxA.length,
    2,
  ];
  return JSON.stringify({
    asset: { version: "2.0" },
    scenes: [{ nodes: [0, 2] }],
    nodes: [
      { name: "ombro", children: [1], translation: [0, -0.8, 0] },
      { name: "pulso", translation: [0, 1.6, 0] },
      { name: "Tubo", mesh: 0, skin: 0 },
    ],
    skins: [{ joints: [0, 1], inverseBindMatrices: 6 }],
    meshes: [
      {
        primitives: [
          {
            attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2, JOINTS_0: 3, WEIGHTS_0: 4 },
            indices: 5,
            material: 0,
          },
        ],
      },
    ],
    accessors: listas.map((_, i) => ({
      bufferView: i,
      componentType: compTypes[i],
      count: counts[i],
      type: types[i],
    })),
    bufferViews: buffers.map(({ byteLength }, buffer) => ({ buffer, byteLength })),
    buffers,
    materials: [
      {
        name: "pele__Braco",
        pbrMetallicRoughness: {
          baseColorFactor: [0.75, 0.55, 0.45, 1],
          metallicFactor: 0,
          roughnessFactor: 0.55,
        },
        extensions: {
          KHR_materials_clearcoat: { clearcoatFactor: 0.4, clearcoatRoughnessFactor: 0.2 },
          KHR_materials_sheen: { sheenColorFactor: [0.3, 0.15, 0.1], sheenRoughnessFactor: 0.6 },
        },
      },
    ],
  });
}

// Cria um glTF com olho, verniz e veludo.
const bola = esfera(0.4, 32, 24);
gravar(
  "recursos/olho.gltf",
  fazerModelo(bola, {
    name: "eye__Esquerdo",
    pbrMetallicRoughness: {
      baseColorFactor: [0.88, 0.9, 0.92, 1],
      metallicFactor: 0,
      roughnessFactor: 0.15,
    },
  }),
);
gravar(
  "recursos/veludo.gltf",
  fazerModelo(bola, {
    name: "Roupa_Veludo",
    pbrMetallicRoughness: {
      baseColorFactor: [0.5, 0.1, 0.15, 1],
      metallicFactor: 0,
      roughnessFactor: 0.85,
    },
    extensions: {
      KHR_materials_sheen: { sheenColorFactor: [0.9, 0.4, 0.5], sheenRoughnessFactor: 0.45 },
      KHR_materials_clearcoat: { clearcoatFactor: 0.25, clearcoatRoughnessFactor: 0.15 },
    },
  }),
);
gravar("recursos/braco.gltf", fazerTuboComEsqueleto());

// PNG 1x1 preto (oclusão = 0) para testar occlusionTexture no glTF.
const AO_PRETO_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const gltfAo = JSON.parse(
  fazerModelo(bola, {
    name: "ParedaoAO",
    pbrMetallicRoughness: { baseColorFactor: [0.8, 0.8, 0.8, 1], metallicFactor: 0, roughnessFactor: 0.8 },
    occlusionTexture: { index: 0, strength: 1 },
  }),
);
gltfAo.images = [{ uri: AO_PRETO_URI }];
gltfAo.textures = [{ source: 0 }];
gravar("recursos/ao.gltf", JSON.stringify(gltfAo));

escreverCenas({
  tudo: [
    ...cenario("ultra", DO_LADO, { area: 8 }),
    criarNo("Modelo", "Olho", { ficheiro: "recursos/olho.gltf", realista: true, pos: [-1.2, 0, 0] }),
    criarNo("Modelo", "Veludo", { ficheiro: "recursos/veludo.gltf", realista: true, pos: [0, 0, 0] }),
    criarNo("Modelo", "BracoDQS", {
      ficheiro: "recursos/braco.gltf",
      realista: true,
      peleDupla: true,
      pos: [1.1, 0, 0],
    }),
    criarNo("Modelo", "BracoLBS", {
      ficheiro: "recursos/braco.gltf",
      realista: true,
      peleDupla: false,
      pos: [1.8, 0, 0],
    }),
    criarNo("Modelo", "ComAO", {
      ficheiro: "recursos/ao.gltf",
      mapas: true,
      pos: [0, 0.85, 0],
    }),
  ],
});

// 2) Testes puros de formaPorOsso (Node)
function testarFormaPorOsso() {
  console.log("\nformaPorOsso (Modelo)");
  const qRest = quatEuler(0, 0, Math.PI / 6); // 30° de repouso
  const fakeGltf = {
    nos: [
      { nome: "base", pai: -1, t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] },
      { nome: "cotovelo", pai: 0, t: [0, 1, 0], r: [...qRest], s: [1, 1, 1], formas: { nomes: ["dobrado"], de: 0, pesos: [0] } },
    ],
    ordem: [0, 1],
    peles: [],
    animacoes: {},
    formas: ["dobrado"],
    totalDeFormas: 1,
  };
  const m = new Modelo(null, fakeGltf, []);
  m.formaPorOsso("dobrado", "cotovelo", 0, 120);

  // Na pose de repouso (30°), o ângulo relativo deve ser 0° → peso 0
  m.atualizar();
  verifica("em repouso (com qRest 30°), peso é 0", Math.abs(m.pesoDaForma("dobrado")) < 0.01, m.pesoDaForma("dobrado"));

  // Rodar +60° relativo (para 90°) e testar atualização via _atualizar() diretamente
  const q60 = quatEuler(0, 0, Math.PI / 6 + Math.PI / 3);
  const fakeAnim = {
    duracao: 1,
    canais: [{ no: 1, alvo: "r", tempos: new Float32Array([0, 1]), valores: new Float32Array([...q60, ...q60]) }],
  };
  m.juntarAnimacao("dobra60", fakeAnim);
  m.tocar("dobra60", { ciclo: true, fade: 0 });
  m._atualizar();
  verifica("a 60° relativos em _atualizar(), peso ≈ 0.5", Math.abs(m.pesoDaForma("dobrado") - 0.5) < 0.02, m.pesoDaForma("dobrado"));

  // Rodar +120° relativo → peso 1
  const q120 = quatEuler(0, 0, Math.PI / 6 + (2 * Math.PI) / 3);
  m.juntarAnimacao("dobra120", {
    duracao: 1,
    canais: [{ no: 1, alvo: "r", tempos: new Float32Array([0, 1]), valores: new Float32Array([...q120, ...q120]) }],
  });
  m.tocar("dobra120", { ciclo: true, fade: 0 });
  m._atualizar();
  verifica("a 120° relativos, peso ≈ 1.0", Math.abs(m.pesoDaForma("dobrado") - 1) < 0.02, m.pesoDaForma("dobrado"));

  // Override manual vence, null devolve à corretiva
  m.forma("dobrado", 0.25);
  m._atualizar();
  verifica("override manual vence sobre corretiva", Math.abs(m.pesoDaForma("dobrado") - 0.25) < 0.001);
  m.forma("dobrado", null);
  m._atualizar();
  verifica("null devolve controlo à corretiva", Math.abs(m.pesoDaForma("dobrado") - 1) < 0.02);
}

// 3) Testes puros de opcoesDoFicheiro / definicoesDePessoa / partesDePessoas
function testarShadersDePessoa() {
  console.log("\nshaders de pessoa (olho, verniz, veludo, pele poros)");
  const optOlho = opcoesDoFicheiro({ nome: "eye__Left", corte: 0 }, true);
  verifica("eye__ deteta tipo olho", optOlho?.tipo === "olho", optOlho);
  const optOlhoPt = opcoesDoFicheiro({ nome: "Olho__Direito", corte: 0 }, true);
  verifica("Olho__ deteta tipo olho (case-insensitive)", optOlhoPt?.tipo === "olho", optOlhoPt);
  const optEb = opcoesDoFicheiro({ nome: "Eyeball", corte: 0 }, true);
  verifica("Eyeball deteta tipo olho", optEb?.tipo === "olho", optEb);

  const optVerniz = opcoesDoFicheiro(
    { nome: "Couro", corte: 0, verniz: 0.7, vernizRugosidade: 0.12, veludoCor: [0.5, 0.2, 0.2], veludoRugosidade: 0.4 },
    true,
  );
  verifica("opcoesDoFicheiro lê verniz e veludo", optVerniz?.verniz === 0.7 && optVerniz?.veludoCor?.[0] === 0.5, optVerniz);

  const us = {};
  const defs = definicoesDePessoa(
    { tipo: "pele", poros: 0.5, penugem: 0.08, verniz: 0.6, veludoCor: [0.4, 0.1, 0.1] },
    (k, v) => (us[k] = v),
    (x) => x,
    () => null,
  );
  verifica("pele + verniz + veludo combinam definições", defs.includes("PELE") && defs.includes("VERNIZ") && defs.includes("VELUDO"), defs);
  verifica("uPeleMais é vec4 com poros e penugem", us.uPeleMais?.length === 4 && us.uPeleMais[2] === 0.5 && us.uPeleMais[3] === 0.08, us.uPeleMais);

  const parte = partesDePessoas(["PELE", "REFLEXO", "VERNIZ", "VELUDO"]);
  verifica(
    "partesDePessoas concatena sem sobrescrever",
    parte.valores.includes("uReflexo") &&
      parte.valores.includes("uVerniz") &&
      parte.valores.includes("uVeludo") &&
      parte.reflexo.includes("specV_") &&
      parte.reflexo.includes("charlie_") &&
      parte.preparar.includes("peleLisa_"),
  );
}

// 4) Teste real WebGL2 no Chrome
async function testarWebGL2() {
  const pagina = await abrirCena("tudo");
  // Roda o pulso 120° nos dois braços (DQS e LBS) e avança alguns fotogramas para o Tecido atualizar
  await pagina.avaliar(`(async () => {
    const q120 = [0, Math.sin(Math.PI / 3), 0, Math.cos(Math.PI / 3)];
    for (const nome of ["BracoDQS", "BracoLBS"]) {
      const m = no(nome).modelo;
      m.juntarAnimacao("torcer", {
        duracao: 1,
        canais: [{ no: 1, alvo: "r", tempos: new Float32Array([0, 1]), valores: new Float32Array([...q120, ...q120]) }],
      });
      m.tocar("torcer", { ciclo: true });
      m.atualizar();
    }
    // Testa material com PELE + poros + VERNIZ + VELUDO tudo junto
    const matComb = render.material({
      cor: "#d4a48c",
      tipo: "pele",
      poros: 0.7,
      penugem: 0.1,
      verniz: 0.5,
      vernizRugosidade: 0.2,
      veludoCor: [0.5, 0.15, 0.15],
      veludoRugosidade: 0.5,
    });
    render.criar(render.malha.esfera(0.25, 16, 12), matComb, { pos: [-1.8, 0.8, 0] });
    // Espera compilar tudo e rodar vários passos de Tecido com malhaViva
    do await quadros(4); while (render._aCompilar || render._variante !== render._varianteCerta());
    await quadros(10);
  })()`);

  const info = await pagina.avaliar(`(() => {
    const dqs = no("BracoDQS").modelo;
    const lbs = no("BracoLBS").modelo;
    return {
      dqsTemDefine: dqs._partes[0].obj._lote.material.defines.includes("PELE_DUPLA"),
      lbsSemDefine: !lbs._partes[0].obj._lote.material.defines.includes("PELE_DUPLA"),
      aoTemDefine: no("ComAO").modelo._partes[0].obj._lote.material.defines.includes("OCLUSAO"),
      olhoTemPessoa: no("Olho").modelo._partes[0].obj._lote.material.pessoa?.includes("OLHO") ?? false,
      veludoTemDefines:
        (no("Veludo").modelo._partes[0].obj._lote.material.pessoa?.includes("VELUDO") ?? false) &&
        (no("Veludo").modelo._partes[0].obj._lote.material.pessoa?.includes("VERNIZ") ?? false),
    };
  })()`);
  verifica("BracoDQS compilou com PELE_DUPLA e BracoLBS sem", info.dqsTemDefine && info.lbsSemDefine, info);
  verifica("ComAO compilou com OCLUSAO", info.aoTemDefine, info);
  verifica("Olho ativou shader OLHO", info.olhoTemPessoa, info);
  verifica("Veludo ativou VELUDO + VERNIZ", info.veludoTemDefines, info);
  semErros(pagina, "tudo (WebGL2: olho, verniz, veludo, poros, DQS, AO)");
  await pagina.fechar();
}

testarFormaPorOsso();
testarShadersDePessoa();
await correrPartes({ webgl2: testarWebGL2 });
