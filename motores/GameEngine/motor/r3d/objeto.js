// Um objeto no desenho: onde está, que tamanho tem, a cor e se se vê. E o tamanho de uma malha.
import { quatEixo, quatEuler, quatMultiplicar, corLinear } from "../core/mat.js";

/**
 * Uma cópia de uma malha com um material. Todas as cópias iguais são desenhadas numa só chamada.
 * t = [x, y, z, 1, qx, qy, qz, qw]   e = [sx, sy, sz, emissivo, r, g, b, alfa]
 */
export class Objeto {
  constructor(desenho, lote) {
    this.desenho = desenho;
    this._lote = lote;
    this._i = -1;
    this.t = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1]);
    this.e = new Float32Array([1, 1, 1, 0, 1, 1, 1, 1]);
    this._ossos = null;
    /** @type {Float32Array | null} As formas a mexer nesta cópia (ver formas.js). */
    this._formas = null;
    this._segue = null;
    this._junto = null; // o lugar dele numa malha grande (cena/juntar.js)
    this.vivo = true;
  }
  get x() {
    return this.t[0];
  }
  get y() {
    return this.t[1];
  }
  get z() {
    return this.t[2];
  }

  pos(x, y, z) {
    this.t[0] = x;
    this.t[1] = y;
    this.t[2] = z;
    return this._escrever();
  }
  /** Ângulos em radianos à volta de X, Y e Z. */
  rodar(x, y, z) {
    quatEuler(x, y, z, (this._q ||= [0, 0, 0, 1]));
    this.t.set(this._q, 4);
    return this._escrever();
  }
  /** Quaternião [x, y, z, w]. */
  rotacao(q) {
    this.t.set(q, 4);
    return this._escrever();
  }
  /** Define a rotação à volta de um eixo [x, y, z] por um ângulo em radianos. */
  rodarEixo(eixo, angulo) {
    quatEixo(eixo, angulo, (this._q ||= [0, 0, 0, 1]));
    this.t.set(this._q, 4);
    return this._escrever();
  }
  /** Roda mais um ângulo (em radianos) à volta de um eixo [x, y, z] (mundo, ou local se local=true). */
  girarEixo(eixo, angulo, local = false) {
    const passo = quatEixo(eixo, angulo, (this._q ||= [0, 0, 0, 1]));
    const atual = [this.t[4], this.t[5], this.t[6], this.t[7]];
    const fim = local ? quatMultiplicar(atual, atual, passo) : quatMultiplicar(atual, passo, atual);
    const l = Math.hypot(fim[0], fim[1], fim[2], fim[3]) || 1;
    this.t[4] = fim[0] / l;
    this.t[5] = fim[1] / l;
    this.t[6] = fim[2] / l;
    this.t[7] = fim[3] / l;
    return this._escrever();
  }
  escala(x, y = x, z = x) {
    this.e[0] = x;
    this.e[1] = y;
    this.e[2] = z;
    return this._escrever();
  }
  cor(c, alfa = 1) {
    const l = corLinear(c, (this._c ||= [0, 0, 0]));
    this.e[4] = l[0];
    this.e[5] = l[1];
    this.e[6] = l[2];
    this.e[7] = alfa;
    return this._escrever();
  }
  /** Como cor(), mas com valores já em espaço linear (sem conversão; útil em partículas). */
  corLinear(r, g, b, alfa = 1) {
    this.e[4] = r;
    this.e[5] = g;
    this.e[6] = b;
    this.e[7] = alfa;
    return this._escrever();
  }
  emissivo(v) {
    this.e[3] = v;
    return this._escrever();
  }

  get visivel() {
    return this._i >= 0 || (this._junto !== null && !this._junto.escondida);
  }
  set visivel(v) {
    if (!this.vivo || v === this.visivel) return;
    if (this._junto) return this._junto.grupo.esconder(this, !v);
    // a malha ou o material foram libertados com ele escondido
    if (this._lote.morto) {
      this.vivo = false;
      return;
    }
    if (v) this._lote.juntar(this);
    else this._lote.tirar(this);
  }
  /** Regista este objeto no seu lote de desenho (se ainda não estiver lá). */
  juntarAoLote() {
    if (this.vivo && !this._lote.morto) this._lote.juntar(this);
    return this;
  }

  /**
   * Acompanha um corpo da física (posição e rotação interpoladas, copiadas sem alocar).
   * deslocamento: somado à posição. rodar: false para ignorar a rotação do corpo.
   */
  seguir(corpo, { deslocamento = null, rodar = true } = {}) {
    this._segue = corpo ? { corpo, d: deslocamento, rodar } : null;
    if (corpo) this.desenho._seguem.add(this);
    else this.desenho._seguem.delete(this);
    return this;
  }

  _acompanhar() {
    const s = this._segue;
    const c = s.corpo;
    if (!c.vivo) return;
    const v = c.mundo._vista();
    const o = c.id * 8;
    const t = this.t;
    t[0] = v[o];
    t[1] = v[o + 1];
    t[2] = v[o + 2];
    if (s.d) {
      t[0] += s.d[0];
      t[1] += s.d[1];
      t[2] += s.d[2];
    }
    if (s.rodar) {
      t[4] = v[o + 4];
      t[5] = v[o + 5];
      t[6] = v[o + 6];
      t[7] = v[o + 7];
    }
    this._escrever();
  }

  _escrever() {
    const e = this.e;
    const l = this._lote;
    if (e[0] * e[1] * e[2] < 0 !== l.espelhado && l.trocaLado && !this._niveis && !l.morto)
      this._trocarLado();
    if (this._i >= 0) this._lote.escrever(this);
    else if (this._junto) this._junto.grupo.mexeu(this);
    return this;
  }

  // uma escala negativa espelha a peça e troca o lado das faces: passa para o grupo das espelhadas (ou volta)
  _trocarLado() {
    this._mudarDeLote(this.desenho._outroLado(this._lote));
  }
  _mudarDeLote(novo) {
    const velho = this._lote;
    const dentro = this._i >= 0;
    if (dentro) velho.tirar(this);
    velho.usos--;
    novo.usos++;
    this._lote = novo;
    if (dentro) novo.juntar(this);
  }

  remover() {
    if (!this.vivo) return;
    this._junto?.grupo.soltar(this, false);
    this.visivel = false;
    this.vivo = false;
    this.desenho._seguem.delete(this);
    this.desenho._usar(this, -1);
  }
}

