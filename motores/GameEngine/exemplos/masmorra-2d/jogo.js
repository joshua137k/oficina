// Exemplo das peças prontas em 2D: masmorra, gruta e labirinto gerados por semente, inimigos com A*,
// partículas, efeitos sonoros, tremor de câmara, temporizadores, minimapa e progresso guardado.
import { criarJogo, criarInterface, Mapa, Folha } from "./motor/index.js";
import {
  masmorra, caverna, labirinto, caminho, visivel, simplificar, criarAcaso, criarAgenda, criarTremor,
  criarMaquina, criarGuardados, criarEfeitos, Particulas2D, texturas,
} from "./motor/extras/index.js";

const jogo = await criarJogo({ modo: "2d", fisica: { gravidade: [0, 0] } });
const { render, input, fisica, recursos, som } = jogo;
await recursos.carregar({ folha: "recursos/robot.png", dados: "recursos/robot.json", normais: "recursos/robot_normais.png" });

const ui = await criarInterface({ jogo, nome: "masmorra", destaque: "#ffb02e", tinta: "#2a1700", estilo: "papel" });
const heroiFolha = new Folha(render, recursos.get("folha"), recursos.get("dados"), recursos.get("normais"));
const tex = (t) => render.textura(t.imagem, { normais: t.normais });
const parede = tex(texturas.pedra({ cor: [124, 116, 138] }));
const chao = tex(texturas.terra({ cor: [104, 86, 74], relevo: 0.6 }));

const sfx = criarEfeitos(som);
const agenda = criarAgenda();
const tremor = criarTremor();
const faiscas = new Particulas2D(render, { max: 500 });
const guardados = criarGuardados("masmorra");
input.mapa.novo = ["KeyN"];

render.fundo = "#07060c";
render.ambiente = [0.26, 0.24, 0.34];
render.efeito = `
vec4 efeito(vec2 uv){
  vec4 c = texture(uCena, uv);
  vec2 p = uv - 0.5;
  c.rgb *= 1.0 - dot(p, p) * 0.9;
  return c;
}`;

const TIPOS = [
  { nome: "Masmorra", gerar: (semente, nivel) => masmorra({ colunas: 46, filas: 34, semente, salas: 9 + Math.min(5, nivel), itens: 16, inimigos: Math.min(14, 3 + nivel) }) },
  { nome: "Gruta", gerar: (semente, nivel) => caverna({ colunas: 46, filas: 34, semente, itens: 16, inimigos: Math.min(14, 3 + nivel) }) },
  { nome: "Labirinto", gerar: (semente, nivel) => labirinto({ colunas: 9 + Math.min(6, nivel >> 1), filas: 7 + Math.min(4, nivel >> 1), semente, atalhos: 0.12, itens: 10, inimigos: Math.min(8, 1 + nivel) }) },
];

let emJogo = false;
let nivel = 1, variante = 0, moedas = 0, vidas = 3;
let dados, mapa, escala, corpos = [], itens = [], inimigos = [], tochas = [], tiros = [], saida, visto;
let invulneravel = 0, recarga = 0, relogio = 0;
const foco = { x: 0, y: 0 }; // onde a câmara está sem o tremor
const heroi = { corpo: null, direcao: [0, -1], tempo: 0, anda: false, passo: 0 };
const luzHeroi = render.luz({ x: 0, y: 0, cor: "#ffe3b8", intensidade: 1.35, raio: 10, altura: 2.2, sombra: true });
const luzSaida = render.luz({ x: 0, y: 0, cor: "#59f0ff", intensidade: 1.4, raio: 5, altura: 1.2, sombra: false });

const coracoes = ui.hud.vidas({ max: 3 });
const contaMoedas = ui.hud.contador({ icone: "moeda", valor: 0, cor: "#ffd23f" });
const contaNivel = ui.hud.contador({ icone: "mapa", valor: "", cor: "#9fb4ff" });
ui.hud.botao({ icone: "dado", titulo: "Outro mapa (N)", ao: () => outroMapa() });
ui.hud.botao({ icone: "pausa", titulo: "Pausa", ao: () => ui.pausar() });
const minimapa = document.createElement("canvas");
minimapa.id = "mapa";
const moldura = document.createElement("div");
moldura.className = "ui-moldura";
moldura.append(minimapa);
ui.hud.juntar(moldura, "cima-dir");

function hud() {
  coracoes.definir(vidas);
  contaMoedas.definir(moedas);
  contaNivel.definir(`Nível ${nivel}`, TIPOS[(nivel - 1) % 3].nome);
}
const semente = () => nivel * 1000 + variante;

