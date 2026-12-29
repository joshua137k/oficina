// O motor não se copia para os projetos: um projeto sem motor/ joga, vê-se no editor, verifica-se, compila e exporta.
// Um projeto que ainda tenha a sua cópia usa-a, e só deixa de a ter se ninguém mexeu nela.
//   node testes/testar-motor-partilhado.mjs
import { execFileSync, spawn } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { get } from "node:http";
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
  projeto,
  semErros,
  servidor,
  verifica,
} from "./jogo-de-prova.mjs";
import * as M from "../motores/GameEngine/ferramentas/partilhado.mjs";
import { passar } from "../motores/GameEngine/ferramentas/passar.mjs";
import { servir } from "../motores/GameEngine/ferramentas/servir.mjs";
import { CASA } from "../programa/nucleo/caminhos.mjs";
import * as P from "../programa/nucleo/projetos.mjs";
import { dentroDe, exportarProjeto } from "../programa/nucleo/exportar.mjs";
import { mudarFicheiro } from "../programa/nucleo/referencias.mjs";
import { hashDe, modulo } from "../programa/nucleo/rust.mjs";
import { podeSair } from "../programa/nucleo/rede.mjs";
import { verificarProjeto } from "../programa/nucleo/verificar.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const MOTOR_MJS = join(AQUI, "../motores/GameEngine/ferramentas/motor.mjs");
const obra = dirname(pasta);

/** @param {string} onde @param {string} caminho @param {string} texto */
function escrever(onde, caminho, texto) {
  mkdirSync(dirname(join(onde, caminho)), { recursive: true });
  writeFileSync(join(onde, caminho), texto);
}
/** @param {string} onde @param {string} caminho */
const lerJson = (onde, caminho) => JSON.parse(readFileSync(join(onde, caminho), "utf8"));
/** Os ficheiros de um projeto que são do motor. @param {string} onde */
const doMotor = (onde) =>
  M.ficheirosDe(onde, (nome) => nome !== "dist").filter(
    (caminho) => /^(motor|backoffice)\//.test(caminho) && caminho !== "backoffice/src/jogo.rs",
  );
/** O erro de uma função, ou "" se não falhou. @param {() => any} fazer */
async function erroDe(fazer) {
  try {
    await fazer();
    return "";
  } catch (erro) {
    return erro.message;
  }
}
/** @param {...string} argumentos */
const motorMjs = (...argumentos) =>
  execFileSync(process.execPath, [MOTOR_MJS, ...argumentos], { encoding: "utf8" });

/** Um projeto novo, de qualquer tipo, só tem o que é dele. */
function provarProjetosNovos() {
  for (const tipo of ["jogo", "jogo-2d", "jogo-3d"]) {
    const p = tipo === "jogo" ? projeto : P.criar({ tipo, nome: tipo, pasta: join(obra, tipo) });
    const nota = lerJson(p.pasta, "motor.json");
    const fisica = tipo === "jogo-2d" ? "fisica2d" : "fisica3d";
    verifica(`${tipo}: nasce sem nada do motor`, doMotor(p.pasta).length === 0, doMotor(p.pasta));
    verifica(`${tipo}: diz a física que usa`, nota.rust.join() === fisica, nota);
    verifica(`${tipo}: anota a versão do motor`, nota.versao === M.versaoDoMotor(), nota);
  }
}

