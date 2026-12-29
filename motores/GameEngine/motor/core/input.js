// Teclado, rato, toque (com controlos no ecrã) e comando, juntos em "eixos" e "botões".
import { icone } from "../ui/icones.js";
import { Sinal } from "../nos/sinal.js";
import { nomeDaAcao, nomeDaEntrada } from "./teclas.js";

const PADRAO = {
  esquerda: ["ArrowLeft", "KeyA", "pad14"],
  direita: ["ArrowRight", "KeyD", "pad15"],
  cima: ["ArrowUp", "KeyW", "pad12"],
  baixo: ["ArrowDown", "KeyS", "pad13"],
  saltar: ["Space", "pad0"],
  acao: ["KeyE", "Enter", "pad2"],
};
const TRAVAR = new Set(["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

// O segundo jogador no mesmo teclado. O que ele usa sai do primeiro.
const SEGUNDO = {
  esquerda: ["ArrowLeft", "pad14"],
  direita: ["ArrowRight", "pad15"],
  cima: ["ArrowUp", "pad12"],
  baixo: ["ArrowDown", "pad13"],
  saltar: ["ShiftRight", "Numpad0", "pad0"],
  acao: ["Enter", "NumpadEnter", "pad2"],
  correr: ["ControlRight", "NumpadDecimal", "pad10"],
};
const doPad = (e) => e.startsWith("pad");
const zona = (v) => (Math.abs(v) < 0.18 ? 0 : v);

/** Quem joga: as teclas e o comando dele. input é o jogador 1; input.jogador(2) dá o segundo, com as mesmas funções. */
export class Jogador {
  constructor(entrada, numero) {
    this.entrada = entrada ?? this;
    this.numero = numero;
    /** Ação -> teclas (KeyboardEvent.code), botões do rato ("ratoN") e do comando ("padN"). São as do jogo: podes alterar. */
    this.mapa = structuredClone(
      numero === 1
        ? PADRAO
        : numero === 2
          ? SEGUNDO
          : Object.fromEntries(Object.entries(PADRAO).map(([a, l]) => [a, l.filter(doPad)])),
    );
    /** O que o jogador trocou, por cima do mapa: { saltar: ["KeyJ", "pad0"] }. O menu de definições guarda-o. */
    this.trocas = {};
    this._ativos = new Set();
    this._premidos = new Set();
    this._eixosPad = [0, 0];
    this._alavanca = [0, 0];
    this._pad = new Set();
    this._comando = null;
    this.olharX = this.olharY = 0;
  }
  /** As ações que há, com o que as faz agora. */
  get acoes() {
    return [
      ...new Set([
        ...Object.keys(this.mapa),
        ...(this.numero > 1 ? Object.keys(this.entrada.mapa) : []),
      ]),
    ];
  }
  /** As teclas e os botões de uma ação, já com as trocas. */
  entradasDe(acao) {
    if (this.trocas[acao]) return this.trocas[acao];
    const minhas = this.mapa[acao];
    if (this.numero > 1) return minhas ?? (this.entrada.mapa[acao] ?? []).filter(doPad); // uma ação só do jogo: o segundo tem-na no comando
    const tiradas = this.entrada._tiradas;
    return !minhas ? [] : tiradas ? minhas.filter((e) => doPad(e) || !tiradas.has(e)) : minhas;
  }
  /** Cria ou muda uma ação: input.acao("disparar", ["KeyF", "rato0", "pad7"]) */
  acao(nome, entradas) {
    this.mapa[nome] = [...entradas];
    this.entrada._contarTiradas();
    return this;
  }
  /**
   * Troca uma tecla ou um botão de uma ação. de: o que sai (null: junta mais um). para: o que entra (null: fica sem ele).
   * Se outra ação já usava o novo, fica com o antigo, e é o nome dela que se devolve (senão, null).
   */
  mudarTecla(acao, de, para) {
    let outra = null;
    if (para)
      for (const j of this.entrada.jogadoresTodos()) {
        if (doPad(para) && j !== this) continue; // cada um tem o seu comando
        for (const a of j.acoes) {
          const l = j.entradasDe(a);
          if (!l.includes(para) || (j === this && a === acao)) continue;
          outra = a;
          j.trocas[a] = l.map((e) => (e === para ? de : e)).filter(Boolean);
        }
      }
    const l = this.entradasDe(acao).filter((e) => e !== para || e === de);
    this.trocas[acao] = [
      ...new Set(de ? l.map((e) => (e === de ? para : e)) : [...l, para]),
    ].filter(Boolean);
    this.entrada.teclasMudaram?.emitir(acao, this.numero);
    return outra;
  }
  reporTeclas() {
    this.trocas = {};
    this.entrada.teclasMudaram?.emitir(null, this.numero);
    return this;
  }

  _ler(teclas, novas, virtuais = null, virtuaisNovas = null) {
    const antes = this._ativos;
    const agora = new Set();
    const premidos = new Set();
    const pad = this._pad;
    for (const nome of this.acoes) {
      const entradas = this.entradasDe(nome);
      const ativo = virtuais?.has(nome) || entradas.some((e) => teclas.has(e) || pad.has(e));
      if (ativo) agora.add(nome);
      // um toque mais curto que um passo também conta
      if ((ativo && !antes.has(nome)) || entradas.some((e) => novas.has(e))) premidos.add(nome);
      if (this.numero > 1 && entradas.some((e) => novas.has(e))) this.ultimo = "teclado";
    }
    if (virtuais)
      for (const nome of virtuais)
        if (!(nome in this.mapa)) {
          agora.add(nome);
          if (!antes.has(nome)) premidos.add(nome);
        }
    for (const nome of virtuaisNovas ?? []) premidos.add(nome);
    this._ativos = agora;
    this._premidos = premidos;
  }
  _lerComando(p) {
    this._comando = p ?? null;
    this._pad.clear();
    this._eixosPad[0] = this._eixosPad[1] = this.olharX = this.olharY = 0;
    if (!p) return;
    p.buttons.forEach((b, i) => {
      if (b.pressed || b.value > 0.5) this._pad.add("pad" + i);
    });
    this._eixosPad[0] = zona(p.axes[0] || 0);
    this._eixosPad[1] = -zona(p.axes[1] || 0);
    this.olharX = zona(p.axes[2] || 0);
    this.olharY = -zona(p.axes[3] || 0);
    if (this._pad.size || this._eixosPad[0] || this._eixosPad[1] || this.olharX || this.olharY)
      this.ultimo = "comando";
  }

  /** true enquanto o botão está em baixo. */
  botao(nome) {
    return !this.entrada.bloqueado && this._ativos.has(nome);
  }
  /** true só no passo em que o botão foi carregado. */
  premido(nome) {
    return !this.entrada.bloqueado && this._premidos.has(nome);
  }
  /** "x" (direita positivo) ou "y" (cima positivo), entre -1 e 1. */
  eixo(nome) {
    if (this.entrada.bloqueado) return 0;
    const i = nome === "x" ? 0 : 1;
    const t =
      i === 0
        ? this.botao("direita") - this.botao("esquerda")
        : this.botao("cima") - this.botao("baixo");
    const v = t || this._alavanca[i] || this._eixosPad[i];
    return Math.max(-1, Math.min(1, v));
  }

  /** Há um comando ligado para este jogador. */
  get temComando() {
    return !!this._comando;
  }
  /** Como se faz uma ação, para escrever no ecrã: "E", ou "A" se ele estiver a jogar com o comando. */
  nomeDe(acao) {
    const l = this.entradasDe(acao);
    const com = this.ultimo === "comando";
    const candidatas = l.filter((e) => doPad(e) === com);
    const escolhida =
      (!com ? candidatas.find((e) => !e.startsWith("Arrow")) : null) ??
      candidatas[0] ??
      l[0];
    return nomeDaEntrada(escolhida, this._comando?.id);
  }
  /** Vibra o comando deste jogador, ou o telemóvel. input.vibrar(200) ou input.vibrar({ ms: 200, forte: 1, fraco: 0.4 }), de 0 a 1. */
  vibrar(como = 150) {
    const { ms = 150, forte = 0.7, fraco = 0.5 } = typeof como === "number" ? { ms: como } : como;
    const e = this.entrada;
    e.usouVibracao = true;
    if (!e.vibracao || !(ms > 0)) return;
    // o objeto que o browser dá fica velho: pede-se outra vez
    const p = this._comando && navigator.getGamepads?.()[this._comando.index];
    const m = p?.vibrationActuator;
    if (m?.playEffect) {
      if (this.ultimo === "comando")
        m.playEffect("dual-rumble", {
          duration: Math.min(5000, ms),
          strongMagnitude: Math.min(1, forte),
          weakMagnitude: Math.min(1, fraco),
        })?.catch?.(() => {});
      return;
    }
    if (this.numero === 1 && this.ultimo === "toque")
      try {
        (globalThis.AppBridge?.isNative?.()
          ? AppBridge.vibrate
          : navigator.vibrate?.bind(navigator))?.(Math.round(ms * Math.max(0.35, forte)));
      } catch {
        /* este aparelho não vibra */
      }
  }
}

export class Input extends Jogador {
  constructor(canvas) {
    super(null, 1);
    this.canvas = canvas;
    this._outros = [];
    this._tiradas = null;
    /** O que ele usou por último: "teclado", "comando" ou "toque". */
    this.ultimo = "teclado";
    /** false: o jogador não quer vibração. */
    this.vibracao = true;
    this.usouVibracao = false;
    /** Nomes das ações no menu «Mudar teclas»: input.nomes.disparar = "Disparar". Uma ação com null não aparece lá. */
    this.nomes = {};
    /** Emitido sempre que uma tecla muda ou é reposta: (acaoOuNull, numeroDoJogador). */
    this.teclasMudaram = new Sinal("teclasMudaram");
    // botao: 0 esquerdo, 1 meio, 2 direito. dx, dy: quanto o rato andou desde o passo anterior
    this.rato = {
      x: 0,
      y: 0,
      premido: false,
      clique: false,
      roda: 0,
      botao: 0,
      dx: 0,
      dy: 0,
      preso: false,
    };
    this._mexeu = [0, 0];
    /** Dedos ou botão do rato em baixo sobre o canvas: id -> {x, y} em píxeis CSS. */
    this.ponteiros = new Map();
    this._teclas = new Set();
    this._novas = new Set();
    this._virtuais = new Set();
    this._cliquePendente = false;
    /** true com um menu aberto: o jogo não recebe nada. */
    this.bloqueado = false;

    addEventListener("keydown", (e) => {
      // quem está a escrever num campo de texto não está a jogar
      if (e.target?.closest?.("input, textarea, select, [contenteditable]")) return;
      if (TRAVAR.has(e.code)) e.preventDefault();
      this.ultimo = "teclado";
      if (!e.repeat) this._novas.add(e.code);
      this._teclas.add(e.code);
    });
    addEventListener("keyup", (e) => this._teclas.delete(e.code));
    // sem isto, uma tecla ou um botão ficam "presos" quando a janela perde o foco
    addEventListener("blur", () => this.limpar());
    document.addEventListener("visibilitychange", () => document.hidden && this.limpar());

    canvas.style.touchAction = "none";
    const pos = (e) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    // Com dois botões do rato ao mesmo tempo, os eventos "pointer" só avisam do primeiro a descer e do último a subir: os outros vêm em mousedown e mouseup.
    let dedo = false;
    const desce = (b) => {
      if (!this._teclas.has("rato" + b)) {
        this._teclas.add("rato" + b);
        this._novas.add("rato" + b);
      }
    };
    canvas.addEventListener("mousedown", (e) => {
      if (!dedo) desce(e.button);
    });
    addEventListener("mouseup", (e) => this._teclas.delete("rato" + e.button));
    canvas.addEventListener("pointerdown", (e) => {
      const p = pos(e);
      this.ponteiros.set(e.pointerId, p);
      Object.assign(this.rato, p, { premido: true, botao: e.button });
      this._cliquePendente = true;
      // os botões do rato (não os dedos) também servem para ações: "rato0", "rato2"
      dedo = e.pointerType !== "mouse";
      this.ultimo = dedo ? "toque" : "teclado";
      if (!dedo) desce(e.button);
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {}
    });
    canvas.addEventListener("pointermove", (e) => {
      const p = pos(e);
      Object.assign(this.rato, p);
      if (e.pointerType === "mouse") {
        this._mexeu[0] += e.movementX || 0;
        this._mexeu[1] += e.movementY || 0;
      }
      if (this.ponteiros.has(e.pointerId)) this.ponteiros.set(e.pointerId, p);
    });
    const solta = (e) => {
      this.ponteiros.delete(e.pointerId);
      if (e.pointerType === "mouse") this._teclas.delete("rato" + e.button);
      if (!this.ponteiros.size) this.rato.premido = false;
    };
    document.addEventListener("pointerlockchange", () => {
      this.rato.preso = document.pointerLockElement === canvas;
    });
    canvas.addEventListener("pointerup", solta);
    canvas.addEventListener("pointercancel", solta);
    canvas.addEventListener(
      "wheel",
      (e) => {
        this.rato.roda += Math.sign(e.deltaY);
      },
      { passive: true },
    );
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  /** Esquece tudo o que está carregado. */
  limpar() {
    this._teclas.clear();
    this._novas.clear();
    this._virtuais.clear();
    this._novasVirtuais = [];
    for (const j of this.jogadoresTodos()) j._premidos = new Set();
    this._alavanca = [0, 0];
    this.ponteiros.clear();
    this.rato.premido = this.rato.clique = this._cliquePendente = false;
    this.rato.roda = 0;
    this._mexeu = [0, 0];
    document.querySelector(".mt-bola")?.style.removeProperty("transform");
  }

  /** Chamado pelo motor antes de cada passo fixo. */
  _passo() {
    this._comandos();
    this._ler(this._teclas, this._novas, this._virtuais, this._novasVirtuais);
    this._novasVirtuais = [];
    for (const j of this._outros) j._ler(this._teclas, this._novas);
    this._novas.clear();
    this.rato.clique = this._cliquePendente;
    this._cliquePendente = false;
    this.rato.dx = this._mexeu[0];
    this.rato.dy = this._mexeu[1];
    this._mexeu[0] = this._mexeu[1] = 0;
  }

  // ---------- vários jogadores ----------

  /** Quantos jogam neste aparelho (1 a 4). Com 2, o primeiro fica com WASD e o segundo com as setas; os comandos repartem-se. */
  get jogadores() {
    return this._outros.length + 1;
  }
  set jogadores(n) {
    n = Math.max(1, Math.min(4, Math.round(n) || 1));
    while (this._outros.length > n - 1) this._outros.pop();
    while (this._outros.length < n - 1) {
      const j = new Jogador(this, this._outros.length + 2);
      j.trocas = this._trocasGuardadas?.[j.numero - 1] ?? {};
      this._outros.push(j);
    }
    this._contarTiradas();
  }
  /** O jogador n, com eixo, botao, premido, vibrar... input.jogador(1) é o próprio input. */
  jogador(n) {
    if (n > this.jogadores) this.jogadores = n;
    return n <= 1 ? this : this._outros[n - 2];
  }
  jogadoresTodos() {
    return [this, ...(this._outros ?? [])];
  }
  // as teclas do segundo saem do primeiro
  _contarTiradas() {
    this._tiradas = this._outros?.length
      ? new Set(this._outros.flatMap((j) => Object.values(j.mapa).flat()))
      : null;
  }
  /** As teclas trocadas de todos, para guardar e para repor: [{ saltar: [...] }, {}]. */
  get todasAsTrocas() {
    return this.jogadoresTodos().map((j) => j.trocas);
  }
  set todasAsTrocas(l) {
    this._trocasGuardadas = l ?? [];
    for (const j of this.jogadoresTodos())
      j.trocas = structuredClone(this._trocasGuardadas[j.numero - 1] ?? {});
    this.teclasMudaram?.emitir(null, 0);
  }

  _comandos() {
    const ps = [...(navigator.getGamepads?.() ?? [])].filter((p) => p?.connected !== false && p);
    const n = this.jogadores;
    if (n === 1) {
      // um só jogador: manda o último comando em que mexeu
      const vivo =
        ps.length > 1 &&
        ps.find((p) => p.buttons.some((b) => b.pressed) || p.axes.some((a) => Math.abs(a) > 0.5));
      if (vivo) this._preferido = vivo.index;
      return this._lerComando(ps.find((p) => p.index === this._preferido) ?? ps[0]);
    }
    // com menos comandos do que jogadores, o teclado é dos primeiros e os comandos são dos últimos
    this.jogadoresTodos().forEach((j, i) => j._lerComando(ps[i - Math.max(0, n - ps.length)]));
  }

  /**
   * Espera pela próxima tecla, botão do rato ou botão do comando, sem que o jogo ou os menus a recebam. Devolve o código, ou null com Esc.
   *   const e = await input.esperarEntrada("teclado");      // ou "comando"
   */
  esperarEntrada(tipo = "teclado", { sinal = null, foraDe = null } = {}) {
    this._parar?.(null);
    return new Promise((ok) => {
      const fim = new AbortController();
      const op = { capture: true, signal: fim.signal };
      const engolir = (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      const acabar = (this._parar = (v) => {
        if (fim.signal.aborted) return;
        fim.abort();
        this._parar = null;
        setTimeout(() => {
          if (!this._parar) this.aEspera = false;
          this.limpar();
        }, 60);
        ok(v);
      }); // a mesma tecla não chega ao menu
      this.aEspera = true;
      addEventListener(
        "keydown",
        (e) => {
          engolir(e);
          if (e.code === "Escape") acabar(null);
          else if (
            tipo === "teclado" &&
            e.code &&
            !/^(Meta|F\d|PrintScreen|ContextMenu|Unidentified)/.test(e.code)
          )
            acabar(e.code);
        },
        op,
      );
      if (tipo === "teclado")
        addEventListener(
          "mousedown",
          (e) => {
            if (e.target instanceof Node && foraDe?.contains(e.target)) return;
            engolir(e);
            acabar("rato" + e.button);
          },
          op,
        );
      addEventListener("contextmenu", engolir, op);
      sinal?.addEventListener("abort", () => acabar(null), { signal: fim.signal });
      if (tipo !== "comando") return;
      let antes = null;
      const ver = () => {
        if (fim.signal.aborted) return;
        const agora = new Set(
          [...(navigator.getGamepads?.() ?? [])].flatMap((p) =>
            p
              ? p.buttons.flatMap((b, i) => (b.pressed || b.value > 0.5 ? [p.index + ":" + i] : []))
              : [],
          ),
        );
        // o botão que abriu isto ainda pode estar em baixo
        const novo = antes && [...agora].find((x) => !antes.has(x));
        if (novo) return acabar("pad" + novo.split(":")[1]);
        antes = antes ? new Set([...antes].filter((x) => agora.has(x))) : agora;
        setTimeout(ver, 16);
      };
      ver();
    });
  }
  /** O nome de uma ação e o de uma tecla, para mostrar ao jogador. */
  nomeDaAcao(acao) {
    return this.nomes[acao] ?? nomeDaAcao(acao);
  }
  nomeDaEntrada(entrada, jogador = 1) {
    return nomeDaEntrada(entrada, this.jogadoresTodos()[jogador - 1]?._comando?.id);
  }

  /** Esconde o rato e prende-o à janela (jogos na primeira pessoa). Chamar dentro de um clique. */
  capturarRato() {
    if (this.rato.preso || !this.canvas.requestPointerLock) return;
    try {
      this.canvas.requestPointerLock()?.catch?.(() => {});
    } catch {}
  }
  soltarRato() {
    document.exitPointerLock?.();
  }

  /**
   * Alavanca e botões no ecrã. Só aparecem em ecrãs de toque (ou com sempre: true). Num PC com rato, só depois do primeiro toque com o dedo.
   *   input.controlosTacteis({ alavanca: true, botoes: [{ nome: "saltar", icone: "saltar" }] })
   * Cada botão leva um icone (ver motor/ui/icones.js) ou um texto. O primeiro é o maior.
   */
  controlosTacteis({ alavanca = true, botoes = [], sempre = false } = {}) {
    if (!sempre && !matchMedia("(pointer: coarse)").matches) {
      // um PC com rato e ecrã de toque: só aparecem quando alguém usa o dedo
      const dedo = (e) => {
        if (e.pointerType === "touch") {
          removeEventListener("pointerdown", dedo, true);
          this.controlosTacteis({ alavanca, botoes, sempre: true });
        }
      };
      if (navigator.maxTouchPoints > 0) addEventListener("pointerdown", dedo, true);
      return;
    }
    if (!document.getElementById("motor-toque-estilo")) {
      const estilo = document.createElement("style");
      estilo.id = "motor-toque-estilo";
      estilo.textContent = ESTILO_TOQUE;
      document.head.appendChild(estilo);
    }
    const raiz = document.createElement("div");
    raiz.className = "motor-toque";
    document.body.appendChild(raiz);
    if (alavanca) {
      const base = document.createElement("div");
      base.className = "mt-base";
      const bola = document.createElement("div");
      bola.className = "mt-bola";
      base.appendChild(bola);
      raiz.appendChild(base);
      let dedo = null;
      const mover = (e) => {
        const r = base.getBoundingClientRect();
        let x = (e.clientX - r.left - r.width / 2) / (r.width / 2);
        let y = (e.clientY - r.top - r.height / 2) / (r.height / 2);
        const l = Math.hypot(x, y);
        if (l > 1) {
          x /= l;
          y /= l;
        }
        this._alavanca = [Math.abs(x) < 0.15 ? 0 : x, Math.abs(y) < 0.15 ? 0 : -y];
        bola.style.transform = `translate(${x * 40}px, ${y * 40}px)`;
      };
      base.addEventListener("pointerdown", (e) => {
        dedo = e.pointerId;
        try {
          base.setPointerCapture(dedo);
        } catch {}
        mover(e);
      });
      base.addEventListener("pointermove", (e) => e.pointerId === dedo && mover(e));
      const fim = (e) => {
        if (e.pointerId !== dedo) return;
        dedo = null;
        this._alavanca = [0, 0];
        bola.style.transform = "";
      };
      base.addEventListener("pointerup", fim);
      base.addEventListener("pointercancel", fim);
    }
    botoes.forEach((b, i) => {
      const el = document.createElement("div");
      const [direita, baixo, lado] = lugarDoBotao(i);
      el.className = "mt-botao";
      el.dataset.botao = b.nome;
      const desenho = b.icone ? icone(b.icone) : "";
      if (desenho) el.innerHTML = desenho;
      else el.textContent = b.texto ?? b.nome;
      el.style.cssText = `right:${direita}px;bottom:${baixo}px;width:${lado}px;height:${lado}px;font-size:${Math.round(lado * 0.42)}px`;
      raiz.appendChild(el);
      el.addEventListener("pointerdown", (e) => {
        try {
          el.setPointerCapture(e.pointerId);
        } catch {}
        el.classList.add("premido");
        this._virtuais.add(b.nome);
        (this._novasVirtuais ||= []).push(b.nome);
      });
      const fim = () => {
        el.classList.remove("premido");
        this._virtuais.delete(b.nome);
      };
      el.addEventListener("pointerup", fim);
      el.addEventListener("pointercancel", fim);
    });
  }
}

/** Onde fica cada botão de toque, em px: [da direita, de baixo, tamanho]. O principal no canto, os outros em arco à volta (onde o polegar chega). O editor usa-o para mostrar o que eles tapam. */
export const lugarDoBotao = (i) =>
  [
    [26, 30, 84],
    [124, 22, 64],
    [36, 128, 64],
    [116, 102, 56],
    [206, 22, 56],
  ][i] ?? [26 + i * 70, 30, 56];
/** A alavanca: [da esquerda, de baixo, tamanho]. */
export const LUGAR_DA_ALAVANCA = [22, 22, 132];
const ESTILO_TOQUE = `
.motor-toque{position:fixed;inset:0;z-index:5;pointer-events:none;user-select:none;-webkit-user-select:none}
.mt-base,.mt-botao{position:absolute;box-sizing:border-box;border-radius:50%;pointer-events:auto;touch-action:none;
  background:rgba(14,18,34,.38);border:2px solid #ffffff59;box-shadow:0 4px 14px #0004}
.mt-base{left:max(${LUGAR_DA_ALAVANCA[0]}px,env(safe-area-inset-left));bottom:${LUGAR_DA_ALAVANCA[1]}px;width:${LUGAR_DA_ALAVANCA[2]}px;height:${LUGAR_DA_ALAVANCA[2]}px}
.mt-bola{position:absolute;left:37px;top:37px;width:54px;height:54px;border-radius:50%;background:#ffffffd0;box-shadow:0 3px 10px #0006}
.mt-botao{display:flex;align-items:center;justify-content:center;color:#fff;font-family:system-ui,sans-serif;font-weight:700;
  margin-right:env(safe-area-inset-right)}
.mt-botao.premido{transform:scale(.9);background:#ffffff59}
`;
