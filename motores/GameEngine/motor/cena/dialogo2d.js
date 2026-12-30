// Dialogo2D: sistema de diálogos para RPG 2D e Visual Novels.
// Suporta máquina de escrever, retratos/personagens no palco (esquerda, centro, direita),
// fundos de cena com transição, escolhas ramificadas, etiquetas e sinais.
import { P } from "./no3d.js";
import { No2D } from "./no2d.js";

const ROTEIRO_EXEMPLO = `[
  {
    "etiqueta": "inicio",
    "quem": "Guia",
    "texto": "Bem-vindo! Este nó serve tanto para diálogos de RPG como para Visual Novels inteiras.",
    "escolhas": [
      { "texto": "Quero explorar", "irPara": "explorar" },
      { "texto": "Até já!", "irPara": "fim" }
    ]
  },
  { "etiqueta": "explorar", "quem": "Guia", "texto": "Boa aventura! Podes trocar fundos, personagens e ramos de história." },
  { "etiqueta": "fim", "quem": "Guia", "texto": "Volta quando quiseres." }
]`;

/** Interpreta o roteiro: aceita Array JS, texto JSON ou linhas simples "Nome: Texto". */
function lerRoteiro(fonte) {
  if (Array.isArray(fonte)) return fonte.filter((x) => x && typeof x === "object");
  const txt = String(fonte ?? "").trim();
  if (!txt) return [];
  if (txt.startsWith("[")) {
    try {
      const arr = JSON.parse(txt);
      if (Array.isArray(arr)) return arr.filter((x) => x && typeof x === "object");
    } catch {
      /* cai para formato simples */
    }
  }
  const saida = [];
  for (const linha of txt.replaceAll("\r\n", "\n").split("\n")) {
    const limpa = linha.trim();
    if (!limpa || limpa.startsWith("//")) continue;
    const etiqueta = /^#([a-zA-Z0-9_-]+)$/.exec(limpa);
    if (etiqueta) {
      saida.push({ etiqueta: etiqueta[1], texto: "", saltar: true });
      continue;
    }
    const sep = limpa.indexOf(":");
    if (sep > 0 && sep < 40) {
      saida.push({ quem: limpa.slice(0, sep).trim(), texto: limpa.slice(sep + 1).trim() });
    } else {
      saida.push({ quem: "", texto: limpa });
    }
  }
  return saida;
}

/** Resolve o endereço de uma imagem do projeto (fundo, retrato ou personagem). */
function urlImagem(no, caminho) {
  if (!caminho) return null;
  if (/^(https?:|data:|blob:|\/)/.test(caminho)) return caminho;
  const base = no.arvore?.cenas?.base ?? (typeof document !== "undefined" ? document.baseURI : "");
  try {
    return new URL(caminho, base).href;
  } catch {
    return caminho;
  }
}

/**
 * Nó de diálogos e Visual Novel (Dialogo2D):
 * caixa de diálogo com efeito máquina de escrever, escolhas ramificadas, fundos de cena e
 * palco de personagens (esquerda, centro, direita).
 */
export class Dialogo2D extends No2D {
  static marca = "texto";
  static sinais = ["falou", "escolheu", "evento", "acabou"];
  static descricao =
    "Diálogos de RPG 2D e Visual Novel: máquina de escrever, palco de personagens (esquerda/centro/direita), troca de fundos, escolhas ramificadas e sinais.";
  static props = {
    tocarAoComecar: P.sim(false, {
      grupo: "Diálogo",
      rotulo: "Começar logo",
      dica: "Liga para Visual Novels que abrem imediatamente; desliga em RPGs para chamar iniciar() ou dizer().",
    }),
    roteiro: P.texto(ROTEIRO_EXEMPLO, {
      linhas: 8,
      grupo: "Diálogo",
      rotulo: "Roteiro (JSON ou linhas)",
      dica: 'JSON com falas, escolhas, fundos e personagens — ou linhas simples "Nome: Texto".',
    }),
    velocidade: P.numero(42, {
      min: 0,
      max: 200,
      passo: 2,
      grupo: "Diálogo",
      rotulo: "Letras por segundo",
      dica: "0 mostra o texto todo de imediato.",
    }),
    posicao: P.opcao("baixo", ["baixo", "cima", "centro"], { grupo: "Aspeto", rotulo: "Posição da caixa" }),
    corCaixa: P.cor("#0f172a", { grupo: "Aspeto", rotulo: "Cor da caixa" }),
    opacidadeCaixa: P.numero(0.92, { min: 0.2, max: 1, passo: 0.05, grupo: "Aspeto", rotulo: "Opacidade da caixa" }),
    corTexto: P.cor("#f8fafc", { grupo: "Aspeto", rotulo: "Cor do texto" }),
    corNome: P.cor("#38bdf8", { grupo: "Aspeto", rotulo: "Cor do nome" }),
    corDestaque: P.cor("#f59e0b", { grupo: "Aspeto", rotulo: "Cor das escolhas" }),
  };

