// Abrir e fechar ficheiros .glb e .gltf, e juntar-lhes ou trocar-lhes animações sem mexer no resto.

const GLTF = 0x46546c67;
const JSON_DO_GLB = 0x4e4f534a;
const DADOS_DO_GLB = 0x004e4942;
const REAL = 5126;
const CAMINHOS = { t: "translation", r: "rotation", s: "scale", f: "weights" };
const TIPOS = { t: "VEC3", r: "VEC4", s: "VEC3", f: "SCALAR" };
const NUMEROS = { SCALAR: 1, VEC3: 3, VEC4: 4 };

/** @param {Buffer} glb @returns {object} */
export const jsonDoGlb = (glb) =>
  JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString("utf8"));

/**
 * Parte um .glb ou .gltf.
 * @param {Buffer} ficheiro
 * @returns {{ json: object, dados: Buffer | null }} dados é null num .gltf.
 */
export function partirGlb(ficheiro) {
  if (ficheiro.length < 20 || ficheiro.readUInt32LE(0) !== GLTF)
    return { json: JSON.parse(ficheiro.toString("utf8")), dados: null };
  const aqui = 20 + ficheiro.readUInt32LE(12);
  const temDados = aqui + 8 <= ficheiro.length && ficheiro.readUInt32LE(aqui + 4) === DADOS_DO_GLB;
  return {
    json: jsonDoGlb(ficheiro),
    dados: temDados
      ? ficheiro.subarray(aqui + 8, aqui + 8 + ficheiro.readUInt32LE(aqui))
      : Buffer.alloc(0),
  };
}

/** @param {object} json @param {Buffer} dados @returns {Buffer} */
export function fazerGlb(json, dados) {
  let texto = Buffer.from(JSON.stringify(json));
  texto = Buffer.concat([texto, Buffer.alloc(-texto.length & 3, 32)]);
  const fim = Buffer.alloc(-dados.length & 3);
  const quantos = dados.length + fim.length;
  const cabeca = Buffer.alloc(20);
  const meio = Buffer.alloc(8);
  cabeca.write("glTF", 0);
  cabeca.writeUInt32LE(2, 4);
  cabeca.writeUInt32LE(28 + texto.length + quantos, 8);
  cabeca.writeUInt32LE(texto.length, 12);
  cabeca.writeUInt32LE(JSON_DO_GLB, 16);
  meio.writeUInt32LE(quantos, 0);
  meio.writeUInt32LE(DADOS_DO_GLB, 4);
  return Buffer.concat([cabeca, texto, meio, dados, fim]);
}

/** Um .glb ou .gltf a que se juntam animações. Os números novos vão para o fim: o que lá estava fica igual. */
export class GlbComAnimacoes {
  /** @type {Buffer[]} Os dados novos. */
  _partes = [];
  /** @type {Map<string, number>} Os que já se escreveram: duas pistas com os mesmos tempos partilham-nos. */
  _feitos = new Map();

  /** @param {Buffer} ficheiro */
  constructor(ficheiro) {
    const { json, dados } = partirGlb(ficheiro);
    /** @type {object} */
    this.json = json;
    /** @type {Buffer | null} */
    this._dados = dados;
    /** @type {boolean} Os números vivem dentro do próprio .glb. */
    this._colado = !!dados && !json.buffers?.[0]?.uri;
    /** @type {number} Onde se escreve a seguir. */
    this._aqui = this._colado ? dados.length + (-dados.length & 3) : 0;
    json.bufferViews ??= [];
    json.accessors ??= [];
    json.animations ??= [];
  }

  /** @returns {string[]} */
  get nomes() {
    return this.json.animations.map(({ name }) => name);
  }

