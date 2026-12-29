// Mundo de blocos: geração procedural em Rust, nós e sinais, e multijogador por WebSocket.
// Servidor para jogar com outros:  node ferramentas/servidor.mjs   (na pasta do motor)
import { criarJogo, criarInterface } from "./motor/index.js";
import { cubo as iconeCubo } from "./motor/ui/icones.js";
import { Area, Arvore, No, Sinal, Temporizador } from "./motor/nos/index.js";
import { Multijogador, criarSuavizador } from "./motor/net/index.js";
import { ALTURA_VOXEL, BLOCO, BLOCOS, CORES_BLOCO, NIVEL_DO_MAR, criarMundoVoxel } from "./motor/voxel/index.js";
import { Particulas3D, criarAcaso, criarEfeitos, criarGuardados, lerpCor, semear } from "./motor/extras/index.js";

const toque = navigator.maxTouchPoints > 0;
document.body.classList.toggle("toque", toque);

const guardados = criarGuardados("voxel");
// o que está escrito nos menus (fica guardado)
const menu = { semente: "oficina", modo: "natural", servidor: "ws://127.0.0.1:8123", sala: "sala1", nome: "jogador" + Math.floor(Math.random() * 90 + 10), ...guardados.ler("menu", {}) };

const jogo = await criarJogo({ modo: "3d", fisica: false, maxDpr: toque ? 1.2 : 1.5 });
const { render, input } = jogo;
const ui = await criarInterface({ jogo, nome: "voxel", destaque: "#8be36a", tinta: "#0d2403", estilo: "arcada" });
const sfx = criarEfeitos(jogo.som);
const arvore = new Arvore();

const BARRA = ["relva", "terra", "pedra", "tabuas", "tijolo", "vidro", "tronco", "folhas", "luz"].map((n) => BLOCO[n]);
const HORAS = [
  { nome: "dia", ceu: "#8cc4f2", ambienteCeu: "#b8d4f4", ambienteChao: "#6a5c4c", sol: "#fff1d6", forca: 0.85, direcao: [-0.45, -1, -0.3] },
  { nome: "tarde", ceu: "#f0a070", ambienteCeu: "#c89890", ambienteChao: "#4a3838", sol: "#ffb066", forca: 0.8, direcao: [-1, -0.45, -0.2] },
  { nome: "noite", ceu: "#0a1230", ambienteCeu: "#2c3a66", ambienteChao: "#141420", sol: "#8aa8e8", forca: 0.18, direcao: [0.4, -1, 0.3] },
];

let mundo = null, jogador = null, rede = null, po = null, opcoes = null;
let hora = 0, bloco = 0, apanhadas = 0;
const lampadas = new Map(); // "x,y,z" -> luz
const remotos = new Map();  // id -> JogadorRemoto
const gemasIdas = new Set(); // índices das gemas apanhadas na sala

const aviso = (texto, opcoes) => ui.aviso(texto, opcoes);

// ---------- jogador ----------

class Jogador extends No {
  constructor(pos) {
    super("jogador");
    this.pos = { x: pos[0], y: pos[1], z: pos[2] };
    this.inicio = [...pos];
    this.anterior = { ...this.pos };
    this.yaw = 0;
    this.pitch = -0.15;
    this.vy = 0;
    this.voa = false;
    this.noChao = false;
    this.naAgua = false;
    this.espera = 0;
    this.golpe = 0;
    this.moveu = new Sinal("moveu");
  }
  get x() { return this.pos.x; }
  get y() { return this.pos.y; }
  get z() { return this.pos.z; }

  entrar() {
    // área para apanhar as gemas: está na camada 1 e não deteta nada
    this.juntar(new Area("corpo", { y: 0.9, raio: 0.7, camada: 1, mascara: 0 }));
    this.mao = render.criar(render.malha.caixa(1, 1, 1), render.material({ brilho: 0.1 }), { escala: 0.14, sombra: false });
    this.alvo = render.criar(render.malha.caixa(1.01, 1.01, 1.01), render.material({ cor: "#ffffff", transparente: true, emissivo: 0.5 }), { sombra: false });
    this.alvo.cor("#ffffff", 0.18);
    this.alvo.visivel = false;
    this.pintarMao();
  }
  sair() { this.mao.remover(); this.alvo.remover(); }
  pintarMao() { this.mao.cor(CORES_BLOCO[BARRA[bloco]]); }

