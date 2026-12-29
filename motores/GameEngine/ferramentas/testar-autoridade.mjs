#!/usr/bin/env node
// Testes do servidor com autoridade e da previsão no cliente.   node ferramentas/testar-autoridade.mjs
import { criarServidor } from "./servidor.mjs";
import { Multijogador, criarPrevisao } from "../motor/net/index.js";

let bem = 0;
let mal = 0;
const ver = (nome, c) => {
  if (c) bem++;
  else {
    mal++;
    console.log("FALHOU: " + nome);
  }
};
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const ate = async (cond, ms = 3000) => {
  const t = Date.now();
  while (!cond() && Date.now() - t < ms) await espera(10);
  return cond();
};

// mundo de brincar: cada jogador anda em x; a velocidade máxima é decidida AQUI, não no cliente
const VEL = 5;
const mundo = () => {
  const j = new Map();
  return {
    entrou: (i) => j.set(i.id, { x: 0, dx: 0 }),
    saiu: (i) => j.delete(i.id),
    entrada: (i, d) => {
      if (typeof d?.dx === "number") j.get(i.id).dx = Math.max(-1, Math.min(1, d.dx));
    }, // valida: o cliente não manda em mais que ±1
    passo: (dt) => {
      for (const p of j.values()) p.x += p.dx * VEL * dt;
    },
    estado: () => ({ jogadores: Object.fromEntries(j) }),
  };
};

const srv = await criarServidor({ porta: 0, mundo, taxa: 50 });
const url = `ws://127.0.0.1:${srv.porta}`;
try {
  const a = new Multijogador(url);
  const b = new Multijogador(url);
  await a.entrar("s1", { nome: "A" });
  await b.entrar("s1", { nome: "B" });
  let ultimoA = null;
  let ackA = 0;
  let ticks = 0;
  a.estado.ligar((d, k, ack) => {
    ultimoA = d;
    ackA = ack;
    ticks = k;
  });
  ver("recebe estado do servidor", await ate(() => ultimoA !== null));
  ver("o estado traz os dois jogadores", Object.keys(ultimoA.jogadores).length === 2);

  // andar: o servidor simula
  const n1 = a.enviarEntrada({ dx: 1 });
  ver("enviarEntrada devolve o número 1", n1 === 1);
  await espera(400);
  const x1 = ultimoA.jogadores[a.id].x;
  ver("o servidor moveu o jogador (≈ 5 m/s)", x1 > 1 && x1 < 3.5);
  ver("o ack confirma a nossa entrada", ackA === 1);
  ver("o outro jogador não se mexeu", ultimoA.jogadores[b.id].x === 0);

  // batota: pedir dx enorme, e escrever o estado por rpc/partilhar não muda nada
  a.enviarEntrada({ dx: 9999 });
  await espera(300);
  const antes = ultimoA.jogadores[a.id].x;
  await espera(500);
  const rapido = ultimoA.jogadores[a.id].x - antes;
  ver("o servidor limita a velocidade (dx 9999 → máx. 5 m/s)", rapido > 1.5 && rapido < 3.2);
  a.enviarEntrada({ dx: "olá" });
  a.enviarEntrada({ dx: 0 });
  await espera(200);
  const parado = ultimoA.jogadores[a.id].x;
  await espera(200);
  ver("entradas inválidas não estragam o servidor", ultimoA.jogadores[a.id].x === parado);
  a.enviarEntrada({ lixo: "x".repeat(5000) });
  let erroLongo = null;
  a.erro.ligar((e) => {
    erroLongo = e;
  });
  a.enviarEntrada({ lixo: "x".repeat(5000) });
  ver("entrada enorme é recusada", await ate(() => /grande/.test(erroLongo ?? "")));
  ver("o tempo (tick) avança", ticks > 10);

  // sala sem mundo (servidor normal) recusa entradas
  const normal = await criarServidor({ porta: 0 });
  const c = new Multijogador(`ws://127.0.0.1:${normal.porta}`);
  await c.entrar("x", { nome: "C" });
  let erroSemMundo = null;
  c.erro.ligar((e) => {
    erroSemMundo = e;
  });
  c.enviarEntrada({ dx: 1 });
  ver("servidor sem mundo recusa entradas", await ate(() => /autoridade/.test(erroSemMundo ?? "")));
  c.sair();
  await normal.parar();

  // rpc: false
  const fechado = await criarServidor({ porta: 0, mundo, rpc: false });
  const d = new Multijogador(`ws://127.0.0.1:${fechado.porta}`);
  await d.entrar("y", { nome: "D" });
  let erroRpc = null;
  d.erro.ligar((e) => {
    erroRpc = e;
  });
  d.rpc("tiro", { x: 1 });
  ver("rpc: false recusa rpc", await ate(() => /rpc/.test(erroRpc ?? "")));
  d.sair();
  await fechado.parar();

  // sala vazia acaba (o mundo recebe fim())
  b.sair();
  a.sair();
  ver("a sala vazia é apagada", await ate(() => srv.salas.size === 0));

  // previsão: o cliente vê o resultado já e corrige quando o servidor responde
  const simular = (s, e, dt) => ({ ...s, x: s.x + Math.max(-1, Math.min(1, e.dx)) * VEL * dt });
  const p = criarPrevisao({ inicial: { x: 0 }, simular });
  p.entrada({ dx: 1 }, 0.1, 1);
  p.entrada({ dx: 1 }, 0.1, 2);
  p.entrada({ dx: 1 }, 0.1, 3);
  ver(
    "a previsão mostra já o movimento (1,5 m)",
    Math.abs(p.estado.x - 1.5) < 1e-9 && p.pendentes === 3,
  );
  // o servidor só processou até à entrada 1 e diz que o jogador está em 0,5
  p.servidor({ x: 0.5 }, 1);
  ver(
    "reconciliar: estado do servidor + entradas ainda não confirmadas",
    Math.abs(p.estado.x - 1.5) < 1e-9 && p.pendentes === 2,
  );
  // o servidor discorda (empurrou o jogador para trás): a previsão corrige
  p.servidor({ x: -2 }, 3);
  ver("se o servidor discorda, ganha o servidor", p.estado.x === -2 && p.pendentes === 0);
  const original = { x: 1, lista: [1] };
  const q = criarPrevisao({ inicial: original, simular: (s) => s });
  q.estado.lista.push(2);
  ver("o estado inicial é copiado, não partilhado", original.lista.length === 1);
} finally {
  await srv.parar();
}
console.log(`${bem} passaram, ${mal} falharam`);
process.exitCode = mal ? 1 : 0;
