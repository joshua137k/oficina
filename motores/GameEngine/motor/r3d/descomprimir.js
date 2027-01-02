// Descodificadores sob demanda para glTF comprimido (Draco, meshopt) e texturas GPU KTX2 (Basis Universal).
const ASSINATURA_KTX2 = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];

const TRANSCODER_FORMAT = {
  ETC1: 0,
  ETC2: 1,
  BC1: 2,
  BC3: 3,
  BC7: 7,
  ASTC_4x4: 10,
  RGBA32: 13,
};

const TIPOS_DRACO = {
  5120: { Tipo: Int8Array, tipoDraco: "DT_INT8", max: 127 },
  5121: { Tipo: Uint8Array, tipoDraco: "DT_UINT8", max: 255 },
  5122: { Tipo: Int16Array, tipoDraco: "DT_INT16", max: 32767 },
  5123: { Tipo: Uint16Array, tipoDraco: "DT_UINT16", max: 65535 },
  5125: { Tipo: Uint32Array, tipoDraco: "DT_UINT32", max: 4294967295 },
  5126: { Tipo: Float32Array, tipoDraco: "DT_FLOAT32", max: 1 },
};

const VK_RGBA8_UNORM = 37;
const VK_RGBA8_SRGB = 43;

let promessaMeshopt = null;
let promessaDraco = null;
let promessaBasis = null;
let basisPronto = null;

/** Cache das extensões de texturas comprimidas suportadas por cada contexto WebGL2. */
const suportePorGl = new WeakMap();

/**
 * Lê um ficheiro binário (.wasm) a partir de um URL relativo a este módulo, tanto no browser como em Node.
 * @param {string} relativo Caminho relativo a motor/r3d/descomprimir.js.
 * @param {((url: string) => Promise<Response>) | null} [pedir]
 * @returns {Promise<ArrayBuffer>}
 */
async function lerBinario(relativo, pedir = null) {
  const url = new URL(relativo, import.meta.url);
  if (url.protocol === "file:" && typeof process !== "undefined" && process.versions?.node) {
    const { readFileSync } = await import("node:fs");
    const buf = readFileSync(url);
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  }
  const resposta = await (pedir ? pedir(url.href) : fetch(url.href));
  if (!resposta.ok) throw new Error(`não consegui ler ${relativo} (${resposta.status})`);
  return resposta.arrayBuffer();
}

/**
 * Diz se os primeiros bytes pertencem a um contentor KTX 2.0.
 * @param {ArrayBuffer | Uint8Array} dados
 * @returns {boolean}
 */
export function eKtx2(dados) {
  const bytes = dados instanceof Uint8Array ? dados : new Uint8Array(dados);
  if (bytes.byteLength < 80) return false;
  for (let i = 0; i < ASSINATURA_KTX2.length; i++) {
    if (bytes[i] !== ASSINATURA_KTX2[i]) return false;
  }
  return true;
}

/** Carrega e inicializa o descodificador EXT_meshopt_compression (carregado uma única vez). */
export async function carregarMeshopt() {
  if (!promessaMeshopt) {
    promessaMeshopt = import("../descodificadores/meshopt_decoder.mjs").then(async ({ MeshoptDecoder }) => {
      await MeshoptDecoder.ready;
      return MeshoptDecoder;
    });
  }
  return promessaMeshopt;
}

/**
 * Carrega e inicializa o descodificador KHR_draco_mesh_compression (WASM).
 * @param {((url: string) => Promise<Response>) | null} [pedir]
 */
export async function carregarDraco(pedir = null) {
  if (!promessaDraco) {
    promessaDraco = (async () => {
      const [{ default: DracoDecoderModule }, wasmBinary] = await Promise.all([
        import("../descodificadores/draco_wasm_wrapper.mjs"),
        lerBinario("../descodificadores/draco_decoder.wasm", pedir),
      ]);
      return DracoDecoderModule({ wasmBinary });
    })().catch((erro) => {
      promessaDraco = null;
      throw erro;
    });
  }
  return promessaDraco;
}

/**
 * Carrega e inicializa o transcodificador KTX2 / Basis Universal (WASM).
 * @param {((url: string) => Promise<Response>) | null} [pedir]
 */
