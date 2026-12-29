// Substituir em tudo: muda onde deve, não estraga nada, e volta atrás. No núcleo, no MCP e no editor.
// node testes/testar-substituir.mjs [pasta para as fotos] [só esta parte]
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const obra = mkdtempSync(join(tmpdir(), "oficina-substituir-"));
const fotos = process.argv[2] && process.argv[2] !== "-" ? process.argv[2] : null;
const soEsta = process.argv[3];
process.env.OFICINA_CASA = join(obra, "casa");
process.env.OFICINA_SEM_BROWSER = "1";
mkdirSync(process.env.OFICINA_CASA);

const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const { problemas } = await import("../programa/nucleo/legivel.mjs");
const { reporAntes, substituir } = await import("../programa/nucleo/substituir.mjs");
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
  const visto = passou ? "" : `  ${JSON.stringify(extra)?.slice(0, 700)}`;
  console.log(`${passou ? "  certo  " : "FALHOU   "}${nome}${visto}`);
}

const GUIAO = `import { Guiao } from "../motor/cena/index.js";

export default class extends Guiao {
  static propriedades = { chave: "Porta" };

  pronto() {
    // a porta abre-se; o Portao não
    this.porta = this.obter("../Porta");
    this.som = "recursos/porta.wav";
  }
}
`;

const CENA = {
  formato: 1,
  raiz: {
    tipo: "No3D",
    nome: "Raiz",
    props: {},
    filhos: [
      {
        tipo: "Malha",
        nome: "Porta",
        props: { cor: "#a06a35" },
        grupos: ["portas"],
        guiao: { ficheiro: "guioes/porta.js", props: { chave: "Porta" } },
        filhos: [],
      },
      { tipo: "Malha", nome: "Portao", props: { cor: "#a06a35" }, filhos: [] },
    ],
  },
};

let numero = 0;

/** Um projeto novo para cada parte. */
function criarProjeto() {
  const nome = `Jogo${++numero}`;
  const pasta = join(obra, nome);
  const projeto = Projetos.criar({ pasta, nome, tipo: "jogo" });
  const escrever = (caminho, texto) => {
    mkdirSync(join(pasta, caminho, ".."), { recursive: true });
    writeFileSync(join(pasta, caminho), texto);
  };
  escrever("cenas/principal.cena.json", `${JSON.stringify(CENA, null, 2)}\n`);
  escrever("guioes/porta.js", GUIAO);
  escrever("recursos/porta.wav", "x");
  escrever("textos/en.json", '{\n  "Abre a porta": "Open the door"\n}\n');
  const ler = (caminho) => readFileSync(join(pasta, caminho), "utf8");
  const lerCena = () => JSON.parse(ler("cenas/principal.cena.json")).raiz;
  return { projeto, escrever, ler, lerCena };
}

/**
 * A mensagem do erro que a função dá, ou "" se não der.
 * @param {() => unknown} fazer
 */
async function erroDe(fazer) {
  try {
    await fazer();
    return "";
  } catch (erro) {
    return erro.message;
  }
}

async function provarTroca() {
  const { projeto, ler, lerCena } = criarProjeto();
  const exata = { igual: true, palavra: true };
  const antes = ler("cenas/principal.cena.json");
  const previsto = await substituir(projeto, "Porta", "Cancela", {
    ...exata,
    experimentar: true,
  });
  verifica("experimentar não grava nada", ler("cenas/principal.cena.json") === antes);
  verifica("e diz quantos sítios mudam", previsto.vezes === 4, previsto);
  const exemplo = previsto.mudados.find((mudado) => mudado.caminho.endsWith(".js")).exemplos[0];
  verifica(
    "com a linha antes e depois",
    exemplo.linha === 4 && exemplo.antes.includes('"Porta"') && exemplo.depois.includes("Cancela"),
    exemplo,
  );

  const feito = await substituir(projeto, "Porta", "Cancela", exata);
  const [porta, portao] = lerCena().filhos;
  verifica("grava o que previu", feito.vezes === previsto.vezes, feito);
  verifica("muda o nome do nó e a propriedade do guião", porta.nome === "Cancela", porta);
  verifica("palavra inteira: o Portao fica", portao.nome === "Portao", portao);
  verifica("maiúsculas exatas: o grupo «portas» fica", porta.grupos[0] === "portas", porta);
  verifica("e o código também muda", ler("guioes/porta.js").includes('obter("../Cancela")'));

  const { repostos } = reporAntes(projeto, feito.copia);
  verifica("desfazer repõe tudo, letra por letra", ler("cenas/principal.cena.json") === antes);
  verifica("nos mesmos ficheiros", repostos.length === 2 && ler("guioes/porta.js") === GUIAO);
}

