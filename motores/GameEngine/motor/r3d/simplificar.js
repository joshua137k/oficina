// Simplificação de malhas pelo erro quadrático: menos triângulos com a mesma forma.
// Trabalha com «pontos»: todos os vértices no mesmo sítio andam juntos. Assim uma costura de textura ou uma
// aresta viva, que têm vários vértices no mesmo ponto, nunca abrem um buraco.
import { FilaMin } from "./fila-min.js";

/** @type {WeakMap<object, Map<string, object>>} */
const CACHE = new WeakMap();

/** Números de uma matriz simétrica 4×4. */
const QUADRICA = 10;
/** O que pesa afastar-se da linha de uma borda aberta. */
const PESO_DA_BORDA = 25;
/** Quanto uma face pode rodar (cosseno) quando se tira um ponto. */
const RODAR_MAXIMO = 0.2;
/** Duas coordenadas de textura mais perto do que isto são a mesma. */
const MESMA_TEXTURA = 1e-4;

/**
 * O valor de v^T * Q * v, em que Q é a soma de dois pontos.
 * @param {Float64Array} q
 * @param {number} a O primeiro ponto.
 * @param {number} b O segundo ponto.
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @returns {number}
 */
function erroDosDois(q, a, b, x, y, z) {
  const i = a * QUADRICA;
  const j = b * QUADRICA;
  const soma = (k) => q[i + k] + q[j + k];
  return (
    soma(0) * x * x +
    2 * soma(1) * x * y +
    2 * soma(2) * x * z +
    2 * soma(3) * x +
    soma(4) * y * y +
    2 * soma(5) * y * z +
    2 * soma(6) * y +
    soma(7) * z * z +
    2 * soma(8) * z +
    soma(9)
  );
}

/**
 * Soma a um ponto o plano ax + by + cz + d = 0.
 * @param {Float64Array} q
 * @param {number} ponto
 * @param {number[]} plano [a, b, c, d]
 * @param {number} peso
 */
function somarPlano(q, ponto, plano, peso) {
  let onde = ponto * QUADRICA;
  for (let i = 0; i < 4; i++)
    for (let j = i; j < 4; j++) q[onde++] += plano[i] * plano[j] * peso;
}

/**
 * Junta os vértices que estão no mesmo sítio.
 * @param {Float32Array} posicao
 * @returns {{ pontoDe: Int32Array, lugar: Float64Array }} O ponto de cada vértice, e onde está cada ponto.
 */
function juntarPontos(posicao) {
  const vertices = posicao.length / 3;
  let maior = 0;
  for (const valor of posicao) maior = Math.max(maior, Math.abs(valor));
  const passo = maior * 1e-5 || 1;
  const pontoDe = new Int32Array(vertices);
  const lugar = [];
  /** @type {Map<string, number>} */
  const vistos = new Map();
  for (let i = 0; i < vertices; i++) {
    const [x, y, z] = [posicao[i * 3], posicao[i * 3 + 1], posicao[i * 3 + 2]];
    const chave = `${Math.round(x / passo)},${Math.round(y / passo)},${Math.round(z / passo)}`;
    let ponto = vistos.get(chave);
    if (ponto === undefined) {
      ponto = vistos.size;
      vistos.set(chave, ponto);
      lugar.push(x, y, z);
    }
    pontoDe[i] = ponto;
  }
  return { pontoDe, lugar: Float64Array.from(lugar) };
}

