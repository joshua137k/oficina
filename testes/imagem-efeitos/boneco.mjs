// Um .glb feito à mão para os testes: um tubo de 2 m com dois ossos, que se dobra a meio.

const TIPO_FLOAT = 5126;
const TIPO_USHORT = 5123;
const TIPO_UBYTE = 5121;
const ALTURA = 2;
const ANEIS = 9;
const RAIO = 0.25;

/** Junta os números todos num só bloco, e diz ao glTF onde fica cada lista. */
class Bloco {
  /** @type {Buffer[]} */
  partes = [];
  /** @type {number} */
  tamanho = 0;
  /** @type {object[]} */
  vistas = [];
  /** @type {object[]} */
  listas = [];

  /**
   * @param {Float32Array | Uint16Array | Uint8Array} dados
   * @param {number} tipo
   * @param {string} forma "VEC3", "SCALAR"...
   * @param {number} quantos
   * @param {object} [mais] min e max, para as posições.
   * @returns {number} O número da lista.
   */
  juntar(dados, tipo, forma, quantos, mais = {}) {
    const bytes = Buffer.from(dados.buffer, dados.byteOffset, dados.byteLength);
    const folga = Buffer.alloc((4 - (bytes.length % 4)) % 4);
    this.vistas.push({ buffer: 0, byteOffset: this.tamanho, byteLength: bytes.length });
    this.partes.push(bytes, folga);
    this.tamanho += bytes.length + folga.length;
    const bufferView = this.vistas.length - 1;
    this.listas.push({ bufferView, componentType: tipo, type: forma, count: quantos, ...mais });
    return this.listas.length - 1;
  }
}

/**
 * O tubo: as posições, as normais, os ossos de cada vértice e os triângulos.
 * @param {number} lados
 */
function criarTubo(lados) {
  const posicoes = [];
  const normais = [];
  const ossos = [];
  const pesos = [];
  const triangulos = [];
  for (let anel = 0; anel < ANEIS; anel++) {
    const y = (anel / (ANEIS - 1)) * ALTURA;
    const doDeCima = Math.min(1, Math.max(0, (y - 0.75) / 0.5));
    for (let lado = 0; lado < lados; lado++) {
      const volta = (lado / lados) * Math.PI * 2;
      posicoes.push(Math.cos(volta) * RAIO, y, Math.sin(volta) * RAIO);
      normais.push(Math.cos(volta), 0, Math.sin(volta));
      ossos.push(0, 1, 0, 0);
      pesos.push(1 - doDeCima, doDeCima, 0, 0);
      if (!anel) continue;
      const aqui = anel * lados + lado;
      const aoLado = anel * lados + ((lado + 1) % lados);
      triangulos.push(aqui - lados, aqui, aoLado - lados, aoLado - lados, aqui, aoLado);
    }
  }
  return { posicoes, normais, ossos, pesos, triangulos };
}

/**
 * @param {Bloco} bloco
 * @param {number} lados
 * @returns {object} A malha do glTF.
 */
function escreverTubo(bloco, lados) {
  const { posicoes, normais, ossos, pesos, triangulos } = criarTubo(lados);
  const quantos = posicoes.length / 3;
  const limites = { min: [-RAIO, 0, -RAIO], max: [RAIO, ALTURA, RAIO] };
  const attributes = {
    POSITION: bloco.juntar(Float32Array.from(posicoes), TIPO_FLOAT, "VEC3", quantos, limites),
    NORMAL: bloco.juntar(Float32Array.from(normais), TIPO_FLOAT, "VEC3", quantos),
    JOINTS_0: bloco.juntar(Uint8Array.from(ossos), TIPO_UBYTE, "VEC4", quantos),
    WEIGHTS_0: bloco.juntar(Float32Array.from(pesos), TIPO_FLOAT, "VEC4", quantos),
  };
  const lista = Uint16Array.from(triangulos);
  const indices = bloco.juntar(lista, TIPO_USHORT, "SCALAR", lista.length);
  return { primitives: [{ attributes, indices, material: 0 }] };
}

/**
 * A animação «dobrar»: o osso de cima vai e vem num segundo.
 * @param {Bloco} bloco
 */
function escreverAnimacao(bloco) {
  const tempos = Float32Array.from([0, 0.5, 1]);
  const [seno, cosseno] = [Math.sin(0.4), Math.cos(0.4)];
  const voltas = Float32Array.from([0, 0, 0, 1, 0, 0, seno, cosseno, 0, 0, 0, 1]);
  const input = bloco.juntar(tempos, TIPO_FLOAT, "SCALAR", 3, { min: [0], max: [1] });
  const output = bloco.juntar(voltas, TIPO_FLOAT, "VEC4", 3);
  return {
    name: "dobrar",
    samplers: [{ input, output, interpolation: "LINEAR" }],
    channels: [{ sampler: 0, target: { node: 1, path: "rotation" } }],
  };
}

/**
 * @param {number} tipo
 * @param {Buffer} dados
 */
function pedaco(tipo, dados) {
  const cabeca = Buffer.alloc(8);
  cabeca.writeUInt32LE(dados.length, 0);
  cabeca.writeUInt32LE(tipo, 4);
  return Buffer.concat([cabeca, dados]);
}

/**
 * @param {object} opcoes
 * @param {number} opcoes.lados Mais lados, mais triângulos.
 * @param {string[]} [opcoes.ossos] Os nomes do osso de baixo e do de cima.
 * @returns {Buffer}
 */
export function bonecoDeProva({ lados, ossos = ["um", "dois"] }) {
  const bloco = new Bloco();
  const malha = escreverTubo(bloco, lados);
  const animacao = escreverAnimacao(bloco);
  const inversas = Float32Array.from([
    ...[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    ...[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -1, 0, 1],
  ]);
  const inverseBindMatrices = bloco.juntar(inversas, TIPO_FLOAT, "MAT4", 2);
  const ficheiro = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0, 2] }],
    nodes: [
      { name: ossos[0], children: [1] },
      { name: ossos[1], translation: [0, 1, 0] },
      { name: "corpo", mesh: 0, skin: 0 },
    ],
    meshes: [malha],
    skins: [{ joints: [0, 1], inverseBindMatrices }],
    animations: [animacao],
    materials: [{ name: "pele", pbrMetallicRoughness: { baseColorFactor: [0.8, 0.3, 0.2, 1] } }],
    accessors: bloco.listas,
    bufferViews: bloco.vistas,
    buffers: [{ byteLength: bloco.tamanho }],
  };
  const texto = JSON.stringify(ficheiro);
  const json = Buffer.from(texto + " ".repeat((4 - (Buffer.byteLength(texto) % 4)) % 4));
  const corpo = [pedaco(0x4e4f534a, json), pedaco(0x004e4942, Buffer.concat(bloco.partes))];
  const cabeca = Buffer.alloc(12);
  cabeca.write("glTF", 0, "latin1");
  cabeca.writeUInt32LE(2, 4);
  cabeca.writeUInt32LE(12 + corpo[0].length + corpo[1].length, 8);
  return Buffer.concat([cabeca, ...corpo]);
}
