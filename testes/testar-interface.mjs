// Cenas de interface: faz no editor, com o rato e o Inspetor, um HUD (vida, mana, 3 magias, 4 poções, mapa) e um inventário com separadores.
// Depois joga com ele. Sem uma linha de CSS.   node testes/testar-interface.mjs [pasta para as imagens]
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const obra = mkdtempSync(join(tmpdir(), "oficina-interface-"));
process.env.OFICINA_CASA = join(obra, "casa");
mkdirSync(process.env.OFICINA_CASA);
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const fotos = process.argv[2] ?? null;
const s = await criarServidor({});
const jogo = join(obra, "jogo");
let passou = 0;
let falhou = 0;
const ve = (nome, ok, extra = "") => {
  ok ? passou++ : falhou++;
  console.log(`${ok ? "  certo" : "FALHOU "}  ${nome}${ok ? "" : "  " + JSON.stringify(extra)}`);
};
const post = async (n, d) => {
  const r = await fetch(s.url + "api/" + n, { method: "POST", body: JSON.stringify(d) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.erro);
  return j;
};
const p = await post("criar", { tipo: "jogo", nome: "Interface", pasta: jogo });

const g = await abrir(s.url + "#" + p.id, { largura: 1500, altura: 900, quadros: true });
const js = (c) => g.avaliar(c);
const naV = (c) => g.em(/\/vista\//, c);
const foto = async (n) => {
  if (fotos) writeFileSync(join(fotos, `interface-${n}.png`), await g.imagem());
};
await g.ate("!!window.__oficina?.E.vista", 40000);
await pausa(400);
await js(
  `globalThis.D = () => __oficina.E.aba.doc; globalThis.no = (c) => c === "." ? D().raiz : D().seguir(D().raiz._id, c); globalThis.sel = (c) => __oficina.acoes.escolher([no(c)._id]); void 0`,
);
const assenta = async () => {
  await js("__oficina.espera().then(() => 1)");
  await pausa(120);
};
const props = (c) => js(`no(${JSON.stringify(c)})?.props ?? {}`);
const sel = async (c) => {
  await js(`sel(${JSON.stringify(c)})`);
  await assenta();
};
/** Junta um nó pelo diálogo, como se faz à mão: escreve-se o nome e carrega-se em Enter. */
const junta = async (pai, tipo, nome = null) => {
  await sel(pai);
  await js("void __oficina.acoes.juntarNo()");
  await pausa(150);
  await js(
    `(() => { const q = document.querySelector("dialog input[type=search]"); q.value = ${JSON.stringify(tipo)}; q.dispatchEvent(new Event("input")); [...document.querySelectorAll("dialog .tipos button")].find((b) => b.innerText.trim() === ${JSON.stringify(tipo)}).click(); })()`,
  );
  await pausa(80);
  await assenta();
  const c = await js("D().caminho(D().raiz._id, D().escolhido._id)");
  if (nome) await js(`__oficina.acoes.nome(D().escolhido._id, ${JSON.stringify(nome)})`);
  return nome ? c.replace(/[^/]+$/, nome) : c;
};
/** Escreve num campo do Inspetor, pelo rótulo. */
const campo = async (rotulo, valor, i = 0) => {
  const r =
    await js(`(() => { const l = [...document.querySelectorAll(".prop")].find((e) => e.querySelector("label, .rotulo")?.innerText.trim() === ${JSON.stringify(rotulo)}); if (!l) return "não há «" + ${JSON.stringify(rotulo)} + "» em " + [...document.querySelectorAll(".prop label, .prop .rotulo")].map((e) => e.innerText.trim()).join(", ");
    const c = [...l.querySelectorAll("select, textarea, input:not([type=range]):not([type=color])")][${i}], v = ${JSON.stringify(valor)}; c.focus(); if (c.type === "checkbox") { if (c.checked !== v) c.click(); } else { c.value = v; if (c.value !== String(v)) return "não aceita " + v; for (const t of ["input", "change"]) c.dispatchEvent(new Event(t, { bubbles: true })); } c.blur(); return ""; })()`);
  if (r) throw new Error(r);
  await assenta();
};
const quadro = () =>
  js(
    "(() => { const r = document.querySelector('.palco iframe').getBoundingClientRect(); return [r.left, r.top]; })()",
  );
/** O retângulo de um nó no ecrã do editor. */
const onde = async (c) => {
  const [x, y] = await quadro();
  const id = await js(`no(${JSON.stringify(c)})._id`);
  const r = await naV(
    `(() => { const r = document.querySelector('[data-no="${id}"]').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()`,
  );
  return {
    x: r[0] + x,
    y: r[1] + y,
    l: r[2],
    a: r[3],
    mx: r[0] + x + r[2] / 2,
    my: r[1] + y + r[3] / 2,
  };
};
const zoom = async () =>
  Number.parseInt(await js("document.querySelector('.zoom').textContent")) / 100;
const arrasta = async (x, y, X, Y, mods = {}) => {
  await g.rato("mover", x, y);
  await g.rato("descer", x, y, mods);
  for (let i = 1; i <= 6; i++)
    await g.rato("mover", x + ((X - x) * i) / 6, y + ((Y - y) * i) / 6, { buttons: 1, ...mods });
  await g.rato("subir", X, Y, mods);
  await assenta();
};
const perto = (a, b, d = 2) => Math.abs(a - b) <= d;

try {
  // ---------- uma cena só de interface ----------
  await js(
    `(async () => { const { cenaVazia } = await import("./editor/ficheiros.js"); await fetch(location.pathname.replace(/[^/]*$/, "") + "api/gravar", { method: "POST", body: JSON.stringify({ id: __oficina.E.p.id, caminho: "cenas/hud.cena.json", texto: cenaVazia("Hud", "Ecra") }) }); const { lerFicheiros } = await import("./editor/estado.js"); await lerFicheiros(); await __oficina.acoes.abrir("cenas/hud.cena.json"); })()`,
  );
  await assenta();
  await pausa(300);
  ve(
    "a cena de interface abre na vista 2D, sem 3D por trás",
    (await naV(
      "getComputedStyle(document.querySelector('.motor-letreiros').parentNode).width === '1280px'",
    )) &&
      (await js(
        "document.querySelector('.barra').classList.contains('em2d') && getComputedStyle(document.querySelector('.barra .modos')).display !== 'x' && !document.querySelector('.barra .modos').offsetParent",
      )),
  );
  const antesQ = await naV("__motor.render.estatisticas.chamadas + '|' + __motor.render._quadro");
  await pausa(300);
  ve(
    "e a placa gráfica não desenha nada",
    antesQ === (await naV("__motor.render.estatisticas.chamadas + '|' + __motor.render._quadro")),
    antesQ,
  );

  // ---------- o tema, no Inspetor ----------
  await sel(".");
  await js(
    "[...document.querySelectorAll('.bt')].find((b) => b.innerText.trim() === 'Criar tema').click()",
  );
  await pausa(150);
  await js("document.querySelector('dialog form').requestSubmit()");
  await pausa(700);
  await assenta();
  const tema = (await props(".")).tema;
  ve(
    "«Criar tema» faz o ficheiro e liga-o ao ecrã",
    tema === "recursos/principal.tema.json" && existsSync(join(jogo, tema)),
    tema,
  );
  await campo("Destaque", "#ffb13d");
  await campo("Fundo", "#2a1510");
  await campo("Moldura", "#a85a2a");
  await campo("Espessura", "3");
  await campo("Tipo", "serifa");
  await campo("Normal", "#4a2418");
  await pausa(700);
  const gravado = JSON.parse(readFileSync(join(jogo, tema), "utf8"));
  ve(
    "o que se muda no tema grava-se sozinho",
    gravado.destaque === "#ffb13d" &&
      gravado.painelLinha === 3 &&
      gravado.letra === "serifa" &&
      gravado.botao === "#4a2418",
    gravado,
  );
  ve(
    "e vê-se logo na vista",
    (await naV(
      "getComputedStyle(document.querySelector('.uc-ecra')).getPropertyValue('--ui-destaque').trim()",
    )) === "#ffb13d",
  );

  // ---------- o HUD ----------
  const vitais = await junta(".", "Coluna", "Vitais");
  await campo("Fundo", "tema");
  await campo("Margem", "12");
  const vida = await junta(vitais, "Barra", "Vida");
  await campo("Vem de", "vida");
  await campo("Texto", "{valor} / {maximo}");
  const mana = await junta(vida, "Barra", "Mana");
  await campo("Vem de", "mana");
  await campo("Cor", "#3f7dff");
  ve(
    "com uma barra escolhida, o nó novo fica ao lado e não dentro dela",
    mana === "Vitais/Mana",
    mana,
  );
  const r0 = await onde(vitais);
  const k = await zoom();
  await arrasta(r0.x + 4, r0.y + 4, r0.x + 4 + 100 * k, r0.y + 4 + 60 * k);
  let q = await props(vitais);
  ve(
    "arrastar com o rato muda a distância à borda",
    perto(q.desvio[0], 120, 6) && perto(q.desvio[1], 80, 6),
    q,
  );
  await js("__oficina.E.aba.doc.desfazer()");
  await assenta();
  ve(
    "um arrasto é um só passo para desfazer",
    JSON.stringify((await props(vitais)).desvio) === "[20,20]",
    await props(vitais),
  );
  const r1 = await onde(vitais);
  ve("e a vista volta ao sítio", perto(r1.x, r0.x) && perto(r1.y, r0.y), [r0, r1]);

  const mapa = await junta(".", "Painel", "Mapa");
  await campo("Preso a", "cima-direita");
  await campo("Tamanho", "150", 0);
  await campo("Tamanho", "150", 1);
  let m = await onde(mapa);
  await sel(mapa);
  await arrasta(m.x, m.y + m.a, m.x - 30 * k, m.y + m.a + 30 * k);
  q = await props(mapa);
  ve(
    "esticar pela pega de baixo à esquerda",
    perto(q.medida[0], 180, 8) &&
      perto(q.medida[1], 180, 8) &&
      JSON.stringify(q.desvio) === "[20,20]",
    q,
  );
  const m2 = await onde(mapa);
  ve("o canto preso não se mexe", perto(m2.x + m2.l, m.x + m.l, 1) && perto(m2.y, m.y, 1), [m, m2]);
  await junta(mapa, "Imagem", "Desenho");
  await campo("Ou um ícone", "mapa");
  await campo("Preso a", "centro");
  await campo("Distância à borda", "0", 0);
  await campo("Distância à borda", "0", 1);

  const magias = await junta(".", "Linha", "Magias");
  await campo("Preso a", "baixo");
  await campo("Distância à borda", "0", 0);
  for (const [i, n] of ["fogo", "gelo", "raio"].entries()) {
    await junta(magias, "Botao", n);
    await campo("Aspeto", "normal");
    await campo("Texto", "");
    await campo("Ícone", n);
    await campo("Dica", n);
    await campo("Tamanho", "56", 0);
    await campo("Tamanho", "56", 1);
    await campo("Tecla", "Digit" + (i + 1));
  }
  await junta(magias + "/fogo", "Barra", "Recarga");
  await campo("Forma", "recarga");
  await campo("Preso a", "cheio");
  await campo("Distância à borda", "0", 0);
  await campo("Distância à borda", "0", 1);
  await campo("Vem de", "recarga");
  // dentro de uma linha o rato muda a ordem
  let f = await onde(magias + "/fogo");
  let ra = await onde(magias + "/raio");
  await sel(magias + "/fogo");
  await arrasta(f.mx, f.my, ra.x + ra.l - 3, ra.my);
  ve(
    "dentro de uma linha, arrastar muda a ordem",
    (await js("no('Magias').filhos.map((f) => f.nome).join()")) === "gelo,raio,fogo",
    await js("no('Magias').filhos.map((f) => f.nome).join()"),
  );
  const f2 = await onde(magias + "/fogo");
  const ra2 = await onde(magias + "/raio");
  ve("e a vista mostra a ordem nova", f2.x > ra2.x, [f2, ra2]);
  await js("__oficina.E.aba.doc.desfazer()");
  await assenta();
  const xs = [];
  for (const n of ["fogo", "gelo", "raio"]) xs.push((await onde(magias + "/" + n)).x);
  ve("desfazer repõe a ordem, também na vista", xs[0] < xs[1] && xs[1] < xs[2], [
    xs,
    await js("no('Magias').filhos.map((f) => f._id)"),
    await naV(
      "[...document.querySelectorAll('.uc-so')].map((e) => [e.dataset.no, e._no.pai.filhos.map((f) => f._id + ':' + f.pai.nome).join()])",
    ),
  ]);

  // duplicar no meio: a cópia fica ao lado do original
  const pocoes = await junta(".", "Linha", "Pocoes");
  await campo("Preso a", "baixo-esquerda");
  await junta(pocoes, "Botao", "Pocao");
  await campo("Aspeto", "normal");
  await campo("Texto", "");
  await campo("Ícone", "pocao");
  await campo("Dica", "Poção");
  await js(
    "(() => { const d = D(); d.definir([d.escolhido._id], 'medida', [48, 48]); d.duplicar(); d.duplicar(); d.duplicar(); })()",
  );
  await assenta();
  ve(
    "quatro poções",
    (await js("no('Pocoes').filhos.length")) === 4 &&
      (await naV("document.querySelectorAll('.uc-no.uc-so').length")) === 7,
  );

  // guias: levar as poções à altura das magias, com um erro de 4 px que a guia corrige
  const po = await onde(pocoes);
  const mg = await onde(magias);
  await sel(pocoes);
  await arrasta(po.x + 1, po.my, po.x + 1, po.my + (mg.y - po.y) + 4);
  const po2 = await onde(pocoes);
  ve(
    "as guias puxam para o alinhamento",
    [po2.y - mg.y, po2.my - mg.my, po2.y + po2.a - mg.y - mg.a].some((d) => Math.abs(d) < 1),
    [po2, mg],
  );
  const antes = (await props(pocoes)).desvio;
  await g.tecla("ArrowRight");
  await g.tecla("ArrowRight");
  await pausa(700);
  const dep = (await props(pocoes)).desvio;
  ve("as setas movem 1 px, e duas seguidas são um passo", dep[0] === antes[0] + 2, [antes, dep]);
  await js("__oficina.E.aba.doc.desfazer()");
  await assenta();
  ve("(desfeito)", JSON.stringify((await props(pocoes)).desvio) === JSON.stringify(antes));

  await js(
    "(() => { const d = D(); d.definir([no('Pocoes')._id], 'canto', 'esquerda'); d.definir([no('Pocoes')._id], 'desvio', [20, 0]); })()",
  ); // fora do alcance da alavanca do telemóvel

  // ---------- o inventário ----------
  await junta(".", "Botao", "Abrir");
  await campo("Texto", "Mochila");
  await campo("Aspeto", "principal");
  await campo("Preso a", "direita");
  await js("D().definir([D().escolhido._id], 'desvio', [20, 0])");
  const janela = await junta(".", "Janela", "Mochila");
  await campo("Título", "Mochila");
  await campo("Tecla", "KeyI");
  await js("D().definir([D().escolhido._id], 'medida', [460, 340])");
  await js("D().definir([D().escolhido._id], 'desvio', [0, 0])");
  const abas = await junta(janela, "Separadores", "Abas");
  await campo("Crescer", "1");
  await campo("Alinhar", "encher");
  await campo("Fundo", "nenhum");
  await junta(abas, "Lista", "Armas");
  await campo("Itens", "Espada\nArco\nMartelo");
  await campo("Preso a", "cheio");
  await js("D().definir([D().escolhido._id], 'desvio', [0, 0])");
  await junta(abas, "Grelha", "Consumiveis");
  await campo("Preso a", "cheio");
  await campo("Colunas", "5");
  await js("D().definir([D().escolhido._id], 'desvio', [0, 0])");
  await junta(abas, "Coluna", "Opcoes");
  await campo("Preso a", "cheio");
  await js("D().definir([D().escolhido._id], 'desvio', [0, 0])");
  await junta(abas + "/Opcoes", "Deslizar", "Volume");
  await campo("Vem de", "volume");
  await junta(abas + "/Opcoes", "CampoDeTexto", "Nome");
  await junta(abas + "/Opcoes", "Interruptor", "Legendas");
  await junta(abas + "/Opcoes", "Seletor", "Dificuldade");
  await assenta();
  ve(
    "os separadores têm o nome dos filhos",
    (await naV(
      "[...document.querySelectorAll('.uc-abas button')].map((b) => b.innerText).join()",
    )) === "Armas,Consumiveis,Opcoes",
    await naV("document.querySelector('.uc-separadores')?.outerHTML.slice(0, 900)"),
  );
  await sel(".");
  await foto("editor");

  // ---------- vários tamanhos ----------
  await js(
    "[...document.querySelectorAll('.barra .bt')].find((b) => /quatro tamanhos/.test(b.title)).click()",
  );
  await pausa(500);
  await foto("tamanhos");
  const mold = await naV(
    "[...document.querySelectorAll('.motor-letreiros')].map((u) => { const m = u.parentNode, d = u.querySelector('.uc-dentro'), a = m.getBoundingClientRect(); return { l: m.clientWidth, zoom: +d.style.zoom, fora: [...u.querySelectorAll('.uc-dentro > .uc-no')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.left < a.left - 1 || r.right > a.right + 1 || r.top < a.top - 1 || r.bottom > a.bottom + 1); }).length, segura: getComputedStyle(d).top }; })",
  );
  ve(
    "quatro molduras: PC, tablet e telemóvel deitado e ao alto",
    mold
      .map((x) => x.l)
      .sort((a, b) => a - b)
      .join() === "390,844,1180,1280",
    mold,
  );
  ve(
    "nada sai fora do ecrã em nenhuma",
    mold.every((x) => !x.fora),
    mold,
  );
  ve(
    "cada uma com a sua escala e zona segura",
    mold.find((x) => x.l === 1280).zoom === 1 &&
      mold.find((x) => x.l === 390).zoom === 0.75 &&
      mold.find((x) => x.l === 390).segura !== "0px" &&
      mold.find((x) => x.l === 1280).segura === "0px",
    mold,
  );
  await js(
    "(() => { const s = document.querySelector('[aria-label=Aparelho]'); s.value = 'alto'; s.dispatchEvent(new Event('change')); })()",
  );
  await pausa(300);
  ve(
    "pode editar-se em qualquer uma",
    (await naV(
      "[...document.querySelectorAll('.uc-no')].find((e) => e._no).closest('.motor-letreiros').parentNode.clientWidth",
    )) === 390,
  );
  await js("__oficina.E.vista.aparelho({ qual: 'pc', todos: false })");
  await pausa(200);

  // ---------- dentro do jogo ----------
  await js("__oficina.guardarTudo()");
  await js("__oficina.acoes.abrir('cenas/principal.cena.json')");
  await assenta();
  await pausa(400);
  ve(
    "de volta a uma cena 3D, a vista 3D volta",
    (await naV("!document.querySelector('.motor-letreiros').closest('[style*=\"1280px\"]')")) &&
      !(await js("document.querySelector('.barra').classList.contains('em2d')")),
    [
      await naV(
        "[document.querySelectorAll('.motor-letreiros').length, document.querySelector('.motor-letreiros').parentNode.outerHTML.slice(0, 200)]",
      ),
      await js("[document.querySelector('.barra').className, __oficina.E.aba.caminho]"),
    ],
  );
  await js("__oficina.acoes.escolher([])");
  await js("__oficina.acoes.largar('cenas/hud.cena.json', null, null)");
  await assenta();
  await js("__oficina.guardarTudo()");
  await foto("na-cena-3d");
  const veSe = () =>
    naV(
      "[...document.querySelectorAll('.uc-barra, .uc-janela')].map((e) => +(e.getBoundingClientRect().width > 0)).join('')",
    );
  ve(
    "na cena 3D vê-se o HUD, e a janela fechada não tapa a cena",
    /^1+0$/.test(await veSe()),
    await veSe(),
  );
  await js("__oficina.E.vista.verComo({ sem: ['interface'] })");
  ve("«Mostrar, Interface» esconde-a toda", /^0+$/.test(await veSe()), await veSe());
  await js("__oficina.E.vista.verComo({})");
  // o botão «Abrir» abre a mochila: um sinal ligado no editor
  await js("__oficina.acoes.abrir('cenas/hud.cena.json')");
  await assenta();
  await js(
    `D().mudar("Ligar", () => { no("Abrir").ligacoes = [{ sinal: "carregado", para: "../Mochila", metodo: "abrir" }]; })`,
  );
  await js("__oficina.guardarTudo()");
  const mausE = g.consola.filter((c) => c.tipo === "erro" && !/favicon/.test(c.texto));
  ve("consola do editor sem erros", !mausE.length, mausE.slice(0, 4));
} catch (e) {
  ve("sem exceções no editor", false, e.stack);
  await foto("erro");
}
await g.fechar();

ve(
  "nem uma linha de CSS no projeto",
  !readdirSync(jogo).some((x) => x.endsWith(".css")) &&
    !/style|css/i.test(readFileSync(join(jogo, "cenas/hud.cena.json"), "utf8")),
);

const j = await abrir(s.enderecoDoJogo(p), { largura: 1280, altura: 720 });
const no = (c) => `__arvore.cena.obter('Hud/${c}')`;
await j.ate("window.__motor?.tempo > 1", 30000);
await j.avaliar(
  "void Object.assign(__arvore.valores, { vida: 45, mana: 80, recarga: 60, volume: 30 })",
);
await pausa(300);
ve(
  "as barras leem os valores do jogo",
  (await j.avaliar(`${no("Vitais/Vida")}.el.innerText`)) === "45 / 100" &&
    (await j.avaliar(`${no("Vitais/Mana")}._k`)) === 0.8,
);
if (fotos) writeFileSync(join(fotos, "interface-jogo.png"), await j.imagem());
const clica = async (js) => {
  const [x, y] = await j.avaliar(
    `(() => { const r = (${js}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`,
  );
  await j.rato("mover", x, y);
  await j.rato("descer", x, y);
  await j.rato("subir", x, y);
  await pausa(400);
};
await j.avaliar(
  `void (globalThis.feito = [], ${no("Magias/gelo")}.sinal("carregado").ligar(() => feito.push("gelo")))`,
);
await j.tecla("Digit2");
await clica(`${no("Magias/gelo")}.el`);
ve(
  "uma magia responde à tecla e ao rato",
  (await j.avaliar("feito.length")) === 2,
  await j.avaliar("feito"),
);
await clica(`${no("Abrir")}.el`);
ve(
  "o botão abre a mochila e o jogo para",
  (await j.avaliar(`${no("Mochila")}.estaAberta && __motor.pausado`)) === true,
);
await clica("[...document.querySelectorAll('.uc-abas button')][2]");
if (fotos) writeFileSync(join(fotos, "interface-mochila.png"), await j.imagem());
ve(
  "os separadores mudam de página",
  (await j.avaliar(
    `!${no("Mochila/Abas/Opcoes")}.el.closest('.uc-pagina').hidden && ${no("Mochila/Abas/Armas")}.el.closest('.uc-pagina').hidden`,
  )) === true,
);
ve(
  "um campo mostra o valor do jogo",
  (await j.avaliar(`${no("Mochila/Abas/Opcoes/Volume")}.valor`)) === 30,
);
await j.avaliar(
  `(() => { const i = document.querySelector(".uc-janela input[type=range]"); i.value = 70; i.dispatchEvent(new Event("input", { bubbles: true })); })()`,
);
await pausa(100);
ve(
  "e o que o jogador muda volta para o jogo",
  (await j.avaliar("__arvore.valores.volume")) === 70,
  await j.avaliar("__arvore.valores.volume"),
);
await j.tecla("Escape");
await pausa(300);
ve(
  "Esc fecha-a e o jogo continua",
  (await j.avaliar(`!${no("Mochila")}.estaAberta && !__motor.pausado`)) === true,
);
await j.tecla("KeyI");
await pausa(300);
ve("a tecla dela também a abre", (await j.avaliar(`${no("Mochila")}.estaAberta`)) === true);
await j.tecla("ArrowDown");
await pausa(150);
const foco = await j.avaliar(
  "document.activeElement?.closest('.uc-janela') ? document.activeElement.className + '|' + document.activeElement.innerText : ''",
);
ve("as setas andam pelos botões da janela", !!foco, foco);
await j.tecla("KeyI");
await pausa(300);
const antesNos = await j.avaliar(
  "[document.querySelectorAll('.uc-no').length, document.querySelectorAll('.ui-ecra').length]",
);
for (let i = 0; i < 20; i++)
  await j.avaliar(`void (${no("Mochila")}.abrir(), ${no("Mochila")}.fechar())`);
const depoisNos = await j.avaliar(
  "[document.querySelectorAll('.uc-no').length, document.querySelectorAll('.ui-ecra').length]",
);
ve("abrir e fechar 20 vezes não deixa restos", antesNos.join() === depoisNos.join(), [
  antesNos,
  depoisNos,
]);
const mausJ = j.consola.filter((c) => c.tipo === "erro" && !/favicon/.test(c.texto));
ve("consola do jogo sem erros", !mausJ.length, mausJ.slice(0, 4));
await j.fechar();

// ---------- num telemóvel, com toque ----------
const t = await abrir(s.enderecoDoJogo(p), { largura: 844, altura: 390, escala: 2, movel: true });
await t.ate("window.__motor?.tempo > 1", 30000);
await pausa(300);
if (fotos) writeFileSync(join(fotos, "interface-telemovel.png"), await t.imagem());
const tapados = await t.avaliar(
  `[...document.querySelectorAll('.mt-base, .mt-botao')].flatMap((m) => { const a = m.getBoundingClientRect(); return [...document.querySelectorAll('.ui-botao.uc-no')].filter((b) => { const r = b.getBoundingClientRect(); return r.width && r.left < a.right && r.right > a.left && r.top < a.bottom && r.bottom > a.top; }).map((b) => m.className + ' tapa ' + b._no?.nome); })`,
);
ve(
  "a alavanca e o botão de saltar não tapam nenhum botão",
  !tapados.length &&
    (await t.avaliar("document.querySelectorAll('.mt-base, .mt-botao').length")) === 2,
  tapados,
);
const alvo = await t.avaliar(
  `(() => { const r = ${no("Abrir")}.el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.height]; })()`,
);
await t.pedir("Input.dispatchTouchEvent", {
  type: "touchStart",
  touchPoints: [{ x: alvo[0], y: alvo[1] }],
});
await t.pedir("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
await pausa(500);
ve(
  "no telemóvel, o toque abre a mochila",
  (await t.avaliar(`${no("Mochila")}.estaAberta`)) === true,
);
const cabe = await t.avaliar(
  "(() => { const r = document.querySelector('.uc-janela').getBoundingClientRect(); return [r.left, r.top, innerWidth - r.right, innerHeight - r.bottom]; })()",
);
ve(
  "e a janela cabe no ecrã",
  cabe.every((v) => v >= -1),
  cabe,
);
if (fotos) writeFileSync(join(fotos, "interface-telemovel-mochila.png"), await t.imagem());
await t.fechar();

console.log(`${passou} certos, ${falhou} falhados`);
fechar();
s.parar();
setTimeout(() => {
  try {
    rmSync(obra, { recursive: true, force: true });
  } catch {
    /* fica para o sistema */
  }
  process.exit(falhou ? 1 : 0);
}, 800);
