// O modelo «App de gestão», usado como uma pessoa: criar, enganar-se, registar entradas e saídas, procurar, arquivar.
//   node testes/testar-app-gestao.mjs
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const obra = mkdtempSync(join(tmpdir(), "oficina-gestao-"));
process.env.OFICINA_CASA = join(obra, "casa");
process.env.OFICINA_BASES_EM_TESTE = "1";
mkdirSync(process.env.OFICINA_CASA);
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const { clicar, escrever } = await import("../programa/nucleo/ver-pagina.mjs");
const { criar } = await import("../programa/nucleo/projetos.mjs");
const { verificarProjeto } = await import("../programa/nucleo/verificar.mjs");

let certos = 0;
let falhas = 0;
/** @param {string} nome @param {boolean} certo @param {unknown} [visto] */
function ve(nome, certo, visto = "") {
  certo ? certos++ : falhas++;
  console.log(
    `${certo ? "  certo" : "FALHOU "}  ${nome}${certo ? "" : "  " + JSON.stringify(visto)?.slice(0, 600)}`,
  );
}
const falha = (promessa) =>
  promessa.then(
    () => "",
    (erro) => erro.message,
  );

const pasta = join(obra, "loja");
const projeto = criar({ tipo: "app-gestao", nome: "Loja da Ana", pasta });

console.log("\nAs regras dos campos, sem página");
{
  const { erroNoTexto, textoDoValor, valorDoTexto } = await import(
    pathToFileURL(join(pasta, "pecas", "validar.js")).href
  );
  const casos = [
    ["12,5", "euros", 1250],
    ["0,29", "euros", 29],
    ["1.10", "euros", 110],
    ["1,999", "euros", null],
    ["-3", "euros", null],
    ["3,5", "inteiro", null],
    ["31/02/2026", "data", null],
    ["5/1/2026", "data", "2026-01-05"],
    ["ana@loja", "email", null],
  ];
  for (const [texto, aceita, certo] of casos)
    ve(`«${texto}» como ${aceita}: ${certo}`, valorDoTexto(texto, aceita) === certo);
  ve("os euros voltam ao campo como se escrevem", textoDoValor(1250, "euros") === "12,50");
  ve("um campo opcional vazio está bem", erroNoTexto("", { aceita: "euros" }) === "");
  ve("um limite diz qual é", erroNoTexto("0", { aceita: "inteiro", menor: 1 }) === "O mínimo é 1.");
}

const servidor = await criarServidor({});
const endereco = servidor.enderecoDoJogo(projeto) + "index.html";
const pagina = await abrir(endereco, { largura: 1200, altura: 760 });
const ecra = () => pagina.avaliar("document.querySelector('#ecra').innerText");
const ate = (codigo) => pagina.ate(codigo, 6000);
const ateLer = (texto) =>
  ate(`document.body.innerText.toLowerCase().includes(${JSON.stringify(texto.toLowerCase())})`);
const primeiraColuna = () =>
  pagina.avaliar("[...document.querySelectorAll('tbody td:first-child')].map((c) => c.innerText)");

console.log("\nCriar um artigo");
{
  ve("abre sem artigos", !!(await ateLer("Ainda não há artigos")));
  await clicar(pagina, "Novo artigo");
  await ateLer("Referência");
  await clicar(pagina, "Criar artigo");
  const erros = "[...document.querySelectorAll('.campo .erro:not([hidden])')].length";
  ve("vazio não se guarda, e diz o que falta", (await pagina.avaliar(erros)) === 3);
  const foco = await pagina.avaliar("document.activeElement.name");
  ve("leva ao primeiro campo errado", foco === "nome", foco);
  await escrever(pagina, { campo: "Nome", texto: "Café <b>moído</b>" });
  await escrever(pagina, { campo: "Referência", texto: "CAF-1" });
  await escrever(pagina, { campo: "Preço", texto: "doze" });
  await clicar(pagina, "Criar artigo");
  ve("um preço que não é preço", !!(await ateLer("Escreve um valor em euros")));
  await escrever(pagina, { campo: "Preço", texto: "12,90" });
  await escrever(pagina, { campo: "Avisar quando", texto: "3" });
  await clicar(pagina, "Criar artigo");
  ve("criado, abre a ficha", !!(await ateLer("Artigo criado")));
  const html = await pagina.avaliar("document.querySelector('h1').innerHTML");
  ve("o que se escreve nunca vira HTML", html === "Café &lt;b&gt;moído&lt;/b&gt;", html);
}

