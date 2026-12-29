// A que altura está a água em cada sítio. Serve para os corpos boiarem e para os guiões perguntarem.

/** Uma casa conta como água quando tem pelo menos estas gotas. Menos do que isso são salpicos. */
const GOTAS_PARA_SER_AGUA = 2;

export class MapaDeAltura {
  /** @param {import("./liquido.js").Liquido} liquido */
  constructor(liquido) {
    const [nx, ny, nz] = liquido.casas;
    /** @type {import("./liquido.js").Liquido} */
    this.liquido = liquido;
    /** @type {Uint8Array} Gotas em cada casa. */
    this.gotas = new Uint8Array(nx * ny * nz);
    /** @type {Float32Array} A altura em cada coluna, em casas. 0: não há água. */
    this.alturas = new Float32Array(nx * nz);
    /** @type {number} O passo a que o mapa corresponde. */
    this.feito = -1;
  }

  /** Conta outra vez, se a água mexeu desde a última. */
  atualizar() {
    const { liquido, gotas, alturas } = this;
    if (this.feito === liquido.lidos) return;
    this.feito = liquido.lidos;
    gotas.fill(0);
    alturas.fill(0);
    const { pos, usadas, casas } = liquido;
    const [, ny, nz] = casas;
    for (let k = 0; k < usadas * 4; k += 4) {
      if (pos[k + 3] <= 0) continue;
      const casaX = Math.floor(pos[k]);
      const casaZ = Math.floor(pos[k + 2]);
      const casa = (casaX * ny + Math.floor(pos[k + 1])) * nz + casaZ;
      if (++gotas[casa] < GOTAS_PARA_SER_AGUA) continue;
      gotas[casa] = GOTAS_PARA_SER_AGUA;
      const coluna = casaX * nz + casaZ;
      if (pos[k + 1] > alturas[coluna]) alturas[coluna] = pos[k + 1];
    }
  }

  /**
   * @param {number} x No mundo.
   * @param {number} z
   * @returns {number | null} A altura da água no mundo, ou null se ali não houver.
   */
  em(x, z) {
    this.atualizar();
    const { origem, casa, casas, gota } = this.liquido;
    const casaX = Math.floor((x - origem[0]) / casa);
    const casaZ = Math.floor((z - origem[2]) / casa);
    if (casaX < 0 || casaZ < 0 || casaX >= casas[0] || casaZ >= casas[2]) return null;
    const altura = this.alturas[casaX * casas[2] + casaZ];
    return altura > 0 ? origem[1] + altura * casa + gota / 2 : null;
  }

  /**
   * A altura à volta de um corpo: debaixo dele não há água, porque ele a empurrou.
   * @param {number} x
   * @param {number} z
   * @param {number} raio
   * @returns {{ altura: number, inclinacao: number[] } | null} A média, e para onde sobe (x, z).
   */
  aVolta(x, z, raio) {
    const LADOS = 8;
    let soma = 0;
    let quantos = 0;
    const inclinacao = [0, 0];
    for (let i = 0; i < LADOS; i++) {
      const angulo = (i / LADOS) * 2 * Math.PI;
      const altura = this.em(x + Math.cos(angulo) * raio, z + Math.sin(angulo) * raio);
      if (altura === null) continue;
      soma += altura;
      quantos++;
      inclinacao[0] += altura * Math.cos(angulo);
      inclinacao[1] += altura * Math.sin(angulo);
    }
    if (!quantos) return null;
    // com água só de um lado não há inclinação que se possa medir
    const vale = quantos === LADOS ? 2 / (LADOS * raio) : 0;
    return { altura: soma / quantos, inclinacao: inclinacao.map((valor) => valor * vale) };
  }
}
