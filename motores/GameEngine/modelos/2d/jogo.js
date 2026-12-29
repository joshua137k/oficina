// Ponto de partida 2D: um quadrado que salta, caixas com física, uma luz com sombras.
// Guia completo: docs/GUIA.md na pasta do motor.
import { criarJogo, criarInterface } from "./motor/index.js";

const jogo = await criarJogo({ modo: "2d" });
const { render, input, fisica } = jogo;

render.camara.y = 4;
render.camara.altura = 12;
render.ambiente = [0.3, 0.3, 0.4];

fisica.criar({ tipo: "fixo", pos: [0, -0.5], tamanho: [30, 1] });
const caixas = [0, 1, 2, 3].map((i) => fisica.criar({ pos: [3 + (i % 2) * 0.2, 1 + i * 1.1], tamanho: [1, 1] }));
const heroi = fisica.criar({ tipo: "cinematico", forma: "capsula", pos: [-3, 2], raio: 0.4, altura: 1.4 });
const luz = render.luz({ x: 0, y: 5, cor: "#ffd9a0", intensidade: 1.4, raio: 14 });

let vy = 0;
jogo.atualizar = (dt) => {
  vy = heroi.noChao && vy < 0 ? -1 : vy - 30 * dt;
  if (heroi.noChao && input.premido("saltar")) vy = 11;
  heroi.mover(input.eixo("x") * 6 * dt, vy * dt);
};

jogo.desenhar = () => {
  render.retangulo(0, 4, 40, 14, "#34405c", { camada: -1 });
  render.retangulo(0, -0.5, 30, 1, "#6b5a48");
  render.oclusor(0, -0.5, 30, 1);
  for (const c of caixas) {
    render.retangulo(c.x, c.y, 1, 1, "#c98a4b", { rot: c.angulo });
    render.oclusor(c.x, c.y, 1, 1, c.angulo);
  }
  render.retangulo(heroi.x, heroi.y, 0.8, 1.4, "#6fd3ff");
  render.circulo(luz.x, luz.y, 0.2, "#fff3d0", { semLuz: true });
};

input.controlosTacteis({ alavanca: true, botoes: [{ nome: "saltar", icone: "saltar" }] });

// menus: muda os textos e a cor (destaque). Ver a secção «Interface» do guia.
const ui = await criarInterface({ jogo, nome: document.title, destaque: "#7ff3ff", estilo: "limpo" });
const COMANDOS = [[["A", "D"], "andar (ou setas)"], ["Espaço", "saltar"], ["Esc", "pausa"]];
let emJogo = false;
function menuPrincipal() {
  emJogo = false;
  ui.titulo({
    titulo: document.title,
    botoes: [
      { texto: "Jogar", icone: "jogar", principal: true, ao: () => { emJogo = true; ui.fechar(); } },
      !ui.toque && { texto: "Comandos", icone: "info", ao: () => ui.ajuda(COMANDOS) },
      { texto: "Definições", icone: "definicoes", ao: () => ui.definicoes() },
    ],
  });
}
ui.hud.botao({ icone: "pausa", titulo: "Pausa", ao: () => ui.pausar() });
ui.ligarPausa({ pode: () => emJogo, comandos: COMANDOS, botoes: () => [{ texto: "Menu principal", icone: "casa", ao: menuPrincipal }] });
menuPrincipal();
jogo.iniciar();
