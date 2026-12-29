// O que fica no ecrã durante o jogo. Quase todas as peças devolvem { el, definir, mostrar, remover }.
import { deHtml, el } from "./dom.js";
import { icone } from "./icones.js";
import { tecla } from "./pecas.js";

const entre0e1 = (v) => Math.max(0, Math.min(1, Number(v) || 0));

export class Hud {
  constructor(ui) {
    this.ui = ui;
    this.raiz = el("div", "ui-hud ui-raiz");
    this._cantos = {};
    // a coluna do meio ao cimo desce sozinha quando não cabe ao lado dos cantos (telemóvel ao alto)
    this._olho = new ResizeObserver(() => this.arrumar());
    addEventListener("resize", () => this.arrumar(), { signal: ui._fim.signal });
  }
  desligar() {
    this._olho.disconnect();
    this.raiz.remove();
    document.documentElement.style.removeProperty("--ui-cima-fundo");
  }

  /** Corre sozinho. Chama-o à mão só se precisares das posições no mesmo instante. */
  arrumar() {
    const pagina = document.documentElement.style;
    const meio = this._cantos.cima;
    const caixas = (c) =>
      [...(c?.children ?? [])]
        .map((x) => x.getBoundingClientRect())
        .filter((r) => r.width && r.height);
    if (meio) meio.style.marginTop = "";
    const doMeio = caixas(meio);
    if (!doMeio.length) return pagina.removeProperty("--ui-cima-fundo");
    const topo = Math.min(...doMeio.map((r) => r.top));
    let fundo = Math.max(...doMeio.map((r) => r.bottom));
    const aoLado = [
      ...caixas(this._cantos["cima-esq"]),
      ...caixas(this._cantos["cima-dir"]),
    ].filter((r) => doMeio.some((m) => r.left < m.right && m.left < r.right));
    if (
      aoLado.some((r) =>
        doMeio.some(
          (m) => r.top < m.bottom && m.top < r.bottom && r.left < m.right && m.left < r.right,
        ),
      )
    ) {
      const descer = Math.max(...aoLado.map((r) => r.bottom)) + 8 - topo;
      meio.style.marginTop = `${descer}px`;
      fundo += descer;
    }
    pagina.setProperty("--ui-cima-fundo", `${Math.round(fundo + 8)}px`);
  }

  /** Cantos: cima-esq, cima, cima-dir, baixo-esq, baixo, baixo-dir. */
  canto(nome) {
    if (!this._cantos[nome]) {
      this._cantos[nome] = el("div", "ui-canto " + nome);
      this.raiz.append(this._cantos[nome]);
      this._olho.observe(this._cantos[nome]);
    }
    return this._cantos[nome];
  }

  /** Põe um elemento teu num canto (um minimapa, por exemplo). */
  juntar(elemento, canto = "cima-esq") {
    this.canto(canto).append(elemento);
    return elemento;
  }

  _peca(elemento, canto, definir) {
    this.juntar(elemento, canto);
    return {
      el: elemento,
      definir,
      mostrar: (sim = true) => {
        elemento.style.display = sim ? "" : "none";
      },
      remover: () => elemento.remove(),
    };
  }

  /** Pastilha com ícone e valor: const c = ui.hud.contador({ icone: "moeda", valor: 0 }); c.definir(1); */
  contador({ canto = "cima-esq", icone: nome, valor = "", rotulo = "", cor } = {}) {
    const forte = el("b", "", String(valor));
    const fraco = el("small", "", rotulo);
    const p = el(
      "div",
      "ui-pastilha" + (nome ? "" : " sem-icone"),
      nome && el("span", "ui-bolha", deHtml(icone(nome))),
      forte,
      fraco,
    );
    if (cor) p.style.setProperty("--ui-cor", cor);
    let antes = String(valor);
    return this._peca(p, canto, (v, r) => {
      if (r !== undefined && fraco.textContent !== r) fraco.textContent = r;
      if (String(v) === antes) return;
      antes = forte.textContent = String(v);
      p.classList.remove("pulsa");
      void p.offsetWidth; // recomeça a animação
      p.classList.add("pulsa");
    });
  }

  vidas({ canto = "cima-esq", max = 3 } = {}) {
    const coracoes = Array.from({ length: max }, () => el("span", "", deHtml(icone("coracao"))));
    return this._peca(el("div", "ui-vidas", ...coracoes), canto, (n) =>
      coracoes.forEach((c, i) => c.classList.toggle("perdida", i >= n)),
    );
  }

