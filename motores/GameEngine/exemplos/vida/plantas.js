// Página «Plantas»: um parque com as 12 árvores em cinco idades. Anda-se entre elas; a figura ao lado tem 1,75 m.
import { vida, el, campo, escolha, parecer, nf, ler } from "./comum.js";
import { criarCena, malhaChao, malhaArvore, criarBichos, criarCaminhante, corLinear } from "./cena.js";

const cena = await criarCena({ nevoa: [150, 600] }), { render, jogo } = cena, arvores = vida.arvores(), ids = Object.keys(arvores);
render.sol.area = 110;
const PASSO = 30, COL = [0.06, 0.18, 0.4, 0.7, 1], LADO = ids.length * PASSO + 40, chao = (x, z) => Math.sin(x * 0.03) * 0.6 + Math.cos(z * 0.04) * 0.5, verde = corLinear("#6d8747");
render.criar(malhaChao({ tamanho: LADO, divisoes: 60, altura: chao, corDe: () => verde }), cena.mate);
const etiquetas = [], bichos = criarBichos(cena), pessoa = { ...vida.especie("vampiro"), id: "pessoa" }; let modo = ler("ver", "folhas"), feitas = [];
function plantar() {
  for (const o of feitas) { o.remover(); render.libertarMalha(o.g); } feitas = []; etiquetas.splice(0).forEach((e) => e.e.remove());
  ids.forEach((id, i) => COL.forEach((q, k) => {
    const a = arvores[id], d = Math.max(4, a.diametro * q), x = 30 + i * PASSO, z = 34 + [0, 9, 24, 50, 84][k], { geo, altura } = malhaArvore(vida, id, { diametro: d, semente: "p" + k, niveis: k > 1 ? 5 : 4, folhas: modo === "folhas" });
    const o = render.criar(geo, cena.mate, { pos: [x, chao(x, z), z] }); o.g = geo; feitas.push(o);
    const e = el("div.etiqueta", {}, el("b", {}, a.nome), el("br"), `${nf(altura, 0)} m · tronco ${nf(d, 0)} cm · ${nf(vida.lei("alturaArvore", { D: d, Hmax: a.altura }).valor === undefined ? 0 : pesoDe(a, d, altura), 0)} kg`);
    document.body.append(e); etiquetas.push({ e, p: [x, chao(x, z) + 2.6, z] });
  }));
}
function pesoDe(a, D, H) { return vida.lei("biomassaArvore", { densidade: a.densidade, D, H }).valor; }
plantar();
ids.forEach((_, i) => { const x = 30 + i * PASSO + 4, z = 60, b = bichos.criar(pessoa); b.por({ x, y: chao(x, z), z, rumo: -Math.PI / 2, massa: 70, velocidade: 0, fase: 0, patas: [[0, 0], [0, 0], [0, 0], [0, 0]] }); });
const eu = criarCaminhante(cena, { altura: chao, x: 24, z: 22, limite: LADO, olhar: 0.9 });
const tabela = el("table", {}, el("tr", {}, ["Árvore", "Altura", "Tronco", "Madeira"].map((t) => el("th", {}, t))), ids.map((id, i) => el("tr", {}, el("td", {}, el("button", { style: "padding:1px 8px;font-size:13px", onclick: () => { eu.x = 24 + i * PASSO; eu.z = 40; eu.y = chao(eu.x, eu.z) + 1.65; eu.olhar = 1.2; eu.inclinar = 0.12; } }, arvores[id].nome)), el("td", {}, nf(arvores[id].altura, 0) + " m"), el("td", {}, nf(arvores[id].diametro, 0) + " cm"), el("td", {}, nf(arvores[id].densidade, 2)))));
document.body.append(el("aside.painel", {}, el("h1", {}, "Plantas"), el("p.pequeno", {}, "Cada fila é uma espécie, da mais nova à adulta. A secção dos ramos soma a do tronco (Da Vinci) e o peso vem da fórmula de Chave (2014). A figura tem 1,75 m."),
  campo("Ver", escolha([["folhas", "Com folhas"], ["madeira", "Só tronco e ramos"]], modo, (v) => { modo = v; plantar(); })), el("h3", {}, "Ir a uma árvore"), tabela, el("p.pequeno.fraco", {}, "Altura e tronco máximos. Madeira em g/cm³."), parecer()),
  el("div.pe", {}, "WASD anda · Shift corre · arrasta para olhar · F voa"));
const no = {};
jogo.atualizar = (dt) => eu.atualizar(dt);
jogo.desenhar = () => { eu.camara(); const r = jogo.canvas.getBoundingClientRect(); for (const { e, p } of etiquetas) { const d = Math.hypot(p[0] - eu.x, p[2] - eu.z); if (d > 30) { e.hidden = true; continue; } render.projetar(p, no); e.hidden = !no.visivel; e.style.left = r.left + no.x + "px"; e.style.top = r.top + no.y + "px"; e.style.opacity = Math.min(1, (30 - d) / 8); } };
jogo.iniciar();
window.__vida = { eu };
