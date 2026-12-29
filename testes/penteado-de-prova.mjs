// Um penteado feito à mão para as provas: uma esfera com cabelo comprido, e o escritor do ficheiro .fios.

const PONTOS = 16;
const PONTOS_DA_GUIA = 14;
/** O meio da cabeça de prova, em metros, e o raio dela. */
export const CABECA = [0, 1.6, 0];
export const RAIO = 0.1;

/** Números ao acaso, sempre os mesmos. @param {number} semente */
function dado(semente) {
  let estado = semente;
  return () => {
    estado = (estado * 1664525 + 1013904223) % 4294967296;
    return estado / 4294967296;
  };
}

/**
 * Escreve um .fios.
 * @param {object} json Sem «listas».
 * @param {Record<string, ArrayBufferView>} listas
 * @returns {Uint8Array}
 */
export function escreverFios(json, listas) {
  const lugares = {};
  let fim = 0;
  for (const [nome, lista] of Object.entries(listas)) {
    lugares[nome] = { onde: fim, bytes: lista.byteLength };
    fim += Math.ceil(lista.byteLength / 4) * 4;
  }
  const texto = new TextEncoder().encode(JSON.stringify({ ...json, listas: lugares }));
  const tamanho = Math.ceil(texto.length / 4) * 4;
  const ficheiro = new Uint8Array(12 + tamanho + fim);
  const vista = new DataView(ficheiro.buffer);
  ficheiro.set(new TextEncoder().encode("FIOS"));
  vista.setUint32(4, 1, true);
  vista.setUint32(8, tamanho, true);
  ficheiro.fill(32, 12, 12 + tamanho);
  ficheiro.set(texto, 12);
  for (const [nome, lista] of Object.entries(listas)) {
    const bytes = new Uint8Array(lista.buffer, lista.byteOffset, lista.byteLength);
    ficheiro.set(bytes, 12 + tamanho + lugares[nome].onde);
  }
  return ficheiro;
}

/**
 * Um fio que sai da cabeça, contorna-a e cai.
 * @param {number[]} raiz Um ponto da esfera, de tamanho 1.
 * @param {number} comprido Em metros.
 * @param {number} pontos
 */
function fioQueCai(raiz, comprido, pontos) {
  const passo = comprido / (pontos - 1);
  const lugar = raiz.map((valor, eixo) => CABECA[eixo] + valor * RAIO);
  // o de cima de todo já nasce deitado para um lado: a direito para cima, caía para onde calhasse
  const deitado = Math.max(1, 0.5 / (Math.hypot(raiz[0], raiz[2]) + 1e-6));
  const direcao = [raiz[0] * deitado, raiz[1], raiz[2] * deitado];
  const lista = [...lugar];
  for (let i = 1; i < pontos; i++) {
    direcao[1] -= i > 1 ? 14 * passo : 0;
    let tamanho = Math.hypot(...direcao);
    for (let eixo = 0; eixo < 3; eixo++) lugar[eixo] += (direcao[eixo] / tamanho) * passo;
    // por fora da cabeça
    const longe = lugar.map((valor, eixo) => valor - CABECA[eixo]);
    tamanho = Math.hypot(...longe);
    const fora = Math.max(tamanho, RAIO + 0.008);
    for (let eixo = 0; eixo < 3; eixo++) {
      lugar[eixo] = CABECA[eixo] + (longe[eixo] / tamanho) * fora;
      direcao[eixo] = lugar[eixo] - lista[lista.length - 3 + eixo];
    }
    // à distância certa do anterior
    tamanho = Math.hypot(...direcao);
    for (let eixo = 0; eixo < 3; eixo++) {
      direcao[eixo] /= tamanho;
      lugar[eixo] = lista[lista.length - 3 + eixo] + direcao[eixo] * passo;
    }
    lista.push(...lugar);
  }
  return lista;
}

/** Pontos espalhados por igual na parte de cima da esfera. @param {number} quantos */
function espalhar(quantos) {
  return Array.from({ length: quantos }, (_, i) => {
    const alto = 1 - ((i + 0.5) / quantos) * 1.25;
    const raio = Math.sqrt(1 - alto * alto);
    const angulo = i * 2.399963;
    return [Math.cos(angulo) * raio, alto, Math.sin(angulo) * raio];
  });
}