  olho() { return [this.pos.x, this.pos.y + 1.62, this.pos.z]; }
  direcao() {
    const c = Math.cos(this.pitch);
    return [-Math.sin(this.yaw) * c, Math.sin(this.pitch), -Math.cos(this.yaw) * c];
  }

  olhar(dx, dy) {
    this.yaw -= dx;
    this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch - dy));
  }

  atualizar(dt) {
    if (input.rato.preso) this.olhar(input.rato.dx * 0.0024, input.rato.dy * 0.0024);
    this.olhar(input.olharX * 2.4 * dt || 0, -input.olharY * 1.8 * dt || 0);

    const p = this.pos;
    Object.assign(this.anterior, p);
    const mx = input.eixo("x"), mz = input.eixo("y");
    const l = Math.max(1, Math.hypot(mx, mz));
    this.naAgua = mundo.obter(p.x, p.y + 0.4, p.z) === BLOCO.agua;
    const vel = (this.voa ? 12 : this.naAgua ? 3 : input.botao("correr") ? 7.5 : 4.8) / l;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const dx = (c * mx - s * mz) * vel * dt, dz = (-s * mx - c * mz) * vel * dt;

    if (this.voa) this.vy = (input.botao("saltar") - input.botao("descer")) * 9;
    else if (this.naAgua) {
      this.vy = Math.max(-3, this.vy - 8 * dt);
      if (input.botao("saltar")) this.vy = 3.5;
    } else {
      this.vy = Math.max(-40, this.vy - 28 * dt);
      if (this.noChao && input.botao("saltar")) { this.vy = 9; sfx.salto({ volume: 0.5 }); }
    }

    const r = mundo.mover(p, 0.3, 1.8, dx, this.vy * dt, dz);
    p.x = r.x; p.y = r.y; p.z = r.z;
    // no telemóvel sobe os degraus sozinho
    if (toque && r.parede && this.noChao && (mx || mz) && !this.voa) this.vy = 9;
    else if (r.noChao || r.teto) this.vy = 0;
    this.noChao = r.noChao;
    if (p.y < -12) { [p.x, p.y, p.z] = this.inicio; this.vy = 0; aviso("Caíste do mundo"); }

    this.agir(dt);
    this.moveu.emitir(p);
  }

  agir(dt) {
    // com o rato solto, o clique serve para o prender e não parte blocos
    const comRato = input.rato.preso;
    const quer = (nome, botaoRato) => input.botao(nome) || (comRato && input.botao(botaoRato));
    const novo = (nome, botaoRato) => input.premido(nome) || (comRato && input.premido(botaoRato));
    this.espera -= dt;
    const r = mundo.raio(this.olho(), this.direcao(), 6);
    this.mira = r;
    if (novo("partir", "partirRato") || (quer("partir", "partirRato") && this.espera <= 0)) {
      this.espera = 0.24;
      this.partir(r);
    } else if (novo("colocar", "colocarRato") || (quer("colocar", "colocarRato") && this.espera <= 0)) {
      this.espera = 0.24;
      this.colocar(r);
    }
  }

  balancar() {
    this.golpe = 0;
    this.tween().para(this, { golpe: 1 }, 0.07).para(this, { golpe: 0 }, 0.13);
  }

  partir(r) {
    this.balancar();
    if (!r || r.y <= 0) return;
    if (!mundo.definir(r.x, r.y, r.z, BLOCO.ar)) return;
    po.emitir([r.x + 0.5, r.y + 0.5, r.z + 0.5], 14, { cor: CORES_BLOCO[r.tipo], velocidade: [1, 3.5], gravidade: -14, vida: [0.3, 0.7], tamanho: [0.07, 0.17] });
    sfx.passo({ volume: 3, tom: 1.4 });
  }

  colocar(r) {
    if (!r) return;
    const x = r.x + r.normal[0], y = r.y + r.normal[1], z = r.z + r.normal[2];
    // não deixa pôr um bloco dentro de um jogador
    for (const q of [this.pos, ...[...remotos.values()].map((j) => j.pos)])
      if (x + 1 > q.x - 0.3 && x < q.x + 0.3 && y + 1 > q.y && y < q.y + 1.8 && z + 1 > q.z - 0.3 && z < q.z + 0.3) return;
    const atual = mundo.obter(x, y, z);
    if (atual !== BLOCO.ar && atual !== BLOCO.agua) return;
    this.balancar();
    if (mundo.definir(x, y, z, BARRA[bloco])) sfx.passo({ volume: 3, tom: 0.7 });
  }

  desenhar(dt, alfa) {
    const a = this.anterior, p = this.pos;
    const x = a.x + (p.x - a.x) * alfa, y = a.y + (p.y - a.y) * alfa + 1.62, z = a.z + (p.z - a.z) * alfa;
    const d = this.direcao(), cam = render.camara;
    cam.pos = [x, y, z];
    cam.alvo = [x + d[0], y + d[1], z + d[2]];
    render.sol.centro = [x, y - 2, z];
    // bloco na mão, à frente e um pouco à direita
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), g = this.golpe;
    const frente = 0.55 + g * 0.15, lado = 0.33 - g * 0.1, baixo = 0.3 + g * 0.05;
    const cima = [s * Math.sin(this.pitch), Math.cos(this.pitch), c * Math.sin(this.pitch)];
    this.mao.pos(x + d[0] * frente + c * lado - cima[0] * baixo, y + d[1] * frente - cima[1] * baixo, z + d[2] * frente - s * lado - cima[2] * baixo);
    this.mao.rodar(0, this.yaw + 0.5, 0);
    if (this.mira) { this.alvo.pos(this.mira.x + 0.5, this.mira.y + 0.5, this.mira.z + 0.5); this.alvo.visivel = true; }
    else this.alvo.visivel = false;
    document.getElementById("agua").style.display = mundo.obter(x, y, z) === BLOCO.agua ? "block" : "none";
  }
}

