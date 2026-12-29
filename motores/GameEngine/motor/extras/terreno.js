// Terreno 3D com faces lisas: nasce de uma semente e esculpe-se e pinta-se à mão por cima. Mais pontos para semear árvores e pedras.
import { corLinear } from "../core/mat.js";
import { criarAcaso } from "./acaso.js";
import { criarRuido } from "./ruido.js";

const CORES = {
  fundo: "#a89468",
  areia: "#d9c58c",
  relva: "#5f9a45",
  mata: "#3f7a38",
  rocha: "#7d776e",
  neve: "#eef2f6",
};

/**
 * Uma grelha de alturas numa malha com poucos triângulos e sempre por baixo do chão verdadeiro: serve de geo.ocultador, para os montes taparem
 * o que está atrás. alturas: n × n valores, linha a linha em Z, num quadrado de lado `tamanho` centrado na origem.
 */
export function chaoGrosso(alturas, n, tamanho, lados = 40) {
  // quadrículas certas (a mesma diagonal da malha fina): entre dois pontos vizinhos nada passa por cima sem se dar por isso
  const p = Math.max(1, Math.ceil((n - 1) / lados));
  const g = Math.floor((n - 1) / p);
  const m = g + 1;
  const em = (i, j) => alturas[j * p * n + i * p];
  const baixa = new Float32Array(m * m);
  const posicao = new Float32Array(m * m * 3);
  const indices = new Uint16Array(g * g * 6);
  for (let j = 0, t = 0; j < g; j++)
    for (let i = 0; i < g; i++) {
      const h00 = em(i, j);
      const h10 = em(i + 1, j);
      const h01 = em(i, j + 1);
      const h11 = em(i + 1, j + 1);
      let passa = 0; // quanto é que a malha grossa sobe acima do chão nesta quadrícula
      for (let z = 0; z <= p; z++)
        for (let x = 0; x <= p; x++) {
          const a = x / p;
          const b = z / p;
          const h =
            a > b
              ? h00 + (h10 - h00) * a + (h11 - h10) * b
              : h00 + (h11 - h01) * a + (h01 - h00) * b;
          passa = Math.max(passa, h - alturas[(j * p + z) * n + i * p + x]);
        }
      const k = j * m + i;
      for (const c of [k, k + 1, k + m, k + m + 1]) baixa[c] = Math.max(baixa[c], passa);
      indices.set([k, k + m + 1, k + 1, k, k + m, k + m + 1], t);
      t += 6;
    }
  for (let j = 0, v = 0; j < m; j++)
    for (let i = 0; i < m; i++) {
      posicao[v++] = ((i * p) / (n - 1) - 0.5) * tamanho;
      posicao[v++] = em(i, j) - baixa[j * m + i] - 1e-4;
      posicao[v++] = ((j * p) / (n - 1) - 0.5) * tamanho;
    }
  return { posicao, indices };
}

/** O que os pincéis fazem. */
export const PINCEIS = ["subir", "descer", "alisar", "aplanar", "rugoso", "pintar", "repor"];

// números em base64, para a escultura caber num ficheiro JSON pequeno
const paraTexto = (a) => {
  const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  let s = "";
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s);
};
const deTexto = (t) => {
  const s = atob(t);
  const b = new Uint8Array(s.length);
  for (let i = 0; i < b.length; i++) b[i] = s.charCodeAt(i);
  return b;
};

/** Diz o que está mal numa escultura lida de um ficheiro, ou null. */
export function erroDaEscultura(e) {
  if (!e || typeof e !== "object" || Array.isArray(e)) return "não é uma escultura de terreno";
  if (e.divisoes === undefined && !e.relevo && !e.pintura) return null; // {}: ainda por esculpir
  if (!Number.isInteger(e.divisoes) || e.divisoes < 1 || e.divisoes > 4096)
    return "«divisoes» tem de ser um número inteiro";
  const n = e.divisoes;
  const tamanho = (t) => {
    try {
      return atob(t).length;
    } catch {
      return -1;
    }
  };
  if (
    e.relevo !== undefined &&
    (typeof e.relevo !== "string" ||
      tamanho(e.relevo) !== (n + 1) * (n + 1) * 2 ||
      !Number.isFinite(e.passo))
  )
    return "o relevo está estragado";
  if (
    e.pintura !== undefined &&
    (typeof e.pintura !== "string" || tamanho(e.pintura) !== n * n || !Array.isArray(e.tintas))
  )
    return "a pintura está estragada";
  return null;
}

