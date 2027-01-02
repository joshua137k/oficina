// Prova integrada das 4 melhorias 3D da Oficina:
//   1. Física nativa (Rapier 3D e 2D): varredura e sobreposição (incluindo malhas, cápsulas, rotação e Guiao.fisica)
//   2. KHR_materials_unlit (semLuz) e ordenação de transparentes de trás para a frente (lotes e instâncias)
//   3. Shader warmup (Pos + materiais + sombras), redução de variantes e compilação não-bloqueante
//   4. Compressão KTX2 (BasisU), Draco (KHR_draco_mesh_compression), meshopt (EXT_meshopt_compression) e quantização
// Uso: node testes/testar-3d-melhorias.mjs
import http from "node:http";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { molde } from "../programa/nucleo/semear.mjs";
import { Fisica } from "../motores/GameEngine/motor/core/fisica.js";
import { Guiao } from "../motores/GameEngine/motor/cena/guiao.js";
import { fazerGlb, partirGlb } from "../programa/nucleo/glb.mjs";
import { comprimirGlbMeshopt } from "../programa/nucleo/otimizar-export.mjs";
import { modulosUsados } from "../motores/GameEngine/ferramentas/partilhado.mjs";
import { acharBlender } from "../motores/GameEngine/ferramentas/blender/blender.mjs";

const { abrir, fechar } = await import("../programa/nucleo/ver.mjs");
const MOTOR = fileURLToPath(new URL("../motores/GameEngine/", import.meta.url));
const ROBO = fileURLToPath(new URL("../motores/GameEngine/exemplos/blender/robo.glb", import.meta.url));

let certos = 0;
let falhados = 0;

/**
 * Regista o resultado de uma verificação.
 * @param {string} nome
 * @param {boolean} passou
 * @param {unknown} [visto]
 */
function verifica(nome, passou, visto) {
  if (passou) certos++;
  else falhados++;
  console.log(passou ? `  certo  ${nome}` : `FALHOU   ${nome}  ${JSON.stringify(visto)}`);
}

/** Escreve bits pouco a pouco num Buffer (LSB first), para montar blocos UASTC válidos. */
function escreverBits(buf, bitOff, valor, nBits) {
  for (let i = 0; i < nBits; i++) {
    if ((valor >> i) & 1) buf[(bitOff + i) >> 3] |= 1 << ((bitOff + i) & 7);
  }
}

/** Constrói um ficheiro KTX2 UASTC real (modo 8: cor sólida RGBA) com mipmaps completos ou 1 nível. */
function criarKtx2Uastc(r, g, b, a, lado = 64, apenasUmNivel = false) {
  const niveis = [];
  for (let w = lado; w >= 1; w >>= 1) {
    const bx = Math.ceil(w / 4);
    const buf = Buffer.alloc(bx * bx * 16);
    for (let i = 0; i < bx * bx; i++) {
      const bit0 = i * 16 * 8;
      escreverBits(buf, bit0, 0x17, 5);
      escreverBits(buf, bit0 + 5, r, 8);
      escreverBits(buf, bit0 + 13, g, 8);
      escreverBits(buf, bit0 + 21, b, 8);
      escreverBits(buf, bit0 + 29, a, 8);
    }
    niveis.push(buf);
    if (apenasUmNivel || w <= 4) break;
  }
  const dfd = Buffer.alloc(44);
  dfd.writeUInt32LE(44, 0);
  dfd.writeUInt16LE(2, 8);
  dfd.writeUInt16LE(40, 10);
  dfd[12] = 166;
  dfd[13] = 1;
  dfd[14] = 2;
  dfd[16] = 3;
  dfd[17] = 3;
  dfd[20] = 16;
  dfd[30] = 127;
  dfd[31] = 3;
  dfd.writeUInt32LE(0xffffffff, 40);

  const dfdOffset = 80 + niveis.length * 24;
  let cursor = (dfdOffset + dfd.length + 15) & ~15;
  const posicoes = new Array(niveis.length);
  for (let i = niveis.length - 1; i >= 0; i--) {
    posicoes[i] = cursor;
    cursor = (cursor + niveis[i].length + 15) & ~15;
  }
  const out = Buffer.alloc(cursor);
  Buffer.from([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]).copy(out, 0);
  out.writeUInt32LE(0, 12);
  out.writeUInt32LE(1, 16);
  out.writeUInt32LE(lado, 20);
  out.writeUInt32LE(lado, 24);
  out.writeUInt32LE(1, 36);
  out.writeUInt32LE(niveis.length, 40);
  out.writeUInt32LE(0, 44);
  out.writeUInt32LE(dfdOffset, 48);
  out.writeUInt32LE(dfd.length, 52);
  for (let i = 0; i < niveis.length; i++) {
    const base = 80 + i * 24;
    out.writeBigUInt64LE(BigInt(posicoes[i]), base);
    out.writeBigUInt64LE(BigInt(niveis[i].length), base + 8);
    out.writeBigUInt64LE(BigInt(niveis[i].length), base + 16);
    niveis[i].copy(out, posicoes[i]);
  }
  dfd.copy(out, dfdOffset);
  return out;
}

