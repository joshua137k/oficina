// Jogos sem janela: a mesma cena no browser e em Node tem de dar o mesmo, nas duas físicas. E um servidor a sério.
//   node testes/testar-sem-janela.mjs [- <uma só parte>]
//   As partes: jogo, real, comandos, salas, tempo, viagem, enfeites, erros, servidor, exportado.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  abrirCena,
  correrPartes,
  pasta,
  pausa,
  projeto,
  semErros,
  servidor,
  verifica,
} from "./jogo-de-prova.mjs";
import { PASSOS, escreverProva } from "./sem-janela/cenas.mjs";
import { exportarProjeto } from "../programa/nucleo/exportar.mjs";
import { abrirJogo } from "../motores/GameEngine/motor/sem-janela/index.js";
import { Multijogador } from "../motores/GameEngine/motor/net/index.js";

const OFICINA = join(import.meta.dirname, "..");
const LIGAR = join(OFICINA, "motores/GameEngine/ferramentas/ligar-ao-motor.mjs");

/**
 * Em metros. A física é o mesmo .wasm e dá os mesmos bits. Mas os guiões e o motor usam Math.sin e Math.atan2,
 * que cada versão do V8 pode arredondar de outra maneira: o Chrome e o Node raramente têm a mesma.
 */
const FOLGA = 0.001;
/**
 * Em metros, com o browser ao seu ritmo: lá, um corpo está onde se desenha, entre os dois últimos passos.
 * Um passo de atraso a 5 m/s são 8 cm.
 */
const FOLGA_AO_VIVO = 0.08;

escreverProva();

/** @param {"jogo" | "real"} qual */
async function porFisica(qual) {
  const pedido = JSON.stringify({ id: projeto.id, qual });
  await fetch(servidor.url + "api/fisica", { method: "POST", body: pedido });
}

/**
 * @param {string} nome
 * @param {object} [mais]
 */
const abrir = (nome, mais = {}) => abrirJogo({ pasta, cena: `cenas/${nome}.cena.json`, ...mais });

/**
 * @param {number[]} um
 * @param {number[]} outro
 */
const distancia = (um, outro) => Math.hypot(...um.map((valor, eixo) => valor - outro[eixo]));

/**
 * A maior distância entre os mesmos nós nas mesmas fotografias.
 * @param {object} umas
 * @param {object} outras
 * @param {string[]} [menos] Os nós que não contam.
 * @returns {{ metros: number, onde: string }}
 */
function maiorDesvio(umas, outras, menos = []) {
  let pior = { metros: 0, onde: "" };
  for (const [passo, foto] of Object.entries(umas)) {
    for (const [nome, lugar] of Object.entries(foto)) {
      if (menos.includes(nome)) continue;
      const metros = distancia(lugar, outras[passo][nome]);
      if (!(metros <= pior.metros)) pior = { metros, onde: `${nome}, passo ${passo}` };
    }
  }
  return pior;
}

/** O que corre na página: a cena de novo, com os passos dados à mão e o relógio parado. */
const PASSO_A_PASSO = `(async () => {
  const { DT, assentar, darPasso } = await import(new URL("./motor/core/passo.js", document.baseURI));
  const jogo = __motor;
  jogo.parar();
  __arvore._aCorrer = false;
  performance.now = () => 0;
  await __arvore.irPara("cenas/cenario.cena.json");
  for (let passo = 0; passo < ${PASSOS}; passo++) {
    darPasso(jogo);
    assentar(jogo, DT, 1);
    jogo.render.avancar(DT);
    await new Promise((seguir) => setTimeout(seguir, 0));
  }
  return __arvore.valores.diario;
})()`;

/**
 * O diário do cenário, em Node.
 * @param {boolean} depoisDeOutra Abre o cenário com outra cena já a correr, como a página do «passo a passo».
 * @returns {Promise<object>}
 */
