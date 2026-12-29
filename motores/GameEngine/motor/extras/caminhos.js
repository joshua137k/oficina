// Procura de caminhos (A*) numa grelha. Casas são [coluna, fila]; livre(c, f) diz se se pode passar.

const VIZINHOS = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

// fila de prioridade (monte binário). Cada entrada guarda a sua prioridade: uma casa que melhora
// entra outra vez, e a entrada antiga é ignorada quando sair.
class Monte {
  constructor() {
    this.v = [];
    this.p = [];
  }
  get n() {
    return this.v.length;
  }
  por(i, prioridade) {
    const v = this.v;
    const p = this.p;
    let k = v.length;
    while (k > 0) {
      const pai = (k - 1) >> 1;
      if (p[pai] <= prioridade) break;
      v[k] = v[pai];
      p[k] = p[pai];
      k = pai;
    }
    v[k] = i;
    p[k] = prioridade;
  }
  tirar() {
    const v = this.v;
    const p = this.p;
    const topo = v[0];
    const ultimo = v.pop();
    const prioridade = p.pop();
    const n = v.length;
    if (n) {
      let k = 0;
      for (;;) {
        let f = 2 * k + 1;
        if (f >= n) break;
        if (f + 1 < n && p[f + 1] < p[f]) f++;
        if (p[f] >= prioridade) break;
        v[k] = v[f];
        p[k] = p[f];
        k = f;
      }
      v[k] = ultimo;
      p[k] = prioridade;
    }
    return topo;
  }
}

/**
 * caminho(livre, colunas, filas, [c0, f0], [c1, f1], { diagonal: true, limite: 20000 })
 * Devolve a lista de casas do início ao fim, ou null se não houver caminho.
 * Em diagonal não corta cantos de paredes.
 */
export function caminho(livre, colunas, filas, de, ate, { diagonal = true, limite = 20000 } = {}) {
  const [c0, f0] = de;
  const [c1, f1] = ate;
  const dentro = (c, f) => c >= 0 && f >= 0 && c < colunas && f < filas && livre(c, f);
  if (!dentro(c0, f0) || !dentro(c1, f1)) return null;
  const n = colunas * filas;
  const custo = new Float64Array(n).fill(Infinity);
  const veio = new Int32Array(n).fill(-1);
  const fechado = new Uint8Array(n);
  const falta = (c, f) => {
    const dx = Math.abs(c - c1);
    const dy = Math.abs(f - f1);
    return diagonal ? Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy) : dx + dy;
  };
  const inicio = f0 * colunas + c0;
  const fim = f1 * colunas + c1;
  const abertos = new Monte();
  custo[inicio] = 0;
  abertos.por(inicio, falta(c0, f0));
  let visitadas = 0;
  while (abertos.n && visitadas < limite) {
    const i = abertos.tirar();
    if (fechado[i]) continue;
    fechado[i] = 1;
    visitadas++;
    if (i === fim) {
      const r = [];
      for (let k = fim; k >= 0; k = veio[k]) r.push([k % colunas, Math.floor(k / colunas)]);
      return r.reverse();
    }
    const c = i % colunas;
    const f = Math.floor(i / colunas);
    for (let v = 0; v < (diagonal ? 8 : 4); v++) {
      const [dc, df, passo] = VIZINHOS[v];
      const nc = c + dc;
      const nf = f + df;
      if (!dentro(nc, nf) || (dc && df && (!dentro(c + dc, f) || !dentro(c, f + df)))) continue;
      const k = nf * colunas + nc;
      const novo = custo[i] + passo;
      if (fechado[k] || novo >= custo[k]) continue;
      custo[k] = novo;
      veio[k] = i;
      // o 1.001 desempata a favor das casas mais perto do destino
      abertos.por(k, novo + falta(nc, nf) * 1.001);
    }
  }
  return null;
}

/** true se a linha reta entre os centros de duas casas não toca em nenhuma casa fechada. */
export function visivel(livre, [c0, f0], [c1, f1]) {
  let c = c0;
  let f = f0;
  const dc = Math.abs(c1 - c0);
  const df = Math.abs(f1 - f0);
  const sc = Math.sign(c1 - c0);
  const sf = Math.sign(f1 - f0);
  let erro = dc - df;
  for (let passos = dc + df; ; passos--) {
    if (!livre(c, f)) return false;
    if (passos <= 0) return true;
    if (erro > 0) {
      c += sc;
      erro -= 2 * df;
    } else if (erro < 0) {
      f += sf;
      erro += 2 * dc;
    } else {
      // passa mesmo no canto: os dois lados têm de estar livres
      if (!livre(c + sc, f) || !livre(c, f + sf)) return false;
      c += sc;
      f += sf;
      erro += 2 * (dc - df);
      passos--;
    }
  }
}

/** Tira os pontos intermédios que se podem saltar em linha reta. */
export function simplificar(livre, casas) {
  if (!casas || casas.length < 3) return casas;
  const r = [casas[0]];
  let i = 0;
  while (i < casas.length - 1) {
    let j = casas.length - 1;
    while (j > i + 1 && !visivel(livre, casas[i], casas[j])) j--;
    r.push(casas[j]);
    i = j;
  }
  return r;
}

// ---------------------------------------------------------------------------------------------
// Navegação 3D em grelha (como o NavigationServer3D do Godot, mas por casas). Uma casa [i, j, k]
// é «andável» quando está livre, tem chão por baixo e espaço por cima para o agente.

const VIZ3D = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
];

