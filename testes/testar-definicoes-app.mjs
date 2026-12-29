// No editor, com uma app de gestão: o ícone, a janela e as permissões, e o painel das bases de dados.
//   node testes/testar-definicoes-app.mjs [pasta para as imagens]
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const obra = mkdtempSync(join(tmpdir(), "oficina-definicoes-"));
process.env.OFICINA_CASA = join(obra, "casa");
process.env.OFICINA_BASES_EM_TESTE = "1";
mkdirSync(process.env.OFICINA_CASA);
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const { clicar, escrever } = await import("../programa/nucleo/ver-pagina.mjs");
const { criar } = await import("../programa/nucleo/projetos.mjs");
const fotos = process.argv[2] ?? null;

let certos = 0;
let falhas = 0;
/** @param {string} nome @param {boolean} certo @param {unknown} [visto] */
function ve(nome, certo, visto = "") {
  certo ? certos++ : falhas++;
  console.log(
    `${certo ? "  certo" : "FALHOU "}  ${nome}${certo ? "" : "  " + JSON.stringify(visto)?.slice(0, 600)}`,
  );
}

const pasta = join(obra, "loja");
const projeto = criar({ tipo: "app-gestao", nome: "Loja da Ana", pasta });
const lerApp = () => JSON.parse(readFileSync(join(pasta, "app.json"), "utf8"));
const comNativo = { ...lerApp(), permissions: ["sqlite", "native"], native: ["motor"] };
writeFileSync(join(pasta, "app.json"), JSON.stringify(comNativo, null, 2));

const servidor = await criarServidor({});
const app = await abrir(servidor.enderecoDoJogo(projeto) + "index.html", {
  largura: 900,
  altura: 700,
});
await app.ate("!!document.querySelector('.inicio')");
await clicar(app, "Usar exemplos");
await app.ate("document.querySelectorAll('tbody td').length > 5");
await app.fechar();

const editor = await abrir(`${servidor.url}#${projeto.id}`, { largura: 1360, altura: 860 });
const foto = async (nome) =>
  fotos && writeFileSync(join(fotos, nome + ".png"), await editor.imagem());
const ate = (codigo) => editor.ate(codigo, 8000);
const abrirMenu = async (menu, opcao) => {
  await clicar(editor, menu);
  await pausa(150);
  await clicar(editor, opcao);
};

try {
  console.log("\nÍcone, janela e permissões");
  await ate("[...document.querySelectorAll('button')].some((b) => b.innerText.trim() === 'Projeto')");
  await abrirMenu("Projeto", "Ícone, janela e permissões");
  ve("a janela abre", !!(await ate("!!document.querySelector('dialog [name=permissao-camera]')")));
  await foto("definicoes-1");
  const sqlite = "document.querySelector('[name=permissao-sqlite]').checked";
  ve("mostra as permissões que já tem", await editor.avaliar(sqlite));
  await clicar(editor, "Câmara");
  await clicar(editor, "Lembrar a janela");
  await escrever(editor, { campo: "Telemóvel virado", texto: "Sempre ao alto" });
  await escrever(editor, { campo: "Cor ao abrir", texto: "#102030" });
  await escrever(editor, { campo: "Largura da janela", texto: "50" });
  await clicar(editor, "Guardar");
  await pausa(200);
  ve("uma janela pequena demais não se guarda", lerApp().orientation === undefined);
  await escrever(editor, { campo: "Largura da janela", texto: "900" });
  // uma imagem deitada, posta no campo como se tivesse sido escolhida
  await editor.avaliar(`(async () => {
    const tela = Object.assign(document.createElement("canvas"), { width: 300, height: 100 });
    tela.getContext("2d").fillRect(0, 0, 300, 100);
    const imagem = await new Promise((pronto) => tela.toBlob(pronto));
    const lista = new DataTransfer();
    lista.items.add(new File([imagem], "logo.png", { type: "image/png" }));
    const campo = document.querySelector("dialog input[type=file]");
    campo.files = lista.files;
    campo.dispatchEvent(new Event("change"));
  })()`);
  await ate("document.querySelector('dialog').innerText.includes('Fica gravado quando')");
  ve("o ícone só se grava ao guardar", !existsSync(join(pasta, "icon.png")));
  await foto("definicoes-2");
  await clicar(editor, "Guardar");
  await ate("!document.querySelector('dialog')");
  await pausa(500);
  const guardado = lerApp();
  const permissoes = guardado.permissions.join();
  ve("guarda as permissões", permissoes === "sqlite,camera,native", permissoes);
  ve("o que a janela não mostra fica igual", guardado.native?.[0] === "motor", guardado);
  ve("guarda a orientação e a cor", guardado.orientation === "portrait", guardado);
  ve("e a cor", guardado.background_color === "#102030", guardado.background_color);
  ve("e a janela", guardado.window.width === 900 && guardado.window.height === 760, guardado);
  ve("e não lembrar a janela", guardado.remember_window === false, guardado);
  ve("o que vem ligado não se escreve", !("single_instance" in guardado), guardado);
  const icone = readFileSync(join(pasta, "icon.png"));
  const medidas = [icone.readUInt32BE(16), icone.readUInt32BE(20)].join("x");
  ve("o ícone fica um PNG de 512x512", medidas === "512x512", medidas);

  console.log("\nBases de dados");
  await abrirMenu("Abrir", "Bases de dados");
  await ate("document.querySelector('dialog')?.innerText.includes('artigos')");
  const texto = await editor.avaliar("document.querySelector('dialog').innerText");
  ve("mostra as tabelas e as linhas", /artigos\s*5 linhas/.test(texto), texto);
  await foto("definicoes-3");
  await clicar(editor, "Fechar");
  const erros = editor.consola.filter((aviso) => aviso.tipo === "erro");
  ve("0 erros na consola do editor", erros.length === 0, erros);
} catch (erro) {
  await foto("definicoes-falhou");
  ve("chegou ao fim", false, erro.message);
}

await editor.fechar();
fechar();
servidor.parar();
await pausa(1200);
rmSync(obra, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
console.log(`\n${certos} certos, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);
