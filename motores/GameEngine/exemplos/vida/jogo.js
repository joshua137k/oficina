// Vida: páginas para ver e julgar cada parte da biblioteca motor/vida (começa em index.html).
// Este ficheiro é a página «Animais vivos» (habitat.html): anda-se a pé num habitat em tempo real, os animais comem, bebem,
// dormem, caçam e fogem de quem anda, e um clique mostra porque cada um faz o que faz. As outras páginas: mundo, plantas, tempo, passada, bichos, leis.
import { vida, el, por, campo, escolha, medida, parecer, ler, nf } from "./comum.js";
import { criarCena, malhaChao, malhaAgua, plantar, criarErva, criarBichos, criarCaminhante, aoClicar, corLinear, mistura } from "./cena.js";

const LUGARES = {
  savana: { nome: "Savana", clima: "savana", chao: "#a39a55", erva: "#b3a75a" }, floresta: { nome: "Floresta temperada", clima: "temperadoOceanico", chao: "#5f7a3c", erva: "#7d9a4c" }, mediterranico: { nome: "Mato mediterrânico", clima: "mediterranico", chao: "#93894f", erva: "#a3a05c" },
  boreal: { nome: "Floresta boreal", clima: "boreal", chao: "#5d6b45", erva: "#75864e" }, tundra: { nome: "Tundra", clima: "tundra", chao: "#85835f", erva: "#969a68" }, estepe: { nome: "Estepe", clima: "estepe", chao: "#a99c5e", erva: "#b9ac66" },
  deserto: { nome: "Deserto", clima: "deserto", chao: "#d2b67c", erva: "#b5a468" }, selva: { nome: "Floresta tropical", clima: "tropicalHumido", chao: "#4c6535", erva: "#5f8a3f" },
  fantasia: { nome: "Vale com mana (fantasia)", clima: "temperadoOceanico", chao: "#5a7a4a", erva: "#7fa85a", mana: 1, especies: [{ id: "slime", quantos: 14 }, { id: "unicornio", quantos: 5 }, { id: "veado", quantos: 10 }, { id: "corco", quantos: 8 }, { id: "goblin", quantos: 6 }, { id: "dragao", quantos: 1 }, { id: "grifo", quantos: 2 }, { id: "golem", quantos: 2 }, { id: "troll", quantos: 1 }, { id: "fogoFatuo", quantos: 8 }, { id: "zombie", quantos: 3 }, { id: "ent", quantos: 1 }] },
};
const qual = LUGARES[ler("lugar")] ? ler("lugar") : "savana", L = LUGARES[qual], semente = ler("semente", "vale");
const cena = await criarCena({ nevoa: [90, 420] }), { jogo, render } = cena;
const h = vida.habitat({ semente, clima: L.clima, mana: L.mana, especies: L.especies ?? "auto", hora: +ler("hora", 9), dia: +ler("dia", 170), limite: 250, geologia: { relevo: 34 } });

// ---------- o sítio ----------
{
  const erva = h.camada("erva").valores, folhas = h.camada("folhas").valores, agua = h.camada("agua").valores, neve = h.camada("neve").valores, base = corLinear(L.chao), terra = corLinear("#8f7a58"), sombra = corLinear("#5b5236"), branco = corLinear("#eef2f6"), areia = corLinear("#a8966a");
  const casa = (x, z) => Math.min(h.casas - 1, Math.floor(z / h.celula)) * h.casas + Math.min(h.casas - 1, Math.floor(x / h.celula));
  render.criar(malhaChao({ tamanho: h.tamanho, divisoes: 120, altura: (x, z) => h.altura(x, z), corDe: (x, z) => {
    const c = casa(x, z); let cor = mistura(terra, base, Math.min(1, erva[c] / 130)); cor = mistura(cor, sombra, Math.min(0.45, folhas[c] / 900));
    if (neve[c] > 5) cor = mistura(cor, branco, Math.min(0.9, neve[c] / 40));
    return agua[c] ? areia : cor;
  } }), cena.mate);
  const m = malhaAgua(h); if (m) render.criar(m, render.material({ brilho: 0.8, transparente: true, superficie: "void superficie(inout Superficie s){ s.alfa = 0.8; }" }), { sombra: false });
}
const { total: arvores, sitios } = plantar(cena, vida, h, { porCasa: 5, minimo: 1.5 });
const erva = criarErva(cena, h, L.erva);

