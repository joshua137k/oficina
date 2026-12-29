// Caverna Sonora: exemplo do áudio 3D com acústica de sala (motor/audio3d).
// Põe auscultadores. Aqui há três coisas para ouvir:
//   1. A CAVERNA: bate palmas (F) na caverna e no campo. Na caverna há eco e uma reverberação longa.
//   2. A PAREDE: no campo, um orbe sonoro passa para lá de um muro. Atrás dele o som fica abafado.
//   3. O ORBE EM MOVIMENTO: o som anda à tua volta e muda de lado nos auscultadores.
import { criarJogo, criarInterface } from "./motor/index.js";
import { criarAcustica } from "./motor/audio3d/index.js";

const jogo = await criarJogo({ modo: "3d", fisica: false });
const { render, input, som } = jogo;
const ui = await criarInterface({ jogo, nome: "caverna-sonora", destaque: "#7fd6ff", tinta: "#04202e", estilo: "limpo" });

// ---------- o mundo: uma lista de blocos que serve para DESENHAR e para o SOM ----------
// c = centro, t = tamanho (largura, altura, profundidade), mat = material acústico, vis = aspeto,
// solido = o jogador não atravessa.
const blocos = [];
const bloco = (c, t, mat, vis, solido = true) => blocos.push({ c, t, mat, vis, solido });

// caverna: sala de 24 x 8 x 28 m com a entrada virada para +Z (campo), z de -34 a -6
bloco([0, 4, -34.5], [26, 8, 1], "caverna", "rocha");          // fundo
bloco([-12.5, 4, -20], [1, 8, 28], "caverna", "rocha");        // esquerda
bloco([12.5, 4, -20], [1, 8, 28], "caverna", "rocha");         // direita
bloco([0, 8.5, -20], [26, 1, 28], "caverna", "rocha");         // teto
bloco([-7.75, 4, -5.5], [10.5, 8, 1], "caverna", "rocha");     // frente, à esquerda da entrada
bloco([7.75, 4, -5.5], [10.5, 8, 1], "caverna", "rocha");      // frente, à direita
bloco([0, 6.75, -5.5], [5, 2.5, 1], "caverna", "rocha");       // por cima da entrada (5 m de largura, 5,5 m de altura livre)
bloco([0, 0.02, -20], [24, 0.04, 28], "caverna", "chaoGruta", false); // chão da gruta
for (const [x, z] of [[-6, -14], [6, -14], [-6, -26], [6, -26]]) bloco([x, 4, z], [1.6, 8, 1.6], "caverna", "coluna"); // colunas
// campo
bloco([0, -0.5, 0], [300, 1, 300], "terra", "relva", false);   // chão exterior
bloco([0, 1.75, 5], [10, 3.5, 0.5], "betao", "betao");         // o muro (entre ti e a linha por onde o orbe passa)

// ---------- materiais e malhas (uma vez, reutilizados) ----------
const rocha = `
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float ruido(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
void superficie(inout Superficie s){
  vec3 p = vMundo;
  float n = ruido(p.xy * 1.3 + p.z) * 0.5 + ruido(p.zy * 2.7 + p.x) * 0.3 + ruido(p.xz * 5.1) * 0.2;
  s.cor *= 0.55 + 0.7 * n;
}`;
const mat = {
  rocha: render.material({ cor: "#6b5f55", brilho: 0, superficie: rocha }),
  coluna: render.material({ cor: "#7a6d62", brilho: 0, superficie: rocha }),
  chaoGruta: render.material({ cor: "#4a423b", brilho: 0, superficie: rocha }),
  betao: render.material({ cor: "#9aa0a8", brilho: 0.05 }),
  relva: render.material({
    cor: "#5f8f4a", brilho: 0,
    superficie: `
void superficie(inout Superficie s){
  float x = mod(floor(vMundo.x * 0.25) + floor(vMundo.z * 0.25), 2.0);
  s.cor *= mix(0.92, 1.05, x);
}`,
  }),
  tronco: render.material({ cor: "#6e4c2f", brilho: 0 }),
  copa: render.material({ cor: "#3f7a3a", brilho: 0 }),
  cristal: render.material({
    cor: "#5fd4ff", brilho: 0.9,
    superficie: `
void superficie(inout Superficie s){
  float pulso = 0.5 + 0.5 * sin(uTempo * 2.0 + vMundo.x + vMundo.z);
  s.emissivo = s.cor * (0.5 + 0.5 * pulso);
}`,
  }),
  orbe: render.material({ cor: "#ffe9a8", emissivo: 1.5, brilho: 0.8 }),
};
const malhaDe = new Map();
const caixa = (t) => { const k = t.join(","); if (!malhaDe.has(k)) malhaDe.set(k, render.malha.caixa(...t)); return malhaDe.get(k); };