/** Uma malha a perder triângulos. */
class Simplificacao {
  /** @param {object} malha @param {ArrayLike<number>} indices */
  constructor(malha, indices) {
    const vertices = malha.posicao.length / 3;
    this.malha = malha;
    this.vertices = vertices;
    this.normal = malha.normal ? new Float32Array(malha.normal) : null;
    this.uv = malha.uv ? new Float32Array(malha.uv) : null;
    this.cor = malha.cor ? new Float32Array(malha.cor) : null;
    this.numerosDaCor = malha.cor ? Math.round(malha.cor.length / vertices) : 0;
    this.ossos = malha.ossos ? new Uint16Array(malha.ossos) : null;
    this.pesos = malha.pesos ? new Float32Array(malha.pesos) : null;
    this.indices = new Uint32Array(indices);
    const { pontoDe, lugar } = juntarPontos(malha.posicao);
    this.pontoDe = pontoDe;
    this.lugar = lugar;
    const pontos = lugar.length / 3;
    this.q = new Float64Array(pontos * QUADRICA);
    this.naBorda = new Uint8Array(pontos);
    this.versao = new Int32Array(pontos);
    this.pontoVivo = new Uint8Array(pontos).fill(1);
    this.vivo = new Uint8Array(this.indices.length / 3).fill(1);
    this.vivos = this.vivo.length;
    /** @type {number[][]} Os triângulos de cada ponto. */
    this.triangulosDe = Array.from({ length: pontos }, () => []);
    this.fila = new FilaMin();
    this._preparar();
  }

  /** @param {number} triangulo @param {number} canto 0 a 2 @returns {number} */
  _ponto(triangulo, canto) {
    return this.pontoDe[this.indices[triangulo * 3 + canto]];
  }

  /** @param {number} triangulo @param {number} ponto */
  _tem(triangulo, ponto) {
    return (
      this._ponto(triangulo, 0) === ponto ||
      this._ponto(triangulo, 1) === ponto ||
      this._ponto(triangulo, 2) === ponto
    );
  }

  /**
   * A normal de um triângulo, com o comprimento do dobro da área.
   * Um dos pontos pode fazer de conta que está noutro sítio.
   * @param {number} triangulo
   * @param {number} [trocado] O ponto que muda de sítio.
   * @param {number} [por] O ponto onde ele passa a estar.
   * @returns {number[]}
   */
  _cruz(triangulo, trocado = -1, por = -1) {
    const { lugar } = this;
    const [a, b, c] = [0, 1, 2].map((canto) => {
      const ponto = this._ponto(triangulo, canto);
      return (ponto === trocado ? por : ponto) * 3;
    });
    const ux = lugar[b] - lugar[a];
    const uy = lugar[b + 1] - lugar[a + 1];
    const uz = lugar[b + 2] - lugar[a + 2];
    const vx = lugar[c] - lugar[a];
    const vy = lugar[c + 1] - lugar[a + 1];
    const vz = lugar[c + 2] - lugar[a + 2];
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  }

  /** Os planos de cada ponto, as bordas abertas e a fila com todas as arestas. */
  _preparar() {
    /** @type {Map<number, { a: number, b: number, normal: number[], quantos: number }>} */
    const arestas = new Map();
    const pontos = this.pontoVivo.length;
    for (let t = 0; t < this.vivo.length; t++) {
      const cantos = [this._ponto(t, 0), this._ponto(t, 1), this._ponto(t, 2)];
      if (new Set(cantos).size < 3) {
        this.vivo[t] = 0;
        this.vivos--;
        continue;
      }
      const cruz = this._cruz(t);
      const dobro = Math.hypot(...cruz);
      const normal = dobro > 0 ? cruz.map((valor) => valor / dobro) : [0, 0, 0];
      const plano = this._planoEm(cantos[0], normal);
      cantos.forEach((ponto, k) => {
        this.triangulosDe[ponto].push(t);
        somarPlano(this.q, ponto, plano, dobro / 2);
        const outro = cantos[(k + 1) % 3];
        const chave = Math.min(ponto, outro) * pontos + Math.max(ponto, outro);
        const aresta = arestas.get(chave);
        if (aresta) aresta.quantos++;
        else arestas.set(chave, { a: ponto, b: outro, normal, quantos: 1 });
      });
    }
    for (const aresta of arestas.values()) if (aresta.quantos === 1) this._marcarBorda(aresta);
    for (const { a, b } of arestas.values()) this._juntarAresta(a, b);
  }

  /** @param {number} ponto @param {number[]} normal @returns {number[]} O plano que passa por um ponto. */
  _planoEm(ponto, normal) {
    const { lugar } = this;
    const p = ponto * 3;
    return [...normal, -(normal[0] * lugar[p] + normal[1] * lugar[p + 1] + normal[2] * lugar[p + 2])];
  }

