// Legendas: o que alguém diz, em baixo no ecrã. O jogador liga-as, desliga-as e escolhe o tamanho nas definições.
import { el } from "./dom.js";

/**
 * As linhas de uma legenda. Cada linha pode dizer quando entra, em segundos: "0 Quem vem lá?\n2.5 Pára!".
 * Sem tempos, repartem a duração do som conforme o tamanho de cada uma.
 */
export function linhasDaLegenda(texto, duracao = 0) {
  const l = String(texto ?? "")
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => {
      const m = /^(\d+(?:[.,]\d+)?)\s+(.+)$/.exec(x);
      return m ? { em: Number(m[1].replace(",", ".")), texto: m[2] } : { em: null, texto: x };
    });
  if (!l.length) return [];
  const peso = (x) => Math.max(12, x.texto.length);
  const total = l.reduce((s, x) => s + peso(x), 0);
  const tudo = duracao || total / 15;
  if (l.every((x) => x.em === null)) {
    let s = 0;
    for (const x of l) {
      x.em = (s / total) * tudo;
      s += peso(x);
    }
  } else
    l.forEach((x, i) => {
      x.em ??= i ? l[i - 1].em + peso(l[i - 1]) / 15 : 0;
    });
  l.forEach((x, i) => {
    x.ate = l[i + 1]?.em ?? Math.max(tudo, x.em + peso(x) / 15);
  });
  return l;
}

export class Legendas {
  constructor(ui) {
    this.ui = ui;
    this.raiz = el("div", "ui-legendas ui-raiz");
    this.raiz.setAttribute("aria-live", "polite");
    this._postas = new Map();
  }
  /**
   * Põe uma legenda e devolve a função que a tira. chave: a mesma troca a que lá estava. quem: o nome de quem fala. segundos: tira-se sozinha.
   *   const tirar = ui.legenda("Pára!", { quem: "Guarda", segundos: 3 });
   */
  por(texto, { quem = "", cor = "", segundos = 0, chave = {} } = {}) {
    this.tirar(chave);
    this.ui._usaLegendas();
    if (!texto || this.ui.opcoes.legendas === false) return () => {};
    const p = el("p", "", quem && el("b", "", quem), el("span", "", texto));
    if (cor) p.style.setProperty("--ui-cor", cor);
    this.raiz.append(p);
    while (this.raiz.children.length > 3) this.raiz.firstChild.remove();
    const tirar = () => {
      if (this._postas.get(chave)?.p === p) this.tirar(chave);
    };
    this._postas.set(chave, { p, relogio: segundos > 0 ? setTimeout(tirar, segundos * 1000) : 0 });
    return tirar;
  }
  tirar(chave) {
    const a = this._postas.get(chave);
    if (!a) return;
    clearTimeout(a.relogio);
    a.p.remove();
    this._postas.delete(chave);
  }
  aplicar(opcoes) {
    this.raiz.dataset.tamanho = opcoes.legendasTamanho ?? "normal";
    if (opcoes.legendas === false) for (const c of [...this._postas.keys()]) this.tirar(c);
  }
  desligar() {
    for (const c of [...this._postas.keys()]) this.tirar(c);
    this.raiz.remove();
  }
}
