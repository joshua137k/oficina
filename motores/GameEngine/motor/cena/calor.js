// O calor de um fogo: a pluma por cima dele, com as fórmulas de McCaffrey (1979) e de Heskestad (1983).
import { AMBIENTE, CONTA } from "./ar.js";

/** Kelvin do ar ambiente. */
const AR_KELVIN = AMBIENTE + 273;
const GRAVIDADE = 9.81;
/**
 * McCaffrey: três zonas conforme zeta = altura / potência^0,4 (metros, kW). No eixo, a velocidade é
 * k * potência^0,2 * zeta^n, com n = 1/2 na chama, 0 na intermitente e -1/3 na pluma.
 * A temperatura sai da mesma conta: ar / 2g * (k / 0,9)^2 * zeta^(2n - 1).
 */
const CHAMA = { ate: 0.08, k: 6.8 };
const INTERMITENTE = { ate: 0.2, k: 1.9 };
const PLUMA = { k: 1.1 };
const CONSTANTE = 0.9;
/** A velocidade abre um pouco mais do que a temperatura. */
const LARGURA_DA_VELOCIDADE = 1.1;

/**
 * A potência, em kW, de um fogo com esta chama (Heskestad: altura = 0,235 * potência^0,4 - 1,02 * diâmetro).
 * @param {number} altura Metros de chama.
 * @param {number} diametro Metros da base.
 */
export function potenciaDaChama(altura, diametro) {
  const base = (altura + 1.02 * diametro) / 0.235;
  return base * base * Math.sqrt(base); // base^2,5
}

/**
 * Soma a pluma de um fogo no ponto da conta. A potência (kW) e o diâmetro (m) vão em CONTA.POTENCIA e DIAMETRO.
 * @param {Float64Array} conta A conta do Ar, já com o vento do ponto.
 * @param {ArrayLike<number>} base O centro da base do fogo, no mundo.
 * @param {number} primeiro Onde começa esse centro na lista (12 numa matriz).
 */
export function somarPluma(conta, base, primeiro = 0) {
  const potencia = conta[CONTA.POTENCIA];
  const diametro = conta[CONTA.DIAMETRO];
  const dx = conta[CONTA.PX] - base[primeiro];
  const dy = conta[CONTA.PY] - base[primeiro + 1];
  const dz = conta[CONTA.PZ] - base[primeiro + 2];
  // por baixo da base o calor acaba em meio diâmetro, sem degrau
  const porBaixo = dy < 0 ? 1 + dy / (diametro / 2) : 1;
  if (!(potencia > 0) || porBaixo <= 0) return;
  const altura = Math.max(0, dy);
  const escala = potencia ** 0.4;
  const zeta = Math.max(1e-6, altura / escala);
  let k = CHAMA.k;
  let daAltura = Math.sqrt(zeta); // zeta^n
  let dosGraus = 1; // zeta^(2n - 1)
  if (zeta >= INTERMITENTE.ate) {
    const raiz = Math.cbrt(zeta);
    k = PLUMA.k;
    daAltura = 1 / raiz;
    dosGraus = 1 / (zeta * raiz * raiz);
  } else if (zeta >= CHAMA.ate) {
    k = INTERMITENTE.k;
    daAltura = 1;
    dosGraus = 1 / zeta;
  }
  const velocidade = k * Math.sqrt(escala) * daAltura; // potência^0,2 é a raiz da escala
  const subida = (AR_KELVIN / (2 * GRAVIDADE)) * (k / CONSTANTE) ** 2 * dosGraus;
  // o vento inclina a pluma: o ar que chega a esta altura já andou de lado durante altura / velocidade
  const demora = Math.min(4 * altura, altura / Math.max(1, velocidade));
  const longeX = dx - conta[CONTA.X] * demora;
  const longeZ = dz - conta[CONTA.Z] * demora;
  // Heskestad: meia largura = 0,12 * raiz(T0 / Tar) * (altura - origem virtual)
  const origem = 0.083 * escala - 1.02 * diametro;
  const abre = 0.12 * Math.sqrt((AR_KELVIN + subida) / AR_KELVIN) * (altura - origem);
  const meia = Math.max(abre, diametro / 4);
  const quadrado = (longeX * longeX + longeZ * longeZ) / (meia * meia);
  if (quadrado > 16) return;
  const forca = porBaixo * Math.min(1, potencia);
  const calor = subida * forca * 2 ** -quadrado;
  const sobe = velocidade * forca * 2 ** (-quadrado / LARGURA_DA_VELOCIDADE ** 2);
  conta[CONTA.CALOR] += calor * Math.sqrt(calor);
  conta[CONTA.SUBIDA] += sobe * sobe * sobe;
}

/**
 * Uma fonte de calor feita pelo código de um jogo (um motor, um maçarico, chão em brasa).
 *   const pluma = new Pluma({ pos: [2, 0, 0], potencia: 200, diametro: 1 });
 *   const tirar = arvore.ar.juntarCalor(pluma);
 */
export class Pluma {
  /** @param {{ pos?: number[], potencia?: number, diametro?: number }} [opcoes] kW e metros. */
  constructor({ pos = [0, 0, 0], potencia = 100, diametro = 0.5 } = {}) {
    /** @type {number[]} O centro da base, no mundo. */
    this.pos = [...pos];
    /** @type {number} kW. Uma vela são 0,08; uma fogueira, umas centenas. */
    this.potencia = potencia;
    /** @type {number} Metros. */
    this.diametro = diametro;
  }
  get aquece() {
    return this.potencia > 0;
  }
  /** @param {Float64Array} conta */
  somarCalor(conta) {
    conta[CONTA.POTENCIA] = this.potencia;
    conta[CONTA.DIAMETRO] = this.diametro;
    somarPluma(conta, this.pos);
  }
}
