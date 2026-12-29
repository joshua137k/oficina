// O ecrã dividido: cada jogador com a sua câmara, as suas teclas e os seus letreiros.
// A imagem de cada parte está em testar-dividido-imagem.mjs.
// node testes/testar-dividido.mjs [pasta para as fotos ou -] [só esta parte]
import { readFileSync } from "node:fs";
import {
  abrir,
  abrirCena,
  correrPartes,
  criarNo,
  escreverCenas,
  fotografar,
  pasta,
  pausa,
  projeto,
  semErros,
  servidor,
  verifica,
} from "./jogo-de-prova.mjs";
import { olhoPerto, repartir } from "../motores/GameEngine/motor/r3d/vistas.js";
import { EcraDividido } from "../motores/GameEngine/motor/cena/dividido.js";
import { fugasDoJogo } from "../programa/nucleo/medidas.mjs";
import { verificarProjeto } from "../programa/nucleo/verificar.mjs";
import { problemas } from "../programa/nucleo/legivel.mjs";
import * as Projetos from "../programa/nucleo/projetos.mjs";

// ---------- as cenas ----------

const criarCaixa = (nome, pos, tamanho, cor) =>
  criarNo("Malha", nome, { forma: "caixa", pos, tamanho, cor, colisao: "fixa" });
const criarBoneco = (jogador, pos, cor) =>
  criarNo("Personagem", `Boneco${jogador}`, { pos, jogador }, [
    criarNo("Malha", "Corpo", {
      forma: "capsula",
      tamanho: [0.6, 1.8, 0.6],
      pos: [0, 0.9, 0],
      cor,
    }),
  ]);
const criarHud = (jogador) =>
  criarNo("Ecra", `Hud${jogador}`, { jogador, ajustar: "nao" }, [
    criarNo("Texto", `Nome${jogador}`, { texto: `Jogador ${jogador}`, canto: "cima" }),
  ]);
const criarCamara = (jogador, props) =>
  criarNo("Camara", `Camara${jogador}`, { jogador, ...props });
const luz = (props = {}) => [
  criarNo("Ambiente", "Ar", { qualidade: "alta", ...props }),
  criarNo("Sol", "Sol", { rot: [-50, 35, 0], sombra: true }),
];
const chao = criarCaixa("Chao", [0, -0.5, 0], [60, 1, 60], "#7b8088");
const seguir = (jogador, volta) =>
  criarCamara(jogador, { seguir: `../Boneco${jogador}`, rot: [0, volta, 0], distancia: 8 });
const bonecos = [
  criarBoneco(1, [-6, 0, 0], "#d2553a"),
  criarBoneco(2, [6, 0, 0], "#3f7fd0"),
  criarBoneco(3, [-6, 0, 8], "#46b26a"),
  criarBoneco(4, [6, 0, 8], "#d9a13a"),
];
escreverCenas({
  jogo: [
    ...luz(),
    chao,
    ...bonecos.slice(0, 2),
    seguir(1, 0),
    seguir(2, 90),
    criarHud(1),
    criarHud(2),
    criarNo("Camara", "Video", { ativa: false, pos: [0, 20, 20], rot: [-45, 0, 0] }),
  ],
  quatro: [
    ...luz(),
    chao,
    ...bonecos,
    ...[1, 2, 3, 4].map((jogador) => seguir(jogador, jogador * 40)),
    ...[1, 2, 3, 4].map(criarHud),
  ],
});

// ---------- as provas ----------

function provarContas() {
  const deitado = repartir(2, 1002, 500);
  verifica(
    "dois num ecrã deitado: lado a lado",
    deitado[1].x === 502 && deitado[1].altura === 500,
    deitado,
  );
  const emPe = repartir(2, 500, 1002);
  verifica(
    "dois num ecrã ao alto: um por cima do outro",
    emPe[1].y === 502 && emPe[1].largura === 500,
    emPe,
  );
  const pedido = repartir(2, 1002, 500, "um por cima do outro");
  verifica("e pode-se pedir ao contrário", pedido[1].x === 0 && pedido[1].y === 251, pedido);
  for (const [largura, altura] of [
    [1001, 777],
    [1920, 1080],
    [3, 3],
  ]) {
    const quatro = repartir(4, largura, altura);
    const iguais = quatro.every(
      (parte) => parte.largura === quatro[0].largura && parte.altura === quatro[0].altura,
    );
    const cabem = quatro.every(
      (parte) => parte.x + parte.largura <= largura && parte.y + parte.altura <= altura,
    );
    verifica(`quatro partes iguais que cabem em ${largura} × ${altura}`, iguais && cabem, quatro);
  }
  const olhos = [
    [0, 0, 0],
    [10, 0, 0],
  ];
  verifica("a câmara mais perto", olhoPerto(olhos, 7, 0, 0) === olhos[1]);

  provarSom();
}

