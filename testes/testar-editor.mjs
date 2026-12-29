// Usa o editor como uma pessoa (rato e teclado, no Chrome sem janela) e confirma o que ficou gravado.
//   node testes/testar-editor.mjs [pasta para as imagens]
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const obra = mkdtempSync(join(tmpdir(), "oficina-teste-"));
process.env.OFICINA_CASA = join(obra, "casa");
mkdirSync(process.env.OFICINA_CASA);
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const fotos = process.argv[2] ?? null;
const s = await criarServidor({});
let passou = 0;
let falhou = 0;
const ve = (nome, ok, extra = "") => {
  ok ? passou++ : falhou++;
  console.log(`${ok ? "  certo" : "FALHOU "}  ${nome}${ok ? "" : "  " + JSON.stringify(extra)}`);
};
const post = async (n, d) => {
  const r = await fetch(s.url + "api/" + n, { method: "POST", body: JSON.stringify(d ?? {}) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.erro);
  return j;
};
const foto = async (g, n) => {
  if (fotos) writeFileSync(join(fotos, n + ".png"), await g.imagem());
};

const p = await post("criar", { tipo: "jogo", nome: "Teste", pasta: join(obra, "jogo") });
const cenaF = join(obra, "jogo", "cenas", "principal.cena.json");
const g = await abrir(s.url + "#" + p.id, { largura: 1440, altura: 900, quadros: true });
const js = (c) => g.avaliar(c);
const naV = (c) => g.em(/\/vista\//, c);
const noJogo = (c) => g.em(/\/p\/\w+\/index/, c);
const parar = async (c) => {
  await js("__oficina.espera()");
  return c;
};
await js(
  `globalThis.no = (nome) => { let r; (function v(k) { if (k.nome === nome) r ??= k; k.filhos?.forEach(v); })(__oficina.E.aba.doc.raiz); return r; }`,
).catch(() => {});
ve(
  "a cena abre na vista 3D",
  await g.ate("window.__oficina?.E.vista?.estatisticas().then(e => e.nos > 20)"),
);
await js(
  `globalThis.no = (nome) => { let r; (function v(k) { if (k.nome === nome) r ??= k; k.filhos?.forEach(v); })(__oficina.E.aba.doc.raiz); return r; }; globalThis.V = () => __oficina.E.vista; globalThis.linha = (t) => [...document.querySelectorAll('[aria-label="Nós da cena"] .item')].find((l) => l.querySelector('.texto')?.textContent === t)`,
);
const centro = (sel) =>
  js(
    `(()=>{const r=(${sel}).getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`,
  );
const clica = async (x, y, extra) => {
  await g.rato("mover", x, y);
  await g.rato("descer", x, y, extra);
  await g.rato("subir", x, y, extra);
  await pausa(120);
};
const noEcra = async (pt) => {
  const f = await js(
    `(()=>{const f=document.querySelector('iframe[title^="Vista"]').getBoundingClientRect();return [f.left,f.top]})()`,
  );
  const q = await naV(
    `(()=>{const q=vista.jogo.render.projetar(${JSON.stringify(pt)},{});return [q.x,q.y]})()`,
  );
  return [f[0] + q[0], f[1] + q[1]];
};
const atalho = async (code, mod = 0) => {
  const k = code.replace(/^Key/, "");
  const b = {
    code,
    key: k.length === 1 ? k.toLowerCase() : k,
    modifiers: mod,
    windowsVirtualKeyCode:
      k.length === 1
        ? k.charCodeAt(0)
        : { Delete: 46, Enter: 13, Escape: 27, F2: 113, F5: 116, F8: 119 }[k],
  };
  await g.pedir("Input.dispatchKeyEvent", { type: "rawKeyDown", ...b });
  await g.pedir("Input.dispatchKeyEvent", { type: "keyUp", ...b });
  await pausa(150);
};
const CTRL = 2;
await pausa(700);

// escolher na árvore e focar
await clica(...(await centro("linha('Degrau2')")));
ve("clicar na árvore escolhe o nó", await js("__oficina.E.aba.doc.escolhido?.nome === 'Degrau2'"));
await js("document.querySelector('iframe[title^=\"Vista\"]').focus()");
await js("V().focar(no('Degrau2')._id)");
await pausa(900);
await foto(g, "1-escolhido");
// escolher na vista 3D
await clica(...(await noEcra([9, 2.5, -6])));
ve(
  "clicar na vista escolhe o que lá está",
  (await js("__oficina.E.aba.doc.escolhido?.nome")) === "Degrau2",
  await js("__oficina.E.aba.doc.escolhido?.nome"),
);
await js("__oficina.acoes.escolher([no('Degrau1')._id])");
const longe = await noEcra([5, 1, -5]);
await clica(...longe);
ve(
  "escolhe outro nó pela vista",
  (await js("__oficina.E.aba.doc.escolhido?.nome")) === "Degrau1",
  await js("__oficina.E.aba.doc.escolhido?.nome"),
);

// virar a câmara e focar logo a seguir: nenhum dos dois pode apagar o outro, por qualquer ordem
const olha = () => naV("({ rot: vista.olhar().rot, centro: vista.centro() })");
await js("V().lado('y'); V().focar(no('Degrau1')._id)");
await pausa(1200);
let o = await olha();
const d1 = await js("no('Degrau1').props.pos");
ve(
  "de cima e focar: ficam os dois",
  o.rot[0] < -89 && Math.hypot(o.centro[0] - d1[0], o.centro[2] - d1[2]) < 0.1,
  [o, d1],
);
await js("__oficina.acoes.escolher([])");
await clica(...(await noEcra([d1[0], d1[1], d1[2] - 1]))); // ao lado da moeda que está em cima dele
ve(
  "de cima, clicar escolhe o que lá está e não o do lado oposto",
  (await js("__oficina.E.aba.doc.escolhido?.nome")) === "Degrau1",
  await js("__oficina.E.aba.doc.escolhido?.nome"),
);
await js("V().focar(no('Degrau2')._id); V().lado('x')");
await pausa(1200);
o = await olha();
ve(
  "focar e da direita: ficam os dois",
  Math.abs(o.rot[0]) < 0.5 && Math.abs(o.rot[1] - 90) < 0.5 && Math.abs(o.centro[0] - 9) < 0.3,
  o,
);
await js("V().perspetiva(); V().pelaCamara(null)");
await js("V().lado('z'); V().perspetiva(); V().focar(no('Degrau2')._id)");
await pausa(1200);

// isolar: ver só o que está escolhido
const quantos = async () => {
  await pausa(500);
  return naV("vista.estatisticas().instancias");
};
const vivos = () =>
  naV(
    "(()=>{let s='';for(const l of vista.jogo.render._ordem)s+=l.objetos.length+',';return s})()",
  );
const todos = await quantos();
const antes = await vivos();
await js("document.querySelector('iframe[title^=\"Vista\"]').focus()");
await js("__oficina.acoes.escolher([no('Degrau2')._id])");
await atalho("KeyI");
const poucos = await quantos();
ve(
  "a tecla I mostra só o nó escolhido",
  poucos < todos &&
    (await js("__oficina.E.isolados?.length")) === 1 &&
    (await js("document.querySelector('.isolado').textContent")).includes("Degrau2"),
  { todos, poucos },
);
await foto(g, "1b-isolado");
ve("isolar não muda o que os nós têm ligado", (await vivos()) === antes);
const letreiro = () =>
  naV("getComputedStyle(document.querySelector('.motor-letreiros > *')).visibility");
ve("isolar esconde os letreiros", (await letreiro()) === "hidden");
await js("V().lado('y'); V().focar(null)");
await pausa(1200);
await clica(...(await noEcra([5, 1, -5])));
ve(
  "isolado, não se escolhe o que não se vê",
  (await js("__oficina.E.aba.doc.escolhido?.nome")) !== "Degrau1",
  await js("__oficina.E.aba.doc.escolhido?.nome"),
);
await js(
  "__oficina.acoes.escolher([no('Principal')._id]); __oficina.E.aba.doc.juntar(no('Principal')._id, { tipo: 'Malha', nome: 'Nova' })",
);
await parar();
ve(
  "um nó acabado de juntar vê-se",
  (await js("__oficina.E.isolados?.length")) === 2 && (await quantos()) > poucos,
);
await js("__oficina.E.aba.doc.desfazer()");
await parar();
ve("e ao desfazer volta a ver-se só o primeiro", (await js("__oficina.E.isolados?.length")) === 1);
{
  const d = JSON.parse(readFileSync(cenaF, "utf8"));
  d.raiz.filhos.push({ tipo: "No3D", nome: "DeFora" });
  await js("(()=>{const d=__oficina.E.aba.doc;d.guardado=d.passo;__oficina.E.aba.sujo=false})()");
  writeFileSync(cenaF, JSON.stringify(d, null, 2));
  await g.ate("!!no('DeFora')", 4000);
  await parar();
  ve(
    "continua isolado quando o ficheiro muda no disco",
    await js("__oficina.E.isolados?.[0] === no('Degrau2')._id"),
  );
  d.raiz.filhos.pop();
  writeFileSync(cenaF, JSON.stringify(d, null, 2));
  await g.ate("!no('DeFora')", 4000);
  await parar();
}
await js("document.querySelector('iframe[title^=\"Vista\"]').focus()");
await atalho("KeyI");
ve(
  "outra vez a tecla I: volta tudo",
  (await quantos()) >= todos &&
    !(await js("__oficina.E.isolados")) &&
    (await js("document.querySelector('.isolado').hidden")) &&
    (await vivos()) === antes &&
    (await letreiro()) === "visible",
  [await quantos(), todos],
);
await js("V().perspetiva(); V().lado('z'); V().perspetiva(); V().focar(no('Degrau2')._id)");
await pausa(1200);

// arrastar a seta Y
await js("__oficina.acoes.escolher([no('Degrau2')._id])");
await pausa(150);
let a = await noEcra([9, 1.25, -7]);
let px = await naV(
  "(()=>{const r=vista.jogo.render,a=r.projetar([9,1.25,-7],{}),b=r.projetar([9,2.25,-7],{});return a.y-b.y})()",
);
await g.rato("mover", a[0], a[1] - 60);
await pausa(80);
await g.rato("descer", a[0], a[1] - 60);
for (let i = 1; i <= 8; i++) {
  await g.rato("mover", a[0], a[1] - 60 - (px * i) / 8, { buttons: 1 });
  await pausa(16);
}
await g.rato("subir", a[0], a[1] - 60 - px);
await pausa(200);
let pos = await js("no('Degrau2').props.pos");
ve(
  "arrastar a seta Y sobe o nó cerca de 1 m e só em Y",
  Math.abs(pos[1] - 2.25) < 0.2 && pos[0] === 9 && pos[2] === -7,
  pos,
);
ve(
  "o Inspetor mostra o valor novo",
  Math.abs(parseFloat(await js("document.querySelectorAll('.num.y input')[0].value")) - pos[1]) <
    0.001,
);
ve("o separador mostra que está por guardar", await js("!!document.querySelector('.aba .suja')"));
await atalho("KeyZ", CTRL);
ve(
  "Ctrl+Z desfaz",
  (await js("no('Degrau2').props.pos[1]")) === 1.25 &&
    (await js("V().lugar(no('Degrau2')._id).then(l=>l.pos[1])")) === 1.25,
);
await atalho("KeyY", CTRL);
ve("Ctrl+Y refaz", (await js("no('Degrau2').props.pos[1]")) === pos[1]);

// rodar e escalar pela vista
await atalho("KeyE");
ve("a tecla E muda para rodar", (await js("__oficina.E.ferramenta")) === "rodar");
await foto(g, "2-rodar");
await atalho("KeyW");

// Inspetor
await js(
  "(()=>{const c=document.querySelector('#p-cor');c.value='#3366ff';c.dispatchEvent(new Event('change'))})()",
);
await parar();
ve(
  "mudar a cor no Inspetor muda a cena e a vista",
  (await js("no('Degrau2').props.cor")) === "#3366ff" &&
    (await naV(
      `(()=>{let r;(function v(n){if(n._id===${await js("no('Degrau2')._id")})r=n;n.filhos.forEach(v)})(vista.arvore.raiz);return r.cor})()`,
    )) === "#3366ff",
);
await js("document.querySelector('#p-cor').closest('.prop').querySelector('.repor').click()");
ve("repor volta ao valor de origem", (await js("no('Degrau2').props.cor")) === undefined);

// juntar nó pelo diálogo
await js("__oficina.acoes.escolher([no('Principal')._id])");
await js("__oficina.acoes.juntarNo()&&0");
await pausa(300);
await foto(g, "3-juntar");
await g.pedir("Input.insertText", { text: "LuzPonto" });
await pausa(100);
await atalho("Enter");
await pausa(400);
ve(
  "juntar um nó pelo diálogo",
  (await js("no('LuzPonto')?.tipo")) === "LuzPonto" &&
    (await js("__oficina.E.aba.doc.escolhido.nome")) === "LuzPonto",
);
await js(
  "linha('LuzPonto').focus?.(); document.querySelector('[aria-label=\"Nós da cena\"]').focus()",
);
await atalho("KeyD", CTRL);
ve("Ctrl+D duplica", !!(await js("no('LuzPonto2')?._id")));
await atalho("Delete");
ve("Delete apaga", !(await js("no('LuzPonto2')?._id")));
await js(
  "__oficina.acoes.escolher([no('LuzPonto')._id]); document.querySelector('[aria-label=\"Nós da cena\"]').focus()",
);
await atalho("F2");
await pausa(100);
await g.pedir("Input.insertText", { text: "Candeeiro" });
await atalho("Enter");
ve("F2 muda o nome", !!(await js("no('Candeeiro')?._id")));

// mudar de pai sem sair do sítio
await js(
  "(()=>{const d=__oficina.E.aba.doc;d.definir([no('Plataformas')._id],'pos',[2,0,0],[0,0,0],false)})()",
);
await parar();
await js("__oficina.acoes.moverNos([no('Candeeiro')._id], no('Plataformas')._id, null)");
await parar();
ve(
  "mudar de pai mantém o lugar no mundo",
  await js(
    "V().centro().then(c=>{const l=no('Candeeiro').props.pos??[0,0,0];return Math.abs(l[0]+2-c[0])<0.02})",
  ),
  await js("no('Candeeiro').props"),
);

// guardar
await atalho("KeyS", CTRL);
await pausa(300);
let disco = JSON.parse(readFileSync(cenaF, "utf8"));
ve(
  "Ctrl+S grava no disco, sem campos internos",
  JSON.stringify(disco).includes("Candeeiro") &&
    !JSON.stringify(disco).includes("_id") &&
    !(await js("!!document.querySelector('.aba .suja')")),
);

// outra pessoa (ou uma IA) muda o ficheiro
disco.raiz.filhos.push({ tipo: "Malha", nome: "DaIA", props: { pos: [0, 3, 0] } });
writeFileSync(cenaF, JSON.stringify(disco, null, 2));
ve("uma mudança no disco aparece sozinha", await g.ate("!!no('DaIA')", 4000));
await js(
  "__oficina.acoes.escolher([no('DaIA')._id]); __oficina.E.aba.doc.definir([no('DaIA')._id],'cor','#ff0000','#ffffff',false)",
);
disco.raiz.filhos.at(-1).props.pos = [0, 9, 0];
writeFileSync(cenaF, JSON.stringify(disco, null, 2));
await pausa(600);
ve(
  "com mudanças por guardar, avisa em vez de apagar",
  (await js("no('DaIA').props.cor")) === "#ff0000" &&
    (await js("!!document.querySelector('.faixa')")),
);
await atalho("KeyS", CTRL);
await pausa(300);
ve(
  "e não grava por cima sem perguntar",
  JSON.parse(readFileSync(cenaF, "utf8")).raiz.filhos.at(-1).props.pos[1] === 9 &&
    !JSON.stringify(JSON.parse(readFileSync(cenaF, "utf8")).raiz.filhos.at(-1)).includes("ff0000"),
);
await js("[...document.querySelectorAll('.faixa button')].at(-1).click()");
await pausa(400);
ve("«Ficar com o meu» grava", readFileSync(cenaF, "utf8").includes("#ff0000"));

// guiões
await js("__oficina.acoes.abrir('guioes/moeda.js')");
await pausa(400);
await foto(g, "4-codigo");
ve("o código abre com cores", (await js("document.querySelectorAll('.c-p').length")) > 5);
await js(
  "(()=>{const t=document.querySelector('.folha textarea');t.focus();const i=t.value.indexOf('valor: 1');t.setSelectionRange(i,i+8)})()",
);
await g.pedir("Input.insertText", { text: "valor: 5" });
await atalho("KeyS", CTRL);
await pausa(400);
ve(
  "guardar um guião",
  readFileSync(join(obra, "jogo", "guioes", "moeda.js"), "utf8").includes("valor: 5"),
);
await js("__oficina.acoes.abrir('cenas/principal.cena.json')");
await pausa(500);
await js("__oficina.acoes.escolher([no('Moeda1')._id])");
await pausa(500);
ve(
  "as propriedades do guião aparecem no Inspetor",
  (await js("document.querySelector('#p-valor')?.value")) === "5",
  await js("document.querySelector('#p-valor')?.value"),
);
await js("[...document.querySelectorAll('.cabeca[role=tablist] button')][1].click()");
await pausa(100);
await foto(g, "5-sinais");
ve(
  "os sinais e as ligações aparecem",
  (await js("document.querySelector('.lista-sinais').innerText")).includes("somar()"),
);
await js("[...document.querySelectorAll('.cabeca[role=tablist] button')][0].click()");

// nomes de nós e de ficheiros: o que aponta para eles acompanha
const J = (f) => readFileSync(join(obra, "jogo", f), "utf8");
const avisos = () =>
  js("[...document.querySelectorAll('.linha-saida.aviso')].map(l=>l.innerText).join('\\n')");
writeFileSync(
  join(obra, "jogo", "cenas", "mundo.cena.json"),
  JSON.stringify({
    formato: 1,
    raiz: {
      tipo: "No3D",
      nome: "Mundo",
      filhos: [
        { cena: "cenas/principal.cena.json", nome: "Nivel" },
        { tipo: "Camara", nome: "Alto", props: { seguir: "../Nivel/Jogador" } },
      ],
    },
  }),
);
writeFileSync(
  join(obra, "jogo", "guioes", "lobo.js"),
  'import { Guiao } from "../motor/cena/index.js";\nexport default class extends Guiao { pronto() { this.presa = this.obter("../Jogador"); } }\n',
);
await pausa(700);
const passos = await js("__oficina.E.aba.doc.passo");
const seguia = await js("no('Camara').props.seguir");
await js("__oficina.acoes.nome(no('Jogador')._id, 'Heroi')");
ve(
  "mudar o nome de um nó acerta a câmara que o segue, num só passo",
  seguia === "../Jogador" &&
    (await js("no('Camara').props.seguir")) === "../Heroi" &&
    (await js("__oficina.E.aba.doc.passo")) === passos + 1,
  [seguia, await js("no('Camara').props.seguir")],
);
await js("__oficina.guardar()");
ve(
  "ao guardar, acerta também as outras cenas",
  J("cenas/mundo.cena.json").includes("../Nivel/Heroi"),
);
ve(
  "e diz que guião fala do nome antigo, com a linha",
  /«\.\.\/Jogador»/.test(await avisos()) &&
    (await js(
      "[...document.querySelectorAll('.linha-saida button')].some(b=>b.innerText==='guioes/lobo.js:2')",
    )),
  await avisos(),
);
await js("__oficina.E.aba.doc.desfazer()");
await js("__oficina.guardar()");
ve(
  "desfazer e guardar volta tudo atrás",
  (await js("no('Camara').props.seguir")) === "../Jogador" &&
    J("cenas/mundo.cena.json").includes("../Nivel/Jogador"),
);
await js("__oficina.E.aba.doc.definir([no('Moeda1')._id],'pos',[1,1,1],[0,0,0],false)");
await js("__oficina.acoes.mudarFicheiro('cenas/moeda.cena.json', 'cenas/itens/moeda.cena.json')");
await pausa(500);
ve(
  "mudar uma cena de pasta acerta a cena aberta, mesmo com mudanças por guardar",
  (await js("no('Moeda1').cena")) === "cenas/itens/moeda.cena.json" &&
    J("cenas/principal.cena.json").includes("cenas/itens/moeda.cena.json") &&
    !(await js("!!document.querySelector('.faixa')")) &&
    (await js("__oficina.E.aba.sujo")),
);
await js("__oficina.E.aba.doc.desfazer()");
ve(
  "e o desfazer não traz o nome antigo",
  (await js("no('Moeda1').cena")) === "cenas/itens/moeda.cena.json",
);
await js("__oficina.guardar()");

// jogar
await atalho("F5");
ve(
  "F5 corre o jogo",
  await g.ate("window.__arvore?.cena && __motor.tempo > 0.5", 15000, /\/p\/\w+\/index/),
);
await pausa(700);
await foto(g, "6-jogar");
ve(
  "a Saída não tem erros",
  !(await js("document.querySelectorAll('.linha-saida.erro').length")),
  await js("document.querySelector('.fundo .rolar').innerText"),
);
await noJogo("setTimeout(()=>{throw new Error('erro de propósito')}),0");
await pausa(300);
ve(
  "um erro do jogo aparece na Saída",
  (await js("document.querySelector('.linha-saida.erro')?.innerText ?? ''")).includes(
    "erro de propósito",
  ),
);
// com o foco no jogo e um menu dele aberto (os menus ficam com as teclas, em captura: motor/ui/navegacao.js)
await noJogo("addEventListener('keydown',e=>e.stopPropagation(),true)");
await js("document.querySelector('.jogar iframe').focus()");
await atalho("F8");
ve("F8 pára, mesmo com um menu do jogo aberto", !(await js("!!document.querySelector('.jogar')")));

// app normal
const ap = await post("criar", { tipo: "app", nome: "Notas", pasta: join(obra, "app") });
await js(`__oficina.abrirProjeto("${ap.id}")`);
await pausa(600);
await js("__oficina.jogar(null)");
ve(
  "uma app normal corre no editor",
  await g.ate("document.querySelector('h1')?.textContent === 'Notas'", 8000, /\/p\/\w+\/index/),
);
await pausa(300);
await foto(g, "7-app");
ve("a app tem a ponte do AppBuilder", await noJogo("!!window.AppBridge"));
await js("__oficina.parar(); document.querySelector('.topo button').click()");
await pausa(100);
await foto(g, "8-menu");
const maus = g.consola.filter(
  (c) => c.tipo === "erro" && !c.texto.includes("de propósito") && !c.texto.includes("409"),
);
ve("consola do editor sem erros", !maus.length, maus);
await g.fechar();
fechar();
s.parar();
console.log(`\n${passou} certos, ${falhou} falhados`);
setTimeout(() => {
  try {
    rmSync(obra, { recursive: true, force: true });
  } catch {
    /* o Windows ainda o usa */
  }
  process.exit(falhou ? 1 : 0);
}, 800);
