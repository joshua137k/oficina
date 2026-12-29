// Página «Mundo»: relevo em 3D pintado com o mapa que se escolher. Um clique no chão mostra tudo sobre esse sítio.
import { vida, el, por, campo, escolha, parecer, ler, nf } from "./comum.js";
import { criarCena, malhaChao, malhaAgua, criarCaminhante, aoClicar, chaoEm, corLinear, mistura } from "./cena.js";

const biomas = vida.biomas(), rochas = vida.rochas();
const escala = (de, ate, unidade, o = {}) => ({ de: corLinear(de), ate: corLinear(ate), unidade, ...o });
const MAPAS = {
  natural: ["Como se veria", null], altura: ["Altura", escala("#2b4a35", "#f1efe6", "m")], rocha: ["Rocha à superfície", "nomes"], bioma: ["Biomas", "nomes"], temperatura: ["Temperatura média", escala("#2b5fa8", "#e8b04a", "°C")], chuva: ["Chuva por ano", escala("#d9c58c", "#1757ac", "mm")],
  caudal: ["Rios (caudal)", escala("#3a3d38", "#6aabf1", "m³/s", { log: true })], solo: ["Fundura do solo", escala("#a8a49a", "#5c3b22", "m")], ph: ["Acidez do solo", escala("#c86a4a", "#4a7ec8", "pH")], areia: ["Areia no solo", escala("#4a3b30", "#ead9a0", "fração")], aguaSolo: ["Água no solo", escala("#c9b483", "#1f5f8a", "fração")], erva: ["Erva", escala("#8f7a58", "#7fae3c", "g/m²")], lenho: ["Madeira viva", escala("#b7b08a", "#1f4a2a", "g/m²")], distAgua: ["Distância à água", escala("#4a9cc7", "#b08a58", "km")],
};
const op = { semente: ler("semente", "atlas"), clima: ler("clima", "temperadoOceanico"), tipo: ler("tipo", "ilha"), historia: ler("historia", "sedimentar"), relevo: +ler("relevo", 900) };
const cena = await criarCena({ ceu: "#a9c9e2", nevoa: null }), { render, jogo } = cena;
const m = vida.mundo({ semente: op.semente, clima: op.clima, geologia: { casas: 96, celula: 250, tipo: op.tipo, historia: op.historia, relevo: op.relevo }, amadurecer: 40 });
render.camara.longe = 90; render.camara.perto = 0.02; render.sol.area = 30;
const T = m.tamanho, E = 24 / T, Z = E * 2.5; // o mapa mede 24 unidades; a altura leva 2,5 vezes mais para se ver
const altura = (x, z) => m.altura(x / E, z / E) * Z, camadas = {}, camada = (n) => (camadas[n] ??= m.camada(n));
const casa = (x, z) => Math.min(95, Math.floor(z / m.celula)) * 96 + Math.min(95, Math.floor(x / m.celula)), agua = camada("agua").valores;

let chao = null, mapa = ler("mapa", "natural");
const legenda = el("div.pequeno"), fundo = corLinear("#3d5866"), rio = corLinear("#4a9cc7");
function pintar() {
  let corDe; legenda.replaceChildren();
  const [, tipo] = MAPAS[mapa];
  if (!tipo) {
    const r = camada("rocha"), e = camada("erva").valores, l = camada("lenho").valores, n = camada("neve").valores, q = camada("caudal").valores, d = camada("declive").valores, solo = camada("solo").valores;
    const cr = r.nomes.map((x) => corLinear(rochas[x].cor)), verde = corLinear("#8c9f52"), mata = corLinear("#3c6238"), terra = corLinear("#9a8462"), neve = corLinear("#f2f5f7");
    corDe = (c) => { if (agua[c]) return fundo; let k = mistura(cr[r.valores[c]], terra, Math.min(1, solo[c])); k = mistura(k, verde, Math.min(1, e[c] / 160)); k = mistura(k, mata, Math.min(1, l[c] / 7000)); k = mistura(k, cr[r.valores[c]], Math.min(1, Math.max(0, (d[c] - 0.5) * 2))); if (n[c] > 10) k = mistura(k, neve, Math.min(0.9, n[c] / 60)); return q[c] > 0.15 ? mistura(k, rio, Math.min(1, 0.4 + Math.log10(q[c] / 0.15) * 0.5)) : k; };
    legenda.textContent = "Rocha, solo, erva, árvores, neve e rios juntos.";
  } else if (tipo === "nomes") {
    const c0 = camada(mapa), fichas = mapa === "rocha" ? rochas : biomas, cores = c0.nomes.map((n) => corLinear(fichas[n]?.cor ?? "#888888")); corDe = (c) => agua[c] ? fundo : cores[c0.valores[c]];
    const vistos = new Set(c0.valores.filter((_, c) => !agua[c]));
    legenda.append(el("div.legenda", {}, [...vistos].map((i) => el("span", {}, el("i", { style: "background:" + (fichas[c0.nomes[i]]?.cor ?? "#888") }), fichas[c0.nomes[i]]?.nome ?? c0.nomes[i]))));
  } else {
    const v = camada(mapa).valores, f = tipo.log ? (x) => Math.log10(Math.max(1e-3, x)) : (x) => x, terra = [...v].filter((x, c) => agua[c] !== 2 && Number.isFinite(x)).sort((a, b) => a - b), a = terra[Math.floor(terra.length * 0.01)], b = terra[Math.floor(terra.length * 0.995)];
    corDe = (c) => agua[c] === 2 ? fundo : mistura(tipo.de, tipo.ate, Math.max(0, Math.min(1, (f(v[c]) - f(a)) / (f(b) - f(a) || 1))));
    const h = (c) => `rgb(${c.map((x) => Math.round(255 * (1.055 * x ** (1 / 2.4) - 0.055))).join(",")})`;
    legenda.append(el("div", { style: `height:10px;border-radius:3px;background:linear-gradient(90deg,${h(tipo.de)},${h(tipo.ate)})` }), el("div", { style: "display:flex;justify-content:space-between" }, el("span", {}, nf(a)), el("span", {}, `${nf(b)} ${tipo.unidade}`)));
  }
  chao?.remover();
  if (chao) render.libertarMalha(chao.malha3d);
  const g = malhaChao({ tamanho: 24, divisoes: 192, altura, corDe: (x, z) => corDe(casa(x / E, z / E)) });
  chao = render.criar(g, cena.mate); chao.malha3d = g;
}
pintar();
const ga = malhaAgua({ casas: m.casas, celula: m.celula * E, camada }, Z);
if (ga) render.criar(ga, render.material({ brilho: 0.7, transparente: true, superficie: "void superficie(inout Superficie s){ s.alfa = 0.72; }" }), { sombra: false });
const marca = render.criar(render.malha.cilindro(0.02, 1.2, 6), cena.mate, { cor: "#d9e26b", emissivo: 0.8, sombra: false }); marca.visivel = false;