console.log("\nO stock");
{
  const quantidade = () =>
    pagina.avaliar("document.querySelector('.quantidade strong')?.innerText");
  const registar = async (tipo, quantos) => {
    await escrever(pagina, { campo: "O que aconteceu", texto: tipo });
    await escrever(pagina, { campo: "Quantos", texto: String(quantos) });
    await clicar(pagina, "Registar");
    await pausa(350);
  };
  await registar("Entrou", 10);
  ve("entram 10", (await quantidade()) === "10", await quantidade());
  await registar("Saiu", 4);
  ve("saem 4", (await quantidade()) === "6", await quantidade());
  await registar("Saiu", 7);
  ve("não saem mais do que há", !!(await ateLer("Não há tantos em stock")));
  await pagina.avaliar("location.reload()");
  await pausa(300);
  await ateLer("Movimentos");
  await ate("!!document.querySelector('.quantidade')");
  ve("fechar e abrir: continua 6", (await quantidade()) === "6", await quantidade());
  const texto = await ecra();
  ve("o histórico tem os dois", texto.includes("+10") && texto.includes("−4"), texto);
}

console.log("\nNão perder o que se escreveu");
{
  await escrever(pagina, { campo: "Nome", texto: "Outro nome" });
  await clicar(pagina, "Movimentos");
  ve("pergunta antes de sair", !!(await ateLer("Sair sem guardar?")));
  const tapado = await falha(clicar(pagina, "Registar"));
  ve("com a pergunta aberta, o resto não se usa", /não encontrei/.test(tapado), tapado);
  const parecido = await falha(clicar(pagina, "Guardar"));
  ve("«Guardar» não acerta em «Sair sem guardar»", /não encontrei/.test(parecido), parecido);
  await clicar(pagina, "Cancelar");
  await pausa(200);
  const nome = await pagina.avaliar("document.querySelector('[name=nome]').value");
  ve("cancelar deixa tudo como estava", nome === "Outro nome", nome);
  await clicar(pagina, "Guardar");
  ve("guardar", !!(await ate("document.querySelector('h1').innerText === 'Outro nome'")));
  await clicar(pagina, "Definições");
  ve("e já não pergunta", !!(await ate("document.querySelector('h1').innerText === 'Definições'")));
}

console.log("\nReferências, lista e arquivo");
{
  await pagina.avaliar("location.hash = '#/artigos/novo'");
  await ateLer("Criar artigo");
  await escrever(pagina, { campo: "Nome", texto: "Água 1,5 l" });
  await escrever(pagina, { campo: "Referência", texto: "caf-1" });
  await escrever(pagina, { campo: "Preço", texto: "0,60" });
  await clicar(pagina, "Criar artigo");
  ve("uma referência repetida é recusada no campo dela", !!(await ateLer("Já há um artigo com")));
  await escrever(pagina, { campo: "Referência", texto: "AGU-15" });
  await clicar(pagina, "Criar artigo");
  await ateLer("Artigo criado");
  await pagina.avaliar("history.back()");
  await pausa(300);
  await pagina.avaliar("location.hash = '#/artigos'");
  await ate("document.querySelectorAll('tbody td').length > 5");
  ve("ordena com acentos", (await primeiraColuna()).join() === "Água 1,5 l,Outro nome");
  await clicar(pagina, "Artigo ↑").catch(() => clicar(pagina, "th button"));
  ve("carregar no título inverte", (await primeiraColuna())[0] === "Outro nome");
  await escrever(pagina, { campo: "Procurar", texto: "agua" });
  ve("procurar sem acentos", (await primeiraColuna()).join() === "Água 1,5 l");
  await escrever(pagina, { campo: "Procurar", texto: "" });
  await clicar(pagina, "Só os que estão a acabar");
  ve("só os que acabam", (await primeiraColuna()).join() === "Água 1,5 l");
  ve("e a etiqueta diz que esgotou", (await ecra()).includes("Esgotado"));
  await clicar(pagina, "Água 1,5 l");
  await ateLer("Arquivar");
  await clicar(pagina, "Arquivar");
  await ateLer("Sai da lista");
  await clicar(pagina, "Arquivar");
  await ateLer("Artigo arquivado");
  ve("arquivado sai da lista", (await primeiraColuna()).join() === "Outro nome");
}

