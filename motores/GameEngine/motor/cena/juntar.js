// Juntar no jogo: as malhas paradas dentro de um nó passam a poucas malhas grandes, por material e por zona. Menos chamadas de desenho.
// No editor as peças continuam separadas.
//
// As peças não desaparecem: cada Objeto fica guardado, fora do desenho, e sabe em que malha está (o._junto). Se um guião ou um Animador
// a mexer, pintar, esconder ou remover, ela sai da malha grande e volta a desenhar-se sozinha. Só se apagam os triângulos dela.
import { bolaDe } from "../r3d/objetos.js";

// cópias iguais já são uma só chamada: um grupo muito repetido, junto, só gastava memória
const MUITAS = 8;
const VERTICES_REPETIDOS = 40000;

function rodarQuat(q, x, y, z, out) {
  const qx = q[4];
  const qy = q[5];
  const qz = q[6];
  const qw = q[7];
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  out[0] = x + qw * tx + (qy * tz - qz * ty);
  out[1] = y + qw * ty + (qz * tx - qx * tz);
  out[2] = z + qw * tz + (qx * ty - qy * tx);
}

function podeJuntar(o) {
  if (
    !o?.vivo ||
    o._i < 0 ||
    o._junto ||
    !o._lote ||
    o._niveis ||
    o._ossos ||
    o._segue ||
    o.e[7] < 1
  )
    return false;
  const { malha, material: m, juntas } = o._lote;
  const geo = malha?.geo;
  if (juntas || !geo?.posicao || !geo.indices?.length || geo.viva || geo.ossos || geo.ocultador)
    return false;
  // transparentes: a ordem em que se desenham conta. vertice() e fragmento: podem usar a posição da peça
  return !(m.transparente || m.fundo || m.particulas || m.ferramenta || m.vertice || m.fragmento);
}

/** Materiais sem texturas nem código que só diferem na cor (os de um .glb do Blender) juntam-se: a cor vai para os vértices. */
function familiaDe(m) {
  if (
    m.textura ||
    m.superficie ||
    m.defines.length ||
    Object.keys(m.uniforms).length ||
    m._doMotor ||
    m.cor[3] !== 1
  )
    return null;
  return JSON.stringify([m.brilho, m.emissivo, [...m.emissivoLinear], m.duplaFace, m.corte]);
}
const brancos = new WeakMap(); // render -> família -> material branco
function brancoDe(render, m, familia) {
  let c = brancos.get(render);
  if (!c) brancos.set(render, (c = new Map()));
  if (!c.has(familia))
    c.set(
      familia,
      render.material({
        brilho: m.brilho,
        emissivo: m.emissivo,
        emissivoLinear: [...m.emissivoLinear],
        duplaFace: m.duplaFace,
        corte: m.corte,
        corLinear: [1, 1, 1, 1],
      }),
    );
  return c.get(familia);
}

