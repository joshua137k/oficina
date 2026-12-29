// Envoltória convexa 3D (Quickhull incremental simplificado) a partir de qualquer malha.
// Útil para gerar colisores convexos aproximados a partir de modelos .glb/.obj.

const EPS = 1e-6;

function sub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function distPlano(f, p) {
  return dot(f.n, p) - f.d;
}

function fazerFace(pts, a, b, c, centro) {
  const pa = pts[a];
  const pb = pts[b];
  const pc = pts[c];
  let n = cross(sub(pb, pa), sub(pc, pa));
  const l = Math.hypot(n[0], n[1], n[2]);
  if (l < EPS) return null;
  n = [n[0] / l, n[1] / l, n[2] / l];
  let i1 = b;
  let i2 = c;
  let d = dot(n, pa);
  if (dot(n, centro) > d) {
    n = [-n[0], -n[1], -n[2]];
    d = -d;
    i1 = c;
    i2 = b;
  }
  return { v: [a, i1, i2], n, d, viva: true };
}

/**
 * Calcula a envoltória convexa 3D de uma malha `{ posicao }`.
 * Em caso de malha degenerada (coplanar/colinear), devolve os 8 cantos da caixa envolvente.
 * @param {{ posicao: Float32Array | number[] }} geo
 * @param {object} [opcoes]
 * @param {number} [opcoes.maxVertices=64] Limite prático para não pesar em malhas gigantes.
 * @returns {{ vertices: Array<[number, number, number]>, faces: Array<[number, number, number]>, centro: [number, number, number], min: [number, number, number], max: [number, number, number], raio: number }}
 */
