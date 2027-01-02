// Auditoria e otimização automática de recursos na exportação (Web/Android):
// - Avisa sobre texturas gigantes (> 2048 px ou > 1,5 MB) e ficheiros órfãos não referenciados.
// - Converte texturas PNG/JPG pesadas da pasta exportada para WebP (usando Python Pillow ou ffmpeg se disponível)
//   sem nunca alterar os ficheiros originais do projeto.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fazerGlb, partirGlb } from "./glb.mjs";

const COMP_BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const COMP_N = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const MIN_GLB_BYTES = 32 * 1024;
let promessaEncoder = null;

/** Carrega e inicializa uma única vez o codificador WASM do meshopt. */
async function obterMeshoptEncoder() {
  if (!promessaEncoder) {
    promessaEncoder = import("./terceiros/meshopt/meshopt_encoder.mjs").then(async ({ MeshoptEncoder }) => {
      await MeshoptEncoder.ready;
      return MeshoptEncoder;
    });
  }
  return promessaEncoder;
}

const IMG_CONVERTIVEL = /\.(png|jpe?g)$/i;
const IMG_QUALQUER = /\.(png|jpe?g|webp|ktx2)$/i;
const ATIVO_VERIFICAVEL = /\.(glb|gltf|png|jpe?g|webp|ktx2|hdr|mp3|ogg|wav|m4a)$/i;
const TEXTO_REF = /\.(cena\.json|json|m?js|html?|css)$/i;
const LIMITE_DIM = 2048;
const LIMITE_BYTES = 1.5 * 1024 * 1024;
const MIN_WEBP_BYTES = 128 * 1024;

/** Lê largura e altura do cabeçalho de um PNG ou JPEG em JS puro (sem dependências). */
export function dimensoesDaImagem(caminhoReal) {
  try {
    const buf = readFileSync(caminhoReal);
    // PNG: assinatura 89 50 4E 47, IHDR width/height em bytes 16..23
    if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return { largura: buf.readUInt32BE(16), altura: buf.readUInt32BE(20) };
    }
    // JPEG: procurar SOF0..SOF3 (0xFF 0xC0..0xC3)
    if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i + 8 < buf.length) {
        if (buf[i] !== 0xff) break;
        const m = buf[i + 1];
        const len = buf.readUInt16BE(i + 2);
        if (m >= 0xc0 && m <= 0xc3) {
          return { altura: buf.readUInt16BE(i + 5), largura: buf.readUInt16BE(i + 7) };
        }
        if (len < 2) break;
        i += 2 + len;
      }
    }
  } catch {
    /* ignora */
  }
  return null;
}

/**
 * Audita os ficheiros exportados: deteta texturas gigantes e recursos órfãos não referenciados.
 * @param {string} para Pasta exportada.
 * @param {string[]} vao Lista de caminhos relativos exportados.
 * @returns {{ avisos: string[], gigantes: object[], orfaos: string[] }}
 */
export function auditarRecursosExportados(para, vao) {
  const avisos = [];
  const gigantes = [];
  const orfaos = [];

  // 1. Texturas grandes
  for (const c of vao) {
    if (!IMG_QUALQUER.test(c)) continue;
    const real = join(para, c);
    if (!existsSync(real)) continue;
    const bytes = statSync(real).size;
    const dim = dimensoesDaImagem(real);
    const grandeDim = dim && (dim.largura > LIMITE_DIM || dim.altura > LIMITE_DIM);
    const grandeBytes = bytes > LIMITE_BYTES;
    if (grandeDim || grandeBytes) {
      gigantes.push({ caminho: c, bytes, ...(dim ?? {}) });
    }
  }
  if (gigantes.length) {
    const amostra = gigantes
      .slice(0, 4)
      .map(
        (g) =>
          `${g.caminho} (${(g.bytes / 1048576).toFixed(1)} MB${g.largura ? `, ${g.largura}×${g.altura}` : ""})`,
      )
      .join(", ");
    avisos.push(
      `Texturas grandes na exportação (${gigantes.length}): ${amostra}${gigantes.length > 4 ? "…" : ""}. Considera reduzir para ≤ 2048 px ou WebP.`,
    );
  }

  // 2. Ficheiros órfãos (ativos não citados em nenhuma cena, script, HTML ou CSS)
  let corpus = "";
  for (const c of vao) {
    if (!TEXTO_REF.test(c)) continue;
    try {
      corpus += "\n" + readFileSync(join(para, c), "utf8");
    } catch {
      /* ignora */
    }
  }
  for (const c of vao) {
    if (!ATIVO_VERIFICAVEL.test(c)) continue;
    const nome = basename(c);
    if (/^(icone|icon|favicon|splash|logo)/i.test(nome)) continue;
    if (!corpus.includes(c) && !corpus.includes(nome)) orfaos.push(c);
  }
  if (orfaos.length) {
    const amostra = orfaos.slice(0, 5).join(", ") + (orfaos.length > 5 ? "…" : "");
    avisos.push(
      `Possíveis ficheiros órfãos (${orfaos.length}, não citados em cenas/código): ${amostra}. Podes pô-los em «naoExportar» no projeto.json.`,
    );
  }

  return { avisos, gigantes, orfaos };
}