/** Uma malha grande e as peças que lá estão. */
class Junto {
  constructor(render, pecas, { sombra, emissivo, material, zona, tingir, grupoVisual }) {
    this.render = render;
    this.zona = zona;
    this.sujo = false;
    this.escondidas = 0;
    this.pecas = new Set();
    let nv = 0;
    let ni = 0;
    let comCor = false;
    for (const o of pecas) {
      const g = o._lote.malha.geo;
      const e = o.e;
      const c = o._lote.material.cor;
      nv += g.posicao.length / 3;
      ni += g.indices.length;
      comCor ||=
        !!g.cor ||
        e[4] !== 1 ||
        e[5] !== 1 ||
        e[6] !== 1 ||
        (tingir && (c[0] !== 1 || c[1] !== 1 || c[2] !== 1));
    }
    const posicao = new Float32Array(nv * 3);
    const normal = new Float32Array(nv * 3);
    const uv = new Float32Array(nv * 2);
    const cor = comCor ? new Float32Array(nv * 4) : null;
    const indices = nv < 65536 ? new Uint16Array(ni) : new Uint32Array(ni);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    const r = [0, 0, 0];
    let v0 = 0;
    let i0 = 0;
    for (const o of pecas) {
      const { posicao: gp, normal: gn, uv: gu, cor: gc, indices: gi } = o._lote.malha.geo;
      const { t, e } = o;
      const n = gp.length / 3;
      const tinta = tingir ? o._lote.material.cor : [1, 1, 1];
      const inv = [0, 1, 2].map((k) => (Math.abs(e[k]) > 1e-9 ? 1 / e[k] : 1));
      for (let i = 0; i < n; i++) {
        const a = i * 3;
        const b = (v0 + i) * 3;
        rodarQuat(t, gp[a] * e[0], gp[a + 1] * e[1], gp[a + 2] * e[2], r);
        for (let k = 0; k < 3; k++) {
          const p = (posicao[b + k] = r[k] + t[k]);
          if (p < min[k]) min[k] = p;
          if (p > max[k]) max[k] = p;
        }
        if (gn) rodarQuat(t, gn[a] * inv[0], gn[a + 1] * inv[1], gn[a + 2] * inv[2], r);
        else r.fill(0.577);
        const l = Math.hypot(r[0], r[1], r[2]) || 1;
        normal[b] = r[0] / l;
        normal[b + 1] = r[1] / l;
        normal[b + 2] = r[2] / l;
        if (gu) {
          uv[(v0 + i) * 2] = gu[i * 2];
          uv[(v0 + i) * 2 + 1] = gu[i * 2 + 1];
        }
        if (cor) {
          const c = (v0 + i) * 4;
          for (let k = 0; k < 3; k++) cor[c + k] = (gc ? gc[i * 4 + k] : 1) * e[4 + k] * tinta[k];
          cor[c + 3] = gc ? gc[i * 4 + 3] : 1;
        }
      }
      const vira = e[0] * e[1] * e[2] < 0;
      for (let i = 0; i < gi.length; i += 3) {
        indices[i0 + i] = gi[i] + v0;
        indices[i0 + i + 1] = gi[i + (vira ? 2 : 1)] + v0;
        indices[i0 + i + 2] = gi[i + (vira ? 1 : 2)] + v0;
      }
      const lugar = {
        grupo: this,
        de: i0,
        n: gi.length,
        t: Float32Array.from(t),
        e: Float32Array.from(e),
        escondida: false,
      };
      o._lote.tirar(o);
      o._junto = lugar;
      this.pecas.add(o);
      v0 += n;
      i0 += gi.length;
    }
    this.geo = { posicao, normal, uv, ...(cor ? { cor } : null), indices, limites: { min, max } };
    this.obj = render.comGrupoVisual(grupoVisual, () =>
      render.criar(this.geo, material, { sombra, emissivo }),
    );
  }

  /** A peça foi escrita. Se mudou mesmo, sai daqui e desenha-se sozinha. */
  mexeu(o) {
    const { t, e } = o._junto;
    for (let i = 0; i < 8; i++)
      if (t[i] !== o.t[i] || e[i] !== o.e[i]) return this.soltar(o, !o._junto.escondida);
  }
  esconder(o, v) {
    if (o._junto.escondida === v) return;
    o._junto.escondida = v;
    this.escondidas += v ? 1 : -1;
    this.sujo = true;
  }
  /** Tira a peça da malha grande. mostrar: volta a desenhar-se no grupo de cópias dela. */
  soltar(o, mostrar) {
    const { de, n, escondida } = o._junto;
    o._junto = null;
    this.pecas.delete(o);
    if (escondida) this.escondidas--;
    if (this.obj) this.render.apagarTriangulos(this.geo, de, n);
    this.obj?._escrever(); // as sombras guardadas têm de saber
    if (mostrar) o._lote.juntar(o);
    this.sujo = true;
  }
  /** Antes de desenhar: esconder tudo de uma vez (o pai escondeu-se) não desfaz nada; esconder uma peça solta-a. */
  arrumar() {
    if (!this.sujo) return;
    this.sujo = false;
    if (!this.pecas.size) return this.apagar();
    const todas = this.escondidas === this.pecas.size;
    if (this.escondidas && !todas)
      for (const o of [...this.pecas]) if (o._junto.escondida) this.soltar(o, false);
    this.sujo = false;
    if (this.obj.visivel === todas) this.obj.visivel = !todas;
  }
  apagar() {
    this.obj?.remover();
    if (this.obj) this.render.libertarMalha(this.geo);
    this.obj = null;
  }
  /** Vai-se embora sem voltar a mostrar as peças. */
  largar() {
    this.apagar();
    for (const o of this.pecas) o._junto = null;
    this.pecas.clear();
  }
  /** Desfaz tudo: as peças voltam a desenhar-se uma a uma. */
  desfazer() {
    this.apagar();
    for (const o of this.pecas) {
      const v = !o._junto.escondida;
      o._junto = null;
      if (v) o._lote.juntar(o);
    }
    this.pecas.clear();
  }
}

