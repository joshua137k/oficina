// Os saltos que o mapa de navegação descobre sozinho: buracos, quedas e beiras a que se sobe.
// Não sabe nada de nós nem da página. Usado por navegacao.js.

/** Os oito lados para onde se pode saltar, em casas. */
const LADOS = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];
/** Em quantos bocados se prova o arco de um salto. */
const BOCADOS = 8;
/** Quanto o arco sobe acima da beira mais alta, em metros. */
export const ALTO_DO_ARCO = 0.5;
/** Quanto custa um salto a mais do que andar o mesmo, em metros: só se salta quando compensa. */
const CUSTO_DE_SALTAR = 1.5;

/**
 * Uma passagem que não se faz a andar: um salto, uma escada, ou o que um jogo quiser.
 * @typedef {object} Passagem
 * @property {"salto" | "escada" | "andar"} tipo
 * @property {number} de A casa onde começa.
 * @property {number} ate A casa onde acaba.
 * @property {number[]} a O ponto onde começa.
 * @property {number[]} b O ponto onde acaba.
 * @property {number} custo Em metros de caminho a pé.
 * @property {number} teto A altura livre por cima do arco, em metros.
 * @property {unknown} dados O que quem a criou quiser guardar.
 */

/**
 * O que a procura precisa de saber do mapa.
 * @typedef {object} Mapa
 * @property {number} nx
 * @property {number} nz
 * @property {number} celula O lado de uma casa, em metros.
 * @property {number} altura De quem anda, em metros.
 * @property {number} subir O maior desnível que se vence a andar.
 * @property {(i: number, k: number) => number[]} casasEm As casas de uma coluna, da mais alta para a mais baixa.
 * @property {(casa: number) => number[]} ponto
 * @property {(casa: number) => number} folga A distância à beira ou à parede mais perto.
 * @property {(casa: number, ate: number[], raio: number) => number} direto A casa onde se chega a direito, ou -1.
 * @property {(origem: number[], direcao: number[], max: number) => { distancia: number } | null} raio
 */

/**
 * @typedef {object} MedidasDoSalto
 * @property {number} saltar A largura do maior buraco, em metros. 0: não salta buracos.
 * @property {number} cair De que altura se deixa cair, em metros.
 * @property {number} trepar A que altura salta para cima, em metros.
 * @property {number} [raio] De quem salta, em metros.
 */

/**
 * Há espaço para o corpo ao longo do arco?
 * @param {Mapa["raio"]} raio
 * @param {number[]} partida
 * @param {number[]} chegada
 * @param {number} altura De quem salta.
 * @returns {boolean}
 */
export function arcoLivre(raio, partida, chegada, altura) {
  const sobe = chegada[1] - partida[1];
  const alto = Math.max(sobe, 0) + ALTO_DO_ARCO;
  // o tempo que leva a subir até ao alto e a cair dele, com a gravidade a valer 2
  const aSubir = Math.sqrt(alto);
  const aoTodo = aSubir + Math.sqrt(alto - sobe);
  const noArco = (parte, acima) => {
    const y = partida[1] + alto - (parte * aoTodo - aSubir) ** 2;
    return [
      partida[0] + (chegada[0] - partida[0]) * parte,
      y + acima,
      partida[2] + (chegada[2] - partida[2]) * parte,
    ];
  };
  for (const acima of [0.15, altura * 0.9]) {
    for (let bocado = 0; bocado < BOCADOS; bocado++) {
      const de = noArco(bocado / BOCADOS, acima);
      const ate = noArco((bocado + 1) / BOCADOS, acima);
      const direcao = ate.map((valor, eixo) => valor - de[eixo]);
      if (raio(de, direcao, Math.hypot(...direcao))) return false;
    }
  }
  return true;
}

/**
 * Quanto se pode subir a meio do salto sem bater com a cabeça.
 * @param {Mapa["raio"]} raio
 * @param {number[]} partida
 * @param {number[]} chegada
 * @returns {number} Em metros acima do ponto de partida. Até 20.
 */
export function tetoDoSalto(raio, partida, chegada) {
  const deCima = Math.max(partida[1], chegada[1]) + 0.3;
  const livres = [0.25, 0.5, 0.75].map((parte) => {
    const ponto = [
      partida[0] + (chegada[0] - partida[0]) * parte,
      deCima,
      partida[2] + (chegada[2] - partida[2]) * parte,
    ];
    return raio(ponto, [0, 1, 0], 20)?.distancia ?? 20;
  });
  return Math.min(...livres) + deCima - partida[1];
}

