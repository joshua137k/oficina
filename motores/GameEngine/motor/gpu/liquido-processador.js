// A água feita de gotas, sem placa gráfica: a mesma conta de liquido-wgsl.js, para poucos milhares de gotas.
import {
  BORDA,
  DUREZA,
  FOLGA,
  GOTAS_POR_CASA,
  VELOCIDADE_DO_SOM,
  VELOCIDADE_MAXIMA,
} from "./liquido-wgsl.js";

const FORCA_DA_PRESSAO = (GOTAS_POR_CASA * VELOCIDADE_DO_SOM ** 2) / DUREZA;

/** Casas à volta de uma gota. */
const VIZINHAS = 27;

const pesos = new Float64Array(9);
const parede = new Float64Array(4);
const daForma = new Float64Array(4);

/**
 * Quanto toca a cada uma das três casas, num eixo.
 * @param {number} eixo
 * @param {number} valor
 */
function porPesos(eixo, valor) {
  const desvio = valor - Math.floor(valor) - 0.5;
  pesos[eixo] = 0.5 * (0.5 - desvio) ** 2;
  pesos[3 + eixo] = 0.75 - desvio * desvio;
  pesos[6 + eixo] = 0.5 * (0.5 + desvio) ** 2;
}

/**
 * @param {number} de
 * @param {number} ate
 * @param {number} valor
 * @returns {number} De 0 a 1, com as pontas macias.
 */
function suave(de, ate, valor) {
  const parte = Math.min(1, Math.max(0, (valor - de) / (ate - de)));
  return parte * parte * (3 - 2 * parte);
}

/**
 * Roda um vetor por um quaternião.
 * @param {number[]} quat
 * @param {number[]} vetor
 * @param {1 | -1} sentido
 * @returns {number[]}
 */
function rodar(quat, vetor, sentido) {
  const [x, y, z] = quat.map((valor, i) => (i < 3 ? valor * sentido : valor));
  const meioX = y * vetor[2] - z * vetor[1] + quat[3] * vetor[0];
  const meioY = z * vetor[0] - x * vetor[2] + quat[3] * vetor[1];
  const meioZ = x * vetor[1] - y * vetor[0] + quat[3] * vetor[2];
  return [
    vetor[0] + 2 * (y * meioZ - z * meioY),
    vetor[1] + 2 * (z * meioX - x * meioZ),
    vetor[2] + 2 * (x * meioY - y * meioX),
  ];
}

/**
 * Escreve em «daForma» a direção para fora da forma e a distância a ela (menos de 0 lá dentro).
 * @param {import("./liquido.js").Forma} forma
 * @param {number} x
 * @param {number} y
 * @param {number} z
 */
function medirForma(forma, x, y, z) {
  const { centro, quat, meio, raio } = forma;
  const local = rodar(quat, [x - centro[0], y - centro[1], z - centro[2]], -1);
  const fora = local.map((valor, i) => Math.abs(valor) - meio[i]);
  const longe = Math.hypot(Math.max(fora[0], 0), Math.max(fora[1], 0), Math.max(fora[2], 0));
  const maior = Math.max(...fora);
  const eixo = fora.indexOf(maior);
  const direcao = local.map((valor, i) => {
    const lado = valor >= 0 ? 1 : -1;
    if (longe > 1e-4) return (lado * Math.max(fora[i], 0)) / longe;
    return i === eixo ? lado : 0;
  });
  daForma.set(rodar(quat, direcao, 1));
  daForma[3] = (longe > 1e-4 ? longe : maior) - raio;
}

export class LiquidoNoProcessador {
  /** @param {import("./liquido.js").Liquido} dono */
  constructor(dono) {
    const [nx, ny, nz] = dono.casas;
    /** @type {import("./liquido.js").Liquido} */
    this.dono = dono;
    /** @type {number} */
    this.quantasCasas = nx * ny * nz;
    /** @type {Float32Array} Por casa: movimento em x, y e z, e massa. */
    this.rede = new Float32Array(this.quantasCasas * 4);
    /** @type {Float32Array} Por gota: como a velocidade muda à volta dela (3 colunas de 3). */
    this.giro = new Float32Array(dono.maximo * 9);
    /** @type {Int32Array} Por gota e por casa vizinha: onde ela começa na rede. */
    this.vizinhas = new Int32Array(dono.maximo * VIZINHAS);
    /** @type {Float32Array} O mesmo: quanto lhe toca, e o vetor da gota até ao centro dela. */
    this.partes = new Float32Array(dono.maximo * VIZINHAS * 4);
  }

