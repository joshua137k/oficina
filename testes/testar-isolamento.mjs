// O código de um projeto não prende o editor, não manda nele e não chega aos outros projetos; e nada do que está por guardar se perde.
//   node testes/testar-isolamento.mjs [pasta de outra Oficina, para comparar]
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  existsSync,
  writeFileSync,
} from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const obra = mkdtempSync(join(tmpdir(), "oficina-iso-"));
const CASA = join(obra, "casa");
process.env.OFICINA_CASA = CASA;
mkdirSync(CASA);
const nucleo = join(
  resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), "..")),
  "programa",
  "nucleo",
);
const modulo = (f) => import(pathToFileURL(join(nucleo, f)).href);
const { criarServidor } = await modulo("servidor.mjs");
const porta = existsSync(join(nucleo, "porta.mjs")) ? await modulo("porta.mjs") : null;
const { servidorEstavel = criarServidor } = porta ?? {};
// os «olhos» são sempre os de agora: os antigos não veem iframes de outra origem
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
let passou = 0;
let falhou = 0;
const ve = (nome, ok, extra = "") => {
  ok ? passou++ : falhou++;
  console.log(
    `${ok ? "  certo" : "FALHOU "}  ${nome}${ok ? "" : "  " + JSON.stringify(extra)?.slice(0, 600)}`,
  );
  return ok;
};
const limite = (p, ms = 5000) =>
  Promise.race([
    Promise.resolve(p).catch((e) => "ERRO " + e.message.slice(0, 200)),
    pausa(ms).then(() => "SEM RESPOSTA"),
  ]);