// ---------- outros jogadores ----------

class JogadorRemoto extends No {
  constructor(info) {
    super("remoto" + info.id);
    this.info = info;
    this.pos = { x: 0, y: -100, z: 0 };
    this.suave = criarSuavizador(0.15, [3, 4]);
    this.grupo("remotos");
  }
  entrar() {
    const cor = ["#ff6b6b", "#4dd2ff", "#ffd84d", "#7dff8a", "#d68cff", "#ff9d4d"][this.info.id % 6];
    const cubo = render.malha.caixa(1, 1, 1);
    const roupa = (JogadorRemoto.material ??= render.material({ brilho: 0.2, emissivo: 0.15 }));
    this.tronco = render.criar(cubo, roupa, { escala: [0.55, 1.15, 0.35], cor });
    this.cabeca = render.criar(cubo, roupa, { escala: [0.46, 0.46, 0.46], cor: "#f0c8a0" });
    this.olhos = render.criar(cubo, roupa, { escala: [0.34, 0.08, 0.04], cor: "#1a1a2a" });
    this.nomeEl = document.createElement("span");
    this.nomeEl.textContent = this.info.nome;
    document.getElementById("nomes").appendChild(this.nomeEl);
  }
  sair() {
    this.tronco.remover(); this.cabeca.remover(); this.olhos.remover();
    this.nomeEl.remove();
  }
  desenhar() {
    const v = this.suave.ler();
    if (!v) return;
    const [x, y, z, yaw] = v;
    Object.assign(this.pos, { x, y, z });
    this.tronco.pos(x, y + 0.75, z); this.tronco.rodar(0, yaw, 0);
    this.cabeca.pos(x, y + 1.57, z); this.cabeca.rodar(0, yaw, 0);
    this.olhos.pos(x - Math.sin(yaw) * 0.24, y + 1.62, z - Math.cos(yaw) * 0.24); this.olhos.rodar(0, yaw, 0);
    const e = render.projetar([x, y + 2.1, z]);
    this.nomeEl.style.display = e.visivel ? "" : "none";
    this.nomeEl.style.left = e.x + "px";
    this.nomeEl.style.top = e.y + "px";
  }
}

// ---------- gemas: um nó com uma área ----------

class Gema extends No {
  constructor(indice, pos) {
    super("gema" + indice);
    this.indice = indice;
    this.x = pos[0]; this.y = pos[1]; this.z = pos[2];
    this.apanhada = new Sinal("apanhada");
    this.t = indice;
    this.grupo("gemas");
  }
  entrar() {
    this.obj = render.criar(render.malha.caixa(0.4, 0.4, 0.4), (Gema.material ??= render.material({ cor: "#40f0ff", brilho: 0.8, emissivo: 0.9 })), { sombra: false });
    const zona = this.juntar(new Area("zona", { raio: 0.6, camada: 2, mascara: 1 }));
    this.ligar(zona.areaEntrou, () => { this.apanhada.emitir(this); this.libertar(); });
  }
  sair() { this.obj.remover(); }
  atualizar(dt) { this.t += dt; }
  desenhar() {
    this.obj.pos(this.x, this.y + Math.sin(this.t * 2) * 0.15, this.z);
    this.obj.rodar(this.t, this.t * 1.7, 0.6);
  }
}