  /** @param {Float32Array} valores @param {string} tipo @returns {number} O índice do accessor. */
  _escrever(valores, tipo) {
    const { bufferViews, accessors, buffers } = this.json;
    const bytes = Buffer.from(valores.buffer, valores.byteOffset, valores.byteLength);
    const chave = tipo + bytes.toString("latin1");
    if (this._feitos.has(chave)) return this._feitos.get(chave);
    const buffer = this._colado ? 0 : (buffers ?? []).length;
    bufferViews.push({ buffer, byteOffset: this._aqui, byteLength: bytes.length });
    this._partes.push(bytes);
    this._aqui += bytes.length;
    accessors.push({
      bufferView: bufferViews.length - 1,
      componentType: REAL,
      count: valores.length / NUMEROS[tipo],
      type: tipo,
      ...(tipo === "SCALAR" ? { min: [Math.min(...valores)], max: [Math.max(...valores)] } : {}),
    });
    this._feitos.set(chave, accessors.length - 1);
    return accessors.length - 1;
  }

  /**
   * Junta uma animação.
   * @param {string} nome
   * @param {import("../editor/poses-editar.js").Canal[]} canais
   */
  juntar(nome, canais) {
    const animacao = { name: nome, channels: [], samplers: [] };
    for (const { no, alvo, tempos, valores, modo } of canais) {
      animacao.channels.push({
        sampler: animacao.samplers.length,
        target: { node: no, path: CAMINHOS[alvo] },
      });
      animacao.samplers.push({
        input: this._escrever(tempos, "SCALAR"),
        output: this._escrever(valores, TIPOS[alvo]),
        interpolation: modo,
      });
    }
    this.json.animations.push(animacao);
  }

  /**
   * Tira uma animação. Se os números dela estão no fim do ficheiro (foi a última que se gravou), saem também:
   * gravar muitas vezes a mesma não o faz crescer.
   * @param {string} nome
   */
  tirar(nome) {
    const { json } = this;
    json.animations = json.animations.filter(({ name }) => name !== nome);
    if (!this._colado || this._partes.length) return;
    const usados = this._usados();
    const { accessors, bufferViews } = json;
    const vistasUsadas = () => new Set(accessors.map(({ bufferView }) => bufferView));
    while (accessors.length && !usados.has(accessors.length - 1)) {
      const { bufferView, byteOffset = 0, sparse } = accessors.at(-1);
      const vista = bufferViews.length - 1;
      if (sparse || byteOffset || bufferView !== vista) break;
      accessors.pop();
      if (vistasUsadas().has(vista) || this._imagens().has(vista)) break;
      const { byteOffset: de = 0, byteLength } = bufferViews[vista];
      if (de + byteLength !== this._aqui && de + byteLength !== this._dados.length) break;
      bufferViews.pop();
      this._dados = this._dados.subarray(0, de);
      this._aqui = de;
    }
  }

  /** Os accessors que alguém usa. @returns {Set<number>} */
  _usados() {
    const { meshes = [], skins = [], animations, nodes = [] } = this.json;
    const usados = new Set(skins.map(({ inverseBindMatrices }) => inverseBindMatrices));
    for (const { primitives } of meshes)
      for (const { attributes, indices, targets = [] } of primitives) {
        usados.add(indices);
        for (const tabela of [attributes, ...targets])
          Object.values(tabela).forEach((qual) => usados.add(qual));
      }
    for (const { samplers } of animations)
      for (const { input, output } of samplers) usados.add(input).add(output);
    // cópias da mesma malha (EXT_mesh_gpu_instancing)
    for (const { extensions } of nodes)
      for (const { attributes = {} } of Object.values(extensions ?? {}))
        Object.values(attributes).forEach((qual) => usados.add(qual));
    return usados;
  }
  /** Os pedaços do ficheiro que são imagens. @returns {Set<number>} */
  _imagens() {
    return new Set((this.json.images ?? []).map(({ bufferView }) => bufferView));
  }

  /** @returns {Buffer} O ficheiro pronto. */
  fechar() {
    const { json, _dados: dados } = this;
    const novos = Buffer.concat(this._partes);
    if (this._colado) {
      (json.buffers ??= [{}])[0].byteLength = this._aqui;
      const inicio = this._aqui - novos.length;
      return fazerGlb(json, Buffer.concat([dados, Buffer.alloc(inicio - dados.length), novos]));
    }
    if (novos.length)
      (json.buffers ??= []).push({
        byteLength: novos.length,
        uri: `data:application/octet-stream;base64,${novos.toString("base64")}`,
      });
    return dados ? fazerGlb(json, dados) : Buffer.from(JSON.stringify(json));
  }
}
