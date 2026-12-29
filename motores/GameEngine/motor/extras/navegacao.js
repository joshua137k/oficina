// Navegação por onde se anda a pé: lê o mundo com raios, com vários andares, rampas e paredes finas.
// Não sabe nada de nós nem da página: serve a Navegacao da cena, um jogo só com código e os testes em Node.
import { ProcuraDeSaltos, tetoDoSalto } from "./navegacao-saltos.js";

const ANDARES = 6;
const DIR = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];
const OPOSTA = [2, 3, 0, 1];

/**
 * const nav = criarNavegacao({ min: [-20, -2, -20], max: [20, 8, 20], celula: 0.3, altura: 1.8, degrau: 0.35, inclinacao: 45,
 *   raio: (origem, direcao, max) => fisica.raio(origem, direcao, max, null, { fixos: true }) });
 * while (!nav.ler(5)) await quadro();                       // 5 ms de cada vez
 * nav.caminho([0, 0, 0], [12, 3, 8], { raio: 0.4 });        // { pontos: [[x, y, z]...], completo } ou null
 *
 * raio(origem, direcao, max): { distancia, normal, corpo } ou null. aceita(corpo): false para um chão onde não se anda.
 * saltos: { saltar: 3, cair: 4, trepar: 1.2 } descobre sozinho onde se pode saltar (em metros; 0 não usa).
 * nav.porPassagens([{ tipo: "escada", a, b, custo, dados }]) junta passagens feitas à mão. Ver navegacao-saltos.js.
 */