function semearGemas(cena) {
  const sorte = criarAcaso(`gemas-${opcoes.semente}-${opcoes.modo}`);
  let postas = 0;
  for (const k of rede?.partilhado.keys() ?? []) if (k.startsWith("g:")) gemasIdas.add(Number(k.slice(2)));
  for (let tentativa = 0; tentativa < 200 && postas < 10; tentativa++) {
    const x = sorte.inteiro(-30, 30) + jogador.inicio[0], z = sorte.inteiro(-30, 30) + jogador.inicio[2];
    const y = mundo.alturaEm(x, z);
    if (y <= 0 || (opcoes.modo === "natural" && y <= NIVEL_DO_MAR)) continue;
    const i = postas++;
    if (rede?.partilhado.has(`g:${i}`)) continue;
    const gema = cena.juntar(new Gema(i, [Math.floor(x) + 0.5, y + 0.8, Math.floor(z) + 0.5]));
    gema.ligar(gema.apanhada, () => {
      apanhadas++;
      sfx.apanhar();
      po.emitir([gema.x, gema.y, gema.z], 24, { cor: "#40f0ff", velocidade: [2, 5], gravidade: -6, vida: [0.4, 0.9] });
      gemasIdas.add(gema.indice);
      rede?.partilhar(`g:${gema.indice}`, rede.id);
      aviso(arvore.grupo("gemas").length <= 1 ? "Apanhaste a última gema!" : "Gema!");
    });
  }
}

// ---------- mundo ----------

function porHora(i, m = mundo) {
  hora = i % HORAS.length;
  const h = HORAS[hora];
  const longe = m.alcance * 16;
  render.fundo = h.ceu;
  render.ambiente = { ceu: h.ambienteCeu, chao: h.ambienteChao };
  Object.assign(render.sol, { cor: h.sol, intensidade: h.forca, direcao: h.direcao });
  render.nevoa = { cor: h.ceu, perto: longe * 0.55, longe: longe * 0.98 };
}

// uma luz por bloco "luz" posto (o motor usa as 8 mais próximas)
function lampada(x, y, z, tipo) {
  const chave = `${x},${y},${z}`;
  if (tipo === BLOCO.luz && !lampadas.has(chave))
    lampadas.set(chave, render.luz({ pos: [x + 0.5, y + 0.5, z + 0.5], cor: "#ffd890", intensidade: 1.4, alcance: 11 }));
  else if (tipo !== BLOCO.luz && lampadas.has(chave)) {
    render.removerLuz(lampadas.get(chave));
    lampadas.delete(chave);
  }
}

function importar(lista) {
  mundo.importar(lista);
  for (let i = 0; i + 3 < lista.length; i += 4) lampada(lista[i], lista[i + 1], lista[i + 2], lista[i + 3]);
}

function pontoDePartida() {
  // procura em espiral um sítio seco
  for (let r = 0; r < 400; r += 4) {
    for (let a = 0; a < 6.28; a += r ? 8 / r : 7) {
      const x = Math.round(Math.cos(a) * r), z = Math.round(Math.sin(a) * r);
      const y = mundo.alturaEm(x, z);
      const seco = opcoes.modo === "natural" ? y > NIVEL_DO_MAR + 1 && y < 60 : y > 0;
      const livre = seco && mundo.obter(x, y - 1, z) !== BLOCO.folhas && mundo.obter(x, y - 1, z) !== BLOCO.tronco;
      if (livre) return [x + 0.5, y + 0.05, z + 0.5];
    }
  }
  return [0.5, ALTURA_VOXEL - 10, 0.5];
}

const chaveGravacao = () => `mundo:${opcoes.modo}:${opcoes.semente}`;

function gravar() {
  if (!mundo || rede) return;
  guardados.escrever(chaveGravacao(), { alteracoes: mundo.exportar(), pos: [jogador.x, jogador.y, jogador.z], yaw: jogador.yaw, pitch: jogador.pitch, apanhadas });
}

