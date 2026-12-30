// Navegação numa vista de cima: uma grelha feita de obstáculos de forma exata, A* e caminhos esticados.
// Não sabe nada de nós nem da página: serve a Navegacao2D da cena, um jogo só com código e os testes em Node.
//
//   const navegador = new Navegador2D(obstaculos, { casa: 0.25 });
//   navegador.caminho([0, 0], [8, 3], 0.4); // [[x, y], ...] do princípio ao fim, ou null

import { aumentar, corta, dentro } from "./navegacao2d-formas.js";

/** @typedef {import("./navegacao2d-formas.js").Obstaculo} Obstaculo */
/** @typedef {import("./navegacao2d-formas.js").Forma} Forma */
/** @typedef {number | number[]} Corpo Raio de quem anda, ou [meia largura, meia altura] de quem é uma caixa. */

// sobra entre quem anda e a parede: o controlador da física encosta a 1 cm
const FOLGA = 0.02;
const MAXIMO_DE_CASAS = 1_000_000;
const DIAGONAL = Math.SQRT2;
// de quanto em quanto tempo o Seguidor2D volta a procurar o caminho, em segundos
const INTERVALO = 0.35;

/** Monte binário: tira sempre o de menor peso. */
class Monte {
  constructor() {
    /** @type {{ casa: number, peso: number }[]} */
    this.itens = [];
  }
  /**
   * @param {number} casa
   * @param {number} peso
   */
  por(casa, peso) {
    const itens = this.itens;
    let i = itens.length;
    while (i > 0) {
      const pai = (i - 1) >> 1;
      if (itens[pai].peso <= peso) break;
      itens[i] = itens[pai];
      i = pai;
    }
    itens[i] = { casa, peso };
  }
  tirar() {
    const itens = this.itens;
    const topo = itens[0];
    const ultimo = itens.pop();
    if (itens.length) {
      let i = 0;
      for (;;) {
        let filho = 2 * i + 1;
        if (filho >= itens.length) break;
        if (filho + 1 < itens.length && itens[filho + 1].peso < itens[filho].peso) filho++;
        if (itens[filho].peso >= ultimo.peso) break;
        itens[i] = itens[filho];
        i = filho;
      }
      itens[i] = ultimo;
    }
    return topo.casa;
  }
}

/** As casas de um tamanho de corpo: onde o centro dele cabe (0) e onde não cabe (1). */
class Grelha {
  /** @type {Forma[]} */
  formas;
  /** @type {number} lado de cada casa, em metros */
  casa;
  /** @type {number} centro da primeira coluna */
  x0;
  /** @type {number} centro da primeira fila */
  y0;
  /** @type {number} */
  colunas;
  /** @type {number} */
  filas;
  /** @type {Uint8Array} 1: o centro de quem anda não cabe nesta casa */
  tapada;
  /** @type {Float64Array} A*: quanto custou chegar a cada casa */
  custo;
  /** @type {Int32Array} A*: de que casa se veio */
  veio;
  /** @type {Uint8Array} A*: casas já vistas */
  vista;

  /**
   * @param {Forma[]} formas Obstáculos já aumentados.
   * @param {number[]} limites [x0, y0, x1, y1] a cobrir.
   * @param {number} casa
   * @param {number[]} origem Um ponto que há de ser centro de casa.
   * @param {boolean} fechada Área marcada à mão: fora dela não se anda.
   */
  constructor(formas, limites, casa, origem, fechada) {
    this.formas = formas;
    this.casa = casa;
    const para = fechada ? Math.ceil : Math.floor;
    const ate = fechada ? Math.floor : Math.ceil;
    // os centros das casas ficam em origem + k × casa: o meio de um corredor de mosaicos é um centro
    this.x0 = origem[0] + para((limites[0] - origem[0]) / casa + (fechada ? -1e-6 : 1e-6)) * casa;
    this.y0 = origem[1] + para((limites[1] - origem[1]) / casa + (fechada ? -1e-6 : 1e-6)) * casa;
    this.colunas = Math.max(1, ate((limites[2] - this.x0) / casa + (fechada ? 1e-6 : -1e-6)) + 1);
    this.filas = Math.max(1, ate((limites[3] - this.y0) / casa + (fechada ? 1e-6 : -1e-6)) + 1);
    const total = this.colunas * this.filas;
    if (total > MAXIMO_DE_CASAS) {
      const medida = `${this.colunas} × ${this.filas}`;
      throw new Error(`navegação 2D: ${medida} casas são demais. Aumenta a casa ou marca uma área.`);
    }
    this.tapada = new Uint8Array(total);
    this.custo = new Float64Array(total);
    this.veio = new Int32Array(total);
    this.vista = new Uint8Array(total);
    for (const forma of formas) this._tapar(forma);
  }

