// O que todas as páginas usam: menu, parecer do utilizador, peças de HTML e gráficos simples.
import { criarVida } from "./motor/vida/index.js";

export const PAGINAS = [
  { id: "mundo", titulo: "Mundo", ver: "O relevo tem vales, rios e lagos credíveis? As rochas, o solo e os biomas fazem sentido no mapa?", texto: "Um mundo nasce de rochas em camadas, levanta-se e é gasto pelos rios. Escolhe o clima e o mapa a ver, e clica no chão." },
  { id: "plantas", titulo: "Plantas", ver: "As árvores crescem e ramificam como as reais? Os tamanhos estão certos ao lado de uma pessoa?", texto: "As 12 espécies de árvores, em cinco idades, com tronco e ramos calculados pela regra de Da Vinci. Podes andar entre elas." },
  { id: "habitat", titulo: "Animais vivos", ver: "Os animais comem, bebem, dormem, fogem e caçam de forma credível? Clica num para ver porque o faz.", texto: "Anda a pé num habitat. Os animais veem-te e fogem. Há oito climas e um vale com mana e criaturas fantásticas." },
  { id: "tempo", titulo: "Anos", ver: "As populações sobem e descem sem explodir? Quem desaparece, desaparece por uma razão que se percebe?", texto: "Um ecossistema inteiro durante décadas: quem nasce, quem morre e de quê, e quem come quem." },
  { id: "passada", titulo: "Como andam", ver: "A troca de passo, trote e galope parece natural em cada tamanho?", texto: "Animais de tamanhos diferentes à mesma velocidade, lado a lado. O rato galopa quando o elefante ainda anda a passo." },
  { id: "bichos", titulo: "Bichos", ver: "As fichas estão certas? A explicação científica das criaturas fantásticas convence-te?", texto: "As 70 fichas: 43 espécies reais e 27 fantásticas, com a ciência, o que é inventado e os estudos publicados." },
  { id: "leis", titulo: "Leis", ver: "Os resultados batem certo com o que conheces? As fontes chegam?", texto: "58 leis para experimentar com números teus e 9 modelos de populações, incluindo zombies e vampiros." },
];
export const aqui = location.pathname.split("/").pop().replace(".html", "") || "index";

/** el("div.classe", { onclick, title }, filhos...) */
export function el(nome, props = {}, ...filhos) {
  const [marca, ...classes] = nome.split("."), e = document.createElement(marca);
  if (classes.length) e.className = classes.join(" ");
  for (const [k, v] of Object.entries(props)) k in e ? (e[k] = v) : e.setAttribute(k, v);
  e.append(...filhos.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
  return e;
}
/** Troca o que está dentro de um elemento. */
export function por(e, ...filhos) { e.replaceChildren(...filhos.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false)); }
const nav = el("nav.barra", {}, [{ id: "index", titulo: "Início" }, ...PAGINAS].map((p) => el("a", { href: p.id + ".html", ...(p.id === aqui ? { "aria-current": "page" } : {}) }, p.titulo)));
document.body.prepend(nav);

export const vida = await criarVida();

export const nf = (v, casas) => typeof v !== "number" ? String(v) : !Number.isFinite(v) ? "sem limite" : v.toLocaleString("pt-PT", { maximumFractionDigits: casas ?? (Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 1 ? 1 : 3) });
export const ler = (k, p) => new URLSearchParams(location.search).get(k) ?? p;

export function campo(texto, controlo) { return el("label.campo", {}, texto, controlo); }
export function escolha(opcoes, valor, ao) {
  const s = el("select", { onchange: () => ao?.(s.value) }, opcoes.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return el("option", { value: v }, t); }));
  s.value = valor;
  return s;
}
export function medida(nome, v, max = 1) { return el("div.medida", {}, nome, el("i", {}, el("b", { style: `width:${Math.max(0, Math.min(100, (v / max) * 100))}%` })), nf(v, 2)); }

/** «Está bom / Não está bom» e uma nota. Fica guardado neste aparelho; o Início junta tudo num texto para copiar. */
export function parecer(id = aqui) {
  const chave = "vida-parecer-" + id, p = lerParecer(id);
  const nota = el("textarea", { rows: 2, placeholder: "O que está mal ou falta?", value: p.nota ?? "", oninput: () => guardar({ nota: nota.value }) });
  const bom = el("button", { onclick: () => guardar({ v: "bom" }) }, "Está bom"), mau = el("button", { onclick: () => guardar({ v: "mau" }) }, "Não está bom");
  function guardar(m) { Object.assign(p, m); try { localStorage.setItem(chave, JSON.stringify(p)); } catch {} pintar(); }
  function pintar() { bom.setAttribute("aria-pressed", p.v === "bom"); mau.setAttribute("aria-pressed", p.v === "mau"); }
  pintar();
  return el("div.veredicto", {}, el("b", {}, "O que tens de julgar"), el("p.pequeno", {}, PAGINAS.find((x) => x.id === id).ver), el("div.fila", {}, bom, mau), el("label.campo", {}, "Nota", nota));
}
export function lerParecer(id) { try { return JSON.parse(localStorage.getItem("vida-parecer-" + id)) ?? {}; } catch { return {}; } }