/** Percorre o mapa casa a casa, aos bocados, e guarda os saltos que encontra. */
export class ProcuraDeSaltos {
  /**
   * @param {Mapa} mapa
   * @param {MedidasDoSalto} medidas
   */
  constructor(mapa, { saltar = 0, cair = 0, trepar = 0, raio = 0.4 }) {
    /** @type {Mapa} */
    this.mapa = mapa;
    /** @type {Required<MedidasDoSalto>} */
    this.medidas = { saltar, cair, trepar, raio };
    /** @type {number} A coluna que se está a ver. */
    this.coluna = 0;
    /** @type {Passagem[]} */
    this.saltos = [];
  }

  /** @returns {boolean} Há alguma coisa para procurar? */
  get precisa() {
    const { saltar, cair, trepar } = this.medidas;
    return saltar > 0 || cair > 0 || trepar > 0;
  }

  /**
   * @param {number} fim Até que hora se pode trabalhar (performance.now()).
   * @returns {boolean} true quando acabou.
   */
  ler(fim) {
    const { nx, nz, casasEm } = this.mapa;
    if (!this.precisa) return true;
    while (this.coluna < nx * nz) {
      const i = Math.floor(this.coluna / nz);
      const k = this.coluna % nz;
      for (const casa of casasEm(i, k)) this.verCasa(casa, i, k);
      this.coluna++;
      if (performance.now() > fim) break;
    }
    return this.coluna === nx * nz;
  }

  /**
   * Só interessa a última fila de casas onde ainda se cabe, junto a uma beira.
   * @param {number} casa
   * @param {number} i
   * @param {number} k
   */
  verCasa(casa, i, k) {
    const { mapa, medidas } = this;
    const folga = mapa.folga(casa);
    if (folga < medidas.raio || folga > medidas.raio + mapa.celula * 1.5) return;
    for (const lado of LADOS) {
      const salto = this.procurar(casa, i, k, lado);
      if (salto) this.saltos.push(salto);
    }
  }

  /**
   * Anda para um lado, por cima do que houver, até encontrar onde pousar.
   * @param {number} casa
   * @param {number} i
   * @param {number} k
   * @param {number[]} lado
   * @returns {Passagem | null}
   */
  procurar(casa, i, k, [ladoI, ladoK]) {
    const { mapa, medidas } = this;
    const passo = mapa.celula * Math.hypot(ladoI, ladoK);
    // a largura do buraco, mais o corpo dos dois lados, e uma casa porque as medidas são em casas
    const longe = medidas.saltar + 2 * medidas.raio + 2 * mapa.celula;
    const partida = mapa.ponto(casa);
    for (let volta = 1; volta * passo <= longe; volta++) {
      const casas = mapa.casasEm(i + ladoI * volta, k + ladoK * volta);
      for (const ate of casas) {
        if (mapa.folga(ate) < medidas.raio) continue;
        const chegada = mapa.ponto(ate);
        if (mapa.direto(casa, chegada, medidas.raio) === ate) return null; // vai-se a pé
        if (
          this.cabe(chegada[1] - partida[1]) &&
          arcoLivre(mapa.raio, partida, chegada, mapa.altura)
        ) {
          return this.fazer(casa, ate, partida, chegada);
        }
      }
    }
    return null;
  }

  /** @param {number} sobe Em metros. @returns {boolean} */
  cabe(sobe) {
    const { saltar, cair, trepar } = this.medidas;
    if (Math.abs(sobe) <= this.mapa.subir) return saltar > 0;
    return sobe > 0 ? sobe <= trepar : -sobe <= cair;
  }

  /**
   * @param {number} de
   * @param {number} ate
   * @param {number[]} partida
   * @param {number[]} chegada
   * @returns {Passagem}
   */
  fazer(de, ate, partida, chegada) {
    const longe = Math.hypot(chegada[0] - partida[0], chegada[2] - partida[2]);
    const custo = longe * 1.1 + Math.abs(chegada[1] - partida[1]) + CUSTO_DE_SALTAR;
    const teto = tetoDoSalto(this.mapa.raio, partida, chegada);
    return { tipo: "salto", de, ate, a: partida, b: chegada, custo, teto, dados: null };
  }
}