  /**
   * Esquece como a gota girava: acabou de nascer.
   * @param {number} gota
   */
  nascer(gota) {
    this.giro.fill(0, gota * 9, gota * 9 + 9);
  }

  /**
   * @param {number} quantas Gotas em uso.
   * @param {import("./liquido.js").Valores} valores
   */
  passo(quantas, valores) {
    const { pos } = this.dono;
    this.rede.fill(0);
    for (let gota = 0; gota < quantas; gota++) {
      if (pos[gota * 4 + 3] <= 0) continue;
      this.procurarCasas(gota);
      this.entregarMassa(gota);
    }
    for (let gota = 0; gota < quantas; gota++) {
      if (pos[gota * 4 + 3] > 0) this.empurrar(gota, valores.viscosidade);
    }
    this.moverCasas(valores);
    for (let gota = 0; gota < quantas; gota++) {
      if (pos[gota * 4 + 3] > 0) this.andar(gota, valores);
    }
  }

  /**
   * Guarda as 27 casas à volta da gota: as três contas a seguir usam-nas.
   * @param {number} gota
   */
  procurarCasas(gota) {
    const { pos, casas } = this.dono;
    const { vizinhas, partes } = this;
    const [, ny, nz] = casas;
    const x = pos[gota * 4];
    const y = pos[gota * 4 + 1];
    const z = pos[gota * 4 + 2];
    const baseX = Math.floor(x) - 1;
    const baseY = Math.floor(y) - 1;
    const baseZ = Math.floor(z) - 1;
    porPesos(0, x);
    porPesos(1, y);
    porPesos(2, z);
    let qual = gota * VIZINHAS;
    for (let doX = 0; doX < 3; doX++) {
      for (let doY = 0; doY < 3; doY++) {
        for (let doZ = 0; doZ < 3; doZ++, qual++) {
          vizinhas[qual] = (((baseX + doX) * ny + baseY + doY) * nz + baseZ + doZ) * 4;
          partes[qual * 4] = pesos[doX * 3] * pesos[doY * 3 + 1] * pesos[doZ * 3 + 2];
          partes[qual * 4 + 1] = baseX + doX + 0.5 - x;
          partes[qual * 4 + 2] = baseY + doY + 0.5 - y;
          partes[qual * 4 + 3] = baseZ + doZ + 0.5 - z;
        }
      }
    }
  }

  /** @param {number} gota */
  entregarMassa(gota) {
    const { vel } = this.dono;
    const { rede, giro, vizinhas, partes } = this;
    const inicio = gota * 9;
    const fim = (gota + 1) * VIZINHAS;
    for (let qual = gota * VIZINHAS; qual < fim; qual++) {
      const k = vizinhas[qual];
      const peso = partes[qual * 4];
      const ateX = partes[qual * 4 + 1];
      const ateY = partes[qual * 4 + 2];
      const ateZ = partes[qual * 4 + 3];
      for (let eixo = 0; eixo < 3; eixo++) {
        const doGiro =
          giro[inicio + eixo] * ateX +
          giro[inicio + 3 + eixo] * ateY +
          giro[inicio + 6 + eixo] * ateZ;
        rede[k + eixo] += peso * (vel[gota * 4 + eixo] + doGiro);
      }
      rede[k + 3] += peso;
    }
  }

  /**
   * A pressão e a viscosidade.
   * @param {number} gota
   * @param {number} viscosidade
   */
  empurrar(gota, viscosidade) {
    const { rede, giro, vizinhas, partes } = this;
    const densidade = this.densidadeEm(gota);
    const aperto = densidade / GOTAS_POR_CASA;
    this.dono.vel[gota * 4 + 3] = aperto;
    const pressao = Math.max(0, FORCA_DA_PRESSAO * (aperto ** DUREZA - 1));
    if (pressao === 0 && viscosidade === 0) return;

    const volume = 4 / Math.max(densidade, 1);
    const inicio = gota * 9;
    const fim = (gota + 1) * VIZINHAS;
    for (let qual = gota * VIZINHAS; qual < fim; qual++) {
      const parte = partes[qual * 4] * volume;
      for (let eixo = 0; eixo < 3; eixo++) {
        let arrasto = 0;
        for (let j = 0; j < 3; j++) {
          arrasto +=
            (giro[inicio + j * 3 + eixo] + giro[inicio + eixo * 3 + j]) * partes[qual * 4 + 1 + j];
        }
        const daPressao = pressao * partes[qual * 4 + 1 + eixo];
        rede[vizinhas[qual] + eixo] += parte * (daPressao - viscosidade * arrasto);
      }
    }
  }

