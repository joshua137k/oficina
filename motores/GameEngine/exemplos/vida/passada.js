// Página «Como andam»: animais de vários tamanhos lado a lado, à mesma velocidade. O chão corre por baixo deles.
import { vida, el, por, campo, escolha, parecer, nf } from "./comum.js";
import { criarCena, criarBichos, criarCaminhante, Geo, corLinear } from "./cena.js";

const cena = await criarCena({ nevoa: [40, 160] }), { render, jogo } = cena, bichos = criarBichos(cena), todos = vida.especies().filter((e) => vida.especie(e.id).pernas > 0);
const GRUPOS = { tamanhos: ["ratoCampo", "coelho", "raposa", "lobo", "zebra", "girafa", "elefante"], cacadores: ["raposa", "linceIberico", "chita", "lobo", "leao", "urso"], presas: ["lebre", "corco", "gazela", "gnu", "zebra", "alce"], fantasia: ["goblin", "zombie", "minotauro", "unicornio", "centauro", "dragao", "gigante"] };
const faixa = new Geo(), clara = corLinear("#7c8a5a"), escura = corLinear("#6b7950"); for (let k = -40; k < 40; k++) faixa.triangulo([k, 0, -60], [k + 1, 0, 60], [k + 1, 0, -60], k & 1 ? clara : escura), faixa.triangulo([k, 0, -60], [k, 0, 60], [k + 1, 0, 60], k & 1 ? clara : escura);
const chao = render.criar(faixa.fim(), cena.mate);
let velocidade = 1.5, modo = "igual", lista = [], tempo = 0, anda = 0;
const tabela = el("div"), etiquetas = el("div"), eu = criarCaminhante(cena, { altura: () => 0, x: 0, z: 0, limite: 1e9 });
function montar(ids) {
  for (const a of lista) a.corpo.remover(); etiquetas.replaceChildren();
  let z = 0; lista = ids.map((id) => { const e = vida.especie(id), corpo = bichos.criar(e), larg = Math.max(0.5, Math.cbrt(e.massa / 1000) * 1.6); z += larg; const a = { e, corpo, z, fase: 0, et: el("div.etiqueta", {}, e.nome) }; z += larg; etiquetas.append(a.et); return a; });
  const meio = z / 2; for (const a of lista) a.z -= meio;
  Object.assign(eu, { x: Math.max(6, z * 0.75), z: -Math.max(4, z * 0.62), y: Math.max(1.8, z * 0.22) }); eu.olhar = Math.atan2(-eu.z, -eu.x + 1); eu.inclinar = -0.14; mudar();
}
function mudar() {
  for (const a of lista) { a.v = modo === "igual" ? Math.min(velocidade, a.e.vmax / 3.6) : Math.sqrt(velocidade * 9.81 * a.e.anca) > a.e.vmax / 3.6 ? a.e.vmax / 3.6 : Math.sqrt(velocidade * 9.81 * a.e.anca); a.p = vida.passada({ especie: a.e.id, velocidade: a.v }); }
  leitura.textContent = modo === "igual" ? `${nf(velocidade, 2)} m/s, ou ${nf(velocidade * 3.6)} km/h` : `Froude ${nf(velocidade, 2)}`;
  por(tabela, el("table", {}, el("tr", {}, ["Animal", "Anda a", "Passada", "Por segundo"].map((t) => el("th", {}, t))), lista.map((a) => el("tr", {}, el("td", {}, a.e.nome), el("td", {}, a.p.andamento, a.v < velocidade && modo === "igual" ? " (no máximo)" : ""), el("td", {}, nf(a.p.comprimento, 2) + " m"), el("td", {}, nf(a.p.porSegundo))))));
}
const leitura = el("b"), regua = el("input", { type: "range", min: 0, max: 14, step: 0.05, value: velocidade, "aria-label": "Velocidade", oninput: () => { velocidade = +regua.value; mudar(); } });
document.body.append(el("aside.painel", {}, el("h1", {}, "Como andam"), el("p.pequeno", {}, "O número de Froude (velocidade² a dividir por gravidade e altura da anca) diz quando se muda de passo para trote (0,5) e de trote para galope (2,5). As patas pousam sem escorregar."),
  campo("Quem", escolha([["tamanhos", "Do rato ao elefante"], ["cacadores", "Caçadores"], ["presas", "Presas"], ["fantasia", "Fantásticos"], ...todos.map((e) => [e.id, "Só " + e.nome])], "tamanhos", (v) => montar(GRUPOS[v] ?? [v]))),
  campo("Comparar", escolha([["igual", "Todos à mesma velocidade"], ["froude", "Todos com o mesmo Froude"]], modo, (v) => { modo = v; regua.max = v === "igual" ? 14 : 5; velocidade = Math.min(velocidade, +regua.max); regua.value = velocidade; mudar(); })), campo("Velocidade", regua), leitura, tabela, parecer()), etiquetas,
  el("div.pe", {}, "WASD anda · arrasta para olhar · F voa · muda a velocidade no painel"));
montar(GRUPOS.tamanhos);
const no = {}, patas = [0, 1, 2, 3].map(() => [0, 0]);
jogo.atualizar = (dt) => { const v = eu.x; eu.x += 1e6; eu.z += 1e6; eu.atualizar(dt); eu.x -= 1e6; eu.z -= 1e6; void v; };
jogo.desenhar = (dt) => {
  tempo += dt; eu.camara(); const v0 = lista[0] && modo === "igual" ? velocidade : 0; anda = (anda + v0 * dt) % 2; chao.pos(-anda, 0, 0);
  const r = jogo.canvas.getBoundingClientRect();
  for (const a of lista) {
    a.fase = (a.fase + a.p.porSegundo * dt) % 1; const f = a.fase * 24, i = Math.floor(f), k = f - i, c = a.p.ciclo, p = c[i % 24], q = c[(i + 1) % 24];
    for (let n = 0; n < 4; n++) for (let j = 0; j < 2; j++) patas[n][j] = p[n][j] + (q[n][j] - p[n][j]) * k;
    a.corpo.por({ x: 0, y: 0, z: a.z, rumo: 0, massa: a.e.massa, velocidade: a.v, fase: a.fase, patas, tempo, macho: true, acao: "vaguear" });
    render.projetar([0, a.corpo.tam * 1.12 + 0.1, a.z], no); a.et.hidden = !no.visivel; a.et.style.left = r.left + no.x + "px"; a.et.style.top = r.top + no.y + "px";
  }
};
jogo.iniciar();
window.__vida = { eu, montar, por: (v) => { velocidade = v; regua.value = v; mudar(); } };
