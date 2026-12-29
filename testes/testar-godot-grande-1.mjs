// SincronizadorRede (nó de multijogador por salas), com o servidor de salas da própria engine.
//   node Oficina/testes/testar-godot-grande-1.mjs -
import {
  abrirCena,
  correrPartes,
  criarNo,
  escreverCenas,
  semErros,
  verifica,
} from "./jogo-de-prova.mjs";
import { SincronizadorRede } from "../motores/GameEngine/motor/cena/rede.js";
import { Arvore } from "../motores/GameEngine/motor/nos/arvore.js";
import { criarServidor } from "../motores/GameEngine/motor/sem-janela/salas.js";

// 1) SincronizadorRede: dois jogadores ligados ao servidor de salas da própria engine
const esperar = (ms) => new Promise((resolver) => setTimeout(resolver, ms));

/** Um jogador: o nó de rede, um boneco registado e os sinais que ouviu. */
async function ligarJogador(nome, porta) {
  const arvore = new Arvore();
  arvore.jogo = {};
  const rede = new SincronizadorRede(nome, { sala: "arena", taxaHz: 20, jogador: nome });
  arvore.raiz.juntar(rede);
  rede.construir();
  const boneco = { nome: "Heroi", pos: [1, 2, 3], rot: [0, 90, 0] };
  const ouvidos = [];
  rede.emitir = (sinal, dados) => ouvidos.push([sinal, dados]);
  rede.sincronizar(boneco, ["pos", "rot"]);
  await rede.ligar(`ws://127.0.0.1:${porta}`, "arena");
  return { rede, boneco, ouvidos };
}

/** Deixa passar o tempo de um envio e da volta pelo servidor. */
async function passar(...redes) {
  for (const rede of redes) rede.atualizar(0.1);
  await esperar(200);
}

async function testarRede() {
  console.log("\nSincronizadorRede (com o servidor de salas)");
  const servidor = await criarServidor({ porta: 0, host: "127.0.0.1" });
  const a = await ligarJogador("Ana", servidor.porta);
  const b = await ligarJogador("Bia", servidor.porta);
  await esperar(200);
  verifica("os dois entram na sala", a.rede.ligado && b.rede.ligado);
  verifica("o primeiro sabe que o segundo entrou", a.ouvidos.some(([s, j]) => s === "entrou" && j.nome === "Bia"));
  a.boneco.pos = [5, 0, -2];
  await passar(a.rede, b.rede);
  verifica("o que um mexe aparece no outro", b.boneco.pos[0] === 5 && b.boneco.pos[2] === -2, b.boneco.pos);
  await passar(a.rede, b.rede);
  verifica("quem recebe não devolve: fica igual nos dois", a.boneco.pos[0] === 5 && b.boneco.pos[0] === 5);
  b.boneco.rot = [0, 180, 0];
  await passar(b.rede, a.rede);
  verifica("e o contrário também", a.boneco.rot[1] === 180, a.boneco.rot);
  const c = await ligarJogador("Carla", servidor.porta);
  await esperar(200);
  verifica("quem entra depois recebe o estado", c.boneco.pos[0] === 5 && c.boneco.rot[1] === 180, c.boneco);
  a.rede.enviar("tiro", { forca: 3 });
  await esperar(200);
  const tiro = b.ouvidos.find(([sinal]) => sinal === "mensagem")?.[1];
  verifica("um aviso chega aos outros", tiro?.tipo === "tiro" && tiro.dados.forca === 3, tiro);
  b.rede.pararSincronizar("Heroi");
  a.boneco.pos = [9, 0, 0];
  await passar(a.rede);
  verifica("pararSincronizar deixa o nó como está", b.boneco.pos[0] === 5, b.boneco.pos);
  for (const jogador of [a, b, c]) jogador.rede.desligar();
  await servidor.parar();
}

// 2) WebGL2 real no Chrome
escreverCenas({
  grandes: [
    criarNo("Ambiente", "Ar", { qualidade: "normal", halo: 0, vinheta: 0 }),
    criarNo("Sol", "Sol", { rot: [-45, 35, 0], intensidade: 2 }),
    criarNo("Camara", "Camara", { pos: [0, 1.5, 5], alvo: [0, 0.6, 0] }),
    criarNo("Malha", "Chao", { tamanho: [10, 0.2, 10], pos: [0, -0.1, 0], cor: "#808080" }),
    criarNo("SincronizadorRede", "Net", { sala: "teste", ligarAoAbrir: false }),
  ],
});

async function testarWebGL2() {
  const pagina = await abrirCena("grandes");
  const redeExiste = await pagina.avaliar(`!!__arvore.cena.obter("Net")`);
  verifica("SincronizadorRede monta na cena sem erro", redeExiste);
  semErros(pagina, "grandes (SincronizadorRede)");
  await pagina.fechar();
}

await testarRede();
await correrPartes({ webgl2: testarWebGL2 });