/** Com dois jogadores, o som ouve-se a partir da câmara que estiver mais perto. */
function provarSom() {
  const primeira = { pos: [0, 0, 0], alvo: [0, 0, -1] };
  const segunda = { pos: [100, 0, 0], alvo: [101, 0, 0] };
  const ecra = new EcraDividido({});
  ecra.camaras = [1, 2];
  ecra.olhos = new Map([
    [1, primeira],
    [2, segunda],
  ]);
  const perto = (uns, outros) => uns.every((valor, i) => Math.abs(valor - outros[i]) < 1e-6);
  verifica("um som ao pé do primeiro fica onde está", perto(ecra.ondeSeOuve([2, 0, 0]), [2, 0, 0]));
  const frente = ecra.ondeSeOuve([103, 0, 0]);
  verifica("um som à frente do segundo ouve-se à frente", perto(frente, [0, 0, -3]), frente);
  const direita = ecra.ondeSeOuve([100, 0, 3]);
  verifica("e à direita dele ouve-se à direita", perto(direita, [3, 0, 0]), direita);
}

async function provarJogo() {
  const pagina = await abrirCena("jogo");
  await fotografar(pagina, "jogo");
  const sitios = "['Boneco1', 'Boneco2'].map((nome) => no(nome).mundo)";
  const antes = await pagina.avaliar(sitios);
  await pagina.tecla("KeyW", 500);
  const comW = await pagina.avaliar(sitios);
  verifica(
    "o W anda para a frente da câmara do primeiro",
    antes[0][2] - comW[0][2] > 0.8 && Math.abs(comW[0][0] - antes[0][0]) < 0.2,
    [antes, comW],
  );
  await pagina.tecla("ArrowUp", 500);
  const comSeta = await pagina.avaliar(sitios);
  verifica(
    "a seta para cima anda para a frente da câmara do segundo",
    comW[1][0] - comSeta[1][0] > 0.8 && Math.abs(comSeta[1][2] - comW[1][2]) < 0.2,
    [comW, comSeta],
  );
  await provarPontos(pagina);
  await provarLetreiros(pagina);
  await provarEntrarESair(pagina);
  semErros(pagina, "jogo");
  await pagina.fechar();
}

/** @param {object} pagina */
async function provarPontos(pagina) {
  const visto = await pagina.avaliar(`[0, 1].map((qual) => {
    const alvo = no("Boneco" + (qual + 1)).mundo;
    const ponto = render.projetar(alvo, {}, qual);
    const { origem, direcao } = render.raioDoEcra(ponto.x, ponto.y);
    const longe = Math.hypot(...alvo.map((valor, i) => valor - origem[i]));
    const erro = Math.hypot(...alvo.map((valor, i) => origem[i] + direcao[i] * longe - valor));
    return { x: ponto.x, erro, qual: render.vistaEm(ponto.x, ponto.y) };
  })`);
  verifica("projetar() dá um ponto na parte certa", visto[0].x < 500 && visto[1].x > 502, visto);
  verifica(
    "raioDoEcra() volta ao mesmo sítio",
    visto.every((um) => um.erro < 0.05),
    visto,
  );
  verifica("vistaEm() diz de quem é o ponto", visto[0].qual === 0 && visto[1].qual === 1, visto);

  const volta = "['Camara1', 'Camara2'].map((nome) => no(nome).volta)";
  const antes = await pagina.avaliar(volta);
  await pagina.rato("descer", 750, 250);
  await pagina.rato("mover", 760, 250);
  await pausa(100);
  await pagina.rato("mover", 860, 250);
  await pausa(150);
  await pagina.rato("subir", 860, 250);
  const depois = await pagina.avaliar(volta);
  verifica(
    "arrastar à direita só roda a câmara do segundo",
    depois[0] === antes[0] && depois[1] !== antes[1],
    [antes, depois],
  );
}

/** @param {object} pagina */
async function provarLetreiros(pagina) {
  const caixas = `[1, 2].map((jogador) => {
    const { left, right, width } = no("Hud" + jogador + "/Nome" + jogador).el.getBoundingClientRect();
    return { left, right, width };
  })`;
  const [um, dois] = await pagina.avaliar(caixas);
  verifica(
    "cada letreiro fica na parte do seu jogador",
    um.width > 0 && um.right < 501 && dois.left > 501,
    [um, dois],
  );
}

