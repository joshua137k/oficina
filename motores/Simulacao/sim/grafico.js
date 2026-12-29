// Gráfico de linhas ou de pontos em SVG, com legenda, leitura ao passar o rato ou com as setas, e tabela com todos os valores.
const NS = "http://www.w3.org/2000/svg", LIMITE = 8;
const svg = (n, a = {}, ...f) => { const e = document.createElementNS(NS, n); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); e.append(...f); return e; };
export const el = (n, a = {}, ...f) => { const e = document.createElement(n); for (const [k, v] of Object.entries(a)) if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (k in e && typeof v !== "string") e[k] = v; else e.setAttribute(k, v); e.append(...f); return e; };
/** Número para ler: 4 algarismos significativos, vírgula decimal. */
export const num = (v, alg = 4) => { if (typeof v !== "number") return String(v ?? ""); if (!Number.isFinite(v)) return "sem valor"; const a = Math.abs(v); return (a !== 0 && (a < 1e-3 || a >= 1e6) ? v.toExponential(alg - 1) : String(+v.toPrecision(Math.max(alg, a >= 1 ? Math.ceil(Math.log10(a + 1)) : 0)))).replace(".", ",").replace(/^-/, "−").replace("e+", "e"); };
function marcas(a, b, quantas) { const bruto = (b - a) / quantas, p = 10 ** Math.floor(Math.log10(bruto)), passo = [1, 2, 5, 10].find((m) => m * p >= bruto) * p, l = []; for (let v = Math.ceil(a / passo - 1e-9) * passo; v <= b + passo * 1e-6; v += passo) l.push(+v.toPrecision(12)); return l; }