// ---------- quem lá vive ----------
const fabrica = criarBichos(cena), corpos = new Map(), carcacas = new Map(), dados = new Map();
let tempo = 0, velocidade = 1, escolhido = null, assusta = true, segue = false;
const meio = h.animais()[0], eu = criarCaminhante(cena, { altura: (x, z) => h.altura(x, z), x: (meio?.x ?? 288) + 25, z: meio?.z ?? 288, limite: h.tamanho, olhar: Math.PI });
function desenharBichos() {
  const v = h.vista(), l = h.largura, vivos = new Set();
  for (let i = 0; i < v.length; i += l) {
    const id = v[i], especie = h.especies[v[i + 1]]; vivos.add(id);
    let c = corpos.get(id); if (!c) { c = fabrica.criar(especie); corpos.set(id, c); dados.set(id, { patas: [[0, 0], [0, 0], [0, 0], [0, 0]] }); }
    const d = dados.get(id); d.especie = especie; d.x = v[i + 2]; d.y = v[i + 3]; d.z = v[i + 4]; d.rumo = v[i + 5]; d.velocidade = v[i + 6]; d.acao = h.acoes[v[i + 7]]; d.massa = v[i + 8]; d.macho = v[i + 16] > 0; d.fase = v[i + 17];
    d.voa = v[i + 18] === 4 && especie.classe !== "peixe"; d.tempo = tempo + id; for (let k = 0; k < 4; k++) { d.patas[k][0] = v[i + 20 + k * 2]; d.patas[k][1] = v[i + 21 + k * 2]; }
    // longe de mais para se ver: não vale a pena mexer
    const longe = Math.hypot(d.x - eu.x, d.z - eu.z), some = longe > 60 + c.tam * 220;
    if (some) { if (!d.some) c.visivel(false); } else c.por(d);
    d.some = some; d.tam = c.tam * Math.cbrt(d.massa / especie.massa);
  }
  for (const [id, c] of corpos) if (!vivos.has(id)) { c.remover(); corpos.delete(id); dados.delete(id); if (escolhido === id) escolhido = null; }
}
const osso = render.malha.esfera(0.5, 7);

// ---------- painéis ----------
const ACOES = { parado: "parado", vaguear: "a passear", pastar: "a comer plantas", beber: "a beber", dormir: "a dormir", fugir: "a fugir", espreitar: "a aproximar-se da presa", perseguir: "a perseguir", comerCarne: "a comer carne", seguirGrupo: "a seguir o grupo", seguirMae: "a seguir a mãe", acasalar: "a acasalar", alerta: "atento", ameacar: "a avisar-te", atacar: "a atacar-te" };
const aviso = el("div.aviso", { hidden: true, role: "status" }), conta = el("div"), relogio = el("p.pequeno"), diario = el("div.pequeno.fraco"), ficha = el("aside.painel.dir", { hidden: true }), etiqueta = el("div.etiqueta");
const ir = (m) => { const p = new URLSearchParams({ lugar: qual, semente, dia: ler("dia", 170), ...m }); location.search = p; };
const bAssusta = el("button", { "aria-pressed": "true", onclick: () => { assusta = !assusta; bAssusta.setAttribute("aria-pressed", assusta); } }, "Dão por mim");
document.body.append(el("aside.painel", {},
  el("h1", {}, L.nome), relogio,
  campo("Sítio", escolha(Object.entries(LUGARES).map(([k, v]) => [k, v.nome]), qual, (v) => ir({ lugar: v }))),
  campo("Altura do ano", escolha([["100", "Primavera"], ["170", "Verão"], ["280", "Outono"], ["15", "Inverno"]], ler("dia", "170"), (v) => ir({ dia: v }))),
  campo("Velocidade do tempo (a 1, um dia dura 6 minutos)", escolha([["0", "Parado"], ["1", "1 vez"], ["3", "3 vezes"], ["10", "10 vezes"]], "1", (v) => { velocidade = +v; })),
  el("div.fila", {}, bAssusta, el("button", { onclick: () => ir({ semente: Math.random().toString(36).slice(2, 7) }) }, "Outro mapa")),
  el("h3", {}, "Quem está aqui"), conta, el("h3", {}, "O que aconteceu"), diario, parecer()), ficha, etiqueta, aviso,
  el("div.pe", {}, "WASD anda · Shift corre · arrasta para olhar · F voa · clica num animal"));