/**
 * const nav = criarGrelha3D({ min: [-20, 0, -20], tamanho: [40, 12, 40], celula: 1,
 *   solido: (x, y, z) => terreno.altura(x, z) > y, altura: 2, salto: 1 });
 * const rota = nav.caminho([0, 1, 0], [12, 3, 8]);   // pontos [x, y, z] no mundo, ou null
 *
 * solido(x, y, z): há matéria no centro desta casa? (um mapa de alturas, blocos, ou um raio da física).
 * altura: casas de espaço livre que o agente precisa (padrão 2). salto: o maior degrau, em casas (padrão 1).
 * A grelha lê o mundo uma vez ao ser criada. Se o mundo mudar, chama nav.atualizar() (tudo) ou
 * nav.atualizar(minCasa, maxCasa) (só uma zona).
 */
export function criarGrelha3D({
  min = [0, 0, 0],
  tamanho,
  celula = 1,
  solido,
  altura = 2,
  salto = 1,
}) {
  if (!tamanho || !solido) throw new Error("criarGrelha3D: faltam tamanho e solido");
  const [nx, ny, nz] = tamanho;
  const ocupada = new Uint8Array(nx * ny * nz);
  const id = (i, j, k) => (i * ny + j) * nz + k;
  const dentro = (i, j, k) => i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz;
  const centro = (i, j, k) => [
    min[0] + (i + 0.5) * celula,
    min[1] + (j + 0.5) * celula,
    min[2] + (k + 0.5) * celula,
  ];

  function atualizar(de = [0, 0, 0], ate = [nx - 1, ny - 1, nz - 1]) {
    for (let i = Math.max(0, de[0]); i <= Math.min(nx - 1, ate[0]); i++)
      for (let j = Math.max(0, de[1]); j <= Math.min(ny - 1, ate[1]); j++)
        for (let k = Math.max(0, de[2]); k <= Math.min(nz - 1, ate[2]); k++)
          ocupada[id(i, j, k)] = solido(...centro(i, j, k)) ? 1 : 0;
  }
  atualizar();

  const cheia = (i, j, k) => !dentro(i, j, k) || ocupada[id(i, j, k)] === 1;
  /** Casa onde o agente pode estar: livre, com chão por baixo e `altura` casas de espaço. */
  function andavel(i, j, k) {
    if (!dentro(i, j, k) || !cheia(i, j - 1, k) || j === 0) return false;
    for (let h = 0; h < altura; h++) if (cheia(i, j + h, k)) return false;
    return true;
  }
  /** Tenta passar de [i,j,k] para o lado (di, dk), com degrau até `salto`. Devolve o novo j ou -1. */
  function passo(i, j, k, di, dk) {
    const ni = i + di;
    const nk = k + dk;
    for (let dj = 0; dj <= salto; dj++) {
      for (const s of dj ? [dj, -dj] : [0]) {
        const nj = j + s;
        if (!andavel(ni, nj, nk)) continue;
        // o corpo tem de caber ao longo do degrau: espaço acima da origem e do destino à altura maior
        const alto = Math.max(j, nj);
        let livre = true;
        for (let h = 0; h < altura && livre; h++)
          livre = !cheia(i, alto + h, k) && !cheia(ni, alto + h, nk);
        if (livre) return nj;
      }
    }
    return -1;
  }

  const celulaDe = (p) => [
    Math.floor((p[0] - min[0]) / celula),
    Math.floor((p[1] - min[1]) / celula),
    Math.floor((p[2] - min[2]) / celula),
  ];
  /** A casa andável mais próxima na vertical (para um ponto um pouco acima ou abaixo do chão). */
  function chao(p, procura = 4) {
    const [i, j, k] = celulaDe(p);
    for (let d = 0; d <= procura; d++)
      for (const s of d ? [d, -d] : [0]) if (andavel(i, j + s, k)) return [i, j + s, k];
    return null;
  }

  function caminho(de, ate, { limite = 40000 } = {}) {
    const a = chao(de);
    const b = chao(ate);
    if (!a || !b) return null;
    const alvo = id(...b);
    const inicio = id(...a);
    const g = new Map([[inicio, 0]]);
    const veio = new Map();
    const fechado = new Set();
    const h = (i, j, k) => Math.hypot(i - b[0], j - b[1], k - b[2]);
    const monte = new Monte();
    monte.por(inicio, h(...a));
    const coord = (n) => [Math.floor(n / (ny * nz)), Math.floor(n / nz) % ny, n % nz];
    let visitadas = 0;
    while (monte.n) {
      const n = monte.tirar();
      if (fechado.has(n)) continue;
      if (n === alvo) {
        const pts = [];
        for (let c = n; c !== undefined; c = veio.get(c))
          pts.push(centro(...coord(c)).map((v, e) => (e === 1 ? v - celula / 2 : v)));
        return pts.reverse();
      }
      fechado.add(n);
      if (++visitadas > limite) return null;
      const [i, j, k] = coord(n);
      for (const [di, dk] of VIZ3D) {
        // na diagonal não corta cantos
        if (di && dk && (passo(i, j, k, di, 0) < 0 || passo(i, j, k, 0, dk) < 0)) continue;
        const nj = passo(i, j, k, di, dk);
        if (nj < 0) continue;
        const vizinho = id(i + di, nj, k + dk);
        if (fechado.has(vizinho)) continue;
        const custo = g.get(n) + Math.hypot(di, nj - j, dk) + (nj !== j ? 0.2 : 0);
        if (custo < (g.get(vizinho) ?? Infinity)) {
          g.set(vizinho, custo);
          veio.set(vizinho, n);
          monte.por(vizinho, custo + h(i + di, nj, k + dk));
        }
      }
    }
    return null;
  }

  return { caminho, andavel, chao, celulaDe, atualizar, centro, tamanho: [nx, ny, nz] };
}