  /** @param {Forma} forma */
  _tapar(forma) {
    const [x0, y0, x1, y1] = forma.limites;
    const primeira = (valor, inicio) => Math.max(0, Math.ceil((valor - inicio) / this.casa));
    const ultima = (valor, inicio, quantas) => Math.min(quantas - 1, Math.floor((valor - inicio) / this.casa));
    for (let fila = primeira(y0, this.y0); fila <= ultima(y1, this.y0, this.filas); fila++)
      for (let coluna = primeira(x0, this.x0); coluna <= ultima(x1, this.x0, this.colunas); coluna++)
        if (dentro(forma, this.x0 + coluna * this.casa, this.y0 + fila * this.casa))
          this.tapada[fila * this.colunas + coluna] = 1;
  }

  /** @param {number} casa */
  ponto(casa) {
    return [this.x0 + (casa % this.colunas) * this.casa, this.y0 + Math.floor(casa / this.colunas) * this.casa];
  }

  /**
   * @param {number} coluna
   * @param {number} fila
   */
  livre(coluna, fila) {
    if (coluna < 0 || fila < 0 || coluna >= this.colunas || fila >= this.filas) return false;
    return !this.tapada[fila * this.colunas + coluna];
  }

  /**
   * A casa livre mais perto do ponto, sem passar por dentro de uma parede para lá chegar, ou -1.
   * @param {number[]} ponto
   * @param {Forma[]} paredes Sem aumentar: o que não se atravessa.
   * @param {number} alcance Até onde se procura, em metros.
   */
  casaPerto(ponto, paredes, alcance) {
    const limitar = (valor, quantas) => Math.max(0, Math.min(quantas - 1, Math.round(valor)));
    const meio = limitar((ponto[0] - this.x0) / this.casa, this.colunas);
    const altura = limitar((ponto[1] - this.y0) / this.casa, this.filas);
    let melhor = -1;
    let perto = Infinity;
    for (let volta = 0; volta <= Math.ceil(alcance / this.casa); volta++) {
      if (melhor >= 0 && (volta - 1) * this.casa > perto) break;
      for (let fila = altura - volta; fila <= altura + volta; fila++) {
        const borda = Math.abs(fila - altura) === volta;
        for (let coluna = meio - volta; coluna <= meio + volta; coluna += borda ? 1 : Math.max(1, 2 * volta)) {
          if (!this.livre(coluna, fila)) continue;
          const casa = fila * this.colunas + coluna;
          const [x, y] = this.ponto(casa);
          const distancia = Math.hypot(x - ponto[0], y - ponto[1]);
          if (distancia < perto && !paredes.some((parede) => corta(parede, ponto, [x, y]))) {
            melhor = casa;
            perto = distancia;
          }
        }
      }
    }
    return melhor;
  }

  /**
   * A*: as casas de partida a chegada, ou null. As diagonais não cortam cantos.
   * @param {number} partida
   * @param {number} chegada
   * @returns {number[] | null}
   */
  procurar(partida, chegada) {
    const { colunas, custo, veio, vista } = this;
    const fimColuna = chegada % colunas;
    const fimFila = Math.floor(chegada / colunas);
    const falta = (coluna, fila) => {
      const x = Math.abs(coluna - fimColuna);
      const y = Math.abs(fila - fimFila);
      return Math.max(x, y) + (DIAGONAL - 1) * Math.min(x, y);
    };
    custo.fill(Infinity);
    vista.fill(0);
    custo[partida] = 0;
    veio[partida] = -1;
    const abertas = new Monte();
    abertas.por(partida, 0);
    while (abertas.itens.length) {
      const casa = abertas.tirar();
      if (casa === chegada) return this._refazer(chegada);
      if (vista[casa]) continue;
      vista[casa] = 1;
      const coluna = casa % colunas;
      const fila = Math.floor(casa / colunas);
      for (let y = -1; y <= 1; y++)
        for (let x = -1; x <= 1; x++) {
          if ((!x && !y) || !this.livre(coluna + x, fila + y)) continue;
          if (x && y && (!this.livre(coluna + x, fila) || !this.livre(coluna, fila + y))) continue;
          const vizinha = casa + y * colunas + x;
          const novo = custo[casa] + (x && y ? DIAGONAL : 1);
          if (vista[vizinha] || novo >= custo[vizinha]) continue;
          custo[vizinha] = novo;
          veio[vizinha] = casa;
          abertas.por(vizinha, novo + falta(coluna + x, fila + y) * 1.0001);
        }
    }
    return null;
  }

