// Um lote: todas as cópias da mesma malha com o mesmo material, numa só chamada de desenho.
import { PAREDE_MAX, POR_ZONA, TRI_POR_ZONA } from "./desenho-partilhado.js";
import { raioDe, bolaDe } from "./objetos.js";
import { textura } from "../gl/gl.js";
import { NUMEROS_DAS_FORMAS } from "./formas.js";

// cópias e triângulos por zona, em média

/**
 * Um grupo de cópias: mesma malha, mesmo material, mesma opção de sombra.
 * uso: "" (câmara, e sombra se `sombra`) | "troca" (igual, a meio de uma troca de nível) | "sombra" e "sombraTroca" (só fazem sombra) | "longe" (só no mapa do sol de longe)
 */
export class Lote {
  constructor(desenho, malha, material, sombra, juntas, uso = "") {
    this.desenho = desenho;
    this.uso = uso;
    this.troca = uso === "troca" || uso === "sombraTroca";
    this.soSombra = uso === "sombra" || uso === "sombraTroca";
    this.malha = malha;
    this.material = material;
    this.sombra = sombra;
    this.juntas = juntas; // 0 = sem ossos
    this.comFormas = !!juntas && !!malha.texFormas;
    /** O que os programas têm de saber fazer: 0 nada, 1 ossos, 2 ossos e formas. */
    this.ossatura = this.comFormas ? 2 : Number(juntas > 0);
    /** Os números que cada cópia tem na textura dos ossos: 12 por osso, e as formas no fim. */
    this.porCopia = juntas * 12 + (this.comFormas ? NUMEROS_DAS_FORMAS : 0);
    this.objetos = [];
    this.n = 0;
    this.cap = 0;
    this.usos = 0; // objetos vivos que o usam, mesmo escondidos
    this._semUso = 0; // desde quando não tem nenhum
    this.t = new Float32Array(0);
    this.e = new Float32Array(0);
    this.ossos = null;
    this.min = Infinity;
    this.max = -1;
    /** Muda sempre que as cópias mudam. */
    this.versao = 0;
    // zonas: as cópias paradas ficam arrumadas por sítio e só se desenham as zonas à vista
    const m = material;
    this.podeZonas =
      (uso === "" || uso === "sombra") &&
      !juntas &&
      !malha.geo.viva &&
      !m.transparente &&
      (m.desloca !== null || !(m.vertice || m.fragmento));
    this.zonas = null;
    // uma cópia sozinha também se corta, mesmo a mexer-se
    this.sabeTamanho = this.podeZonas;
    this.parede = this._parede();
    this._parado = 0;
    this._espera = 3;
    this.vistas = [null, null, null]; // [câmara, sombra, espelho de água], e outras três por cada jogador a mais
    const gl = desenho.gl;
    this.bufT = gl.createBuffer();
    this.bufE = gl.createBuffer();
    this.texOssos = null;
    this.espelhado = false; // só tem cópias com escala negativa (ver Objeto._trocarLado)
    this.trocaLado = false; // as cópias dele podem mudar de lado
    this.pele = "";
    /** @type {string} Uma câmara pode não querer ver as cópias deste grupo. */
    this.grupoVisual = "";
    this.gravada = null; // os ossos vêm de uma Gravacao, e as cópias de fora (ver gravada.js)
    this.vao = this._vao(this.bufT, this.bufE);
  }

  // a malha que tapa o que está atrás: a própria, se for simples, ou a que o jogo der em geo.ocultador
  _parede() {
    const m = this.material;
    const g = this.malha.geo;
    const o = g.ocultador ?? g;
    if (
      this.uso !== "" ||
      this.juntas ||
      m.transparente ||
      m.corte > 0 ||
      m.vertice ||
      m.fragmento ||
      m.cor[3] < 1 ||
      /discard/.test(m.superficie ?? "") ||
      (g.viva && !g.ocultador)
    )
      return null;
    const n = o.indices ? o.indices.length / 3 : o.posicao.length / 9;
    return n > PAREDE_MAX && !g.ocultador
      ? null
      : {
          pos: o.posicao,
          ind: o.indices ?? null,
          n,
          raio: raioDe(this.malha),
          duas: !!(o.duasFaces ?? m.duplaFace),
        };
  }

