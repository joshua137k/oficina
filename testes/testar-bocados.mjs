// Bocados: só existe o que está perto; andar carrega e larga, sem perder, repetir nem deixar lixo na placa.
//   node testes/testar-bocados.mjs [pasta para as imagens, ou -] [parte]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  abrir as abrirPagina,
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
import { png as escreverPng } from "../motores/GameEngine/ferramentas/sprites/png.mjs";

mkdirSync(join(pasta, "cenas/mundo"), { recursive: true });
mkdirSync(join(pasta, "guioes"), { recursive: true });

/** Uma imagem lisa, só desse bocado. @param {string} nome @param {number[]} cor */
function imagemLisa(nome, cor) {
  const pontos = Buffer.alloc(16 * 16 * 4);
  for (let i = 0; i < 16 * 16; i++) pontos.set([...cor, 255], i * 4);
  writeFileSync(join(pasta, `recursos/${nome}.png`), escreverPng(16, 16, pontos));
}
imagemLisa("so-daqui", [255, 0, 255]);
imagemLisa("so-dali", [0, 255, 255]);

const chao = (cor, props = {}) =>
  criarNo("Malha", "Chao", {
    forma: "caixa",
    pos: [16, -0.5, 16],
    tamanho: [31, 1, 31],
    cor,
    brilho: 0,
    colisao: "fixa",
    ...props,
  });
const caixote = criarNo("CorpoDinamico", "Caixote", { pos: [16, 0.5, 16] }, [
  criarNo("Malha", "Forma", { cor: "#804020" }),
]);
const bocado = (nome, filhos) => escreverCenas({ [`mundo/${nome}`]: filhos });
bocado("omissao", [chao("#808080"), caixote]);
bocado("0_0", [chao("#ff0000")]);
bocado("1_0", [chao("#00ff00")]);
bocado("-1_0", [chao("#ffff00")]);
bocado("-1_-1", [chao("#0000ff")]);
bocado("3_0", [chao("#ffffff", { textura: "recursos/so-daqui.png" })]);
bocado("12_0", [chao("#ffffff", { textura: "recursos/so-dali.png" })]);

const ambiente = criarNo("Ambiente", "Ar", {
  qualidade: "normal",
  luzCeu: "#ffffff",
  luzChao: "#ffffff",
});
const camara = criarNo("Camara", "Camara", { pos: [16, 150, 16], rot: [-90, 0, 0] });
const alvo = criarNo("No3D", "Alvo", { pos: [16, 0, 16] });
const mundo = (props, extra = {}) => ({
  ...criarNo("Bocados", "Mundo", { lado: 32, perto: 40, folga: 16, seguir: "../Alvo", ...props }),
  ...extra,
});
const PADRAO = "cenas/mundo/{x}_{z}.cena.json";
const OMISSAO = "cenas/mundo/omissao.cena.json";
const FEITOS = "0_0 1_0 -1_0 -1_-1 3_0, 12_0";
escreverCenas({
  cenas: [ambiente, camara, alvo, mundo({ padrao: PADRAO, cenaPorOmissao: OMISSAO })],
  lista: [
    ambiente,
    camara,
    alvo,
    mundo({ padrao: PADRAO, cenaPorOmissao: OMISSAO, existem: FEITOS }),
  ],
  codigo: [ambiente, camara, alvo, mundo({}, { guiao: { ficheiro: "guioes/gerar.js" } })],
  falta: [ambiente, camara, alvo, mundo({ padrao: "cenas/outro/{x}_{z}.cena.json" })],
});
mkdirSync(join(pasta, "cenas/outro"), { recursive: true });
writeFileSync(join(pasta, "cenas/outro/0_0.cena.json"), "{ isto não é uma cena");

writeFileSync(
  join(pasta, "guioes/gerar.js"),
  `import { Guiao, CorpoDinamico, Malha } from "../motor/cena/index.js";
export default class extends Guiao {
  async encherBocado(x, z, no, guardado) {
    await new Promise((pronto) => setTimeout(pronto, 30));
    if (no.libertado) return;
    const chao = { pos: [16, -0.5, 16], tamanho: [31, 1, 31], colisao: "fixa", brilho: 0 };
    no.juntar(new Malha("Chao", { ...chao, cor: (x + z) % 2 ? "#336699" : "#99cc66" }));
    no.juntar(new CorpoDinamico("Caixote", { pos: [16, 0.5, 16] }));
    no.visitas = (guardado?.visitas ?? 0) + 1;
  }
  guardarBocado(x, z, no) {
    return { visitas: no.visitas };
  }
}
`,
);