async function provarNomesDeFicheiros() {
  const { projeto, ler, lerCena } = criarProjeto();
  const feito = await substituir(projeto, "porta", "cancela", { palavra: true });
  verifica("os nomes de ficheiros ficam", feito.nomes === 2, feito);
  verifica("na cena", lerCena().filhos[0].guiao.ficheiro === "guioes/porta.js", lerCena());
  verifica("e no código", ler("guioes/porta.js").includes('"recursos/porta.wav"'));
  verifica("as traduções mudam na frase", ler("textos/en.json").includes("Abre a cancela"));
  await substituir(projeto, "guioes/porta.js", "guioes/outra.js");
  const guiao = lerCena().filhos[0].guiao.ficheiro;
  verifica("o nome inteiro de um ficheiro troca-se por outro", guiao === "guioes/outra.js", guiao);
}

async function provarAcentos() {
  const { projeto, escrever, ler } = criarProjeto();
  escrever("notas.txt", "O Coração é a CORAÇÃO do jogo, e o coracao bate. ação");
  await substituir(projeto, "coracao", "Motor");
  const visto = ler("notas.txt");
  verifica(
    "sem ligar a acentos, corta no sítio certo",
    visto === "O Motor é a Motor do jogo, e o Motor bate. ação",
    visto,
  );
  escrever("notas.txt", "um $& e um $1");
  await substituir(projeto, "um", "$&$1", { igual: true });
  verifica("os sinais do texto novo não têm magia", ler("notas.txt") === "$&$1 $& e $&$1 $1");
}

async function provarRecusas() {
  const { projeto, escrever, ler } = criarProjeto();
  const cena = ler("cenas/principal.cena.json");
  const guiao = ler("guioes/porta.js");
  const doisIguais = await erroDe(() => substituir(projeto, "Portao", "Porta"));
  verifica("recusa dois irmãos com o mesmo nome", /dois filhos/.test(doisIguais), doisIguais);
  const semSentido = await erroDe(() => substituir(projeto, "extends Guiao", "extends"));
  verifica("recusa um guião que deixava de correr", /guioes\/\w+\.js/.test(semSentido), semSentido);
  const cor = await erroDe(() => substituir(projeto, "#a06a35", "verde"));
  verifica("recusa uma propriedade que o motor não aceita", /cor/.test(cor), cor);
  verifica(
    "e não mudou nada",
    ler("cenas/principal.cena.json") === cena && ler("guioes/porta.js") === guiao,
  );
  for (const [texto, por] of [
    ["", "x"],
    ["a", "a"],
    ["a", "b\nc"],
    ["a", undefined],
  ]) {
    const erro = await erroDe(() => substituir(projeto, texto, por));
    verifica(`recusa ${JSON.stringify([texto, por])}`, !!erro);
  }

  const feito = await substituir(projeto, "Portao", "Muro");
  escrever("cenas/principal.cena.json", cena);
  const mudou = await erroDe(() => reporAntes(projeto, feito.copia));
  verifica("não desfaz por cima de uma mudança mais nova", /mudaram depois/.test(mudou), mudou);
  const fora = await erroDe(() => reporAntes(projeto, "../../segredo"));
  verifica("não lê cópias de fora do lixo", /já não tenho/.test(fora), fora);
}

const JANELA = "document.querySelector('dialog[open]')";

/** Escreve num campo da janela aberta. */
const escreverEm = (rotulo, valor) =>
  `(() => { const campo = ${JANELA}.querySelector('[aria-label="${rotulo}"]');
    campo.value = ${JSON.stringify(valor)}; campo.dispatchEvent(new Event("input")); })()`;