  _vao(bufT, bufE) {
    const gl = this.desenho.gl;
    const malha = this.malha;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    malha.atributos.forEach(([local, buf, comp, tipo, normalizado, inteiro]) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(local);
      if (inteiro) gl.vertexAttribIPointer(local, comp, tipo, 0, 0);
      else gl.vertexAttribPointer(local, comp, tipo, normalizado, 0, 0);
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, malha.indices);
    [
      [bufT, 4],
      [bufE, 6],
    ].forEach(([buf, primeiro]) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      for (let i = 0; i < 2; i++) {
        gl.enableVertexAttribArray(primeiro + i);
        gl.vertexAttribPointer(primeiro + i, 4, gl.FLOAT, false, 32, i * 16);
        gl.vertexAttribDivisor(primeiro + i, 1);
      }
    });
    gl.bindVertexArray(null);
    return vao;
  }

  // arruma as cópias por zonas do espaço (muda a ordem delas, não o que são)
  _arrumar() {
    const n = this.n;
    const t = this.t;
    const e = this.e;
    const [bx, by, bz, raio] = bolaDe(this.malha);
    const folga = this.material.desloca ?? 0;
    let x0 = Infinity;
    let y0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    let z1 = -Infinity;
    for (let i = 0; i < n * 8; i += 8) {
      if (t[i] < x0) x0 = t[i];
      if (t[i] > x1) x1 = t[i];
      if (t[i + 1] < y0) y0 = t[i + 1];
      if (t[i + 1] > y1) y1 = t[i + 1];
      if (t[i + 2] < z0) z0 = t[i + 2];
      if (t[i + 2] > z1) z1 = t[i + 2];
    }
    if (!(x1 - x0 < 1e7 && y1 - y0 < 1e7 && z1 - z0 < 1e7)) {
      this._parado = -1e9;
      return;
    } // uma posição estragada: desenha tudo
    const querem = Math.min(
      256,
      n,
      Math.max(Math.ceil(n / POR_ZONA), Math.ceil((n * this.malha.n) / 3 / TRI_POR_ZONA)),
    );
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    // cubos com o lado que dá mais ou menos o número pedido, contando só as direções em que há espalhamento
    const lado =
      querem < 2
        ? Infinity
        : Math.max(
            Math.sqrt(Math.max(dx * dz, dx * dy, dy * dz) / querem),
            Math.cbrt((dx * dy * dz) / querem),
            Math.max(dx, dy, dz) / querem,
            1e-3,
          );
    const grupos = new Map();
    for (let i = 0; i < n; i++) {
      const o = i * 8;
      const k =
        lado === Infinity
          ? 0
          : (Math.floor((t[o] - x0) / lado) * 4096 + Math.floor((t[o + 2] - z0) / lado)) * 4096 +
            Math.floor((t[o + 1] - y0) / lado);
      const g = grupos.get(k);
      if (g) g.push(i);
      else grupos.set(k, [i]);
    }
    const lista = [...grupos.values()];
    const z = {
      n: lista.length,
      inicio: new Uint32Array(lista.length + 1),
      bola: new Float32Array(lista.length * 4),
      raioMax: new Float32Array(lista.length),
      copias: new Float32Array(n * 4),
    };
    const nt = new Float32Array(this.cap * 8);
    const ne = new Float32Array(this.cap * 8);
    const objetos = [];
    lista.forEach((g, k) => {
      let a = Infinity;
      let b = Infinity;
      let c = Infinity;
      let d = -Infinity;
      let f = -Infinity;
      let h = -Infinity;
      let rMax = 0;
      for (const i of g) {
        const o = i * 8;
        const r = raio * Math.max(Math.abs(e[o]), Math.abs(e[o + 1]), Math.abs(e[o + 2])) + folga;
        if (r > rMax) rMax = r;
        const j = objetos.length;
        // o centro da malha, já rodado e com a escala desta cópia
        const vx = bx * e[o];
        const vy = by * e[o + 1];
        const vz = bz * e[o + 2];
        const qx = t[o + 4];
        const qy = t[o + 5];
        const qz = t[o + 6];
        const qw = t[o + 7];
        const ax = qy * vz - qz * vy + qw * vx;
        const ay = qz * vx - qx * vz + qw * vy;
        const az = qx * vy - qy * vx + qw * vz;
        const X = t[o] + vx + 2 * (qy * az - qz * ay);
        const Y = t[o + 1] + vy + 2 * (qz * ax - qx * az);
        const Z = t[o + 2] + vz + 2 * (qx * ay - qy * ax);
        a = Math.min(a, X - r);
        d = Math.max(d, X + r);
        b = Math.min(b, Y - r);
        f = Math.max(f, Y + r);
        c = Math.min(c, Z - r);
        h = Math.max(h, Z + r);
        z.copias[j * 4] = X;
        z.copias[j * 4 + 1] = Y;
        z.copias[j * 4 + 2] = Z;
        z.copias[j * 4 + 3] = r;
        nt.set(t.subarray(o, o + 8), j * 8);
        ne.set(e.subarray(o, o + 8), j * 8);
        const obj = this.objetos[i];
        obj._i = j;
        objetos.push(obj);
      }
      z.inicio[k + 1] = objetos.length;
      z.raioMax[k] = rMax;
      z.bola.set(
        [
          (a + d) / 2,
          (b + f) / 2,
          (c + h) / 2,
          g.length === 1 ? (d - a) / 2 + 0.01 : Math.hypot(d - a, f - b, h - c) / 2 + 0.01,
        ],
        k * 4,
      );
    });
    this.t = nt;
    this.e = ne;
    this.objetos = objetos;
    this.min = 0;
    this.max = n - 1;
    this._subir();
    this.zonas = z;
    for (const v of this.vistas) if (v) v.velha = true;
  }

  // a memória da vista tem de chegar para n cópias
  _caber(v, n) {
    if (v.cap >= n) return;
    const gl = this.desenho.gl;
    if (v.vao) {
      gl.deleteVertexArray(v.vao);
      gl.deleteBuffer(v.bufT);
      gl.deleteBuffer(v.bufE);
    }
    v.cap = Math.min(this.cap, Math.max(n, v.cap * 2));
    v.bufT = gl.createBuffer();
    v.bufE = gl.createBuffer();
    for (const q of [v.bufT, v.bufE]) {
      gl.bindBuffer(gl.ARRAY_BUFFER, q);
      gl.bufferData(gl.ARRAY_BUFFER, v.cap * 32, gl.DYNAMIC_DRAW);
    }
    v.vao = this._vao(v.bufT, v.bufE);
    v._base = 0;
  }

  /** Garante o registo de vista para a passagem «qual». */
  _obterVista(qual) {
    let v = this.vistas[qual];
    if (!v)
      v = this.vistas[qual] = {
        vao: null,
        bufT: null,
        bufE: null,
        n: 0,
        cap: 0,
        visto: new Uint8Array(0),
        velha: true,
        copia: null,
        uma: false,
        descanso: 0,
        versao: -1,
        _base: 0,
      };
    return v;
  }

  /**
   * Copia as instâncias indicadas em «indices» (comprimento «total») na ordem dada para os buffers da vista.
   * Usado na ordenação de transparentes de trás para a frente.
   * @param {number} qual
   * @param {number[]} indices
   * @param {number} total
   */
  subirOrdenados(qual, indices, total) {
    const v = this._obterVista(qual);
    this._caber(v, total);
    const d = this.desenho;
    const gl = d.gl;
    const junto =
      d._junto && d._junto.length >= total * 8
        ? d._junto
        : (d._junto = new Float32Array(Math.max(1024, total * 16)));
    for (const [origem, buf] of [
      [this.t, v.bufT],
      [this.e, v.bufE],
    ]) {
      for (let j = 0; j < total; j++) {
        const o = indices[j] * 8;
        const dst = j * 8;
        for (let k = 0; k < 8; k++) junto[dst + k] = origem[o + k];
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, junto, 0, total * 8);
    }
    v.n = total;
    v.velha = true;
    return v;
  }

  /**
   * Aponta os atributos de instância do VAO da vista para o deslocamento «base» (em instâncias).
   * @param {object} v Vista devolvida por subirOrdenados().
   * @param {number} base Índice inicial dentro de v.bufT / v.bufE.
   */
  apontarOrdenados(v, base) {
    if (v._base === base) return;
    v._base = base;
    const gl = this.desenho.gl;
    const off = base * 32;
    gl.bindVertexArray(v.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, v.bufT);
    gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 32, off);
    gl.vertexAttribPointer(5, 4, gl.FLOAT, false, 32, off + 16);
    gl.bindBuffer(gl.ARRAY_BUFFER, v.bufE);
    gl.vertexAttribPointer(6, 4, gl.FLOAT, false, 32, off);
    gl.vertexAttribPointer(7, 4, gl.FLOAT, false, 32, off + 16);
  }

  // cópias que se mexem ou trocam de nível não têm zonas: vê uma a uma
  _soltas(planos, paredes, v, tudo, cortePx2 = 0) {
    const total = this.n;
    const t = this.t;
    const e = this.e;
    const raio = raioDe(this.malha);
    const folga = this.gravada ? raio * 0.6 : (this.material.desloca ?? 0);
    const p = planos.length;
    if (!v.copia || v.copia.length < total) v.copia = new Uint8Array(this.cap);
    const vc = v.copia;
    const vez = this.desenho._vez;
    const [cx, cy, cz] = this.desenho.camara.pos;
    const testarPx = cortePx2 > 0 && !this.material.ferramenta;
    let mudou = v.velha || v.versao !== this.versao;
    let n = 0;
    for (let i = 0, o = 0; i < total; i++, o += 8) {
      const x = t[o];
      const y = t[o + 1];
      const z = t[o + 2];
      const r = raio * Math.max(Math.abs(e[o]), Math.abs(e[o + 1]), Math.abs(e[o + 2])) + folga;
      let ve = 1;
      for (let k = 0; k < p; k += 4)
        if (planos[k] * x + planos[k + 1] * y + planos[k + 2] * z + planos[k + 3] < -r) {
          ve = 0;
          break;
        }
      if (ve && testarPx) {
        const dx = x - cx;
        const dy = y - cy;
        const dz = z - cz;
        if (r * r * cortePx2 < dx * dx + dy * dy + dz * dz) ve = 0;
      }
      // o que está tapado é visto em todos os fotogramas, para aparecer logo; o que se vê, de 4 em 4
      if (ve && paredes && (!vc[i] || ((i + vez) & 3) === 0) && paredes.tapada(x, y, z, r)) {
        ve = 0;
        this.desenho.estatisticas.tapados++;
      }
      if (vc[i] !== ve) {
        vc[i] = ve;
        mudou = true;
      }
      n += ve;
    }
    v.n = n;
    v.velha = mudou;
    if (n === total) return tudo;
    if (!n || !mudou) return v;
    v.velha = false;
    v.versao = this.versao;
    this._caber(v, n);
    const d = this.desenho;
    const gl = d.gl;
    const junto =
      d._junto && d._junto.length >= n * 8
        ? d._junto
        : (d._junto = new Float32Array(Math.max(1024, n * 16)));
    for (const [origem, buf] of [
      [t, v.bufT],
      [e, v.bufE],
    ]) {
      let j = 0;
      for (let i = 0; i < total; i++)
        if (vc[i]) for (let k = i * 8, f = k + 8; k < f; k++) junto[j++] = origem[k];
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, junto, 0, n * 8);
    }
    return v;
  }

  /** Quantas cópias desenhar nesta passagem e de onde: { vao, n }. planos: os 6 da câmara ou da luz. paredes: o mapa do que tapa, ou null. */
  aVista(planos, qual, paredes = null, cortePx2 = 0) {
    const z = this.zonas;
    const tudo = (this._tudo ||= { vao: this.vao, n: 0 });
    tudo.n = this.n;
    // com ossos, a cópia é a linha dela na textura: tirar uma do meio dava os ossos dela à seguinte
    if (!z && !(this.podeZonas || this.gravada)) return tudo;
    const querPx = cortePx2 > 0 && !this.material.ferramenta;
    if (!z && (this.n < 2 || (!querPx && this.n * this.malha.n < 9000))) return tudo;
    let v = this.vistas[qual];
    if (!v)
      v = this.vistas[qual] = {
        vao: null,
        bufT: null,
        bufE: null,
        n: 0,
        cap: 0,
        visto: new Uint8Array(0),
        velha: true,
        copia: null,
        uma: false,
        descanso: 0,
        versao: -1,
      };
    if (!z) return this._soltas(planos, paredes, v, tudo, cortePx2);
    v.versao = -1;
    if (v.visto.length !== z.n) {
      v.visto = new Uint8Array(z.n);
      v.velha = true;
    }
    const b = z.bola;
    const [cx, cy, cz] = this.desenho.camara.pos;
    const testarPx = cortePx2 > 0 && !this.material.ferramenta;
    let mudou = v.velha;
    let n = 0;
    for (let k = 0, o = 0; k < z.n; k++, o += 4) {
      let dentro = 1;
      for (let i = 0; i < planos.length; i += 4)
        if (
          planos[i] * b[o] + planos[i + 1] * b[o + 1] + planos[i + 2] * b[o + 2] + planos[i + 3] <
          -b[o + 3]
        ) {
          dentro = 0;
          break;
        }
      if (dentro && testarPx) {
        const dZona = Math.max(0, Math.hypot(b[o] - cx, b[o + 1] - cy, b[o + 2] - cz) - b[o + 3]);
        const rMax = z.raioMax[k];
        if (rMax * rMax * cortePx2 < dZona * dZona) dentro = 0;
      }
      if (dentro && paredes && paredes.tapada(b[o], b[o + 1], b[o + 2], b[o + 3])) {
        dentro = 0;
        this.desenho.estatisticas.tapados += z.inicio[k + 1] - z.inicio[k];
      }
      if (v.visto[k] !== dentro) {
        v.visto[k] = dentro;
        mudou = true;
      }
      if (dentro) n += z.inicio[k + 1] - z.inicio[k];
    }
    // nas zonas que sobram, pergunta cópia a cópia; se render pouco, descansa uns fotogramas
    let uma = false;
    if (paredes && n > 1 && n * this.malha.n > 9000 && --v.descanso < 0) {
      const c = z.copias;
      const antes = n;
      if (!v.copia || v.copia.length < this.n) v.copia = new Uint8Array(this.cap);
      const vc = v.copia;
      const vez = this.desenho._vez;
      if (!v.uma || v.velha) mudou = true;
      for (let k = 0; k < z.n; k++) {
        if (!v.visto[k]) continue;
        for (let i = z.inicio[k], o = i * 4; i < z.inicio[k + 1]; i++, o += 4) {
          const ve =
            (!v.uma || !vc[i] || ((i + vez) & 3) === 0) &&
            paredes.tapada(c[o], c[o + 1], c[o + 2], c[o + 3])
              ? 0
              : 1;
          if (vc[i] !== ve) {
            vc[i] = ve;
            mudou = true;
          }
          n -= 1 - ve;
        }
      }
      this.desenho.estatisticas.tapados += antes - n;
      uma = n < antes;
      if (antes - n < antes * 0.05) v.descanso = 12;
    }
    if (v.uma !== uma) {
      v.uma = uma;
      mudou = true;
    }
    if (n === this.n) {
      v.velha = mudou;
      return tudo;
    }
    v.n = n;
    if (!n || !mudou) {
      v.velha = mudou;
      return v;
    }
    v.velha = false;
    const gl = this.desenho.gl;
    this._caber(v, n);
    const d = this.desenho;
    const junto =
      d._junto && d._junto.length >= n * 8
        ? d._junto
        : (d._junto = new Float32Array(Math.max(1024, n * 16)));
    for (const [origem, buf] of [
      [this.t, v.bufT],
      [this.e, v.bufE],
    ]) {
      let j = 0;
      for (let k = 0; k < z.n; k++) {
        if (!v.visto[k]) continue;
        if (v.uma) {
          for (let i = z.inicio[k] * 8, c = z.inicio[k], f = z.inicio[k + 1]; c < f; c++, i += 8)
            if (v.copia[c]) {
              for (let q = 0; q < 8; q++) junto[j + q] = origem[i + q];
              j += 8;
            }
          continue;
        }
        const de = z.inicio[k];
        while (k + 1 < z.n && v.visto[k + 1]) k++; // zonas seguidas vão de uma vez
        junto.set(origem.subarray(de * 8, z.inicio[k + 1] * 8), j);
        j += (z.inicio[k + 1] - de) * 8;
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, junto, 0, n * 8);
    }
    return v;
  }

  /** As cópias todas de uma vez, escritas por quem as tem: 8 números cada uma em t e em e. */
  deFora(t, e, n) {
    const gl = this.desenho.gl;
    if (this.t !== t) {
      this.t = t;
      this.e = e;
      this.cap = t.length / 8;
      for (const b of [this.bufT, this.bufE]) {
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.bufferData(gl.ARRAY_BUFFER, t.byteLength, gl.DYNAMIC_DRAW);
      }
    }
    if (!n && !this.n) return;
    if (!this.n !== !n) this.desenho._ativosSujo = true;
    this.n = n;
    this.versao++;
    this.min = 0;
    this.max = n - 1;
  }

  juntar(obj) {
    if (this.n === 0) this.desenho._ativosSujo = true;
    if (this.n === this.cap) this._crescer();
    obj._i = this.n;
    this.objetos[this.n++] = obj;
    this.escrever(obj);
  }

  // junta uma cópia só para este desenho, sem ficar ligada ao objeto
  copiar(obj) {
    if (this.n === this.cap) this._crescer();
    const i = this.n++;
    this.t.set(obj.t, i * 8);
    this.e.set(obj.e, i * 8);
    this.min = 0;
    this.max = i;
  }

  tirar(obj) {
    const i = obj._i;
    const ultimo = this.objetos[--this.n];
    if (this.n === 0) this.desenho._ativosSujo = true;
    this._mexeu();
    obj._i = -1;
    this.objetos.length = this.n;
    if (ultimo !== obj) {
      this.objetos[i] = ultimo;
      ultimo._i = i;
      this.escrever(ultimo);
    }
  }

  _mexeu() {
    this.versao++;
    this._parado = 0;
    // refazer as zonas custa: quem não pára quieto espera cada vez mais por elas
    if (this.zonas) {
      this.zonas = null;
      this._espera = Math.min(600, this._espera * 2);
    }
  }

  escrever(obj) {
    const i = obj._i;
    this._mexeu();
    this.t.set(obj.t, i * 8);
    this.e.set(obj.e, i * 8);
    if (this.juntas && obj._ossos) this.ossos.set(obj._ossos, i * this.porCopia);
    if (this.comFormas && obj._formas) {
      this.ossos.set(obj._formas, i * this.porCopia + this.juntas * 12);
    }
    if (i < this.min) this.min = i;
    if (i > this.max) this.max = i;
  }

  _crescer() {
    const gl = this.desenho.gl;
    this.cap = Math.max(4, this.cap * 2);
    for (const nome of ["t", "e"]) {
      const novo = new Float32Array(this.cap * 8);
      novo.set(this[nome]);
      this[nome] = novo;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufT);
    gl.bufferData(gl.ARRAY_BUFFER, this.t.byteLength, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufE);
    gl.bufferData(gl.ARRAY_BUFFER, this.e.byteLength, gl.DYNAMIC_DRAW);
    if (this.juntas) {
      const novo = new Float32Array(this.cap * this.porCopia);
      if (this.ossos) novo.set(this.ossos);
      this.ossos = novo;
      if (this.texOssos) gl.deleteTexture(this.texOssos);
      this.texOssos = textura(gl, null, {
        largura: this.porCopia / 4,
        altura: this.cap,
        formato: gl.RGBA32F,
        filtro: "nearest",
      }).t;
    }
    this.min = 0;
    this.max = this.n - 1;
  }

  /** Uma vez por fotograma: envia o que mudou e, com tudo parado, arruma por zonas. */
  enviar() {
    if (this.podeZonas && !this.zonas && this.n && ++this._parado > this._espera) this._arrumar();
    else this._subir();
  }

  // envia para a GPU só o intervalo que mudou
  _subir() {
    const max = Math.min(this.max, this.n - 1);
    if (max < this.min) return;
    const gl = this.desenho.gl;
    const min = this.min;
    const quantos = max - min + 1;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufT);
    gl.bufferSubData(gl.ARRAY_BUFFER, min * 32, this.t, min * 8, quantos * 8);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bufE);
    gl.bufferSubData(gl.ARRAY_BUFFER, min * 32, this.e, min * 8, quantos * 8);
    if (this.juntas && !this.gravada) {
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, this.texOssos);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        min,
        this.porCopia / 4,
        quantos,
        gl.RGBA,
        gl.FLOAT,
        this.ossos,
        min * this.porCopia,
      );
    }
    this.min = Infinity;
    this.max = -1;
  }

  apagar() {
    const gl = this.desenho.gl;
    gl.deleteVertexArray(this.vao);
    gl.deleteBuffer(this.bufT);
    gl.deleteBuffer(this.bufE);
    for (const v of this.vistas)
      if (v?.vao) {
        gl.deleteVertexArray(v.vao);
        gl.deleteBuffer(v.bufT);
        gl.deleteBuffer(v.bufE);
      }
    if (this.texOssos && !this.gravada) gl.deleteTexture(this.texOssos);
    this.morto = true;
  }
}
