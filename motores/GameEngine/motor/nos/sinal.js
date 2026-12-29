// Sinais como no Godot: quem emite não precisa de saber quem ouve.

/**
 * const apanhada = new Sinal("apanhada");
 * const desligar = apanhada.ligar((valor) => pontos += valor);
 * apanhada.emitir(10);
 * const valor = await apanhada.esperar();
 * Dentro de um nó usa this.ligar(sinal, fn): a ligação desaparece quando o nó é libertado.
 */
export class Sinal {
  constructor(nome = "") {
    this.nome = nome;
    this._ligacoes = [];
  }

  /**
   * Ligar a mesma função outra vez não a repete. Devolve a função que desliga.
   * dono: o nó ou o guião de quem é a função. Um erro nela é dele, e não de quem emitiu o sinal.
   */
  ligar(fn, { umaVez = false, dono = null } = {}) {
    if (typeof fn !== "function")
      throw new Error(`sinal ${this.nome}: ligar() precisa de uma função`);
    if (!this.ligado(fn)) this._ligacoes = [...this._ligacoes, { fn, umaVez, dono }];
    return () => this.desligar(fn);
  }

  desligar(fn) {
    this._ligacoes = this._ligacoes.filter((l) => l.fn !== fn);
  }

  ligado(fn) {
    return this._ligacoes.some((l) => l.fn === fn);
  }

  /** Chama quem está ligado, pela ordem em que se ligou. */
  emitir(a, b, c, d) {
    // a lista é substituída (nunca alterada), por isso ligar/desligar durante a emissão é seguro
    for (const l of this._ligacoes) {
      if (l.umaVez) this.desligar(l.fn);
      if (l.dono?._desligado) continue;
      try {
        l.fn(a, b, c, d);
      } catch (e) {
        if (!l.dono?._falhou?.(e, `sinal «${this.nome}»`)) throw e;
      }
    }
  }

  /** Promessa com o primeiro valor da próxima emissão. */
  esperar() {
    return new Promise((resolver) => this.ligar(resolver, { umaVez: true }));
  }

  limpar() {
    this._ligacoes = [];
  }
  get ligacoes() {
    return this._ligacoes.length;
  }
}