let s = await servidorEstavel({});
const post = async (n, d) => {
  const r = await fetch(s.url + "api/" + n, { method: "POST", body: JSON.stringify(d ?? {}) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.erro);
  return j;
};
const A = await post("criar", { tipo: "jogo", nome: "Alfa", pasta: join(obra, "alfa") });
const B = await post("criar", { tipo: "app", nome: "Beta", pasta: join(obra, "beta") });
const cenaF = join(obra, "alfa", "cenas", "principal.cena.json");
const pontos = join(obra, "alfa", "guioes", "moeda.js");
const lerCena = () => JSON.parse(readFileSync(cenaF, "utf8"));
const AJUDAS =
  "globalThis.no = (nome) => { let r; (function v(k) { if (k.nome === nome) r ??= k; k.filhos?.forEach(v); })(__oficina.E.abas.find(a=>a.doc).doc.raiz); return r; }; globalThis.D = () => __oficina.E.abas.find(a=>a.doc).doc; globalThis.carregar = (t) => { const b = [...document.querySelectorAll('button')].filter((x) => x.innerText.trim().startsWith(t)).at(-1); b?.click(); return !!b; }; 0";
let g, js;
async function editor(p) {
  g = await abrir(s.url + "#" + p.id, { largura: 1280, altura: 800, quadros: true });
  js = (c, ms) => limite(g.avaliar(c), ms);
  await g.ate("!!window.__oficina?.E.aba", 15000);
  await js(AJUDAS);
  await pausa(600);
}
// no jogo, na origem dele ou (na versão antiga) na do editor
const JOGO = /\/p\/\w+\/index/;
const noJogo = async (c) => {
  try {
    return await limite(
      g.em(JOGO, c).catch((e) => {
        if (!/não há esse quadro/.test(e.message)) throw e;
        return g.avaliar(
          `document.querySelector('.jogar iframe').contentWindow.eval(${JSON.stringify(c)})`,
        );
      }),
    );
  } catch (e) {
    return "ERRO " + e.message;
  }
};
const ateJogo = async (c, ms = 12000) => {
  const fim = Date.now() + ms;
  for (;;) {
    const v = await noJogo(c);
    if (v === true || Date.now() > fim) return v;
    await pausa(200);
  }
};
const codigo = async (c, ctrl = true) => {
  const b = {
    code: "Key" + c,
    key: c.toLowerCase(),
    modifiers: ctrl ? 2 : 0,
    windowsVirtualKeyCode: c.charCodeAt(0),
  };
  await g.pedir("Input.dispatchKeyEvent", {
    type: "rawKeyDown",
    ...b,
    commands: c === "Z" ? ["undo"] : [],
  });
  await g.pedir("Input.dispatchKeyEvent", { type: "keyUp", ...b });
  await pausa(200);
};

console.log("\nUm projeto não chega ao editor nem aos outros");
{
  await editor(A);
  await js("__oficina.jogar(null).then(()=>0)");
  await ateJogo("!!window.__motor && __motor.tempo > 0.3");
  ve(
    "o jogo não vê a página do editor",
    (await noJogo("(()=>{try{return !!parent.document}catch{return 'recusado'}})()")) ===
      "recusado",
  );
  // a chave que o jogo conhece é a do endereço dele: tenta escrever noutro projeto com ela, na sua origem e na do editor
  const ataque = await noJogo(
    `(async()=>{const r=[],k=location.pathname.split('/')[1],b=JSON.stringify({id:'${B.id}',caminho:'intruso.txt',texto:'entrei'});for(const o of ['', 'http://127.0.0.1:'+location.port, 'http://localhost:'+location.port])try{const x=await fetch(o+'/'+k+'/api/gravar',{method:'POST',body:b});r.push(x.status)}catch(e){r.push('recusado')}return r})()`,
  );
  ve(
    "e não consegue escrever noutro projeto pela API",
    Array.isArray(ataque) &&
      ataque.every((x) => x !== 200) &&
      !existsSync(join(obra, "beta", "intruso.txt")),
    ataque,
  );
  ve(
    "nem ler os ficheiros do outro",
    (await noJogo(
      `Promise.all(['/p/${B.id}/index.html','/../p/${B.id}/app.json'].map(c=>fetch('/'+location.pathname.split('/')[1]+c).then(r=>r.ok,()=>false))).then(l=>l.some(Boolean))`,
    )) === false,
  );
  await noJogo(
    "localStorage.setItem('progresso','de Alfa'), localStorage.setItem('oficina.sessao','estragado'), 0",
  );
  ve(
    "não mexe no que o editor guarda no browser",
    (await js("localStorage.getItem('oficina.sessao')")) === null,
  );
  await js("__oficina.parar()");
  await pausa(300);
  await js(`__oficina.abrirProjeto("${B.id}").then(()=>0)`, 12000);
  await js("__oficina.jogar(null).then(()=>0)");
  await ateJogo("document.querySelector('h1')?.textContent === 'Beta'");
  ve(
    "cada projeto tem o seu armazenamento",
    (await noJogo("localStorage.getItem('progresso')")) === null,
    await noJogo("localStorage.getItem('progresso')"),
  );
  await js("__oficina.parar()");
  await g.fechar();
}
if (s.enderecoDoJogo) {
  const pedir = (host, caminho, metodo = "GET", corpo) =>
    new Promise((ok, mal) => {
      const r = request(
        {
          host: "127.0.0.1",
          port: s.porta,
          path: caminho,
          method: metodo,
          headers: { Host: host.includes(":") ? host : `${host}:${s.porta}` },
        },
        (x) => {
          let t = "";
          x.on("data", (d) => (t += d));
          x.on("end", () => ok({ codigo: x.statusCode, cab: x.headers, texto: t }));
        },
      );
      r.on("error", mal);
      r.end(corpo);
    });
  const a = new URL(s.enderecoDoJogo(A));
  const b = new URL(s.enderecoDoJogo(B));
  const v = new URL(s.enderecoDaVista(A));
  const ka = a.pathname.split("/")[1];
  const kb = b.pathname.split("/")[1];
  ve(
    "a chave de um projeto não é a do editor nem a de outro",
    ka !== s.chave && ka !== kb && !s.chave.includes(ka),
  );
  ve(
    "a API não responde na origem de um projeto, nem com a chave do editor",
    (await pedir(a.hostname, `/${s.chave}/api/projetos`, "POST", "{}")).codigo === 404 &&
      (await pedir(a.hostname, `/${ka}/api/projetos`, "POST", "{}")).codigo === 404 &&
      (await pedir(v.hostname, `/${ka}/api/projetos`, "POST", "{}")).codigo === 404,
  );
  ve(
    "a chave de um projeto não abre outro",
    (await pedir(b.hostname, `/${ka}/p/${B.id}/index.html`)).codigo === 404 &&
      (await pedir(a.hostname, `/${ka}/p/${B.id}/index.html`)).codigo === 404 &&
      (await pedir(b.hostname, `/${kb}/p/${B.id}/index.html`)).codigo === 200,
  );
  ve(
    "nomes que não são da Oficina são recusados",
    (await pedir("mau.localhost", `/${s.chave}/`)).codigo === 403 &&
      (await pedir("exemplo.com", `/${s.chave}/`)).codigo === 403 &&
      (await pedir("p-" + A.id + ".localhost:1", a.pathname)).codigo === 403,
  );
  writeFileSync(
    join(obra, "beta", "mau.svg"),
    "<svg xmlns='http://www.w3.org/2000/svg'><script>1</script></svg>",
  );
  const html = await pedir("127.0.0.1", `/${s.chave}/p/${B.id}/index.html`);
  const svg = await pedir("127.0.0.1", `/${s.chave}/p/${B.id}/mau.svg`);
  ve(
    "na origem do editor não corre nada de um projeto",
    html.codigo === 302 &&
      html.cab.location.startsWith("http://p-" + B.id) &&
      (await pedir("127.0.0.1", `/${s.chave}/p/${A.id}/jogo.js`)).codigo === 404 &&
      /sandbox/.test(svg.cab["content-security-policy"] ?? ""),
    [html.codigo, svg.cab],
  );
}

console.log("\nMudanças de fora e desfazer");
{
  await editor(A);
  await js("__oficina.acoes.abrir('cenas/principal.cena.json').then(()=>0)");
  await js(
    "D().definir([no('Degrau2')._id],'cor','#112233','',false), __oficina.guardar().then(()=>0)",
  );
  await pausa(500);
  const c = lerCena();
  c.raiz.filhos.push({ tipo: "No3D", nome: "DaIA" });
  writeFileSync(cenaF, JSON.stringify(c, null, 2));
  await g.ate("!!no('DaIA')", 5000);
  await js("D().desfazer()");
  ve(
    "a mudança de fora desfaz-se",
    (await js("!no('DaIA') && no('Degrau2').props.cor === '#112233'")) === true,
  );
  ve(
    "e fica por guardar: o ficheiro do outro programa não é tocado",
    (await js("D().sujo")) === true && JSON.stringify(lerCena()).includes("DaIA"),
  );
  await js("D().desfazer()");
  ve(
    "e o que eu tinha feito antes também se desfaz",
    (await js("no('Degrau2').props.cor")) !== "#112233",
    await js("no('Degrau2').props.cor"),
  );
  await js("D().refazer(), D().refazer(), 0");
  ve(
    "refazer traz tudo de volta",
    (await js("!!no('DaIA') && no('Degrau2').props.cor === '#112233' && !D().sujo")) === true,
  );
  await js("__oficina.acoes.abrir('guioes/moeda.js').then(()=>0)");
  await pausa(400);
  const antes = readFileSync(pontos, "utf8");
  writeFileSync(pontos, antes.replace("export default", "// de fora\nexport default"));
  await g.ate("document.querySelector('.folha textarea').value.includes('// de fora')", 5000);
  ve(
    "um guião mudado por fora aparece, sem ficar por guardar",
    (await js(
      "document.querySelector('.folha textarea').value.includes('// de fora') && !__oficina.E.aba.sujo",
    )) === true,
  );
  await js("document.querySelector('.folha textarea').focus()");
  await codigo("Z");
  ve(
    "Ctrl+Z no código desfaz a mudança de fora",
    (await js(
      "!document.querySelector('.folha textarea').value.includes('// de fora') && __oficina.E.aba.sujo",
    )) === true,
  );
  await js("__oficina.guardar().then(()=>0)");
  await pausa(300);
}

console.log("\nCópia de recuperação");
{
  await js("__oficina.acoes.abrir('cenas/principal.cena.json').then(()=>0)");
  const disco = readFileSync(cenaF, "utf8");
  const nCopias = () => {
    const d = join(CASA, "recuperar", A.id);
    return existsSync(d) ? readdirSync(d).length : 0;
  };
  await js("D().definir([no('Degrau1')._id],'cor','#abcdef','',false)");
  await pausa(2600);
  ve(
    "o que está por guardar fica copiado, sem tocar no ficheiro",
    nCopias() === 1 && readFileSync(cenaF, "utf8") === disco,
    nCopias(),
  );
  if (s.enderecoDoJogo)
    ve(
      "com o editor aberto, não se oferece noutro lado",
      (await post("copias", { id: A.id })).length === 0,
    );
  await g.fechar();
  await pausa(500); // como se o programa caísse
  await editor(A);
  const pergunta = await g.ate(
    "document.querySelector('dialog[open] h1')?.textContent.startsWith('Recuperar')",
    6000,
  );
  ve("ao abrir outra vez, oferece recuperar", !!pergunta);
  await js("carregar('Recuperar')");
  await g.ate("no('Degrau1').props.cor === '#abcdef'", 4000);
  ve(
    "recupera para o editor, por guardar",
    (await js("no('Degrau1').props.cor === '#abcdef' && D().sujo")) === true &&
      readFileSync(cenaF, "utf8") === disco,
  );
  await js("D().desfazer()");
  ve(
    "e dá para desfazer",
    (await js("no('Degrau1').props.cor !== '#abcdef' && !D().sujo")) === true,
  );
  await js("D().refazer(), __oficina.guardar().then(()=>0)");
  await pausa(800);
  ve(
    "depois de guardar, a cópia desaparece",
    readFileSync(cenaF, "utf8").includes("#abcdef") && nCopias() === 0,
    nCopias(),
  );
  // o código também, e deitar fora
  await js("__oficina.acoes.abrir('guioes/moeda.js').then(()=>0)");
  await pausa(300);
  await js("document.querySelector('.folha textarea').focus()");
  await g.pedir("Input.insertText", { text: "// por guardar\n" });
  await pausa(2600);
  ve("o código por guardar também fica copiado", nCopias() === 1, nCopias());
  {
    const d = join(CASA, "recuperar", A.id);
    const c = JSON.parse(readFileSync(join(d, readdirSync(d)[0]), "utf8"));
    writeFileSync(
      join(d, "velha.json"),
      JSON.stringify({
        ...c,
        sessao: "velha",
        pid: 999999,
        quando: c.quando - 60000,
        texto: "// mais antiga",
      }),
    );
  } // de outro editor que também caiu
  await g.fechar();
  await pausa(500);
  await editor(A);
  await g.ate("!!document.querySelector('dialog[open]')", 6000);
  await js("carregar('Deitar fora')");
  await pausa(500);
  ve(
    "deitar fora apaga a cópia, e a mais antiga do mesmo ficheiro, e não muda nada",
    nCopias() === 0 &&
      !readFileSync(pontos, "utf8").includes("por guardar") &&
      (await js("!__oficina.E.abas.some(a=>a.sujo)")) === true,
    nCopias(),
  );
}

console.log("\nUm ciclo sem fim");
{
  const bom = readFileSync(pontos, "utf8");
  writeFileSync(pontos, bom.replace(/pronto\(\)\s*\{/, "$& for (;;) {}"));
  if (!readFileSync(pontos, "utf8").includes("for (;;)"))
    writeFileSync(pontos, bom.replace(/extends Guiao\s*\{/, "$& atualizar() { for (;;) {} }"));
  await pausa(600);
  await js("__oficina.jogar(null).then(()=>0)");
  await pausa(2500);
  const t = Date.now();
  const vivo = await js("1+1", 4000);
  ve("com o jogo preso, o editor responde", vivo === 2, vivo);
  const ms = Date.now() - t;
  if (vivo === 2) {
    console.log(`         respondeu em ${ms} ms`);
    ve(
      "e diz que o jogo não responde",
      !!(await g.ate(
        "document.querySelector('.jogar')?.innerText.includes('Não responde')",
        12000,
      )),
    );
    ve(
      "pode-se mudar a cena entretanto",
      (await js("D().definir([no('Degrau1')._id],'cor','#010203','',false)")) === true,
    );
    ve("Parar tira o jogo", (await js("carregar('Parar'), !__oficina.E.corre")) === true);
    writeFileSync(pontos, bom);
    await pausa(600);
    await js("__oficina.jogar(null).then(()=>0)", 9000);
    ve(
      "corrigido o guião, o jogo volta a correr",
      (await ateJogo("!!window.__motor && __motor.tempo > 0.5")) === true,
      await noJogo("location.href"),
    );
    await js("__oficina.parar()");
    await js("D().desfazer(), 0");
    await pausa(300);
    // e na vista 3D: um módulo do projeto preso
    const pj = join(obra, "alfa", "projeto.json");
    const J = readFileSync(pj, "utf8");
    mkdirSync(join(obra, "alfa", "nos"), { recursive: true });
    writeFileSync(join(obra, "alfa", "nos", "preso.js"), "for (;;) {}\n");
    writeFileSync(pj, JSON.stringify({ ...JSON.parse(J), modulos: ["nos/preso.js"] }));
    await g.fechar();
    await pausa(300);
    await editor(A);
    ve(
      "com a vista 3D presa, o editor abre e avisa",
      !!(await g.ate(
        "document.querySelector('.sem-vista:not([hidden])')?.innerText.includes('não responde')",
        15000,
      )),
    );
    await js("__oficina.acoes.abrir('cenas/principal.cena.json').then(()=>0)");
    await js("D().definir([no('Degrau1')._id],'cor','#0a0b0c','',false)");
    const gu = await js("__oficina.guardar()", 6000);
    ve("e continua a guardar", gu === true && readFileSync(cenaF, "utf8").includes("#0a0b0c"), [
      gu,
      await js(
        '[document.querySelector("dialog[open]")?.innerText, D().sujo, __oficina.E.aba.caminho, document.querySelector(".fundo .rolar").innerText]',
      ),
    ]);
    writeFileSync(join(obra, "alfa", "nos", "preso.js"), "\n");
    await js("carregar('Recarregar a vista')");
    ve(
      "corrigido o módulo, a vista recarrega",
      !!(await g.ate("window.__oficina.E.vista?.estatisticas().then(e=>e.nos>20)", 15000)) &&
        (await js("document.querySelector('.sem-vista').hidden")) === true,
    );
  }
  await limite(g.fechar(), 3000);
}

console.log("\nPorta e armazenamento entre arranques");
{
  const antes = s.porta;
  s.parar();
  await pausa(400);
  s = await servidorEstavel({});
  ve("a Oficina abre na mesma porta", s.porta === antes, [antes, s.porta]);
  await editor(A);
  await js("__oficina.jogar(null).then(()=>0)");
  await ateJogo("!!window.__motor");
  ve(
    "e o jogo encontra o que tinha guardado",
    (await noJogo("localStorage.getItem('progresso')")) === "de Alfa",
    await noJogo("[location.origin, ...Object.keys(localStorage)]"),
  );
  await g.fechar();
  if (porta) {
    porta.gravarConfig({ oficina: "x" });
    ve(
      "a porta fica escrita ao lado do resto",
      porta.lerConfig().porta === antes && porta.lerConfig().oficina === "x",
      porta.lerConfig(),
    );
    const dois = await servidorEstavel({});
    ve(
      "se estiver ocupada, usa outra, avisa, e não esquece a de sempre",
      dois.porta !== antes &&
        /ocupada/.test(
          (
            await (
              await fetch(dois.url + "api/projeto", {
                method: "POST",
                body: JSON.stringify({ id: A.id }),
              })
            ).json()
          ).portaMudou,
        ) &&
        porta.lerConfig().porta === antes,
    );
    dois.parar();
  }
}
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