/** Converte um PNG/JPG para WebP usando ffmpeg ou Python Pillow (se instalado). */
function converterParaWebp(origem, destino) {
  const ff = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-i", origem, "-quality", "82", destino], {
    windowsHide: true,
    timeout: 15000,
  });
  if (ff.status === 0 && existsSync(destino)) return true;
  const py = spawnSync(
    "py",
    [
      "-c",
      "import sys; from PIL import Image; Image.open(sys.argv[1]).save(sys.argv[2], 'WEBP', quality=82, method=4)",
      origem,
      destino,
    ],
    { windowsHide: true, timeout: 15000 },
  );
  return py.status === 0 && existsSync(destino);
}

/**
 * Converte para WebP o conteúdo das texturas PNG/JPG pesadas (> 128 KB) da pasta exportada.
 * O ficheiro fica com o mesmo nome: o browser reconhece o formato pelo conteúdo, e nenhuma referência
 * (nomes montados no código, caminhos relativos, .gltf) precisa de mudar.
 * @param {string} para Pasta exportada.
 * @param {string[]} vao Caminhos relativos exportados.
 * @param {(linha: string) => void} [registo]
 */
export function otimizarTexturasExportadas(para, vao, registo) {
  const candidatas = vao.filter((c) => {
    if (!IMG_CONVERTIVEL.test(c)) return false;
    if (/^(icone|icon|favicon|splash|logo)/i.test(basename(c))) return false;
    const real = join(para, c);
    return existsSync(real) && statSync(real).size >= MIN_WEBP_BYTES;
  });

  let convertidas = 0;
  let poupadosBytes = 0;
  for (const c of candidatas) {
    const original = join(para, c);
    const provisorio = original + ".provisorio.webp";
    if (!converterParaWebp(original, provisorio)) {
      rmSync(provisorio, { force: true });
      break;
    }
    const antes = statSync(original).size;
    const depois = statSync(provisorio).size;
    if (depois < antes * 0.85) {
      renameSync(provisorio, original);
      convertidas++;
      poupadosBytes += antes - depois;
    } else {
      rmSync(provisorio, { force: true });
    }
  }

  if (!convertidas) return { convertidas, poupadosBytes, avisos: [] };
  const msg =
    `Otimização WebP: ${convertidas} texturas convertidas (-${(poupadosBytes / 1048576).toFixed(2)} MB). ` +
    "Mantêm o nome, com o conteúdo em WebP.";
  registo?.(msg);
  return { convertidas, poupadosBytes, avisos: [msg] };
}

/**
 * Identifica que bufferViews de um glTF não podem ser comprimidos com meshopt (imagens, skins, animações, sparse).
 * @param {object} json
 * @returns {Set<number>}
 */