export async function carregarBasis(pedir = null) {
  if (!promessaBasis) {
    promessaBasis = (async () => {
      const [{ default: BASIS }, wasmBinary] = await Promise.all([
        import("../descodificadores/basis_transcoder.mjs"),
        lerBinario("../descodificadores/basis_transcoder.wasm", pedir),
      ]);
      const modulo = await BASIS({ wasmBinary });
      modulo.initializeBasis();
      basisPronto = modulo;
      return modulo;
    })().catch((erro) => {
      promessaBasis = null;
      throw erro;
    });
  }
  return promessaBasis;
}

/**
 * Descomprime todos os bufferViews de um glTF que usam EXT_meshopt_compression.
 * @param {object} json
 * @param {(ArrayBuffer | null)[]} buffers
 * @returns {Promise<Map<number, Uint8Array> | null>}
 */
export async function descomprimirMeshopt(json, buffers) {
  const vistas = json.bufferViews || [];
  const tem = vistas.some((vista) => vista.extensions?.EXT_meshopt_compression);
  if (!tem) return null;
  const dec = await carregarMeshopt();
  const mapa = new Map();
  for (let i = 0; i < vistas.length; i++) {
    const ext = vistas[i].extensions?.EXT_meshopt_compression;
    if (!ext) continue;
    const fonteBuf = buffers[ext.buffer];
    if (!fonteBuf) throw new Error(`meshopt: falta o buffer ${ext.buffer}`);
    const fonte = new Uint8Array(fonteBuf, ext.byteOffset || 0, ext.byteLength);
    const destino = new Uint8Array(ext.count * ext.byteStride);
    dec.decodeGltfBuffer(destino, ext.count, ext.byteStride, fonte, ext.mode, ext.filter || "NONE");
    mapa.set(i, destino);
  }
  return mapa;
}

/**
 * Extrai e converte um único atributo de uma malha Draco já descodificada.
 * @param {object} draco
 * @param {object} decoder
 * @param {object} malha
 * @param {string} semantica
 * @param {number} uniqueId
 * @param {object | null} acessor
 * @returns {Float32Array | Uint16Array | null}
 */
function lerAtributoDraco(draco, decoder, malha, semantica, uniqueId, acessor) {
  const attr = decoder.GetAttributeByUniqueId(malha, uniqueId);
  if (!attr || attr.ptr === 0) return null;
  const total = malha.num_points() * attr.num_components();
  const info =
    semantica === "JOINTS_0"
      ? TIPOS_DRACO[5123]
      : acessor?.componentType && TIPOS_DRACO[acessor.componentType]
        ? TIPOS_DRACO[acessor.componentType]
        : TIPOS_DRACO[5126];
  const tamBytes = total * info.Tipo.BYTES_PER_ELEMENT;
  const ptr = draco._malloc(tamBytes);
  let bruto;
  try {
    decoder.GetAttributeDataArrayForAllPoints(malha, attr, draco[info.tipoDraco], tamBytes, ptr);
    bruto = new info.Tipo(draco.HEAPU8.buffer, ptr, total).slice();
  } finally {
    draco._free(ptr);
  }
  if (semantica === "JOINTS_0") {
    return bruto instanceof Uint16Array ? bruto : Uint16Array.from(bruto);
  }
  if (acessor?.normalized && acessor.componentType !== 5126) {
    return Float32Array.from(bruto, (valor) => Math.max(valor / info.max, -1));
  }
  return bruto instanceof Float32Array ? bruto : Float32Array.from(bruto);
}

/**
 * Descodifica uma primitiva glTF comprimida com KHR_draco_mesh_compression.
 * @param {object} draco Módulo devolvido por carregarDraco().
 * @param {Uint8Array} bytes Dados comprimidos do bufferView.
 * @param {{ attributes: Record<string, number> }} dracoExt Extensão da primitiva.
 * @param {Record<string, number>} primAtributos Mapa semântica -> índice de accessor.
 * @param {object[]} accessors Lista json.accessors.
 * @returns {{ indices: Uint32Array, atributos: Record<string, Float32Array | Uint16Array> }}
 */