async function comecar(escolha) {
  opcoes = escolha;
  fundo?.limpar();
  fundo = null;
  mundo = await criarMundoVoxel(render, { semente: semear(opcoes.semente), modo: opcoes.modo, alcance: toque ? 4 : 6 });
  render.camara.fov = 75;
  render.camara.perto = 0.08;
  render.camara.longe = mundo.alcance * 16 + 40;
  render.sol.area = 70;
  po = new Particulas3D(render, { max: 200 });

  const dados = rede ? null : guardados.ler(chaveGravacao());
  if (dados) importar(dados.alteracoes);
  if (rede) {
    const lista = [];
    for (const [k, v] of rede.partilhado) if (k.startsWith("b:")) lista.push(...k.slice(2).split(",").map(Number), v);
    importar(lista);
  }

  const inicio = pontoDePartida();
  jogador = new Jogador(inicio);
  if (dados) {
    [jogador.pos.x, jogador.pos.y, jogador.pos.z] = dados.pos;
    jogador.yaw = dados.yaw;
    jogador.pitch = dados.pitch;
    apanhadas = dados.apanhadas ?? 0;
  }
  mundo.preparar(jogador.x, jogador.z, 2);
  if (!dados) {
    // começa virado para terra com a vista desimpedida
    let melhor = -1;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const r = mundo.raio(jogador.olho(), [-Math.sin(a), 0, -Math.cos(a)], 12);
      let nota = r ? r.distancia : 12;
      for (let d = 4; d <= 24; d += 4) {
        const y = mundo.alturaEm(jogador.x - Math.sin(a) * d, jogador.z - Math.cos(a) * d);
        if (y > 0 && (opcoes.modo !== "natural" || y > NIVEL_DO_MAR)) nota += 3;
      }
      if (nota > melhor) { melhor = nota; jogador.yaw = a; }
    }
  }
  porHora(0);

  const cena = new No("partida");
  arvore.mudarCena(cena);
  arvore.atualizar(0);
  cena.juntar(jogador);
  semearGemas(cena);

  // sinais: o mundo avisa, e quem quiser reage (luzes, rede, gravação)
  let porGravar = false;
  mundo.blocoMudou.ligar((x, y, z, tipo) => {
    lampada(x, y, z, tipo);
    rede?.partilhar(`b:${x},${y},${z}`, tipo);
    porGravar = true;
  });
  const gravador = cena.juntar(new Temporizador("gravar", { espera: 4 }));
  gravador.fim.ligar(() => { if (porGravar || jogador.noChao) { porGravar = false; gravar(); } });

  if (rede) ligarRede(cena);

  document.body.classList.add("a-jogar");
  criarHud();
  ui.fechar();
  ui.anuncio(rede ? `Sala «${opcoes.sala}»` : dados ? "Mundo carregado" : "Mundo novo", toque ? "Arrasta o ecrã para olhar" : "Clica para prender o rato");
  ui.hud.dica([["Clique", "partir"], ["Botão direito", "pôr"], [["F", "G"], "o mesmo"], ["1-9", "bloco"], ["V", "voar"], ["Esc", "menu"]]);
}

function ligarRede(cena) {
  const juntar = (info) => {
    if (remotos.has(info.id)) return;
    remotos.set(info.id, cena.juntar(new JogadorRemoto(info)));
    aviso(`${info.nome} entrou`);
  };
  rede.jogadorEntrou.ligar(juntar);
  rede.jogadorSaiu.ligar((info) => {
    remotos.get(info.id)?.libertar();
    remotos.delete(info.id);
    aviso(`${info.nome} saiu`);
  });
  for (const j of rede.jogadores.values()) if (j.id !== rede.id) juntar(j);
  rede.quando("p", (v, de) => remotos.get(de)?.suave.juntar(v));
  rede.partilhadoMudou.ligar((k, v) => {
    if (k.startsWith("b:")) {
      const [x, y, z] = k.slice(2).split(",").map(Number);
      const tipo = v ?? BLOCO.ar;
      mundo.definir(x, y, z, tipo, { avisar: false });
      lampada(x, y, z, tipo);
    } else if (k.startsWith("g:")) {
      gemasIdas.add(Number(k.slice(2)));
      arvore.grupo("gemas").find((g) => g.indice === Number(k.slice(2)))?.libertar();
    }
  });
  rede.desligado.ligar(() => {
    for (const j of remotos.values()) j.libertar();
    remotos.clear();
    aviso("Ligação perdida, a tentar de novo…");
  });
  rede.religado.ligar(() => {
    // se a sala ficou vazia o servidor esqueceu tudo: volta a contar
    if (!rede.partilhado.has("mundo")) {
      rede.partilhar("mundo", { semente: opcoes.semente, modo: opcoes.modo });
      const l = mundo.exportar();
      for (let i = 0; i < l.length; i += 4) rede.partilhar(`b:${l[i]},${l[i + 1]},${l[i + 2]}`, l[i + 3]);
      for (const i of gemasIdas) rede.partilhar(`g:${i}`, rede.id);
    }
    aviso("Ligado outra vez");
  });
  const envio = cena.juntar(new Temporizador("posicao", { espera: 1 / 15 }));
  envio.fim.ligar(() => {
    const r = (v) => Math.round(v * 100) / 100;
    rede.rpc("p", [r(jogador.x), r(jogador.y), r(jogador.z), r(jogador.yaw), r(jogador.pitch)]);
  });
}

