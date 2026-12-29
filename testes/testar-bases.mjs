// AppBridge.db() em «Correr»: o mesmo contrato das apps compiladas, dados à parte por projeto, e SQL que não sai da pasta nem prende a Oficina.
//   node testes/testar-bases.mjs
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const obra = mkdtempSync(join(tmpdir(), "oficina-bases-"));
const CASA = join(obra, "casa");
process.env.OFICINA_CASA = CASA;
process.env.OFICINA_SEM_BROWSER = "1";
process.env.OFICINA_BASES_EM_TESTE = "1";
process.env.OFICINA_SQL_LIMITE = "3000";
mkdirSync(CASA);
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar } = await import("../programa/nucleo/ver.mjs");

let certos = 0;
let falhas = 0;
/** @param {string} nome @param {boolean} certo @param {unknown} [visto] */
function ve(nome, certo, visto = "") {
  certo ? certos++ : falhas++;
  console.log(
    `${certo ? "  certo" : "FALHOU "}  ${nome}${certo ? "" : "  " + JSON.stringify(visto)?.slice(0, 500)}`,
  );
}
const igual = (nome, visto, esperado) =>
  ve(nome, JSON.stringify(visto) === JSON.stringify(esperado), { visto, esperado });

let servidor = await criarServidor({});
const pedir = async (nome, dados) => {
  const resposta = await fetch(servidor.url + "api/" + nome, {
    method: "POST",
    body: JSON.stringify(dados ?? {}),
  });
  const corpo = await resposta.json();
  if (!resposta.ok) throw new Error(corpo.erro);
  return corpo;
};
const permitir = (projeto, permissoes) => {
  const ficheiro = join(projeto.pasta, "app.json");
  const app = JSON.parse(readFileSync(ficheiro, "utf8"));
  writeFileSync(ficheiro, JSON.stringify({ ...app, permissions: permissoes }));
};
const criarApp = async (nome) => {
  const pasta = join(obra, nome.toLowerCase());
  const projeto = { ...(await pedir("criar", { tipo: "app", nome, pasta })), pasta };
  permitir(projeto, ["sqlite"]);
  return projeto;
};
const enderecoDe = (projeto, segundo = false) => {
  const endereco = servidor.enderecoDoJogo(projeto) + "index.html";
  return segundo ? endereco.replace("//p-", "//q-") : endereco;
};
/** Corre código na página de um projeto. Um erro volta como «ERRO …». */
async function naPagina(endereco, codigo) {
  const pagina = await abrir(endereco);
  try {
    await pagina.ate("!!window.AppBridge");
    return await pagina.avaliar(
      `(async () => { const db = AppBridge.db("app"); ${codigo} })().catch((e) => "ERRO " + e.message)`,
    );
  } finally {
    await pagina.fechar();
  }
}

const loja = await criarApp("Loja");
const outra = await criarApp("Outra");

console.log("\nO contrato");
{
  const visto = await naPagina(
    enderecoDe(loja),
    `await db.exec("CREATE TABLE artigos (id INTEGER PRIMARY KEY, nome TEXT, preco REAL, quantos INTEGER, ativo INTEGER, foto BLOB)");
     const um = await db.exec("INSERT INTO artigos (nome, preco, quantos, ativo) VALUES (?, ?, ?, ?)", ["Café", 2.5, 4, true]);
     const dois = await db.exec("INSERT INTO artigos (nome, preco, quantos, ativo) VALUES (?, ?, ?, ?)", ["Açúcar", 1, 10, false]);
     const mudou = await db.exec("UPDATE artigos SET quantos = quantos + 1");
     const linhas = await db.query("SELECT nome, preco, quantos, ativo, foto FROM artigos WHERE preco * quantos > ? ORDER BY id", [11]);
     const tipos = await db.query("SELECT typeof(?) AS inteiro, typeof(?) AS real, typeof(?) AS texto, typeof(?) AS nulo", [5, 5.5, "5", null]);
     const blobs = await db.query("SELECT x'636166C3A9' AS texto, x'FF00' AS outro, 9007199254740993 AS grande");
     return { um, dois, mudou, linhas, tipos, blobs };`,
  );
  igual("INSERT diz o id e quantas mudou", [visto.um, visto.dois], [
    { changes: 1, lastId: 1 },
    { changes: 1, lastId: 2 },
  ]);
  igual("UPDATE diz quantas linhas mudou", visto.mudou?.changes, 2);
  igual("os filtros por número comparam números", visto.linhas, [
    { nome: "Café", preco: 2.5, quantos: 5, ativo: 1, foto: null },
  ]);
  igual("cada parâmetro vai com o seu tipo", visto.tipos, [
    { inteiro: "integer", real: "real", texto: "text", nulo: "null" },
  ]);
  igual("um BLOB vai como texto, ou em base64", [visto.blobs?.[0].texto, visto.blobs?.[0].outro], [
    "café",
    "/wA=",
  ]);
}