export function descomprimirDraco(draco, bytes, dracoExt, primAtributos, accessors) {
  const decoder = new draco.Decoder();
  const entrada = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (decoder.GetEncodedGeometryType(entrada) !== draco.TRIANGULAR_MESH) {
    draco.destroy(decoder);
    throw new Error("Draco: só são suportadas malhas de triângulos");
  }
  const malha = new draco.Mesh();
  try {
    const estado = decoder.DecodeArrayToMesh(entrada, bytes.byteLength, malha);
    if (!estado.ok() || malha.ptr === 0) {
      throw new Error("Draco: falha ao descodificar malha: " + estado.error_msg());
    }
    const numIndices = malha.num_faces() * 3;
    const ptrIdx = draco._malloc(numIndices * 4);
    let indices;
    try {
      decoder.GetTrianglesUInt32Array(malha, numIndices * 4, ptrIdx);
      indices = new Uint32Array(draco.HEAPU32.buffer, ptrIdx, numIndices).slice();
    } finally {
      draco._free(ptrIdx);
    }
    const atributos = {};
    for (const [semantica, uniqueId] of Object.entries(dracoExt.attributes || {})) {
      const idx = primAtributos?.[semantica];
      const acessor = idx !== undefined ? accessors[idx] : null;
      const lido = lerAtributoDraco(draco, decoder, malha, semantica, uniqueId, acessor);
      if (lido) atributos[semantica] = lido;
    }
    return { indices, atributos };
  } finally {
    draco.destroy(malha);
    draco.destroy(decoder);
  }
}

/**
 * Lê um ficheiro ou buffer .ktx2 e garante que o transcodificador Basis está carregado se necessário.
 * Devolve um objeto de imagem compatível com textura() e DesenhoTexturas.
 * @param {ArrayBuffer | Uint8Array} dados
 * @param {((url: string) => Promise<Response>) | null} [pedir]
 */
export async function lerKtx2(dados, pedir = null) {
  const bytes = dados instanceof Uint8Array ? dados : new Uint8Array(dados);
  if (!eKtx2(bytes)) throw new Error("ficheiro .ktx2 inválido");
  const vista = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const vkFormat = vista.getUint32(12, true);
  const width = vista.getUint32(20, true);
  const height = vista.getUint32(24, true);
  const levelCount = Math.max(1, vista.getUint32(40, true));
  const supercomp = vista.getUint32(44, true);

  if (vkFormat === 0) {
    const basis = await carregarBasis(pedir);
    const ficheiro = new basis.KTX2File(bytes);
    try {
      if (!ficheiro.isValid()) throw new Error("KTX2 Basis inválido ou corrompido");
      return {
        ktx2: bytes,
        tipo: "basis",
        width: ficheiro.getWidth(),
        height: ficheiro.getHeight(),
        niveis: Math.max(1, ficheiro.getLevels()),
        temAlfa: !!ficheiro.getHasAlpha(),
        uastc: !!ficheiro.isUASTC(),
        vkFormat: 0,
      };
    } finally {
      ficheiro.close();
      ficheiro.delete();
    }
  }

  if (supercomp !== 0) {
    throw new Error(`KTX2 bruto com supercompressão (${supercomp}) não suportado sem BasisU`);
  }
  return {
    ktx2: bytes,
    tipo: "bruto",
    width,
    height,
    niveis: levelCount,
    temAlfa: true,
    uastc: false,
    vkFormat,
  };
}

/**
 * Descobre e guarda em cache as extensões de texturas comprimidas deste contexto WebGL2.
 * @param {WebGL2RenderingContext} contexto
 */
export function suporteTexturasComprimidas(contexto) {
  let suporte = suportePorGl.get(contexto);
  if (suporte) return suporte;
  suporte = {
    astc: contexto.getExtension("WEBGL_compressed_texture_astc"),
    bptc: contexto.getExtension("EXT_texture_compression_bptc"),
    s3tc: contexto.getExtension("WEBGL_compressed_texture_s3tc"),
    s3tcSrgb: contexto.getExtension("WEBGL_compressed_texture_s3tc_srgb"),
    etc: contexto.getExtension("WEBGL_compressed_texture_etc"),
  };
  suportePorGl.set(contexto, suporte);
  return suporte;
}