for (const b of blocos) {
  if (b.vis === "coluna") render.criar(render.malha.cilindro(0.8, 8, 8, 0.8), mat.coluna, { pos: b.c });
  else render.criar(caixa(b.t), mat[b.vis], { pos: b.c });
}
// enfeites (só desenho): estalagmites, cristais, árvores
const estalagmite = render.malha.cilindro(0.6, 1.8, 7, 0.04);
for (const [x, z, e] of [[-9, -10, 1], [8, -9, 1.4], [-10, -22, 1.8], [10, -30, 1.2], [0, -31, 2], [-3, -18, 0.8], [4, -22, 0.9]]) {
  render.criar(estalagmite, mat.rocha, { pos: [x, 0.9 * e, z], escala: e });
}
const cristal = render.malha.cilindro(0.25, 1.2, 5, 0.02);
const luzesCristal = [[-11, -12], [11, -24], [0, -33]].map(([x, z]) => {
  render.criar(cristal, mat.cristal, { pos: [x, 0.6, z] });
  return render.luz({ tipo: "ponto", pos: [x, 1.4, z], cor: "#5fd4ff", intensidade: 1.6, alcance: 14 });
});
const tronco = render.malha.cilindro(0.25, 2.2, 6, 0.18), copa = render.malha.esfera(1.4, 10);
for (const [x, z] of [[-18, 4], [-24, 14], [20, 8], [26, -2], [14, 20], [-10, 22], [30, 16]]) {
  render.criar(tronco, mat.tronco, { pos: [x, 1.1, z] });
  render.criar(copa, mat.copa, { pos: [x, 3.2, z] });
}
const orbeObj = render.criar(render.malha.esfera(0.3, 14), mat.orbe, { pos: [0, 1.6, 10], sombra: false });
const luzOrbe = render.luz({ tipo: "ponto", pos: [0, 1.6, 10], cor: "#ffd68a", intensidade: 2.2, alcance: 9 });

render.fundo = "#86b4e0";
render.nevoa = { perto: 40, longe: 120 };
render.ambiente = { ceu: "#8eaad0", chao: "#3b4430" };
render.sol = { direcao: [-0.35, -1, -0.25], cor: "#fff0d8", intensidade: 0.95, sombra: true, area: 46, centro: null };

// ---------- o som ----------
const ac = await criarAcustica(som, { raios: 7000, duracaoMax: 3.2 });
ac.material("caverna", [0.07, 0.08, 0.1, 0.12, 0.14, 0.16, 0.18]); // rocha húmida e irregular: absorve mais que betão liso
for (const b of blocos) ac.caixa(b.c, b.t, b.mat);
ac.fecharCena();

function criarSons(ctx) {
  const sr = ctx.sampleRate;
  // orbe: quatro notas de sino (ré, sol, lá, mi) em 3,2 s, que se repetem
  const notas = [587.33, 783.99, 880, 659.25], dur = 3.2;
  const sino = ctx.createBuffer(1, Math.round(sr * dur), sr), d = sino.getChannelData(0);
  notas.forEach((f, i) => {
    const t0 = Math.round(i * 0.8 * sr);
    for (let n = 0; n < 0.8 * sr; n++) {
      const t = n / sr, env = Math.exp(-t * 4.2) * (1 - Math.exp(-t * 600));
      let s = 0;
      for (let h = 1; h <= 7; h++) s += Math.sin(2 * Math.PI * f * h * t) / Math.pow(h, 1.2);
      d[t0 + n] += 0.32 * env * s;
    }
  });
  // palmas: um estalo de ruído que morre em 40 ms (o eco e a reverberação são o que se ouve depois)
  const palma = ctx.createBuffer(1, Math.round(sr * 0.25), sr), p = palma.getChannelData(0);
  let semente = 7;
  for (let n = 0; n < p.length; n++) {
    semente = (semente * 16807) % 2147483647;
    const r = (semente / 2147483647) * 2 - 1, t = n / sr;
    p[n] = 0.95 * r * Math.exp(-t * 90);
  }
  return { sino, palma };
}
const sons = criarSons(som._contexto());

const campo = { pos: [0, 1.7, 0], yaw: 180, pitch: 0 };    // yaw 180 = a olhar para +Z, para o muro
const caverna = { pos: [0, 1.7, -12], yaw: 0, pitch: 0 };  // yaw 0 = a olhar para o fundo da gruta
const jogador = { pos: [...campo.pos], yaw: campo.yaw, pitch: 0 };
const orbe = { mexe: true, t: 0 };
const orbeFonte = await ac.fonte({ buffer: sons.sino, posicao: [0, 1.6, 10], volume: 0.9, alcance: 70 });
let efeitos = true;

