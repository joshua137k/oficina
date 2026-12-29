// Onde há paredes: lê a física com raios.
// Diz, em cada casa da grelha, para que lado e a que distância está a parede mais próxima.
// Os raios vão ao longo dos três eixos. Uma parede mais fina do que uma casa engrossa, para a água não passar por ela.

/** Uma parede tem pelo menos esta grossura, em casas. */
const GROSSURA_MINIMA = 1.5;
/**
 * O tamanho do vetor «para fora» dentro de uma parede fina (nas outras é 1).
 * Uma parede fina trava a água nos dois sentidos: senão, do meio para lá, empurrava-a para o lado errado.
 */
export const FINA = 0.5;
/** Só interessa o que está a menos disto, em casas. */
const LONGE = 2;
/** Uma malha aberta (um terreno, um plano) não tem lado de dentro: é uma casca com esta grossura, em casas. */
const CASCA = 1.5;
/** Quanto se anda para lá de uma face antes de lançar o raio seguinte, em casas. */
const PASSAR = 0.002;
/** Até onde vai um raio que conta as faces de uma malha, em casas. */
const SEM_FIM = 1e5;
/** Quantas paredes, no máximo, atravessadas pelo mesmo raio. */
const MAX_PAREDES = 64;

/**
 * @typedef {object} Embate
 * @property {object} corpo
 * @property {number} distancia
 * @property {number[]} normal
 */

/**
 * @callback LancarRaio
 * @param {number[]} origem
 * @param {number[]} direcao
 * @param {number} max Em metros.
 * @param {object | null} ignorar Um corpo que o raio atravessa.
 * @returns {Embate | null}
 */

/**
 * Onde uma parede acaba, num eixo.
 * @typedef {object} Fim
 * @property {number} onde Em casas.
 * @property {number[] | null} normal Para onde olha essa face.
 */

export class LeitorDeSolidos {
  /**
   * @param {object} opcoes
   * @param {number[]} opcoes.casas Quantas casas em x, y e z.
   * @param {number[]} opcoes.origem O canto da grelha no mundo.
   * @param {number} opcoes.casa O lado de uma casa, em metros.
   * @param {boolean} opcoes.abertas Os lados da caixa deixam sair a água?
   * @param {LancarRaio | null} opcoes.raio
   */
  constructor({ casas, origem, casa, abertas, raio }) {
    /** @type {number[]} */
    this.casas = casas;
    /** @type {number[]} */
    this.origem = origem;
    /** @type {number} */
    this.casa = casa;
    /** @type {typeof raio} */
    this.raio = raio;
    /** @type {number[]} Quanto se anda na lista por cada casa em x, y e z. */
    this.passos = [casas[1] * casas[2], casas[2], 1];
    /**
     * Por casa: direção para fora da parede (x, y, z) e distância, em casas (menos de 0: lá dentro).
     * @type {Float32Array}
     */
    this.solidos = new Float32Array(casas[0] * casas[1] * casas[2] * 4);
    /** @type {number} O eixo que se está a ler. */
    this.eixo = 0;
    /** @type {number} A linha que se está a ler, nesse eixo. */
    this.linha = 0;
    this.comecar(abertas);
  }

  /** @param {boolean} abertas */
  comecar(abertas) {
    const { solidos, casas } = this;
    for (let k = 0; k < solidos.length; k += 4) solidos.set([0, 1, 0, LONGE], k);
    if (abertas) return;
    for (let eixo = 0; eixo < 3; eixo++) {
      const [outro, terceiro] = [0, 1, 2].filter((qual) => qual !== eixo);
      for (let lado = 0; lado < casas[outro]; lado++) {
        for (let fila = 0; fila < casas[terceiro]; fila++) {
          const base = lado * this.passos[outro] + fila * this.passos[terceiro];
          this.porParede(base, eixo, -10, 1, null, null);
          this.porParede(base, eixo, casas[eixo] - 1, casas[eixo] + 10, null, null);
        }
      }
    }
  }

  /**
   * Lê a física durante estes milissegundos.
   * @param {number} milissegundos
   * @returns {boolean} true quando acabou.
   */
  ler(milissegundos) {
    if (!this.raio) return true;
    const fim = performance.now() + milissegundos;
    while (this.eixo < 3) {
      const [outro, terceiro] = [0, 1, 2].filter((qual) => qual !== this.eixo);
      const linhas = this.casas[outro] * this.casas[terceiro];
      while (this.linha < linhas) {
        const lado = Math.floor(this.linha / this.casas[terceiro]);
        const fila = this.linha % this.casas[terceiro];
        this.lerLinha(this.eixo, outro, lado, terceiro, fila);
        this.linha++;
        if (performance.now() > fim) return false;
      }
      this.eixo++;
      this.linha = 0;
    }
    return true;
  }

