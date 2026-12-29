// Exemplo: mapas de normais e de rugosidade, texturas de dados com anisotropia e shaders compilados em paralelo.
// Nada de ficheiros: as texturas e os seus relevos são gerados em código (motor/extras/texturas.js).
// Teclas: Espaço liga e desliga o relevo · 1 a 3 qualidade.
import { criarJogo, criarInterface } from "./motor/index.js";
import { texturas } from "./motor/extras/index.js";

const jogo = await criarJogo({ modo: "3d", fisica: false });
const { render, input } = jogo;
render.qualidade = "alta";
render.compilarEmParalelo = true; // antes de criar materiais; ver render.pronto() no fim
render.fundo = "#11141d";
render.ambiente = { ceu: "#5a6a8c", chao: "#2a2420" };
render.sol = { direcao: [-0.8, -0.55, -0.35], cor: "#ffe2b8", intensidade: 1.1, sombra: true, area: 24, centro: null };
render.camara.fov = 45;

// uma imagem de cor e o seu mapa de normais, feitos com o mesmo desenho
const materiais = [];
const material = (nome, opcoes, extra) => {
  const t = texturas[nome]({ tamanho: 256, ...opcoes });
  const m = render.material({
    textura: render.textura(t.imagem, { anisotropia: 8 }),
    normais: render.textura(t.normais, { dados: true, anisotropia: 8 }), // dados: não é uma cor
    forcaNormais: 0.8,
    ...extra,
  });
  materiais.push(m);
  return m;
};
// mapa de rugosidade: lê-se no canal verde (escuro = polido). Aqui, manchas polidas em xadrez
const manchas = document.createElement("canvas");
manchas.width = manchas.height = 64;
const lapis = manchas.getContext("2d");
for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { lapis.fillStyle = (x + y) % 2 ? "#0f200f" : "#0fc00f"; lapis.fillRect(x * 8, y * 8, 8, 8); }

const chao = material("pedra", { cor: [120, 116, 128], relevo: 2 }, { repetir: [8, 6], brilho: 0.4 });
const parede = material("tijolo", { relevo: 1.6 }, { repetir: [6, 2], brilho: 0.25 });
const bolas = [
  material("tijolo", { relevo: 1.6 }, { repetir: [4, 2], brilho: 0.3 }),
  material("pedra", { cor: [150, 128, 104], relevo: 2 }, { repetir: [3, 2], brilho: 0.4 }),
  material("metal", { relevo: 1.4 }, { repetir: [3, 2], rugosidade: manchas }),
  material("madeira", { relevo: 1.4 }, { repetir: [2, 1], brilho: 0.35 }),
];
render.criar(render.malha.plano(24, 16), chao, { pos: [0, 0, 0] });
render.criar(render.malha.caixa(24, 7, 0.5), parede, { pos: [0, 3.5, -5] });
const esfera = render.malha.esfera(1.25, 48);
const objetos = bolas.map((m, i) => render.criar(esfera, m, { pos: [(i - 1.5) * 3.1, 1.3, 0] }));
const candeia = render.criar(render.malha.esfera(0.12, 16), render.material({ cor: "#ffb36b", emissivo: 6 }), { sombra: false });
const luz = render.luz({ pos: [0, 2, 3], cor: "#ffb36b", intensidade: 2.4, alcance: 11 });

const ui = await criarInterface({ jogo, nome: "relevo-3d", estilo: "limpo", destaque: "#ffb36b" });
input.acao("relevo", ["Space", "pad0"]);
ui.hud.dica([[["Espaço"], "liga e desliga o relevo"], [["1", "2", "3"], "qualidade"]]);
let ligado = true, forca = 0.8;
jogo.atualizar = (dt) => {
  if (input.premido("relevo")) { ligado = !ligado; ui.aviso(ligado ? "Relevo ligado" : "Relevo desligado"); }
  forca += ((ligado ? 0.8 : 0) - forca) * Math.min(1, dt * 5);
  for (const m of materiais) m.uniforms.uForcaNormais = forca; // muda sem criar materiais novos
};
addEventListener("keydown", (e) => { const q = { Digit1: "baixa", Digit2: "normal", Digit3: "alta" }[e.code]; if (q) { render.qualidade = q; ui.aviso(`Qualidade: ${q}`); } });
jogo.desenhar = () => {
  const t = jogo.tempo, p = [Math.sin(t * 0.7) * 6, 2.3 + Math.sin(t * 1.3) * 0.8, 2.2 + Math.cos(t * 0.7) * 1.2];
  luz.pos = p; candeia.pos(...p);
  objetos.forEach((o, i) => o.rodar(0, t * 0.25 + i, 0));
  render.camara.pos = [Math.sin(t * 0.15) * 2.5, 3.1, 10.5]; render.camara.alvo = [0, 1.7, 0];
};
await render.pronto(); // espera que a placa acabe de compilar tudo ao mesmo tempo
jogo.iniciar();