const PREPARAR = `void (() => {
  globalThis.mundo = no("Mundo");
  globalThis.sinais = { prontos: [], largados: [] };
  mundo.sinal("bocadoPronto").ligar((x, z) => sinais.prontos.push(x + "_" + z));
  mundo.sinal("bocadoLargado").ligar((x, z) => sinais.largados.push(x + "_" + z));
  // a câmara vai com o alvo: uma textura só entra na placa quando se desenha
  globalThis.ir = (x, z = 16) => { no("Alvo").pos = [x, 0, z]; no("Camara").pos = [x, 150, z]; };
  globalThis.assentar = async () => {
    let calmo = 0, antes = "";
    while (calmo < 15) {
      await quadros(1);
      const agora = mundo.filhos.map((f) => f.nome).join() + mundo.contagem.aCarregar;
      calmo = agora === antes && !mundo.contagem.aCarregar ? calmo + 1 : 0;
      antes = agora;
    }
  };
  globalThis.nomes = () => mundo.filhos.map((f) => f.nome).sort();
})()`;

/** O abrirCena() de sempre desiste à primeira linha de erro, e um 404 de um bocado sem cena é esperado. */
/** @param {string} cena */
async function abrir(cena) {
  const endereco = `${servidor.enderecoDoJogo(projeto)}index.html?cena=cenas/${cena}.cena.json`;
  const pagina = await abrirPagina(endereco, { largura: 900, altura: 700 });
  for (let vez = 0; vez < 150; vez++) {
    await pausa(200);
    if (await pagina.avaliar("window.__motor?.tempo > 0.6 && !!window.__arvore?.cena")) break;
  }
  await pagina.avaliar(`void (() => {
    globalThis.no = (nome) => __arvore.cena.obter(nome);
    globalThis.render = __arvore.jogo.render;
    globalThis.quadros = (n) => new Promise((pronto) => {
      const conta = () => (n-- > 0 ? requestAnimationFrame(conta) : pronto(0));
      conta();
    });
  })()`);
  await pagina.avaliar(PREPARAR);
  return pagina;
}
/**
 * Os bocados das colunas de «de» a «ate», nas linhas -1, 0 e 1.
 * @param {number} de
 * @param {number} ate
 */
function colunas(de, ate) {
  const lista = [];
  for (let x = de; x <= ate; x++) for (const z of [-1, 0, 1]) lista.push(`${x}_${z}`);
  return lista.sort().join();
}
const semErrosDeJogo = async (pagina) =>
  verifica("sem erros da placa", (await pagina.avaliar("render.gl.getError()")) === 0);

async function provarCenas() {
  const pagina = await abrir("cenas");
  const no = (codigo) => pagina.avaliar(codigo);
  const inicio = await no("({ ...mundo.contagem, nomes: nomes().join() })");
  verifica(
    "o jogo começa com os 9 à volta",
    inicio.prontos === 9 && inicio.nomes === colunas(-1, 1),
    inicio,
  );
  const lugar = await no(`mundo.obterBocado(-1, -1).mundo`);
  verifica("coordenadas negativas: o lugar certo", lugar.join() === "-32,0,-32", lugar);
  await no("quadros(10)");
  const imagem = await fotografar(pagina, "bocados-de-cima");
  const cor = async (x, z) => {
    const [px, py] = await no(
      `(({ x, y }) => [Math.round(x), Math.round(y)])(render.projetar([${x}, 0, ${z}], {}))`,
    );
    const [r, g, b] = imagem.cor(px, py);
    return [r, g, b].map((v) => (v > 100 ? 1 : 0)).join("");
  };
  const cores = [await cor(8, 8), await cor(40, 8), await cor(-24, 8), await cor(-24, -24)];
  verifica(
    "cada nome no seu sítio (vermelho, verde, amarelo, azul)",
    cores.join() === "100,010,110,001",
    cores,
  );
  const dentro = await no(
    "[mundo.estaCarregado([-20, 0, -20]), mundo.estaCarregado([90, 0, 0]), mundo.bocadoEm([-0.5, 0, 33])]",
  );
  verifica(
    "estaCarregado() e bocadoEm()",
    JSON.stringify(dentro) === "[true,false,[-1,1]]",
    dentro,
  );

  await provarAndar(pagina);
  await provarTeletransporte(pagina);
  await pagina.fechar();
}