  /** @param {number} chegada */
  _refazer(chegada) {
    const casas = [];
    for (let casa = chegada; casa >= 0; casa = this.veio[casa]) casas.push(casa);
    return casas.reverse();
  }

  /**
   * Há parede no caminho direto? (para um corpo deste tamanho)
   * @param {number[]} de
   * @param {number[]} para
   */
  aDireito(de, para) {
    return !this.formas.some((forma) => corta(forma, de, para));
  }

  /**
   * Tira os pontos a mais: segue a direito enquanto o corpo couber.
   * @param {number[][]} pontos
   */
  esticar(pontos) {
    const esticado = [pontos[0]];
    let atual = 0;
    while (atual < pontos.length - 1) {
      let seguinte = atual + 1;
      while (seguinte + 1 < pontos.length && this.aDireito(pontos[atual], pontos[seguinte + 1])) seguinte++;
      esticado.push(pontos[seguinte]);
      atual = seguinte;
    }
    return esticado;
  }
}

/** Caminhos à volta de uma lista de obstáculos. Cada tamanho de corpo tem a sua grelha, feita quando é pedida. */
export class Navegador2D {
  /** @type {Obstaculo[]} */
  obstaculos;
  /** @type {number} */
  casa;
  /** @type {number[] | null} */
  area;
  /** @type {number[]} */
  origem;
  /** @type {Forma[]} os obstáculos sem aumentar */
  _paredes;
  /** @type {Map<string, Grelha | null>} uma grelha por tamanho de corpo */
  _grelhas;

  /**
   * @param {Obstaculo[]} obstaculos
   * @param {object} [opcoes]
   * @param {number} [opcoes.casa] Lado de cada casa, em metros.
   * @param {number[] | null} [opcoes.area] [x0, y0, x1, y1]. null: à volta dos obstáculos, e por fora anda-se.
   * @param {number[]} [opcoes.origem] Um ponto que há de ser centro de casa (o canto de um Mapa2D).
   */
  constructor(obstaculos, { casa = 0.25, area = null, origem = [0, 0] } = {}) {
    this.obstaculos = obstaculos;
    this.casa = Math.max(0.05, casa);
    this.area = area;
    this.origem = origem;
    this._paredes = obstaculos.map((obstaculo) => aumentar(obstaculo, 0, 0, 0));
    this._grelhas = new Map();
  }

  /** @param {Corpo} corpo @returns {Grelha | null} null: não há nada onde bater. */
  grelha(corpo) {
    const chave = String(corpo);
    let grelha = this._grelhas.get(chave);
    if (grelha !== undefined) return grelha;
    // nunca menos de meia casa: assim uma parede fina tapa sempre pelo menos uma fila de casas
    const medida = (valor) => Math.max(this.casa / 2, Number(valor) || 0) + FOLGA;
    const formas = this.obstaculos.map((obstaculo) =>
      Array.isArray(corpo)
        ? aumentar(obstaculo, medida(corpo[0]), medida(corpo[1]), 0)
        : aumentar(obstaculo, 0, 0, medida(corpo)),
    );
    const limites = this.area ?? this._aVolta(formas);
    grelha = limites ? new Grelha(formas, limites, this.casa, this.origem, !!this.area) : null;
    this._grelhas.set(chave, grelha);
    return grelha;
  }

  /** @param {Forma[]} formas */
  _aVolta(formas) {
    if (!formas.length) return null;
    const limites = [Infinity, Infinity, -Infinity, -Infinity];
    const margem = 2 * this.casa;
    for (const forma of formas) {
      limites[0] = Math.min(limites[0], forma.limites[0] - margem);
      limites[1] = Math.min(limites[1], forma.limites[1] - margem);
      limites[2] = Math.max(limites[2], forma.limites[2] + margem);
      limites[3] = Math.max(limites[3], forma.limites[3] + margem);
    }
    return limites;
  }

  /** @param {number[]} ponto */
  _naArea(ponto) {
    const area = this.area;
    return !area || (ponto[0] >= area[0] && ponto[1] >= area[1] && ponto[0] <= area[2] && ponto[1] <= area[3]);
  }

  /** O corpo pode ter o centro neste ponto? @param {number[]} ponto @param {Corpo} corpo */
  livre(ponto, corpo = 0.4) {
    if (!this._naArea(ponto)) return false;
    return !this.grelha(corpo)?.formas.some((forma) => dentro(forma, ponto[0], ponto[1]));
  }