const NOMES_EV = { nascimento: "nasceu", morte: "morreu", caca: "caçou", acasalamento: "acasalou", perseguicao: "perseguiu", cargaAviso: "carregou para te avisar", ataque: "apanhou-te" }, linhas = [];
function painel() {
  const a = h.ambiente(), hh = Math.floor(a.hora);
  relogio.textContent = `Dia ${a.dia + 1}, ${hh}:${String(Math.floor((a.hora - hh) * 60)).padStart(2, "0")} · ${nf(a.temperatura, 0)} °C · ${arvores.toLocaleString("pt-PT")} árvores`;
  por(conta, el("table", {}, a.especies.filter((e) => e.animais).map((e) => el("tr", {}, el("td", {}, el("button", { style: "padding:1px 8px;font-size:13px", onclick: () => visitar(e.id) }, "Ir ver")), el("td", {}, e.nome), el("td", {}, String(e.animais))))));
  for (const e of h.eventos(true)) {
    linhas.unshift(`${hh}h: ${descrever(e)}`);
    if (e.tipo === "cargaAviso") avisar(`${nomeDe(e.especie)}: carga de aviso. Recua devagar.`);
    if (e.tipo === "ataque") { avisar(`${nomeDe(e.especie)}: apanhou-te! Voltas a 80 m.`); const g = Math.atan2(h.tamanho / 2 - e.z, h.tamanho / 2 - e.x); eu.x = e.x + Math.cos(g) * 80; eu.z = e.z + Math.sin(g) * 80; eu.olhar = g + Math.PI; eu.y = h.altura(eu.x, eu.z) + 1.65; }
  }
  linhas.length = Math.min(linhas.length, 7); diario.replaceChildren(...linhas.map((l) => el("div", {}, l)));
  const novas = new Set();
  for (const c of a.carcacas) { const k = `${c.x.toFixed(1)},${c.z.toFixed(1)}`; novas.add(k); if (!carcacas.has(k)) carcacas.set(k, render.criar(osso, cena.mate, { cor: "#8a5a4a" })); const t = Math.cbrt((c.kg ?? c.carne ?? 10) / 1000) * 1.4; carcacas.get(k).pos(c.x, h.altura(c.x, c.z) + t * 0.15, c.z).escala(t * 1.4, t * 0.5, t); }
  for (const [k, o] of carcacas) if (!novas.has(k)) { o.remover(); carcacas.delete(k); }
  if (escolhido !== null) mostrar();
}
let some; function avisar(t) { aviso.textContent = t; aviso.hidden = false; clearTimeout(some); some = setTimeout(() => (aviso.hidden = true), 4000); }
const nomeDe = (id) => h.especies.find((e) => e.id === id)?.nome ?? id;
function descrever(e) { const n = nomeDe(e.especie); return e.tipo === "nascimento" ? `${n}: nasceram ${e.crias.length}` : e.tipo === "morte" ? `${n}: morreu (${e.causa ?? "?"})` : `${n}: ${NOMES_EV[e.tipo] ?? e.tipo}${e.especiePresa ? " " + nomeDe(e.especiePresa).toLowerCase() : ""}`; }
function visitar(id) { const l = [...dados].filter(([, d]) => d.especie.id === id); if (!l.length) return; const [k, d] = l[Math.floor(Math.random() * l.length)], q = d.especie.coragem >= 0.35 ? 12 + d.tam * 4 : 5 + d.tam * 3.5;
  // o lado com menos árvores entre nós e o animal
  let melhor = null; for (let i = 0; i < 12; i++) { const g = (i / 12) * Math.PI * 2, x = d.x + Math.cos(g) * q, z = d.z + Math.sin(g) * q; if (x < 2 || z < 2 || x > h.tamanho - 2 || z > h.tamanho - 2) continue; const n = sitios.filter((a) => { const t = Math.max(0, Math.min(1, ((a.x - d.x) * (x - d.x) + (a.z - d.z) * (z - d.z)) / (q * q))); return Math.hypot(a.x - d.x - (x - d.x) * t, a.z - d.z - (z - d.z) * t) < 1.2 + a.copa * 0.8; }).length; if (!melhor || n < melhor.n) melhor = { n, x, z }; }
  eu.x = melhor?.x ?? d.x; eu.z = melhor?.z ?? d.z; eu.olhar = Math.atan2(d.z - eu.z, d.x - eu.x); eu.y = h.altura(eu.x, eu.z) + 1.65; eu.inclinar = Math.atan2(d.y + d.tam * 0.5 - eu.y, q); escolhido = k; mostrar(); }
