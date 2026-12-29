// A água feita de gotas: enche, não atravessa paredes, os corpos boiam, vê-se, e não deixa nada para trás.
// node testes/testar-liquido.mjs [pasta para as fotos] [só esta parte]
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const OFICINA = fileURLToPath(new URL("..", import.meta.url));
const obra = mkdtempSync(join(tmpdir(), "oficina-liquido-"));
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
const { problemas } = await import("../programa/nucleo/legivel.mjs");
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

const criarNo = (tipo, nome, props = {}, filhos = []) => ({ tipo, nome, props, filhos });
const criarParede = (nome, pos, tamanho, mais = {}) =>
  criarNo("Malha", nome, {
    forma: "caixa",
    pos,
    tamanho,
    cor: "#8a8378",
    colisao: "fixa",
    ...mais,
  });
const criarCorpo = (nome, pos, lado) =>
  criarNo("CorpoDinamico", nome, { pos, tamanho: [lado, lado, lado] }, [
    criarNo("Malha", "Vista", { forma: "caixa", tamanho: [lado, lado, lado], cor: "#c98b3c" }),
  ]);

/** Uma piscina de 2 por 2 metros, com paredes finas de 5 centímetros. */
const piscina = [
  criarNo("Ambiente", "Ar"),
  criarNo("Sol", "Sol", { rot: [-45, 40, 0], sombra: true }),
  criarNo("Camara", "Camara", { pos: [0, 3.2, 1.7], rot: [-62, 0, 0] }),
  criarParede("Chao", [0, -0.5, 0], [20, 1, 20]),
  criarParede("Esquerda", [-1.025, 0.5, 0], [0.05, 1, 2.1]),
  criarParede("Direita", [1.025, 0.5, 0], [0.05, 1, 2.1]),
  criarParede("Tras", [0, 0.5, -1.025], [2, 1, 0.05]),
  criarParede("Frente", [0, 0.5, 1.025], [2, 1, 0.05]),
];
const agua = (props) =>
  criarNo("Liquido", "Agua", {
    tamanho: [2, 2, 2],
    encheAte: 0.5,
    gota: 0.06,
    maximo: 20000,
    ...props,
  });

const cenas = {
  piscina: [...piscina, criarCorpo("Caixote", [0.4, 1.2, 0.3], 0.4), agua()],
  processador: [...piscina, criarCorpo("Caixote", [0.4, 1.2, 0.3], 0.4), agua({ placa: "nunca" })],
  // a parede do meio separa: a água começa toda à esquerda
  barragem: [
    ...piscina,
    // o jato bate no chão a 6 m/s e há salpicos a passar acima de 1 m: a parede que se prova é mais alta
    criarParede("Meio", [0, 0.75, 0], [0.05, 1.5, 2]),
    agua({
      encheAte: 0,
      nasce: true,
      nasceEm: [-0.5, 1, 0],
      jato: [0.8, -4, 0],
      larguraDoJato: 0.2,
    }),
  ],
  pedra: [...piscina, criarCorpo("Caixote", [0, 1, 0], 0.4), agua({ boiar: 0 })],
  mesa: [
    ...piscina.slice(0, 3),
    criarParede("Mesa", [0, 1, 0], [1, 0.2, 1]),
    agua({ tamanho: [3, 2.4, 3], encheAte: 0, bordas: "abertas" }),
  ],
  // paredes grossas, que acabam fora da caixa da água, e que se cruzam nos cantos e com o chão
  tanque: [
    ...piscina.slice(0, 4),
    criarParede("Esquerda", [-1.2, 0.7, 0], [0.4, 1.8, 2.8]),
    criarParede("Direita", [1.2, 0.7, 0], [0.4, 1.8, 2.8]),
    criarParede("Tras", [0, 0.7, -1.2], [2.4, 1.8, 0.4]),
    criarParede("Frente", [0, 0.7, 1.2], [2.4, 1.8, 0.4]),
    agua({ encheAte: 1, maximo: 40000 }),
  ],
  mangueira: [
    ...piscina,
    agua({ encheAte: 0 }),
    {
      ...criarNo("No3D", "Bico", { pos: [0, 1, 0.5] }),
      guiao: { ficheiro: "guioes/mangueira.js" },
    },
  ],
  nada: [...piscina],
};

