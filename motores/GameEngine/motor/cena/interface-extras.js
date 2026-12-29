// Nós de interface adicionais: Seguidor3D, Repetidor, Cor, Carta e Tabela.
import {
  NoDeInterface,
  VALOR,
  ICONES,
  LA,
  LUGAR,
  LUGARES,
  UI,
  novo,
  desenho,
  linhasDe,
} from "./interface-base.js";
import { P } from "./no3d.js";
import { t } from "../core/lingua.js";
import { FUNDO, rgb } from "./interface-tema.js";
import { Fila } from "./interface-caixas.js";

/** Põe os filhos por cima de um nó ou ponto do mundo 3D (nomes, barras de vida, dano). */
export class Seguidor3D extends NoDeInterface {
  static descricao =
    "Acompanha um nó ou ponto 3D no ecrã. Bom para nomes, barras de vida, balões e números de dano.";
  static marca = "seguidor3d";
  static props = {
    alvo: P.texto("", {
      grupo: "Seguir 3D",
      rotulo: "Nó 3D",
      dica: "Caminho do nó 3D a seguir (ex: Inimigo). Vazio: usa o ponto.",
    }),
    ponto: P.vetor([0, 2, 0], {
      grupo: "Seguir 3D",
      passo: 0.1,
      unidade: "m",
      rotulo: "Ponto / Desvio 3D",
      dica: "Sem «Nó 3D», é a posição no mundo. Com «Nó 3D», é somado à posição dele.",
    }),
    vista: P.inteiro(0, {
      grupo: "Seguir 3D",
      min: 0,
      max: 3,
      dica: "No ecrã dividido, de qual jogador (0 é o primeiro).",
    }),
    esconderAtras: P.sim(true, {
      grupo: "Seguir 3D",
      rotulo: "Esconder atrás da câmara",
    }),
  };
  _criar() {
    this._proj = { x: 0, y: 0, visivel: false };
    this._pos3 = [0, 0, 0];
    return novo("div", "uc-seguidor3d");
  }
  desenhar() {
    if (!this.el || this.editor) return;
    const r = this.jogo?.render;
    if (!r?.projetar) return;
    const [ox, oy, oz] = this.ponto;
    let x = ox;
    let y = oy;
    let z = oz;
    if (this.alvo) {
      const no = this._noDe(this.alvo);
      if (!no) {
        this.el.style.display = "none";
        return;
      }
      const m = no._m;
      x = (m ? m[12] : (no.x ?? 0)) + ox;
      y = (m ? m[13] : (no.y ?? 0)) + oy;
      z = (m ? m[14] : (no.z ?? 0)) + oz;
    }
    this._pos3[0] = x;
    this._pos3[1] = y;
    this._pos3[2] = z;
    const p = r.projetar(this._pos3, this._proj, this.vista);
    if (!this.visivel || (this.esconderAtras && !p.visivel)) {
      this.el.style.display = "none";
      return;
    }
    this.el.style.display = "";
    const [dx, dy] = this.desvio;
    const s = this.el.style;
    if (UI) {
      s.setProperty("--uc-pos", "absolute");
      s.setProperty("--uc-l", p.x + dx + "px");
      s.setProperty("--uc-t", p.y + dy + "px");
      s.setProperty("--uc-tx", "-50% -50%");
    } else {
      s.position = "absolute";
      s.left = p.x + dx + "px";
      s.top = p.y + dy + "px";
      s.translate = "-50% -50%";
    }
  }
}

