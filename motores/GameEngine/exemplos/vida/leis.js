// Página «Leis»: experimentar cada lei com números próprios, ver a curva e a fonte; e os modelos clássicos de populações.
import { vida, el, por, campo, escolha, grafico, parecer, nf, ler } from "./comum.js";

// valor inicial e limites da curva de cada argumento
const V = { K: [2e-6, 0, 1e-5], area: [1e6, 0, 1e7], declive: [0.1, 0, 1], D: [40, 1, 150], laplaciano: [-0.01, -0.05, 0.05], h: [0.5, 0, 3], Q: [10, 0, 500], areia: [0.4, 0, 0.8], argila: [0.2, 0, 0.6], T0: [15, -10, 30], z: [1000, 0, 4000], latitude: [40, -80, 80], dia: [172, 1, 365], Ra: [35, 0, 42], amplitude: [10, 0, 20], T: [15, -20, 35], pet: [900, 0, 2500], chuva: [700, 0, 3000], P: [800, 0, 4000], lai: [3, 0, 8], eps: [1.8, 0, 4], fpar: [0.8, 0, 1], par: [8, 0, 15], densidade: [0.6, 0.2, 1], H: [22, 1, 60], Hmax: [35, 5, 70], k15: [0.02, 0, 0.1], M: [50, 0.05, 3000], t: [200, 0, 2000], m0: [2, 0.1, 10], a: [0.3, 0.05, 1], v: [8, 0, 25], anca: [0.9, 0.05, 2.5], vc: [6, 0, 15], presasKg: [5000, 0, 50000], d: [0.1, 0, 1], N: [20, 0, 200], vPredador: [15, 1, 30], vPresa: [12, 1, 30], A: [100, 1, 10000], energia: [10000, 0, 50000], combustivel: [5, 0, 50], fator: [2, 1, 10], tecido: [5, 0, 30] };
const POR = { folego: { D: [200, 10, 600], v: [14, 8, 30], vc: [7, 1, 12] }, crescimento: { M: [50, 1, 500], a: [0.05, 0.01, 0.3] }, difusaoEncosta: { D: [0.005, 0.001, 0.01] }, encontros: { v: [15, 0, 60], D: [2, 0, 30] }, holling2: { a: [0.5, 0.05, 2], h: [0.1, 0, 1] }, holling3: { a: [0.02, 0.001, 0.2], h: [0.1, 0, 1] }, tamanhoSlime: { D: [2e-9, 1e-10, 1e-8] }, soproFogo: { M: [900, 50, 5000] }, vooGigante: { M: [250, 1, 1000] }, budyko: { chuva: [700, 100, 3000] } };
const LISTAS = { koppen: { T: [11, 12, 14, 15, 18, 21, 23, 23, 22, 19, 15, 12], P: [100, 85, 53, 68, 54, 16, 4, 6, 33, 101, 128, 127] }, ramosDaVinci: { filhos: [3, 4] } };
const AREA = { geologia: "Geologia", clima: "Clima", plantas: "Plantas", fisiologia: "Corpo", locomocao: "Movimento", ecologia: "Ecologia", ficcao: "Magia explicada (ficção)" };
const CONF = { confirmado: "Confirmado na fonte", secundario: "Lido em fonte secundária", literatura: "Da literatura, sem confirmar o texto original", heuristica: "Regra prática", ficcao: "Ficção com física real" };
const leis = vida.leis(), palco = el("div"), botoes = {};
const argsDe = (id) => leis[id].argumentos.filter((t) => !t.startsWith("e os")).map((t) => { const [, n, , p] = t.match(/^(\S+)( \((.*)\))?/); return { n, padrao: p, opcional: !!p }; });
function abrir(id) {
  const f = leis[id], args = {}, saida = el("div"), curva = el("div"); history.replaceState(null, "", "?lei=" + id);
  for (const [k, b] of Object.entries(botoes)) b.setAttribute("aria-pressed", k === id);
  const lista = argsDe(id); if (id === "feitico") lista.push({ n: "M" }, { n: "altura" }), Object.assign(args, { tipo: "levitar", M: 70, altura: 2 });
  let eixo = null;
  const campos = lista.map(({ n, padrao }) => {
    if (LISTAS[id]?.[n]) { args[n] = LISTAS[id][n]; return campo(n, el("input", { type: "text", value: args[n].join(", "), oninput: (e) => { args[n] = e.target.value.split(/[,;]\s*/).map(Number); calcular(); } })); }
    const v = args[n] ?? POR[id]?.[n]?.[0] ?? (padrao !== undefined ? (padrao === "false" ? false : Number.isFinite(+padrao) ? +padrao : /^[a-z]+$/i.test(padrao) ? padrao : undefined) : V[n]?.[0]);
    if (v !== undefined) args[n] = v;
    if (typeof v === "boolean") return campo(n, escolha([["false", "não"], ["true", "sim"]], String(v), (x) => { args[n] = x === "true"; calcular(); }));
    if (n === "tipo" || n === "classe" || n === "modo" || n === "rocha") { const o = { tipo: ["levitar"], classe: ["mamifero", "ave", "reptil", "peixe"], modo: ["corre", "voa", "nada"], rocha: ["granito", "basalto", "quartzito", "xisto", "aluviao", "calcario"] }[n]; return campo(n, escolha(o, v, (x) => { args[n] = x; calcular(); })); }
    eixo ??= n;
    return campo(n + (padrao !== undefined ? ` (habitual: ${padrao})` : ""), el("input", { type: "number", step: "any", value: v ?? "", oninput: (e) => { if (e.target.value === "") delete args[n]; else args[n] = +e.target.value; calcular(); } }));
  });
  function calcular() {
    try {
      const v = vida.lei(id, args).valor;
      por(saida, typeof v === "object" ? el("table", {}, Object.entries(v).map(([k, x]) => el("tr", {}, el("th", {}, k), el("td", {}, typeof x === "boolean" ? (x ? "sim" : "não") : typeof x === "object" ? JSON.stringify(x) : nf(x))))) : el("p", { style: "font-size:30px;margin:0" }, typeof v === "number" && v !== 0 && Math.abs(v) < 0.001 ? v.toExponential(2) : nf(v)));
      por(curva); const lim = eixo && (POR[id]?.[eixo] ?? V[eixo]);
      if (lim) {
        const pontos = []; let chave = null;
        for (let i = 0; i <= 80; i++) { const x = lim[1] + ((lim[2] - lim[1]) * i) / 80; try { let y = vida.lei(id, { ...args, [eixo]: x }).valor; if (y && typeof y === "object" && !Array.isArray(y)) { chave ??= Object.keys(y).find((k) => typeof y[k] === "number"); y = y[chave]; } if (typeof y === "number" && Number.isFinite(y)) pontos.push([x, y]); } catch {} }
        if (pontos.length > 5) curva.append(grafico({ titulo: `${chave ?? f.nome} conforme ${eixo}`, linhas: pontos, nomes: [chave ?? "valor"], x: eixo, largura: 560, altura: 230 }));
      }
    } catch (e) { por(saida, el("p.aviso", {}, e.message)); por(curva); }
  }
  por(palco, el("h1", {}, f.nome), el(f.confianca === "ficcao" ? "span.ficcao" : "span.real", {}, CONF[f.confianca] ?? f.confianca), el("p", { style: "margin-top:10px;font-family:Cambria Math,serif;font-size:18px" }, f.formula), el("div.duas", {}, el("div", {}, campos), el("div", {}, el("h3", {}, "Resultado"), saida, curva)), el("table", { style: "margin-top:14px" }, [["Unidades", f.unidades], ["Vale para", f.valido], ["Fonte", f.fonte]].map(([a, b]) => el("tr", {}, el("th", {}, a), el("td", {}, b)))));
  calcular();
}
const MODELOS = {
  zombies: ["Zombies (Alemi, 2015)", { S: 1000, Z: 1, b: 1.25, k: 1, tempo: 60 }, ["Humanos", "Zombies", "Destruídos"], "b = mordidas, k = zombies destruídos. Com k/b abaixo de 1 os zombies ganham sempre. O valor ajustado aos filmes é 0,8."],
  vampiros: ["Vampiros e caçadores", { H: 1000, V: 2, r: 0.05, K: 1200, a: 0.002, c: 0.2, m: 0.25, tempo: 300 }, ["Humanos", "Vampiros"], "c = parte das mordidas que cria um vampiro, m = força dos caçadores. Com c = 1 e m = 0 a humanidade acaba (Efthimiou, 2006)."],
  lotkaVolterra: ["Predador e presa (Lotka-Volterra)", { N: 40, P: 9, r: 0.6, a: 0.05, e: 0.2, m: 0.3, tempo: 80 }, ["Presas", "Predadores"], "O modelo mais simples: sobe e desce para sempre."],
  rosenzweigMacArthur: ["Predador que se farta", { N: 40, P: 9, r: 0.6, K: 120, a: 0.05, h: 0.4, e: 0.25, m: 0.25, tempo: 150 }, ["Presas", "Predadores"], "Mais comida para as presas pode desequilibrar tudo: experimenta K = 60 e K = 300."],
  competicao: ["Duas espécies, a mesma comida", { N: 10, P: 10, r1: 0.5, r2: 0.4, K1: 100, K2: 90, a12: 0.7, a21: 0.8, tempo: 80 }, ["Espécie 1", "Espécie 2"], "Com a12 e a21 abaixo de 1 convivem; acima, uma expulsa a outra."],
  sir: ["Doença que passa", { S: 999, I: 1, R: 0, b: 0.5, g: 0.15, tempo: 80 }, ["Saudáveis", "Doentes", "Imunes"], "b/g diz quantos cada doente contagia no início."],
  logistico: ["Crescer até ao limite", { N: 10, r: 0.4, K: 500, tempo: 40 }, ["Animais"], "K é o que o sítio aguenta."], allee: ["Poucos de mais para recuperar", { N: 45, r: 0.3, K: 500, A: 50, tempo: 60 }, ["Animais"], "Abaixo de A a população morre. Põe N = 55."], ilhas: ["Populações em ilhas", { p: 0.1, c: 0.4, e: 0.15, tempo: 60 }, ["Ilhas ocupadas"], "c = colonizar, e = desaparecer."],
};
function modelo(id) {
  const [nome, inicio, nomes, nota] = MODELOS[id], p = { ...inicio }, g = el("div"), eq = el("p", { style: "font-family:Cambria Math,serif" }); history.replaceState(null, "", "?modelo=" + id);
  for (const [k, b] of Object.entries(botoes)) b.setAttribute("aria-pressed", k === "m:" + id);
  const correr = () => { try { const r = vida.modelo(id, p); eq.textContent = r.equacao; por(g, grafico({ titulo: nome, linhas: r.serie, nomes, x: "tempo", largura: 560, altura: 260 }), el("p.pequeno", {}, "No fim: " + nomes.map((n, i) => `${n.toLowerCase()} ${nf(r.fim[i])}`).join(", "))); } catch (e) { por(g, el("p.aviso", {}, e.message)); } };
  por(palco, el("h1", {}, nome), el("p", {}, nota), eq, el("div.duas", {}, el("div", {}, Object.keys(p).map((k) => campo(k, el("input", { type: "number", step: "any", value: p[k], oninput: (e) => { p[k] = +e.target.value; correr(); } })))), g)); correr();
}
const procura = el("input", { type: "text", placeholder: "calor, árvore, voar..." , oninput: () => { const q = procura.value.trim(), certo = q ? vida.leis(q) : leis; for (const k of Object.keys(leis)) botoes[k].parentElement.hidden = !(k in certo); } });
const item = (k, t, ao) => el("li", {}, (botoes[k] = el("button", { onclick: ao }, t)));
document.body.append(el("main", {}, el("div.duas", {}, el("div", {}, campo("Procurar uma lei", procura), el("ul", {}, el("li", {}, el("h3", {}, "Modelos de populações")), Object.entries(MODELOS).map(([k, m]) => item("m:" + k, m[0], () => modelo(k))), Object.entries(AREA).flatMap(([a, t]) => [el("li", {}, el("h3", {}, t)), ...Object.entries(leis).filter(([, f]) => f.area === a).map(([k, f]) => item(k, f.nome, () => abrir(k)))])), parecer()), palco)));
const m = ler("modelo"); if (m in MODELOS) modelo(m); else abrir(ler("lei") in leis ? ler("lei") : "velocidadeMaxima");
window.__vida = { abrir, modelo, leis: Object.keys(leis), modelos: Object.keys(MODELOS), aviso: () => palco.querySelector(".aviso")?.textContent ?? null, temGrafico: () => !!palco.querySelector("svg") };
