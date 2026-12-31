// O que um jogo de tabuleiro pede à engine: céu sem perspetiva, .glb a meio do jogo, cliques no plano, qualidade no
// telemóvel, projeto sem alavanca e exportação para dentro de outro site.
//   node testes/testar-tabuleiro.mjs
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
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
  servidor,
  verifica,
} from "./jogo-de-prova.mjs";
import { comparar, lerPng } from "./imagens.mjs";
import { camaraDoJogo } from "../programa/nucleo/cenas.mjs";
import { exportarHtml } from "../programa/nucleo/exportar-html.mjs";
import { Filho } from "../programa/nucleo/filho.mjs";
import { noProjetos } from "../programa/nucleo/pasta-projetos.mjs";
import { criar } from "../programa/nucleo/projetos.mjs";
import { verificarProjeto } from "../programa/nucleo/verificar.mjs";

const TABULEIRO = { pos: [20, 16, 20], rot: [-29, 45, 0] };
const SOL_ATRAS = [-29, 45, 0];

mkdirSync(join(pasta, "recursos"), { recursive: true });
for (const nome of ["peca", "outra"])
  copyFileSync(noProjetos("Ilha3D/recursos/robot.glb"), join(pasta, `recursos/${nome}.glb`));

/**
 * Os nós de uma cena com céu, sol e câmara.
 * @param {object} camara
 * @param {object} [ambiente]
 * @param {number[]} [sol]
 */
const montar = (camara, ambiente = {}, sol = SOL_ATRAS) => [
  criarNo("Ambiente", "Ar", ambiente),
  criarNo("Sol", "Sol", { rot: sol }),
  criarNo("Camara", "Camara", camara),
];
escreverCenas({
  ortografica: montar({ ...TABULEIRO, ortografica: 16 }),
  lente: montar({ ...TABULEIRO, fov: 55 }),
  solEmFrente: montar({ pos: [0, 5, 0], rot: [10, 0, 0], ortografica: 16 }, {}, [-10, 180, 0]),
  solEmFrenteLente: montar({ pos: [0, 5, 0], rot: [10, 0, 0], fov: 55 }, {}, [-10, 180, 0]),
  auto: montar(TABULEIRO, { qualidade: "auto" }),
  alta: montar(TABULEIRO, { qualidade: "alta" }),
});

/**
 * Abre uma cena, tira-lhe a imagem e fecha-a.
 * @param {string} nome
 * @returns {Promise<ReturnType<typeof import("./imagens.mjs").lerPng>>}
 */
async function fotoDaCena(nome) {
  const pagina = await abrirCena(nome);
  const foto = await fotografar(pagina, nome);
  await pagina.fechar();
  return foto;
}

/** Sem perspetiva, o céu tem de ser o que uma lente normal via do mesmo sítio. */
async function ceuSemPerspetiva() {
  const pares = [
    ["o sol atrás da câmara não se vê", "ortografica", "lente"],
    ["o sol à frente da câmara vê-se do tamanho normal", "solEmFrente", "solEmFrenteLente"],
  ];
  for (const [nome, sem, com] of pares) {
    const diferenca = comparar(await fotoDaCena(sem), await fotoDaCena(com), 0);
    verifica(`${nome}: o céu é igual ao de uma lente de 55°`, diferenca.media < 1, diferenca);
  }
}

/**
 * Põe na página um atalho para criar um Modelo por código.
 * @param {object} pagina
 */
const prepararModelos = (pagina) =>
  pagina.avaliar(`import(new URL("motor/cena/index.js", document.baseURI).href).then((motor) => {
    globalThis.porModelo = (ficheiro) => {
      const novo = new motor.Modelo("Peca", { ficheiro });
      __arvore.cena.juntar(novo);
      return novo;
    };
  })`);

/**
 * Cria três modelos com um ficheiro por carregar, e liberta um deles antes de o ficheiro chegar.
 * @param {object} pagina
 */
