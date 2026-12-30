// Mapa de mosaicos escrito em texto: cada letra é um mosaico. A primeira linha é o topo.
import { pecaDeBorda } from "./mosaicos.js";

export class Mapa {
  /**
   * new Mapa({ linhas: ["....o..", "..###..", "#######"], tamanho: 1,
   *            mosaicos: { "#": { textura, quadro, solido: true, sombra: true, cor } } })
   * O canto de baixo à esquerda fica em (0, 0). Letras sem mosaico servem de marcas: mapa.marcas("o").
   * Um mosaico com bordas automáticas tem «pecas» (4 × 4 quadros) e «terreno» em vez de «quadro»: ver mosaicos.js.
   */
  constructor({ linhas, mosaicos, tamanho = 1 }) {
    this.linhas = linhas;
    this.mosaicos = mosaicos;
    this.tamanho = tamanho;
    this.colunas = Math.max(...linhas.map((l) => l.length));
    this.filas = linhas.length;
    this.largura = this.colunas * tamanho;
    this.altura = this.filas * tamanho;
    this._solidos = this._juntar((m) => m.solido);
    this._sombras = this._juntar((m) => m.sombra);
  }

  _letra(c, f) {
    return this.linhas[this.filas - 1 - f]?.[c];
  }
  centro(c, f) {
    return [(c + 0.5) * this.tamanho, (f + 0.5) * this.tamanho];
  }

  /**
   * O recorte da imagem para um mosaico posto nesta casa. Com bordas automáticas, depende dos quatro vizinhos.
   * @param {object} mosaico
   * @param {number} c
   * @param {number} f
   * @returns {number[] | undefined}
   */
  quadroDe(mosaico, c, f) {
    if (!mosaico.pecas) return mosaico.quadro;
    const liga = (coluna, fila) =>
      this.mosaicos[this._letra(coluna, fila)]?.terreno === mosaico.terreno;
    const [coluna, linha] = pecaDeBorda({
      cima: liga(c, f + 1),
      direita: liga(c + 1, f),
      baixo: liga(c, f - 1),
      esquerda: liga(c - 1, f),
    });
    return mosaico.pecas[linha][coluna];
  }

  /** Centros de todas as casas com esta letra. */
  marcas(letra) {
    const r = [];
    for (let f = 0; f < this.filas; f++)
      for (let c = 0; c < this.colunas; c++)
        if (this._letra(c, f) === letra) r.push(this.centro(c, f));
    return r;
  }

  // junta mosaicos seguidos na mesma fila e depois funde filas iguais em altura (menos corpos e sem frestas nas sombras verticais)
  _juntar(filtro) {
    const abertos = new Map();
    const fechados = [];
    for (let f = 0; f < this.filas; f++) {
      const desta = new Map();
      let inicio = -1;
      for (let c = 0; c <= this.colunas; c++) {
        const m = this.mosaicos[this._letra(c, f)];
        if (m && filtro(m)) {
          if (inicio < 0) inicio = c;
        } else if (inicio >= 0) {
          const chave = `${inicio}:${c}`;
          const prev = abertos.get(chave);
          if (prev) {
            prev.f1 = f + 1;
            desta.set(chave, prev);
            abertos.delete(chave);
          } else {
            desta.set(chave, { c0: inicio, c1: c, f0: f, f1: f + 1 });
          }
          inicio = -1;
        }
      }
      for (const r of abertos.values()) fechados.push(r);
      abertos.clear();
      for (const [k, v] of desta) abertos.set(k, v);
    }
    for (const r of abertos.values()) fechados.push(r);
    return fechados.map((r) => {
      const l = (r.c1 - r.c0) * this.tamanho;
      const a = (r.f1 - r.f0) * this.tamanho;
      return {
        x: r.c0 * this.tamanho + l / 2,
        y: r.f0 * this.tamanho + a / 2,
        l,
        a,
      };
    });
  }

  /** Cria os corpos fixos dos mosaicos sólidos. */
  criarFisica(fisica, opcoes = {}) {
    return this._solidos.map((r) =>
      fisica.criar({
        tipo: "fixo",
        pos: [r.x, r.y],
        tamanho: [r.l, r.a],
        dados: { tipo: "mapa" },
        ...opcoes,
      }),
    );
  }

  /** Desenha só o que está à vista e regista as sombras. */
  desenhar(desenho, camada = 0) {
    const t = this.tamanho;
    const c = desenho.camara;
    const [ml, ma] = desenho.meiaVista();
    const c0 = Math.max(0, Math.floor((c.x - ml) / t));
    const c1 = Math.min(this.colunas - 1, Math.floor((c.x + ml) / t));
    const f0 = Math.max(0, Math.floor((c.y - ma) / t));
    const f1 = Math.min(this.filas - 1, Math.floor((c.y + ma) / t));
    for (let f = f0; f <= f1; f++)
      for (let k = c0; k <= c1; k++) {
        const m = this.mosaicos[this._letra(k, f)];
        if (m)
          desenho.sprite(m.textura ?? desenho.branco, (k + 0.5) * t, (f + 0.5) * t, t, t, {
            quadro: this.quadroDe(m, k, f),
            cor: m.cor,
            camada,
          });
      }
    const margem = 8;
    for (const r of this._sombras) {
      if (
        r.x + r.l / 2 < c.x - ml - margem ||
        r.x - r.l / 2 > c.x + ml + margem ||
        r.y < c.y - ma - margem ||
        r.y > c.y + ma + margem
      )
        continue;
      desenho.oclusor(r.x, r.y, r.l, r.a);
    }
  }
}
