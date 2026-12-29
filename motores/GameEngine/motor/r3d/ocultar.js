// Corte do que está tapado: antes de desenhar, põe as paredes num mapa de profundidade pequeno, feito pelo processador,
// e pergunta-lhe o que fica todo atrás delas. É do próprio fotograma: não há atraso, nada pisca nem aparece tarde.
// Na dúvida, desenha: um objeto só é cortado quando todas as células que toca estão cheias de parede, mais perto do que ele.
// Cada célula guarda uma máscara de 8 × 4 pontos: uma fresta de meio píxel entre duas paredes conta como aberta.

export class Ocultar {
  constructor(largura = 320, altura = 180) {
    this.l = largura;
    this.a = altura;
    this.z = new Float32Array(largura * altura); // 1/distância da parede que enche a célula (0 = aberta)
    this.mk = new Int32Array(largura * altura); // os pontos já tapados de uma célula por encher
    this.mz = new Float32Array(largura * altura); // e a mais longe das paredes que os tapam
    this.e = new Float64Array(4);
    this.d = new Float64Array(4);
    this.l8 = Math.ceil(largura / 8);
    this.a8 = Math.ceil(altura / 8);
    this.z8 = new Float32Array(this.l8 * this.a8); // a parede mais longe em cada quadrado de 8 × 8
    this.v = new Float32Array(24);
    this.p = new Float32Array(4096);
    this.m = new Float64Array(16);
    this.triangulos = 0;
  }

  /** vista: matriz da câmara. px, py: a escala da projeção. perto: a distância mínima. */
  comecar(vista, px, py, perto) {
    this.V = vista;
    this.sx = px;
    this.sy = py;
    this.perto = perto;
    this.z.fill(0);
    this.mk.fill(0);
    this.triangulos = 0;
  }

