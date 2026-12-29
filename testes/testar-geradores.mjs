// Nós geradores: mudar a semente a meio, ficheiros por carregar, falhas, sair a meio, e o guião no editor.   node testes/testar-geradores.mjs
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const obra = mkdtempSync(join(tmpdir(), "oficina-gerar-"));
process.env.OFICINA_CASA = join(obra, "casa");
process.env.OFICINA_SEM_BROWSER = "1";
mkdirSync(process.env.OFICINA_CASA);
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const s = await criarServidor({});
const pasta = join(obra, "jogo");
let passou = 0;
let falhou = 0;
const ve = (nome, ok, extra = "") => {
  ok ? passou++ : falhou++;
  console.log(`${ok ? "  certo" : "FALHOU "}  ${nome}${ok ? "" : "  " + JSON.stringify(extra)}`);
};
const p = await (
  await fetch(s.url + "api/criar", {
    method: "POST",
    body: JSON.stringify({ tipo: "jogo", nome: "Gerar", pasta }),
  })
).json();
writeFileSync(
  join(pasta, "nos.js"),
  `import { Gerador, Malha, P, registarTipo } from "./motor/cena/index.js";
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
class Salas extends Gerador {
  static props = { ms: P.inteiro(150), lados: P.inteiro(6), falha: P.sim(false), modelo: P.sim(false) };
  async gerar(semente, rng) {
    globalThis.correu = (globalThis.correu ?? 0) + 1;
    for (let i = 0; i < 4; i++) { await espera(this.ms / 4); this.juntar(new Malha(semente + "_" + i, { forma: "cilindro", lados: this.lados + i, pos: [i * 2 - 3, 1, rng.entre(-2, 2)] })); }
    if (this.falha) throw new Error("sem espaço para a sala");
    if (this.modelo) return this.criar({ tipo: "Modelo", nome: "Robo", props: { ficheiro: "recursos/robo.glb" }, filhos: [{ tipo: "Malha", nome: "Chapeu" }] });
  }
}
registarTipo("Salas", Salas);`,
);
const guiao = (n) =>
  `import { Guiao, Malha, P } from "../motor/cena/index.js";\nexport default class extends Guiao { static props = { lados: P.inteiro(5) }; gerar(semente, rng) { return Array.from({ length: ${n} }, (_, i) => new Malha("Pilar" + i, { forma: "cilindro", lados: this.lados, pos: [i, 1, 0] })); } }`;
writeFileSync(join(pasta, "guioes/pilares.js"), guiao(3));
const pj = join(pasta, "projeto.json");
const j = JSON.parse(readFileSync(pj, "utf8"));
j.modulos = ["nos.js"];
writeFileSync(pj, JSON.stringify(j));
const cena = (nome, filhos) =>
  writeFileSync(
    join(pasta, `cenas/${nome}.cena.json`),
    JSON.stringify({
      formato: 1,
      raiz: {
        tipo: "No3D",
        nome: "Raiz",
        filhos: [
          { tipo: "Camara", nome: "Camara", props: { pos: [0, 5, 10], rot: [-25, 0, 0] } },
          ...filhos,
        ],
      },
    }),
  );
const S = (nome, props = {}, filhos = []) => ({
  tipo: "Salas",
  nome,
  props: { semente: "a", ...props },
  filhos,
});
cena("a", [
  S("G"),
  S("Com", { modelo: true }),
  {
    tipo: "No3D",
    nome: "Pai",
    props: { juntarNoJogo: true, tamanhoZona: 0 },
    filhos: [S("Dentro", { lados: 20 })],
  },
  S("Junto", { lados: 40, juntarNoJogo: true, tamanhoZona: 0 }, [
    { tipo: "Malha", nome: "Fixa", props: { forma: "cone", lados: 7 } },
  ]),
]);
cena("b", [
  {
    tipo: "Gerador",
    nome: "Pilares",
    props: { semente: "p" },
    guiao: { ficheiro: "guioes/pilares.js" },
  },
  S("Falha", { falha: true, ms: 20 }),
]);

