// Água feita de gotas: cada gota empurra as que tem à volta, cai, escorre e enche o que encontrar.
// As contas vão para a placa gráfica (WebGPU). Sem ela correm no processador, com menos gotas.
import { LiquidoNoProcessador } from "./liquido-processador.js";
import * as WGSL from "./liquido-wgsl.js";

const { GOTAS_POR_CASA, VELOCIDADE_DO_SOM, VELOCIDADE_MAXIMA } = WGSL;

/**
 * O lado de uma casa da grelha, por cada metro de gota.
 * Os 22% a mais são o que a água encolhe ao assentar (medido).
 */
export const CASAS_POR_GOTA = Math.cbrt(GOTAS_POR_CASA * 1.22);
/** Corpos e jatos que podem mexer na água ao mesmo tempo. */
export const MAX_FORMAS = 24;
/** Casas a mais do que isto gastam memória sem se notar. */
export const MAX_CASAS = 3_000_000;
/** Um terço de segundo. */
const PASSOS_A_ASSENTAR = 20;
/** Pedidos de leitura à espera da placa. */
const MAX_LEITURAS = 2;

/**
 * Uma coisa que mexe na água. Medidas em casas da grelha.
 * @typedef {object} Forma
 * @property {number[]} centro
 * @property {number[]} quat Rotação.
 * @property {number[]} meio Metade do tamanho, sem contar os cantos redondos.
 * @property {number} raio Dos cantos. Uma bola tem meio [0, 0, 0].
 * @property {number[]} vel Em casas por passo.
 * @property {boolean} jato Não é sólida: leva a água à sua velocidade.
 */

/**
 * O que é igual para todas as gotas num passo.
 * @typedef {object} Valores
 * @property {number[]} gravidade
 * @property {number} viscosidade
 * @property {number} trava De 0 a 1: quanto sobra da velocidade. 1 não trava.
 * @property {boolean} abertas
 * @property {number} espumaDe
 * @property {number} espumaFica
 */

export class Liquido {
  /**
   * @param {object} opcoes
   * @param {number[]} opcoes.min O canto de baixo da caixa, no mundo.
   * @param {number[]} opcoes.tamanho Em metros.
   * @param {number} opcoes.gota A largura de uma gota, em metros.
   * @param {number} opcoes.maximo Quantas gotas cabem. Depois as mais antigas dão lugar às novas.
   */
  constructor({ min, tamanho, gota, maximo }) {
    /** @type {number} A largura de uma gota, em metros. */
    this.gota = gota;
    /** @type {number} O lado de uma casa, em metros. */
    this.casa = gota * CASAS_POR_GOTA;
    /** @type {number[]} Quantas casas em x, y e z, com uma de parede de cada lado. */
    this.casas = tamanho.map((metros) => Math.max(4, Math.ceil(metros / this.casa) + 2));
    /** @type {number[]} O canto da grelha no mundo. */
    this.origem = min.map((metros) => metros - this.casa);
    /** @type {number} */
    this.maximo = maximo;
    /** @type {number} As gotas em uso vão do 0 a este número. */
    this.usadas = 0;
    /** @type {Float32Array} Por gota: x, y, z em casas, e 0 (não existe) ou 1 mais a espuma. */
    this.pos = new Float32Array(maximo * 4);
    /** @type {Float32Array} Por gota: velocidade em casas por passo, e quanto está apertada. */
    this.vel = new Float32Array(maximo * 4);
    /** @type {Float32Array} Ver liquido-solidos.js. */
    this.solidos = new Float32Array(this.casas[0] * this.casas[1] * this.casas[2] * 4);
    /** @type {Forma[]} */
    this.formas = [];

    /** @type {number[]} Em m/s². */
    this.gravidade = [0, -9.8, 0];
    /** @type {number} De 0 (água) a 1 (mel). */
    this.viscosidade = 0;
    /** @type {boolean} Os lados da caixa deixam sair a água? */
    this.abertas = false;
    /** @type {number} Passos pequenos em cada passo do jogo. */
    this.passosPorVez = passosPara(this.casa, tamanho[1], 9.8);

    /** @type {number} Passos do jogo já pedidos. */
    this.passos = 0;
    /** @type {number} O passo a que «pos» corresponde. */
    this.lidos = 0;
    /** @type {boolean} */
    this.removido = false;
    /** @type {LiquidoNoProcessador | null} Só nasce se for preciso. */
    this.noProcessador = null;
    /** @type {import("./calculo.js").Calculo | null} */
    this.placa = null;
    /** @type {Record<string, object>} As listas na placa. */
    this.listas = {};
    /** @type {Record<string, object>} As contas na placa. */
    this.contas = {};
    /** @type {{ de: number, ate: number, passo: number }[]} Gotas que nasceram e que a placa ainda não devolveu. */
    this.nascidas = [];
    /** @type {number} */
    this.leituras = 0;
    /** @type {number} Passos do jogo em que a água ainda está a assentar. */
    this.assentar = 0;
    /** @type {number} O lugar da próxima gota. */
    this.proxima = 0;
  }