const dentro = () => jogador.pos[2] < -6 && Math.abs(jogador.pos[0]) < 12;
function caminhoOrbe(t) {
  if (dentro()) { // dá voltas à gruta
    const a = t * 0.55;
    return [Math.sin(a) * 7, 1.5 + 0.4 * Math.sin(t * 1.3), -20 + Math.cos(a) * 7];
  }
  // vai e vem por trás do muro (a 10 m de ti, do outro lado do muro que está a 5 m)
  return [Math.sin(t * 0.32) * 15, 1.5 + 0.3 * Math.sin(t * 1.3), 10];
}

function palmas() {
  if (som.ctx?.state === "suspended") som.ctx.resume();
  const f = [Math.sin(jogador.yaw * Math.PI / 180), 0, -Math.cos(jogador.yaw * Math.PI / 180)];
  ac.fonte({ buffer: sons.palma, ciclo: false, volume: 0.6, doppler: 0, abafar: efeitos, posicao: [jogador.pos[0] + f[0] * 1.3, jogador.pos[1] - 0.1, jogador.pos[2] + f[2] * 1.3], alcance: 80 })
    .then((p) => setTimeout(() => p.parar(), 7000));
}
function irPara(l) {
  jogador.pos = [...l.pos]; jogador.yaw = l.yaw; jogador.pitch = 0;
  orbe.t = 0;
  ac.ouvinte(jogador.pos, frente());
}
const frente = () => {
  const y = jogador.yaw * Math.PI / 180, p = jogador.pitch * Math.PI / 180;
  return [Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)];
};

// ---------- controlos ----------
input.acao("palmas", ["KeyF", "Enter"]);
input.mapa.rodarEsq = ["KeyQ", "pad4"];
input.mapa.rodarDir = ["KeyE", "pad5"];
let emJogo = false;
const olhar = new Map(); // dedos que arrastam para olhar (toque)

function andar(dt) {
  const ev = input.eixo("x"), ef = input.eixo("y");
  const y = jogador.yaw * Math.PI / 180, fx = Math.sin(y), fz = -Math.cos(y);
  const vel = 4.5 * dt;
  let nx = jogador.pos[0] + (fx * ef + -fz * ev) * vel, nz = jogador.pos[2] + (fz * ef + fx * ev) * vel;
  // colisão simples: círculo de 0,4 m contra os blocos (no plano do chão)
  for (const b of blocos) {
    if (!b.solido || b.t[1] < 1) continue;
    const dx = Math.max(Math.abs(nx - b.c[0]) - b.t[0] / 2, 0), dz = Math.max(Math.abs(nz - b.c[2]) - b.t[2] / 2, 0);
    if (dx * dx + dz * dz < 0.16 && b.c[1] - b.t[1] / 2 < 1.7 && b.c[1] + b.t[1] / 2 > 0.2) {
      // empurra para fora pelo eixo onde está mais perto da face
      const ox = b.t[0] / 2 + 0.4 - Math.abs(nx - b.c[0]), oz = b.t[2] / 2 + 0.4 - Math.abs(nz - b.c[2]);
      if (ox < oz) nx += Math.sign(nx - b.c[0] || 1) * ox; else nz += Math.sign(nz - b.c[2] || 1) * oz;
    }
  }
  jogador.pos[0] = nx; jogador.pos[2] = nz;
  jogador.yaw += (input.botao("rodarDir") - input.botao("rodarEsq")) * 100 * dt;
  const r = input.rato;
  if (r.preso || (r.premido && !ui.toque)) { jogador.yaw += r.dx * 0.12; jogador.pitch = Math.max(-80, Math.min(80, jogador.pitch - r.dy * 0.12)); }
  for (const [id, p] of input.ponteiros) { // toque: arrastar no lado direito do ecrã
    const ant = olhar.get(id);
    if (p.x > innerWidth * 0.45 && ant) { jogador.yaw += (p.x - ant.x) * 0.25; jogador.pitch = Math.max(-80, Math.min(80, jogador.pitch - (p.y - ant.y) * 0.25)); }
    olhar.set(id, { x: p.x, y: p.y });
  }
  for (const id of olhar.keys()) if (!input.ponteiros.has(id)) olhar.delete(id);
}

jogo.atualizar = (dt) => {
  if (!emJogo) return;
  andar(dt);
  if (input.premido("palmas")) palmas();
  if (orbe.mexe) orbe.t += dt;
  const p = caminhoOrbe(orbe.t);
  orbeFonte.posicao[0] = p[0]; orbeFonte.posicao[1] = p[1]; orbeFonte.posicao[2] = p[2];
};
jogo.desenhar = (dt) => {
  const f = frente(), ol = [jogador.pos[0], jogador.pos[1], jogador.pos[2]];
  render.camara.pos = ol;
  render.camara.alvo = [ol[0] + f[0], ol[1] + f[1], ol[2] + f[2]];
  const o = orbeFonte.posicao;
  orbeObj.pos(o[0], o[1], o[2]);
  luzOrbe.pos = [o[0], o[1], o[2]];
  ac.ouvinte(ol, f);
  ac.atualizar(Math.max(dt, 1 / 240));
  painel.atualizar();
};

