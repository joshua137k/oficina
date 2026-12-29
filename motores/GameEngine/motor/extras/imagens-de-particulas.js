// Imagens de partículas feitas aqui, sem ficheiros: { dados da imagem, colunas, linhas }. Cada uma faz-se na primeira vez que é pedida.
// Um jogo pode usar as suas: um ficheiro .png com uma imagem só, ou com várias em quadrícula (uma folha).
import { criarRuido } from "./ruido.js";

const entre = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Pinta uma folha: cor(x, y, t, i) devolve [r, g, b, a] de 0 a 1, com x e y de -1 a 1 (y para cima) e t de 0 a 1 ao longo da folha. */
function folha(lado, colunas, linhas, cor) {
  const largura = lado * colunas;
  const altura = lado * linhas;
  const data = new Uint8ClampedArray(largura * altura * 4);
  const total = colunas * linhas;
  for (let i = 0; i < total; i++) {
    const x0 = (i % colunas) * lado;
    const y0 = Math.floor(i / colunas) * lado;
    const t = total > 1 ? i / (total - 1) : 0;
    for (let y = 0; y < lado; y++)
      for (let x = 0; x < lado; x++) {
        const c = cor(((x + 0.5) / lado) * 2 - 1, 1 - ((y + 0.5) / lado) * 2, t, i);
        const o = ((y0 + y) * largura + x0 + x) * 4;
        data[o] = c[0] * 255;
        data[o + 1] = c[1] * 255;
        data[o + 2] = c[2] * 255;
        data[o + 3] = c[3] * 255;
      }
  }
  return { imagem: { width: largura, height: altura, data }, colunas, linhas };
}
const branco = (a) => [1, 1, 1, Math.min(1, Math.max(0, a))];
let ruido = null;
const R = () => (ruido ??= criarRuido("particulas"));