/** Repete uma cena-modelo para cada elemento de uma lista de dados. */
export class Repetidor extends Fila {
  static descricao = "Cria uma cópia de uma cena-modelo para cada item de uma lista de dados.";
  static marca = "repetidor";
  static props = {
    modelo: P.recurso("cena.json", {
      grupo: "Repetidor",
      rotulo: "Cena-modelo",
      dica: "A cena instanciada uma vez por item.",
    }),
    dados: P.texto("[]", {
      grupo: "Repetidor",
      linhas: 3,
      rotulo: "Dados (JSON)",
      dica: "Lista JSON ou usa no.porDados([...]) num guião.",
    }),
    vemDe: P.texto("", { grupo: "Repetidor", rotulo: "Lista vem de", dica: VALOR }),
    direcao: P.opcao("coluna", ["coluna", "linha", "grelha"], {
      grupo: "Arrumar",
      rotulo: "Direção",
    }),
    colunas: P.inteiro(3, { grupo: "Arrumar", min: 1, max: 40 }),
  };
  static sinais = ["criou"];
  static recursos = (p) => (p.modelo ? [p.modelo] : []);
  get deitada() {
    return this.direcao === "linha";
  }
  _criar() {
    this._copias = [];
    return novo("div", "ui-lay uc-repetidor");
  }
  _vestir(nome) {
    super._vestir();
    const c = this.el.classList;
    c.toggle("ui-lay-v", this.direcao === "coluna");
    c.toggle("ui-lay-h", this.direcao === "linha");
    c.toggle("ui-lay-grelha", this.direcao === "grelha");
    this.el.style.gridTemplateColumns =
      this.direcao === "grelha" ? `repeat(${this.colunas}, minmax(0, 1fr))` : "";
    if (!nome || nome === "modelo" || nome === "dados") this._recarregar();
  }
  _lerLista() {
    if (this._listaManual) return this._listaManual;
    if (!this.editor && this.vemDe) {
      const v = this._ler(this.vemDe);
      if (Array.isArray(v)) return v;
    }
    try {
      const p = JSON.parse(this.dados || "[]");
      return Array.isArray(p) ? p : [];
    } catch {
      return [];
    }
  }
  async _recarregar() {
    if (this.editor || !this.arvore || !this.modelo) return;
    if (!this.arvore.cenas.cenas.has(this.modelo)) {
      await this.arvore.cenas.cena(this.modelo).catch(() => {});
      if (!this.arvore) return;
    }
    this.porDados(this._lerLista());
  }
  /** Substitui os itens e refaz as cópias da cena-modelo. */
  porDados(lista) {
    this._listaManual = Array.isArray(lista) ? lista : [];
    for (const n of this._copias ?? []) n._destruir?.();
    this._copias = [];
    if (!this.arvore || !this.modelo || !this.arvore.cenas.cenas.has(this.modelo)) return this;
    this._listaManual.forEach((item, indice) => {
      const copia = this.arvore.cenas.criar({ cena: this.modelo, nome: `Item_${indice}` });
      copia._dados = { item, indice };
      if (copia.guiao) {
        copia.guiao.item = item;
        copia.guiao.indice = indice;
      }
      this.juntar(copia);
      this._copias.push(copia);
      this.emitir("criou", copia, item, indice);
    });
    return this;
  }
  desconstruir() {
    for (const n of this._copias ?? []) n._destruir?.();
    this._copias = [];
    super.desconstruir();
  }
}

/** Seletor de cor. Emite «mudou» com a cor #rrggbb. */
export class Cor extends NoDeInterface {
  static descricao = "Escolher uma cor (#rrggbb). Emite «mudou» com o valor.";
  static marca = "cor";
  static folha = true;
  static props = {
    rotulo: P.texto("Cor", { grupo: "Campo", rotulo: "Rótulo" }),
    valor: P.cor("#7ff3ff", { grupo: "Campo" }),
    vemDe: P.texto("", { grupo: "Campo", rotulo: "Vem de", dica: VALOR }),
  };
  static sinais = ["mudou"];
  get _larguraLivre() {
    return "220px";
  }
  _criar() {
    const i = Object.assign(novo("input", "uc-cor"), { type: "color", value: this.valor });
    i.addEventListener("input", () => {
      if (this.editor) return;
      this.valor = i.value;
      this._escrever(this.vemDe, i.value);
      this.emitir("mudou", i.value);
    });
    this._input = i;
    this._rot = novo("span", "", t(this.rotulo));
    return novo("label", "ui-campo uc-campo-cor", this._rot, i);
  }
  _vestir() {
    super._vestir();
    if (this._rot) this._rot.textContent = t(this.rotulo);
    if (this._input && this._input.value !== this.valor) this._input.value = this.valor;
  }
  desenhar() {
    if (this.editor || !this.vemDe || !this._input) return;
    const v = this._ler(this.vemDe);
    if (typeof v === "string" && v !== this.valor) {
      this.valor = v;
      this._input.value = v;
    }
  }
}

