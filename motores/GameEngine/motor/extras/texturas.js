// Texturas procedurais que se repetem sem costuras, com mapa de normais (relevo para as luzes 2D).
//   const t = texturas.tijolo();
//   2D: render.textura(t.imagem, { normais: t.normais })      3D: render.material({ textura: t.imagem })
import { semear } from "./acaso.js";

const ponto = (x, y, s) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ s;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
// ruído suave que repete a cada «periodo» células
function suave(x, y, periodo, s) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const a = x - xi;
  const b = y - yi;
  const m = (v) => ((v % periodo) + periodo) % periodo;
  const x0 = m(xi);
  const x1 = m(xi + 1);
  const y0 = m(yi);
  const y1 = m(yi + 1);
  const u = a * a * (3 - 2 * a);
  const v = b * b * (3 - 2 * b);
  return (
    (ponto(x0, y0, s) * (1 - u) + ponto(x1, y0, s) * u) * (1 - v) +
    (ponto(x0, y1, s) * (1 - u) + ponto(x1, y1, s) * u) * v
  );
}
const borda = (x, y, l, a, m) => Math.min(1, Math.max(0, Math.min(x, y, l - 1 - x, a - 1 - y) / m));

/**
 * Textura à tua medida: desenho(x, y, n, ruido) devolve [r, g, b, altura].
 * ruido(escala) dá 0..1 suave nesse ponto, com «escala» manchas ao longo da textura.
 */
export function gerarTextura(desenho, { tamanho = 64, relevo = 2.5, semente = 1 } = {}) {
  const n = tamanho;
  const s = semear(semente);
  const cor = new Uint8Array(n * n * 4);
  const normais = new Uint8Array(n * n * 4);
  const h = new Float32Array(n * n);
  let px = 0;
  let py = 0;
  const ruido = (escala) => suave((px * escala) / n, (py * escala) / n, escala, s + escala);
  for (py = 0; py < n; py++)
    for (px = 0; px < n; px++) {
      const [r, g, b, a] = desenho(px, py, n, ruido);
      cor.set([r, g, b, 255], (py * n + px) * 4);
      h[py * n + px] = a;
    }
  const ler = (x, y) => h[((y + n) % n) * n + ((x + n) % n)];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const nx = (ler(x - 1, y) - ler(x + 1, y)) * relevo;
      // a linha 0 da imagem é o topo; no mundo o Y aponta para cima
      const ny = (ler(x, y + 1) - ler(x, y - 1)) * relevo;
      const l = Math.hypot(nx, ny, 1);
      normais.set(
        [(nx / l + 1) * 127.5, (ny / l + 1) * 127.5, (1 / l + 1) * 127.5, 255],
        (y * n + x) * 4,
      );
    }
  return {
    imagem: { width: n, height: n, data: cor },
    normais: { width: n, height: n, data: normais },
  };
}

const tom = (c, k, alt) => [c[0] * k, c[1] * k, c[2] * k, alt];

export const tijolo = ({ cor = [138, 94, 78], semente = 1, relevo = 2.5 } = {}) =>
  gerarTextura(
    (x, y, n, ruido) => {
      const fila = Math.floor(y / 16);
      const xx = (x + (fila % 2) * 16) % 32;
      const yy = y % 16;
      if (xx < 2 || yy < 2) return [58, 52, 56, 0];
      const k =
        0.75 + ruido(32) * 0.2 + ponto(Math.floor(((x + (fila % 2) * 16) % n) / 32), fila, 7) * 0.2;
      return tom(cor, k, borda(xx - 2, yy - 2, 30, 14, 4) * 2 + ruido(16) * 0.4);
    },
    { semente, relevo },
  );

