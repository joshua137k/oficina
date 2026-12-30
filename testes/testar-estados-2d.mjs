// A árvore de animação sem esqueleto: com um SpriteAnimado2D, com um Animador (boneco por peças), e no editor 2D.
//   node testes/testar-estados-2d.mjs [pasta para as imagens, ou -] [parte]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  abrir,
  correrPartes,
  fotografar,
  pasta,
  pausa,
  semErros,
  servidor,
  verifica,
} from "./jogo-de-prova.mjs";
import { CENAS, folhaDeProva } from "./cenas-de-estados-2d.mjs";
import { fugasDoJogo } from "../programa/nucleo/medidas.mjs";
import { verificarProjeto } from "../programa/nucleo/verificar.mjs";

const pasta2d = join(dirname(pasta), "jogo2d");
const pedido = JSON.stringify({ tipo: "jogo2d", nome: "Prova 2D", pasta: pasta2d });
const projeto = await (
  await fetch(`${servidor.url}api/criar`, { method: "POST", body: pedido })
).json();
mkdirSync(join(pasta2d, "recursos"), { recursive: true });
writeFileSync(join(pasta2d, "recursos/folha.png"), folhaDeProva());

/** @param {string} nome @param {object[]} filhos */
function escrever(nome, filhos) {
  const cena = { formato: 1, raiz: { tipo: "No2D", nome: "Raiz", filhos } };
  writeFileSync(join(pasta2d, `cenas/${nome}.cena.json`), JSON.stringify(cena));
}
Object.entries(CENAS).forEach(([nome, filhos]) => escrever(nome, filhos));

const igual = (um, outro) => JSON.stringify(um) === JSON.stringify(outro);
const eIgual = (nome, visto, certo) => verifica(nome, igual(visto, certo), visto);
const perto = (um, outro, folga = 0.02) => Math.abs(um - outro) <= folga;

const PREPARAR = `
  globalThis.no = (nome) => __arvore.cena.obter(nome);
  // com o jogo em pausa os animadores não andam: levanta-se só enquanto se dão os passos
  globalThis.passos = (quantos) => {
    const era = __motor.pausado;
    __motor.pausado = false;
    for (let i = 0; i < quantos; i++) {
      __arvore.atualizar(1 / 60);
      __arvore.desenhar(1 / 60, 1);
    }
    __motor.pausado = era;
  };
  globalThis.arredondar = (valores) => Object.fromEntries(
    Object.entries(valores).map(([nome, v]) => [nome, typeof v === "number" ? +v.toFixed(2) : v]));
  globalThis.tecla = (code, tipo = "keydown") => dispatchEvent(new KeyboardEvent(tipo, { code }));
`;
/** Abre uma cena 2D. Com __motor.pausado = true, só anda com passos(n). @param {string} nome */
async function abrirCena(nome) {
  const endereco = `${servidor.enderecoDoJogo(projeto)}index.html?cena=cenas/${nome}.cena.json`;
  const pagina = await abrir(endereco, { largura: 960, altura: 540 });
  await pagina.ate("window.__motor?.tempo > 0.4 && !!window.__arvore?.cena", 30000);
  await pagina.avaliar(`void (() => { ${PREPARAR} })()`);
  return pagina;
}

const HEROI = `(() => {
  const heroi = no("Heroi");
  const arvore = no("Heroi/Estados");
  return { ...arredondar(heroi.valoresDaAnimacao()), estado: arvore.estado(),
    anim: no("Heroi/Folha").aTocar };
})()`;
/** Espera até a condição ser verdade na página. */
const esperar = async (pagina, js) => verifica(js, await pagina.ate(js, 5000));

