// Exemplo: níveis de qualidade gráfica (baixa, normal, alta, ray trace, auto), cascata e lago sem
// simulação de fluidos, carregamento aos poucos, luz assada (sondas) e exportação para o Light Render.
// Teclas: 1 a 4 qualidade · G grava a cena para o Light Render · ESC definições.
import { criarJogo, criarInterface } from "./motor/index.js";
import { criarCascata, criarGravador, criarProgressivo, materialAgua, Particulas3D } from "./motor/extras/index.js";

const jogo = await criarJogo({ modo: "3d", fisica: false });
const { render } = jogo;
const ui = await criarInterface({ jogo, nome: "qualidade", estilo: "consola" });
const pedido = new URLSearchParams(location.search);

render.fundo = "#1b2338";
render.ambiente = { ceu: "#6f86b8", chao: "#33291f" };
render.sol = { direcao: [-0.5, -0.8, -0.35], cor: "#ffe6c0", intensidade: 0.95, sombra: true, area: 26, centro: null };
render.camara.fov = 48;

const cubo = render.malha.caixa(1, 1, 1);
const bola = render.malha.esfera(0.5, 40);
const bloco = (pos, escala, material) => render.criar(cubo, material, { pos, escala });

const camadas = [];
const fila = criarProgressivo({ orcamentoMs: 6 });
let cascata = null, pingos = null;

// o essencial primeiro: chão e paredes
fila.juntar("chão", () => {
  bloco([0, -0.5, 0], [18, 1, 14], render.material({ cor: "#7b8294", brilho: 0.72 }));
  bloco([0, 3, -7], [18, 6, 0.6], render.material({ cor: "#c9c4ba", brilho: 0.05 }));
  bloco([-9, 3, 0], [0.6, 6, 14], render.material({ cor: "#b5503c", brilho: 0.05 }));
  bloco([9, 3, 0], [0.6, 6, 14], render.material({ cor: "#3f7d58", brilho: 0.05 }));
}, { prioridade: 10 });

fila.juntar("objetos", function* () {
  for (const [x, cor, brilho] of [[-4.5, "#d9a441", 0.92], [-2, "#e8edf5", 0.98], [4.8, "#c04a6b", 0.5]]) {
    render.criar(bola, render.material({ cor, brilho }), { pos: [x, 0.8, 1.2], escala: 1.6 });
    yield;
  }
  bloco([2.4, 0.7, 2], [1.4, 1.4, 1.4], render.material({ cor: "#4a6fd0", brilho: 0.35 }));
  yield;
  for (const [x, cor] of [[-7, "#ff8a45"], [7, "#46c8ff"]]) {
    bloco([x, 1.4, -2], [0.25, 2.8, 0.25], render.material({ cor: "#2b2f3a" }));
    render.criar(bola, render.material({ cor, emissivo: 3 }), { pos: [x, 3, -2], escala: 0.45, sombra: false });
    render.luz({ pos: [x, 3, -2], cor, intensidade: 1.4, alcance: 10 });
    yield;
  }
}, { prioridade: 5 });

// o modelo animado chega depois: o jogo já se vê enquanto o ficheiro carrega
fila.juntar("robô", async () => {
  await jogo.recursos.carregar({ robot: "recursos/robot.glb" });
  const robo = render.modelo(jogo.recursos.get("robot"));
  robo.pos(0.2, 0, 1.6);
  robo.tocar("andar");
}, { prioridade: 2 });

fila.juntar("cascata", () => {
  const rocha = render.material({ cor: "#4d4a48", brilho: 0.1 });
  bloco([0, 2.5, -6.2], [4.6, 5, 1], rocha);
  pingos = new Particulas3D(render, { max: 220, emissivo: 0.35 });
  cascata = criarCascata(render, { pos: [0, 0.1, -5.6], largura: 3, altura: 4.9, avanco: 1.1, po: pingos });
  render.criar(render.malha.plano(5, 2.6), materialAgua(render), { pos: [0, 0.06, -3.8], sombra: false });
  for (const [x, z] of [[-2.8, -3.8], [2.8, -3.8]]) bloco([x, 0.15, z], [0.6, 0.3, 2.8], rocha);
}, { prioridade: 1 });

await fila.essencial(5);

if (pedido.get("sondas")) await render.carregarSondas("luz.sondas.json");
if (pedido.get("q")) render.qualidade = pedido.get("q");

const etiqueta = ui.hud.texto?.("");
let t = 0;

function exportar(soParado = false) {
  const g = criarGravador(render, { soParado, largura: 1280, altura: 720 });
  g.capturar();
  return g;
}
window.__exportar = exportar;
window.__fila = fila;

addEventListener("keydown", (e) => {
  const q = { Digit1: "baixa", Digit2: "normal", Digit3: "alta", Digit4: "raytrace" }[e.code];
  if (q) {
    render.qualidade = q;
    ui.avisar?.(`Qualidade: ${q}`);
  }
  if (e.code === "KeyG") exportar().descarregar("cena.json");
  if (e.code === "Escape" && !ui.aberta) ui.definicoes();
});

jogo.atualizar = (dt) => {
  if (!pedido.get("fixo")) t += dt;
  pingos?.atualizar(dt);
};
jogo.desenhar = (dt) => {
  cascata?.atualizar(dt);
  pingos?.desenhar();
  render.camara.pos = [Math.sin(t * 0.2) * 3, 4.6, 11.5];
  render.camara.alvo = [0, 1.6, -2];
};
jogo.iniciar();