// ---------- menus ----------

const COMANDOS = [
  [["W", "A", "S", "D"], "andar"], ["Espaço", "saltar ou subir"], ["Shift", "correr ou descer"],
  [["Clique", "F"], "partir"], [["Botão direito", "G"], "pôr bloco"], [["1", "9"], "escolher bloco"],
  ["V", "voar"], ["T", "mudar a hora"], ["Esc", "menu"],
];
let erro = null; // linha de erro do ecrã aberto

function mudar(campo, valor) {
  menu[campo] = valor;
  guardados.escrever("menu", menu);
}

function menuPrincipal() {
  ui.titulo({
    titulo: "Mundo", realce: "Voxel",
    subtitulo: "Parte, constrói e explora. Sozinho ou com amigos.",
    botoes: [
      { texto: "Jogar sozinho", icone: "jogar", principal: true, ao: menuSozinho },
      { texto: "Multijogador", icone: "pessoas", ao: menuRede },
      !toque && { texto: "Como jogar", icone: "info", ao: () => ui.ajuda(COMANDOS, { titulo: "Como jogar" }) },
      { texto: "Definições", icone: "definicoes", ao: () => ui.definicoes() },
    ],
  });
}

const voltar = { texto: "Voltar", icone: "voltar", ao: () => ui.voltar() };

function menuSozinho() {
  erro = ui.texto("", "ui-erro");
  ui.abrir({
    nome: "sozinho", titulo: "Jogar sozinho", larga: true,
    conteudo: [
      ui.campo("Semente", { valor: menu.semente, max: 20, ao: (v) => mudar("semente", v) }),
      ui.escolha("Mundo", [["natural", "Natural"], ["ilhas", "Ilhas"], ["plano", "Plano"]], { valor: menu.modo, ao: (v) => mudar("modo", v) }),
      erro,
    ],
    botoes: [{ texto: "Começar", icone: "jogar", principal: true, ao: () => entrar(false) }, voltar],
  });
}

function menuRede() {
  erro = ui.texto("", "ui-erro");
  ui.abrir({
    nome: "rede", titulo: "Multijogador", subtitulo: "Quem chega primeiro à sala escolhe o mundo.", larga: true,
    conteudo: [
      ui.campo("Servidor", { valor: menu.servidor, max: 80, ao: (v) => mudar("servidor", v) }),
      ui.campo("Sala", { valor: menu.sala, ao: (v) => mudar("sala", v) }),
      ui.campo("Nome", { valor: menu.nome, max: 20, ao: (v) => mudar("nome", v) }),
      erro,
    ],
    botoes: [{ texto: "Entrar na sala", icone: "pessoas", principal: true, ao: () => entrar(true) }, voltar],
  });
}

function lerMenu() {
  return {
    semente: menu.semente.trim() || "oficina", modo: menu.modo, servidor: menu.servidor.trim(),
    sala: menu.sala.trim() || "sala1", nome: menu.nome.trim() || "jogador",
  };
}