/**
 * Tenta escolher um formato comprimido específico entre ASTC, BPTC, ETC2 ou S3TC.
 * @param {ReturnType<typeof suporteTexturasComprimidas>} suporte
 * @param {"astc" | "bptc" | "etc" | "s3tc"} familia
 * @param {boolean} temAlfa
 * @param {boolean} linear
 */
function formatoDaFamilia(suporte, familia, temAlfa, linear) {
  if (familia === "astc" && suporte.astc) {
    return {
      comprimida: true,
      formatoTrans: TRANSCODER_FORMAT.ASTC_4x4,
      interno: linear
        ? suporte.astc.COMPRESSED_RGBA_ASTC_4x4_KHR
        : suporte.astc.COMPRESSED_SRGB8_ALPHA8_ASTC_4x4_KHR,
    };
  }
  if (familia === "bptc" && suporte.bptc) {
    return {
      comprimida: true,
      formatoTrans: TRANSCODER_FORMAT.BC7,
      interno: linear
        ? suporte.bptc.COMPRESSED_RGBA_BPTC_UNORM_EXT
        : suporte.bptc.COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT,
    };
  }
  if (familia === "etc" && suporte.etc) {
    return {
      comprimida: true,
      formatoTrans: temAlfa ? TRANSCODER_FORMAT.ETC2 : TRANSCODER_FORMAT.ETC1,
      interno: temAlfa
        ? linear
          ? suporte.etc.COMPRESSED_RGBA8_ETC2_EAC
          : suporte.etc.COMPRESSED_SRGB8_ALPHA8_ETC2_EAC
        : linear
          ? suporte.etc.COMPRESSED_RGB8_ETC2
          : suporte.etc.COMPRESSED_SRGB8_ETC2,
    };
  }
  const ext = familia === "s3tc" ? (linear ? suporte.s3tc : suporte.s3tcSrgb) : null;
  if (!ext) return null;
  return {
    comprimida: true,
    formatoTrans: temAlfa ? TRANSCODER_FORMAT.BC3 : TRANSCODER_FORMAT.BC1,
    interno: temAlfa
      ? linear
        ? ext.COMPRESSED_RGBA_S3TC_DXT5_EXT
        : ext.COMPRESSED_SRGB_ALPHA_S3TC_DXT5_EXT
      : linear
        ? ext.COMPRESSED_RGB_S3TC_DXT1_EXT
        : ext.COMPRESSED_SRGB_S3TC_DXT1_EXT,
  };
}

/**
 * Escolhe o melhor formato GPU comprimido suportado para transcodificar uma imagem KTX2 Basis.
 * @param {ReturnType<typeof suporteTexturasComprimidas>} suporte
 * @param {boolean} uastc
 * @param {boolean} temAlfa
 * @param {boolean} linear true para mapas de dados (normais/rugosidade), false para cor sRGB.
 * @param {boolean} multiploDe4
 */
function escolherFormatoGpu(suporte, uastc, temAlfa, linear, multiploDe4) {
  if (!multiploDe4) return { comprimida: false, formatoTrans: TRANSCODER_FORMAT.RGBA32, interno: 0 };
  const ordem = uastc ? ["astc", "bptc", "etc", "s3tc"] : ["etc", "bptc", "s3tc", "astc"];
  for (const familia of ordem) {
    const escolhido = formatoDaFamilia(suporte, familia, temAlfa, linear);
    if (escolhido?.interno) return escolhido;
  }
  return { comprimida: false, formatoTrans: TRANSCODER_FORMAT.RGBA32, interno: 0 };
}

/**
 * Extrai níveis de um KTX2 bruto (sem BasisU, ex.: RGBA8 UNORM/SRGB).
 * @param {object} imagem
 * @param {WebGL2RenderingContext} contexto
 * @param {boolean} linear
 */