/** @param {string} nome @param {object[]} filhos */
function guardarCena(nome, filhos) {
  const cena = { formato: 1, raiz: { tipo: "No3D", nome: "Raiz", filhos } };
  writeFileSync(join(pasta, `cenas/${nome}.cena.json`), JSON.stringify(cena));
}

const servidor = await criarServidor({});
const pedido = JSON.stringify({ tipo: "jogo", nome: "Liquido", pasta });
const projeto = await (
  await fetch(servidor.url + "api/criar", { method: "POST", body: pedido })
).json();
for (const [nome, filhos] of Object.entries(cenas)) guardarCena(nome, filhos);

// o exemplo do guia, tal e qual
const guia = readFileSync(join(OFICINA, "motores/GameEngine/docs/GUIA.md"), "utf8");
const exemplo = guia.slice(guia.indexOf("### 21.6.2")).match(/```js\r?\n([\s\S]*?)```/)[1];
writeFileSync(join(pasta, "guioes/mangueira.js"), exemplo);

// ---------- ajudas ----------

/** O que se mede dentro da página. */
const MEDIR = `
  globalThis.agua = () => __arvore.cena.obter("Agua");
  globalThis.gotas = () => {
    const { simulacao: s } = agua(), lista = [];
    for (let i = 0; i < s.usadas; i++) {
      if (s.pos[i * 4 + 3] > 0) lista.push([0, 1, 2].map((e) => s.origem[e] + s.pos[i * 4 + e] * s.casa));
    }
    return lista;
  };
  globalThis.contar = (serve) => gotas().filter(([x, y, z]) => serve(x, y, z)).length;
  globalThis.nivel = () => (2 * gotas().reduce((soma, gota) => soma + gota[1], 0)) / gotas().length;
`;

/** @param {string} nome @returns {Promise<object>} A página, com a água já a correr. */
async function abrirCena(nome) {
  const endereco = `${servidor.enderecoDoJogo(projeto)}index.html?cena=cenas/${nome}.cena.json`;
  const pagina = await abrir(endereco, { largura: 640, altura: 400 });
  await pagina.ate("window.__motor?.tempo > 0.3 && !!window.__arvore?.cena", 25000);
  await pagina.avaliar(`void (() => { ${MEDIR} })()`);
  if (nome !== "nada") await pagina.ate("agua().pronta", 15000);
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
  if (fotos) writeFileSync(join(fotos, `liquido-${nome}.png`), await pagina.imagem());
}

// ---------- as provas ----------

/**
 * A água da piscina abana muito tempo: a superfície e o caixote medem-se em média, ao longo de 3 s de contas
 * (e não de relógio, que com o PC ocupado dá menos passos).
 * @param {object} pagina
 * @returns {Promise<object>} As médias, com o resto visto no último instante.
 */
async function verPiscina(pagina) {
  const instantes = [];
  for (let i = 0; i < 30; i++) {
    await pagina.ate(`agua().simulacao.passos >= ${300 + i * 6}`, 30000);
    instantes.push(
      await pagina.avaliar(`({
        gotas: gotas().length,
        fora: contar((x, y, z) => Math.abs(x) > 1.02 || Math.abs(z) > 1.02 || y < -0.02),
        nivel: nivel(),
        altura: agua().alturaEm(-0.6, -0.6),
        longe: agua().alturaEm(5, 5),
        passos: agua().simulacao.passos,
        lidos: agua().simulacao.lidos,
        caixote: __arvore.cena.obter("Caixote").mundo[1],
        gota: agua().simulacao.gota,
      })`),
    );
  }
  // sem água no sítio, a altura conta como 0
  const media = (nome) => instantes.reduce((soma, visto) => soma + (visto[nome] ?? 0), 0) / instantes.length;
  return { ...instantes.at(-1), nivel: media("nivel"), altura: media("altura"), caixote: media("caixote") };
}