/** @param {object} pagina */
async function provarEntrarESair(pagina) {
  const contar =
    "({ memoria: render.memoriaGpu(), partes: __arvore.dividido.camaras.length, vistas: render.vistas?.length ?? 0 })";
  await pagina.avaliar("(async () => { no('Camara2').ativa = false; await quadros(5); })()");
  const sozinho = await pagina.avaliar(contar);
  verifica(
    "sem o segundo volta a haver um só ecrã",
    sozinho.partes === 0 && sozinho.vistas === 0,
    sozinho,
  );
  const imagem = await fotografar(pagina, "sozinho");
  const risca = imagem.cor(501, 40);
  verifica("e a risca do meio desaparece", Math.max(...risca) > 60, risca);
  const escondido = await pagina.avaliar("no('Hud2/Nome2').el.getBoundingClientRect().width");
  verifica("o letreiro de quem saiu não se vê", escondido === 0, escondido);
  const porCodigo = await pagina.avaliar(`(async () => {
    render.vistas = [{ camara: render.camara }, { camara: { ...render.camara } }];
    await quadros(4);
    const quantas = render.vistas?.length;
    render.vistas = null;
    await quadros(4);
    return quantas;
  })()`);
  verifica("um guião pode dividir o ecrã sem nós Camara", porCodigo === 2, porCodigo);
  await pagina.avaliar(`(async () => {
    for (let volta = 0; volta < 6; volta++) {
      no("Camara2").ativa = true;
      await quadros(4);
      no("Camara2").ativa = false;
      await quadros(4);
    }
  })()`);
  const depois = await pagina.avaliar(contar);
  verifica("entrar e sair 6 vezes não deixa memória na placa", depois.memoria === sozinho.memoria, [
    sozinho,
    depois,
  ]);

  await pagina.avaliar(
    "(async () => { no('Camara2').ativa = true; await quadros(3); no('Video').usar(); await quadros(3); })()",
  );
  const video = await pagina.avaliar("({ vistas: render.vistas, y: render.camara.pos[1] })");
  verifica(
    "uma câmara sem jogador fica com o ecrã todo",
    video.vistas === null && video.y === 20,
    video,
  );
  await pagina.avaliar("(async () => { no('Camara1').usar(); await quadros(3); })()");
  verifica("e devolve-o aos dois", (await pagina.avaliar(contar)).vistas === 2);
  await pagina.avaliar("(async () => { no('Camara1').libertar(); await quadros(4); })()");
  const fica = await pagina.avaliar(
    "({ dela: __arvore.camara?.nome, vistas: render.vistas, x: render.camara.alvo[0] })",
  );
  verifica(
    "se o primeiro sai, o segundo fica com o ecrã",
    fica.dela === "Camara2" && !fica.vistas && fica.x > 0,
    fica,
  );
}

async function provarQuatro() {
  const pagina = await abrirCena("quatro", 1002, 702);
  const imagem = await fotografar(pagina, "quatro");
  verifica(
    "há uma risca preta entre as partes",
    Math.max(...imagem.cor(500, 200), ...imagem.cor(200, 350)) < 5,
  );
  const letreiros = await pagina.avaliar(`[1, 2, 3, 4].map((jogador) => {
    const { left, top, width } = no("Hud" + jogador + "/Nome" + jogador).el.getBoundingClientRect();
    return [left > 500, top > 350, width > 0];
  })`);
  const certo = letreiros.every((um, i) => um[0] === i % 2 > 0 && um[1] === i > 1 && um[2]);
  verifica("quatro letreiros, um em cada canto", certo, letreiros);
  await pagina.avaliar("(async () => { no('Camara4').ativa = false; await quadros(4); })()");
  const tres = await fotografar(pagina, "tres");
  verifica(
    "com três o quarto canto fica preto",
    Math.max(...tres.cor(750, 520)) < 5,
    tres.cor(750, 520),
  );
  verifica("e os outros não", Math.max(...tres.cor(250, 400)) > 30, tres.cor(250, 400));
  semErros(pagina, "quatro");
  await pagina.fechar();
}

async function provarProjeto() {
  const interno = Projetos.achar(pasta);
  const fugas = await fugasDoJogo(servidor, interno, { cena: "cenas/jogo.cena.json", vezes: 5 });
  const mas = fugas.contas.filter((conta) => conta.fuga).concat(fugas.erros);
  verifica("trocar de cena não deixa nada para trás", fugas.ok && !fugas.erros.length, mas);
  const verificado = await verificarProjeto(interno);
  verifica(
    "o verificador conhece as propriedades novas",
    verificado.ok && !verificado.avisos.length,
    [verificado.erros, verificado.avisos],
  );
  const editor = await abrir(`${servidor.url}#${projeto.id}`, {
    largura: 1440,
    altura: 900,
    quadros: true,
  });
  await editor.ate("!!window.__oficina?.E.vista", 35000);
  await editor.avaliar("void __oficina.acoes.abrir('cenas/jogo.cena.json')");
  await pausa(2500);
  await fotografar(editor, "editor");
  const erros = editor.consola.filter(
    (linha) => linha.tipo === "erro" && !/favicon/.test(linha.texto),
  );
  verifica("a cena abre no editor sem erros", !erros.length, erros.slice(0, 3));
  await editor.fechar();
}

function provarCodigo() {
  for (const nome of ["r3d/vistas", "cena/dividido"]) {
    const ficheiro = new URL(`../motores/GameEngine/motor/${nome}.js`, import.meta.url);
    const achados = problemas(readFileSync(ficheiro, "utf8"));
    verifica(`${nome}.js cumpre as regras do código que se lê`, !achados.length, achados);
  }
}

await correrPartes({
  contas: provarContas,
  jogo: provarJogo,
  quatro: provarQuatro,
  projeto: provarProjeto,
  codigo: provarCodigo,
});
