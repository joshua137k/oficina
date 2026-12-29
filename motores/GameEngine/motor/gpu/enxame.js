// O movimento de uma multidão: cada um vai para o alvo (pelo mapa, se o houver) sem passar por cima dos outros nem das paredes.
// Há duas versões da mesma conta: na placa gráfica (WebGPU) e no processador. Quem usa não nota a diferença, só a rapidez.
//
// Listas, por boneco:  pos = x, y, z, raio     vel = vx, vz, virado (radianos), quanto anda (m/s)
//                      ordem = empurrão x, empurrão z, velocidade que quer (0 parado, menos de 0 não ocupa lugar nem se mexe), distância a que pára do alvo
// Mapa (opcional), por casa e andar: direção x, direção z, altura do chão, passos até ao alvo (menos de 0: não se passa)

const CABEM = 12; // quantos bonecos cabem numa casa da grelha dos vizinhos

const WGSL = {
  comum: `
fn casaDe(p: vec2f) -> vec2i { return vec2i(floor(p / v.lado)); }
fn chave(c: vec2i) -> u32 { return ((u32(c.x) * 73856093u) ^ (u32(c.y) * 19349663u)) & v.mascara; }
`,
  limpar: `fn cada(i: u32) { atomicStore(&conta[i], 0u); }`,
  arrumar: `
fn cada(i: u32) {
  if (ordem[i].z < 0.0) { return; }
  let k = chave(casaDe(pos[i].xz)); let j = atomicAdd(&conta[k], 1u);
  if (j < ${CABEM}u) { dentro[k * ${CABEM}u + j] = i; }
}`,
  mover: `
fn chao(p: vec2f, y: f32) -> vec4f {
  let q = vec2i(floor((p - v.mapa.xy) / v.mapa.z));
  if (q.x < 0 || q.y < 0 || q.x >= i32(v.casas.x) || q.y >= i32(v.casas.y)) { return vec4f(0.0, 0.0, y, -1.0); }
  var m = vec4f(0.0, 0.0, y, -1.0); var perto = v.degrau;
  for (var l = 0u; l < v.casas.z; l++) {
    let c = mapa[(u32(q.x) * v.casas.y + u32(q.y)) * v.casas.z + l]; let d = abs(c.z - y);
    if (c.w >= 0.0 && d < perto) { perto = d; m = c; }
  }
  return m;
}
fn cada(i: u32) {
  let o = ordem[i]; let p = pos[i];
  if (o.z < 0.0) { novo[i] = p; vel[i] = vec4f(0.0, 0.0, vel[i].z, 0.0); return; }
  let u = vel[i]; let ate = v.alvo.xz - p.xz; let longe = length(ate); var quer = vec2f(0.0);
  let c = select(vec4f(0.0, 0.0, p.y, 0.0), chao(p.xz, p.y), v.casas.x > 0u);
  if (longe > o.w && o.z > 0.0 && v.alvo.w > 0.0) {
    quer = ate / longe;
    if (v.casas.x > 0u && c.w > 1.5) { quer = c.xy; }
  }
  // os vizinhos: afasta-se de quem está em cima e abre para o lado
  var sai = vec2f(0.0); let eu = casaDe(p.xz);
  for (var a = -1; a <= 1; a++) { for (var b = -1; b <= 1; b++) {
    let k = chave(eu + vec2i(a, b)); let n = min(atomicLoad(&conta[k]), ${CABEM}u);
    for (var j = 0u; j < n; j++) {
      let w = dentro[k * ${CABEM}u + j]; if (w == i) { continue; }
      let q = pos[w]; let d = p.xz - q.xz; let l = length(d); let r = p.w + q.w;
      if (l >= r || abs(q.y - p.y) > 1.5) { continue; }
      if (l < 1e-4) { let g = f32(i) * 2.399; sai += vec2f(cos(g), sin(g)) * r * 0.5; } else { sai += d / l * (r - l) * 0.5; }
    }
  } }
  for (var j = 0u; j < v.corpos; j++) {
    let q = v.corpo[j]; let d = p.xz - q.xz; let l = length(d); let r = p.w + q.w;
    if (l < r && l > 1e-4 && abs(q.y - p.y) < 1.5) { sai += d / l * (r - l); }
  }
  let ls = length(sai); let maxSai = v.dt * 5.0; if (ls > maxSai) { sai *= maxSai / ls; }
  var w = u.xy + (quer * o.z - u.xy) * (1.0 - exp(-7.0 * v.dt));
  let vai = (w + o.xy) * v.dt + sai;
  var f = p.xz + vai; var y = p.y;
  if (v.casas.x > 0u && c.w >= 0.0) {
    var q = chao(f, p.y);
    if (q.w < 0.0) { f = vec2f(p.x + vai.x, p.z); q = chao(f, p.y); }
    if (q.w < 0.0) { f = vec2f(p.x, p.z + vai.y); q = chao(f, p.y); }
    if (q.w < 0.0) { f = p.xz; q = c; }
    y = p.y + (q.z - p.y) * (1.0 - exp(-14.0 * v.dt));
  }
  let anda = length(f - p.xz) / v.dt; let olha = select(ate * v.alvo.w, w, length(w) > 0.25); var g = u.z;
  if (length(olha) > 0.01) { let dif = atan2(olha.x, olha.y) - g; g += atan2(sin(dif), cos(dif)) * (1.0 - exp(-9.0 * v.dt)); }
  novo[i] = vec4f(f.x, y, f.y, p.w); vel[i] = vec4f(w, g, u.w + (anda - u.w) * (1.0 - exp(-10.0 * v.dt)));
}`,
};
const potencia = (n) => {
  let k = 256;
  while (k < n) k *= 2;
  return k;
};

