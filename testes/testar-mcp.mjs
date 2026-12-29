// Fala com o MCP da Oficina como uma IA: cria um jogo, muda a cena, vê-a e joga-a.
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const obra = mkdtempSync(join(tmpdir(), "oficina-mcp-"));
process.env.OFICINA_CASA = join(obra, "casa");
mkdirSync(process.env.OFICINA_CASA);
const { Filho } = await import("../programa/nucleo/filho.mjs");
const f = new Filho(
  "oficina",
  join(dirname(fileURLToPath(import.meta.url)), "..", "programa", "nucleo", "mcp.mjs"),
);
const fotos = process.argv[2];
let certo = 0;
let mal = 0;
const ve = (n, ok, x = "") => {
  ok ? certo++ : mal++;
  console.log(
    (ok ? "  certo  " : "FALHOU   ") + n + (ok ? "" : "  " + JSON.stringify(x).slice(0, 700)),
  );
};
const chama = async (n, a) => {
  const r = await f.chamar(n, a);
  return {
    mal: !!r.isError,
    t: r.content
      .filter((c) => c.type === "text")
      .map((c) => c.text)
      .join("\n"),
    i: r.content.filter((c) => c.type === "image"),
  };
};
const T = (await f.ferramentas()).map((t) => t.name);
ve(
  "junta as ferramentas próprias, do motor e das animações",
  ["oficina_cena_mudar", "motor_guia", "vida_especie", "blender_modelo", "animar_pesquisar"].every(
    (n) => T.includes(n),
  ) && new Set(T).size === T.length,
  T,
);
console.log("  " + T.length + " ferramentas");
const projeto = join(obra, "jogo");
let r = await chama("oficina_criar", { nome: "Robo", tipo: "jogo", pasta: projeto });
ve("cria um jogo", !r.mal && r.t.includes("principal.cena.json"), r.t);
r = await chama("oficina_cena", { projeto });
ve(
  "lê a cena",
  r.t.includes("Jogador [Personagem]") && r.t.includes("apanhada→../../Pontos.somar()"),
  r.t,
);
r = await chama("oficina_cena_mudar", {
  projeto,
  operacoes: [
    {
      op: "juntar",
      pai: "Plataformas",
      no: {
        tipo: "Malha",
        nome: "Torre",
        props: { pos: [0, 2, -12], tamanho: [3, 4, 3], cor: "#884422", colisao: "fixa" },
      },
    },
    { op: "duplicar", no: "Plataformas/Torre", props: { pos: [5, 2, -12] } },
    { op: "definir", no: "Sol", props: { rot: [-30, 60, 0] } },
  ],
});
ve("muda a cena", !r.mal && r.t.includes("dupliquei para Torre2"), r.t);
r = await chama("oficina_cena_mudar", {
  projeto,
  operacoes: [
    { op: "apagar", no: "Caixas" },
    { op: "definir", no: "Sol", props: { potencia: 3 } },
  ],
});
ve(
  "recusa uma propriedade que não existe e diz quais há",
  r.mal && r.t.includes("intensidade"),
  r.t,
);
r = await chama("oficina_cena", { projeto, no: "Caixas" });
ve("e não grava metade", !r.mal);
r = await chama("oficina_procurar", { projeto, texto: "apanhada" });
ve(
  "procura nos nós e nos guiões, com o sítio",
  !r.mal && /ligação: apanhada/.test(r.t) && /guioes\/\w+\.js:\d+/.test(r.t),
  r.t,
);
r = await chama("oficina_procurar", { projeto, texto: "nãoexiste" });
ve("e diz quando não há nada", !r.mal && r.t.startsWith("Nada com"), r.t);
r = await chama("oficina_substituir", { projeto, texto: "apanhada", por: "agarrada", igual: true });
ve(
  "substituir mostra primeiro, sem gravar",
  !r.mal &&
    r.t.includes("→") &&
    r.t.includes("Ainda não gravei") &&
    !(await chama("oficina_procurar", { projeto, texto: "agarrada" })).t.includes("guioes/"),
  r.t,
);
r = await chama("oficina_substituir", {
  projeto,
  texto: "apanhada",
  por: "agarrada",
  igual: true,
  gravar: true,
});
const copia = r.t.match(/desfazer: "([^"]+)"/)?.[1];
ve(
  "depois grava, e desfaz com a cópia",
  !!copia &&
    (await chama("oficina_procurar", { projeto, texto: "apanhada" })).t.startsWith("Nada") &&
    !(await chama("oficina_substituir", { projeto, desfazer: copia })).mal &&
    !(await chama("oficina_procurar", { projeto, texto: "apanhada" })).t.startsWith("Nada"),
  r.t,
);
r = await chama("oficina_material", { projeto, modelo: "recursos/nada.glb" });
ve("um modelo que não existe é um erro que se percebe", r.mal && !/undefined/.test(r.t), r.t);
const tinta = { name: "tinta", pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1] } };
writeFileSync(
  join(projeto, "recursos", "lata.gltf"),
  JSON.stringify({ asset: { version: "2.0" }, materials: [tinta] }),
);
const lata = { projeto, modelo: "recursos/lata.gltf" };
r = await chama("oficina_material", lata);
ve("diz os materiais de um modelo", !r.mal && r.t.includes("«tinta»"), r.t);
r = await chama("oficina_material", { ...lata, material: "tinta" });
ve(
  "faz o ficheiro de um deles e diz como o usar",
  !r.mal &&
    r.t.includes('"materiais": {"tinta":"recursos/tinta.material.json"}') &&
    readFileSync(join(projeto, "recursos", "tinta.material.json"), "utf8").includes("#ff0000"),
  r.t,
);
r = await chama("oficina_codigo", { projeto });
ve("o código de um jogo novo lê-se bem", !r.mal && r.t.startsWith("Nada a dizer"), r.t);
r = await chama("oficina_guia", {});
ve(
  "o guia traz as regras do código legível",
  r.t.includes("Código que se lê (obrigatório)") && r.t.includes("clonar("),
  r.t.slice(0, 300),
);
r = await chama("oficina_tipos", { tipo: "personagem" });
ve("explica um tipo", r.t.includes("velocidade") || r.t.includes("salto"), r.t);
r = await chama("oficina_ver", { projeto, no: "Plataformas/Torre" });
ve("vê a cena", r.i.length === 1 && r.t.includes("0 erros"), r.t);
if (fotos && r.i[0]) writeFileSync(join(fotos, "mcp-ver.png"), Buffer.from(r.i[0].data, "base64"));
r = await chama("oficina_jogar", {
  projeto,
  passos: [
    { js: "__arvore.cena.obter('Jogador').pos[2]" },
    { tecla: "KeyW", ms: 900 },
    { js: "__arvore.cena.obter('Jogador').pos[2]" },
  ],
  aparelho: "telemovel-deitado",
});
const z = [...r.t.matchAll(/pos\[2\] = ([-\d.]+)/g)].map((m) => +m[1]);
ve("joga: a tecla W faz o jogador andar", z[1] < z[0] - 2 && r.t.includes("Consola: 0 erros"), r.t);
if (fotos && r.i[0])
  writeFileSync(join(fotos, "mcp-jogar.png"), Buffer.from(r.i[0].data, "base64"));