async function provarHeroi() {
  const pagina = await abrirCena("heroi");
  const ver = (js) => pagina.avaliar(js);
  await ver(`void no("Heroi/Estados").sinal("acabou").ligar((estado) => (globalThis.acabou = estado))`);
  await pagina.ate(`no("Heroi").noChao`, 5000);
  await pausa(150);
  const parado = { velocidade: 0, frente: 0, lado: 0, sobe: 0, noChao: true, trepa: false };
  eIgual("parado no chão", await ver(HEROI), { ...parado, estado: "chao", anim: "parado" });

  await ver(`tecla("KeyD")`);
  await pausa(300);
  const direita = { ...parado, velocidade: 6, frente: 6, lado: 6, estado: "chao", anim: "correr" };
  eIgual("para a direita: frente e lado positivos", await ver(HEROI), direita);
  await fotografar(pagina, "heroi-corre");
  await ver(`(tecla("KeyD", "keyup"), tecla("KeyA"))`);
  await pausa(300);
  eIgual("para a esquerda: lado negativo, frente positiva", await ver(HEROI), { ...direita, lado: -6 });
  await ver(`(tecla("KeyA", "keyup"), tecla("Space"))`);
  await pausa(150);
  const aSubir = await ver(HEROI);
  verifica("a saltar, sobe é positivo e não há chão", aSubir.sobe > 0 && !aSubir.noChao, aSubir);
  eIgual("e toca o salto", [aSubir.estado, aSubir.anim], ["ar", "saltar"]);
  await ver(`tecla("Space", "keyup")`);
  await esperar(pagina, `no("Heroi").valoresDaAnimacao().sobe < -2`);
  await esperar(pagina, `no("Heroi/Estados").estado() === "chao"`);

  await ver(`void no("Heroi/Estados").ligar("atacar")`);
  await esperar(pagina, `no("Heroi/Folha").aTocar === "atacar"`);
  await esperar(pagina, `no("Heroi/Estados").estado() === "chao" && acabou === "ataque"`);
  await ver(`void (no("Heroi").aTrepar = true)`);
  await esperar(pagina, `no("Heroi/Estados").estado() === "escada"`);
  semErros(pagina, "heroi");
  await pagina.fechar();
}

async function provarDeCima() {
  const pagina = await abrirCena("de-cima");
  const ver = (js) => pagina.avaliar(js);
  const LADOS = `(({ velocidade, frente, lado, sobe, noChao }) =>
    [velocidade, frente, lado, sobe, noChao])(${HEROI})`;
  for (const [code, para, certo] of [
    ["KeyW", "cima", [6, 6, 0, 0, true]],
    ["KeyS", "baixo", [6, -6, 0, 0, true]],
    ["KeyA", "esquerda", [6, 0, -6, 0, true]],
  ]) {
    await ver(`tecla("${code}")`);
    await pausa(200);
    eIgual(`visto de cima, para ${para}`, (await ver(LADOS)).map((v) => v || (v === false ? v : 0)), certo);
    await ver(`tecla("${code}", "keyup")`);
  }
  const medido = await ver(`(() => {
    const guarda = no("Guarda");
    guarda.mover(-2 / 60, 0);
    guarda.atualizar(1 / 60);
    return arredondar(guarda.valoresDaAnimacao());
  })()`);
  eIgual("sem o controlo pronto, mede o que o guião pede", [medido.velocidade, medido.lado], [2, -2]);
  semErros(pagina, "de-cima");
  await pagina.fechar();
}

async function provarInimigo() {
  const pagina = await abrirCena("inimigo");
  const ver = (js) => pagina.avaliar(js);
  await esperar(pagina, `no("Vigia").noChao && no("Vigia/Folha").aTocar === "andar"`);
  const visto = await ver(`(async () => {
    const estados = new Set();
    for (let i = 0; i < 20; i++) {
      estados.add(no("Vigia/Estados").estado());
      await new Promise((feito) => setTimeout(feito, 50));
    }
    const { velocidade, frente, noChao } = no("Vigia").valoresDaAnimacao();
    return { estados: [...estados], velocidade: +velocidade.toFixed(1), frente: +frente.toFixed(1), noChao };
  })()`);
  eIgual("o inimigo a patrulhar anda, sempre no chão", visto, {
    estados: ["chao"],
    velocidade: 3.9,
    frente: 3.9,
    noChao: true,
  });
  semErros(pagina, "inimigo");
  await pagina.fechar();
}

