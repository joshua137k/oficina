// Som: um som na cena, com distância, repetição e legenda.
import { No3D, P } from "./no3d.js";
import { CANAIS, desaparecer } from "../core/som.js";
import { interfaceDaArvore, linhasDaLegenda } from "./interface.js";
import { t } from "../core/lingua.js";

export class Som extends No3D {
  static descricao =
    "Toca um ficheiro de som, em todo o lado ou a partir do sítio do nó. Música, efeito ou voz com legenda.";
  static props = {
    ficheiro: P.recurso("mp3,ogg,wav,m4a", { grupo: "Som" }),
    canal: P.opcao("efeitos", CANAIS, {
      grupo: "Som",
      dica: "Cada canal tem o seu volume nas definições do jogador. Com «voz», a música baixa enquanto se fala.",
    }),
    auto: P.sim(true, { grupo: "Som", rotulo: "Tocar ao começar" }),
    ciclo: P.sim(false, { grupo: "Som", rotulo: "Repetir" }),
    volume: P.numero(1, { grupo: "Som", min: 0, max: 3, passo: 0.05 }),
    variacaoVolume: P.numero(0, {
      grupo: "Som",
      min: 0,
      max: 1,
      passo: 0.05,
      rotulo: "Variação de volume",
      dica: "Sorteia ±este valor a cada vez que toca.",
    }),
    tom: P.numero(1, { grupo: "Som", min: 0.1, max: 4, passo: 0.05, rotulo: "Velocidade" }),
    variacaoTom: P.numero(0, {
      grupo: "Som",
      min: 0,
      max: 1,
      passo: 0.02,
      rotulo: "Variação de tom",
      dica: "Sorteia ±este valor na velocidade/tom a cada vez que toca (bom para passos e golpes).",
    }),
    variacoes: P.texto("", {
      grupo: "Som",
      linhas: 2,
      rotulo: "Ficheiros extra",
      dica: "Um caminho por linha para sortear entre eles e o ficheiro principal.",
    }),
    fundir: P.numero(0, {
      grupo: "Som",
      min: 0,
      max: 10,
      passo: 0.1,
      unidade: "s",
      rotulo: "Aparecer e desaparecer",
    }),
    espacial: P.sim(false, { grupo: "No espaço", rotulo: "Vem do sítio do nó" }),
    perto: P.numero(2, {
      grupo: "No espaço",
      min: 0.1,
      max: 100,
      unidade: "m",
      rotulo: "Volume cheio até",
    }),
    alcance: P.numero(30, { grupo: "No espaço", min: 1, max: 1000, unidade: "m" }),
    naPausa: P.sim(false, {
      grupo: "Som",
      rotulo: "Ouve-se na pausa",
      dica: "Para a música de um menu. Os outros sons calam-se com o jogo em pausa e voltam no mesmo ponto.",
    }),
    continua: P.sim(false, {
      grupo: "Som",
      rotulo: "Continua na cena seguinte",
      dica: "Só música. Se a cena seguinte pedir a mesma, não recomeça; se pedir outra, uma funde-se na outra.",
    }),
    legenda: P.texto("", {
      grupo: "Legenda",
      linhas: 3,
      dica: "Uma frase por linha. Pode começar pelo segundo em que entra: «2.5 Pára!». Sem ficheiro de som, a legenda aparece na mesma.",
    }),
    quem: P.texto("", { grupo: "Legenda", rotulo: "Quem fala" }),
    corDeQuem: P.cor("#7ff3ff", { grupo: "Legenda", rotulo: "Cor do nome" }),
  };
  static sinais = ["acabou"];
  static recursos = (p) =>
    [p.ficheiro, ...String(p.variacoes ?? "").split("\n").map((s) => s.trim())].filter(Boolean);
  _escolherFicheiro() {
    const lista = [
      this.ficheiro,
      ...String(this.variacoes ?? "")
        .split("\n")
        .map((s) => s.trim()),
    ].filter(Boolean);
    if (!lista.length) return "";
    return lista[Math.floor(Math.random() * lista.length)];
  }
  _sortear(base, variacao, min) {
    if (!(variacao > 0)) return base;
    return Math.max(min, base + (Math.random() * 2 - 1) * variacao);
  }
  construir() {
    if (!this.editor && this.auto) this.tocar();
  }
  desconstruir() {
    this.parar(this.fundir);
  }
  async tocar() {
    this.parar();
    const vez = (this._vez = {});
    const som = this.naPausa ? this.jogo.som.menu : this.jogo.som;
    const arq = this._escolherFicheiro();
    const vol = this._sortear(this.volume, this.variacaoVolume, 0);
    const tom = this._sortear(this.tom, this.variacaoTom, 0.1);
    if (this.continua && this.canal === "musica" && arq)
      return som.musica(this.jogo.recursos.get(arq), {
        volume: vol,
        fundir: this.fundir || 1.5,
      });
    const ui = this.legenda || this.canal === "voz" ? await interfaceDaArvore(this.arvore) : null;
    if (this._vez !== vez || !this.arvore) return;
    if (this.canal === "voz") ui._usaVoz?.();
    const saida = arq ? som.entrada(this.canal) : null;
    const ctx = saida && som.ctx;
    if (!ctx) {
      if (this.legenda) this._falas = { ui, linhas: linhasDaLegenda(t(this.legenda)), passou: 0 };
      return;
    }
    const b = await som._descodificar(this.jogo.recursos.get(arq));
    if (this._vez !== vez || !this.arvore) return;
    const f = ctx.createBufferSource();
    const g = ctx.createGain();
    f.buffer = b;
    f.loop = this.ciclo;
    f.playbackRate.value = tom;
    g.gain.value = vol;
    if (this.fundir > 0) {
      g.gain.setValueAtTime(0, ctx.currentTime);
      g.gain.linearRampToValueAtTime(vol, ctx.currentTime + this.fundir);
    }
    if (this.espacial) {
      const p = (this._pan = ctx.createPanner());
      p.panningModel = "HRTF";
      p.distanceModel = "linear";
      p.refDistance = this.perto;
      p.maxDistance = Math.max(this.alcance, this.perto + 0.1);
      f.connect(p).connect(g);
      this.desenhar();
    } else f.connect(g);
    g.connect(saida);
    this._ganho = g;
    const voz = this.canal === "voz";
    if (voz) som._fala(1);
    f.onended = () => {
      g.disconnect();
      if (voz) som._fala(-1);
      if (this._fonte === f) {
        this._fonte = null;
        this._calar();
        this.emitir("acabou");
      }
    };
    f.start();
    this._fonte = f;
    if (this.legenda)
      this._falas = {
        ui,
        linhas: linhasDaLegenda(t(this.legenda), b.duration),
        ctx,
        inicio: ctx.currentTime,
        dura: b.duration,
      };
  }
  /** segundos: a desaparecer. */
  parar(segundos = 0) {
    this._vez = null;
    const f = this._fonte;
    this._fonte = this._pan = null;
    this._calar();
    if (f) desaparecer(f.context, f, this._ganho, segundos);
  }
  _calar() {
    const l = this._falas;
    this._falas = null;
    l?.ui._legendas?.tirar(this);
  }
  // a frase que se ouve agora: conta pelo relógio do som, que pára com a pausa
  _legendar(dt) {
    const l = this._falas;
    const s = l.ctx
      ? ((l.ctx.currentTime - l.inicio) * this.tom) % (this.ciclo ? l.dura : Infinity)
      : (l.passou += this.jogo.pausado ? 0 : dt);
    const a = l.linhas.find((x) => s >= x.em && s < x.ate) ?? null;
    if (a !== l.agora) {
      l.agora = a;
      if (a) l.ui.legenda?.(a.texto, { quem: this.quem, cor: this.corDeQuem, chave: this });
      else l.ui._legendas?.tirar(this);
    }
    if (!l.ctx && s > l.linhas.at(-1).ate) {
      this._calar();
      if (this.ciclo) this.tocar();
      else this.emitir("acabou");
    }
  }
  /** O que o editor desenha quando um som espacial está escolhido: anéis de volume cheio e alcance. */
  riscos() {
    if (!this.espacial) return [];
    const [cx, cy, cz] = this.mundo;
    const riscos = [];
    const anel = (r, cor) => {
      const seg = 24;
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * Math.PI * 2;
        const a1 = ((i + 1) / seg) * Math.PI * 2;
        riscos.push([
          [cx + Math.cos(a0) * r, cy, cz + Math.sin(a0) * r],
          [cx + Math.cos(a1) * r, cy, cz + Math.sin(a1) * r],
          cor,
        ]);
      }
    };
    anel(this.perto, "#54e08a");
    anel(Math.max(this.alcance, this.perto + 0.1), "#f5b841");
    return riscos;
  }
  _mudarLeve(nome) {
    if (
      nome === "fundir" ||
      nome === "corDeQuem" ||
      nome === "quem" ||
      nome === "variacaoVolume" ||
      nome === "variacaoTom" ||
      nome === "variacoes"
    )
      return true;
    if (nome !== "volume" && nome !== "tom") return false;
    if (this._fonte) {
      const p = nome === "volume" ? this._ganho.gain : this._fonte.playbackRate;
      p.cancelScheduledValues(0);
      p.value = this[nome];
    }
    return true;
  }
  get aTocar() {
    return !!(this._fonte || this._falas);
  }
  desenhar(dt = 0) {
    if (this._falas) this._legendar(dt);
    const p = this._pan;
    if (!p) return;
    const [x, y, z] = this.arvore.dividido?.ondeSeOuve(this.mundo) ?? this.mundo;
    const c = this.jogo.render.camara;
    const l = this._pan.context.listener;
    p.positionX.value = x;
    p.positionY.value = y;
    p.positionZ.value = z;
    const d = [0, 1, 2].map((i) => c.alvo[i] - c.pos[i]);
    const n = Math.hypot(...d) || 1;
    if (l.positionX) {
      l.positionX.value = c.pos[0];
      l.positionY.value = c.pos[1];
      l.positionZ.value = c.pos[2];
      l.forwardX.value = d[0] / n;
      l.forwardY.value = d[1] / n;
      l.forwardZ.value = d[2] / n;
    } else {
      l.setPosition(...c.pos);
      l.setOrientation(d[0] / n, d[1] / n, d[2] / n, 0, 1, 0);
    }
  }
}
