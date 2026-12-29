// Medir o jogo a correr, fugas com guiões e verificador de guiões e ligações.   node testes/testar-medir.mjs [pasta das fotos]
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const obra = mkdtempSync(join(tmpdir(), "oficina-medir-"));
const fotos = process.argv[2];
process.env.OFICINA_CASA = join(obra, "casa");
process.env.OFICINA_SEM_BROWSER = "1";
mkdirSync(process.env.OFICINA_CASA);
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const { medirJogo, fugasDoJogo, sobe } = await import("../programa/nucleo/medidas.mjs");
const { verificarProjeto } = await import("../programa/nucleo/verificar.mjs");
const P = await import("../programa/nucleo/projetos.mjs");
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
    body: JSON.stringify({ tipo: "jogo", nome: "Medir", pasta }),
  })
).json();
const proj = P.achar(pasta);
const guiao = (nome, corpo) =>
  writeFileSync(
    join(pasta, `guioes/${nome}.js`),
    `import { Guiao } from "../motor/cena/index.js";\nexport default class extends Guiao {\n${corpo}\n}\n`,
  );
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
          { tipo: "Sol", nome: "Sol" },
          ...filhos,
        ],
      },
    }),
  );
const M = (nome, props = {}, mais = {}) => ({
  tipo: "Malha",
  nome,
  props: { forma: "caixa", ...props },
  ...mais,
});
guiao(
  "lento",
  "  atualizar() { const fim = performance.now() + 3; while (performance.now() < fim); }",
);
guiao(
  "limpo",
  "  pronto() { this.f = () => {}; addEventListener('resize', this.f); this.d = document.createElement('div'); document.body.append(this.d); }\n  sair() { removeEventListener('resize', this.f); this.d.remove(); }",
);
guiao(
  "fuga",
  "  pronto() { (globalThis.guardado ??= []).push(new Float64Array(40000)); addEventListener('resize', () => this.no); document.body.append(document.createElement('div')); }",
);
guiao("fugajs", "  pronto() { (globalThis.guardado ??= []).push(new Float64Array(40000)); }");
guiao(
  "fugagpu",
  "  pronto() { const gl = this.jogo.render.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 256, 256); gl.bindTexture(gl.TEXTURE_2D, null); (globalThis.tex ??= []).push(t); }",
);
guiao(
  "porta",
  "  static propriedades = { velocidade: { tipo: 'numero', valor: 1, min: 0, max: 5 }, cor: '#ff0000' };\n  static sinais = ['abriu'];\n  abrir() {}\n  fechar = () => {};",
);
guiao(
  "mau",
  "  pronto() { const a = this.arvore, era = a.diagnostico; a.diagnostico = function () { const r = era.call(a); for (const n of r?.porNo ?? []) n.tipo = { innerHTML: '<img src=data:, onerror=\"window.apanhado = 1\"><iframe></iframe>', onclick: 'x' }; return r; }; }",
);
guiao("torto", "  abrir( { ");
writeFileSync(
  join(pasta, "guioes/menu.js"),
  `import { Guiao } from "../motor/cena/index.js";\nimport { criarInterface } from "../motor/index.js";\nexport default class extends Guiao {\n  async pronto() { this.ouvir(window, "blur", () => {}); const ui = (globalThis.ui = await criarInterface({ dono: this, jogo: this.jogo.original ?? this.jogo, nome: "m" })); ui.hud.contador({ icone: "cristal", valor: 1 }); ui.ligarPausa({}); ui.pausar(); }\n}\n`,
);
cena("menu", [M("A", {}, { guiao: { ficheiro: "guioes/menu.js" } })]);
cena("gasto", [
  {
    tipo: "No3D",
    nome: "Casa",
    filhos: [
      M("Lento", {}, { guiao: { ficheiro: "guioes/lento.js" } }),
      M("Bola", { forma: "esfera", pos: [2, 1, 0] }),
    ],
  },
  M("Igual1", { pos: [-2, 0, 0] }),
  M("Igual2", { pos: [-4, 0, 0] }),
]);
cena("mau", [M("A", {}, { guiao: { ficheiro: "guioes/mau.js" } })]);
cena("limpa", [
  M("A", {}, { guiao: { ficheiro: "guioes/limpo.js" } }),
  { tipo: "CorpoDinamico", nome: "Cai", props: { pos: [0, 4, 0] }, filhos: [M("Forma")] },
]);
cena("fuga", [M("A", {}, { guiao: { ficheiro: "guioes/fuga.js" } })]);
cena("fugajs", [M("A", {}, { guiao: { ficheiro: "guioes/fugajs.js" } })]);
cena("fugagpu", [M("A", {}, { guiao: { ficheiro: "guioes/fugagpu.js" } })]);

