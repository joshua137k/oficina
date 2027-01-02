// Leitor de glTF 2.0 (.glb e .gltf): malhas, materiais, texturas, hierarquia, ossos e animações.
// Suporta KHR_draco_mesh_compression, EXT_meshopt_compression, KHR_mesh_quantization, KHR_texture_basisu (KTX2),
// EXT_texture_webp e KHR_materials_unlit (descodificadores carregados sob demanda).
import { compor, decompor, identidade, multiplicar } from "../core/mat.js";
import { lerFormas, nomesDasFormas } from "./formas.js";
import {
  carregarDraco,
  descomprimirDraco,
  descomprimirMeshopt,
  eKtx2,
  lerKtx2,
} from "./descomprimir.js";

const TIPOS = {
  5120: Int8Array,
  5121: Uint8Array,
  5122: Int16Array,
  5123: Uint16Array,
  5125: Uint32Array,
  5126: Float32Array,
};
const COMPONENTES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

/** Descodifica uma imagem. `max`: o lado maior fica com este tamanho, no máximo (0 é sem limite). */
export async function lerImagem(blob, opcoes, max = 0) {
  const im = await createImageBitmap(blob, opcoes);
  const k = max / Math.max(im.width, im.height);
  if (!max || k >= 1) return im;
  const menor = await createImageBitmap(im, {
    ...opcoes,
    resizeWidth: Math.max(1, Math.round(im.width * k)),
    resizeHeight: Math.max(1, Math.round(im.height * k)),
    resizeQuality: "medium",
  });
  im.close();
  return menor;
}

/** pedir: quem vai buscar os ficheiros, com a forma do fetch(). */
export async function carregarGltf(url, { maxImagem = 0, pedir = (outro) => fetch(outro) } = {}) {
  const r = await pedir(url);
  if (!r.ok) throw new Error(`não consegui ler ${url} (${r.status})`);
  const dados = await r.arrayBuffer();
  const base = new URL(url, location.href);
  return interpretarGltf(
    dados,
    async (uri) => (await pedir(new URL(uri, base))).arrayBuffer(),
    maxImagem,
    pedir,
  );
}

