// Geração procedural de mapas de mosaicos. Todos devolvem o mesmo formato:
//   { linhas, colunas, filas, inicio: [c, f], fim: [c, f], livre(c, f), salas? }
// «linhas» entra direto no Mapa 2D. Casas: [coluna, fila], com a fila 0 em baixo (como no Mapa).
// Letras: "#" parede · "." vazio · "P" início · "S" saída · "o" item · "E" inimigo.
import { criarAcaso } from "./acaso.js";

const PAREDE = "#";
const VAZIO = ".";

function grelha(colunas, filas, com = PAREDE) {
  const g = new Array(colunas * filas).fill(com);
  return {
    colunas,
    filas,
    g,
    ler: (c, f) => (c < 0 || f < 0 || c >= colunas || f >= filas ? PAREDE : g[f * colunas + c]),
    por(c, f, v) {
      if (c >= 0 && f >= 0 && c < colunas && f < filas) g[f * colunas + c] = v;
    },
  };
}

/** Passos (4 direções) desde uma casa até todas as casas livres; -1 = não se chega. */
export function distancias(livre, colunas, filas, [c0, f0]) {
  const d = new Int32Array(colunas * filas).fill(-1);
  const fila = [f0 * colunas + c0];
  d[fila[0]] = 0;
  for (let k = 0; k < fila.length; k++) {
    const i = fila[k];
    const c = i % colunas;
    const f = Math.floor(i / colunas);
    for (const [nc, nf] of [
      [c + 1, f],
      [c - 1, f],
      [c, f + 1],
      [c, f - 1],
    ]) {
      if (nc < 0 || nf < 0 || nc >= colunas || nf >= filas) continue;
      const j = nf * colunas + nc;
      if (d[j] >= 0 || !livre(nc, nf)) continue;
      d[j] = d[i] + 1;
      fila.push(j);
    }
  }
  return d;
}

function maisLonge(d, colunas) {
  let melhor = 0;
  for (let i = 1; i < d.length; i++) if (d[i] > d[melhor]) melhor = i;
  return [melhor % colunas, Math.floor(melhor / colunas)];
}

function acabar(m, inicio, fim, extra = {}) {
  m.por(inicio[0], inicio[1], "P");
  m.por(fim[0], fim[1], "S");
  const linhas = [];
  for (let f = m.filas - 1; f >= 0; f--)
    linhas.push(m.g.slice(f * m.colunas, (f + 1) * m.colunas).join(""));
  return {
    linhas,
    colunas: m.colunas,
    filas: m.filas,
    inicio,
    fim,
    livre: (c, f) => m.ler(c, f) !== PAREDE,
    ...extra,
  };
}

// espalha letras por casas vazias que passem no filtro
function espalhar(m, sorte, letra, quantos, filtro = () => true) {
  const livres = [];
  for (let f = 0; f < m.filas; f++)
    for (let c = 0; c < m.colunas; c++)
      if (m.ler(c, f) === VAZIO && filtro(c, f)) livres.push([c, f]);
  sorte.baralhar(livres);
  for (const [c, f] of livres.slice(0, quantos)) m.por(c, f, letra);
}