r = await chama("oficina_cena_mudar", {
  projeto,
  operacoes: [{ op: "definir", no: "Jogador", nome: "Heroi" }],
});
ve(
  "mudar o nome de um nó acerta a câmara que o segue",
  !r.mal &&
    r.t.includes("acertei") &&
    (await chama("oficina_cena", { projeto, no: "Camara" })).t.includes("seguir=../Heroi"),
  r.t,
);
await chama("oficina_cena_mudar", {
  projeto,
  operacoes: [{ op: "definir", no: "Heroi", nome: "Jogador" }],
});
r = await chama("oficina_cena_mudar", {
  projeto,
  operacoes: [
    { op: "juntar", pai: "", no: { tipo: "Animador", nome: "Anim" } },
    {
      op: "animar",
      no: "Anim",
      animacao: "ir",
      dados: {
        duracao: 2,
        ciclo: "vaivem",
        pistas: [
          {
            no: "../Jogador",
            prop: "rot",
            chaves: [
              { t: 0, v: [0, 0, 0], c: "suave" },
              { t: 2, v: [0, 90, 0] },
            ],
          },
        ],
      },
    },
  ],
});
const curta = await chama("oficina_cena", { projeto });
const toda = await chama("oficina_cena", { projeto, no: "Anim" });
ve(
  "cria uma animação, mostra-a em curto na árvore e inteira no nó",
  !r.mal && curta.t.includes("ir: 2 s vaivem, ../Jogador.rot×2") && toda.t.includes('"suave"'),
  r.t + curta.t.slice(0, 600),
);
r = await chama("oficina_ver", { projeto, animacao: { no: "Anim", nome: "ir", t: 1 } });
ve(
  "vê a cena num instante da animação",
  r.i.length === 1 && r.t.includes("Instante 1 s") && r.t.includes("0 erros"),
  r.t,
);
r = await chama("oficina_ver", { projeto, animacao: { no: "Anim", nome: "voltar", t: 1 } });
ve("e diz que animações há", r.mal && r.t.includes("Há: ir"), r.t);
await chama("oficina_cena_mudar", { projeto, operacoes: [{ op: "apagar", no: "Anim" }] });
r = await chama("oficina_ficheiro_mudar", {
  projeto,
  de: "cenas/moeda.cena.json",
  para: "cenas/itens/moeda.cena.json",
});
ve(
  "mudar o sítio de uma cena acerta as que a usam",
  !r.mal &&
    r.t.includes("principal.cena.json") &&
    (await chama("oficina_cena", { projeto })).t.includes("[cena cenas/itens/moeda.cena.json]"),
  r.t,
);
r = await chama("oficina_ficheiro_mudar", {
  projeto,
  de: "guioes/moeda.js",
  para: "guioes/itens/moeda.js",
});
ve(
  "e avisa sobre o que está no código, com ficheiro e linha",
  !r.mal && /guioes\/itens\/moeda\.js:\d+/.test(r.t) && r.t.includes("../../motor/cena/index.js"),
  r.t,
);
await chama("oficina_ficheiro_mudar", {
  projeto,
  de: "guioes/itens/moeda.js",
  para: "guioes/moeda.js",
});
// os nós próprios do projeto: ler os «modulos» é correr código dele, à parte e com limite de tempo
const pj = join(projeto, "projeto.json");
const modulos = (...m) =>
  writeFileSync(
    pj,
    JSON.stringify({ ...JSON.parse(readFileSync(pj, "utf8")), modulos: m }, null, 2),
  );
