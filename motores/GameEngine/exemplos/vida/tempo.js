// Página «Anos»: um ecossistema inteiro, dia a dia, durante anos. Um gráfico por espécie, as causas de morte e quem come quem.
import { vida, el, por, campo, escolha, grafico, parecer, nf, ler } from "./comum.js";

const climas = vida.climas(), MANA = ["slime", "unicornio", "veado", "corco", "goblin", "wargo", "golem", "dragao", "salamandraFogo", "fogoFatuo"];
const op = { clima: ler("clima", "temperadoOceanico"), semente: ler("semente", "serra"), anos: +ler("anos", 20), quem: ler("quem", "auto") };
const cPred = campo("Quem vive aqui", escolha([["auto", "Tudo o que é próprio do clima"], ["sem", "O mesmo, sem predadores"], ["mana", "Com mana e criaturas fantásticas"]], op.quem, (v) => { op.quem = v; }));
const correr = el("button.forte", { onclick: () => comecar() }, "Correr"), estado = el("p", { "aria-live": "polite" }), graficos = el("div.graficos"), causas = el("div"), teia = el("div"), sentenca = el("div"), semente = el("input", { type: "text", value: op.semente });
document.body.append(el("main", {}, el("h1", {}, "Ecossistema ao longo dos anos"), el("p.fraco", {}, "18 por 18 km de terreno. Cada dia: o tempo faz crescer as plantas, os animais comem, bebem, andam, caçam, têm crias e morrem. Nada obriga as populações a ficarem estáveis."),
  el("div.fila", { style: "align-items:end" }, el("div", { style: "width:210px" }, campo("Clima", escolha(Object.entries(climas).map(([k, v]) => [k, v.nome ?? k]), op.clima, (v) => { op.clima = v; }))), el("div", { style: "width:270px" }, cPred), el("div", { style: "width:110px" }, campo("Anos", escolha(["5", "10", "20", "40"], String(op.anos), (v) => { op.anos = +v; }))), el("div", { style: "width:130px" }, campo("Semente", semente)), el("div", { style: "margin-bottom:8px" }, correr)),
  estado, sentenca, graficos, causas, teia, parecer()));

let vez = 0;
async function comecar() {
  const eu = ++vez; op.semente = semente.value || "serra"; por(sentenca); por(causas); por(teia); por(graficos);
  estado.textContent = "A criar o mundo..."; await new Promise((r) => setTimeout(r, 30));
  let especies = "auto"; if (op.quem === "mana") especies = MANA;
  const base = { semente: op.semente, clima: op.clima, geologia: { casas: 36, celula: 500, tipo: "continente", relevo: 500 } };
  let m = vida.mundo({ ...base, especies });
  if (op.quem === "sem") { const ids = m.estado().especies.map((e) => e.id).filter((i) => vida.especie(i).nivelTrofico !== "carnívoro"); m.libertar(); m = vida.mundo({ ...base, especies: ids }); }
  const dias = op.anos * 365, ids = m.estado().especies.map((e) => e.id); let ultimo = 0;
  while (m.passo(30) < dias) {
    if (eu !== vez) return m.libertar();
    const d = m.estado().dia; estado.textContent = `Ano ${Math.floor(d / 365) + 1} de ${op.anos}...`;
    if (performance.now() - ultimo > 700) { desenhar(m, ids); ultimo = performance.now(); }
    await new Promise((r) => setTimeout(r, 0));
  }
  desenhar(m, ids); fim(m, ids); window.__vida.pronto = true; m.libertar();
}
function desenhar(m, ids) {
  const h = m.historico().linhas, salto = Math.max(1, Math.floor(h.length / 240)), st = m.estado();
  por(graficos, ids.map((id, i) => { const e = vida.especie(id), s = st.especies[i]; return grafico({ titulo: e.nome, nota: `${e.nivelTrofico}${e.fantastico ? ", fantástico" : ""} · ${s.extinta === null ? nf(s.densidade, 2) + " por km²" : "desapareceu no ano " + Math.ceil(s.extinta / 365)}`, linhas: h.filter((_, k) => k % salto === 0 || k === h.length - 1).map((l) => [l[0] / 365, l[i + 1]]), nomes: ["animais"], x: "anos" }); }));
}
const CAUSAS = ["fome", "sede", "predacao", "doenca", "velhice", "juvenil", "acidente"], NOMES = { fome: "Fome", sede: "Sede", predacao: "Comidos", doenca: "Doença", velhice: "Velhice", juvenil: "Em crias", acidente: "Acidente" };
function fim(m, ids) {
  const a = m.avaliar(), st = m.estado(), nome = (i) => vida.especie(i).nome;
  estado.textContent = `Passaram ${op.anos} anos. ${a.persistem} de ${a.total} espécies continuam cá.`;
  por(sentenca, a.avisos.map((t) => el("p.aviso", {}, typeof t === "string" ? t : t.texto ?? JSON.stringify(t))));
  por(causas, el("h2", {}, "De que morreram"), el("div", { style: "overflow:auto" }, el("table", {}, el("tr", {}, ["Espécie", "Animais", "Biomassa", ...CAUSAS.map((c) => NOMES[c])].map((t) => el("th", {}, t))), st.especies.map((e) => { const t = CAUSAS.reduce((s, c) => s + (e.mortos[c] ?? 0), 0) || 1; return el("tr", {}, el("td", {}, e.nome), el("td", {}, nf(e.animais, 0)), el("td", {}, nf(e.biomassaKg, 0) + " kg"), CAUSAS.map((c) => el("td", {}, nf(((e.mortos[c] ?? 0) / t) * 100, 0) + " %"))); }))));
  const q = vida.teia(ids); por(teia, el("h2", {}, "Quem come quem"), el("table", {}, ids.map((i) => el("tr", {}, el("th", {}, nome(i)), el("td", {}, [...q[i].plantas, ...q[i].come.map(nome)].join(", ") || "nada daqui")))));
}
window.__vida = { pronto: false };
comecar();
