// Uma fila que dá sempre primeiro o de menor erro (um monte binário).

/**
 * Tirar um ponto de uma malha, pondo-o em cima de outro.
 * @typedef {object} Troca
 * @property {number} erro
 * @property {number} sai
 * @property {number} fica
 * @property {number} versaoSai Do ponto que sai, quando entrou na fila.
 * @property {number} versaoFica Do ponto que fica, quando entrou na fila.
 */

export class FilaMin {
  constructor() {
    /** @type {Troca[]} */
    this.itens = [];
  }

  /** @param {number} a @param {number} b */
  _trocar(a, b) {
    const { itens } = this;
    const guardado = itens[a];
    itens[a] = itens[b];
    itens[b] = guardado;
  }

  /** @param {Troca} item */
  juntar(item) {
    const { itens } = this;
    let i = itens.length;
    itens.push(item);
    while (i > 0) {
      const pai = (i - 1) >> 1;
      if (itens[pai].erro <= itens[i].erro) return;
      this._trocar(pai, i);
      i = pai;
    }
  }

  /** @returns {Troca | null} */
  tirar() {
    const { itens } = this;
    if (!itens.length) return null;
    const primeiro = itens[0];
    const ultimo = itens.pop();
    if (itens.length) {
      itens[0] = ultimo;
      this._descer();
    }
    return primeiro;
  }

  /** O que está no topo desce até ao sítio dele. */
  _descer() {
    const { itens } = this;
    let i = 0;
    while (true) {
      let menor = i;
      for (const filho of [i * 2 + 1, i * 2 + 2])
        if (filho < itens.length && itens[filho].erro < itens[menor].erro) menor = filho;
      if (menor === i) return;
      this._trocar(i, menor);
      i = menor;
    }
  }
}
