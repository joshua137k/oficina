// Provas da Simulação: node motores/Simulacao/testes/testar.mjs. Cada prova compara com uma solução exata, com conservação ou com um valor de fora.
import { noProjetos } from "../../../programa/nucleo/pasta-projetos.mjs";
import { readFileSync } from "node:fs";
import { Difusao2D, tabela } from "../sim/difusao.js";
import { lerCsv, escreverCsv } from "../sim/csv.js";
import { acaso, comparar, correr, corridasEmCsv, sortear, tresMalhas, valores, varrer } from "../sim/estudo.js";
const { default: vph } = await import(noProjetos("VariacaoPH/estudo.js"));
let falhas = 0, n = 0;
const prova = (nome, ok, nota = "") => { n++; if (!ok) falhas++; console.log(`${ok ? "ok    " : "FALHOU"} ${nome}${nota ? "  " + nota : ""}`); };
const da = (f) => { try { f(); return false; } catch { return true; } };
const erfc = (x) => { const m = 4000, b = 8; let s = 0; for (let i = 0; i < m; i++) { const t = x + ((b - x) * (i + 0.5)) / m; s += Math.exp(-t * t); } return (2 / Math.sqrt(Math.PI)) * s * ((b - x) / m); };

// 1. ponta com concentração fixa num meio comprido: C = erfc(x / 2√(Dt)) (Crank, 1975)
const ponta = (nx) => { const D = 1e-3, d = new Difusao2D({ Lx: 1, nx, fluxo: (c) => D * c, dMax: D, esquerda: () => 1 }), T = 5, m = Math.ceil(T / d.passoMaximo); for (let i = 0; i < m; i++) d.passo(T / m); let e = 0; for (let i = 0; i < nx; i++) e = Math.max(e, Math.abs(d.C[i] - erfc(d.x(i) / (2 * Math.sqrt(D * T))))); return e; };
const e1 = ponta(50), e2 = ponta(100), e3 = ponta(200);
prova("ponta fixa contra a solução exata", e3 < 1e-3, `erro máximo ${e1.toExponential(1)} / ${e2.toExponential(1)} / ${e3.toExponential(1)} com 50, 100 e 200 células`);
prova("o erro desce com ordem 2", Math.log2(e2 / e3) > 1.7, `ordem ${Math.log2(e2 / e3).toFixed(2)}`);
// 2. duas direções: um modo de cossenos decai como exp(−D(kx² + ky²)t)
{ const D = 0.5, d = new Difusao2D({ Lx: 10, Ly: 10, nx: 80, ny: 64, fluxo: (c) => D * c, dMax: D, periodico: true }), kx = Math.PI / 10, ky = (2 * Math.PI) / 10; d.por((x, y) => 1 + 0.5 * Math.cos(kx * x) * Math.cos(ky * y)); const T = 5, m = Math.ceil(T / d.passoMaximo), t0 = d.total; for (let i = 0; i < m; i++) d.passo(T / m); const a = 0.5 * Math.exp(-D * (kx * kx + ky * ky) * T); let e = 0; for (let i = 0; i < 80; i++) for (let j = 0; j < 64; j++) e = Math.max(e, Math.abs(d.C[i * 64 + j] - 1 - a * Math.cos(kx * d.x(i)) * Math.cos(ky * d.y(j)))); prova("onda em duas direções contra a solução exata", e / a < 0.01, `erro ${((e / a) * 100).toFixed(3)} % da amplitude`); prova("quantidade total conservada", Math.abs(d.total / t0 - 1) < 1e-12, (d.total / t0 - 1).toExponential(1)); }
// 3. não linear: Φ = C² (Barenblatt, 1952), com frente que avança
{ const L = 4, nx = 400, d = new Difusao2D({ Lx: L, nx, fluxo: (c) => c * c, dMax: 2 * 0.1 ** (-1 / 3) }), b = (x, t) => t ** (-1 / 3) * Math.max(0, 1 - (x * x) / (12 * t ** (2 / 3))); d.por((x) => b(x, 0.1)); const m = Math.ceil(0.9 / d.passoMaximo); for (let i = 0; i < m; i++) d.passo(0.9 / m); let e = 0; for (let i = 0; i < nx; i++) e = Math.max(e, Math.abs(d.C[i] - b(d.x(i), 1))); prova("difusão não linear contra Barenblatt", e < 0.02, `erro máximo ${e.toExponential(1)}`); }
prova("um dMax errado pára com explicação, não devolve NaN", da(() => { const d = new Difusao2D({ Lx: 1, nx: 50, fluxo: (c) => 50 * c, dMax: 1, esquerda: () => 1 }); for (let i = 0; i < 5000; i++) d.passo(d.passoMaximo); }));
// 4. VariacaoPH contra as saídas guardadas no notebook Difusao_com_Tampao_Completo_mod.ipynb
const NOTE = { 23.5: [21.7, 50.4, 93.1, 150.0, 221.4], 36.2: [15.8, 34.2, 61.6, 98.3, 144.4], 42.4: [13.8, 28.8, 51.3, 81.3, 119.1] }, C = Object.fromEntries(Object.keys(NOTE).map((T) => [T, correr(vph, { temperatura: +T })])), seis = (c, i) => c.resultados[`pH chega a 6 em x${i}`];
const contra = comparar(Object.keys(NOTE).flatMap((T) => NOTE[T].map((v, i) => [seis(C[T], i + 1), v])));
prova("VariacaoPH: 15 tempos iguais aos do notebook", contra.maior < 0.5 && contra.n === 15, `maior diferença ${contra.maior.toFixed(2)} min`);
prova("VariacaoPH: o ácido conserva-se", Object.values(C).every((c) => c.balancos.every((b) => b.fecha)));
const fig = lerCsv(readFileSync(noProjetos("VariacaoPH/dados/figura4.csv"), "utf8")), med = comparar(fig.linhas.map(([T, x, , t6]) => [seis(C[T], [1, 1.5, 2, 2.5, 3].indexOf(x) + 1), t6]));
prova("VariacaoPH: erro médio contra a Fig. 4 igual ao do notebook (3,54 min)", Math.abs(med.erroMedio - 3.54) < 0.1, `${med.erroMedio.toFixed(2)} min, com o transporte ajustado aos mesmos dados`);
// 5. as ferramentas
const linear = { nome: "x", parametros: { h: { valor: 0.1, malha: true }, k: { valor: 2, min: 0, max: 5 } }, *calcular(p, s) { yield 0; s.resultado("r", 3 + 7 * p.h ** 2); s.resultado("o", Math.sin(1 / p.h)); s.resultado("k", p.k); } };
const m3 = tresMalhas(linear).resultados;
prova("três malhas: acha a ordem 2 e o valor certo", Math.abs(m3.r.ordem - 2) < 1e-6 && Math.abs(m3.r.extrapolado - 3) < 1e-9);
prova("três malhas: não inventa quando não converge", m3.o.converge === false, m3.o.porque);
const so = sortear(linear, { k: { media: 2, desvio: 0.1 } }, 4000, {}, { semente: 5 }).resultados.k;
prova("sorteio: média e desvio certos", Math.abs(so.media - 2) < 0.006 && Math.abs(so.desvio - 0.1) < 0.005, `${so.media.toFixed(4)} ± ${so.desvio.toFixed(4)}`);
prova("sorteio: a mesma semente dá o mesmo", acaso(9).normal() === acaso(9).normal() && acaso(9).normal() !== acaso(8).normal());
prova("varrer: um valor por corrida", varrer(linear, "k", [1, 2, 3]).map((c) => c.resultados.k).join() === "1,2,3");
prova("parâmetro desconhecido ou errado é recusado", da(() => valores(linear, { z: 1 })) && da(() => valores(linear, { k: "2" })) && da(() => valores(linear, { k: NaN })));
prova("fora do intervalo avisa", valores(linear, { k: 9 }).avisos.length === 1);
const ida = lerCsv(escreverCsv(["a", 'b "x"'], [[1.5, "olá, mundo"], [-2e-9, "linha\nnova"]]));
prova("CSV: escrever e ler dá o mesmo", ida.colunas[1] === 'b "x"' && ida.linhas[0][0] === 1.5 && ida.linhas[1][0] === -2e-9 && ida.linhas[1][1] === "linha\nnova");
prova("CSV do Excel em português", lerCsv("t;v\n1,5;2\n").linhas[0].join("|") === "1.5|2");
prova("CSV com colunas a menos é recusado", da(() => lerCsv("a,b\n1\n")));
prova("CSV das corridas tem parâmetros, unidade, semente e versão", /Temperatura \(°C\)/.test(corridasEmCsv(vph, [C[36.2]])) && /semente,versão/.test(corridasEmCsv(vph, [C[36.2]])));
prova("tabela que não cresce é recusada", da(() => tabela([0, 1, 1], [0, 1, 2])));
console.log(`${n - falhas}/${n} provas`); process.exit(falhas ? 1 : 0);
