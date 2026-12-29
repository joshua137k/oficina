// A pele de uma pessoa .glb, para os testes do cabelo: a que distância está um ponto, e se está dentro.
import { readFileSync } from "node:fs";

const CASA = 0.008;
/** Mais longe do que isto não interessa. */
const LONGE = 0.04;

/** @param {number[]} a @param {number[]} b */
const menos = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
/** @param {number[]} a @param {number[]} b */
const interno = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * O ponto do triângulo mais perto de `ponto`, em pesos dos três cantos (Ericson, «Real-Time Collision Detection»).
 * @param {number[]} ponto @param {number[]} a @param {number[]} b @param {number[]} c
 * @returns {number[]}
 */
function maisPerto(ponto, a, b, c) {
  const ab = menos(b, a);
  const ac = menos(c, a);
  const deA = menos(ponto, a);
  const abA = interno(ab, deA);
  const acA = interno(ac, deA);
  if (abA <= 0 && acA <= 0) return [1, 0, 0];
  const deB = menos(ponto, b);
  const abB = interno(ab, deB);
  const acB = interno(ac, deB);
  if (abB >= 0 && acB <= abB) return [0, 1, 0];
  const pesoC = abA * acB - abB * acA;
  if (pesoC <= 0 && abA >= 0 && abB <= 0) return [1 - abA / (abA - abB), abA / (abA - abB), 0];
  const deC = menos(ponto, c);
  const abC = interno(ab, deC);
  const acC = interno(ac, deC);
  if (acC >= 0 && abC <= acC) return [0, 0, 1];
  const pesoB = abC * acA - abA * acC;
  if (pesoB <= 0 && acA >= 0 && acC <= 0) return [1 - acA / (acA - acC), 0, acA / (acA - acC)];
  const pesoA = abB * acC - abC * acB;
  if (pesoA <= 0 && acB - abB >= 0 && abC - acC >= 0) {
    const parte = (acB - abB) / (acB - abB + (abC - acC));
    return [0, 1 - parte, parte];
  }
  const soma = pesoA + pesoB + pesoC;
  return [pesoA / soma, pesoB / soma, pesoC / soma];
}

/** Lê o JSON e a parte binária de um .glb. @param {string} caminho */
export function lerGlb(caminho) {
  const dados = readFileSync(caminho);
  const tamanho = dados.readUInt32LE(12);
  const json = JSON.parse(dados.toString("utf8", 20, 20 + tamanho));
  return { json, binario: dados.subarray(28 + tamanho) };
}