async function modeloAtrasado(pagina) {
  const visto = await pagina.avaliar(`(async () => {
    const primeiro = porModelo("recursos/peca.glb");
    primeiro.tocar("andar");
    const antes = !!primeiro.modelo;
    const segundo = porModelo("recursos/peca.glb");
    const largado = porModelo("recursos/peca.glb");
    largado.visivel = false;
    largado.libertar();
    for (let vez = 0; vez < 100 && !(primeiro.modelo && segundo.modelo); vez++) await quadros(3);
    await quadros(5);
    const r = {
      antes,
      depois: [!!primeiro.modelo, !!segundo.modelo],
      largado: !!largado.modelo,
      desenhados: render._modelos.size,
      veSe: primeiro.modelo.visivel,
      toca: primeiro.modelo.leitor?.animacao ?? null,
    };
    primeiro.libertar();
    segundo.libertar();
    await quadros(5);
    r.noFim = render._modelos.size;
    return r;
  })()`);
  verifica(
    "não rebenta, e o modelo aparece quando o ficheiro chega",
    !visto.antes && visto.depois.every(Boolean),
    visto,
  );
  verifica(
    "um nó libertado à espera do ficheiro não volta",
    !visto.largado && visto.desenhados === 2,
    visto,
  );
  verifica("vê-se, e libertar() tira-o", visto.veSe && visto.noFim === 0, visto);
  verifica("um tocar() feito antes começa quando ele chega", visto.toca === "andar", visto);
  const avisos = pagina.consola.filter(({ texto }) => texto.includes("static precarregar"));
  verifica("avisa uma só vez", avisos.length === 1 && avisos[0].tipo === "aviso", avisos);
}

/**
 * Muda o ficheiro de um modelo enquanto ele ainda está a ser lido.
 * @param {object} pagina
 */
async function trocarAMeio(pagina) {
  const trocado = await pagina.avaliar(`(async () => {
    const no = porModelo("recursos/peca.glb");
    no.definir("ficheiro", "recursos/outra.glb");
    const aMeio = !!no.modelo;
    no.definir("ficheiro", "recursos/peca.glb");
    const voltou = !!no.modelo;
    await quadros(60);
    const quantos = render._modelos.size;
    no.libertar();
    await quadros(5);
    return { aMeio, voltou, quantos, noFim: render._modelos.size };
  })()`);
  const certo = !trocado.aMeio && trocado.voltou && trocado.quantos === 1 && trocado.noFim === 0;
  verifica("trocar de ficheiro a meio da leitura não deixa modelos a mais", certo, trocado);
}

/** Um .glb que não está na cena nem em «static precarregar» lê-se a meio do jogo. */
async function modeloQueNinguemCarregou() {
  const pagina = await abrirCena("lente");
  await prepararModelos(pagina);
  await modeloAtrasado(pagina);
  await trocarAMeio(pagina);
  await pagina.avaliar(`void porModelo("recursos/nao-existe.glb")`);
  await pausa(800);
  const erros = pagina.consola.filter(
    ({ tipo, texto }) => tipo === "erro" && texto.includes("nao-existe"),
  );
  verifica("um ficheiro que não existe continua a dar erro", erros.length > 0, pagina.consola);
  verifica("e o jogo continua a correr", await pagina.avaliar("quadros(5).then(() => true)"));
  await pagina.fechar();
}

/**
 * Os dois pontos são o mesmo, a menos de 2 cm?
 * @param {number[] | null} um
 * @param {number[]} outro
 */
const perto = (um, outro) =>
  !!um && um.every((valor, eixo) => Math.abs(valor - outro[eixo]) < 0.02);

/** Um ponto do tabuleiro, levado ao ecrã e trazido de volta. */
async function cliqueNoPlano() {
  for (const cena of ["ortografica", "lente"]) {
    const pagina = await abrirCena(cena);
    const visto = await pagina.avaliar(`(() => {
      const camara = no("Camara");
      const ponto = [2, 0.06, -3];
      const { x, y } = render.projetar(ponto);
      const raio = camara.ecraParaRaio(x, y);
      const doRender = render.raioDoEcra(x, y);
      return {
        ponto,
        plano: camara.ecraParaPlanoY(x, y, 0.06),
        iguais: JSON.stringify(raio) === JSON.stringify(doRender),
        acima: camara.ecraParaPlanoY(x, y, 500),
      };
    })()`);
    verifica(
      `${cena}: o clique volta ao ponto do tabuleiro`,
      perto(visto.plano, visto.ponto),
      visto,
    );
    verifica(`${cena}: o raio é o mesmo do render`, visto.iguais, visto);
    verifica(`${cena}: um plano que fica para trás dá null`, visto.acima === null, visto);
    await pagina.fechar();
  }
}