/** @param {string} cena @param {boolean} comPlaca */
async function provarPiscina(cena, comPlaca) {
  const pagina = await abrirCena(cena);
  await pausa(500);
  if (comPlaca) await pagina.ate("agua().naPlaca", 5000).catch(() => {});
  verifica(
    comPlaca ? "as contas correm na placa" : "sem placa correm no processador",
    (await pagina.avaliar("agua().naPlaca")) === comPlaca,
  );
  const noInicio = await pagina.avaliar("gotas().length");
  const visto = await verPiscina(pagina);
  verifica("nenhuma gota se perde", visto.gotas === noInicio && noInicio > 500, [
    noInicio,
    visto.gotas,
  ]);
  verifica("nem sai da piscina, com paredes de 5 cm", visto.fora === 0, visto);
  // meio metro de água, mais o que o caixote empurra (perto de 1 cm)
  verifica(
    `a água fica à altura certa, a menos de 15% (${((visto.nivel / 0.5 - 1) * 100).toFixed(1)}%)`,
    Math.abs(visto.nivel - 0.5) < 0.075,
    visto,
  );
  verifica("alturaEm() diz a superfície", Math.abs(visto.altura - 0.5) < 0.05 + visto.gota, visto);
  verifica("e null onde não há água", visto.longe === null, visto.longe);
  verifica(
    "as respostas da placa chegam até 4 passos depois",
    visto.passos - visto.lidos <= 4,
    visto,
  );
  verifica("o caixote boia", visto.caixote > 0.3 && visto.caixote < 0.8, visto.caixote);
  await fotografar(pagina, cena);

  await pagina.avaliar("void agua().empurrar([0, 0.3, 0], 0.5, [0, 6, 0])");
  await pausa(200);
  const alto = await pagina.avaliar("Math.max(...gotas().map((gota) => gota[1]))");
  verifica("empurrar() faz a água saltar", alto > 0.8, alto);
  await pagina.avaliar("void agua().limpar()");
  await pausa(300);
  verifica("limpar() tira-a toda", (await pagina.avaliar("agua().quantas")) === 0);
  semErros(pagina, cena);
  await pagina.fechar();
}

async function provarBarragem() {
  const pagina = await abrirCena("barragem");
  await pausa(5000);
  const visto = await pagina.avaliar(
    "({ esquerda: contar((x) => x < 0), direita: contar((x) => x > 0) })",
  );
  verifica("a nascente deita água", visto.esquerda > 1500, visto);
  verifica("e ela não atravessa uma parede de 5 cm", visto.direita === 0, visto);
  await fotografar(pagina, "barragem");

  await pagina.avaliar("void (agua().nasce = false, __arvore.cena.obter('Meio').libertar())");
  await pausa(300);
  await pagina.avaliar("void agua().refazer()");
  await pausa(3000);
  const depois = await pagina.avaliar(
    "({ esquerda: contar((x) => x < 0), direita: contar((x) => x > 0) })",
  );
  const parte = depois.direita / (depois.esquerda + depois.direita);
  verifica(
    "sem a parede, e depois de refazer(), espalha-se pelos dois lados",
    parte > 0.3 && parte < 0.7,
    depois,
  );
  semErros(pagina, "barragem");
  await pagina.fechar();
}

async function provarPedra() {
  const pagina = await abrirCena("pedra");
  await pausa(3500);
  const visto = await pagina.avaliar(`(() => {
    const [cx, cy, cz] = __arvore.cena.obter("Caixote").mundo;
    const dentro = (x, y, z) => Math.max(Math.abs(x - cx), Math.abs(y - cy), Math.abs(z - cz)) < 0.17;
    return { altura: cy, dentro: contar(dentro) };
  })()`);
  verifica("com «boiar» a 0 vai ao fundo", visto.altura < 0.25, visto);
  verifica("e a água não fica dentro dele", visto.dentro === 0, visto);
  semErros(pagina, "pedra");
  await pagina.fechar();
}

