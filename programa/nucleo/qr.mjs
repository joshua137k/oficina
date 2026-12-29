// Um código QR em SVG, sem dependências. Só texto até 106 bytes, correção M: chega para um endereço.
const TOTAL = [26, 44, 70, 100, 134, 172];
const ECC = [
  [10, 1],
  [16, 1],
  [26, 1],
  [18, 2],
  [24, 2],
  [16, 4],
]; // versões 1 a 6: palavras, e [correção por bloco, blocos]
const EXP = [];
const LOG = [];
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x <<= 1;
  if (x & 256) x ^= 0x11d;
}
const vezes = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

function correcao(dados, n) {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const h = [...g, 0];
    for (let j = 0; j < g.length; j++) h[j + 1] ^= vezes(g[j], EXP[i]);
    g = h;
  }
  const r = [...dados, ...Array(n).fill(0)];
  for (let i = 0; i < dados.length; i++) {
    const c = r[i];
    if (c) for (let j = 0; j < g.length; j++) r[i + j] ^= vezes(g[j], c);
  }
  return r.slice(dados.length);
}

/** A matriz do código: linhas de true (preto) e false. */
export function matrizQR(texto) {
  const b = [...Buffer.from(texto, "utf8")];
  const v = TOTAL.findIndex((t, i) => t - ECC[i][0] * ECC[i][1] >= b.length + 2);
  if (v < 0) throw new Error("texto grande de mais para o código QR");
  const [ne, nb] = ECC[v];
  const cabem = TOTAL[v] - ne * nb;
  const n = 21 + v * 4;
  // modo byte, comprimento, dados e enchimento
  let bits =
    "0100" +
    b.length.toString(2).padStart(8, "0") +
    b.map((x) => x.toString(2).padStart(8, "0")).join("");
  bits += "0".repeat(Math.min(4, cabem * 8 - bits.length));
  bits += "0".repeat((8 - (bits.length % 8)) % 8);
  const d = bits.match(/.{8}/g).map((x) => parseInt(x, 2));
  for (let i = 0; d.length < cabem; i++) d.push(i % 2 ? 17 : 236);
  const curto = Math.floor(cabem / nb);
  const longos = cabem % nb;
  const blocos = [];
  let k = 0;
  for (let i = 0; i < nb; i++) {
    const l = curto + (i >= nb - longos ? 1 : 0);
    blocos.push(d.slice(k, k + l));
    k += l;
  }
  const corr = blocos.map((x) => correcao(x, ne));
  const tudo = [];
  for (let i = 0; i <= curto; i++) for (const x of blocos) if (i < x.length) tudo.push(x[i]);
  for (let i = 0; i < ne; i++) for (const x of corr) tudo.push(x[i]);

  const m = Array.from({ length: n }, () => Array(n).fill(false));
  const fixo = Array.from({ length: n }, () => Array(n).fill(false));
  const por = (y, x, c) => {
    if (y >= 0 && x >= 0 && y < n && x < n) {
      m[y][x] = !!c;
      fixo[y][x] = true;
    }
  };
  for (const [y, x] of [
    [0, 0],
    [0, n - 7],
    [n - 7, 0],
  ])
    for (let i = -1; i < 8; i++)
      for (let j = -1; j < 8; j++) {
        const q = Math.max(Math.abs(i - 3), Math.abs(j - 3));
        por(y + i, x + j, q <= 3 && q !== 2);
      }
  for (let i = 8; i < n - 8; i++) {
    por(6, i, i % 2 === 0);
    por(i, 6, i % 2 === 0);
  }
  if (v)
    for (let i = -2; i < 3; i++)
      for (let j = -2; j < 3; j++)
        por(n - 7 + i, n - 7 + j, Math.max(Math.abs(i), Math.abs(j)) !== 1);
  const formato = (mascara) => {
    // correção M é 00
    let r = mascara << 10;
    for (let i = 4; i >= 0; i--) if (r & (1 << (i + 10))) r ^= 0x537 << i;
    const f = ((mascara << 10) | r) ^ 0x5412;
    const bit = (i) => (f >> i) & 1;
    for (let i = 0; i < 6; i++) por(i, 8, bit(i));
    por(7, 8, bit(6));
    por(8, 8, bit(7));
    por(8, 7, bit(8));
    for (let i = 9; i < 15; i++) por(8, 14 - i, bit(i));
    for (let i = 0; i < 8; i++) por(8, n - 1 - i, bit(i));
    for (let i = 8; i < 15; i++) por(n - 15 + i, 8, bit(i));
    por(n - 8, 8, true);
  };
  formato(0);
  const fluxo = tudo.map((x) => x.toString(2).padStart(8, "0")).join("");
  let i = 0;
  for (let x = n - 1; x > 0; x -= 2) {
    if (x === 6) x--;
    for (let p = 0; p < n; p++)
      for (const c of [x, x - 1]) {
        const y = ((x + 1) & 2) === 0 ? n - 1 - p : p;
        if (!fixo[y][c]) m[y][c] = fluxo[i++] === "1";
      }
  }
  const MASCARAS = [
    (y, x) => (y + x) % 2,
    (y) => y % 2,
    (y, x) => x % 3,
    (y, x) => (y + x) % 3,
    (y, x) => ((y >> 1) + Math.floor(x / 3)) % 2,
    (y, x) => ((y * x) % 2) + ((y * x) % 3),
    (y, x) => (((y * x) % 2) + ((y * x) % 3)) % 2,
    (y, x) => (((y + x) % 2) + ((y * x) % 3)) % 2,
  ];
  const virar = (f) => {
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) if (!fixo[y][x] && f(y, x) === 0) m[y][x] = !m[y][x];
  };
  const castigo = () => {
    let s = 0;
    let pretos = 0;
    const linhas = [
      ...m.map((l) => l.map(Number).join("")),
      ...m.map((_, x) => m.map((l) => +l[x]).join("")),
    ];
    for (const l of linhas) {
      for (const r of l.match(/0{5,}|1{5,}/g) ?? []) s += r.length - 2;
      for (let j = 0; j + 11 <= n; j++)
        if (["10111010000", "00001011101"].includes(l.slice(j, j + 11))) s += 40;
    }
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        pretos += m[y][x];
        if (
          y &&
          x &&
          m[y][x] === m[y - 1][x] &&
          m[y][x] === m[y][x - 1] &&
          m[y][x] === m[y - 1][x - 1]
        )
          s += 3;
      }
    return s + Math.floor(Math.abs((pretos * 20) / (n * n) - 10)) * 10;
  };
  let melhor = 0;
  let menos = Infinity;
  MASCARAS.forEach((f, j) => {
    formato(j);
    virar(f);
    const c = castigo();
    if (c < menos) {
      menos = c;
      melhor = j;
    }
    virar(f);
  });
  formato(melhor);
  virar(MASCARAS[melhor]);
  return m;
}

/** O código em SVG, com a margem branca que os leitores pedem. */
export function svgQR(texto) {
  const m = matrizQR(texto);
  const n = m.length + 8;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="Código QR"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path d="${m.map((l, y) => l.map((c, x) => (c ? `M${x + 4} ${y + 4}h1v1h-1z` : "")).join("")).join("")}"/></svg>`;
}