const eu = criarCaminhante(cena, { altura, x: 12, z: 23.5, y: 9, limite: 24, olhar: -Math.PI / 2, voar: true, cima: 0.12, correr: 6 }); eu.inclinar = -0.62; eu.rapidez = 1.6;
render.camara.fov = 50;

const ficha = el("aside.painel.dir", { hidden: true }), ir = (x) => { location.search = new URLSearchParams({ ...op, mapa, ...x }); }, climas = vida.climas(), r = m.resumo;
document.body.append(el("aside.painel", {},
  el("h1", {}, "Mundo"), el("p.pequeno.fraco", {}, `${nf(T / 1000, 0)} por ${nf(T / 1000, 0)} km. A altura está aumentada 2,5 vezes.`),
  campo("Mapa a ver", escolha(Object.entries(MAPAS).map(([k, v]) => [k, v[0]]), mapa, (v) => { mapa = v; pintar(); })), legenda,
  campo("Clima", escolha(Object.entries(climas).map(([k, v]) => [k, v.nome ?? k]), op.clima, (v) => ir({ clima: v }))),
  campo("Terra", escolha([["ilha", "Ilha"], ["costa", "Costa"], ["continente", "Continente"]], op.tipo, (v) => ir({ tipo: v }))),
  campo("História das rochas", escolha([["sedimentar", "Sedimentar"], ["antiga", "Antiga (granito e xisto)"], ["vulcanica", "Vulcânica"]], op.historia, (v) => ir({ historia: v }))),
  campo("Força das montanhas", escolha([["300", "Baixas"], ["900", "Médias"], ["2200", "Altas"]], String(op.relevo), (v) => ir({ relevo: v }))),
  el("div.fila", {}, el("button.forte", { onclick: () => ir({ semente: Math.random().toString(36).slice(2, 7) }) }, "Outro mundo")),
  el("table", {}, [["Terra", nf(r.terraKm2, 0) + " km²"], ["Ponto mais alto", nf(r.altura.max, 0) + " m"], ["Maior rio", nf(r.maiorCaudal) + " m³/s"], ["Lagos", nf(r.aguaDoceKm2) + " km²"]].map(([a, b]) => el("tr", {}, el("th", {}, a), el("td", {}, b)))), parecer()), ficha,
  el("div.pe", {}, "WASD voa · Q e E descem e sobem · arrasta para olhar · F pousa · clica no chão"));

function mostrar(x, z) {
  const c = m.casa(x, z), arv = c.arvore && vida.arvores()[c.arvore];
  ficha.hidden = false;
  por(ficha, el("h1", {}, biomas[c.bioma]?.nome ?? c.bioma), el("table", {}, [["Altura", nf(c.altura, 0) + " m"], ["Rocha", rochas[c.rocha].nome], ["Solo", `${nf(c.solo)} m, pH ${nf(c.ph)}`], ["Textura", `${nf(c.areia * 100, 0)} % areia, ${nf(c.argila * 100, 0)} % argila`], ["Clima", `${c.koppen}, ${nf(c.temperatura)} °C, ${nf(c.chuva, 0)} mm`], ["Rio", nf(c.caudal) + " m³/s"], ["Água mais perto", c.distAguaKm === null ? "não há" : nf(c.distAguaKm) + " km"], ["Árvore", arv ? arv.nome : "nenhuma"], ["Madeira", nf(c.lenho) + " g/m²"], ["Erva", nf(c.erva) + " g/m²"], ["Azoto no solo", nf(c.azotoOrganico + c.azotoMineral) + " g/m²"]].map(([a, b]) => el("tr", {}, el("th", {}, a), el("td", {}, b)))), el("div.fila", {}, el("button", { onclick: () => { ficha.hidden = true; marca.visivel = false; } }, "Fechar")));
  marca.visivel = true; marca.pos(x * E, altura(x * E, z * E) + 0.6, z * E);
}
aoClicar(jogo.canvas, (x, y) => { const p = chaoEm(render, x, y, altura, (a, b) => a > 0 && b > 0 && a < 24 && b < 24, 0.004); if (p) mostrar(p[0] / E, p[2] / E); });
jogo.atualizar = (dt) => eu.atualizar(dt);
jogo.desenhar = () => eu.camara();
jogo.iniciar();
window.__vida = { m, eu, mostrar, mudar: (n) => { mapa = n; pintar(); } };
