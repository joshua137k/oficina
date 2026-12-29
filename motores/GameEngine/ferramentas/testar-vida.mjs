#!/usr/bin/env node
// Testa a biblioteca VIDA (motor/vida) pelo mesmo caminho que os jogos usam: JS -> vida.wasm.
//   node ferramentas/testar-vida.mjs
// Os valores esperados vêm de fora do código: tabelas publicadas, contas à mão e leis de conservação.
import { criarVida, ErroVida } from "../motor/vida/index.js";

const vida = await criarVida();
let maus = 0;
let total = 0;
const ok = (nome, certo, extra = "") => {
  total++;
  if (!certo) maus++;
  console.log(`${certo ? "ok   " : "FALHA"} ${nome}${extra !== "" ? "  [" + extra + "]" : ""}`);
};
const perto = (nome, a, b, tol) =>
  ok(nome, Math.abs(a - b) <= tol, `${+a.toPrecision(5)} esperado ${b} ± ${tol}`);
const falha = (nome, f, pedaco) => {
  try {
    f();
    ok(nome, false, "não deu erro");
  } catch (e) {
    ok(nome, e instanceof ErroVida && e.message.includes(pedaco), e.message.slice(0, 90));
  }
};
const lei = (id, a) => vida.lei(id, a).valor;

