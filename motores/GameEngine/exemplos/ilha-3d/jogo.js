// Exemplo das peças prontas em 3D: ilha gerada por semente (terreno com colisão, árvores, pedras, mar),
// ciclo do dia, partículas, efeitos sonoros e progresso guardado.
import { criarJogo, criarInterface } from "./motor/index.js";
import { criarTerreno, criarAcaso, criarAgenda, criarGuardados, criarEfeitos, Particulas3D, lerpCor } from "./motor/extras/index.js";

const jogo = await criarJogo({ modo: "3d" });
const { render, input, fisica, recursos, som } = jogo;
await recursos.carregar({ robot: "recursos/robot.glb" });

const ui = await criarInterface({ jogo, nome: "ilha", destaque: "#ff7ac8", tinta: "#2b0019", estilo: "bolha" });
const sfx = criarEfeitos(som);
const agenda = criarAgenda();
const guardados = criarGuardados("ilha");
input.mapa.rodarEsq = ["KeyQ", "pad4"];
input.mapa.rodarDir = ["KeyE", "pad5"];
input.mapa.novo = ["KeyN"];
input.mapa.hora = ["KeyT"];

// ---------- malhas e materiais ----------
const tronco = render.malha.cilindro(0.16, 1.2, 6, 0.11);
const copa = render.malha.cilindro(1, 1.6, 7, 0);
const cubo = render.malha.caixa(1, 1, 1);
const calhau = render.malha.esfera(0.5, 6);
const mar = render.malha.plano(260, 260, 90);

const matTerreno = render.material({ brilho: 0 });
const matTronco = render.material({ cor: "#7a5535", brilho: 0 });
const matCopa = render.material({
  brilho: 0,
  // as copas abanam: o deslocamento cresce com a altura e depende de onde está a árvore
  vertice: `
void vertice(inout vec3 pos, inout vec3 normal){
  float f = iPos.x * 0.7 + iPos.z * 0.5 + uTempo * 1.6;
  pos.x += sin(f) * 0.07 * (pos.y + 0.8);
  pos.z += cos(f * 0.8) * 0.05 * (pos.y + 0.8);
}`,
});
const matPedra = render.material({ cor: "#8b8680", brilho: 0.05 });
const matCristal = render.material({
  cor: "#ff5fd2",
  brilho: 0.9,
  superficie: "void superficie(inout Superficie s){ s.emissivo = s.cor * (0.45 + 0.35 * sin(uTempo * 4.0 + vMundo.x)); }",
});
const matMar = render.material({
  cor: "#2d8fc4",
  brilho: 0.75,
  transparente: true,
  vertice: `
void vertice(inout vec3 pos, inout vec3 normal){
  float a = pos.x * 0.55 + uTempo * 1.3, b = pos.z * 0.42 - uTempo * 1.0;
  pos.y += (sin(a) + sin(b)) * 0.09;
  normal = normalize(vec3(-cos(a) * 0.05, 1.0, -cos(b) * 0.038));
}`,
  superficie: "void superficie(inout Superficie s){ s.alfa = 0.78; }",
});

// ---------- hora do dia ----------
const HORAS = [
  { nome: "Manhã", ceu: "#ffc9a3", amb: "#9aa6cc", chao: "#4a3d38", sol: "#ffd2a1", forca: 0.85, dir: [-0.8, -0.55, -0.25] },
  { nome: "Meio-dia", ceu: "#9fd0f5", amb: "#a9c4e8", chao: "#5a5040", sol: "#fff4e0", forca: 1.05, dir: [-0.35, -1, -0.3] },
  { nome: "Entardecer", ceu: "#f28a6a", amb: "#8d7fa8", chao: "#42303a", sol: "#ff9a5c", forca: 0.8, dir: [0.85, -0.42, -0.2] },
  { nome: "Noite", ceu: "#141c3a", amb: "#3d4a7c", chao: "#14121c", sol: "#8fa8ff", forca: 0.28, dir: [0.4, -0.8, -0.45] },
];
const luzes = { ...HORAS[1], dir: [...HORAS[1].dir] };
let hora = 1;
function mudarHora(i, segundos = 1.5) {
  hora = i % HORAS.length;
  const de = { ...luzes, dir: [...luzes.dir] }, para = HORAS[hora], passo = { k: 0 };
  agenda.animar(passo, { k: 1 }, segundos);
  const seguir = agenda.cada(1 / 60, () => {
    const k = passo.k;
    for (const nome of ["ceu", "amb", "chao", "sol"]) luzes[nome] = lerpCor(de[nome], para[nome], k);
    luzes.forca = de.forca + (para.forca - de.forca) * k;
    luzes.dir = de.dir.map((v, n) => v + (para.dir[n] - v) * k);
    if (k >= 1) seguir();
  });
  if (terreno) hud();
}
function aplicarLuz() {
  render.fundo = luzes.ceu;
  render.nevoa = { perto: 30, longe: 90 };
  render.ambiente = { ceu: luzes.amb, chao: luzes.chao };
  render.sol = { direcao: luzes.dir, cor: luzes.sol, intensidade: luzes.forca, sombra: true, area: 34, centro: null };
}