/** Constrói um .glb simples com 1 quadrado (2 triângulos), material opcional e textura KTX2 opcional. */
function criarGlbQuadrado({ unlit = false, cor = [1, 1, 1, 1], ktx2 = null, quantizado = false } = {}) {
  const partes = [];
  const bvs = [];
  const accs = [];
  const juntarBv = (buf) => {
    const off = partes.reduce((s, b) => s + b.length, 0);
    const pad = (-buf.length) & 3;
    partes.push(buf, Buffer.alloc(pad));
    bvs.push({ buffer: 0, byteOffset: off, byteLength: buf.length });
    return bvs.length - 1;
  };
  let bvPos;
  let bvNorm;
  let bvUv;
  if (quantizado) {
    const pos16 = new Int16Array([
      -32767, -32767, 0,
      32767, -32767, 0,
      32767, 32767, 0,
      -32767, 32767, 0,
    ]);
    const norm8 = new Int8Array([0, 0, 127, 0, 0, 127, 0, 0, 127, 0, 0, 127]);
    const uv16 = new Uint16Array([0, 65535, 65535, 65535, 65535, 0, 0, 0]);
    bvPos = juntarBv(Buffer.from(pos16.buffer));
    bvNorm = juntarBv(Buffer.from(norm8.buffer));
    bvUv = juntarBv(Buffer.from(uv16.buffer));
    accs.push({ bufferView: bvPos, componentType: 5122, normalized: true, count: 4, type: "VEC3" });
    accs.push({ bufferView: bvNorm, componentType: 5120, normalized: true, count: 4, type: "VEC3" });
    accs.push({ bufferView: bvUv, componentType: 5123, normalized: true, count: 4, type: "VEC2" });
  } else {
    const pos = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);
    const norm = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
    const uv = new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]);
    bvPos = juntarBv(Buffer.from(pos.buffer));
    bvNorm = juntarBv(Buffer.from(norm.buffer));
    bvUv = juntarBv(Buffer.from(uv.buffer));
    accs.push({ bufferView: bvPos, componentType: 5126, count: 4, type: "VEC3" });
    accs.push({ bufferView: bvNorm, componentType: 5126, count: 4, type: "VEC3" });
    accs.push({ bufferView: bvUv, componentType: 5126, count: 4, type: "VEC2" });
  }
  const idx = new Uint16Array([0, 1, 2, 0, 2, 3]);
  const bvIdx = juntarBv(Buffer.from(idx.buffer));
  accs.push({ bufferView: bvIdx, componentType: 5123, count: 6, type: "SCALAR" });

  const json = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: "Quad", mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: [
      {
        name: unlit ? "SemLuz" : "Pbr",
        pbrMetallicRoughness: { baseColorFactor: cor, metallicFactor: 0, roughnessFactor: 1 },
        doubleSided: true,
        ...(unlit ? { extensions: { KHR_materials_unlit: {} } } : {}),
      },
    ],
    accessors: accs,
    bufferViews: bvs,
    buffers: [{ byteLength: 0 }],
    extensionsUsed: [],
    extensionsRequired: [],
  };
  if (unlit) json.extensionsUsed.push("KHR_materials_unlit");
  if (quantizado) {
    json.extensionsUsed.push("KHR_mesh_quantization");
    json.extensionsRequired.push("KHR_mesh_quantization");
  }
  if (ktx2) {
    const bvImg = juntarBv(ktx2);
    json.images = [{ bufferView: bvImg, mimeType: "image/ktx2" }];
    json.textures = [{ extensions: { KHR_texture_basisu: { source: 0 } } }];
    json.materials[0].pbrMetallicRoughness.baseColorTexture = { index: 0 };
    json.extensionsUsed.push("KHR_texture_basisu");
    json.extensionsRequired.push("KHR_texture_basisu");
  }
  if (!json.extensionsUsed.length) delete json.extensionsUsed;
  if (!json.extensionsRequired.length) delete json.extensionsRequired;
  const bin = Buffer.concat(partes);
  json.buffers[0].byteLength = bin.length;
  return fazerGlb(json, bin);
}

/** Exporta um cubo com compressão Draco real usando o Blender instalado no PC. */
function criarGlbDraco(pastaTmp) {
  const saida = join(pastaTmp, "draco.glb");
  const script = join(pastaTmp, "exportar_draco.py");
  writeFileSync(
    script,
    [
      "import bpy",
      "bpy.ops.wm.read_factory_settings(use_empty=True)",
      "bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=1.0)",
      `bpy.ops.export_scene.gltf(filepath=r'${saida}', export_format='GLB', export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6)`,
    ].join("\n"),
  );
  const exe = acharBlender();
  const r = spawnSync(exe, ["--background", "--python", script], { encoding: "utf8", timeout: 60000 });
  if (r.status !== 0 || !existsSync(saida)) {
    throw new Error("Blender falhou ao exportar Draco: " + (r.stderr || r.stdout).slice(-300));
  }
  return readFileSync(saida);
}

