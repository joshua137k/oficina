import { PAGINAS, el, lerParecer, vida } from "./comum.js";
const estado = { bom: "Disseste: está bom", mau: "Disseste: não está bom" };
const juntar = () => PAGINAS.map((p) => { const q = lerParecer(p.id); return `${p.titulo}: ${q.v ? (q.v === "bom" ? "está bom" : "não está bom") : "por ver"}${q.nota ? ". " + q.nota : ""}`; }).join("\n");
const saida = el("textarea", { rows: 8, readOnly: true, value: juntar() });
const copiar = el("button.forte", { onclick: async () => { try { await navigator.clipboard.writeText(saida.value); } catch { saida.select(); document.execCommand("copy"); } copiar.textContent = "Copiado"; } }, "Copiar o meu parecer");
document.body.append(el("main", {},
  el("h1", {}, "Vida: ver os testes"),
  el("p.fraco", {}, "Uma página para cada parte da biblioteca. Anda por elas, mexe nos números e diz se está bom. As formas são só um exemplo simples: o que interessa julgar é o comportamento e os números."),
  el("ul.lista", {}, PAGINAS.map((p) => { const q = lerParecer(p.id); return el("li", {}, el("h2", {}, el("a", { href: p.id + ".html" }, p.titulo)), el("p", {}, p.texto), el("div.pequeno.fraco", {}, estado[q.v] ?? "Ainda não deste a tua opinião")); })),
  el("h2", {}, "O meu parecer"), el("p.fraco", {}, "Em cada página podes marcar se está bom e escrever uma nota. Aqui fica tudo junto, para me enviares."), saida, el("div.fila", {}, copiar),
  el("p.pequeno.fraco", {}, `Biblioteca VIDA ${vida.ajuda().versao}, cálculo em Rust. Os testes automáticos correm com «node ferramentas/testar-vida.mjs».`)));