/** @param {object} pagina A cena «cenas», acabada de abrir. */
async function provarAndar(pagina) {
  const no = (codigo) => pagina.avaliar(codigo);
  await no("(async () => { ir(48); await assentar(); })()");
  const perto = await no("nomes().join()");
  verifica(
    "andar um bocado carrega os novos, e a folga segura os velhos",
    perto === colunas(-1, 2),
    perto,
  );
  await no("(async () => { ir(80); await assentar(); })()");
  const longe = await no("({ nomes: nomes().join(), largados: sinais.largados.sort().join() })");
  verifica("mais longe, larga os velhos", longe.nomes === colunas(0, 3), longe);
  verifica("com o sinal bocadoLargado", longe.largados === colunas(-1, -1), longe.largados);

  await no(
    "(async () => { ir(16); await assentar(); ir(23.9); await quadros(20); ir(24.1); await assentar(); })()",
  );
  const antes = await no("sinais.prontos.length + sinais.largados.length");
  await no(
    "(async () => { for (let i = 0; i < 40; i++) { ir(i % 2 ? 23.9 : 24.1); await quadros(2); } })()",
  );
  const depois = await no("sinais.prontos.length + sinais.largados.length");
  verifica("parado na fronteira não carrega nem larga", antes === depois, [antes, depois]);

  await no(`(async () => {
    for (let i = 0; i < 90; i++) { ir(Math.sin(i * 7.3) * 600, Math.cos(i * 3.1) * 600); await quadros(1); }
    ir(16); await assentar();
  })()`);
  const fim = await no(
    "({ nomes: nomes(), contagem: mundo.contagem, filhos: mundo.filhos.length })",
  );
  const unicos = new Set(fim.nomes).size === fim.nomes.length;
  verifica(
    "depois de correr aos saltos: nem perdidos nem repetidos",
    unicos && fim.filhos === fim.contagem.prontos,
    fim,
  );
  verifica(
    "e ficam exatamente os 9",
    fim.nomes.join() === colunas(-1, 1) && !fim.contagem.aCarregar,
    fim,
  );
}

/** @param {object} pagina A cena «cenas», já andada. */
async function provarTeletransporte(pagina) {
  const no = (codigo) => pagina.avaliar(codigo);
  await no("(async () => { await mundo.carregarAVolta([1000, 0, 1000]); })()");
  const chegouLa = await no("mundo.estaCarregado([1000, 0, 1000])");
  await no("quadros(30)");
  verifica(
    "carregarAVolta() carrega longe e segura até lá chegarem",
    chegouLa && (await no("mundo.estaCarregado([1000, 0, 1000])")),
  );
  await no("(async () => { ir(1000, 1000); await assentar(); })()");
  const chegou = await no("({ preso: mundo._preso, filhos: mundo.filhos.length })");
  verifica(
    "depois de lá chegar, larga o resto",
    chegou.preso === null && chegou.filhos === 9,
    chegou,
  );
  const copia = await no(
    `(async () => {
    const outro = mundo.clonar();
    const agora = outro.filhos.length;
    outro.libertar();
    await quadros(3);
    return agora;
  })()`,
  );
  verifica("clonar o nó não copia os bocados", copia === 0, copia);
  await semErrosDeJogo(pagina);
  // o navegador escreve um 404 por cada cena que não existe: é o esperado com cena por omissão
  const outros = pagina.consola.filter(
    (l) => !["info", "log"].includes(l.tipo) && !/favicon|404/.test(l.texto),
  );
  verifica("sem erros nem avisos do motor", !outros.length, outros.slice(0, 3));
}

async function provarLista() {
  const pagina = await abrir("lista");
  const no = (codigo) => pagina.avaliar(codigo);
  await no("(async () => { ir(400); await assentar(); ir(16); await assentar(); })()");
  const estado = await no("({ ...mundo.contagem, chao: !!mundo.obterBocado(-1, -1) })");
  verifica(
    "com a lista «existem», tudo carrega na mesma",
    estado.prontos === 9 && estado.chao,
    estado,
  );
  semErros(pagina, "lista: sem um único 404");
  await pagina.fechar();
}

