// Os trabalhos pesados do editor, pelos menus: assar luz, imagem com ray tracing, trocar a física, juntar animações.
//   node testes/testar-luz.mjs [pasta para as imagens]      (precisa do motores/Luz/lightrender.exe e da pasta animacoes-mcp)
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
  copyFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const obra = mkdtempSync(join(tmpdir(), "oficina-luz-"));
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
const foto = async (n) => {
  if (fotos) writeFileSync(join(fotos, n + ".png"), await g.imagem());
};
const p = await (
  await fetch(s.url + "api/criar", {
    method: "POST",
    body: JSON.stringify({ tipo: "jogo", nome: "Luz", pasta: jogo }),
  })
).json();
const g = await abrir(s.url + "#" + p.id, { largura: 1440, altura: 900, quadros: true });
const js = (c) => g.avaliar(c);
await g.ate("window.__oficina?.E.vista?.estatisticas().then(e => e.nos > 20)");
await pausa(500);
await js(
  "globalThis.no = (nome) => { let r; (function v(k) { if (k.nome === nome) r ??= k; k.filhos?.forEach(v); })(__oficina.E.aba.doc.raiz); return r; }; globalThis.carregar = (t, onde = document) => { const b = [...onde.querySelectorAll('button')].filter((x) => x.innerText.trim().startsWith(t)).at(-1); if (!b) throw new Error('não há o botão ' + t); b.click(); }",
);
const menu = async (m, item) => {
  await js(`carregar(${JSON.stringify(m)}, document.querySelector('.topo'))`);
  await pausa(200);
  await js(`carregar(${JSON.stringify(item)})`);
  await pausa(400);
};

await menu("Luz", "Assar luz");
await foto("luz-1-assar");
await js("carregar('Assar')");
ve(
  "assa a luz e liga-a ao Ambiente",
  await g.ate("no('Ambiente')?.props?.luzAssada", 60000),
  await js("document.querySelector('.fundo .rolar')?.innerText.slice(-600)"),
);
const son = join(jogo, "recursos", "principal.sondas.json");
ve("o ficheiro das sondas existe e não está vazio", existsSync(son) && statSync(son).size > 1000);
await pausa(900);
await foto("luz-2-assada");
await menu("Luz", "Imagem com ray");
await js(
  "(()=>{const l=[...document.querySelectorAll('dialog select, .dialogo select')].find(s=>[...s.options].some(o=>o.value==='64'));l.value='64';l.dispatchEvent(new Event('change'))})()",
);
await js("carregar('Desenhar')");
ve(
  "desenha a imagem com ray tracing e abre-a",
  await g.ate("[...document.querySelectorAll('img')].some(i=>i.naturalWidth===1280)", 60000),
  await js("document.querySelector('.fundo .rolar')?.innerText.slice(-600)"),
);
await pausa(300);
await foto("luz-3-imagem");

await js("__oficina.acoes.abrir('cenas/principal.cena.json')");
await pausa(300);
await menu("Projeto", "Definições");
await foto("luz-4-definicoes");
await js(
  "(()=>{const l=[...document.querySelectorAll('select')].find(s=>[...s.options].some(o=>o.value==='preciso'));l.value='real';l.dispatchEvent(new Event('change'))})()",
);
await js("carregar('Guardar')");
await pausa(1500);
ve(
  "as Definições trocam a física",
  JSON.parse(readFileSync(join(jogo, "projeto.json"), "utf8")).fisica === "real" &&
    JSON.parse(readFileSync(join(jogo, "motor.json"), "utf8")).rust.join() === "fisicareal",
);
await js("__oficina.guardarTudo()");
await js("__oficina.jogar(null)&&0");
ve(
  "e o jogo corre com ela",
  await g.ate(
    "window.__arvore?.jogo.fisica?.w.constructor.name === 'Mundo3DReal' && __motor.tempo > 1",
    20000,
    /\/p\/\w+\/index/,
  ),
  await js("document.querySelector('.fundo .rolar')?.innerText.slice(-600)"),
);
await pausa(400);
await foto("luz-5-jogo");
await js("__oficina.parar()");

const maus = g.consola.filter((c) => c.tipo === "erro");
ve("consola do editor sem erros", !maus.length, maus);
await g.fechar();
fechar();
s.parar();
console.log(`\n${passou} certos, ${falhou} falhados`);
setTimeout(() => {
  try {
    rmSync(obra, { recursive: true, force: true });
  } catch {
    /* em uso */
  }
  process.exit(falhou ? 1 : 0);
}, 800);
