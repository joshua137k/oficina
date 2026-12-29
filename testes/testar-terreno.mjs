// Terreno esculpido e pintado à mão, no jogo, no editor e pelo MCP.   node testes/testar-terreno.mjs [pasta para as imagens]
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { criarTerreno, erroDaEscultura } from "../motores/GameEngine/motor/extras/terreno.js";
const obra = mkdtempSync(join(tmpdir(), "oficina-terreno-"));
const fotos = process.argv[2];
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
const post = async (n, d) => {
  const r = await fetch(s.url + "api/" + n, { method: "POST", body: JSON.stringify(d ?? {}) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.erro);
  return j;
};
const N = (tipo, nome, props = {}) => ({ tipo, nome, props });
const perto = (a, b, e = 0.01) => Math.abs(a - b) <= e;
try {
  console.log("\nContas");
  const plano = { altura: 0, ilha: false, tamanho: 40, divisoes: 40 };
  const t = criarTerreno(plano);
  ve("por esculpir, a escultura está vazia", JSON.stringify(t.lerEscultura()) === "{}");
  t.esculpir(0, 0, { forca: 3, raio: 6 });
  ve("subir põe o centro na altura pedida", perto(t.alturaEm(0, 0), 3), t.alturaEm(0, 0));
  ve("fora do raio nada mexe", t.alturaEm(8, 0) === 0);
  t.esculpir(-10, 0, { modo: "descer", forca: 2, raio: 4 });
  ve("descer escava", perto(t.alturaEm(-10, 0), -2));
  t.esculpir(10, 0, { modo: "aplanar", alvo: 5, forca: 1, raio: 4, suave: 0 });
  ve("aplanar leva à altura do alvo", perto(t.alturaEm(10, 0), 5) && perto(t.alturaEm(12, 0), 5));
  t.esculpir(-10, 12, { forca: 4, raio: 3, suave: 1 });
  const pico = t.alturaEm(-10, 12);
  t.esculpir(-10, 12, { modo: "alisar", forca: 1, raio: 3 });
  ve("alisar baixa um pico", t.alturaEm(-10, 12) < pico - 0.1, [pico, t.alturaEm(-10, 12)]);
  t.esculpir(5, 8, { modo: "pintar", tinta: "#ff0000", raio: 3 });
  ve("pintar muda o chão", t.chaoEm(5, 8) === "#ff0000" && t.chaoEm(-15, -15) !== "#ff0000");
  ve("um raio acerta no monte", perto(t.raio([10, 20, 0], [0, -1, 0]), 15));
  ve("e um que passa por cima não", t.raio([-30, 30, 0], [1, 0, 0]) === Infinity);
  const lida = JSON.parse(JSON.stringify(t.lerEscultura()));
  const u = criarTerreno({ ...plano, escultura: lida });
  let pior = 0;
  t.alturas.forEach((h, i) => {
    pior = Math.max(pior, Math.abs(h - u.alturas[i]));
  });
  ve("gravar e ler dá o mesmo terreno", pior < 0.001 && u.chaoEm(5, 8) === "#ff0000", pior);
  const fino = criarTerreno({ ...plano, divisoes: 80, escultura: lida });
  ve(
    "com outras divisões a escultura estica-se",
    perto(fino.alturaEm(10, 0), 5, 0.05),
    fino.alturaEm(10, 0),
  );
  t.esculpir(10, 0, { modo: "repor", forca: 1, raio: 5, suave: 0 });
  ve("repor volta ao da semente", perto(t.alturaEm(10, 0), 0));
  ve(
    "uma escultura estragada é dita",
    !!erroDaEscultura({ divisoes: 40, relevo: "AAAA", passo: 1 }) && !erroDaEscultura(lida),
  );

  const rio = criarTerreno(plano);
  rio.esculpir(-15, -10, { modo: "descer", forca: 2, raio: 3, ate: [15, 10] });
  ve(
    "um traço escava por igual ao longo do caminho",
    [
      [-15, -10],
      [0, 0],
      [15, 10],
    ].every(([x, z]) => perto(rio.alturaEm(x, z), -2, 0.05)) && rio.alturaEm(0, 8) === 0,
    [rio.alturaEm(-15, -10), rio.alturaEm(0, 0)],
  );
  rio.esculpir(-10, 14, { modo: "aplanar", alvo: 0, alvoAte: 4, ate: [10, 14], forca: 1, raio: 3 });
  ve(
    "aplanar com duas alturas faz uma rampa",
    perto(rio.alturaEm(0, 14), 2, 0.05) && perto(rio.alturaEm(10, 14), 4, 0.05),
    rio.alturaEm(0, 14),
  );

  console.log("\nNo jogo");
  const p = await post("criar", { tipo: "jogo", nome: "Terreno", pasta });
  mkdirSync(join(pasta, "recursos"), { recursive: true });
  const e = criarTerreno({ tamanho: 60, divisoes: 60, altura: 0, ilha: false });
  e.esculpir(0, -8, { forca: 6, raio: 9 });
  e.esculpir(0, 6, { modo: "pintar", tinta: "#d02020", raio: 4 });
  writeFileSync(join(pasta, "recursos/monte.terreno.json"), JSON.stringify(e.lerEscultura()));
  writeFileSync(
    join(pasta, "cenas/t.cena.json"),
    JSON.stringify({
      formato: 1,
      raiz: {
        tipo: "No3D",
        nome: "Raiz",
        filhos: [
          N("Ambiente", "Ar", { qualidade: "normal" }),
          N("Sol", "Sol", { rot: [-50, 35, 0] }),
          N("Camara", "Camara", { pos: [0, 14, 26], rot: [-28, 0, 0] }),
          N("Terreno", "Chao", {
            tamanho: 60,
            divisoes: 60,
            altura: 0,
            ilha: false,
            escultura: "recursos/monte.terreno.json",
          }),
          N("Dispersao", "Mata", {
            quantas: 60,
            alturaMin: -5,
            alturaMax: 20,
            inclinacaoMax: 1,
            distancia: 3,
            pos: [0, 0, -8],
            clareira: 3,
          }),
          N("CorpoDinamico", "Bola", { pos: [15, 1, 6] }),
        ],
      },
    }),
  );
  const w = await abrir(`${s.enderecoDoJogo(p)}index.html?cena=cenas/t.cena.json`, {
    largura: 960,
    altura: 600,
  });
  const js = (c) => w.avaliar(c);
  await w.ate("window.__motor?.tempo > 1", 40000);
  if (!(await js("!!__arvore.raiz.filhos[0]")))
    throw new Error("a cena não abriu: " + JSON.stringify(w.consola.slice(0, 4)));
  await js("globalThis.O = (n) => __arvore.raiz.filhos[0].obter(n), 0");
  const foto = async (n) => {
    if (fotos) writeFileSync(join(fotos, `terreno-${n}.png`), await w.imagem());
  };
  ve(
    "o ficheiro da escultura aparece no jogo",
    perto(await js("O('Chao').alturaEm(0, -8)"), 6, 0.05),
  );
  ve("e a pintura também", (await js("O('Chao').chaoEm(0, 6)")) === "#d02020");
  await foto("antes");
  const raio = (x, z) =>
    js(
      `(() => { const r = __motor.fisica.raio([${x}, 40, ${z}], [0, -1, 0], 80, null, { fixos: true }); return r ? 40 - (r.distancia ?? r.t ?? r.d) : null; })()`,
    );
  const c0 = await raio(0, -8);
  ve("a colisão segue o monte", c0 !== null && perto(c0, 6, 0.1), c0);
  await js("O('Chao').esculpir(0, -8, { modo: 'descer', forca: 9, raio: 9 })");
  await pausa(400);
  const c1 = await raio(0, -8);
  ve(
    "escavar no jogo muda a altura e a colisão",
    perto(await js("O('Chao').alturaEm(0, -8)"), -3, 0.05) && c1 !== null && perto(c1, -3, 0.1),
    c1,
  );
  ve(
    "as árvores descem com o chão",
    await js(
      "O('Mata').sitios.length > 20 && O('Mata').sitios.every((q) => Math.abs(q[1] - O('Chao').alturaEm(q[0], q[2])) < 0.01)",
    ),
  );
  await pausa(1500);
  const b0 = await js("O('Bola').mundo[1]");
  await js("O('Chao').esculpir(15, 6, { modo: 'descer', forca: 3, raio: 5 })");
  await pausa(1500);
  const b1 = await js("O('Bola').mundo[1]");
  ve("quem estava parado em cima acorda e cai no buraco", b1 < b0 - 2, [b0, b1]);
  await foto("depois");
  const n = await js(
    "(() => { const t = O('Chao'), a = t.lerEscultura(); t.definir('ruido', 0.3); return t.alturaEm(0, -8); })()",
  );
  ve("mudar outra propriedade não perde o que se escavou", perto(n, -3, 0.05), n);
  await js("O('Chao').porEscultura({})");
  await pausa(200);
  ve(
    "porEscultura({}) volta ao terreno da semente",
    perto(await js("O('Chao').alturaEm(0, -8)"), 0),
  );
  const ms = await js(
    "(() => { const a = performance.now(); for (let i = 0; i < 20; i++) O('Chao')._porCorpo(); return (performance.now() - a) / 20; })()",
  );
  console.log(`  (refazer a colisão de 60 × 60: ${ms.toFixed(1)} ms)`);
  ve(
    "o raio do nó acerta no chão",
    (await js(
      "(() => { const q = O('Chao').raio([3, 20, 4], [0, -2, 0]); return Math.abs(q.distancia - 20) < 0.01 && Math.abs(q.ponto[0] - 3) < 0.01 || q; })()",
    )) === true,
  );
  const mal = w.consola.filter(
    (x) => x.tipo !== "info" && x.tipo !== "log" && !/favicon/.test(x.texto),
  );
  ve("sem erros nem avisos na consola", !mal.length, mal.slice(0, 3));
  await w.fechar();

  console.log("\nNo editor");
  const cenaF = join(pasta, "cenas/principal.cena.json");
  const fE = join(pasta, "recursos/chao.terreno.json");
  const lerE = () => (existsSync(fE) ? readFileSync(fE, "utf8").trim() : null);
  writeFileSync(
    cenaF,
    JSON.stringify({
      formato: 1,
      raiz: {
        tipo: "No3D",
        nome: "Raiz",
        filhos: [
          N("Ambiente", "Ar"),
          N("Sol", "Sol", { rot: [-50, 35, 0] }),
          N("Terreno", "Chao", { tamanho: 60, divisoes: 60, altura: 0, ilha: false }),
          N("Dispersao", "Mata", { quantas: 40, alturaMin: -5, alturaMax: 20, inclinacaoMax: 1 }),
          N("Malha", "Peca", { pos: [20, 1, 20] }),
        ],
      },
    }),
  );
  const g = await abrir(s.url + "#" + p.id, { largura: 1440, altura: 900, quadros: true });
  const ej = (c) => g.avaliar(c);
  const naV = (c) => g.em(/\/vista\//, c);
  await g.ate("window.__oficina?.E.vista?.estatisticas().then(e => e.nos > 4)", 40000);
  await ej(
    "globalThis.no = (nome) => { let r; (function v(k) { if (k.nome === nome) r ??= k; k.filhos?.forEach(v); })(__oficina.E.aba.doc.raiz); return r; }; globalThis.bt = (t) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === t); 0",
  );
  await naV(
    "globalThis.T = () => { let r; (function v(n) { if (n.nome === 'Chao') r = n; n.filhos.forEach(v); })(vista.arvore.raiz); return r; }, 0",
  );
  const quieto = async () => {
    await ej("__oficina.espera()");
    await pausa(350);
    await ej("__oficina.espera()");
  };
  const alt = (x, z) => naV(`T().alturaEm(${x}, ${z})`);
  const noEcra = async (pt) => {
    const f = await ej(
      `(()=>{const f=document.querySelector('iframe[title^="Vista"]').getBoundingClientRect();return [f.left,f.top]})()`,
    );
    const q = await naV(
      `(()=>{const q=vista.jogo.render.projetar(${JSON.stringify(pt)},{});return [q.x,q.y]})()`,
    );
    return [f[0] + q[0], f[1] + q[1]];
  };
  const traco = async (de, ate, ms = 300, extra) => {
    const a = await noEcra(de);
    const b = await noEcra(ate);
    await g.rato("mover", ...a, extra);
    await g.rato("descer", ...a, extra);
    for (let i = 1; i <= 5; i++) {
      await g.rato("mover", a[0] + ((b[0] - a[0]) * i) / 5, a[1] + ((b[1] - a[1]) * i) / 5, {
        ...extra,
        buttons: 1,
      });
      await pausa(ms / 5);
    }
    await g.rato("subir", ...b, extra);
    await quieto();
  };
  await ej("__oficina.acoes.escolher([no('Peca')._id])");
  await pausa(200);
  ve("o painel «Esculpir» só aparece num Terreno", !(await ej("!!bt('Aplanar')")));
  await ej("__oficina.acoes.escolher([no('Chao')._id])");
  await pausa(300);
  ve("e lá está", await ej("!!bt('Aplanar') && !!bt('Pintar tudo')"));
  await ej("__oficina.E.vista.lado('y'); __oficina.E.vista.focar(no('Chao')._id)");
  await pausa(1300);
  await ej("bt('Subir').click()");
  await pausa(200);
  await traco([-10, 0, 0], [10, 0, 0], 600);
  const h1 = await alt(0, 0);
  const t1 = lerE();
  ve(
    "arrastar com «Subir» levanta o chão por onde passa",
    h1 > 0.3 && (await alt(-9, 0)) > 0.3 && (await alt(0, 20)) === 0,
    [h1, await alt(-9, 0)],
  );
  ve(
    "nasce o ficheiro da escultura, e o nó usa-o",
    !!t1 && (await ej("no('Chao').props.escultura")) === "recursos/chao.terreno.json",
  );
  ve(
    "arrastar não virou a câmara nem mudou a escolha",
    await ej("__oficina.E.aba.doc.escolhido.nome === 'Chao'"),
  );
  await ej("__oficina.guardar()");
  const passo1 = await ej("__oficina.E.aba.doc.passo");
  await traco([-10, 0, 0], [10, 0, 0], 600);
  const h2 = await alt(0, 0);
  const t2 = lerE();
  ve(
    "o segundo traço soma e grava-se sozinho",
    h2 > h1 + 0.2 && t2 !== t1 && (await ej("__oficina.E.aba.doc.passo")) === passo1 + 1,
    [h1, h2],
  );
  await pausa(700);
  ve(
    "gravar não volta a montar a cena, nem a deixa por guardar",
    !(await ej("__oficina.E.aba.sujo")) &&
      (await naV("T() === (globalThis.T0 ??= T())")) &&
      perto(await alt(0, 0), h2, 0.001),
  );
  if (fotos) writeFileSync(join(fotos, "terreno-editor.png"), await g.imagem());
  await traco([0, 0, 18], [0, 0, 18], 500, { modifiers: 8 });
  const cova = await alt(0, 18);
  ve("com o Shift, desce", cova < -0.3, cova);
  await ej("__oficina.E.aba.doc.desfazer()");
  await quieto();
  ve(
    "Ctrl+Z tira só o último traço, na vista e no ficheiro",
    perto(await alt(0, 18), 0, 0.001) && perto(await alt(0, 0), h2, 0.01) && lerE() === t2,
    [await alt(0, 18), await alt(0, 0), h2],
  );
  await ej("__oficina.E.aba.doc.desfazer()");
  await quieto();
  ve("e outra vez, o anterior", perto(await alt(0, 0), h1, 0.01) && lerE() === t1, [
    await alt(0, 0),
    h1,
  ]);
  await ej("__oficina.E.aba.doc.refazer()");
  await quieto();
  ve("Ctrl+Y volta a pô-lo", perto(await alt(0, 0), h2, 0.01) && lerE() === t2);
  await ej("document.querySelector('[aria-label=\"Pintar com rocha\"]').click()");
  await pausa(200);
  await traco([-15, 0, -15], [-5, 0, -15]);
  ve(
    "pintar com o rato",
    (await naV("T().chaoEm(-10, -15)")) === "rocha",
    await naV("T().chaoEm(-10, -15)"),
  );
  ve(
    "e as árvores estão pousadas no chão",
    await naV(
      "(() => { let m; (function v(n) { if (n.nome === 'Mata') m = n; n.filhos.forEach(v); })(vista.arvore.raiz); return m.sitios.length > 5 && m.sitios.every((q) => Math.abs(q[1] - T().alturaEm(q[0], q[2])) < 0.01); })()",
    ),
  );
  const cam0 = await naV("vista.olhar().pos");
  const m0 = await noEcra([0, 0, 0]);
  const antesR = await ej("+document.querySelector('#p-pincel-raio').value");
  await g.rato("mover", ...m0);
  await g.rato("roda", ...m0, { deltaX: 0, deltaY: -300, modifiers: 2 }).catch(() => {});
  await pausa(250);
  const depoisR = await ej("+document.querySelector('#p-pincel-raio').value");
  ve(
    "Ctrl + roda muda o tamanho do pincel, e não a câmara",
    depoisR > antesR && JSON.stringify(await naV("vista.olhar().pos")) === JSON.stringify(cam0),
    [antesR, depoisR],
  );
  await ej("bt('Tirar tudo').click()");
  await quieto();
  ve(
    "«Tirar tudo» volta ao da semente",
    (await alt(0, 0)) === 0 && lerE() === "{}",
    lerE()?.slice(0, 80),
  );
  await ej("__oficina.E.aba.doc.desfazer()");
  await quieto();
  ve("e desfaz-se", perto(await alt(0, 0), h2, 0.01));
  await ej("bt('Mover')?.click(); document.querySelector('[title^=\"Mover\"]').click()");
  await pausa(200);
  ve(
    "escolher outra ferramenta larga o pincel",
    await ej("['Subir','Pintar'].every((t) => bt(t).getAttribute('aria-pressed') === 'false')"),
  );
  const naoMexe = await alt(0, 0);
  await traco([0, 0, 25], [3, 0, 25]);
  ve("e o rato deixa de esculpir", (await alt(0, 25)) === 0 && (await alt(0, 0)) === naoMexe);

  console.log("\nPelo MCP");
  const m = spawn(process.execPath, ["programa/nucleo/mcp.mjs"], {
    env: process.env,
    stdio: ["pipe", "pipe", "inherit"],
  });
  const espera = new Map();
  let resto = "";
  let id = 0;
  m.stdout.on("data", (b) => {
    resto += b;
    for (let i; (i = resto.indexOf("\n")) >= 0; resto = resto.slice(i + 1)) {
      const l = resto.slice(0, i).trim();
      if (l) {
        const j = JSON.parse(l);
        espera.get(j.id)?.(j);
      }
    }
  });
  const pede = (method, params) =>
    new Promise((ok) => {
      espera.set(++id, ok);
      m.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  const usa = async (a) => {
    const r = await pede("tools/call", {
      name: "oficina_terreno",
      arguments: { projeto: pasta, ...a },
    });
    return {
      erro: !!(r.error || r.result?.isError),
      texto: r.result?.content?.map((c) => c.text ?? "").join("\n") ?? JSON.stringify(r.error),
    };
  };
  await pede("initialize", {
    protocolVersion: "2024-11-05",
    capabilities: {},
    clientInfo: { name: "t", version: "1" },
  });
  const r1 = await usa({
    cena: "cenas/principal.cena.json",
    pinceladas: [
      { modo: "descer", x: -25, z: 25, ate: [25, 25], raio: 3, forca: 4 },
      { modo: "pintar", x: 0, z: 0, raio: 2, tinta: "#ff00ff" },
    ],
  });
  ve(
    "esculpe e mostra o relevo",
    !r1.erro && /-4\.0/.test(r1.texto) && /\*/.test(r1.texto),
    r1.texto,
  );
  await pausa(900);
  await quieto();
  ve(
    "o editor aberto mostra o que a IA esculpiu",
    perto(await alt(0, 25), -4, 0.05),
    await alt(0, 25),
  );
  await ej("__oficina.E.aba.doc.desfazer()");
  await quieto();
  ve(
    "e Ctrl+Z desfaz o que a IA fez",
    perto(await alt(0, 25), 0, 0.05) && perto(await alt(0, 0), h2, 0.01),
    await alt(0, 25),
  );
  const e0 = lerE();
  const r2 = await usa({
    cena: "cenas/principal.cena.json",
    pinceladas: [
      { modo: "subir", x: 0, z: 0 },
      { modo: "voar", x: 0, z: 0 },
    ],
  });
  ve(
    "um pedido errado diz qual e não grava nada",
    r2.erro && /pincelada 2/.test(r2.texto) && lerE() === e0,
    r2.texto,
  );
  m.kill();
  const maus = g.consola.filter(
    (x) => x.tipo !== "info" && x.tipo !== "log" && !/favicon/.test(x.texto),
  );
  ve("sem erros nem avisos na consola do editor", !maus.length, maus.slice(0, 3));
  await g.fechar();
  const { verificarProjeto } = await import("../programa/nucleo/verificar.mjs");
  const P = await import("../programa/nucleo/projetos.mjs");
  writeFileSync(
    join(pasta, "recursos/mau.terreno.json"),
    '{"divisoes":10,"relevo":"AAAA","passo":1}',
  );
  ve(
    "o verificador aponta uma escultura estragada",
    (await verificarProjeto(P.achar(pasta))).erros.some((x) => /relevo/.test(JSON.stringify(x))),
  );
} catch (e) {
  falhou++;
  console.log("FALHOU  " + e.stack);
}
await fechar();
s.parar();
try {
  rmSync(obra, { recursive: true, force: true });
} catch {
  /* o Windows ainda a tem presa */
}
console.log(`\n${passou} certos, ${falhou} falhados`);
process.exit(falhou ? 1 : 0);