export const MAX_CORPOS = 8;

/** max: quantos bonecos cabem. raio: o maior deles, em metros. */
export class Enxame {
  constructor(max, raio) {
    this.max = max;
    this.lado = Math.max(0.05, raio * 2);
    this.casas = potencia(max * 2);
    this.pos = new Float32Array(max * 4);
    this.vel = new Float32Array(max * 4);
    this.ordem = new Float32Array(max * 4);
    for (let i = 0; i < max; i++) this.ordem[i * 4 + 2] = -1;
    /** Quem não é da multidão mas ocupa lugar: [[x, y, z, raio], ...]. */
    this.corpos = [];
    this.alvo = [0, 0, 0];
    this.temAlvo = false;
    this.mapa = null; // { dados, min: [x, z], celula, nx, nz, andares, degrau }
    this.g = null;
    this.passos = 0;
    this.lidos = 0;
    this._mexido = new Map(); // boneco -> o passo em que foi mudado aqui: o que vem de trás já não conta
    this._ordemNova = true;
    this._pede = 0;
  }
  get naPlaca() {
    return !!this.g && !this.g.perdida;
  }
  /** Passa as contas para a placa. g: um Calculo. */
  async ligar(g) {
    if (!g) return false;
    const n = this.max;
    const L = {
      pos: g.lista("vec4f", n, this.pos),
      novo: g.lista("vec4f", n),
      vel: g.lista("vec4f", n, this.vel),
      ordem: g.lista("vec4f", n, this.ordem),
      conta: g.contador(this.casas),
      dentro: g.lista("u32", this.casas * CABEM),
      mapa: g.lista("vec4f", 1),
    };
    const V = { lado: "f32", mascara: "u32" };
    const W = {
      ...V,
      dt: "f32",
      degrau: "f32",
      corpos: "u32",
      alvo: "vec4f",
      mapa: "vec4f",
      casas: "vec4u",
    };
    // os corpos vão numa lista de valores: v.corpo[j] passa a ser uma escolha entre oito
    for (let k = 0; k < MAX_CORPOS; k++) W["corpo" + "abcdefgh"[k]] = "vec4f";
    const mover = WGSL.mover
      .replace("v.corpo[j]", "corpoDe(j)")
      .replace(
        "fn cada",
        `fn corpoDe(j: u32) -> vec4f { switch j { ${[...Array(MAX_CORPOS - 1).keys()].map((k) => `case ${k}u: { return v.corpo${"abcdefgh"[k]}; }`).join(" ")} default: { return v.corpoh; } } }\nfn cada`,
      );
    // o nome «mapa» já é o de uma lista
    const renomeada = mover.replaceAll("v.mapa.", "v.plano.");
    W.plano = W.mapa;
    delete W.mapa;
    try {
      const [limpar, arrumar, andar] = await Promise.all([
        g.conta({ nome: "limpar a grelha", listas: { conta: L.conta }, codigo: WGSL.limpar }),
        g.conta({
          nome: "arrumar os vizinhos",
          listas: { conta: L.conta, dentro: L.dentro, pos: L.pos, ordem: L.ordem },
          so: ["pos", "ordem"],
          valores: V,
          codigo: WGSL.comum + WGSL.arrumar,
        }),
        g.conta({
          nome: "mover a multidão",
          listas: {
            conta: L.conta,
            dentro: L.dentro,
            pos: L.pos,
            novo: L.novo,
            vel: L.vel,
            ordem: L.ordem,
            mapa: L.mapa,
          },
          so: ["dentro", "pos", "ordem", "mapa"],
          valores: W,
          codigo: WGSL.comum + renomeada,
        }),
      ]);
      Object.assign(this, { L, _limpar: limpar, _arrumar: arrumar, _andar: andar });
    } catch (e) {
      for (const l of Object.values(L)) l.remover();
      throw e;
    }
    if (this.removido) {
      for (const l of Object.values(L)) l.remover();
      return false;
    }
    // enquanto a placa se preparava, a multidão andou no processador: começa de onde ela vai
    L.pos.escrever(this.pos);
    L.vel.escrever(this.vel);
    this._ordemNova = true;
    this._mapaNovo = true;
    this._mexido.clear();
    this.lidos = this.passos;
    this.g = g;
    return true;
  }
  /** Põe um boneco num sítio. anda: a velocidade que já leva, para onde está virado. */
  por(i, x, y, z, raio, virado = 0, anda = 0) {
    const o = i * 4;
    this.pos.set([x, y, z, raio], o);
    this.vel.set([Math.sin(virado) * anda, Math.cos(virado) * anda, virado, anda], o);
    if (this.g) {
      this.L.pos.escrever(this.pos.subarray(o, o + 4), i);
      this.L.vel.escrever(this.vel.subarray(o, o + 4), i);
      this._mexido.set(i, this.passos);
    }
  }
  /** O que cada um quer fazer. velocidade menor do que 0: já não existe. */
  mandar(i, velocidade, para, ex = 0, ez = 0) {
    const o = i * 4;
    const d = this.ordem;
    if (
      d[o] === Math.fround(ex) &&
      d[o + 1] === Math.fround(ez) &&
      d[o + 2] === Math.fround(velocidade) &&
      d[o + 3] === Math.fround(para)
    )
      return;
    d[o] = ex;
    d[o + 1] = ez;
    d[o + 2] = velocidade;
    d[o + 3] = para;
    this._ordemNova = true;
  }
  porMapa(m) {
    this.mapa = m;
    this._mapaNovo = true;
  }
  /** Um passo. n: quantos lugares usados (do 0 ao n - 1). Na placa, pos e vel trazem o que ela já respondeu: 1 a 3 passos atrás. */
  passo(dt, n) {
    this.passos++;
    if (!this.naPlaca) {
      if (this.g) this.g = null;
      return this._noProcessador(dt, n);
    }
    const { L, g } = this;
    const m = this.mapa;
    if (this._ordemNova) {
      L.ordem.escrever(this.ordem.subarray(0, n * 4));
      this._ordemNova = false;
    }
    if (this._mapaNovo) {
      this._mapaNovo = false;
      if (m && L.mapa.numeros < m.dados.length) {
        L.mapa.remover();
        L.mapa = g.lista("vec4f", m.dados.length / 4);
      }
      if (m) L.mapa.escrever(m.dados);
    }
    const a = { lado: this.lado, mascara: this.casas - 1 };
    const v = {
      ...a,
      dt,
      degrau: m?.degrau ?? 0,
      corpos: Math.min(MAX_CORPOS, this.corpos.length),
      alvo: [...this.alvo, this.temAlvo ? 1 : 0],
      plano: m ? [m.min[0], m.min[1], m.celula, 0] : [0, 0, 1, 0],
      casas: m ? [m.nx, m.nz, m.andares, 0] : [0, 0, 0, 0],
    };
    for (let k = 0; k < v.corpos; k++) v["corpo" + "abcdefgh"[k]] = this.corpos[k];
    const pn = { pos: L.pos, novo: L.novo };
    this._limpar.correr(this.casas);
    this._arrumar.correr(n, a, { pos: pn.pos });
    this._andar.correr(n, v, { ...pn, mapa: L.mapa });
    L.pos = pn.novo;
    L.novo = pn.pos;
    if (this._pede < 2) this._ler(n);
  }
  async _ler(n) {
    this._pede++;
    const quando = this.passos;
    const { L } = this;
    try {
      const [p, u] = await Promise.all([L.pos.ler(null, n), L.vel.ler(null, n)]);
      if (!p || !u || this.removido || quando < this.lidos) return;
      this.lidos = quando;
      const guardar = [...this._mexido]
        .filter(([i, q]) => (q >= quando ? true : (this._mexido.delete(i), false)))
        .map(([i]) => [i, this.pos.slice(i * 4, i * 4 + 4), this.vel.slice(i * 4, i * 4 + 4)]);
      this.pos.set(p);
      this.vel.set(u);
      for (const [i, a, b] of guardar) {
        this.pos.set(a, i * 4);
        this.vel.set(b, i * 4);
      }
    } catch (e) {
      if (!this.removido) console.warn("multidão: " + e.message);
    } finally {
      this._pede--;
    }
  }

