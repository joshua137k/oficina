// Completar código e procurar em tudo, com o motor verdadeiro e no editor.   node testes/testar-completar.mjs [pasta para as fotos]
import {
  appendFileSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const casa = mkdtempSync(join(tmpdir(), "oficina-completar-"));
const fotos = process.argv[2];
process.env.OFICINA_CASA = join(casa, "casa");
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const P = await import("../programa/nucleo/projetos.mjs");
const { procurar } = await import("../programa/nucleo/procura.mjs");
const { sugerir, cadeia, doFicheiro } = await import("../programa/editor/completar.js");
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
mkdirSync(join(pasta, "recursos"), { recursive: true });
writeFileSync(join(pasta, "recursos/passo.wav"), "x");
writeFileSync(join(pasta, "recursos/moeda.glb"), "x");
const GUIAO = `// a porta que abre
import { Guiao } from "../motor/cena/index.js";

export default class extends Guiao {
  static propriedades = { velocidade: 2, chaves: { tipo: "inteiro", valor: 3, rotulo: "Chaves precisas" } };
  static sinais = ["abriu"];

  pronto() {
    this.jogador = this.obter("../Jogador");
    this.conta = [];
  }
  abrirPorta(quem, { depressa = false } = {}) {
    const alvo = this.obter("../Jogador"), lista = this.grupo("moedas");
    // AQUI
  }
}
`;
writeFileSync(join(pasta, "guioes/porta.js"), GUIAO);
writeFileSync(
  join(pasta, "guioes/outro.js"),
  "// não faz nada: só a Coração de pedra\nexport const PORTA_ABERTA = 1;\n",
);
writeFileSync(
  join(pasta, "cenas/principal.cena.json"),
  JSON.stringify({
    formato: 1,
    raiz: N("No3D", "Raiz", {}, [
      N("Ambiente", "Ar"),
      N("Personagem", "Jogador", { pos: [0, 1, 0] }, [N("LuzPonto", "Lanterna")], {
        grupos: ["jogador"],
      }),
      N("Malha", "Porta", { cor: "#a06a35", tamanho: [2, 3, 0.2] }, [], {
        guiao: { ficheiro: "guioes/porta.js", props: { chaves: 5 } },
      }),
      N("Malha", "Coração", { cor: "#ff0055" }, [], { grupos: ["moedas"] }),
    ]),
  }),
);
writeFileSync(
  join(pasta, "cenas/cave.cena.json"),
  JSON.stringify({
    formato: 1,
    raiz: N("No3D", "Cave", {}, [
      N("No3D", "Zona", {}, [
        N("Malha", "Porta", { cor: "#111111" }),
        N("Malha", "Porta", { cor: "#a06a35" }),
      ]),
    ]),
  }),
);
try {
  console.log("\nLer uma cadeia");
  const C = (t) => JSON.stringify(cadeia(t));
  ve(
    'this.obter("A/B").pos',
    C('x = this.obter("A/B").pos') === '[["this"],["obter","\\"A/B\\""],["pos"]]',
    C('x = this.obter("A/B").pos'),
  );
  ve("com ?. e índices", C("a?.b[0].c") === '[["a"],["b"],["[]"],["c"]]', C("a?.b[0].c"));
  ve("um espalhar não é uma cadeia", C("[...lista") === '[["lista"]]', C("[...lista"));
  ve(
    "argumentos com parênteses",
    C("f(g(1), (2)).h") === '[["f","g(1), (2)"],["h"]]',
    C("f(g(1), (2)).h"),
  );
  const df = doFicheiro(GUIAO);
  ve(
    "o que é deste guião",
    df.velocidade &&
      df.chaves &&
      df.jogador &&
      df.conta &&
      df.abrirPorta?.[1] === "quem, { depressa = false } = {}" &&
      !df.tipo &&
      !df.rotulo,
    df,
  );

  const e = await abrir(s.url + "#" + p.id, { largura: 1440, altura: 900, quadros: true });
  const js = (c) => e.avaliar(c);
  await e.ate("window.__oficina?.E.vista?.estatisticas().then((x) => x.nos >= 5)", 40000);
  const t0 = Date.now();
  const c = await js("__oficina.contextoDe('guioes/porta.js')");
  const ms = Date.now() - t0;
  const classes = Object.values(c.api?.classes ?? {});
  const membros = classes.flatMap((k) => Object.values(k.m));
  const comDoc = membros.filter((m) => m[2]).length;
  console.log(
    `\nLido do motor em ${ms} ms: ${classes.length} classes, ${membros.length} membros, ${comDoc} com explicação, ${(JSON.stringify(c.api).length / 1024).toFixed(0)} KB`,
  );
  ve("lê as classes do motor", classes.length > 50 && membros.length > 800 && comDoc > 200, [
    classes.length,
    membros.length,
    comDoc,
  ]);
  // o que se propõe ao escrever isto no sítio do comentário AQUI
  const pede = (t, pedido = false) => {
    const texto = GUIAO.replace("// AQUI", t);
    const pos = GUIAO.indexOf("// AQUI") + t.length;
    const r = sugerir({ texto, pos, pedido, ...c });
    return {
      ...r,
      nomes: r.itens.map((i) => i.nome),
      um: (n) => r.itens.find((i) => i.nome === n),
    };
  };
  const tem = (nome, t, quer, naoQuer = [], pedido = false) => {
    const r = pede(t, pedido);
    ve(
      `${nome}: ${t}`,
      quer.every((q) => r.nomes.includes(q)) && !naoQuer.some((q) => r.nomes.includes(q)),
      r.nomes.slice(0, 25),
    );
    return r;
  };
  console.log("\nPropor");
  const eu = tem(
    "o guião",
    "this.",
    [
      "no",
      "jogo",
      "arvore",
      "input",
      "obter",
      "ligar",
      "esperar",
      "velocidade",
      "abrirPorta",
      "jogador",
    ],
    ["_falhou", "constructor"],
  );
  ve(
    "primeiro o que é deste guião",
    eu.itens.slice(0, 4).every((i) => df[i.nome]),
    eu.nomes.slice(0, 6),
  );
  ve(
    "com a explicação do motor",
    /Outro nó da cena/.test(eu.um("obter")?.doc) && eu.um("obter").args === "(caminho)",
    eu.um("obter"),
  );
  const no = tem(
    "o nó é uma Malha",
    "this.no.",
    ["cor", "tamanho", "pos", "libertar", "visivel"],
    ["levar", "irAte"],
  );
  ve(
    "as propriedades trazem o que o Inspetor diz, ou a forma que têm",
    /Posição/.test(no.um("pos")?.doc) && /#ff8800/.test(no.um("cor")?.doc),
    [no.um("pos"), no.um("cor")],
  );
  tem("um nó por caminho", 'this.obter("../Jogador").', ["levar", "irAte", "curar", "vida"]);
  tem("uma constante", "alvo.", ["levar", "irAte"]);
  tem("uma propriedade posta no pronto()", "this.jogador.", ["levar", "vida"]);
  tem("um filho", 'this.obter("../Jogador/Lanterna").', ["intensidade", "alcance"], ["levar"]);
  tem("o jogo", "this.jogo.", ["tempo", "render", "som", "calculo", "fisica", "pausado"]);
  tem("o desenho", "this.jogo.render.", ["criar", "qualidade", "camara"]);
  tem("a câmara, que é um objeto simples", "this.jogo.render.camara.", ["fov", "longe"]);
  tem("a física, que o editor não tem ligada", "this.jogo.fisica.", ["raio"]);
  tem("os controlos", "this.input.", ["premido", "botao", "eixo"]);
  tem("a árvore", "this.arvore.", ["grupo", "irPara", "pausada"]);
  tem("uma lista", "lista.", ["forEach", "length"]);
  tem("uma lista posta em this", "this.conta.", ["push"]);
  tem("um vetor", "this.no.pos.", ["map"], ["libertar"]);
  tem("Math", "Math.", ["hypot", "PI"]);
  tem("um sinal", 'this.no.sinal("x").', ["ligar"]);
  const pre = pede("this.no.lib");
  ve(
    "filtra pelo que se escreveu, e diz onde começa",
    pre.nomes[0] === "libertar" && pre.de === GUIAO.indexOf("// AQUI") + 8,
    pre,
  );
  ve("não liga a maiúsculas", pede("this.jogo.REN").nomes[0] === "render");
  tem("nós", 'this.obter("', ["../Jogador", "../Jogador/Lanterna", "../Coração", ".."].slice(0, 3));
  tem(
    "nós a partir da raiz",
    'this.arvore.cena.obter("',
    ["Jogador", "Jogador/Lanterna"],
    ["../Jogador"],
  );
  tem("sinais do outro nó", 'this.ligar(this.jogador, "', ["morreu", "levou"]);
  tem("sinais deste", 'this.emitir("', ["abriu"]);
  tem("grupos", 'this.grupo("', ["moedas", "jogador"]);
  tem("ações", 'if (this.input.premido("', ["saltar"]);
  tem(
    "ficheiros",
    'x("recursos/',
    ["recursos/passo.wav", "recursos/moeda.glb"],
    ["guioes/porta.js"],
  );
  tem("cenas", 'this.arvore.irPara("', ["cenas/cave.cena.json"]);
  tem("palavras e nomes do ficheiro", "ret", ["return"]);
  tem("locais", "ali", [], ["this"]);
  ve("locais do ficheiro", pede("alv").nomes[0] === "alvo", pede("alv").nomes);
  for (const t of ["// this.", 'x = "olá this', "/* this.", "5.", "const no", "x", "nadaDisto."])
    ve("não propõe nada: " + t, !pede(t).itens.length, pede(t).nomes.slice(0, 5));
  const corpo = GUIAO.replace("  abrirPorta(", "  at\n  abrirPorta(");
  const ciclo = sugerir({ texto: corpo, pos: corpo.indexOf("  at\n") + 4, ...c });
  ve(
    "no corpo da classe propõe o que o motor chama",
    ciclo.itens[0]?.nome === "atualizar" && /atualizar\(dt\) \{/.test(ciclo.itens[0].insere),
    ciclo.itens.slice(0, 3),
  );
  ve(
    "sem motor nem cena aberta não rebenta",
    sugerir({ texto: "this.", pos: 5, api: null }).itens.length === 0 &&
      sugerir({ texto: "Math.", pos: 5, api: null }).itens.length > 5,
  );
  const t1 = performance.now();
  const grande = GUIAO.repeat(150) + "this.";
  for (let i = 0; i < 5; i++) sugerir({ texto: grande, pos: grande.length, ...c });
  const cada = (performance.now() - t1) / 5;
  console.log(`   num ficheiro de ${(grande.length / 1024).toFixed(0)} KB: ${cada.toFixed(1)} ms`);
  ve("num ficheiro enorme demora menos de 40 ms", cada < 40, cada);

  console.log("\nNo editor de código");
  await js("__oficina.acoes.abrir('guioes/porta.js')");
  await e.ate("!!document.querySelector('.codigo textarea')");
  await js(
    `globalThis.A = document.querySelector(".codigo textarea"), globalThis.S = document.querySelector(".completar"), globalThis.em = (t) => { const i = A.value.indexOf(t); A.focus(); A.setSelectionRange(i, i + t.length); }, 0`,
  );
  const escreve = async (t) => {
    for (const l of t) {
      await e.pedir("Input.dispatchKeyEvent", {
        type: "keyDown",
        text: l,
        key: l,
        unmodifiedText: l,
      });
      await e.pedir("Input.dispatchKeyEvent", { type: "keyUp", key: l });
    }
    await pausa(150);
  };
  const tecla = async (key, code = key, vk = 0, modifiers = 0) => {
    await e.pedir("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key,
      code,
      windowsVirtualKeyCode: vk,
      modifiers,
    });
    await e.pedir("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code,
      windowsVirtualKeyCode: vk,
      modifiers,
    });
    await pausa(120);
  };
  await js("em('// AQUI')");
  await escreve("this.jogador.lev");
  ve(
    "a lista abre ao escrever",
    await js("!S.hidden && S.querySelector('[aria-selected=true] .nome').textContent === 'levar'"),
    await js("[S.hidden, S.textContent.slice(0, 200)]"),
  );
  if (fotos) writeFileSync(join(fotos, "completar.png"), await e.imagem());
  await tecla("Enter", "Enter", 13);
  ve(
    "Enter aceita, com o cursor entre os parênteses",
    await js(
      "A.value.includes('this.jogador.levar()') && A.value.slice(A.selectionStart - 1, A.selectionStart + 1) === '()' && S.hidden",
    ),
    await js("[A.value.slice(A.selectionStart - 30, A.selectionStart + 5), S.hidden]"),
  );
  await escreve("5");
  await tecla("End", "End", 35);
  await tecla("Enter", "Enter", 13);
  await escreve("this.");
  const n0 = await js("S.querySelectorAll('.proposta').length");
  await tecla("ArrowDown", "ArrowDown", 40);
  await tecla("ArrowDown", "ArrowDown", 40);
  const nome = await js("S.querySelector('[aria-selected=true] .nome').textContent");
  const linha = await js("A.selectionStart");
  await tecla("Escape", "Escape", 27);
  ve(
    "setas escolhem sem mexer no cursor, e Esc fecha sem sair do código",
    n0 > 10 &&
      nome !== "" &&
      linha === (await js("A.selectionStart")) &&
      (await js("S.hidden && document.activeElement === A")),
    [n0, nome],
  );
  await tecla(" ", "Space", 32, 2);
  ve("Ctrl+Espaço volta a abrir", await js("!S.hidden"));
  await tecla("ArrowLeft", "ArrowLeft", 37);
  ve("andar com o cursor fecha", await js("S.hidden"));
  await tecla("End", "End", 35);
  await escreve("no.po");
  await js("void (globalThis.antesDoTab = A.value)");
  await tecla("Tab", "Tab", 9);
  ve(
    "Tab aceita uma propriedade sem parênteses",
    await js("A.value.includes('this.no.pos\\n')"),
    await js("A.value.slice(A.selectionStart - 40, A.selectionStart + 5)"),
  );
  await e.pedir("Input.dispatchKeyEvent", {
    type: "rawKeyDown",
    key: "z",
    code: "KeyZ",
    windowsVirtualKeyCode: 90,
    modifiers: 2,
    commands: ["undo"],
  });
  await pausa(150);
  ve(
    "Ctrl+Z desfaz o que se aceitou, e mais nada",
    await js("A.value === globalThis.antesDoTab"),
    await js(
      "[A.value.slice(A.selectionStart - 40, A.selectionStart + 5), antesDoTab.slice(-120)]",
    ),
  );
  await escreve(" // this.");
  ve("num comentário não abre", await js("S.hidden"));

  console.log("\nProcurar em tudo");
  const r = procurar(p, "porta");
  ve(
    "nós de todas as cenas, com o sítio certo",
    r.nos
      .filter((n) => n.onde === "nome")
      .map((n) => n.ficheiro + n.indices.join())
      .join("|") === "cenas/cave.cena.json0,0|cenas/cave.cena.json0,1|cenas/principal.cena.json2",
    r.nos,
  );
  ve(
    "e o texto dos guiões, com linha e coluna",
    r.linhas.some((l) => l.ficheiro === "guioes/porta.js" && l.linha === 1 && l.coluna === 6) &&
      r.linhas.some((l) => l.trecho.slice(l.em, l.em + l.n) === "PORTA"),
    r.linhas,
  );
  ve(
    "sem acentos nem maiúsculas encontra «Coração»",
    procurar(p, "coracao").nos.length === 1 && procurar(p, "coracao").linhas.length === 1,
  );
  ve("exatamente igual, não", procurar(p, "coracao", { igual: true }).nos.length === 0);
  ve(
    "palavra inteira",
    procurar(p, "porta", { palavra: true }).linhas.every((l) => !/PORTA_/.test(l.trecho)) &&
      procurar(p, "port", { palavra: true }).linhas.length === 0,
  );
  ve(
    "propriedades: a cor e quem a usa",
    procurar(p, "#a06a35").nos.length === 2 &&
      procurar(p, "chaves").nos.some((n) => n.onde === "guião: chaves" && n.valor === "5"),
    procurar(p, "chaves").nos,
  );
  {
    appendFileSync(join(pasta, "backoffice/src/jogo.rs"), "// abre a porta em Rust\n");
    const l = procurar(p, "porta").linhas.map((x) => x.ficheiro.startsWith("backoffice/"));
    ve(
      "o que é do jogo vem antes da física em Rust",
      l[0] === false && l.at(-1) === true && l.indexOf(true) > l.lastIndexOf(false),
      l,
    );
  }
  ve(
    "o motor fica de fora, e o limite avisa",
    !procurar(p, "class", { limite: 2000 }).linhas.some((l) => l.ficheiro.startsWith("motor/")) &&
      procurar(p, "o", { limite: 5 }).mais &&
      procurar(p, "o", { limite: 5 }).nos.length + procurar(p, "o", { limite: 5 }).linhas.length ===
        5,
  );
  let erro = 0;
  for (const x of ["", "  ", "a\nb", "x".repeat(300)])
    try {
      procurar(p, x);
    } catch {
      erro++;
    }
  ve("pedidos sem sentido dão erro", erro === 4, erro);
  const D = "document.querySelector('dialog.procurar')";
  await tecla("f", "KeyF", 70, 10);
  ve(
    "Ctrl+Shift+F abre, também a partir do código",
    await js(`!!${D} && document.activeElement === ${D}.querySelector('input[type=search]')`),
  );
  await escreve("AQUI".toLowerCase());
  await pausa(250);
  await js(
    `(() => { const c = ${D}.querySelector('input[type=search]'); c.value = 'levar(5'; c.dispatchEvent(new Event('input')); })()`,
  );
  await e.ate(`${D}.querySelector('.achado')?.textContent.includes('levar(5')`, 4000);
  ve(
    "o que ainda não se guardou também se encontra",
    (await js(`${D}.textContent`)).includes("this.jogador.levar(5)") &&
      !readFileSync(join(pasta, "guioes/porta.js"), "utf8").includes("levar(5"),
  );
  await js(
    `(() => { const c = ${D}.querySelector('input[type=search]'); c.value = 'porta'; c.dispatchEvent(new Event('input')); })()`,
  );
  await e.ate(`${D}.querySelectorAll('.achado').length > 5`, 4000);
  if (fotos) writeFileSync(join(fotos, "procurar.png"), await e.imagem());
  const alvo = await js(
    `[...${D}.querySelectorAll('.achado')].findIndex((l) => l.querySelector('.onde').textContent === 'cave › Cave/Zona/Porta')`,
  );
  for (let i = 0; i <= alvo; i++) await tecla("ArrowDown", "ArrowDown", 40);
  await tecla("Enter", "Enter", 13);
  await e.ate("__oficina.E.aba?.doc?.escolhidos.length === 1", 8000);
  ve(
    "Enter abre a cena certa e escolhe o nó certo (há dois com o mesmo nome)",
    await js(
      "(() => { const d = __oficina.E.aba.doc; return d.ficheiro === 'cenas/cave.cena.json' && d.escolhido === d.raiz.filhos[0].filhos[1] && !document.querySelector('dialog.procurar'); })()",
    ),
    await js("__oficina.E.aba.caminho"),
  );
  await js("document.body.focus()");
  await tecla("p", "KeyP", 80, 2);
  ve("Ctrl+P também abre", await js(`!!${D}`));
  await js(
    `(() => { const c = ${D}.querySelector('input[type=search]'); c.value = 'PORTA_ABERTA'; c.dispatchEvent(new Event('input')); })()`,
  );
  await e.ate(`${D}.querySelectorAll('.achado').length === 1`, 4000);
  await tecla("Enter", "Enter", 13);
  await pausa(500);
  ve(
    "num texto vai à linha e à coluna",
    await js(
      "__oficina.E.aba.caminho === 'guioes/outro.js' && (() => { const a = document.querySelector('.codigo textarea'); return a.value.slice(a.selectionStart).startsWith('PORTA_ABERTA'); })()",
    ),
    await js("__oficina.E.aba.caminho"),
  );
  await tecla("p", "KeyP", 80, 2);
  await tecla("Escape", "Escape", 27);
  ve(
    "Esc fecha e volta ao código",
    await js(`!${D} && document.activeElement.matches('.codigo textarea')`),
  );
  const mal = e.consola.filter((x) => x.tipo === "erro" && !/favicon/.test(x.texto));
  ve("sem erros na consola", !mal.length, mal.slice(0, 3));
  await e.fechar();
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