async function provarTanque() {
  const pagina = await abrirCena("tanque");
  await pausa(4000);
  const visto = await pagina.avaliar(`(() => {
    const lista = gotas();
    const ponta = (eixo, qual) => qual(...lista.map((gota) => gota[eixo]));
    return {
      volume: (lista.length * agua().simulacao.gota ** 3) / 4,
      pontas: [0, 2].flatMap((eixo) => [ponta(eixo, Math.min), ponta(eixo, Math.max)]),
      nivel: nivel(),
    };
  })()`);
  verifica("nasce a água toda que cabe (1 m)", Math.abs(visto.volume - 1) < 0.05, visto);
  const encosta = visto.pontas.every((ponta) => Math.abs(ponta) > 0.94 && Math.abs(ponta) < 1);
  verifica("e encosta às quatro paredes, sem entrar nelas", encosta, visto);
  const erro = (visto.nivel - 1) * 100;
  verifica(
    `com um metro de fundo, a altura está certa a menos de 5% (${erro.toFixed(1)}%)`,
    Math.abs(erro) < 5,
    visto,
  );
  semErros(pagina, "tanque");
  await pagina.fechar();
}

async function provarMesa() {
  const pagina = await abrirCena("mesa");
  const deitar = "agua().deitar([0, 1.8, 0], [0, -2, 0], 0.3)";
  await pagina.avaliar(`void (globalThis.mangueira = setInterval(() => ${deitar}, 16))`);
  await pausa(2500);
  const cheia = await pagina.avaliar(
    "({ emCima: contar((x, y) => y > 1.08), abaixo: contar((x, y) => y < 0.9) })",
  );
  await pagina.avaliar("void clearInterval(mangueira)");
  verifica(
    "deitar() molha a mesa e a água escorre pelos lados",
    cheia.emCima > 50 && cheia.abaixo > 50,
    cheia,
  );
  await fotografar(pagina, "mesa");
  await pausa(4000);
  const fim = await pagina.avaliar(
    "({ abaixo: contar((x, y) => y < 0.9), todas: agua().quantas })",
  );
  verifica(
    "com os lados abertos, a que cai para fora desaparece",
    fim.abaixo < cheia.abaixo * 0.2,
    [cheia, fim],
  );
  semErros(pagina, "mesa");
  await pagina.fechar();
}

async function provarMangueira() {
  const pagina = await abrirCena("mangueira");
  verifica("sem carregar na tecla não há água", (await pagina.avaliar("agua().quantas")) === 0);
  await pagina.tecla("KeyE", 1000);
  const quantas = await pagina.avaliar("agua().quantas");
  verifica("o guião de exemplo do guia deita água", quantas > 50, quantas);
  verifica(
    "e cumpre as regras do código que se lê",
    !problemas(exemplo).length,
    problemas(exemplo),
  );
  semErros(pagina, "mangueira");
  await pagina.fechar();
}

/** Quantos pontos da imagem mudam, em percentagem. */
const COMPARAR = `globalThis.comparar = async (a, b) => {
  const ler = async (texto) => {
    const imagem = await createImageBitmap(await (await fetch("data:image/png;base64," + texto)).blob());
    const tela = new OffscreenCanvas(imagem.width, imagem.height).getContext("2d");
    tela.drawImage(imagem, 0, 0);
    return tela.getImageData(0, 0, imagem.width, imagem.height).data;
  };
  const [um, dois] = [await ler(a), await ler(b)];
  let mudam = 0;
  for (let i = 0; i < um.length; i += 4) {
    if (Math.abs(um[i] - dois[i]) + Math.abs(um[i + 1] - dois[i + 1]) + Math.abs(um[i + 2] - dois[i + 2]) > 24) mudam++;
  }
  return (mudam * 400) / um.length;
}`;

