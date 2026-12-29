// Inimigos que saltam buracos, caem de beiras e sobem escadas; e o jogador na escada.
// O mapa sozinho está em testar-saltos-mapa.mjs.
// node testes/testar-saltos.mjs [pasta para as fotos ou -] [só esta parte]
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const obra = mkdtempSync(join(tmpdir(), "oficina-saltos-"));
const pasta = join(obra, "jogo");
const fotos = process.argv[2] === "-" ? null : process.argv[2];
const soEsta = process.argv[3];
process.env.OFICINA_CASA = join(obra, "casa");
process.env.OFICINA_SEM_BROWSER = "1";
mkdirSync(process.env.OFICINA_CASA);

const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const { fugasDoJogo } = await import("../programa/nucleo/medidas.mjs");
const { verificarProjeto } = await import("../programa/nucleo/verificar.mjs");
const Projetos = await import("../programa/nucleo/projetos.mjs");

let certos = 0;
let falhados = 0;

/**
 * @param {string} nome
 * @param {boolean} passou
 * @param {unknown} [extra] O que se viu, para quando falha.
 */
function verifica(nome, passou, extra) {
  if (passou) certos++;
  else falhados++;
  console.log(
    passou ? `  certo  ${nome}` : `FALHOU   ${nome}  ${JSON.stringify(extra)?.slice(0, 600)}`,
  );
}

// ---------- as cenas ----------

const criarNo = (tipo, nome, props = {}, mais = {}) => ({ tipo, nome, props, ...mais });
const criarChao = (nome, pos, tamanho) =>
  criarNo("Malha", nome, { forma: "caixa", pos, tamanho, cor: "#7b8088", colisao: "fixa" });
const criarBoneco = (tipo, nome, pos, props = {}, grupos = []) => {
  const corpo = criarNo("Malha", "Corpo", {
    forma: "capsula",
    tamanho: [0.6, 1.8, 0.6],
    pos: [0, 0.9, 0],
    cor: tipo === "Inimigo" ? "#d2553a" : "#3f7fd0",
  });
  const nariz = criarNo("Malha", "Nariz", {
    tamanho: [0.15, 0.15, 0.3],
    pos: [0, 1.5, 0.35],
    cor: "#ffffff",
  });
  return criarNo(tipo, nome, { pos, ...props }, { grupos, filhos: [corpo, nariz] });
};
const base = [
  criarNo("Ambiente", "Ar"),
  criarNo("Sol", "Sol", { rot: [-50, 35, 0], sombra: true }),
  criarNo("Camara", "Camara", { pos: [0, 9, 13], rot: [-32, 0, 0] }),
];
const jogador = (pos, props = {}) =>
  criarBoneco("Personagem", "Jogador", pos, { controlado: false, ...props }, ["jogador"]);
const mau = (nome, pos, props = {}) =>
  criarBoneco("Inimigo", nome, pos, { ronda: "parado", ...props });
const surdo = { ve: 0, ouve: 0 };
const mapa = (props = {}) =>
  criarNo("Navegacao", "Nav", { tamanho: [24, 12, 16], pos: [0, 0, 0], ...props });
/** Dois chãos com um buraco no meio, e um fosso por baixo. */
const margens = (largura) => [
  criarChao("Esquerda", [-5 - largura / 2, -0.5, 0], [10, 1, 10]),
  criarChao("Direita", [5 + largura / 2, -0.5, 0], [10, 1, 10]),
  criarChao("Fosso", [0, -5.5, 0], [24, 1, 14]),
];
/** Um chão, e uma varanda a 3 metros com uma escada encostada. */
const varanda = [
  criarChao("Chao", [0, -0.5, 0], [24, 1, 14]),
  criarChao("Varanda", [0, 1.5, -4], [8, 3, 4]),
  criarNo("Escada", "Escada", { pos: [0, 0, -2], altura: 3 }),
];