export const pedra = ({ cor = [112, 112, 124], semente = 2, relevo = 2.5 } = {}) =>
  gerarTextura(
    (x, y, n, ruido) => {
      // lajes irregulares: a célula mais próxima de uma grelha tremida (4 x 4, repetida)
      const c = n / 4;
      let d1 = 1e9;
      let d2 = 1e9;
      let qual = 0;
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          const gx = Math.floor(x / c) + i;
          const gy = Math.floor(y / c) + j;
          const mx = ((gx % 4) + 4) % 4;
          const my = ((gy % 4) + 4) % 4;
          const d = Math.hypot(
            x - (gx + 0.15 + ponto(mx, my, 3) * 0.7) * c,
            y - (gy + 0.15 + ponto(mx, my, 4) * 0.7) * c,
          );
          if (d < d1) {
            d2 = d1;
            d1 = d;
            qual = my * 4 + mx;
          } else if (d < d2) d2 = d;
        }
      if (d2 - d1 < 1.6) return [48, 46, 52, 0];
      const k = 0.75 + ponto(qual, 0, 9) * 0.3 + ruido(16) * 0.18;
      return tom(cor, k, Math.min(1, (d2 - d1) / 5) * 1.8 + ruido(8) * 0.8);
    },
    { semente, relevo },
  );

export const madeira = ({ cor = [176, 122, 70], semente = 3, relevo = 1.5 } = {}) =>
  gerarTextura(
    (x, y, n, ruido) => {
      const tabua = Math.floor(x / 16);
      const junta = x % 16 < 1;
      if (junta) return [70, 46, 30, 0];
      const veio = Math.sin((x + ruido(8) * 9) * 1.6 + ruido(4) * 5) * 0.07;
      return tom(cor, 0.85 + veio + ponto(tabua, 0, 5) * 0.2, 1 + veio * 4);
    },
    { semente, relevo },
  );

export const metal = ({ cor = [112, 122, 140], semente = 4, relevo = 2.5 } = {}) =>
  gerarTextura(
    (x, y, n, ruido) => {
      const m = n - 1;
      const rebite = Math.min(
        ...[
          [8, 8],
          [m - 8, 8],
          [8, m - 8],
          [m - 8, m - 8],
        ].map(([a, b]) => Math.hypot(x - a, y - b)),
      );
      const alt = borda(x, y, n, n, 5) * 2.2 + Math.max(0, 1 - rebite / 4) * 1.5;
      return tom(cor, rebite < 4 ? 1.55 : 0.95 + ponto(0, y, 11) * 0.12 + ruido(4) * 0.08, alt);
    },
    { semente, relevo },
  );

export const relva = ({ cor = [92, 148, 70], semente = 5, relevo = 1.2 } = {}) =>
  gerarTextura(
    (x, y, n, ruido) => {
      const folha = ponto(x, y >> 2, 13);
      return tom(cor, 0.65 + ruido(8) * 0.4 + folha * 0.25, folha * 0.8 + ruido(8));
    },
    { semente, relevo },
  );

export const terra = ({ cor = [124, 90, 62], semente = 6, relevo = 1.5 } = {}) =>
  gerarTextura(
    (x, y, n, ruido) => {
      const seixo = ruido(16) > 0.72 ? 1 : 0;
      return tom(
        cor,
        0.7 + ruido(8) * 0.4 + ponto(x, y, 17) * 0.15 + seixo * 0.25,
        ruido(8) + seixo * 1.2,
      );
    },
    { semente, relevo },
  );

export const caixote = ({ cor = [188, 132, 74], semente = 7, relevo = 2 } = {}) =>
  gerarTextura(
    (x, y, n, ruido) => {
      const moldura = x < 9 || y < 9 || x > n - 10 || y > n - 10;
      const diagonal = Math.abs(x - y) < 6;
      const k =
        (moldura || diagonal ? 1 : 0.78) *
        (0.85 + ponto(moldura ? y >> 3 : x >> 3, 1, 19) * 0.15 + ruido(16) * 0.12);
      const alt = moldura ? borda(x, y, n, n, 3) + 1.6 : diagonal ? 1.3 : x % 16 < 2 ? 0 : 0.7;
      return tom(cor, k, alt);
    },
    { semente, relevo },
  );