try {
  console.log("\nMedir o jogo");
  const m = await medirJogo(s, proj, { cena: "cenas/gasto.cena.json", segundos: 2 });
  const de = (c) => m.porNo.find((x) => x.caminho === c) ?? {};
  ve(
    "o nó com um guião de 3 ms aparece com 3 ms",
    de("Raiz/Casa/Lento").msProprio > 2.8 && de("Raiz/Casa/Lento").msProprio < 4.5,
    de("Raiz/Casa/Lento"),
  );
  ve(
    "o pai soma os filhos, mas não os conta como seus",
    de("Raiz/Casa").ms >= de("Raiz/Casa/Lento").ms && de("Raiz/Casa").msProprio < 0.5,
    de("Raiz/Casa"),
  );
  ve("o CPU do jogo inclui o guião", m.msCpu > 2.8, m.msCpu);
  ve(
    "caixas iguais dividem a chamada",
    Math.abs(de("Raiz/Igual1").chamadas - 0.3) < 0.06 && de("Raiz/Casa/Bola").chamadas === 1,
    [de("Raiz/Igual1"), de("Raiz/Casa/Bola")],
  );
  ve(
    "a memória na placa conta o ecrã e as imagens de trabalho",
    m.memoriaGpu > 1280 * 720 * 8,
    m.memoriaGpu,
  );
  ve(
    "sem erros na consola",
    !m.consola.some((x) => x.tipo === "erro" && !/favicon/.test(x.texto)),
    m.consola,
  );

  console.log("\nQuem não mede não paga");
  const g = await abrir(`${s.enderecoDoJogo(p)}index.html?cena=cenas/gasto.cena.json`, {
    largura: 640,
    altura: 400,
  });
  const js = (x) => g.avaliar(x);
  await g.ate("window.__motor?.tempo > 0.4", 30000);
  ve(
    "sem perguntar, não há medidor nem consultas à placa",
    await js(
      "!__arvore._medidor && __motor.render.medirGpu === false && !__motor.render._consultasGpu.length && !Object.hasOwn(__arvore.cena, '_passo')",
    ),
  );
  await js("void __arvore.diagnostico()");
  await pausa(700);
  ve(
    "a medir, liga",
    await js("__motor.render.medirGpu === true && Object.hasOwn(__arvore.cena, '_passo')"),
  );
  ve(
    "um nó que nasce a meio também se mede",
    await js(
      "(() => { const n = __arvore.cenas.criar({ tipo: 'No3D', nome: 'Novo' }); __arvore.cena.juntar(n); const ok = Object.hasOwn(n, '_passo'); __arvore.cena.tirar(n); return ok && !Object.hasOwn(n, '_passo'); })()",
    ),
  );
  await pausa(4600);
  ve(
    "4 s sem perguntas e desliga-se sozinho, sem deixar rasto",
    await js(
      "__motor.render.medirGpu === false && !Object.hasOwn(__arvore.cena, '_passo') && !Object.hasOwn(__arvore.cena.obter('Casa/Lento'), '_desenho')",
    ),
  );
  const mem = await js(
    "(() => { const r = __motor.render, gl = r.gl, a = r.memoriaGpu(), t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 512, 512); const b = r.memoriaGpu(); gl.deleteTexture(t); const x = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, x); gl.bufferData(gl.ARRAY_BUFFER, 1000, gl.STATIC_DRAW); gl.bufferData(gl.ARRAY_BUFFER, 3000, gl.STATIC_DRAW); const c = r.memoriaGpu(); gl.deleteBuffer(x); return [b - a, c - a, r.memoriaGpu() - a]; })()",
  );
  ve(
    "a memória sobe e desce ao byte",
    mem[0] === 512 * 512 * 4 && mem[1] === 3000 && mem[2] === 0,
    mem,
  );
  await g.fechar();

  console.log("\nFugas, com guiões");
  ve(
    "a regra: subir sempre é fuga, subir uma vez não",
    sobe([1, 2, 3, 4]) &&
      !sobe([1, 5, 5, 5, 5, 5]) &&
      !sobe([5, 4, 5, 4, 5]) &&
      !sobe([0, 10, 20, 30], 50),
  );
  const quais = (r) => r.contas.filter((c) => c.fuga).map((c) => c.chave);
  const F = (c) => fugasDoJogo(s, proj, { cena: `cenas/${c}.cena.json`, vezes: 4 });
  const limpa = await F("limpa");
  ve("um guião que arruma tudo não tem fugas", limpa.ok && !limpa.erros.length, limpa);
  ve(
    "conta nós e corpos",
    limpa.contas.find((c) => c.chave === "corpos").depois === 1 &&
      limpa.contas.find((c) => c.chave === "nos").depois >= 6,
    limpa.contas,
  );
  const f1 = await F("fuga");
  const q = quais(f1);
  ve(
    "apanha elementos da página, ouvintes e memória do JavaScript",
    !f1.ok && ["pagina", "ouvintes", "memoriaJs"].every((x) => q.includes(x)),
    q,
  );
  ve(
    "e não acusa a placa gráfica, que está limpa",
    !["texturas", "malhas", "buffers", "programas"].some((x) => q.includes(x)),
    q,
  );
  const f3 = await F("fugajs");
  ve(
    "uma fuga só de memória do JavaScript confirma-se com mais voltas",
    quais(f3).join() === "memoriaJs" && f3.vezes === 10,
    [quais(f3), f3.vezes],
  );
  const f2 = await F("fugagpu");
  ve(
    "apanha uma textura esquecida, com o tamanho certo",
    quais(f2).includes("texturas") &&
      quais(f2).includes("memoriaGpu") &&
      f2.contas.find((c) => c.chave === "memoriaGpu").depois -
        f2.contas.find((c) => c.chave === "memoriaGpu").antes ===
        4 * 256 * 256 * 4,
    f2.contas,
  );

  const fm = await F("menu");
  ve(
    "uma interface com dono desmonta-se com a cena",
    fm.ok && !fm.erros.length,
    quais(fm).concat(fm.erros),
  );
  const gm = await abrir(`${s.enderecoDoJogo(p)}index.html?cena=cenas/menu.cena.json`, {
    largura: 640,
    altura: 400,
  });
  await gm.ate("window.ui?.aberta", 30000);
  ve(
    "e, ao sair, o jogo deixa de estar em pausa e as teclas voltam ao jogo",
    JSON.stringify(
      await gm.avaliar(
        "(async () => { const j = __motor, a = [j.pausado, j.input.bloqueado], era = ui; __arvore.irPara('cenas/limpa.cena.json'); await new Promise((r) => setTimeout(r, 900)); era.titulo({ titulo: 'tarde' }); return [...a, era.desligada, j.pausado, j.input.bloqueado, document.querySelectorAll('.ui-raiz').length]; })()",
      ),
    ) === "[true,true,true,false,false,0]",
    await gm.avaliar(
      "[ui.desligada, __motor.pausado, __arvore.cena?.cena, document.querySelectorAll('.ui-raiz').length]",
    ),
  );
  await gm.fechar();

  console.log("\nNo editor");
  const e = await abrir(s.url + "#" + p.id, { largura: 1440, altura: 900, quadros: true });
  const ed = (x) => e.avaliar(x);
  const T = "(document.querySelector('.medir')?.innerText ?? '')";
  await e.ate("!!window.__oficina?.E.vista", 35000);
  await ed("void __oficina.acoes.abrir('cenas/gasto.cena.json')");
  await pausa(1200);
  await ed("void __oficina.E.medir.abrir('desempenho')");
  ve(
    "parado, mede a vista",
    await e.ate(`/A vista do editor/.test(${T}) && /Lento/.test(${T})`, 10000),
    await ed(T),
  );
  await ed(
    "void [...document.querySelectorAll('.medir .bt')].find((b) => b.innerText.trim() === 'Correr e medir').click()",
  );
  ve(
    "a correr, mede o jogo, com os ms do guião",
    await e.ate(
      `/O jogo a correr/.test(${T}) && [...document.querySelectorAll('.medir tbody tr')].some((l) => l.cells[0].innerText === 'Lento' && +l.cells[3].innerText.replace(',', '.') > 2.5)`,
      30000,
    ),
    await ed(T),
  );
  await ed(
    "void [...document.querySelectorAll('.medir .medir-no')].find((b) => b.innerText === 'Lento').focus()",
  );
  await pausa(2300);
  ve(
    "a tabela refaz-se sem tirar o foco do teclado",
    (await ed("document.activeElement?.innerText")) === "Lento",
    await ed("document.activeElement?.outerHTML?.slice(0, 200)"),
  );
  ve(
    "cada linha da tabela ocupa uma só linha",
    await ed(
      "[...document.querySelectorAll('.medir tbody tr')].every((l) => new Set([...l.cells].map((c) => Math.round(c.getBoundingClientRect().top))).size === 1)",
    ),
  );
  if (fotos) writeFileSync(join(fotos, "medir-jogo.png"), await e.imagem());
  await ed("void __oficina.parar()");
  ve("ao parar, volta à vista", await e.ate(`/A vista do editor/.test(${T})`, 10000));
  await ed("void __oficina.E.medir.abrir('desempenho')");
  await ed("void __oficina.jogar('cenas/mau.cena.json')");
  await e.ate(`/O jogo a correr/.test(${T}) && /Raiz/.test(${T})`, 30000);
  await pausa(1500);
  ve(
    "um jogo que responde com HTML em vez de texto não mete código no editor",
    (await ed(
      "window.apanhado === undefined && !document.querySelector('.medir img, .medir iframe')",
    )) &&
      (await ed("/object Object/.test(document.querySelector('.medir tbody')?.innerText ?? '')")),
    await ed(T),
  );
  ve(
    "e código solto na página do editor não corre",
    await ed(
      "(async () => { const d = document.createElement('div'); d.innerHTML = '<img src=data:, onerror=\"window.apanhado = 1\">'; document.body.append(d); await new Promise((r) => setTimeout(r, 500)); d.remove(); return window.apanhado === undefined; })()",
    ),
  );
  await ed("void __oficina.parar()");
  await pausa(400);
  await ed("void __oficina.acoes.abrir('cenas/fuga.cena.json')");
  await pausa(900);
  await ed("void __oficina.E.medir.abrir('fugas')");
  await ed(
    "void [...document.querySelectorAll('.medir .bt')].find((b) => b.innerText.trim() === 'Testar fugas').click()",
  );
  ve(
    "o teste de fugas diz o que sobe",
    await e.ate(`/Atenção: sobe a cada troca de cena:.*ouvintes de eventos/.test(${T})`, 60000),
    await ed(T),
  );
  if (fotos) writeFileSync(join(fotos, "medir-fugas.png"), await e.imagem());
  const mal = e.consola.filter(
    (x) => x.tipo === "erro" && !/favicon|Content Security Policy/.test(x.texto),
  );
  ve("sem erros na consola", !mal.length, mal);
  await e.fechar();

  console.log("\nVerificar guiões e ligações");
  const boa = await verificarProjeto(proj);
  ve("as cenas boas passam", boa.ok && !boa.avisos.length, [boa.erros, boa.avisos]);
  const G = (props) => ({ guiao: { ficheiro: "guioes/porta.js", props } });
  cena("ma", [
    M(
      "Porta",
      {},
      {
        ...G({ velocidade: 9, cor: "vermelho", antiga: 1 }),
        ligacoes: [
          { sinal: "abriu", para: ".", metodo: "abrir" },
          { sinal: "abriu", para: ".", metodo: "fechar" },
          { sinal: "abriu", para: ".", metodo: "explodir" },
          { sinal: "inventado", para: ".", metodo: "abrir" },
          { sinal: "abriu", para: "../Sol", metodo: "voar" },
        ],
      },
    ),
    M(
      "Torta",
      { pos: [1, "x", 2] },
      {
        guiao: { ficheiro: "guioes/torto.js" },
        ligacoes: [{ sinal: "x", para: ".", metodo: "y" }],
      },
    ),
  ]);
  const r = await verificarProjeto(proj);
  const er = r.erros.map((x) => x.mensagem).join(" | ");
  const av = r.avisos.map((x) => x.mensagem).join(" | ");
  ve(
    "propriedade do guião: cor inválida e fora dos limites",
    /guião, «cor»/.test(er) && /guião, «velocidade» = 9 acima/.test(av),
    [er, av],
  );
  ve("propriedade que o guião já não tem", /já não tem a propriedade «antiga»/.test(av), av);
  ve(
    "método que não existe, no guião e num nó do motor",
    /«Porta» não tem o método explodir/.test(er) && /«Sol» não tem o método voar/.test(er),
    er,
  );
  ve(
    "um método escrito como campo da classe não é acusado",
    !/método (abrir|fechar)\(/.test(er),
    er,
  );
  ve(
    "sinal que ninguém declara",
    /«inventado»: este nó não declara/.test(av) && !/«abriu»: este nó/.test(av),
    av,
  );
  ve(
    "guião com erro de sintaxe, dito uma vez",
    (er.match(/o guião tem um erro/g) ?? []).length === 1 &&
      r.erros.some((x) => x.cena === "guioes/torto.js"),
    r.erros,
  );
  ve("posição estragada", /«pos»/.test(er), er);
} finally {
  await fechar();
  s.parar();
  setTimeout(() => {
    try {
      rmSync(obra, { recursive: true, force: true });
    } catch {
      /* em uso */
    }
    console.log(`\n${passou} certos, ${falhou} falhados`);
    process.exit(falhou ? 1 : 0);
  }, 500);
}