async function correrAqui(depoisDeOutra) {
  const jogo = await abrir(depoisDeOutra ? "vazia" : "cenario");
  if (!depoisDeOutra) {
    await jogo.deixarPassar(PASSOS);
    return acabar(jogo);
  }
  jogo.avancar(60);
  const relogio = performance.now;
  // a Navegacao trabalha por tempo de relógio: parado, faz o mapa todo de uma vez nos dois lados
  performance.now = () => 0;
  await jogo.irPara("cenas/cenario.cena.json");
  await jogo.deixarPassar(PASSOS);
  performance.now = relogio;
  return acabar(jogo);
}

/** @param {import("../motores/GameEngine/motor/sem-janela/index.js").JogoSemJanela} jogo */
function acabar(jogo) {
  const { diario } = jogo.arvore.valores;
  verifica("sem erros em Node", !jogo.jogo.registo.erros.length, jogo.jogo.registo.erros);
  jogo.fechar();
  return diario;
}

/** @param {"jogo" | "real"} qual */
async function comparar(qual) {
  await porFisica(qual);
  const pagina = await abrirCena("vazia");
  const nele = await pagina.avaliar(PASSO_A_PASSO);
  semErros(pagina, "passo a passo");
  const aqui = await correrAqui(true);

  const sinais = aqui.sinais.map(([passo, nome]) => `${passo} ${nome}`);
  const osDele = nele.sinais.map(([passo, nome]) => `${passo} ${nome}`);
  verifica(
    `os mesmos ${sinais.length} sinais, nos mesmos passos`,
    sinais.join() === osDele.join(),
    { sinais, osDele },
  );
  const desvio = maiorDesvio(aqui.fotos, nele.fotos);
  const fotos = Object.keys(aqui.fotos).length;
  verifica(
    `os mesmos lugares em ${PASSOS} passos (${fotos} fotografias; o maior desvio: ${desvio.metros} m)`,
    fotos === PASSOS / 60 && desvio.metros <= FOLGA,
    desvio,
  );
  const houve = (nome) => aqui.sinais.some(([, sinal]) => sinal === nome);
  const esperados = [
    ...["Nav.pronta", "Mau.desconfiou", "Mau.viu", "Mau.atacou", "Heroi.levou", "Heroi.saltou"],
    ...["Zona.entrou", "Zona.saiu", "Relogio.fim", "Tiro.acertou", "Sala/Alarme.entrou"],
  ];
  const faltam = esperados.filter((nome) => !houve(nome));
  verifica("aconteceu tudo o que se queria comparar", !faltam.length, faltam);
  const caminho = Object.values(aqui.fotos).map((foto) => foto.Mau);
  verifica(
    "o inimigo deu a volta ao muro",
    caminho[0][0] < 0 && caminho.at(-1)[0] > 0 && caminho.some(([, , z]) => z > 4 || z < -8),
    caminho,
  );

  const aoVivo = await abrirCena("cenario");
  await aoVivo.ate(`__arvore.valores.diario?.fotos[${PASSOS}]`, 60000);
  const corrido = await aoVivo.avaliar("__arvore.valores.diario");
  const solta = await correrAqui(false);
  // o Mau depende de quando a Navegacao ficou pronta, e atira o Heroi para onde lhe acerta
  const solto = maiorDesvio(solta.fotos, corrido.fotos, ["Mau", "Heroi"]);
  verifica(
    `e com o browser ao seu ritmo, perto (${solto.metros.toFixed(4)} m)`,
    solto.metros <= FOLGA_AO_VIVO,
    solto,
  );
  const nomes = (diario) => [...new Set(diario.sinais.map(([, nome]) => nome))].sort().join();
  verifica("com os mesmos sinais", nomes(solta) === nomes(corrido), corrido.sinais);
}