  /**
   * Uma borda aberta ganha um plano em pé, para a linha dela não se mexer.
   * @param {{ a: number, b: number, normal: number[] }} aresta
   */
  _marcarBorda({ a, b, normal }) {
    const { lugar } = this;
    this.naBorda[a] = 1;
    this.naBorda[b] = 1;
    const [dx, dy, dz] = [0, 1, 2].map((k) => lugar[b * 3 + k] - lugar[a * 3 + k]);
    const emPe = [
      dy * normal[2] - dz * normal[1],
      dz * normal[0] - dx * normal[2],
      dx * normal[1] - dy * normal[0],
    ];
    const tamanho = Math.hypot(...emPe);
    if (!(tamanho > 0)) return;
    const plano = this._planoEm(a, emPe.map((valor) => valor / tamanho));
    const peso = PESO_DA_BORDA * (dx * dx + dy * dy + dz * dz);
    somarPlano(this.q, a, plano, peso);
    somarPlano(this.q, b, plano, peso);
  }

  /** Põe na fila as duas maneiras de tirar uma aresta. @param {number} a @param {number} b */
  _juntarAresta(a, b) {
    this._juntarTroca(a, b);
    this._juntarTroca(b, a);
  }

  /** @param {number} sai O ponto que desaparece. @param {number} fica O ponto que toma o lugar dele. */
  _juntarTroca(sai, fica) {
    const { lugar, versao } = this;
    const [x, y, z] = [lugar[fica * 3], lugar[fica * 3 + 1], lugar[fica * 3 + 2]];
    const tamanho = Math.hypot(lugar[sai * 3] - x, lugar[sai * 3 + 1] - y, lugar[sai * 3 + 2] - z);
    // numa zona plana o erro é sempre zero: as arestas curtas saem primeiro
    const desempate = 1e-5 * tamanho ** 4;
    const erro = Math.max(0, erroDosDois(this.q, sai, fica, x, y, z)) + desempate;
    this.fila.juntar({ erro, sai, fica, versaoSai: versao[sai], versaoFica: versao[fica] });
  }

  /** @param {number} ponto @returns {Set<number>} */
  _vizinhos(ponto) {
    const vizinhos = new Set();
    for (const t of this.triangulosDe[ponto])
      if (this.vivo[t]) for (let k = 0; k < 3; k++) vizinhos.add(this._ponto(t, k));
    vizinhos.delete(ponto);
    return vizinhos;
  }

  /**
   * Tirar este ponto estraga a forma? Vê as bordas, os buracos e as faces que se viram.
   * @param {number} sai
   * @param {number} fica
   * @param {number[]} daAresta Os triângulos que têm os dois.
   * @returns {boolean}
   */
  _estraga(sai, fica, daAresta) {
    // um ponto da borda só anda ao longo dela
    if (this.naBorda[sai] && daAresta.length !== 1) return true;
    const doSai = this._vizinhos(sai);
    let comuns = 0;
    for (const vizinho of this._vizinhos(fica)) if (doSai.has(vizinho)) comuns++;
    if (comuns > daAresta.length) return true;
    for (const t of this.triangulosDe[sai]) {
      if (!this.vivo[t] || this._tem(t, fica)) continue;
      const antes = this._cruz(t);
      const depois = this._cruz(t, sai, fica);
      const tamanhos = Math.hypot(...antes) * Math.hypot(...depois);
      const lado = antes[0] * depois[0] + antes[1] * depois[1] + antes[2] * depois[2];
      if (!(lado > tamanhos * RODAR_MAXIMO)) return true;
    }
    return false;
  }