  /**
   * @param {number} eixo O raio vai do fim para o princípio deste eixo.
   * @param {number} outro
   * @param {number} lado A casa no eixo «outro».
   * @param {number} terceiro
   * @param {number} fila A casa no eixo «terceiro».
   */
  lerLinha(eixo, outro, lado, terceiro, fila) {
    const ponto = [0, 0, 0];
    ponto[outro] = this.origem[outro] + (lado + 0.5) * this.casa;
    ponto[terceiro] = this.origem[terceiro] + (fila + 0.5) * this.casa;
    const base = lado * this.passos[outro] + fila * this.passos[terceiro];
    // começa e acaba um pouco fora da caixa: pode haver uma parede mesmo na borda
    let onde = this.casas[eixo] + LONGE;
    for (let volta = 0; volta < MAX_PAREDES && onde > -LONGE; volta++) {
      const entrada = this.lancar(ponto, eixo, onde, -1, onde + LONGE);
      if (!entrada) return;
      const face = onde - entrada.casas;
      // já se estava lá dentro: esta face é a saída, e a parede começa mais acima
      const jaDentro =
        entrada.casas > PASSAR && this.dentroDaMalha(ponto, eixo, face + PASSAR, entrada.corpo);
      const cima = jaDentro ? onde : face;
      const baixo = jaDentro
        ? { onde: face, normal: virada(entrada.normal) }
        : this.fimDaParede(ponto, eixo, cima, entrada.corpo);
      const grossura = Math.max(0, GROSSURA_MINIMA - (cima - baixo.onde)) / 2;
      this.porParede(
        base,
        eixo,
        baixo.onde - grossura,
        cima + grossura,
        baixo.normal,
        jaDentro ? null : entrada.normal,
      );
      onde = Math.min(baixo.onde, cima) - PASSAR;
    }
  }

  /**
   * @param {number[]} ponto
   * @param {number} eixo
   * @param {number} onde Em casas.
   * @param {1 | -1} sentido
   * @param {number} max Em casas.
   * @param {object | null} [ignorar] Um corpo que o raio atravessa.
   * @returns {{ casas: number, normal: number[] | null, corpo: object } | null}
   */
  lancar(ponto, eixo, onde, sentido, max, ignorar = null) {
    const origem = [...ponto];
    origem[eixo] = this.origem[eixo] + onde * this.casa;
    const direcao = [0, 0, 0];
    direcao[eixo] = sentido;
    const embate = this.raio(origem, direcao, max * this.casa, ignorar);
    if (!embate) return null;
    const casas = embate.distancia / this.casa;
    return { casas, normal: casas < 1e-3 ? null : embate.normal, corpo: embate.corpo };
  }

  /**
   * Um raio que só vê um corpo: os outros atravessam-se.
   * @param {number[]} ponto
   * @param {number} eixo
   * @param {number} de Em casas.
   * @param {object} corpo
   * @returns {Fim | null} A primeira face desse corpo, a descer.
   */
  faceSeguinte(ponto, eixo, de, corpo) {
    let onde = de;
    for (let volta = 0; volta < MAX_PAREDES; volta++) {
      const embate = this.lancar(ponto, eixo, onde, -1, SEM_FIM);
      if (!embate) return null;
      if (embate.corpo === corpo) return { onde: onde - embate.casas, normal: embate.normal };
      // uma parede pousada no chão tem uma face no mesmo sítio que ele: olha-se outra vez sem o que tapa
      const atras = this.lancar(ponto, eixo, onde, -1, SEM_FIM, embate.corpo);
      if (atras?.corpo === corpo) return { onde: onde - atras.casas, normal: atras.normal };
      onde -= embate.casas;
      // dentro de um corpo cheio o raio não sai do sítio: anda-se um pouco mais
      onde -= embate.casas < 1e-3 ? 0.25 : PASSAR;
    }
    return null;
  }