// ============================================================================
// 1. FÍSICA NATIVA 3D & 2D (VARREDURA + SOBREPOSIÇÃO + GUIAO.FISICA)
// ============================================================================
console.log("\n1. Física nativa (Rapier 3D e 2D): varredura e sobreposição");
{
  const carregarRust = async (tipo) => {
    const { pasta } = await molde(tipo);
    const mod = await import(pathToFileURL(join(pasta, "backoffice.js")).href);
    await mod.default({ module_or_path: readFileSync(join(pasta, "backoffice_bg.wasm")) });
    return mod;
  };
  const rust3d = await carregarRust("3d");
  const rust2d = await carregarRust("2d");

  const f3 = new Fisica(rust3d, { d3: true, gravidade: [0, -20, 0] });
  verifica("Mundo3D expõe sobrepoem_forma e varrer_forma em WASM", typeof f3.w.sobrepoem_forma === "function" && typeof f3.w.varrer_forma === "function");

  // Malha de parede em z = -3, cobrindo x em [-4, 4] e y em [0, 4]
  const parede = f3.criarMalha({
    vertices: new Float32Array([-4, 0, -3, 4, 0, -3, 4, 4, -3, -4, 4, -3]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    dados: { nome: "ParedeMalha" },
  });
  const inimigo = f3.criar({ tipo: "fixo", forma: "capsula", pos: [0, 1, -6], raio: 0.4, altura: 1.8, dados: { nome: "Inimigo" } });
  inimigo.camadas("inimigos", []);
  const sensor = f3.criar({ tipo: "fixo", forma: "bola", pos: [0, 1, -1.5], raio: 0.5, sensor: true, dados: { nome: "Sensor" } });
  const caixaRodada = f3.criar({ tipo: "fixo", forma: "caixa", pos: [10, 1, 0], tamanho: [2, 2, 2], rotacao: [0, Math.PI / 4, 0], dados: { nome: "CaixaRodada" } });
  const desligado = f3.criar({ tipo: "fixo", forma: "bola", pos: [-10, 1, 0], raio: 1, dados: { nome: "Desligado" } });
  desligado.semChoques();
  f3._passo(1 / 60);

  // Sobreposição contra MALHA (antes era ignorada!)
  const sobMalha = f3.sobrepoemEsfera([0, 2, -2.7], 0.5);
  verifica("sobrepoemEsfera deteta malha de triângulos (criarMalha)", sobMalha.some((h) => h.corpo === parede), sobMalha.map((h) => h.no?.nome));

  // Sobreposição contra caixa rodada (canto)
  const sobRodada = f3.sobrepoemCaixa([11.35, 1, 0], [0.5, 0.5, 0.5]);
  verifica("sobrepoemCaixa deteta caixa rodada nos cantos", sobRodada.some((h) => h.corpo === caixaRodada), sobRodada.map((h) => h.no?.nome));

  // Filtro sensores e camadas e semChoques
  const sobComSensor = f3.sobrepoemEsfera([0, 1, -1.5], 0.6, { sensores: true });
  const sobSemSensor = f3.sobrepoemEsfera([0, 1, -1.5], 0.6, { sensores: false });
  verifica("sobrepoemEsfera respeita sensores: true / false", sobComSensor.some((h) => h.corpo === sensor) && !sobSemSensor.some((h) => h.corpo === sensor));

  const sobApenas = f3.sobrepoemEsfera([0, 1, -6], 1, { apenas: ["inimigos"] });
  const sobAtravessa = f3.sobrepoemEsfera([0, 1, -6], 1, { atravessa: ["inimigos"] });
  verifica("sobrepoemEsfera respeita apenas e atravessa", sobApenas.length === 1 && sobApenas[0].corpo === inimigo && sobAtravessa.length === 0);

  const sobDesligado = f3.sobrepoemEsfera([-10, 1, 0], 1.5);
  verifica("sobrepoemEsfera ignora corpos com semChoques()", sobDesligado.length === 0, sobDesligado);

  // Varredura de esfera fora da linha central contra malha (x = 4.35, raio = 0.5 -> centro falha a parede mas a borda bate!)
  const varrBorda = f3.varrerEsfera([4.35, 2, 0], [4.35, 2, -6], 0.5);
  verifica("varrerEsfera deteta borda da malha fora da linha central", varrBorda?.corpo === parede && varrBorda.distancia > 2.0 && varrBorda.distancia < 3.0, varrBorda);

  // Varredura de cápsula (novo!) e cilindro (novo!) e todos: true
  const varrCap = f3.varrerCapsula([0, 1, 0], [0, 1, -8], 0.4, 1.8, { todos: true });
  verifica("varrerCapsula com todos: true devolve parede e inimigo por ordem", varrCap.length === 2 && varrCap[0].corpo === parede && varrCap[1].corpo === inimigo, varrCap.map((h) => [h.no?.nome, h.distancia]));

  const varrCil = f3.varrerCilindro([0, 1, 0], [0, 1, -8], 0.4, 1.8, { ignorar: parede });
  verifica("varrerCilindro com ignorar atravessa a parede e acerta no inimigo", varrCil?.corpo === inimigo, varrCil);

  // Varredura de distância zero (de === ate) devolve distancia === 0
  const varrZero3 = f3.varrerEsfera([0, 1, -6], [0, 1, -6], 1.0);
  const varrZero3Todos = f3.varrerEsfera([0, 1, -6], [0, 1, -6], 1.0, { todos: true });
  verifica("3D varrerEsfera de distância zero devolve distancia === 0", varrZero3?.corpo === inimigo && varrZero3.distancia === 0 && varrZero3Todos.length >= 1 && varrZero3Todos[0].distancia === 0, { um: varrZero3, todos: varrZero3Todos });

  // 2D nativo Rapier2D
  const f2 = new Fisica(rust2d, { d3: false, gravidade: [0, -25] });
  verifica("Mundo2D expõe sobrepoem_forma e varrer_forma em WASM", typeof f2.w.sobrepoem_forma === "function" && typeof f2.w.varrer_forma === "function");
  const bloco2d = f2.criar({ tipo: "fixo", forma: "caixa", pos: [5, 0], tamanho: [2, 2], dados: { nome: "Bloco2D" } });
  const alvo2d = f2.criar({ tipo: "fixo", forma: "bola", pos: [10, 0], raio: 0.6, dados: { nome: "Alvo2D" } });
  alvo2d.camadas("inimigos", []);
  f2._passo(1 / 60);

  const sob2d = f2.sobrepoemCirculo([5, 0], 1.2);
  verifica("2D sobrepoemCirculo encontra corpo", sob2d.some((h) => h.corpo === bloco2d));
  const varr2d = f2.varrerCirculo([0, 0], [12, 0], 0.5, { todos: true });
  verifica("2D varrerCirculo com todos: true ordena Bloco2D e Alvo2D", varr2d.length === 2 && varr2d[0].corpo === bloco2d && varr2d[1].corpo === alvo2d, varr2d.map((h) => [h.no?.nome, h.distancia]));
  const varr2dCap = f2.varrerCapsula([0, 0], [12, 0], 0.4, 1.6, { apenas: ["inimigos"] });
  verifica("2D varrerCapsula com apenas: ['inimigos'] passa pelo bloco e acerta no Alvo2D", varr2dCap?.corpo === alvo2d, varr2dCap);
  const varrZero2 = f2.varrerCirculo([5, 0], [5, 0], 1.2);
  verifica("2D varrerCirculo de distância zero devolve distancia === 0", varrZero2?.corpo === bloco2d && varrZero2.distancia === 0, varrZero2);

  // Guiao.fisica
  const guiaoFake = new Guiao({ arvore: { jogo: { fisica: f3 } } });
  verifica("Guiao expõe this.fisica diretamente para guiões", guiaoFake.fisica === f3);
}

// ============================================================================
// PREPARAR FIXTURES BINÁRIOS E SERVIDOR HTTP PARA TESTES EM CHROME WEBGL2
// ============================================================================
const tmp = mkdtempSync(join(tmpdir(), "oficina-3d-melhorias-"));
const roboOriginal = readFileSync(ROBO);
const roboMeshopt = await comprimirGlbMeshopt(roboOriginal);
verifica(
  "comprimirGlbMeshopt reduz o tamanho de robo.glb com EXT_meshopt_compression",
  !!roboMeshopt && roboMeshopt.length < roboOriginal.length * 0.95 && partirGlb(roboMeshopt).json.extensionsRequired?.includes("EXT_meshopt_compression"),
  { antes: roboOriginal.length, depois: roboMeshopt?.length },
);

const ktx2Verde = criarKtx2Uastc(40, 220, 80, 255, 64);
const ktx2NaoMul4 = criarKtx2Uastc(40, 220, 80, 255, 50, true);
const glbUnlit = criarGlbQuadrado({ unlit: true, cor: [0.9, 0.1, 0.1, 1] });
const glbPbr = criarGlbQuadrado({ unlit: false, cor: [0.9, 0.1, 0.1, 1] });
const glbKtx2Unlit = criarGlbQuadrado({ unlit: true, cor: [1, 1, 1, 1], ktx2: ktx2Verde });
const glbKtx2NaoMul4 = criarGlbQuadrado({ unlit: true, cor: [1, 1, 1, 1], ktx2: ktx2NaoMul4 });
const glbQuantizado = criarGlbQuadrado({ unlit: true, cor: [0.1, 0.4, 0.95, 1], quantizado: true });
const glbDraco = criarGlbDraco(tmp);
verifica(
  "Blender exportou .glb real com KHR_draco_mesh_compression",
  !!partirGlb(glbDraco).json.extensionsRequired?.includes("KHR_draco_mesh_compression"),
);

// Verificar deteção inteligente de módulos opcionais na exportação
{
  const pSimples = join(tmp, "proj-simples");
  const pComprimido = join(tmp, "proj-comp");
  mkdirSync(join(pSimples, "recursos"), { recursive: true });
  mkdirSync(join(pComprimido, "recursos"), { recursive: true });
  writeFileSync(join(pSimples, "recursos/normal.glb"), glbUnlit);
  writeFileSync(join(pComprimido, "recursos/meshopt.glb"), roboMeshopt);
  verifica("modulosUsados omite descodificadores num projeto sem compressão", !modulosUsados(pSimples).includes("descodificadores"));
  verifica("modulosUsados inclui descodificadores num projeto com .glb comprimido", modulosUsados(pComprimido).includes("descodificadores"));
}

const FIXTURES = {
  "/f/robo-orig.glb": { dados: roboOriginal, tipo: "model/gltf-binary" },
  "/f/robo-meshopt.glb": { dados: roboMeshopt, tipo: "model/gltf-binary" },
  "/f/unlit.glb": { dados: glbUnlit, tipo: "model/gltf-binary" },
  "/f/pbr.glb": { dados: glbPbr, tipo: "model/gltf-binary" },
  "/f/ktx2-unlit.glb": { dados: glbKtx2Unlit, tipo: "model/gltf-binary" },
  "/f/ktx2-50.glb": { dados: glbKtx2NaoMul4, tipo: "model/gltf-binary" },
  "/f/quantizado.glb": { dados: glbQuantizado, tipo: "model/gltf-binary" },
  "/f/draco.glb": { dados: glbDraco, tipo: "model/gltf-binary" },
  "/f/verde.ktx2": { dados: ktx2Verde, tipo: "image/ktx2" },
};
const TIPOS = {
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".wasm": "application/wasm",
  ".ktx2": "image/ktx2",
  ".glb": "model/gltf-binary",
};
const PAGINA =
  "<!doctype html><link rel=icon href='data:,'><body style='margin:0'><canvas width=256 height=256></canvas>";

const servidor = http
  .createServer((pedido, resposta) => {
    const caminho = pedido.url.split("?")[0];
    if (caminho === "/") {
      resposta.writeHead(200, { "content-type": "text/html" });
      return resposta.end(PAGINA);
    }
    if (FIXTURES[caminho]) {
      resposta.writeHead(200, { "content-type": FIXTURES[caminho].tipo });
      return resposta.end(FIXTURES[caminho].dados);
    }
    const ficheiro = join(MOTOR, caminho);
    if (!caminho.startsWith("/motor/") || !existsSync(ficheiro)) {
      resposta.writeHead(404);
      return resposta.end();
    }
    resposta.writeHead(200, { "content-type": TIPOS[extname(ficheiro)] ?? "application/octet-stream" });
    resposta.end(readFileSync(ficheiro));
  })
  .listen(0, "127.0.0.1");
await new Promise((pronto) => servidor.on("listening", pronto));

const BASE_JS = `
  const P = WebGL2RenderingContext.prototype;
  const esperas = { cor: 0, sombra: 0, ecra: 0 };
  let paralelo = null;
  for (const [funcao, estado] of [["getProgramParameter", "LINK_STATUS"], ["getShaderParameter", "COMPILE_STATUS"]]) {
    const original = P[funcao];
    P[funcao] = function (objeto, qual) {
      paralelo ??= this.getExtension("KHR_parallel_shader_compile");
      if (qual === this[estado] && paralelo && !original.call(this, objeto, paralelo.COMPLETION_STATUS_KHR)) {
        const pilha = new Error().stack;
        esperas[/pos\\.js/.test(pilha) ? "ecra" : /_desenharSombra|_desenharLonge|desenho-sombras/.test(pilha) ? "sombra" : "cor"]++;
      }
      return original.call(this, objeto, qual);
    };
  }
  const { Desenho3D } = await import("/motor/r3d/desenho3d.js");
  const { carregarGltf } = await import("/motor/r3d/gltf.js");
  const { lerKtx2 } = await import("/motor/r3d/descomprimir.js");
  const tela = document.querySelector("canvas");
  const R = new Desenho3D(tela, { suave: false });
  R.acabamento = false;
  let tempo = 0;
  const quadro = async () => {
    R.comecar((tempo += 1 / 60));
    R.apresentar(1 / 60);
    await new Promise(requestAnimationFrame);
  };
  const lerPixel = (x = 128, y = 128) => {
    R.comecar((tempo += 1 / 60));
    R.apresentar(1 / 60);
    const px = new Uint8Array(4);
    R.gl.readPixels(x, y, 1, 1, R.gl.RGBA, R.gl.UNSIGNED_BYTE, px);
    return Array.from(px);
  };
`;

async function correrNoBrowser(codigo) {
  const pagina = await abrir(`http://127.0.0.1:${servidor.address().port}/`, { largura: 300, altura: 300 });
  try {
    const visto = await pagina.avaliar(`(async () => { ${BASE_JS} ${codigo} })()`);
    const erros = pagina.consola.filter((x) => x.tipo === "erro").map((x) => x.texto);
    return { ...visto, erros };
  } finally {
    await pagina.fechar();
  }
}

// ============================================================================
// 2. KHR_materials_unlit + ORDENAÇÃO DE TRANSPARENTES
// ============================================================================
console.log("\n2. KHR_materials_unlit (semLuz) e ordenação de transparentes");
{
  const visto = await correrNoBrowser(`
    R.fundo = "#000000";
    R.sol.intensidade = 0;
    R.ambiente = { ceu: "#000000", chao: "#000000" };
    R.camara.pos = [0, 0, 5];
    R.camara.alvo = [0, 0, 0];
    const gUnlit = await carregarGltf("/f/unlit.glb");
    const gPbr = await carregarGltf("/f/pbr.glb");
    R.modelo(gUnlit, { pos: [-1.5, 0, 0], sombra: false });
    R.modelo(gPbr, { pos: [1.5, 0, 0], sombra: false });
    await quadro();
    await quadro();
    const pxUnlit = lerPixel(72, 128);
    const pxPbr = lerPixel(184, 128);
    return { semLuzFlag: gUnlit.materiais[0].semLuz, pxUnlit, pxPbr };
  `);
  verifica("gltf.js lê KHR_materials_unlit como semLuz: true", visto.semLuzFlag === true, visto);
  verifica(
    "KHR_materials_unlit desenha cor pura mesmo com 0 luzes, enquanto PBR fica preto",
    visto.pxUnlit[0] > 200 && visto.pxUnlit[1] < 100 && visto.pxPbr[0] < 15,
    { pxUnlit: visto.pxUnlit, pxPbr: visto.pxPbr },
  );
  verifica("sem erros (KHR_materials_unlit)", !visto.erros.length, visto.erros);
}

{
  // Ordenação de transparentes: materiais diferentes E instâncias intercaladas do mesmo material
  const visto = await correrNoBrowser(`
    R.fundo = "#000000";
    R.sol.intensidade = 0;
    R.ambiente = { ceu: "#000000", chao: "#000000" };
    const plano = R.malha.plano(6, 6);
    // Vermelho criado PRIMEIRO (id menor) e posto MAIS PERTO em z = -2
    const matVermelho = R.material({ cor: "#ff0000", corLinear: [1, 0, 0, 0.5], transparente: true, duplaFace: true, semLuz: true });
    // Azul criado SEGUNDO (id maior) e posto MAIS LONGE em z = -5
    const matAzul = R.material({ cor: "#0000ff", corLinear: [0, 0, 1, 0.5], transparente: true, duplaFace: true, semLuz: true });
    const v1 = R.criar(plano, matVermelho, { pos: [0, 0, -2], rot: [Math.PI / 2, 0, 0], sombra: false });
    const a1 = R.criar(plano, matAzul, { pos: [0, 0, -5], rot: [Math.PI / 2, 0, 0], sombra: false });

    // Vista 1: câmara em z = +3 -> vermelho à frente de azul -> R > B
    R.camara.pos = [0, 0, 3];
    R.camara.alvo = [0, 0, -3];
    await quadro();
    const frente = lerPixel(128, 128);

    // Vista 2: câmara do outro lado em z = -10 -> azul à frente de vermelho -> B > R
    R.camara.pos = [0, 0, -10];
    R.camara.alvo = [0, 0, -3];
    await quadro();
    const tras = lerPixel(128, 128);

    // Vista 3: várias instâncias do MESMO lote vermelho intercaladas com o azul (z=-2, z=-8 vermelho; z=-5 azul)
    const v2 = R.criar(plano, matVermelho, { pos: [0, 0, -8], rot: [Math.PI / 2, 0, 0], sombra: false });
    R.camara.pos = [0, 0, 3];
    R.camara.alvo = [0, 0, -5];
    await quadro();
    const intercaladoFrente = lerPixel(128, 128);

    // Move a instância v1 para trás do azul (z=-7): agora o azul fica à frente das duas vermelhas!
    v1.pos(0, 0, -7);
    await quadro();
    const intercaladoAtras = lerPixel(128, 128);
    return { frente, tras, intercaladoFrente, intercaladoAtras };
  `);
  verifica(
    "transparentes de materiais diferentes ordenam-se de trás para a frente (frente: R>B, trás: B>R)",
    visto.frente[0] > visto.frente[2] + 30 && visto.tras[2] > visto.tras[0] + 30,
    { frente: visto.frente, tras: visto.tras },
  );
  verifica(
    "instâncias do mesmo lote transparente intercalam-se corretamente com outro material",
    visto.intercaladoFrente[0] > visto.intercaladoFrente[2] + 20 &&
      visto.intercaladoAtras[2] > visto.intercaladoAtras[0] + 20,
    { intercaladoFrente: visto.intercaladoFrente, intercaladoAtras: visto.intercaladoAtras },
  );
  verifica("sem erros (ordenação de transparentes)", !visto.erros.length, visto.erros);
}

// ============================================================================
// 3. SHADER WARMUP + REDUÇÃO DE VARIANTES + COMPILAÇÃO SEM TRAVADAS
// ============================================================================
console.log("\n3. Shader warmup, redução de variantes e compilação não-bloqueante");
{
  const visto = await correrNoBrowser(`
    R.acabamento = true;
    R.qualidade = "alta";
    R.compilarEmParalelo = true;
    R.camara.pos = [0, 5, 10];
    R.camara.alvo = [0, 0, 0];
    R.criar(R.malha.caixa(20, 0.2, 20), R.material({ cor: "#809070" }), { pos: [0, -0.1, 0] });
    R.criar(R.malha.esfera(1, 16), R.material({ cor: "#cc4444", semLuz: true }), { pos: [2, 1, 0] });
    await R.pronto();
    const posAquecido = !!R._pos && R._pos.programasPendentes().length === 0;
    esperas.cor = esperas.sombra = esperas.ecra = 0;
    await quadro();
    await quadro();
    const esperasPrimeiro = { ...esperas };

    // Ligar sombra longe, névoa rasteira, raios de sol, cáusticas e luzes em «alta»: 0 recompilações!
    const compAntes = R.estatisticas.compilacoes;
    R.sol.longe = 120;
    R.ar = { cor: "#ffffff", densidade: 0.02, raios: 0.5 };
    R.agua = { nivel: -1, causticas: 1, espelho: false };
    R.luz({ tipo: "ponto", pos: [0, 3, 2], cor: "#ffaa55", intensidade: 2, alcance: 10 });
    for (let k = 0; k < 100; k++) await quadro();
    const compDepoisToggle = R.estatisticas.compilacoes - compAntes;
    const esperasToggle = { ...esperas };

    // Material novo com shader próprio a meio do jogo: zero bloqueios de cor ou sombra!
    esperas.cor = esperas.sombra = esperas.ecra = 0;
    const matNovo = R.material({
      cor: "#33aaee",
      superficie: "void superficie(inout Superficie s){ s.cor *= 0.8 + 0.2 * sin(uTempo + vMundo.x); }",
      vertice: "void vertice(inout vec3 pos, inout vec3 normal){ pos.y += 0.05 * sin(uTempo + pos.x); }",
    });
    R.criar(R.malha.caixa(1, 1, 1), matNovo, { pos: [-2, 1, 0] });
    let chegou = false;
    for (let k = 0; k < 180; k++) {
      await quadro();
      const todosProntos = [...R._programasVivos.values()].every((p) => !p.porLigar);
      if (todosProntos) { chegou = true; break; }
    }
    return { posAquecido, esperasPrimeiro, compDepoisToggle, esperasToggle, esperasMeio: { ...esperas }, chegou };
  `);
  verifica("render.pronto() aquece o acabamento HDR (Pos) antes do 1.º fotograma", visto.posAquecido === true, visto);
  verifica(
    "1.º fotograma em «alta» corre com 0 esperas de shader (cor/sombra/ecrã)",
    visto.esperasPrimeiro.cor === 0 && visto.esperasPrimeiro.sombra === 0 && visto.esperasPrimeiro.ecra === 0,
    visto.esperasPrimeiro,
  );
  verifica(
    "ligar sol.longe, névoa rasteira, raios, cáusticas e luzes em «alta» gera 0 recompilações",
    visto.compDepoisToggle === 0 && visto.esperasToggle.ecra === 0,
    { compDepoisToggle: visto.compDepoisToggle, esperasToggle: visto.esperasToggle },
  );
  verifica(
    "material com shader novo a meio do jogo compila sem travar (0 esperas cor/sombra) e fica pronto",
    visto.esperasMeio.cor === 0 && visto.esperasMeio.sombra === 0 && visto.chegou,
    { esperasMeio: visto.esperasMeio, chegou: visto.chegou },
  );
  verifica("sem erros (warmup e variantes)", !visto.erros.length, visto.erros);
}

// ============================================================================
// 4. COMPRESSÃO KTX2 + DRACO + MESHOPT + QUANTIZAÇÃO NO BROWSER WEBGL2
// ============================================================================
console.log("\n4. Compressão KTX2, Draco, meshopt e quantização (WebGL2)");
{
  const visto = await correrNoBrowser(`
    R.fundo = "#000000";
    R.sol.intensidade = 0;
    R.ambiente = { ceu: "#000000", chao: "#000000" };
    R.camara.pos = [0, 0, 3.2];
    R.camara.alvo = [0, 0, 0];

    // 4a. meshopt vs original (robo.glb)
    const gOrig = await carregarGltf("/f/robo-orig.glb");
    const gMeshopt = await carregarGltf("/f/robo-meshopt.glb");
    const contarTris = (g) => g.malhas.flat().reduce((s, p) => s + p.geo.indices.length / 3, 0);
    const trisOrig = contarTris(gOrig);
    const trisMeshopt = contarTris(gMeshopt);
    const mMeshopt = R.modelo(gMeshopt, { pos: [0, -10, 0] });

    // 4b. Quantização (KHR_mesh_quantization)
    const gQuant = await carregarGltf("/f/quantizado.glb");
    const posQuant = Array.from(gQuant.malhas[0][0].geo.posicao.slice(0, 6));

    // 4c. Draco real (Blender)
    const gDraco = await carregarGltf("/f/draco.glb");
    const trisDraco = contarTris(gDraco);
    const mDraco = R.modelo(gDraco, { pos: [0, -20, 0] });

    // 4d. KTX2 standalone + comparação de VRAM vs RGBA8 + renderização de cor exata
    const respKtx = await fetch("/f/verde.ktx2");
    const imKtx = await lerKtx2(await respKtx.arrayBuffer());
    const mem0 = R.memoriaGpu();
    const texKtx = R.textura(imKtx);
    const memKtx = R.memoriaGpu() - mem0;
    const rgbaBruto = { width: 64, height: 64, data: new Uint8Array(64 * 64 * 4).fill(255) };
    const mem1 = R.memoriaGpu();
    const texRgba = R.textura(rgbaBruto);
    const memRgba = R.memoriaGpu() - mem1;
    R.libertarTextura(texRgba);

    // 4e. KTX2 embutido em .glb (KHR_texture_basisu + KHR_materials_unlit)
    const gKtxGlb = await carregarGltf("/f/ktx2-unlit.glb");
    const mKtx = R.modelo(gKtxGlb, { pos: [0, 0, 0], sombra: false });
    await quadro();
    await quadro();
    const pxVerde = lerPixel(128, 128);
    mKtx.remover();

    // 4f. KTX2 não-múltiplo-de-4 (50×50, 1 mip): 0 erros WebGL e cor verde exata
    const gKtx50 = await carregarGltf("/f/ktx2-50.glb");
    const mKtx50 = R.modelo(gKtx50, { pos: [0, 0, 0], sombra: false });
    await quadro();
    const glErro50 = R.gl.getError();
    const pxVerde50 = lerPixel(128, 128);
    mKtx50.remover();

    mMeshopt.remover();
    mDraco.remover();
    return {
      trisOrig,
      trisMeshopt,
      animMeshopt: Object.keys(gMeshopt.animacoes).length,
      posQuant,
      trisDraco,
      ktxLargura: texKtx.largura,
      ktxComprimida: !!texKtx.comprimida,
      memKtx,
      memRgba,
      pxVerde,
      glErro50,
      pxVerde50,
    };
  `);
  verifica(
    "EXT_meshopt_compression descodifica robo.glb com exatamente os mesmos triângulos e animações",
    visto.trisMeshopt === visto.trisOrig && visto.trisMeshopt > 0 && visto.animMeshopt > 0,
    { trisOrig: visto.trisOrig, trisMeshopt: visto.trisMeshopt, animMeshopt: visto.animMeshopt },
  );
  verifica(
    "KHR_mesh_quantization descodifica vértices Int16 normalizados corretamente",
    Math.abs(visto.posQuant[0] + 1) < 1e-3 && Math.abs(visto.posQuant[3] - 1) < 1e-3,
    visto.posQuant,
  );
  verifica(
    "KHR_draco_mesh_compression descodifica e desenha modelo Draco exportado pelo Blender",
    visto.trisDraco === 320,
    { trisDraco: visto.trisDraco },
  );
  verifica(
    "KTX2 (BasisU UASTC) transcodifica para textura GPU comprimida com muito menos VRAM",
    visto.ktxLargura === 64 && visto.ktxComprimida === true && visto.memKtx > 0 && visto.memKtx <= visto.memRgba / 3,
    { ktxLargura: visto.ktxLargura, ktxComprimida: visto.ktxComprimida, memKtx: visto.memKtx, memRgba: visto.memRgba },
  );
  verifica(
    "KHR_texture_basisu embutido em .glb desenha a cor verde esperada no WebGL2",
    visto.pxVerde[1] > 180 && visto.pxVerde[0] < 90 && visto.pxVerde[2] < 120,
    visto.pxVerde,
  );
  verifica(
    "KTX2 não-múltiplo-de-4 (50×50, 1 mip) carrega sem erro WebGL e desenha verde",
    visto.glErro50 === 0 && visto.pxVerde50[1] > 180 && visto.pxVerde50[0] < 90,
    { glErro50: visto.glErro50, pxVerde50: visto.pxVerde50 },
  );
  verifica("sem erros (compressão 3D)", !visto.erros.length, visto.erros);
}

await fechar?.();
servidor.close();
rmSync(tmp, { recursive: true, force: true });
console.log(`\n${certos} certos, ${falhados} falhados`);
process.exit(falhados ? 1 : 0);
