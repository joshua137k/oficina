// Um estudo: parâmetros com unidade e fonte, um cálculo, e o que se faz com ele (correr, varrer, três malhas, sorteio, comparar com medidas).
// Não usa ecrã nem disco: corre igual no browser e no Node.
import { escreverCsv } from "./csv.js";
export const VERSAO = "1";

/** Junta os valores por omissão aos pedidos e recusa os que não fazem sentido. Fora do intervalo recomendado só avisa. */
export function valores(estudo, pedidos = {}) {
  const p = {}, avisos = [];
  for (const k of Object.keys(pedidos)) if (!(k in estudo.parametros)) throw new Error(`o estudo não tem o parâmetro «${k}». Há: ${Object.keys(estudo.parametros).join(", ")}`);
  for (const [k, d] of Object.entries(estudo.parametros)) {
    const v = pedidos[k] ?? d.valor;
    if (typeof v !== typeof d.valor || (typeof v === "number" && !Number.isFinite(v))) throw new Error(`«${d.rotulo ?? k}» tem de ser ${typeof d.valor === "number" ? "um número" : typeof d.valor === "boolean" ? "sim ou não" : "texto"}`);
    if (typeof v === "number" && (v < (d.min ?? -Infinity) || v > (d.max ?? Infinity))) avisos.push(`${d.rotulo ?? k} = ${v} ${d.unidade ?? ""} está fora do intervalo previsto (${d.min ?? "−∞"} a ${d.max ?? "∞"})`);
    p[k] = v;
  }
  return { p, avisos };
}
/** Números ao acaso que se repetem com a mesma semente (mulberry32). */
export function acaso(semente) {
  let a = semente >>> 0;
  const u = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { uniforme: (min = 0, max = 1) => min + (max - min) * u(), normal: (media = 0, desvio = 1) => media + desvio * Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()) };
}

/** Corre aos bocados: cada next() devolve a parte feita, de 0 a 1. O valor final é a corrida. */
export function* corridaAosBocados(estudo, pedidos = {}, { semente = 1, aoVivo } = {}) {
  const { p, avisos } = valores(estudo, pedidos), series = aoVivo ?? [], resultados = {}, unidades = {}, balancos = [], inicio = Date.now();
  const s = {
    acaso: acaso(semente),
    serie(nome, { x = "x", y = "y" } = {}) { const q = { nome, x, y, xs: [], ys: [], junta(a, b) { this.xs.push(a); this.ys.push(b); } }; series.push(q); return q; },
    resultado(nome, valor, unidade = "") { resultados[nome] = valor; unidades[nome] = unidade; },
    balanco(nome, antes, depois, tolerancia = 1e-6) { const erro = Math.abs(depois - antes) / Math.max(Math.abs(antes), 1e-300); balancos.push({ nome, antes, depois, erro, tolerancia, fecha: erro <= tolerancia }); },
    aviso(t) { avisos.push(t); },
  };
  yield* estudo.calcular(p, s);
  for (const b of balancos) if (!b.fecha) avisos.push(`o balanço de ${b.nome} não fecha: erro de ${(b.erro * 100).toPrecision(2)} %`);
  for (const [k, v] of Object.entries(resultados)) if (typeof v === "number" && !Number.isFinite(v)) avisos.push(`«${k}» não tem valor nesta corrida`);
  return { estudo: estudo.nome, parametros: p, resultados, unidades, series: series.map(({ junta, ...q }) => q), balancos, avisos, semente, versao: VERSAO, quando: new Date(inicio).toISOString(), segundos: (Date.now() - inicio) / 1000 };
}
/** opcoes.progresso recebe a parte feita (0 a 1); opcoes.acabou é chamada no fim de cada corrida. */
export function correr(estudo, pedidos, opcoes = {}) { const g = corridaAosBocados(estudo, pedidos, opcoes); let r; while (!(r = g.next()).done) opcoes.progresso?.(r.value); opcoes.acabou?.(); return r.value; }

export const passos = (de, ate, quantos) => Array.from({ length: quantos }, (_, i) => (quantos === 1 ? de : de + ((ate - de) * i) / (quantos - 1)));

/** Uma corrida por valor de um parâmetro. */
export function varrer(estudo, parametro, lista, pedidos = {}, opcoes) { return lista.map((v) => correr(estudo, { ...pedidos, [parametro]: v }, opcoes)); }

/**
 * Três malhas, cada uma r vezes mais fina. Dá a ordem com que o erro desce, o valor para célula zero (Richardson) e a incerteza da malha fina
 * (índice de convergência GCI, Roache 1994, com fator 1,25). Se os valores não se aproximarem sempre para o mesmo lado, di-lo e não inventa um número.
 */