/** d: { titulo, x, y, series: [{ nome, xs, ys }], pontos: sem linha, diagonal: linha 1:1, altura } */
export function grafico(d) {
  const series = d.series.slice(0, LIMITE), fora = d.series.length - series.length, raiz = el("figure", { class: "grafico" }), caixa = el("div", { class: "tela" }), dica = el("div", { class: "dica", hidden: true });
  const tabela = el("div", { class: "tabela", hidden: true, tabIndex: 0 });
  const ver = el("button", { type: "button", class: "leve", "aria-pressed": "false", onclick: () => { const t = tabela.hidden; tabela.hidden = !t; caixa.hidden = t; ver.textContent = t ? "Ver gráfico" : "Ver tabela"; ver.setAttribute("aria-pressed", String(t)); if (t && !tabela.firstChild) encher(); } }, "Ver tabela");
  raiz.append(el("figcaption", {}, el("strong", {}, d.titulo), ver), caixa, tabela);
  if (series.length > 1) raiz.append(el("ul", { class: "legenda" }, ...series.map((s, i) => el("li", {}, el("i", { class: d.pontos ? "ponto" : "linha", style: `--c:var(--s${i + 1})` }), s.nome))));
  if (fora > 0) raiz.append(el("p", { class: "nota" }, `Mais ${fora} séries só na tabela e no CSV.`));
  function encher() {
    const linhas = d.series.flatMap((s) => s.xs.map((x, i) => [s.nome, x, s.ys[i]])), MAX = 2000;
    tabela.append(el("table", {}, el("thead", {}, el("tr", {}, ...["Série", d.x, d.y].map((t) => el("th", {}, t)))), el("tbody", {}, ...linhas.slice(0, MAX).map((l) => el("tr", {}, ...l.map((v) => el("td", {}, num(v))))))));
    if (linhas.length > MAX) tabela.append(el("p", { class: "nota" }, `Mostro ${MAX} de ${linhas.length} linhas. O CSV tem todas.`));
  }
  function desenhar() {
    const L = Math.max(260, caixa.clientWidth || 640), A = d.altura ?? 300, tudo = series.flatMap((s) => s.xs.map((x, i) => [x, s.ys[i]])).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
    if (!tudo.length) { caixa.replaceChildren(el("p", { class: "nota" }, "Ainda não há valores.")); return; }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [a, b] of tudo) { x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); }
    if (d.diagonal) { x0 = y0 = Math.min(0, x0, y0); x1 = y1 = Math.max(x1, y1); }
    if (x0 === x1) { x0 -= 1; x1 += 1; }
    const folga = (y1 - y0) * 0.05 || Math.abs(y1) * 0.05 || 1; if (!d.diagonal) y0 -= folga; y1 += folga; if (d.diagonal) x1 = y1;
    const my = marcas(y0, y1, 5), mx = marcas(x0, x1, L < 480 ? 4 : 7), E = 14 + Math.max(...my.map((v) => num(v).length)) * 7.5, D = 14, C = 24, B = 42;
    const X = (v) => E + ((v - x0) / (x1 - x0)) * (L - E - D), Y = (v) => A - B - ((v - y0) / (y1 - y0)) * (A - B - C);
    const g = svg("svg", { viewBox: `0 0 ${L} ${A}`, width: L, height: A, role: "img", tabindex: 0, "aria-label": `${d.titulo}. ${d.y} em função de ${d.x}. Usa as setas para ler os valores.` });
    for (const v of my) g.append(svg("line", { class: "grelha", x1: E, x2: L - D, y1: Y(v), y2: Y(v) }), svg("text", { x: E - 8, y: Y(v) + 4, "text-anchor": "end" }, num(v)));
    for (const v of mx) g.append(svg("text", { x: X(v), y: A - B + 18, "text-anchor": "middle" }, num(v)));
    g.append(svg("text", { class: "eixo", x: (E + L - D) / 2, y: A - 6, "text-anchor": "middle" }, d.x), svg("text", { class: "eixo", x: 0, y: 12 }, d.y));
    if (d.diagonal) g.append(svg("line", { class: "referencia", x1: X(x0), y1: Y(y0), x2: X(x1), y2: Y(y1) }), svg("text", { x: X(x0 + (x1 - x0) * 0.72) + 10, y: Y(y0 + (y1 - y0) * 0.72) + 26 }, "igual ao medido"));
    const mira = svg("line", { class: "mira", y1: C, y2: A - B, visibility: "hidden" }), alvos = svg("g");
    g.append(mira);
    series.forEach((s, i) => {
      const cor = `var(--s${i + 1})`; let c = "", pena = false;
      if (!d.pontos) { s.xs.forEach((x, k) => { const y = s.ys[k]; if (!Number.isFinite(y)) { pena = false; return; } c += `${pena ? "L" : "M"}${X(x).toFixed(1)} ${Y(y).toFixed(1)}`; pena = true; }); g.append(svg("path", { class: "serie", d: c, style: `stroke:${cor}` })); }
      if (d.pontos || s.xs.length <= 24) s.xs.forEach((x, k) => Number.isFinite(s.ys[k]) && g.append(svg("circle", { class: "marca", cx: X(x), cy: Y(s.ys[k]), r: 4.5, style: `fill:${cor}` })));
    });
    g.append(alvos);
    const xs = [...new Set(tudo.map((p) => p[0]))].sort((a, b) => a - b);
    let onde = -1;
    const mostrar = (px, py) => {
      const linhas = []; let titulo, cx;
      alvos.replaceChildren();
      if (d.pontos) { // o ponto mais perto
        let m = null; series.forEach((s, i) => s.xs.forEach((x, k) => { const r = Math.hypot(X(x) - px, Y(s.ys[k]) - py); if (!m || r < m.r) m = { r, i, k, s }; }));
        titulo = m.s.notas?.[m.k] ?? m.s.nome; cx = X(m.s.xs[m.k]);
        linhas.push([m.i, num(m.s.ys[m.k]), d.y], [m.i, num(m.s.xs[m.k]), d.x]);
        alvos.append(svg("circle", { class: "marca", cx, cy: Y(m.s.ys[m.k]), r: 7, style: `fill:var(--s${m.i + 1})` }));
      } else {
        onde = xs.reduce((a, x, i) => (Math.abs(X(x) - px) < Math.abs(X(xs[a]) - px) ? i : a), 0);
        const x = xs[onde]; cx = X(x); titulo = `${d.x}: ${num(x)}`;
        series.forEach((s, i) => { let k = 0; for (let q = 1; q < s.xs.length; q++) if (Math.abs(s.xs[q] - x) < Math.abs(s.xs[k] - x)) k = q; if (!Number.isFinite(s.ys[k])) return; linhas.push([i, num(s.ys[k]), s.nome]); alvos.append(svg("circle", { class: "marca", cx: X(s.xs[k]), cy: Y(s.ys[k]), r: 4.5, style: `fill:var(--s${i + 1})` })); });
        mira.setAttribute("x1", cx); mira.setAttribute("x2", cx); mira.setAttribute("visibility", "visible");
      }
      dica.replaceChildren(el("span", {}, titulo), ...linhas.map(([i, v, n]) => el("div", {}, el("i", { class: "linha", style: `--c:var(--s${i + 1})` }), el("b", {}, v), " ", n)));
      dica.hidden = false; const w = dica.offsetWidth; dica.style.left = `${cx + 14 + w > L ? Math.max(0, cx - w - 14) : cx + 14}px`;
    };
    const esconder = () => { dica.hidden = true; alvos.replaceChildren(); mira.setAttribute("visibility", "hidden"); };
    g.addEventListener("pointermove", (e) => { const r = g.getBoundingClientRect(); mostrar(((e.clientX - r.left) * L) / r.width, ((e.clientY - r.top) * A) / r.height); });
    g.addEventListener("pointerleave", esconder); g.addEventListener("blur", esconder);
    let qual = -1;
    g.addEventListener("keydown", (e) => { const s = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (!s) return; e.preventDefault(); if (d.pontos) { qual = (qual + s + tudo.length) % tudo.length; mostrar(X(tudo[qual][0]), Y(tudo[qual][1])); } else mostrar(X(xs[Math.max(0, Math.min(xs.length - 1, onde + s))]), 0); });
    caixa.replaceChildren(g, dica);
  }
  let largura = 0;
  new ResizeObserver(() => { if (!caixa.hidden && caixa.clientWidth !== largura) { largura = caixa.clientWidth; desenhar(); } }).observe(caixa);
  return raiz;
}
