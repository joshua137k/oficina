// Nós que ligam corpos: dobradiças, calhas, rótulas, cordas e motores. E a mão que os agarra no jogo.
import { NoCena, No3D, P } from "./no3d.js";

const GRAU = Math.PI / 180;
const RODA = "dobradica";
const MEXE = new Set(["dobradica", "calha", "cilindrica"]);

export class Junta extends No3D {
  static descricao =
    "Liga dois corpos com física: dobradiça, calha, rótula, corda ou solda. Pode ter motor, limites, partir-se e copiar outra junta. O sítio do nó é o sítio da junta.";
  static props = {
    tipo: P.opcao("dobradica", ["dobradica", "calha", "rotula", "cilindrica", "soldada", "corda"], {
      grupo: "Junta",
    }),
    suporte: P.no({
      grupo: "Junta",
      dica: "O corpo que segura. Vazio: o corpo em que este nó está metido ou, se não houver, o mundo.",
    }),
    peca: P.no({
      grupo: "Junta",
      rotulo: "Peça",
      dica: "O corpo que se mexe. Vazio: o primeiro corpo dentro deste nó.",
    }),
    eixo: P.opcao("z", ["x", "y", "z"], {
      grupo: "Junta",
      dica: "Eixo do nó à volta do qual roda, ou ao longo do qual desliza.",
    }),
    chocam: P.sim(false, { grupo: "Junta", rotulo: "As duas peças chocam" }),
    ponta: P.vetor([0, 0, 0], {
      grupo: "Corda",
      unidade: "m",
      dica: "Onde a corda prende na peça, no espaço da peça.",
    }),
    comprimento: P.numero(0, {
      grupo: "Corda",
      min: 0,
      max: 1000,
      unidade: "m",
      dica: "0 usa a distância que há no início.",
    }),
    limitada: P.sim(false, { grupo: "Limites", rotulo: "Tem limites" }),
    minimo: P.numero(-90, {
      grupo: "Limites",
      passo: 1,
      rotulo: "Mínimo",
      dica: "Graus numa dobradiça, metros numa calha. O sítio inicial é 0.",
    }),
    maximo: P.numero(90, { grupo: "Limites", passo: 1, rotulo: "Máximo" }),
    motor: P.opcao("nenhum", ["nenhum", "posicao", "velocidade", "travao"], { grupo: "Motor" }),
    alvo: P.numero(0, {
      grupo: "Motor",
      passo: 1,
      dica: "Graus ou metros (posição), graus/s ou m/s (velocidade).",
    }),
    forca: P.numero(100, {
      grupo: "Motor",
      min: 0,
      max: 1e9,
      passo: 10,
      rotulo: "Força máxima",
      dica: "N·m numa dobradiça, N numa calha.",
    }),
    rigidez: P.numero(0, {
      grupo: "Motor",
      min: 0,
      max: 1e9,
      passo: 10,
      dica: "Só no motor de posição: N·m por radiano, ou N por metro. 0 escolhe pela força.",
    }),
    amortecimento: P.numero(0, {
      grupo: "Motor",
      min: 0,
      max: 1e9,
      passo: 1,
      dica: "0 escolhe pela rigidez.",
    }),
    copia: P.no({
      grupo: "Copiar",
      rotulo: "Copia a junta",
      dica: "Esta junta anda sempre a par da outra: garras, engrenagens, cremalheiras.",
    }),
    razao: P.numero(1, {
      grupo: "Copiar",
      rotulo: "Razão",
      dica: "Quanto anda por cada unidade da outra (graus ou metros). Negativa anda ao contrário.",
    }),
    desvio: P.numero(0, { grupo: "Copiar", passo: 1 }),
    parteCom: P.numero(0, {
      grupo: "Resistência",
      min: 0,
      max: 1e9,
      passo: 10,
      unidade: "N",
      rotulo: "Parte com",
      dica: "0 nunca parte.",
    }),
  };
  static sinais = ["partiu"];
  static marca = "junta";
  static leves = [
    ...No3D.leves,
    "motor",
    "alvo",
    "forca",
    "rigidez",
    "amortecimento",
    "limitada",
    "minimo",
    "maximo",
    "comprimento",
    "parteCom",
  ];