  /**
   * Para que vértice vai cada um dos vértices do ponto que sai. Quem não tem um par na aresta, mas tem a mesma
   * textura de quem tem, só muda de sítio: é uma aresta viva. Com outra textura, é uma costura: não se pode tirar.
   * @param {number} sai
   * @param {number} fica
   * @param {number[]} daAresta
   * @returns {{ pares: Map<number, number>, seguem: Map<number, number> } | null}
   */
  _pares(sai, fica, daAresta) {
    /** @type {Map<number, number>} */
    const pares = new Map();
    for (const t of daAresta) {
      const cantos = [0, 1, 2].map((k) => this.indices[t * 3 + k]);
      const de = cantos.find((vertice) => this.pontoDe[vertice] === sai);
      const para = cantos.find((vertice) => this.pontoDe[vertice] === fica);
      pares.set(de, para);
    }
    /** @type {Map<number, number>} */
    const seguem = new Map();
    for (const t of this.triangulosDe[sai]) {
      if (!this.vivo[t] || this._tem(t, fica)) continue;
      const vertice = [0, 1, 2].map((k) => this.indices[t * 3 + k]).find((v) => this.pontoDe[v] === sai);
      if (pares.has(vertice) || seguem.has(vertice)) continue;
      const igual = [...pares.keys()].find((outro) => this._mesmaTextura(vertice, outro));
      if (igual === undefined) return null;
      seguem.set(vertice, pares.get(igual));
    }
    return { pares, seguem };
  }

  /** @param {number} a @param {number} b @returns {boolean} */
  _mesmaTextura(a, b) {
    const { uv } = this;
    if (!uv) return true;
    return (
      Math.abs(uv[a * 2] - uv[b * 2]) < MESMA_TEXTURA &&
      Math.abs(uv[a * 2 + 1] - uv[b * 2 + 1]) < MESMA_TEXTURA
    );
  }

  /**
   * Um vértice passa para outro ponto, mas guarda a normal e a cor dele.
   * @param {number} vertice
   * @param {number} para
   */
  _mudarDeSitio(vertice, para) {
    this.pontoDe[vertice] = this.pontoDe[para];
    if (this.uv) this.uv.copyWithin(vertice * 2, para * 2, para * 2 + 2);
    if (this.ossos) this.ossos.copyWithin(vertice * 4, para * 4, para * 4 + 4);
    if (this.pesos) this.pesos.copyWithin(vertice * 4, para * 4, para * 4 + 4);
  }

  /**
   * Tira um ponto, se der.
   * @param {number} sai
   * @param {number} fica
   */
  _tirarPonto(sai, fica) {
    const daAresta = this.triangulosDe[sai].filter((t) => this.vivo[t] && this._tem(t, fica));
    if (!daAresta.length || this._estraga(sai, fica, daAresta)) return;
    const trocas = this._pares(sai, fica, daAresta);
    if (!trocas) return;
    for (const t of daAresta) this.vivo[t] = 0;
    this.vivos -= daAresta.length;
    for (const t of this.triangulosDe[sai]) {
      if (!this.vivo[t]) continue;
      for (let k = t * 3; k < t * 3 + 3; k++)
        this.indices[k] = trocas.pares.get(this.indices[k]) ?? this.indices[k];
      this.triangulosDe[fica].push(t);
    }
    for (const [vertice, para] of trocas.seguem) this._mudarDeSitio(vertice, para);
    this.triangulosDe[sai] = [];
    this.triangulosDe[fica] = this.triangulosDe[fica].filter((t) => this.vivo[t]);
    for (let k = 0; k < QUADRICA; k++) this.q[fica * QUADRICA + k] += this.q[sai * QUADRICA + k];
    this.pontoVivo[sai] = 0;
    this.versao[fica]++;
    for (const vizinho of this._vizinhos(fica)) this._juntarAresta(fica, vizinho);
  }

  /**
   * Tira pontos até sobrarem estes triângulos, ou até não haver mais nenhum que se possa tirar.
   * @param {number} alvo
   */
  reduzir(alvo) {
    while (this.vivos > alvo) {
      const troca = this.fila.tirar();
      if (!troca) return;
      const { sai, fica, versaoSai, versaoFica } = troca;
      if (!this.pontoVivo[sai] || !this.pontoVivo[fica]) continue;
      if (this.versao[sai] !== versaoSai || this.versao[fica] !== versaoFica) continue;
      this._tirarPonto(sai, fica);
    }
  }

