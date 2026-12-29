// Testes de sinais, nós, tweens, áreas, cenas e rede (com o servidor a sério, em memória).
//   node ferramentas/testar-nos.mjs
import {
  Area,
  Arvore,
  No,
  Sinal,
  Temporizador,
  instanciar,
  registarNo,
  serializar,
} from "../motor/nos/index.js";
import { Ligacao, Multijogador, criarSuavizador, pedir } from "../motor/net/index.js";
import { criarServidor } from "./servidor.mjs";

let feitas = 0;
let falhas = 0;
const certo = (condicao, nome) => {
  feitas++;
  if (!condicao) {
    falhas++;
    console.log("FALHOU: " + nome);
  }
};
const igual = (a, b, nome) =>
  certo(
    JSON.stringify(a) === JSON.stringify(b),
    `${nome}: ${JSON.stringify(a)} em vez de ${JSON.stringify(b)}`,
  );
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const ate = async (condicao, ms = 3000) => {
  for (let t = 0; t < ms && !condicao(); t += 10) await pausa(10);
  return condicao();
};
const passos = (arvore, segundos) => {
  for (let i = 0; i < Math.round(segundos * 60); i++) arvore.atualizar(1 / 60);
};

// ---------- sinais ----------
{
  const s = new Sinal("s");
  const log = [];
  const a = (v) => log.push("a" + v);
  const b = (v) => log.push("b" + v);
  s.ligar(a);
  s.ligar(a);
  s.ligar(b, { umaVez: true });
  s.emitir(1);
  s.emitir(2);
  igual(log, ["a1", "b1", "a2"], "sinal: sem repetidos e umaVez");
  s.desligar(a);
  s.emitir(3);
  certo(log.length === 3 && s.ligacoes === 0, "sinal: desligar");
  const c = () => {
    log.push("c");
    s.ligar(a);
  };
  s.ligar(c);
  s.emitir(4);
  igual(log.slice(3), ["c"], "sinal: ligar durante a emissão só conta na seguinte");
  const p = s.esperar();
  s.emitir(7);
  certo((await p) === 7, "sinal: esperar");
}