async function provarSprite() {
  const pagina = await abrirCena("sprite");
  const ver = (js) => pagina.avaliar(js);
  await ver(`void (__motor.pausado = true)`);
  await ver(`void (globalThis.folha = no("Folha"), globalThis.estados = no("Folha/Estados"))`);
  const comVelocidade = (v) => ver(`(estados.por("velocidade", ${v}), passos(1), folha.aTocar)`);
  await ver(`void estados.por("noChao", true)`);
  eIgual("a mistura escolhe a de maior peso", await comVelocidade(1.4), "parado");
  eIgual("passa a outra quando ela pesa mais", await comVelocidade(1.6), "andar");
  eIgual("no empate fica a que estava", await comVelocidade(1.5), "andar");
  const fases = await ver(`(() => {
    passos(9);
    const antes = folha.fase;
    estados.por("velocidade", 6);
    passos(1);
    return [antes, folha.fase, folha.aTocar];
  })()`);
  verifica("trocar de andar para correr não perde o passo", perto(fases[0], fases[1], 0.1), fases);
  const uma = await ver(`(() => {
    estados.ir("ataque");
    passos(6);
    const meio = [folha.aTocar, folha.terminou];
    passos(12);
    return [...meio, estados.estado()];
  })()`);
  eIgual("ir() troca já, e «noFim» volta quando ela acaba", uma, ["atacar", false, "chao"]);
  const quadros = await ver(`(() => {
    const andou = (velocidade) => {
      folha.tocar("andar", { reiniciar: true, velocidade });
      const antes = folha._tempo;
      folha.atualizar(0.05);
      return +(folha._tempo - antes).toFixed(3);
    };
    return [andou(1), andou(0.5), andou(-1)];
  })()`);
  eIgual("a velocidade conta, e negativa anda para trás", quadros, [0.05, 0.025, -0.05]);
  const erro = await ver(`(() => { try { estados.ir("voar"); } catch (e) { return e.message; } })()`);
  verifica("um estado que não existe diz-se", /«voar»/.test(erro), erro);
  semErros(pagina, "sprite");

  await ver(`void (() => {
    const grafo = structuredClone(estados.grafo);
    grafo.camadas.push({ nome: "Bracos", inicial: "nada", ossos: ["braco"], estados: { nada: {} } });
    grafo.camadas[0].estados.ataque.anim = "voar";
    estados.definir("grafo", grafo);
    estados.por("noChao", true);
    passos(3);
  })()`);
  const ditos = pagina.consola.filter(({ tipo }) => tipo === "erro").map(({ texto }) => texto);
  const umSo = ditos.length === 1 && /ossos de um Modelo/.test(ditos[0]);
  verifica("as camadas a mais dão um erro só, e claro", umSo, ditos);
  eIgual("e a primeira continua", await ver(`estados.estado()`), "chao");
  await pagina.fechar();
}

/** O lugar da mão no mundo: diz se a rotação foi à volta do ombro e se os filhos foram atrás. */
const MAO = `no("Boneco/Tronco/Braco/Mao").mundo2d`;

async function provarBoneco() {
  const pagina = await abrirCena("boneco");
  const ver = (js) => pagina.avaliar(js);
  await ver(`void (__motor.pausado = true)`);
  await ver(`void (globalThis.estados = no("Boneco/Estados"), globalThis.anim = no("Boneco/Anim"))`);
  await ver(`void (globalThis.perna = no("Boneco/Tronco/Perna"), globalThis.tronco = no("Boneco/Tronco"))`);
  await ver("passos(2)");
  eIgual("a árvore conduz o Animador", await ver("[estados.estado(), anim.atual, perna.rot]"), ["chao", "parado", 0]);
  await ver(`(estados.por("passo", 0.5), passos(2))`);
  const meio = await ver("[perna.rot, tronco.pos[1]]");
  verifica("a meio, metade de cada animação", perto(meio[0], 20) && perto(meio[1], 0.1), meio);
  await ver(`(estados.por("passo", 1), passos(2))`);
  const inteiro = await ver("[perna.rot, tronco.pos[1]]");
  verifica("e com o peso todo, a segunda", perto(inteiro[0], 40) && perto(inteiro[1], 0.2), inteiro);
  await ver(`(estados.por("ritmo", 2), passos(1))`);
  eIgual("a velocidade vem de um valor", await ver("anim._camadas.at(-1).velocidade"), 2);

  await ver(`(estados.por("ritmo", 1), estados.por("passo", 0), estados.ligar("acenar"), passos(20))`);
  const aceno = await ver(`({ estado: estados.estado(), rot: no("Boneco/Tronco/Braco").rot,
    x: ${MAO}.x, y: ${MAO}.y, balao: no("Boneco/Balao").aTocar, tronco: tronco.pos[1] })`);
  verifica("o gatilho levanta o braço", aceno.estado === "aceno" && perto(aceno.rot, 90), aceno);
  verifica("roda à volta do ombro e a mão vai atrás", perto(aceno.x, 1.25) && perto(aceno.y, 0.5), aceno);
  eIgual("a pista «clip» toca no sprite", aceno.balao, "atacar");
  verifica("o que o estado não mexe volta ao sítio", perto(aceno.tronco, 0), aceno);
  await fotografar(pagina, "boneco-acena");
  await ver("passos(20)");
  const fim = await ver(`[estados.estado(), no("Boneco/Tronco/Braco").rot]`);
  verifica("no fim volta ao chão e o braço desce", fim[0] === "chao" && perto(fim[1], 0), fim);
  await ver(`void anim.definir("animacoes", structuredClone(anim.animacoes))`);
  await ver(`(estados.por("passo", 1), passos(2))`);
  const refeito = await ver("perna.rot");
  verifica("refeito o Animador, a árvore recomeça", perto(refeito, 40), refeito);
  const erro = await ver(`(() => {
    const grafo = structuredClone(estados.grafo);
    grafo.camadas.push({ nome: "Bracos", inicial: "nada", ossos: ["b"], estados: { nada: {} } });
    estados.definir("grafo", grafo);
    try { estados.ir("nada", { camada: "Bracos" }); } catch (e) { return e.message; }
  })()`);
  verifica("ir() numa camada a mais explica-se", /outra ArvoreDeAnimacao/.test(erro), erro);
  await pagina.fechar();
}