  /** Uma face lisa, com vértices só dela, fica com a normal do sítio novo. */
  _acertarFacesLisas() {
    const { normal, indices } = this;
    if (!normal) return;
    const usos = new Uint8Array(this.vertices);
    for (let i = 0; i < indices.length; i++)
      if (this.vivo[Math.floor(i / 3)]) usos[indices[i]] = Math.min(2, usos[indices[i]] + 1);
    const igual = (a, b) => [0, 1, 2].every((k) => Math.abs(normal[a * 3 + k] - normal[b * 3 + k]) < 1e-3);
    for (let t = 0; t < this.vivo.length; t++) {
      if (!this.vivo[t]) continue;
      const [a, b, c] = indices.subarray(t * 3, t * 3 + 3);
      if (usos[a] + usos[b] + usos[c] !== 3 || !igual(a, b) || !igual(b, c)) continue;
      const cruz = this._cruz(t);
      const tamanho = Math.hypot(...cruz);
      // há modelos com as faces ao contrário das normais: a luz fica do lado em que estava
      const lado = Math.sign(cruz[0] * normal[a * 3] + cruz[1] * normal[a * 3 + 1] + cruz[2] * normal[a * 3 + 2]);
      if (!(tamanho > 0) || !lado) continue;
      for (const vertice of [a, b, c])
        for (let k = 0; k < 3; k++) normal[vertice * 3 + k] = (cruz[k] / tamanho) * lado;
    }
  }

  /** @returns {object} A malha que ficou, só com os vértices que usa. */
  fim() {
    this._acertarFacesLisas();
    const novo = new Int32Array(this.vertices).fill(-1);
    /** @type {number[]} */
    const ficam = [];
    const indices = new Uint32Array(this.vivos * 3);
    let escritos = 0;
    for (let i = 0; i < this.indices.length; i++) {
      if (!this.vivo[Math.floor(i / 3)]) continue;
      const vertice = this.indices[i];
      if (novo[vertice] < 0) novo[vertice] = ficam.push(vertice) - 1;
      indices[escritos++] = novo[vertice];
    }
    const copiar = (de, numeros) => {
      const para = new de.constructor(ficam.length * numeros);
      ficam.forEach((v, i) => para.set(de.subarray(v * numeros, (v + 1) * numeros), i * numeros));
      return para;
    };
    const posicao = new Float32Array(ficam.length * 3);
    ficam.forEach((v, i) => {
      const ponto = this.pontoDe[v] * 3;
      posicao.set(this.lugar.subarray(ponto, ponto + 3), i * 3);
    });
    const saida = {
      posicao,
      normal: this.normal && copiar(this.normal, 3),
      uv: this.uv && copiar(this.uv, 2),
      indices,
    };
    if (this.cor) saida.cor = copiar(this.cor, this.numerosDaCor);
    if (this.ossos) saida.ossos = copiar(this.ossos, 4);
    if (this.pesos) saida.pesos = copiar(this.pesos, 4);
    return saida;
  }
}

/**
 * Simplifica uma malha para uma parte dos triângulos dela (0.25 é um quarto).
 * Não faz buracos: as costuras da textura, as arestas vivas e as bordas abertas ficam no sítio. Por isso pode
 * parar antes do que se pediu. As formas (expressões da cara) não passam para a malha nova.
 * O resultado fica guardado por malha e por parte.
 * @param {object} malha { posicao, normal, uv, cor?, ossos?, pesos?, indices }
 * @param {number} [fracao] Entre 0.05 e 1.
 * @returns {object} A malha nova, ou a mesma se já for pequena.
 */
export function simplificar(malha, fracao = 0.5) {
  if (!malha?.posicao) return malha;
  const parte = Math.max(0.05, Math.min(1, Number(fracao) || 0.5));
  const indices = malha.indices ?? Uint32Array.from({ length: malha.posicao.length / 3 }, (_, i) => i);
  const triangulos = Math.floor(indices.length / 3);
  if (parte >= 0.99 || triangulos < 24) return malha;
  const chave = parte.toFixed(3);
  let guardadas = CACHE.get(malha);
  if (!guardadas) {
    guardadas = new Map();
    CACHE.set(malha, guardadas);
  }
  let resultado = guardadas.get(chave);
  if (!resultado) {
    const trabalho = new Simplificacao(malha, indices);
    trabalho.reduzir(Math.max(12, Math.round(triangulos * parte)));
    resultado = trabalho.fim();
    guardadas.set(chave, resultado);
  }
  return resultado;
}
