// Som simples: ficheiros, tons sintetizados, e um volume para cada canal (música, efeitos e voz).

/** Os canais de som. Cada um tem o seu volume no menu de definições. */
export const CANAIS = ["musica", "efeitos", "voz"];

/**
 * Há duas saídas. A do jogo cala-se com o jogo em pausa e volta no mesmo ponto. A dos menus (som.menu) ouve-se sempre.
 * O que se manda tocar durante a pausa (som.tocar, som.tom, criarEfeitos) vai sozinho para a dos menus.
 * Dentro de cada saída há três canais: "musica", "efeitos" (o que se usa sem dizer nada) e "voz".
 */
export class Som {
  constructor({ menu = true } = {}) {
    this.ctx = null;
    this._volumes = { geral: 0.8, musica: 1, efeitos: 1, voz: 1 };
    this._pausado = false;
    this._descodificados = new WeakMap();
    this._vozes = 0;
    this._baixar = 0.4;
    /** Os canais que o jogo já usou: o menu de definições só mostra a voz a quem a tem. */
    this.usados = new Set();
    /** A saída que se ouve com o jogo em pausa: som.menu.musica(dados). Tem as mesmas funções. */
    this.menu = menu ? new Som({ menu: false }) : this;
    if (menu) this.menu.usados = this.usados;
    // os navegadores só deixam tocar depois de um gesto do utilizador
    const acordar = () => {
      if (this._contexto() && !this._pausado) this.ctx.resume?.();
    };
    addEventListener("pointerdown", acordar);
    addEventListener("keydown", acordar);
    document.addEventListener("visibilitychange", () => this._acertar());
  }

  /** O jogo trata disto sozinho (jogo.pausado e arvore.pausada). */
  get pausado() {
    return this._pausado;
  }
  set pausado(v) {
    v = !!v;
    if (v !== this._pausado) {
      this._pausado = v;
      this._acertar();
    }
  }
  _acertar() {
    if (this.ctx) this._pausado || document.hidden ? this.ctx.suspend() : this.ctx.resume();
  }
  /** A saída para um som que começa agora. */
  _canal() {
    return this._pausado ? this.menu : this;
  }

