// «Juntar no jogo» com peças que se mexem, escondem, pintam e apagam.   node testes/testar-juntar.mjs [pasta para as imagens]
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const obra = mkdtempSync(join(tmpdir(), "oficina-juntar-"));
process.env.OFICINA_CASA = join(obra, "casa");
process.env.OFICINA_SEM_BROWSER = "1";
mkdirSync(process.env.OFICINA_CASA);
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const fotos = process.argv[2] ?? null;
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
    body: JSON.stringify({ tipo: "jogo", nome: "Juntar", pasta }),
  })
).json();

writeFileSync(
  join(pasta, "nos.js"),
  `import { CorpoAnimado, No3D, P, registarTipo } from "./motor/cena/index.js";
class Elevador extends CorpoAnimado {} registarTipo("Elevador", Elevador);
// como as partes de um .glb do Blender: cada cor é um material
class Pintada extends No3D { static props = { tinta: P.cor("#ff0000") }; construir() { const r = this.jogo.render; this.objetos = [r.criar(r.malha.caixa(1, 1, 1), r.material({ cor: this.tinta }))]; this.objetos[0].pos(...this.mundo); } desconstruir() { for (const o of this.objetos) o.remover(); } mostrar(v) { for (const o of this.objetos) o.visivel = v; } }
registarTipo("Pintada", Pintada);
class Bairro extends No3D { pronto() { /* sem super, como muitos jogos fazem */ } } registarTipo("Bairro", Bairro);
`,
);
const pj = join(pasta, "projeto.json");
const j = JSON.parse(readFileSync(pj, "utf8"));
j.modulos = ["nos.js"];
writeFileSync(pj, JSON.stringify(j));
const formas = ["caixa", "cilindro", "cone", "esfera", "capsula"];
const cores = ["#c0563b", "#e0c070", "#4f7fae", "#7aa35a"];
const M = (nome, props, tipo = "Malha") => ({ tipo, nome, props });
const pecas = Array.from({ length: 20 }, (_, i) =>
  M("P" + i, {
    forma: formas[i % 5],
    lados: 8 + (i % 4) * 2,
    pos: [(i % 5) * 2.4 - 5, 0.8, -Math.floor(i / 5) * 2.4],
    rot: [i * 7, i * 31, i * 3],
    escala: i === 7 ? [1, 1.4, 0.7] : [1, 1 + (i % 3) * 0.3, 1],
    tamanho: [1.2, 1.2, 1.2],
    cor: cores[i % 4],
    emissivo: 0,
  }),
);
const cena = (nome, tipo, props, filhos) =>
  writeFileSync(
    join(pasta, `cenas/${nome}.cena.json`),
    JSON.stringify({
      formato: 1,
      raiz: {
        tipo: "No3D",
        nome: "Raiz",
        filhos: [
          M("Sol", { rot: [-50, 35, 0], sombra: true }, "Sol"),
          M("Camara", { pos: [0, 6, 9], rot: [-32, 0, 0] }, "Camara"),
          M("Chao", { forma: "plano", tamanho: [40, 1, 40], cor: "#707a70" }),
          { tipo, nome: "Cidade", props, filhos },
        ],
      },
    }),
  );
const comTudo = [
  ...pecas,
  {
    tipo: "No3D",
    nome: "Rua",
    filhos: [
      M("R0", { pos: [6, 0.5, -1], forma: "caixa", lados: 9, cor: "#ffffff" }),
      M("R1", { pos: [6, 0.5, -3], forma: "cone", lados: 9, cor: "#222222" }),
    ],
  },
  M("Vidro", { pos: [0, 2.5, 0], alfa: 0.4, cor: "#80c0ff" }),
  {
    tipo: "Elevador",
    nome: "Elevador",
    props: { pos: [-7, 1, 0] },
    filhos: [M("Chapa", { cor: "#ffcc00", lados: 11 })],
  },
];
cena("solto", "No3D", {}, comTudo);
cena("junto", "No3D", { juntarNoJogo: true }, comTudo);
cena("bairro", "Bairro", { juntarNoJogo: true }, pecas);
cena("escondido", "No3D", { juntarNoJogo: true, visivel: false }, pecas);
cena("espelho", "No3D", { juntarNoJogo: true, tamanhoZona: 0 }, [
  M("E0", { forma: "cone", escala: [-1, 1.4, 0.7], rot: [10, 40, 0] }),
  M("E1", { forma: "caixa", pos: [2, 0, 0] }),
]);
cena(
  "iguais",
  "No3D",
  { juntarNoJogo: true, tamanhoZona: 5 },
  Array.from({ length: 60 }, (_, i) =>
    M("I" + i, {
      forma: "esfera",
      lados: 40,
      pos: [(i % 10) * 3 - 14, 0.5, -Math.floor(i / 10) * 3],
    }),
  ),
);
cena(
  "tintas",
  "No3D",
  { juntarNoJogo: true, tamanhoZona: 0 },
  cores.map((tinta, i) => M("T" + i, { tinta, pos: [i * 2 - 3, 1, 0] }, "Pintada")),
);
cena(
  "tintas-soltas",
  "No3D",
  {},
  cores.map((tinta, i) => M("T" + i, { tinta, pos: [i * 2 - 3, 1, 0] }, "Pintada")),
);