  /**
   * Gotas por casa à volta desta. Uma parede conta como se tivesse água.
   * @param {number} gota
   * @returns {number}
   */
  densidadeEm(gota) {
    const { solidos } = this.dono;
    const { rede, vizinhas, partes } = this;
    const fim = (gota + 1) * VIZINHAS;
    let densidade = 0;
    for (let qual = gota * VIZINHAS; qual < fim; qual++) {
      const k = vizinhas[qual];
      const daParede = solidos[k + 3] < 0 ? GOTAS_POR_CASA : 0;
      densidade += partes[qual * 4] * Math.max(rede[k + 3], daParede);
    }
    return densidade;
  }

  /** @param {import("./liquido.js").Valores} valores */
  moverCasas({ gravidade, trava }) {
    const { rede } = this;
    const { solidos, casas, formas } = this.dono;
    const [, ny, nz] = casas;
    for (let casa = 0, k = 0; casa < this.quantasCasas; casa++, k += 4) {
      const massa = rede[k + 3];
      // esta casa já não precisa da massa: a pressão foi contada antes
      if (massa <= 1e-6) continue;
      for (let eixo = 0; eixo < 3; eixo++)
        rede[k + eixo] = (rede[k + eixo] / massa + gravidade[eixo]) * trava;

      const x = Math.floor(casa / (ny * nz)) + 0.5;
      const y = (Math.floor(casa / nz) % ny) + 0.5;
      const z = (casa % nz) + 0.5;
      for (const forma of formas) this.casaNaForma(forma, k, x, y, z);
      if (solidos[k + 3] < 0) travarNaParede(rede, solidos, k);

      const rapidez = Math.hypot(rede[k], rede[k + 1], rede[k + 2]);
      if (rapidez <= VELOCIDADE_MAXIMA) continue;
      for (let eixo = 0; eixo < 3; eixo++) rede[k + eixo] *= VELOCIDADE_MAXIMA / rapidez;
    }
  }

  /**
   * @param {import("./liquido.js").Forma} forma
   * @param {number} k Onde a casa começa na rede.
   * @param {number} x
   * @param {number} y
   * @param {number} z
   */
  casaNaForma(forma, k, x, y, z) {
    medirForma(forma, x, y, z);
    if (forma.jato) {
      const parte = Math.min(1, Math.max(0, -daForma[3] * 0.5));
      for (let eixo = 0; eixo < 3; eixo++)
        this.rede[k + eixo] += (forma.vel[eixo] - this.rede[k + eixo]) * parte;
    } else if (daForma[3] < 0) {
      tirarEntrada(this.rede, k, daForma, 0, forma.vel);
    }
  }

  /**
   * @param {number} gota
   * @param {import("./liquido.js").Valores} valores
   */
  andar(gota, { abertas, espumaDe, espumaFica }) {
    const { pos, vel, casas } = this.dono;
    const onde = gota * 4;
    const giro = this.recolher(gota);
    for (let eixo = 0; eixo < 3; eixo++) pos[onde + eixo] += vel[onde + eixo];
    this.baterNasCoisas(onde);

    let saiu = false;
    for (let eixo = 0; eixo < 3; eixo++)
      saiu ||= pos[onde + eixo] < 1 || pos[onde + eixo] > casas[eixo] - 1 - BORDA;
    if (saiu && abertas) {
      pos.fill(0, onde, onde + 4);
      return;
    }
    for (let eixo = 0; eixo < 3; eixo++)
      pos[onde + eixo] = Math.min(casas[eixo] - 1 - BORDA, Math.max(1, pos[onde + eixo]));

    const redemoinho = Math.hypot(giro[5] - giro[7], giro[6] - giro[2], giro[1] - giro[3]);
    const rapidez = Math.hypot(vel[onde], vel[onde + 1], vel[onde + 2]);
    const solta = 1 - suave(0.55, 0.95, vel[onde + 3]);
    const nova = suave(espumaDe, espumaDe * 3, redemoinho + rapidez * 0.35) * solta;
    pos[onde + 3] = 1 + Math.max(nova, (pos[onde + 3] - 1) * espumaFica);
  }