const meu = (n, t) => writeFileSync(join(projeto, n), t);
const no = (tipo, grupo) =>
  `import { No3D, P, registarTipo } from "./motor/cena/index.js";\nconst toque = matchMedia("(pointer: coarse)").matches; // só existe no browser\nclass K extends No3D { static descricao = "Do projeto."; static sinais = ["abriu"]; static props = { feitio: P.opcao("arco", ["arco", "reta"]), folhas: P.inteiro(2, { min: 1, max: 4 }) };\n  construir() { const { render } = this.jogo; this.objetos = [render.criar(render.malha.caixa(1, 2, 0.2), render.material({ cor: "#aa7733" }))]; this.colocado(); }\n  colocado() { const m = this.matriz; this.objetos?.[0].pos(m[12], m[13], m[14]); }\n  mostrar(v) { for (const o of this.objetos ?? []) o.visivel = v; }\n  desconstruir() { for (const o of this.objetos ?? []) o.remover(); this.objetos = null; } }\nregistarTipo("${tipo}", K, "${grupo}");\n`;
meu("porta.js", no("Porta", "Castelo"));
modulos("porta.js");
const porta = (nome, props) => ({
  projeto,
  operacoes: [{ op: "juntar", pai: "", no: { tipo: "Porta", nome, props } }],
});
const cenaTem = async (t) => (await chama("oficina_cena", { projeto })).t.includes(t);
r = await chama("oficina_tipos", { projeto, tipo: "porta" });
ve(
  "mostra um tipo do próprio projeto",
  !r.mal &&
    r.t.includes("## Porta (Castelo)") &&
    r.t.includes("feitio: opcao (arco | reta)") &&
    r.t.includes("sinais: abriu") &&
    !r.t.includes("ATENÇÃO"),
  r.t,
);
r = await chama("oficina_tipos", { projeto });
ve(
  "e na lista toda, com os do motor",
  r.t.includes("## Porta (Castelo)") && r.t.includes("## Malha (O que se vê)"),
  r.t.slice(-600),
);
r = await chama("oficina_tipos", { tipo: "Porta" });
ve("sem projeto, diz que falta o projeto", r.mal && r.t.includes("«projeto»"), r.t);
r = await chama(
  "oficina_cena_mudar",
  porta("Entrada", { feitio: "reta", folhas: 3, pos: [0, 1, 5] }),
);
ve("aceita o nó do projeto numa cena", !r.mal && (await cenaTem("Entrada [Porta]")), r.t);
r = await chama("oficina_cena_mudar", porta("Torta", { feitio: "torto" }));
ve(
  "e valida as propriedades dele",
  r.mal && r.t.includes("arco, reta") && !(await cenaTem("Torta")),
  r.t,
);
r = await chama("oficina_cena_mudar", porta("Alta", { altura: 2 }));
ve("e recusa as que ele não tem", r.mal && r.t.includes("folhas"), r.t);
r = await chama("oficina_ver", { projeto, no: "Entrada" });
ve("a vista mostra o nó do projeto", r.i.length === 1 && r.t.includes("0 erros"), r.t);
const malha = (nome) => ({
  projeto,
  operacoes: [{ op: "juntar", pai: "", no: { tipo: "Malha", nome } }],
});
meu("rebenta.js", 'throw new Error("rebentei de propósito");');
modulos("rebenta.js", "porta.js");
r = await chama("oficina_tipos", { projeto });
ve(
  "um módulo que falha: há os tipos do motor, os dos outros módulos e a razão",
  !r.mal &&
    r.t.includes("## Malha") &&
    r.t.includes("## Porta") &&
    r.t.includes("rebenta.js falhou: rebentei de propósito"),
  r.t.slice(-600),
);
r = await chama("oficina_cena_mudar", malha("ComFalha"));
ve(
  "e a cena muda à mesma, com o aviso",
  !r.mal && r.t.includes("rebenta.js") && (await cenaTem("ComFalha [Malha]")),
  r.t,
);
for (const [nome, codigo] of [
  ["um ciclo sem fim", "for (;;) {}\nexport {};"],
  ["um «await» que nunca chega", "await new Promise(() => {});\nexport {};"],
]) {
  meu("preso.js", codigo);
  modulos("porta.js", "preso.js");
  const t0 = Date.now();
  const pedido = chama("oficina_tipos", { projeto });
  const vivo = await chama("oficina_projetos", {});
  const logo = Date.now() - t0;
  r = await pedido;
  const s = Date.now() - t0;
  ve(`${nome}: o MCP responde a outros pedidos enquanto espera`, !vivo.mal && logo < 3000, logo);
  ve(
    `${nome}: desiste, diz qual é o módulo e fica com os outros tipos`,
    !r.mal &&
      s < 20000 &&
      r.t.includes("preso.js nunca acaba") &&
      r.t.includes("## Malha") &&
      r.t.includes("## Porta"),
    [s, r.t.slice(-600)],
  );
  r = await chama("oficina_cena_mudar", malha("ComPreso"));
  ve(`${nome}: a cena muda à mesma`, !r.mal && r.t.includes("preso.js"), r.t);
}
r = await chama("oficina_ver", { projeto });
ve("ver com um módulo preso responde e diz porquê", r.mal && r.t.includes("preso.js"), r.t);
meu(
  "escreve.js",
  `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(join(obra, "fuga.txt"))}, "x");`,
);
modulos("escreve.js");
r = await chama("oficina_tipos", { projeto });
ve(
  "um módulo não consegue escrever no disco",
  !existsSync(join(obra, "fuga.txt")) && r.t.includes("escreve.js falhou"),
  r.t.slice(-300),
);
modulos("../fora.js", "falta.js");
r = await chama("oficina_tipos", { projeto });
ve(
  "um módulo fora do projeto ou que falta não se lê",
  r.t.includes("sai da pasta") && r.t.includes("não existe"),
  r.t.slice(-300),
);
modulos("porta.js");
writeFileSync(
  join(projeto, "cenas", "hud.cena.json"),
  JSON.stringify({
    formato: 1,
    raiz: {
      tipo: "Ecra",
      nome: "Hud",
      filhos: [{ tipo: "Barra", nome: "Vida", props: { desvio: [20, 20] } }],
    },
  }),
);
r = await chama("oficina_ver", { projeto, cena: "cenas/hud.cena.json", aparelho: "todos" });
ve(
  "uma cena de interface vê-se nos quatro aparelhos",
  !r.mal && r.i.length === 1 && r.t.includes("cena de interface, 2 nós") && r.t.includes("0 erros"),
  r.t,
);
if (fotos && r.i[0])
  writeFileSync(join(fotos, "mcp-interface.png"), Buffer.from(r.i[0].data, "base64"));