  /**
   * O corpo vai de um ponto ao outro em linha reta sem bater?
   * @param {number[]} de
   * @param {number[]} para
   * @param {Corpo} [corpo]
   */
  aDireito(de, para, corpo = 0.4) {
    return this._naArea(de) && this._naArea(para) && (this.grelha(corpo)?.aDireito(de, para) ?? true);
  }

  /**
   * O caminho mais curto pela grelha, já esticado. O primeiro ponto é «de».
   * Se «para» estiver encostado a uma parede onde o corpo não cabe, acaba no sítio livre mais perto.
   * @param {number[]} de
   * @param {number[]} para
   * @param {Corpo} [corpo]
   * @returns {number[][] | null} null: não há caminho.
   */
  caminho(de, para, corpo = 0.4) {
    if (!this._naArea(de) || !this._naArea(para)) return null;
    const grelha = this.grelha(corpo);
    if (!grelha || grelha.aDireito(de, para)) return [[de[0], de[1]], [para[0], para[1]]];
    const alcance = 1.5 + Math.max(...[corpo].flat());
    const partida = grelha.casaPerto(de, this._paredes, alcance);
    const chegada = grelha.casaPerto(para, this._paredes, alcance);
    if (partida < 0 || chegada < 0) return null;
    const casas = grelha.procurar(partida, chegada);
    if (!casas) return null;
    const pontos = [[de[0], de[1]], ...casas.map((casa) => grelha.ponto(casa))];
    if (grelha.aDireito(pontos[pontos.length - 1], para)) pontos.push([para[0], para[1]]);
    return grelha.esticar(pontos);
  }

  /**
   * Para desenhar: junta casas seguidas iguais e chama ver(x, y, largura, altura, tapada) com o centro de cada tira.
   * @param {Corpo} corpo
   * @param {(x: number, y: number, largura: number, altura: number, tapada: boolean) => void} ver
   */
  percorrer(corpo, ver) {
    const grelha = this.grelha(corpo);
    if (!grelha) return;
    const { casa, colunas, filas, tapada, x0, y0 } = grelha;
    for (let fila = 0; fila < filas; fila++) {
      let inicio = 0;
      for (let coluna = 1; coluna <= colunas; coluna++) {
        const antes = tapada[fila * colunas + inicio];
        if (coluna < colunas && tapada[fila * colunas + coluna] === antes) continue;
        const largura = (coluna - inicio) * casa;
        ver(x0 + inicio * casa - casa / 2 + largura / 2, y0 + fila * casa, largura, casa, !!antes);
        inicio = coluna;
      }
    }
  }
}

/** Leva quem anda pelo caminho até um destino, e volta a procurar quando o destino foge. */
export class Seguidor2D {
  /** @type {number[][] | null} o caminho que se está a seguir */
  pontos = null;
  /** @type {number[] | null} para onde se procurou esse caminho */
  destino = null;
  /** @type {number} o ponto para onde se vai agora */
  seguinte = 0;
  /** @type {number} segundos desde a última procura */
  idade = 0;

  limpar() {
    this.pontos = null;
    this.destino = null;
  }

  /** Já se fez o caminho todo. */
  get chegou() {
    return !!this.pontos && this.seguinte >= this.pontos.length;
  }

  /**
   * @param {{ caminho(de: number[], para: number[], corpo: Corpo): number[][] | null }} navegacao
   * @param {number[]} de Onde se está.
   * @param {number[]} destino Para onde se quer ir.
   * @param {Corpo} corpo
   * @param {number} velocidade Em m/s.
   * @param {number} dt
   * @returns {number[] | null} A velocidade [x, y] deste passo, ou null se não há caminho.
   */
  passo(navegacao, de, destino, corpo, velocidade, dt) {
    this.idade += dt;
    const antes = this.destino;
    const fugiu = !antes || Math.hypot(destino[0] - antes[0], destino[1] - antes[1]) > 0.5;
    if (fugiu || this.idade >= INTERVALO) {
      this.pontos = navegacao.caminho(de, destino, corpo);
      this.destino = [destino[0], destino[1]];
      this.seguinte = 1;
      this.idade = 0;
    }
    if (!this.pontos) return null;
    let falta = 0;
    while (!this.chegou) {
      const [x, y] = this.pontos[this.seguinte];
      falta = Math.hypot(x - de[0], y - de[1]);
      if (falta > 0.03) break;
      this.seguinte++;
    }
    if (this.chegou) return [0, 0];
    const [x, y] = this.pontos[this.seguinte];
    const rapidez = Math.min(velocidade, falta / Math.max(dt, 1e-3));
    return [((x - de[0]) / falta) * rapidez, ((y - de[1]) / falta) * rapidez];
  }
}
