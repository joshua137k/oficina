// O painel de um estudo. Uso: painel(new URL("./estudo.js", location.href)).
import { el, grafico, num } from "./grafico.js";
import { comparar, corridasEmCsv, passos, seriesEmCsv, valores } from "./estudo.js";

const bt = (t, f, forte) => el("button", { type: "button", class: forte ? "forte" : "", onclick: f }, t);
const tabela = (cab, linhas) => el("div", { class: "tabela", tabIndex: 0 }, el("table", {}, el("thead", {}, el("tr", {}, ...cab.map((t) => el("th", {}, t)))), el("tbody", {}, ...linhas.map((l) => el("tr", {}, ...l.map((v) => el("td", {}, typeof v === "number" ? num(v) : v ?? "")))))));
const com = (t, u) => (u ? `${t} (${u})` : t);

export async function painel(url) {
  const modulo = String(url), estudo = (await import(modulo)).default, P = estudo.parametros, chave = "corridas:" + (estudo.nome ?? modulo), raiz = document.querySelector("#painel") ?? document.body;
  let trabalho = null, registo = [];
  try { registo = JSON.parse(localStorage.getItem(chave) ?? "[]"); } catch { /* registo estragado: começa vazio */ }
  document.title = estudo.nome;

  // ---------- parâmetros ----------
  const campos = {}, form = el("form", { class: "parametros", onsubmit: (e) => { e.preventDefault(); lancar(); } });
  for (const [k, d] of Object.entries(P)) {
    const c = typeof d.valor === "boolean" ? el("input", { type: "checkbox", id: "p-" + k, checked: d.valor }) : el("input", { type: typeof d.valor === "number" ? "text" : "text", inputmode: typeof d.valor === "number" ? "decimal" : "text", id: "p-" + k, autocomplete: "off", value: String(d.valor).replace(".", typeof d.valor === "number" ? "," : ".") });
    campos[k] = c;
    form.append(el("div", { class: "campo" + (c.type === "checkbox" ? " sim" : "") }, el("label", { for: "p-" + k }, d.rotulo ?? k), el("span", { class: "entrada" }, c, d.unidade ? el("small", {}, d.unidade) : ""), d.fonte ? el("small", { class: "fonte" }, d.fonte) : ""));
  }
  const semente = el("input", { type: "text", inputmode: "numeric", id: "p-semente", value: "1" });
  form.append(el("div", { class: "campo" }, el("label", { for: "p-semente" }, "Semente do acaso"), el("span", { class: "entrada" }, semente)));
  const numero = (t, nome) => { const v = Number(String(t).trim().replace(",", ".")); if (String(t).trim() === "" || !Number.isFinite(v)) throw new Error(`«${nome}» tem de ser um número`); return v; };
  const pedidos = () => { const p = {}; for (const [k, d] of Object.entries(P)) p[k] = typeof d.valor === "boolean" ? campos[k].checked : typeof d.valor === "number" ? numero(campos[k].value, d.rotulo ?? k) : campos[k].value; valores(estudo, p); return p; };
  const repor = () => { for (const [k, d] of Object.entries(P)) if (typeof d.valor === "boolean") campos[k].checked = d.valor; else campos[k].value = String(d.valor).replace(".", typeof d.valor === "number" ? "," : "."); };

  // ---------- correr ----------
  const correrBt = el("button", { type: "submit", class: "forte" }, "Correr"), parar = bt("Parar", () => fim("Parado. Não guardei esta corrida.")), barra = el("progress", { max: 1, value: 0, hidden: true, "aria-label": "Avanço" }), estado = el("p", { class: "estado", role: "status" });
  parar.hidden = true;
  form.append(el("div", { class: "acoes" }, correrBt, parar, bt("Repor valores", repor)), barra, estado);
  function fim(texto, erro) { trabalho?.terminate(); trabalho = null; barra.hidden = parar.hidden = true; correrBt.hidden = false; estado.textContent = texto; estado.classList.toggle("erro", !!erro); for (const b of document.querySelectorAll("[data-corre]")) b.disabled = false; }
  function pedir(acao, dados, aoAvancar) {
    return new Promise((bem) => {
      let msg; try { msg = { acao, modulo, pedidos: pedidos(), semente: numero(semente.value, "Semente"), ...dados() }; } catch (e) { return fim(e.message, true); }
      const inicio = performance.now();
      trabalho?.terminate(); trabalho = new Worker(new URL("./trabalho.js", import.meta.url), { type: "module" });
      barra.value = 0; barra.hidden = parar.hidden = false; correrBt.hidden = true; estado.classList.remove("erro"); estado.textContent = "A calcular…"; for (const b of document.querySelectorAll("[data-corre]")) b.disabled = true;
      trabalho.onerror = (e) => fim("O cálculo falhou: " + (e.message || "não consegui abrir o estudo"), true);
      trabalho.onmessage = ({ data: m }) => { if (m.tipo === "avanco") { barra.value = m.parte; aoAvancar?.(m); } else if (m.tipo === "erro") fim("O cálculo falhou: " + m.mensagem, true); else { fim(`Pronto em ${num((performance.now() - inicio) / 1000, 2)} s.`); bem(m.r); } };
      trabalho.postMessage(msg);
    });
  }
  const guardar = (lista) => { registo.push(...lista.map(({ series, balancos, ...c }) => c)); if (registo.length > 5000) registo = registo.slice(-5000); try { localStorage.setItem(chave, JSON.stringify(registo)); } catch { estado.textContent += " O registo está cheio: exporta-o e esvazia-o."; } };
  async function exportar(nome, texto) {
    try {
      if (globalThis.AppBridge?.saveFileAs) { const r = await AppBridge.saveFileAs(nome, texto); estado.textContent = r === null || r === false ? "Não guardei o ficheiro." : "Ficheiro guardado."; return; }
    } catch (e) { estado.textContent = "Não consegui guardar: " + e.message; estado.classList.add("erro"); return; }
    const a = el("a", { href: URL.createObjectURL(new Blob([texto], { type: "text/csv" })), download: nome }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  const avisos = (lista) => { const l = [...new Set(lista)]; return l.length ? el("ul", { class: "avisos" }, ...l.map((t) => el("li", {}, "Aviso: " + t))) : ""; };
  const porEixos = (series) => { const m = new Map(); for (const s of series) { const k = s.x + "|" + s.y; if (!m.has(k)) m.set(k, []); m.get(k).push(s); } return [...m.values()].map((l) => grafico({ titulo: l.length === 1 ? l[0].nome : l[0].y, x: l[0].x, y: l[0].y, series: l })); };

  // ---------- separadores ----------
  const zona = (vazio) => el("div", { class: "zona" }, el("p", { class: "nota" }, vazio)), zonas = {}, abas = {}, lista = el("div", { class: "abas", role: "tablist" }), corpo = el("div");
  const aba = (id, nome, ...f) => { const z = el("section", { role: "tabpanel", id: "z-" + id, "aria-label": nome, hidden: true }, ...f), b = el("button", { type: "button", role: "tab", "aria-controls": "z-" + id, onclick: () => ir(id) }, nome); zonas[id] = z; abas[id] = b; lista.append(b); corpo.append(z); };
  let atual = "corrida";
  function ir(id) { atual = id; for (const k in zonas) { zonas[k].hidden = k !== id; abas[k].setAttribute("aria-selected", String(k === id)); abas[k].tabIndex = k === id ? 0 : -1; } correrBt.textContent = id === "corrida" ? "Correr" : { variar: "Correr todas", malhas: "Correr as três malhas", sorteio: "Correr o sorteio", medidas: "Comparar com as medidas", registo: "Correr" }[id]; if (id === "registo") verRegisto(); }
  lista.addEventListener("keydown", (e) => { const s = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (!s) return; const k = Object.keys(abas), n = k[(k.indexOf(atual) + s + k.length) % k.length]; ir(n); abas[n].focus(); });
  const escolha = (nome, ops) => el("select", { "aria-label": nome }, ...ops.map(([v, t]) => el("option", { value: v }, t)));
  const numericos = Object.entries(P).filter(([, d]) => typeof d.valor === "number"), linhaDe = (...f) => el("div", { class: "opcoes" }, ...f), rot = (t, c) => el("label", {}, t, c), caixa = (v) => el("input", { type: "text", inputmode: "decimal", value: String(v).replace(".", ",") });

  const zc = zona("Carrega em «Correr» para ver os resultados.");
  aba("corrida", "Corrida", zc);
  async function corrida() {
    const r = await pedir("correr", () => ({}), (m) => m.series?.length && zc.replaceChildren(...porEixos(m.series)));
    guardar([r]);
    zc.replaceChildren(avisos(r.avisos), ...porEixos(r.series), el("h2", {}, "Resultados"), tabela(["Resultado", "Valor", "Unidade"], Object.entries(r.resultados).map(([k, v]) => [k, v, r.unidades[k]])),
      r.balancos.length ? el("p", { class: "nota" }, ...r.balancos.map((b) => `Balanço de ${b.nome}: ${b.fecha ? "fecha" : "não fecha"}, erro relativo ${num(b.erro, 2)}. `)) : "", el("div", { class: "acoes" }, bt("Exportar as curvas (CSV)", () => exportar("curvas.csv", seriesEmCsv(r))), bt("Exportar os resultados (CSV)", () => exportar("resultados.csv", corridasEmCsv(estudo, [r])))));
  }

  const vp = escolha("Parâmetro", numericos.map(([k, d]) => [k, d.rotulo ?? k])), vd = caixa(0), va = caixa(1), vn = caixa(7), zv = zona("Corre o estudo várias vezes e mostra como cada resultado muda.");
  const limites = () => { const d = P[vp.value], a = d.valor * 0.8, b = d.valor * 1.2; vd.value = num(Math.max(d.min ?? -Infinity, Math.min(a, b))).replace("−", "-"); va.value = num(Math.min(d.max ?? Infinity, Math.max(a, b))).replace("−", "-"); };
  vp.addEventListener("change", limites); if (numericos.length) limites();
  aba("variar", "Variar", linhaDe(rot("Parâmetro", vp), rot("De", vd), rot("Até", va), rot("Corridas", vn)), zv);
  async function variar() {
    const k = vp.value, r = await pedir("variar", () => { const n = numero(vn.value, "Corridas"); if (!(n >= 2 && n <= 500)) throw new Error("Corridas: escolhe entre 2 e 500"); return { parametro: k, lista: passos(numero(vd.value, "De"), numero(va.value, "Até"), Math.round(n)) }; });
    guardar(r);
    const x = com(P[k].rotulo ?? k, P[k].unidade), grupos = new Map();
    for (const nome of Object.keys(r[0].resultados)) { const u = r[0].unidades[nome]; if (!grupos.has(u)) grupos.set(u, []); grupos.get(u).push({ nome, xs: r.map((c) => c.parametros[k]), ys: r.map((c) => c.resultados[nome]) }); }
    zv.replaceChildren(avisos(r.flatMap((c) => c.avisos)), ...[...grupos].flatMap(([u, s]) => { const g = []; for (let i = 0; i < s.length; i += 5) g.push(grafico({ titulo: `Resultados${s.length > 5 ? ` ${i + 1} a ${Math.min(i + 5, s.length)}` : ""}`, x, y: u || "valor", series: s.slice(i, i + 5) })); return g; }), el("div", { class: "acoes" }, bt("Exportar as corridas (CSV)", () => exportar("variar.csv", corridasEmCsv(estudo, r)))));
  }

  const malha = Object.entries(P).find(([, d]) => d.malha), zm = zona("Corre com a malha normal, uma mais grossa e uma mais fina. Diz quanto do resultado se deve ao tamanho da célula.");
  if (malha) aba("malhas", "Três malhas", zm);
  async function malhas() {
    const r = await pedir("malhas", () => ({}));
    guardar(r.corridas);
    zm.replaceChildren(avisos(r.corridas.flatMap((c) => c.avisos)), tabela(["Resultado", ...r.tamanhos.map((t) => `${num(t)} ${malha[1].unidade ?? ""}`), "Ordem", "Célula a tender para zero", "Incerteza da malha fina"], Object.entries(r.resultados).map(([k, v]) => [com(k, r.corridas[0].unidades[k]), ...v.valores, ...(v.converge ? [v.ordem ?? "igual nas três", v.extrapolado, "± " + num(v.incerteza, 2)] : ["não converge", v.porque, "sem valor"])])), el("p", { class: "nota" }, "A incerteza é o índice de convergência de malha de Roache (fator 1,25). Só conta o erro da malha, não o do modelo."), el("div", { class: "acoes" }, bt("Exportar as corridas (CSV)", () => exportar("malhas.csv", corridasEmCsv(estudo, r.corridas)))));
  }

  const so = numericos.filter(([, d]) => !d.malha).map(([k, d]) => ({ k, d, usa: el("input", { type: "checkbox", "aria-label": `Sortear ${d.rotulo ?? k}` }), desvio: caixa(num(Math.abs(d.valor) * 0.05).replace("−", "-")) })), sn = caixa(50), zs = zona("Escolhe as entradas que não conheces bem e o desvio de cada uma. O painel sorteia valores e mostra onde caem os resultados.");
  aba("sorteio", "Sorteio", el("div", { class: "sorteio" }, ...so.map((s) => { s.desvio.setAttribute("aria-label", `Desvio de ${s.d.rotulo ?? s.k}`); return el("div", {}, el("label", {}, s.usa, " ", s.d.rotulo ?? s.k), el("span", { class: "entrada" }, "± ", s.desvio, el("small", {}, s.d.unidade ?? ""))); })), linhaDe(rot("Corridas", sn)), zs);
  async function sorteio() {
    const r = await pedir("sortear", () => { const e = {}, p = pedidos(); for (const s of so) if (s.usa.checked) e[s.k] = { media: p[s.k], desvio: numero(s.desvio.value, "Desvio") }; if (!Object.keys(e).length) throw new Error("Escolhe pelo menos uma entrada para sortear"); const n = Math.round(numero(sn.value, "Corridas")); if (!(n >= 2 && n <= 5000)) throw new Error("Corridas: escolhe entre 2 e 5000"); return { entradas: e, quantas: n }; });
    guardar(r.corridas);
    zs.replaceChildren(avisos(r.corridas.flatMap((c) => c.avisos)), tabela(["Resultado", "Média", "Desvio", "95 % dos casos entre", "e", "Corridas"], Object.entries(r.resultados).map(([k, v]) => [com(k, r.corridas[0].unidades[k]), v.media ?? NaN, v.desvio ?? NaN, v.de ?? NaN, v.ate ?? NaN, String(v.n)])), el("p", { class: "nota" }, `Distribuição normal, semente ${r.semente}. Com a mesma semente saem os mesmos valores.`), el("div", { class: "acoes" }, bt("Exportar as corridas (CSV)", () => exportar("sorteio.csv", corridasEmCsv(estudo, r.corridas)))));
  }

  const zd = zona(estudo.medidas ? `Medidas: ${estudo.medidas.fonte}.` : "");
  if (estudo.medidas) aba("medidas", "Medidas", zd);
  async function medidas() {
    const r = await pedir("medidas", () => ({}));
    guardar(r.corridas);
    const grupos = new Map(); for (const p of r.pares) { const k = Object.entries(p.parametros).map(([q, v]) => `${num(v)} ${P[q]?.unidade ?? ""}`.trim()).join(", ") || "medidas"; if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(p); }
    const linha = (n, l) => { const c = comparar(l.map((p) => [p.calculado, p.valor])); return [n, c.desvioMedio, c.erroMedio, c.reqm, c.maior, `${c.n} de ${c.n + c.faltam}`]; };
    zd.replaceChildren(avisos(r.corridas.flatMap((c) => c.avisos)), grafico({ titulo: "Calculado contra medido", x: com("medido", r.unidade), y: com("calculado", r.unidade), pontos: true, diagonal: true, altura: 380, series: [...grupos].map(([nome, l]) => ({ nome, xs: l.map((p) => p.valor), ys: l.map((p) => p.calculado), notas: l.map((p) => `${p.resultado}, ${nome}`) })) }),
      tabela(["Caso", "Desvio médio", "Erro médio", "Raiz do erro quadrático", "Maior erro", "Pontos"], [...[...grupos].map(([n, l]) => linha(n, l)), linha("Todos", r.pares)]), el("p", { class: "nota" }, `Erros em ${r.unidade || "unidades dos dados"}. Medidas: ${r.fonte}.`), el("div", { class: "acoes" }, bt("Exportar as corridas (CSV)", () => exportar("medidas.csv", corridasEmCsv(estudo, r.corridas)))));
  }

  const zr = el("div", { class: "zona" });
  aba("registo", "Registo", zr);
  function verRegisto() {
    const nomes = Object.keys(registo.at(-1)?.resultados ?? {}).slice(0, 4), limpa = bt("Esvaziar o registo", () => { if (limpa.dataset.certo) { registo = []; localStorage.removeItem(chave); verRegisto(); } else { limpa.dataset.certo = 1; limpa.textContent = `Apagar mesmo as ${registo.length} corridas?`; } });
    zr.replaceChildren(...(registo.length ? [el("p", { class: "nota" }, `${registo.length} corridas guardadas neste computador. Mostro as últimas 100.`), tabela(["Quando", "Parâmetros diferentes do normal", ...nomes, "Semente", "Avisos"], registo.slice(-100).reverse().map((c) => [new Date(c.quando).toLocaleString("pt-PT"), Object.entries(c.parametros).filter(([k, v]) => P[k] && P[k].valor !== v).map(([k, v]) => `${P[k].rotulo ?? k}: ${typeof v === "number" ? num(v) : v === true ? "sim" : v === false ? "não" : v}`).join("; ") || "nenhum", ...nomes.map((n) => c.resultados[n] ?? NaN), String(c.semente), String(c.avisos.length)])), el("div", { class: "acoes" }, bt("Exportar tudo (CSV)", () => exportar("registo.csv", corridasEmCsv(estudo, registo))), limpa)] : [el("p", { class: "nota" }, "Ainda não há corridas guardadas.")]));
  }

  const lancar = () => ({ corrida, variar, malhas, sorteio, medidas, registo: () => { ir("corrida"); return corrida(); } })[atual]();
  raiz.replaceChildren(el("header", {}, el("h1", {}, estudo.nome), estudo.descricao ? el("p", {}, estudo.descricao) : ""), el("div", { class: "colunas" }, el("aside", { "aria-label": "Parâmetros" }, form), el("main", {}, lista, corpo)));
  ir("corrida");
}