console.log("\nExportar");
{
  await clicar(pagina, "Definições");
  await ateLer("Exportar artigos");
  await pagina.avaliar("AppBridge.saveFileAs = async () => null; document.querySelector('#avisos').replaceChildren(); 1");
  await clicar(pagina, "Exportar artigos");
  await pausa(300);
  const aviso = await pagina.avaliar("document.querySelector('#avisos').innerText");
  ve("cancelar não diz que exportou", aviso === "", aviso);
  await pagina.avaliar(
    "AppBridge.saveFileAs = async (nome, texto) => ((window.exportado = texto), { name: nome }); 1",
  );
  await clicar(pagina, "Exportar artigos");
  ve("exportar avisa", !!(await ateLer("Lista de artigos exportada")));
  const [titulos, primeira] = (await pagina.avaliar("window.exportado")).split("\r\n");
  ve("com títulos, e a marca que o Excel precisa", titulos.startsWith('\ufeff"Referência";'), titulos);
  ve("e os valores certos", primeira === '"CAF-1";"Outro nome";"";"12,90";"6";"3"', primeira);
  await clicar(pagina, "Artigos");
  await ateLer("Outro nome");
}

console.log("\nTeclado, muitos artigos e a verificação");
{
  await pagina.avaliar("document.querySelector('tbody a').focus()");
  await pagina.tecla("Enter");
  ve("a tecla Enter abre a ficha", !!(await ate("!!document.querySelector('.quantidade')")));
  await pagina.avaliar(
    `AppBridge.db("dados").exec("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 20000) INSERT INTO artigos (nome, referencia, preco) SELECT 'Artigo ' || i, 'R' || i, i FROM n").catch((e) => e.message)`,
  );
  const demora = await pagina.avaliar(
    "(async () => { const t = performance.now(); location.hash = '#/artigos'; while (!document.querySelector('.filtros')) await new Promise(requestAnimationFrame); return performance.now() - t; })()",
  );
  ve(`20 mil artigos abrem em menos de 3 s (${Math.round(demora)} ms)`, demora < 3000);
  const linhas = await pagina.avaliar("document.querySelectorAll('tbody tr').length");
  ve(`só desenha as que se veem (${linhas})`, linhas < 80, linhas);
  await pagina.avaliar("document.querySelector('.tabela').scrollTop = 1e9");
  await pausa(200);
  const ultima = (await primeiraColuna()).at(-1);
  ve("rolar até ao fim mostra a última", ultima === "Outro nome", ultima);
  const erros = pagina.consola.filter((linha) => linha.tipo !== "info");
  ve("0 erros na consola", erros.length === 0, erros);
  const relatorio = await verificarProjeto(projeto);
  ve("o verificador da Oficina não se queixa", !relatorio.erros?.length, relatorio);
}

await pagina.fechar();
fechar();
servidor.parar();
await pausa(1200);
rmSync(obra, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
console.log(`\n${certos} certos, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);