// ---- leis contra valores conhecidos ----
{
  const r = lei("radiacaoTopo", { latitude: -20, dia: 246 }); // exemplo 8 da FAO-56: 32,2 MJ/m²/dia
  perto("radiação no topo (FAO-56, exemplo 8)", r.Ra, 32.2, 0.3);
  perto("Kleiber: 70 kg gastam cerca de 82 W", lei("metabolismoBasal", { M: 70 }), 82, 3);
  perto(
    "Miami a 13,2 °C sem falta de água, conta à mão",
    lei("miami", { T: 13.2, P: 9999 }),
    1690,
    30,
  );
  perto(
    "chita (43 kg) pela lei geral corre menos do que a real",
    lei("velocidadeMaxima", { M: 43 }),
    61,
    12,
  );
  perto(
    "passada do Froude 1 é 2,4 ancas",
    lei("passada", { v: Math.sqrt(9.81), anca: 1 }),
    2.4,
    1e-6,
  );
  ok(
    "Köppen de Lisboa é Csa",
    lei("koppen", {
      T: [11.6, 12.7, 14.9, 15.9, 18, 21.2, 23.1, 23.5, 22.1, 18.8, 15, 12.4],
      P: [100, 85, 53, 68, 54, 16, 4, 6, 33, 101, 128, 127],
    }) === "Csa",
  );
  ok(
    "Köppen de Manaus é tropical",
    lei("koppen", {
      T: Array(12).fill(27),
      P: [260, 290, 310, 300, 260, 110, 90, 60, 80, 130, 180, 220],
    }).startsWith("A"),
  );
  ok(
    "todas as leis têm fórmula, unidades, fonte, confiança e argumentos",
    Object.values(vida.leis()).every(
      (l) => l.formula && l.unidades && l.fonte && l.confianca && Array.isArray(l.argumentos),
    ),
    Object.keys(vida.leis()).length + " leis",
  );
  // calcula cada lei com números quaisquer: nenhuma pode ficar por ligar
  const mau = Object.entries(vida.leis()).filter(([id, f]) => {
    const a = {};
    for (const x of f.argumentos) {
      const n = x.split(" ")[0];
      if (!x.includes("("))
        a[n] = x.includes("[12]") ? Array(12).fill(15) : x.includes("[") ? [1, 2] : 1.5;
    }
    if (id === "feitico") Object.assign(a, { tipo: "levitar", M: 70, altura: 2 });
    try {
      const v = vida.lei(id, a).valor;
      return !(
        typeof v === "string" ||
        (typeof v === "number" && Number.isFinite(v)) ||
        typeof v === "object"
      );
    } catch (e) {
      console.log("   ", id, e.message);
      return true;
    }
  });
  ok("todas as leis calculam", mau.length === 0, mau.map((x) => x[0]).join(" "));
}
// ---- espécies ----
{
  const l = vida.especies();
  const reais = vida.especies({ fantasticos: false });
  const fic = vida.especies({ fantasticos: true });
  ok(
    "há espécies reais e fantásticas, e não se misturam",
    reais.length >= 40 &&
      fic.length >= 25 &&
      reais.length + fic.length === l.length &&
      reais.every((e) => !["dragao", "slime"].includes(e.id)),
    `${reais.length} + ${fic.length}`,
  );
  ok(
    "cada criatura fantástica explica a ciência e diz o que é inventado",
    fic.every((e) => {
      const f = vida.especie(e.id);
      return f.explicacao.length > 80 && f.inventado.length > 20;
    }),
  );
  const lobo = vida.especie("lobo");
  ok(
    "o lobo come veado e não come urso",
    lobo.come.includes("veado") && !lobo.come.includes("urso"),
    lobo.come.join(" "),
  );
  ok(
    "o veado é herbívoro e o lobo carnívoro",
    vida.especie("veado").nivelTrofico === "herbívoro" && lobo.nivelTrofico === "carnívoro",
  );
  const meu = vida.especie({ id: "bisonte", massa: 700, dieta: { erva: 1 } });
  ok(
    "uma ficha com massa e dieta fica completa e diz o que foi calculado",
    meu.gestacao > 200 && meu.gestacao < 450 && meu.derivados.includes("gestacao"),
    `gestação ${meu.gestacao.toFixed(0)} dias`,
  );
  falha("espécie sem dieta dá um erro claro", () => vida.especie({ id: "x", massa: 3 }), "dieta");
  falha(
    "campo mal escrito é recusado",
    () => vida.especie({ id: "x", masa: 3, massa: 3, dieta: { erva: 1 } }),
    "masa",
  );
  const voa = (M, envergadura) => lei("vooGigante", { M, envergadura }).voaSemMagia;
  ok(
    "voam a abetarda (12 kg, 2,5 m) e o Quetzalcoatlus (220 kg, 10,5 m); o dragão de 900 kg não",
    voa(12, 2.5) && voa(220, 10.5) && !voa(900),
  );
}
// ---- mundo: água, azoto, produção ----
{
  const m = vida.mundo({
    semente: "t",
    geologia: { casas: 40, celula: 250, tipo: "continente", relevo: 400 },
    clima: "temperadoOceanico",
  });
  const antes = m.estado().plantas.azoto;
  m.passo(730);
  const depois = m.estado().plantas.azoto;
  ok(
    "o azoto conserva-se em 2 anos sem animais",
    Math.abs(depois / antes - 1) < 1e-9,
    `${antes.toFixed(6)} -> ${depois.toFixed(6)}`,
  );
  const a = vida.mundo({
    semente: "igual",
    clima: "savana",
    geologia: { casas: 32, celula: 400 },
    especies: "auto",
  });
  const b = vida.mundo({
    semente: "igual",
    clima: "savana",
    geologia: { casas: 32, celula: 400 },
    especies: "auto",
  });
  a.passo(400);
  b.passo(400);
  ok(
    "a mesma semente dá o mesmo mundo e a mesma história",
    JSON.stringify(a.estado()) === JSON.stringify(b.estado()),
  );
  ok(
    "num mundo real não aparecem criaturas de ficção",
    a.estado().especies.every((e) => !vida.especie(e.id).fantastico) &&
      Math.max(...a.camada("mana").valores) === 0,
  );
  const selva = vida
    .mundo({
      semente: "s",
      clima: "tropicalHumido",
      geologia: { casas: 32, celula: 500 },
      especies: "auto",
    })
    .estado()
    .especies.map((e) => e.id);
  ok(
    "os animais de um sítio são da mesma parte do mundo",
    ["paleartico", "neartico", "neotropical", "afrotropical", "saaroArabico"].some((r) =>
      selva.every((i) => vida.especie(i).reinos.includes(r)),
    ),
    selva.join(" "),
  );
  // a água corre sempre para baixo: um rio grande tem de chegar ao mar ou à borda
  const q = a.camada("caudal").valores;
  const mar = a.camada("agua").valores;
  const n = a.casas;
  let max = 0;
  for (let i = 0; i < q.length; i++) if (mar[i] !== 2 && q[i] > q[max]) max = i;
  const viz = [-1, 1, -n, n, -n - 1, -n + 1, n - 1, n + 1].map((d) => max + d);
  ok(
    "o maior rio desagua no mar",
    viz.some((c) => mar[c] === 2),
    `caudal ${q[max].toFixed(2)} m³/s`,
  );
  falha("clima desconhecido dá um erro claro", () => vida.mundo({ clima: "marte" }), "marte");
  falha("casa fora do mapa", () => m.casa(999999), "fora");
}
// ---- plantas contra o modelo de Miami, em vários climas ----
for (const clima of [
  "mediterranico",
  "temperadoOceanico",
  "boreal",
  "estepe",
  "savana",
  "tropicalHumido",
  "deserto",
  "tundra",
]) {
  const m = vida.mundo({
    semente: "npp",
    geologia: { casas: 16, celula: 250, tipo: "continente", relevo: 200 },
    clima,
  });
  const t = m.camada("temperatura").valores;
  const p = m.camada("chuva").valores;
  let miami = 0;
  t.forEach((v, i) => {
    miami += lei("miami", { T: v, P: p[i] }) / t.length;
  });
  let soma = 0;
  for (let d = 0; d < 1095; d += 15) {
    m.passo(15);
    const v = m.camada("npp").valores;
    soma += (v.reduce((x, y) => x + y, 0) / v.length) * 15;
  }
  const r = soma / 3 / miami;
  ok(
    `produção das plantas em ${clima}: ordem de grandeza de Miami`,
    r > 0.3 && r < 1.6,
    `${(soma / 3).toFixed(0)} / ${miami.toFixed(0)} g/m²/ano = ${r.toFixed(2)}`,
  );
}
// ---- predador e presa ----
{
  const base = {
    semente: "pp",
    geologia: { casas: 36, celula: 500, tipo: "continente", relevo: 400 },
    clima: "temperadoOceanico",
  };
  const com = vida.mundo({ ...base, especies: ["veado", "corco", "lobo"] });
  const sem = vida.mundo({ ...base, especies: ["veado", "corco"] });
  com.passo(3650);
  sem.passo(3650);
  const conta = (m, id) => m.estado().especies.find((e) => e.id === id);
  ok(
    "com lobos há menos corços e veados do que sem lobos",
    conta(com, "veado").animais + conta(com, "corco").animais <
      conta(sem, "veado").animais + conta(sem, "corco").animais,
    `${conta(com, "veado").animais + conta(com, "corco").animais} < ${conta(sem, "veado").animais + conta(sem, "corco").animais}`,
  );
  const bio =
    conta(com, "lobo").biomassaKg /
    (conta(com, "veado").biomassaKg + conta(com, "corco").biomassaKg);
  ok(
    "a massa de lobos é perto de 1 % da das presas (Carbone & Gittleman 2002)",
    bio > 0.001 && bio < 0.03,
    (bio * 100).toFixed(2) + " %",
  );
  const so = vida.mundo({ ...base, especies: ["lobo"] });
  so.passo(730);
  ok(
    "lobos sem presas morrem todos",
    conta(so, "lobo").animais === 0 && so.avaliar().avisos.length > 0,
  );
}
// ---- modelos ----
{
  const l = vida.modelo("logistico", { N: 10, r: 0.5, K: 1000, tempo: 60 });
  perto("logístico: chega a K", l.fim[0], 1000, 1);
  const t = 4;
  const exato = 1000 / (1 + 99 * Math.exp(-0.5 * t));
  perto(
    "logístico: igual à solução exata aos 4 anos",
    vida.modelo("logistico", { N: 10, r: 0.5, K: 1000, tempo: t }).fim[0],
    exato,
    1e-3,
  );
  const z = vida.modelo("zombies", { S: 1000, Z: 1, b: 1.25, k: 1, tempo: 400 });
  const h = vida.modelo("zombies", { S: 1000, Z: 1, b: 0.8, k: 1, tempo: 400 });
  perto("zombies com κ/β = 0,8: sobram Z0 + 0,2·S zombies (Alemi 2015, eq. 11)", z.fim[1], 201, 2);
  ok(
    "zombies com κ/β acima de 1: ganham os humanos",
    h.fim[0] > 900 && h.fim[1] < 0.01,
    h.fim[0].toFixed(0) + " humanos",
  );
}
// ---- habitat num relevo dado (um cenário feito à mão) ----
{
  const n = 32;
  const celula = 2;
  const alturas = [];
  const agua = [];
  const vedadas = [];
  for (let z = 0; z < n; z++)
    for (let x = 0; x < n; x++) {
      const r = Math.hypot(x - 15.5, z - 15.5);
      alturas.push(r < 5 ? -2 : r * 0.1 + 0.37 * Math.sin(x));
      agua.push(r < 5 ? 2 : 0);
      vedadas.push(r > 13.5);
    }
  const h = vida.habitat({
    semente: "taca",
    geologia: { casas: n, celula, alturas, agua, vedadas },
    especies: [
      { id: "coelho", quantos: 10 },
      { id: "veado", quantos: 3 },
    ],
    escala: 60,
  });
  ok(
    "relevo dado: as alturas ficam como vieram",
    h.camada("altura").valores.every((v, i) => Math.abs(v - alturas[i]) < 1e-4),
  );
  let fora = 0;
  let anda = 0;
  const antes = h.animais();
  for (let i = 0; i < 9000; i++) {
    h.passo(1 / 60);
    if (i % 10 === 0)
      for (const a of h.animais()) {
        const c = Math.floor(a.z / celula) * n + Math.floor(a.x / celula);
        if (vedadas[c] || agua[c]) fora++;
      }
  }
  for (const a of h.animais()) {
    const b = antes.find((x) => x.id === a.id);
    if (b && Math.hypot(a.x - b.x, a.z - b.z) > 1) anda++;
  }
  ok(
    "relevo dado: ninguém entra na água nem nas casas vedadas, e andam",
    fora === 0 && anda > 3,
    `${fora} fora, ${anda} andaram`,
  );
  falha(
    "alturas com o tamanho errado",
    () => vida.habitat({ geologia: { casas: 8, alturas: [1, 2] } }),
    "casas × casas",
  );
  falha(
    "água sem alturas",
    () => vida.habitat({ geologia: { casas: 8, agua: Array(64).fill(0) } }),
    "só servem com",
  );
}