export function tresMalhas(estudo, pedidos = {}, { razao = 2, opcoes } = {}) {
  const k = Object.keys(estudo.parametros).find((q) => estudo.parametros[q].malha);
  if (!k) throw new Error("o estudo não diz qual é o parâmetro da malha: põe malha: true num deles");
  const meio = pedidos[k] ?? estudo.parametros[k].valor, tamanhos = [meio * razao, meio, meio / razao], corridas = varrer(estudo, k, tamanhos, pedidos, opcoes), saida = {};
  for (const nome of Object.keys(corridas[0].resultados)) {
    const [g, m, f] = corridas.map((c) => c.resultados[nome]);
    if (![g, m, f].every(Number.isFinite)) { saida[nome] = { valores: [g, m, f], converge: false, porque: "falta um valor" }; continue; }
    const a = m - g, b = f - m;
    if (b === 0 && a === 0) saida[nome] = { valores: [g, m, f], converge: true, ordem: null, extrapolado: f, incerteza: 0 };
    else if (a * b <= 0 || Math.abs(b) >= Math.abs(a)) saida[nome] = { valores: [g, m, f], converge: false, porque: a * b < 0 ? "o valor oscila de malha para malha" : "a diferença não diminui com a malha" };
    else { const ordem = Math.log(a / b) / Math.log(razao), e = b / (razao ** ordem - 1); saida[nome] = { valores: [g, m, f], converge: true, ordem, extrapolado: f + e, incerteza: 1.25 * Math.abs(e) }; }
  }
  return { parametro: k, tamanhos, resultados: saida, corridas };
}

/** Entradas ao acaso. entradas: { nome: { media, desvio } } ou { nome: { min, max } }. Dá a média, o desvio e onde caem 95 % dos casos. */
export function sortear(estudo, entradas, quantas, pedidos = {}, { semente = 1, ...opcoes } = {}) {
  if (!(quantas >= 2)) throw new Error("sortear: são precisas pelo menos 2 corridas");
  const a = acaso(semente), corridas = [];
  for (let i = 0; i < quantas; i++) { const v = {}; for (const [k, d] of Object.entries(entradas)) v[k] = "desvio" in d ? a.normal(d.media, d.desvio) : a.uniforme(d.min, d.max); corridas.push(correr(estudo, { ...pedidos, ...v }, { ...opcoes, semente: semente + i })); }
  const resultados = {};
  for (const nome of Object.keys(corridas[0].resultados)) {
    const v = corridas.map((c) => c.resultados[nome]).filter(Number.isFinite).sort((x, y) => x - y), n = v.length;
    if (n < 2) { resultados[nome] = { n, faltam: quantas - n }; continue; }
    const media = v.reduce((x, y) => x + y, 0) / n, q = (f) => { const i = f * (n - 1), j = Math.floor(i); return v[j] + (v[Math.min(n - 1, j + 1)] - v[j]) * (i - j); };
    resultados[nome] = { n, faltam: quantas - n, media, desvio: Math.sqrt(v.reduce((x, y) => x + (y - media) ** 2, 0) / (n - 1)), de: q(0.025), ate: q(0.975) };
  }
  return { entradas, quantas, semente, resultados, corridas };
}

/** Compara pares calculado/medido: desvio médio, erro médio e raiz do erro quadrático, na unidade dos dados. */
export function comparar(pares) {
  const v = pares.filter(([c, m]) => Number.isFinite(c) && Number.isFinite(m)), e = v.map(([c, m]) => c - m), n = e.length;
  if (!n) throw new Error("comparar: não há pares com valor");
  return { n, faltam: pares.length - n, desvioMedio: e.reduce((a, b) => a + b, 0) / n, erroMedio: e.reduce((a, b) => a + Math.abs(b), 0) / n, reqm: Math.sqrt(e.reduce((a, b) => a + b * b, 0) / n), maior: Math.max(...e.map(Math.abs)) };
}

/** As séries de uma corrida em CSV. Formato comprido, porque cada série pode ter os seus instantes. */
export function seriesEmCsv(c) { return escreverCsv(["série", c.series[0]?.x ?? "x", c.series[0]?.y ?? "y"], c.series.flatMap((s) => s.xs.map((x, i) => [s.nome, x, s.ys[i]]))); }
/** Uma linha por corrida: parâmetros, resultados, semente, versão e data. */
export function corridasEmCsv(estudo, corridas) {
  const P = Object.keys(estudo.parametros), R = [...new Set(corridas.flatMap((c) => Object.keys(c.resultados)))], u = (t, q) => (q ? `${t} (${q})` : t);
  return escreverCsv([...P.map((k) => u(estudo.parametros[k].rotulo ?? k, estudo.parametros[k].unidade)), ...R.map((k) => u(k, corridas.find((c) => k in c.unidades)?.unidades[k])), "semente", "versão", "quando", "avisos"], corridas.map((c) => [...P.map((k) => c.parametros[k]), ...R.map((k) => c.resultados[k]), c.semente, c.versao, c.quando, c.avisos.join(" | ")]));
}
