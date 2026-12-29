// O que se vê e se carrega num ecrã: texto, imagem, botão, barra, lista e separadores.
import { nomeDaEntrada } from "../core/teclas.js";
import { NoDeInterface, VALOR, TONS, novo, numero, ICONES, LA, LUGAR, desenho, LUGARES, carregarUi, UI, interfaceDaArvore, linhasDe } from "./interface-base.js";
import { P } from "./no3d.js";
import { t } from "../core/lingua.js";
import { rgb, FUNDO } from "./interface-tema.js";
import { Fila, Painel } from "./interface-caixas.js";

export class Texto extends NoDeInterface {
  static descricao = "Texto com a letra e as cores do tema. {} é o lugar do valor do jogo.";
  static marca = "letreiro";
  static folha = true;
  static props = {
    texto: P.texto("Texto", {
      grupo: "Texto",
      linhas: 2,
      dica: "Com «Vem de», {} é o sítio do valor: «Vida: {}». {tecla:saltar} mostra a tecla que o jogador usa para saltar.",
    }),
    vemDe: P.texto("", { grupo: "Texto", rotulo: "Vem de", dica: VALOR }),
    casas: P.inteiro(0, { grupo: "Texto", min: 0, max: 6, rotulo: "Casas decimais" }),
    letra: P.numero(16, {
      grupo: "Texto",
      min: 6,
      max: 300,
      passo: 1,
      unidade: "px",
      rotulo: "Tamanho da letra",
    }),
    negrito: P.sim(false, { grupo: "Texto" }),
    tom: P.opcao("texto", [...Object.keys(TONS), "cor"], { grupo: "Texto" }),
    cor: P.cor("#ffffff", { grupo: "Texto", dica: "Só com o tom «cor»." }),
    lado: P.opcao("esquerda", ["esquerda", "meio", "direita"], {
      grupo: "Texto",
      rotulo: "Encostar a",
    }),
    sombra: P.sim(true, { grupo: "Texto" }),
  };
  _criar() {
    return novo("div", "uc-texto", (this._letras = novo("span")));
  }
  _vestir() {
    super._vestir();
    const s = this.el.style;
    s.fontSize = this.letra + "px";
    s.fontWeight = this.negrito ? 800 : 600;
    s.color = TONS[this.tom] ?? this.cor;
    s.textAlign = { esquerda: "left", meio: "center", direita: "right" }[this.lado];
    s.textShadow = this.sombra ? "0 1px 3px #000a" : "none";
    this._valor = undefined;
    this._escreve();
  }
  _escreve() {
    const v = this.editor ? undefined : this._ler(this.vemDe);
    if (v === this._valor && v !== undefined && !this._comTecla) return;
    this._valor = v;
    let m = t(this.texto);
    this._comTecla = !this.editor && m.includes("{tecla:");
    if (this._comTecla) m = m.replace(/\{tecla:(\w+)\}/g, (_, a) => this.jogo.input.nomeDe(a));
    const s = !this.vemDe
      ? m
      : m.includes("{}")
        ? m.replace("{}", v === undefined ? "–" : numero(v, this.casas))
        : v === undefined
          ? m
          : numero(v, this.casas);
    if (this._letras.textContent !== s) this._letras.textContent = s;
  }
  desenhar() {
    if ((this.vemDe || this._comTecla) && this.el && !this.editor) this._escreve();
  }
  escrever(texto) {
    texto = String(texto);
    if (texto !== this.texto) {
      this.texto = texto;
      if (this.el) this._vestir();
    }
    return this;
  }
}