function criarInimigo([x, y], sorte) {
  const i = {
    corpo: fisica.criar({ forma: "bola", pos: [x, y], raio: 0.3, travarRotacao: true, atrito: 0, densidade: 0.6 }),
    rota: [], ponto: 0, pensar: sorte.n() * 0.4, fase: sorte.n() * 6, velocidade: 1.9 + sorte.n() * 0.7 + Math.min(1, nivel * 0.08), vivo: true,
  };
  const casa = (px, py) => [Math.floor(px), Math.floor(py)];
  const irPara = (destino) => {
    const e = i.corpo.estado();
    const r = caminho(dados.livre, dados.colunas, dados.filas, casa(e.x, e.y), destino, { limite: 1500 });
    i.rota = r ? simplificar(dados.livre, r) : [];
    i.ponto = 1;
  };
  const andar = (v) => {
    const alvo = i.rota[i.ponto];
    if (!alvo) return i.corpo.velocidade(0, 0);
    const e = i.corpo.estado(), dx = alvo[0] + 0.5 - e.x, dy = alvo[1] + 0.5 - e.y, d = Math.hypot(dx, dy);
    if (d < 0.2) i.ponto++;
    else i.corpo.velocidade((dx / d) * v, (dy / d) * v);
  };
  const ve = () => {
    const e = i.corpo.estado(), h = heroi.corpo.estado();
    return Math.hypot(h.x - e.x, h.y - e.y) < 8 && visivel(dados.livre, casa(e.x, e.y), casa(h.x, h.y));
  };
  i.ia = criarMaquina({
    passear: {
      atualizar() {
        if (ve()) return i.ia.ir("perseguir");
        if (i.ponto >= i.rota.length && i.pensar <= 0) {
          const e = i.corpo.estado();
          const destino = [Math.floor(e.x) + sorte.inteiro(-5, 5), Math.floor(e.y) + sorte.inteiro(-5, 5)];
          irPara(destino);
          i.pensar = 0.8 + sorte.n();
        }
        andar(i.velocidade * 0.5);
      },
    },
    perseguir: {
      entrar() { i.pensar = 0; },
      atualizar() {
        if (i.pensar <= 0) {
          const h = heroi.corpo.estado();
          irPara(casa(h.x, h.y));
          i.pensar = 0.35;
        }
        // perdeu o herói de vista há um bocado e já chegou: desiste
        if (i.ia.tempo > 4 && !ve() && i.ponto >= i.rota.length) return i.ia.ir("passear");
        const e = i.corpo.estado(), h = heroi.corpo.estado();
        if (Math.hypot(h.x - e.x, h.y - e.y) < 1.2) {
          const d = Math.hypot(h.x - e.x, h.y - e.y) || 1;
          i.corpo.velocidade(((h.x - e.x) / d) * i.velocidade, ((h.y - e.y) / d) * i.velocidade);
        } else andar(i.velocidade);
      },
    },
  }, "passear");
  return i;
}

function carregarNivel() {
  for (const c of corpos) c.remover();
  for (const i of inimigos) i.corpo.remover();
  for (const t of tiros) t.corpo.remover();
  for (const t of tochas) render.removerLuz(t.luz);
  heroi.corpo?.remover();
  agenda.limpar();

  const tipo = TIPOS[(nivel - 1) % 3];
  dados = tipo.gerar(semente(), nivel);
  const bloco = { textura: parede, solido: true, sombra: true };
  const piso = { textura: chao, cor: "#c8c0c8" };
  mapa = new Mapa({ linhas: dados.linhas, mosaicos: { "#": bloco, ".": piso, P: piso, S: piso, o: piso, E: piso } });
  corpos = mapa.criarFisica(fisica, { atrito: 0 });
  escala = tipo.nome === "Labirinto" ? 11 : 13;

  const sorte = criarAcaso(semente());
  const [ix, iy] = mapa.centro(...dados.inicio);
  heroi.corpo = fisica.criar({ forma: "bola", pos: [ix, iy], raio: 0.32, travarRotacao: true, atrito: 0, densidade: 2 });
  saida = mapa.centro(...dados.fim);
  luzSaida.x = saida[0];
  luzSaida.y = saida[1];
  itens = mapa.marcas("o").map(([x, y]) => ({ x, y, fase: sorte.n() * 6 }));
  inimigos = mapa.marcas("E").map((p) => criarInimigo(p, sorte));
  tiros = [];
  // tochas em casas de chão com parede por cima, afastadas umas das outras
  tochas = [];
  const candidatas = [];
  for (let f = 1; f < dados.filas - 1; f++)
    for (let c = 1; c < dados.colunas - 1; c++) if (dados.livre(c, f) && !dados.livre(c, f + 1)) candidatas.push([c + 0.5, f + 0.7]);
  for (const [x, y] of sorte.baralhar(candidatas)) {
    if (tochas.length >= 14) break;
    if (tochas.some((t) => Math.hypot(t.x - x, t.y - y) < 7)) continue;
    tochas.push({ x, y, fase: sorte.n() * 6, luz: render.luz({ x, y, cor: "#ff8c3a", intensidade: 1.1, raio: 4.5, altura: 1, sombra: false }) });
  }
  visto = new Uint8Array(dados.colunas * dados.filas);
  minimapa.width = dados.colunas * 3;
  minimapa.height = dados.filas * 3;
  foco.x = ix;
  foco.y = iy;
  heroi.empurrao = null;
  invulneravel = 1;
  hud();
}