/** Carrega num botão da janela aberta. */
const carregarEm = (texto) =>
  `[...${JANELA}.querySelectorAll("button")]
    .find((botao) => botao.textContent.startsWith(${JSON.stringify(texto)})).click()`;

async function provarNoEditor() {
  const { projeto, ler, lerCena } = criarProjeto();
  const servidor = await criarServidor({ porta: 0 });
  const editor = await abrir(`${servidor.url}#${projeto.id}`, {
    largura: 1280,
    altura: 800,
  });
  await editor.ate("window.__oficina?.E.aba?.doc && __oficina.E.vista", 20000);
  const doc = "__oficina.E.aba.doc";
  const nomes = `${doc}.raiz.filhos.map((no) => no.nome).join()`;
  await editor.avaliar(`${doc}.mudar("Teste", () => { ${doc}.raiz.filhos[1].nome = "Muro"; })`);

  await editor.avaliar("__oficina.procurarTudo()");
  await editor.avaliar(escreverEm("Procurar em tudo", "Porta"));
  await editor.avaliar(escreverEm("Substituir por", "Cancela"));
  await pausa(400);
  if (fotos) writeFileSync(join(fotos, "substituir-procura.png"), await editor.imagem());
  await editor.avaliar(carregarEm("Substituir"));
  await editor.ate(`/Guardar tudo primeiro/.test(${JANELA}?.textContent)`, 5000);
  verifica("com trabalho por guardar, pergunta primeiro", true);
  await editor.avaliar(carregarEm("Guardar e continuar"));
  await editor.ate(`${JANELA}?.querySelector(".lista-de-trocas")`, 5000);
  const visto = await editor.avaliar(`${JANELA}.textContent`);
  verifica(
    "mostra os ficheiros e as linhas",
    /porta\.js/.test(visto) && /Cancela/.test(visto),
    visto,
  );
  if (fotos) writeFileSync(join(fotos, "substituir.png"), await editor.imagem());
  verifica("ainda não gravou", lerCena().filhos[0].nome === "Porta");

  await editor.avaliar(`[...${JANELA}.querySelectorAll(".ficheiro-a-mudar")]
    .find((linha) => linha.textContent.includes("guioes/porta.js")).click()`);
  await editor.avaliar(carregarEm("Substituir em"));
  await editor.ate(`${nomes} === "Cancela,Muro"`, 5000);
  verifica("a cena aberta mostra os nomes novos", lerCena().filhos[0].nome === "Cancela");
  verifica("o ficheiro tirado da lista fica como estava", ler("guioes/porta.js") === GUIAO);
  await editor.avaliar("__oficina.desfazerSubstituicao()");
  await editor.ate(`${nomes} === "Porta,Muro"`, 5000);
  verifica("desfazer volta ao que estava guardado", lerCena().filhos[0].nome === "Porta");
  const erros = editor.consola.filter((linha) => linha.tipo === "erro");
  verifica("sem erros na consola", !erros.length, erros);
  await editor.fechar();
  servidor.parar();
}

function provarCodigo() {
  const ficheiros = [
    ["substituir.mjs", "../programa/nucleo/substituir.mjs"],
    ["substituir.js", "../programa/editor/substituir.js"],
  ];
  for (const [nome, caminho] of ficheiros) {
    const achados = problemas(readFileSync(new URL(caminho, import.meta.url), "utf8"));
    verifica(`${nome} cumpre as regras do código que se lê`, !achados.length, achados);
  }
  const lixo = readdirSync(join(process.env.OFICINA_CASA, "lixo"));
  verifica(
    "as cópias ficam no lixo da Oficina",
    lixo.some((nome) => nome.includes("substituir")),
  );
}

const partes = {
  troca: provarTroca,
  ficheiros: provarNomesDeFicheiros,
  acentos: provarAcentos,
  recusas: provarRecusas,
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
await pausa(300);
try {
  rmSync(obra, { recursive: true, force: true });
} catch {
  // o Windows ainda tem a pasta aberta
}
console.log(`\n${certos} certos, ${falhados} falhados`);
process.exit(falhados ? 1 : 0);