const cenas = {
  buraco: [
    ...base,
    ...margens(2.5),
    mapa({ saltar: 3 }),
    jogador([4, 0, 0]),
    mau("Mau", [-4, 0, 0], surdo),
  ],
  largo: [
    ...base,
    ...margens(6),
    mapa({ saltar: 8 }),
    jogador([5, 0, 0]),
    mau("Mau", [-5, 0, 0], surdo),
  ],
  persegue: [
    ...base,
    ...margens(2.5),
    mapa({ saltar: 3 }),
    jogador([4, 0, 0], { vida: 1000 }),
    mau("Mau", [-4, 0, 1], { ve: 30, angulo: 360 }),
    mau("Outro", [-4, 0, -2], { ve: 30, angulo: 360 }),
  ],
  queda: [
    ...base,
    ...varanda.slice(0, 2),
    mapa({ cair: 4 }),
    mau("Mau", [0, 3, -4], surdo),
    mau("Lento", [3, 3, -4], { ...surdo, velocidade: 0.8 }),
  ],
  escada: [
    ...base,
    ...varanda,
    mapa(),
    mau("Mau", [0, 0, 3], surdo),
    mau("DeCima", [2, 3, -4], surdo),
  ],
  jogador: [
    ...base,
    ...varanda,
    criarChao("Fundo", [0, 4, -6.1], [8, 2, 0.2]),
    jogador([0, 0, 1], { controlado: true }),
  ],
  ligacao: [
    ...base,
    ...margens(2.5),
    mapa(),
    criarNo("Ligacao", "Salto", { pos: [-2, 0, 0], fim: [4, 0, 0], ativa: false }),
    mau("Mau", [-5, 0, 0], surdo),
  ],
};

const servidor = await criarServidor({});
const pedido = JSON.stringify({ tipo: "jogo", nome: "Saltos", pasta });
const projeto = await (
  await fetch(servidor.url + "api/criar", { method: "POST", body: pedido })
).json();
for (const [nome, filhos] of Object.entries(cenas)) {
  const cena = { formato: 1, raiz: { tipo: "No3D", nome: "Raiz", filhos } };
  writeFileSync(join(pasta, `cenas/${nome}.cena.json`), JSON.stringify(cena));
}

// ---------- ajudas ----------

const PREPARAR = `
  globalThis.no = (nome) => __arvore.cena.obter(nome);
  globalThis.sinais = [];
  globalThis.rasto = {};
  for (const nome of ["Mau", "Outro", "DeCima", "Lento", "Jogador"]) {
    const quem = no(nome);
    if (!quem) continue;
    rasto[nome] = [];
    for (const sinal of ["saltou", "aterrou", "chegou", "semCaminho", "caiu", "preso"]) {
      quem.sinal(sinal).ligar(() => sinais.push(nome + " " + sinal));
    }
  }
  setInterval(() => {
    for (const nome in rasto) if (no(nome)) rasto[nome].push(no(nome).mundo.map((valor) => +valor.toFixed(2)));
  }, 50);
  // um boneco que só faz o que lhe mandam
  globalThis.manso = (nome) => Object.assign(no(nome), { mudar() { return this; }, estado: "nada" });
`;

/** @param {string} nome */
async function abrirCena(nome) {
  const endereco = `${servidor.enderecoDoJogo(projeto)}index.html?cena=cenas/${nome}.cena.json`;
  const pagina = await abrir(endereco, { largura: 960, altura: 600 });
  await pagina.ate("window.__motor?.tempo > 0.3 && !!window.__arvore?.cena", 25000);
  await pagina.avaliar(`void (() => { ${PREPARAR} })()`);
  if (nome !== "jogador") await pagina.ate("no('Nav').pronta", 15000);
  return pagina;
}

/** @param {object} pagina @param {string} nome */
function semErros(pagina, nome) {
  const linhas = pagina.consola.filter((linha) => !["info", "log"].includes(linha.tipo));
  const erros = linhas.filter((linha) => !/favicon/.test(linha.texto));
  verifica(`sem erros nem avisos na consola (${nome})`, !erros.length, erros.slice(0, 3));
}

/** @param {object} pagina @param {string} nome */
async function fotografar(pagina, nome) {
  if (fotos) writeFileSync(join(fotos, `saltos-${nome}.png`), await pagina.imagem());
}

/** @param {object} pagina @param {string} condicao @param {number} [limite] */
const espera = (pagina, condicao, limite = 12000) =>
  pagina.ate(condicao, limite).catch(() => false);

// ---------- as provas ----------

