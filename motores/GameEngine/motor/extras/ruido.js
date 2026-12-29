// Ruído de gradiente (Perlin) com semente, para terrenos, nuvens, texturas e movimento suave.
import { criarAcaso } from "./acaso.js";

const curva = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const mistura = (a, b, t) => a + (b - a) * t;

// um dos 12 gradientes das arestas de um cubo
function gradiente(h, x, y, z) {
  const k = h & 15;
  const u = k < 8 ? x : y;
  const v = k < 4 ? y : k === 12 || k === 14 ? x : z;
  return ((k & 1) === 0 ? u : -u) + ((k & 2) === 0 ? v : -v);
}

/**
 * const ruido = criarRuido("ilha");
 * ruido.d2(x, y)  ruido.d3(x, y, z)      cerca de -1..1, suave
 * ruido.fbm(x, y, { oitavas: 4, ganho: 0.5, salto: 2 })   várias escalas somadas
 * ruido.cristas(x, y)                    0..1, com linhas finas (montanhas, rios)
 */
export function criarRuido(semente = 1) {
  const p = new Uint8Array(512);
  const base = criarAcaso(semente).baralhar(Array.from({ length: 256 }, (_, i) => i));
  for (let i = 0; i < 512; i++) p[i] = base[i & 255];

  function d3(x, y, z = 0) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const zi = Math.floor(z);
    const X = xi & 255;
    const Y = yi & 255;
    const Z = zi & 255;
    x -= xi;
    y -= yi;
    z -= zi;
    const u = curva(x);
    const v = curva(y);
    const w = curva(z);
    const A = p[X] + Y;
    const AA = p[A] + Z;
    const AB = p[A + 1] + Z;
    const B = p[X + 1] + Y;
    const BA = p[B] + Z;
    const BB = p[B + 1] + Z;
    return mistura(
      mistura(
        mistura(gradiente(p[AA], x, y, z), gradiente(p[BA], x - 1, y, z), u),
        mistura(gradiente(p[AB], x, y - 1, z), gradiente(p[BB], x - 1, y - 1, z), u),
        v,
      ),
      mistura(
        mistura(gradiente(p[AA + 1], x, y, z - 1), gradiente(p[BA + 1], x - 1, y, z - 1), u),
        mistura(
          gradiente(p[AB + 1], x, y - 1, z - 1),
          gradiente(p[BB + 1], x - 1, y - 1, z - 1),
          u,
        ),
        v,
      ),
      w,
    );
  }
  // o z a meio de uma célula evita que o plano 2D tenha sempre zeros nos mesmos sítios
  const d2 = (x, y) => d3(x, y, 0.37);

  function fbm(x, y, { oitavas = 4, ganho = 0.5, salto = 2 } = {}) {
    let soma = 0;
    let forca = 1;
    let total = 0;
    let f = 1;
    for (let i = 0; i < oitavas; i++) {
      soma += d3(x * f, y * f, i * 7.31 + 0.37) * forca;
      total += forca;
      forca *= ganho;
      f *= salto;
    }
    return soma / total;
  }

  function cristas(x, y, { oitavas = 4, ganho = 0.5, salto = 2 } = {}) {
    let soma = 0;
    let forca = 1;
    let total = 0;
    let f = 1;
    for (let i = 0; i < oitavas; i++) {
      const v = 1 - Math.abs(d3(x * f, y * f, i * 5.17 + 0.61));
      soma += v * v * forca;
      total += forca;
      forca *= ganho;
      f *= salto;
    }
    return soma / total;
  }

  return { d2, d3, fbm, cristas };
}
