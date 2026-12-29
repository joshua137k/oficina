// A linha do tempo do Animador, usada como uma pessoa (rato e teclado, no Chrome sem janela). No fim corre o jogo e vê se a porta se mexe.
//   node testes/testar-linha.mjs [pasta para as imagens]
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const obra = mkdtempSync(join(tmpdir(), "oficina-linha-"));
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
const p = await post("criar", { tipo: "jogo", nome: "Linha", pasta: join(obra, "jogo") });
const F = join(obra, "jogo", "cenas", "principal.cena.json");
{
  const d = JSON.parse(readFileSync(F, "utf8"));
  d.raiz.filhos.push(
    {
      tipo: "Malha",
      nome: "Porta",
      props: { pos: [0, 1, -3], tamanho: [2, 2, 0.3], cor: "#884422" },
    },
    { tipo: "Animador", nome: "Anim" },
  );
  writeFileSync(F, JSON.stringify(d, null, 2));
}
const g = await abrir(s.url + "#" + p.id, { largura: 1440, altura: 900, quadros: true });
const js = (c) => g.avaliar(c);
const naV = (c) => g.em(/\/vista\//, c);
const foto = async (n) => {
  if (fotos) writeFileSync(join(fotos, n + ".png"), await g.imagem());
};
const quieto = async (ms = 150) => {
  await js("__oficina.espera()");
  await pausa(ms);
};
try {
  ve("a cena abre", await g.ate("window.__oficina?.E.vista?.estatisticas().then(e => e.nos > 20)"));
  await js(
    `globalThis.no = (nome) => { let r; (function v(k) { if (k.nome === nome) r ??= k; k.filhos?.forEach(v); })(__oficina.E.aba.doc.raiz); return r; }; globalThis.V = () => __oficina.E.vista; globalThis.L = __oficina.E.linha.estado; globalThis.an = () => no('Anim').props?.animacoes?.[L.nome]; globalThis.esc = (n) => __oficina.acoes.escolher([no(n)._id]); globalThis.bt = (t) => [...document.querySelectorAll('button')].find(b => b.offsetParent && (b.title === t || b.title.startsWith(t) || b.textContent.trim() === t)); globalThis.por = (c, v) => { c.focus(); c.value = v; c.dispatchEvent(new Event('change')); }`,
  );
  const meio = (sel) =>
    js(
      `(()=>{const e=${sel};e.scrollIntoView?.({block:'nearest'});const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`,
    );
  const clica = async (x, y, extra) => {
    await g.rato("mover", x, y);
    await g.rato("descer", x, y, extra);
    await g.rato("subir", x, y, extra);
    await quieto();
  };
  const tecla = async (code, mod = 0) => {
    const k = code === "Space" ? " " : code.replace(/^Key/, "");
    const b = {
      code,
      key: k.length === 1 ? k.toLowerCase() : k,
      modifiers: mod,
      windowsVirtualKeyCode:
        {
          Space: 32,
          Delete: 46,
          Enter: 13,
          Escape: 27,
          Home: 36,
          End: 35,
          ArrowLeft: 37,
          ArrowRight: 39,
        }[code] ?? k.charCodeAt(0),
    };
    await g.pedir("Input.dispatchKeyEvent", {
      type: "keyDown",
      ...b,
      ...(k === " " || k === "Enter" ? { text: k === " " ? k : "\r" } : {}),
    });
    await g.pedir("Input.dispatchKeyEvent", { type: "keyUp", ...b });
    await quieto();
  };
  const porta = () =>
    naV(
      `(()=>{let r;(function v(n){if(n.nome==='Porta')r=n;n.filhos.forEach(v)})(vista.arvore.raiz);return { pos: r.pos.map(v=>+v.toFixed(3)), rot: [...r.rot], cor: r.cor }})()`,
    );
  const y = async () => (await porta()).pos[1];
  const cena = () => js("JSON.stringify(no('Porta').props)");
  const cenaEra = await cena();
  const noTempo = async (t) => {
    const [x, yy] = await js(
      `(()=>{const r=document.querySelector('.regua').getBoundingClientRect(), d=an().duracao, D=Math.max(d,...an().pistas.flatMap(p=>p.chaves.map(k=>k.t))), px=L.px??(Math.max(120,document.querySelector('.area').clientWidth-28)/D);return [r.left+10+${t}*px, r.top+10]})()`,
    );
    return [x, yy];
  };

  // ---------- criar ----------
  ve(
    "sem Animador escolhido não há painel",
    await js("document.querySelector('.linha-tempo').hidden"),
  );
  await js("esc('Anim')");
  await quieto();
  ve(
    "escolher um Animador abre o painel e diz como começar",
    await js("!document.querySelector('.linha-tempo').hidden && !!bt('Criar animação')"),
  );
  await foto("linha-1-vazia");
  await js("bt('Criar animação').click()");
  await pausa(200);
  await js("(()=>{const i=document.querySelector('dialog input');i.value='abrir'})()");
  await tecla("Enter");
  await quieto(300);
  ve(
    "cria a animação com o nome dado",
    (await js("L.nome")) === "abrir" && (await js("an().duracao")) === 1,
  );

  // ---------- gravar ----------
  await clica(...(await noTempo(1)));
  ve("carregar na régua muda o instante", (await js("L.t")) === 1, await js("L.t"));
  await js("bt('Gravar').click()");
  await js("esc('Porta')");
  await quieto();
  ve(
    "o painel fica aberto com outro nó escolhido",
    await js("!document.querySelector('.linha-tempo').hidden && L.grava"),
  );
  await js("V().focar(no('Porta')._id)");
  await pausa(900);
  const q = await naV(
    "(()=>{const r=vista.jogo.render,a=r.projetar([0,1,-3],{}),b=r.projetar([0,2,-3],{});return [a.x,a.y,a.y-b.y]})()",
  );
  const f = await js(
    "(()=>{const f=document.querySelector('iframe[title^=\"Vista\"]').getBoundingClientRect();return [f.left,f.top]})()",
  );
  const a = [f[0] + q[0], f[1] + q[1] - 60];
  await g.rato("mover", ...a);
  await pausa(80);
  await g.rato("descer", ...a);
  for (let i = 1; i <= 8; i++) {
    await g.rato("mover", a[0], a[1] - (q[2] * i) / 8, { buttons: 1 });
    await pausa(20);
  }
  await g.rato("subir", a[0], a[1] - q[2]);
  await quieto(300);
  const pistas = await js("an().pistas");
  const alto = pistas[0]?.chaves.at(-1)?.v[1];
  ve(
    "a gravar, arrastar o nó na vista põe uma chave",
    pistas.length === 1 &&
      pistas[0].no === "../Porta" &&
      pistas[0].prop === "pos" &&
      pistas[0].chaves.length === 2 &&
      Math.abs(alto - 2) < 0.2,
    pistas,
  );
  ve(
    "e leva o valor da cena no princípio",
    JSON.stringify(pistas[0]?.chaves[0]) === '{"t":0,"v":[0,1,-3]}',
    pistas[0]?.chaves[0],
  );
  ve("a cena não mudou", (await cena()) === cenaEra);
  ve("mas vê-se", Math.abs((await y()) - alto) < 0.001);
  ve(
    "o Inspetor mostra o valor deste instante",
    Math.abs(
      parseFloat(await js("document.querySelectorAll('.doca .num.y input')[0].value")) - alto,
    ) < 0.001,
  );
  await js("por(document.querySelector('#p-cor'), '#3366ff')");
  await quieto();
  ve(
    "mudar a cor no Inspetor também põe uma chave",
    (await js("an().pistas[1]?.prop")) === "cor" &&
      (await js("an().pistas[1].chaves.length")) === 2 &&
      (await porta()).cor === "#3366ff" &&
      (await cena()) === cenaEra,
    await js("an().pistas"),
  );
  await foto("linha-2-gravar");

  // ---------- ver ----------
  await js("bt('Gravar').click()");
  await clica(...(await noTempo(0.5)));
  ve("a meio do tempo a porta está a meio", Math.abs((await y()) - (1 + alto) / 2) < 0.01, [
    await y(),
    alto,
  ]);
  ve("e a cor também", (await porta()).cor === "#5e5591", (await porta()).cor);
  await js("bt('Parar: a cena').click()");
  await quieto();
  ve(
    "Parar volta à cena",
    JSON.stringify(await porta()) ===
      JSON.stringify({ pos: [0, 1, -3], rot: [0, 0, 0], cor: "#884422" }),
    await porta(),
  );
  await js("document.querySelector('.regua').focus()");
  await tecla("Space");
  await pausa(350);
  const m = await y();
  const tt = await js("L.t");
  ve("Espaço toca", (await js("L.toca")) && m > 1.05 && m < alto && tt > 0.1, [m, tt]);
  await pausa(1100);
  ve(
    "e pára no fim",
    !(await js("L.toca")) && (await js("L.t")) === 1 && Math.abs((await y()) - alto) < 0.001,
    await js("L.t"),
  );
  await tecla("Escape");
  ve("Escape volta à cena", (await y()) === 1);
  const ciclo = "document.querySelector('.linha-tempo .ciclo')";
  await js(`${ciclo}.value='vaivem';${ciclo}.dispatchEvent(new Event('change'))`);
  await quieto();
  await js("document.querySelector('.regua').focus()");
  await tecla("Space");
  await pausa(1500);
  ve("com «Vai e vem» continua", (await js("L.toca")) && (await js("an().ciclo")) === "vaivem");
  await tecla("Escape");

  // ---------- chaves ----------
  await js("document.querySelectorAll('.faixa-pista')[0].querySelectorAll('.chave')[1].focus()");
  await quieto();
  await tecla("ArrowLeft");
  await tecla("ArrowLeft");
  ve(
    "as setas mudam o tempo da chave",
    (await js("an().pistas[0].chaves[1].t")) === 0.9,
    await js("an().pistas[0].chaves"),
  );
  ve("e o foco fica nela", await js("document.activeElement.classList.contains('chave')"));
  const c1 = await meio(
    "document.querySelectorAll('.faixa-pista')[0].querySelectorAll('.chave')[1]",
  );
  const ate = await noTempo(0.6);
  await g.rato("mover", ...c1);
  await g.rato("descer", ...c1);
  for (let i = 1; i <= 6; i++)
    await g.rato("mover", c1[0] + ((ate[0] - c1[0]) * i) / 6, c1[1], { buttons: 1 });
  await g.rato("subir", ate[0], c1[1]);
  await quieto();
  ve(
    "arrastar uma chave muda o tempo, com encaixe",
    (await js("an().pistas[0].chaves[1].t")) === 0.6,
    await js("an().pistas[0].chaves"),
  );
  await js(
    "(()=>{const s=document.querySelector('[aria-label^=\"Curva\"]');s.value='suave';s.dispatchEvent(new Event('change'))})()",
  );
  await quieto();
  ve("a curva guarda-se", (await js("an().pistas[0].chaves[1].c")) === "suave");
  await foto("linha-3-chave");
  await js(
    "(()=>{const l=[...document.querySelectorAll('.lado-chave .num.y input')][0]; por(l, '5')})()",
  );
  await quieto();
  ve("e o valor também", (await js("an().pistas[0].chaves[1].v[1]")) === 5);
  const dd = await noTempo(0.3);
  const linhaY = (await meio("document.querySelectorAll('.faixa-pista')[0]"))[1];
  await clica(dd[0], linhaY, { clickCount: 1 });
  await g.rato("descer", dd[0], linhaY, { clickCount: 2 });
  await g.rato("subir", dd[0], linhaY, { clickCount: 2 });
  await quieto(300);
  ve(
    "dois cliques põem uma chave com o valor desse instante",
    (await js("an().pistas[0].chaves.length")) === 3 &&
      (await js("an().pistas[0].chaves[1]")).t === 0.3 &&
      Math.abs((await js("an().pistas[0].chaves[1].v[1]")) - 3) < 0.01,
    await js("an().pistas[0].chaves"),
  );
  await js("document.querySelectorAll('.faixa-pista')[0].querySelectorAll('.chave')[1].focus()");
  await tecla("Delete");
  ve(
    "Delete apaga a chave, e não o nó",
    (await js("an().pistas[0].chaves.length")) === 2 && !!(await js("no('Porta')?._id")),
  );
  await tecla("KeyZ", 2);
  ve("Ctrl+Z desfaz", (await js("an().pistas[0].chaves.length")) === 3);
  await tecla("KeyY", 2);
  await js("document.querySelectorAll('.faixa-pista')[0].querySelectorAll('.chave')[0].focus()");
  await tecla("KeyC", 2);
  await js("__oficina.E.linha.ver(0.8)");
  await quieto();
  await js("document.querySelectorAll('.faixa-pista')[0].querySelectorAll('.chave')[0].focus()");
  await js("__oficina.E.linha.ver(0.8)");
  await tecla("KeyV", 2);
  ve(
    "copiar e colar chaves",
    (await js("an().pistas[0].chaves.map(k=>k.t)")).join() === "0,0.6,0.8",
    await js("an().pistas[0].chaves"),
  );
  await tecla("KeyZ", 2);

  // ---------- mudar sem gravar ----------
  await js("esc('Porta')");
  await js("__oficina.E.linha.ver(0.6)");
  await quieto();
  await js("por(document.querySelectorAll('.doca .num.x input')[0], '2')");
  await quieto();
  ve(
    "sem gravar, o Inspetor muda a cena",
    (await js("no('Porta').props.pos[0]")) === 2 &&
      (await js("an().pistas[0].chaves[1].v[0]")) === 0,
  );
  await js("__oficina.E.linha.parar()");
  await quieto();
  ve("e ao parar vê-se a cena mudada", (await porta()).pos[0] === 2, await porta());
  await js("__oficina.E.aba.doc.desfazer()");
  await quieto();
  await js("__oficina.E.linha.ver(0.6)");
  await quieto();
  await js("document.querySelector('label[for=\"p-emissivo\"] .por-chave').click()");
  await quieto();
  ve(
    "o losango do Inspetor põe uma chave",
    (await js("an().pistas[2]?.prop")) === "emissivo" &&
      (await js("an().pistas[2].chaves.length")) === 1,
  );

  // ---------- modelo e métodos ----------
  const robo = () =>
    naV(
      "(()=>{let r;(function v(n){if(n.nome==='Robo')r=n;n.filhos.forEach(v)})(vista.arvore.raiz);const m=r.modelo;return { a: m.animacao, t: +m.tempo.toFixed(3), v: m._velocidade, k: m._anterior ? +(m._fade/m._duracaoFade).toFixed(2) : null }})()",
    );
  const roboEra = await robo();
  await js("bt('Pista').click()");
  await pausa(100);
  await js(
    "[...document.querySelectorAll('.menu button')].find(b=>b.textContent.includes('modelo')).click()",
  );
  await pausa(200);
  ve(
    "só se podem escolher modelos",
    (await js(
      "[...document.querySelectorAll('dialog .arvore button:not(:disabled)')].map(b=>b.textContent).join()",
    )) === "Robo",
  );
  await js(
    "[...document.querySelectorAll('dialog .arvore button')].find(b=>b.textContent==='Robo').click()",
  );
  await quieto(400);
  const lista = await js(
    "[...document.querySelectorAll('.lado-chave select[aria-label=\"Animação\"] option')].map(o=>o.value)",
  );
  const clip = await js("an().pistas[3]");
  ve(
    "a pista de um modelo tem a primeira animação dele",
    clip?.tipo === "clip" &&
      clip.no === "../Jogador/Robo" &&
      lista.length > 1 &&
      lista.includes(clip.chaves[0].v),
    [clip, lista],
  );
  const outro = lista.find((x) => x !== clip.chaves[0].v);
  await js(
    `(()=>{const s=document.querySelector('.lado-chave select[aria-label="Animação"]');s.value=${JSON.stringify(outro)};s.dispatchEvent(new Event('change'))})()`,
  );
  await quieto();
  await js("__oficina.E.linha.ver(0.7)");
  await quieto();
  let rb = await robo();
  ve(
    "o boneco fica na pose desse instante, parado, a meio da mistura",
    rb.a === outro && Math.abs(rb.t - 0.1) < 0.002 && rb.v === 0,
    rb,
  );
  await js("__oficina.E.linha.ver(0.3)");
  await quieto();
  rb = await robo();
  ve("antes do clip está como na cena", rb.a === roboEra.a && rb.v === roboEra.v, [rb, roboEra]);
  await js("__oficina.E.linha.ver(0.9)");
  await quieto();
  await js("__oficina.E.linha.parar()");
  await quieto();
  rb = await robo();
  ve("e ao parar volta ao que era", rb.a === roboEra.a && rb.v === roboEra.v, [rb, roboEra]);
  await js(
    "document.querySelectorAll('.pista')[3].querySelector('[title=\"Tirar esta pista\"]').click()",
  );
  await quieto();
  ve("tirar uma pista", (await js("an().pistas.length")) === 3);
  await js("__oficina.E.linha.ver(0.6)");
  await quieto();
  await js("__oficina.acoes.nome(no('Porta')._id, 'Portao')");
  await quieto();
  ve("mudar o nome do nó acerta as pistas", await js("an().pistas.every(p=>p.no==='../Portao')"));
  await js("__oficina.acoes.nome(no('Portao')._id, 'Porta')");
  await quieto();
  await js("bt('Pista').click()");
  await pausa(100);
  await foto("linha-4-pista");
  await js(
    "[...document.querySelectorAll('.menu button')].find(b=>b.textContent.includes('Chamar')).click()",
  );
  await pausa(200);
  await js(
    "[...document.querySelectorAll('dialog .arvore button')].find(b=>b.textContent==='Moeda1').click()",
  );
  await pausa(300);
  await js("(()=>{const i=document.querySelectorAll('dialog input');i[0].value='libertar';})()");
  await tecla("Enter");
  await quieto(300);
  ve(
    "uma pista que chama um método",
    JSON.stringify(await js("an().pistas[3]")) ===
      '{"no":"../Moedas/Moeda1","tipo":"chamar","chaves":[{"t":0.6,"metodo":"libertar"}]}',
    await js("an().pistas[3]"),
  );
  await js(
    "__oficina.E.aba.doc.juntar(__oficina.E.aba.doc.raiz._id, { tipo: 'Malha', nome: 'Outra' })",
  );
  await quieto();
  ve(
    "mexer na cena com a animação à vista não a estraga",
    (await js("no('Porta').props.pos")).join() === "0,1,-3",
  );
  await foto("linha-5-tudo");
  await js("__oficina.guardar()");
  await quieto(300);
  const disco = readFileSync(F, "utf8");
  ve(
    "grava na cena, sem o que só se estava a ver",
    disco.includes('"vaivem"') &&
      JSON.stringify(JSON.parse(disco).raiz.filhos.find((n) => n.nome === "Porta").props.pos) ===
        "[0,1,-3]" &&
      !/_id|_aoVivo/.test(disco),
  );

  // ---------- o jogo ----------
  await js("bt('Animação nova, mudar').click()");
  await pausa(100);
  await js(
    "[...document.querySelectorAll('.menu button')].find(b=>b.textContent.includes('ao começar')).click()",
  );
  await quieto();
  ve("«Tocar esta ao começar»", (await js("no('Anim').props.inicial")) === "abrir");
  await js("__oficina.jogar(null)");
  ve(
    "o jogo corre",
    await g.ate("window.__arvore?.cena && __motor.tempo > 0.7", 15000, /\/p\/\w+\/index/),
  );
  const noJogo = (c) => g.em(/\/p\/\w+\/index/, c);
  const l = [];
  for (let i = 0; i < 12; i++) {
    l.push(await noJogo("__arvore.cena.obter('Porta').pos[1]"));
    await pausa(90);
  }
  ve("e a porta mexe-se", Math.max(...l) - Math.min(...l) > 1.5, l);
  ve("e o método foi chamado", !(await noJogo("!!__arvore.cena.obter('Moedas/Moeda1')")));
  await js("__oficina.parar()");
  const maus = g.consola.filter((c) => c.tipo === "erro");
  ve("consola sem erros", !maus.length, maus);
} catch (e) {
  falhou++;
  console.log("FALHOU  " + e.stack);
  await foto("linha-falha");
}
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