const FAZER = {
  // um novelo que se abre e se desfaz: bolas moles juntas, roídas por ruído cada vez mais
  fumo: () => {
    const r = R();
    const bolas = Array.from({ length: 16 }, (_, k) => {
      const g = k * 2.4;
      const d = 0.5 * Math.sqrt(k / 16);
      return [Math.cos(g) * d, Math.sin(g) * d, 0.42 - 0.012 * k, 0.8 + 0.2 * Math.sin(k * 7)];
    });
    return folha(96, 4, 4, (x, y, t) => {
      const d = Math.hypot(x, y);
      const z = t * 0.8;
      if (d > 1) return branco(0);
      const X = x + r.d3(x * 2 + 5, y * 2, z) * 0.22;
      const Y = y + r.d3(x * 2, y * 2 + 9, z) * 0.22;
      const abre = 1 + t * 0.28;
      let passa = 1;
      let luz = 0;
      let peso = 1e-3;
      for (const [bx, by, br, bl] of bolas) {
        const ex = X - bx * abre;
        const ey = Y - by * abre;
        const k = 1 - (ex * ex + ey * ey) / (br * br);
        if (k <= 0) continue;
        passa *= 1 - k * 0.62;
        const w = k * k;
        luz += w * (0.74 + 0.2 * (ey / br) + 0.1 * bl);
        peso += w;
      }
      const n =
        r.d3(X * 2.6, Y * 2.6, z + 2) * 0.6 +
        r.d3(X * 5.5, Y * 5.5, z + 4) * 0.3 +
        r.d3(X * 11, Y * 11, z + 8) * 0.14;
      const a = entre(0.08, 0.95, 1 - passa + n * (0.35 + t * 0.9) - t * 0.3) * entre(1, 0.7, d);
      const claro = Math.min(1, Math.max(0.45, luz / peso + n * 0.16));
      return [claro, claro, claro, a * (1 - t * 0.3)];
    });
  },
  // uma língua de fogo que sobe, se rasga e se apaga. A cor vai do branco ao vermelho dentro da própria imagem
  chama: () =>
    folha(96, 4, 4, (x, y, t) => {
      const r = R();
      const h = (y + 1) / 2;
      const z = t * 0.8;
      const s = t * 2.2;
      const torce = r.d3(x * 1.2, y * 1.4 - s, z) * (0.15 + h * 0.5);
      const n =
        r.d3(x * 2.2, y * 1.8 - s * 1.4, z + 3) * 0.6 + r.d3(x * 5, y * 4 - s * 2.2, z + 6) * 0.35;
      const largo = (0.62 - h * 0.5) * entre(0, 0.16, h) * (1 - t * 0.35);
      const f =
        entre(0, 0.42, largo - Math.abs(x + torce) + n * (0.16 + h * 0.4) - t * t * 0.45) *
        entre(1, 0.8, h) *
        entre(1, 0.86, Math.abs(x));
      return [1, 0.25 + 0.75 * entre(0.15, 0.95, f), 0.08 + 0.72 * entre(0.6, 1, f), f];
    }),
  // luz redonda, sem margem
  brilho: () =>
    folha(64, 1, 1, (x, y) => {
      const d = Math.hypot(x, y);
      return branco(d >= 1 ? 0 : (1 - d) ** 2 * 0.55 + entre(0.32, 0, d) * 0.6);
    }),
  // risco de luz: estica-se bem com a velocidade
  faisca: () =>
    folha(64, 1, 1, (x, y) =>
      branco(
        entre(1, 0.1, Math.abs(x) * (1.6 + Math.max(0, -y) * 2.4)) ** 2 *
          entre(1, 0.35, Math.abs(y)),
      ),
    ),
  estrela: () =>
    folha(64, 1, 1, (x, y) => {
      const d = Math.hypot(x, y);
      const b = Math.abs(x * y);
      return branco((0.012 / (b + 0.012)) * entre(1, 0, d) ** 1.5 + entre(0.3, 0, d));
    }),
  anel: () =>
    folha(128, 1, 1, (x, y) => {
      const d = Math.hypot(x, y);
      return branco(entre(0.55, 0.86, d) * entre(1, 0.88, d));
    }),
  // gota de água: a luz por cima e o fundo mais escuro
  gota: () =>
    folha(64, 1, 1, (x, y) => {
      const v = (0.92 - y) / 1.8;
      const largo =
        v > 0 && v < 1 ? 0.62 * Math.sin(Math.PI * v ** 1.7) ** 0.8 * Math.min(1, v * 2.2) : 0;
      const m = largo > 0 ? Math.abs(x) / largo : 2;
      const l = 0.7 + 0.3 * entre(0.3, 0, Math.hypot(x + 0.16, y + 0.2));
      return [l, l + 0.05, 1, entre(1, 0.82, m) * (0.5 + 0.5 * entre(0.3, 0.95, m))];
    }),
  // quatro flocos e quatro folhas diferentes: cada partícula fica com uma
  neve: () =>
    folha(64, 2, 2, (x, y, t, i) => {
      const d = Math.hypot(x, y);
      if (i < 2) return branco(entre(0.95, i * 0.4, d));
      let a = 0;
      for (let k = 0; k < 3; k++) {
        const g = (k * Math.PI) / 3 + i;
        const u = Math.abs(x * Math.cos(g) + y * Math.sin(g));
        const v = Math.abs(y * Math.cos(g) - x * Math.sin(g));
        a = Math.max(
          a,
          entre(0.09, 0.03, v) * entre(0.95, 0.85, u),
          entre(0.08, 0.03, Math.abs(v - (u - 0.45) * 0.9)) * (u > 0.45 && u < 0.72 ? 1 : 0),
        );
      }
      return branco(a);
    }),
  folha: () =>
    folha(64, 2, 2, (x, y, t, i) => {
      const w = [0.42, 0.55, 0.34, 0.48][i];
      const v = (y + 0.9) / 1.8;
      const largo = v > 0 && v < 1 ? w * Math.sin(Math.PI * v ** [0.8, 0.65, 1, 0.55][i]) : 0;
      const a = entre(0, 0.05, largo - Math.abs(x));
      const veio =
        entre(0.05, 0.01, Math.abs(x)) +
        entre(0.06, 0.02, Math.abs(((y * 3.2 - Math.abs(x) * 2.4 + 9) % 1) - 0.5) * 0.5) * 0.4;
      const l = 0.78 + (x > 0 ? 0.14 : 0) - veio * 0.18;
      return [l, l, l, Math.max(a, Math.abs(x) < 0.03 && y > -1 && y < -0.7 ? 1 : 0)];
    }),
  petala: () =>
    folha(64, 1, 1, (x, y) => {
      const v = (y + 0.9) / 1.8;
      const corte = 0.12 * entre(0.35, 0, Math.abs(x));
      const largo =
        v > 0 && v < 1 - corte
          ? 0.6 * Math.sqrt(Math.max(0, Math.sin(Math.PI * Math.min(1, v ** 1.5))))
          : 0;
      const l = 0.8 + v * 0.2;
      return [l, l, l, entre(0, 0.06, largo - Math.abs(x))];
    }),
  bolha: () =>
    folha(64, 1, 1, (x, y) => {
      const d = Math.hypot(x, y) / 0.92;
      return branco(
        d > 1
          ? 0
          : entre(0.6, 0.98, d) * 0.7 * entre(1, 0.95, d) +
              entre(0.2, 0.08, Math.hypot(x + 0.35, y - 0.38)) +
              0.06,
      );
    }),
  // pó e terra: um borrão rugoso
  po: () =>
    folha(64, 2, 2, (x, y, t, i) => {
      const r = R();
      const d = Math.hypot(x, y);
      const n = r.d3(x * 2.4 + i * 7, y * 2.4, 1) * 0.5 + r.d3(x * 6 + i * 7, y * 6, 2) * 0.3;
      return branco(entre(0, 0.7, 0.75 - d + n * 0.6) * entre(1, 0.75, d) * 0.9);
    }),
  pedra: () =>
    folha(48, 2, 2, (x, y, t, i) => {
      let m = -9;
      let l = 0;
      for (let k = 0; k < 6; k++) {
        const g = (k + 0.35 * Math.sin(k * 5 + i * 7)) * 1.047 + i;
        const e = x * Math.cos(g) + y * Math.sin(g) - (0.62 + 0.16 * Math.sin(k * 3 + i * 4));
        if (e > m) {
          m = e;
          l = 0.68 + 0.26 * Math.sin(g);
        }
      }
      if (m < -0.28) l = 0.8;
      return [l, l, l, entre(0.02, -0.04, m)];
    }),
};
/** Os nomes das imagens que já vêm com o motor. */
export const IMAGENS = Object.keys(FAZER);
/** As que têm várias imagens diferentes (cada partícula fica com uma) em vez de uma animação. */
export const VARIADAS = new Set(["neve", "folha", "po", "pedra"]);
const feitas = new Map();
export function imagemDeParticula(nome) {
  if (!FAZER[nome])
    throw new Error(`não há a imagem de partícula «${nome}». Há: ${IMAGENS.join(", ")}`);
  if (!feitas.has(nome)) feitas.set(nome, FAZER[nome]());
  return feitas.get(nome);
}
