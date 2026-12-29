// Usa o painel de uma simulação no Chrome, com rato e teclado: node testes/testar-simulacao.mjs [pasta para as imagens]
import { noProjetos } from "../programa/nucleo/pasta-projetos.mjs";
import { cpSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const obra = mkdtempSync(join(tmpdir(), "oficina-sim-"));
process.env.OFICINA_CASA = join(obra, "casa");
mkdirSync(process.env.OFICINA_CASA);
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const s = await criarServidor({});
const fotos = process.argv[2];
let mal = 0;
let n = 0;
const ve = (nome, ok, extra = "") => {
  n++;
  if (!ok) mal++;
  console.log(`${ok ? "  certo" : "FALHOU "}  ${nome}${ok ? "" : "  " + JSON.stringify(extra)}`);
};
const erros = (g) => g.consola.filter((c) => c.tipo === "erro" && !/favicon/.test(c.texto));
const post = async (c, d) => {
  const r = await fetch(s.url + "api/" + c, { method: "POST", body: JSON.stringify(d) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.erro);
  return j;
};
try {
  const novo = await post("criar", {
    tipo: "simulacao",
    nome: "Chávena",
    pasta: join(obra, "chavena"),
  });
  cpSync(fileURLToPath(noProjetos("VariacaoPH")), join(obra, "ph"), {
    recursive: true,
  });
  const ph = await post("juntar", { pasta: join(obra, "ph") });
  const usar = async (id, largura, nome) => {
    const g = await abrir(`${s.url}p/${id}/index.html`, { largura, altura: 900, quadros: true });
    const js = (c) => g.avaliar(c);
    const foto = async (t) =>
      fotos && writeFileSync(join(fotos, `${nome}-${t}.png`), await g.imagem());
    const clica = async (sel) => {
      const p = await js(
        `(()=>{const e=${sel};e.scrollIntoView({block:"center"});const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`,
      );
      await g.rato("mover", ...p);
      await g.rato("descer", ...p);
      await g.rato("subir", ...p);
      await pausa(150);
    };
    const aba = (t) =>
      clica(`[...document.querySelectorAll('[role=tab]')].find(b=>b.textContent==='${t}')`);
    const vai = async () => {
      await clica(`document.querySelector('button[type=submit]')`);
      return g.ate(
        `/^Pronto|falhou|tem de|Escolhe/.test(document.querySelector('.estado').textContent)`,
        12000,
      );
    };
    const texto = () => js(`document.querySelector('[role=tabpanel]:not([hidden])').innerText`);
    const estado = () => js(`document.querySelector('.estado').textContent`);
    ve(`${nome}: o painel abre`, await g.ate(`!!document.querySelector('.parametros')`));
    return { g, js, foto, clica, aba, vai, texto, estado };
  };
  const a = await usar(novo.id, 1280, "chavena");
  await a.vai();
  ve(
    "projeto novo: corre e mostra o resultado certo",
    /20,49/.test(await a.texto()),
    await a.texto(),
  );
  await a.foto("corrida");
  await a.js(`document.querySelector('#p-tau').value='abc'`);
  await a.vai();
  ve(
    "um valor que não é número é recusado com o nome do campo",
    /Tempo próprio.*número/.test(await a.estado()),
    await a.estado(),
  );
  await a.js(`document.querySelector('#p-tau').value='25'`);
  await a.aba("Três malhas");
  await a.vai();
  const m = await a.texto();
  ve("três malhas: mostra ordem perto de 2", /\t(1,9|2,0|2\t)/.test(m), m);
  await a.foto("malhas");
  await a.aba("Variar");
  await a.vai();
  ve(
    "variar: desenha os gráficos",
    (await a.js(`document.querySelectorAll('#z-variar svg').length`)) >= 2,
  );
  await a.foto("variar");
  await a.aba("Sorteio");
  await a.vai();
  ve(
    "sorteio sem entradas explica o que falta",
    /Escolhe pelo menos/.test(await a.estado()),
    await a.estado(),
  );
  await a.clica(`document.querySelector('#z-sorteio input[type=checkbox]')`);
  await a.vai();
  ve("sorteio: média e intervalo", /semente 1/.test(await a.texto()), await a.texto());
  await a.foto("sorteio");
  await a.aba("Registo");
  ve(
    "registo: guarda todas as corridas",
    /61 corridas/.test(await a.texto()),
    (await a.texto()).slice(0, 90),
  );
  await a.foto("registo");
  ve("chávena: 0 erros", erros(a.g).length === 0, erros(a.g));
  await a.g.fechar?.();
  const b = await usar(ph.id, 1280, "ph");
  await b.vai();
  ve(
    "VariacaoPH: 144,2 min em x5",
    /pH chega a 6 em x5\t144,2/.test(await b.texto()),
    await b.texto(),
  );
  await b.js("scrollTo(0,0)");
  const r = await b.js(
    `(()=>{const r=document.querySelector('svg').getBoundingClientRect();return [r.left+r.width*.5,r.top+r.height*.5]})()`,
  );
  await b.g.rato("mover", ...r);
  await pausa(200);
  ve(
    "passar o rato mostra os cinco pontos",
    (await b.js(`document.querySelectorAll('.dica:not([hidden]) b').length`)) === 5,
  );
  await b.foto("corrida");
  await b.aba("Medidas");
  await b.vai();
  ve(
    "VariacaoPH: erro médio 3,55 min contra a experiência",
    /Todos\t[^\n]*3,5/.test(await b.texto()),
    await b.texto(),
  );
  await b.foto("medidas");
  ve("VariacaoPH: 0 erros", erros(b.g).length === 0, erros(b.g));
  await b.g.fechar?.();
  const c = await usar(ph.id, 390, "telemovel");
  await c.vai();
  ve(
    "telemóvel: nada sai do ecrã",
    await c.js(`document.documentElement.scrollWidth <= innerWidth`),
  );
  await c.js(`document.querySelector('.abas').scrollIntoView()`);
  await c.foto("corrida");
} catch (e) {
  ve("o teste chegou ao fim", false, e.stack);
}
console.log(`${n - mal}/${n}`);
await fechar();
s.fechar?.();
try {
  rmSync(obra, { recursive: true, force: true });
} catch {
  /* ainda em uso */
}
process.exit(mal ? 1 : 0);