try {
  console.log("\nNo jogo");
  const g = await abrir(`${s.enderecoDoJogo(p)}index.html?cena=cenas/a.cena.json`, {
    largura: 640,
    altura: 400,
  });
  const js = (x) => g.avaliar(x);
  await g.ate("window.__motor?.tempo > 0.4", 30000);
  await js(
    "void (globalThis.N = (n) => __arvore.cena.obter(n), globalThis.nomes = (n) => N(n).filhos.map((f) => f.nome).join())",
  );
  ve(
    "o jogo só começa com tudo gerado",
    (await js("nomes('G')")) === "a_0,a_1,a_2,a_3",
    await js("nomes('G')"),
  );
  ve(
    "criar() lê um .glb que ainda não estava carregado",
    await js("!!N('Com/Robo')?.modelo && !!N('Com/Robo/Chapeu')?._gerado"),
  );
  ve(
    "o que se gera dentro de um nó que junta também se junta",
    await js("N('Pai')._juntasResumo?.antes === 4"),
    await js("N('Pai')._juntasResumo"),
  );
  ve(
    "e as peças que já lá estavam juntam-se às geradas",
    await js("N('Junto')._juntasResumo?.antes === 5"),
    await js("N('Junto')._juntasResumo"),
  );
  ve(
    "rng tem chance, baralhar e pesado, e repete-se",
    await js(
      "(() => { const q = () => { const r = N('G').rng('x'); return [r(), r.chance(0.5), r.baralhar([1, 2, 3, 4]).join(''), r.pesado({ a: 1, b: 3 }), r.inteiro(1, 6)].join(); }; return q() === q(); })()",
    ),
  );
  await js(
    "void (correu = 0, N('G').definir('semente', 'b'), setTimeout(() => N('G').definir('semente', 'c'), 60), setTimeout(() => N('G').definir('semente', 'd'), 90))",
  );
  await pausa(900);
  ve(
    "mudar a semente a meio: ficam só os nós da última",
    (await js("nomes('G')")) === "d_0,d_1,d_2,d_3",
    await js("nomes('G')"),
  );
  ve("sem gerar as do meio", (await js("correu")) === 2, await js("correu"));
  ve(
    "a promessa de regerar() espera pela última",
    await js(
      "(async () => { const g = N('G'); const a = g.regerar(); g.semente = 'e'; g.regerar(); const l = await a; return l.length === 4 && l[0].nome === 'e_0'; })()",
    ),
  );
  await js("void N('Junto').regerar()");
  await pausa(500);
  ve(
    "regerar um nó que junta não perde peças",
    await js(
      "N('Junto')._juntasResumo.antes === 5 && N('Junto').filhos.length === 5 && N('Junto').filhos.every((f) => f.objetos[0].visivel)",
    ),
    await js("nomes('Junto')"),
  );
  await js("void (globalThis.X = N('G'), X.regerar(), setTimeout(() => X.libertar(), 50))");
  await pausa(600);
  ve(
    "tirar o nó a meio não deixa nada",
    await js("X.libertado && !X.filhos.length && X._gerados.length === 0"),
    await js("X.filhos.length"),
  );
  const f = await js("__arvore.testarFugas(3)");
  ve("nem trocar de cena", f.ok, f.diferenca);
  let e = g.consola.filter((x) => x.tipo === "erro" && !/favicon/.test(x.texto));
  ve("0 erros na consola", !e.length, e.slice(0, 3));
  await g.fechar();
  const b = await abrir(`${s.enderecoDoJogo(p)}index.html?cena=cenas/b.cena.json&jogador`, {
    largura: 640,
    altura: 400,
  });
  await b.ate("window.__motor?.tempo > 0.4", 30000);
  ve(
    "uma geração que falha não deixa metade, e o jogo continua",
    await b.avaliar(
      "__arvore.cena.obter('Falha').filhos.length === 0 && __arvore.cena.obter('Pilares').filhos.length === 3 && /sem espaço/.test(__motor.registo.texto())",
    ),
    await b.avaliar("__motor.registo.texto().slice(0, 300)"),
  );
  await b.fechar();

  console.log("\nNo editor");
  const d = await abrir(s.url + "#" + p.id, { largura: 1300, altura: 800, quadros: true });
  await d.ate("!!window.__oficina?.E.vista", 40000);
  await d.avaliar("__oficina.acoes.abrir('cenas/b.cena.json')");
  const quantos =
    "[...document.querySelectorAll('.arvore .item.gerado')].filter((x) => /Pilar/.test(x.innerText)).length";
  await d.ate(quantos + " === 3", 15000);
  ve("os pilares do guião veem-se", (await d.avaliar(quantos)) === 3);
  const marca = "/sem espaço/.test(document.querySelector('.marca-gerar.erro')?.title)";
  await d.ate(marca, 10000).catch(() => false); // a marca pode chegar um instante depois dos pilares
  ve(
    "a falha diz porquê na árvore",
    await d.avaliar(marca),
    await d.avaliar("document.querySelector('.arvore').innerText.slice(0, 300)"),
  );
  writeFileSync(join(pasta, "guioes/pilares.js"), guiao(6));
  await d.ate(quantos + " === 6", 8000);
  ve(
    "mudar o código do guião volta a gerar",
    (await d.avaliar(quantos)) === 6,
    await d.avaliar(quantos),
  );
  await d.avaliar(
    "void (() => { const q = __oficina.E.aba.doc, n = q.raiz.filhos.find((x) => x.nome === 'Pilares'); q.definir([n._id], 'semente', 'zz', 'p', false); })()",
  );
  await pausa(500);
  ve(
    "com outra semente continua a gerar pelo guião",
    (await d.avaliar(quantos)) === 6,
    await d.avaliar(quantos),
  );
  await d.fechar();
} catch (e) {
  falhou++;
  console.error(e);
}
fechar();
s.parar();
await pausa(300);
try {
  rmSync(obra, { recursive: true, force: true });
} catch {
  /* o Windows ainda o tem aberto */
}
console.log(`\n${passou} certos, ${falhou} falhados`);
process.exit(falhou ? 1 : 0);
