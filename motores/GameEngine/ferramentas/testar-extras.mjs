// Testa a geração procedural e os caminhos com muitas sementes (sem browser):
//   node ferramentas/testar-extras.mjs
import { masmorra, caverna, labirinto, plataformas, distancias } from "../motor/extras/gerar.js";
import { caminho, visivel, simplificar } from "../motor/extras/caminhos.js";
import { criarTerreno } from "../motor/extras/terreno.js";
import { criarAcaso } from "../motor/extras/acaso.js";
import { criarRuido } from "../motor/extras/ruido.js";
import { criarAgenda, criarTremor, criarMaquina, curvas } from "../motor/extras/tempo.js";

let falhas = 0;
let feitas = 0;
const certo = (ok, msg) => {
  feitas++;
  if (!ok) {
    falhas++;
    if (falhas < 20) console.log("FALHA:", msg);
  }
};
const contar = (m, letra) => m.linhas.join("").split(letra).length - 1;

for (let s = 0; s < 300; s++) {
  for (const [nome, fn] of [
    ["masmorra", masmorra],
    ["caverna", caverna],
    ["labirinto", labirinto],
  ]) {
    const m = fn({ semente: s });
    certo(
      m.linhas.length === m.filas && m.linhas.every((l) => l.length === m.colunas),
      `${nome} ${s}: tamanho`,
    );
    certo(contar(m, "P") === 1 && contar(m, "S") === 1, `${nome} ${s}: início e saída`);
    const d = distancias(m.livre, m.colunas, m.filas, m.inicio);
    let isoladas = 0;
    for (let f = 0; f < m.filas; f++)
      for (let c = 0; c < m.colunas; c++) if (m.livre(c, f) && d[f * m.colunas + c] < 0) isoladas++;
    certo(isoladas === 0, `${nome} ${s}: ${isoladas} casas isoladas`);
    const p = caminho(m.livre, m.colunas, m.filas, m.inicio, m.fim);
    certo(p && p.length > 1, `${nome} ${s}: sem caminho`);
    if (p) {
      certo(
        p.every(([c, f]) => m.livre(c, f)),
        `${nome} ${s}: caminho atravessa parede`,
      );
      const curto = simplificar(m.livre, p);
      certo(
        curto.every((a, i) => i === 0 || visivel(m.livre, curto[i - 1], a)),
        `${nome} ${s}: atalho sem visão`,
      );
    }
    // A* sem diagonais tem de dar o mesmo comprimento que a procura em largura
    const r = caminho(m.livre, m.colunas, m.filas, m.inicio, m.fim, { diagonal: false });
    certo(
      r && r.length - 1 === d[m.fim[1] * m.colunas + m.fim[0]],
      `${nome} ${s}: A* não é o mais curto`,
    );
    certo(
      JSON.stringify(fn({ semente: s }).linhas) === JSON.stringify(m.linhas),
      `${nome} ${s}: não repete com a mesma semente`,
    );
  }
  // plataformas: entre colunas de chão seguidas, o buraco e a subida cabem no salto
  const salto = { altura: 3, distancia: 4 };
  const p = plataformas({ semente: s, salto });
  let ultimo = 0;
  for (let c = 1; c < p.colunas; c++) {
    if (p.chao[c] < 0) continue;
    certo(c - ultimo - 1 <= salto.distancia - 2, `plataformas ${s}: buraco de ${c - ultimo - 1}`);
    certo(
      p.chao[c] - p.chao[ultimo] <= salto.altura - 1,
      `plataformas ${s}: subida de ${p.chao[c] - p.chao[ultimo]}`,
    );
    ultimo = c;
  }
  certo(
    ultimo === p.colunas - 1 && contar(p, "P") === 1 && contar(p, "S") === 1,
    `plataformas ${s}: não chega ao fim`,
  );
}
// tamanhos e opções extremos não podem rebentar
for (const o of [
  { colunas: 20, filas: 16, salas: 3 },
  { colunas: 100, filas: 80, salas: 40 },
])
  certo(masmorra(o).linhas.length === o.filas, "masmorra extremos");
for (const e of [0.1, 0.62, 0.8])
  certo(contar(caverna({ enchimento: e }), "P") === 1, "caverna enchimento " + e);

