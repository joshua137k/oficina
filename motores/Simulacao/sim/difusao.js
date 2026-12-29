// Difusão em duas direções, com ou sem química: ∂C/∂t = ∇²Φ(C). Com Φ = D·C é a segunda lei de Fick.
// Volumes finitos: o que sai de uma célula entra na vizinha, por isso a quantidade total conserva-se.

/** Função dada por uma tabela com x crescente; fora da tabela fica o valor da ponta. */
export function tabela(xs, ys) {
  const n = xs.length;
  for (let i = 1; i < n; i++) if (!(xs[i] > xs[i - 1])) throw new Error(`tabela: x tem de crescer sempre (posição ${i})`);
  return (x) => {
    if (!(x > xs[0])) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let a = 0, b = n - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (xs[m] <= x) a = m; else b = m; }
    return ys[a] + ((ys[b] - ys[a]) * (x - xs[a])) / (xs[b] - xs[a]);
  };
}

/**
 * Um canal de comprimento Lx (em x) e largura Ly (em y), em nx × ny células.
 * fluxo: Φ(C). dMax: o maior dΦ/dC, que limita o passo de tempo.
 * esquerda e direita: null (parede) ou uma função (y, t) com a concentração imposta. Em y há paredes, ou volta ao princípio com periodico.
 */
export class Difusao2D {
  constructor({ Lx, Ly = 1, nx, ny = 1, fluxo, dMax, esquerda = null, direita = null, periodico = false }) {
    if (!(nx >= 2) || !(ny >= 1) || !(dMax > 0)) throw new Error("Difusao2D: faltam nx, ny ou dMax");
    Object.assign(this, { Lx, Ly, nx, ny, fluxo, dMax, esquerda, direita, periodico });
    this.dx = Lx / nx; this.dy = Ly / ny; this.t = 0;
    this.C = new Float64Array(nx * ny); this._f = new Float64Array(nx * ny); this._d = new Float64Array(nx * ny);
  }
  x(i) { return (i + 0.5) * this.dx; }
  y(j) { return (j + 0.5) * this.dy; }
  por(f) { for (let i = 0; i < this.nx; i++) for (let j = 0; j < this.ny; j++) this.C[i * this.ny + j] = f(this.x(i), this.y(j)); return this; }
  /** Passo máximo estável do Euler explícito, com 20 % de folga. */
  get passoMaximo() { return 0.8 / (2 * this.dMax * (1 / this.dx ** 2 + (this.ny > 1 ? 1 / this.dy ** 2 : 0))); }
  /** Quantidade total: ∫C dx dy. */
  get total() { let s = 0; for (const c of this.C) s += c; return s * this.dx * this.dy; }
  /** Concentração em (x, y), por interpolação entre os centros das células. */
  em(x, y = this.Ly / 2) {
    const l = (v, n) => { const a = Math.max(0, Math.min(n - 1, v)), i = Math.min(Math.max(0, n - 2), Math.floor(a)); return [i, Math.min(n - 1, i + 1), a - i]; };
    const [i, k, u] = l(x / this.dx - 0.5, this.nx), [j, m, w] = l(y / this.dy - 0.5, this.ny), C = this.C, n = this.ny;
    return (C[i * n + j] * (1 - w) + C[i * n + m] * w) * (1 - u) + (C[k * n + j] * (1 - w) + C[k * n + m] * w) * u;
  }
  passo(dt) {
    const { nx, ny, C, _f: f, _d: d, fluxo } = this, ax = 1 / this.dx ** 2, ay = 1 / this.dy ** 2;
    for (let k = 0; k < C.length; k++) f[k] = fluxo(C[k]);
    d.fill(0);
    for (let i = 0; i < nx - 1; i++) for (let j = 0; j < ny; j++) { const k = i * ny + j, q = (f[k + ny] - f[k]) * ax; d[k] += q; d[k + ny] -= q; }
    if (ny > 1) for (let i = 0; i < nx; i++) {
      for (let j = 0; j < ny - 1; j++) { const k = i * ny + j, q = (f[k + 1] - f[k]) * ay; d[k] += q; d[k + 1] -= q; }
      if (this.periodico) { const a = i * ny, b = a + ny - 1, q = (f[a] - f[b]) * ay; d[b] += q; d[a] -= q; }
    }
    // concentração imposta na face, a meia célula do centro
    if (this.esquerda) for (let j = 0; j < ny; j++) d[j] += 2 * ax * (fluxo(this.esquerda(this.y(j), this.t)) - f[j]);
    if (this.direita) for (let j = 0; j < ny; j++) { const k = (nx - 1) * ny + j; d[k] += 2 * ax * (fluxo(this.direita(this.y(j), this.t)) - f[k]); }
    let soma = 0;
    for (let k = 0; k < C.length; k++) soma += C[k] += dt * d[k];
    this.t += dt;
    if (!Number.isFinite(soma)) throw new Error(`Difusao2D: o cálculo rebentou em t = ${this.t}. O passo é grande demais, ou dMax (${this.dMax}) é menor do que o maior dΦ/dC.`);
  }
}