/** Botão em forma de carta (ícone/imagem, título e subtítulo). Emite «carregado». */
export class Carta extends NoDeInterface {
  static descricao = "Um botão em forma de carta, com imagem ou ícone, título e subtítulo.";
  static marca = "carta";
  static folha = true;
  static props = {
    titulo: P.texto("Carta", { grupo: "Carta", rotulo: "Título" }),
    subtitulo: P.texto("", { grupo: "Carta", rotulo: "Subtítulo" }),
    ficheiro: P.recurso("png,jpg,jpeg,webp,svg,gif", { grupo: "Carta", rotulo: "Imagem" }),
    icone: P.opcao("estrela", ICONES, { grupo: "Carta", rotulo: "Ou um ícone" }),
    corFundo: P.cor("#181d33", { ...FUNDO, rotulo: "Fundo" }),
    destaque: P.sim(false, { grupo: "Carta", rotulo: "Destacada" }),
    desligado: P.sim(false, { grupo: "Carta", rotulo: "Desligada" }),
    medida: P.vetor([150, 190], {
      eixos: LA,
      ...LUGAR,
      passo: 1,
      min: 0,
      unidade: "px",
      rotulo: "Tamanho",
    }),
    canto: P.opcao("cima-esquerda", LUGARES, { ...LUGAR, rotulo: "Preso a" }),
  };
  static sinais = ["carregado"];
  static refaz = ["ficheiro", "icone"];
  _criar() {
    const topo = this.ficheiro
      ? Object.assign(novo("img", "uc-carta-img"), {
          src: this.arvore.cenas.enderecoDe(this.ficheiro),
          draggable: false,
        })
      : novo("div", "uc-carta-icone", desenho(this.icone || "estrela"));
    this._t = novo("b", "uc-carta-titulo");
    this._s = novo("small", "uc-carta-sub");
    const b = Object.assign(novo("button", "uc-carta", topo, this._t, this._s), { type: "button" });
    b.addEventListener("click", () => {
      if (this.editor || this.desligado) return;
      if (UI) this._ui.som("carregar");
      this.emitir("carregado", this);
    });
    return b;
  }
  _vestir() {
    super._vestir();
    this._t.textContent = t(this.titulo);
    this._s.textContent = t(this.subtitulo);
    this._s.hidden = !this.subtitulo;
    this.el.disabled = this.desligado;
    this.el.classList.toggle("destaque", this.destaque);
    this.el.style.background = `rgba(${rgb(this.corFundo)}, 0.94)`;
  }
}

/** Tabela simples de dados. Emite «escolheu» com (índice, linha). */
export class Tabela extends NoDeInterface {
  static descricao = "Uma tabela de dados com cabeçalho e linhas clicáveis.";
  static marca = "tabela";
  static folha = true;
  static props = {
    colunas: P.texto("Nome\nValor", {
      grupo: "Tabela",
      linhas: 2,
      dica: "Um título por linha.",
    }),
    linhas: P.texto("[]", {
      grupo: "Tabela",
      linhas: 3,
      dica: 'JSON: [["Espada", 10], ["Escudo", 8]]. Ou usa no.porDados(colunas, linhas).',
    }),
    escolhido: P.inteiro(-1, { grupo: "Tabela", min: -1, max: 9999 }),
    medida: P.vetor([360, 200], {
      eixos: LA,
      ...LUGAR,
      passo: 1,
      min: 0,
      unidade: "px",
      rotulo: "Tamanho",
    }),
  };
  static sinais = ["escolheu"];
  _criar() {
    this._tabela = novo("table", "uc-tabela-el");
    this._cab = novo("thead");
    this._corpo = novo("tbody");
    this._tabela.append(this._cab, this._corpo);
    return novo("div", "uc-tabela ui-lay-painel uc-tapa", this._tabela);
  }
  _vestir(nome) {
    super._vestir();
    if (!nome || nome === "colunas" || nome === "linhas") {
      let rows = [];
      try {
        const p = JSON.parse(this.linhas || "[]");
        if (Array.isArray(p)) rows = p;
      } catch {
        rows = [];
      }
      this.porDados(linhasDe(this.colunas), rows);
    } else if (nome === "escolhido") {
      this._marcar();
    }
  }
  /** Atualiza as colunas e as linhas da tabela. */
  porDados(colunas, linhas) {
    this._cab.replaceChildren(
      novo("tr", "", ...colunas.map((c) => novo("th", "", t(String(c))))),
    );
    this._linhas = linhas.map((l, i) => {
      const celulas = Array.isArray(l) ? l : colunas.map((c) => l?.[c] ?? "");
      const tr = novo("tr", "", ...celulas.map((v) => novo("td", "", String(v ?? ""))));
      tr.addEventListener("click", () => {
        if (this.editor) return;
        this.escolhido = i;
        this._marcar();
        if (UI) this._ui.som("carregar");
        this.emitir("escolheu", i, l);
      });
      return tr;
    });
    this._corpo.replaceChildren(...this._linhas);
    this._marcar();
    return this;
  }
  _marcar() {
    this._linhas?.forEach((tr, i) => tr.classList.toggle("escolhida", i === this.escolhido));
  }
}

