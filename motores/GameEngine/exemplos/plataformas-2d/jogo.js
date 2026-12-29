// Exemplo 2D: plataformas com física, luzes com sombras, mapas de normais, shaders próprios e um
// personagem cujos sprites foram gerados a partir de um modelo 3D (recursos/robot.*).
import { criarJogo, criarInterface, Folha, Mapa } from "./motor/index.js";
import { criarGuardados } from "./motor/extras/guardar.js";
import { caixote, metal, tijolo } from "./texturas.js";

const jogo = await criarJogo({ modo: "2d", fisica: { gravidade: [0, -30] } });
const { render, input, fisica, recursos, som } = jogo;

await recursos.carregar({
  robot: "recursos/robot.png",
  robotNormais: "recursos/robot_normais.png",
  robotDados: "recursos/robot.json",
});
const ui = await criarInterface({ jogo, nome: "plataformas", destaque: "#5affc0", tinta: "#012418", estilo: "limpo" });
const guardados = criarGuardados("plataformas");
const robot = new Folha(render, recursos.get("robot"), recursos.get("robotDados"), recursos.get("robotNormais"));
// o quadro inteiro desenhado de forma a que o robô tenha cerca de 1,4 unidades de altura
const ALTURA_QUADRO = (robot.dados.altura / robot.dados.pixelsPorUnidade) * 0.78;

const criarTextura = (m, opcoes) => render.textura(m.imagem, { normais: m.normais, ...opcoes });
const texTijolo = criarTextura(tijolo());
const texMetal = criarTextura(metal());
const texCaixote = criarTextura(caixote());
const texParede = criarTextura(tijolo([72, 78, 104]), { repetir: true });

// P início, c caixote, o célula de energia, T tocha, S saída, # tijolo, = metal
const mapa = new Mapa({
  linhas: [
    "############################################",
    "#..........................................#",
    "#..........................................#",
    "#..........................................#",
    "#.....T.................T.............T....#",
    "#..............o...........................#",
    "#............====.....................o....#",
    "#.........o......................o.........#",
    "#.......====...................=====..===..#",
    "#..........................................#",
    "#...===.............o......o.==............#",
    "#......P.......cc.......................S..#",
    "######################......################",
  ],
  mosaicos: {
    "#": { textura: texTijolo, solido: true, sombra: true },
    "=": { textura: texMetal, solido: true, sombra: true },
  },
});
mapa.criarFisica(fisica);

render.camara.altura = 11;
render.fundo = "#0a0d18";
render.ambiente = [0.5, 0.52, 0.66];
render.efeito = `
vec4 efeito(vec2 uv){
  vec4 c = texture(uCena, uv);
  vec2 p = uv - 0.5;
  c.rgb *= 1.0 - dot(p, p) * 0.9;
  return c;
}`;

// shaders próprios: célula a pulsar e portal a rodar (cor premultiplicada)
const matCelula = render.material(`
void superficie(inout vec4 cor, inout vec3 normal, vec2 uv){
  vec2 p = uv * 2.0 - 1.0;
  float d = abs(p.x) * 1.4 + abs(p.y);
  float nucleo = smoothstep(0.7, 0.55, d);
  float halo = max(0.0, 1.0 - length(p)) * (0.5 + 0.25 * sin(uTempo * 5.0 + vMundo.x * 3.0));
  float a = clamp(nucleo + halo, 0.0, 1.0);
  cor = vec4(mix(vec3(0.2, 0.8, 1.0), vec3(0.9, 1.0, 1.0), nucleo) * a, a);
}`);
const matPortal = render.material(`
uniform float uAberto;
void superficie(inout vec4 cor, inout vec3 normal, vec2 uv){
  vec2 p = (uv * 2.0 - 1.0) * vec2(1.0, 1.1);
  float r = length(p), a = atan(p.y, p.x);
  float anel = smoothstep(1.0, 0.82, r);
  float espiral = 0.55 + 0.45 * sin(a * 4.0 - uTempo * (1.0 + 4.0 * uAberto) + r * 11.0);
  vec3 c = mix(vec3(0.55, 0.25, 0.3), vec3(0.3, 1.0, 0.75), uAberto);
  float alfa = anel * mix(0.35, espiral, 0.5 + 0.5 * uAberto);
  cor = vec4(c * alfa, alfa);
}`, { uAberto: 0 });

const [inicio] = mapa.marcas("P");
const [saida] = mapa.marcas("S");
const tochas = mapa.marcas("T").map(([x, y], i) => ({ x, y, fase: i * 2.1, luz: render.luz({ x, y: y + 0.35, cor: "#ff9a3c", raio: 9, altura: 2.6 }) }));
const lanterna = render.luz({ cor: "#cfe6ff", raio: 7.5, altura: 2.2, intensidade: 1.1 });
render.luz({ x: saida[0], y: saida[1] + 0.4, cor: "#5affc0", raio: 4.5, intensidade: 0.8, sombra: false });

