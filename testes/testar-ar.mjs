// O ar da cena: o vento do nó Vento, o calor dos fogos e quem os segue.
//   node testes/testar-ar.mjs [pasta para as imagens, ou -] [parte]
import { execFileSync } from "node:child_process";
import { cpSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Session } from "node:inspector/promises";
import {
  abrirCena,
  correrPartes,
  criarNo,
  escreverCenas,
  fotografar,
  pasta,
  pausa,
  projeto,
  servidor,
  semErros,
  verifica,
} from "./jogo-de-prova.mjs";
import { lerPng } from "./imagens.mjs";
import { abrir as abrirPagina } from "../programa/nucleo/ver.mjs";
import { Ar, arDe } from "../motores/GameEngine/motor/cena/ar.js";
import { Pluma, potenciaDaChama } from "../motores/GameEngine/motor/cena/calor.js";
import { Vento } from "../motores/GameEngine/motor/cena/vento.js";
import { Agitador, Fogo } from "../motores/GameEngine/motor/cena/fluidos.js";

const cena = [
  criarNo("Ambiente", "Ceu", { qualidade: "normal" }),
  criarNo("Sol", "Sol", { rot: [-40, 35, 0], sombra: false }),
  criarNo("Camara", "Camara", { pos: [0, 3, 11], rot: [-6, 0, 0] }),
  criarNo("Malha", "Chao", { forma: "plano", tamanho: [60, 1, 60], cor: "#606860" }),
];
const fumo = (nome, props) => criarNo("Fumo", nome, { pos: [-2, 0, 0], vento: [0, 0], altura: 5, ...props });
const fogo = (nome, props) => criarNo("Fogo", nome, { pos: [2, 0, 0], fagulhas: 0, ...props });
// a soprar para +X: a frente do nó é -Z, rodada -90 graus
const sopro = (props) => criarNo("Vento", "Vento", { rot: [0, -90, 0], forca: 5, ...props });
escreverCenas({
  nada: cena,
  parado: [...cena, fumo("Fumo"), fogo("Fogo")],
  visto: [...cena, sopro(), fumo("Fumo"), fogo("Fogo")],
  segue: [...cena, sopro(), fumo("Fumo", { segueVento: true }), fogo("Fogo", { segueVento: true })],
});

const outros = (segueVento) => [
  sopro(),
  criarNo("NevoaRasteira", "Nevoa", { pos: [-4, 0, -2], area: [6, 6], vento: [0, 0], segueVento }),
  criarNo("Particulas", "Po", { pos: [4, 1, 0], imagem: "fumo", atrito: 2, segueVento }),
  criarNo("Particulas", "Placa", { pos: [4, 3, 0], imagem: "fumo", naPlaca: true, quantas: 500, atrito: 2, segueVento }),
  criarNo("Agitador", "Roda", { pos: [0, 0, 6] }),
];
escreverCenas({ outrosSem: [...cena, ...outros(false)], outrosCom: [...cena, ...outros(true)] });

const perto = (visto, certo, folga) => Math.abs(visto - certo) <= folga;
/** Um ar sem página, para as contas. */
function arNovo(tempo = 0) {
  const jogo = { tempo };
  return { jogo, ar: new Ar({ jogo }) };
}
/** @param {Ar} ar @param {number[]} ponto */
const ler = (ar, ponto) => [...ar.em(ponto, new Float32Array(4))];
function comVento(props, tempo = 0) {
  const tudo = arNovo(tempo);
  const vento = new Vento("Vento", props);
  tudo.ar.juntarVento(vento);
  return { ...tudo, vento };
}
function comFogo(...lista) {
  const tudo = arNovo();
  tudo.fogos = lista.map((props) => {
    const fogoNovo = new Fogo("Fogo", props);
    fogoNovo._vivo = 1;
    tudo.ar.juntarCalor(fogoNovo);
    return fogoNovo;
  });
  return tudo;
}