  /**
   * Está dentro de uma malha fechada? Quem está lá dentro passa por um número ímpar de faces até sair.
   * Confirma-se noutro eixo: por baixo de um terreno só há uma face para cima, e nenhuma para os lados.
   * @param {number[]} ponto
   * @param {number} eixo
   * @param {number} onde Em casas, neste eixo.
   * @param {object} corpo
   * @returns {boolean}
   */
  dentroDaMalha(ponto, eixo, onde, corpo) {
    const sitio = [...ponto];
    sitio[eixo] = this.origem[eixo] + onde * this.casa;
    return [eixo, (eixo + 1) % 3].every((qual) => {
      let faces = 0;
      let daqui = (sitio[qual] - this.origem[qual]) / this.casa;
      while (faces < MAX_PAREDES) {
        const face = this.faceSeguinte(sitio, qual, daqui, corpo);
        if (!face) break;
        faces++;
        daqui = face.onde - PASSAR;
      }
      return faces % 2 === 1;
    });
  }

  /**
   * Desce por dentro da parede até sair do outro lado.
   * @param {number[]} ponto
   * @param {number} eixo
   * @param {number} cima
   * @param {object} corpo
   * @returns {Fim}
   */
  fimDaParede(ponto, eixo, cima, corpo) {
    if (this.dentroDaMalha(ponto, eixo, cima - PASSAR, corpo)) {
      const saida = this.faceSeguinte(ponto, eixo, cima - PASSAR, corpo);
      return { onde: saida.onde, normal: virada(saida.normal) };
    }
    let onde = cima - 0.1;
    let dentro = false;
    while (onde > -LONGE) {
      const seguinte = this.lancar(ponto, eixo, onde, -1, 0.5);
      const cheio = seguinte !== null && seguinte.casas < 1e-3;
      if (!cheio) break;
      dentro = true;
      onde -= 0.5;
    }
    if (!dentro) return { onde: cima - CASCA, normal: null };
    if (onde <= -LONGE) return { onde: -10, normal: null };
    // de fora para dentro, para saber o sítio certo e para onde a face olha
    const volta = this.lancar(ponto, eixo, onde, 1, 1);
    return volta ? { onde: onde + volta.casas, normal: volta.normal } : { onde, normal: null };
  }

  /**
   * Marca as casas à volta de uma parede que ocupa este eixo de «de» a «ate».
   * @param {number} base A primeira casa da linha.
   * @param {number} eixo
   * @param {number} de
   * @param {number} ate
   * @param {number[] | null} normalDe Para onde olha a face de baixo. null: ao longo do eixo.
   * @param {number[] | null} normalAte
   */
  porParede(base, eixo, de, ate, normalDe, normalAte) {
    const primeira = Math.max(0, Math.floor(de - LONGE));
    const ultima = Math.min(this.casas[eixo] - 1, Math.ceil(ate + LONGE));
    for (let i = primeira; i <= ultima; i++) {
      const centro = i + 0.5;
      const pertoDoFim = Math.abs(centro - ate) < Math.abs(centro - de);
      const normal = pertoDoFim ? normalAte : normalDe;
      const lado = pertoDoFim ? 1 : -1;
      const aoLongo = pertoDoFim ? centro - ate : de - centro;
      // uma face inclinada está mais perto do que o raio diz
      const inclinacao = normal ? Math.abs(normal[eixo]) : 1;
      const distancia = Math.max(-LONGE, aoLongo * inclinacao);
      this.juntar(
        (base + i * this.passos[eixo]) * 4,
        distancia,
        eixo,
        lado,
        normal,
        ate - de < GROSSURA_MINIMA + 0.01,
      );
    }
  }

  /**
   * Fica a parede mais perto. Lá dentro ganha sempre a quem está de fora.
   * @param {number} k
   * @param {number} distancia
   * @param {number} eixo
   * @param {1 | -1} lado
   * @param {number[] | null} normal
   * @param {boolean} fina
   */
  juntar(k, distancia, eixo, lado, normal, fina) {
    const { solidos } = this;
    const antes = solidos[k + 3];
    const ganha = antes < 0 ? distancia < 0 && distancia > antes : distancia < antes;
    if (!ganha) return;
    solidos.fill(0, k, k + 3);
    if (normal) solidos.set(normal, k);
    else solidos[k + eixo] = lado;
    solidos[k + 3] = distancia;
    if (!fina || distancia >= 0) return;
    for (let i = 0; i < 3; i++) solidos[k + i] *= FINA;
  }
}

/**
 * O raio que sai de uma malha diz a normal ao contrário: virada para dentro.
 * @param {number[] | null} normal
 * @returns {number[] | null}
 */
function virada(normal) {
  return normal && normal.map((valor) => -valor);
}