function proximo() {
  sfx.vitoria();
  nivel++;
  const recorde = guardados.ler("recorde", { nivel: 1, moedas: 0 });
  guardados.escrever("recorde", { nivel: Math.max(recorde.nivel, nivel), moedas: Math.max(recorde.moedas, moedas) });
  carregarNivel();
  ui.anuncio(`Nível ${nivel}`, TIPOS[(nivel - 1) % 3].nome);
}

function outroMapa() {
  variante++;
  carregarNivel();
}

// ---------- menus ----------
const COMANDOS = [[["W", "A", "S", "D"], "andar (ou setas)"], [["Espaço", "E"], "disparar"], ["N", "outro mapa"], ["Esc", "pausa"]];

function novaTentativa() {
  vidas = 3;
  moedas = 0;
  nivel = 1;
  carregarNivel();
}

function jogar() {
  ui.transicao(() => {
    novaTentativa();
    emJogo = true;
    ui.fechar();
    ui.anuncio("Nível 1", "Procura o portal azul");
    ui.hud.dica([[["W", "A", "S", "D"], "andar"], ["Espaço", "disparar"], ["Esc", "pausa"]]);
  });
}

function menuPrincipal() {
  emJogo = false;
  const recorde = guardados.ler("recorde");
  ui.titulo({
    titulo: "Masmorra", realce: "do Robô",
    subtitulo: "Mapas gerados na hora. Chega o mais fundo que conseguires.",
    pausar: true, // os inimigos não atacam enquanto o menu está aberto
    botoes: [
      { texto: "Jogar", icone: "jogar", principal: true, ao: jogar },
      !ui.toque && { texto: "Comandos", icone: "info", ao: () => ui.ajuda(COMANDOS) },
      { texto: "Definições", icone: "definicoes", ao: () => ui.definicoes() },
    ],
    rodape: recorde ? `Recorde: nível ${recorde.nivel}, ${recorde.moedas} moedas` : "Ainda sem recorde",
  });
}

function derrota() {
  emJogo = false;
  ui.resultado({
    titulo: "Ficaste sem vidas", simbolo: "coracao", pausar: true,
    dados: [["Nível", nivel], ["Moedas", moedas]],
    botoes: [
      { texto: "Tentar outra vez", icone: "repetir", principal: true, ao: jogar },
      { texto: "Menu principal", icone: "casa", ao: () => ui.transicao(() => { novaTentativa(); menuPrincipal(); }) },
    ],
  });
}

ui.ligarPausa({
  pode: () => emJogo,
  comandos: COMANDOS,
  botoes: () => [
    { texto: "Outro mapa", icone: "dado", ao: () => { ui.fechar(); outroMapa(); } },
    { texto: "Menu principal", icone: "casa", ao: () => ui.transicao(menuPrincipal) },
  ],
});

function magoar(i) {
  vidas--;
  invulneravel = 1.2;
  sfx.dano();
  tremor.bater(0.35);
  const h = heroi.corpo.estado(), e = i.corpo.estado(), d = Math.hypot(h.x - e.x, h.y - e.y) || 1;
  heroi.empurrao = { x: ((h.x - e.x) / d) * 9, y: ((h.y - e.y) / d) * 9, resta: 0.15 };
  if (vidas <= 0) {
    sfx.derrota();
    hud();
    derrota();
    return;
  }
  hud();
}

function disparar() {
  const e = heroi.corpo.estado(), [dx, dy] = heroi.direcao;
  const corpo = fisica.criar({ forma: "bola", pos: [e.x + dx * 0.5, e.y + dy * 0.5], raio: 0.1, sensor: true, travarRotacao: true });
  corpo.velocidade(dx * 13, dy * 13);
  tiros.push({ corpo, vida: 0.8 });
  sfx.laser();
  recarga = 0.25;
}