const heroi = fisica.criar({ tipo: "cinematico", forma: "capsula", pos: [inicio[0], inicio[1] + 0.2], raio: 0.32, altura: 1.36 });
const plataforma = fisica.criar({ tipo: "cinematico", pos: [23.2, 0.75], tamanho: [2.4, 0.5] });
const portal = fisica.criar({ tipo: "fixo", pos: saida, tamanho: [0.6, 1.2], sensor: true });

let caixas = [], celulas = [];
let vy, olhar, anim, tempoAnim, coiote, inicioTempo, apanhadas, total, ganhou, anteriorY, plataformaX;
let emJogo = false;
const contaCelulas = ui.hud.contador({ icone: "raio", valor: 0 });
const contaTempo = ui.hud.contador({ icone: "relogio", valor: 0, rotulo: "s", cor: "#9fb4ff" });
ui.hud.botao({ icone: "pausa", titulo: "Pausa", ao: () => ui.pausar() });

function recomecar() {
  for (const c of caixas) c.remover();
  for (const c of celulas) c.remover();
  caixas = mapa.marcas("c").map(([x, y], i) => fisica.criar({ pos: [x, y + i * 0.05], tamanho: [0.92, 0.92], densidade: 0.6, atrito: 0.7 }));
  celulas = mapa.marcas("o").map(([x, y]) => {
    const c = fisica.criar({ tipo: "fixo", forma: "bola", pos: [x, y], raio: 0.3, sensor: true });
    c.aoTocar = (outro, comecou) => {
      if (!comecou || outro !== heroi) return;
      c.remover();
      apanhadas++;
      som.tom(660, 0.15, { tipo: "triangle", ate: 1320 });
      atualizarHud();
    };
    return c;
  });
  total = celulas.length;
  apanhadas = 0;
  ganhou = false;
  matPortal.uniforms.uAberto = 0;
  inicioTempo = jogo.tempo;
  voltarAoInicio();
  atualizarHud();
}

function voltarAoInicio() {
  heroi.teleportar(inicio[0], inicio[1] + 0.2, 0);
  vy = 0; olhar = 0; anim = "parado"; tempoAnim = 0; coiote = 0;
  anteriorY = inicio[1] + 0.2;
}

function atualizarHud() {
  contaCelulas.definir(`${apanhadas}/${total}`);
  if (apanhadas === total) {
    matPortal.uniforms.uAberto = 1;
    ui.aviso("O portal abriu!", { icone: "raio", segundos: 3 });
  }
}

portal.aoTocar = (outro, comecou) => {
  if (!comecou || outro !== heroi || ganhou || apanhadas < total) return;
  ganhou = true;
  som.tom(520, 0.5, { tipo: "square", ate: 1040, volume: 0.15 });
  vitoria(jogo.tempo - inicioTempo);
};

// ---------- menus ----------
const COMANDOS = [[["A", "D"], "andar (ou setas)"], ["Espaço", "saltar (mais tempo, mais alto)"], ["Esc", "pausa"]];

function jogar() {
  ui.transicao(() => {
    recomecar();
    emJogo = true;
    ui.fechar();
    ui.anuncio("Vai!", "Apanha as células para abrir o portal");
    ui.hud.dica([[["A", "D"], "andar"], ["Espaço", "saltar"], ["Esc", "pausa"]]);
  });
}

