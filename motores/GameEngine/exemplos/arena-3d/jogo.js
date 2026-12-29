// Exemplo 3D: personagem glTF com esqueleto, física, sol e focos com sombra, luzes pontuais,
// shaders próprios e um efeito de ecrã.
import { criarJogo, criarInterface } from "./motor/index.js";
import { criarGuardados } from "./motor/extras/guardar.js";

const jogo = await criarJogo({ modo: "3d" });
const { render, input, fisica, recursos, som } = jogo;
await recursos.carregar({ robot: "recursos/robot.glb" });
const ui = await criarInterface({ jogo, nome: "arena", destaque: "#ffcf4a", tinta: "#2a1c00", estilo: "consola" });
const guardados = criarGuardados("arena");

render.fundo = "#26304a";
render.nevoa = { perto: 22, longe: 55 };
render.ambiente = { ceu: "#7d8fb8", chao: "#3a3230" };
render.sol = { direcao: [-0.45, -1, -0.35], cor: "#ffe9c8", intensidade: 0.75, sombra: true, area: 26, centro: null };
render.efeito = `
vec4 efeito(vec2 uv){
  vec4 c = texture(uCena, uv);
  vec2 p = uv - 0.5;
  c.rgb *= 1.0 - dot(p, p) * 0.7;
  return c;
}`;

// ---------- malhas e materiais (criados uma vez e reutilizados) ----------
const cubo = render.malha.caixa(1, 1, 1);
const bola = render.malha.esfera(0.5, 16);
const coluna = render.malha.cilindro(0.18, 3.2, 12);

const matChao = render.material({
  cor: "#6d7488",
  superficie: `
void superficie(inout Superficie s){
  vec2 g = abs(fract(vMundo.xz * 0.5) - 0.5);
  float junta = smoothstep(0.475, 0.495, max(g.x, g.y));
  float xadrez = mod(floor(vMundo.x * 0.5 + 0.5) + floor(vMundo.z * 0.5 + 0.5), 2.0);
  s.cor *= mix(1.0, 0.82, xadrez);
  s.cor = mix(s.cor, s.cor * 0.45, junta);
}`,
});
const matParede = render.material({ cor: "#4b5470" });
const matMadeira = render.material({ cor: "#c98a4b", brilho: 0.1 });
const matBola = render.material({ cor: "#e8edf5", brilho: 0.8 });
const matMetal = render.material({ cor: "#8a93a8", brilho: 0.5 });
const matCristal = render.material({
  cor: "#35d6ff",
  brilho: 0.9,
  superficie: `
void superficie(inout Superficie s){
  float pulso = 0.5 + 0.5 * sin(uTempo * 4.0 + vMundo.x + vMundo.z);
  s.emissivo = s.cor * (0.35 + 0.4 * pulso);
}`,
});
const matBandeira = render.material({
  cor: "#e4533f",
  duplaFace: true,
  vertice: `
void vertice(inout vec3 pos, inout vec3 normal){
  float k = pos.x + 0.8;                       // presa no mastro, solta na ponta
  pos.y += sin(pos.x * 5.0 - uTempo * 6.0) * 0.1 * k;
  normal = normalize(vec3(-cos(pos.x * 5.0 - uTempo * 6.0) * 0.5 * k, 1.0, 0.0));
}`,
});

// ---------- cenário ----------
function bloco(pos, tamanho, material, { rodarZ = 0 } = {}) {
  fisica.criar({ tipo: "fixo", pos, tamanho, rotacao: [0, 0, rodarZ] });
  return render.criar(cubo, material, { pos, escala: tamanho, rot: [0, 0, rodarZ] });
}
bloco([0, -0.5, 0], [30, 1, 30], matChao);
for (const [x, z, l, c] of [[0, -15.5, 32, 1], [0, 15.5, 32, 1], [-15.5, 0, 1, 30], [15.5, 0, 1, 30]]) bloco([x, 0.5, z], [l, 1, c], matParede);
// rampa e patamar
bloco([4.35, 0.6, -7], [4.9, 0.3, 3], matMetal, { rodarZ: 18 * Math.PI / 180 });
bloco([9, 1.35, -7], [4.8, 0.3, 5], matMetal);