/** Jogar, a vista do editor, os nós do projeto, a física e os módulos grandes. */
async function provarQueJoga() {
  escrever(
    pasta,
    "nos/pedra.js",
    `// Uma pedra que cai: um nó deste jogo.
import { CorpoDinamico, P, registarTipo } from "../motor/cena/index.js";
class Pedra extends CorpoDinamico {
  static descricao = "Uma pedra deste jogo";
  static props = { dureza: P.numero(3) };
}
registarTipo("Pedra", Pedra);
`,
  );
  escrever(pasta, "som.js", 'export * from "./motor/audio3d/index.js";\n');
  const config = lerJson(pasta, "projeto.json");
  config.modulos = [...(config.modulos ?? []), "nos/pedra.js"];
  escrever(pasta, "projeto.json", JSON.stringify(config, null, 2));
  const chao = criarNo("CorpoFixo", "Chao", {
    forma: "caixa",
    tamanho: [20, 1, 20],
    pos: [0, -0.5, 0],
  });
  const pedra = criarNo("Pedra", "Pedra", { pos: [0, 5, 0], dureza: 7 });
  escreverCenas({ cai: [criarNo("Camara", "Camara", { pos: [0, 3, 12] }), chao, pedra] });

  const visto = await verificarProjeto(projeto);
  verifica("verificar: sem erros, e conhece os nós do projeto", visto.erros.length === 0, visto);

  const pagina = await abrirCena("cai");
  await pagina.ate("no('Pedra').mundo?.[13] < 2 || no('Pedra').pos[1] < 2", 8000);
  const cena = await pagina.avaliar(
    "({ y: no('Pedra').pos[1], dureza: no('Pedra').dureza, modulo: performance.getEntriesByType('resource').some((r) => /motor.cena.index\\.js/.test(r.name)) })",
  );
  verifica("jogar: a física corre e a pedra cai", cena.y < 2 && cena.y > -1, cena);
  verifica("jogar: o nó do projeto tem a sua propriedade", cena.dureza === 7, cena);
  const som = await pagina.avaliar(
    "import(new URL('./som.js', document.baseURI)).then((m) => Object.keys(m).length)",
  );
  verifica("jogar: os módulos grandes também se importam", som > 0, som);
  semErros(pagina, "jogar");
  await pagina.fechar();

  const vista = await abrir(servidor.enderecoDaVista(projeto));
  verifica("a vista do editor abre", await vista.ate("!!window.__motor", 20000), vista.consola);
  semErros(vista, "a vista do editor");
  await vista.fechar();
}

/** Quem pede um ficheiro do motor só recebe o que é do motor. */
async function provarCaminhos() {
  // o Node não conhece os nomes «x.localhost», e o fetch arrumaria os «..»: pede-se à mão
  const base = new URL(servidor.enderecoDoJogo(projeto));
  const raiz = base.pathname.replace(/[^/]*$/, "");
  const pedir = (caminho) =>
    new Promise((ok, mal) => {
      const alvo = {
        host: "127.0.0.1",
        port: base.port,
        path: raiz + caminho,
        headers: { host: base.host },
      };
      get(alvo, (resposta) => ok(resposta.resume().statusCode)).on("error", mal);
    });
  verifica("o motor vem da Oficina", (await pedir("motor/index.js")) === 200);
  verifica("o que o motor não tem não existe", (await pedir("motor/nada.js")) === 404);
  for (const mau of [
    "motor/../ferramentas/motor.mjs",
    "motor/%2e%2e/ferramentas/motor.mjs",
    "motor/..%5cferramentas%5cmotor.mjs",
  ])
    verifica(`não se sai do motor: ${mau}`, (await pedir(mau)) >= 400);
  const ficheiro = (caminho) => podeSair(projeto, caminho, P.resolver(projeto, caminho));
  verifica("na rede: o motor pode sair", ficheiro("motor/index.js"));
  verifica("na rede: o motor.json fica", !podeSair(projeto, "app.json/../motor.json", "x"));
  const escreve = await erroDe(() => P.gravar(projeto, "motor/index.js", "x"));
  verifica("ninguém escreve no motor pelo projeto", /motor/.test(escreve), escreve);

  escrever(pasta, "guioes/a.js", 'import { Guiao } from "../motor/cena/index.js";\n');
  const { avisos } = mudarFicheiro(projeto, "guioes/a.js", "guioes/b/a.js");
  verifica(
    "mudar um guião de pasta avisa do motor",
    avisos[0]?.para === "../../motor/cena/index.js",
    avisos,
  );
  rmSync(join(pasta, "guioes/b"), { recursive: true });
}

/** O Rust junta-se em memória, e dá o mesmo que dava a pasta com tudo. */
async function provarRust() {
  const completo = join(obra, "completo");
  M.montar(pasta, completo);
  const junto = hashDe(M.rustDoProjeto(pasta), "backoffice");
  verifica(
    "o Rust junto é igual ao de um projeto completo",
    junto === hashDe(join(completo, "backoffice"), "backoffice"),
  );
  const antes = lerJson(pasta, "motor.json");
  P.escolherFisica(projeto, "real");
  verifica("mudar a física muda só o motor.json", doMotor(pasta).length === 0, doMotor(pasta));
  verifica(
    "a física real fica escolhida",
    lerJson(pasta, "motor.json").rust.join() === "fisicareal",
  );
  const real = M.rustDoProjeto(pasta);
  verifica("e o Rust dela vai junto", real.has("fisica-real/Cargo.toml"));
  verifica(
    "a física real compila",
    existsSync(join(await modulo(real, "backoffice"), "backoffice_bg.wasm")),
  );
  P.escolherFisica(projeto, "jogo");
  verifica("e volta atrás", lerJson(pasta, "motor.json").rust.join() === antes.rust.join());
}