// ---------- ilha ----------
let semente = guardados.ler("ilha", 1);
let terreno, po, heroi, modelo, lampada, cristais = [], apanhados = 0, total = 0, inicio = [0, 3, 0];
let vy = 0, noAr = 0, rumo = Math.PI, camAng = 0, inicioTempo = 0, feita = false;
let emJogo = false, volta = 0;
const contaCristais = ui.hud.contador({ icone: "cristal", valor: 0, cor: "#ff5fd2" });
const contaIlha = ui.hud.contador({ icone: "mapa", valor: "", cor: "#7fe3a0" });
const contaHora = ui.hud.contador({ icone: "sol", valor: "", cor: "#ffd35c" });
const hud = () => {
  contaCristais.definir(`${apanhados}/${total}`);
  contaIlha.definir(`Ilha ${semente}`);
  contaHora.definir(HORAS[hora].nome);
};
ui.hud.botao({ icone: "sol", titulo: "Mudar a hora (T)", ao: () => mudarHora(hora + 1) });
ui.hud.botao({ icone: "dado", titulo: "Outra ilha (N)", ao: () => outraIlha() });
ui.hud.botao({ icone: "pausa", titulo: "Pausa", ao: () => ui.pausar() });

function criarIlha() {
  render.limpar();
  fisica.limpar();
  agenda.limpar();
  // uma mudança de hora a meio fica logo concluída
  Object.assign(luzes, HORAS[hora], { dir: [...HORAS[hora].dir] });
  const sorte = criarAcaso(semente);

  terreno = criarTerreno({ tamanho: 90, divisoes: 90, semente, altura: 9, escala: 26 });
  render.criar(terreno.malha, matTerreno);
  fisica.criarMalha(terreno.colisao);
  render.criar(mar, matMar, { sombra: false });

  // início: o ponto plano mais perto do centro
  const planos = terreno.pontos(120, { minAltura: 0.5, maxAltura: 3.5, maxInclinacao: 0.12, distancia: 3, semente: semente + "-inicio" });
  const [sx, sy, sz] = planos.reduce((a, b) => (Math.hypot(b[0], b[2]) < Math.hypot(a[0], a[2]) ? b : a), planos[0] ?? [0, 4, 0]);
  inicio = [sx, sy + 1.2, sz];

  const verdes = ["#2f7a3a", "#3e8f3f", "#58a344", "#2a6a46"];
  for (const [x, y, z] of terreno.pontos(190, { minAltura: 0.9, maxAltura: 6, maxInclinacao: 0.22, distancia: 2.1 })) {
    if (Math.hypot(x - sx, z - sz) < 4.5) continue; // clareira à volta do início
    const k = sorte.entre(0.7, 1.35), cor = sorte.escolher(verdes);
    render.criar(tronco, matTronco, { pos: [x, y + 0.55 * k, z], escala: k });
    render.criar(copa, matCopa, { pos: [x, y + 1.7 * k, z], escala: k, cor });
    render.criar(copa, matCopa, { pos: [x, y + 2.45 * k, z], escala: k * 0.7, cor, rot: [0, sorte.n() * 6, 0] });
    fisica.criar({ tipo: "fixo", forma: "cilindro", pos: [x, y + 0.6 * k, z], raio: 0.2 * k, altura: 1.3 * k });
  }
  for (const [x, y, z] of terreno.pontos(80, { minAltura: -0.2, maxInclinacao: 0.5, distancia: 2.5, semente: semente + "-pedras" })) {
    const t = [sorte.entre(0.5, 1.5), sorte.entre(0.35, 0.9), sorte.entre(0.5, 1.5)];
    render.criar(calhau, matPedra, { pos: [x, y + t[1] * 0.12, z], escala: t, rot: [sorte.entre(-0.3, 0.3), sorte.n() * 6, sorte.entre(-0.3, 0.3)] });
    if (t[1] > 0.55) fisica.criar({ tipo: "fixo", forma: "bola", pos: [x, y, z], raio: Math.min(t[0], t[2]) * 0.4 });
  }

  lampada = render.luz({ tipo: "ponto", pos: [sx, sy + 3, sz], cor: "#ffd9a0", intensidade: 0, alcance: 11 });

  po = new Particulas3D(render, { max: 220 });
  apanhados = 0;
  feita = false;
  cristais = terreno.pontos(10, { minAltura: 0.6, maxInclinacao: 0.25, distancia: 13, semente: semente + "-cristais" }).map(([x, y, z]) => {
    const pos = [x, y + 0.9, z];
    const obj = render.criar(cubo, matCristal, { pos, escala: [0.35, 0.6, 0.35] });
    return { pos, obj, vivo: true };
  });
  total = cristais.length;

  heroi = fisica.criar({ tipo: "cinematico", forma: "capsula", pos: inicio, raio: 0.36, altura: 1.8 });
  modelo = render.modelo(recursos.get("robot"));
  modelo.seguir(heroi, { deslocamento: [0, -0.91, 0] });
  modelo.tocar("parado");
  vy = 0;
  inicioTempo = jogo.tempo;
  render.camara.alvo = [...inicio];
  guardados.escrever("ilha", semente);
  aplicarLuz();
  hud();
}
function outraIlha() {
  semente++;
  criarIlha();
  if (emJogo) ui.anuncio(`Ilha ${semente}`, `${total} cristais para apanhar`);
}