jogo.atualizar = (dt) => {
  agenda.atualizar(dt);
  faiscas.atualizar(dt);
  invulneravel -= dt;
  recarga -= dt;
  if (input.premido("novo")) return outroMapa();

  // herói
  let x = input.eixo("x"), y = input.eixo("y");
  const l = Math.hypot(x, y);
  heroi.anda = l > 0.15;
  if (heroi.anda) {
    heroi.direcao = [x / l, y / l];
    heroi.tempo += dt * Math.min(1, l);
    heroi.passo -= dt;
    if (heroi.passo <= 0) { sfx.passo({ volume: 0.5 }); heroi.passo = 0.32; }
  } else heroi.tempo += dt;
  const v = heroi.anda ? (4.6 * Math.min(1, l)) / l : 0;
  if (heroi.empurrao?.resta > 0) {
    heroi.empurrao.resta -= dt;
    heroi.corpo.velocidade(heroi.empurrao.x, heroi.empurrao.y);
  } else heroi.corpo.velocidade(x * v, y * v);
  if ((input.premido("saltar") || input.premido("acao")) && recarga <= 0) disparar();

  const h = heroi.corpo.estado();
  // moedas
  for (let i = itens.length - 1; i >= 0; i--) {
    const m = itens[i];
    if (Math.hypot(m.x - h.x, m.y - h.y) > 0.55) continue;
    itens.splice(i, 1);
    moedas++;
    sfx.moeda();
    faiscas.emitir(m.x, m.y, 14, { cor: ["#ffd75a", "#fff1b0"], velocidade: [1, 3.5], vida: [0.25, 0.6], atrito: 4 });
    hud();
  }
  // tiros
  for (let i = tiros.length - 1; i >= 0; i--) {
    const t = tiros[i], e = t.corpo.estado();
    t.vida -= dt;
    const alvo = inimigos.find((q) => { const p = q.corpo.estado(); return Math.hypot(p.x - e.x, p.y - e.y) < 0.45; });
    const naParede = !dados.livre(Math.floor(e.x), Math.floor(e.y));
    if (alvo) {
      const p = alvo.corpo.estado();
      alvo.vivo = false;
      alvo.corpo.remover();
      inimigos.splice(inimigos.indexOf(alvo), 1);
      sfx.explosao({ volume: 0.7 });
      tremor.bater(0.18);
      faiscas.emitir(p.x, p.y, 40, { cor: ["#ff5252", "#ff9a3d", "#ffd36b"], velocidade: [1.5, 7], vida: [0.3, 0.8], tamanho: [0.06, 0.16], atrito: 3.5 });
    }
    if (alvo || naParede || t.vida <= 0) {
      if (naParede) faiscas.emitir(e.x, e.y, 8, { cor: "#9fe8ff", velocidade: [1, 3], vida: [0.1, 0.3], atrito: 5 });
      t.corpo.remover();
      tiros.splice(i, 1);
    }
  }
  // inimigos
  for (const i of inimigos) {
    i.pensar -= dt;
    i.ia.atualizar(dt);
    const e = i.corpo.estado();
    if (invulneravel <= 0 && Math.hypot(e.x - h.x, e.y - h.y) < 0.68) return magoar(i);
  }
  if (Math.hypot(saida[0] - h.x, saida[1] - h.y) < 0.6) proximo();
};

function desenharMinimapa() {
  const c = minimapa, g = c.getContext("2d"), { colunas, filas } = dados;
  const hx = Math.floor(heroi.corpo.x), hy = Math.floor(heroi.corpo.y);
  for (let f = hy - 6; f <= hy + 6; f++)
    for (let k = hx - 6; k <= hx + 6; k++)
      if (k >= 0 && f >= 0 && k < colunas && f < filas && (k - hx) ** 2 + (f - hy) ** 2 <= 36) visto[f * colunas + k] = 1;
  g.clearRect(0, 0, c.width, c.height);
  const ponto = (x, y, cor, t = 3) => { g.fillStyle = cor; g.fillRect(Math.floor(x) * 3 - (t - 3) / 2, (filas - 1 - Math.floor(y)) * 3 - (t - 3) / 2, t, t); };
  for (let f = 0; f < filas; f++)
    for (let k = 0; k < colunas; k++) if (visto[f * colunas + k]) ponto(k, f, dados.livre(k, f) ? "#8d86a8" : "#3a3550");
  if (visto[dados.fim[1] * colunas + dados.fim[0]]) ponto(dados.fim[0], dados.fim[1], "#59f0ff", 5);
  ponto(heroi.corpo.x, heroi.corpo.y, "#ffb02e", 5);
}