export function criarNavegacao({
  min,
  max,
  celula = 0.3,
  altura = 1.8,
  degrau = 0.35,
  inclinacao = 45,
  folgaMax = 1.5,
  raio,
  aceita = null,
  saltos = null,
}) {
  const nx = Math.max(1, Math.round((max[0] - min[0]) / celula));
  const nz = Math.max(1, Math.round((max[2] - min[2]) / celula));
  const N = nx * nz * ANDARES;
  if (nx * nz > 1_500_000)
    throw new Error(`navegação: ${nx} × ${nz} casas são demais. Aumenta a casa ou diminui a área.`);
  const chao = new Float32Array(N);
  const quantos = new Uint8Array(nx * nz);
  const liga = new Int8Array(N * 4).fill(-1);
  const folga = new Float32Array(N);
  const tapado = new Uint8Array(N);
  const ilha = new Int32Array(N).fill(-1);
  const subir = Math.max(degrau, celula * Math.tan((inclinacao * Math.PI) / 180) * 1.05);
  const plano = Math.cos((inclinacao * Math.PI) / 180) - 1e-3;
  const col = (i, k) => i * nz + k;
  const colDe = (s) => (s / ANDARES) | 0;
  const iDe = (s) => (colDe(s) / nz) | 0;
  const kDe = (s) => colDe(s) % nz;
  const X = (i) => min[0] + (i + 0.5) * celula;
  const Z = (k) => min[2] + (k + 0.5) * celula;
  const ponto = (s) => [X(iDe(s)), chao[s], Z(kDe(s))];
  // para o A*: um número de volta em cada casa evita limpar tudo de cada vez
  const g = new Float32Array(N);
  const veio = new Int32Array(N);
  const volta = new Uint32Array(N);
  const fechado = new Uint32Array(N);
  // o que não se faz a andar: os saltos descobertos, e o que veio de fora (escadas, ligações postas à mão)
  let procura = null;
  let deFora = [];
  let passagens = new Map();
  const usou = new Map(); // casa -> a passagem por onde lá se chegou, na procura de agora
  let vez = 0;
  let fase = 0;
  let onde = 0;
  let pronta = false;
  let versao = 0;
  let maisAlto = 0;

  function lerColuna(c) {
    const x = X((c / nz) | 0);
    const z = Z(c % nz);
    let y = max[1];
    let teto = Infinity;
    let n = 0;
    let dentro = false;
    for (let voltas = 0; y > min[1] && n < ANDARES && voltas < 200; voltas++) {
      const r = raio([x, y, z], [0, -1, 0], y - min[1]);
      if (!r) break;
      if (r.distancia < 1e-4) {
        y -= 0.2;
        dentro = true;
        continue;
      } // a meio de um sólido: desce até sair dele
      if (dentro) {
        teto = y;
        dentro = false;
      }
      const h = y - r.distancia;
      if (r.normal[1] >= plano && teto - h >= altura && (!aceita || aceita(r.corpo)))
        chao[c * ANDARES + n++] = h;
      teto = h;
      y = h - 0.02;
    }
    quantos[c] = n;
    if (n) maisAlto = Math.max(maisAlto, n);
  }
  // duas casas ligam-se se a diferença de altura se vence a andar e nenhuma parede, por fina que seja, estiver no meio
  function ligarCasa(s, d) {
    const i = iDe(s);
    const k = kDe(s);
    const ni = i + DIR[d][0];
    const nk = k + DIR[d][1];
    if (ni < 0 || nk < 0 || ni >= nx || nk >= nz) return -1;
    const c = col(ni, nk);
    const y = chao[s];
    for (let l = 0; l < quantos[c]; l++) {
      const h = chao[c * ANDARES + l];
      if (Math.abs(h - y) > subir) continue;
      const alto = Math.max(h, y);
      for (const a of [Math.min(degrau + 0.05, altura * 0.5), altura * 0.75])
        if (raio([X(i), alto + a, Z(k)], [DIR[d][0], 0, DIR[d][1]], celula)) return -1;
      return l;
    }
    return -1;
  }
  const vizinho = (s, d) => {
    const l = liga[s * 4 + d];
    return l < 0 ? -1 : col(iDe(s) + DIR[d][0], kDe(s) + DIR[d][1]) * ANDARES + l;
  };
  /** O vizinho na diagonal, só se os dois caminhos à volta do canto lá forem dar. */
  function canto(s, a, b) {
    const p = vizinho(s, a);
    const q = vizinho(s, b);
    if (p < 0 || q < 0 || tapado[p] || tapado[q]) return -1;
    const r = vizinho(p, b);
    return r >= 0 && r === vizinho(q, a) ? r : -1;
  }
  // a distância à borda mais perto (parede, buraco ou coisa tapada), em metros
  function medirFolga() {
    const fila = [];
    for (let c = 0; c < nx * nz; c++)
      for (let l = 0; l < quantos[c]; l++) {
        const s = c * ANDARES + l;
        let borda = false;
        for (let d = 0; d < 4 && !borda; d++) borda = liga[s * 4 + d] < 0;
        folga[s] = borda ? celula / 2 : folgaMax;
        for (let d = 0; d < 4 && !borda; d++)
          if (canto(s, d, (d + 1) % 4) < 0) {
            borda = true;
            folga[s] = celula * 0.7071;
          } // a ponta de uma parede
        if (borda) fila.push(s);
      }
    for (let q = 0; q < fila.length; q++) {
      const s = fila[q];
      const f = folga[s];
      for (let d = 0; d < 4; d++) {
        const v = vizinho(s, d);
        if (v >= 0 && folga[v] > f + celula + 1e-4) {
          folga[v] = f + celula;
          fila.push(v);
        }
        const w = canto(s, d, (d + 1) % 4);
        if (w >= 0 && folga[w] > f + celula * 1.4143 + 1e-4) {
          folga[w] = f + celula * 1.4143;
          fila.push(w);
        }
      }
    }
  }
  function medirIlhas() {
    ilha.fill(-1);
    let n = 0;
    for (let c = 0; c < nx * nz; c++)
      for (let l = 0; l < quantos[c]; l++) {
        const s0 = c * ANDARES + l;
        if (ilha[s0] >= 0) continue;
        const p = [s0];
        ilha[s0] = n;
        while (p.length) {
          const s = p.pop();
          for (let d = 0; d < 4; d++) {
            const v = vizinho(s, d);
            if (v >= 0 && ilha[v] < 0) {
              ilha[v] = n;
              p.push(v);
            }
          }
        }
        n++;
      }
  }
  /** Lê o mundo durante estes milissegundos. true quando acabou. */
  function ler(ms = Infinity) {
    const fim = performance.now() + ms;
    while (fase < 4) {
      if (fase === 0) {
        lerColuna(onde++);
        if (onde === nx * nz) {
          fase = 1;
          onde = 0;
        }
      } else if (fase === 1) {
        for (let l = 0; l < quantos[onde]; l++) {
          const s = onde * ANDARES + l;
          for (const d of [0, 1]) {
            const v = ligarCasa(s, d);
            liga[s * 4 + d] = v;
            if (v >= 0)
              liga[(col(iDe(s) + DIR[d][0], kDe(s) + DIR[d][1]) * ANDARES + v) * 4 + OPOSTA[d]] = l;
          }
        }
        if (++onde === nx * nz) {
          fase = 2;
          onde = 0;
        }
      } else if (fase === 2) {
        medirFolga();
        medirIlhas();
        fase = 3;
        procura = new ProcuraDeSaltos(mapaDosSaltos, saltos ?? {});
      } else if (procura.ler(fim)) {
        fase = 4;
        pronta = true;
        juntarPassagens();
      } else break;
      if ((onde & 15) === 0 && performance.now() > fim) break;
    }
    return pronta;
  }
  const mapaDosSaltos = {
    nx,
    nz,
    celula,
    altura,
    subir,
    raio,
    ponto,
    casasEm: (i, k) =>
      i < 0 || k < 0 || i >= nx || k >= nz
        ? []
        : Array.from({ length: quantos[col(i, k)] }, (_, l) => col(i, k) * ANDARES + l),
    folga: (s) => folga[s],
    direto: (s, ate, r) => direto(s, X(iDe(s)), Z(kDe(s)), ate[0], ate[2], r),
  };
  function juntarPassagens() {
    passagens = new Map();
    for (const p of [...(procura?.saltos ?? []), ...deFora]) {
      const l = passagens.get(p.de);
      if (l) l.push(p);
      else passagens.set(p.de, [p]);
    }
    versao++;
  }
  /**
   * Troca as passagens feitas à mão: [{ tipo: "salto" | "escada" | "andar", a, b, custo, dados }]. a e b são pontos do mundo.
   * Devolve as que não têm chão numa das pontas, e por isso não contam.
   */
  function porPassagens(lista) {
    const sem = [];
    deFora = [];
    for (const p of lista) {
      const perto = { procura: 1.2, alcance: 1 };
      const casa = (q) => {
        const s = casaDe(q, { raio: 0.4, ...perto });
        return s >= 0 ? s : casaDe(q, { raio: 0, ...perto });
      };
      const de = casa(p.a);
      const ate = casa(p.b);
      if (de < 0 || ate < 0 || de === ate) {
        sem.push(p);
        continue;
      }
      const a = ponto(de);
      const b = ponto(ate);
      const minimo = Math.max(Math.hypot(b[0] - a[0], b[2] - a[2]) * 1.1, Math.abs(b[1] - a[1]));
      deFora.push({
        dados: null,
        ...p,
        de,
        ate,
        a,
        b,
        custo: Math.max(minimo, p.custo ?? minimo + 1.5),
        teto: p.tipo === "salto" ? tetoDoSalto(raio, a, b) : Infinity,
      });
    }
    juntarPassagens();
    return sem;
  }
  function refazer() {
    pronta = false;
    procura = null;
    passagens = new Map();
    fase = 0;
    onde = 0;
    liga.fill(-1);
    quantos.fill(0);
  }

  /** A casa mais perto de um ponto onde cabe alguém com este raio, ou -1. */
  function casaDe(p, { raio: r = 0.4, procura = 2, alcance = 2 } = {}) {
    const ci = Math.floor((p[0] - min[0]) / celula);
    const ck = Math.floor((p[2] - min[2]) / celula);
    const R = Math.ceil(procura / celula);
    let melhor = -1;
    let d2 = Infinity;
    for (let a = 0; a <= R; a++) {
      if (melhor >= 0 && (a - 1) * celula > Math.sqrt(d2)) break;
      for (let i = ci - a; i <= ci + a; i++)
        for (let k = ck - a; k <= ck + a; k += Math.abs(i - ci) === a ? 1 : Math.max(1, 2 * a)) {
          if (i < 0 || k < 0 || i >= nx || k >= nz) continue;
          const c = col(i, k);
          for (let l = 0; l < quantos[c]; l++) {
            const s = c * ANDARES + l;
            const dy = chao[s] - p[1];
            if (tapado[s] || folga[s] < r || Math.abs(dy) > alcance) continue;
            const q = (X(i) - p[0]) ** 2 + (Z(k) - p[2]) ** 2 + dy * dy * 2;
            if (q < d2) {
              d2 = q;
              melhor = s;
            }
          }
        }
    }
    return melhor;
  }
  /** Vai-se a direito da casa s até (x, z)? Devolve a casa onde se chega, ou -1. */
  function direto(s, x0, z0, x1, z1, r) {
    const l = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.ceil(l / (celula * 0.45)));
    let i = iDe(s);
    let k = kDe(s);
    for (let t = 1; t <= n; t++) {
      const ni = Math.floor((x0 + ((x1 - x0) * t) / n - min[0]) / celula);
      const nk = Math.floor((z0 + ((z1 - z0) * t) / n - min[2]) / celula);
      const di = ni - i;
      const dk = nk - k;
      if (!di && !dk) continue;
      if (Math.abs(di) > 1 || Math.abs(dk) > 1) return -1;
      const a = di > 0 ? 0 : 2;
      const b = dk > 0 ? 1 : 3;
      const v = di && dk ? canto(s, a, b) : vizinho(s, di ? a : b);
      if (v < 0 || tapado[v] || folga[v] < r) return -1;
      s = v;
      i = ni;
      k = nk;
    }
    return s;
  }

  // monte binário sem criar nada de novo a cada procura
  const mv = [];
  const mp = [];
  const por = (v, p) => {
    let k = mv.length;
    while (k > 0) {
      const q = (k - 1) >> 1;
      if (mp[q] <= p) break;
      mv[k] = mv[q];
      mp[k] = mp[q];
      k = q;
    }
    mv[k] = v;
    mp[k] = p;
  };
  const tirar = () => {
    const topo = mv[0];
    const v = mv.pop();
    const p = mp.pop();
    const n = mv.length;
    if (n) {
      let k = 0;
      for (;;) {
        let f = 2 * k + 1;
        if (f >= n) break;
        if (f + 1 < n && mp[f + 1] < mp[f]) f++;
        if (mp[f] >= p) break;
        mv[k] = mv[f];
        mp[k] = mp[f];
        k = f;
      }
      mv[k] = v;
      mp[k] = p;
    }
    return topo;
  };

  /**
   * O caminho mais curto a pé. Sem maneira de lá chegar, vai até ao sítio mais perto (completo: false).
   * raio: a largura de quem anda. evitar: [[x, z, raio]...] sítios a contornar desta vez. limite: casas a ver, no máximo.
   * pode(passagem): false para um salto ou uma escada que este não consegue usar.
   * Em trechos[i] está a passagem por onde se chega a pontos[i], ou null se for a andar.
   */
  function caminho(de, ate, { raio: r = 0.4, limite = 60000, evitar = null, pode = null } = {}) {
    if (!pronta) return null;
    let a = casaDe(de, { raio: r });
    if (a < 0) a = casaDe(de, { raio: 0 });
    let b = casaDe(ate, { raio: r, procura: 3 });
    if (b < 0) b = casaDe(ate, { raio: 0, procura: 3 });
    if (a < 0 || b < 0) return null;
    const bi = iDe(b);
    const bk = kDe(b);
    const by = chao[b];
    const falta = (s) => {
      const x = Math.abs(iDe(s) - bi);
      const z = Math.abs(kDe(s) - bk);
      return Math.max((Math.max(x, z) + 0.4142 * Math.min(x, z)) * celula, Math.abs(chao[s] - by));
    };
    vez++;
    mv.length = mp.length = 0;
    usou.clear();
    g[a] = 0;
    veio[a] = -1;
    volta[a] = vez;
    por(a, falta(a));
    let perto = a;
    let dPerto = falta(a);
    let vistas = 0;
    while (mv.length) {
      const s = tirar();
      if (fechado[s] === vez) continue;
      fechado[s] = vez;
      if (s === b) {
        perto = b;
        dPerto = 0;
        break;
      }
      const h = falta(s);
      if (h < dPerto) {
        dPerto = h;
        perto = s;
      }
      if (++vistas > limite) break;
      for (let d = 0; d < 8; d++) {
        const v = d < 4 ? vizinho(s, d) : canto(s, d - 4, (d - 3) % 4);
        if (v < 0 || tapado[v] || fechado[v] === vez || (folga[v] < r && v !== b && folga[s] >= r))
          continue;
        // junto às paredes custa um pouco mais: passa pelo meio das portas e dos corredores
        let custo =
          (d < 4 ? celula : celula * 1.4142) * (folga[v] < r + celula ? 1.35 : 1) +
          Math.abs(chao[v] - chao[s]) * 0.6;
        if (evitar) {
          const x = X(iDe(v));
          const z = Z(kDe(v));
          for (const e of evitar)
            if ((x - e[0]) ** 2 + (z - e[1]) ** 2 < e[2] * e[2]) custo += celula * 12;
        }
        const novo = g[s] + custo;
        if (volta[v] === vez && novo >= g[v]) continue;
        volta[v] = vez;
        g[v] = novo;
        veio[v] = s;
        if (usou.size) usou.delete(v);
        por(v, novo + falta(v) * 1.001);
      }
      for (const p of passagens.get(s) ?? []) {
        const v = p.ate;
        const novo = g[s] + p.custo;
        if (
          tapado[v] ||
          fechado[v] === vez ||
          (folga[v] < r && v !== b) ||
          (volta[v] === vez && novo >= g[v]) ||
          (pode && !pode(p))
        )
          continue;
        volta[v] = vez;
        g[v] = novo;
        veio[v] = s;
        usou.set(v, p);
        por(v, novo + falta(v) * 1.001);
      }
    }
    const casas = [];
    for (let s = perto; s >= 0; s = veio[s]) casas.push(s);
    casas.reverse();
    // estica: tira as curvas que se podem cortar a direito
    const pontos = [[...de]];
    const trechos = [null];
    const completo = dPerto === 0;
    let s = casas[0];
    let x = X(iDe(s));
    let z = Z(kDe(s));
    let i = 0;
    while (i < casas.length - 1) {
      let j = i + 1;
      const passagem = usou.get(casas[j]) ?? null;
      while (
        !passagem &&
        j + 1 < casas.length &&
        !evitar &&
        !usou.has(casas[j + 1]) &&
        direto(s, x, z, X(iDe(casas[j + 1])), Z(kDe(casas[j + 1])), r) === casas[j + 1]
      )
        j++;
      i = j;
      s = casas[j];
      x = X(iDe(s));
      z = Z(kDe(s));
      pontos.push([x, chao[s], z]);
      trechos.push(passagem);
    }
    if (completo && !trechos.at(-1)) {
      const u = pontos.at(-1);
      if (pontos.length > 1 && casaDe(ate, { raio: r, procura: celula }) === b) {
        u[0] = ate[0];
        u[2] = ate[2];
      }
    }
    let comprimento = 0;
    for (let q = 1; q < pontos.length; q++)
      comprimento += Math.hypot(
        pontos[q][0] - pontos[q - 1][0],
        pontos[q][1] - pontos[q - 1][1],
        pontos[q][2] - pontos[q - 1][2],
      );
    return { pontos, trechos, completo, comprimento };
  }
  /** Pode-se ir a direito de um ponto ao outro? */
  function aDireito(de, ate, r = 0.4) {
    const s = casaDe(de, { raio: r, procura: celula * 1.5 });
    const f = pronta && s >= 0 ? direto(s, de[0], de[2], ate[0], ate[2], r) : -1;
    return f >= 0 && Math.abs(chao[f] - ate[1]) < altura;
  }
  /**
   * Para onde ir, de todo o lado, até uma casa: um só mapa serve milhares de bonecos. Faz-se aos bocados: while (!f.passo(2)) ...
   * dados: por casa e andar, direção x, direção z, altura do chão, casas até ao alvo (0: não há caminho; -1: não se passa).
   * pode(passagem): diz que saltos e ligações servem. Sem ele, só conta o que se faz a andar.
   * saltos: por casa e andar, a passagem que lá começa e por onde o caminho segue. filas: a mesma coisa para as casas logo atrás.
   * marcas: 1 nas casas de saltos, 2 nas de filas. Evita procurar nas listas por cada boneco.
   */
  function fluxo(casa, { raio: r = 0.4, pode = null } = {}) {
    const chegadas = new Map();
    const usa = new Int32Array(pode ? N : 0).fill(-1);
    const lista = pode
      ? [...passagens.values()].flat().filter((p) => !tapado[p.de] && !tapado[p.ate] && pode(p))
      : [];
    const saltos = new Map();
    const filas = new Map();
    const corpo = Math.ceil(r / celula);
    lista.forEach((p, i) => {
      const l = chegadas.get(p.ate);
      if (l) l.push(i);
      else chegadas.set(p.ate, [i]);
    });
    const salta = (s) => lista.length > 0 && usa[s] >= 0;
    const andares = Math.max(1, maisAlto);
    const dados = new Float32Array(nx * nz * andares * 4);
    const marcas = lista.length ? new Uint8Array(nx * nz * andares) : null;
    const custo = new Float32Array(N).fill(Infinity);
    const pai = new Int32Array(N).fill(-1);
    const feito = new Uint8Array(N);
    const hv = [];
    const hp = [];
    const poe = (v, p) => {
      let k = hv.length;
      while (k > 0) {
        const q = (k - 1) >> 1;
        if (hp[q] <= p) break;
        hv[k] = hv[q];
        hp[k] = hp[q];
        k = q;
      }
      hv[k] = v;
      hp[k] = p;
    };
    const tira = () => {
      const t = hv[0];
      const v = hv.pop();
      const p = hp.pop();
      const n = hv.length;
      if (n) {
        let k = 0;
        for (;;) {
          let f = 2 * k + 1;
          if (f >= n) break;
          if (f + 1 < n && hp[f + 1] < hp[f]) f++;
          if (hp[f] >= p) break;
          hv[k] = hv[f];
          hp[k] = hp[f];
          k = f;
        }
        hv[k] = v;
        hp[k] = p;
      }
      return t;
    };
    for (let c = 0; c < nx * nz; c++)
      for (let l = 0; l < andares; l++) {
        const o = (c * andares + l) * 4;
        const s = c * ANDARES + l;
        const ha = l < quantos[c];
        dados[o + 2] = ha ? chao[s] : -1e9;
        dados[o + 3] = ha && !tapado[s] ? 0 : -1;
      }
    custo[casa] = 0;
    poe(casa, 0);
    const eu = {
      casa,
      versao,
      dados,
      andares,
      saltos,
      filas,
      marcas,
      pronto: false,
      passo(ms = Infinity) {
        const fim = performance.now() + ms;
        let voltas = 0;
        while (hv.length) {
          if ((++voltas & 63) === 0 && performance.now() > fim) return false;
          const s = tira();
          if (feito[s]) continue;
          feito[s] = 1;
          const o = (colDe(s) * andares + (s % ANDARES)) * 4;
          dados[o + 3] = custo[s] / celula;
          // olha uns passos à frente, enquanto não houver paredes: não anda aos cantos
          if (salta(s)) {
            saltos.set(o / 4, lista[usa[s]]);
            marcas[o / 4] = 1;
          } else if (lista.length)
            for (let k = 0, q = pai[s]; k < corpo && q >= 0; k++, q = pai[q])
              if (salta(q)) {
                filas.set(o / 4, lista[usa[q]]);
                marcas[o / 4] = 2;
                break;
              }
          let q = pai[s];
          if (q >= 0) {
            for (
              let k = 0;
              k < 3 &&
              !salta(s) &&
              !salta(q) &&
              pai[q] >= 0 &&
              folga[s] >= r + celula &&
              folga[pai[q]] >= r + celula;
              k++
            )
              q = pai[q];
            const x = iDe(q) - iDe(s);
            const z = kDe(q) - kDe(s);
            const l = Math.hypot(x, z) || 1;
            dados[o] = x / l;
            dados[o + 1] = z / l;
          }
          for (let d = 0; d < 8; d++) {
            const v = d < 4 ? vizinho(s, d) : canto(s, d - 4, (d - 3) % 4);
            // de um sítio apertado só se sai: não é caminho para ninguém
            if (v < 0 || tapado[v] || feito[v] || (folga[s] < r && folga[v] >= r && s !== casa))
              continue;
            const novo =
              custo[s] +
              (d < 4 ? celula : celula * 1.4142) * (folga[v] < r + celula ? 1.35 : 1) +
              Math.abs(chao[v] - chao[s]) * 0.6;
            if (novo < custo[v]) {
              custo[v] = novo;
              pai[v] = s;
              if (lista.length) usa[v] = -1;
              poe(v, novo);
            }
          }
          for (const i of chegadas.get(s) ?? []) {
            const v = lista[i].de;
            const novo = custo[s] + lista[i].custo;
            if (!feito[v] && novo < custo[v]) {
              custo[v] = novo;
              pai[v] = s;
              usa[v] = i;
              poe(v, novo);
            }
          }
        }
        return (eu.pronto = true);
      },
    };
    return eu;
  }
  /** Um ponto ao acaso, a que se chega a pé a partir de «de», até esta distância. */
  function acaso(de, distancia, { raio: r = 0.4, tentativas = 24, rnd = Math.random } = {}) {
    const a = casaDe(de, { raio: r });
    if (!pronta || a < 0) return null;
    for (let t = 0; t < tentativas; t++) {
      const an = rnd() * Math.PI * 2;
      const d = distancia * Math.sqrt(0.08 + 0.92 * rnd());
      const s = casaDe([de[0] + Math.cos(an) * d, de[1], de[2] + Math.sin(an) * d], {
        raio: r,
        procura: celula * 2,
        alcance: 4,
      });
      if (s >= 0 && ilha[s] === ilha[a]) return ponto(s);
    }
    return null;
  }
  /** Tapa (ou destapa) uma caixa do mundo: uma porta fechada, um caixote. Conta quantas coisas tapam cada casa. */
  function tapar(de, ate, sim = true) {
    for (
      let i = Math.max(0, Math.floor((de[0] - min[0]) / celula));
      i <= Math.min(nx - 1, Math.floor((ate[0] - min[0]) / celula));
      i++
    )
      for (
        let k = Math.max(0, Math.floor((de[2] - min[2]) / celula));
        k <= Math.min(nz - 1, Math.floor((ate[2] - min[2]) / celula));
        k++
      ) {
        const c = col(i, k);
        for (let l = 0; l < quantos[c]; l++) {
          const s = c * ANDARES + l;
          if (de[1] < chao[s] + altura && ate[1] > chao[s] + degrau)
            tapado[s] = Math.max(0, Math.min(255, tapado[s] + (sim ? 1 : -1)));
        }
      }
    versao++;
  }
  /** As casas onde cabe alguém com este raio, para mostrar: f(x, y, z, folga, tapada). */
  function percorrer(f, r = 0.4) {
    for (let c = 0; c < nx * nz; c++)
      for (let l = 0; l < quantos[c]; l++) {
        const s = c * ANDARES + l;
        if (folga[s] >= r) f(X((c / nz) | 0), chao[s], Z(c % nz), folga[s], !!tapado[s]);
      }
  }

  return {
    min,
    max,
    celula,
    nx,
    nz,
    ler,
    refazer,
    porPassagens,
    get passagens() {
      return [...passagens.values()].flat();
    },
    caminho,
    fluxo,
    aDireito,
    acaso,
    tapar,
    percorrer,
    casaDe,
    ponto,
    folgaEm: (p) => {
      const s = casaDe(p, { raio: 0, procura: celula });
      return s < 0 ? 0 : folga[s];
    },
    get pronta() {
      return pronta;
    },
    get versao() {
      return versao;
    },
    celula,
    casas: [nx, nz],
    get andares() {
      return maisAlto;
    },
  };
}