  construir() {
    this.junta = null;
    this.partida = false;
    this._motor = this._limite = "";
    this._copiada = this._corda = null;
  }
  desconstruir() {
    this.junta?.remover();
    this.junta = null;
  }

  get roda() {
    return this.tipo === RODA;
  }
  /** Os nós dos dois corpos: [suporte ou null (o mundo), peça ou null]. */
  corpos() {
    const corpo = (n) => (n?.constructor.fisico ? n : null);
    let s = null;
    if (this.suporte) s = corpo(this.obter(this.suporte));
    else for (let p = this.pai; p && !s; p = p.pai) s = corpo(p);
    return [
      s,
      this.peca
        ? corpo(this.obter(this.peca))
        : this.encontrar((n) => n !== this && n.constructor.fisico),
    ];
  }
  /** Graus (dobradiça) ou metros (calha, corda) a partir do sítio inicial. */
  get posicao() {
    const e = this.junta?.estado();
    return e ? (this.roda ? e.posicao / GRAU : e.posicao) : 0;
  }
  get velocidade() {
    const e = this.junta?.estado();
    return e ? (this.roda ? e.velocidade / GRAU : e.velocidade) : 0;
  }
  /** Força ou binário que o motor está a fazer. */
  get esforco() {
    return this.junta?.estado().motor ?? 0;
  }
  /** Força [x, y, z] em newtons e binário em N·m que a junta faz na peça, no mundo. */
  get reacao() {
    const e = this.junta?.estado();
    return { forca: e?.forca ?? [0, 0, 0], binario: e?.binario ?? [0, 0, 0] };
  }
  /** Solta as duas peças e emite «partiu». */
  partir() {
    if (!this.partida) {
      this.partida = true;
      this.desconstruir();
      this.emitir("partiu");
    }
    return this;
  }

  riscos() {
    const m = this.matriz;
    const p = this.mundo;
    const k = { x: 0, y: 4, z: 8 }[this.eixo];
    const l = Math.hypot(m[k], m[k + 1], m[k + 2]) || 1;
    const L = 0.6;
    const r = [];
    for (const c of this.corpos()) if (c) r.push([p, c.mundo, "#5ed0ff"]);
    if (MEXE.has(this.tipo))
      r.push([
        [0, 1, 2].map((i) => p[i] - (m[k + i] / l) * L),
        [0, 1, 2].map((i) => p[i] + (m[k + i] / l) * L),
        "#ffd84a",
      ]);
    return r;
  }

  _ligar() {
    const f = this.jogo.fisica;
    const [s, p] = this.corpos();
    if (!f?.junta || !p?.corpo || (this.suporte && !s) || (s && !s.corpo)) return false;
    const m = this.matriz;
    const k = { x: 0, y: 4, z: 8 }[this.eixo];
    const pm = p.matriz;
    const t = this.ponta;
    const ponta = [0, 1, 2].map(
      (i) => pm[i] * t[0] + pm[4 + i] * t[1] + pm[8 + i] * t[2] + pm[12 + i],
    );
    this.junta = f.junta({
      tipo: this.tipo,
      a: s?.corpo ?? null,
      b: p.corpo,
      ponto: [m[12], m[13], m[14]],
      eixo: [m[k], m[k + 1], m[k + 2]],
      ponto2: this.tipo === "corda" ? ponta : null,
      comprimento: this.comprimento || null,
      chocam: this.chocam,
    });
    this._nos = [s, p];
    this._motor = this._limite = "";
    this._copiada = null;
    this._corda = this.comprimento;
    return true;
  }