/** Salas ligadas por corredores. */
export function masmorra({
  colunas = 48,
  filas = 36,
  semente = 1,
  salas = 12,
  itens = 20,
  inimigos = 6,
  corredor = 2,
} = {}) {
  const sorte = criarAcaso(semente);
  const m = grelha(colunas, filas);
  const lista = [];
  for (let t = 0; t < salas * 30 && lista.length < salas; t++) {
    const l = sorte.inteiro(5, 10);
    const a = sorte.inteiro(4, 8);
    if (l >= colunas - 2 || a >= filas - 2) continue;
    const s = { c: sorte.inteiro(1, colunas - l - 1), f: sorte.inteiro(1, filas - a - 1), l, a };
    if (
      lista.some(
        (o) =>
          s.c < o.c + o.l + 2 && s.c + s.l + 2 > o.c && s.f < o.f + o.a + 2 && s.f + s.a + 2 > o.f,
      )
    )
      continue;
    s.centro = [s.c + (l >> 1), s.f + (a >> 1)];
    lista.push(s);
  }
  for (const s of lista)
    for (let f = s.f; f < s.f + s.a; f++) for (let c = s.c; c < s.c + s.l; c++) m.por(c, f, VAZIO);

  const cavar = (c, f) => {
    for (let i = 0; i < corredor; i++)
      for (let j = 0; j < corredor; j++) {
        const x = c + i;
        const y = f + j;
        if (x > 0 && y > 0 && x < colunas - 1 && y < filas - 1) m.por(x, y, VAZIO);
      }
  };
  const ligar = ([c0, f0], [c1, f1]) => {
    const horizontalPrimeiro = sorte.chance(0.5);
    const canto = horizontalPrimeiro ? [c1, f0] : [c0, f1];
    for (const [a, b] of [
      [[c0, f0], canto],
      [canto, [c1, f1]],
    ]) {
      let [c, f] = a;
      cavar(c, f);
      while (c !== b[0] || f !== b[1]) {
        c += Math.sign(b[0] - c);
        f += Math.sign(b[1] - f);
        cavar(c, f);
      }
    }
  };
  // cada sala liga à mais próxima das que já estão ligadas; depois alguns atalhos
  for (let i = 1; i < lista.length; i++) {
    const [x, y] = lista[i].centro;
    const dist = (s) => Math.abs(s.centro[0] - x) + Math.abs(s.centro[1] - y);
    ligar(lista[i].centro, lista.slice(0, i).reduce((a, b) => (dist(b) < dist(a) ? b : a)).centro);
  }
  for (let i = 0; i < lista.length / 4; i++)
    ligar(sorte.escolher(lista).centro, sorte.escolher(lista).centro);

  const inicio = lista[0].centro;
  const d = distancias((c, f) => m.ler(c, f) !== PAREDE, colunas, filas, inicio);
  const ultima = lista.reduce((a, b) =>
    d[b.centro[1] * colunas + b.centro[0]] > d[a.centro[1] * colunas + a.centro[0]] ? b : a,
  );
  const fim = ultima.centro;
  m.por(inicio[0], inicio[1], "P");
  m.por(fim[0], fim[1], "S");
  espalhar(m, sorte, "o", itens);
  espalhar(m, sorte, "E", inimigos, (c, f) => d[f * colunas + c] > 14);
  return acabar(m, inicio, fim, { salas: lista });
}

/** Gruta orgânica (autómato celular). Só fica a maior zona ligada. */
export function caverna({
  colunas = 60,
  filas = 40,
  semente = 1,
  enchimento = 0.45,
  passos = 5,
  itens = 20,
  inimigos = 6,
} = {}) {
  const sorte = criarAcaso(semente);
  let m = grelha(colunas, filas);
  for (let f = 1; f < filas - 1; f++)
    for (let c = 1; c < colunas - 1; c++) m.por(c, f, sorte.chance(enchimento) ? PAREDE : VAZIO);
  for (let p = 0; p < passos; p++) {
    const novo = grelha(colunas, filas);
    for (let f = 1; f < filas - 1; f++)
      for (let c = 1; c < colunas - 1; c++) {
        let paredes = 0;
        for (let j = -1; j <= 1; j++)
          for (let i = -1; i <= 1; i++) if (m.ler(c + i, f + j) === PAREDE) paredes++;
        novo.por(c, f, paredes >= 5 ? PAREDE : VAZIO);
      }
    m = novo;
  }
  const livre = (c, f) => m.ler(c, f) !== PAREDE;
  const visto = new Uint8Array(colunas * filas);
  let maior = [];
  for (let i = 0; i < visto.length; i++) {
    const c = i % colunas;
    const f = Math.floor(i / colunas);
    if (visto[i] || !livre(c, f)) continue;
    const d = distancias(livre, colunas, filas, [c, f]);
    const zona = [];
    for (let k = 0; k < d.length; k++)
      if (d[k] >= 0) {
        visto[k] = 1;
        zona.push(k);
      }
    if (zona.length > maior.length) maior = zona;
  }
  const fica = new Set(maior);
  for (let i = 0; i < visto.length; i++) if (!fica.has(i)) m.g[i] = PAREDE;
  // um mapa quase sem chão (enchimento alto demais) ficaria sem início: abre-se uma sala
  if (maior.length < 20) {
    for (let f = filas >> 2; f < (filas * 3) >> 2; f++)
      for (let c = colunas >> 2; c < (colunas * 3) >> 2; c++) m.por(c, f, VAZIO);
    maior = [(filas >> 1) * colunas + (colunas >> 1)];
  }
  // início e fim: os dois pontos quase mais afastados um do outro
  const a = maisLonge(
    distancias(livre, colunas, filas, [maior[0] % colunas, Math.floor(maior[0] / colunas)]),
    colunas,
  );
  const d = distancias(livre, colunas, filas, a);
  const b = maisLonge(d, colunas);
  m.por(a[0], a[1], "P");
  m.por(b[0], b[1], "S");
  espalhar(m, sorte, "o", itens);
  espalhar(m, sorte, "E", inimigos, (c, f) => d[f * colunas + c] > 14);
  return acabar(m, a, b);
}