function vistasBloqueadasMeshopt(json) {
  const bloqueados = new Set();
  for (const img of json.images ?? []) if (img.bufferView !== undefined) bloqueados.add(img.bufferView);
  for (const skin of json.skins ?? []) {
    const acc = json.accessors?.[skin.inverseBindMatrices];
    if (acc?.bufferView !== undefined) bloqueados.add(acc.bufferView);
  }
  for (const anim of json.animations ?? []) {
    for (const sampler of anim.samplers ?? []) {
      for (const idx of [sampler.input, sampler.output]) {
        const acc = json.accessors?.[idx];
        if (acc?.bufferView !== undefined) bloqueados.add(acc.bufferView);
      }
    }
  }
  for (const acc of json.accessors ?? []) {
    if (acc.sparse) {
      if (acc.bufferView !== undefined) bloqueados.add(acc.bufferView);
      if (acc.sparse.indices?.bufferView !== undefined) bloqueados.add(acc.sparse.indices.bufferView);
      if (acc.sparse.values?.bufferView !== undefined) bloqueados.add(acc.sparse.values.bufferView);
    }
  }
  return bloqueados;
}

/**
 * Recolhe os bufferViews de vértices e índices de triângulos elegíveis para EXT_meshopt_compression.
 * @param {object} json
 * @returns {Map<number, { mode: "ATTRIBUTES" | "TRIANGLES", count: number, stride: number }>}
 */
function candidatosMeshopt(json) {
  const bloqueados = vistasBloqueadasMeshopt(json);
  const candidatos = new Map();
  const propor = (bvIdx, mode, count, stride) => {
    if (bvIdx === undefined || bloqueados.has(bvIdx)) return;
    const vista = json.bufferViews[bvIdx];
    if (!vista || vista.byteLength !== count * stride) {
      bloqueados.add(bvIdx);
      candidatos.delete(bvIdx);
      return;
    }
    const existente = candidatos.get(bvIdx);
    if (existente && (existente.mode !== mode || existente.count !== count || existente.stride !== stride)) {
      bloqueados.add(bvIdx);
      candidatos.delete(bvIdx);
      return;
    }
    if (!existente) candidatos.set(bvIdx, { mode, count, stride });
  };
  for (const malha of json.meshes ?? []) {
    for (const prim of malha.primitives ?? []) {
      for (const alvo of prim.targets ?? []) {
        for (const accIdx of Object.values(alvo)) {
          const acc = json.accessors?.[accIdx];
          if (acc?.bufferView !== undefined) bloqueados.add(acc.bufferView);
        }
      }
      if ((prim.mode ?? 4) !== 4) continue;
      if (prim.indices !== undefined) {
        const acc = json.accessors?.[prim.indices];
        const bpe = COMP_BYTES[acc?.componentType];
        if (acc && !acc.byteOffset && (bpe === 2 || bpe === 4) && acc.count >= 3 && acc.count % 3 === 0) {
          propor(acc.bufferView, "TRIANGLES", acc.count, bpe);
        } else if (acc?.bufferView !== undefined) {
          bloqueados.add(acc.bufferView);
        }
      }
      for (const accIdx of Object.values(prim.attributes ?? {})) {
        const acc = json.accessors?.[accIdx];
        if (!acc || acc.bufferView === undefined) continue;
        const vista = json.bufferViews[acc.bufferView];
        const elem = (COMP_BYTES[acc.componentType] ?? 0) * (COMP_N[acc.type] ?? 0);
        const stride = vista?.byteStride || elem;
        if (stride >= 4 && stride <= 256 && stride % 4 === 0 && (vista?.byteStride || !acc.byteOffset)) {
          propor(acc.bufferView, "ATTRIBUTES", acc.count, stride);
        } else {
          bloqueados.add(acc.bufferView);
        }
      }
    }
  }
  for (const bloqueado of bloqueados) candidatos.delete(bloqueado);
  return candidatos;
}

/**
 * Tenta comprimir uma única bufferView com meshopt, devolvendo o buffer codificado se compensar (>8% menor).
 * @param {object} encoder
 * @param {Buffer} fatia
 * @param {{ mode: "ATTRIBUTES" | "TRIANGLES", count: number, stride: number }} cand
 * @returns {Buffer | null}
 */
function codificarVistaMeshopt(encoder, fatia, cand) {
  const enc = encoder.encodeGltfBuffer(
    new Uint8Array(fatia.buffer, fatia.byteOffset, fatia.byteLength),
    cand.count,
    cand.stride,
    cand.mode,
  );
  if (enc.byteLength >= fatia.byteLength * 0.92) return null;
  return Buffer.from(enc.buffer, enc.byteOffset, enc.byteLength);
}