  constructor(nome, props) {
    super(nome, props);
    this._falas = [];
    this._indice = -1;
    this._aberto = false;
    this._textoAlvo = "";
    this._letras = 0;
    this._completo = false;
    this._esperaEscolha = false;
    this._fundoAtual = null;
    this._personagensAtuais = { esquerda: null, centro: null, direita: null };
    this._camadaDom = null;
    this._aoTecla = null;
  }

  get aberto() {
    return this._aberto;
  }

  get falaAtual() {
    return this._indice >= 0 && this._indice < this._falas.length ? this._falas[this._indice] : null;
  }

  construir() {
    this._desmontarDom();
    if (!this.editor && this.tocarAoComecar) {
      this.iniciar();
    }
  }

  desconstruir() {
    this._aberto = false;
    this._desmontarDom();
  }

  caixa2d() {
    return [1.4, 1.0];
  }

  /** Abre o diálogo com um roteiro (ou o da propriedade `roteiro`) a partir de uma etiqueta opcional. */
  iniciar(roteiro = null, etiqueta = null) {
    const lista = lerRoteiro(roteiro ?? this.roteiro);
    if (!lista.length) return this;
    this._falas = lista;
    this._fundoAtual = null;
    this._personagensAtuais = { esquerda: null, centro: null, direita: null };
    let idx = 0;
    if (etiqueta) {
      const achado = lista.findIndex((f) => f.etiqueta === etiqueta);
      if (achado >= 0) idx = achado;
    }
    this._aberto = true;
    this._garantirDom();
    this._mostrarIndice(idx);
    return this;
  }

  /** Atalho rápido para RPG: mostra uma única fala (com escolhas ou retrato opcionais). */
  dizer(quem, texto, opcoes = {}) {
    return this.iniciar([{ quem, texto, ...opcoes }]);
  }

  /** Salta para uma etiqueta do roteiro atual. */
  irPara(etiqueta) {
    const idx = this._falas.findIndex((f) => f.etiqueta === etiqueta);
    if (idx < 0) return this.fechar();
    this._mostrarIndice(idx);
    return this;
  }

  /** Avança o diálogo: primeiro completa a escrita da fala, depois passa à seguinte. */
  avancar() {
    if (!this._aberto) return this;
    if (!this._completo) {
      this._letras = this._textoAlvo.length;
      this._completo = true;
      this._atualizarTextoDom();
      this._renderizarEscolhas();
      return this;
    }
    if (this._esperaEscolha) return this;
    const atual = this.falaAtual;
    if (atual?.irPara) return this.irPara(atual.irPara);
    if (atual?.terminar) return this.fechar();
    this._mostrarIndice(this._indice + 1);
    return this;
  }

  /** Escolhe programaticamente ou por clique uma das opções da fala atual. */
  escolher(indice) {
    const atual = this.falaAtual;
    const lista = Array.isArray(atual?.escolhas) ? atual.escolhas : [];
    const esc = lista[indice];
    if (!esc) return this;
    this._esperaEscolha = false;
    if (!this.editor) {
      this.emitir("escolheu", indice, esc.texto ?? "", esc);
      if (esc.evento) this.emitir("evento", esc.evento, esc.valor ?? esc.texto ?? null);
    }
    if (esc.irPara) return this.irPara(esc.irPara);
    if (esc.terminar) return this.fechar();
    this._mostrarIndice(this._indice + 1);
    return this;
  }

  /** Fecha a caixa de diálogo e emite «acabou». */
  fechar() {
    const estava = this._aberto;
    this._aberto = false;
    this._esperaEscolha = false;
    this._desmontarDom();
    if (estava && !this.editor) this.emitir("acabou");
    return this;
  }

