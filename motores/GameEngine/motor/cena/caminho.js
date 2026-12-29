// Caminho3D e SeguirCaminho: curvas 3D (Catmull-Rom ou linear) e um nó que anda por elas.
import { No3D, P } from "./no3d.js";

/** @param {number} a @param {number} b @param {number} t */
const lerp = (a, b, t) => a + (b - a) * t;

/** Catmull-Rom entre p1 e p2 usando p0 e p3 como controlo. */
function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [0, 1, 2].map(
    (k) =>
      0.5 *
      (2 * p1[k] +
        (-p0[k] + p2[k]) * t +
        (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 +
        (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3),
  );
}

/** Parse de pontos em texto JSON ou uma linha por ponto ("x, y, z"). */
function lerPontos(texto) {
  if (!texto) return [];
  if (Array.isArray(texto)) return texto;
  const s = String(texto).trim();
  if (s.startsWith("[")) {
    try {
      const l = JSON.parse(s);
      if (Array.isArray(l))
        return l
          .filter((p) => Array.isArray(p) && p.length >= 3)
          .map((p) => [Number(p[0]) || 0, Number(p[1]) || 0, Number(p[2]) || 0]);
    } catch {
      /* tenta linha a linha */
    }
  }
  return s
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.split(/[,;\s]+/).map(Number))
    .filter((p) => p.length >= 3 && p.every(Number.isFinite))
    .map((p) => [p[0], p[1], p[2]]);
}

export class Caminho3D extends No3D {
  static descricao =
    "Um caminho 3D por pontos (como o Path3D do Godot). Bom para câmaras, patrulhas, comboios ou rios.";
  static marca = "caminho";
  static props = {
    pontos: P.texto("0, 0, 0\n5, 0, 0\n5, 0, 5\n0, 0, 5", {
      grupo: "Caminho",
      linhas: 4,
      dica: "Um ponto «x, y, z» por linha (ou JSON [[x,y,z], ...]).",
    }),
    fechado: P.sim(false, { grupo: "Caminho", rotulo: "Fechado (loop)" }),
    suave: P.sim(true, { grupo: "Caminho", rotulo: "Curva suave (Catmull-Rom)" }),
  };

  construir() {
    this._cache = null;
  }

  _mudarLeve(nome) {
    if (["pontos", "fechado", "suave"].includes(nome)) {
      this._cache = null;
      return true;
    }
    return false;
  }

  /** @returns {[number, number, number][]} */
  listaDePontos() {
    if (!this._cache) this._cache = lerPontos(this.pontos);
    return this._cache;
  }

  /** Ponto local na curva para t entre 0 e 1. */
  amostrar(t) {
    const pts = this.listaDePontos();
    const n = pts.length;
    if (!n) return [0, 0, 0];
    if (n === 1) return [...pts[0]];
    const segs = this.fechado ? n : n - 1;
    const u = this.fechado ? ((t % 1) + 1) % 1 : Math.max(0, Math.min(1, t));
    const f = u * segs;
    const i = Math.min(segs - 1, Math.floor(f));
    const local = f - i;
    const at = (idx) => {
      if (this.fechado) return pts[((idx % n) + n) % n];
      return pts[Math.max(0, Math.min(n - 1, idx))];
    };
    const p1 = at(i);
    const p2 = at(i + 1);
    if (!this.suave) return [lerp(p1[0], p2[0], local), lerp(p1[1], p2[1], local), lerp(p1[2], p2[2], local)];
    return catmull(at(i - 1), p1, p2, at(i + 2), local);
  }

  /** Direção unitária local da curva em t. */
  tangente(t) {
    const e = 0.002;
    const a = this.amostrar(t - e);
    const b = this.amostrar(t + e);
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const l = Math.hypot(dx, dy, dz) || 1;
    return [dx / l, dy / l, dz / l];
  }

