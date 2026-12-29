// A exportação para a Web: a pasta funciona num servidor de ficheiros qualquer, também dentro de uma subpasta,
// com a física, e não leva o que é só da Oficina nem segredos.
//   node testes/testar-exportar-html.mjs
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  abrir,
  correrPartes,
  criarNo,
  escreverCenas,
  pasta,
  pausa,
  semErros,
  verifica,
} from "./jogo-de-prova.mjs";
import { ficheirosDe } from "../motores/GameEngine/ferramentas/partilhado.mjs";
import { servir } from "../motores/GameEngine/ferramentas/servir.mjs";
import { acertarPagina, exportarHtml } from "../programa/nucleo/exportar-html.mjs";

const obra = dirname(pasta);
const TAR = process.platform === "win32" ? join(process.env.SystemRoot, "System32", "tar.exe") : "bsdtar";

/** @param {string} caminho @param {string} texto */
function escrever(caminho, texto) {
  mkdirSync(dirname(join(pasta, caminho)), { recursive: true });
  writeFileSync(join(pasta, caminho), texto);
}

function prepararProjeto() {
  escreverCenas({
    cai: [
      criarNo("CorpoFixo", "Chao", { forma: "caixa", tamanho: [20, 1, 20], pos: [0, -0.5, 0] }),
      criarNo("CorpoDinamico", "Pedra", { forma: "bola", raio: 0.4, pos: [0, 6, 0] }),
      criarNo("Camara", "Camara", { pos: [0, 3, 10] }),
    ],
  });
  escrever(".env", "CHAVE=segredo");
  escrever("notas.blend", "isto não é de uma página");
  escrever("servidor/index.mjs", "export {};");
  escrever("ferramentas/lixo.js", "export const x = 1;");
  escrever("teste.html", "<html></html>");
  const pjPath = join(pasta, "projeto.json");
  const pj = JSON.parse(readFileSync(pjPath, "utf8"));
  pj.naoExportar = ["ferramentas", "teste.html"];
  writeFileSync(pjPath, JSON.stringify(pj, null, 2));
  escrever("paginas/ajuda.html", '<html><head></head><body><img src="/recursos/a.png"></body></html>');
}

/**
 * O jogo exportado, num servidor de ficheiros.
 * @param {string} nome
 * @param {string} onde A pasta que o servidor mostra
 * @param {string} caminho Do jogo, dentro dela
 */
async function provarQueJoga(nome, onde, caminho) {
  const aberto = await servir({ pasta: onde, porta: 0 });
  const pagina = await abrir(`${aberto.endereco}${caminho}index.html?cena=cenas/cai.cena.json`);
  try {
    await pagina.ate("window.__arvore?.cena?.obter('Pedra')?.pos[1] < 2", 20000);
    const altura = await pagina.avaliar("__arvore.cena.obter('Pedra').pos[1]");
    verifica(`${nome}, o jogo corre com física`, altura < 2 && altura > -1, altura);
    semErros(pagina, `o jogo exportado, ${nome}`);
  } finally {
    await pagina.fechar();
    aberto.parar();
  }
}

/** @param {string} site */
async function provarDoisCliques(site) {
  const pagina = await abrir(pathToFileURL(join(site, "index.html")).href);
  await pausa(500);
  const texto = await pagina.avaliar("document.body.innerText");
  verifica("aberto com dois cliques, explica o que fazer", /tem de estar num site/.test(texto), texto);
  await pagina.fechar();
}

async function provarExportacao() {
  prepararProjeto();
  const antes = ficheirosDe(pasta).join("\n");
  const site = join(obra, "alojamento", "um", "jogo");
  const feito = await exportarHtml(pasta, site);
  verifica("não muda o projeto", ficheirosDe(pasta).join("\n") === antes);
  const exportados = ficheirosDe(site);
  const precisos = [
    "index.html",
    "motor/index.js",
    "ab-runtime/bridge.js",
    "ab-runtime/backoffice/backoffice_bg.wasm",
  ];
  for (const nome of precisos)
    verifica(`leva ${nome}`, exportados.includes(nome));
  const proibidos = exportados.filter((nome) => /^(app|motor)\.json$|\.env|\.blend$|^servidor|\.rs$|^motor\/vida|^ferramentas\/|^teste\.html$/.test(nome));
  verifica("não leva segredos, código em Rust, notas da Oficina nem naoExportar", !proibidos.length, proibidos);
  const indexHtml = readFileSync(join(site, "index.html"), "utf8");
  verifica("index.html inclui importmap com versões dos .js", /type="importmap"/.test(indexHtml) && /\.js\?v=[0-9a-f]{8}/.test(indexHtml));
  verifica("diz o que ficou de fora", feito.avisos.some((aviso) => aviso.includes("notas.blend")), feito.avisos);
  const ajuda = readFileSync(join(site, "paginas/ajuda.html"), "utf8");
  verifica("uma página numa pasta acha as coisas da raiz", ajuda.includes('src="../recursos/a.png"'), ajuda);
  verifica("e a ponte", ajuda.includes('src="../ab-runtime/bridge.js"'));
  verifica("acertar duas vezes dá o mesmo número de pontes", contarPontes(acertarPagina(ajuda, "a/b.html")) === 1);

  const aberto = join(obra, "do-zip");
  mkdirSync(aberto);
  execFileSync(TAR, ["-xf", feito.zip, "-C", aberto]);
  const iguais = exportados.every((nome) => readFileSync(join(site, nome)).equals(readFileSync(join(aberto, nome))));
  verifica("o .zip abre e tem o mesmo que a pasta", iguais && ficheirosDe(aberto).length === exportados.length);

  await provarQueJoga("numa subpasta", join(obra, "alojamento"), "um/jogo/");
  await provarQueJoga("na raiz de um site", site, "");
  await provarDoisCliques(site);
  verifica("por cima de outra exportação, pode", existsSync((await exportarHtml(pasta, site)).zip));
}

/** Uma página que já diz onde está uma biblioteca não o pode perder. */
function provarMapaDaPagina() {
  const mapaDe = (texto) => {
    const mapas = [...texto.matchAll(/<script type="importmap">(.*?)<\/script>/g)];
    return { quantos: mapas.length, ...JSON.parse(mapas[0][1]) };
  };
  const versoes = new Map([
    ["libs/tres.js", "aaaaaaaa"],
    ["jogo.js", "bbbbbbbb"],
  ]);
  const imports = { tres: "/libs/tres.js", fora: "https://exemplo.pt/x.js", "/a/": "/libs/" };
  const pagina = `<head><script type="importmap">${JSON.stringify({ imports })}</script></head>`;
  const mapa = mapaDe(acertarPagina(pagina, "paginas/ver.html", versoes));
  const certos =
    mapa.quantos === 1 &&
    mapa.imports.tres === "../libs/tres.js?v=aaaaaaaa" &&
    mapa.imports.fora === "https://exemplo.pt/x.js" &&
    mapa.imports["../a/"] === "../libs/" &&
    mapa.imports["../jogo.js"] === "../jogo.js?v=bbbbbbbb";
  verifica("o importmap da página junta-se ao da exportação", certos, mapa);
  verifica("sem versões, o da página também fica", mapaDe(acertarPagina(pagina, "ver.html")).imports.tres === "./libs/tres.js");
}

/** @param {string} pagina */
const contarPontes = (pagina) => [...pagina.matchAll(/<script src="[^"]*ab-runtime\/bridge\.js"/g)].length;

await correrPartes({ mapa: provarMapaDaPagina, exportar: provarExportacao });