// ---------- árvore ----------
{
  const log = [];
  class Registo extends No {
    entrar() {
      log.push("entrar " + this.nome);
    }
    pronto() {
      log.push("pronto " + this.nome);
    }
    atualizar() {
      log.push("atualizar " + this.nome);
    }
    sair() {
      log.push("sair " + this.nome);
    }
  }
  const arvore = new Arvore();
  const pai = new Registo("pai");
  pai.juntar(new Registo("filho"));
  certo(log.length === 0, "fora da árvore nada corre");
  arvore.mudarCena(pai);
  arvore.atualizar(1 / 60);
  igual(log, ["entrar pai", "entrar filho", "pronto filho", "pronto pai"], "ordem entrar/pronto");
  log.length = 0;
  arvore.atualizar(1 / 60);
  igual(log, ["atualizar pai", "atualizar filho"], "ordem atualizar");
  certo(
    pai.obter("filho")?.nome === "filho" &&
      pai.obter("filho/..") === pai &&
      pai.obter("x") === null,
    "obter por caminho",
  );
  certo(arvore.raiz.encontrar("filho") === pai.filhos[0], "encontrar");

  const filho = pai.filhos[0];
  filho.grupo("g");
  certo(arvore.grupo("g")[0] === filho, "grupo");
  const sinal = new Sinal();
  filho.ligar(sinal, () => {});
  log.length = 0;
  filho.libertar();
  certo(!filho.libertado, "libertar só no fim do passo");
  arvore.atualizar(1 / 60);
  certo(
    filho.libertado &&
      pai.filhos.length === 0 &&
      arvore.grupo("g").length === 0 &&
      sinal.ligacoes === 0,
    "libertar limpa filhos, grupos e ligações",
  );
  certo(
    log.includes("sair filho") && !log.includes("atualizar filho"),
    "o libertado sai e não atualiza",
  );

  let contado = 0;
  let menu = 0;
  class Conta extends No {
    atualizar() {
      contado++;
    }
  }
  class Menu extends No {
    atualizar() {
      menu++;
    }
  }
  arvore.mudarCena(new Conta("c"));
  arvore.autoload("menu", new Menu("menu", { processo: "sempre" }));
  arvore.atualizar(1 / 60);
  certo(pai.libertado, "mudarCena destrói a anterior");
  contado = 0;
  menu = 0;
  arvore.pausada = true;
  passos(arvore, 0.5);
  certo(contado === 0 && menu === 30, `pausa: ${contado} ${menu}`);
  arvore.pausada = false;
  arvore.chamarGrupo("nada", "x");

  // temporizadores e tweens
  let vezes = 0;
  const t = arvore.cena.juntar(new Temporizador("t", { espera: 0.5 }));
  t.fim.ligar(() => vezes++);
  passos(arvore, 2.01);
  certo(vezes === 4, "temporizador repetido: " + vezes);
  t.libertar();

  const alvo = { x: 0, y: 10 };
  let chamou = 0;
  let acabou = 0;
  const tw = arvore.cena
    .tween()
    .para(alvo, { x: 5 }, 0.5, "linear")
    .junto()
    .para(alvo, { y: 0 }, 1, "linear")
    .esperar(0.5)
    .chamar(() => chamou++);
  tw.terminou.ligar(() => acabou++);
  passos(arvore, 0.5);
  certo(
    Math.abs(alvo.x - 5) < 0.01 && Math.abs(alvo.y - 5) < 0.2,
    `tween junto: ${alvo.x} ${alvo.y}`,
  );
  passos(arvore, 1.1);
  certo(alvo.y === 0 && chamou === 1 && acabou === 1 && tw.acabou, "tween em cadeia e terminou");

  let voltas = 0;
  arvore.cena
    .tween()
    .chamar(() => voltas++)
    .esperar(0.1)
    .repetir(3);
  passos(arvore, 1);
  certo(voltas === 3, "tween repetido 3 vezes: " + voltas);
  let infinito = 0;
  const semFim = arvore.cena
    .tween()
    .chamar(() => infinito++)
    .repetir();
  arvore.atualizar(1 / 60);
  certo(infinito > 1 && infinito <= 64, "tween instantâneo sem fim não encrava: " + infinito);
  semFim.parar();

  let passou = false;
  arvore.temporizador(0.2).ligar(() => (passou = true));
  passos(arvore, 0.1);
  certo(!passou, "temporizador da árvore ainda não");
  passos(arvore, 0.15);
  certo(passou, "temporizador da árvore");
}

// ---------- áreas ----------
{
  const arvore = new Arvore();
  const cena = arvore.mudarCena(new No("c"));
  arvore.atualizar(0);
  const jogador = cena.juntar(new No("j", { x: 0, y: 0 }));
  const corpo = jogador.juntar(new Area("a", { raio: 0.5, camada: 1, mascara: 0 }));
  const moeda = cena.juntar(new Area("m", { x: 3, raio: 0.5, camada: 2, mascara: 1 }));
  const caixa = cena.juntar(new Area("c", { x: -3, tamanho: [1, 1, 1], camada: 2, mascara: 1 }));
  const log = [];
  moeda.areaEntrou.ligar((o) => log.push("m+" + o.nome));
  moeda.areaSaiu.ligar((o) => log.push("m-" + o.nome));
  caixa.areaEntrou.ligar((o) => log.push("c+" + o.nome));
  arvore.atualizar(0);
  igual(log, [], "áreas longe");
  jogador.x = 2.2;
  arvore.atualizar(0);
  arvore.atualizar(0);
  igual(log, ["m+a"], "entrar uma só vez");
  jogador.x = -2.1;
  arvore.atualizar(0);
  igual(log, ["m+a", "m-a", "c+a"], "sair e entrar na caixa (bola contra caixa)");
  certo(caixa.dentro[0] === corpo, "lista dentro");
  caixa.areaSaiu.ligar((o) => log.push("c-" + o.nome));
  jogador.libertar();
  arvore.atualizar(0);
  certo(log.at(-1) === "c-a" && caixa.dentro.length === 0, "libertar avisa quem tocava");
}

