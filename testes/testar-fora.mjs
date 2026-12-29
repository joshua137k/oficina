// O jogo fora do editor: navegador, telemóvel pela rede, servidor do projeto e duas janelas.   node testes/testar-fora.mjs [pasta para as imagens]
// Abre um projeto de ensaio à rede local durante uns segundos. Sem rede, salta essa parte e di-lo.
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
const obra = mkdtempSync(join(tmpdir(), "oficina-fora-"));
process.env.OFICINA_CASA = join(obra, "casa");
process.env.OFICINA_SEM_BROWSER = "1";
mkdirSync(process.env.OFICINA_CASA);
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const { redes } = await import("../programa/nucleo/rede.mjs");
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
const erroDe = async (n, d) => {
  try {
    await post(n, d);
    return null;
  } catch (e) {
    return e;
  }
};
/** Um pedido à letra: com os cabeçalhos que eu quiser, incluindo Host. */
const pedir = (url, headers = {}, method = "GET") =>
  new Promise((ok) => {
    const u = new URL(url);
    const q = request(
      {
        host: u.hostname.replace(/^.*\.localhost$/, "127.0.0.1"),
        port: u.port,
        path: u.pathname + u.search,
        method,
        headers: { Host: u.host, ...headers },
      },
      (r) => {
        let t = "";
        r.on("data", (d) => (t += d));
        r.on("end", () => ok({ codigo: r.statusCode, t, h: r.headers }));
      },
    );
    q.on("error", (e) => ok({ codigo: 0, t: e.code }));
    q.end();
  });
const escuta = (ip, porta) =>
  new Promise((ok) => {
    const c = connect({ host: ip, port: porta, timeout: 1500 }, () => {
      c.destroy();
      ok(true);
    });
    c.on("error", () => ok(false));
    c.on("timeout", () => {
      c.destroy();
      ok(false);
    });
  });
const ligacao = (url, headers = {}) =>
  new Promise((ok) => {
    const u = new URL(url);
    const q = request({
      host: u.hostname.replace(/^.*\.localhost$/, "127.0.0.1"),
      port: u.port,
      path: u.pathname,
      headers: {
        Host: u.host,
        Connection: "Upgrade",
        Upgrade: "websocket",
        "Sec-WebSocket-Version": "13",
        "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
        ...headers,
      },
    });
    q.on("upgrade", (r, c) => {
      c.destroy();
      ok(r.statusCode);
    });
    q.on("response", (r) => ok(r.statusCode));
    q.on("error", () => ok(0));
    q.end();
  });

const p = await post("criar", { tipo: "jogo", nome: "Fora", pasta });
for (const d of ["servidor/dados", "nativo"]) mkdirSync(join(pasta, d), { recursive: true });
writeFileSync(join(pasta, "servidor/dados/segredo.json"), '{"segredo":1}');
writeFileSync(join(pasta, "nativo/chave.txt"), "x");
writeFileSync(join(pasta, "notas.md"), "x");
writeFileSync(join(pasta, ".env"), "x");
// um servidor de salas em miniatura: o que um diz, todos ouvem
writeFileSync(
  join(pasta, "servidor/salas.mjs"),
  `import { createHash } from "node:crypto"; import { createServer } from "node:http";
const todos = new Set(), http = createServer((q, r) => { let t = ""; q.on("data", (d) => (t += d)); q.on("end", () => { if (q.url === "/sala.json" || q.url === "/raiz") return r.end(JSON.stringify({ salas: true, metodo: q.method, corpo: t, host: q.headers.host, cookie: q.headers.cookie ?? null })); r.writeHead(404); r.end("nada"); }); });
http.on("upgrade", (q, s) => { console.log("entrou um jogador"); s.write("HTTP/1.1 101 Switching Protocols\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\nSec-WebSocket-Accept: " + createHash("sha1").update(q.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64") + "\\r\\n\\r\\n"); todos.add(s); s.on("close", () => todos.delete(s)); s.on("error", () => {});
  s.on("data", (d) => { if ((d[0] & 15) !== 1) return s.end(); const n = d[1] & 127, m = d.subarray(2, 6), t = Buffer.from(d.subarray(6, 6 + n).map((b, i) => b ^ m[i % 4])); for (const o of todos) o.write(Buffer.concat([Buffer.from([129, n]), t])); }); });
http.listen(Number(process.argv[process.argv.indexOf("--porta") + 1]), "127.0.0.1", () => console.log("salas abertas"));`,
);
writeFileSync(
  join(pasta, "guioes/rede.js"),
  `import { Guiao } from "../motor/cena/guiao.js";
export default class extends Guiao { pronto() { globalThis.ouvi = []; fetch("sala.json").then((r) => (globalThis.sala = r.status)); globalThis.ws = new WebSocket("ws://" + location.host + "/"); ws.onmessage = (m) => ouvi.push(m.data); ws.onopen = () => (globalThis.ligado = true); ws.onerror = () => {}; } }`,
);
const cena = join(pasta, "cenas/principal.cena.json");
const c = JSON.parse(readFileSync(cena, "utf8"));
c.raiz.guiao = { ficheiro: "guioes/rede.js" };
writeFileSync(cena, JSON.stringify(c, null, 2));
const pj = join(pasta, "projeto.json");
const porServidor = (x) => {
  const j = JSON.parse(readFileSync(pj, "utf8"));
  if (x) j.servidor = x;
  else delete j.servidor;
  writeFileSync(pj, JSON.stringify(j, null, 2));
};

