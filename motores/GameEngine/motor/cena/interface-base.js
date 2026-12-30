// O que todos os nós de ecrã têm: o lugar, a entrada animada, o foco e a ligação à interface do motor.
import { t, regiao } from "../core/lingua.js";
import { NoCena, P } from "./no3d.js";

const CANTOS = [
  "cima-esquerda",
  "cima",
  "cima-direita",
  "esquerda",
  "centro",
  "direita",
  "baixo-esquerda",
  "baixo",
  "baixo-direita",
];

export const LUGARES = [
  ...CANTOS,
  "cheio",
  "faixa-cima",
  "faixa-baixo",
  "faixa-esquerda",
  "faixa-direita",
];

export const ALINHAR = {
  auto: "",
  inicio: "flex-start",
  meio: "center",
  fim: "flex-end",
  encher: "stretch",
};

export const JUSTIFICAR = {
  inicio: "flex-start",
  meio: "center",
  fim: "flex-end",
  espalhar: "space-between",
};

export const ICONES = [
  "",
  "jogar",
  "pausa",
  "casa",
  "repetir",
  "voltar",
  "fechar",
  "definicoes",
  "info",
  "som",
  "ecra",
  "coracao",
  "moeda",
  "cristal",
  "raio",
  "trofeu",
  "relogio",
  "mapa",
  "dado",
  "sol",
  "asa",
  "saltar",
  "disparar",
  "bola",
  "rodar",
  "picareta",
  "bloco",
  "pessoa",
  "certo",
  "cadeado",
  "estrela",
  "espada",
  "escudo",
  "pocao",
  "fogo",
  "gelo",
  "mochila",
];

export const LA = ["L", "A"];

// largura e altura
export const LUGAR = { grupo: "Lugar" };

const FILHO = { grupo: "Dentro de um contentor" };

export const ANIMAR = { grupo: "Entrar e sair" };

export const VALOR =
  "Vazio: o valor é o que está aqui. «vida»: o que um guião puser em arvore.valores.vida. «Jogador.vida»: a propriedade de um nó ou do guião dele.";

export let UI = null;

let aCarregar = null;

// o módulo motor/ui: só se carrega se a cena tiver interface
export const carregarUi = () =>
  (aCarregar ??= import("../ui/index.js").then(
    async (m) => {
      await m.carregarFolhas();
      return (UI = m);
    },
    (e) => {
      aCarregar = null;
      throw new Error(`a interface precisa da pasta motor/ui: ${e.message}`);
    },
  ));

export const novo = (etiqueta, classe = "", ...filhos) => {
  const e = document.createElement(etiqueta);
  if (classe) e.className = classe;
  e.append(...filhos.filter((f) => f !== null && f !== undefined && f !== false));
  return e;
};

export const desenho = (nome) => {
  const t = document.createElement("template");
  t.innerHTML = UI?.icone(nome) ?? "";
  return t.content;
};

export const linhasDe = (t) =>
  String(t ?? "")
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);

/** Quem trata dos menus: a interface do jogo, se ele já tiver uma, ou uma só para as cenas. No editor não há teclas nem sons. */
function interfaceDe(arvore) {
  if (!arvore._interface || arvore._interface.desligada)
    arvore._interface = arvore.editor
      ? { som() {}, aberta: false }
      : (UI.Interface.atual ?? UI.interfaceDasCenas(arvore.jogo.original ?? arvore.jogo));
  return arvore._interface;
}

/** A interface do jogo, para quem não é um nó de interface (legendas, definições). Carrega motor/ui se for preciso. */
export async function interfaceDaArvore(arvore) {
  await carregarUi();
  return interfaceDe(arvore);
}

/** As linhas de uma legenda, com os tempos (motor/ui/legendas.js). Só depois de interfaceDaArvore. */
export const linhasDaLegenda = (texto, duracao) => UI.linhasDaLegenda(texto, duracao);