// ---------- cenas ----------
{
  class Moeda extends No {
    static exportar = ["x", "valor"];
    x = 0;
    valor = 1;
  }
  registarNo("Moeda", Moeda);
  const dados = {
    tipo: "No",
    nome: "nivel",
    filhos: [{ tipo: "Moeda", nome: "m", props: { x: 3, valor: 5 }, grupos: ["moedas"] }],
  };
  const n = instanciar(dados);
  certo(
    n.filhos[0] instanceof Moeda && n.filhos[0].valor === 5 && n.filhos[0].emGrupo("moedas"),
    "instanciar",
  );
  igual(serializar(n), dados, "serializar dá o mesmo");
}

// ---------- rede ----------
{
  const servidor = await criarServidor({ porta: 0 });
  const url = `ws://127.0.0.1:${servidor.porta}`;
  const a = new Multijogador(url);
  const b = new Multijogador(url);
  const log = [];
  a.jogadorEntrou.ligar((j) => log.push("a vê entrar " + j.nome));
  a.jogadorSaiu.ligar((j) => log.push("a vê sair " + j.nome));
  await a.entrar("sala", { nome: "Ana" });
  certo(a.souAnfitriao && a.jogadores.size === 1, "o primeiro é o anfitrião");
  a.partilhar("semente", 42);
  await pausa(50);
  await b.entrar("sala", { nome: "Rui" });
  certo(
    b.partilhado.get("semente") === 42 && !b.souAnfitriao && b.jogadores.size === 2,
    "quem entra recebe o estado da sala",
  );
  await ate(() => a.jogadores.size === 2);
  certo(log.includes("a vê entrar Rui"), "aviso de entrada");

  const recebidos = [];
  b.quando("ola", (d, de) => recebidos.push([d, de]));
  a.quando("ola", () => recebidos.push("o próprio não devia receber"));
  a.rpc("ola", { n: 1, texto: "ção €" });
  await ate(() => recebidos.length);
  await pausa(50);
  igual(recebidos, [[{ n: 1, texto: "ção €" }, a.id]], "rpc para os outros");
  const grande = "x".repeat(40000);
  a.rpc("ola", grande, b.id);
  await ate(() => recebidos.length === 2);
  certo(recebidos[1]?.[0] === grande, "mensagem de 40 KB para um só");

  a.partilhar("k", 1);
  b.partilhar("k", 2);
  await pausa(100);
  certo(a.partilhado.get("k") === b.partilhado.get("k"), "escritas ao mesmo tempo convergem");
  const vistos = [];
  const olhar = (k) => k === "j" && vistos.push(a.partilhado.get("j"));
  a.partilhadoMudou.ligar(olhar);
  a.partilhar("j", 1);
  a.partilhar("j", 2);
  await pausa(100);
  certo(
    vistos.every((v) => v === 2) && a.partilhado.get("j") === 2 && b.partilhado.get("j") === 2,
    "o próprio eco antigo não volta atrás: " + vistos,
  );
  a.partilhadoMudou.desligar(olhar);
  a.partilhar("k", null);
  await ate(() => !b.partilhado.has("k"));
  certo(!b.partilhado.has("k"), "apagar uma chave");
  await ate(() => a.latencia >= 0);

  // cortar tudo: os dois voltam sozinhos
  let religados = 0;
  a.religado.ligar(() => religados++);
  b.religado.ligar(() => religados++);
  servidor.cortar();
  await ate(() => religados === 2, 5000);
  await ate(() => a.jogadores.size === 2 && b.jogadores.size === 2);
  certo(religados === 2 && a.jogadores.size === 2, "religação automática: " + religados);

  b.sair();
  await ate(() => a.jogadores.size === 1);
  certo(
    a.jogadores.size === 1 && a.souAnfitriao && log.includes("a vê sair Rui"),
    "saída e anfitrião",
  );

  // mensagem acima do limite: o servidor fecha essa ligação
  const crua = new Ligacao(url, { religar: false });
  let codigo = 0;
  crua.fechada.ligar((c) => (codigo = c));
  await crua.aberta.esperar();
  crua.enviar({ t: "entrar", sala: "x".repeat(70000) });
  await ate(() => codigo);
  certo(codigo === 1009 || codigo === 1006, "limite de tamanho: " + codigo);

  const h = await pedir(`http://127.0.0.1:${servidor.porta}/`);
  certo(h.ok && h.dados.includes("Servidor de salas"), "pedir HTTP");
  const falha = await pedir("http://127.0.0.1:1/", { limite: 2000 });
  certo(!falha.ok && falha.estado === 0 && falha.erro, "pedir falhado não lança");

  a.sair();
  await ate(() => servidor.salas.size === 0);
  certo(servidor.salas.size === 0, "sala vazia é apagada");
  await servidor.parar();

  let erro = null;
  await new Multijogador(url).entrar("sala", { limite: 700 }).catch((e) => (erro = e));
  certo(erro, "sem servidor: entrar rejeita");

  const s = criarSuavizador(0.1, [1]);
  certo(s.ler(0) === null, "suavizador vazio");
  s.juntar([0, 3.1], 1);
  s.juntar([10, -3.1], 2);
  const v = s.ler(1.6);
  certo(
    Math.abs(v[0] - 5) < 1e-6 && Math.abs(Math.abs(v[1]) - Math.PI) < 0.01,
    "suavizador interpola e dá a volta nos ângulos: " + v,
  );
}

