// O documento do editor: a história partilha os ramos iguais e nunca se estraga.   node testes/testar-documento.mjs
globalThis.document ??= {
  createElement: () => ({ style: {}, append() {}, setAttribute() {}, addEventListener() {} }),
  createElementNS: () => ({ setAttribute() {}, append() {} }),
  addEventListener() {},
  documentElement: {},
  body: {},
};
globalThis.location ??= { pathname: "/", hash: "" };
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
const { Documento, limpar, partilhar, diferenca } = await import("../programa/editor/documento.js");
let certos = 0;
let falhados = 0;
const ve = (nome, ok, extra) => {
  ok ? certos++ : falhados++;
  console.log(
    (ok ? "  certo  " : "FALHOU   ") +
      nome +
      (ok ? "" : "  " + JSON.stringify(extra)?.slice(0, 500)),
  );
};
let semente = 7;
const sorte = (n) => ((semente = (semente * 1103515245 + 12345) & 0x7fffffff) >> 8) % n;
const N = (nome, filhos = [], props = {}) => ({ tipo: "No3D", nome, props, filhos });
const cena = (g, k) => ({
  formato: 1,
  raiz: N(
    "Raiz",
    Array.from({ length: g }, (_, i) =>
      N(
        "Z" + i,
        Array.from({ length: k }, (_, j) =>
          N(`P${i}_${j}`, [], { pos: [i, 0, j], guiao: "guioes/a.js" }),
        ),
      ),
    ),
  ),
});

// 400 mudanças ao acaso; cada estado é comparado com uma fotografia independente, para trás e para a frente
const d = new Documento("cenas/x.cena.json", cena(8, 6), "m");
const fotos = [d.texto()];
const todos = () => {
  const l = [];
  (function v(n) {
    l.push(n);
    n.filhos?.forEach(v);
  })(d.raiz);
  return l;
};
for (let i = 0; i < 180; i++) {
  const l = todos();
  const n = l[1 + sorte(l.length - 1)];
  const o = l[sorte(l.length)];
  const q = sorte(6);
  const passo = d.passo;
  if (q < 2) d.definir([n._id], "pos", [sorte(99), sorte(99), i], [0, 0, 0], false);
  else if (q === 2) d.juntar(o._id, N("Novo" + i, [N("Dentro")]));
  else if (q === 3) {
    d.escolhidos = [n._id];
    if (l.length > 20) d.apagar();
  } else if (q === 4) d.mover([n._id], o._id, sorte(3));
  else {
    d.escolhidos = [n._id];
    d.duplicar();
  }
  if (d.passo !== passo) fotos.push(d.texto());
}
ve("há mais de 100 passos para experimentar", fotos.length > 100, fotos.length);
const mal = [];
for (let volta = 0; volta < 2; volta++) {
  for (let i = fotos.length - 2; i >= 0; i--) {
    d.desfazer();
    if (d.texto() !== fotos[i]) mal.push(["desfazer", i]);
  }
  for (let i = 1; i < fotos.length; i++) {
    d.refazer();
    if (d.texto() !== fotos[i]) mal.push(["refazer", i]);
  }
}
ve("desfazer e refazer tudo, duas vezes, dá sempre a cena certa", !mal.length, mal.slice(0, 5));
for (let i = 0; i < 30; i++) d.desfazer();
const antes = JSON.stringify(d.historia.slice(0, d.passo).map((h) => [h.antes, h.depois]));
d.raiz.filhos[0].nome = "Mexido";
d.raiz.filhos[0].props = { pos: [9, 9, 9] };
ve(
  "mexer na cena aberta não chega à história",
  JSON.stringify(d.historia.slice(0, d.passo).map((h) => [h.antes, h.depois])) === antes,
);

const e = new Documento("cenas/y.cena.json", cena(50, 99), "m");
const z = e.raiz.filhos[20].filhos[5];
const t0 = performance.now();
for (let i = 0; i < 100; i++) e.definir([z._id], "pos", [i, 1, 1], [0, 0, 0], false);
const ms = (performance.now() - t0) / 100;
const objetos = new Set();
for (const h of e.historia)
  for (const r of [h.antes, h.depois])
    (function v(n) {
      if (objetos.has(n)) return;
      objetos.add(n);
      n.filhos?.forEach(v);
    })(r);
console.log(
  `   5000 nós, 100 passos: ${objetos.size} nós guardados (sem partilhar seriam ${200 * 5001}); ${ms.toFixed(1)} ms por mudança`,
);
ve("100 passos numa cena de 5000 nós guardam menos de 6000 nós", objetos.size < 6000, objetos.size);
ve(
  "a vista só recebe a mudança",
  JSON.stringify(diferenca(e.historia[3].antes, e.historia[3].depois).map((o) => o.t)) ===
    '["definir"]',
);

const f = new Documento("cenas/w.cena.json", cena(2, 2), "m");
f.definir([f.raiz.filhos[0]._id], "pos", [1, 2, 3], [0, 0, 0], false);
f.raiz.filhos[1].filhos[0].props.guiao = "guioes/b.js";
f.trocarFicheiros(
  new Map([
    ["guioes/a.js", "guioes/b.js"],
    ["guioes/b.js", "guioes/a.js"],
  ]),
);
f.desfazer();
ve(
  "trocar dois ficheiros de nome acerta também os ramos partilhados, uma vez só",
  f.raiz.filhos.every((g) => g.filhos.every((x) => x.props.guiao === "guioes/b.js")),
  limpar(f.raiz),
);
const p1 = {
  _id: 1,
  nome: "a",
  filhos: [
    { _id: 2, nome: "b" },
    { _id: 3, nome: "c" },
  ],
};
const p2 = structuredClone(p1);
p2.filhos.reverse();
const p3 = partilhar(p2, p1);
ve(
  "trocar a ordem partilha os filhos e guarda a ordem nova",
  p3 !== p1 && p3.filhos[0] === p1.filhos[1] && p3.filhos[1] === p1.filhos[0],
);
ve(
  "tirar o último filho não conta como igual",
  partilhar({ _id: 1, nome: "a", filhos: [{ _id: 2, nome: "b" }] }, p1).filhos.length === 1,
);
const g = new Documento("cenas/v.cena.json", cena(1, 1), "m");
const gid = g.raiz.filhos[0]._id;
g.definir([gid], "filhos", 3, 1, false);
g.definir([gid], "filhos", 4, 1, false);
g.desfazer();
ve(
  "uma propriedade chamada «filhos» também conta",
  g.no(gid).props.filhos === 3 && g.refazer() && g.no(gid).props.filhos === 4,
  g.no(gid),
);
ve(
  "uma mudança que não muda nada não faz passo",
  !g.definir([gid], "filhos", 4, 1, false) && g.passo === 2,
  g.passo,
);
const antesDe = JSON.stringify(g.historia[1].antes);
g.definir([gid], "cor", "#111111", "", "arrastar");
g.definir([gid], "cor", "#222222", "", "arrastar");
g.definir([gid], "cor", "#333333", "", "arrastar");
ve(
  "mudanças seguidas são um só passo",
  g.passo === 3 &&
    g.no(gid).props.cor === "#333333" &&
    g.desfazer() &&
    g.no(gid).props.cor === undefined &&
    JSON.stringify(g.historia[1].antes) === antesDe,
  [g.passo, g.no(gid)],
);
console.log(`\n${certos} certos, ${falhados} falhados`);
process.exit(falhados ? 1 : 0);