  /** O AudioContext de Web Audio (criado na primeira chamada), ou null se não existir no aparelho. */
  contexto() {
    return this._contexto();
  }
  _contexto() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this._mestre = this.ctx.createGain();
      this._mestre.gain.value = this._volumes.geral;
      this._mestre.connect(this.ctx.destination);
      this._canais = {};
      for (const c of CANAIS) {
        const g = (this._canais[c] = this.ctx.createGain());
        g.gain.value = this._nivel(c);
        g.connect(this._mestre);
      }
      /** Onde se liga um som feito à mão (Web Audio). Conta como efeito. Para outro canal: som.entrada("musica"). */
      this.saida = this._canais.efeitos;
      if (this._pausado) this.ctx.suspend();
    }
    return this.ctx;
  }
  /** O nó de Web Audio de um canal, ou null sem som no aparelho. */
  entrada(canal = "efeitos") {
    if (!this._canais && !this._contexto()) return null;
    if (!(canal in this._canais))
      throw new Error(`canal de som desconhecido: ${canal} (há: ${Object.keys(this._canais).join(", ")})`);
    this.usados.add(canal);
    return this._canais[canal];
  }
  /** Cria um barramento (canal) extra na mesa de mistura, ligado ao «geral» ou a outro canal existente. */
  criarBarramento(nome, { volume = 1, pai = "geral" } = {}) {
    if (!nome) throw new Error("criarBarramento: indica o nome do canal");
    this._volumes[nome] = Math.max(0, Number(volume) || 0);
    this._barramentosExtras ??= new Map();
    this._barramentosExtras.set(nome, pai);
    const ctx = this._contexto();
    if (!ctx) return null;
    if (this._canais[nome]) return this._canais[nome];
    const g = ctx.createGain();
    g.gain.value = this._volumes[nome];
    const destino = pai === "geral" ? this._mestre : (this._canais[pai] ?? this._mestre);
    g.connect(destino);
    this._canais[nome] = g;
    return g;
  }
  /**
   * Junta um efeito Web Audio a um canal ("geral", "musica", "efeitos", "voz" ou barramento criado).
   * Tipos: "filtro" ({ tipo, frequencia, q }), "eco" ({ atraso, retorno, mistura }), "compressor" ({ limiar, razao, ataque, largar }).
   */
  porEfeito(canal, tipo, opcoes = {}) {
    const ctx = this._contexto();
    if (!ctx) return null;
    const noCanal = canal === "geral" ? this._mestre : this._canais?.[canal];
    if (!noCanal) throw new Error(`canal de som desconhecido: ${canal}`);
    this._efeitos ??= new Map();
    const lista = this._efeitos.get(canal) ?? [];
    let entrada;
    let saida;
    if (tipo === "filtro") {
      const f = ctx.createBiquadFilter();
      f.type = opcoes.tipo ?? "lowpass";
      f.frequency.value = opcoes.frequencia ?? 1200;
      f.Q.value = opcoes.q ?? 1;
      entrada = saida = f;
    } else if (tipo === "eco") {
      const gIn = ctx.createGain();
      const gOut = ctx.createGain();
      const dry = ctx.createGain();
      const wet = ctx.createGain();
      const delay = ctx.createDelay(5);
      const fb = ctx.createGain();
      delay.delayTime.value = Math.max(0.01, Math.min(5, opcoes.atraso ?? 0.25));
      fb.gain.value = Math.max(0, Math.min(0.95, opcoes.retorno ?? 0.35));
      const m = Math.max(0, Math.min(1, opcoes.mistura ?? 0.35));
      dry.gain.value = 1 - m;
      wet.gain.value = m;
      gIn.connect(dry).connect(gOut);
      gIn.connect(delay).connect(wet).connect(gOut);
      delay.connect(fb).connect(delay);
      entrada = gIn;
      saida = gOut;
    } else if (tipo === "compressor") {
      const c = ctx.createDynamicsCompressor();
      c.threshold.value = opcoes.limiar ?? -24;
      c.ratio.value = opcoes.razao ?? 4;
      c.attack.value = opcoes.ataque ?? 0.003;
      c.release.value = opcoes.largar ?? 0.25;
      entrada = saida = c;
    } else {
      throw new Error(`efeito de som desconhecido: ${tipo} (há: filtro, eco, compressor)`);
    }
    const destino = canal === "geral" ? ctx.destination : this._destinoDoCanal(canal);
    if (!lista.length) {
      noCanal.disconnect();
      noCanal.connect(entrada);
    } else {
      lista.at(-1).saida.disconnect();
      lista.at(-1).saida.connect(entrada);
    }
    saida.connect(destino);
    const reg = { tipo, entrada, saida };
    lista.push(reg);
    this._efeitos.set(canal, lista);
    return reg;
  }
  _destinoDoCanal(canal) {
    const pai = this._barramentosExtras?.get(canal) ?? "geral";
    return pai === "geral" ? this._mestre : (this._canais?.[pai] ?? this._mestre);
  }
  /** Retira todos os efeitos ligados a um canal e volta à ligação direta. */
  limparEfeitos(canal) {
    const lista = this._efeitos?.get(canal);
    if (!lista?.length) return;
    const noCanal = canal === "geral" ? this._mestre : this._canais?.[canal];
    if (!noCanal || !this.ctx) return;
    noCanal.disconnect();
    for (const e of lista) {
      try { e.entrada.disconnect(); } catch {}
      try { e.saida.disconnect(); } catch {}
    }
    noCanal.connect(canal === "geral" ? this.ctx.destination : this._destinoDoCanal(canal));
    this._efeitos.delete(canal);
  }
  _nivel(c) {
    return (this._volumes[c] ?? 1) * (c === "musica" && this._vozes > 0 ? this._baixar : 1);
  }
  _porNivel(c, segundos = 0) {
    const g = c === "geral" ? this._mestre?.gain : this._canais?.[c]?.gain;
    if (!g) return;
    if (segundos) g.setTargetAtTime(this._nivel(c), this.ctx.currentTime, segundos / 3);
    else {
      g.cancelScheduledValues(0);
      g.value = this._nivel(c);
    }
  }

  /** O volume de tudo, 0 a 1. */
  set volume(v) {
    this.mudarVolume("geral", v);
  }
  get volume() {
    return this._volumes.geral;
  }
  /** Volume de um canal, 0 a 1: som.mudarVolume("musica", 0.5). Canais: geral, musica, efeitos, voz. Vale também para os menus. */
  mudarVolume(canal, v) {
    if (!(canal in this._volumes))
      throw new Error(
        `canal de som desconhecido: ${canal} (há: ${Object.keys(this._volumes).join(", ")})`,
      );
    this._volumes[canal] = Math.max(0, Number(v) || 0);
    this._porNivel(canal);
    if (this.menu !== this && canal in this.menu._volumes) this.menu.mudarVolume(canal, v);
  }
  volumeDe(canal) {
    return this._volumes[canal];
  }
  /** Quanto fica da música enquanto alguém fala (0 a 1). 1: não baixa. */
  get musicaComVoz() {
    return this._baixar;
  }
  set musicaComVoz(v) {
    this._baixar = Math.max(0, Math.min(1, v));
    this._porNivel("musica", 0.4);
    if (this.menu !== this) this.menu.musicaComVoz = v;
  }
  /** Alguém começou (1) ou acabou (-1) de falar. */
  _fala(mais) {
    this._vozes = Math.max(0, this._vozes + mais);
    this._porNivel("musica", mais > 0 ? 0.25 : 0.9);
  }

  async _descodificar(dados) {
    let b = this._descodificados.get(dados);
    if (!b)
      this._descodificados.set(dados, (b = await this._contexto().decodeAudioData(dados.slice(0))));
    return b;
  }

  /**
   * Toca um ficheiro carregado com recursos. Devolve uma função que o pára: parar() ou parar(2), a desaparecer em 2 segundos.
   * Opções: volume, ciclo, velocidade, canal ("efeitos", "musica" ou "voz"), fundir (segundos a aparecer), aoAcabar.
   */
  tocar(dados, opcoes = {}) {
    return this._canal()._tocar(dados, opcoes);
  }
  async _tocar(dados, opcoes) {
    const {
      volume = 1,
      ciclo = false,
      velocidade = 1,
      canal = "efeitos",
      fundir = 0,
      aoAcabar,
    } = opcoes;
    const entrada = this.entrada(canal);
    const ctx = this.ctx;
    if (!ctx) return () => {};
    const fonte = ctx.createBufferSource();
    const ganho = ctx.createGain();
    fonte.buffer = await this._descodificar(dados);
    fonte.loop = ciclo;
    fonte.playbackRate.value = velocidade;
    ganho.gain.value = volume;
    if (fundir > 0) {
      ganho.gain.setValueAtTime(0, ctx.currentTime);
      ganho.gain.linearRampToValueAtTime(volume, ctx.currentTime + fundir);
    }
    fonte.connect(ganho).connect(entrada);
    if (canal === "voz") this._fala(1);
    let vivo = true;
    fonte.onended = () => {
      if (!vivo) return;
      vivo = false;
      ganho.disconnect();
      if (canal === "voz") this._fala(-1);
      aoAcabar?.();
    };
    fonte.start();
    return (segundos = 0) => {
      if (vivo) desaparecer(ctx, fonte, ganho, segundos);
    };
  }

  /**
   * A música de fundo: há só uma. Trocar funde a antiga na nova; pedir a que já toca não a recomeça (serve de uma cena para a outra).
   *   som.musica(recursos.get("aldeia"), { fundir: 2, volume: 0.6 });   som.musica(null);
   */
  async musica(dados, { volume = 1, fundir = 1.5, ciclo = true } = {}) {
    if (this._musica?.dados === dados) return;
    const antiga = this._musica;
    const nova = (this._musica = dados ? { dados, parar: null } : null);
    antiga?.parar?.(fundir);
    if (!nova) return;
    // a música do jogo fica na saída do jogo, mesmo pedida em pausa
    const parar = await this._tocar(dados, {
      volume,
      ciclo,
      fundir: antiga ? fundir : Math.min(fundir, 0.4),
      canal: "musica",
      aoAcabar: () => {
        if (this._musica === nova) this._musica = null;
      },
    });
    if (this._musica === nova) nova.parar = parar;
    else parar(fundir); // entretanto pediram outra
  }

  /** Um "bip": som.tom(440, 0.1, { tipo: "square", volume: 0.2, ate: 880 }) */
  tom(frequencia, duracao = 0.1, opcoes = {}) {
    const saida = this._canal();
    if (saida !== this) return saida.tom(frequencia, duracao, opcoes);
    const { tipo = "square", volume = 0.15, ate = frequencia, canal = "efeitos" } = opcoes;
    const entrada = this.entrada(canal);
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = tipo;
    o.frequency.setValueAtTime(frequencia, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, ate), t + duracao);
    g.gain.setValueAtTime(volume, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duracao);
    o.connect(g).connect(entrada);
    o.start(t);
    o.stop(t + duracao);
  }
}

/** Pára uma fonte, já ou a desaparecer em alguns segundos. */
export function desaparecer(ctx, fonte, ganho, segundos = 0) {
  try {
    if (!(segundos > 0)) return fonte.stop();
    const t = ctx.currentTime;
    const g = ganho.gain;
    const v = g.value;
    g.cancelScheduledValues(0);
    g.setValueAtTime(v, t);
    g.linearRampToValueAtTime(0, t + segundos);
    fonte.stop(t + segundos);
  } catch {
    /* já tinha parado */
  }
}