async function provarBuraco() {
  const pagina = await abrirCena("buraco");
  await pagina.avaliar("void (no('Nav').pintar = true, manso('Mau').irAte([4, 0, 2]))");
  await espera(pagina, "no('Mau').travessia !== null");
  await fotografar(pagina, "buraco");
  const chegou = await espera(pagina, "sinais.includes('Mau chegou')");
  const visto = await pagina.avaliar(
    "({ fim: no('Mau').mundo, sinais, baixo: Math.min(...rasto.Mau.map((p) => p[1])) })",
  );
  verifica(
    "o inimigo salta o buraco e chega",
    chegou && Math.hypot(visto.fim[0] - 4, visto.fim[2] - 2) < 0.6,
    visto,
  );
  verifica(
    "com um só salto, sem cair",
    visto.sinais.filter((sinal) => sinal === "Mau saltou").length === 1 && visto.baixo > -0.2,
    visto,
  );

  await pagina.avaliar(
    "void (sinais.length = 0, no('Mau').salto = 0, no('Mau').irAte([-5, 0, 0]))",
  );
  await espera(pagina, "sinais.includes('Mau semCaminho')", 8000);
  const semForca = await pagina.avaliar("({ sinais, pos: no('Mau').mundo })");
  verifica(
    "sem força para saltar fica do lado dele",
    semForca.sinais.includes("Mau semCaminho") && semForca.pos[0] > 1,
    semForca,
  );
  semErros(pagina, "buraco");
  await pagina.fechar();
}

async function provarLargo() {
  const pagina = await abrirCena("largo");
  await pagina.avaliar("void manso('Mau').irAte([5, 0, 0])");
  await espera(pagina, "sinais.includes('Mau semCaminho')", 9000);
  const visto = await pagina.avaliar("({ sinais, pos: no('Mau').mundo })");
  verifica(
    "um buraco de 6 m é demais: pára na beira e avisa",
    visto.sinais.join() === "Mau semCaminho" && visto.pos[1] > -0.2,
    visto,
  );
  const consegue = await pagina.avaliar("no('Mau').saltarPara([5, 0, 0])");
  verifica("saltarPara() devolve false e não o atira ao fosso", consegue === false, consegue);
  semErros(pagina, "largo");
  await pagina.fechar();
}

async function provarPerseguicao() {
  const pagina = await abrirCena("persegue");
  const bateu = await espera(pagina, "no('Jogador').vida < 1000", 12000);
  await pagina.avaliar("void no('Jogador').irAte([-5, 0, 0])");
  await espera(
    pagina,
    "['Jogador', 'Mau', 'Outro'].every((nome) => no(nome).mundo[0] < -1.5 && no(nome).noChao)",
  );
  const visto = await pagina.avaliar(
    "({ sinais, maus: ['Mau', 'Outro'].map((nome) => no(nome).mundo), eu: no('Jogador').mundo })",
  );
  verifica("dois inimigos saltam atrás do jogador e batem-lhe", bateu, visto);
  const caiu = Object.values(await pagina.avaliar("rasto")).some((pontos) =>
    pontos.some((ponto) => ponto[1] < -1),
  );
  verifica(
    "ele salta para o outro lado, e eles também",
    visto.eu[0] < -1 && visto.maus.every((ponto) => ponto[0] < 0),
    visto,
  );
  verifica("e nenhum cai ao fosso", !caiu, visto);
  semErros(pagina, "persegue");
  await pagina.fechar();
}

async function provarQueda() {
  const pagina = await abrirCena("queda");
  await pagina.avaliar("void (manso('Mau').irAte([0, 0, 4]), manso('Lento').irAte([3, 0, 3]))");
  const chegou = await espera(pagina, "sinais.includes('Mau chegou')");
  const visto = await pagina.avaliar("({ sinais, fim: no('Mau').mundo })");
  verifica("atira-se da varanda de 3 m e chega", chegou && Math.abs(visto.fim[1]) < 0.1, visto);
  const saltos = await pagina.avaliar("sinais.filter((sinal) => sinal === 'Mau saltou').length");
  verifica("com um só salto", saltos === 1, saltos);
  await espera(pagina, "sinais.includes('Lento chegou')", 20000);
  const lento = await pagina.avaliar("({ sinais, fim: no('Lento').mundo })");
  const vezes = lento.sinais.filter((sinal) => sinal === "Lento saltou").length;
  verifica(
    "um boneco muito lento também não fica preso na beira",
    vezes === 1 && Math.abs(lento.fim[1]) < 0.1,
    lento,
  );
  semErros(pagina, "queda");
  await pagina.fechar();
}