// ---- habitat em tempo real ----
{
  const h = vida.habitat({
    semente: "h",
    clima: "savana",
    especies: [
      { id: "gazela", quantos: 20 },
      { id: "zebra", quantos: 8 },
      { id: "leao", quantos: 4 },
    ],
  });
  const vm = new Map();
  let fora = 0;
  let t0 = performance.now();
  let passos = 30 * 60 * 12;
  let acoes = new Set();
  let dentroAgua = 0;
  let muda = 0;
  const agua = h.camada("agua").valores;
  let ant = new Map();
  for (let i = 0; i < passos; i++) {
    h.passo(1 / 30);
    const v = h.vista();
    for (let k = 0; k < v.length; k += h.largura) {
      const e = v[k + 1];
      const x = v[k + 2];
      const z = v[k + 4];
      vm.set(e, Math.max(vm.get(e) ?? 0, v[k + 6]));
      acoes.add(h.acoes[v[k + 7]]);
      if (!(x >= 0 && z >= 0 && x <= h.tamanho && z <= h.tamanho)) fora++;
      else if (agua[Math.floor(z / h.celula) * h.casas + Math.floor(x / h.celula)] > 0)
        dentroAgua++;
      const a = ant.get(v[k]);
      if (a && Math.hypot(x - a[0], z - a[1]) > 40 / 30 + 0.1) muda++;
      ant.set(v[k], [x, z]);
    }
  }
  const ms = (performance.now() - t0) / passos;
  ok(
    "ninguém sai do mapa, entra na água ou salta de sítio",
    fora + dentroAgua + muda === 0,
    `${fora} ${dentroAgua} ${muda}`,
  );
  ok(
    "ninguém corre muito mais do que a espécie consegue",
    [...vm].every(([e, v]) => v * 3.6 < vida.especie(h.especies[e].id).vmax * 1.35),
    [...vm].map(([e, v]) => `${h.especies[e].id} ${(v * 3.6).toFixed(0)} km/h`).join(", "),
  );
  ok(
    "os animais fazem vida normal",
    ["pastar", "dormir", "beber", "vaguear"].every((a) => acoes.has(a)),
    [...acoes].join(" "),
  );
  ok("rápido que chegue para um jogo a 60 fps", ms < 4, ms.toFixed(3) + " ms por fotograma");
  ok(
    "em janeiro há noite todo o dia na tundra, e em junho não",
    vida.habitat({ clima: "tundra", hora: 9, dia: 5 }).ambiente().luz < 0.1 &&
      vida.habitat({ clima: "tundra", hora: 23, dia: 172 }).ambiente().luz > 0.3,
  );
  const id = h.vista()[0];
  const a = h.agente(id);
  ok(
    "um animal explica porque faz o que faz",
    a.porque.length > 0 && a.porque[0].vontade >= a.porque.at(-1).vontade,
    a.especie +
      ": " +
      a.porque
        .slice(0, 2)
        .map((p) => `${p.acao} ${p.vontade.toFixed(2)}`)
        .join(", "),
  );
  // susto: o jogador aparece ao lado
  const x = h.vista()[2];
  const z = h.vista()[4];
  h.ameacas([{ x: x + 6, z, v: 5, raio: 40 }]);
  let fugiu = false;
  for (let i = 0; i < 90; i++) {
    h.passo(1 / 30);
    const v = h.vista();
    for (let k = 0; k < v.length; k += h.largura)
      if (v[k] === id && h.acoes[v[k + 7]] === "fugir") fugiu = true;
  }
  ok("um animal foge do jogador", fugiu);
  // uma pessoa ao pé de cada espécie: quem foge, quem avisa e quem ataca
  const encontro = (especie, dist, { v = 0, massa = 70, seg = 6 } = {}) => {
    const q = vida.habitat({
      semente: "e",
      clima: "savana",
      especies: [{ id: especie, quantos: 1 }],
    });
    const a = q.vista();
    const px = a[2] + dist;
    const pz = a[4];
    const viu = new Set();
    q.ameacas([{ x: px, z: pz, v, raio: 22, massa }]);
    for (let i = 0; i < 30 * seg; i++) {
      q.passo(1 / 30);
      viu.add(q.acoes[q.vista()[7]]);
    }
    return { viu, ev: q.eventos().map((e) => e.tipo) };
  };
  const longe = encontro("leao", 24);
  const perto5 = encontro("leao", 5, { seg: 15 });
  const gaz = encontro("gazela", 12);
  const ele = encontro("elefante", 25);
  const carro = encontro("leao", 12, { massa: 1e5 });
  ok(
    "um leão não foge de uma pessoa",
    !longe.viu.has("fugir") && !perto5.viu.has("fugir"),
    [...longe.viu].join(" "),
  );
  ok(
    "um leão encostado ataca",
    perto5.viu.has("atacar") && perto5.ev.includes("ataque"),
    [...perto5.viu, "|", ...perto5.ev].join(" "),
  );
  ok(
    "a gazela foge e o elefante avisa",
    gaz.viu.has("fugir") && ele.viu.has("ameacar") && !ele.viu.has("fugir"),
    [...ele.viu].join(" "),
  );
  ok("um tiro assusta até o leão", carro.viu.has("fugir"));
  ok("matar e deixar de existir", h.matar(id) && (h.passo(0.05), h.agente(id) === null));
  const f = vida.habitat({
    semente: "f",
    clima: "temperadoOceanico",
    escalaVida: 60,
    especies: [{ id: "slime", quantos: 6 }, "dragao", "unicornio"],
  });
  for (let i = 0; i < 30 * 200; i++) f.passo(1 / 30);
  ok(
    "os slimes dividem-se sozinhos",
    f.eventos().some((e) => e.tipo === "nascimento" && e.especie === "slime"),
  );
  ok(
    "quem pede criaturas de mana recebe um mundo com mana",
    Math.max(...f.camada("mana").valores) > 1,
  );
}
// ---- passada e árvores ----
{
  const p = vida.passada({ especie: "cavaloPrzewalski", velocidade: 1.3 });
  const g = vida.passada({ especie: "cavaloPrzewalski", velocidade: 12 });
  ok(
    "um cavalo anda a passo a 1,3 m/s e galopa a 12",
    p.andamento === "passo" && g.andamento === "galope",
    `${p.comprimento.toFixed(2)} m e ${g.comprimento.toFixed(2)} m por passada`,
  );
  const e = vida.esqueleto("carvalho", { diametro: 60 });
  const tronco = e.ramos.find((r) => r.nivel === 0);
  const filhos = e.ramos.filter(
    (r) => r.nivel === 1 && Math.hypot(...r.de.map((v, i) => v - tronco.ate[i])) < 1e-6,
  );
  perto(
    "regra de Da Vinci: a secção dos ramos é a do tronco",
    filhos.reduce((s, r) => s + r.raioDe ** 2, 0) / tronco.raioAte ** 2,
    1,
    0.02,
  );
  perto("carvalho de 60 cm: altura plausível", e.altura, 28, 7);
}
console.log(maus ? `\n${maus} de ${total} FALHARAM` : `\n${total} testes, todos passaram`);
process.exit(maus ? 1 : 0);