async function provarCodigo() {
  const pagina = await abrir("codigo");
  const no = (codigo) => pagina.avaliar(codigo);
  const inicio = await no(
    "({ ...mundo.contagem, chao: !!mundo.obterBocado(0, 0)?.obter('Chao') })",
  );
  verifica(
    "o guião enche os bocados, mesmo sendo assíncrono",
    inicio.prontos === 9 && inicio.chao,
    inicio,
  );
  await no("quadros(30)");
  await fotografar(pagina, "bocados-por-codigo");
  await no("(async () => { ir(500); await assentar(); ir(16); await assentar(); })()");
  const volta = await no(
    "({ visitas: mundo.obterBocado(0, 0).visitas, guardado: mundo.guardados['0_0'] })",
  );
  verifica(
    "o que guardarBocado() devolve volta a encherBocado()",
    volta.visitas === 2 && volta.guardado.visitas === 1,
    volta,
  );
  const recolhido = await no(
    "Object.values(mundo.recolher()).filter((g) => g.visitas === 2).length",
  );
  verifica("recolher() pergunta aos carregados, para gravar o jogo", recolhido === 9, recolhido);
  // larga-se enquanto o guião ainda espera
  await no(
    `(async () => {
    for (let i = 0; i < 30; i++) { ir(i % 2 ? 900 : -900); await quadros(1); }
    ir(16); await assentar();
  })()`,
  );
  const fim = await no("({ filhos: mundo.filhos.length, ...mundo.contagem })");
  verifica(
    "largados a meio de encher não ficam",
    fim.filhos === 9 && fim.prontos === 9 && !fim.aCarregar,
    fim,
  );
  semErros(pagina, "codigo");
  await pagina.fechar();
}

async function provarFalta() {
  const pagina = await abrir("falta");
  const no = (codigo) => pagina.avaliar(codigo);
  await no(
    "(async () => { await assentar(); ir(400); await assentar(); ir(16); await assentar(); })()",
  );
  const estado = await no(
    "({ ...mundo.contagem, tempo: __motor.tempo, erros: __motor.estatisticas?.erros })",
  );
  verifica(
    "ficheiros em falta e um estragado: o jogo corre, com os bocados vazios",
    estado.prontos === 9,
    estado,
  );
  const avisos = pagina.consola.filter((l) => /Bocados «Mundo»/.test(l.texto)).map((l) => l.texto);
  console.log("  avisos:", avisos);
  verifica("um aviso para o que falta e um para o estragado", avisos.length === 2, avisos);
  const outros = pagina.consola.filter((l) => l.tipo === "erro" && !/favicon|404/.test(l.texto));
  verifica("sem erros além dos 404 do navegador", !outros.length, outros.slice(0, 3));
  await pagina.fechar();
}

async function provarFugas() {
  const pagina = await abrir("cenas");
  const no = (codigo) => pagina.avaliar(codigo);
  const contar = () => no("(() => { render.memoriaGpu(); return __arvore.contarVivos(); })()");
  const volta = (vezes) =>
    no(`(async () => {
      for (let i = 0; i < ${vezes}; i++) { ir(400); await assentar(); ir(16); await assentar(); }
      await quadros(30);
    })()`);
  const amostras = [];
  for (let vez = 0; vez < 5; vez++) {
    await volta(vez ? 8 : 1);
    amostras.push(await contar());
  }
  const [antes, depois] = [amostras[0], amostras.at(-1)];
  const chaves = ["corpos", "malhas", "texturas", "buffers", "programas", "nos", "grupos"];
  const ver = (contagem) =>
    JSON.stringify(Object.fromEntries(chaves.map((chave) => [chave, contagem[chave]])));
  console.log("  depois de 1 volta  ", ver(antes));
  console.log("  depois de 33 voltas", ver(depois));
  verifica(
    "33 voltas: os mesmos corpos, malhas, texturas, buffers e nós",
    ver(antes) === ver(depois),
  );
  const memoria = amostras.map((contagem) => contagem.memoriaGpu);
  console.log("  memória da placa a 1, 9, 17, 25 e 33 voltas:", memoria.join(" "));
  // a regra de fugas do motor: o que sobe uma vez (lugar para mais cópias) não é fuga; o que sobe sempre é
  const fuga = await no(
    `(async () => (await import("./motor/cena/index.js")).fugaEm(${JSON.stringify(memoria)}))()`,
  );
  verifica("e a memória da placa não anda a subir", !fuga, memoria);
  await no("(async () => { ir(112); await assentar(); await quadros(30); })()");
  const com = (await contar()).texturas;
  await no("(async () => { ir(400); await assentar(); await quadros(30); })()");
  const outra = (await contar()).texturas;
  await no("(async () => { ir(800); await assentar(); await quadros(30); })()");
  const sem = (await contar()).texturas;
  verifica("a textura de um bocado largado sai da placa", sem === com - 1 && outra === com, {
    com,
    outra,
    sem,
  });
  await semErrosDeJogo(pagina);
  await pagina.fechar();
}