/** A que lado cada «Preso a» fica preso. x e y: 0 início, 1 meio, 2 fim. larga e alta: estica com o pai. */
export function lugarDe(canto) {
  const i = CANTOS.indexOf(canto);
  const larga = canto === "cheio" || canto === "faixa-cima" || canto === "faixa-baixo";
  const alta = canto === "cheio" || canto === "faixa-esquerda" || canto === "faixa-direita";
  return {
    x: canto === "faixa-direita" ? 2 : i < 0 ? 0 : i % 3,
    y: canto === "faixa-baixo" ? 2 : i < 0 ? 0 : Math.floor(i / 3),
    larga,
    alta,
  };
}

// ---------- a base ----------
export class NoDeInterface extends NoCena {
  static interface = true;
  /** Não é feito para ter nós dentro: o editor junta ao lado. */
  static folha = false;
  static marca = "painel";
  static props = {
    canto: P.opcao("cima-esquerda", LUGARES, {
      ...LUGAR,
      rotulo: "Preso a",
      dica: "O sítio do pai a que fica preso quando o ecrã muda de tamanho. «cheio» e as faixas esticam com ele.",
    }),
    desvio: P.vetor([0, 0], { ...LUGAR, passo: 1, unidade: "px", rotulo: "Distância à borda" }),
    medida: P.vetor([0, 0], {
      eixos: LA,
      ...LUGAR,
      passo: 1,
      min: 0,
      unidade: "px",
      rotulo: "Tamanho",
      dica: "Largura e altura. 0: o do conteúdo.",
    }),
    percento: P.sim(false, { ...LUGAR, rotulo: "Tamanho em % do pai" }),
    minimo: P.vetor([0, 0], {
      eixos: LA,
      ...LUGAR,
      passo: 1,
      min: 0,
      unidade: "px",
      rotulo: "Tamanho mínimo",
    }),
    maximo: P.vetor([0, 0], {
      eixos: LA,
      ...LUGAR,
      passo: 1,
      min: 0,
      unidade: "px",
      rotulo: "Tamanho máximo",
      dica: "0: sem limite",
    }),
    crescer: P.numero(0, {
      ...FILHO,
      min: 0,
      max: 10,
      passo: 1,
      dica: "Ocupa o espaço que sobra na linha ou na coluna. Com dois a crescer, repartem-no.",
    }),
    alinhar: P.opcao("auto", Object.keys(ALINHAR), FILHO),
    visivel: P.sim(true, { grupo: "Aspeto", rotulo: "Visível" }),
    opacidade: P.numero(1, { grupo: "Aspeto", min: 0, max: 1, passo: 0.05 }),
    animacao: P.opcao(
      "nada",
      ["nada", "aparecer", "crescer", "de cima", "de baixo", "da esquerda", "da direita"],
      { ...ANIMAR, rotulo: "Animação" },
    ),
    duracao: P.numero(0.25, {
      ...ANIMAR,
      min: 0.05,
      max: 5,
      passo: 0.05,
      unidade: "s",
      rotulo: "Duração",
    }),
    atraso: P.numero(0, { ...ANIMAR, min: 0, max: 10, passo: 0.05, unidade: "s" }),
    arrastavel: P.sim(false, {
      grupo: "Interação",
      rotulo: "Arrastável",
      dica: "Permite arrastar este nó e emite «arrastou».",
    }),
    aceitaLargar: P.sim(false, {
      grupo: "Interação",
      rotulo: "Aceita largar",
      dica: "Recebe nós arrastados e emite «largou».",
    }),
  };
  static sinais = ["arrastou", "largou", "rodou"];
  static preparar() {
    return carregarUi();
  }
  /** Propriedades que obrigam a fazer o elemento de novo. */
  static refaz = [];
  /** Os filhos seguem-se uns aos outros (contentor) em vez de estarem presos a um canto. */
  get fluem() {
    return false;
  }