try {
  // ---------- o servidor do projeto ----------
  console.log("\nO servidor do projeto");
  ve("sem o campo, não há servidor", (await post("servidor", { id: p.id })) === null);
  for (const [x, e] of [
    ["../fora.mjs", /./],
    ["servidor/nao-ha.mjs", /não existe/],
    ["index.html", /\.mjs/],
    [{ ficheiro: "servidor/salas.mjs", argumentos: "x" }, /lista/],
    [{ ficheiro: "servidor/salas.mjs", porta: 80 }, /1024/],
  ]) {
    porServidor(x);
    const r = await erroDe("servidor", { id: p.id });
    ve(`recusa ${JSON.stringify(x)}`, r && e.test(r.message), r?.message);
  }
  porServidor({ ficheiro: "servidor/salas.mjs", argumentos: ["--porta", "{porta}"] });
  let e = await erroDe("servidorArrancar", { id: p.id });
  ve("a primeira vez pede confirmação", e?.codigo === 428, e?.message);
  let r = await post("servidorArrancar", { id: p.id, confirmado: true });
  ve("confirmado, arranca numa porta livre", r.corre && r.naPorta > 1023, r);
  const t = s.trabalhos.get(r.trabalho);
  ve("os registos chegam ao editor", t.registo.includes("salas abertas"), t.registo);
  const j = await abrir(s.enderecoDoJogo(p), { largura: 640, altura: 360 });
  await j.ate("window.ligado === true && window.sala === 200", 30000);
  if (fotos) writeFileSync(join(fotos, "fora-jogo.png"), await j.imagem());
  ve(
    "o jogo fala com ele pelo endereço de sempre",
    (await j.avaliar("[window.ligado, window.sala].join()")) === "true,200",
    [
      j.consola,
      await j.avaliar(
        "[document.body.innerText.slice(0, 300), performance.now(), document.visibilityState, performance.getEntriesByType('resource').slice(-6).map((r) => r.name.split('/').slice(-2).join('/') + ' ' + r.responseStatus + ' ' + Math.round(r.responseEnd))]",
      ),
    ],
  );
  await j.avaliar("void ws.send('ola')");
  await pausa(300);
  ve(
    "e o WebSocket passa nos dois sentidos",
    (await j.avaliar("ouvi.join()")) === "ola",
    await j.avaliar("ouvi"),
  );
  ve(
    "um POST também",
    (await j.avaliar(
      "fetch('sala.json', { method: 'POST', body: 'abc' }).then((r) => r.json()).then((x) => x.metodo + x.corpo)",
    )) === "POSTabc",
  );
  ve(
    "e um endereço a partir da raiz",
    (await j.avaliar("fetch('/raiz').then((r) => r.status)")) === 200,
  );
  ve(
    "os ficheiros do projeto continuam a vir da Oficina",
    (await j.avaliar(
      "fetch('projeto.json').then((r) => r.json()).then((x) => x.cenaPrincipal)",
    )) === "cenas/principal.cena.json",
  );
  const erros = j.consola.filter((x) => x.tipo === "erro" && !/favicon/.test(x.texto));
  ve("consola sem erros (o 404 desapareceu)", !erros.length, erros);
  await j.fechar();
  const raizJogo = new URL(s.enderecoDoJogo(p));
  ve(
    "outro site não se liga ao servidor",
    (await ligacao(raizJogo.origin + "/", { Origin: "http://mau.exemplo" })) === 0 &&
      (await ligacao(raizJogo.origin + "/", { Origin: raizJogo.origin })) === 101,
  );
  ve(
    "nem lhe faz pedidos pela raiz",
    (await pedir(raizJogo.origin + "/raiz", { "Sec-Fetch-Site": "cross-site" })).codigo === 404,
  );
  await post("servidorParar", { id: p.id });
  ve(
    "parar para mesmo",
    !(await escuta("127.0.0.1", r.naPorta)) && t.estado === "parado",
    t.estado,
  );
  r = await post("servidorArrancar", { id: p.id });
  ve("da segunda vez não volta a perguntar", r.corre);
  await post("servidorParar", { id: p.id });
  porServidor({ ficheiro: "servidor/salas.mjs", argumentos: ["--porta", "{porta}", "--outro"] });
  e = await erroDe("servidorArrancar", { id: p.id });
  ve("se o comando mudar, volta a perguntar", e?.codigo === 428);
  writeFileSync(join(pasta, "servidor/mau.mjs"), "throw new Error('não quero')");
  porServidor("servidor/mau.mjs");
  e = await erroDe("servidorArrancar", { id: p.id, confirmado: true });
  ve("um servidor que rebenta diz porquê", /parou ao arrancar/.test(e?.message), e?.message);
  porServidor({ ficheiro: "servidor/salas.mjs", argumentos: ["--porta", "{porta}"] });

  // ---------- no editor ----------
  console.log("\nNo editor");
  const g = await abrir(s.url + "#" + p.id, { largura: 1440, altura: 860, quadros: true });
  const js = (x) => g.avaliar(x);
  const foto = async (n) => {
    if (fotos) writeFileSync(join(fotos, `fora-${n}.png`), await g.imagem());
  };
  await g.ate("!!window.__oficina?.E.vista", 40000);
  await pausa(500);
  const menu = async (texto) => {
    await js(
      "[...document.querySelectorAll('.topo .bt')].find((b) => b.innerText.trim() === 'Abrir').click()",
    );
    await g.ate("!!document.querySelector('.menu')", 3000);
    if (texto)
      await js(
        `[...document.querySelectorAll('.menu button')].find((b) => b.innerText.trim().startsWith(${JSON.stringify(texto)})).click()`,
      );
    await pausa(250);
  };
  const carrega = async (texto) => {
    await js(
      `[...document.querySelectorAll('dialog .bt')].find((b) => b.innerText.trim() === ${JSON.stringify(texto)}).click()`,
    );
    await pausa(300);
  };
  await menu();
  await foto("menu");
  await js(
    "document.querySelector('.menu').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))",
  );
  await js("dispatchEvent(new Event('blur'))");
  const casaN = join(obra, "casa/servidores.json");
  writeFileSync(casaN, "{}"); // como se nunca tivesse sido confirmado
  await menu("Jogar com 2 janelas");
  ve(
    "antes de correr o servidor, pergunta e mostra o comando",
    /node servidor\/salas\.mjs --porta/.test(
      await js("document.querySelector('dialog')?.innerText ?? ''"),
    ),
  );
  await foto("servidor");
  await carrega("Cancelar");
  ve(
    "cancelar não o corre",
    !(await post("servidor", { id: p.id })).corre &&
      !(await js("!!document.querySelector('.jogar')")),
  );
  await menu("Jogar com 2 janelas");
  await carrega("Correr");
  await g.ate("document.querySelectorAll('.jogar iframe').length === 2", 20000);
  const no = (qual, x) => g.em(new RegExp(`//${qual}-.*/index`), x);
  for (let i = 0; i < 60; i++) {
    if (
      await Promise.all([no("p", "window.ligado"), no("q", "window.ligado")])
        .then((l) => l.every(Boolean))
        .catch(() => false)
    )
      break;
    await pausa(300);
  }
  await no("p", "void (localStorage.setItem('quem', 'um'), ws.send('de um'))");
  await pausa(500);
  ve(
    "duas janelas, no mesmo servidor: o que uma diz, a outra ouve",
    (await no("q", "ouvi.join()")) === "de um",
    await no("q", "ouvi"),
  );
  ve("cada uma guarda à parte", (await no("q", "localStorage.getItem('quem')")) === null);
  await foto("dois");
  ve(
    "há um aviso de que o servidor está a correr",
    await js(
      "[...document.querySelectorAll('.topo .ligado')].some((b) => !b.hidden && b.offsetWidth && /Servidor/.test(b.innerText))",
    ),
  );
  await js(
    "[...document.querySelectorAll('.jogar .bt')].find((b) => b.innerText.trim() === 'Parar').click()",
  );
  await pausa(800);
  ve("parar fecha as duas", !(await js("document.querySelectorAll('.jogar iframe').length")));

  // ---------- navegador ----------
  console.log("\nNo navegador");
  const u = await post("abrirNoBrowser", { id: p.id });
  const n = await abrir(u, { largura: 640, altura: 360 });
  await n.ate("window.__motor?.tempo > 0.5", 30000);
  await n.avaliar("void (globalThis.marca = 1)");
  writeFileSync(join(pasta, "guioes/novo.js"), "// novo");
  await n.ate("typeof marca === 'undefined'", 6000);
  ve("recarrega quando um ficheiro muda", (await n.avaliar("typeof marca")) === "undefined");
  await n.fechar();
  const uc = await post("abrirNoBrowser", { id: p.id, cena: "cenas/moeda.cena.json" });
  ve("só uma cena", /cena=cenas%2Fmoeda/.test(uc), uc);
  const h = await abrir(s.enderecoDoJogo(p), { largura: 640, altura: 360 });
  await h.ate("window.__motor?.tempo > 0.5", 30000);
  await h.avaliar("void (globalThis.marca = 1)");
  writeFileSync(join(pasta, "guioes/novo.js"), "// outro");
  await pausa(1500);
  ve("sem ser aberto pelo botão, não recarrega", (await h.avaliar("typeof marca")) === "number");
  await h.fechar();

  // ---------- telemóvel ----------
  console.log("\nNa rede");
  const ip = redes().find((x) => x.ordem < 2)?.ip;
  if (!ip) console.log("  SALTADO: este PC não está em nenhuma rede");
  else {
    ve("fechado de início: a Oficina não escuta na rede", !(await escuta(ip, s.porta)));
    e = await erroDe("naRede", { id: p.id, ip });
    ve("abrir pede confirmação", e?.codigo === 428);
    e = await erroDe("naRede", { id: p.id, ip: "0.0.0.0", confirmado: true });
    ve("só num endereço deste PC, nunca em todos", /não tem o endereço/.test(e?.message));
    await menu("No telemóvel");
    const aviso = await js("document.querySelector('dialog')?.innerText ?? ''");
    ve(
      "o editor avisa que fica visível na rede",
      /mesma rede/.test(aviso) && /pode ver este jogo/.test(aviso),
      aviso,
    );
    await foto("rede");
    await js(
      `(() => { const x = document.querySelector('dialog [name=ip]'); x.value = ${JSON.stringify(ip)}; })()`,
    );
    await carrega("Abrir à rede");
    await g.ate("!!document.querySelector('.qr svg')", 6000);
    await foto("qr");
    const a = await js("document.querySelector('.endereco').innerText");
    const A = new URL(a);
    ve("mostra o código e o endereço", A.hostname === ip && A.pathname.length > 8, a);
    await carrega("Continuar aberto");
    ve("continua sem se ver a Oficina na rede", !(await escuta(ip, s.porta)));
    ve(
      "sem a chave, nada",
      (await pedir(A.origin + "/")).codigo === 404 &&
        (await pedir(A.origin + "/p/" + p.id + "/index.html")).codigo === 404,
    );
    ve(
      "com outro nome no endereço, nada",
      (await pedir(a, { Host: "mau.exemplo:" + A.port })).codigo === 403,
    );
    const v = await pedir(a);
    const base = a + `p/${p.id}/`;
    ve(
      "com a chave, vai para o jogo",
      v.codigo === 302 && v.h.location.endsWith("index.html?vivo=1"),
      v,
    );
    ve(
      "o jogo abre",
      (await pedir(base + "index.html")).codigo === 200 &&
        (await pedir(base + "projeto.json")).codigo === 200,
    );
    const fechados = [
      "servidor/dados/segredo.json",
      "servidor/salas.mjs",
      "nativo/chave.txt",
      ".env",
      "notas.md",
      "..%2f..%2fcasa%2fservidores.json",
      "%2e%2e/%2e%2e/x.json",
      "dist/x.js",
    ];
    const cs = [];
    for (const x of fechados) cs.push((await pedir(base + x)).codigo);
    ve(
      "o que é do servidor, do backoffice ou escondido não sai",
      cs.every((x) => x >= 400),
      fechados.map((x, i) => x + " " + cs[i]),
    );
    ve(
      "nem a API nem a vista do editor",
      (await pedir(a + "api/projetos", {}, "POST")).codigo === 404 &&
        (await pedir(a + `vista/${p.id}/`)).codigo === 404 &&
        (await pedir(a + "vista.js")).codigo === 404,
    );
    const bis = { Cookie: v.h["set-cookie"][0].split(";")[0] };
    ve(
      "o WebSocket só com a chave",
      (await ligacao(A.origin + "/", { Origin: A.origin })) === 0 &&
        (await ligacao(A.origin + "/", { Origin: A.origin, ...bis })) === 101,
    );
    const m = await abrir(a, { largura: 844, altura: 390, escala: 2, movel: true });
    await m.ate("window.__motor?.tempo > 1 && window.ligado", 40000);
    ve(
      "o jogo corre como num telemóvel, ligado ao servidor",
      (await m.avaliar("[ligado, sala].join()")) === "true,200",
      m.consola,
    );
    if (fotos) writeFileSync(join(fotos, "fora-telemovel.png"), await m.imagem());
    const cookie = JSON.parse(await m.avaliar("fetch('sala.json').then((r) => r.text())")).cookie;
    ve("a chave não passa para o servidor do projeto", cookie === null, cookie);
    await m.avaliar("void (globalThis.marca = 1)");
    writeFileSync(join(pasta, "guioes/novo.js"), "// mais");
    await m.ate("typeof marca === 'undefined'", 8000);
    ve("e recarrega quando um ficheiro muda", (await m.avaliar("typeof marca")) === "undefined");
    const mm = m.consola.filter((x) => x.tipo === "erro" && !/favicon/.test(x.texto));
    ve("consola do telemóvel sem erros", !mm.length, mm.slice(0, 4));
    await m.fechar();
    ve(
      "em cima vê-se que está aberto",
      /Na rede \(1\)/.test(await js("document.querySelector('.topo').innerText")),
      await js("document.querySelector('.topo').innerText"),
    );
    await menu("Fechar à rede");
    await pausa(300);
    ve("fechar fecha mesmo", !(await escuta(ip, +A.port)));
    const b = await post("naRede", { id: p.id, ip, confirmado: true });
    const B = new URL(b.endereco);
    ve(
      "ao abrir outra vez: a mesma porta (o que o jogo guardou continua lá), outra chave",
      B.port === A.port && B.pathname !== A.pathname,
      [a, b.endereco],
    );
    ve("o código velho já não serve", (await pedir(a)).codigo === 404);
    await js(
      "[...document.querySelectorAll('.topo .bt')].find((x) => x.innerText.trim() === 'Projeto').click()",
    );
    await pausa(150);
    await js(
      "[...document.querySelectorAll('.menu button')].find((x) => x.innerText.trim() === 'Outros projetos').click()",
    );
    await pausa(2500);
    ve(
      "sair do projeto fecha a rede e o servidor",
      !(await escuta(ip, +B.port)) && !(await post("servidor", { id: p.id })).corre,
    );
  }
  const maus = g.consola.filter((x) => x.tipo === "erro" && !/favicon/.test(x.texto));
  ve("consola do editor sem erros", !maus.length, maus.slice(0, 4));
  await g.fechar();
} catch (e) {
  ve("sem exceções", false, e.stack);
}
s.parar();
fechar();
console.log(`\n${passou} certos, ${falhou} falhados`);
setTimeout(() => {
  try {
    rmSync(obra, { recursive: true, force: true });
  } catch {
    /* em uso */
  }
  process.exit(falhou ? 1 : 0);
}, 1200);