let aEntrar = false;
async function entrar(multi) {
  if (aEntrar || mundo) return;
  aEntrar = true;
  const e = lerMenu();
  const dizer = (t, info = false) => { if (erro) { erro.textContent = t; erro.classList.toggle("info", info); } };
  dizer(multi ? "A ligar…" : "A gerar o mundo…", true);
  try {
    if (multi) {
      rede = new Multijogador(e.servidor);
      await rede.entrar(e.sala, { nome: e.nome });
      // quem chega primeiro escolhe o mundo; os outros usam o mesmo
      if (!rede.partilhado.has("mundo")) rede.partilhar("mundo", { semente: e.semente, modo: e.modo });
      Object.assign(e, rede.partilhado.get("mundo"));
    }
    await ui.transicao(() => comecar(e));
  } catch (falha) {
    console.warn(falha);
    rede?.sair();
    rede = null;
    dizer(multi
      ? `${falha.message}. O servidor está a correr? No Android só funciona wss://.`
      : String(falha.message ?? falha));
  }
  aEntrar = false;
}

function sairParaMenu() {
  gravar();
  rede?.sair();
  ui.transicao(() => location.reload());
}

ui.ligarPausa({
  pode: () => !!mundo,
  pararJogo: () => !rede, // numa sala o mundo continua para os outros
  comandos: COMANDOS,
  botoes: () => [{ texto: rede ? "Sair da sala" : "Guardar e sair", icone: "casa", ao: sairParaMenu }],
  definicoes: () => [
    ui.deslizador("Vista", { min: 3, max: 8, passo: 1, valor: mundo.alcance, formato: (v) => v * 16 + " m", ao: (v) => {
      mundo.alcance = v;
      render.camara.longe = v * 16 + 40;
      porHora(hora);
    } }),
  ],
});
// no PC o Esc solta o rato: aproveita para abrir o menu
document.addEventListener("pointerlockchange", () => { if (!document.pointerLockElement && mundo && !ui.aberta) ui.pausar(); });
ui.fechou.ligar(() => { if (mundo && !toque) input.capturarRato(); });

// ---------- HUD ----------

let barra = null, contaGemas, contaBloco, contaSala, botaoVoar, numerosHud;

function criarHud() {
  contaGemas = ui.hud.contador({ icone: "cristal", valor: 10, rotulo: "gemas", cor: "#40f0ff" });
  contaBloco = ui.hud.contador({ icone: "bloco", valor: BLOCOS[BARRA[bloco]] });
  contaSala = rede ? ui.hud.contador({ icone: "pessoas", valor: 1, cor: "#9fb4ff" }) : null;
  numerosHud = ui.hud.miudo();
  botaoVoar = ui.hud.botao({ icone: "asa", titulo: "Voar (V)", ao: voar });
  ui.hud.botao({ icone: "sol", titulo: "Mudar a hora (T)", ao: mudarHora });
  ui.hud.botao({ icone: "pausa", titulo: "Menu", ao: () => ui.pausar() });
  barra = ui.hud.itens(BARRA.map((t) => ({ html: iconeCubo(CORES_BLOCO[t]), titulo: BLOCOS[t] })), { canto: toque ? "cima" : "baixo", ao: escolher });
  barra.definir(bloco);
}

function escolher(i) {
  bloco = (i + BARRA.length) % BARRA.length;
  barra?.definir(bloco);
  contaBloco?.definir(BLOCOS[BARRA[bloco]]);
  jogador?.pintarMao();
}

const voar = () => {
  if (!jogador) return;
  jogador.voa = !jogador.voa;
  jogador.vy = 0;
  botaoVoar.classList.toggle("principal", jogador.voa);
  aviso(jogador.voa ? "A voar" : "No chão", { icone: "asa" });
};
const mudarHora = () => { if (mundo) { porHora(hora + 1); aviso(HORAS[hora].nome, { icone: "sol" }); } };

input.acao("partir", ["KeyF", "pad7"]);
input.acao("colocar", ["KeyG", "pad6"]);
// separadas das de cima porque só contam com o rato preso
input.acao("partirRato", ["rato0"]);
input.acao("colocarRato", ["rato2"]);
input.acao("correr", ["ShiftLeft", "pad10"]);
input.acao("descer", ["ShiftLeft", "ControlLeft", "pad1"]);
input.acao("voar", ["KeyV", "pad3"]);
input.acao("hora", ["KeyT"]);
input.acao("seguinte", ["pad5"]);
input.acao("anterior", ["pad4"]);
for (let i = 1; i <= 9; i++) input.acao("b" + i, ["Digit" + i]);
input.controlosTacteis({ alavanca: true, botoes: [{ nome: "saltar", icone: "saltar" }, { nome: "partir", icone: "picareta" }, { nome: "colocar", icone: "bloco" }] });