console.log("\nErros");
{
  const erro = (codigo) => naPagina(enderecoDe(loja), codigo);
  ve("um erro de SQL diz qual é", /no such table: nada/.test(await erro(`await db.query("SELECT * FROM nada")`)));
  const duas = await erro(`await db.exec("DELETE FROM artigos; DELETE FROM artigos")`);
  ve("duas instruções numa chamada: recusa", /uma instrução por chamada/.test(duas), duas);
  igual("e não correu nenhuma", await erro(`return (await db.query("SELECT count(*) AS n FROM artigos"))[0].n`), 2);
  igual(
    "um ponto e vírgula e um comentário no fim não contam",
    await erro(`return (await db.query("SELECT 1 AS n; -- fim"))[0].n`),
    1,
  );
  ve("nome de base inválido", /inválido/.test(await erro(`await AppBridge.db("../x").query("SELECT 1")`)));
  permitir(loja, []);
  const sem = await erro(`await db.query("SELECT 1")`);
  ve("sem a permissão, o erro é o da app compilada", /acrescente "sqlite" às permissões/.test(sem), sem);
  permitir(loja, ["sqlite"]);
}

console.log("\nO SQL não sai da pasta nem prende a Oficina");
{
  const alheio = join(obra, "alheio.db").replaceAll("\\", "/");
  const ataque = (sql) => naPagina(enderecoDe(loja), `await db.exec(${JSON.stringify(sql)}); return "passou"`);
  ve("ATTACH recusado", /not authorized/.test(await ataque(`ATTACH '${alheio}' AS fora`)));
  ve("VACUUM INTO recusado", /not authorized|authoriz/.test(await ataque(`VACUUM INTO '${alheio}'`)));
  ve("não criou ficheiros fora", !existsSync(alheio));
  igual("VACUUM normal funciona", await ataque("VACUUM"), "passou");
  const semFim = naPagina(
    enderecoDe(loja),
    `await db.query("WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT count(*) FROM c")`,
  );
  await new Promise((pronto) => setTimeout(pronto, 1500));
  const antes = performance.now();
  await pedir("estado");
  ve("com uma consulta sem fim, o editor responde", performance.now() - antes < 1000);
  igual(
    "e outro projeto também",
    await naPagina(enderecoDe(outra), `return (await db.query("SELECT 7 AS n"))[0].n`),
    7,
  );
  const parada = await semFim;
  ve("a consulta é parada e diz porquê", /demorou mais de 3 s/.test(parada), parada);
  igual(
    "depois disso a base continua boa",
    await naPagina(enderecoDe(loja), `return (await db.query("SELECT count(*) AS n FROM artigos"))[0].n`),
    2,
  );
}

console.log("\nQuem vê o quê");
{
  const tabelas = `return (await db.query("SELECT count(*) AS n FROM sqlite_master"))[0].n`;
  igual("outro projeto não vê estes dados", await naPagina(enderecoDe(outra), tabelas), 0);
  igual("o segundo jogador tem os seus", await naPagina(enderecoDe(loja, true), tabelas), 0);
  delete process.env.OFICINA_BASES_EM_TESTE;
  igual("uma IA a testar também", await naPagina(enderecoDe(loja), tabelas), 0);
  await naPagina(enderecoDe(loja), `await db.exec("CREATE TABLE da_ia (id)")`);
  process.env.OFICINA_BASES_EM_TESTE = "1";
  igual("e o que ela escreve não chega aos teus", await naPagina(enderecoDe(loja), tabelas), 1);
}

console.log("\nFicam guardados, e esvaziam-se com cópia");
{
  servidor.parar();
  servidor = await criarServidor({});
  const contar = `return (await db.query("SELECT count(*) AS n FROM artigos"))[0].n`;
  igual("continuam lá depois de fechar e abrir a Oficina", await naPagina(enderecoDe(loja), contar), 2);
  const [base] = await pedir("dados", { id: loja.id });
  igual("o editor vê as tabelas", [base?.nome, base?.tabelas], ["app", [{ nome: "artigos", linhas: 2 }]]);
  const semSim = await pedir("dadosDoZero", { id: loja.id }).catch((erro) => erro.message);
  ve("esvaziar pede confirmação", /confirmação/.test(semSim), semSim);
  igual("esvaziar", await pedir("dadosDoZero", { id: loja.id, confirmado: true }), []);
  const guardadas = readdirSync(join(CASA, "bases", loja.id)).filter((nome) => nome.startsWith("antes-"));
  ve("ficou uma cópia", guardadas.length === 1 && existsSync(join(CASA, "bases", loja.id, guardadas[0], "ab_app.db")));
  ve("e a app começa sem tabelas", /no such table/.test(await naPagina(enderecoDe(loja), contar)));
}

fechar();
servidor.parar();
await new Promise((pronto) => setTimeout(pronto, 1500));
rmSync(obra, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
console.log(`\n${certos} certos, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);
