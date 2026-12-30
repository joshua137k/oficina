// O texto de um Mapa2D como uma grelha que se pinta: pôr uma casa, um retângulo, encher uma zona,
// e crescer para qualquer lado.
// As contas são só de texto. Quem mexe no nó e no rato é o pincel-mapa2d.js.

/** @typedef {[number, number]} Casa Coluna e fila, a contar do canto de baixo à esquerda que o mapa tinha ao abrir. */

/** Um clique longe não pode criar um mapa que a vista não aguenta. */
export const CASAS_NO_MAXIMO = 250000;

/** @param {string[]} linhas @returns {string} O carácter que este mapa usa para as casas vazias. */
function vazioDe(linhas) {
  const texto = linhas.join("");
  const conta = (letra) => texto.split(letra).length - 1;
  return conta(" ") > conta(".") ? " " : ".";
}

/** As casas de uma linha reta entre duas. @param {Casa} de @param {Casa} ate @returns {Casa[]} */
export function casasEntre([c0, f0], [c1, f1]) {
  const passos = Math.max(Math.abs(c1 - c0), Math.abs(f1 - f0), 1);
  return Array.from({ length: passos + 1 }, (_, i) => [
    Math.round(c0 + ((c1 - c0) * i) / passos),
    Math.round(f0 + ((f1 - f0) * i) / passos),
  ]);
}

export class GrelhaDoMapa {
  /** @type {string} O carácter das casas vazias. */
  vazio = ".";

  /** @type {Casa} A casa do canto de baixo à esquerda. Fica negativa quando o mapa cresce para trás. */
  origem = [0, 0];

  /** @type {boolean} Se alguma casa não se pôde pintar por o mapa já não poder crescer. */
  recusou = false;

  /** @type {string[][]} As filas, de cima para baixo. */
  _filas = [];

  /**
   * @param {string} texto A propriedade «linhas» do nó.
   * @param {{ paraTras?: boolean }} [opcoes] paraTras: se pode crescer para a esquerda e para baixo.
   */
  constructor(texto, { paraTras = true } = {}) {
    const linhas = String(texto ?? "")
      .replaceAll("\r\n", "\n")
      .split("\n")
      .filter((linha) => linha.length > 0);
    this.vazio = vazioDe(linhas);
    this.paraTras = paraTras;
    this._filas = (linhas.length ? linhas : [this.vazio]).map((linha) => linha.split(""));
  }

  get colunas() {
    return Math.max(...this._filas.map((fila) => fila.length));
  }

  get filas() {
    return this._filas.length;
  }

  /** @param {number} fila @returns {string[] | undefined} */
  _filaDe(fila) {
    return this._filas[this.filas - 1 - (fila - this.origem[1])];
  }

  /** @param {Casa} casa @returns {boolean} */
  tem([coluna, fila]) {
    const paraDireita = coluna - this.origem[0];
    const paraCima = fila - this.origem[1];
    if (paraDireita < 0 || paraCima < 0) return false;
    return paraDireita < this.colunas && paraCima < this.filas;
  }

  /**
   * A letra dessa casa. Um ponto, um espaço e o fim da linha são o mesmo vazio.
   * @param {Casa} casa
   * @returns {string}
   */
  ler([coluna, fila]) {
    const letra = this._filaDe(fila)?.[coluna - this.origem[0]];
    return letra === undefined || letra === "." || letra === " " ? this.vazio : letra;
  }

  /** Faz caber uma casa. As outras ficam onde estavam. @param {Casa} casa @returns {boolean} */
  _crescerAte([coluna, fila]) {
    const [x, y] = this.origem;
    const { colunas, filas } = this;
    const esquerda = Math.max(0, x - coluna);
    const direita = Math.max(0, coluna - (x + colunas - 1));
    const baixo = Math.max(0, y - fila);
    const cima = Math.max(0, fila - (y + filas - 1));
    if (!esquerda && !direita && !baixo && !cima) return true;
    const largura = colunas + esquerda + direita;
    const casas = largura * (filas + baixo + cima);
    if (casas > CASAS_NO_MAXIMO || (!this.paraTras && (esquerda || baixo))) {
      this.recusou = true;
      return false;
    }
    const vazias = (quantas) => Array(quantas).fill(this.vazio);
    if (esquerda) for (const uma of this._filas) uma.unshift(...vazias(esquerda));
    for (let i = 0; i < cima; i++) this._filas.unshift(vazias(largura));
    for (let i = 0; i < baixo; i++) this._filas.push(vazias(largura));
    this.origem = [x - esquerda, y - baixo];
    return true;
  }

  /**
   * Põe uma letra numa casa. Fora do mapa, ele cresce; apagar fora não faz nada.
   * @param {Casa} casa
   * @param {string} letra
   * @returns {boolean} Se mudou alguma coisa.
   */
  por(casa, letra) {
    if (this.ler(casa) === letra) return false;
    if (!this.tem(casa) && (letra === this.vazio || !this._crescerAte(casa))) return false;
    const fila = this._filaDe(casa[1]);
    const coluna = casa[0] - this.origem[0];
    while (fila.length < coluna) fila.push(this.vazio);
    fila[coluna] = letra;
    return true;
  }

  /** @param {Casa} a Um canto. @param {Casa} b O canto oposto. @param {string} letra */
  retangulo([c0, f0], [c1, f1], letra) {
    const [esquerda, direita] = [Math.min(c0, c1), Math.max(c0, c1)];
    const [baixo, cima] = [Math.min(f0, f1), Math.max(f0, f1)];
    if (letra !== this.vazio) {
      if (!this._crescerAte([esquerda, baixo]) || !this._crescerAte([direita, cima])) return;
    }
    for (let fila = baixo; fila <= cima; fila++) {
      for (let coluna = esquerda; coluna <= direita; coluna++) this.por([coluna, fila], letra);
    }
  }

  /**
   * Enche a zona de casas iguais e seguidas a que esta pertence. Não sai do mapa.
   * @param {Casa} casa
   * @param {string} letra
   */
  encher(casa, letra) {
    const era = this.ler(casa);
    if (!this.tem(casa) || era === letra) return;
    const porVer = [casa];
    while (porVer.length) {
      const [coluna, fila] = porVer.pop();
      if (!this.tem([coluna, fila]) || this.ler([coluna, fila]) !== era) continue;
      this.por([coluna, fila], letra);
      porVer.push([coluna + 1, fila], [coluna - 1, fila], [coluna, fila + 1], [coluna, fila - 1]);
    }
  }

  /** @returns {string} */
  texto() {
    return this._filas.map((fila) => fila.join("")).join("\n");
  }
}
