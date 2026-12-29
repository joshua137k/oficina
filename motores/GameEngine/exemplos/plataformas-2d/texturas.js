// Mosaicos gerados por código, cada um com a sua cor e o seu mapa de normais (para as luzes 2D).

const N = 64;
const ruido = (x, y) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** desenho(x, y) devolve [r, g, b, altura]; a altura dá o relevo. */
function mosaico(desenho, relevo = 2.5) {
  const cor = new Uint8Array(N * N * 4), normais = new Uint8Array(N * N * 4), h = new Float32Array(N * N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const [r, g, b, a] = desenho(x, y);
      cor.set([r, g, b, 255], (y * N + x) * 4);
      h[y * N + x] = a;
    }
  const ler = (x, y) => h[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const nx = (ler(x - 1, y) - ler(x + 1, y)) * relevo;
      // a linha 0 da imagem é o topo; no mundo o Y aponta para cima
      const ny = (ler(x, y + 1) - ler(x, y - 1)) * relevo;
      const l = Math.hypot(nx, ny, 1);
      normais.set([(nx / l + 1) * 127.5, (ny / l + 1) * 127.5, (1 / l + 1) * 127.5, 255], (y * N + x) * 4);
    }
  return { imagem: { width: N, height: N, data: cor }, normais: { width: N, height: N, data: normais } };
}

const bisel = (x, y, l, a, m) => Math.min(1, Math.max(0, Math.min(x, y, l - 1 - x, a - 1 - y) / m));

export function tijolo(base = [128, 92, 78]) {
  return mosaico((x, y) => {
    const fila = Math.floor(y / 16), xx = (x + (fila % 2) * 16) % 32, yy = y % 16;
    const junta = xx < 2 || yy < 2;
    const grao = ruido(x, y) * 0.18 + ruido(Math.floor((x + (fila % 2) * 16) / 32) % 2, fila) * 0.2 + 0.8;
    if (junta) return [58, 52, 56, 0];
    return [base[0] * grao, base[1] * grao, base[2] * grao, bisel(xx - 2, yy - 2, 30, 14, 4) * 2 + ruido(x >> 1, y >> 1) * 0.35];
  });
}

export function metal() {
  return mosaico((x, y) => {
    const rebite = Math.min(...[[8, 8], [55, 8], [8, 55], [55, 55]].map(([a, b]) => Math.hypot(x - a, y - b)));
    const risca = ruido(0, y) * 14;
    const alt = bisel(x, y, N, N, 5) * 2.2 + Math.max(0, 1 - rebite / 4) * 1.5;
    const c = rebite < 4 ? 175 : 112 + risca;
    return [c * 0.86, c * 0.95, c * 1.08, alt];
  });
}

export function caixote() {
  return mosaico((x, y) => {
    const moldura = x < 9 || y < 9 || x > 54 || y > 54;
    const diagonal = Math.abs(x - y) < 6;
    const veio = ruido(moldura ? y >> 3 : x >> 3, 1) * 0.15 + ruido(x, y >> 4) * 0.12 + 0.82;
    const k = moldura || diagonal ? 1 : 0.78;
    const alt = (moldura ? bisel(x, y, N, N, 3) + 1.6 : diagonal ? 1.3 : (x % 16 < 2 ? 0 : 0.7));
    return [188 * veio * k, 132 * veio * k, 74 * veio * k, alt];
  }, 2);
}