function menuPrincipal() {
  emJogo = false;
  const recorde = guardados.ler("recorde");
  ui.titulo({
    titulo: "Robô", realce: "nas Plataformas",
    subtitulo: "Apanha as células de energia e foge pelo portal.",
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
    titulo: "Ganhaste!",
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

plataformaX = 23.2;
jogo.atualizar = (dt) => {
  // plataforma móvel sobre o fosso
  const px = 25 + Math.sin(jogo.tempo * 0.9) * 1.8;
  const dxPlataforma = px - plataformaX;
  plataformaX = px;
  plataforma.moverPara(px, 0.75);

  const e = heroi.estado();
  // bateu com a cabeça: pediu para subir e quase não subiu
  if (vy > 1 && e.y - anteriorY < vy * dt * 0.3 && jogo.tempo - inicioTempo > 0.2) vy = 0;
  anteriorY = e.y;

  const x = ganhou ? 0 : input.eixo("x");
  coiote = heroi.noChao ? 0.1 : coiote - dt;
  vy = Math.max(-18, vy - 30 * dt);
  if (heroi.noChao && vy < 0) vy = -2;
  if (!ganhou && input.premido("saltar") && coiote > 0) {
    vy = 12.5;
    coiote = 0;
    som.tom(220, 0.12, { tipo: "square", ate: 440, volume: 0.08 });
  }
  if (!input.botao("saltar") && vy > 5) vy = 5; // largar cedo dá um salto mais baixo

  let dx = x * 5.5 * dt;
  const baixo = fisica.raio([e.x, e.y], [0, -1], 0.85, heroi);
  if (baixo?.corpo === plataforma && vy <= 0) dx += dxPlataforma;
  heroi.mover(dx, vy * dt);

  if (x) olhar = x > 0 ? 0 : 180;
  const nova = !heroi.noChao && coiote <= 0 ? "saltar" : x ? "andar" : "parado";
  if (nova !== anim) { anim = nova; tempoAnim = 0; }
  tempoAnim += dt * (nova === "andar" ? Math.max(0.5, Math.abs(x)) : 1);

  if (e.y < -3) voltarAoInicio();
  for (const c of caixas) if (c.estado().y < -3) c.teleportar(inicio[0] + 2, inicio[1] + 2, 0);
};

const toque = navigator.maxTouchPoints > 0;
const cam = render.camara;
cam.x = inicio[0];
cam.y = 5.5;

jogo.desenhar = (dt) => {
  if (emJogo) contaTempo.definir(Math.floor(jogo.tempo - inicioTempo));
  const [meiaL, meiaA] = render.meiaVista();
  const limitar = (v, meia, max) => (max < meia * 2 ? max / 2 : Math.min(max - meia, Math.max(meia, v)));
  const k = 1 - Math.exp(-dt * 8);
  cam.x += (limitar(heroi.x, meiaL, mapa.largura) - cam.x) * k;
  // com controlos no ecrã, deixa espaço por baixo do chão para os dedos não taparem o robô
  const folga = toque ? 1.6 : 0;
  cam.y += (limitar(heroi.y + 1 + folga, meiaA, mapa.altura + folga) - folga - cam.y) * k;

  // parede de fundo (a textura repete-se) com um pouco de paralaxe
  const px = cam.x * 0.25;
  render.sprite(texParede, mapa.largura / 2 + px - 6, mapa.altura / 2, mapa.largura + 12, mapa.altura + 2, {
    quadro: [0, 0, (mapa.largura + 12) * 64 / 1.5, (mapa.altura + 2) * 64 / 1.5], camada: -3, cor: "#6c7390",
  });
  mapa.desenhar(render, 0);

  render.sprite(texMetal, plataforma.x, plataforma.y, 2.4, 0.5, { camada: 1 });
  render.oclusor(plataforma.x, plataforma.y, 2.4, 0.5);
  for (const c of caixas) {
    render.sprite(texCaixote, c.x, c.y, 0.92, 0.92, { rot: c.angulo, camada: 1 });
    render.oclusor(c.x, c.y, 0.92, 0.92, c.angulo);
  }

  robot.desenhar(anim, tempoAnim, heroi.x, heroi.y - 0.69, { direcao: olhar, altura: ALTURA_QUADRO, camada: 2 });
  lanterna.x = heroi.x + (olhar === 0 ? 0.5 : -0.5);
  lanterna.y = heroi.y + 0.5;

  for (const t of tochas) {
    const tremer = Math.sin(jogo.tempo * 13 + t.fase) * 0.09 + Math.sin(jogo.tempo * 29 + t.fase * 2) * 0.06;
    t.luz.intensidade = 1.7 + tremer;
    render.retangulo(t.x, t.y, 0.12, 0.55, "#5a3b28", { camada: -1 });
    render.circulo(t.x, t.y + 0.38 + tremer * 0.2, 0.17 + tremer * 0.3, "#ff8a2a", { semLuz: true });
    render.circulo(t.x, t.y + 0.33, 0.09, "#ffe08a", { semLuz: true, camada: 1 });
  }
  for (const c of celulas) {
    if (!c.vivo) continue;
    render.sprite(render.branco, c.x, c.y + Math.sin(jogo.tempo * 3 + c.x) * 0.08, 0.85, 0.85, { material: matCelula, semLuz: true, camada: 1 });
  }
  render.sprite(render.branco, saida[0], saida[1] + 0.3, 1.5, 1.7, { material: matPortal, semLuz: true });
};

input.controlosTacteis({ alavanca: true, botoes: [{ nome: "saltar", icone: "saltar" }] });
recomecar();
menuPrincipal();
// para os testes automáticos (appbuilder_js)
window.__exemplo = { ui, jogar, heroi, caixas: () => caixas, celulas: () => celulas, recomecar, estado: () => ({ apanhadas, total, ganhou, anim }) };
jogo.iniciar();