function provarNada() {
  const { ar } = arNovo();
  verifica("sem nada: parado e a 20 graus", JSON.stringify(ler(ar, [1, 2, 3])) === "[0,0,0,20]", ler(ar, [1, 2, 3]));
  verifica("sem nada: ha é falso", ar.ha === false);
}

function provarDirecao() {
  for (const rot of [[0, 0, 0], [0, 90, 0], [0, -90, 0], [30, 45, 0], [90, 0, 0]]) {
    const { ar, vento } = comVento({ rot, forca: 4 });
    const certo = vento.frente.map((v) => v * 4);
    const visto = ler(ar, [7, 1, -3]);
    verifica(
      `rot [${rot}]: sopra para a frente do nó a 4 m/s`,
      certo.every((v, i) => perto(visto[i], v, 1e-5)) && ar.ha,
      { visto, certo },
    );
  }
  const { ar, vento } = comVento({ forca: 4 });
  vento.visivel = false;
  verifica("um Vento escondido não sopra", !ar.ha && ler(ar, [0, 0, 0])[2] === 0);
}

/** O maior salto entre pontos vizinhos, a andar de um sítio a outro: do vento ou, com graus, da temperatura. */
function degraus(ar, de, ate, passo = 0.01, graus = false) {
  const passos = Math.ceil(Math.hypot(...ate.map((v, i) => v - de[i])) / passo);
  const valores = (ponto) => (graus ? [ler(ar, ponto)[3]] : ler(ar, ponto).slice(0, 3));
  let anterior = valores(de);
  let maior = 0;
  for (let p = 1; p <= passos; p++) {
    const agora = valores(de.map((v, i) => v + ((ate[i] - v) * p) / passos));
    maior = Math.max(maior, Math.hypot(...agora.map((v, i) => v - anterior[i])));
    anterior = agora;
  }
  return maior;
}

function provarZonas() {
  const zonas = [
    { nome: "caixa", props: { forma: "caixa", tamanho: [4, 2, 4] }, dentro: [0, 0, 0], fora: [2.1, 0, 0], linha: [[0, 0, 0], [3, 0, 0]] },
    { nome: "caixa rodada", props: { forma: "caixa", tamanho: [8, 2, 2], rot: [0, 90, 0] }, dentro: [0, 0, 3], fora: [3, 0, 0], linha: [[0, 0, 0], [0, 0, 5]] },
    { nome: "esfera", props: { forma: "esfera", raio: 3 }, dentro: [1, 1, 0], fora: [3.05, 0, 0], linha: [[0, 0, 0], [3, 2, 1]] },
    { nome: "cone", props: { forma: "cone", raio: 0.6, comprimento: 6, abertura: 30 }, dentro: [0, 0, -1], fora: [0, 0, 1], linha: [[0, 0, 1], [0, 0, -7]] },
  ];
  for (const zona of zonas) {
    const { ar } = comVento({ forca: 6, borda: 0.5, ...zona.props });
    const dentro = Math.hypot(...ler(ar, zona.dentro).slice(0, 3));
    const fora = Math.hypot(...ler(ar, zona.fora).slice(0, 3));
    const salto = degraus(ar, ...zona.linha);
    console.log(`         ${zona.nome}: dentro ${dentro.toFixed(2)} m/s, maior passo a 1 cm ${salto.toFixed(3)} m/s`);
    verifica(`${zona.nome}: sopra dentro e não fora`, dentro > 1 && fora === 0, { dentro, fora });
    verifica(`${zona.nome}: acaba na borda sem degrau`, salto < 0.2, salto);
  }
  const { ar } = comVento({ forma: "cone", raio: 0.5, comprimento: 6, forca: 6, borda: 0.3 });
  const aoLado = Math.hypot(...ler(ar, [2, 0, -1]).slice(0, 3));
  const longe = -ler(ar, [0, 0, -5])[2];
  const cedo = -ler(ar, [0, 0, -0.5])[2];
  verifica("o jato não chega aos lados e abranda com a distância", aoLado === 0 && longe < cedo * 0.6, { aoLado, cedo, longe });
}