export class Imagem extends NoDeInterface {
  static descricao = "Uma imagem do projeto ou um ícone do motor.";
  static marca = "imagem";
  static folha = true;
  static props = {
    ficheiro: P.recurso("png,jpg,jpeg,webp,svg,gif", { grupo: "Imagem" }),
    icone: P.opcao("", ICONES, { grupo: "Imagem", rotulo: "Ou um ícone" }),
    cor: P.cor("#ffffff", { grupo: "Imagem", rotulo: "Cor do ícone" }),
    ajuste: P.opcao("caber", ["caber", "cobrir", "esticar"], { grupo: "Imagem" }),
    cantos: P.numero(0, { grupo: "Imagem", min: 0, max: 500, passo: 1, unidade: "px" }),
    descricaoImagem: P.texto("", {
      grupo: "Imagem",
      rotulo: "Descrição",
      dica: "Para quem usa leitor de ecrã. Vazio: é só enfeite.",
    }),
    medida: P.vetor([64, 64], {
      eixos: LA,
      ...LUGAR,
      passo: 1,
      min: 0,
      unidade: "px",
      rotulo: "Tamanho",
    }),
  };
  static refaz = ["ficheiro", "icone"];
  get _ehSvgSimbolo() {
    return /\.svg#.+/i.test(this.ficheiro ?? "");
  }
  _criar() {
    if (this._ehSvgSimbolo) {
      const [arq, id] = this.ficheiro.split("#");
      const url = this.arvore.cenas.enderecoDe(arq) + "#" + id;
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("class", "uc-svg");
      const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
      use.setAttribute("href", url);
      svg.append(use);
      return novo("div", "uc-icone", svg);
    }
    return this.ficheiro
      ? novo(
          "div",
          "uc-imagem",
          (this._img = Object.assign(novo("img"), {
            src: this.arvore.cenas.enderecoDe(this.ficheiro),
            draggable: false,
          })),
        )
      : novo("div", "uc-icone", desenho(this.icone || "estrela"));
  }
  _vestir() {
    super._vestir();
    const s = this.el.style;
    s.borderRadius = this.cantos ? this.cantos + "px" : "";
    if (this.ficheiro && !this._ehSvgSimbolo) {
      this._img.alt = this.descricaoImagem;
      this._img.style.borderRadius = "inherit";
      this._img.style.objectFit = { caber: "contain", cobrir: "cover", esticar: "fill" }[
        this.ajuste
      ];
    } else {
      s.color = this.cor;
      s.fontSize = Math.min(this.medida[0] || 24, this.medida[1] || 24) + "px";
      if (this.descricaoImagem) {
        this.el.setAttribute("role", "img");
        this.el.setAttribute("aria-label", this.descricaoImagem);
      }
    }
  }
}

