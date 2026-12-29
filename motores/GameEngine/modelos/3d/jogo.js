// Ponto de partida 3D: uma personagem, caixas com física, sol com sombras.
// Guia completo: docs/GUIA.md na pasta do motor.
import { criarJogo, criarInterface } from "./motor/index.js";

const jogo = await criarJogo({ modo: "3d" });
const { render, input, fisica } = jogo;

render.camara.pos = [0, 8, 12];
render.camara.alvo = [0, 1, 0];

// guarda malhas e materiais em variáveis e reutiliza-os
const cubo = render.malha.caixa(1, 1, 1);
const madeira = render.material({ cor: "#c98a4b" });

fisica.criar({ tipo: "fixo", pos: [0, -0.5, 0], tamanho: [20, 1, 20] });
render.criar(render.malha.caixa(20, 1, 20), render.material({ cor: "#4f7a55" }), { pos: [0, -0.5, 0] });

for (let i = 0; i < 12; i++) {
  const corpo = fisica.criar({ pos: [(i % 3) - 1, 1 + i * 0.9, -2], tamanho: [1, 1, 1] });
  render.criar(cubo, madeira).seguir(corpo);
}

const heroi = fisica.criar({ tipo: "cinematico", forma: "capsula", pos: [0, 2, 3], raio: 0.4, altura: 1.6 });
render.criar(render.malha.capsula(0.4, 1.6), render.material({ cor: "#6fd3ff", brilho: 0.6 })).seguir(heroi, { rodar: false });

let vy = 0;
jogo.atualizar = (dt) => {
  vy = heroi.noChao && vy < 0 ? -1 : vy - 25 * dt;
  if (heroi.noChao && input.premido("saltar")) vy = 9;
  heroi.mover(input.eixo("x") * 5 * dt, vy * dt, -input.eixo("y") * 5 * dt);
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