// pilares com lâmpadas
for (const [x, z, cor] of [[-9, -9, "#ff7a45"], [-9, 8, "#45d0ff"], [10, 7, "#b46bff"]]) {
  fisica.criar({ tipo: "fixo", forma: "cilindro", pos: [x, 1.6, z], raio: 0.18, altura: 3.2 });
  render.criar(coluna, matParede, { pos: [x, 1.6, z] });
  render.criar(bola, render.material({ cor, emissivo: 1.4 }), { pos: [x, 3.4, z], escala: 0.4, sombra: false });
  render.luz({ tipo: "ponto", pos: [x, 3.3, z], cor, intensidade: 1.7, alcance: 11 });
}
// foco com sombra por cima da pilha de caixas
const foco = render.luz({ tipo: "foco", pos: [-3, 7, -4], direcao: [0, -1, -0.15], cor: "#fff4c0", intensidade: 2.2, alcance: 12, angulo: 55, sombra: true });
render.criar(render.malha.cilindro(0.35, 0.3, 12, 0.15), matMetal, { pos: [-3, 7.15, -4], sombra: false });

// bandeira
render.criar(render.malha.cilindro(0.06, 3, 8), matMetal, { pos: [3, 1.5, 6] });
render.criar(render.malha.plano(1.6, 0.9, 16), matBandeira, { pos: [3.85, 2.5, 6], rot: [Math.PI / 2, 0, 0] });