async function provarImagem() {
  const pagina = await abrirCena("pedra");
  await pagina.avaliar(`void (${COMPARAR})`);
  await pausa(3000);
  await pagina.avaliar("void (__motor.pausado = true)");
  const mudaCom = async (antes, depois) => {
    await pagina.avaliar(`void (${antes})`);
    await pausa(400);
    const primeira = (await pagina.imagem()).toString("base64");
    await pagina.avaliar(`void (${depois})`);
    await pausa(400);
    const segunda = (await pagina.imagem()).toString("base64");
    if (fotos) writeFileSync(join(fotos, "liquido-com.png"), Buffer.from(primeira, "base64"));
    if (fotos) writeFileSync(join(fotos, "liquido-sem.png"), Buffer.from(segunda, "base64"));
    return pagina.avaliar(`comparar("${primeira}", "${segunda}")`);
  };
  const render = "__motor.render";
  for (const qualidade of ["baixa", "normal", "alta", "ultra"]) {
    await pagina.avaliar(`void (${render}.qualidade = "${qualidade}")`);
    const muda = await mudaCom("agua().visivel = true", "agua().visivel = false");
    verifica(`a água vê-se na qualidade «${qualidade}»`, muda > 8, muda);
  }
  await pagina.avaliar(`void (${render}.qualidade = "alta", ${render}.camara.ortografica = 4)`);
  const naOrtografica = await mudaCom("agua().visivel = true", "agua().visivel = false");
  verifica("e com a câmara ortográfica", naOrtografica > 8, naOrtografica);
  await pagina.avaliar(`void (${render}.camara.ortografica = 0)`);
  const efeito = "vec4 efeito(vec2 uv){ return texture(uCena, uv).bgra; }";
  const comEfeito = `${render}.efeito = "${efeito}", ${render}.qualidade = "normal"`;
  await pagina.avaliar(`void (${comEfeito})`);
  const noEfeito = await mudaCom("agua().visivel = true", "agua().visivel = false");
  verifica("e com um efeito de ecrã", noEfeito > 8, noEfeito);
  semErros(pagina, "imagem");
  await pagina.fechar();

  const semAgua = await abrirCena("nada");
  verifica(
    "quem não tem água não gasta nada",
    await semAgua.avaliar("__motor.render._liquidos === null"),
  );
  await semAgua.fechar();
}

async function provarFugas() {
  const interno = Projetos.achar(pasta);
  const fugas = await fugasDoJogo(servidor, interno, { cena: "cenas/piscina.cena.json", vezes: 5 });
  const mas = fugas.contas.filter((conta) => conta.fuga).concat(fugas.erros);
  verifica("trocar de cena não deixa nada para trás", fugas.ok && !fugas.erros.length, mas);
  const verificado = await verificarProjeto(interno);
  verifica("o verificador conhece o nó", verificado.ok && !verificado.avisos.length, [
    verificado.erros,
    verificado.avisos,
  ]);
}

async function provarNoEditor() {
  const editor = await abrir(`${servidor.url}#${projeto.id}`, {
    largura: 1440,
    altura: 900,
    quadros: true,
  });
  await editor.ate("!!window.__oficina?.E.vista", 35000);
  await editor.avaliar("void __oficina.acoes.abrir('cenas/piscina.cena.json')");
  await pausa(2500);
  await fotografar(editor, "editor");
  const mudar = `(() => {
    const { doc } = __oficina.E.aba, no = doc.raiz.filhos.find((filho) => filho.nome === "Agua");
    doc.definir([no._id], "encheAte", 0.9, "", false);
    doc.definir([no._id], "cor", "#c03020", "", false);
    return 0;
  })()`;
  await editor.avaliar(mudar);
  await pausa(700);
  const erros = editor.consola.filter(
    (linha) => linha.tipo === "erro" && !/favicon/.test(linha.texto),
  );
  verifica("a cena abre e muda-se no editor sem erros", !erros.length, erros.slice(0, 3));
  await editor.fechar();
}

function provarCodigo() {
  const ficheiros = [
    "gpu/liquido",
    "gpu/liquido-altura",
    "gpu/liquido-processador",
    "gpu/liquido-solidos",
    "gpu/liquido-wgsl",
  ];
  ficheiros.push("cena/liquido", "cena/liquido-contas", "r3d/liquidos", "r3d/liquidos-glsl");
  for (const nome of ficheiros) {
    const texto = readFileSync(join(OFICINA, `motores/GameEngine/motor/${nome}.js`), "utf8");
    verifica(
      `${nome}.js cumpre as regras do código que se lê`,
      !problemas(texto).length,
      problemas(texto),
    );
  }
}

const partes = {
  piscina: () => provarPiscina("piscina", true),
  processador: () => provarPiscina("processador", false),
  barragem: provarBarragem,
  pedra: provarPedra,
  tanque: provarTanque,
  mesa: provarMesa,
  mangueira: provarMangueira,
  imagem: provarImagem,
  fugas: provarFugas,
  editor: provarNoEditor,
  codigo: provarCodigo,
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