const t = criarTerreno({ semente: 5 });
certo(
  t.malha.indices.length === 80 * 80 * 6 && t.colisao.vertices.length === 81 * 81 * 3,
  "terreno: tamanhos",
);
certo(t.malha.posicao.every(Number.isFinite), "terreno: NaN");
// alturaEm tem de coincidir com a malha desenhada (centro de cada triângulo)
let pior = 0;
for (let i = 0; i < t.malha.indices.length; i += 3) {
  const p = t.malha.posicao;
  const x = (p[i * 3] + p[i * 3 + 3] + p[i * 3 + 6]) / 3;
  const y = (p[i * 3 + 1] + p[i * 3 + 4] + p[i * 3 + 7]) / 3;
  const z = (p[i * 3 + 2] + p[i * 3 + 5] + p[i * 3 + 8]) / 3;
  pior = Math.max(pior, Math.abs(t.alturaEm(x, z) - y));
  certo(t.malha.normal[i * 3 + 1] > 0, "terreno: face virada para baixo");
}
certo(pior < 1e-3, "terreno: alturaEm difere " + pior);
certo(
  t.alturaEm(-40, -40) < 0 && t.pontos(50).length > 20,
  "terreno: mar na borda e pontos em terra",
);

const a = criarAcaso("x");
const b = criarAcaso("x");
certo(
  [1, 2, 3, 4].every(() => a.n() === b.n()),
  "acaso: repetição",
);
let min = 9;
let max = -9;
let soma = 0;
for (let i = 0; i < 20000; i++) {
  const v = a.inteiro(1, 6);
  min = Math.min(min, v);
  max = Math.max(max, v);
  soma += v;
}
certo(min === 1 && max === 6 && Math.abs(soma / 20000 - 3.5) < 0.05, "acaso: distribuição");
const r = criarRuido(3);
let m1 = 0;
for (let i = 0; i < 20000; i++)
  m1 = Math.max(m1, Math.abs(r.fbm(i * 0.137, i * 0.071)), Math.abs(r.d2(i * 0.093, 2)));
certo(m1 <= 1.05 && m1 > 0.4, "ruído: intervalo " + m1);

const ag = criarAgenda();
const alvo = { x: 0 };
let vezes = 0;
let uma = 0;
ag.animar(alvo, { x: 10 }, 1, { curva: "linear" });
const parar = ag.cada(0.25, () => vezes++);
ag.depois(0.5, () => uma++);
for (let i = 0; i < 60; i++) ag.atualizar(1 / 60);
certo(
  Math.abs(alvo.x - 10) < 1e-6 && vezes === 4 && uma === 1,
  `agenda: ${alvo.x} ${vezes} ${uma}`,
);
parar();
ag.atualizar(1);
certo(vezes === 4 && ag.ativas === 0, "agenda: parar");
certo(
  Object.values(curvas).every((f) => Math.abs(f(0)) < 1e-6 && Math.abs(f(1) - 1) < 1e-6),
  "curvas: extremos",
);
const tr = criarTremor();
tr.bater(1);
for (let i = 0; i < 120; i++) tr.atualizar(1 / 60);
certo(tr.atualizar(1 / 60)[0] === 0, "tremor: não pára");
let entrou = 0;
const mq = criarMaquina({ a: {}, b: { entrar: () => entrou++ } }, "a");
mq.ir("b");
mq.ir("b");
certo(entrou === 1 && mq.estado === "b", "máquina");