  /** Barra de 0 a 1 (vida, energia, progresso). */
  barra({ canto = "cima-esq", cor, valor = 1 } = {}) {
    const cheio = el("i");
    const b = el("div", "ui-barra", cheio);
    if (cor) b.style.setProperty("--ui-cor", cor);
    const definir = (v) => {
      cheio.style.transform = `scaleX(${entre0e1(v)})`;
    };
    definir(valor);
    return this._peca(b, canto, definir);
  }

  /** Lista de objetivos: const o = ui.hud.objetivos(["Abre a porta"]); o.definir(0, true); */
  objetivos(lista, { canto = "cima-esq", titulo = "Objetivos" } = {}) {
    const linhas = lista.map((texto) =>
      el("li", "", el("i", "", deHtml(icone("certo"))), el("span", "", texto)),
    );
    const raiz = el("div", "ui-objetivos", el("small", "", titulo), el("ul", "", ...linhas));
    return this._peca(raiz, canto, (i, feito = true) =>
      linhas[i]?.classList.toggle("feito", feito),
    );
  }

  /** Barra grande ao cimo para um chefe: const c = ui.hud.chefe("Dragão"); c.definir(0.5); */
  chefe(nome, { canto = "cima", cor = "#e0455a" } = {}) {
    const cheio = el("i");
    const raiz = el("div", "ui-chefe", el("b", "", nome), el("div", "ui-barra", cheio));
    raiz.style.setProperty("--ui-cor", cor);
    return this._peca(raiz, canto, (v) => {
      cheio.style.transform = `scaleX(${entre0e1(v)})`;
    });
  }

  /** Número grande ao cimo: const p = ui.hud.pontos(); p.definir(1200); */
  pontos({ canto = "cima", valor = 0 } = {}) {
    const n = el("div", "ui-pontos", String(valor));
    return this._peca(n, canto, (v) => {
      if (n.textContent !== String(v)) n.textContent = String(v);
    });
  }

  /** Texto pequeno e discreto (estatísticas). */
  miudo({ canto = "cima-esq", texto = "" } = {}) {
    const m = el("div", "ui-miudo", texto);
    return this._peca(m, canto, (v) => {
      if (m.textContent !== v) m.textContent = v;
    });
  }

  botao({ canto = "cima-dir", icone: nome, texto = "", titulo = "", ao } = {}) {
    const b = this.ui.botao(
      texto,
      () => {
        ao?.();
        b.blur();
      },
      { icone: nome, titulo, pequeno: !!texto, redondo: !texto },
    );
    let fila = this.canto(canto).querySelector(":scope > .ui-fila");
    if (!fila) fila = this.juntar(el("div", "ui-fila"), canto);
    fila.append(b);
    return b;
  }

  /** Ajuda de teclas que desaparece sozinha. Não aparece em ecrãs de toque. */
  dica(lista, { canto = "baixo", segundos = 9 } = {}) {
    if (this.ui.toque) return null;
    this._dica?.remove();
    const d = el(
      "div",
      "ui-dica",
      ...lista.map(([teclas, texto]) => el("span", "", ...[teclas].flat().map(tecla), texto)),
    );
    // em baixo fica por cima do que já lá estiver (a barra de objetos fica junto à margem)
    this._dica = d;
    this.canto(canto)[canto.startsWith("baixo") ? "prepend" : "append"](d);
    clearTimeout(this._relogioDica);
    // o tempo só conta com o jogo à vista
    let passou = 0;
    const contar = () => {
      if (!this.ui.aberta) passou += 0.5;
      if (passou >= segundos) return d.classList.add("some");
      this._relogioDica = setTimeout(contar, 500);
    };
    contar();
    return d;
  }

  /** Barra de escolha de objetos. itens: [{ html, titulo }]. */
  itens(lista, { canto = "baixo", ao } = {}) {
    const botoes = lista.map((item, i) => {
      const b = el("button", "", deHtml(item.html), i < 9 && el("small", "", String(i + 1)));
      b.type = "button";
      b.title = item.titulo ?? "";
      b.addEventListener("click", () => {
        ao?.(i);
        b.blur();
      });
      return b;
    });
    return this._peca(el("div", "ui-itens", ...botoes), canto, (i) =>
      botoes.forEach((b, k) => b.classList.toggle("ativo", k === i)),
    );
  }

  /** Opções sempre visíveis no ecrã. */
  escolha(pares, { canto = "cima-esq", valor, ao } = {}) {
    const g = this.ui.escolha(null, pares, {
      valor,
      ao: (v) => {
        ao?.(v);
        document.activeElement?.blur?.();
      },
    });
    this.juntar(g, canto);
    return g;
  }

  limpar() {
    for (const c of Object.values(this._cantos)) c.remove();
    this._olho.disconnect();
    this._cantos = {};
    this.arrumar();
  }
}
