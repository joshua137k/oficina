// O que a câmara vê: o que fica de fora, o que está tapado, o nível de detalhe e os pontos do ecrã.
import { DesenhoQualidade } from "./desenho-qualidade.js";
import { bolaDe } from "./objetos.js";
import { PAREDES_POR_QUADRO, andaram, dentroDosPlanos } from "./desenho-partilhado.js";
import { Ocultar } from "./ocultar.js";
import { olharPara, ortografica, perspetiva, GRAUS, multiplicar } from "../core/mat.js";
import { olhoPerto } from "./vistas.js";

/** O que o Desenho3D sabe de câmaras e do que elas veem. */
export class DesenhoVisao extends DesenhoQualidade {
  get _dividido() {
    return this._vistas?.partes.length > 1 ? this._vistas : null;
  }
  /** Que vista está neste ponto do ecrã (píxeis CSS). 0 com o ecrã inteiro. */
  vistaEm(x, y) {
    return this._dividido?.qualEm(x, y) ?? 0;
  }
  /** Onde fica uma vista no ecrã, em píxeis CSS: { x, y, largura, altura }. */
  lugarDaVista(qual = 0) {
    return this._dividido?.emCss(qual) ?? { x: 0, y: 0, ...this._tamanhoCss };
  }

  /**
   * O tamanho do ecrã em píxeis CSS, lido uma vez por fotograma. Cada leitura depois de o jogo mexer na página obriga
   * o navegador a refazê-la, e um HUD pergunta isto por cada marca.
   * @returns {{ largura: number, altura: number }}
   */
  get _tamanhoCss() {
    this._css ??= { largura: this.canvas.clientWidth, altura: this.canvas.clientHeight };
    return this._css;
  }

  /** A câmara vê (ou viu, no último fotograma) alguma coisa desta bola? Para não mexeres no que ninguém está a ver. */
  aVista(x, y, z, raio) {
    const p = this._planos;
    for (let i = 0; i < 24; i += 4)
      if (p[i] * x + p[i + 1] * y + p[i + 2] * z + p[i + 3] < -raio) return false;
    return true;
  }

  // os 6 planos do que uma matriz vê, normalizados
  _planosDe(vp, fora) {
    for (let i = 0; i < 6; i++) {
      const eixo = i >> 1;
      const s = i & 1 ? -1 : 1;
      const o = i * 4;
      for (let c = 0; c < 4; c++) fora[o + c] = vp[c * 4 + 3] + s * vp[c * 4 + eixo];
      const l = Math.hypot(fora[o], fora[o + 1], fora[o + 2]) || 1;
      for (let c = 0; c < 4; c++) fora[o + c] /= l;
    }
    return fora;
  }