export async function interpretarGltf(dados, lerFicheiro, maxImagem = 0, pedir = null) {
  let json;
  let binario = null;
  const v = new DataView(dados);
  if (dados.byteLength > 12 && v.getUint32(0, true) === 0x46546c67) {
    let o = 12;
    while (o + 8 <= dados.byteLength) {
      const tam = v.getUint32(o, true);
      const tipo = v.getUint32(o + 4, true);
      const parte = dados.slice(o + 8, o + 8 + tam);
      if (tipo === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(parte));
      else if (tipo === 0x004e4942) binario = parte;
      o += 8 + tam;
    }
  } else json = JSON.parse(new TextDecoder().decode(dados));
  if (!json?.asset?.version?.startsWith("2")) throw new Error("não é um ficheiro glTF 2.0");

  const lerUri = async (uri) =>
    uri.startsWith("data:") ? (await fetch(uri)).arrayBuffer() : lerFicheiro(uri);
  const buffers = await Promise.all(
    (json.buffers || []).map((b) =>
      b.uri ? lerUri(b.uri) : b.extensions?.EXT_meshopt_compression?.fallback ? null : binario,
    ),
  );
  const meshoptVistas = await descomprimirMeshopt(json, buffers);
  const vista = (i) => {
    const bv = json.bufferViews[i];
    const dec = meshoptVistas?.get(i);
    if (dec) {
      return {
        buffer: dec.buffer,
        inicio: dec.byteOffset,
        tam: dec.byteLength,
        passo: bv.byteStride || 0,
      };
    }
    return {
      buffer: buffers[bv.buffer],
      inicio: bv.byteOffset || 0,
      tam: bv.byteLength,
      passo: bv.byteStride || 0,
    };
  };

  // só alguns valores mudam: o Blender escreve assim as formas em que poucos vértices mexem
  function porEsparsos({ count, indices, values }, saida, Tipo, n) {
    const deIndices = vista(indices.bufferView);
    const deValores = vista(values.bufferView);
    const TipoIndice = TIPOS[indices.componentType];
    const ondeIndices = deIndices.inicio + (indices.byteOffset || 0);
    const ondeValores = deValores.inicio + (values.byteOffset || 0);
    const quais = new TipoIndice(
      deIndices.buffer.slice(ondeIndices, ondeIndices + count * TipoIndice.BYTES_PER_ELEMENT),
    );
    const novos = new Tipo(
      deValores.buffer.slice(ondeValores, ondeValores + count * n * Tipo.BYTES_PER_ELEMENT),
    );
    quais.forEach((qual, i) => saida.set(novos.subarray(i * n, (i + 1) * n), qual * n));
  }

  // lê um accessor para um array compacto; normalizados são convertidos para float
  function ler(i) {
    const a = json.accessors[i];
    const T = TIPOS[a.componentType];
    const n = COMPONENTES[a.type];
    const total = a.count * n;
    const saida = new T(total);
    if (a.bufferView !== undefined) {
      const bv = vista(a.bufferView);
      const elem = n * T.BYTES_PER_ELEMENT;
      const passo = bv.passo || elem;
      const origem = new Uint8Array(
        bv.buffer,
        bv.inicio + (a.byteOffset || 0),
        passo * (a.count - 1) + elem,
      );
      const destino = new Uint8Array(saida.buffer);
      if (passo === elem) destino.set(origem);
      else
        for (let k = 0; k < a.count; k++)
          destino.set(origem.subarray(k * passo, k * passo + elem), k * elem);
    }
    if (a.sparse) porEsparsos(a.sparse, saida, T, n);
    if (a.normalized && a.componentType !== 5126) {
      const max = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType];
      return Float32Array.from(saida, (x) => Math.max(x / max, -1));
    }
    return saida;
  }

  const imagens = await Promise.all(
    (json.images || []).map(async (im) => {
      let bytes;
      if (im.uri) bytes = await lerUri(im.uri);
      else {
        const bv = vista(im.bufferView);
        bytes = bv.buffer.slice(bv.inicio, bv.inicio + bv.tam);
      }
      const u8 =
        bytes instanceof Uint8Array
          ? bytes
          : new Uint8Array(bytes.buffer ?? bytes, bytes.byteOffset ?? 0, bytes.byteLength);
      if (im.mimeType === "image/ktx2" || /\.ktx2(\?|$)/i.test(im.uri || "") || eKtx2(u8)) {
        return lerKtx2(u8, pedir);
      }
      return lerImagem(
        new Blob([bytes], { type: im.mimeType || "image/png" }),
        { premultiplyAlpha: "none", colorSpaceConversion: "none" },
        maxImagem,
      );
    }),
  );

  const texImg = (ref) => {
    if (!ref) return null;
    const t = json.textures?.[ref.index];
    if (!t) return null;
    const src =
      t.extensions?.KHR_texture_basisu?.source ??
      t.extensions?.EXT_texture_webp?.source ??
      t.source;
    return src !== undefined ? (imagens[src] ?? null) : null;
  };

  const materiais = (json.materials || []).map((m) => {
    const pbr = m.pbrMetallicRoughness || {};
    const tex = pbr.baseColorTexture;
    const ext = m.extensions || {};
    const reflexo = ext.KHR_materials_specular;
    const verniz = ext.KHR_materials_clearcoat;
    const veludo = ext.KHR_materials_sheen;
    const ior = ext.KHR_materials_ior;
    const transmissao = ext.KHR_materials_transmission;
    return {
      nome: m.name || "",
      corLinear: pbr.baseColorFactor || [1, 1, 1, 1],
      imagem: texImg(tex),
      // só usados com render.modelo(gltf, { mapas: true })
      imagemNormais: texImg(m.normalTexture),
      forcaNormais: m.normalTexture?.scale ?? 1,
      imagemRugosidade: texImg(pbr.metallicRoughnessTexture),
      imagemOclusao: texImg(m.occlusionTexture),
      forcaOclusao: m.occlusionTexture?.strength ?? 1,
      brilho: Math.max(0, 1 - (pbr.roughnessFactor ?? 1)),
      forcaReflexo: reflexo?.specularFactor ?? 1,
      corReflexo: reflexo?.specularColorFactor ?? [1, 1, 1],
      verniz: verniz?.clearcoatFactor ?? 0,
      vernizRugosidade: verniz?.clearcoatRoughnessFactor ?? 0,
      veludoCor: veludo?.sheenColorFactor ?? [0, 0, 0],
      veludoRugosidade: veludo?.sheenRoughnessFactor ?? 0.5,
      ior: ior?.ior ?? 1.5,
      transmissao: transmissao?.transmissionFactor ?? 0,
      // na norma, quem não diz nada é metal; sem a parte de PBR ninguém o quis dizer
      metal: pbr.metallicFactor ?? (m.pbrMetallicRoughness ? 1 : 0),
      emissivoLinear: m.emissiveFactor || [0, 0, 0],
      // esta usa-se sempre: sem ela, o modelo acendia todo por igual
      imagemEmissiva: texImg(m.emissiveTexture),
      corte: m.alphaMode === "MASK" ? (m.alphaCutoff ?? 0.5) : 0,
      transparente: m.alphaMode === "BLEND",
      duplaFace: !!m.doubleSided,
      semLuz: !!ext.KHR_materials_unlit,
    };
  });
  const padrao = {
    nome: "padrão",
    corLinear: [0.8, 0.8, 0.8, 1],
    imagem: null,
    brilho: 0.1,
    metal: 0,
    emissivoLinear: [0, 0, 0],
    corte: 0,
    transparente: false,
    duplaFace: false,
    semLuz: false,
  };

  const precisaDraco = (json.meshes || []).some((m) =>
    (m.primitives || []).some((p) => p.extensions?.KHR_draco_mesh_compression),
  );
  const draco = precisaDraco ? await carregarDraco(pedir) : null;

  const malhas = (json.meshes || []).map((m) =>
    m.primitives
      .filter((p) => (p.mode ?? 4) === 4)
      .map((p) => {
        const at = p.attributes || {};
        const dExt = p.extensions?.KHR_draco_mesh_compression;
        let geo;
        if (dExt) {
          const bv = vista(dExt.bufferView);
          const comprimido = new Uint8Array(bv.buffer, bv.inicio, bv.tam);
          const dec = descomprimirDraco(draco, comprimido, dExt, at, json.accessors || []);
          const posicao = dec.atributos.POSITION;
          const n = posicao.length / 3;
          const indices = dec.indices;
          geo = { posicao, indices };
          geo.normal = dec.atributos.NORMAL ?? normais(geo.posicao, indices);
          geo.uv = dec.atributos.TEXCOORD_0 ?? new Float32Array(n * 2);
          if (dec.atributos.COLOR_0) {
            const c = dec.atributos.COLOR_0;
            const k = c.length / n;
            geo.cor = new Float32Array(n * 4).fill(1);
            for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) geo.cor[i * 4 + j] = c[i * k + j];
          }
          if (dec.atributos.JOINTS_0 && dec.atributos.WEIGHTS_0) {
            geo.ossos = dec.atributos.JOINTS_0;
            geo.pesos = dec.atributos.WEIGHTS_0;
          }
        } else {
          const posicao = ler(at.POSITION);
          const n = posicao.length / 3;
          const indices =
            p.indices !== undefined
              ? Uint32Array.from(ler(p.indices))
              : Uint32Array.from({ length: n }, (_, i) => i);
          geo = { posicao: Float32Array.from(posicao), indices };
          geo.normal =
            at.NORMAL !== undefined
              ? Float32Array.from(ler(at.NORMAL))
              : normais(geo.posicao, indices);
          geo.uv =
            at.TEXCOORD_0 !== undefined
              ? Float32Array.from(ler(at.TEXCOORD_0))
              : new Float32Array(n * 2);
          if (at.COLOR_0 !== undefined) {
            const c = ler(at.COLOR_0);
            const k = c.length / n;
            geo.cor = new Float32Array(n * 4).fill(1);
            for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) geo.cor[i * 4 + j] = c[i * k + j];
          }
          if (at.JOINTS_0 !== undefined && at.WEIGHTS_0 !== undefined) {
            geo.ossos = Uint16Array.from(ler(at.JOINTS_0));
            geo.pesos = Float32Array.from(ler(at.WEIGHTS_0));
          }
        }
        if (p.targets?.length) geo.formas = lerFormas(p.targets, geo, ler, normais);
        return { geo, material: p.material !== undefined ? materiais[p.material] : padrao };
      }),
  );
  const formasDasMalhas = (json.meshes || []).map(nomesDasFormas);
  let totalDeFormas = 0;

  const nos = (json.nodes || []).map((n) => {
    const no = {
      nome: n.name || "",
      filhos: n.children || [],
      malha: n.mesh ?? -1,
      pele: n.skin ?? -1,
      pai: -1,
      t: n.translation || [0, 0, 0],
      r: n.rotation || [0, 0, 0, 1],
      s: n.scale || [1, 1, 1],
      /** As formas da malha deste nó, e onde começam na lista das do modelo todo. */
      formas: null,
    };
    const formas = formasDasMalhas[no.malha];
    if (formas) {
      no.formas = { ...formas, pesos: n.weights ?? formas.pesos, de: totalDeFormas };
      totalDeFormas += formas.nomes.length;
    }
    if (n.matrix) {
      const t = [0, 0, 0];
      const r = [0, 0, 0, 1];
      const s = [1, 1, 1];
      decompor(n.matrix, t, r, s);
      Object.assign(no, { t, r, s });
    }
    return no;
  });
  nos.forEach((n, i) =>
    n.filhos.forEach((f) => {
      nos[f].pai = i;
    }),
  );
  // ordem em que o pai vem sempre antes do filho
  const ordem = [];
  const visitar = (i) => {
    ordem.push(i);
    nos[i].filhos.forEach(visitar);
  };
  const raizes =
    json.scenes?.[json.scene ?? 0]?.nodes ?? nos.map((_, i) => i).filter((i) => nos[i].pai < 0);
  raizes.forEach(visitar);

  const peles = (json.skins || []).map((s) => ({
    juntas: s.joints,
    inversas:
      s.inverseBindMatrices !== undefined
        ? Float32Array.from(ler(s.inverseBindMatrices))
        : Float32Array.from({ length: s.joints.length * 16 }, (_, i) =>
            (i % 16) % 5 === 0 ? 1 : 0,
          ),
  }));

  const animacoes = {};
  (json.animations || []).forEach((a, i) => {
    let duracao = 0;
    const canais = [];
    for (const c of a.channels) {
      const alvo = { translation: "t", rotation: "r", scale: "s", weights: "f" }[c.target.path];
      if (!alvo || c.target.node === undefined) continue;
      if (alvo === "f" && !nos[c.target.node].formas) continue;
      const s = a.samplers[c.sampler];
      const tempos = Float32Array.from(ler(s.input));
      canais.push({
        no: c.target.node,
        alvo,
        tempos,
        valores: Float32Array.from(ler(s.output)),
        modo: s.interpolation || "LINEAR",
      });
      duracao = Math.max(duracao, tempos[tempos.length - 1]);
    }
    animacoes[a.name || `animacao${i}`] = { duracao, canais };
  });

  /** Os nomes das formas, cada um uma vez: a cara e as sobrancelhas podem ter as duas «zangado». */
  const formas = [...new Set(nos.flatMap((no) => no.formas?.nomes ?? []))];
  const gltf = { malhas, nos, ordem, raizes, peles, animacoes, materiais, formas, totalDeFormas };
  gltf.limites = limites(gltf);
  return gltf;
}

