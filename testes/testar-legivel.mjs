// O código dos jogos tem de se ler: as regras, o «Arrumar» e os modelos.
// node testes/testar-legivel.mjs [pasta para as fotos]
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const OFICINA = fileURLToPath(new URL("..", import.meta.url));
const casa = mkdtempSync(join(tmpdir(), "oficina-legivel-"));
const fotos = process.argv[2];
process.env.OFICINA_CASA = join(casa, "casa");

const { arrumar, problemas } = await import("../programa/nucleo/legivel.mjs");
const { fazemOMesmo } = await import("../programa/nucleo/separar.mjs");
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { verificarProjeto } = await import("../programa/nucleo/verificar.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const Projetos = await import("../programa/nucleo/projetos.mjs");

let certos = 0;
let falhados = 0;

/**
 * @param {string} nome
 * @param {boolean} ok
 * @param {unknown} [extra] O que se viu, para quando falha.
 */
function verifica(nome, ok, extra) {
  if (ok) certos++;
  else falhados++;
  console.log(
    ok ? `  certo  ${nome}` : `FALHOU   ${nome}  ${JSON.stringify(extra)?.slice(0, 600)}`,
  );
}

/** @param {string} texto */
const regrasDe = (texto) => problemas(texto).map((problema) => problema.regra);

function testarRegras() {
  console.log("\nRegras");
  const cabeca = "// para que serve\n";
  const casos = {
    juntas: "const ab1 = 1; const ab2 = 2;",
    compridas: `const texto = "${"a".repeat(130)}";`,
    nomes: "const vc = 3;",
    tipos: "/** Soma. */\nfunction somar(primeiro, segundo) {\n  return primeiro + segundo;\n}",
    campos: "class Porta {\n  /** Abre. */\n  pronto() {\n    this.aberta = true;\n  }\n}",
    funcoes: `/** Faz muito. */\nfunction grande() {\n${"  fazer();\n".repeat(61)}}`,
    ficheiro: "fazer();\n".repeat(501),
    bloco: "function abrir() {\n  fazer();\n}",
    dentro: "/** Abre. */\nfunction abrir() {\n  // abre a porta\n  fazer();\n}",
  };
  for (const [regra, codigo] of Object.entries(casos)) {
    const deu = regrasDe(cabeca + codigo);
    verifica(`apanha: ${regra}`, deu.join() === regra, deu);
  }
  const noConstrutor =
    "class Porta {\n  /** Cria a porta. */\n  constructor() {\n    /** @type {boolean} */\n    this.aberta = true;\n  }\n}";
  verifica(
    "o tipo do campo também pode estar no construtor",
    !regrasDe(cabeca + noConstrutor).length,
  );
  verifica("apanha: falta de cabeçalho", regrasDe("fazer();").join() === "cabecalho");
  verifica(
    "três constantes numa linha contam como juntas",
    regrasDe(`${cabeca}const um1 = 1, dois = 2;`).join() === "juntas",
  );
  verifica(
    "diz a linha certa",
    problemas(`${cabeca}fazer();\nconst vc = 3;`)[0].linhas.join() === "3",
  );

  const comTipos =
    "/**\n * Leva dano.\n * @param {number} dano\n */\nfunction levar(dano) {\n  return dano;\n}";
  verifica(
    "com os tipos escritos não se queixa",
    !regrasDe(cabeca + comTipos).length,
    regrasDe(cabeca + comTipos),
  );
  const blocos = {
    "um bloco só com etiquetas não explica": "/** @returns {number} */\nfunction um() {}",
    "um comentário de linha não é um bloco": "// abre\nfunction abrir() {}",
    "uma seta com nome também pede bloco": "const abrir = () => fazer();",
    "um método também": "class Porta {\n  abrir() {}\n}",
  };
  for (const [nome, codigo] of Object.entries(blocos)) {
    verifica(nome, regrasDe(cabeca + codigo).includes("bloco"), regrasDe(cabeca + codigo));
  }
  const limpos = {
    "a função passada a outra não pede bloco": "lista.forEach((um) => fazer(um));",
    "um tipo pode ficar dentro":
      "/** Abre. */\nfunction abrir() {\n  const porta = /** @type {object} */ (achar());\n  return porta;\n}",
    "um comentário fora das funções fica": "class Porta {\n  // as dobradiças\n  static lados = 2;\n}",
  };
  for (const [nome, codigo] of Object.entries(limpos)) {
    verifica(nome, !regrasDe(cabeca + codigo).length, regrasDe(cabeca + codigo));
  }
  verifica(
    "exportada também",
    !regrasDe(cabeca + comTipos.replace("function", "export function")).length,
  );
  verifica("um ficheiro com um erro de sintaxe não rebenta", problemas("const = ;").length === 0);
}

async function testarArrumar() {
  console.log("\nArrumar");
  const denso =
    "// denso\nexport function conta(n){let s=0;for(let i=0;i<n;i++){if(i%2)continue;s+=i}return s}";
  const arrumado = await arrumar(denso);
  /** @param {string} codigo */
  const correr = async (codigo) =>
    (await import(`data:text/javascript,${encodeURIComponent(codigo)}`)).conta(10);
  verifica(
    "faz o mesmo que antes",
    (await correr(denso)) === 20 && (await correr(arrumado)) === 20,
  );
  verifica(
    "já não tem instruções juntas",
    problemas(denso).some((p) => p.regra === "juntas") &&
      !problemas(arrumado).some((p) => p.regra === "juntas"),
    arrumado,
  );
  verifica("arrumar outra vez não muda nada", (await arrumar(arrumado)) === arrumado);
  verifica("os comentários ficam", arrumado.startsWith("// denso\n"));
  const windows = await arrumar(denso.replace("\n", "\r\n"));
  verifica("mantém os fins de linha do Windows", !/[^\r]\n/.test(windows));
  await testarSeparar();
}

/** «const a = 1, b = 2;» e «abrir(), fechar();» ficam uma por linha, com o mesmo significado. */
async function testarSeparar() {
  const casos = {
    "const a = 1, b = [2, 3];": "const a = 1;\nconst b = [2, 3];\n",
    "const a = 1, // um\n  b = 2;": "const a = 1; // um\nconst b = 2;\n",
    "export let a = 1, b = 2;": "export let a = 1;\nexport let b = 2;\n",
    "if (a) b(), c();": "if (a) {\n  b();\n  c();\n}\n",
    "let x, y;": "let x, y;\n",
    "for (let i = 0, n = 3; i < n; i++);": "for (let i = 0, n = 3; i < n; i++);\n",
  };
  for (const [codigo, certo] of Object.entries(casos)) {
    const deu = await arrumar(codigo);
    verifica(`separa: ${codigo.replace("\n", " ")}`, deu === certo, deu);
  }
  const diferentes = [
    ["a(); b();", "b(); a();"],
    ["const a = 1, b = 2;", "const a = 1; let b = 2;"],
    ["if (a) b(); c();", "if (a) { b(); c(); }"],
    ["x = `a b`;", "x = `a  b`;"],
  ];
  const enganos = diferentes.filter(([um, outro]) => fazemOMesmo(um, outro));
  verifica("vê quando o código já não faz o mesmo", !enganos.length, enganos);
}

async function testarExemplos() {
  console.log("\nO que damos como exemplo cumpre as regras");
  for (const modelo of ["jogo", "jogo2d"]) {
    const guioes = join(OFICINA, `programa/nucleo/modelos/${modelo}/guioes`);
    for (const nome of readdirSync(guioes)) {
      const texto = readFileSync(join(guioes, nome), "utf8");
      verifica(
        `modelo ${modelo}/${nome}`,
        !problemas(texto).length && (await arrumar(texto)) === texto,
        problemas(texto),
      );
    }
  }
  const modelos = join(OFICINA, "programa/nucleo/modelos");
  const semComentarios = readdirSync(modelos, { recursive: true })
    .filter((nome) => /\.m?js$/.test(nome))
    .filter((nome) => {
      const regras = regrasDe(readFileSync(join(modelos, nome), "utf8"));
      return regras.includes("bloco") || regras.includes("dentro");
    });
  verifica("todos os modelos explicam as funções", !semComentarios.length, semComentarios);

  const ferramenta = readFileSync(join(OFICINA, "programa/nucleo/legivel.mjs"), "utf8");
  verifica("a própria ferramenta", !problemas(ferramenta).length, problemas(ferramenta));

  const guia = readFileSync(join(OFICINA, "motores/GameEngine/docs/GUIA.md"), "utf8").replaceAll(
    "\r",
    "",
  );
  const seccao = guia.slice(guia.indexOf("### Código que se lê"));
  const [mau, bom] = [...seccao.matchAll(/```js\n([\s\S]*?)```/g)].map((achado) => achado[1]);
  verifica(
    "o exemplo bom do guia",
    !problemas(bom).length && (await arrumar(bom)) === bom,
    problemas(bom),
  );
  verifica(
    "e o mau é apanhado",
    ["juntas", "compridas", "campos"].every((regra) => regrasDe(mau).includes(regra)),
    regrasDe(mau),
  );
}

async function testarNoEditor() {
  console.log("\nNo projeto e no editor");
  const servidor = await criarServidor({ porta: 0 });
  const pasta = join(casa, "Q");
  const projeto = Projetos.criar({ pasta, nome: "Q", tipo: "jogo" });
  const novo = await verificarProjeto(projeto);
  verifica(
    "um projeto novo não tem nada a dizer",
    novo.ok && !novo.avisos.length && !novo.codigo.length,
    novo.codigo,
  );

  const denso =
    'import { Guiao } from "../motor/cena/index.js";\nexport default class extends Guiao { pronto() { this.v = 1; this.w = 2; } }\n';
  writeFileSync(join(pasta, "guioes/denso.js"), denso);
  const depois = await verificarProjeto(projeto);
  verifica(
    "o verificador aponta o ficheiro denso, sem lhe chamar erro",
    depois.ok && depois.codigo.length === 1 && depois.codigo[0].ficheiro === "guioes/denso.js",
    depois.codigo,
  );

  const editor = await abrir(`${servidor.url}#${projeto.id}`, {
    largura: 1440,
    altura: 900,
    quadros: true,
  });
  await editor.ate("window.__oficina?.E.vista?.estatisticas().then((x) => x.nos >= 5)", 40000);
  await editor.avaliar("__oficina.acoes.abrir('guioes/denso.js')");
  await editor.ate("!!document.querySelector('.codigo textarea')");
  await editor.avaliar(
    "[...document.querySelectorAll('.codigo button')].find((b) => b.textContent === 'Arrumar').click()",
  );
  const area = "document.querySelector('.codigo textarea').value";
  await editor
    .ate(`${area}.includes('    this.v = 1;\\n    this.w = 2;\\n')`, 5000)
    .catch(() => {});
  const visto = await editor.avaliar(area);
  verifica(
    "o botão «Arrumar» indenta",
    visto.includes("    this.v = 1;\n    this.w = 2;\n"),
    visto,
  );
  if (fotos) writeFileSync(join(fotos, "arrumar.png"), await editor.imagem());
  await editor.avaliar("document.execCommand('undo')");
  await pausa(200);
  verifica(
    "e Ctrl+Z volta atrás de uma vez",
    (await editor.avaliar(area)) === denso,
    await editor.avaliar(area),
  );

  const erros = editor.consola.filter(
    (linha) => linha.tipo === "erro" && !/favicon/.test(linha.texto),
  );
  verifica("sem erros na consola", !erros.length, erros.slice(0, 3));
  await editor.fechar();
  fechar();
  await servidor.fechar?.();
}

try {
  testarRegras();
  await testarArrumar();
  await testarExemplos();
  await testarNoEditor();
} finally {
  fechar();
  await pausa(500);
  try {
    rmSync(casa, { recursive: true, force: true });
  } catch {
    // o Windows ainda tem a pasta aberta
  }
}
console.log(`\n${certos} certos, ${falhados} falhados`);
process.exit(falhados ? 1 : 0);