  atualizar() {
    if (this.partida || this.editor) return;
    if (this.junta && !this.junta.viva) this.junta = null; // um dos corpos saiu ou foi refeito
    if (!this.junta && !this._ligar()) return;
    const j = this.junta;
    const u = this.roda ? GRAU : 1;
    if (MEXE.has(this.tipo)) {
      const l = this.limitada ? this.minimo + "|" + this.maximo : "";
      if (l !== this._limite) {
        this._limite = l;
        l ? j.limites(this.minimo * u, this.maximo * u) : j.limites();
      }
      const copia = this.copia ? this.obter(this.copia) : null;
      if (copia?.junta && copia.junta !== this._copiada) {
        this._copiada = copia.junta;
        j.copiar(copia.junta, (this.razao * u) / (copia.roda ? GRAU : 1), this.desvio * u);
      }
      if (!this.copia) {
        const mo =
          this.motor +
          "|" +
          this.alvo +
          "|" +
          this.forca +
          "|" +
          this.rigidez +
          "|" +
          this.amortecimento;
        if (mo !== this._motor) {
          this._motor = mo;
          const o = {
            forca: this.forca,
            rigidez: this.rigidez || null,
            amortecimento: this.amortecimento || null,
          };
          if (this.motor === "nenhum") j.soltar();
          else
            j.motor(
              this.motor === "posicao"
                ? { ...o, posicao: this.alvo * u }
                : { ...o, velocidade: this.motor === "travao" ? 0 : this.alvo * u },
            );
        }
      }
    } else if (this.tipo === "corda" && this.comprimento !== this._corda && this.comprimento > 0)
      j.comprimento((this._corda = this.comprimento));
    if (this.parteCom > 0 && Math.hypot(...j.estado().forca) > this.parteCom) this.partir();
  }
}

export class MaoDoRato extends NoCena {
  static descricao =
    "Deixa agarrar e arrastar corpos com o rato ou o dedo durante o jogo. A roda do rato aproxima e afasta.";
  static props = {
    ligada: P.sim(true, { grupo: "Mão" }),
    forca: P.numero(0, {
      grupo: "Mão",
      min: 0,
      max: 1e9,
      passo: 10,
      unidade: "N",
      rotulo: "Força máxima",
      dica: "0 escolhe pela massa do corpo (20 vezes o peso).",
    }),
    alcance: P.numero(60, { grupo: "Mão", min: 0.5, max: 1000, unidade: "m" }),
  };
  static sinais = ["agarrou", "largou"];
  construir() {
    this.agarrado = null;
  }
  desconstruir() {
    this.largar();
  }
  /** Agarra o que estiver nesse ponto do ecrã. Devolve o nó, ou null. */
  agarrarEm(x, y) {
    const { fisica, render } = this.jogo;
    if (!fisica?.agarrar) return null;
    const r = render.raioDoEcra(x, y);
    const t = fisica.raio(r.origem, r.direcao, this.alcance);
    if (!t || !(t.corpo?.massa > 0)) return null;
    const p = r.origem.map((v, k) => v + r.direcao[k] * t.distancia);
    const mola = fisica.agarrar(t.corpo, p, this.forca ? { forca: this.forca } : {});
    if (!mola) return null;
    this._mola = mola;
    this._longe = t.distancia;
    this.agarrado = t.corpo.dados ?? t.corpo;
    this.arvore.maoOcupada = true;
    this.emitir("agarrou", this.agarrado);
    return this.agarrado;
  }
  largar() {
    if (!this._mola) return;
    this._mola.remover();
    this._mola = null;
    if (this.arvore) this.arvore.maoOcupada = false;
    const n = this.agarrado;
    this.agarrado = null;
    this.emitir("largou", n);
  }
  atualizar() {
    const i = this.jogo.input;
    const r = i.rato;
    const baixo = r.premido && !i.bloqueado;
    if (this._mola && (!baixo || !this.ligada || !this._mola.viva)) this.largar();
    if (!this._mola && this.ligada && r.clique && baixo) this.agarrarEm(r.x, r.y);
    if (!this._mola) return;
    this._longe = Math.max(0.5, Math.min(this.alcance, this._longe * (1 - 0.08 * r.roda)));
    const c = this.jogo.render.raioDoEcra(r.x, r.y);
    this._mola.puxar(...c.origem.map((v, k) => v + c.direcao[k] * this._longe));
  }
}