  /**
   * A gota vai buscar a velocidade às casas.
   * @param {number} gota
   * @returns {Float32Array} Como a velocidade muda à volta dela.
   */
  recolher(gota) {
    const { vel } = this.dono;
    const onde = gota * 4;
    const giro = this.giro.subarray(gota * 9, gota * 9 + 9);
    vel.fill(0, onde, onde + 3);
    giro.fill(0);
    const fim = (gota + 1) * VIZINHAS;
    for (let qual = gota * VIZINHAS; qual < fim; qual++) {
      const peso = this.partes[qual * 4];
      const ateX = this.partes[qual * 4 + 1] * 4;
      const ateY = this.partes[qual * 4 + 2] * 4;
      const ateZ = this.partes[qual * 4 + 3] * 4;
      for (let eixo = 0; eixo < 3; eixo++) {
        const leva = this.rede[this.vizinhas[qual] + eixo] * peso;
        vel[onde + eixo] += leva;
        giro[eixo] += leva * ateX;
        giro[3 + eixo] += leva * ateY;
        giro[6 + eixo] += leva * ateZ;
      }
    }
    return giro;
  }

  /**
   * @param {number} onde Onde a gota começa nas listas.
   */
  baterNasCoisas(onde) {
    const { pos, vel, formas } = this.dono;
    this.paredeEm(pos[onde], pos[onde + 1], pos[onde + 2]);
    if (parede[3] < FOLGA) {
      for (let eixo = 0; eixo < 3; eixo++) pos[onde + eixo] += parede[eixo] * (FOLGA - parede[3]);
      tirarEntrada(vel, onde, parede, 0, [0, 0, 0]);
    }
    for (const forma of formas) {
      if (forma.jato) continue;
      medirForma(forma, pos[onde], pos[onde + 1], pos[onde + 2]);
      if (daForma[3] >= FOLGA) continue;
      for (let eixo = 0; eixo < 3; eixo++) pos[onde + eixo] += daForma[eixo] * (FOLGA - daForma[3]);
      tirarEntrada(vel, onde, daForma, 0, forma.vel);
    }
  }

  /**
   * Escreve em «parede» a parede mais perto: a média das 8 casas à volta.
   * @param {number} x
   * @param {number} y
   * @param {number} z
   */
  paredeEm(x, y, z) {
    const { casas, solidos } = this.dono;
    const [nx, ny, nz] = casas;
    const baseX = Math.floor(x - 0.5);
    const baseY = Math.floor(y - 0.5);
    const baseZ = Math.floor(z - 0.5);
    parede.fill(0);
    for (let canto = 0; canto < 8; canto++) {
      const [a, b, c] = [canto & 1, (canto >> 1) & 1, canto >> 2];
      const parteX = a ? x - 0.5 - baseX : 1 - (x - 0.5 - baseX);
      const parteY = b ? y - 0.5 - baseY : 1 - (y - 0.5 - baseY);
      const parteZ = c ? z - 0.5 - baseZ : 1 - (z - 0.5 - baseZ);
      const casaX = Math.min(nx - 1, Math.max(0, baseX + a));
      const casaY = Math.min(ny - 1, Math.max(0, baseY + b));
      const casaZ = Math.min(nz - 1, Math.max(0, baseZ + c));
      const k = ((casaX * ny + casaY) * nz + casaZ) * 4;
      for (let i = 0; i < 4; i++) parede[i] += parteX * parteY * parteZ * solidos[k + i];
    }
    const tamanho = Math.hypot(parede[0], parede[1], parede[2]);
    if (tamanho > 1e-4) for (let i = 0; i < 3; i++) parede[i] /= tamanho;
    else parede.set([0, 1, 0]);
  }
}

/**
 * A água de uma casa que está dentro da parede. Uma parede fina trava-a nos dois sentidos.
 * @param {Float32Array} rede
 * @param {Float32Array} solidos
 * @param {number} k Onde a casa começa nas duas listas.
 */
function travarNaParede(rede, solidos, k) {
  const tamanho = Math.hypot(solidos[k], solidos[k + 1], solidos[k + 2]);
  let entra = 0;
  for (let i = 0; i < 3; i++) entra += (rede[k + i] * solidos[k + i]) / tamanho;
  const fina = tamanho < 0.77;
  if (entra >= 0 && !fina) return;
  for (let i = 0; i < 3; i++) rede[k + i] -= (entra * solidos[k + i]) / tamanho;
}

/**
 * Tira a uma velocidade a parte que entra pela parede.
 * @param {Float32Array} velocidades
 * @param {number} onde
 * @param {Float32Array | Float64Array} direcoes Para fora da parede.
 * @param {number} qual
 * @param {number[]} daParede A velocidade da parede.
 */
function tirarEntrada(velocidades, onde, direcoes, qual, daParede) {
  let entra = 0;
  for (let i = 0; i < 3; i++) entra += (velocidades[onde + i] - daParede[i]) * direcoes[qual + i];
  if (entra >= 0) return;
  for (let i = 0; i < 3; i++) velocidades[onde + i] -= entra * direcoes[qual + i];
}