// distância do vértice mais afastado à origem da malha (calculada uma vez por malha)
export function raioDe(malha) {
  if (malha.raioOrigem === undefined) {
    const p = malha.geo.posicao;
    let m = 0;
    for (let i = 0; i < p.length; i += 3)
      m = Math.max(m, p[i] * p[i] + p[i + 1] * p[i + 1] + p[i + 2] * p[i + 2]);
    malha.raioOrigem = Math.sqrt(m);
  }
  return malha.raioOrigem;
}

// esfera justa à volta da malha: [x, y, z, raio] no espaço dela (calculada uma vez por malha)
export function bolaDe(malha) {
  if (!malha.bola) {
    const p = malha.geo.posicao;
    const c = caixaDe(malha);
    const x = (c[0] + c[3]) / 2;
    const y = (c[1] + c[4]) / 2;
    const z = (c[2] + c[5]) / 2;
    let m = 0;
    for (let i = 0; i < p.length; i += 3)
      m = Math.max(m, (p[i] - x) ** 2 + (p[i + 1] - y) ** 2 + (p[i + 2] - z) ** 2);
    malha.bola = [x, y, z, Math.sqrt(m)];
  }
  return malha.bola;
}

// caixa à volta da malha, no espaço dela (calculada uma vez por malha)
export function caixaDe(malha) {
  if (!malha.caixa) {
    const p = malha.geo.posicao;
    const c = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i++) {
      const k = i % 3;
      if (p[i] < c[k]) c[k] = p[i];
      if (p[i] > c[k + 3]) c[k + 3] = p[i];
    }
    malha.caixa = c;
  }
  return malha.caixa;
}