// ---------- gráfico de linhas (uma a três séries, um só eixo) ----------
const SVG = "http://www.w3.org/2000/svg", CORES = ["var(--um)", "var(--dois)", "var(--tres)"];
const s = (nome, a, ...f) => { const e = document.createElementNS(SVG, nome); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); e.append(...f); return e; };
/** linhas: [[x, y1, y2...], ...]; nomes: nome de cada y. */
export function grafico({ titulo, nota, linhas, nomes, x: nomeX, y: nomeY = "", largura = 340, altura = 170 }) {
  const E = 44, D = 10, T = 8, B = 30, series = nomes.length;
  const xs = linhas.map((l) => l[0]), ys = linhas.flatMap((l) => l.slice(1)).filter(Number.isFinite);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), max = Math.max(...ys, 0), min = Math.min(0, ...ys);
  const passo = (() => { const b = (max - min || 1) / 3, p = 10 ** Math.floor(Math.log10(b)), k = b / p; return (k < 1.5 ? 1 : k < 3.5 ? 2 : k < 7.5 ? 5 : 10) * p; })();
  const topo = Math.max(min + passo, Math.ceil(max / passo) * passo);
  const px = (v) => E + ((v - x0) / (x1 - x0 || 1)) * (largura - E - D), py = (v) => altura - B - ((v - min) / (topo - min)) * (altura - T - B);
  const g = s("svg", { viewBox: `0 0 ${largura} ${altura}`, role: "img", "aria-label": titulo });
  for (let v = Math.ceil(min / passo) * passo; v <= topo + passo / 1e3; v += passo) g.append(s("line", { x1: E, x2: largura - D, y1: py(v), y2: py(v), stroke: "#2f322f" }), s("text", { x: E - 6, y: py(v) + 4, "text-anchor": "end" }, curto(v)));
  g.append(s("text", { x: E, y: altura - 14, "text-anchor": "start" }, curto(x0)), s("text", { x: largura - D, y: altura - 14, "text-anchor": "end" }, curto(x1)), s("text", { x: (E + largura - D) / 2, y: altura - 3, "text-anchor": "middle" }, nomeX));
  for (let k = 0; k < series; k++) g.append(s("path", { d: linhas.map((l, i) => `${i ? "L" : "M"}${px(l[0]).toFixed(1)} ${py(l[k + 1]).toFixed(1)}`).join(""), fill: "none", stroke: CORES[k], "stroke-width": 2, "stroke-linejoin": "round" }));
  const cursor = s("line", { y1: T, y2: altura - B, stroke: "#6d716c", visibility: "hidden" }); g.append(cursor);
  const dica = el("div.dica"), ultimo = () => { dica.textContent = series === 1 ? nf(linhas.at(-1)[1]) + (nomeY ? " " + nomeY : "") : ""; };
  g.addEventListener("pointermove", (e) => {
    const r = g.getBoundingClientRect(), v = x0 + (((e.clientX - r.left) / r.width) * largura - E) / (largura - E - D) * (x1 - x0);
    let m = linhas[0]; for (const l of linhas) if (Math.abs(l[0] - v) < Math.abs(m[0] - v)) m = l;
    cursor.setAttribute("x1", px(m[0])); cursor.setAttribute("x2", px(m[0])); cursor.setAttribute("visibility", "visible");
    dica.textContent = `${nf(m[0])}: ` + nomes.map((n, k) => (series > 1 ? n + " " : "") + nf(m[k + 1])).join(" · ");
  });
  g.addEventListener("pointerleave", () => { cursor.setAttribute("visibility", "hidden"); ultimo(); });
  ultimo();
  return el("div.grafico", {}, el("h3", {}, titulo), nota && el("div.pequeno.fraco", {}, nota), dica, g, series > 1 && el("div.legenda", {}, nomes.map((n, k) => el("span", {}, el("i", { style: "background:" + CORES[k] }), n))));
}
const curto = (v) => Math.abs(v) >= 1e6 ? nf(v / 1e6, 1) + " M" : Math.abs(v) >= 1e4 ? nf(v / 1e3, 0) + " mil" : nf(+v.toPrecision(3), 3);
