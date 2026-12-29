// O mesmo save no editor e no navegador.   node testes/testar-save.mjs [pasta para as imagens]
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
const obra = mkdtempSync(join(tmpdir(), "oficina-save-"));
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
const post = async (n, d = {}) => {
  const r = await fetch(s.url + "api/" + n, { method: "POST", body: JSON.stringify(d) });
  const j = await r.json();
  if (!r.ok) throw Object.assign(new Error(j.erro), { codigo: r.status });
  return j;
};
const p = await post("criar", { tipo: "jogo", nome: "Save", pasta });
const J = "window.__motor?.tempo > 0.3";
const K = (k) => `localStorage.getItem(${JSON.stringify(k)})`;
const por = (k, v) => `void localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(v)})`;
const chega = async (f) => {
  for (let i = 0; i < 100 && !f(); i++) await pausa(50);
  return f();
}; // uma página de trás pode demorar mais de 1 s
const comum = () => {
  const f = join(obra, "casa/saves", p.id + ".json");
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")).d : null;
};

try {
  const g = await abrir(s.url + "#" + p.id, { largura: 1300, altura: 800, quadros: true });
  const js = (x) => g.avaliar(x);
  const foto = async (q, n) => {
    if (fotos) writeFileSync(join(fotos, `save-${n}.png`), await q.imagem());
  };
  await g.ate("!!window.__oficina?.E.vista", 40000);
  await pausa(400);
  const Q = /\/\/p-.*\/index/;
  const bt = (sel, t) =>
    js(
      `[...document.querySelectorAll(${JSON.stringify(sel)})].find((b) => b.innerText.trim().startsWith(${JSON.stringify(t)})).click()`,
    );
  const jogar = async (espera = J) => {
    await js("document.activeElement?.blur()");
    await g.tecla("F5");
    return g.ate(espera, 30000, Q);
  };
  const parar = async () => {
    await bt(".jogar .bt", "Parar");
    await g.ate("!document.querySelector('.jogar')", 5000);
    await pausa(300);
  };
  const janela = async (espera = J) => {
    const n = await abrir(s.enderecoDoJogo(p), { largura: 900, altura: 600 });
    await n.ate(espera, 30000);
    return n;
  };

  console.log("\nComo era: um browser sem janela (testes, IA) não mexe no save comum");
  ve("o jogo corre no editor", await jogar());
  await g.em(Q, por("progresso", "do editor"));
  await parar();
  let n = await janela();
  ve(
    "o defeito existe: a janela não vê o save do editor",
    (await n.avaliar(K("progresso"))) === null,
  );
  await n.avaliar(por("progresso", "do navegador"));
  await n.fechar();
  await pausa(300);
  ve("e o save comum fica intocado", comum() === null, comum());

  console.log("\nDois saves de antes: ninguém perde nada");
  process.env.OFICINA_SAVE_EM_TESTE = "1";
  await jogar();
  ve("o editor fica com o que já tinha", (await g.em(Q, K("progresso"))) === "do editor");
  ve("e põe-no em comum", comum()?.progresso === "do editor", comum());
  await parar();
  n = await janela("document.title === 'Dois saves'");
  ve("a janela, que tem outro, pergunta", (await n.avaliar("document.title")) === "Dois saves");
  await foto(n, "dois");
  ve("o jogo não chegou a começar", await n.avaliar("!window.__motor"));
  await n.avaliar("document.getElementById('outro').click()");
  await n.ate(J, 30000);
  ve("escolhido o do editor, fica com ele", (await n.avaliar(K("progresso"))) === "do editor");
  const est = await post("save", { id: p.id });
  ve(
    "o do navegador ficou em cópia",
    est.copias.length === 1 && /navegador/.test(est.copias[0].porque),
    est,
  );

  console.log("\nIgual nos dois");
  await n.avaliar(por("progresso", "nível 2"));
  await pausa(500);
  ve("o que se guarda vai logo para o comum", comum().progresso === "nível 2", comum());
  await n.avaliar("void (localStorage.direto = 'sim')");
  await pausa(2600);
  ve("também sem passar por setItem", comum().direto === "sim", comum());
  await n.avaliar(
    "void (localStorage.setItem('progresso', 'nível 3'), addEventListener('pagehide', () => localStorage.setItem('saida', 'sim')), location.reload())",
  );
  await pausa(300);
  await n.ate(J, 30000);
  ve(
    "recarregar logo a seguir não perde nem pergunta",
    (await n.avaliar(K("progresso") + " + document.title.includes('Dois')")) === "nível 3false",
    await n.avaliar(K("progresso")),
  );
  ve("nem o que se guarda à saída", comum().saida === "sim", comum());
  await n.avaliar("void localStorage.removeItem('direto')");
  await n.fechar();
  await pausa(400);
  await jogar();
  ve(
    "no editor aparece o que se jogou na janela",
    (await g.em(Q, K("progresso"))) === "nível 3",
    await g.em(Q, K("progresso")),
  );
  ve("e o que se apagou lá", (await g.em(Q, K("direto"))) === null);
  await g.em(Q, por("progresso", "nível 4"));
  await parar();
  n = await janela();
  ve("e ao contrário, mesmo parando logo", (await n.avaliar(K("progresso"))) === "nível 4", [
    await n.avaliar(K("progresso")),
    await n.avaliar("document.title"),
  ]);
  const grande = "x".repeat(400000);
  await n.avaliar(`void (localStorage.setItem('grande', 'x'.repeat(400000)), location.reload())`);
  await pausa(300);
  await n.ate(J, 30000);
  ve(
    "um save grande de mais para a despedida sobe à mesma",
    comum().grande === grande,
    comum().grande?.length,
  );
  await n.avaliar("void (localStorage.setItem('__proto__', 'a'))");
  await pausa(500);
  ve(
    "uma chave com nome esquisito é só uma chave",
    Object.entries(comum()).some(([k, v]) => k === "__proto__" && v === "a"),
  );

  console.log("\nAberto nos dois ao mesmo tempo");
  await jogar();
  await g.em(Q, por("a", "editor"));
  await chega(() => comum().a === "editor");
  await n.avaliar(por("b", "janela"));
  await chega(() => comum().b === "janela");
  await pausa(300);
  ve(
    "juntam-se as coisas de um e do outro",
    comum().a === "editor" && comum().b === "janela",
    comum(),
  );
  ve(
    "e a consola avisa",
    n.consola.some((x) => /dois sítios/.test(x.texto)) ||
      /dois sítios/.test(await js("document.body.innerText")),
    n.consola.slice(-3),
  ); // avisa quem escreveu em segundo: a página de trás é mais lenta
  await n.avaliar("void location.reload()");
  await pausa(300);
  await n.ate(J, 30000);
  ve(
    "ao recarregar vê tudo, sem perguntas",
    (await n.avaliar(`[${K("a")}, ${K("b")}].join()`)) === "editor,janela",
  );
  await n.fechar();
  await parar();

  console.log("\nDentro da Oficina.exe, que é ela própria uma app compilada");
  // a janela põe a ponte dela em todas as páginas, mas às de dentro nunca responde
  const PONTE_DA_JANELA = `
    window.__NATIVE_PLATFORM__ = "windows";
    window.NativeDesktop = { fs: () => new Promise(() => {}), sys: () => new Promise(() => {}) };`;
  n = await janela();
  await n.pedir("Page.addScriptToEvaluateOnNewDocument", { source: PONTE_DA_JANELA });
  await n.avaliar("void location.reload()");
  await pausa(300);
  const antesDoJogo = Date.now();
  await n.ate(J, 30000);
  ve("o jogo não se julga compilado", (await n.avaliar("AppBridge.isNative()")) === false);
  ve("nem fica à espera da ponte", Date.now() - antesDoJogo < 3500, Date.now() - antesDoJogo);
  const GRAVAR = `import("./motor/extras/guardar.js").then(({ criarGuardados }) =>
    criarGuardados("prova").escrever("nivel", 7))`;
  await n.avaliar(GRAVAR);
  ve(
    "o que o motor guarda vai para o ficheiro do save",
    await chega(() => comum()["motor:prova:nivel"] === "7"),
    comum(),
  );
  ve(
    "sem avisos na consola",
    !n.consola.some((x) => x.tipo !== "info" && !/favicon/.test(x.texto)),
    n.consola.slice(-3),
  );
  await n.fechar();

  console.log("\nO painel do save");
  const menu = async () => {
    await bt(".topo .bt", "Abrir");
    await g.ate("!!document.querySelector('.menu')", 3000);
    await bt(".menu button", "Save do jogo");
    await g.ate("!!document.querySelector('dialog')", 5000);
  };
  await menu();
  ve(
    "diz quando foi e o tamanho",
    /Guardado a .*KB/.test(await js("document.querySelector('dialog').innerText")),
    await js("document.querySelector('dialog').innerText"),
  );
  await foto(g, "painel");
  await bt("dialog .bt", "Começar do zero");
  await g.ate("document.body.innerText.includes('Começar o jogo do zero?')", 5000);
  await bt("dialog .bt", "Começar do zero");
  await g.ate("document.body.innerText.includes('Da próxima vez o jogo começa do zero')", 5000);
  await jogar();
  ve("começar do zero limpa mesmo", (await g.em(Q, K("progresso"))) === null);
  await g.em(Q, por("progresso", "novo"));
  await parar();
  ve(
    "o que se guarda mesmo antes de parar já está em comum",
    comum().progresso === "novo",
    comum(),
  );
  await menu();
  await bt("dialog .copias-save .bt", "Repor");
  await g.ate("document.body.innerText.includes('Save reposto')", 5000);
  await jogar();
  ve(
    "e repor traz o de antes",
    (await g.em(Q, K("progresso"))) === "nível 4",
    await g.em(Q, K("progresso")),
  );
  await parar();
  ve(
    "o que estava antes de repor também ficou em cópia",
    (await post("save", { id: p.id })).copias.some((c) => /antes de repor/.test(c.porque)),
  );
  let e = null;
  try {
    await post("saveDoZero", { id: p.id });
  } catch (x) {
    e = x;
  }
  ve("do zero só com confirmação", e?.codigo === 428);

  console.log("\nQuem não lhe chega");
  const u = new URL(s.enderecoDoJogo(p));
  const onde = u.pathname.split("/")[1];
  const { request } = await import("node:http");
  const cru = (host, corpo, metodo = "POST") =>
    new Promise((ok) => {
      const q = request(
        {
          host: "127.0.0.1",
          port: s.porta,
          path: `/${onde}/save/${p.id}`,
          method: metodo,
          headers: { Host: `${host}:${s.porta}` },
        },
        (r) => {
          r.resume();
          ok(r.statusCode);
        },
      );
      q.end(corpo);
    });
  ve(
    "o segundo jogador e a vista não",
    (await cru(`q-${p.id}.localhost`, '{"a":"ler"}')) === 404 &&
      (await cru(`v-${p.id}.localhost`, '{"a":"ler"}')) === 404,
  );
  ve("a página do jogo sim", (await cru(`p-${p.id}.localhost`, '{"a":"ler"}')) === 200);
  ve(
    "um pedido torto é recusado",
    (await cru(`p-${p.id}.localhost`, '{"a":"muda","p":{"x":1},"t":[]}')) === 400 &&
      (await cru(`p-${p.id}.localhost`, "{")) === 400,
  );
  const erros = g.consola.filter((x) => x.tipo === "erro" && !/favicon/.test(x.texto));
  ve("editor sem erros na consola", !erros.length, erros.slice(0, 3));
  await g.fechar();
  const f = join(obra, "casa/saves", p.id + ".json");
  writeFileSync(f, "{estragado");
  ve(
    "um ficheiro estragado não se perde nem parte o jogo",
    (await post("save", { id: p.id })).v === 0 &&
      readdirSync(join(obra, "casa/saves", p.id)).some((x) => /estragado/.test(x)),
  );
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