/** Labirinto. «celulas» é o número de corredores; o mapa fica com 2×celulas+1 casas. */
export function labirinto({
  colunas = 15,
  filas = 11,
  semente = 1,
  atalhos = 0.05,
  itens = 8,
  inimigos = 0,
} = {}) {
  const sorte = criarAcaso(semente);
  const L = colunas * 2 + 1;
  const A = filas * 2 + 1;
  const m = grelha(L, A);
  const pilha = [[0, 0]];
  const feito = new Set(["0,0"]);
  m.por(1, 1, VAZIO);
  while (pilha.length) {
    const [x, y] = pilha[pilha.length - 1];
    const vizinhos = [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1],
    ].filter(([a, b]) => a >= 0 && b >= 0 && a < colunas && b < filas && !feito.has(`${a},${b}`));
    if (!vizinhos.length) {
      pilha.pop();
      continue;
    }
    const [a, b] = sorte.escolher(vizinhos);
    feito.add(`${a},${b}`);
    m.por(x + a + 1, y + b + 1, VAZIO);
    m.por(2 * a + 1, 2 * b + 1, VAZIO);
    pilha.push([a, b]);
  }
  for (let f = 1; f < A - 1; f++)
    for (let c = 1; c < L - 1; c++)
      if ((c + f) % 2 === 1 && m.ler(c, f) === PAREDE && sorte.chance(atalhos)) m.por(c, f, VAZIO);
  const inicio = [1, 1];
  const d = distancias((c, f) => m.ler(c, f) !== PAREDE, L, A, inicio);
  const fim = maisLonge(d, L);
  m.por(1, 1, "P");
  m.por(fim[0], fim[1], "S");
  espalhar(m, sorte, "o", itens);
  espalhar(m, sorte, "E", inimigos, (c, f) => d[f * L + c] > 14);
  return acabar(m, inicio, fim);
}

/**
 * Nível de plataformas visto de lado, da esquerda para a direita, sempre possível de acabar com um
 * personagem que salte «salto.altura» casas para cima e «salto.distancia» casas para a frente.
 */
export function plataformas({
  colunas = 120,
  filas = 20,
  semente = 1,
  salto = { altura: 3, distancia: 4 },
  itens = 25,
  inimigos = 5,
} = {}) {
  const sorte = criarAcaso(semente);
  const m = grelha(colunas, filas, VAZIO);
  const subida = Math.max(1, salto.altura - 1);
  const buraco = Math.max(1, salto.distancia - 2);
  const chao = new Int16Array(colunas).fill(-1); // fila do topo do chão em cada coluna
  let topo = 3;
  let c = 0;
  while (c < colunas) {
    const largura = c === 0 ? 8 : sorte.inteiro(3, 9);
    for (let i = 0; i < largura && c < colunas; i++, c++) chao[c] = topo;
    if (c >= colunas - 8) {
      while (c < colunas) chao[c++] = topo;
      break;
    }
    const vazio = sorte.chance(0.45) ? sorte.inteiro(1, buraco) : 0;
    c += vazio;
    // depois de um buraco só sobe 1: saltar longe e alto ao mesmo tempo é difícil
    const sobe = vazio ? 1 : subida;
    topo = Math.max(1, Math.min(filas - 8, topo + sorte.inteiro(-3, sobe)));
  }
  for (let x = 0; x < colunas; x++) for (let f = 0; f <= chao[x]; f++) m.por(x, f, PAREDE);
  // plataformas soltas por cima, para os itens
  for (let x = 10; x < colunas - 14; x += sorte.inteiro(9, 16)) {
    const largura = sorte.inteiro(2, 5);
    let alto = 0;
    for (let i = 0; i < largura; i++) alto = Math.max(alto, chao[x + i]);
    const f = alto + salto.altura;
    if (alto < 0 || f >= filas - 2) continue;
    for (let i = 0; i < largura; i++) {
      m.por(x + i, f, PAREDE);
      m.por(x + i, f + 1, "o");
    }
  }
  const inicio = [2, chao[2] + 1];
  const fim = [colunas - 3, chao[colunas - 3] + 1];
  m.por(inicio[0], inicio[1], "P");
  m.por(fim[0], fim[1], "S");
  const colocados = m.g.filter((v) => v === "o").length;
  const sobreChao = (x, f) => chao[x] >= 0 && f === chao[x] + 1 && x > 8 && x < colunas - 8;
  espalhar(m, sorte, "o", Math.max(0, itens - colocados), sobreChao);
  espalhar(m, sorte, "E", inimigos, sobreChao);
  return acabar(m, inicio, fim, { chao });
}