// olhar a arrastar (toque, ou rato sem estar preso)
const arrastos = new Map();
jogo.canvas.addEventListener("pointerdown", (e) => {
  arrastos.set(e.pointerId, [e.clientX, e.clientY]);
  if (e.pointerType === "mouse" && mundo) input.capturarRato();
});
jogo.canvas.addEventListener("pointermove", (e) => {
  const a = arrastos.get(e.pointerId);
  if (!a || !jogador || input.rato.preso) return;
  jogador.olhar((e.clientX - a[0]) * 0.006, (e.clientY - a[1]) * 0.006);
  a[0] = e.clientX; a[1] = e.clientY;
});
const largar = (e) => arrastos.delete(e.pointerId);
jogo.canvas.addEventListener("pointerup", largar);
jogo.canvas.addEventListener("pointercancel", largar);
addEventListener("pagehide", gravar);
document.addEventListener("visibilitychange", () => document.hidden && gravar());

// ---------- paisagem atrás do menu ----------
let fundo = await criarMundoVoxel(render, { semente: semear("oficina"), modo: "natural", alcance: toque ? 4 : 5 });
// roda à volta de um monte, que é mais bonito do que o mar
function procurarMonte() {
  let melhor = { x: 0, z: 0, y: 0 };
  for (let r = 0; r <= 160; r += 16)
    for (let a = 0; a < 6.28; a += r ? 16 / r : 7) {
      const x = Math.round(Math.cos(a) * r), z = Math.round(Math.sin(a) * r), y = fundo.alturaEm(x, z);
      if (y > melhor.y && y < 60) melhor = { x, y, z };
    }
  return melhor;
}
const monte = procurarMonte();
let volta = 0;
render.camara.fov = 60;
render.camara.longe = fundo.alcance * 16 + 60;
render.sol.area = 70;
porHora(0, fundo);
// menos nevoeiro do que a jogar: aqui o que interessa é a paisagem
render.nevoa = { cor: HORAS[0].ceu, perto: fundo.alcance * 12, longe: fundo.alcance * 18 };

function desenharFundo(dt) {
  volta += dt * 0.05;
  fundo.atualizar(monte.x, monte.z, 6);
  render.camara.pos = [monte.x + Math.sin(volta) * 38, monte.y + 20, monte.z + Math.cos(volta) * 38];
  render.camara.alvo = [monte.x, monte.y - 6, monte.z];
  render.sol.centro = [monte.x, monte.y - 8, monte.z];
}

let numeros = 0, lento = 0;
jogo.atualizar = (dt) => {
  if (!mundo) return;
  if (input.premido("voar")) voar();
  if (input.premido("hora")) mudarHora();
  for (let i = 1; i <= 9; i++) if (input.premido("b" + i)) escolher(i - 1);
  if (input.rato.roda) { escolher(bloco + Math.sign(input.rato.roda)); input.rato.roda = 0; }
  if (input.premido("seguinte")) escolher(bloco + 1);
  if (input.premido("anterior")) escolher(bloco - 1);
  arvore.atualizar(dt);
  po.atualizar(dt);
};

jogo.desenhar = (dt, alfa) => {
  if (!mundo) { if (fundo) desenharFundo(dt); return; }
  mundo.atualizar(jogador.x, jogador.z, 5);
  arvore.desenhar(dt, alfa);
  po.desenhar();
  if ((numeros += dt) > 0.25) {
    // aparelho fraco: encurta a vista em vez de andar aos soluços
    const fps = jogo.estatisticas.fps;
    lento = fps && fps < 24 ? lento + numeros : 0;
    if (lento > 4 && mundo.alcance > 3) {
      mundo.alcance--;
      render.camara.longe = mundo.alcance * 16 + 40;
      porHora(hora);
      lento = 0;
    }
    numeros = 0;
    contaGemas.definir(arvore.grupo("gemas").length);
    contaSala?.definir(rede.jogadores.size, `${rede.latencia} ms`);
    const r = render.estatisticas;
    numerosHud.definir(ui.opcoes.fps ? `${Math.round(r.triangulos / 1000)} mil triângulos · ${mundo.carregados} pedaços` : "");
  }
};

menuPrincipal();

window.__exemplo = {
  get mundo() { return mundo; },
  get jogador() { return jogador; },
  get rede() { return rede; },
  ui, arvore, remotos, entrar, escolher,
  gemas: () => arvore.grupo("gemas").map((g) => [g.indice, g.x, g.y, g.z]),
};
jogo.iniciar();
