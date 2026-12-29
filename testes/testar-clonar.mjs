// Criar coisas por código, como no Godot: instanciar, clonar, carregar a meio, juntar e libertar.   node testes/testar-clonar.mjs
import { noProjetos } from "../programa/nucleo/pasta-projetos.mjs";
import { copyFileSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const casa = mkdtempSync(join(tmpdir(), "oficina-clonar-"));
process.env.OFICINA_CASA = join(casa, "casa");
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const P = await import("../programa/nucleo/projetos.mjs");
let certos = 0;
let falhados = 0;
const ve = (nome, ok, extra) => {
  ok ? certos++ : falhados++;
  console.log(
    (ok ? "  certo  " : "FALHOU   ") +
      nome +
      (ok ? "" : "  " + JSON.stringify(extra)?.slice(0, 700)),
  );
};
const s = await criarServidor({ porta: 0 });
const pasta = join(casa, "Q");
const p = P.criar({ pasta, nome: "Q", tipo: "jogo" });
const N = (tipo, nome, props = {}, filhos = [], mais = {}) => ({
  tipo,
  nome,
  props,
  filhos,
  ...mais,
});
const cena = (nome, raiz) =>
  writeFileSync(join(pasta, `cenas/${nome}.cena.json`), JSON.stringify({ formato: 1, raiz }));
mkdirSync(join(pasta, "recursos"), { recursive: true });
copyFileSync(
  noProjetos("Ilha3D/recursos/robot.glb"),
  join(pasta, "recursos/robo.glb"),
);
writeFileSync(
  join(pasta, "guioes/alvo.js"),
  `import { Guiao } from "../motor/cena/index.js";
export default class extends Guiao { static propriedades = { pontos: 5, lista: [1, 2] }; static sinais = ["bateu"]; pronto() { this.vezes = (this.vezes ?? 0) + 1; this.ligar("bateu", () => { this.ouvi = (this.ouvi ?? 0) + 1; }); } }`,
);
writeFileSync(
  join(pasta, "guioes/conta.js"),
  `import { Guiao } from "../motor/cena/index.js";\nexport default class extends Guiao { pronto() { this.n = 0; } somar(v = 1) { this.n += v; } }`,
);
cena("chefe", N("No3D", "Chefe", {}, [N("Modelo", "Corpo", { ficheiro: "recursos/robo.glb" })]));
cena(
  "principal",
  N("No3D", "Raiz", {}, [
    N("Ambiente", "Ar"),
    N("Camara", "Cam", { pos: [0, 6, 14], rot: [-20, 0, 0], ativa: true }),
    N("Malha", "Chao", { pos: [0, -0.5, 0], tamanho: [60, 1, 60], colisao: "fixa" }),
    N("No", "Conta", {}, [], { guiao: { ficheiro: "guioes/conta.js" } }),
    N(
      "Malha",
      "Alvo",
      { pos: [0, 1, 0], cor: "#cc3322" },
      [
        N("Malha", "Topo", { pos: [0, 1, 0], tamanho: [0.3, 0.3, 0.3] }),
        N("LuzPonto", "Luz", { pos: [0, 2, 0] }),
      ],
      {
        grupos: ["alvos"],
        guiao: { ficheiro: "guioes/alvo.js", props: { pontos: 9 } },
        ligacoes: [{ sinal: "bateu", para: "../Conta", metodo: "somar" }],
      },
    ),
    N("CorpoDinamico", "Bola", { pos: [5, 3, 0] }, [N("Malha", "Vista", { forma: "esfera" })]),
    N("Modelo", "Robo", { ficheiro: "recursos/robo.glb", pos: [-4, 0, 0] }),
    N("No3D", "Outro", { pos: [0, 0, -5] }),
  ]),
);
try {
  const w = await abrir(`${s.enderecoDoJogo(p)}index.html`, { largura: 640, altura: 400 });
  const js = (c) => w.avaliar(c);
  await w.ate("window.__motor?.tempo > 0.4 && !!__arvore.cena", 30000);
  await js(
    "void (globalThis.O = (n) => __arvore.cena.obter(n), globalThis.passo = (ms = 300) => new Promise((ok) => setTimeout(ok, ms)))",
  );
  const a =
    await js(`(async () => { const o = O("Alvo"); o.definir("cor", "#00ff00"); o.guiao.pontos = 42; o.guiao.segredo = 1; const c = o.clonar({ pos: [3, 1, 0] }); await passo(); globalThis.C = c;
    return { nome: c.nome, pai: c.pai === o.pai, pos: c.pos, cor: c.cor, filhos: c.filhos.map((f) => f.nome), grupo: __arvore.grupo("alvos").length, pontos: c.guiao.pontos, segredo: c.guiao.segredo ?? null, vezes: c.guiao.vezes, outro: c.guiao !== o.guiao && c.guiao.lista !== o.guiao.lista && c.pos !== o.pos, veSe: !!c.objetos?.[0]?.visivel, luzes: __motor.render.luzes.size }; })()`);
  ve(
    "fica ao pé do original, com nome próprio e no sítio pedido",
    a.nome === "Alvo2" && a.pai && a.pos.join() === "3,1,0",
    a,
  );
  ve(
    "com os filhos, o grupo e as propriedades de agora",
    a.cor === "#00ff00" && a.filhos.join() === "Topo,Luz" && a.grupo === 2 && a.luzes === 2,
    a,
  );
  ve(
    "com um guião só dele, com os valores do original, a começar pelo pronto()",
    a.pontos === 42 && a.segredo === null && a.vezes === 1 && a.outro,
    a,
  );
  ve("e vê-se", a.veSe, a);
  const b = await js(
    `(async () => { C.emitir("bateu"); O("Alvo").emitir("bateu"); O("Alvo").emitir("bateu"); await passo(100); return [O("Conta").guiao.n, C.guiao.ouvi, O("Alvo").guiao.ouvi]; })()`,
  );
  ve("as ligações da cena também se copiam, e os dois não se misturam", b.join() === "3,1,2", b);
  const c = await js(
    `(async () => { C.pos[0] = 8; C.definir("cor", "#0000ff"); const o = O("Alvo"), r = [o.pos[0], o.cor]; const d = C.clonar({ em: O("Outro"), nome: "La", props: { visivel: false } }), e = C.clonar(), f = O("Alvo").clonar(); await passo(); r.push(d.caminho.endsWith("Outro/La"), d.visivel, e.nome, f.nome); C.libertar(); await passo(); r.push(!!O("Alvo2"), !!O("Alvo3")); return r; })()`,
  );
  ve(
    "mexer na cópia não mexe no original; em, nome e props; libertar uma não tira as outras",
    JSON.stringify(c) ===
      JSON.stringify([0, "#00ff00", true, false, "Alvo3", "Alvo4", false, true]),
    c,
  );
  const d = await js(
    `(async () => { const o = O("Bola"), l = []; for (let i = 0; i < 20; i++) l.push(o.clonar({ pos: [6 + (i % 5) * 1.5, 4 + i, i % 3] })); await passo(2500); const y = l.map((b) => b.mundo[1]); const antes = __motor.fisica.corpos.filter(Boolean).length; l.forEach((b) => b.libertar()); await passo(); return { caem: y.every((v) => v > -0.2 && v < 12), menos: antes - __motor.fisica.corpos.filter(Boolean).length, max: Math.max(...y) }; })()`,
  );
  ve(
    "corpos da física: cada cópia cai sozinha, e ao sair devolve o corpo",
    d.caem && d.menos === 20,
    d,
  );
  const e = await js(
    `(async () => { const r = O("Robo").clonar({ pos: [-7, 0, 0] }); r.tocar?.(Object.keys(r.modelo.gltf.animacoes)[0]); await passo(); return !!r.modelo && r.modelo !== O("Robo").modelo && r.modelo.gltf === O("Robo").modelo.gltf; })()`,
  );
  ve("um modelo com ossos: animação própria, ficheiro partilhado", e, e);
  const f = await js(
    `(async () => { const { Guiao } = await import("./motor/cena/index.js"), g = O("Conta").guiao; let erro = ""; try { g.instanciar("cenas/chefe.cena.json"); } catch (x) { erro = x.message; } await g.carregar("cenas/chefe.cena.json"); const n = g.instanciar("cenas/chefe.cena.json", { pos: [0, 0, 5] }), k = n.clonar({ pos: [2, 0, 5] }); await passo(); return [/ainda não foi carregada/.test(erro), !!n.obter("Corpo").modelo, !!k.obter("Corpo").modelo, k.nome, k.cena]; })()`,
  );
  ve(
    "carregar() uma cena a meio do jogo, instanciar e clonar",
    JSON.stringify(f) === JSON.stringify([true, true, true, "Chefe2", "cenas/chefe.cena.json"]),
    f,
  );
  const tresMil = () =>
    js(
      `(async () => { const o = O("Outro"), m = O("Alvo/Topo"), e = __motor.render.estatisticas, antes = [__arvore.contarVivos(), e.chamadas], t = performance.now(); for (let i = 0; i < 3000; i++) m.clonar({ em: o, pos: [(i % 60) - 30, 0.2, -Math.floor(i / 60)] }); const ms = performance.now() - t; await passo(600); const durante = [__arvore.contarVivos(), e.chamadas], fps = __motor.estatisticas.fps; for (const f of [...o.filhos]) if (f.nome.startsWith("Topo")) f.libertar(); await passo(500); __motor.render.libertarSemUso(); const d = __arvore.contarVivos(); return { ms: Math.round(ms), nos: durante[0].nos - antes[0].nos, chamadas: durante[1] - antes[1], fps, sobra: d.nos - antes[0].nos, buffers: d.buffers - antes[0].buffers, nomes: new Set(o.filhos.map((f) => f.nome)).size === o.filhos.length }; })()`,
    );
  await tresMil();
  const g = await tresMil(); // a primeira vez cria a memória para as cópias, que fica para as seguintes
  console.log("   3000 cópias:", JSON.stringify(g));
  ve(
    "3000 cópias em menos de meio segundo, em mais 2 chamadas no máximo, sem deixar nada",
    g.ms < 500 && g.nos === 3000 && g.chamadas <= 2 && g.sobra === 0 && g.buffers <= 0,
    g,
  );
  const mal = w.consola.filter((x) => x.tipo === "erro" && !/favicon/.test(x.texto));
  ve("sem erros na consola", !mal.length, mal.slice(0, 3));
  await w.fechar();
} finally {
  fechar();
  await s.fechar?.();
  await pausa(500);
  try {
    rmSync(casa, { recursive: true, force: true });
  } catch {
    /* o Windows ainda o tem aberto */
  }
}
console.log(`\n${certos} certos, ${falhados} falhados`);
process.exit(falhados ? 1 : 0);