function normais(p, idx) {
  const n = new Float32Array(p.length);
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3;
    const b = idx[i + 1] * 3;
    const c = idx[i + 2] * 3;
    const ux = p[b] - p[a];
    const uy = p[b + 1] - p[a + 1];
    const uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a];
    const vy = p[c + 1] - p[a + 1];
    const vz = p[c + 2] - p[a + 2];
    const x = uy * vz - uz * vy;
    const y = uz * vx - ux * vz;
    const z = ux * vy - uy * vx;
    for (const k of [a, b, c]) {
      n[k] += x;
      n[k + 1] += y;
      n[k + 2] += z;
    }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l;
    n[i + 1] /= l;
    n[i + 2] /= l;
  }
  return n;
}

// caixa envolvente na pose de repouso (para enquadrar câmaras)
function limites(g) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const mundo = new Float32Array(g.nos.length * 16);
  const local = identidade();
  for (const i of g.ordem) {
    const n = g.nos[i];
    compor(local, n.t, n.r, n.s);
    if (n.pai < 0) mundo.set(local, i * 16);
    else multiplicar(mundo, mundo, local, n.pai * 16, 0, i * 16);
    if (n.malha < 0) continue;
    // numa malha com ossos os vértices já estão no espaço do modelo
    const m = n.pele >= 0 ? identidade() : mundo.subarray(i * 16, i * 16 + 16);
    for (const prim of g.malhas[n.malha]) {
      const p = prim.geo.posicao;
      for (let k = 0; k < p.length; k += 3)
        for (let e = 0; e < 3; e++) {
          const v = m[e] * p[k] + m[4 + e] * p[k + 1] + m[8 + e] * p[k + 2] + m[12 + e];
          if (v < min[e]) min[e] = v;
          if (v > max[e]) max[e] = v;
        }
    }
  }
  if (min[0] === Infinity) return { min: [0, 0, 0], max: [0, 0, 0] };
  return { min, max };
}