function provarRajadas() {
  const { jogo, ar } = comVento({ forca: 0, rajada: 5, intervalo: 3, semente: 7 });
  const picos = [];
  let pico = null;
  for (let t = 0; t < 3000; t += 1 / 60) {
    jogo.tempo = t;
    const v = -ler(ar, [0, 0, 0])[2];
    if (v > 0 && (!pico || v > pico.v)) pico = { t, v };
    if (v === 0 && pico) {
      picos.push(pico);
      pico = null;
    }
  }
  const intervalo = (picos.at(-1).t - picos[0].t) / (picos.length - 1);
  const media = picos.reduce((s, p) => s + p.v, 0) / picos.length;
  console.log(`         ${picos.length} rajadas: uma a cada ${intervalo.toFixed(3)} s, pico médio ${media.toFixed(3)} m/s`);
  verifica("uma rajada em média a cada 3 s", perto(intervalo, 3, 0.05), intervalo);
  verifica("o pico médio é o pedido (5 m/s)", perto(media, 5, 0.15), media);
}

/** Um guião a subir a força ao fim de dez minutos: os redemoinhos não podem saltar. */
function provarForcaMexida() {
  const { ar, vento } = comVento({ forca: 3, turbulencia: 2 }, 600);
  let anterior = ler(ar, [1, 1, 1]);
  let maior = 0;
  for (let i = 0; i < 200; i++) {
    vento.forca += 0.01;
    const agora = ler(ar, [1, 1, 1]);
    maior = Math.max(maior, Math.hypot(agora[0] - anterior[0], agora[1] - anterior[1], agora[2] - anterior[2]));
    anterior = agora;
  }
  console.log(`         a subir 0,01 m/s de cada vez: maior salto ${maior.toFixed(3)} m/s`);
  verifica("mudar a força a pouco e pouco muda o vento a pouco e pouco", maior < 0.05, maior);
}

function provarTurbulencia() {
  const props = { forca: 5, turbulencia: 2, tamanhoTurbulencia: 1.5, rot: [0, -90, 0] };
  const { jogo, ar } = comVento(props);
  const soma = [0, 0, 0];
  let noEspaco = 0;
  let noTempo = 0;
  let quadrados = 0;
  const quantos = 20000;
  for (let i = 0; i < quantos; i++) {
    jogo.tempo = (i * 0.137) % 500;
    const ponto = [(i * 0.713) % 40, (i * 0.291) % 8, (i * 0.557) % 40];
    const aqui = ler(ar, ponto);
    const ali = ler(ar, [ponto[0] + 0.01, ponto[1], ponto[2]]);
    jogo.tempo += 1 / 60;
    const depois = ler(ar, ponto);
    noEspaco = Math.max(noEspaco, Math.hypot(aqui[0] - ali[0], aqui[1] - ali[1], aqui[2] - ali[2]));
    noTempo = Math.max(noTempo, Math.hypot(aqui[0] - depois[0], aqui[1] - depois[1], aqui[2] - depois[2]));
    quadrados += (aqui[0] - 5) ** 2 + aqui[1] ** 2 + aqui[2] ** 2;
    for (let c = 0; c < 3; c++) soma[c] += aqui[c];
  }
  const media = soma.map((v) => v / quantos);
  const desvio = Math.sqrt(quadrados / quantos / 3);
  console.log(
    `         média [${media.map((v) => v.toFixed(3))}], desvio ${desvio.toFixed(2)} m/s; ` +
      `maior diferença a 1 cm ${noEspaco.toFixed(3)}, de um fotograma ao outro ${noTempo.toFixed(3)}`,
  );
  verifica("contínua no espaço: a 1 cm muda pouco", noEspaco < 0.15, noEspaco);
  verifica("contínua no tempo", noTempo < 0.8, noTempo);
  verifica("em média não muda a força", perto(media[0], 5, 0.15) && Math.hypot(media[1], media[2]) < 0.15, media);
  verifica("e mexe de facto", desvio > 0.4, desvio);
}