/** Com fotogramas de sobra, até onde sobe a qualidade em cada aparelho. */
async function qualidadeNoTelemovel() {
  for (const [cena, movel, esperada] of [
    ["auto", true, "normal"],
    ["auto", false, "alta"],
    ["alta", true, "alta"],
  ]) {
    const endereco = `${servidor.enderecoDoJogo(projeto)}index.html?cena=cenas/${cena}.cena.json`;
    const pagina = await abrir(endereco, { largura: 390, altura: 700, movel });
    await pagina.ate("window.__motor?.tempo > 0.4 && !!__arvore.cena", 30000);
    const nivel = await pagina.avaliar(`(() => {
      const { render } = __arvore.jogo;
      for (let vez = 0; vez < 4000; vez++) render._ajustarSozinho(1 / 120);
      return { nivel: render.qualidade, toque: matchMedia("(pointer: coarse)").matches };
    })()`);
    const onde = movel ? "ecrã de toque" : "PC";
    verifica(
      `«${cena}» num ${onde}, com folga, fica em «${esperada}»`,
      nivel.nivel === esperada && nivel.toque === movel,
      nivel,
    );
    await pagina.fechar();
  }
}

/** Que câmara mostra o oficina_ver quando a cena tem várias. */
function escolherCamara() {
  const camara = (nome, props) => criarNo("Camara", nome, props);
  const escolher = (...filhos) => camaraDoJogo(criarNo("No3D", "Raiz", {}, filhos))?.nome ?? null;
  verifica(
    "passa à frente de uma desligada",
    escolher(camara("A", { ativa: false }), camara("B")) === "B",
  );
  verifica(
    "passa à frente de um mapa num canto",
    escolher(camara("A"), camara("B", { canto: "cima direita" })) === "A",
  );
  verifica("sem nenhuma ligada, usa a primeira", escolher(camara("A", { ativa: false })) === "A");
  verifica("sem câmaras, diz que não há", escolher() === null);
}

/** O que se escolhe ao criar um projeto e ao exportá-lo. */
async function projetoEExportacao() {
  const lerProjeto = (onde) => JSON.parse(readFileSync(join(onde, "projeto.json"), "utf8"));
  for (const tipo of ["jogo", "jogo2d"]) {
    const nova = join(dirname(pasta), `sem-toque-${tipo}`);
    criar({ tipo, nome: "Tabuleiro", pasta: nova, toque: false });
    verifica(
      `${tipo}: toque: false fica no projeto`,
      lerProjeto(nova).toque === false,
      lerProjeto(nova),
    );
  }
  verifica("por omissão continua a ter alavanca", lerProjeto(pasta).toque.alavanca === true);

  for (const fora of ["capturas", "ferramentas"]) {
    mkdirSync(join(pasta, fora), { recursive: true });
    writeFileSync(join(pasta, fora, "nota.png"), "x");
  }
  const publico = join(dirname(pasta), "publico");
  const semZip = await exportarHtml(pasta, join(publico, "jogo3d"), undefined, { comZip: false });
  verifica(
    "sem zip, não fica nada ao lado da pasta",
    semZip.zip === null && readdirSync(publico).join() === "jogo3d",
    semZip,
  );
  const foram = ["capturas", "ferramentas"].filter((nome) => existsSync(join(semZip.pasta, nome)));
  verifica("capturas/ e ferramentas/ ficam de fora", !foram.length, foram);
}