// cristal: um octaedro feito à mão (faces lisas)
function octaedro() {
  const pontos = [[0.28, 0, 0], [-0.28, 0, 0], [0, 0.45, 0], [0, -0.45, 0], [0, 0, 0.28], [0, 0, -0.28]];
  const faces = [[0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0], [4, 3, 0], [1, 3, 4], [5, 3, 1], [0, 3, 5]];
  const posicao = [], normal = [];
  for (const f of faces) {
    const [a, b, c] = f.map((i) => pontos[i]);
    const u = b.map((v, i) => v - a[i]), v = c.map((w, i) => w - a[i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n);
    for (const p of [a, b, c]) {
      posicao.push(...p);
      normal.push(...n.map((x) => x / l));
    }
  }
  return { posicao: new Float32Array(posicao), normal: new Float32Array(normal), indices: new Uint32Array(posicao.length / 3).map((_, i) => i) };
}
const cristal = octaedro();

// ---------- personagem ----------
const INICIO = [0, 0.92, 4];
const heroi = fisica.criar({ tipo: "cinematico", forma: "capsula", pos: INICIO, raio: 0.36, altura: 1.8 });
const modelo = render.modelo(recursos.get("robot"));
modelo.seguir(heroi, { deslocamento: [0, -0.91, 0] });
modelo.tocar("parado");

// ---------- objetos com física ----------
let soltos = [], cristais = [], bolas = [];
function solto(corpo, malha, material, escala, inicio) {
  const visual = render.criar(malha, material, { escala }).seguir(corpo);
  soltos.push({ corpo, visual, inicio });
}

function montarSoltos() {
  for (const s of [...soltos, ...bolas]) { s.corpo.remover(); s.visual.remover(); }
  soltos = [];
  bolas = [];
  // pirâmide de caixas
  for (let fila = 0; fila < 4; fila++)
    for (let i = 0; i < 4 - fila; i++) {
      const pos = [-3 + (i - (3 - fila) / 2) * 0.82, 0.4 + fila * 0.8, -4];
      solto(fisica.criar({ pos, tamanho: [0.8, 0.8, 0.8], densidade: 0.35 }), cubo, matMadeira, 0.8, pos);
    }
  for (let i = 0; i < 6; i++) {
    const pos = [6 + (i % 3) * 1.1, 0.6, 1 + Math.floor(i / 3) * 1.1];
    solto(fisica.criar({ forma: "bola", pos, raio: 0.45, densidade: 0.2, ressalto: 0.6 }), bola, matBola, 0.9, pos);
  }
}

const LUGARES = [[-3, 0.8, -6], [9, 2.3, -7], [-9, 0.8, -3], [-6, 0.8, 9], [3, 0.8, 8], [11, 0.8, 11], [12, 0.8, -12], [-12, 0.8, -12]];
let apanhados = 0, inicioTempo = 0, vy = 0, noAr = 0, rumo = Math.PI, ganhou = false;
const contaCristais = ui.hud.contador({ icone: "cristal", valor: 0, cor: "#35d6ff" });
const contaTempo = ui.hud.contador({ icone: "relogio", valor: 0, rotulo: "s" });
ui.hud.botao({ icone: "pausa", titulo: "Pausa", ao: () => ui.pausar() });
const atualizarHud = () => contaCristais.definir(`${apanhados}/${LUGARES.length}`);
let emJogo = false;

function recomecar() {
  for (const c of cristais) { c.corpo.remover(); c.visual.remover(); }
  cristais = LUGARES.map((pos) => {
    const corpo = fisica.criar({ tipo: "fixo", forma: "bola", pos, raio: 0.45, sensor: true });
    const c = { corpo, pos, visual: render.criar(cristal, matCristal, { pos, sombra: true }) };
    corpo.aoTocar = (outro, comecou) => {
      if (!comecou || outro !== heroi) return;
      corpo.remover();
      c.visual.remover();
      apanhados++;
      som.tom(700, 0.15, { tipo: "triangle", ate: 1400 });
      atualizarHud();
      if (apanhados === LUGARES.length) {
        ganhou = true;
        vitoria(jogo.tempo - inicioTempo);
      }
    };
    return c;
  });
  montarSoltos();
  heroi.teleportar(...INICIO);
  apanhados = 0;
  ganhou = false;
  vy = 0;
  inicioTempo = jogo.tempo;
  atualizarHud();
}

// ---------- menus ----------
const COMANDOS = [[["W", "A", "S", "D"], "andar (ou setas)"], ["Espaço", "saltar"], ["E", "atirar uma bola"], ["Esc", "pausa"]];

function jogar() {
  ui.transicao(() => {
    recomecar();
    emJogo = true;
    ui.fechar();
    ui.hud.dica([[["W", "A", "S", "D"], "andar"], ["Espaço", "saltar"], ["E", "atirar"], ["Esc", "pausa"]]);
  });
}

function menuPrincipal() {
  emJogo = false;
  const recorde = guardados.ler("recorde");
  ui.titulo({
    titulo: "Arena", realce: "do Robô",
    subtitulo: "Apanha os 8 cristais o mais depressa que puderes.",
    botoes: [
      { texto: "Jogar", icone: "jogar", principal: true, ao: jogar },
      !ui.toque && { texto: "Comandos", icone: "info", ao: () => ui.ajuda(COMANDOS) },
      { texto: "Definições", icone: "definicoes", ao: () => ui.definicoes() },
    ],
    rodape: recorde ? `Melhor tempo: ${recorde.toFixed(1)} s` : "Ainda sem recorde",
  });
}

const sair = () => ui.transicao(() => { recomecar(); menuPrincipal(); });

function vitoria(tempo) {
  const antes = guardados.ler("recorde");
  const novo = !antes || tempo < antes;
  if (novo) guardados.escrever("recorde", tempo);
  emJogo = false;
  ui.resultado({
    titulo: "Apanhaste todos!",
    subtitulo: novo ? "Novo recorde" : "",
    dados: [["Tempo", tempo.toFixed(1) + " s"], ["Melhor", (novo ? tempo : antes).toFixed(1) + " s"]],
    botoes: [
      { texto: "Outra vez", icone: "repetir", principal: true, ao: jogar },
      { texto: "Menu principal", icone: "casa", ao: sair },
    ],
  });
}

ui.ligarPausa({
  pode: () => emJogo,
  comandos: COMANDOS,
  botoes: () => [
    { texto: "Recomeçar", icone: "repetir", ao: jogar },
    { texto: "Menu principal", icone: "casa", ao: sair },
  ],
});

function atirar() {
  const e = heroi.estado();
  const dx = Math.sin(rumo), dz = Math.cos(rumo);
  const pos = [e.x + dx * 0.9, e.y + 0.4, e.z + dz * 0.9];
  const corpo = fisica.criar({ forma: "bola", pos, raio: 0.22, densidade: 4, ressalto: 0.4, ccd: true });
  corpo.velocidade(dx * 16, 3, dz * 16);
  bolas.push({ corpo, visual: render.criar(bola, matBola, { escala: 0.44, cor: "#ffcf4a" }).seguir(corpo) });
  if (bolas.length > 25) {
    const velha = bolas.shift();
    velha.corpo.remover();
    velha.visual.remover();
  }
  som.tom(300, 0.1, { tipo: "sawtooth", ate: 90, volume: 0.12 });
}

jogo.atualizar = (dt) => {
  let x = input.eixo("x"), y = input.eixo("y");
  if (ganhou) x = y = 0;
  const forca = Math.min(1, Math.hypot(x, y));
  if (forca > 0) {
    // vira-se suavemente para onde anda (o modelo olha para +Z)
    const alvo = Math.atan2(x, -y);
    const dif = Math.atan2(Math.sin(alvo - rumo), Math.cos(alvo - rumo));
    rumo += dif * Math.min(1, dt * 12);
  }
  vy = Math.max(-20, vy - 22 * dt);
  if (heroi.noChao && vy < 0) vy = -2;
  if (!ganhou && heroi.noChao && input.premido("saltar")) {
    vy = 8;
    som.tom(220, 0.12, { tipo: "square", ate: 440, volume: 0.08 });
  }
  const n = Math.hypot(x, y) || 1;
  const v = 5 * forca * dt;
  heroi.mover((x / n) * v, vy * dt, (-y / n) * v);
  if (!ganhou && input.premido("acao")) atirar();

  modelo.rodar(0, rumo, 0);
  // só conta como salto ou queda depois de um instante no ar (senão pisca nas bordas)
  noAr = heroi.noChao ? 0 : noAr + dt;
  if (noAr > 0.08) modelo.tocar("saltar", { ciclo: false });
  else if (forca > 0.1) modelo.tocar("andar", { velocidade: Math.max(0.5, forca) * 1.15 });
  else modelo.tocar("parado");

  if (heroi.estado().y < -5) heroi.teleportar(...INICIO);
  for (const s of soltos) if (s.corpo.estado().y < -5) s.corpo.teleportar(...s.inicio);
};

const cam = render.camara;
cam.fov = 50;
cam.alvo = [INICIO[0], 1, INICIO[2]];
cam.pos = [INICIO[0], 7.5, INICIO[2] + 10];
let relogio = 0, volta = 0;

jogo.desenhar = (dt) => {
  // em ecrãs estreitos (telemóvel ao alto) afasta a câmara
  const longe = Math.max(1, 1.5 / (jogo.canvas.width / jogo.canvas.height));
  if (!emJogo && ui.ecraAtual !== "resultado") {
    // no menu a câmara dá a volta à arena
    volta += dt * 0.12;
    cam.alvo = [0, 1, 0];
    cam.pos = [Math.sin(volta) * 15 * longe, 8 * longe, Math.cos(volta) * 15 * longe];
  } else {
    const k = 1 - Math.exp(-dt * 5);
    cam.alvo[0] += (heroi.x - cam.alvo[0]) * k;
    cam.alvo[1] += (heroi.y + 0.2 - cam.alvo[1]) * k;
    cam.alvo[2] += (heroi.z - cam.alvo[2]) * k;
    cam.pos[0] += (cam.alvo[0] - cam.pos[0]) * k;
    cam.pos[1] += (cam.alvo[1] + 6.2 * longe - cam.pos[1]) * k;
    cam.pos[2] += (cam.alvo[2] + 9.5 * longe - cam.pos[2]) * k;
  }

  for (const c of cristais) {
    if (!c.visual.vivo) continue;
    c.visual.rodar(0, jogo.tempo * 1.8 + c.pos[0], 0);
    c.visual.pos(c.pos[0], c.pos[1] + Math.sin(jogo.tempo * 2.5 + c.pos[2]) * 0.12, c.pos[2]);
  }
  foco.direcao[0] = Math.sin(jogo.tempo * 0.5) * 0.25;

  relogio += dt;
  if (relogio > 0.1) {
    relogio = 0;
    if (emJogo) contaTempo.definir(Math.floor(jogo.tempo - inicioTempo));
  }
};

input.controlosTacteis({ alavanca: true, botoes: [{ nome: "saltar", icone: "saltar" }, { nome: "acao", icone: "bola" }] });
recomecar();
menuPrincipal();
// para os testes automáticos (appbuilder_js)
window.__exemplo = { ui, jogar, heroi, modelo, soltos: () => soltos, bolas: () => bolas, cristais: () => cristais, recomecar, estado: () => ({ apanhados, ganhou, animacao: modelo.animacao, rumo }) };
jogo.iniciar();