// ---------- progresso gravado ----------
{
  class Local {
    constructor(limite = Infinity) {
      this.m = new Map();
      this.limite = limite;
    }
    get length() {
      return this.m.size;
    }
    key(i) {
      return [...this.m.keys()][i] ?? null;
    }
    getItem(k) {
      return this.m.get(k) ?? null;
    }
    removeItem(k) {
      this.m.delete(k);
    }
    setItem(k, t) {
      let n = k.length + String(t).length;
      for (const [a, b] of this.m) if (a !== k) n += a.length + b.length;
      if (n > this.limite)
        throw Object.assign(new Error("exceeded the quota"), { name: "QuotaExceededError" });
      this.m.set(k, String(t));
    }
  }
  let vez = 0;
  const abrir = async (local, ponte) => {
    Object.defineProperty(globalThis, "localStorage", {
      value: local,
      configurable: true,
      writable: true,
    });
    globalThis.AppBridge = ponte;
    return (await import("../motor/extras/guardar.js?vez=" + vez++)).criarGuardados;
  };
  const erroDaConsola = console.error;
  const avisoDaConsola = console.warn;
  console.error = console.warn = () => {};
  const igual = (a, b, nome) =>
    certo(
      JSON.stringify(a) === JSON.stringify(b),
      `guardar, ${nome}: ${JSON.stringify(a)} em vez de ${JSON.stringify(b)}`,
    );

  // como sempre foi, com as gravações que já existem
  const l = new Local();
  l.setItem("motor:velho:recorde", "12");
  l.setItem("motor:velho:mundo", '{"nivel":3}');
  let criar = await abrir(l);
  let d = criar("velho");
  igual(
    [d.ler("recorde", 0), d.ler("mundo"), d.ler("nada", 7), d.ler("nada")],
    [12, { nivel: 3 }, 7, null],
    "gravações antigas",
  );
  igual(
    [d.escrever("recorde", 20), l.getItem("motor:velho:recorde")],
    [true, "20"],
    "mesma forma no aparelho",
  );
  d.apagar("recorde");
  igual([d.ler("recorde", 0), d.anterior("recorde")], [0, null], "apagar");

  // cópia da anterior
  const falhas = [];
  d = criar("copia", { aoFalhar: (f) => falhas.push(f.motivo) });
  d.escrever("mundo", { nivel: 1 });
  d.escrever("mundo", { nivel: 2 });
  igual(d.anterior("mundo"), { nivel: 1 }, "a anterior fica");
  l.setItem("motor:copia:mundo", '{"nivel":');
  igual(
    [d.ler("mundo"), falhas],
    [{ nivel: 1 }, ["estragado"]],
    "gravação estragada: vale a anterior, com aviso",
  );
  d.escrever("mundo", { nivel: 5 });
  igual(
    [d.ler("mundo"), d.anterior("mundo")],
    [{ nivel: 5 }, { nivel: 1 }],
    "uma estragada não tapa a cópia boa",
  );

  // versões
  const passos = { 2: (v) => ({ ...v, vidas: 3 }), 3: (v) => ({ ...v, vidas: v.vidas * 2 }) };
  d = criar("velho", { versao: 3, migrar: passos });
  igual(d.ler("mundo"), { nivel: 3, vidas: 6 }, "sem versão é a 1 e passa por todas");
  d.escrever("mundo", { nivel: 4, vidas: 9 });
  igual(
    [d.ler("mundo"), d.anterior("mundo")],
    [
      { nivel: 4, vidas: 9 },
      { nivel: 3, vidas: 6 },
    ],
    "a atual não se migra outra vez",
  );
  const novas = [];
  const antigo = criar("velho", { versao: 2, aoFalhar: (f) => novas.push(f.motivo) });
  igual(
    [antigo.ler("mundo", "nada"), novas],
    ["nada", ["versao"]],
    "gravação de uma versão mais nova",
  );
  antigo.escrever("mundo", { nivel: 1 });
  certo(
    l.getItem("motor:velho:mundo#versao3")?.includes('"vidas":9'),
    "guardar: a gravação mais nova não se perde",
  );

  // espaços
  d = criar("rpg");
  d.espaco("1").escrever("mundo", { nivel: 1 });
  await new Promise((r) => setTimeout(r, 5));
  d.espaco("2").escrever("mundo", { nivel: 8 });
  d.espaco("2").descrever({ nivel: 8 });
  igual(
    [
      d.espaco("1").ler("mundo"),
      d.espaco(2).ler("mundo"),
      d.ler("mundo"),
      d.espacos().map((e) => [e.nome, e.resumo]),
    ],
    [
      { nivel: 1 },
      { nivel: 8 },
      null,
      [
        ["2", { nivel: 8 }],
        ["1", null],
      ],
    ],
    "espaços separados",
  );
  d.apagarEspaco("2");
  igual(
    [d.espacos().length, d.espaco("2").ler("mundo"), d.espaco("1").ler("mundo")],
    [1, null, { nivel: 1 }],
    "apagar um espaço",
  );

  // sem espaço
  const cheio = [];
  criar = await abrir(new Local(200));
  d = criar("p", { aoFalhar: (f) => cheio.push(f.motivo) });
  igual(
    [d.escrever("a", "x".repeat(60)), d.escrever("a", "y".repeat(120)), d.ler("a")[0]],
    [true, true, "y"],
    "sem lugar para a cópia, grava na mesma",
  );
  igual(
    [d.escrever("a", "z".repeat(500)), cheio, d.falha?.motivo, d.ler("a")[0]],
    [false, ["cheio"], "cheio", "z"],
    "cheio: avisa e fica em memória",
  );
  criar = await abrir(globalThis.localStorage);
  igual(criar("p").ler("a")[0], "y", "cheio: a última gravação boa continua no aparelho");

  // app compilada: ficheiros
  const disco = new Map();
  const ponte = {
    isNative: () => true,
    fs: {
      read: async (f) => disco.get(f) ?? null,
      write: async (f, t) => {
        if (ponte.avariado) throw new Error("disco cheio");
        disco.set(f, t);
      },
    },
  };
  const porta1 = new Local();
  porta1.setItem("motor:jogo:mundo", '{"nivel":2}');
  criar = await abrir(porta1, ponte);
  d = criar("jogo");
  igual(d.ler("mundo"), { nivel: 2 }, "app: lê o que estava no localStorage");
  d.escrever("mundo", { nivel: 3 });
  d.escrever("mundo", { nivel: 4 });
  igual(await d.gravado(), true, "app: gravado()");
  certo(disco.size > 0, "app: escreveu ficheiros");
  criar = await abrir(new Local(), ponte);
  d = criar("jogo");
  igual(
    d.ler("mundo"),
    { nivel: 4 },
    "app: outra porta, com o localStorage vazio, tem o progresso",
  );
  d.escrever("mundo", { nivel: 5 });
  await d.gravado();
  const recente = [...disco].sort((a, b) => JSON.parse(b[1]).vez - JSON.parse(a[1]).vez)[0][0];
  disco.set(recente, disco.get(recente).slice(0, 30));
  criar = await abrir(new Local(), ponte);
  igual(criar("jogo").ler("mundo"), { nivel: 4 }, "app: ficheiro cortado a meio, vale o outro");
  criar = await abrir(porta1, ponte);
  const doDisco = [];
  d = criar("jogo", { aoFalhar: (f) => doDisco.push(f.motivo) });
  ponte.avariado = true;
  d.escrever("mundo", { nivel: 6 });
  igual([await d.gravado(), doDisco], [false, ["recusado"]], "app: disco avariado avisa");
  const parada = {
    isNative: () => true,
    fs: { read: () => new Promise(() => {}), write: async () => {} },
  };
  const t0 = Date.now();
  criar = await abrir(new Local(), parada);
  criar("x").escrever("a", 1);
  certo(
    criar("x").ler("a") === 1 && Date.now() - t0 < 6000,
    "app: ponte parada, o jogo abre na mesma",
  );
  // uma vez os ficheiros não abrem, e joga-se na mesma; na vez seguinte já abrem, com o que lá estava antes
  const bom = new Map();
  const ponteBoa = {
    isNative: () => true,
    fs: {
      read: async (f) => bom.get(f) ?? null,
      write: async (f, t) => {
        bom.set(f, t);
      },
    },
  };
  const casa = new Local();
  criar = await abrir(casa, ponteBoa);
  d = criar("y");
  d.escrever("mundo", { nivel: 1 });
  d.escrever("mundo", { nivel: 2 });
  await d.gravado();
  criar = await abrir(casa, parada);
  criar("y").escrever("mundo", { nivel: 3 });
  criar = await abrir(casa, ponteBoa);
  igual(criar("y").ler("mundo"), { nivel: 3 }, "app: o que se jogou sem os ficheiros não se perde");
  delete globalThis.AppBridge;
  delete globalThis.localStorage;
  console.error = erroDaConsola;
  console.warn = avisoDaConsola;
}

console.log(`${feitas} verificações, ${falhas} falhas`);
process.exit(falhas ? 1 : 0);