  _mostrarIndice(idx) {
    while (idx < this._falas.length && this._falas[idx]?.saltar) idx++;
    if (idx < 0 || idx >= this._falas.length) return this.fechar();
    this._indice = idx;
    const f = this._falas[idx];
    if ("fundo" in f) this._fundoAtual = f.fundo || null;
    if (f.personagens && typeof f.personagens === "object") {
      for (const lado of ["esquerda", "centro", "direita"]) {
        if (lado in f.personagens) this._personagensAtuais[lado] = f.personagens[lado] || null;
      }
    }
    this._textoAlvo = String(f.texto ?? "");
    this._letras = this.velocidade > 0 ? 0 : this._textoAlvo.length;
    this._completo = this._letras >= this._textoAlvo.length;
    this._esperaEscolha = false;
    this._atualizarCenaDom();
    this._atualizarTextoDom();
    if (this._completo) this._renderizarEscolhas();
    if (!this.editor) {
      this.emitir("falou", f, idx);
      if (f.evento) this.emitir("evento", f.evento, f.valor ?? null);
    }
  }

  atualizar(dt) {
    if (this.editor || !this._aberto || this._completo) return;
    this._letras = Math.min(this._textoAlvo.length, this._letras + Math.max(1, this.velocidade) * dt);
    if (this._letras >= this._textoAlvo.length) {
      this._completo = true;
      this._renderizarEscolhas();
    }
    this._atualizarTextoDom();
  }

  _garantirDom() {
    if (this.editor || typeof document === "undefined" || this._camadaDom) return;
    const raiz = document.createElement("div");
    raiz.className = "oficina-dialogo-2d";
    raiz.style.cssText =
      "position:fixed;inset:0;z-index:80;pointer-events:auto;display:flex;flex-direction:column;justify-content:flex-end;font-family:system-ui,-apple-system,sans-serif;user-select:none;";

    const fundoEl = document.createElement("div");
    fundoEl.style.cssText =
      "position:absolute;inset:0;background-size:cover;background-position:center;transition:opacity 0.3s ease;opacity:0;pointer-events:none;";

    const palcoEl = document.createElement("div");
    palcoEl.style.cssText =
      "position:absolute;inset:0;display:flex;align-items:flex-end;justify-content:space-between;padding:0 6%;pointer-events:none;";
    const slots = {};
    for (const lado of ["esquerda", "centro", "direita"]) {
      const img = document.createElement("img");
      img.alt = "";
      img.style.cssText =
        "max-height:76vh;max-width:30vw;object-fit:contain;transition:opacity 0.25s ease,transform 0.25s ease,filter 0.25s ease;opacity:0;display:none;";
      palcoEl.append(img);
      slots[lado] = img;
    }

    const escolhasEl = document.createElement("div");
    escolhasEl.style.cssText =
      "position:relative;z-index:3;display:flex;flex-direction:column;gap:8px;width:min(640px,88vw);margin:0 auto 14px auto;";

    const caixa = document.createElement("div");
    const posCss =
      this.posicao === "cima"
        ? "margin:24px auto auto auto;"
        : this.posicao === "centro"
          ? "margin:auto;"
          : "margin:0 auto 24px auto;";
    caixa.style.cssText =
      `position:relative;z-index:3;width:min(820px,92vw);min-height:118px;${posCss}` +
      "border-radius:16px;padding:18px 22px;box-sizing:border-box;display:flex;gap:16px;align-items:flex-start;" +
      "border:1px solid rgba(255,255,255,0.16);box-shadow:0 16px 40px rgba(0,0,0,0.45);cursor:pointer;";
    caixa.addEventListener("click", (e) => {
      e.stopPropagation();
      this.avancar();
    });

    const retratoEl = document.createElement("img");
    retratoEl.alt = "";
    retratoEl.style.cssText =
      "width:84px;height:84px;border-radius:12px;object-fit:cover;flex-shrink:0;display:none;border:2px solid rgba(255,255,255,0.2);";

    const corpo = document.createElement("div");
    corpo.style.cssText = "flex:1;min-width:0;display:flex;flex-direction:column;gap:6px;";
    const nomeEl = document.createElement("div");
    nomeEl.style.cssText = "font-weight:700;font-size:17px;letter-spacing:0.01em;";
    const textoEl = document.createElement("div");
    textoEl.style.cssText = "font-size:18px;line-height:1.45;white-space:pre-wrap;";
    const dicaEl = document.createElement("div");
    dicaEl.style.cssText = "align-self:flex-end;font-size:12px;opacity:0.65;margin-top:auto;";
    dicaEl.textContent = "▼";
    corpo.append(nomeEl, textoEl, dicaEl);
    caixa.append(retratoEl, corpo);

    raiz.addEventListener("click", () => this.avancar());
    raiz.append(fundoEl, palcoEl, escolhasEl, caixa);
    document.body.append(raiz);

    this._aoTecla = (e) => {
      if (!this._aberto) return;
      if (e.code === "Space" || e.code === "Enter") {
        e.preventDefault();
        this.avancar();
      }
    };
    window.addEventListener("keydown", this._aoTecla);

    this._camadaDom = { raiz, fundoEl, slots, escolhasEl, caixa, retratoEl, nomeEl, textoEl, dicaEl };
  }