function decodificarKtx2Bruto(imagem, contexto, linear) {
  const bytes = imagem.ktx2;
  const vista = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const niveis = [];
  for (let i = 0; i < imagem.niveis; i++) {
    const base = 80 + i * 24;
    const offset = Number(vista.getBigUint64(base, true));
    const tam = Number(vista.getBigUint64(base + 8, true));
    niveis.push({
      largura: Math.max(1, imagem.width >> i),
      altura: Math.max(1, imagem.height >> i),
      dados: bytes.subarray(offset, offset + tam),
    });
  }
  if (imagem.vkFormat === VK_RGBA8_UNORM || imagem.vkFormat === VK_RGBA8_SRGB) {
    return {
      comprimida: false,
      formatoInterno:
        linear || imagem.vkFormat === VK_RGBA8_UNORM ? contexto.RGBA8 : contexto.SRGB8_ALPHA8,
      largura: imagem.width,
      altura: imagem.height,
      niveis,
    };
  }
  throw new Error(`KTX2 bruto: vkFormat ${imagem.vkFormat} não suportado`);
}

/**
 * Recorta um buffer RGBA8 alinhado a blocos (width x height) para as dimensões originais (origWidth x origHeight).
 * @param {Uint8Array} origem
 * @param {number} largAlinhada
 * @param {number} largOrig
 * @param {number} altOrig
 * @returns {Uint8Array}
 */
function recortarRgba(origem, largAlinhada, largOrig, altOrig) {
  const saida = new Uint8Array(largOrig * altOrig * 4);
  const passoOrigem = largAlinhada * 4;
  const passoSaida = largOrig * 4;
  for (let linha = 0; linha < altOrig; linha++) {
    const ini = linha * passoOrigem;
    saida.set(origem.subarray(ini, ini + passoSaida), linha * passoSaida);
  }
  return saida;
}

/**
 * Transcodifica de forma síncrona uma imagem KTX2 (já lida por lerKtx2) para o melhor formato da GPU.
 * @param {object} imagem
 * @param {WebGL2RenderingContext} contexto
 * @param {boolean} [linear] true para dados (normais, rugosidade); false para cor sRGB.
 */
export function transcodificarKtx2(imagem, contexto, linear = false) {
  if (imagem.tipo === "bruto") return decodificarKtx2Bruto(imagem, contexto, linear);
  if (!basisPronto) {
    throw new Error("KTX2: chama lerKtx2() ou carregarBasis() antes de enviar para a placa gráfica");
  }
  const ficheiro = new basisPronto.KTX2File(imagem.ktx2);
  try {
    if (!ficheiro.isValid() || !ficheiro.startTranscoding()) {
      throw new Error("KTX2: falha ao iniciar a transcodificação BasisU");
    }
    const largura = ficheiro.getWidth();
    const altura = ficheiro.getHeight();
    const totalNiveis = Math.max(1, ficheiro.getLevels());
    const temAlfa = !!ficheiro.getHasAlpha();
    const uastc = !!ficheiro.isUASTC();
    const multiploDe4 = (largura & 3) === 0 && (altura & 3) === 0;
    const suporte = suporteTexturasComprimidas(contexto);
    const alvo = escolherFormatoGpu(suporte, uastc, temAlfa, linear, multiploDe4);
    const niveis = [];
    for (let mip = 0; mip < totalNiveis; mip++) {
      const info = ficheiro.getImageLevelInfo(mip, 0, 0);
      const largOrig = info.origWidth || Math.max(1, largura >> mip);
      const altOrig = info.origHeight || Math.max(1, altura >> mip);
      const tam = ficheiro.getImageTranscodedSizeInBytes(mip, 0, 0, alvo.formatoTrans);
      const dst = new Uint8Array(tam);
      if (!ficheiro.transcodeImage(dst, mip, 0, 0, alvo.formatoTrans, 0, -1, -1)) {
        throw new Error(`KTX2: falha ao transcodificar o nível ${mip}`);
      }
      const precisaRecorte =
        !alvo.comprimida &&
        (info.width !== largOrig || info.height !== altOrig) &&
        dst.length === info.width * info.height * 4;
      const dados = precisaRecorte ? recortarRgba(dst, info.width, largOrig, altOrig) : dst;
      niveis.push({ largura: largOrig, altura: altOrig, dados });
    }
    return {
      comprimida: alvo.comprimida,
      formatoInterno: alvo.comprimida
        ? alvo.interno
        : linear
          ? contexto.RGBA8
          : contexto.SRGB8_ALPHA8,
      largura,
      altura,
      niveis,
    };
  } finally {
    ficheiro.close();
    ficheiro.delete();
  }
}