// ---------- erros: no aparelho do jogador só se desliga a peça que falhou ----------
{
  const { emDesenvolvimento } = await import("../motor/core/erros.js");
  const em = (href, ponte) => {
    globalThis.location = href && new URL(href);
    globalThis.AppBridge = ponte;
    const r = emDesenvolvimento();
    delete globalThis.location;
    delete globalThis.AppBridge;
    return r;
  };
  igual(
    [
      em("http://127.0.0.1:5000/x"),
      em("http://p-1.localhost:80/"),
      em("http://localhost/?jogador"),
      em("https://jogo.pt/"),
      em("http://127.0.0.1:5000/", { isNative: () => true }),
      em("http://127.0.0.1/", { isNative: () => false }),
    ],
    [true, true, false, false, false, true],
    "modo pelo endereço",
  );
  igual(
    [emDesenvolvimento(true), emDesenvolvimento(false)],
    [true, false],
    "modo pedido pelo jogo",
  );

  const arvoreCom = (jogador) => {
    const a = new Arvore();
    const registados = [];
    a.jogo = { aguentar: (e, onde) => jogador && (registados.push(onde + ": " + e.message), true) };
    return [a, registados];
  };
  class Mau extends No {
    atualizar() {
      this.vezes = (this.vezes ?? 0) + 1;
      throw new Error("ai");
    }
  }
  class Bom extends No {
    atualizar() {
      this.vezes = (this.vezes ?? 0) + 1;
    }
  }
  const [a, registados] = arvoreCom(true);
  const mau = a.raiz.juntar(new Mau("mau"));
  const filho = mau.juntar(new Bom("filho"));
  const bom = a.raiz.juntar(new Bom("bom"));
  passos(a, 0.5);
  igual(
    [mau.vezes, mau._desligado, filho.vezes, bom.vezes, registados],
    [1, true, 30, 30, ["mau, atualizar(): ai"]],
    "o nó com erro desliga-se, os outros continuam",
  );
  // quem recebe um sinal e falha é que se desliga: quem o emite continua, e os outros recebem-no
  const s = new Sinal("tocou");
  const ouvidos = [];
  const surdo = a.raiz.juntar(new Bom("surdo"));
  surdo.ligar(s, () => {
    throw new Error("não");
  });
  bom.ligar(s, () => ouvidos.push(1));
  s.emitir();
  s.emitir();
  igual(
    [surdo._desligado, bom._desligado, ouvidos.length, registados.length],
    [true, false, 2, 2],
    "erro ao receber um sinal",
  );
  bom.tween().chamar(() => {
    throw new Error("tween");
  });
  passos(a, 0.1);
  igual([bom._desligado, bom.vezes, registados.length], [false, 36, 3], "erro numa animação");
  const [b] = arvoreCom(false);
  b.raiz.juntar(new Mau("mau"));
  let subiu = null;
  try {
    b.atualizar(1 / 60);
  } catch (e) {
    subiu = e.message;
  }
  igual(subiu, "ai", "em desenvolvimento o erro sobe");
}

console.log(`${feitas} verificações, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);