async function comandos() {
  await porFisica("jogo");
  const jogo = await abrir("vazia");
  const boneco = await jogo.juntar("cenas/jogador.cena.json", { pos: [2, 0, 3], nome: "Ana" });
  jogo.avancar(20);
  boneco.comandar({ x: 0, y: 1, rumo: 0, botoes: [] });
  jogo.avancar(60);
  const [x, , z] = boneco.mundo;
  verifica("em frente com rumo 0 é -Z", Math.abs(x - 2) < 0.1 && z < 0, boneco.mundo);
  boneco.comandar({ x: 0, y: 0, rumo: 0, botoes: ["saltar"] });
  let saltos = 0;
  jogo.ligar("Ana", "saltou", () => saltos++);
  jogo.avancar(120);
  verifica("um botão que fica em baixo só salta uma vez", saltos === 1, saltos);
  boneco.comandar({ x: 1e9, y: "olá", rumo: NaN, botoes: "saltar" });
  const antes = boneco.mundo[0];
  jogo.avancar(60);
  const andou = boneco.mundo[0] - antes;
  verifica("comandos com lixo não dão velocidade a mais", andou > 1 && andou < 8, andou);
  boneco.comandar(null);
  jogo.avancar(30);
  const parado = [...boneco.mundo];
  jogo.avancar(30);
  verifica("comandar(null) larga-a", distancia(parado, boneco.mundo) < 0.01, boneco.mundo);
  const fim = boneco.mover([-1, 0, 0]);
  verifica("mover() responde logo", Math.abs(fim[0] - parado[0] + 1) < 0.08, { parado, fim });
  verifica("grupo()", jogo.grupo("jogador").length === 1 && jogo.obter("Ana") === boneco);
  boneco.libertar();
  jogo.avancar(2);
  verifica("e sai com libertar()", !jogo.grupo("jogador").length && !jogo.obter("Ana"));
  jogo.fechar();

  const lago = await abrir("boiar");
  lago.avancar(300);
  const alturas = [lago.obter("Tronco").mundo[1], lago.obter("Pedra").mundo[1]];
  verifica("a água faz boiar", alturas[0] > -1 && alturas[1] < -20, alturas);
  lago.fechar();

  const multidao = await abrir("multidao");
  const horda = multidao.obter("Horda");
  multidao.ligar("Heroi", "levou", () => (horda.acertaram = true));
  await multidao.deixarPassar(900);
  verifica("a Multidao persegue e acerta", horda.acertaram === true, horda.mundo);
  verifica("sem erros", !multidao.jogo.registo.erros.length, multidao.jogo.registo.erros);
  multidao.fechar();
}

async function salas() {
  const [uma, outra] = await Promise.all([abrir("vazia"), abrir("vazia")]);
  const ana = await uma.juntar("cenas/jogador.cena.json", { nome: "Ana" });
  const rui = await outra.juntar("cenas/jogador.cena.json", { nome: "Rui" });
  ana.comandar({ x: 1, y: 0 });
  uma.avancar(60);
  outra.avancar(30);
  verifica("duas salas não se misturam", ana.mundo[0] > 1 && Math.abs(rui.mundo[0]) < 0.01);
  verifica("cada uma com o seu tempo", uma.passos === 60 && outra.passos === 30);
  uma.fechar();
  outra.avancar(30);
  verifica("fechar uma não para a outra", outra.passos === 60 && rui.mundo[1] > -0.1, rui.mundo);
  let recusa = "";
  try {
    uma.avancar();
  } catch (erro) {
    recusa = erro.message;
  }
  verifica("avançar uma fechada diz porquê", recusa.includes("fechado"), recusa);
  outra.fechar();
}

async function tempo() {
  const jogo = await abrir("vazia");
  let dados = 0;
  for (let vez = 0; vez < 20; vez++) dados += jogo.passar(0.05);
  verifica("20 vezes 0,05 s são 60 passos", dados === 60, dados);
  verifica("um atraso grande não se recupera todo", jogo.passar(10) === 15);
  verifica("e o resto esquece-se", jogo.passar(0) === 0);
  const antes = jogo.passos;
  jogo.correr();
  await pausa(1000);
  jogo.parar();
  const sozinho = jogo.passos - antes;
  verifica("correr() segue o relógio", sozinho > 40 && sozinho < 75, sozinho);
  await pausa(100);
  verifica("parar() para", jogo.passos === antes + sozinho);
  jogo.fechar();
}