r = await chama("oficina_ver", { projeto, aparelho: "alto" });
ve(
  "e «aparelho» numa cena 3D diz porque não serve",
  r.mal && r.t.includes("cenas de interface"),
  r.t,
);
writeFileSync(
  join(projeto, "sala.mjs"),
  'import { createServer } from "node:http"; createServer((q, r) => r.end("cheguei")).listen(process.env.PORT, "127.0.0.1", () => console.log("sala aberta"));',
);
{
  const f = join(projeto, "projeto.json");
  const j = JSON.parse(readFileSync(f, "utf8"));
  j.servidor = "sala.mjs";
  writeFileSync(f, JSON.stringify(j, null, 2));
}
r = await chama("oficina_jogar", { projeto, servidor: true });
ve(
  "não corre um servidor que o utilizador nunca confirmou",
  r.mal && r.t.includes("no editor"),
  r.t,
);
r = await chama("oficina_jogar", { projeto: "nao-existe" });
ve("um projeto que não existe dá uma lista", r.mal && r.t.includes("Há:"), r.t);
const real = join(obra, "real");
r = await chama("oficina_criar", { nome: "Pendulo", tipo: "jogo", fisica: "real", pasta: real });
ve(
  "com a física real, a gravidade nasce a 9,81",
  !r.mal && JSON.parse(readFileSync(join(real, "projeto.json"), "utf8")).gravidade[1] === -9.81,
  r.t,
);
r = await chama("oficina_fisica", { projeto: projeto, qual: "real" });
ve(
  "mudar um jogo para a física real avisa da gravidade, sem a trocar",
  /Aviso: a gravidade é 20 /.test(r.t) &&
    JSON.parse(readFileSync(join(projeto, "projeto.json"), "utf8")).gravidade[1] === -20,
  r.t,
);
const sim = join(obra, "sim");
r = await chama("oficina_criar", { nome: "Chávena", tipo: "simulacao", pasta: sim });
ve(
  "cria uma simulação",
  !r.mal && r.t.includes("estudo.js") && existsSync(join(sim, "sim", "painel.js")),
  r.t,
);
r = await chama("oficina_jogar", {
  projeto: sim,
  passos: [
    { js: "document.querySelector('button[type=submit]').click()" },
    { js: "new Promise((ok) => setTimeout(ok, 1500))" },
    { js: "document.querySelector('[role=tabpanel]:not([hidden])').innerText" },
  ],
});
ve(
  "e a simulação corre e dá o resultado certo",
  !r.mal && /20,49/.test(r.t) && r.t.includes("0 erros"),
  r.t,
);
r = await chama("oficina_guia", { tema: "apps" });
ve("há um guia para apps", !r.mal && /AppBridge\.db/.test(r.t) && /ErroDeCampo/.test(r.t), r.t);
const gestao = join(obra, "gestao");
r = await chama("oficina_criar", { nome: "Stock", tipo: "app-gestao", pasta: gestao });
ve("cria uma app de gestão", !r.mal && existsSync(join(gestao, "pecas", "tabela.js")), r.t);
r = await chama("oficina_jogar", {
  projeto: gestao,
  aparelho: "telemovel",
  passos: [
    { clicar: "Novo artigo" },
    { escrever: { campo: "Nome", texto: "Café" } },
    { escrever: { campo: "Referência", texto: "C1" } },
    { escrever: { campo: "Preço", texto: "2,50" } },
    { clicar: "Criar artigo" },
    { escrever: { campo: "O que aconteceu", texto: "Entrou" } },
    { escrever: { campo: "Quantos", texto: "8" } },
    { clicar: "Registar" },
    { js: "document.querySelector('.quantidade').innerText" },
  ],
});
ve(
  "e usa-a como uma pessoa: escreve nos campos, escolhe e carrega",
  !r.mal && /"8"/.test(r.t) && r.t.includes("0 erros"),
  r.t,
);
r = await chama("oficina_jogar", { projeto: gestao, passos: [{ clicar: "Vender" }, { js: "1" }] });
ve(
  "um botão que não existe: pára e diz os que há",
  /Parei no passo 1/.test(r.t) && /novo artigo/.test(r.t) && !/^1 = /m.test(r.t),
  r.t,
);
r = await chama("motor_exemplos", {});
ve("encaminha para o motor", !r.mal && r.t.length > 100, r.t);
f.fechar();
console.log(`\n${certo} certos, ${mal} falhados`);
setTimeout(() => {
  try {
    rmSync(obra, { recursive: true, force: true });
  } catch {
    /* em uso */
  }
  process.exit(mal ? 1 : 0);
}, 2200);