const fichas = {}, semSexo = (id) => (fichas[id] ??= vida.especie(id)).assexuada;
function mostrar() {
  const a = h.agente(escolhido); ficha.hidden = !a; if (!a) return;
  por(ficha, el("h1", {}, a.nome), el("p.pequeno.fraco", {}, `${semSexo(a.especie) ? "Sem sexo" : a.macho ? "Macho" : "Fêmea"}, ${nf(a.idadeAnos)} anos, ${nf(a.massa)} kg${a.prenhe ? (semSexo(a.especie) ? ", a preparar uma cópia" : ", prenhe") : ""}`), el("p", {}, el("b", {}, ACOES[a.acao] ?? a.acao), ` a ${nf(a.velocidade * 3.6, 0)} km/h`),
    el("h3", {}, "O que o faz decidir"), a.porque.length ? a.porque.slice(0, 6).map((p) => medida(ACOES[p.acao]?.replace(/^a /, "") ?? p.acao, p.vontade)) : el("p.pequeno.fraco", {}, "Ainda não decidiu."),
    el("h3", {}, "Como está"), medida("Barriga", a.barriga), medida("Sede", a.sede), medida("Sono", a.sono), medida("Medo", a.medo), medida("Fôlego", a.folego), medida("Gordura", a.reserva),
    el("h3", {}, "Genes (1 é a média)"), el("p.pequeno", {}, Object.entries(a.genes).map(([k, v]) => `${k} ${nf(v, 2)}`).join(" · ")),
    el("div.fila", {}, el("button", { "aria-pressed": String(segue), onclick: () => { segue = !segue; mostrar(); } }, "Seguir"), el("button", { onclick: () => { escolhido = null; segue = false; ficha.hidden = true; } }, "Fechar")));
}
const no = {};
aoClicar(jogo.canvas, (x, y) => {
  let m = null, md = 1e9;
  for (const [id, d] of dados) { if (d.some) continue; render.projetar([d.x, d.y + d.tam * 0.5, d.z], no); if (!no.visivel) continue; const p = Math.hypot(d.x - eu.x, d.z - eu.z), raio = 22 + (d.tam / p) * 500, q = Math.hypot(no.x - x, no.y - y); if (q < raio && q < md) { md = q; m = id; } }
  escolhido = m; if (m === null) { ficha.hidden = true; segue = false; } else mostrar();
});

// ---------- luz do dia ----------
const NOITE = corLinear("#0d1428"), DIA = corLinear("#a9c9e2"), OCASO = corLinear("#e59a6a"), hex = (c) => "#" + c.map((v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)).toString(16).padStart(2, "0")).join("");
let horaCeu = -1;
function ceu() {
  const a = h.ambiente(); if (Math.abs(a.hora - horaCeu) < 0.01) return; horaCeu = a.hora;
  const luz = a.luz, sol = ((a.hora - 12) / 12) * Math.PI, baixo = Math.max(0, 1 - Math.abs(luz - 0.4) / 0.4);
  render.fundo = hex(mistura(mistura(NOITE, DIA, luz), OCASO, baixo * 0.5));
  render.ambiente = { ceu: hex(mistura(corLinear("#33406b"), corLinear("#a9bfd6"), luz)), chao: hex(mistura(corLinear("#141522"), corLinear("#5d5745"), luz)) };
  Object.assign(render.sol, { direcao: [-Math.sin(sol) * 0.9 || 0.01, -Math.max(0.3, Math.cos(sol)), -0.35], intensidade: 0.12 + luz * 0.85, cor: hex(mistura(corLinear("#fff1d8"), OCASO, baixo * 0.7)) });
}

// ---------- ciclo ----------
let relogioPainel = 0;
jogo.atualizar = (dt) => {
  eu.atualizar(dt);
  const s = segue && dados.get(escolhido);
  if (s) { const q = 4 + s.tam * 3, dx = eu.x - s.x, dz = eu.z - s.z, d = Math.hypot(dx, dz) || 1; if (d > q) { eu.x = s.x + (dx / d) * (d + (q - d) * Math.min(1, dt * 3)); eu.z = s.z + (dz / d) * (d + (q - d) * Math.min(1, dt * 3)); eu.y = h.altura(eu.x, eu.z) + 1.65; } if (!cena.input.rato.premido) eu.olhar = Math.atan2(s.z - eu.z, s.x - eu.x); }
  tempo += dt;
};
jogo.desenhar = (dt) => {
  h.ameacas(assusta && !segue && !eu.voar ? [{ x: eu.x, z: eu.z, v: eu.v, raio: eu.v > 3 ? 45 : 22, massa: 70 }] : []);
  for (let k = 0; k < velocidade; k++) h.passo(Math.min(dt, 0.05));
  eu.camara(); ceu(); desenharBichos(); erva.atualizar(eu.x, eu.z);
  const d = dados.get(escolhido);
  if (d && !d.some) { render.projetar([d.x, d.y + d.tam * 1.15, d.z], no); etiqueta.hidden = !no.visivel; const r = jogo.canvas.getBoundingClientRect(); etiqueta.style.left = r.left + no.x + "px"; etiqueta.style.top = r.top + no.y + "px"; etiqueta.textContent = `${d.especie.nome}: ${ACOES[d.acao] ?? d.acao}`; } else etiqueta.hidden = true;
  if ((relogioPainel -= dt) < 0) { relogioPainel = 0.5; painel(); }
};
jogo.iniciar();
window.__vida = { h, eu, dados, visitar, escolhido: () => escolhido }; // para os testes automáticos