/** McCaffrey, escrito aqui outra vez para conferir: velocidade e graus no eixo. */
function mccaffrey(altura, potencia) {
  const zeta = altura / potencia ** 0.4;
  const [k, n] = zeta < 0.08 ? [6.8, 0.5] : zeta < 0.2 ? [1.9, 0] : [1.1, -1 / 3];
  return {
    velocidade: k * potencia ** 0.2 * zeta ** n,
    graus: 20 + (293 / (2 * 9.81)) * (k / 0.9) ** 2 * zeta ** (2 * n - 1),
  };
}

function provarFogo() {
  const potencia = potenciaDaChama(1.6, 0.9);
  console.log(`         fogo por omissão (raio 0,45 m, chama 1,6 m): ${potencia.toFixed(0)} kW`);
  const { ar, fogos } = comFogo({});
  verifica("há calor", ar.ha === true);
  for (const altura of [0.2, 1, 3]) {
    const [vx, vy, vz, graus] = ler(ar, [0, altura, 0]);
    const certo = mccaffrey(altura, potencia);
    console.log(`         ${altura} m acima: ${graus.toFixed(0)} °C, ${vy.toFixed(2)} m/s a subir`);
    verifica(
      `${altura} m acima: bate certo com McCaffrey`,
      perto(graus, certo.graus, 0.5) && perto(vy, certo.velocidade, 0.01) && vx === 0 && vz === 0,
      { graus, vy, certo },
    );
  }
  verifica("ao lado não aquece", JSON.stringify(ler(ar, [3, 1, 0])) === "[0,0,0,20]", ler(ar, [3, 1, 0]));
  verifica("por baixo também não", ler(ar, [0, -1, 0])[3] === 20, ler(ar, [0, -1, 0]));
  // um degrau não encolhe quando o passo encolhe; uma subida a pique encolhe
  for (const [onde, de, ate] of [["para o lado", [0, 1, 0], [2, 1, 0]], ["para baixo da base", [0, 0.5, 0], [0, -0.6, 0]]]) {
    for (const [oque, graus] of [["°C", true], ["m/s", false]]) {
      const grosso = degraus(ar, de, ate, 0.01, graus);
      const fino = degraus(ar, de, ate, 0.001, graus);
      console.log(`         ${onde}: maior salto a 1 cm ${grosso.toFixed(2)} ${oque}, a 1 mm ${fino.toFixed(2)}`);
      verifica(`sem degrau ${onde} (${oque})`, fino < grosso * 0.4, { grosso, fino });
    }
  }
  fogos[0]._vivo = 0;
  verifica("fogo apagado: 20 graus e ha falso", ler(ar, [0, 1, 0])[3] === 20 && !ar.ha, ler(ar, [0, 1, 0]));
}

function provarDoisFogos() {
  const um = ler(comFogo({}).ar, [0, 3, 0]);
  const dois = ler(comFogo({}, {}).ar, [0, 3, 0]);
  const dez = ler(comFogo(...Array(10).fill({})).ar, [0, 0.2, 0]);
  console.log(`         a 3 m: um ${um[3].toFixed(0)} °C, dois ${dois[3].toFixed(0)} °C; dez no eixo a 0,2 m: ${dez[3].toFixed(0)} °C`);
  verifica("dois fogos somam como um de potência dupla", perto(dois[3] - 20, (um[3] - 20) * 2 ** (2 / 3), 0.5), [um, dois]);
  verifica("e a subida também", perto(dois[1], um[1] * Math.cbrt(2), 0.01), [um[1], dois[1]]);
  verifica("dez fogos não passam da temperatura de uma chama", dez[3] <= 920 && dez[1] < 10, dez);
}