  _desmontarDom() {
    if (this._aoTecla && typeof window !== "undefined") {
      window.removeEventListener("keydown", this._aoTecla);
      this._aoTecla = null;
    }
    if (this._camadaDom?.raiz) {
      this._camadaDom.raiz.remove();
      this._camadaDom = null;
    }
  }

  _atualizarCenaDom() {
    const dom = this._camadaDom;
    const f = this.falaAtual;
    if (!dom || !f) return;
    dom.caixa.style.background = this.corCaixa;
    dom.caixa.style.opacity = String(this.opacidadeCaixa);
    dom.textoEl.style.color = this.corTexto;
    dom.nomeEl.style.color = f.corNome || this.corNome;
    dom.nomeEl.textContent = f.quem || "";
    dom.nomeEl.style.display = f.quem ? "block" : "none";

    // Fundo de Visual Novel
    const uFundo = urlImagem(this, this._fundoAtual);
    if (uFundo) {
      dom.fundoEl.style.backgroundImage = `url("${uFundo}")`;
      dom.fundoEl.style.opacity = "1";
    } else {
      dom.fundoEl.style.opacity = "0";
    }

    // Retrato de RPG dentro da caixa
    const uRet = urlImagem(this, f.retrato);
    if (uRet) {
      dom.retratoEl.src = uRet;
      dom.retratoEl.style.display = "block";
    } else {
      dom.retratoEl.style.display = "none";
    }

    // Personagens em palco (esquerda, centro, direita)
    for (const lado of ["esquerda", "centro", "direita"]) {
      const img = dom.slots[lado];
      const u = urlImagem(this, this._personagensAtuais[lado]);
      if (u) {
        img.src = u;
        img.style.display = "block";
        const ativo = !f.lado || f.lado === lado;
        img.style.opacity = ativo ? "1" : "0.68";
        img.style.filter = ativo ? "none" : "brightness(0.75)";
        img.style.transform = ativo ? "scale(1.03)" : "scale(0.97)";
      } else {
        img.style.opacity = "0";
        img.style.display = "none";
      }
    }
    dom.escolhasEl.replaceChildren();
  }

  _atualizarTextoDom() {
    const dom = this._camadaDom;
    if (!dom) return;
    dom.textoEl.textContent = this._textoAlvo.slice(0, Math.floor(this._letras));
    dom.dicaEl.style.visibility = this._completo && !this._esperaEscolha ? "visible" : "hidden";
  }

  _renderizarEscolhas() {
    const dom = this._camadaDom;
    const f = this.falaAtual;
    if (!dom || !f) return;
    dom.escolhasEl.replaceChildren();
    const lista = Array.isArray(f.escolhas) ? f.escolhas : [];
    if (!lista.length) {
      this._esperaEscolha = false;
      return;
    }
    this._esperaEscolha = true;
    dom.dicaEl.style.visibility = "hidden";
    lista.forEach((esc, idx) => {
      const bt = document.createElement("button");
      bt.type = "button";
      bt.textContent = esc.texto ?? `Opção ${idx + 1}`;
      bt.style.cssText =
        `padding:12px 18px;border-radius:12px;border:1px solid ${this.corDestaque};` +
        `background:${this.corCaixa};color:${this.corTexto};font-size:16px;font-weight:600;` +
        "text-align:left;cursor:pointer;box-shadow:0 8px 20px rgba(0,0,0,0.35);transition:transform 0.12s ease;";
      bt.addEventListener("mouseenter", () => (bt.style.transform = "translateX(4px)"));
      bt.addEventListener("mouseleave", () => (bt.style.transform = "none"));
      bt.addEventListener("click", (e) => {
        e.stopPropagation();
        this.escolher(idx);
      });
      dom.escolhasEl.append(bt);
    });
  }
}