  /**
   * Uma parede: posições, índices, t = [x, y, z, _, quaternião] e e = [escala x, y, z] a partir de `o`.
   * @param {Float32Array} pos
   * @param {Uint16Array|Uint32Array|null} ind
   * @param {Float32Array} t
   * @param {Float32Array} e
   * @param {number} [o]
   * @param {boolean} [duasFaces]
   * @param {number} [prazo] Instante (performance.now) em que deve parar para não causar soluços.
   * @returns {boolean} false se parou por passar o prazo.
   */
  parede(pos, ind, t, e, o = 0, duasFaces = false, prazo = 0) {
    const V = this.V;
    const m = this.m;
    const x = t[o + 4];
    const y = t[o + 5];
    const z = t[o + 6];
    const w = t[o + 7];
    const a = e[o];
    const b = e[o + 1];
    const c = e[o + 2];
    // objeto -> câmara, com X e Y já na escala do mapa e a distância em vez de Z
    const ex = [(1 - 2 * (y * y + z * z)) * a, 2 * (x * y + w * z) * a, 2 * (x * z - w * y) * a];
    const ey = [2 * (x * y - w * z) * b, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z + w * x) * b];
    const ez = [2 * (x * z + w * y) * c, 2 * (y * z - w * x) * c, (1 - 2 * (x * x + y * y)) * c];
    const mx = (this.sx * this.l) / 2;
    const my = (this.sy * this.a) / 2;
    for (let k = 0; k < 3; k++) {
      const s = k === 0 ? mx : k === 1 ? my : -1;
      m[k] = s * (V[k] * ex[0] + V[4 + k] * ex[1] + V[8 + k] * ex[2]);
      m[3 + k] = s * (V[k] * ey[0] + V[4 + k] * ey[1] + V[8 + k] * ey[2]);
      m[6 + k] = s * (V[k] * ez[0] + V[4 + k] * ez[1] + V[8 + k] * ez[2]);
      m[9 + k] = s * (V[k] * t[o] + V[4 + k] * t[o + 1] + V[8 + k] * t[o + 2] + V[12 + k]);
    }
    const n = pos.length;
    if (this.p.length < n) this.p = new Float32Array(n * 2);
    const p = this.p;
    for (let i = 0; i < n; i += 3) {
      const X = pos[i];
      const Y = pos[i + 1];
      const Z = pos[i + 2];
      p[i] = m[0] * X + m[3] * Y + m[6] * Z + m[9];
      p[i + 1] = m[1] * X + m[4] * Y + m[7] * Z + m[10];
      p[i + 2] = m[2] * X + m[5] * Y + m[8] * Z + m[11];
    }
    const total = ind ? ind.length : n / 3;
    const perto = this.perto;
    for (let i = 0; i < total; i += 3) {
      if (prazo && (i & 192) === 0 && i > 0 && performance.now() > prazo) {
        this.triangulos += i / 3;
        return false;
      }
      const A = (ind ? ind[i] : i) * 3;
      const B = (ind ? ind[i + 1] : i + 1) * 3;
      const C = (ind ? ind[i + 2] : i + 2) * 3;
      const za = p[A + 2];
      const zb = p[B + 2];
      const zc = p[C + 2];
      const da = za >= perto;
      const db = zb >= perto;
      const dc = zc >= perto;
      if (da && db && dc)
        this._triangulo(p[A], p[A + 1], za, p[B], p[B + 1], zb, p[C], p[C + 1], zc, duasFaces);
      else if (da || db || dc) this._cortar(A, B, C, duasFaces);
    }
    this.triangulos += total / 3;
    return true;
  }

  // um triângulo que atravessa o plano de perto: fica a parte de lá
  _cortar(A, B, C, duas) {
    const p = this.p;
    const v = this.v;
    const perto = this.perto;
    const l = [A, B, C];
    let n = 0;
    for (let i = 0; i < 3; i++) {
      const a = l[i];
      const b = l[(i + 1) % 3];
      const za = p[a + 2];
      const zb = p[b + 2];
      if (za >= perto) {
        v[n++] = p[a];
        v[n++] = p[a + 1];
        v[n++] = za;
      }
      if (za >= perto !== zb >= perto) {
        const k = (perto - za) / (zb - za);
        v[n++] = p[a] + (p[b] - p[a]) * k;
        v[n++] = p[a + 1] + (p[b + 1] - p[a + 1]) * k;
        v[n++] = perto;
      }
    }
    for (let i = 3; i + 5 < n; i += 3)
      this._triangulo(
        v[0],
        v[1],
        v[2],
        v[i],
        v[i + 1],
        v[i + 2],
        v[i + 3],
        v[i + 4],
        v[i + 5],
        duas,
      );
  }

  _triangulo(ax, ay, az, bx, by, bz, cx, cy, cz, duas) {
    const L = this.l;
    const H = this.a;
    const mx = L / 2;
    const my = H / 2;
    let ia = 1 / az;
    let ib = 1 / bz;
    let ic = 1 / cz;
    ax = ax * ia + mx;
    ay = ay * ia + my;
    bx = bx * ib + mx;
    by = by * ib + my;
    cx = cx * ic + mx;
    cy = cy * ic + my;
    let area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (area < 0) {
      if (!duas) return; // de costas: a placa gráfica também não a desenha
      let q = bx;
      bx = cx;
      cx = q;
      q = by;
      by = cy;
      cy = q;
      q = ib;
      ib = ic;
      ic = q;
      area = -area;
    }
    if (!(area > 1e-6)) return;
    const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy)));
    const y1 = Math.min(H - 1, Math.floor(Math.max(ay, by, cy)));
    if (y1 < y0 || Math.max(ax, bx, cx) < 0 || Math.min(ax, bx, cx) > L) return;
    // 1/distância é um plano no ecrã; em cada célula conta o ponto mais longe dela
    const gx = ((ib - ia) * (cy - ay) - (ic - ia) * (by - ay)) / area;
    const gy = ((ic - ia) * (bx - ax) - (ib - ia) * (cx - ax)) / area;
    const base = ia - gx * ax - gy * ay - 0.5 * (Math.abs(gx) + Math.abs(gy));
    const z = this.z;
    const mk = this.mk;
    const mz = this.mz;
    const E = this.e;
    const D = this.d;
    // cada lado: x = p + s * y, e de que lado fica o triângulo (1 = à esquerda do lado, -1 = à direita, 0 = lado deitado)
    const da = by - ay;
    const db = cy - by;
    const dc = ay - cy;
    const sa = da ? (bx - ax) / da : 0;
    const sb = db ? (cx - bx) / db : 0;
    const sc = dc ? (ax - cx) / dc : 0;
    const pa = ax - sa * ay;
    const pb = bx - sb * by;
    const pc = cx - sc * cy;
    const cima = Math.max(ay, by, cy);
    const baixo = Math.min(ay, by, cy);
    for (let y = y0; y <= y1; y++) {
      let foraE = L * 8;
      let foraD = -1;
      let dentroE = 0;
      let dentroD = L * 8 - 1;
      for (let k = 0; k < 4; k++) {
        const Y = y + 0.125 + k * 0.25;
        let e = 0;
        let d = L;
        let x;
        if (Y < baixo || Y > cima) d = -1;
        else {
          if (da > 0) {
            x = pa + sa * Y;
            if (x < d) d = x;
          } else if (da < 0) {
            x = pa + sa * Y;
            if (x > e) e = x;
          }
          if (db > 0) {
            x = pb + sb * Y;
            if (x < d) d = x;
          } else if (db < 0) {
            x = pb + sb * Y;
            if (x > e) e = x;
          }
          if (dc > 0) {
            x = pc + sc * Y;
            if (x < d) d = x;
          } else if (dc < 0) {
            x = pc + sc * Y;
            if (x > e) e = x;
          }
        }
        // do primeiro ao último ponto tapado nesta linha de pontos (8 por célula)
        const p = (E[k] = Math.max(0, Math.ceil(e * 8 - 0.5)));
        const q = (D[k] = Math.min(L * 8 - 1, Math.floor(d * 8 - 0.5)));
        if (q >= p) {
          if (p < foraE) foraE = p;
          if (q > foraD) foraD = q;
        }
        if (p > dentroE) dentroE = p;
        if (q < dentroD) dentroD = q;
      }
      if (foraD < foraE) continue;
      const x0 = foraE >> 3;
      const x1 = foraD >> 3;
      const c0 = (dentroE + 7) >> 3;
      const c1 = ((dentroD + 1) >> 3) - 1;
      let v = base + gy * (y + 0.5) + gx * (x0 + 0.5);
      for (let x = x0, i = y * L + x0; x <= x1; x++, i++, v += gx) {
        if (!(v > z[i])) continue;
        if (x >= c0 && x <= c1) {
          z[i] = v;
          continue;
        }
        let m = 0;
        for (let k = 0; k < 4; k++) {
          const p = Math.max(E[k] - x * 8, 0);
          const q = Math.min(D[k] - x * 8, 7);
          if (q >= p) m |= ((0xff >> (7 - q)) & (0xff << p) & 0xff) << (k * 8);
        }
        if (!m) continue;
        const antes = mk[i];
        const pior = antes && mz[i] < v ? mz[i] : v;
        if ((m | antes) === -1) {
          if (pior > z[i]) z[i] = pior;
          mk[i] = 0;
        } else {
          mk[i] = m | antes;
          mz[i] = pior;
        }
      }
    }
  }

  /** Depois das paredes: prepara o mapa grosso. */
  acabar() {
    const { l, a, l8, a8, z, z8 } = this;
    for (let Y = 0; Y < a8; Y++)
      for (let X = 0; X < l8; X++) {
        let m = Infinity;
        const y1 = Math.min(a, Y * 8 + 8);
        const x1 = Math.min(l, X * 8 + 8);
        for (let y = Y * 8; y < y1 && m > 0; y++)
          for (let i = y * l + X * 8, f = y * l + x1; i < f; i++) if (z[i] < m) m = z[i];
        z8[Y * l8 + X] = m;
      }
  }

  /** Esta bola está toda atrás de paredes? */
  tapada(x, y, z, r) {
    const V = this.V;
    const X = V[0] * x + V[4] * y + V[8] * z + V[12];
    const Y = V[1] * x + V[5] * y + V[9] * z + V[13];
    const Z = -(V[2] * x + V[6] * y + V[10] * z + V[14]);
    const frente = Z - r;
    if (!(frente > this.perto)) return false;
    const d = 1 / frente;
    const mx = (this.sx * this.l) / 2;
    const my = (this.sy * this.a) / 2;
    // saída rápida exata: se o próprio centro da bola no ecrã não está tapado, a bola inteira não pode estar
    const cx = Math.floor((X / Z) * mx + this.l * 0.5);
    const cy = Math.floor((Y / Z) * my + this.a * 0.5);
    if (cx >= 0 && cx < this.l && cy >= 0 && cy < this.a && !(this.z[cy * this.l + cx] > d))
      return false;
    // os limites exatos da bola no ecrã
    const tx = Math.sqrt(X * X + Z * Z - r * r);
    const ty = Math.sqrt(Y * Y + Z * Z - r * r);
    const x0 = Math.max(0, Math.floor(((X * tx - Z * r) / (Z * tx + X * r)) * mx + this.l / 2));
    const x1 = Math.min(
      this.l - 1,
      Math.floor(((X * tx + Z * r) / (Z * tx - X * r)) * mx + this.l / 2),
    );
    const y0 = Math.max(0, Math.floor(((Y * ty - Z * r) / (Z * ty + Y * r)) * my + this.a / 2));
    const y1 = Math.min(
      this.a - 1,
      Math.floor(((Y * ty + Z * r) / (Z * ty - Y * r)) * my + this.a / 2),
    );
    if (x1 < x0 || y1 < y0) return false; // fora do ecrã: isso é com o corte da câmara
    const l = this.l;
    const l8 = this.l8;
    const zz = this.z;
    const z8 = this.z8;
    for (let Q = y0 >> 3; Q <= y1 >> 3; Q++)
      for (let P = x0 >> 3; P <= x1 >> 3; P++) {
        if (z8[Q * l8 + P] > d) continue;
        // o quadrado grosso não chega: vê célula a célula a parte que interessa
        const a = Math.max(y0, Q * 8);
        const b = Math.min(y1, Q * 8 + 7);
        const e = Math.max(x0, P * 8);
        const f = Math.min(x1, P * 8 + 7);
        for (let q = a; q <= b; q++)
          for (let i = q * l + e, fim = q * l + f; i <= fim; i++) if (!(zz[i] > d)) return false;
      }
    return true;
  }
}