/**
 * Junta as malhas paradas dentro de «raiz». Só o faz quando poupa chamadas.
 * Devolve { juntos, antes (peças), depois (malhas), zonas, chamadasAntes, chamadasDepois } (as chamadas são sem sombras e com tudo à vista).
 */
export function juntarMalhasDoNo(raiz, { tamanhoZona = 28 } = {}) {
  const render = raiz.jogo?.render;
  const saida = { juntos: [], antes: 0, depois: 0, zonas: 0, chamadasAntes: 0, chamadasDepois: 0 };
  if (!render) return saida;

  const lista = new Set();
  (function apanhar(n) {
    // um nó que se mexe, ou que se desenha à sua maneira, diz «static juntavel = false»; vale para as classes que nascem dele
    if (
      n.libertado ||
      n.visivel === false ||
      n.constructor.juntavel === false ||
      (n !== raiz && n.juntarNoJogo)
    )
      return;
    if (n.modelo) {
      if (!n.animacao && !n.modelo.aoLonge) {
        n.modelo._atualizar();
        for (const p of n.modelo._partes) if (podeJuntar(p.obj)) lista.add(p.obj);
      }
    } else if (Array.isArray(n.objetos)) for (const o of n.objetos) if (podeJuntar(o)) lista.add(o);
    for (const f of n.filhos) apanhar(f);
  })(raiz);

  // as que se podem desenhar com o mesmo material
  const familias = new Map();
  const centro = [0, 0, 0];
  const zonas = new Set();
  for (const o of lista) {
    const { material, sombra, grupoVisual } = o._lote;
    const f = familiaDe(material);
    const k = `${f ?? material.id}|${+sombra}|${o.e[3]}|${grupoVisual}`;
    let g = familias.get(k);
    if (!g)
      familias.set(
        k,
        (g = { familia: f, material, sombra, grupoVisual, emissivo: o.e[3], lotes: new Map() }),
      );
    const l = g.lotes.get(o._lote);
    if (l) l.push(o);
    else g.lotes.set(o._lote, [o]);
  }
  for (const f of familias.values()) {
    for (const [l, os] of f.lotes)
      if (os.length >= MUITAS && (os.length * l.malha.geo.posicao.length) / 3 > VERTICES_REPETIDOS)
        f.lotes.delete(l);
    const porZona = new Map();
    // quanto de cada chamada é destas peças: se outro sítio também a usa, ela não desaparece por nossa causa
    const parte = (l) => f.lotes.get(l).length / l.n;
    for (const [l, os] of f.lotes) {
      for (const o of os) {
        const [x, y, z] = bolaDe(l.malha);
        rodarQuat(o.t, x * o.e[0], y * o.e[1], z * o.e[2], centro);
        const zona =
          tamanhoZona > 0
            ? `${Math.floor((centro[0] + o.t[0]) / tamanhoZona)},${Math.floor((centro[2] + o.t[2]) / tamanhoZona)}`
            : "0,0";
        const q = porZona.get(zona);
        if (q) q.push(o);
        else porZona.set(zona, [o]);
      }
    }
    const grupos = [...porZona].filter(([, os]) => os.length > 1);
    const sobram = new Set(
      [...porZona].filter(([, os]) => os.length === 1).map(([, [o]]) => o._lote),
    );
    const soma = (ls) => [...ls].reduce((q, l) => q + parte(l), 0);
    const antes = soma(f.lotes.keys());
    const depois = grupos.length + soma(sobram);
    if (depois >= antes) continue;
    saida.chamadasAntes += Math.round(antes);
    saida.chamadasDepois += Math.round(depois);
    const misturado =
      f.familia !== null && new Set([...f.lotes.keys()].map((l) => l.material)).size > 1;
    for (const [zona, os] of grupos) {
      saida.antes += os.length;
      zonas.add(zona);
      saida.juntos.push(
        new Junto(render, os, {
          sombra: f.sombra,
          grupoVisual: f.grupoVisual,
          emissivo: f.emissivo,
          material: misturado ? brancoDe(render, f.material, f.familia) : f.material,
          tingir: misturado,
          zona,
        }),
      );
    }
  }
  saida.depois = saida.juntos.length;
  saida.zonas = zonas.size;
  return saida;
}
