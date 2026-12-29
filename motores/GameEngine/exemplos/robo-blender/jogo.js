// Exemplo 3D: um modelo feito no Blender (exemplos/blender/robo.py) com esqueleto e animações, a misturar animações
// por pesos (misturar), uma camada só no tronco (camada) e uma interface própria (registarEstilo, tema, livre, layout).
//   W / seta cima: mais depressa    S / seta baixo: mais devagar    F: camada «andar» só no tronco    H: ajuda
import { criarJogo, criarInterface } from "./motor/index.js";

const jogo = await criarJogo({ modo: "3d", fisica: false });
const { render, recursos } = jogo;
await recursos.carregar({ robo: "recursos/robo.glb" });

render.fundo = "#1c2236";
render.ambiente = { ceu: "#8fa4d4", chao: "#3b3a46" };
render.sol = { direcao: [-0.5, -1, -0.4], cor: "#fff1d8", intensidade: 0.8, sombra: true, area: 8, centro: [0, 0, 0] };
render.criar(render.malha.caixa(14, 0.2, 14), render.material({ cor: "#5a6275" }), { pos: [0, -0.1, 0] });

const robo = render.modelo(recursos.get("robo"), { sombra: true, escala: 1.4 });
robo.tocar("parado");

// ---------- interface à medida ----------
const ui = await criarInterface({ jogo, nome: "robo-blender", estilo: "limpo" });
ui.registarEstilo("laboratorio", {
  descricao: "painéis escuros com contorno verde-água",
  variaveis: { destaque: "#3dffd0", tinta: "#04201a", fundo: "8, 14, 24", raio: "3px", painelBorda: "1px solid #3dffd0aa", painelRaio: "3px" },
  css: "& .ui-lay-painel { backdrop-filter: blur(4px); } & .ui-lay-rotulo.grande { letter-spacing: .12em; text-transform: uppercase; }",
});
ui.estilo = "laboratorio";

const vBarra = ui.barra(0, { cor: "var(--ui-destaque)" });
const estado = ui.rotulo("parado", { fraco: true });
ui.hud.juntar(ui.painel([
  ui.rotulo("Robô", { grande: true }),
  ui.caixaH([ui.rotulo("Velocidade", { fraco: true }), ui.espacador(), estado]),
  vBarra,
], { espaco: 8 }), "cima-esq");
ui.hud.dica([[["W", "S"], "velocidade"], ["F", "camada no tronco"], ["H", "ajuda"]]);

function ajuda() {
  const el = ui.painel([
    ui.rotulo("Mistura de animações", { grande: true }),
    ui.rotulo("W e S mudam o peso entre «parado» e «andar». As duas fases andam sempre sincronizadas."),
    ui.rotulo("F põe «andar» só no tronco e nos braços; as pernas continuam em «parado»."),
    ui.botao("Fechar", () => ui.voltar(), { principal: true }),
  ], { espaco: 12, margem: 22 });
  el.style.margin = "auto";
  el.style.maxWidth = "420px";
  ui.livre({ nome: "ajuda", elemento: el });
}

// ---------- jogo ----------
let velocidade = 0, camadaLigada = false, angulo = 0;
const teclas = new Set();   // teclas seguradas (input.premido só diz «acabou de carregar»)
addEventListener("keyup", (e) => teclas.delete(e.code));
addEventListener("keydown", (e) => {
  teclas.add(e.code);
  if (ui.aberta) { if (e.code === "Escape") ui.voltar(); return; }
  if (e.code === "KeyF") {
    camadaLigada = !camadaLigada;
    if (camadaLigada) robo.camada("andar", { ossos: ["tronco"] });
    else robo.camada(null);
  } else if (e.code === "KeyH") ajuda();
});

jogo.atualizar = (dt) => {
  const mais = teclas.has("KeyW") || teclas.has("ArrowUp"), menos = teclas.has("KeyS") || teclas.has("ArrowDown");
  velocidade = Math.max(0, Math.min(1, velocidade + (mais ? dt : 0) - (menos ? dt : 0)));
  if (velocidade > 0.02) robo.misturar({ parado: 1 - velocidade, andar: velocidade }, { velocidade: 0.6 + velocidade * 1.2 });
  else robo.tocar("parado");
  vBarra.definir(velocidade);
  estado.textContent = camadaLigada ? "camada no tronco" : velocidade > 0.02 ? `andar ${Math.round(velocidade * 100)} %` : "parado";
};
jogo.desenhar = (dt) => {
  angulo += dt * 0.25;
  render.camara.pos = [Math.sin(angulo) * 5, 2.6, Math.cos(angulo) * 5];
  render.camara.alvo = [0, 1, 0];
};
jogo.iniciar();