async function provarEscada() {
  const pagina = await abrirCena("escada");
  await pagina.avaliar(
    "void (no('Nav').pintar = true, manso('Mau'), manso('DeCima'), no('Mau').irAte([0, 3, -5]))",
  );
  await espera(pagina, "no('Mau').travessia !== null && no('Mau').mundo[1] > 1.2");
  await fotografar(pagina, "escada");
  const chegou = await espera(pagina, "sinais.includes('Mau chegou')");
  const visto = await pagina.avaliar("({ sinais, fim: no('Mau').mundo })");
  verifica(
    "o inimigo sobe a escada e chega à varanda",
    chegou && Math.abs(visto.fim[1] - 3) < 0.1 && visto.fim[2] < -4,
    visto,
  );

  await pagina.avaliar("void (sinais.length = 0, no('Mau').irAte([0, 0, 4]))");
  const desceu = await espera(pagina, "sinais.includes('Mau chegou')");
  const saltou = await pagina.avaliar("sinais.includes('Mau saltou')");
  verifica(
    "e desce por ela, sem saltar",
    desceu && !saltou,
    await pagina.avaliar("({ sinais, fim: no('Mau').mundo })"),
  );

  // um sobe e outro desce ao mesmo tempo: não cabem os dois
  await pagina.avaliar(
    "void (sinais.length = 0, no('Mau').irAte([-1, 3, -5]), no('DeCima').irAte([1, 0, 4]))",
  );
  const passaram = await espera(
    pagina,
    "sinais.includes('Mau chegou') && sinais.includes('DeCima chegou')",
    25000,
  );
  verifica(
    "dois em sentidos contrários esperam um pelo outro e passam",
    passaram,
    await pagina.avaliar("({ sinais, maus: ['Mau', 'DeCima'].map((nome) => no(nome).mundo) })"),
  );

  // morrer e desaparecer a meio não deixa a escada ocupada
  await pagina.avaliar("void (sinais.length = 0, no('Mau').irAte([0, 0, 4]))");
  await espera(pagina, "no('Mau').travessia?.fase === 'sobe'");
  await pagina.avaliar("void (no('Mau').levar(1e6), no('DeCima').irAte([0, 3, -5]))");
  const livre = await espera(pagina, "sinais.includes('DeCima chegou')", 15000);
  verifica(
    "se um morre na escada, ela fica livre para os outros",
    livre,
    await pagina.avaliar("no('DeCima').mundo"),
  );
  semErros(pagina, "escada");
  await pagina.fechar();
}

async function provarJogador() {
  const pagina = await abrirCena("jogador");
  await pagina.avaliar(
    `void (() => {
      globalThis.escada = [];
      for (const sinal of ["agarrou", "largou"]) no("Escada").sinal(sinal).ligar(() => escada.push(sinal));
    })()`,
  );
  await pagina.tecla("KeyW", 1500);
  await pausa(300);
  const aMeio = await pagina.avaliar(
    "({ pos: no('Jogador').mundo, nela: no('Jogador').travessia !== null })",
  );
  await fotografar(pagina, "jogador");
  verifica(
    "o jogador anda contra a escada e sobe-a",
    aMeio.nela && aMeio.pos[1] > 0.3 && aMeio.pos[1] < 3,
    aMeio,
  );
  await pausa(500);
  const depois = await pagina.avaliar("no('Jogador').mundo[1]");
  verifica("sem tecla fica parado, sem cair", Math.abs(depois - aMeio.pos[1]) < 0.02, [
    aMeio.pos[1],
    depois,
  ]);
  await pagina.tecla("KeyW", 2500);
  await pausa(200);
  const emCima = await pagina.avaliar(
    "({ pos: no('Jogador').mundo, nela: no('Jogador').travessia !== null })",
  );
  verifica(
    "chega ao cimo e fica de pé na varanda",
    !emCima.nela && Math.abs(emCima.pos[1] - 3) < 0.1,
    emCima,
  );
  await pagina.tecla("KeyS", 2900);
  await pausa(200);
  const emBaixo = await pagina.avaliar(
    `({
      pos: no("Jogador").mundo,
      nela: no("Jogador").travessia !== null,
      escada,
      maior: Math.max(...rasto.Jogador.slice(1).map((ponto, i) => rasto.Jogador[i][1] - ponto[1])),
    })`,
  );
  verifica(
    "a andar para trás desce por ela",
    !emBaixo.nela && Math.abs(emBaixo.pos[1]) < 0.1 && emBaixo.escada.length === 4,
    emBaixo,
  );
  verifica("sem cair de repente", emBaixo.maior < 0.3, emBaixo.maior);

  await provarLargar(pagina);
  semErros(pagina, "jogador");
  await pagina.fechar();
}