function provarInclinacao() {
  const { ar, fogos } = comFogo({});
  const vento = new Vento("Vento", { rot: [0, -90, 0], forca: 3 });
  ar.juntarVento(vento);
  const noEixo = ler(ar, [0, 3, 0])[3];
  let melhor = [20, 0];
  for (let x = -1; x <= 4; x += 0.05) {
    const graus = ler(ar, [x, 3, 0])[3];
    if (graus > melhor[0]) melhor = [graus, x];
  }
  console.log(`         com 3 m/s, o mais quente a 3 m de altura está ${melhor[1].toFixed(2)} m a favor do vento`);
  verifica("o vento inclina a pluma", melhor[1] > 1 && noEixo < melhor[0] - 20 && fogos.length === 1, { noEixo, melhor });
}

/** Um jogo em código usa uma árvore sem cenas, sem «ar»: os nós não podem rebentar lá. */
function provarArvoreSimples() {
  const arvore = { jogo: { tempo: 0 } };
  const primeiro = arDe(arvore);
  verifica("numa árvore sem ar, ele nasce ao primeiro pedido e é sempre o mesmo", arDe(arvore) === primeiro);
}

function provarPlumaEAgitador() {
  const { ar } = arNovo();
  const tirar = ar.juntarCalor(new Pluma({ pos: [5, 0, 0], potencia: 100, diametro: 0.5 }));
  verifica("uma Pluma posta pelo código aquece", ler(ar, [5, 1, 0])[3] > 100);
  tirar();
  verifica("e sai", !ar.ha && ler(ar, [5, 1, 0])[3] === 20);
  const agitador = new Agitador("Roda", { raio: 0.5, altura: 1 });
  agitador._andar = new Float64Array(6).fill(NaN);
  ar.juntarVento(agitador);
  for (let i = 0; i < 90; i++) {
    agitador.pos = [(i * 2) / 60, 0, 0];
    agitador.atualizar(1 / 60);
  }
  const x = agitador.pos[0];
  const [aoPe, longe] = [ler(ar, [x, 0.5, 0.3]), ler(ar, [x, 0.5, 3])];
  console.log(`         Agitador a 2 m/s: ${aoPe[0].toFixed(2)} m/s ao pé, ${longe[0]} a 3 m`);
  verifica("um Agitador a andar leva o ar ao pé", perto(aoPe[0], 2, 0.1) && longe[0] === 0 && ar.ha, { aoPe, longe });
  for (let i = 0; i < 90; i++) agitador.atualizar(1 / 60);
  verifica("parado, deixa de mexer o ar", !ar.ha, ler(ar, [x, 0.5, 0.3]));
}

function provarRepete() {
  const props = { forca: 4, rajada: 3, turbulencia: 2 };
  const um = comVento(props, 12.5);
  const primeiro = ler(um.ar, [1, 2, 3]);
  um.jogo.tempo = 99;
  const outroTempo = ler(um.ar, [1, 2, 3]);
  um.jogo.tempo = 12.5;
  const outraCorrida = ler(comVento(props, 12.5).ar, [1, 2, 3]);
  verifica(
    "o mesmo tempo dá o mesmo valor",
    String(ler(um.ar, [1, 2, 3])) === String(primeiro) && String(outraCorrida) === String(primeiro),
    { primeiro, outraCorrida },
  );
  verifica("outro tempo dá outro", String(outroTempo) !== String(primeiro));
}

/** 3 ventos com rajadas e turbulência e 3 fogos. */
function arCheio() {
  const tudo = arNovo();
  for (let i = 0; i < 3; i++) {
    tudo.ar.juntarVento(new Vento("V", { rot: [0, i * 70, 0], forca: 3 + i, rajada: 2, turbulencia: 1, semente: i }));
    const fogoNovo = new Fogo("F", { pos: [i - 1, 0, 0] });
    fogoNovo._vivo = 1;
    tudo.ar.juntarCalor(fogoNovo);
  }
  return tudo;
}