// ---------- menus ----------
const COMANDOS = [[["W", "A", "S", "D"], "andar (ou setas)"], ["Espaço", "saltar"], [["Q", "E"], "rodar a câmara"], ["N", "outra ilha"], ["T", "mudar a hora"], ["Esc", "pausa"]];

function jogar() {
  ui.transicao(() => {
    emJogo = true;
    inicioTempo = jogo.tempo;
    ui.fechar();
    ui.anuncio(`Ilha ${semente}`, `${total} cristais para apanhar`);
    ui.hud.dica([[["W", "A", "S", "D"], "andar"], ["Espaço", "saltar"], [["Q", "E"], "rodar"], ["Esc", "pausa"]]);
  });
}

function menuPrincipal() {
  emJogo = false;
  ui.titulo({
    titulo: "Ilhas", realce: "de Cristal",
    subtitulo: "Cada ilha é gerada na hora. Apanha todos os cristais.",
    botoes: [
      { texto: `Explorar a ilha ${semente}`, icone: "jogar", principal: true, ao: jogar },
      { texto: "Outra ilha", icone: "dado", ao: () => ui.transicao(() => { semente++; criarIlha(); menuPrincipal(); }) },
      !ui.toque && { texto: "Comandos", icone: "info", ao: () => ui.ajuda(COMANDOS) },
      { texto: "Definições", icone: "definicoes", ao: () => ui.definicoes() },
    ],
  });
}

ui.ligarPausa({
  pode: () => emJogo,
  comandos: COMANDOS,
  botoes: () => [
    { texto: "Outra ilha", icone: "dado", ao: () => { ui.fechar(); outraIlha(); } },
    { texto: "Menu principal", icone: "casa", ao: () => ui.transicao(menuPrincipal) },
  ],
});

function apanhar(c) {
  c.vivo = false;
  c.obj.remover();
  apanhados++;
  sfx.apanhar();
  po.emitir(c.pos, 45, { cor: ["#ff5fd2", "#ffd1f2", "#8f7bff"], velocidade: [2, 6], gravidade: -9, vida: [0.4, 1], tamanho: [0.08, 0.2] });
  hud();
  if (apanhados === total && !feita) {
    feita = true;
    const tempo = jogo.tempo - inicioTempo, recorde = guardados.ler(`tempo-${semente}`);
    if (!recorde || tempo < recorde) guardados.escrever(`tempo-${semente}`, tempo);
    sfx.vitoria();
    ui.resultado({
      titulo: "Ilha completa!",
      subtitulo: !recorde || tempo < recorde ? "Novo recorde" : "",
      dados: [["Tempo", tempo.toFixed(0) + " s"], ["Melhor", Math.min(tempo, recorde || tempo).toFixed(0) + " s"]],
      botoes: [
        { texto: "Ilha seguinte", icone: "jogar", principal: true, ao: () => ui.transicao(() => { ui.fechar(); outraIlha(); }) },
        { texto: "Continuar a explorar", icone: "mapa", ao: () => ui.fechar() },
        { texto: "Menu principal", icone: "casa", ao: () => ui.transicao(() => { semente++; criarIlha(); menuPrincipal(); }) },
      ],
    });
  }
}