/** @param {object} pagina Com o jogador em baixo, à frente da escada. */
async function provarLargar(pagina) {
  await pagina.tecla("KeyW", 1800);
  await pagina.avaliar("void (sinais.length = 0)");
  await pagina.tecla("Space", 80);
  await pausa(1200);
  const saltou = await pagina.avaliar(
    "({ pos: no('Jogador').mundo, nela: no('Jogador').travessia !== null, sinais })",
  );
  verifica(
    "saltar larga a escada",
    !saltou.nela && saltou.sinais.includes("Jogador saltou"),
    saltou,
  );
}

async function provarLigacao() {
  const pagina = await abrirCena("ligacao");
  await pagina.avaliar(
    "void (globalThis.usos = 0, no('Salto').sinal('usada').ligar(() => usos++), manso('Mau').irAte([5, 0, 0]))",
  );
  await espera(pagina, "sinais.includes('Mau semCaminho')", 8000);
  verifica("uma ligação desligada não se usa", (await pagina.avaliar("usos")) === 0);
  await pagina.avaliar("void (sinais.length = 0, no('Salto').ativa = true)");
  await pausa(800);
  await pagina.avaliar("void no('Mau').irAte([5, 0, 0])");
  const chegou = await espera(pagina, "sinais.includes('Mau chegou')");
  const visto = await pagina.avaliar("({ usos, sinais, fim: no('Mau').mundo })");
  verifica("ligada a meio do jogo, salta por ela e avisa", chegou && visto.usos === 1, visto);
  semErros(pagina, "ligacao");
  await pagina.fechar();
}

async function provarProjeto() {
  const interno = Projetos.achar(pasta);
  const fugas = await fugasDoJogo(servidor, interno, { cena: "cenas/escada.cena.json", vezes: 5 });
  const mas = fugas.contas.filter((conta) => conta.fuga).concat(fugas.erros);
  verifica("trocar de cena não deixa nada para trás", fugas.ok && !fugas.erros.length, mas);
  const verificado = await verificarProjeto(interno);
  verifica("o verificador conhece os nós novos", verificado.ok && !verificado.avisos.length, [
    verificado.erros,
    verificado.avisos,
  ]);

  const editor = await abrir(`${servidor.url}#${projeto.id}`, {
    largura: 1440,
    altura: 900,
    quadros: true,
  });
  await editor.ate("!!window.__oficina?.E.vista", 35000);
  for (const [cena, nome, campo, valor] of [
    ["escada", "Escada", "altura", 4],
    ["ligacao", "Salto", "fim", [5, 0, 1]],
  ]) {
    await editor.avaliar(`void __oficina.acoes.abrir('cenas/${cena}.cena.json')`);
    await pausa(2000);
    const mudar = `(() => {
      const { doc } = __oficina.E.aba;
      const no = doc.raiz.filhos.find((filho) => filho.nome === "${nome}");
      __oficina.acoes.escolher([no._id]);
      doc.definir([no._id], "${campo}", ${JSON.stringify(valor)}, "", false);
      return 0;
    })()`;
    await editor.avaliar(mudar);
    await pausa(700);
    await fotografar(editor, `editor-${cena}`);
  }
  const erros = editor.consola.filter(
    (linha) => linha.tipo === "erro" && !/favicon/.test(linha.texto),
  );
  verifica("os dois nós abrem e mudam-se no editor sem erros", !erros.length, erros.slice(0, 3));
  await editor.fechar();
}

const partes = {
  buraco: provarBuraco,
  largo: provarLargo,
  persegue: provarPerseguicao,
  queda: provarQueda,
  escada: provarEscada,
  jogador: provarJogador,
  ligacao: provarLigacao,
  projeto: provarProjeto,
};
for (const [nome, provar] of Object.entries(partes)) {
  if (soEsta && nome !== soEsta) continue;
  console.log(`\n${nome}`);
  try {
    await provar();
  } catch (erro) {
    falhados++;
    console.error(erro);
  }
}
await fechar();
servidor.parar();
await pausa(500);
try {
  rmSync(obra, { recursive: true, force: true });
} catch {
  // o Windows ainda tem a pasta aberta
}
console.log(`\n${certos} certos, ${falhados} falhados`);
process.exit(falhados ? 1 : 0);