  _criar() {
    return novo("div");
  }
  /** Onde o elemento de um filho fica. */
  dentroDe() {
    return this.el;
  }
  get _paiUi() {
    let p = this.pai;
    while (p && !(p instanceof NoDeInterface)) p = p.pai;
    return p ?? null;
  }
  get _ui() {
    return interfaceDe(this.arvore);
  }

  construir() {
    if (!UI && this.constructor.preparar !== null && this._precisa())
      carregarUi().then(() => {
        if (this.arvore) {
          this.desconstruir();
          this.construir();
        }
      });
    this.el = this._criar();
    this.el.classList.add("uc-no");
    this.el._no = this;
    if (this.editor && this._id !== undefined) this.el.dataset.no = this._id;
    if (!this.editor) this._ligarInteracao();
    this._encaixar();
    for (const f of this.filhos) f._encaixar?.(); // refeito com os filhos lá dentro
    this._vestir();
    if (!this.editor && this.visivel) this._animar(true);
  }
  _ligarInteracao() {
    const e = this.el;
    e.addEventListener("dragstart", (ev) => {
      if (!this.arrastavel) return;
      ev.dataTransfer?.setData("text/plain", this.nome);
      NoDeInterface._arrastado = this;
      this.emitir("arrastou", this, ev);
    });
    e.addEventListener("dragend", () => {
      if (NoDeInterface._arrastado === this) NoDeInterface._arrastado = null;
    });
    e.addEventListener("dragover", (ev) => {
      if (this.aceitaLargar && NoDeInterface._arrastado) ev.preventDefault();
    });
    e.addEventListener("drop", (ev) => {
      if (!this.aceitaLargar) return;
      const outro = NoDeInterface._arrastado;
      if (!outro) return;
      ev.preventDefault();
      NoDeInterface._arrastado = null;
      this.emitir("largou", outro, ev);
    });
    e.addEventListener(
      "wheel",
      (ev) => {
        if (this._sinais?.rodou?.ligacoes || this.escutas?.has?.("rodou")) {
          this.emitir("rodou", ev.deltaY, ev.deltaX, ev);
        }
      },
      { passive: true },
    );
  }
  _precisa() {
    return true;
  }
  desconstruir() {
    const p = this._paiUi;
    this.el?.remove();
    this.el = null;
    p?._filhosMudaram();
  }
  _filhosMudaram() {}
  _encaixar() {
    if (!this.el || !this.arvore) return;
    const p = this._paiUi;
    const casa = p ? p.dentroDe(this) : this.arvore.camadaUi(this.jogador ?? 0);
    this.el.classList.toggle("ui-raiz", !p);
    this.el.classList.toggle("ui-cena", !p);
    if (!casa) return;
    // a ordem na árvore é a ordem no ecrã
    let seguinte = null;
    if (this.pai === p)
      for (let i = p.filhos.indexOf(this) + 1; i > 0 && i < p.filhos.length; i++)
        if (p.filhos[i].el?.parentNode === casa) {
          seguinte = p.filhos[i].el;
          break;
        }
    casa.insertBefore(this.el, seguinte);
    p?._filhosMudaram();
  }
  _mudarLeve(nome) {
    if (!this.el || this.constructor.refaz.includes(nome)) return false;
    this._vestir(nome);
    return true;
  }
  _vestir() {
    if (this.el && !this.editor) {
      this.el.draggable = !!this.arrastavel;
      this.el.classList.toggle("uc-larga", !!this.aceitaLargar);
    }
    this._lugar();
  }