/** Voltas de 1000 leituras que se cronometram. */
const VOLTAS = 500;

/** Os bytes que uma função aloca, pela amostragem do V8. */
async function alocado(fazer) {
  const sessao = new Session();
  sessao.connect();
  await sessao.post("HeapProfiler.enable");
  await sessao.post("HeapProfiler.startSampling", {
    samplingInterval: 4096,
    includeObjectsCollectedByMajorGC: true,
    includeObjectsCollectedByMinorGC: true,
  });
  fazer();
  const { profile } = await sessao.post("HeapProfiler.stopSampling");
  sessao.disconnect();
  const soma = (no) => no.children.reduce((total, filho) => total + soma(filho), no.selfSize);
  return soma(profile.head);
}

async function provarTempo() {
  const { jogo, ar } = arCheio();
  const ponto = [0, 0, 0];
  const saida = new Float32Array(4);
  const mil = () => {
    for (let i = 0; i < 1000; i++) {
      ponto[0] = (i % 20) * 0.1 - 1;
      ponto[1] = (i % 37) * 0.1;
      jogo.tempo += 0.001;
      ar.em(ponto, saida);
    }
  };
  for (let i = 0; i < 100; i++) mil();
  const tempos = [];
  for (let i = 0; i < VOLTAS; i++) {
    const antes = performance.now();
    mil();
    tempos.push(performance.now() - antes);
  }
  tempos.sort((a, b) => a - b);
  const [melhor] = tempos;
  const mediana = tempos[VOLTAS / 2];
  console.log(
    `         1000 chamadas, 3 ventos e 3 fogos: ${melhor.toFixed(3)} ms na melhor de ${VOLTAS} voltas ` +
      `(mediana ${mediana.toFixed(3)}, pior ${tempos.at(-1).toFixed(3)})`,
  );
  // o que mais corre no PC só atrasa, nunca adianta: a melhor volta é a que mede o código
  verifica("1000 chamadas em menos de 1 ms (na melhor volta)", melhor < 1, { melhor, mediana });
  const bytes = (await alocado(() => {
    for (let i = 0; i < 500; i++) mil();
  })) / 500000;
  console.log(`         memória criada: ${bytes.toFixed(1)} bytes por chamada`);
  // um número embrulhado são 16 bytes: mais do que dois quer dizer que há objetos a nascer
  verifica("em() quase não cria lixo (menos de 32 bytes por chamada)", bytes < 32, bytes);
}

/**
 * Fotografias de cada cena parada. A placa não arredonda sempre igual: com as mesmas entradas, uns poucos píxeis
 * saltam um nível entre fotogramas (1 em 100 com o PC livre, 3 em 10 com a placa cheia).
 */
const FOTOGRAFIAS = 8;

/** Abre uma cena, pára o jogo num instante certo e fotografa vários fotogramas. */
async function parada(nome, foto) {
  const pagina = await abrirCena(nome);
  await pagina.avaliar("void (window.__motor.pausado = true, window.__motor.tempo = 20)");
  await pagina.avaliar("quadros(20)");
  const imagens = [await fotografar(pagina, foto ?? `ar-${nome}`)];
  while (imagens.length < FOTOGRAFIAS) {
    await pagina.avaliar("quadros(3)");
    imagens.push(lerPng(await pagina.imagem()));
  }
  return { pagina, imagens };
}
/** Quantos píxeis mudam de uma cena para a outra: os que não coincidem em nenhum par de fotografias. */
function diferentes(umas, outras) {
  const [primeira] = umas;
  let quantos = 0;
  for (let y = 0; y < primeira.altura; y++)
    for (let x = 0; x < primeira.largura; x++) {
      if (String(primeira.cor(x, y)) === String(outras[0].cor(x, y))) continue;
      const vistas = new Set(umas.map((imagem) => String(imagem.cor(x, y))));
      if (!outras.some((imagem) => vistas.has(String(imagem.cor(x, y))))) quantos++;
    }
  return quantos;
}