  /** @returns {boolean} As contas estão a ser feitas na placa gráfica? */
  get naPlaca() {
    return this.placa !== null && !this.placa.perdida;
  }

  /**
   * Passa as contas para a placa.
   * @param {import("./calculo.js").Calculo} placa
   * @returns {Promise<boolean>}
   */
  async ligar(placa) {
    const listas = this.criarListas(placa);
    const largar = () => Object.values(listas).forEach((lista) => lista.remover());
    try {
      this.contas = await criarContas(placa, listas);
    } catch (erro) {
      largar();
      throw erro;
    }
    if (this.removido) {
      largar();
      return false;
    }
    // enquanto a placa se preparava, a água andou no processador: começa de onde ela vai
    listas.pos.escrever(this.pos);
    listas.vel.escrever(this.vel);
    listas.solido.escrever(this.solidos);
    this.nascidas = [];
    this.lidos = this.passos;
    this.listas = listas;
    this.placa = placa;
    this.noProcessador = null;
    return true;
  }

  /** @param {import("./calculo.js").Calculo} placa */
  criarListas(placa) {
    const quantasCasas = this.solidos.length / 4;
    return {
      pos: placa.lista("vec4f", this.maximo),
      vel: placa.lista("vec4f", this.maximo),
      giro: placa.lista("vec4f", this.maximo * 3),
      soma: placa.contador(quantasCasas * 4, "i32"),
      rede: placa.lista("vec4f", quantasCasas),
      solido: placa.lista("vec4f", quantasCasas),
      formas: placa.lista("vec4f", MAX_FORMAS * 4),
    };
  }

  /** Muda as paredes. @param {Float32Array} solidos Ver liquido-solidos.js. */
  porSolidos(solidos) {
    this.solidos.set(solidos);
    if (this.naPlaca) this.listas.solido.escrever(this.solidos);
  }

  /** @param {number[]} ponto No mundo. @returns {number[]} Em casas. */
  paraCasas(ponto) {
    return ponto.map((metros, eixo) => (metros - this.origem[eixo]) / this.casa);
  }

  /** @returns {number} Por quanto se multiplica uma velocidade em m/s para ficar em casas por passo. */
  get velocidadeEmCasas() {
    return 1 / (60 * this.passosPorVez * this.casa);
  }

  /**
   * Junta gotas. As que calham numa parede ou fora da caixa não nascem.
   * @param {number[][]} pontos No mundo.
   * @param {number[]} velocidade Em m/s.
   * @returns {number} Quantas nasceram.
   */
  nascer(pontos, velocidade = [0, 0, 0]) {
    const vel = velocidade.map((metros) =>
      limitar(metros * this.velocidadeEmCasas, VELOCIDADE_MAXIMA),
    );
    const sitios = pontos
      .map((ponto) => this.paraCasas(ponto))
      .filter((sitio) => this.livre(sitio));
    const quantas = Math.min(sitios.length, this.maximo);
    let de = this.proxima;
    for (let i = 0; i < quantas; i++) {
      const gota = this.proxima;
      this.pos.set([...sitios[i], 1], gota * 4);
      this.vel.set([...vel, 1], gota * 4);
      this.noProcessador?.nascer(gota);
      this.proxima++;
      this.usadas = Math.max(this.usadas, this.proxima);
      if (this.proxima < this.maximo) continue;
      this.enviarNascidas(de, this.proxima);
      this.proxima = de = 0;
    }
    this.enviarNascidas(de, this.proxima);
    return quantas;
  }