  _lugar() {
    const s = this.el.style;
    const p = this._paiUi;
    const [dx, dy] = this.desvio;
    const [l, a] = this.medida;
    const u = this.percento ? "%" : "px";
    const c = this.canto;
    const px = (v) => (v > 0 ? v + "px" : "");
    // Quando motor/ui (cena.css) está carregado, a geometria vai por variáveis CSS para os temas não precisarem de !important.
    const porVar = !!UI;
    const poe = (prop, varNome, val) => {
      const tem = val !== "" && val !== null && val !== undefined;
      if (porVar) {
        s[prop] = "";
        // "initial" impede herdar variáveis de geometria (--uc-l, --uc-r, etc.) do pai.
        s.setProperty(varNome, tem ? String(val) : "initial");
      } else {
        s.removeProperty(varNome);
        s[prop] = tem ? String(val) : "";
      }
    };
    s.display = this._mostra() ? "" : "none";
    poe("minWidth", "--uc-min-w", px(this.minimo[0]));
    poe("minHeight", "--uc-min-h", px(this.minimo[1]));
    poe("maxWidth", "--uc-max-w", px(this.maximo[0]));
    poe("maxHeight", "--uc-max-h", px(this.maximo[1]));
    poe("opacity", "--uc-op", this.opacidade < 1 ? this.opacidade : "");
    for (const [prop, vn] of [
      ["left", "--uc-l"],
      ["right", "--uc-r"],
      ["top", "--uc-t"],
      ["bottom", "--uc-b"],
      ["translate", "--uc-tx"],
      ["flex", "--uc-flex"],
      ["alignSelf", "--uc-self"],
    ])
      poe(prop, vn, "");
    if (p?.fluem) {
      // esticado de lado a lado, a medida desse lado não conta
      const estica = this.alinhar === "encher";
      const deitado = p.deitada;
      poe("position", "--uc-pos", "relative");
      poe("width", "--uc-w", l && !(estica && !deitado) ? l + u : "");
      poe("height", "--uc-h", a && !(estica && deitado) ? a + u : "");
      poe("flex", "--uc-flex", this.crescer > 0 ? `${this.crescer} 1 0px` : "0 0 auto");
      poe("alignSelf", "--uc-self", ALINHAR[this.alinhar]);
      return;
    }
    poe("position", "--uc-pos", "absolute");
    // Em contentores que não fluem (Painel), o padding do CSS não empurra filhos presos a um canto.
    const mg = p && !p.fluem && p.margem ? p.margem : 0;
    const { x: cx, y: cy, larga, alta } = lugarDe(c);
    if (larga) {
      const lx = dx + mg + "px";
      poe("left", "--uc-l", lx);
      poe("right", "--uc-r", lx);
      poe("width", "--uc-w", "");
    } else {
      const w = l ? l + u : this._larguraLivre;
      poe("width", "--uc-w", w);
      if (!l && !this.maximo[0] && w)
        poe("maxWidth", "--uc-max-w", cx === 1 ? "100%" : `calc(100% - ${Math.max(0, dx + mg)}px)`);
      if (cx === 0) poe("left", "--uc-l", dx + mg + "px");
      else if (cx === 2) poe("right", "--uc-r", dx + mg + "px");
      else poe("left", "--uc-l", `calc(50% + ${dx}px)`);
    }
    if (alta) {
      const ty = dy + mg + "px";
      poe("top", "--uc-t", ty);
      poe("bottom", "--uc-b", ty);
      poe("height", "--uc-h", "");
    } else {
      poe("height", "--uc-h", a ? a + u : "");
      if (cy === 0) poe("top", "--uc-t", dy + mg + "px");
      else if (cy === 2) poe("bottom", "--uc-b", dy + mg + "px");
      else poe("top", "--uc-t", `calc(50% + ${dy}px)`);
    }
    if ((!larga && cx === 1) || (!alta && cy === 1))
      poe("translate", "--uc-tx", `${!larga && cx === 1 ? "-50%" : "0"} ${!alta && cy === 1 ? "-50%" : "0"}`);
  }
  _mostra() {
    return this.visivel;
  }
  /** A largura de quem não tem medida e está preso a um canto: a do conteúdo. */
  get _larguraLivre() {
    return "max-content";
  }