// ---------- botão ----------
export class Botao extends NoDeInterface {
  static descricao = "Botão no ecrã. Emite o sinal «carregado».";
  static marca = "botao";
  static props = {
    texto: P.texto("Jogar", { grupo: "Texto" }),
    aspeto: P.opcao("cor", ["cor", "normal", "principal", "perigo", "pequeno", "redondo"], {
      grupo: "Texto",
      dica: "«cor»: as cores daqui. Os outros usam o tema.",
    }),
    icone: P.opcao("", ICONES, { grupo: "Texto", rotulo: "Ícone" }),
    tamanho: P.numero(24, {
      grupo: "Texto",
      min: 6,
      max: 300,
      passo: 1,
      unidade: "px",
      rotulo: "Tamanho da letra",
      dica: "Só no aspeto «cor».",
    }),
    cor: P.cor("#ffffff", { grupo: "Texto" }),
    corFundo: P.cor("#2f6fed", { grupo: "Texto", rotulo: "Cor do botão" }),
    fundo: P.sim(false, { grupo: "Texto", rotulo: "Caixa atrás" }),
    desligado: P.sim(false, { grupo: "Botão" }),
    tecla: P.texto("", { grupo: "Botão", dica: "Uma tecla que faz o mesmo: KeyQ, Digit1, Space." }),
    mostrarTecla: P.sim(false, {
      grupo: "Botão",
      rotulo: "Mostrar tecla",
      dica: "Mostra o nome da tecla dentro do botão.",
    }),
    dicaDoBotao: P.texto("", {
      grupo: "Botão",
      rotulo: "Dica",
      dica: "Aparece ao pousar o rato. É preciso num botão só com ícone.",
    }),
    abre: P.opcao("", ["", "definicoes", "teclas", "pausa"], {
      grupo: "Botão",
      rotulo: "Abre o menu",
      dica: "Os menus do motor: volumes, legendas, língua, gráficos e teclas.",
    }),
    canto: P.opcao("centro", LUGARES, { ...LUGAR, rotulo: "Preso a" }),
  };
  static sinais = ["carregado"];
  static refaz = ["aspeto", "icone"];
  static preparar(p) {
    return (p?.aspeto ?? "cor") === "cor" && !p?.icone ? null : carregarUi();
  }
  _mudarLeve(nome) {
    return super._mudarLeve(nome);
  }
  _precisa() {
    return this.aspeto !== "cor" || !!this.icone;
  }
  get _larguraLivre() {
    return this.aspeto === "cor" ? "" : "max-content";
  }
  _criar() {
    const b = Object.assign(
      novo(
        "button",
        this.aspeto === "cor"
          ? "uc-botao"
          : `ui-botao ${this.aspeto === "normal" ? "" : this.aspeto}`.trim(),
        this.icone && desenho(this.icone),
        (this._letras = novo("span")),
        (this._kbd = novo("kbd", "ui-tecla")),
      ),
      { type: "button" },
    );
    b.addEventListener("click", () => this.carregar());
    return b;
  }
  construir() {
    super.construir();
    if (!this.editor) {
      addEventListener(
        "keydown",
        (this._tecla ??= (e) => {
          if (
            !this.tecla ||
            e.code !== this.tecla ||
            e.repeat ||
            e.target.closest?.("input, textarea") ||
            (!this.el?.offsetParent && this.el?.offsetWidth === 0)
          )
            return;
          const ui = this.arvore?._interface;
          if (ui?.aberta && !ui._pilha.at(-1).raiz.contains(this.el)) return;
          e.preventDefault();
          this.carregar();
        }),
        true,
      );
      const input = this.jogo?.input;
      if (input?.teclasMudaram)
        this._soltarTeclas = input.teclasMudaram.ligar(() => this._pintarTecla());
    }
  }
  desconstruir() {
    if (this._tecla) removeEventListener("keydown", this._tecla, true);
    this._soltarTeclas?.();
    this._soltarTeclas = null;
    super.desconstruir();
  }
  _pintarTecla() {
    if (!this._kbd) return;
    const mostra = this.mostrarTecla && !!this.tecla;
    this._kbd.hidden = !mostra;
    if (!mostra) return;
    const input = this.jogo?.input;
    this._kbd.textContent = input?.acoes?.includes(this.tecla)
      ? input.nomeDe(this.tecla)
      : nomeDaEntrada(this.tecla);
  }
  carregar() {
    if (this.editor || this.desligado) return;
    if (this._precisa() && UI) this._ui.som("carregar");
    this.emitir("carregado");
    if (this.abre)
      interfaceDaArvore(this.arvore).then((ui) => {
        if (this.abre === "pausa" && !ui._pausa) ui.ligarPausa();
        ({
          definicoes: () => ui.definicoes(),
          teclas: () => ui.teclas(),
          pausa: () => ui.pausar(),
        })[this.abre]();
      });
  }
  _vestir() {
    super._vestir();
    const e = this.el;
    const s = e.style;
    const so = !this.texto && !!this.icone;
    const [l, a] = this.medida; // só o ícone: enche o botão
    e.classList.toggle("uc-so", so);
    s.fontSize = so && (l || a) ? Math.round(Math.min(l || a, a || l) * 0.46) + "px" : "";
    this._letras.textContent = t(this.texto);
    this._letras.hidden = !this.texto;
    this._pintarTecla();
    e.disabled = this.desligado;
    e.title = t(this.dicaDoBotao);
    if (!this.texto && this.dicaDoBotao) e.setAttribute("aria-label", t(this.dicaDoBotao));
    else e.removeAttribute("aria-label");
    // este aspeto não depende do CSS de motor/ui: um jogo só com botões destes não o carrega
    if (this.aspeto === "cor") {
      s.border = "0";
      s.cursor = "pointer";
      s.pointerEvents = "auto";
      s.padding = ".5em 1.2em";
      s.borderRadius = ".45em";
      s.minHeight ||= "44px";
      s.font = `700 ${this.tamanho}px/1.25 system-ui,sans-serif`;
      s.color = this.cor;
      s.background = this.corFundo;
    }
  }
  escrever(texto) {
    texto = String(texto);
    if (texto !== this.texto) {
      this.texto = texto;
      if (this._letras) {
        this._letras.textContent = t(texto);
        this._letras.hidden = !texto;
      }
    }
    return this;
  }
  mostrar(v = true) {
    super.mostrar(v);
    return this;
  }
}