/** Uma lista do .glb, sem mexer nela. @param {ReturnType<typeof lerGlb>} glb @param {number} qual */
function listaDoGlb({ json, binario }, qual) {
  const acesso = json.accessors[qual];
  const vista = json.bufferViews[acesso.bufferView];
  const largura = { SCALAR: 1, VEC3: 3 }[acesso.type];
  const Tipo = { 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[acesso.componentType];
  const inicio = binario.byteOffset + (vista.byteOffset ?? 0) + (acesso.byteOffset ?? 0);
  const bytes = acesso.count * largura * Tipo.BYTES_PER_ELEMENT;
  return new Tipo(binario.buffer.slice(inicio, inicio + bytes));
}

/** A malha com o material pedido, arrumada em casas para se achar depressa o que está perto. */
export class Malha {
  /** @param {ReturnType<typeof lerGlb>} glb @param {string} material O começo do nome do material. */
  constructor(glb, material) {
    const partes = glb.json.meshes.flatMap((malha) => malha.primitives);
    const parte = partes.find((uma) => glb.json.materials[uma.material]?.name.startsWith(material));
    if (!parte) throw new Error(`não há material ${material}`);
    /** @type {Float32Array} */
    this.pontos = listaDoGlb(glb, parte.attributes.POSITION);
    /** @type {Float32Array} */
    this.normais = listaDoGlb(glb, parte.attributes.NORMAL);
    /** @type {Uint16Array | Uint32Array} */
    this.indices = listaDoGlb(glb, parte.indices);
    /** @type {Map<string, number[]>} */
    this.casas = new Map();
    /** A distância do meio de cada casa, das que já se perguntaram. @type {Map<string, number>} */
    this.meios = new Map();
    for (let inicio = 0; inicio < this.indices.length; inicio += 3) this.arrumar(inicio);
  }

  /** @param {Float32Array} lista @param {number} qual */
  tres(lista, qual) {
    return [lista[qual * 3], lista[qual * 3 + 1], lista[qual * 3 + 2]];
  }

  /** Põe um triângulo nas casas em que a caixa dele toca. @param {number} inicio */
  arrumar(inicio) {
    const cantos = [0, 1, 2].map((i) => this.tres(this.pontos, this.indices[inicio + i]));
    const de = [0, 1, 2].map((eixo) =>
      Math.floor(Math.min(...cantos.map((canto) => canto[eixo])) / CASA),
    );
    const ate = [0, 1, 2].map((eixo) =>
      Math.floor(Math.max(...cantos.map((canto) => canto[eixo])) / CASA),
    );
    for (let x = de[0]; x <= ate[0]; x++) {
      for (let y = de[1]; y <= ate[1]; y++) {
        for (let z = de[2]; z <= ate[2]; z++) {
          const chave = `${x},${y},${z}`;
          if (!this.casas.has(chave)) this.casas.set(chave, []);
          this.casas.get(chave).push(inicio);
        }
      }
    }
  }

  /**
   * O mesmo que `distancia`, muito mais depressa: longe da pele responde com a distância do meio da casa.
   * @param {number[]} ponto
   * @returns {number}
   */
  distanciaDepressa(ponto) {
    const casa = ponto.map((valor) => Math.floor(valor / CASA));
    const chave = casa.join();
    if (!this.meios.has(chave)) {
      this.meios.set(chave, this.distancia(casa.map((valor) => (valor + 0.5) * CASA)));
    }
    const meio = this.meios.get(chave);
    // nenhum ponto da casa está mais longe do meio do que meia diagonal
    return Math.abs(meio) > CASA * 0.87 ? meio : this.distancia(ponto);
  }

  /**
   * A distância à malha (negativa por dentro), ou Infinity se passar de `LONGE`.
   * @param {number[]} ponto
   * @returns {number}
   */
  distancia(ponto) {
    const casa = ponto.map((valor) => Math.floor(valor / CASA));
    let melhor = LONGE;
    let sinal = Infinity;
    for (let volta = 0; volta * CASA <= LONGE && (volta - 1) * CASA < melhor; volta++) {
      for (const inicio of this.triangulosDaVolta(casa, volta)) {
        const quais = [0, 1, 2].map((i) => this.indices[inicio + i]);
        const cantos = quais.map((qual) => this.tres(this.pontos, qual));
        const pesos = maisPerto(ponto, ...cantos);
        const juntar = (lista) =>
          [0, 1, 2].map((eixo) => pesos.reduce((soma, peso, i) => soma + peso * lista[i][eixo], 0));
        const daqui = menos(ponto, juntar(cantos));
        const longe = Math.hypot(...daqui);
        if (longe >= melhor) continue;
        melhor = longe;
        const normal = juntar(quais.map((qual) => this.tres(this.normais, qual)));
        sinal = interno(daqui, normal) < 0 ? -1 : 1;
      }
    }
    return sinal * melhor;
  }

  /** Os triângulos das casas a `volta` casas de distância. @param {number[]} casa @param {number} volta */
  *triangulosDaVolta([cx, cy, cz], volta) {
    for (let x = -volta; x <= volta; x++) {
      for (let y = -volta; y <= volta; y++) {
        const naBorda = Math.max(Math.abs(x), Math.abs(y)) === volta;
        for (let z = -volta; z <= volta; z += naBorda || !volta ? 1 : volta * 2) {
          yield* this.casas.get(`${cx + x},${cy + y},${cz + z}`) ?? [];
        }
      }
    }
  }
}