/** Mede o maior intervalo entre fotogramas enquanto se anda. */
const ANDAR = (de, ate) => `(async () => {
  ir(${de}); await assentar();
  mundo.maiorMs = 0;
  let antes = performance.now(); const tempos = [];
  for (let x = ${de}; x <= ${ate}; x += 2) {
    ir(x); await new Promise(requestAnimationFrame);
    const agora = performance.now(); tempos.push(agora - antes); antes = agora;
  }
  tempos.sort((a, b) => a - b);
  return { mediana: tempos[tempos.length >> 1], maior: tempos.at(-1), montar: mundo.maiorMs };
})()`;

async function provarSoluco() {
  for (const pecas of [10, 100, 400]) {
    const caixas = Array.from({ length: pecas }, (_, i) =>
      criarNo("Malha", `C${i}`, {
        pos: [2 + (i % 20) * 1.4, 0.5 + Math.floor(i / 400), 2 + Math.floor(i / 20) * 1.4],
        cor: "#909090",
        colisao: "fixa",
      }),
    );
    bocado("omissao", [chao("#808080"), ...caixas]);
    const pagina = await abrir("cenas");
    const medido = await pagina.avaliar(ANDAR(400, 800));
    const emMs = (valor) => valor.toFixed(1);
    console.log(
      `  ${pecas} malhas com colisão por bocado: montar no máximo ${emMs(medido.montar)} ms; ` +
        `fotograma mediano ${emMs(medido.mediana)} ms, o maior ${emMs(medido.maior)} ms`,
    );
    verifica(`andou e carregou (${pecas})`, medido.montar > 0, medido);
    await pagina.fechar();
  }
  bocado("omissao", [chao("#808080"), caixote]);
}

/** No editor: sem o visto não carrega nada; com ele, mostra os bocados à volta do nó, e a grelha. */
async function provarEditor() {
  const triangulos = [];
  for (const verNoEditor of [false, true]) {
    const cenario = [
      ambiente,
      camara,
      alvo,
      mundo({ padrao: PADRAO, existem: FEITOS, cenaPorOmissao: OMISSAO, verNoEditor }),
    ];
    escreverCenas({ principal: cenario });
    const pagina = await abrirPagina(`${servidor.url}#${projeto.id}`, {
      largura: 1440,
      altura: 900,
      quadros: true,
    });
    await pagina.ate("window.__oficina?.E.vista?.estatisticas().then((e) => e.nos > 3)");
    await pausa(2500);
    triangulos.push(
      await pagina.avaliar("__oficina.E.vista.estatisticas().then((e) => e.triangulos)"),
    );
    const [x, y] = await pagina.avaliar(`(() => {
      const linhas = [...document.querySelectorAll('[aria-label="Nós da cena"] .item')];
      const linha = linhas.find((l) => l.querySelector('.texto')?.textContent === 'Mundo');
      const lugar = linha.getBoundingClientRect();
      return [lugar.left + 60, lugar.top + lugar.height / 2];
    })()`);
    for (const passo of ["mover", "descer", "subir"]) await pagina.rato(passo, x, y);
    await pausa(1500);
    await fotografar(pagina, `bocados-editor-${verNoEditor ? "com" : "sem"}-visto`);
    semErros(pagina, `editor, visto ${verNoEditor}`);
    await pagina.fechar();
  }
  console.log("  triângulos na vista sem e com o visto:", triangulos.join(" "));
  verifica(
    "no editor só carrega com o visto «Ver no editor»",
    triangulos[1] > triangulos[0],
    triangulos,
  );
}

await correrPartes({
  cenas: provarCenas,
  lista: provarLista,
  codigo: provarCodigo,
  falta: provarFalta,
  fugas: provarFugas,
  soluco: provarSoluco,
  editor: provarEditor,
});