// ---------- barra ----------
export class Barra extends NoDeInterface {
  static descricao = "Vida, mana, energia, progresso ou o tempo de recarga de uma magia.";
  static marca = "barra";
  static folha = true;
  static props = {
    valor: P.numero(70, { grupo: "Valor" }),
    maximoDaBarra: P.numero(100, { grupo: "Valor", rotulo: "Máximo" }),
    vemDe: P.texto("", { grupo: "Valor", rotulo: "Vem de", dica: VALOR }),
    maximoVemDe: P.texto("", { grupo: "Valor", rotulo: "Máximo vem de", dica: VALOR }),
    forma: P.opcao("barra", ["barra", "circulo", "recarga"], {
      grupo: "Desenho",
      dica: "«recarga» tapa o que está por baixo e destapa em roda.",
    }),
    sentido: P.opcao("direita", ["direita", "esquerda", "cima", "baixo"], { grupo: "Desenho" }),
    cor: P.cor("#e0455a", { grupo: "Desenho" }),
    corFundo: P.cor("#000000", { grupo: "Desenho", rotulo: "Cor do fundo" }),
    fundoOpacidade: P.numero(0.45, {
      grupo: "Desenho",
      min: 0,
      max: 1,
      passo: 0.05,
      rotulo: "Opacidade do fundo",
    }),
    cantos: P.numero(8, { grupo: "Desenho", min: 0, max: 200, passo: 1, unidade: "px" }),
    espessura: P.numero(26, {
      grupo: "Desenho",
      min: 4,
      max: 100,
      passo: 1,
      unidade: "%",
      rotulo: "Espessura (círculo)",
      dica: "Largura do anel no modo «circulo».",
    }),
    contorno: P.numero(0, {
      grupo: "Desenho",
      min: 0,
      max: 24,
      passo: 1,
      unidade: "px",
      rotulo: "Contorno",
    }),
    corContorno: P.cor("#000000", { grupo: "Desenho", rotulo: "Cor do contorno" }),
    texto: P.texto("", {
      grupo: "Texto",
      dica: "{valor}, {maximo} e {percento} são trocados pelos números.",
    }),
    letra: P.numero(13, {
      grupo: "Texto",
      min: 6,
      max: 100,
      passo: 1,
      unidade: "px",
      rotulo: "Tamanho da letra",
    }),
    medida: P.vetor([200, 18], {
      eixos: LA,
      ...LUGAR,
      passo: 1,
      min: 0,
      unidade: "px",
      rotulo: "Tamanho",
    }),
  };
  static sinais = ["vazia", "cheia"];
  _criar() {
    return novo("div", "uc-barra", (this._cheio = novo("i")), (this._letras = novo("span")));
  }
  _vestir() {
    super._vestir();
    const s = this.el.style;
    const roda = this.forma !== "barra";
    this.el.dataset.forma = this.forma;
    this.el.setAttribute("role", "progressbar");
    this.el.setAttribute("aria-label", this.nome);
    s.setProperty("--b-cor", this.cor);
    const furo = Math.max(0, Math.min(96, 100 - this.espessura));
    s.setProperty("--b-furo", furo + "%");
    s.setProperty("--b-furo-b", Math.min(100, furo + 2) + "%");
    s.border = this.contorno > 0 ? `${this.contorno}px solid ${this.corContorno}` : "";
    s.borderRadius = this.forma === "circulo" ? "50%" : this.cantos + "px";
    s.background =
      this.forma === "recarga" ? "none" : `rgba(${rgb(this.corFundo)}, ${this.fundoOpacidade})`;
    this._cheio.style.transformOrigin = roda
      ? ""
      : { direita: "left", esquerda: "right", cima: "bottom", baixo: "top" }[this.sentido];
    if (this.forma === "recarga")
      s.setProperty("--b-cor", `rgba(${rgb(this.corFundo)}, ${this.fundoOpacidade})`);
    this._letras.style.fontSize = this.letra + "px";
    this._feito = null;
    this._pinta();
  }
  _pinta() {
    const v = +(this.editor ? this.valor : (this._ler(this.vemDe) ?? this.valor)) || 0;
    const m =
      +(this.editor ? this.maximoDaBarra : (this._ler(this.maximoVemDe) ?? this.maximoDaBarra)) ||
      1;
    const chave = v + "|" + m;
    if (chave === this._feito) return;
    const k = Math.min(1, Math.max(0, v / m));
    const antes = this._k;
    this._feito = chave;
    this._k = k;
    if (this.forma === "barra")
      this._cheio.style.transform =
        this.sentido === "cima" || this.sentido === "baixo" ? `scaleY(${k})` : `scaleX(${k})`;
    else {
      this._cheio.style.transform = "";
      this._cheio.style.setProperty("--k", k * 360 + "deg");
    }
    this._letras.textContent = t(this.texto)
      .replaceAll("{valor}", numero(v, 0))
      .replaceAll("{maximo}", numero(m, 0))
      .replaceAll("{percento}", Math.round(k * 100) + "%");
    this.el.setAttribute("aria-valuenow", Math.round(k * 100));
    if (!this.editor && antes !== undefined && antes !== k) {
      if (k === 0) this.emitir("vazia");
      else if (k === 1) this.emitir("cheia");
    }
  }
  desenhar() {
    if (this.el && !this.editor && (this.vemDe || this.maximoVemDe)) this._pinta();
  }
}

