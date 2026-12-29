// Página «Bichos»: a ficha de cada espécie ao lado do corpo em tamanho real. Nas fantásticas: a ciência, o inventado e os estudos.
import { vida, el, por, campo, parecer, ler, nf } from "./comum.js";
import { criarCena, criarBichos } from "./cena.js";

const cena = await criarCena({ nevoa: [60, 200] }), { render, jogo } = cena, fab = criarBichos(cena), pessoa = { ...vida.especie("vampiro"), id: "pessoa" };
render.criar(render.malha.cilindro(60, 0.2, 48), cena.mate, { pos: [0, -0.1, 0], cor: "#75855a" });
const alvo = fab.criar(pessoa), lista = vida.especies(), ficha = el("aside.painel.dir"); let bicho, e, volta = 0.7, dist = 5, tempo = 0, anda = true, p, fase = 0, inclina = 0.22, antes = null, zoom = 1;
const nomes = Object.fromEntries(lista.map((x) => [x.id, x.nome])), NC = { confirmado: "confirmado", secundario: "de fonte secundária", literatura: "da literatura", heuristica: "estimado", ficcao: "ficção" };
const REINOS = { paleartico: "Europa e norte da Ásia", neartico: "América do Norte", neotropical: "América do Sul", afrotropical: "África", saaroArabico: "Sara e Arábia" };
const lig = (ids) => ids.length ? ids.flatMap((i, k) => [k ? ", " : "", el("a", { href: "#", onclick: (ev) => { ev.preventDefault(); abrir(i); } }, nomes[i])]) : ["ninguém"];
function abrir(id) {
  bicho?.remover(); e = vida.especie(id); bicho = fab.criar(e); dist = Math.max(0.35, Math.max(bicho.tam, Math.cbrt(e.massa / 1000) * 2.3) * 2.6); zoom = 1;
  p = e.pernas ? vida.passada({ especie: id, velocidade: Math.sqrt(0.25 * 9.81 * e.anca) }) : null; history.replaceState(null, "", "?id=" + id);
  const linhas = [["Peso", nf(e.massa) + " kg"], ["Velocidade máxima", nf(e.vmax, 0) + " km/h"], ["Vida", nf(e.longevidade, 0) + " anos"], ["Gestação", nf(e.gestacao, 0) + " dias"], ["Crias", nf(e.ninhada)], ["Gasta por dia", nf(e.gastoKJdia / 1000) + " MJ"], ["Bebe por dia", nf(e.aguaLitrosDia) + " L"], ["Grupo", `${e.social}, ${nf(e.grupo, 0)}`], ["Ativo", e.atividade], ["Vive em", e.reinos.length ? e.reinos.map((r) => REINOS[r]).join(", ") : "imaginação"], ["Biomas", e.biomas.map((b) => vida.biomas()[b]?.nome ?? b).join(", ")]];
  por(ficha, el("h1", {}, e.nome), el("p.pequeno.fraco", {}, el("i", {}, e.cientifico), " · ", e.nivelTrofico), el(e.fantastico ? "span.ficcao" : "span.real", {}, e.fantastico ? "Ficção explicada com ciência" : "Espécie real"),
    e.fantastico && [el("h3", {}, "O que a ciência diz"), el("p.pequeno", {}, e.explicacao), el("h3", {}, "O que é inventado"), el("p.pequeno", {}, e.inventado), !!e.poderes.length && el("p.pequeno.fraco", {}, "Poderes: " + e.poderes.join(", "))],
    !!e.estudos.length && [el("h3", {}, "Estudos publicados"), e.estudos.map((s) => el("p.pequeno", {}, el("a", { href: s.url, target: "_blank", rel: "noopener" }, s.titulo), ` ${s.autores}${s.ano ? ", " + s.ano : ""}. ${s.diz} `, el("span.fraco", {}, `(li: ${s.lido})`)))],
    el("table", { style: "margin-top:10px" }, linhas.map(([a, b]) => el("tr", {}, el("th", {}, a), el("td", {}, b)))), el("p.pequeno", { style: "margin-top:8px" }, "Come: ", ...lig(e.come), ". É comido por: ", ...lig(e.comidaPor), "."),
    el("p.pequeno.fraco", {}, `Dados: ${NC[e.confianca] ?? "da literatura"}. Calculado pela massa: ${e.derivados.join(", ") || "nada"}.`));
  for (const b of botoes) b.setAttribute("aria-pressed", b.dataset.id === id);
}
const botoes = lista.map((x) => { const b = el("button", { onclick: () => abrir(x.id) }, x.nome); b.dataset.id = x.id; return b; });
const procura = el("input", { type: "text", placeholder: "lobo, dragão...", oninput: () => { const q = procura.value.toLowerCase(); botoes.forEach((b) => { b.hidden = !b.textContent.toLowerCase().includes(q); }); } });
const grupo = (t, f) => [el("h3", {}, t), el("div.fila", {}, botoes.filter((_, i) => f(lista[i])))];
document.body.append(el("aside.painel", {}, el("h1", {}, "Bichos"), campo("Procurar", procura), el("div.fila", {}, el("button", { onclick: (ev) => { anda = !anda; ev.target.textContent = anda ? "Parar" : "Pôr a andar"; } }, "Parar")), grupo("Reais", (x) => !x.fantastico), grupo("Fantásticas", (x) => x.fantastico), parecer()), ficha, el("div.pe", {}, "Arrasta para rodar · roda do rato aproxima · a figura tem 1,75 m"));
abrir(ler("id", "dragao"));
jogo.canvas.addEventListener("wheel", (ev) => { zoom = Math.max(0.3, Math.min(4, zoom * (1 + Math.sign(ev.deltaY) * 0.1))); }, { passive: true });
jogo.atualizar = () => { const r = cena.input.rato; if (r.premido) { if (antes) { volta -= (r.x - antes[0]) * 0.008; inclina = Math.max(0.02, Math.min(1.4, inclina + (r.y - antes[1]) * 0.005)); } antes = [r.x, r.y]; } else antes = null; };
jogo.desenhar = (dt) => {
  tempo += dt; const v = anda && p ? Math.sqrt(0.25 * 9.81 * e.anca) : 0; if (p) fase = (fase + (v ? p.porSegundo : 0) * dt) % 1;
  const voa = e.voa && anda, nada = e.classe === "peixe", alto = voa ? bicho.tam * 0.7 : nada ? Math.cbrt(e.massa / 1000) * 1.2 : 0;
  bicho.por({ x: 0, y: alto, z: 0, rumo: 0, massa: e.massa, velocidade: v, fase, patas: v ? p.ciclo[Math.floor(fase * 24) % 24] : [[0, 0], [0, 0], [0, 0], [0, 0]], voa, tempo, macho: true, acao: "vaguear" });
  const lado = Math.max(0.6, Math.cbrt(e.massa / 1000) * 1.4 + 0.5 + (voa ? e.anca * 2 : 0)); alvo.por({ x: -0.3, y: 0, z: -lado, rumo: 0.6, massa: 70, velocidade: 0, fase: 0, patas: [[0, 0], [0, 0], [0, 0], [0, 0]], tempo });
  const d = dist * zoom, h = alto + bicho.tam * 0.45; render.camara.fov = 40; render.camara.perto = 0.02; render.sol.area = Math.max(4, d * 2.5); render.sol.centro = [0, 0, 0];
  render.camara.pos = [Math.cos(volta) * Math.cos(inclina) * d, h + Math.sin(inclina) * d, Math.sin(volta) * Math.cos(inclina) * d]; render.camara.alvo = [0, h, 0];
};
jogo.iniciar();
window.__vida = { abrir };