/** Um projeto com a pasta motor/ mas sem o Rust dela: o JavaScript é o dele, e o Rust o da Oficina. */
function provarSoComMotor() {
  const lugar = join(obra, "so-motor");
  const p = P.criar({ tipo: "jogo", nome: "so-motor", pasta: lugar });
  M.copiarMotor(lugar, []);
  const rust = M.usaRustDaOficina(lugar) && M.rustDoProjeto(lugar).has("src/fisica3d.rs");
  verifica("com motor/ e sem o Rust, o Rust vem da Oficina", rust && P.descrever(lugar).rust);
  M.montar(lugar, join(obra, "so-motor-completo"));
  verifica(
    "e monta-se completo",
    existsSync(join(obra, "so-motor-completo/backoffice/Cargo.toml")),
  );
  passar(p.pasta);
  verifica(
    "a passagem não perde a física",
    lerJson(lugar, "motor.json").rust.join() === "fisica3d",
  );
}

/** No Node, o código do projeto importa o motor que ele não tem. */
function provarNoNode() {
  escrever(
    pasta,
    "ensaio.mjs",
    'import { TIPOS } from "./motor/cena/index.js";\nconsole.log(TIPOS ? "tem o motor" : "");\n',
  );
  const texto = motorMjs("correr", join(pasta, "ensaio.mjs"));
  verifica(
    "motor.mjs correr: um ensaio do projeto acha o motor",
    texto.includes("tem o motor"),
    texto,
  );
  rmSync(join(pasta, "ensaio.mjs"));
}

/** O projeto anota a versão com que foi visto, e avisa quando ela muda. */
function provarVersao() {
  verifica("com a versão de agora não há aviso", P.avisoDoMotor(projeto) === "");
  const nota = lerJson(pasta, "motor.json");
  escrever(pasta, "motor.json", JSON.stringify({ ...nota, versao: "000000000000" }));
  const estado = P.estadoDoMotor(projeto);
  verifica(
    "com outra versão, diz que mudou",
    estado.mudou && estado.antes === "000000000000",
    estado,
  );
  verifica("e avisa", P.avisoDoMotor(projeto).length > 0);
  P.atualizarMotor(projeto);
  verifica("anotar tira o aviso", P.avisoDoMotor(projeto) === "");
  verifica("e não mexe na física", lerJson(pasta, "motor.json").rust.join() === nota.rust.join());
}

/** Um projeto antigo, como eram dantes: com o motor e o Rust dele lá dentro. */
function criarAntigo(nome = "antigo") {
  const antigo = join(obra, nome);
  P.criar({ tipo: "jogo", nome, pasta: antigo });
  appendFileSync(join(antigo, "backoffice/src/jogo.rs"), "// isto é meu\n");
  M.copiarMotor(antigo, []);
  M.escreverRust(M.juntarRust(antigo, ["fisicareal"]), join(antigo, "backoffice"));
  rmSync(join(antigo, "motor.json"));
  return antigo;
}

