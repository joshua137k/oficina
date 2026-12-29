// Formas básicas. Devolvem { posicao, normal, uv, indices }.
export { simplificar } from "./simplificar.js";

function montar(p, n, u, i) {
  return {
    posicao: new Float32Array(p),
    normal: new Float32Array(n),
    uv: new Float32Array(u),
    indices: new Uint32Array(i),
  };
}

export function caixa(l = 1, a = 1, c = 1) {
  const p = [];
  const n = [];
  const u = [];
  const idx = [];
  const faces = [
    [
      [1, 0, 0],
      [0, 0, -1],
      [0, 1, 0],
    ],
    [
      [-1, 0, 0],
      [0, 0, 1],
      [0, 1, 0],
    ],
    [
      [0, 1, 0],
      [1, 0, 0],
      [0, 0, -1],
    ],
    [
      [0, -1, 0],
      [1, 0, 0],
      [0, 0, 1],
    ],
    [
      [0, 0, 1],
      [1, 0, 0],
      [0, 1, 0],
    ],
    [
      [0, 0, -1],
      [-1, 0, 0],
      [0, 1, 0],
    ],
  ];
  const m = [l / 2, a / 2, c / 2];
  for (const [f, d, s] of faces) {
    const base = p.length / 3;
    for (const [x, y] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      for (let k = 0; k < 3; k++) p.push((f[k] + d[k] * x + s[k] * y) * m[k]);
      n.push(...f);
      u.push((x + 1) / 2, (1 - y) / 2);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return montar(p, n, u, idx);
}

// superfície de revolução: perfil = lista de [raio, y, nr, ny], de baixo para cima
function revolucao(perfil, seg) {
  const p = [];
  const n = [];
  const u = [];
  const idx = [];
  perfil.forEach(([r, y, nr, ny], j) => {
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      p.push(r * s, y, r * c);
      n.push(nr * s, ny, nr * c);
      u.push(i / seg, 1 - j / (perfil.length - 1));
    }
  });
  for (let j = 0; j < perfil.length - 1; j++)
    for (let i = 0; i < seg; i++) {
      // nas pontas (raio 0) e onde dois anéis coincidem há triângulos sem área: não vão para a placa
      const a = j * (seg + 1) + i;
      const b = a + seg + 1;
      const [r0, y0] = perfil[j];
      const [r1, y1] = perfil[j + 1];
      if (Math.abs(r0 - r1) < 1e-9 && Math.abs(y0 - y1) < 1e-9) continue;
      if (r0 > 1e-9) idx.push(a, a + 1, b + 1);
      if (r1 > 1e-9) idx.push(a, b + 1, b);
    }
  return montar(p, n, u, idx);
}

export function esfera(raio = 0.5, seg = 16) {
  const aneis = Math.max(4, seg >> 1);
  const perfil = [];
  for (let j = 0; j <= aneis; j++) {
    const a = -Math.PI / 2 + (j / aneis) * Math.PI;
    perfil.push([Math.cos(a) * raio, Math.sin(a) * raio, Math.cos(a), Math.sin(a)]);
  }
  return revolucao(perfil, seg);
}

export function capsula(raio = 0.4, altura = 1.6, seg = 14) {
  const meia = Math.max(0, altura / 2 - raio);
  const aneis = 5;
  const perfil = [];
  for (const [lado, de, ate] of [
    [-1, -Math.PI / 2, 0],
    [1, 0, Math.PI / 2],
  ])
    for (let j = 0; j <= aneis; j++) {
      const a = de + (j / aneis) * (ate - de);
      perfil.push([Math.cos(a) * raio, Math.sin(a) * raio + lado * meia, Math.cos(a), Math.sin(a)]);
    }
  return revolucao(perfil, seg);
}

export function cilindro(raio = 0.5, altura = 1, seg = 16, raioCima = raio) {
  const h = altura / 2;
  const inclinacao = (raio - raioCima) / altura;
  const l = Math.hypot(1, inclinacao);
  // as tampas repetem os vértices da borda para terem a sua própria normal
  return revolucao(
    [
      [0, -h, 0, -1],
      [raio, -h, 0, -1],
      [raio, -h, 1 / l, inclinacao / l],
      [raioCima, h, 1 / l, inclinacao / l],
      [raioCima, h, 0, 1],
      [0, h, 0, 1],
    ],
    seg,
  );
}

export function plano(largura = 1, comprimento = 1, divisoes = 1) {
  const p = [];
  const n = [];
  const u = [];
  const idx = [];
  for (let j = 0; j <= divisoes; j++)
    for (let i = 0; i <= divisoes; i++) {
      p.push((i / divisoes - 0.5) * largura, 0, (j / divisoes - 0.5) * comprimento);
      n.push(0, 1, 0);
      u.push(i / divisoes, j / divisoes);
    }
  for (let j = 0; j < divisoes; j++)
    for (let i = 0; i < divisoes; i++) {
      const a = j * (divisoes + 1) + i;
      const b = a + divisoes + 1;
      idx.push(a, b, b + 1, a, b + 1, a + 1);
    }
  return montar(p, n, u, idx);
}

/** Toroide (anel / donut): raioMaior do centro ao tubo, raioMenor do tubo. */
export function toroide(raioMaior = 0.35, raioMenor = 0.15, seg = 24, aneis = Math.max(8, seg >> 1)) {
  const p = [];
  const n = [];
  const u = [];
  const idx = [];
  for (let j = 0; j <= aneis; j++) {
    const v = (j / aneis) * Math.PI * 2;
    const cv = Math.cos(v);
    const sv = Math.sin(v);
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const r = raioMaior + raioMenor * cv;
      p.push(r * sa, raioMenor * sv, r * ca);
      n.push(cv * sa, sv, cv * ca);
      u.push(i / seg, j / aneis);
    }
  }
  for (let j = 0; j < aneis; j++)
    for (let i = 0; i < seg; i++) {
      const a = j * (seg + 1) + i;
      const b = a + seg + 1;
      idx.push(a, a + 1, b + 1, a, b + 1, b);
    }
  return montar(p, n, u, idx);
}