// ---------- painel ----------
const painel = (() => {
  const el = document.createElement("div");
  el.style.cssText = "pointer-events:auto;font:600 13px system-ui,sans-serif;color:#e9f4ff;background:#0b1522d9;border:1px solid #ffffff22;border-radius:12px;padding:10px 12px;display:grid;gap:6px;min-width:250px;max-width:300px;backdrop-filter:blur(4px)";
  el.innerHTML = `
    <div style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#7fd6ff">Põe auscultadores</div>
    <div data-l="onde"></div><div data-l="sala" style="opacity:.85"></div><div data-l="orbe" style="opacity:.85"></div>
    <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:2px">
      <button data-b="caverna">Ir para a caverna</button><button data-b="campo">Ir para o campo</button>
      <button data-b="palmas">Palmas (F)</button><button data-b="orbe"></button><button data-b="efeitos"></button>
    </div>`;
  const estilo = document.createElement("style");
  estilo.textContent = "[data-b]{font:inherit;font-size:12px;color:#e9f4ff;background:#ffffff14;border:1px solid #ffffff2b;border-radius:8px;padding:6px 9px;cursor:pointer}[data-b]:hover{background:#7fd6ff33}";
  document.head.append(estilo);
  const ver = (n) => el.querySelector(`[data-l=${n}]`);
  const fmt = (v) => v.toFixed(1).replace(".", ",");
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-b]")?.dataset.b;
    if (!b) return;
    if (b === "caverna") irPara(caverna);
    if (b === "campo") irPara(campo);
    if (b === "palmas") palmas();
    if (b === "orbe") orbe.mexe = !orbe.mexe;
    if (b === "efeitos") { efeitos = !efeitos; ac.reverb = efeitos ? 1 : 0; orbeFonte.abafar = efeitos; }
    e.target.blur();
  });
  ui.hud.juntar(el, "cima-esq");
  return {
    atualizar() {
      const s = ac.estatisticas, atras = orbeFonte.ocluida > 0.5;
      ver("onde").textContent = dentro() ? "Estás na caverna" : "Estás no campo";
      ver("sala").textContent = s.calculandoSala ? "A calcular a sala…" : s.salaAberta ? "Espaço aberto: sem eco" : `Reverberação ${fmt(s.rt60)} s · ${s.ecos} ecos`;
      ver("orbe").textContent = `Orbe a ${fmt(orbeFonte.distancia)} m · ${atras ? "atrás de uma parede (abafado)" : "à vista"}`;
      el.querySelector("[data-b=orbe]").textContent = orbe.mexe ? "Parar o orbe" : "Mexer o orbe";
      el.querySelector("[data-b=efeitos]").textContent = efeitos ? "Efeitos de sala: ligados" : "Efeitos de sala: desligados";
    },
  };
})();

// ---------- menus ----------
const COMANDOS = [[["W", "A", "S", "D"], "andar"], ["Rato", "olhar (clica no ecrã)"], [["Q", "E"], "rodar"], ["F", "bater palmas"], ["Esc", "pausa"]];
function menuPrincipal() {
  emJogo = false;
  ui.titulo({
    titulo: "Caverna", realce: "Sonora",
    subtitulo: "Som que reage à sala. Usa auscultadores: o eco da caverna, o abafar atrás da parede e o orbe a mudar de lado só se ouvem bem assim.",
    botoes: [
      { texto: "Jogar", icone: "jogar", principal: true, ao: () => { emJogo = true; ui.fechar(); input.capturarRato(); } },
      !ui.toque && { texto: "Comandos", icone: "info", ao: () => ui.ajuda(COMANDOS) },
      { texto: "Definições", icone: "definicoes", ao: () => ui.definicoes() },
    ],
  });
}
ui.hud.botao({ icone: "pausa", titulo: "Pausa", ao: () => ui.pausar() });
ui.ligarPausa({ pode: () => emJogo, comandos: COMANDOS, botoes: () => [{ texto: "Menu principal", icone: "casa", ao: menuPrincipal }] });
input.controlosTacteis({ alavanca: true, botoes: [{ nome: "palmas", icone: "acao" }] });
jogo.canvas.addEventListener("click", () => { if (emJogo && !ui.toque) input.capturarRato(); });

await ac.preparar(); // calcula já a sala do sítio onde começas
menuPrincipal();
jogo.iniciar();
window.__caverna = { ac, jogador, orbe, orbeFonte, irPara, campo, caverna, palmas, sons, ver: () => ac.estatisticas };