  // o céu: o do motor, ou uma cúpula do jogo (uma só cópia enorme, sem sombra, com código próprio e a câmara lá dentro)
  _eCeu(l) {
    const m = l.material;
    if (m.fundo) return true;
    if (l.n !== 1 || l.sombra || l.juntas || !(m.fragmento || m.superficie)) return false;
    const { t, e } = l.objetos[0];
    const b = bolaDe(l.malha);
    const raio = b[3] * Math.min(Math.abs(e[0]), Math.abs(e[1]), Math.abs(e[2]));
    const c = this.camara.pos;
    if (!(raio > 100) || Math.hypot(c[0] - t[0], c[1] - t[1], c[2] - t[2]) > raio) return false;
    if (l.malha.bojuda === undefined) {
      // um chão enorme também tem a câmara dentro da bola, mas é chato
      const p = l.malha.geo.posicao;
      const a = [Infinity, Infinity, Infinity];
      const z = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < p.length; i++) {
        const k = i % 3;
        if (p[i] < a[k]) a[k] = p[i];
        if (p[i] > z[k]) z[k] = p[i];
      }
      l.malha.bojuda = Math.min(z[0] - a[0], z[1] - a[1], z[2] - a[2]) > b[3] * 0.4;
    }
    return l.malha.bojuda;
  }

  // a bola de um grupo de uma só cópia, no espaço dela: { x, y, z, raio }, ou null se não se pode saber
  _bolaSo(lote) {
    const m = lote.malha;
    if (m.limites || !lote.sabeTamanho) return m.limites;
    if (!lote._bola) {
      const b = bolaDe(m);
      lote._bola = { x: b[0], y: b[1], z: b[2], raio: b[3], folga: lote.material.desloca ?? 0 };
    }
    return lote._bola;
  }

  /**
   * Direção normalizada para onde a câmara está a olhar.
   * @returns {number[]}
   */
  _direcaoCamara() {
    const c = this.camara;
    const dx = c.alvo[0] - c.pos[0];
    const dy = c.alvo[1] - c.pos[1];
    const dz = c.alvo[2] - c.pos[2];
    const comp = Math.hypot(dx, dy, dz) || 1;
    return [dx / comp, dy / comp, dz / comp];
  }

  /**
   * A câmara andou ou rodou o suficiente desde que o corte de tapados adormeceu?
   * @returns {boolean}
   */
  _camaraAndouParedes() {
    const antes = this._paredesCamara;
    if (!antes) return false;
    const [cx, cy, cz] = this.camara.pos;
    const d = Math.hypot(cx - antes[0], cy - antes[1], cz - antes[2]);
    if (d >= 4) return true;
    const dir = this._direcaoCamara();
    const produto = dir[0] * antes[3] + dir[1] * antes[4] + dir[2] * antes[5];
    return produto < 0.85;
  }

  /**
   * Recolhe as paredes visíveis pela câmara e devolve quantas entraram na lista.
   * @param {Float32Array} planos
   * @returns {{ q: number, totalTri: number }}
   */
  _recolherParedes(planos) {
    const [cx, cy, cz] = this.camara.pos;
    const limiar = (this._paredesLimiar ??= 0.12);
    const limiar2 = limiar * limiar;
    const reserva = (this._paredesReserva ||= []);
    const lista = (this._paredesLista ||= []);
    lista.length = 0;
    let totalTri = 0;
    let q = 0;
    for (const l of this._obterAtivos()) {
      const p = l.parede;
      if (!p || !l.n || l.deNivel || l.material.visivel === false || this._naoSeVe(l)) continue;
      const t = l.t;
      const s = l.e;
      for (let i = 0, o = 0; i < l.n; i++, o += 8) {
        if (s[o + 7] < 1) continue;
        const x = t[o];
        const y = t[o + 1];
        const z = t[o + 2];
        const r = p.raio * Math.max(Math.abs(s[o]), Math.abs(s[o + 1]), Math.abs(s[o + 2]));
        const dx = x - cx;
        const dy = y - cy;
        const dz = z - cz;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (r * r < limiar2 * d2) continue;
        let fora = false;
        for (let k = 0; k < 24 && !fora; k += 4)
          fora = planos[k] * x + planos[k + 1] * y + planos[k + 2] * z + planos[k + 3] < -r;
        if (fora) continue;
        const item = (reserva[q] ||= { l: null, o: 0, r: 0, nota: 0 });
        item.l = l;
        item.o = o;
        item.r = r;
        item.nota = d2 / (r * r);
        lista.push(item);
        q++;
        totalTri += p.n;
      }
    }
    return { q, totalTri };
  }

  /**
   * O mapa de paredes anterior ainda serve (mesma matriz da câmara e nenhuma parede usada mexeu)?
   * @returns {boolean}
   */
  _paredesReaproveitaveis() {
    if (!this._ocultar || !this._paredesVp || !this._paredesUsadas?.length) return false;
    const vp = this._vp;
    const antes = this._paredesVp;
    for (let i = 0; i < 16; i++) if (vp[i] !== antes[i]) return false;
    for (const item of this._paredesUsadas) {
      const { l } = item;
      if (l.morto || l.versao !== item.v || l.material.visivel === false || this._naoSeVe(l))
        return false;
    }
    return true;
  }

  /**
   * Pinta as paredes mais importantes até ao limite de triângulos e de tempo.
   * @param {Array<{ l: any, o: number, r: number, nota: number }>} lista
   * @param {number} prazo
   * @returns {Ocultar}
   */
  _pintarParedes(lista, prazo) {
    const oc = (this._ocultar ||= new Ocultar());
    oc.comecar(this._vista, this._proj[0], this._proj[5], this.camara.perto);
    const usadas = (this._paredesUsadas ||= []);
    usadas.length = 0;
    let tri = 0;
    let interrompido = false;
    for (let i = 0; i < lista.length; i++) {
      if (i > 0 && prazo && performance.now() > prazo) {
        interrompido = true;
        break;
      }
      const { l, o, r } = lista[i];
      const p = l.parede;
      if (i > 0 && tri + p.n > PAREDES_POR_QUADRO) {
        if (tri >= PAREDES_POR_QUADRO * 0.9) break;
        continue;
      }
      const t = l.t;
      if (i === 6 || i === 20 || i === 60) oc.acabar();
      if (i > 5 && oc.tapada(t[o], t[o + 1], t[o + 2], r)) continue;
      tri += p.n;
      usadas.push({ l, v: l.versao });
      if (!oc.parede(p.pos, p.ind, t, l.e, o, p.duas, prazo)) {
        interrompido = true;
        break;
      }
    }
    oc.acabar();
    if (interrompido) {
      usadas.length = 0;
    } else {
      (this._paredesVp ||= new Float32Array(16)).set(this._vp);
    }
    return oc;
  }

  // o mapa do que tapa, para este fotograma, ou null quando não há paredes que valham a pena
  _porParedes() {
    this._paredesReusado = false;
    const c = this.camara;
    if (
      !this.cortarTapados ||
      c.ortografica ||
      this.mostrar === "normais" ||
      this._modo === "arame"
    )
      return null;
    if (this._paredesEspera > 0) {
      if (this._camaraAndouParedes()) {
        this._paredesEspera = 0;
        this._paredesPasso = 8;
      } else {
        this._paredesEspera--;
        return null;
      }
    }
    if (this._paredesReaproveitaveis()) {
      this._paredesReusado = true;
      return this._ocultar;
    }
    const inicio = performance.now();
    const planos = this._planosDe(this._vp, this._planos);
    const { q, totalTri } = this._recolherParedes(planos);
    if (totalTri > PAREDES_POR_QUADRO)
      this._paredesLimiar = Math.min(2, this._paredesLimiar * 1.25);
    else if (totalTri < PAREDES_POR_QUADRO / 2)
      this._paredesLimiar = Math.max(0.12, this._paredesLimiar * 0.95);
    if (!q) {
      this._paredesUltimoMs = performance.now() - inicio;
      if (this._paredesUsadas) this._paredesUsadas.length = 0;
      return null;
    }
    const lista = this._paredesLista;
    lista.sort((a, b) => a.nota - b.nota);
    const limiteMs = this.limiteMsParedes ?? 1;
    const prazo = limiteMs > 0 ? inicio + limiteMs : 0;
    const oc = this._pintarParedes(lista, prazo);
    this._paredesUltimoMs = performance.now() - inicio;
    return oc;
  }

  /** Esta bola está toda atrás de paredes, vista da câmara? Diz sempre que não quando não há a certeza. */
  tapado(x, y, z, raio) {
    return !!this._paredes && this._paredes.tapada(x, y, z, raio);
  }

  _foraDeVista(lote, planos, paredes = null, cortePx2 = 0) {
    if (lote.n !== 1 || lote.gravada) return false;
    const b = this._bolaSo(lote);
    if (!b) return false;
    let bm = lote._bolaMundo;
    if (!bm || lote._bolaVersao !== lote.versao) {
      bm ||= lote._bolaMundo = new Float32Array(4);
      const o = lote.objetos[0];
      const t = o.t;
      const e = o.e;
      const vx = b.x * e[0];
      const vy = b.y * e[1];
      const vz = b.z * e[2];
      const qx = t[4];
      const qy = t[5];
      const qz = t[6];
      const qw = t[7];
      const ax = qy * vz - qz * vy + qw * vx;
      const ay = qz * vx - qx * vz + qw * vy;
      const az = qx * vy - qy * vx + qw * vz;
      bm[0] = t[0] + vx + 2 * (qy * az - qz * ay);
      bm[1] = t[1] + vy + 2 * (qz * ax - qx * az);
      bm[2] = t[2] + vz + 2 * (qx * ay - qy * ax);
      bm[3] =
        b.raio * Math.max(Math.abs(e[0]), Math.abs(e[1]), Math.abs(e[2])) + (b.folga ?? 0);
      lote._bolaVersao = lote.versao;
    }
    const x = bm[0];
    const y = bm[1];
    const z = bm[2];
    const raio = bm[3];
    for (let i = 0; i < planos.length; i += 4)
      if (planos[i] * x + planos[i + 1] * y + planos[i + 2] * z + planos[i + 3] < -raio)
        return true;
    if (cortePx2 > 0 && lote.sabeTamanho && !lote.material.ferramenta) {
      const [cx, cy, cz] = this.camara.pos;
      const dx = x - cx;
      const dy = y - cy;
      const dz = z - cz;
      if (raio * raio * cortePx2 < dx * dx + dy * dy + dz * dz) return true;
    }
    if (paredes && lote.sabeTamanho && paredes.tapada(x, y, z, raio)) {
      this.estatisticas.tapados++;
      return true;
    }
    return false;
  }

  /** Raio que sai da câmara por um ponto do ecrã (píxeis CSS): { origem, direcao }. Serve para fisica.raio(). */
  raioDoEcra(x, y) {
    const qual = this.vistaEm(x, y);
    const lugar = this.lugarDaVista(qual);
    const c = this._dividido?.partes[qual].vista.camara ?? this.camara;
    const w = lugar.largura || 1;
    const h = lugar.altura || 1;
    const un = (v) => {
      const l = Math.hypot(...v) || 1;
      return v.map((k) => k / l);
    };
    const cr = (a, b) => [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
    const f = un([0, 1, 2].map((k) => c.alvo[k] - c.pos[k]));
    const r = un(cr(f, c.cima ?? [0, 1, 0]));
    const u = cr(r, f);
    const nx = ((x - lugar.x) / w) * 2 - 1;
    const ny = 1 - ((y - lugar.y) / h) * 2;
    if (c.ortografica) {
      const m = c.ortografica / 2;
      return {
        origem: c.pos.map((v, k) => v + r[k] * nx * m * (w / h) + u[k] * ny * m),
        direcao: f,
      };
    }
    const t = Math.tan((c.fov * Math.PI) / 360);
    return {
      origem: [...c.pos],
      direcao: un(f.map((v, k) => v + r[k] * nx * t * (w / h) + u[k] * ny * t)),
    };
  }
  /** Onde um ponto do mundo aparece no ecrã, em píxeis CSS (para nomes e marcas em HTML). vista: de que jogador, com o ecrã dividido (0 é o primeiro). */
  projetar([x, y, z], fora = {}, vista = 0) {
    const m = this._dividido?.partes[vista]?.vp ?? this._vp;
    const lugar = this.lugarDaVista(vista);
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    fora.visivel = w > this.camara.perto;
    fora.x = (((m[0] * x + m[4] * y + m[8] * z + m[12]) / w) * 0.5 + 0.5) * lugar.largura + lugar.x;
    fora.y = (0.5 - ((m[1] * x + m[5] * y + m[9] * z + m[13]) / w) * 0.5) * lugar.altura + lugar.y;
    return fora;
  }

  _camara() {
    const c = this.camara;
    const aspeto = this.largura / this.altura;
    olharPara(this._vista, c.pos, c.alvo);
    if (c.ortografica) {
      const h = c.ortografica / 2;
      ortografica(this._proj, -h * aspeto, h * aspeto, -h, h, c.perto, c.longe);
    } else perspetiva(this._proj, c.fov * GRAUS, aspeto, c.perto, c.longe);
    multiplicar(this._vp, this._proj, this._vista);
  }

  // os que trocam de nível de uma vez
  _escolherSecos(olhos, distancia, pelaCaixa, dividido) {
    let [x, y, z] = olhos[0];
    // quanto a câmara já andou desde sempre: nenhum objeto muda de nível sem ela andar a sua folga
    const a = (this._passeio ||= { antes: null, soma: 0, distancia, pelaCaixa });
    a.soma += andaram(a.antes, olhos).soma;
    a.antes = olhos.map((o) => [...o]);
    const tudo = a.distancia !== distancia || a.pelaCaixa !== pelaCaixa || !(a.soma < 1e9);
    if (tudo) {
      a.soma = 0;
      a.distancia = distancia;
      a.pelaCaixa = pelaCaixa;
    }
    for (const o of this._lodsSecos)
      if (tudo || o._rever <= a.soma) {
        if (dividido) [x, y, z] = olhoPerto(olhos, o.t[0], o.t[1], o.t[2]);
        o._escolher(x, y, z, distancia, pelaCaixa);
        o._rever = a.soma + o._folga;
      }
  }

  // olhos: onde está cada câmara. Com o ecrã dividido escolhe-se uma vez para todas: conta a que está mais perto.
  _escolherNiveis(olhos, dt, partes = null) {
    const op = this._opcoesNivel();
    const detalheNivel = this._ajustes.detalhe ?? op.detalhe ?? 1;
    const distancia = this.distanciaLod * detalheNivel * (this._detalheAuto ?? 1);
    const alcanceSombra = this.alcanceSombra * (op.alcanceSombra ?? 1);
    const minimoSombra = Math.max(this.lodSombra, op.lodSombra ?? 0);
    for (const par of this._comLonge) par.escolher(olhos, distancia, dt);
    if (!this._lods.size) return;
    const [x, y, z] = olhos[0];
    const pelaCaixa = this.lodPelaCaixa;
    if (this._lodsVelhos) {
      this._lodsSecos = [...this._lods].filter((o) => !o._escolherSuave);
      this._haSuaves = this._lodsSecos.length < this._lods.size;
      this._lista = null;
      this._lodsVelhos = false;
    }
    if (this._lodsSecos.length) this._escolherSecos(olhos, distancia, pelaCaixa, !!partes);
    if (!this._haSuaves) return;
    const c = (this._contexto ||= { trocar: this._aTrocar, antes: null });
    // um salto da câmara (corte de cena, renascer) troca logo tudo: não há nada para suavizar
    const { soma, maior } = andaram(c.antes, olhos);
    const salto = maior > 6;
    // quanto a câmara já andou: nenhuma cópia muda de nível sem ela andar a sua folga
    c.soma = c.antes ? c.soma + soma : Infinity;
    c.antes = olhos.map((o) => [...o]);
    const semImagens = this._modo === "arame" || this._modo === "solido";
    const pergunta =
      semImagens !== c.semImagens ||
      distancia !== c.distancia ||
      pelaCaixa !== c.pelaCaixa ||
      alcanceSombra !== c.alcanceSombra ||
      minimoSombra !== c.minimo ||
      !(c.soma < 1e9);
    if (!(c.soma < 1e9)) c.soma = 0;
    c.vez = (c.vez | 0) + 1;
    Object.assign(c, {
      x,
      y,
      z,
      distancia,
      pelaCaixa,
      suave: !salto && dt > 0,
      minimo: minimoSombra,
      alcanceSombra,
      semImagens,
    });
    // só faz sombra o que cai no mapa do sol; com focos de sombra, tudo pode fazer
    const s = this.sol;
    const focos = [...this.luzes].some((l) => l.visivel && l.sombra && l.tipo === "foco");
    c.luz = null;
    let solMudou = false;
    if (!partes && !focos && s && s.sombra && s.intensidade > 0) {
      this._sombraSol();
      c.luz = this._planosDe(this._vpSol, this._planosSombra);
      const vpAntes = (c.vpSol ||= new Float32Array(16).fill(NaN));
      for (let i = 0; i < 16; i++) {
        if (vpAntes[i] !== this._vpSol[i]) {
          solMudou = true;
          vpAntes.set(this._vpSol);
          break;
        }
      }
    } else if (c.vpSol) {
      c.vpSol = null;
      solMudou = true;
    }
    for (const p of this._aTrocar) {
      const segundos = Math.max(1e-3, p.dono.segundos ?? this.lodSuave);
      if (p.avancar(dt / segundos)) this._aTrocar.delete(p);
    }
    // lista compacta (centro e raio seguidos na memória): com milhares de plantas, quase todas se despacham aqui sem lhes tocar
    if (!this._lista) {
      const todos = [...this._lods].filter((o) => o._escolherSuave);
      this._lista = {
        o: todos,
        m: new Float32Array(todos.length * 4),
        visto: new Uint8Array(todos.length).fill(2),
        rever: new Float64Array(todos.length),
      };
      todos.forEach((o, i) => {
        o._k = i;
        this._lodsMudados.add(o);
      });
    }
    const { o: lista, m, visto, rever } = this._lista;
    const V = partes ? partes[0].planos : this._planosDe(this._vp, this._planos);
    const vez = c.vez;
    const paredes = partes ? null : this._paredes;
    for (const o of this._lodsMudados) {
      if (o._k < 0 || lista[o._k] !== o) continue;
      const i = o._k * 4;
      m[i] = o.t[0];
      m[i + 1] = o.t[1];
      m[i + 2] = o.t[2];
      m[i + 3] = -o._medir()[0];
      visto[o._k] = 2;
    }
    this._lodsMudados.clear();
    if (pergunta || solMudou) rever.fill(0);
    for (let k = 0, i = 0; k < lista.length; k++, i += 4) {
      const px = m[i];
      const py = m[i + 1];
      const pz = m[i + 2];
      const r = m[i + 3];
      let vista =
        V[0] * px + V[1] * py + V[2] * pz + V[3] >= r &&
        V[4] * px + V[5] * py + V[6] * pz + V[7] >= r &&
        V[8] * px + V[9] * py + V[10] * pz + V[11] >= r &&
        V[12] * px + V[13] * py + V[14] * pz + V[15] >= r &&
        V[16] * px + V[17] * py + V[18] * pz + V[19] >= r &&
        V[20] * px + V[21] * py + V[22] * pz + V[23] >= r;
      if (partes) {
        for (let q = 1; q < partes.length && !vista; q++)
          vista = dentroDosPlanos(partes[q].planos, px, py, pz, r);
        [c.x, c.y, c.z] = olhoPerto(olhos, px, py, pz);
      }
      if (
        vista &&
        paredes !== null &&
        (visto[k] !== 1 || ((k + vez) & 3) === 0) &&
        paredes.tapada(px, py, pz, -r)
      ) {
        vista = false;
        this.estatisticas.tapados++;
      }
      // visível sem mudança de nível nem de sol: não precisa rever; fora de vista: basta rever um oitavo de cada vez
      if (vista ? visto[k] === 1 && rever[k] > c.soma : visto[k] === 0 && (k + vez) & 7) continue;
      visto[k] = vista ? 1 : 0;
      rever[k] = c.soma + lista[k]._escolherSuave(c, vista);
    }
  }
}
