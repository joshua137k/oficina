// O editor com 5000 nós: a árvore só faz as linhas à vista, e tudo o que se fazia com ela continua a fazer-se.   node testes/testar-cenas-grandes.mjs [pasta]
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const casa = mkdtempSync(join(tmpdir(), "oficina-grande-"));
const fotos = process.argv[2];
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
      (ok ? "" : "  " + JSON.stringify(extra)?.slice(0, 600)),
  );
};
const s = await criarServidor({ porta: 0 });
const pasta = join(casa, "Q");
const p = P.criar({ pasta, nome: "Q", tipo: "jogo" });
const N = (tipo, nome, props = {}, filhos = []) => ({ tipo, nome, props, filhos });
const zonas = Array.from({ length: 50 }, (_, g) =>
  N(
    "No3D",
    "Zona" + g,
    { pos: [(g % 10) * 12, 0, Math.floor(g / 10) * 12] },
    Array.from({ length: 99 }, (_, i) =>
      N("Malha", `Peca${g}_${i}`, {
        pos: [i % 10, 0.5, Math.floor(i / 10)],
        tamanho: [0.6, 0.6, 0.6],
      }),
    ),
  ),
);
writeFileSync(
  join(pasta, "cenas/principal.cena.json"),
  JSON.stringify({
    formato: 1,
    raiz: N("No3D", "Raiz", {}, [
      N("Ambiente", "Ar"),
      N("Sol", "Sol", { rot: [-50, 35, 0] }),
      ...zonas,
    ]),
  }),
);
try {
  const e = await abrir(s.url + "#" + p.id, { largura: 1440, altura: 900, quadros: true });
  const js = (c) => e.avaliar(c);
  await e.ate("window.__oficina?.E.vista?.estatisticas().then((x) => x.nos >= 5000)", 60000);
  await pausa(800);
  await js(`globalThis.L = document.querySelector('[aria-label="Nós da cena"]'), globalThis.R = L.parentElement, globalThis.D = __oficina.E.aba.doc, globalThis.no = (nome) => { let r; (function v(k) { if (k.nome === nome) r ??= k; k.filhos?.forEach(v); })(D.raiz); return r; };
    globalThis.linha = (nome) => [...L.querySelectorAll(".item")].find((l) => l.querySelector(".texto")?.textContent === nome); globalThis.aVista = (nome) => { const l = linha(nome); if (!l) return false; const a = l.getBoundingClientRect(), b = R.getBoundingClientRect(); return a.top >= b.top - 1 && a.bottom <= b.bottom + 1; };
    globalThis.quadro = () => new Promise((ok) => requestAnimationFrame(() => setTimeout(ok))); globalThis.tecla = async (k) => { L.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })); await quadro(); }; 0`);
  const altura = () => js("[L.querySelectorAll('.item').length, L.scrollHeight]");
  const a = await altura();
  ve("só existem as linhas à vista, mas a barra conta todas", a[0] < 120 && a[1] > 5000 * 26, a);
  // deslizar aos saltos e aos poucos: a linha que está à vista tem de ser a certa, sem buracos nem repetidas
  const mal =
    await js(`(async () => { const nomes = []; (function v(n) { nomes.push(n.nome); n.filhos?.forEach(v); })(D.raiz); const mal = []; const ver = async (y) => { R.scrollTop = y; await quadro(); await quadro(); const c = R.getBoundingClientRect(), itens = [...L.querySelectorAll(".item")], t = itens.map((l) => l.querySelector(".texto").textContent), i = nomes.indexOf(t[0]);
      if (t.some((n, k) => n !== nomes[i + k])) mal.push(["ordem", y]); if (itens[0].getBoundingClientRect().top > c.top + 3 && i > 0) mal.push(["falta em cima", y]); if (itens.at(-1).getBoundingClientRect().bottom < c.bottom - 45 && i + t.length < nomes.length) mal.push(["falta em baixo", y]);
      const l = itens.find((x) => x.getBoundingClientRect().top >= c.top), n = nomes.indexOf(l.querySelector(".texto").textContent), devia = Math.round((R.scrollTop + l.getBoundingClientRect().top - c.top - 2) / 26); if (n !== devia) mal.push(["sítio", y, n, devia]); };
    for (const y of [0, 40000, 129000, 1e9, 64000, 3]) await ver(y); for (let y = 20000; y < 24000; y += 130) await ver(y); for (let y = 24000; y > 21000; y -= 210) await ver(y); return mal; })()`);
  ve("a deslizar, cada linha está no seu sítio", !mal.length, mal.slice(0, 5));
  await js("__oficina.acoes.escolher([no('Peca30_50')._id])");
  await pausa(150);
  ve(
    "escolher um nó longe leva a lista até ele",
    await js("aVista('Peca30_50') && linha('Peca30_50').classList.contains('sel')"),
  );
  await js("tecla('ArrowDown')");
  ve("seta para baixo", await js("D.escolhido.nome === 'Peca30_51' && aVista('Peca30_51')"));
  await js("(async () => { for (let i = 0; i < 60; i++) await tecla('ArrowUp'); })()");
  ve(
    "60 vezes para cima, sempre à vista",
    await js("D.escolhido.nome === 'Peca29_91' && aVista('Peca29_91')"),
    await js("D.escolhido.nome"),
  );
  await js("tecla('Home')");
  ve("Home vai à raiz", await js("D.escolhido === D.raiz && aVista('Raiz')"));
  const clica = (nome, extra = "") =>
    js(`linha('${nome}').dispatchEvent(new MouseEvent('click', { bubbles: true${extra} }))`);
  await js("__oficina.acoes.escolher([no('Peca10_5')._id])");
  await pausa(100);
  await clica("Peca10_5");
  await js("(async () => { R.scrollTop += 26 * 200; await quadro(); await quadro(); })()");
  const ate = await js(
    "[...L.querySelectorAll('.item')].map((l) => l.querySelector('.texto').textContent).find((n) => /^Peca12_/.test(n))",
  );
  await clica(ate, ", shiftKey: true");
  const n = await js("D.escolhidos.length");
  const devia = 99 - 5 + 1 + 99 + 1 + +ate.split("_")[1] + 1;
  ve("Shift escolhe o intervalo todo, também o que não está à vista", n === devia, [n, devia, ate]);
  await js(
    "__oficina.acoes.escolher([no('Peca40_7')._id]); (async () => { R.scrollTop = 0; await quadro(); await quadro(); L.focus(); L.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true, cancelable: true })); })()",
  );
  await pausa(300);
  ve(
    "F2 com o nó fora da vista vai até ele e abre a caixa",
    await js(
      "document.activeElement.matches('.item input') && document.activeElement.value === 'Peca40_7'",
    ),
  );
  await js("(async () => { R.scrollTop += 3000; await quadro(); await quadro(); })()");
  ve(
    "deslizar com a caixa aberta não a fecha",
    await js("document.activeElement.matches('.item input')"),
  );
  await js(
    "(() => { const c = document.activeElement; c.value = 'Outra'; c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()",
  );
  await pausa(300);
  ve("e o nome muda", await js("!!no('Outra') && !no('Peca40_7')"));
  await js(
    "(async () => { const f = document.querySelector('input[placeholder=\"Procurar nós\"]'); f.value = 'Peca7_3'; f.dispatchEvent(new Event('input')); await quadro(); })()",
  );
  const f = await js("[...L.querySelectorAll('.item .texto')].map((x) => x.textContent)");
  ve(
    "procurar com a lista em baixo mostra o que encontrou",
    f.length === 13 && f[1] === "Zona7" && f.slice(2).every((x) => x.startsWith("Peca7_3")),
    f,
  );
  await js(
    "(() => { const f = document.querySelector('input[placeholder=\"Procurar nós\"]'); f.value = ''; f.dispatchEvent(new Event('input')); })()",
  );
  const t = await js(
    `(async () => { const ids = []; (function v(n) { ids.push(n._id); n.filhos?.forEach(v); })(D.raiz); const mede = async (f) => { const l = []; for (let i = 0; i < 9; i++) { await quadro(); const t = performance.now(); f(i); await quadro(); l.push(performance.now() - t); } return +l.sort((a, b) => a - b)[4].toFixed(1); }; return { escolher: await mede((i) => __oficina.acoes.escolher([ids[500 * (i + 1)]])), mexer: await mede((i) => D.definir([ids[2000]], "pos", [i, 1, 2], [0, 0, 0], false)) }; })()`,
  );
  console.log(
    "   ms até ao ecrã, com 5000 nós (antes: escolher 417, mexer 401):",
    JSON.stringify(t),
  );
  ve("escolher e mexer respondem em menos de 100 ms", t.escolher < 100 && t.mexer < 100, t);
  if (fotos) writeFileSync(join(fotos, "cena-grande.png"), await e.imagem());
  const erros = e.consola.filter((x) => x.tipo === "erro" && !/favicon/.test(x.texto));
  ve("sem erros na consola", !erros.length, erros.slice(0, 3));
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