// ---------- listas e separadores ----------
export class Lista extends Fila {
  static descricao =
    "Uma coluna que rola quando não cabe. Pode ter linhas para escolher, ou os nós que lhe puseres dentro.";
  static marca = "lista";
  static props = {
    itens: P.texto("", {
      grupo: "Lista",
      linhas: 4,
      dica: "Uma linha por item. Num guião: no.porItens([{ texto, icone, valor }]).",
    }),
    escolhido: P.inteiro(-1, { grupo: "Lista", min: -1, max: 9999, dica: "-1: nenhum" }),
    filhosAoLado: P.opcao("encher", ["encher", "inicio", "meio", "fim"], {
      grupo: "Arrumar",
      rotulo: "Alinhar os filhos",
    }),
    espaco: P.numero(4, {
      grupo: "Arrumar",
      min: 0,
      max: 200,
      passo: 1,
      unidade: "px",
      rotulo: "Espaço entre filhos",
    }),
    medida: P.vetor([220, 160], {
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
    return novo("div", "ui-lay ui-lay-v uc-lista");
  }
  _vestir(nome) {
    super._vestir();
    this.el.style.overflow = "auto";
    if (!nome || nome === "itens") this.porItens(linhasDe(this.itens));
    else if (nome === "escolhido") this._marcar();
  }
  /** itens: ["texto", ...] ou [{ texto, icone, valor, desligado }]. O sinal «escolheu» leva (índice, item). */
  porItens(itens) {
    this._itens = itens.map((i) => (typeof i === "object" ? i : { texto: String(i) }));
    for (const b of this._botoes ?? []) b.remove();
    this._botoes = this._itens.map((i, n) => {
      const b = Object.assign(
        novo(
          "button",
          "uc-item",
          i.icone && desenho(i.icone),
          novo("span", "", t(String(i.texto ?? ""))),
        ),
        { type: "button", disabled: !!i.desligado },
      );
      b.addEventListener("click", () => {
        if (this.editor) return;
        this.escolhido = n;
        this._marcar();
        this._ui.som("carregar");
        this.emitir("escolheu", n, i);
      });
      return b;
    });
    this.el?.prepend(...this._botoes);
    this._marcar();
    return this;
  }
  _marcar() {
    this._botoes?.forEach((b, n) => b.setAttribute("aria-pressed", String(n === this.escolhido)));
  }
}

export class Separadores extends Painel {
  static descricao = "Cada filho é uma página, e o nome dele é o do separador.";
  static marca = "separadores";
  static props = {
    atual: P.inteiro(0, { grupo: "Separadores", min: 0, max: 50 }),
    titulos: P.texto("", {
      grupo: "Separadores",
      linhas: 3,
      rotulo: "Títulos",
      dica: "Um por linha. Vazio: os nomes dos filhos.",
    }),
    margem: P.numero(10, { ...FUNDO, min: 0, max: 200, passo: 1, unidade: "px" }),
    medida: P.vetor([360, 260], {
      eixos: LA,
      ...LUGAR,
      passo: 1,
      min: 0,
      unidade: "px",
      rotulo: "Tamanho",
    }),
  };
  static sinais = ["mudou"];
  _criar() {
    this._paginas = new Map();
    return novo(
      "div",
      "uc-separadores",
      (this._cima = novo("div", "ui-escolha uc-abas")),
      (this._corpo = novo("div", "uc-paginas")),
    );
  }
  dentroDe(filho) {
    let f = filho;
    while (f.pai && f.pai !== this) f = f.pai;
    if (!this._paginas.has(f)) this._paginas.set(f, novo("div", "uc-pagina"));
    return this._paginas.get(f);
  }
  _filhosMudaram() {
    if (!this._corpo || this._marcado) return;
    this._marcado = true;
    queueMicrotask(() => {
      this._marcado = false;
      if (this.el) this._arrumar();
    });
  }
  _arrumar() {
    const l = this.filhos.filter((f) => this._paginas.has(f));
    const nomes = linhasDe(this.titulos).map((x) => t(x));
    for (const [f, p] of this._paginas)
      if (!l.includes(f)) {
        p.remove();
        this._paginas.delete(f);
      }
    const a = Math.min(this.atual, Math.max(0, l.length - 1));
    this._cima.setAttribute("role", "tablist");
    this._cima.replaceChildren(
      ...l.map((f, i) => {
        const b = Object.assign(novo("button", "", nomes[i] ?? t(f.nome)), { type: "button" });
        b.setAttribute("role", "tab");
        b.setAttribute("aria-pressed", String(i === a));
        b.setAttribute("aria-selected", String(i === a));
        b.addEventListener("click", () => {
          if (!this.editor) {
            this._ui.som("carregar");
            this.ver(i);
            this._cima.children[i]?.focus({ preventScroll: true });
          }
        });
        return b;
      }),
    );
    l.forEach((f, i) => {
      const p = this._paginas.get(f);
      p.hidden = i !== a;
      if (p.parentNode !== this._corpo || this._corpo.children[i] !== p)
        this._corpo.insertBefore(p, this._corpo.children[i] ?? null);
    });
  }
  ver(i) {
    if (i === this.atual) return;
    this.atual = i;
    this._arrumar();
    this.emitir("mudou", i);
  }
  _vestir() {
    super._vestir();
    this._arrumar();
  }
}