jogo.atualizar = (dt) => {
  agenda.atualizar(dt);
  po.atualizar(dt);
  if (input.premido("novo")) return outraIlha();
  if (input.premido("hora")) mudarHora(hora + 1);
  camAng += (input.botao("rodarDir") - input.botao("rodarEsq")) * dt * 1.8;

  const x = input.eixo("x"), y = input.eixo("y");
  const forca = Math.min(1, Math.hypot(x, y));
  // o movimento é relativo à câmara
  const c = Math.cos(camAng), s = Math.sin(camAng);
  let mx = x * c - y * s, mz = -x * s - y * c;
  const l = Math.hypot(mx, mz) || 1;
  mx /= l;
  mz /= l;
  if (forca > 0) {
    const alvo = Math.atan2(mx, mz);
    rumo += Math.atan2(Math.sin(alvo - rumo), Math.cos(alvo - rumo)) * Math.min(1, dt * 12);
  }
  const e = heroi.estado();
  // não entra no mar fundo
  const fundo = terreno.alturaEm(e.x + mx * 0.6, e.z + mz * 0.6) < -0.55;
  const v = fundo ? 0 : 5.5 * forca * dt;
  vy = Math.max(-20, vy - 22 * dt);
  if (heroi.noChao && vy < 0) vy = -4;
  if (heroi.noChao && input.premido("saltar")) { vy = 8.5; sfx.salto(); }
  heroi.mover(mx * v, vy * dt, mz * v);
  modelo.rodar(0, rumo, 0);
  noAr = heroi.noChao ? 0 : noAr + dt;
  if (noAr > 0.15) modelo.tocar("saltar", { ciclo: false });
  else if (forca > 0.1 && !fundo) modelo.tocar("andar", { velocidade: Math.max(0.5, forca) * 1.2 });
  else modelo.tocar("parado");
  if (e.y < -8) heroi.teleportar(...inicio);

  for (const q of cristais) if (q.vivo && Math.hypot(q.pos[0] - e.x, q.pos[1] - e.y, q.pos[2] - e.z) < 1.1) apanhar(q);
};

jogo.desenhar = (dt) => {
  aplicarLuz();
  const cam = render.camara, k = 1 - Math.exp(-dt * 6);
  cam.fov = 52;
  cam.alvo[0] += (heroi.x - cam.alvo[0]) * k;
  cam.alvo[1] += (heroi.y + 0.6 - cam.alvo[1]) * k;
  cam.alvo[2] += (heroi.z - cam.alvo[2]) * k;
  const noMenu = !emJogo && ui.ecraAtual && ui.ecraAtual !== "resultado";
  // no menu vê-se a ilha mais de longe
  const longe = Math.max(1, 1.5 / (jogo.canvas.width / jogo.canvas.height)) * (noMenu ? 2.2 : 1);
  if (noMenu) camAng = (volta += dt * 0.15); // roda devagar à volta do robô
  cam.pos[0] = cam.alvo[0] + Math.sin(camAng) * 10 * longe;
  cam.pos[2] = cam.alvo[2] + Math.cos(camAng) * 10 * longe;
  // nunca dentro da montanha
  cam.pos[1] = Math.max(cam.alvo[1] + 6.5 * longe, terreno.alturaEm(cam.pos[0], cam.pos[2]) + 3);

  for (const q of cristais) {
    if (!q.vivo) continue;
    q.obj.pos(q.pos[0], q.pos[1] + Math.sin(jogo.tempo * 2.5 + q.pos[2]) * 0.15, q.pos[2]);
    q.obj.rodar(0.6, jogo.tempo * 1.8 + q.pos[0], 0.6);
  }
  po.desenhar();
  // à noite o robô leva uma lanterna
  lampada.pos[0] = heroi.x;
  lampada.pos[1] = heroi.y + 2.2;
  lampada.pos[2] = heroi.z;
  lampada.intensidade = Math.max(0, 0.7 - luzes.forca) * 3.5;

};

input.controlosTacteis({ alavanca: true, botoes: [{ nome: "saltar", icone: "saltar" }, { nome: "rodarDir", icone: "rodar" }] });
criarIlha();
menuPrincipal();

// para os testes automáticos (appbuilder_js)
window.__exemplo = {
  ui, jogar, heroi: () => heroi, terreno: () => terreno, cristais: () => cristais, particulas: () => po, outraIlha, mudarHora,
  estado: () => ({ semente, apanhados, total, hora, rumo, noChao: heroi.noChao, animacao: modelo.animacao }),
};
jogo.iniciar();