/** Prisma triangular reto com base centrada e altura total. */
export function prisma(largura = 1, altura = 1, comprimento = 1) {
  const w = largura / 2;
  const h = altura / 2;
  const c = comprimento / 2;
  const p = [];
  const n = [];
  const u = [];
  const idx = [];
  const face = (pts, nx, ny, nz, uvs) => {
    const base = p.length / 3;
    pts.forEach((pt, k) => {
      p.push(...pt);
      n.push(nx, ny, nz);
      u.push(...(uvs ? uvs[k] : [0, 0]));
    });
    if (pts.length === 3) idx.push(base, base + 1, base + 2);
    else idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const norm = (ax, ay, az, bx, by, bz) => {
    const x = ay * bz - az * by;
    const y = az * bx - ax * bz;
    const z = ax * by - ay * bx;
    const l = Math.hypot(x, y, z) || 1;
    return [x / l, y / l, z / l];
  };
  const a0 = [-w, -h, c];
  const b0 = [w, -h, c];
  const t0 = [0, h, c];
  const a1 = [-w, -h, -c];
  const b1 = [w, -h, -c];
  const t1 = [0, h, -c];
  face([a0, b0, t0], 0, 0, 1, [[0, 1], [1, 1], [0.5, 0]]);
  face([b1, a1, t1], 0, 0, -1, [[0, 1], [1, 1], [0.5, 0]]);
  face([a1, b1, b0, a0], 0, -1, 0, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  const nd = norm(b1[0] - b0[0], b1[1] - b0[1], b1[2] - b0[2], t0[0] - b0[0], t0[1] - b0[1], t0[2] - b0[2]);
  face([b0, b1, t1, t0], ...nd, [[0, 1], [1, 1], [1, 0], [0, 0]]);
  const ne = norm(a0[0] - a1[0], a0[1] - a1[1], a0[2] - a1[2], t1[0] - a1[0], t1[1] - a1[1], t1[2] - a1[2]);
  face([a1, a0, t0, t1], ...ne, [[0, 1], [1, 1], [1, 0], [0, 0]]);
  return montar(p, n, u, idx);
}

/** Tubo oco (cilindro sem tampas, com parede externa e interna). */
export function tubo(raioExterno = 0.5, raioInterno = 0.35, altura = 1, seg = 24) {
  const h = altura / 2;
  const r = Math.max(0.001, Math.min(raioInterno, raioExterno - 0.001));
  return revolucao(
    [
      [r, -h, 0, -1],
      [raioExterno, -h, 0, -1],
      [raioExterno, -h, 1, 0],
      [raioExterno, h, 1, 0],
      [raioExterno, h, 0, 1],
      [r, h, 0, 1],
      [r, h, -1, 0],
      [r, -h, -1, 0],
      [r, -h, 0, -1],
    ],
    seg,
  );
}

/** Fita (faixa curva ou reta) com largura, comprimento e divisões. */
export function fita(largura = 0.2, comprimento = 2, divisoes = 16, ondulacao = 0) {
  const p = [];
  const n = [];
  const u = [];
  const idx = [];
  const segs = Math.max(1, divisoes);
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const z = (t - 0.5) * comprimento;
    const x = ondulacao ? Math.sin(t * Math.PI * 2) * ondulacao : 0;
    const dx = ondulacao ? Math.cos(t * Math.PI * 2) * ondulacao * Math.PI * 2 : 0;
    const nx = -dx;
    const ny = comprimento;
    const l = Math.hypot(nx, ny) || 1;
    p.push(x - largura / 2, 0, z, x + largura / 2, 0, z);
    n.push(nx / l, ny / l, 0, nx / l, ny / l, 0);
    u.push(0, t, 1, t);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    idx.push(a, a + 2, a + 3, a, a + 3, a + 1);
  }
  return montar(p, n, u, idx);
}