async function provarVirado() {
  const pagina = await abrirCena("virado");
  const sitios = await pagina.avaliar(`(() => {
    const sitio = (lado) => {
      const boneco = __arvore.cena.obter(lado + "/Boneco");
      boneco.obter("Tronco/Braco").rot = 60;
      const { x, y } = boneco.obter("Tronco/Braco/Mao").mundo2d;
      return [x, y];
    };
    return { virado: sitio("Virado"), direito: sitio("Direito") };
  })()`);
  const { virado, direito } = sitios;
  const espelho = perto(virado[0], -direito[0], 1e-6) && perto(virado[1], direito[1], 1e-6);
  verifica("num pai virado, o boneco é o espelho do outro", espelho, sitios);
  await pausa(200);
  await fotografar(pagina, "boneco-virado");
  semErros(pagina, "virado");
  await pagina.fechar();
}

async function provarVerificador() {
  const ficheiro = join(pasta2d, "cenas/boneco.cena.json");
  const era = readFileSync(ficheiro, "utf8");
  const limpo = await verificarProjeto(projeto);
  verifica("o verificador aceita sprites e animadores", !limpo.erros.length, limpo.erros);
  const cena = JSON.parse(era);
  const { filhos } = cena.raiz.filhos[1];
  const estados = filhos.at(-1).props;
  estados.grafo.camadas[0].estados.aceno.anim = "voar";
  estados.grafo.camadas.push({ nome: "Bracos", inicial: "nada", ossos: ["b"], estados: { nada: {} } });
  filhos.at(-2).props.animacoes.acenar.pistas[1].chaves[0].v = "gritar";
  const dizer = async () => {
    writeFileSync(ficheiro, JSON.stringify(cena));
    const { erros } = await verificarProjeto(projeto);
    return erros.map(({ mensagem }) => mensagem).join(" | ");
  };
  const frases = await dizer();
  verifica("diz a animação que o Animador não tem", /«Anim» não tem a animação «voar»/.test(frases), frases);
  verifica("e a que o sprite de um clip não tem", /«Balao» não tem a animação «gritar»/.test(frases), frases);
  verifica("e que as camadas pedem ossos", /«Bracos»: só um Modelo tem ossos/.test(frases), frases);
  estados.modelo = "../Tronco";
  const errado = await dizer();
  verifica("e um alvo que não se anima", /«\.\.\/Tronco», que é um Sprite2D/.test(errado), errado);
  writeFileSync(ficheiro, era);
}

async function provarFugas() {
  for (const cena of ["heroi", "boneco"]) {
    const { ok, contas, erros } = await fugasDoJogo(servidor, projeto, {
      cena: `cenas/${cena}.cena.json`,
      vezes: 5,
    });
    const mas = contas.filter(({ fuga }) => fuga).concat(erros);
    verifica(`recarregar «${cena}» não deixa nada para trás`, ok && !erros.length, mas);
  }
}

const { provarEditor } = await import("./estados-2d-no-editor.mjs");

await correrPartes({
  heroi: provarHeroi,
  deCima: provarDeCima,
  inimigo: provarInimigo,
  sprite: provarSprite,
  boneco: provarBoneco,
  virado: provarVirado,
  verificador: provarVerificador,
  fugas: provarFugas,
  editor: () => provarEditor(projeto),
});