  /**
   * @param {number} de
   * @param {number} ate
   */
  enviarNascidas(de, ate) {
    if (!this.naPlaca || ate <= de) return;
    this.listas.pos.escrever(this.pos.subarray(de * 4, ate * 4), de);
    this.listas.vel.escrever(this.vel.subarray(de * 4, ate * 4), de);
    this.listas.giro.escrever(new Float32Array((ate - de) * 12), de * 3);
    this.nascidas.push({ de, ate, passo: this.passos });
  }

  /** @param {number[]} sitio Em casas. @returns {boolean} Cabe aqui uma gota? */
  livre(sitio) {
    const [nx, ny, nz] = this.casas;
    const [x, y, z] = sitio;
    if (x < 1 || y < 1 || z < 1 || x >= nx - 1 || y >= ny - 1 || z >= nz - 1) return false;
    // a distância à parede: a média das 8 casas à volta
    let distancia = 0;
    for (let canto = 0; canto < 8; canto++) {
      const casa = [x, y, z].map((valor, i) => Math.floor(valor - 0.5) + ((canto >> i) & 1));
      const parte = [x, y, z].reduce(
        (peso, valor, i) => peso * (1 - Math.abs(casa[i] + 0.5 - valor)),
        1,
      );
      distancia += parte * this.solidos[((casa[0] * ny + casa[1]) * nz + casa[2]) * 4 + 3];
    }
    return distancia > 0;
  }

  /** Água que nasce toda de uma vez empurra-se: trava-a até cada gota encontrar o seu lugar. */
  acalmar() {
    this.assentar = PASSOS_A_ASSENTAR;
  }

  /** Tira a água toda. */
  limpar() {
    this.pos.fill(0);
    this.usadas = this.proxima = 0;
    if (!this.naPlaca) return;
    this.listas.pos.escrever(this.pos);
    this.nascidas.push({ de: 0, ate: this.maximo, passo: this.passos });
  }

  /** Um passo do jogo. Na placa, «pos» traz o que ela já respondeu: 1 a 3 passos atrás. */
  passo() {
    this.passos++;
    if (this.placa && this.placa.perdida) this.voltarAoProcessador();
    if (!this.usadas) return;
    const valores = this.valores();
    this.assentar = Math.max(0, this.assentar - 1);
    if (!this.naPlaca) {
      this.noProcessador ??= new LiquidoNoProcessador(this);
      for (let i = 0; i < this.passosPorVez; i++) this.noProcessador.passo(this.usadas, valores);
      this.lidos = this.passos;
      return;
    }
    this.passoNaPlaca(valores);
    if (this.leituras < MAX_LEITURAS) this.ler();
  }

  /** @returns {Valores} */
  valores() {
    const passo = 1 / (60 * this.passosPorVez);
    return {
      gravidade: this.gravidade.map((metros) => (metros * passo * passo) / this.casa),
      viscosidade: this.viscosidade * 0.12,
      trava: this.assentar > 0 ? 0.8 : 1,
      abertas: this.abertas,
      espumaDe: 2.6 * this.velocidadeEmCasas,
      espumaFica: Math.exp(-1.6 * passo),
    };
  }

  /** @param {Valores} valores */
  passoNaPlaca(valores) {
    const { limpar, massa, forcas, grelha, andar } = this.contas;
    const casas = [...this.casas, 0];
    const quantasFormas = Math.min(MAX_FORMAS, this.formas.length);
    if (quantasFormas) this.listas.formas.escrever(this.formasEmNumeros(quantasFormas));
    const { gravidade, trava, viscosidade, espumaDe, espumaFica } = valores;
    const abertas = valores.abertas ? 1 : 0;
    const quantasCasas = this.solidos.length / 4;
    for (let i = 0; i < this.passosPorVez; i++) {
      limpar.correr(quantasCasas);
      massa.correr(this.usadas, { casas });
      forcas.correr(this.usadas, { casas, viscosidade });
      grelha.correr(quantasCasas, { casas, gravidade, trava, quantasFormas });
      andar.correr(this.usadas, { casas, quantasFormas, abertas, espumaDe, espumaFica });
    }
  }