async function viagem() {
  const jogo = await abrir("viagem");
  await jogo.deixarPassar(120);
  await pausa(100);
  await jogo.deixarPassar(5);
  verifica("this.carregar() lê do disco", jogo.arvore.valores.dados?.vida === 12);
  verifica("um guião troca de cena", !!jogo.obter("Fim") && !jogo.obter("Viajante"));
  await jogo.irPara("cenas/vazia.cena.json");
  verifica("e o servidor também", !!jogo.obter("Chao"));
  let recusa = "";
  await jogo.irPara("cenas/nenhuma.cena.json").catch((erro) => (recusa = erro.message));
  verifica("uma cena que não existe diz qual é", recusa.includes("nenhuma"), recusa);
  jogo.fechar();
}

async function enfeites() {
  for (const qual of ["jogo", "real"]) {
    await porFisica(qual);
    const jogo = await abrir("enfeites");
    await jogo.deixarPassar(120);
    const { erros } = jogo.jogo.registo;
    verifica(`o que só se vê e se ouve não falha (${qual})`, !erros.length, erros);
    const fim = jogo.arvore.valores.vaidoso;
    verifica("o guião que lhes mexe chegou ao fim", fim === "cheguei ao fim", fim);
    verifica("e a interface guarda o que se escreve", jogo.obter("Placar").texto === "Pontos");
    jogo.fechar();
  }
  await porFisica("jogo");
}

async function erros() {
  const vistos = [];
  const jogo = await abrir("partida", { aoErro: (erro, onde) => vistos.push(onde) });
  jogo.avancar(60);
  const altura = jogo.obter("Caixa").mundo[1];
  verifica("um guião que falha não para o resto", altura < 1, altura);
  verifica(
    "e diz-se uma vez, com o ficheiro e o nó",
    vistos.length === 1 && vistos[0].includes("guioes/partido.js") && vistos[0].includes("Partido"),
    vistos,
  );
  jogo.fechar();
  const severo = await abrir("partida", { pararNoErro: true });
  let atirado = null;
  try {
    severo.avancar(60);
  } catch (erro) {
    atirado = erro;
  }
  verifica("com pararNoErro, avancar() atira-o", atirado instanceof TypeError, atirado?.message);
  severo.fechar();
  let recusa = "";
  await abrirJogo({ pasta: OFICINA }).catch((erro) => (recusa = erro.message));
  verifica("uma pasta que não é projeto", recusa.includes("projeto.json"), recusa);
}

/**
 * Corre o servidor.mjs do guia à parte, como se corre um servidor.
 * @param {string} onde A pasta do projeto
 * @param {string[]} argumentos Os do Node
 */
async function arrancar(onde, argumentos) {
  const ambiente = { ...process.env, PORT: "0" };
  const filho = spawn(process.execPath, [...argumentos, "servidor.mjs"], { cwd: onde, env: ambiente });
  const saida = { texto: "" };
  for (const cano of [filho.stdout, filho.stderr]) cano.on("data", (pedaco) => (saida.texto += pedaco));
  for (let vez = 0; vez < 100 && !/ws:\S+/.test(saida.texto); vez++) await pausa(100);
  const [endereco] = saida.texto.match(/ws:\S+/) ?? [""];
  return { filho, saida, endereco };
}

/**
 * Entra numa sala, anda para +X durante um segundo e meio, e diz o que o servidor respondeu.
 * @param {string} endereco
 */
async function jogarNaRede(endereco) {
  const rede = new Multijogador(endereco);
  let ultimo = null;
  rede.estado.ligar((estado) => (ultimo = estado));
  await rede.entrar("arena1", { nome: "Rui" });
  for (let vez = 0; vez < 50 && !ultimo?.jogadores[rede.id]; vez++) await pausa(100);
  const primeiro = ultimo;
  rede.enviarEntrada({ x: 1, y: 0, rumo: 0, botoes: [] });
  await pausa(1500);
  rede.enviarEntrada({ x: 0, y: 0, rumo: 0, botoes: [] });
  await pausa(200);
  return { rede, primeiro, ultimo, agora: () => ultimo };
}