async function provarImagens() {
  const parado = await parada("parado");
  semErros(parado.pagina, "parado");
  await parado.pagina.fechar();
  const visto = await parada("visto");
  semErros(visto.pagina, "visto");
  await visto.pagina.fechar();
  const segue = await parada("segue");
  semErros(segue.pagina, "segue");
  // o controlo: a mesma cena outra vez, para saber quanto varia a própria fotografia
  const outraVez = await parada("parado", "ar-parado-outra-vez");
  console.log(`         a mesma cena duas vezes: ${diferentes(parado.imagens, outraVez.imagens)} píxeis diferentes`);
  await outraVez.pagina.fechar();
  const semVisto = diferentes(parado.imagens, visto.imagens);
  const comVisto = diferentes(parado.imagens, segue.imagens);
  console.log(`         píxeis diferentes da cena sem Vento: sem o visto ${semVisto}, com o visto ${comVisto}`);
  verifica("com um Vento na cena e sem o visto, a imagem é a mesma", semVisto === 0, semVisto);
  verifica("com o visto, o fumo e o fogo mudam", comVisto > 2000, comVisto);
  const lido = await segue.pagina.avaliar(
    "JSON.stringify([...__arvore.ar.em([2, 2.5, 0], new Float32Array(4))]) + ' ' + __arvore.ar.ha",
  );
  console.log(`         na página, 2,5 m acima do fogo: ${lido}`);
  verifica("na página lê-se o vento e o calor", /true/.test(lido), lido);
  await segue.pagina.fechar();
  // o motor antigo é uma cópia dentro do projeto: com ela lá, o projeto usa essa
  cpSync(join(import.meta.dirname, "../motores/GameEngine/motor"), join(pasta, "motor"), { recursive: true });
  const antigo = ["fluidos.js", "particulas.js", "index.js", "cenas.js"];
  for (const ficheiro of antigo) {
    const caminho = `3b7b961:Oficina/motores/GameEngine/motor/cena/${ficheiro}`;
    writeFileSync(join(pasta, "motor/cena", ficheiro), execFileSync("git", ["show", caminho], { cwd: import.meta.dirname }));
  }
  const velho = await parada("parado", "ar-motor-antigo");
  const semAr = await velho.pagina.avaliar("__arvore.ar === undefined");
  verifica("a página de comparação corre mesmo o motor antigo", semAr === true, semAr);
  await velho.pagina.fechar();
  const doMotorAntigo = diferentes(velho.imagens, parado.imagens);
  verifica("igual, píxel a píxel, ao motor de antes (3b7b961)", doMotorAntigo === 0, doMotorAntigo);
}