  /** @param {number} quantas @returns {Float32Array} */
  formasEmNumeros(quantas) {
    const numeros = new Float32Array(quantas * 16);
    this.formas.slice(0, quantas).forEach((forma, i) => {
      numeros.set(
        [
          ...forma.centro,
          forma.jato ? 1 : 0,
          ...forma.quat,
          ...forma.meio,
          forma.raio,
          ...forma.vel,
        ],
        i * 16,
      );
    });
    return numeros;
  }

  /** Pede as gotas à placa. Chegam 1 a 3 passos depois. */
  async ler() {
    const quando = this.passos;
    this.leituras++;
    try {
      const lidas = await this.listas.pos.ler(null, this.usadas);
      if (!lidas || this.removido || quando < this.lidos) return;
      this.lidos = quando;
      // o que nasceu depois deste pedido ainda não vem nele
      this.nascidas = this.nascidas.filter((leva) => leva.passo >= quando);
      for (const { de, ate } of this.nascidas) {
        const fim = Math.min(ate * 4, lidas.length);
        if (de * 4 < fim) lidas.set(this.pos.subarray(de * 4, fim), de * 4);
      }
      this.pos.set(lidas);
    } catch (erro) {
      if (!this.removido) console.warn("água: " + erro.message);
    } finally {
      this.leituras--;
    }
  }

  /** A placa perdeu-se (o Windows reiniciou o controlador): continua com o que se sabia. */
  voltarAoProcessador() {
    this.placa = null;
    this.listas = {};
    this.vel.fill(0);
  }

  remover() {
    this.removido = true;
    for (const lista of Object.values(this.listas)) lista.remover();
    this.listas = {};
    this.placa = null;
    this.noProcessador = null;
  }
}

/**
 * @param {import("./calculo.js").Calculo} placa
 * @param {Record<string, object>} listas
 */
async function criarContas(placa, listas) {
  const { pos, vel, giro, soma, rede, solido, formas } = listas;
  const casas = "vec4u";
  const comuns = { casas, quantasFormas: "u32" };
  const pedidos = {
    limpar: { listas: { soma }, codigo: WGSL.LIMPAR },
    massa: {
      listas: { pos, vel, giro, soma },
      so: ["pos", "vel", "giro"],
      valores: { casas },
      codigo: WGSL.MASSA,
    },
    forcas: {
      listas: { pos, vel, giro, soma, solido },
      so: ["pos", "giro", "solido"],
      valores: { casas, viscosidade: "f32" },
      codigo: WGSL.FORCAS,
    },
    grelha: {
      listas: { soma, rede, solido, formas },
      so: ["solido", "formas"],
      valores: { ...comuns, gravidade: "vec3f", trava: "f32" },
      codigo: WGSL.GRELHA,
    },
    andar: {
      listas: { pos, vel, giro, rede, solido, formas },
      so: ["rede", "solido", "formas"],
      valores: { ...comuns, abertas: "u32", espumaDe: "f32", espumaFica: "f32" },
      codigo: WGSL.ANDAR,
    },
  };
  const nomes = Object.keys(pedidos);
  const prontas = await Promise.all(
    nomes.map((nome) => placa.conta({ nome: `água: ${nome}`, ...pedidos[nome] })),
  );
  return Object.fromEntries(nomes.map((nome, i) => [nome, prontas[i]]));
}

/**
 * Água funda pesa mais: precisa de mais passos para não se deixar esmagar no fundo.
 * @param {number} casa
 * @param {number} fundura
 * @param {number} gravidade
 */
function passosPara(casa, fundura, gravidade) {
  const quer = Math.sqrt(4 * gravidade * fundura) / (VELOCIDADE_DO_SOM * casa * 60);
  return Math.round(Math.min(8, Math.max(2, quer)));
}

/** @param {number} valor @param {number} maximo */
const limitar = (valor, maximo) => Math.min(maximo, Math.max(-maximo, valor));