  // a mesma conta do WGSL, linha a linha
  _noProcessador(dt, n) {
    const { pos, vel, ordem, lado, mapa: m, corpos } = this;
    const H = this.casas;
    const mascara = H - 1;
    const conta = (this._conta ??= new Uint8Array(H));
    const dentro = (this._dentro ??= new Uint32Array(H * CABEM));
    const novo = (this._novo ??= new Float32Array(this.max * 4));
    const chave = (a, b) => ((Math.imul(a, 73856093) ^ Math.imul(b, 19349663)) & mascara) >>> 0;
    const ax = this.alvo[0];
    const az = this.alvo[2];
    const tem = this.temAlvo;
    conta.fill(0);
    for (let i = 0, o = 0; i < n; i++, o += 4) {
      if (ordem[o + 2] < 0) continue;
      const k = chave(Math.floor(pos[o] / lado), Math.floor(pos[o + 2] / lado));
      if (conta[k] < CABEM) dentro[k * CABEM + conta[k]++] = i;
    }
    // devolve o índice da casa no mapa, ou -1
    const chao = (x, z, y) => {
      const a = Math.floor((x - m.min[0]) / m.celula);
      const b = Math.floor((z - m.min[1]) / m.celula);
      if (a < 0 || b < 0 || a >= m.nx || b >= m.nz) return -1;
      let r = -1;
      let perto = m.degrau;
      for (let l = 0; l < m.andares; l++) {
        const c = ((a * m.nz + b) * m.andares + l) * 4;
        const d = Math.abs(m.dados[c + 2] - y);
        if (m.dados[c + 3] >= 0 && d < perto) {
          perto = d;
          r = c;
        }
      }
      return r;
    };
    const kv = 1 - Math.exp(-7 * dt);
    const ky = 1 - Math.exp(-14 * dt);
    const kg = 1 - Math.exp(-9 * dt);
    const ka = 1 - Math.exp(-10 * dt);
    const maxSai = dt * 5;
    for (let i = 0, o = 0; i < n; i++, o += 4) {
      const px = pos[o];
      const py = pos[o + 1];
      const pz = pos[o + 2];
      const pr = pos[o + 3];
      if (ordem[o + 2] < 0) {
        novo[o] = px;
        novo[o + 1] = py;
        novo[o + 2] = pz;
        novo[o + 3] = pr;
        vel[o] = vel[o + 1] = vel[o + 3] = 0;
        continue;
      }
      const tx = ax - px;
      const tz = az - pz;
      const longe = Math.sqrt(tx * tx + tz * tz);
      const c = m ? chao(px, pz, py) : -1;
      let qx = 0;
      let qz = 0;
      let sx = 0;
      let sz = 0;
      if (longe > ordem[o + 3] && ordem[o + 2] > 0 && tem) {
        qx = tx / longe;
        qz = tz / longe;
        if (c >= 0 && m.dados[c + 3] > 1.5) {
          qx = m.dados[c];
          qz = m.dados[c + 1];
        }
      }
      const ca = Math.floor(px / lado);
      const cb = Math.floor(pz / lado);
      for (let a = ca - 1; a <= ca + 1; a++)
        for (let b = cb - 1; b <= cb + 1; b++) {
          const k = chave(a, b);
          const q = k * CABEM;
          for (let j = 0; j < conta[k]; j++) {
            const w = dentro[q + j];
            if (w === i) continue;
            const s = w * 4;
            const dx = px - pos[s];
            const dz = pz - pos[s + 2];
            const r = pr + pos[s + 3];
            const l2 = dx * dx + dz * dz;
            if (l2 >= r * r || Math.abs(pos[s + 1] - py) > 1.5) continue;
            const l = Math.sqrt(l2);
            if (l < 1e-4) {
              sx += Math.cos(i * 2.399) * r * 0.5;
              sz += Math.sin(i * 2.399) * r * 0.5;
            } else {
              const f = ((r - l) * 0.5) / l;
              sx += dx * f;
              sz += dz * f;
            }
          }
        }
      for (let j = 0; j < corpos.length && j < MAX_CORPOS; j++) {
        const q = corpos[j];
        const dx = px - q[0];
        const dz = pz - q[2];
        const l = Math.sqrt(dx * dx + dz * dz);
        const r = pr + q[3];
        if (l < r && l > 1e-4 && Math.abs(q[1] - py) < 1.5) {
          sx += (dx / l) * (r - l);
          sz += (dz / l) * (r - l);
        }
      }
      const ls = Math.sqrt(sx * sx + sz * sz);
      if (ls > maxSai) {
        sx *= maxSai / ls;
        sz *= maxSai / ls;
      }
      const wx = vel[o] + (qx * ordem[o + 2] - vel[o]) * kv;
      const wz = vel[o + 1] + (qz * ordem[o + 2] - vel[o + 1]) * kv;
      const vx = (wx + ordem[o]) * dt + sx;
      const vz = (wz + ordem[o + 1]) * dt + sz;
      let fx = px + vx;
      let fz = pz + vz;
      let y = py;
      if (c >= 0) {
        let q = chao(fx, fz, py);
        if (q < 0) {
          fz = pz;
          q = chao(fx, fz, py);
        }
        if (q < 0) {
          fx = px;
          fz = pz + vz;
          q = chao(fx, fz, py);
        }
        if (q < 0) {
          fz = pz;
          q = c;
        }
        y = py + (m.dados[q + 2] - py) * ky;
      }
      const anda = Math.sqrt((fx - px) ** 2 + (fz - pz) ** 2) / dt;
      const mexe = wx * wx + wz * wz > 0.0625;
      const lx = mexe ? wx : tem ? tx : 0;
      const lz = mexe ? wz : tem ? tz : 0;
      let g = vel[o + 2];
      if (lx * lx + lz * lz > 1e-4) {
        const d = Math.atan2(lx, lz) - g;
        g += Math.atan2(Math.sin(d), Math.cos(d)) * kg;
      }
      novo[o] = fx;
      novo[o + 1] = y;
      novo[o + 2] = fz;
      novo[o + 3] = pr;
      vel[o] = wx;
      vel[o + 1] = wz;
      vel[o + 2] = g;
      vel[o + 3] += (anda - vel[o + 3]) * ka;
    }
    pos.set(novo.subarray(0, n * 4));
    this.lidos = this.passos;
  }
  remover() {
    this.removido = true;
    if (this.L) for (const l of Object.values(this.L)) l.remover();
    this.g = null;
  }
}