/**
 * As três guias mais perto de uma raiz, com pesos que somam 255.
 * @param {number[]} raiz
 * @param {number[][]} raizes As das guias.
 */
function guiasDe(raiz, raizes) {
  const perto = raizes
    .map((outra, qual) => ({ qual, longe: Math.hypot(...outra.map((v, i) => v - raiz[i])) }))
    .sort((a, b) => a.longe - b.longe)
    .slice(0, 3);
  const forcas = perto.map(({ longe }) => 1 / (longe + 0.02));
  const soma = forcas[0] + forcas[1] + forcas[2];
  const pesos = forcas.map((forca) => Math.round((forca / soma) * 255));
  pesos[0] = 255 - pesos[1] - pesos[2];
  return { quais: perto.map(({ qual }) => qual), pesos };
}

const CAPSULAS = [
  { osso: "head", de: CABECA, ate: [0, 1.601, 0], raio: RAIO },
  { osso: "neck", de: [0, 1.4, 0], ate: [0, 1.52, 0], raio: 0.05 },
  { osso: "spine", de: [-0.15, 1.36, 0], ate: [0.15, 1.36, 0], raio: 0.055 },
];

/**
 * @param {object} [opcoes]
 * @param {number} [opcoes.guias]
 * @param {number} [opcoes.fios]
 * @param {number} [opcoes.comprido] Em metros.
 * @param {number} [opcoes.caracol] O raio da volta de cada caracol, em metros.
 * @param {object} [opcoes.fisica]
 * @param {object[]} [opcoes.choque] As cápsulas.
 * @returns {Uint8Array} O ficheiro .fios.
 */
export function penteadoDeProva(opcoes = {}) {
  const { guias = 200, fios = 6000, comprido = 0.3, caracol = 0.001 } = opcoes;
  const { fisica = {}, choque = CAPSULAS } = opcoes;
  const acaso = dado(7);
  const raizes = espalhar(guias);
  const repouso = Float32Array.from(
    raizes.flatMap((raiz) => fioQueCai(raiz, comprido, PONTOS_DA_GUIA)),
  );
  const caixa = { min: [-0.5, 1, -0.5], max: [0.5, 2, 0.5] };
  const posicoes = new Uint16Array(fios * PONTOS * 4);
  const quais = new Uint16Array(fios * 4);
  const pesos = new Uint8Array(fios * 4);
  const lugares = espalhar(fios).sort(() => acaso() - 0.5);
  lugares.forEach((raiz, fio) => {
    const fase = acaso() * 6.283;
    const caminho = fioQueCai(raiz, comprido * (0.9 + acaso() * 0.1), PONTOS);
    for (let i = 0; i < PONTOS; i++) {
      const volta = Math.min(1, i / 4) * caracol;
      const angulo = fase + i * 1.4;
      const desvio = [Math.cos(angulo) * volta, 0, Math.sin(angulo) * volta];
      for (let eixo = 0; eixo < 3; eixo++) {
        const valor = caminho[i * 3 + eixo] + desvio[eixo] - caixa.min[eixo];
        posicoes[(fio * PONTOS + i) * 4 + eixo] = Math.round(valor * 65535);
      }
    }
    const segue = guiasDe(raiz, raizes);
    quais.set(segue.quais, fio * 4);
    pesos.set([...segue.pesos, Math.floor(acaso() * 256)], fio * 4);
  });
  const json = {
    nome: "prova",
    autor: "Oficina",
    licenca: "CC0",
    osso: "head",
    fios,
    pontos: PONTOS,
    guias,
    pontosDaGuia: PONTOS_DA_GUIA,
    caixa,
    grossura: { raiz: 0.00012, ponta: 0.00004 },
    cor: { raiz: [0.05, 0.02, 0.01], ponta: [0.12, 0.06, 0.03] },
    fisica: { rigidez: 0.15, caracol: 0, peso: 1, aberto: 0.3, ...fisica },
    choque,
    esconder: ["cabelo*"],
  };
  return escreverFios(json, { posicoes, guias: repouso, quais, pesos });
}