/** A passagem: recusa quando há mudanças à mão, e fora isso não perde nada. */
async function provarPassagem() {
  const antigo = criarAntigo();
  const p = P.juntarPasta(antigo);
  const estado = P.estadoDoMotor(p);
  verifica("com cópia, usa a dele", estado.proprio && !M.usaMotorDaOficina(antigo), estado);
  verifica("resolver dá o ficheiro da cópia", P.resolver(p, "motor/index.js").startsWith(antigo));

  const alvo = join(antigo, "motor/cena/arvore.js");
  const era = readFileSync(existsSync(alvo) ? alvo : join(antigo, "motor/index.js"));
  const mudado = existsSync(alvo) ? "motor/cena/arvore.js" : "motor/index.js";
  appendFileSync(join(antigo, mudado), "\n// mudei isto à mão\n");
  escrever(antigo, "motor/meu.js", "export const meu = 1;\n");
  const tudo = () => M.ficheirosDe(antigo).join("\n");
  const antes = tudo();
  const recusa = passar(antigo);
  verifica("recusa com ficheiros mudados à mão", !recusa.feito, recusa.texto);
  verifica("diz qual foi mudado", recusa.visto.mudado.join() === mudado, recusa.visto.mudado);
  verifica(
    "e o que só existe no projeto",
    recusa.visto.so.join() === "motor/meu.js",
    recusa.visto.so,
  );
  verifica("mostra a linha mudada", recusa.texto.includes("mudei isto à mão"));
  verifica("recusar não muda nada", tudo() === antes);

  writeFileSync(join(antigo, mudado), era);
  rmSync(join(antigo, "motor/meu.js"));
  const ver = passar(antigo, { experimentar: true });
  verifica("«ver» não muda nada", !ver.feito && existsSync(join(antigo, "motor/index.js")));
  const feito = passar(antigo);
  verifica("sem mudanças à mão, passa", feito.feito, feito.texto);
  verifica("e não fica nada do motor", doMotor(antigo).length === 0, doMotor(antigo));
  const rust = readFileSync(join(antigo, "backoffice/src/jogo.rs"), "utf8");
  verifica("o jogo.rs fica como estava", rust.endsWith("// isto é meu\n"));
  verifica("a escolha da física fica", lerJson(antigo, "motor.json").rust.join() === "fisicareal");
  const lixo = readdirSync(join(CASA, "lixo")).find((nome) => nome.includes("antigo"));
  verifica(
    "a cópia está no lixo, não foi apagada",
    !!lixo && M.ficheirosDe(join(CASA, "lixo", lixo)).length > 150,
    lixo,
  );
  const outraVez = await erroDe(() => passar(antigo));
  verifica("passar outra vez diz que já está", /já usa/.test(outraVez), outraVez);
}

/** Um projeto completo corre sem a Oficina: outro processo, sem o motor por perto. */
async function provarExportacao() {
  const antes = M.ficheirosDe(pasta).join("\n");
  const destino = join(obra, "exportado");
  const feito = await exportarProjeto(pasta, destino);
  verifica("exportar compila o Rust", feito.corre, feito.texto);
  verifica("exportar não muda o projeto", M.ficheirosDe(pasta).join("\n") === antes);
  for (const caminho of ["motor/index.js", "backoffice/Cargo.toml", "correr.mjs", "motor.json"])
    verifica(`o projeto completo tem ${caminho}`, existsSync(join(destino, caminho)));
  verifica("leva o módulo que o código usa", existsSync(join(destino, "motor/audio3d/index.js")));
  verifica("e não o que ninguém usa", !existsSync(join(destino, "motor/vida")));

  const cheia = join(obra, "cheia");
  escrever(cheia, "importante.txt", "x");
  verifica(
    "recusa uma pasta com coisas",
    /já tem coisas/.test(await erroDe(() => exportarProjeto(pasta, cheia))),
  );
  verifica("e não toca nela", existsSync(join(cheia, "importante.txt")));
  verifica(
    "recusa escrever em cima do projeto",
    !!(await erroDe(() => exportarProjeto(pasta, pasta))),
  );
  verifica("recusa a pasta que o contém", !!(await erroDe(() => exportarProjeto(pasta, obra))));
  const fora = ["Z:\\saida", "C:\\jogos\\meu-2", "C:\\jogos"].map((lugar) =>
    dentroDe("C:\\jogos\\meu", lugar),
  );
  if (process.platform === "win32")
    verifica(
      "outro disco e a pasta ao lado são de fora",
      fora.every((um) => um === null),
      fora,
    );
  verifica("por cima de outra exportação, pode", (await exportarProjeto(pasta, destino)).corre);

  const processo = spawn(process.execPath, ["correr.mjs", "--porta", "0", "--sem-abrir"], {
    cwd: destino,
    env: { SystemRoot: process.env.SystemRoot },
  });
  const [linha] = await new Promise((ok) =>
    processo.stdout.once("data", (d) => ok(String(d).match(/http\S+/))),
  );
  const pagina = await abrir(`${linha}?cena=cenas/cai.cena.json`);
  await pagina.ate("window.__arvore?.cena?.obter('Pedra')?.pos[1] < 2", 20000);
  const y = await pagina.avaliar("__arvore.cena.obter('Pedra').pos[1]");
  verifica("node correr.mjs: o jogo corre sozinho, com física", y < 2 && y > -1, y);
  semErros(pagina, "o projeto exportado");
  await pagina.fechar();
  processo.kill();
}