/** A névoa e as partículas, com e sem o visto, e um Agitador mexido dentro do motor. */
async function provarOutros() {
  const medidas = [];
  for (const nome of ["outrosSem", "outrosCom"]) {
    const pagina = await abrirCena(nome);
    // tempo de jogo e não fotogramas: numa máquina rápida 150 fotogramas são poucos segundos de partículas
    await pagina.avaliar("(async () => { while (window.__motor.tempo < 4) await quadros(5); })()");
    medidas.push(
      await pagina.avaliar(`(() => {
        const vivas = no("Po").po.lista.filter((p) => p.vida > 0);
        return {
          nevoa: no("Nevoa").v.u.uVento[0],
          po: vivas.reduce((soma, p) => soma + p.x, 0) / vivas.length,
          placa: no("Placa").po.e.p.vento[0],
        };
      })()`),
    );
    await fotografar(pagina, `ar-${nome}`);
    semErros(pagina, nome);
    if (nome === "outrosSem") {
      await pagina.fechar();
      continue;
    }
    const lido = await pagina.avaliar(`(async () => {
      const roda = no("Roda");
      for (let i = 0; i < 60; i++) {
        roda.pos[0] += 0.05;
        await quadros(1);
      }
      return __arvore.ar.em([roda.pos[0], 0.5, 6.2], new Float32Array(4))[0];
    })()`);
    console.log(`         Agitador mexido na página: ao pé o ar vai a ${lido.toFixed(2)} m/s (vento 5)`);
    verifica("na página, um Agitador a andar soma ao vento", lido > 5.5, lido);
    // uma página aberta continua a desenhar, e o tempo das leituras mede-se a seguir
    await pagina.fechar();
  }
  const [sem, com] = medidas;
  console.log(`         sem o visto ${JSON.stringify(sem)}`);
  console.log(`         com o visto ${JSON.stringify(com)}`);
  verifica("a névoa anda com o vento só com o visto", sem.nevoa === 0 && com.nevoa > 5, medidas);
  // vivem 0,5 a 1,2 s com travagem 2: com 5 m/s andam em média 5 * média(t - (1 - e^-2t) / 2) = 0,8 m. Exige-se metade.
  verifica("as partículas vão com o vento só com o visto", Math.abs(sem.po - 4) < 0.2 && com.po - sem.po > 0.4, medidas);
  verifica("e as da placa recebem o mesmo vento", sem.placa === 0 && perto(com.placa, 5, 0.01), medidas);
}

/** No editor: o nó escolhido mostra a zona e as setas. */
async function provarEditor() {
  const virado = { rot: [0, -90, 0] };
  escreverCenas({
    principal: [
      ...cena,
      criarNo("Vento", "Ventoinha", { ...virado, pos: [-3, 1.5, 0], forma: "cone", comprimento: 16, raio: 3 }),
      criarNo("Vento", "Caixa", { ...virado, pos: [4, 1.5, 0], forma: "caixa", tamanho: [14, 8, 14] }),
    ],
  });
  const endereco = `${servidor.url}#${projeto.id}`;
  const pagina = await abrirPagina(endereco, { largura: 1440, altura: 900, quadros: true });
  await pagina.ate("window.__oficina?.E.vista?.estatisticas().then((e) => e.nos > 3)");
  await pausa(2000);
  for (const nome of ["Ventoinha", "Caixa"]) {
    const [x, y] = await pagina.avaliar(`(() => {
      const linhas = [...document.querySelectorAll("[aria-label='Nós da cena'] .item")];
      const linha = linhas.find((l) => l.querySelector(".texto")?.textContent === "${nome}");
      const lugar = linha.getBoundingClientRect();
      return [lugar.left + 60, lugar.top + lugar.height / 2];
    })()`);
    for (const passo of ["mover", "descer", "subir"]) await pagina.rato(passo, x, y);
    await pausa(1200);
    await fotografar(pagina, `ar-editor-${nome}`);
  }
  semErros(pagina, "editor");
  await pagina.fechar();
}

await correrPartes({
  // o tempo mede-se primeiro, com o V8 limpo e sem páginas abertas: depois das outras partes dá mais um quarto
  tempo: provarTempo,
  outros: provarOutros,
  editor: provarEditor,
  nada: provarNada,
  direcao: provarDirecao,
  zonas: provarZonas,
  rajadas: provarRajadas,
  turbulencia: provarTurbulencia,
  "força mexida": provarForcaMexida,
  fogo: provarFogo,
  "dois fogos": provarDoisFogos,
  "fogo ao vento": provarInclinacao,
  "árvore simples": provarArvoreSimples,
  "pelo código e agitador": provarPlumaEAgitador,
  repete: provarRepete,
  imagens: provarImagens,
});