/**
 * Comprime malhas e índices de um ficheiro .glb com EXT_meshopt_compression (sem perdas).
 * Devolve o novo Buffer comprimido ou null se o ficheiro já estiver comprimido ou não compensar.
 * @param {Buffer} glb
 * @returns {Promise<Buffer | null>}
 */
export async function comprimirGlbMeshopt(glb) {
  const { json, dados } = partirGlb(glb);
  if (!dados || !json?.bufferViews?.length || (json.buffers?.length ?? 0) !== 1 || json.buffers[0].uri)
    return null;
  const usadas = new Set([...(json.extensionsUsed ?? []), ...(json.extensionsRequired ?? [])]);
  if (usadas.has("EXT_meshopt_compression") || usadas.has("KHR_draco_mesh_compression")) return null;
  const candidatos = candidatosMeshopt(json);
  if (!candidatos.size) return null;

  const encoder = await obterMeshoptEncoder();
  const partes = [];
  let offset = 0;
  let comprimiuAlgum = false;
  let totalFallback = 0;
  const alinhar = (n) => (-n) & 3;

  for (let i = 0; i < json.bufferViews.length; i++) {
    const vista = json.bufferViews[i];
    const inicio = vista.byteOffset ?? 0;
    const fatia = dados.subarray(inicio, inicio + vista.byteLength);
    const cand = candidatos.get(i);
    const bufEnc = cand ? codificarVistaMeshopt(encoder, fatia, cand) : null;
    if (bufEnc) {
      const pad = alinhar(bufEnc.length);
      vista.buffer = 1;
      vista.byteOffset = totalFallback;
      vista.byteLength = fatia.byteLength;
      vista.extensions = {
        ...(vista.extensions ?? {}),
        EXT_meshopt_compression: {
          buffer: 0,
          byteOffset: offset,
          byteLength: bufEnc.length,
          byteStride: cand.stride,
          count: cand.count,
          mode: cand.mode,
          filter: "NONE",
        },
      };
      totalFallback += fatia.byteLength + alinhar(fatia.byteLength);
      partes.push(bufEnc, Buffer.alloc(pad));
      offset += bufEnc.length + pad;
      comprimiuAlgum = true;
      continue;
    }
    const pad = alinhar(fatia.length);
    vista.buffer = 0;
    vista.byteOffset = offset;
    vista.byteLength = fatia.length;
    partes.push(fatia, Buffer.alloc(pad));
    offset += fatia.length + pad;
  }

  if (!comprimiuAlgum) return null;
  json.buffers = [
    { byteLength: offset },
    { byteLength: totalFallback, extensions: { EXT_meshopt_compression: { fallback: true } } },
  ];
  json.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), "EXT_meshopt_compression"])];
  json.extensionsRequired = [...new Set([...(json.extensionsRequired ?? []), "EXT_meshopt_compression"])];
  const saida = fazerGlb(json, Buffer.concat(partes));
  return saida.length < glb.length * 0.95 ? saida : null;
}

/**
 * Comprime com EXT_meshopt_compression os ficheiros .glb pesados (> 32 KB) da pasta exportada.
 * Os originais do projeto nunca são alterados.
 * @param {string} para Pasta exportada.
 * @param {string[]} vao Caminhos relativos exportados.
 * @param {(linha: string) => void} [registo]
 */
export async function otimizarModelosExportados(para, vao, registo) {
  let convertidos = 0;
  let poupadosBytes = 0;
  for (const c of vao) {
    if (!/\.glb$/i.test(c)) continue;
    const real = join(para, c);
    if (!existsSync(real)) continue;
    const antes = statSync(real).size;
    if (antes < MIN_GLB_BYTES) continue;
    try {
      const novo = await comprimirGlbMeshopt(readFileSync(real));
      if (novo && novo.length < antes * 0.95) {
        writeFileSync(real, novo);
        convertidos++;
        poupadosBytes += antes - novo.length;
      }
    } catch {
      /* mantém o .glb original se algo falhar */
    }
  }
  if (!convertidos) return { convertidos, poupadosBytes, avisos: [] };
  const msg = `Otimização meshopt: ${convertidos} modelos .glb comprimidos (-${(poupadosBytes / 1048576).toFixed(2)} MB).`;
  registo?.(msg);
  return { convertidos, poupadosBytes, avisos: [msg] };
}