/** Constrói nós DOM seguros a partir de texto com etiquetas ([b], [i], [u], [s], [cor=#fff], [tamanho=20], [br]). */
function preencherTextoRico(raiz, fonte) {
  const frag = document.createDocumentFragment();
  const pilha = [frag];
  const regex = /\[(\/?)(b|i|u|s|cor|tamanho|br)(?:=([^\]]+))?\]/gi;
  let pos = 0;
  let m;
  while ((m = regex.exec(fonte))) {
    if (m.index > pos) pilha.at(-1).append(fonte.slice(pos, m.index));
    const fecha = m[1] === "/";
    const tag = m[2].toLowerCase();
    const arg = (m[3] ?? "").trim();
    if (tag === "br" && !fecha) {
      pilha.at(-1).append(document.createElement("br"));
    } else if (fecha) {
      if (pilha.length > 1) pilha.pop();
    } else {
      let el = null;
      if (tag === "b") el = document.createElement("strong");
      else if (tag === "i") el = document.createElement("em");
      else if (tag === "u") el = document.createElement("u");
      else if (tag === "s") el = document.createElement("s");
      else if (tag === "cor" && /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(arg)) {
        el = document.createElement("span");
        el.style.color = arg;
      } else if (tag === "tamanho" && /^\d{1,3}$/.test(arg)) {
        el = document.createElement("span");
        el.style.fontSize = Math.max(6, Math.min(200, Number(arg))) + "px";
      }
      if (el) {
        pilha.at(-1).append(el);
        pilha.push(el);
      } else {
        pilha.at(-1).append(m[0]);
      }
    }
    pos = regex.lastIndex;
  }
  if (pos < fonte.length) pilha.at(-1).append(fonte.slice(pos));
  raiz.replaceChildren(frag);
}

/** Texto com cores, negrito, itálico, sublinhado, riscado e tamanhos no mesmo campo (RichTextLabel). */
export class TextoRico extends NoDeInterface {
  static descricao =
    "Texto formatado (como o RichTextLabel do Godot): [b]negrito[/b], [i]itálico[/i], [u]sublinhado[/u], [s]riscado[/s], [cor=#7ff3ff]cor[/cor], [tamanho=24]tamanho[/tamanho], [br].";
  static marca = "letreiro";
  static folha = true;
  static props = {
    texto: P.texto("Olá [b]mundo[/b] [cor=#7ff3ff]Oficina[/cor]", {
      grupo: "Texto",
      linhas: 3,
      dica: "Etiquetas: [b], [i], [u], [s], [cor=#rrggbb], [tamanho=px], [br].",
    }),
    letra: P.numero(16, { grupo: "Texto", min: 6, max: 300, passo: 1, unidade: "px", rotulo: "Tamanho base" }),
    cor: P.cor("#ffffff", { grupo: "Texto" }),
    lado: P.opcao("esquerda", ["esquerda", "meio", "direita"], { grupo: "Texto", rotulo: "Encostar a" }),
    sombra: P.sim(true, { grupo: "Texto" }),
  };
  _criar() {
    return novo("div", "uc-texto uc-texto-rico");
  }
  _vestir() {
    super._vestir();
    const s = this.el.style;
    s.fontSize = this.letra + "px";
    s.color = this.cor;
    s.textAlign = { esquerda: "left", meio: "center", direita: "right" }[this.lado];
    s.textShadow = this.sombra ? "0 1px 3px #000a" : "none";
    preencherTextoRico(this.el, t(String(this.texto ?? "")));
  }
  escrever(texto) {
    this.texto = String(texto ?? "");
    if (this.el) preencherTextoRico(this.el, t(this.texto));
    return this;
  }
}