  // ---------- entrar e sair ----------
  _animar(entra) {
    const [de, x] =
      {
        aparecer: ["none", 0],
        crescer: ["scale(.85)", 0],
        "de cima": ["translateY(-40px)"],
        "de baixo": ["translateY(40px)"],
        "da esquerda": ["translateX(-60px)"],
        "da direita": ["translateX(60px)"],
      }[this.animacao] ?? [];
    this._anima?.cancel();
    if (!de || !this.el?.animate || matchMedia("(prefers-reduced-motion: reduce)").matches)
      return Promise.resolve();
    const fora = { opacity: 0, transform: de };
    const dentro = { opacity: this.opacidade, transform: "none" };
    const a = (this._anima = this.el.animate(entra ? [fora, dentro] : [dentro, fora], {
      duration: this.duracao * 1000,
      delay: entra ? this.atraso * 1000 : 0,
      easing: entra ? "cubic-bezier(.2,.8,.3,1)" : "ease-in",
      fill: "both",
    }));
    return a.finished.then(
      () => {
        if (this._anima === a) {
          this._anima = null;
          if (entra) a.cancel();
        }
        return a;
      },
      () => {},
    );
  }
  /** Mostra ou esconde, com a animação escolhida. A promessa acaba quando a animação acaba. */
  async mostrar(v = true) {
    if (v === this.visivel) return;
    this.visivel = v;
    if (!this.el) return;
    if (v) {
      this.el.style.display = "";
      return void (await this._animar(true));
    }
    const a = await this._animar(false);
    if (!this.visivel && this.el) this.el.style.display = "none";
    a?.cancel?.();
  }
  esconder() {
    return this.mostrar(false);
  }

  // ---------- valores do jogo ----------
  /** O valor de «vida», de «Jogador.vida» ou de «definicoes.musica», ou undefined. */
  _ler(de) {
    if (!de || !this.arvore) return undefined;
    const i = de.lastIndexOf(".");
    if (i < 0) return this.arvore.valores?.[de];
    const d = this._definicao(de);
    if (d)
      return d.volume
        ? Math.round((d.ui.opcoes[d.nome] ?? 1) * 100)
        : (d.ui.opcoes[d.nome] ?? d.nome !== "fps");
    const n = this._noDe(de.slice(0, i));
    const p = de.slice(i + 1);
    return n ? (n.guiao?.[p] ?? n[p]) : undefined;
  }
  /** «definicoes.musica»: as definições do jogador, que ficam guardadas. Os volumes vão de 0 a 100. */
  _definicao(de) {
    const m = /^definicoes\.(volume|musica|efeitos|voz|legendas|vibracao|fps)$/.exec(de);
    if (!m || !UI || (this._temNo ??= !!this._noDe("definicoes"))) return null;
    const ui = this._ui;
    return ui.opcoes
      ? { ui, nome: m[1], volume: ["volume", "musica", "efeitos", "voz"].includes(m[1]) }
      : null;
  }
  /** A língua mudou: veste-se outra vez. */
  _linguaMudou() {
    if (this.el) this._vestir();
  }
  _noDe(caminho) {
    const g = (this._perto ??= {});
    if (!g[caminho]?.arvore)
      g[caminho] = this.obter(caminho) ?? this.arvore.cena?.obter(caminho) ?? null;
    return g[caminho];
  }
  _escrever(de, v) {
    if (!de) return;
    const i = de.lastIndexOf(".");
    if (i < 0) return void (this.arvore.valores[de] = v);
    const d = this._definicao(de);
    if (d) return d.ui._mudar(d.nome, d.volume ? v / 100 : v);
    const n = this._noDe(de.slice(0, i));
    const p = de.slice(i + 1);
    if (n)
      if (n.guiao && p in n.guiao) n.guiao[p] = v;
      else n.definir(p, v);
  }
}

// ---------- texto e imagem ----------
export const TONS = {
  texto: "var(--ui-texto)",
  fraco: "var(--ui-fraco)",
  destaque: "var(--ui-destaque)",
  perigo: "var(--ui-perigo)",
};

export const numero = (v, casas) =>
  typeof v === "number"
    ? v.toLocaleString(regiao(), { minimumFractionDigits: casas, maximumFractionDigits: casas })
    : String(v);