try {
  const abre = async (nome) => {
    const g = await abrir(`${s.enderecoDoJogo(p)}index.html?cena=cenas/${nome}.cena.json`, {
      largura: 640,
      altura: 400,
    });
    await g.ate("window.__motor?.tempo > 0.4", 30000);
    await g.avaliar(
      "void (globalThis.C = __arvore.cena.obter('Cidade'), globalThis.O = (n) => C.obter(n).objetos[0], globalThis.dentro = () => (C._juntos ?? []).reduce((q, j) => q + j.pecas.size, 0))",
    );
    return g;
  };
  const a = await abre("solto");
  const b = await abre("junto");
  const nos2 = async (js) => {
    await a.avaliar(`void (${js})`);
    await b.avaliar(`void (${js})`);
    await pausa(350);
  };
  /** Quantos pixéis diferem a sério entre os dois jogos. */
  const difere = async (x = a, y = b, nome) => {
    const [i, k] = [await x.imagem(), await y.imagem()];
    if (fotos && nome) {
      writeFileSync(join(fotos, `juntar-${nome}-solto.png`), i);
      writeFileSync(join(fotos, `juntar-${nome}-junto.png`), k);
    }
    return x.avaliar(
      `(async () => { const le = async (b) => { const m = await createImageBitmap(await (await fetch("data:image/png;base64," + b)).blob()), c = new OffscreenCanvas(m.width, m.height).getContext("2d"); c.drawImage(m, 0, 0); return c.getImageData(0, 60, m.width, m.height - 60).data; }, p = await le("${i.toString("base64")}"), q = await le("${k.toString("base64")}"); let n = 0; for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 24) n++; return n; })()`,
    );
  };
  console.log("\nIgual ao que se vê com as peças soltas");
  const r = await b.avaliar("C._juntasResumo");
  const ch = async (g) => g.avaliar("__motor.render.estatisticas.chamadas");
  const [ca, cb] = [await ch(a), await ch(b)];
  console.log(
    `  ${ca} chamadas soltas, ${cb} juntas; previsto sem sombras ${r.chamadasAntes} -> ${r.chamadasDepois}`,
  );
  ve("menos chamadas", cb < ca, [ca, cb]);
  let d = await difere(a, b, "inicio");
  ve("a mesma imagem (com escalas e rotações)", d < 60, d);
  ve(
    "o vidro e o que está num elevador ficam de fora",
    await b.avaliar("!O('Vidro')._junto && !O('Elevador/Chapa')._junto && !!O('P3')._junto"),
  );

  console.log("\nAs peças continuam vivas");
  const n0 = await b.avaliar("dentro()");
  await nos2("C.obter('P2').pos[1] += 1.5");
  d = await difere(a, b, "mexida");
  ve(
    "mexer uma peça num guião vê-se, sem deixar a antiga no sítio",
    d < 60 && (await b.avaliar("dentro()")) === n0 - 1,
    [d, n0, await b.avaliar("dentro()")],
  );
  await nos2("C.obter('P6').definir('cor', '#ff00ff')");
  d = await difere();
  ve("pintar", d < 60, d);
  await nos2("C.obter('P8').visivel = false");
  d = await difere();
  ve("esconder", d < 60, d);
  await nos2("C.obter('P8').visivel = true");
  d = await difere();
  ve("e voltar a mostrar", d < 60, d);
  await nos2("C.obter('P11').libertar()");
  d = await difere(a, b, "apagada");
  ve("apagar", d < 60, d);
  const n1 = await b.avaliar("dentro()");
  await nos2("C.visivel = false");
  d = await difere();
  ve("esconder tudo", d < 60, d);
  await nos2("C.visivel = true");
  d = await difere();
  ve("e mostrar tudo não desfaz as malhas", d < 60 && (await b.avaliar("dentro()")) === n1, [
    d,
    n1,
  ]);
  await nos2("C.obter('Rua').visivel = false");
  d = await difere();
  ve("esconder uma rua inteira", d < 60, d);

  console.log("\nOutra vez");
  await nos2("C.juntarMalhas()");
  ve(
    "juntar duas vezes não perde nada, e apanha as que se tinham soltado",
    (await difere()) < 60 && (await b.avaliar("dentro()")) > n1 - 2,
    await b.avaliar("[dentro(), JSON.stringify(C._juntasResumo)].join()"),
  );
  await nos2("C.separarMalhas()");
  ve("separar repõe tudo", (await difere()) < 60 && (await b.avaliar("dentro()")) === 0);
  await nos2("C.juntarMalhas()");
  await nos2("C.pos[0] += 1");
  d = await difere(a, b, "cidade");
  ve("mexer a cidade inteira", d < 60, d);
  await b.avaliar("void C.juntarMalhas()");
  const f = await b.avaliar("__arvore.testarFugas(3)");
  ve("trocar de cena não deixa nada na placa", f.ok, f.diferenca);
  for (const [n, g] of [
    ["solto", a],
    ["junto", b],
  ]) {
    const e = g.consola.filter((x) => x.tipo === "erro" && !/favicon/.test(x.texto));
    ve(`0 erros na consola (${n})`, !e.length, e.slice(0, 3));
    await g.fechar();
  }

  console.log("\nQuando vale a pena");
  const i = await abre("iguais");
  ve(
    "60 esferas iguais já são uma chamada: ficam como estão",
    (await i.avaliar("dentro()")) === 0,
    await i.avaliar("C._juntasResumo"),
  );
  await i.fechar();
  const t = await abre("tintas");
  const u = await abre("tintas-soltas");
  ve(
    "materiais que só mudam na cor juntam-se numa chamada",
    await t.avaliar("C._juntasResumo.chamadasAntes === 4 && C._juntasResumo.chamadasDepois === 1"),
    await t.avaliar("C._juntasResumo"),
  );
  d = await difere(u, t, "tintas");
  ve("com as mesmas cores", d < 60, d);
  await t.fechar();
  await u.fechar();
  const e = await abre("espelho"); // uma peça espelhada, solta, sai do avesso (defeito antigo do motor): por isso não se compara a imagem
  ve(
    "uma peça espelhada fica com as faces para fora",
    (await e.avaliar(
      `(() => { const { posicao: p, normal: n, indices: x } = C._juntos[0].geo; let mal = 0; for (let i = 0; i < x.length; i += 3) { const [a, b, c] = [x[i] * 3, x[i + 1] * 3, x[i + 2] * 3], u = [0, 1, 2].map((k) => p[b + k] - p[a + k]), v = [0, 1, 2].map((k) => p[c + k] - p[a + k]), w = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; if (Math.hypot(...w) > 1e-6 && w[0] * n[a] + w[1] * n[a + 1] + w[2] * n[a + 2] <= 0) mal++; } return mal; })()`,
    )) === 0,
  );
  await e.fechar();
  const q = await abre("bairro");
  ve(
    "uma classe do jogo com pronto() seu também junta",
    (await q.avaliar("dentro()")) === 20,
    await q.avaliar("dentro()"),
  );
  await q.fechar();
  const h = await abre("escondido");
  ve("escondido no arranque: nada", (await h.avaliar("dentro()")) === 0);
  await h.avaliar("void (C.visivel = true)");
  await pausa(300);
  ve("junta-se quando aparece", (await h.avaliar("dentro()")) === 20, await h.avaliar("dentro()"));
  await h.fechar();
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