/** O caminho de quem compila fora da Oficina, e de quem só quer ver um projeto. */
async function provarMontarEServir() {
  const destino = join(obra, "montado");
  motorMjs("montar", pasta, destino);
  const app = lerJson(destino, "app.json");
  verifica(
    "motor.mjs montar: uma pasta completa",
    existsSync(join(destino, "motor/index.js")) && !!app.name,
  );
  const copia = join(obra, "montado-2");
  cpSync(destino, copia, { recursive: true });
  M.montar(copia, join(obra, "montado-3"));
  verifica(
    "um projeto completo monta-se com a cópia dele",
    existsSync(join(obra, "montado-3/motor/index.js")),
  );

  const aberto = await servir({ pasta, motor: M.MOTOR, porta: 0 });
  const estado = async (caminho) => (await fetch(aberto.endereco + caminho)).status;
  verifica("motor.mjs servir: dá o motor da Oficina", (await estado("motor/index.js")) === 200);
  verifica("e não sai das pastas", (await estado("motor/..%2f..%2fREADME.md")) === 404);
  aberto.parar();
}

/** O mesmo, feito por uma pessoa: o aviso ao abrir, o menu Projeto e o botão de exportar. */
async function provarNoEditor() {
  const p = P.juntarPasta(criarAntigo("do-editor"));
  appendFileSync(join(p.pasta, "motor/index.js"), "\n// mudei isto à mão\n");
  const editor = await abrir(`${servidor.url}#${p.id}`, {
    largura: 1440,
    altura: 900,
    quadros: true,
  });
  const js = (codigo) => editor.avaliar(codigo);
  const texto = (onde) =>
    js(`[...document.querySelectorAll("${onde}")].map((e) => e.innerText).join(" | ")`);
  const carregar = (nome, onde = "body") =>
    js(`(() => {
      const botoes = [...document.querySelectorAll("${onde} button")];
      const botao = botoes.filter((b) => b.innerText.trim().startsWith("${nome}")).at(-1);
      botao?.click();
      return !!botao;
    })()`);
  const pronto = () =>
    editor.ate("window.__oficina?.E.vista?.estatisticas().then((e) => e.nos > 20)", 40000);
  await pronto();
  verifica(
    "editor: avisa que o projeto tem cópia",
    (await texto("body")).includes("cópia do motor"),
  );

  await carregar("Projeto", ".topo");
  await editor.ate("document.body.innerText.includes('Usar o motor da Oficina')", 3000);
  verifica("editor: o menu oferece o motor da Oficina", await carregar("Usar o motor da Oficina"));
  await editor.ate("!!document.querySelector('dialog .registo')", 20000);
  const janela = await texto("dialog");
  verifica("editor: a janela mostra o que foi mudado", janela.includes("mudei isto à mão"), janela);
  verifica(
    "editor: e pede para passar mesmo assim",
    await carregar("Passar mesmo assim", "dialog"),
  );
  await editor.ate("window.__oficina?.E.p?.motor?.proprio === false", 30000);
  verifica("editor: o projeto deixa de ter cópia", !existsSync(join(p.pasta, "motor")));
  verifica("editor: e a vista volta a abrir", await pronto());

  await carregar("Exportar");
  await editor.ate(
    "document.querySelector('dialog')?.innerText.includes('Projeto completo')",
    5000,
  );
  await carregar("Projeto completo", "dialog");
  const saiu = await editor.ate(
    "document.querySelector('dialog')?.innerText.includes('node correr.mjs')",
    300000,
  );
  verifica("editor: exporta e diz como se corre", saiu, await texto("dialog"));
  verifica(
    "editor: na pasta dist do projeto",
    existsSync(join(p.pasta, "dist/projeto-completo/correr.mjs")),
  );
  await fotografar(editor, "motor-editor");
  semErros(editor, "o editor");
  await editor.fechar();
}

await correrPartes({
  "projetos novos": provarProjetosNovos,
  "jogar e ver": provarQueJoga,
  caminhos: provarCaminhos,
  rust: provarRust,
  "só com motor/": provarSoComMotor,
  "no Node": provarNoNode,
  versão: provarVersao,
  passagem: provarPassagem,
  exportação: provarExportacao,
  "montar e servir": provarMontarEServir,
  "no editor": provarNoEditor,
});