export function convexoDe(geo, { maxVertices = 64 } = {}) {
  const pos = geo.posicao ?? geo;
  const total = Math.floor(pos.length / 3);
  if (total === 0) {
    return { vertices: [], faces: [], centro: [0, 0, 0], min: [0, 0, 0], max: [0, 0, 0], raio: 0 };
  }

  // Remove duplicados e calcula caixa envolvente
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const vistos = new Set();
  const pts = [];
  for (let i = 0; i < total; i++) {
    const x = pos[i * 3];
    const y = pos[i * 3 + 1];
    const z = pos[i * 3 + 2];
    if (x < min[0]) min[0] = x; if (x > max[0]) max[0] = x;
    if (y < min[1]) min[1] = y; if (y > max[1]) max[1] = y;
    if (z < min[2]) min[2] = z; if (z > max[2]) max[2] = z;
    const ch = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
    if (!vistos.has(ch)) {
      vistos.add(ch);
      pts.push([x, y, z]);
    }
  }

  const centro = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  let raio = 0;
  for (const p of pts) {
    const r = Math.hypot(p[0] - centro[0], p[1] - centro[1], p[2] - centro[2]);
    if (r > raio) raio = r;
  }

  const caixaFallback = () => {
    const v = [
      [min[0], min[1], min[2]],
      [max[0], min[1], min[2]],
      [max[0], max[1], min[2]],
      [min[0], max[1], min[2]],
      [min[0], min[1], max[2]],
      [max[0], min[1], max[2]],
      [max[0], max[1], max[2]],
      [min[0], max[1], max[2]],
    ];
    const f = [
      [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7],
      [0, 1, 5], [0, 5, 4], [2, 3, 7], [2, 7, 6],
      [0, 4, 7], [0, 7, 3], [1, 2, 6], [1, 6, 5],
    ];
    return { vertices: v, faces: f, centro, min, max, raio };
  };

  if (pts.length < 4) return caixaFallback();

  // Sub-amostragem determinística se exceder maxVertices * 4
  let amostra = pts;
  const limite = Math.max(16, maxVertices * 4);
  if (pts.length > limite) {
    const passo = pts.length / limite;
    amostra = [];
    for (let i = 0; i < limite; i++) amostra.push(pts[Math.floor(i * passo)]);
  }

  // Encontra tetraedro inicial
  let i0 = 0;
  let i1 = 0;
  for (let i = 1; i < amostra.length; i++) {
    if (amostra[i][0] < amostra[i0][0]) i0 = i;
    if (amostra[i][0] > amostra[i1][0]) i1 = i;
  }
  if (i0 === i1) return caixaFallback();

  let i2 = -1;
  let maxD = EPS;
  const ab = sub(amostra[i1], amostra[i0]);
  const abLen = Math.hypot(ab[0], ab[1], ab[2]) || 1;
  for (let i = 0; i < amostra.length; i++) {
    if (i === i0 || i === i1) continue;
    const cr = cross(ab, sub(amostra[i], amostra[i0]));
    const d = Math.hypot(cr[0], cr[1], cr[2]) / abLen;
    if (d > maxD) {
      maxD = d;
      i2 = i;
    }
  }
  if (i2 < 0) return caixaFallback();

  const nBase = cross(sub(amostra[i1], amostra[i0]), sub(amostra[i2], amostra[i0]));
  const nLen = Math.hypot(nBase[0], nBase[1], nBase[2]) || 1;
  const nU = [nBase[0] / nLen, nBase[1] / nLen, nBase[2] / nLen];
  const dBase = dot(nU, amostra[i0]);
  let i3 = -1;
  maxD = EPS;
  for (let i = 0; i < amostra.length; i++) {
    if (i === i0 || i === i1 || i === i2) continue;
    const d = Math.abs(dot(nU, amostra[i]) - dBase);
    if (d > maxD) {
      maxD = d;
      i3 = i;
    }
  }
  if (i3 < 0) return caixaFallback();

  const cT = [
    (amostra[i0][0] + amostra[i1][0] + amostra[i2][0] + amostra[i3][0]) / 4,
    (amostra[i0][1] + amostra[i1][1] + amostra[i2][1] + amostra[i3][1]) / 4,
    (amostra[i0][2] + amostra[i1][2] + amostra[i2][2] + amostra[i3][2]) / 4,
  ];
  const usados = new Set([i0, i1, i2, i3]);
  const faces = [
    fazerFace(amostra, i0, i1, i2, cT),
    fazerFace(amostra, i0, i1, i3, cT),
    fazerFace(amostra, i0, i2, i3, cT),
    fazerFace(amostra, i1, i2, i3, cT),
  ].filter(Boolean);
  if (faces.length < 4) return caixaFallback();

  // Expansão incremental (convex hull)
  for (let pi = 0; pi < amostra.length && usados.size < maxVertices; pi++) {
    if (usados.has(pi)) continue;
    const p = amostra[pi];
    const visiveis = [];
    for (const f of faces) {
      if (f.viva && distPlano(f, p) > EPS) visiveis.push(f);
    }
    if (!visiveis.length) continue;
    usados.add(pi);
    for (const f of visiveis) f.viva = false;

    // Arestas do horizonte (aparecem uma única vez nas faces visíveis)
    const contagem = new Map();
    const direcao = new Map();
    for (const f of visiveis) {
      for (let e = 0; e < 3; e++) {
        const u = f.v[e];
        const w = f.v[(e + 1) % 3];
        const k = u < w ? `${u}_${w}` : `${w}_${u}`;
        contagem.set(k, (contagem.get(k) ?? 0) + 1);
        direcao.set(k, [u, w]);
      }
    }
    for (const [k, c] of contagem) {
      if (c !== 1) continue;
      const [u, w] = direcao.get(k);
      const nf = fazerFace(amostra, u, w, pi, cT);
      if (nf) faces.push(nf);
    }
  }

  const vivas = faces.filter((f) => f.viva);
  if (vivas.length < 4) return caixaFallback();

  // Reindexa apenas os vértices usados no casco
  const remapa = new Map();
  const vertices = [];
  const facesOut = [];
  for (const f of vivas) {
    const tri = [0, 0, 0];
    for (let e = 0; e < 3; e++) {
      const idx = f.v[e];
      let ni = remapa.get(idx);
      if (ni === undefined) {
        ni = vertices.length;
        remapa.set(idx, ni);
        vertices.push(amostra[idx]);
      }
      tri[e] = ni;
    }
    facesOut.push(tri);
  }
  return { vertices, faces: facesOut, centro, min, max, raio };
}