/** O verificador lê a lista «static precarregar» dos guiões. */
async function verificarPrecarregar() {
  const guiao = (lista) => `import { Guiao } from "../motor/cena/index.js";
export default class extends Guiao { static precarregar = ${JSON.stringify(lista)}; pronto() {} }`;
  const dono = { ...criarNo("No3D", "Dono"), guiao: { ficheiro: "guioes/pecas.js", props: {} } };
  escreverCenas({ comGuiao: [dono] });
  writeFileSync(
    join(pasta, "guioes/pecas.js"),
    guiao(["recursos/peca.glb", "recursos/fortaleza.glb"]),
  );
  const erros = (await verificarProjeto(projeto)).erros.map(({ mensagem }) => mensagem);
  const acusados = erros.filter((mensagem) => mensagem.includes("static precarregar"));
  verifica(
    "acusa só o ficheiro que falta",
    acusados.length === 1 && acusados[0].includes("fortaleza"),
    erros,
  );
}

/**
 * A imagem do oficina_ver pela câmara do jogo tem de ser a do jogo, mesmo com outra câmara desligada antes dela.
 * @param {Filho} mcp
 */
async function verPelaCamara(mcp) {
  const [ambiente, sol, camara] = montar({ ...TABULEIRO, ortografica: 16 });
  const desligada = criarNo("Camara", "Outra", { pos: [0, 3, 30], ativa: false });
  const tabuleiro = criarNo("Malha", "Tabuleiro", {
    pos: [0, -0.5, 0],
    tamanho: [10, 1, 10],
    cor: "#b5533c",
  });
  escreverCenas({ duasCamaras: [ambiente, sol, desligada, camara, tabuleiro] });
  const pedido = {
    projeto: pasta,
    cena: "cenas/duasCamaras.cena.json",
    de: "camara",
    largura: 1002,
    altura: 500,
  };
  const { content } = await mcp.chamar("oficina_ver", pedido);
  const imagem = content.find(({ type }) => type === "image");
  const foto = lerPng(Buffer.from(imagem.data, "base64"));
  const diferenca = comparar(foto, await fotoDaCena("duasCamaras"), 0);
  verifica(
    "oficina_ver com de: camara mostra o enquadramento do jogo",
    diferenca.media < 2,
    diferenca,
  );
}

/**
 * As opções novas das ferramentas de criar e de exportar.
 * @param {Filho} mcp
 */
async function criarEExportar(mcp) {
  const destino = join(dirname(pasta), "publico-mcp", "jogo3d");
  const saida = await mcp.chamar("oficina_exportar_html", {
    projeto: pasta,
    destino,
    gerarZip: false,
  });
  const aoLado = readdirSync(dirname(destino));
  verifica(
    "oficina_exportar_html com gerarZip: false só deixa a pasta",
    !saida.isError && aoLado.join() === "jogo3d",
    { saida, aoLado },
  );
  const nova = join(dirname(pasta), "sem-toque-mcp");
  await mcp.chamar("oficina_criar", {
    nome: "Sem Toque",
    tipo: "jogo",
    pasta: nova,
    toque: false,
  });
  verifica(
    "oficina_criar aceita toque: false",
    JSON.parse(readFileSync(join(nova, "projeto.json"), "utf8")).toque === false,
  );
}

/** As mesmas coisas, pedidas como uma IA as pede. */
async function ferramentasDoMcp() {
  const programa = fileURLToPath(new URL("../programa/nucleo/mcp.mjs", import.meta.url));
  const mcp = new Filho("oficina", programa);
  try {
    await mcp.ferramentas();
    verifica(
      "as instruções abrem com o import e os nomes certos",
      /motor\/cena\/index\.js[^]*pronto\(\)[^]*sair\(\)[^]*ANTES DE/.test(mcp.instrucoes),
    );
    await verPelaCamara(mcp);
    await criarEExportar(mcp);
  } finally {
    mcp.fechar();
  }
}

await correrPartes({
  ferramentasDoMcp,
  ceuSemPerspetiva,
  modeloQueNinguemCarregou,
  cliqueNoPlano,
  qualidadeNoTelemovel,
  escolherCamara,
  projetoEExportacao,
  verificarPrecarregar,
});