async function servidorDoGuia() {
  const { filho, saida, endereco } = await arrancar(pasta, ["--import", pathToFileURL(LIGAR).href]);
  try {
    const { rede, primeiro, ultimo, agora } = await jogarNaRede(endereco);
    const andou = ultimo.jogadores[rede.id].pos[0] - primeiro.jogadores[rede.id].pos[0];
    verifica("o servidor do guia anda com o jogador", andou > 2 && andou < 9, andou);
    const passeio = distancia(primeiro.monstros.Mau.pos, ultimo.monstros.Mau.pos);
    verifica("e o monstro dele persegue", passeio > 0.5, passeio);

    const ficheiro = join(pasta, "cenas/cliente.cena.json");
    const cena = JSON.parse(readFileSync(ficheiro, "utf8"));
    cena.raiz.filhos.at(-1).guiao.props = { endereco };
    writeFileSync(ficheiro, JSON.stringify(cena));
    const pagina = await abrirCena("cliente");
    await pagina.ate(`no("Rede").guiao.vistos.size === 2`, 10000);
    const guiao = await pagina.avaliar(`(() => {
      const { rede, eu, vistos } = no("Rede").guiao;
      const lugares = Object.fromEntries([...vistos].map(([quem, visto]) => [quem, [...visto.no.mundo]]));
      return { id: rede.id, eu: [...eu.mundo], lugares };
    })()`);
    const outro = guiao.lugares[rede.id] ?? [99, 99, 99];
    verifica(
      "no browser, o jogador vê o outro onde ele está, e o monstro",
      distancia(outro, agora().jogadores[rede.id].pos) < 0.3 && !!guiao.lugares.Mau,
      { guiao, agora: agora() },
    );
    await pagina.avaliar(`dispatchEvent(new KeyboardEvent("keydown", { code: "KeyD", key: "d" }))`);
    await pausa(1000);
    await pagina.avaliar(`dispatchEvent(new KeyboardEvent("keyup", { code: "KeyD", key: "d" }))`);
    await pausa(300);
    const noServidor = agora().jogadores[guiao.id].pos;
    const noBrowser = await pagina.avaliar(`[...no("Rede").guiao.eu.mundo]`);
    verifica(
      "o que ele carrega chega ao servidor, e os dois concordam",
      distancia(noServidor, guiao.eu) > 1 && distancia(noServidor, noBrowser) < 1.5,
      { antes: guiao.eu, noServidor, noBrowser },
    );
    semErros(pagina, "cliente");
    rede.sair();
    await pausa(300);
    const restam = await pagina.avaliar(`[...no("Rede").guiao.vistos.keys()]`);
    verifica("quem sai deixa de se ver", restam.join() === "Mau", restam);
    await pagina.fechar?.();
    verifica("o servidor não se queixou", saida.texto.trim().split("\n").length === 1, saida.texto);
  } finally {
    filho.kill();
  }
}

async function exportado() {
  await porFisica("real");
  const destino = join(pasta, "..", "exportado");
  const { corre, texto } = await exportarProjeto(pasta, destino);
  verifica("exporta com o Rust", corre, texto);
  const { filho, saida, endereco } = await arrancar(destino, []);
  try {
    const { rede, primeiro, ultimo } = await jogarNaRede(endereco);
    const andou = ultimo.jogadores[rede.id].pos[0] - primeiro.jogadores[rede.id].pos[0];
    verifica("um projeto exportado corre só com «node servidor.mjs»", andou > 2, { andou, saida });
    rede.sair();
  } finally {
    filho.kill();
  }
  // o motor da Oficina abre um projeto que traz o seu: usa o que vem lá dentro
  const jogo = await abrirJogo({ pasta: destino, cena: "cenas/partida.cena.json" });
  jogo.avancar(30);
  verifica("e a Oficina também o abre", jogo.obter("Caixa").mundo[1] < 5);
  jogo.fechar();
}

await correrPartes({
  jogo: () => comparar("jogo"),
  real: () => comparar("real"),
  comandos,
  salas,
  tempo,
  viagem,
  enfeites,
  erros,
  servidor: servidorDoGuia,
  exportado,
});