jogo.desenhar = (dt) => {
  const cam = render.camara, t = jogo.tempo, k = 1 - Math.exp(-dt * 7);
  // num telemóvel o ecrã é pequeno: aproxima um pouco
  cam.altura = escala * (navigator.maxTouchPoints > 0 ? 0.82 : 1);
  foco.x += (heroi.corpo.x - foco.x) * k;
  foco.y += (heroi.corpo.y - foco.y) * k;
  const [dx, dy] = tremor.atualizar(dt);
  cam.x = foco.x + dx;
  cam.y = foco.y + dy;

  mapa.desenhar(render, 0);
  for (const toc of tochas) {
    toc.luz.intensidade = 1.05 + Math.sin(t * 9 + toc.fase) * 0.12 + Math.sin(t * 23 + toc.fase * 2) * 0.07;
    render.retangulo(toc.x, toc.y - 0.12, 0.1, 0.35, "#6b4326", { camada: 1, semLuz: true });
    render.circulo(toc.x, toc.y + 0.12 + Math.sin(t * 11 + toc.fase) * 0.02, 0.13, "#ffb347", { camada: 1, semLuz: true });
  }
  for (const m of itens) {
    const largura = Math.abs(Math.cos(t * 3 + m.fase)) * 0.3 + 0.05;
    render.sprite(render.disco, m.x, m.y + Math.sin(t * 3 + m.fase) * 0.05, largura, 0.34, { cor: "#ffd23f", camada: 2, semLuz: true });
  }
  // saída
  for (let i = 3; i >= 1; i--) render.circulo(saida[0], saida[1], (0.16 + i * 0.1) * (1 + Math.sin(t * 4 + i) * 0.08), i % 2 ? "#2bd6f0" : "#0b4a63", { camada: 1, semLuz: true });
  // inimigos
  for (const i of inimigos) {
    const c = i.corpo, pulo = Math.sin(t * 8 + i.fase) * 0.05, zangado = i.ia.estado === "perseguir";
    render.sprite(render.disco, c.x, c.y + pulo * 0.4, 0.72 + pulo, 0.66 - pulo, { cor: zangado ? "#e0413f" : "#a3456f", camada: 3 });
    const h = heroi.corpo, d = Math.hypot(h.x - c.x, h.y - c.y) || 1, ox = ((h.x - c.x) / d) * 0.05, oy = ((h.y - c.y) / d) * 0.05;
    for (const lado of [-0.12, 0.12]) {
      render.circulo(c.x + lado, c.y + 0.08 + pulo, 0.08, "#ffffff", { camada: 4, semLuz: true });
      render.circulo(c.x + lado + ox, c.y + 0.08 + pulo + oy, 0.04, "#120a10", { camada: 4, semLuz: true });
    }
  }
  // herói
  const c = heroi.corpo;
  const pisca = invulneravel > 0 && Math.floor(t * 14) % 2 === 0;
  if (!pisca) heroiFolha.desenhar(heroi.anda ? "andar" : "parado", heroi.tempo, c.x, c.y - 0.28, { direcao: heroi.direcao, altura: 1.35, camada: 4 });
  for (const tiro of tiros) {
    render.circulo(tiro.corpo.x, tiro.corpo.y, 0.22, "#1d7fa8", { camada: 5, semLuz: true });
    render.circulo(tiro.corpo.x, tiro.corpo.y, 0.11, "#d8fbff", { camada: 6, semLuz: true });
  }
  faiscas.desenhar(7);

  luzHeroi.x = c.x;
  luzHeroi.y = c.y + 0.2;
  luzSaida.intensidade = 1.3 + Math.sin(t * 4) * 0.3;
  relogio += dt;
  if (relogio > 0.25) {
    relogio = 0;
    desenharMinimapa();
  }
};

input.controlosTacteis({ alavanca: true, botoes: [{ nome: "acao", icone: "disparar" }] });
carregarNivel();
menuPrincipal();

// para os testes automáticos (appbuilder_js)
window.__exemplo = {
  ui, jogar, derrota, heroi, dados: () => dados, itens: () => itens, inimigos: () => inimigos, outroMapa, proximo,
  rota: () => { const e = heroi.corpo.estado(); return caminho(dados.livre, dados.colunas, dados.filas, [Math.floor(e.x), Math.floor(e.y)], dados.fim); },
  estado: () => ({ nivel, moedas, vidas, tiros: tiros.length, particulas: faiscas.vivas, semente: semente() }),
  deus: () => { invulneravel = 1e9; },
};
jogo.iniciar();