/**
 * const t = criarTerreno({ tamanho: 90, divisoes: 90, semente: 7, altura: 10, escala: 30, ilha: true });
 * render.criar(t.malha, render.material({ brilho: 0 }));
 * fisica.criarMalha(t.colisao);                 // só 3D
 * t.alturaEm(x, z)   t.inclinacaoEm(x, z)       // 0 = plano, 1 = parede
 * t.pontos(200, { minAltura: 0.5, maxInclinacao: 0.3, distancia: 2 })  // [[x, y, z], ...]
 * t.chaoEm(x, z)                                // "areia", "relva", ... ou a cor com que foi pintado
 * O mar fica em y = 0. «altura» é a altura máxima aproximada.
 * Esculpir: t.esculpir(x, z, { modo: "subir", raio: 6, forca: 2 }); t.lerEscultura() dá o que se grava, e a opção «escultura» volta a pô-lo.
 */
export function criarTerreno({
  tamanho = 80,
  divisoes = 80,
  semente = 1,
  altura = 9,
  escala = 28,
  ilha = true,
  cores = {},
  escultura = null,
} = {}) {
  const ruido = criarRuido(semente);
  const n = divisoes + 1;
  const passo = tamanho / divisoes;
  const meio = tamanho / 2;
  const alturas = new Float32Array(n * n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x = i * passo - meio;
      const z = j * passo - meio;
      const base = ruido.fbm(x / escala, z / escala, { oitavas: 5 });
      const monte = ruido.cristas(x / (escala * 1.6) + 11, z / (escala * 1.6) - 3, { oitavas: 4 });
      let h = base * 1.1 + Math.pow(monte, 3) * 0.9;
      if (ilha) {
        // a borda irregular desce abaixo do mar
        const r = Math.hypot(x, z) / meio + ruido.d2(x / 13, z / 13) * 0.18;
        const k = Math.max(0, Math.min(1, (1 - r) / 0.45));
        h = (h + 0.35) * k * k * (3 - 2 * k) - (1 - k) * 0.45;
      }
      alturas[j * n + i] = h * altura;
    }
  // o que foi feito à mão: metros a somar em cada ponto, e a tinta de cada quadrícula (0 = a que a altura manda)
  const daSemente = alturas.slice();
  const relevo = new Float32Array(n * n);
  const pintura = new Uint8Array(divisoes * divisoes);
  const tintas = [];
  function lerDe(e) {
    const mal = erroDaEscultura(e);
    if (mal) throw new Error("escultura do terreno: " + mal);
    relevo.fill(0);
    pintura.fill(0);
    tintas.length = 0;
    const d = e.divisoes;
    const m = d + 1;
    if (e.relevo) {
      const v = new Int16Array(deTexto(e.relevo).buffer);
      const k = e.passo;
      // com outro número de divisões, a escultura estica-se para a grelha nova
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          if (d === divisoes) {
            relevo[j * n + i] = v[j * n + i] * k;
            continue;
          }
          const x = (i / divisoes) * d;
          const z = (j / divisoes) * d;
          const a = Math.min(d - 1, Math.floor(x));
          const b = Math.min(d - 1, Math.floor(z));
          const u = x - a;
          const w = z - b;
          const q = b * m + a;
          relevo[j * n + i] =
            ((v[q] * (1 - u) + v[q + 1] * u) * (1 - w) +
              (v[q + m] * (1 - u) + v[q + m + 1] * u) * w) *
            k;
        }
    }
    if (e.pintura) {
      const v = deTexto(e.pintura);
      tintas.push(...e.tintas);
      for (let j = 0; j < divisoes; j++)
        for (let i = 0; i < divisoes; i++) {
          const t =
            v[Math.floor(((j + 0.5) / divisoes) * d) * d + Math.floor(((i + 0.5) / divisoes) * d)];
          pintura[j * divisoes + i] = t <= tintas.length ? t : 0;
        }
    }
    for (let i = 0; i < alturas.length; i++) alturas[i] = daSemente[i] + relevo[i];
  }
  if (escultura) lerDe(escultura);

  const alturaEm = (x, z) => {
    const u = Math.max(0, Math.min(divisoes - 1e-4, (x + meio) / passo));
    const v = Math.max(0, Math.min(divisoes - 1e-4, (z + meio) / passo));
    const i = Math.floor(u);
    const j = Math.floor(v);
    const a = u - i;
    const b = v - j;
    const k = j * n + i;
    const h00 = alturas[k];
    const h10 = alturas[k + 1];
    const h01 = alturas[k + n];
    const h11 = alturas[k + n + 1];
    // os mesmos dois triângulos da malha (diagonal de (0,0) a (1,1))
    return a > b
      ? h00 + (h10 - h00) * a + (h11 - h10) * b
      : h00 + (h11 - h01) * a + (h01 - h00) * b;
  };
  const inclinacaoEm = (x, z) => {
    const e = passo * 0.5;
    const dx = (alturaEm(x + e, z) - alturaEm(x - e, z)) / (2 * e);
    const dz = (alturaEm(x, z + e) - alturaEm(x, z - e)) / (2 * e);
    return 1 - 1 / Math.sqrt(1 + dx * dx + dz * dz);
  };

  const paleta = {};
  for (const [nome, c] of Object.entries({ ...CORES, ...cores })) paleta[nome] = corLinear(c);
  const sorte = criarAcaso(semente + "-cores");
  const tons = Float32Array.from({ length: divisoes * divisoes * 2 }, () => 0.9 + sorte.n() * 0.2);
  const corDaTinta = (t) => (paleta[t] ??= corLinear(/^#[0-9a-f]{6}$/i.test(t) ? t : "#808080"));
  const regua = altura > 0 ? altura : 9; // sem montes, as cores contam-se como se os houvesse
  const total = divisoes * divisoes * 6;
  const posicao = new Float32Array(total * 3);
  const normal = new Float32Array(total * 3);
  const cor = new Float32Array(total * 4);
  const indices = new Uint32Array(total);
  for (let i = 0; i < total; i++) indices[i] = i;
  const chaoDaAltura = (h, ny) =>
    ny < 0.72 && h > 0.05
      ? "rocha"
      : h < -0.02
        ? "fundo"
        : h < 0.07
          ? "areia"
          : h < 0.38
            ? "relva"
            : h < 0.62
              ? "mata"
              : h < 0.95
                ? "rocha"
                : "neve";
  const ponto = (i, j) => [i * passo - meio, alturas[j * n + i], j * passo - meio];
  const triangulo = (a, b, c, qual, tinta) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let nx = u[1] * w[2] - u[2] * w[1];
    let ny = u[2] * w[0] - u[0] * w[2];
    let nz = u[0] * w[1] - u[1] * w[0];
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    const base = corDaTinta(
      tinta ? tintas[tinta - 1] : chaoDaAltura((a[1] + b[1] + c[1]) / 3 / regua, ny),
    );
    const tom = tons[qual];
    let v = qual * 3;
    for (const p of [a, b, c]) {
      posicao.set(p, v * 3);
      normal.set([nx, ny, nz], v * 3);
      cor.set([base[0] * tom, base[1] * tom, base[2] * tom, 1], v * 4);
      v++;
    }
  };
  const quadricula = (i, j) => {
    const a = ponto(i, j);
    const b = ponto(i + 1, j);
    const c = ponto(i + 1, j + 1);
    const d = ponto(i, j + 1);
    const k = j * divisoes + i;
    triangulo(a, c, b, k * 2, pintura[k]);
    triangulo(a, d, c, k * 2 + 1, pintura[k]);
  };
  for (let j = 0; j < divisoes; j++) for (let i = 0; i < divisoes; i++) quadricula(i, j);

  // para a física: os mesmos triângulos mas com vértices partilhados (sem arestas soltas)
  const vertices = new Float32Array(n * n * 3);
  const tri = new Uint32Array(divisoes * divisoes * 6);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) vertices.set(ponto(i, j), (j * n + i) * 3);
  let t = 0;
  for (let j = 0; j < divisoes; j++)
    for (let i = 0; i < divisoes; i++) {
      const k = j * n + i;
      tri.set([k, k + n + 1, k + 1, k, k + n, k + n + 1], t);
      t += 6;
    }

  function pontos(
    quantos,
    {
      minAltura = 0.4,
      maxAltura = Infinity,
      maxInclinacao = 0.3,
      distancia = 1.5,
      semente: s = semente + "-pontos",
    } = {},
  ) {
    const r = criarAcaso(s);
    const saida = [];
    for (let k = 0; k < quantos * 40 && saida.length < quantos; k++) {
      const x = r.entre(-meio + 1, meio - 1);
      const z = r.entre(-meio + 1, meio - 1);
      const y = alturaEm(x, z);
      if (y < minAltura || y > maxAltura || inclinacaoEm(x, z) > maxInclinacao) continue;
      if (saida.some((p) => (p[0] - x) ** 2 + (p[2] - z) ** 2 < distancia * distancia)) continue;
      saida.push([x, y, z]);
    }
    return saida;
  }

  const malha = { posicao, normal, cor, indices, ocultador: chaoGrosso(alturas, n, tamanho) };

  // refaz a malha entre as quadrículas (i0, j0) e (i1, j1). Devolve que vértices mudaram: [[o primeiro, quantos], ...]
  const ocultar = () => {
    malha.ocultador = chaoGrosso(alturas, n, tamanho);
  };
  function refazer(i0, j0, i1, j1, comOcultador = true) {
    const partes = [];
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) quadricula(i, j);
      partes.push([(j * divisoes + i0) * 6, (i1 - i0 + 1) * 6]);
    }
    for (let j = j0; j <= j1 + 1; j++)
      for (let i = i0; i <= i1 + 1; i++) vertices[(j * n + i) * 3 + 1] = alturas[j * n + i];
    if (comOcultador) ocultar();
    return partes;
  }

  /**
   * Uma pincelada em (x, z), em metros a partir do centro do terreno.
   *   modo: "subir" | "descer" (forca = metros) | "alisar" | "aplanar" (até à altura «alvo») | "repor" (forca de 0 a 1) | "rugoso" (metros)
   *         | "pintar" (tinta: "relva", "areia", ... ou "#rrggbb"; null volta à cor que a altura manda)
   *   raio: metros. suave: 0 tem a borda a direito, 1 desce desde o centro. ocultador: false deixa ocultar() para o fim de muitas pinceladas seguidas.
   *   ate: [x, z] faz um traço até lá (rio, estrada, muralha). Ao aplanar, alvo e alvoAte são as alturas das duas pontas: uma rampa.
   * Devolve null se nada mudou, ou { partes } com os vértices que mudaram na malha.
   */
  function esculpir(
    x,
    z,
    {
      modo = "subir",
      raio = 5,
      forca = modo === "alisar" || modo === "aplanar" || modo === "repor" ? 0.5 : 1,
      suave = 0.7,
      alvo = null,
      tinta = null,
      ocultador = true,
      ate = null,
      alvoAte = null,
    } = {},
  ) {
    if (!PINCEIS.includes(modo))
      throw new Error(`esculpir: modo desconhecido «${modo}». Há: ${PINCEIS.join(", ")}`);
    if (!(raio > 0) || !Number.isFinite(x + z + raio + forca))
      throw new Error("esculpir: x, z, raio e forca têm de ser números, e o raio maior do que 0");
    if (ate && !(ate.length === 2 && ate.every(Number.isFinite)))
      throw new Error("esculpir: «ate» é [x, z]");
    const cx = (x + meio) / passo;
    const cz = (z + meio) / passo;
    const ex = ate ? (ate[0] + meio) / passo : cx;
    const ez = ate ? (ate[1] + meio) / passo : cz;
    const sx = ex - cx;
    const sz = ez - cz;
    const s2 = sx * sx + sz * sz;
    const aoLongo = (i, j) =>
      s2 > 0 ? Math.max(0, Math.min(1, ((i - cx) * sx + (j - cz) * sz) / s2)) : 0;
    const longe = (i, j, t) => Math.hypot(i - cx - sx * t, j - cz - sz * t); // a distância ao traço
    const x0 = Math.min(cx, ex);
    const x1 = Math.max(cx, ex);
    const z0 = Math.min(cz, ez);
    const z1 = Math.max(cz, ez);
    const r = raio / passo;
    const dentro = raio * (1 - Math.max(0, Math.min(1, suave)));
    let mudou = false;
    let i0 = Infinity;
    let i1 = -1;
    let j0 = Infinity;
    let j1 = -1;
    const marca = (a, b, c, d) => {
      mudou = true;
      if (a < i0) i0 = a;
      if (c > i1) i1 = c;
      if (b < j0) j0 = b;
      if (d > j1) j1 = d;
    };
    if (modo === "pintar" || modo === "repor") {
      if (
        tinta !== null &&
        modo === "pintar" &&
        !(tinta in CORES) &&
        !/^#[0-9a-f]{6}$/i.test(tinta)
      )
        throw new Error(
          `esculpir: não conheço a tinta «${tinta}». Há: ${Object.keys(CORES).join(", ")}, ou uma cor #rrggbb`,
        );
      let t = 0;
      if (tinta !== null && modo === "pintar") {
        t = tintas.indexOf(tinta) + 1;
        if (!t) {
          // uma tinta que já não se usa dá o lugar à nova
          if (tintas.length >= 255) {
            const uso = new Set(pintura);
            const livre = tintas.findIndex((_, i) => !uso.has(i + 1));
            if (livre < 0) throw new Error("esculpir: um terreno leva no máximo 255 tintas");
            tintas[livre] = tinta;
            t = livre + 1;
          } else t = tintas.push(tinta);
        }
      }
      for (
        let j = Math.max(0, Math.floor(z0 - r));
        j <= Math.min(divisoes - 1, Math.ceil(z1 + r));
        j++
      )
        for (
          let i = Math.max(0, Math.floor(x0 - r));
          i <= Math.min(divisoes - 1, Math.ceil(x1 + r));
          i++
        ) {
          // um pincel mais pequeno do que a quadrícula pinta aquela onde está
          if (
            longe(i + 0.5, j + 0.5, aoLongo(i + 0.5, j + 0.5)) > r &&
            !(i === Math.floor(cx) && j === Math.floor(cz))
          )
            continue;
          const k = j * divisoes + i;
          if (pintura[k] !== t) {
            pintura[k] = t;
            marca(i, j, i, j);
          }
        }
    }
    if (modo !== "pintar") {
      const a0 = Math.max(0, Math.ceil(x0 - r));
      const a1 = Math.min(n - 1, Math.floor(x1 + r));
      const b0 = Math.max(0, Math.ceil(z0 - r));
      const b1 = Math.min(n - 1, Math.floor(z1 + r));
      const fim = modo === "aplanar" ? (alvo ?? alturaEm(x, z)) : 0;
      const fim2 = alvoAte ?? alvo ?? (ate ? alturaEm(ate[0], ate[1]) : fim);
      const k01 = Math.max(0, Math.min(1, forca));
      const antes = modo === "alisar" ? alturas.slice() : null;
      for (let j = b0; j <= b1; j++)
        for (let i = a0; i <= a1; i++) {
          const q = aoLongo(i, j);
          const d = longe(i, j, q) * passo;
          if (d > raio) continue;
          const u = d <= dentro ? 1 : (raio - d) / (raio - dentro);
          const peso = u * u * (3 - 2 * u);
          const k = j * n + i;
          const h = alturas[k];
          let novo = h;
          if (modo === "subir") novo = h + forca * peso;
          else if (modo === "descer") novo = h - forca * peso;
          else if (modo === "aplanar") novo = h + (fim + (fim2 - fim) * q - h) * k01 * peso;
          else if (modo === "repor") novo = h + (daSemente[k] - h) * k01 * peso;
          else if (modo === "rugoso")
            novo = h + ruido.d2(i * 0.83 + 7.3, j * 0.83 - 2.1) * forca * peso;
          else {
            let soma = 0;
            let m = 0;
            for (let b = Math.max(0, j - 1); b <= Math.min(n - 1, j + 1); b++)
              for (let a = Math.max(0, i - 1); a <= Math.min(n - 1, i + 1); a++) {
                soma += antes[b * n + a];
                m++;
              }
            novo = h + (soma / m - h) * k01 * peso;
          }
          novo = Math.max(-2000, Math.min(2000, novo));
          if (Math.abs(novo - h) < 1e-6) continue;
          relevo[k] = novo - daSemente[k];
          alturas[k] = novo;
          marca(
            Math.max(0, i - 1),
            Math.max(0, j - 1),
            Math.min(divisoes - 1, i),
            Math.min(divisoes - 1, j),
          );
        }
    }
    return mudou ? { partes: refazer(i0, j0, i1, j1, ocultador) } : null;
  }

  /** O que foi feito à mão, pronto a gravar num ficheiro .terreno.json. Num terreno por esculpir, {}. */
  function lerEscultura() {
    let maior = 0;
    for (const v of relevo) maior = Math.max(maior, Math.abs(v));
    const e = {};
    const comTinta = pintura.some((t) => t > 0);
    if (maior > 0 || comTinta) e.divisoes = divisoes;
    if (maior > 0) {
      e.passo = maior / 32767;
      e.relevo = paraTexto(Int16Array.from(relevo, (v) => Math.round(v / e.passo)));
    }
    if (comTinta) {
      const uso = [...new Set(pintura)].filter(Boolean).sort((a, b) => a - b);
      const novo = new Map(uso.map((t, i) => [t, i + 1])); // só as tintas que se usam
      e.tintas = uso.map((t) => tintas[t - 1]);
      e.pintura = paraTexto(pintura.map((t) => novo.get(t) ?? 0));
    }
    return e;
  }
  /** Troca a escultura toda. Devolve { partes }, como esculpir(). */
  const porEscultura = (e) => {
    lerDe(e ?? {});
    return { partes: (refazer(0, 0, divisoes - 1, divisoes - 1), [[0, total]]) };
  };

  const chaoEm = (x, z) => {
    const i = Math.max(0, Math.min(divisoes - 1, Math.floor((x + meio) / passo)));
    const j = Math.max(0, Math.min(divisoes - 1, Math.floor((z + meio) / passo)));
    const t = pintura[j * divisoes + i];
    return t ? tintas[t - 1] : chaoDaAltura(alturaEm(x, z) / regua, 1 - inclinacaoEm(x, z));
  };

  /** Onde um raio toca no terreno: a distância, ou Infinity. o e d (com comprimento 1) nas coordenadas do terreno. */
  function raio(o, d, max = 4000) {
    let t0 = 0;
    let t1 = max;
    for (const k of [0, 2]) {
      if (Math.abs(d[k]) < 1e-9) {
        if (Math.abs(o[k]) > meio) return Infinity;
        continue;
      }
      const p = (-meio - o[k]) / d[k];
      const q = (meio - o[k]) / d[k];
      t0 = Math.max(t0, Math.min(p, q));
      t1 = Math.min(t1, Math.max(p, q));
    }
    if (t0 > t1) return Infinity;
    const falta = (t) => o[1] + d[1] * t - alturaEm(o[0] + d[0] * t, o[2] + d[2] * t);
    const anda = Math.hypot(d[0], d[2]);
    const dt = Math.max((t1 - t0) / 20000, (passo * 0.5) / Math.max(0.05, anda));
    let a = t0;
    if (falta(a) < 0) return Infinity; // vem de baixo do chão
    for (let t = Math.min(t1, a + dt); ; t = Math.min(t1, t + dt)) {
      const f = falta(t);
      if (f <= 0) {
        let b = t;
        for (let i = 0; i < 24; i++) {
          const m = (a + b) / 2;
          if (falta(m) > 0) a = m;
          else b = m;
        }
        return (a + b) / 2;
      }
      if (t >= t1) return Infinity;
      a = t;
    }
  }

  return {
    malha,
    colisao: { vertices, indices: tri },
    alturaEm,
    inclinacaoEm,
    chaoEm,
    pontos,
    raio,
    esculpir,
    ocultar,
    lerEscultura,
    porEscultura,
    alturas,
    tamanho,
    divisoes,
    semente,
  };
}