  /** Comprimento aproximado da curva em metros. */
  comprimento(amostras = 64) {
    const pts = this.listaDePontos();
    if (pts.length < 2) return 0;
    let total = 0;
    let ant = this.amostrar(0);
    for (let i = 1; i <= amostras; i++) {
      const p = this.amostrar(i / amostras);
      total += Math.hypot(p[0] - ant[0], p[1] - ant[1], p[2] - ant[2]);
      ant = p;
    }
    return total;
  }

  /** Devolve o t mais próximo (0..1) de um ponto local. */
  pontoMaisProximo(ponto, amostras = 48) {
    let melhorT = 0;
    let melhorD = Infinity;
    for (let i = 0; i <= amostras; i++) {
      const t = i / amostras;
      const p = this.amostrar(t);
      const d = (p[0] - ponto[0]) ** 2 + (p[1] - ponto[1]) ** 2 + (p[2] - ponto[2]) ** 2;
      if (d < melhorD) {
        melhorD = d;
        melhorT = t;
      }
    }
    return melhorT;
  }

  /** Desenha a curva no editor quando o nó está selecionado. */
  riscos() {
    const pts = this.listaDePontos();
    if (pts.length < 2) return [];
    const m = this.matriz;
    const mundo = ([x, y, z]) => [
      m[0] * x + m[4] * y + m[8] * z + m[12],
      m[1] * x + m[5] * y + m[9] * z + m[13],
      m[2] * x + m[6] * y + m[10] * z + m[14],
    ];
    const segs = Math.max(16, pts.length * 8);
    const riscos = [];
    let ant = mundo(this.amostrar(0));
    for (let i = 1; i <= segs; i++) {
      const p = mundo(this.amostrar(i / segs));
      riscos.push([ant, p, "#7ff3ff"]);
      ant = p;
    }
    return riscos;
  }
}

export class SeguirCaminho extends No3D {
  static descricao =
    "Move este nó (e os filhos) ao longo do Caminho3D pai (como o PathFollow3D do Godot).";
  static marca = "caminho";
  static props = {
    progresso: P.numero(0, { grupo: "Caminho", min: 0, max: 1, passo: 0.01 }),
    velocidade: P.numero(2, {
      grupo: "Caminho",
      min: -100,
      max: 100,
      passo: 0.1,
      unidade: "m/s",
    }),
    ciclo: P.sim(true, { grupo: "Caminho", rotulo: "Repetir" }),
    vaiEVolta: P.sim(false, { grupo: "Caminho", rotulo: "Vai e volta" }),
    orientar: P.sim(true, { grupo: "Caminho", rotulo: "Virar na direção do caminho" }),
    ligado: P.sim(true, { grupo: "Caminho" }),
  };
  static sinais = ["chegou"];

  construir() {
    this._sentido = 1;
    this._aplicar();
  }

  _aplicar() {
    const cam = this.pai;
    if (!(cam instanceof Caminho3D)) return;
    const p = cam.amostrar(this.progresso);
    this.pos = p;
    if (this.orientar) {
      const d = cam.tangente(this.progresso);
      const yaw = Math.atan2(d[0], d[2]);
      this.rot = [0, yaw, 0];
    }
  }

  atualizar(dt) {
    if (this.editor || !this.ligado) return;
    const cam = this.pai;
    if (!(cam instanceof Caminho3D)) return;
    const comp = cam.comprimento();
    if (!(comp > 0)) return;
    let t = this.progresso + (this.velocidade * this._sentido * dt) / comp;
    if (t > 1 || t < 0) {
      if (this.vaiEVolta) {
        this._sentido *= -1;
        t = t > 1 ? 2 - t : -t;
        this.emitir("chegou", this._sentido < 0 ? 1 : 0);
      } else if (this.ciclo) {
        t = ((t % 1) + 1) % 1;
        this.emitir("chegou", this.velocidade >= 0 ? 1 : 0);
      } else {
        t = Math.max(0, Math.min(1, t));
        this.ligado = false;
        this.emitir("chegou", t);
      }
    }
    this.progresso = t;
    this._aplicar();
  }
}
