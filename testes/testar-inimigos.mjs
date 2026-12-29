// Inimigos: navegação, sentidos, ataque, vez, fuga, projéteis e camadas.   node testes/testar-inimigos.mjs [pasta para as imagens]
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const obra = mkdtempSync(join(tmpdir(), "oficina-inimigos-"));
const fotos = process.argv[2];
process.env.OFICINA_CASA = join(obra, "casa");
process.env.OFICINA_SEM_BROWSER = "1";
mkdirSync(process.env.OFICINA_CASA);
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const { fugasDoJogo } = await import("../programa/nucleo/medidas.mjs");
const { verificarProjeto } = await import("../programa/nucleo/verificar.mjs");
const P = await import("../programa/nucleo/projetos.mjs");
const s = await criarServidor({});
const pasta = join(obra, "jogo");
let passou = 0;
let falhou = 0;
const ve = (nome, ok, extra = "") => {
  ok ? passou++ : falhou++;
  console.log(`${ok ? "  certo" : "FALHOU "}  ${nome}${ok ? "" : "  " + JSON.stringify(extra)}`);
};
const p = await (
  await fetch(s.url + "api/criar", {
    method: "POST",
    body: JSON.stringify({ tipo: "jogo", nome: "Inimigos", pasta }),
  })
).json();
const proj = P.achar(pasta);
const N = (tipo, nome, props = {}, mais = {}) => ({ tipo, nome, props, ...mais });
const corpo = (cor) => [
  N("Malha", "Corpo", { forma: "capsula", tamanho: [0.6, 1.8, 0.6], pos: [0, 0.9, 0], cor }),
  N("Malha", "Nariz", { tamanho: [0.15, 0.15, 0.3], pos: [0, 1.5, 0.35], cor: "#ffffff" }),
];
const caixa = (nome, pos, tamanho, mais = {}) =>
  N("Malha", nome, { forma: "caixa", pos, tamanho, cor: "#7b8088", colisao: "fixa", ...mais });
const base = (...f) => [
  N("Ambiente", "Ar"),
  N("Sol", "Sol", { rot: [-50, 35, 0], sombra: true }),
  N("Camara", "Camara", { pos: [0, 22, 16], rot: [-55, 0, 0] }),
  caixa("Chao", [0, -0.5, 0], [40, 1, 40], { cor: "#59634f" }),
  ...f,
];
const jogador = (pos, props = {}) =>
  N(
    "Personagem",
    "Jogador",
    { pos, controlado: false, velocidade: 4, ...props },
    { grupos: ["jogador"], filhos: corpo("#3f7fd0") },
  );
const mau = (nome, pos, props = {}) =>
  N("Inimigo", nome, { pos, ronda: "parado", ...props }, { filhos: corpo("#d2553a") });
const nav = N("Navegacao", "Nav", { tamanho: [40, 8, 40], pos: [0, 2, 0] });
const cena = (nome, filhos) =>
  writeFileSync(
    join(pasta, `cenas/${nome}.cena.json`),
    JSON.stringify({ formato: 1, raiz: { tipo: "No3D", nome: "Raiz", filhos } }),
  );
const muro = [caixa("Muro", [0, 1.5, -4], [0.3, 3, 24])]; // vai de z = -16 a 8
cena("caminho", base(...muro, nav, jogador([8, 0, 0]), mau("Mau", [-8, 0, 0], { ve: 0, ouve: 0 })));
cena(
  "porta",
  base(
    caixa("A", [0, 1.5, -11], [0.3, 3, 18]),
    caixa("B", [0, 1.5, 11], [0.3, 3, 18]),
    nav,
    N(
      "CorpoAnimado",
      "Porta",
      { pos: [0, 1.25, 0], tamanho: [0.3, 2.5, 4] },
      { filhos: [N("Malha", "Tabua", { tamanho: [0.3, 2.5, 4], cor: "#a06a35" })] },
    ),
    jogador([8, 0, 0]),
    mau("Mau", [-8, 0, 0], { ve: 0, ouve: 0 }),
  ),
);
cena(
  "sentidos",
  base(
    ...muro,
    nav,
    jogador([8, 0, 0]),
    mau("Mau", [-6, 0, 0], { rot: [0, 180, 0], ouve: 0, avisa: 6, dano: 0 }),
    mau("Amigo", [-9, 0, 2], { rot: [0, 180, 0], ouve: 0, ve: 0 }),
    mau("Longe", [-6, 0, -14], { rot: [0, 180, 0], ouve: 0, ve: 0 }),
  ),
);
cena(
  "luta",
  base(
    nav,
    jogador([0, 0, 0]),
    ...[0, 1, 2, 3, 4].map((i) =>
      mau("M" + i, [Math.cos(i * 1.256) * 7, 0, Math.sin(i * 1.256) * 7], {
        ouve: 30,
        angulo: 360,
      }),
    ),
  ),
);
cena(
  "longe",
  base(
    nav,
    jogador([6, 0, 0]),
    mau("Arqueiro", [-6, 0, 0], {
      ataque: "longe",
      alcance: 14,
      ve: 20,
      angulo: 360,
      dano: 7,
      projetil: "cenas/seta.cena.json",
    }),
    mau("Mago", [-6, 0, 5], { ataque: "longe", alcance: 14, ve: 20, angulo: 360, dano: 3 }),
  ),
);
writeFileSync(
  join(pasta, "cenas/seta.cena.json"),
  JSON.stringify({
    formato: 1,
    raiz: {
      tipo: "Projetil",
      nome: "Seta",
      props: { velocidade: 16, gravidade: 9.8 },
      filhos: [N("Malha", "Haste", { tamanho: [0.05, 0.05, 0.7], cor: "#e8d8b0" })],
    },
  }),
);
cena(
  "semMapa",
  base(
    caixa("Pilar", [0, 0.5, 0], [2, 1, 2]),
    jogador([8, 0, 0.3]),
    mau("Mau", [-8, 0, 0], { ve: 30, angulo: 360, ataque: "nenhum" }),
  ),
);
cena(
  "cruzar",
  base(
    nav,
    ...[...Array(8)].map((_, i) =>
      N(
        "Personagem",
        "P" + i,
        {
          pos: [Math.cos(i * 0.785) * 6, 0, Math.sin(i * 0.785) * 6],
          controlado: false,
          velocidade: 2.5,
        },
        { filhos: corpo("#8a5fd0") },
      ),
    ),
  ),
);
cena(
  "camadas",
  base(
    N(
      "Personagem",
      "Fantasma",
      { pos: [-3, 0, 0], controlado: false, camada: "fantasmas" },
      { filhos: corpo("#cccccc") },
    ),
    N("Personagem", "Gente", { pos: [-3, 0, 4], controlado: false }, { filhos: corpo("#cccccc") }),
    N("CorpoFixo", "Grade", {
      pos: [0, 1, 2],
      tamanho: [0.4, 2, 10],
      atravessa: "fantasmas, balas",
    }),
    N("CorpoDinamico", "Bala", { pos: [0, 5, -1], camada: "balas", tamanho: [0.3, 0.3, 0.3] }),
    N("CorpoDinamico", "Pedra", { pos: [0, 5, 1], tamanho: [0.3, 0.3, 0.3], atravessa: "nada" }),
  ),
);
cena(
  "muitos",
  base(
    caixa("Ca", [-5, 1, -5], [3, 2, 6]),
    caixa("Cb", [6, 1, 3], [6, 2, 3]),
    caixa("Cc", [0, 1, 9], [8, 2, 1]),
    nav,
    jogador([0, 0, 0], { vida: 100000 }),
    ...[...Array(40)].map((_, i) =>
      mau(
        "M" + i,
        [-17 + (i % 10) * 3.7, 0, i < 20 ? -17 + ((i / 10) | 0) * 2 : 14 + ((i / 10) | 0)],
        { ronda: "vagueia", ve: 40, angulo: 360 },
      ),
    ),
  ),
);
const abre = async (nome, espera = "true") => {
  const g = await abrir(`${s.enderecoDoJogo(p)}index.html?cena=cenas/${nome}.cena.json`, {
    largura: 960,
    altura: 600,
  });
  await g.ate("window.__motor?.tempo > 0.3", 40000);
  await g.avaliar(
    `globalThis.O = (n) => __arvore.cena.obter(n); globalThis.J = O("Jogador"); globalThis.M = O("Mau"); globalThis.reg = []; for (const n of __arvore._grupos.get("_mexe")) for (const k of ["mudou","viu","perdeu","desconfiou","preparou","atacou","levou","morreu","fugiu","chegou","semCaminho","preso"]) n.sinal(k).ligar((...a) => reg.push([n.nome, k, ...a.map((x) => x?.nome ?? x)])); 0`,
  );
  await g.ate(espera, 10000);
  return g;
};
const limpo = (g, nome) => {
  const e = g.consola.filter(
    (x) => x.tipo !== "info" && !/favicon/.test(x.texto) && x.tipo !== "log",
  );
  ve(`sem erros nem avisos na consola (${nome})`, !e.length, e.slice(0, 3));
};
const foto = async (g, n) => {
  if (fotos) writeFileSync(join(fotos, `inimigos-${n}.png`), await g.imagem());
};
const PRONTA = "O('Nav').pronta";

try {
  console.log("\nCaminho");
  let g = await abre("caminho", PRONTA);
  await g.avaliar(
    "void (O('Nav').pintar = true, M.mudar = function () { return this; }, M.estado = 'nada', globalThis.rasto = [], M.irAte([8, 0, 2], { correr: true }), setInterval(() => rasto.push(M.mundo), 50))",
  );
  await pausa(1500);
  await foto(g, "caminho");
  const ch = await g.ate("reg.some((r) => r[0] === 'Mau' && r[1] === 'chegou')", 15000);
  const r1 = await g.avaliar(
    "({ fim: M.mundo, z: Math.max(...rasto.map((p) => p[2])), parede: rasto.some((p) => Math.abs(p[0]) < 0.4 && p[2] < 8) })",
  );
  ve("dá a volta ao muro e chega", ch && Math.hypot(r1.fim[0] - 8, r1.fim[2] - 2) < 0.6, r1);
  ve("sem o atravessar", !r1.parede && r1.z > 8, r1);
  await g.avaliar("void M.irAte([60, 0, 0])");
  await pausa(300);
  ve("um sítio fora do mapa não o faz perder-se", await g.avaliar("Math.abs(M.mundo[0]) < 20"));
  await limpo(g, "caminho");
  await g.fechar();
  g = await abre("porta", PRONTA);
  await g.avaliar("void (M.estado = 'nada', M.irAte([6, 0, 0]))");
  const semC = await g.ate("reg.some((r) => r[1] === 'semCaminho')", 12000);
  ve(
    "com a porta fechada, pára perto dela e avisa",
    semC && (await g.avaliar("M.mundo[0]")) < -0.3,
    await g.avaliar("[M.mundo, reg]"),
  );
  await g.avaliar("void (O('Porta').pos[1] = 6)");
  await pausa(1500);
  await g.avaliar("void M.irAte([6, 0, 0])");
  ve("aberta, passa", await g.ate("M.mundo[0] > 5", 9000), await g.avaliar("M.mundo"));
  await limpo(g, "porta");
  await g.fechar();

  console.log("\nSentidos");
  g = await abre("sentidos", PRONTA);
  await pausa(1200);
  ve("através do muro não vê", (await g.avaliar("M.estado")) === "ronda", await g.avaliar("reg"));
  await g.avaliar("void J.teleportar(-6, 0, 6)");
  await pausa(1200);
  ve(
    "à frente mas de costas também não",
    await g.avaliar("M.presa === null"),
    await g.avaliar("[M.estado, M.rot]"),
  );
  await g.avaliar("void (M.ouve = 8, J.irAte([-6, 0, 9]))");
  ve(
    "de costas, ouve passos e vai ver",
    await g.ate("reg.some((r) => r[0] === 'Mau' && r[1] === 'desconfiou')", 3000),
    await g.avaliar("reg"),
  );
  ve(
    "vira-se, vê-o e persegue",
    await g.ate("M.presa === J", 8000),
    await g.avaliar("[M.estado, M.mundo, reg]"),
  );
  ve("avisa o que está perto", (await g.avaliar("O('Amigo').presa === J")) === true);
  ve("e não o que está longe", await g.avaliar("O('Longe').presa === null"));
  await g.avaliar(
    "void (M.memoria = 1.5, O('Amigo').memoria = 1.5, J.teleportar(14, 0, -14), M.ouve = 0)",
  );
  ve(
    "perde-o de vista, procura e desiste",
    await g.ate("reg.some((r) => r[0] === 'Mau' && r[1] === 'perdeu')", 20000),
    await g.avaliar("[M.estado, M.mundo, reg.slice(-6)]"),
  );
  ve(
    "procurou antes de desistir",
    await g.avaliar("reg.some((r) => r[0] === 'Mau' && r[1] === 'mudou' && r[2] === 'procura')"),
  );
  ve(
    "volta ao sítio dele",
    await g.ate("M.estado === 'ronda' && Math.hypot(M.mundo[0] + 6, M.mundo[2]) < 1.2", 20000),
    await g.avaliar("[M.estado, M.mundo]"),
  );
  await limpo(g, "sentidos");
  await g.fechar();

  console.log("\nLuta");
  g = await abre("luta", PRONTA);
  await g.avaliar(
    "void (globalThis.max = 0, globalThis.junto = 9, setInterval(() => { const l = [0,1,2,3,4].map((i) => O('M' + i)).filter((n) => n && !n.morto); max = Math.max(max, l.filter((n) => n.estado === 'prepara' || n.estado === 'recupera').length); for (const a of l) for (const b of l) if (a !== b) junto = Math.min(junto, a.distancia(b)); }, 30))",
  );
  await pausa(7000);
  await foto(g, "luta");
  const l1 = await g.avaliar(
    "({ max, junto, vida: J.vida, golpes: reg.filter((r) => r[1] === 'atacou').length, estados: [0,1,2,3,4].map((i) => O('M' + i).estado), dist: [0,1,2,3,4].map((i) => O('M' + i).distancia(J)) })",
  );
  console.log("  ", JSON.stringify(l1));
  ve("atacam e tiram vida", l1.vida < 100 && l1.golpes >= 3, l1);
  ve("nunca mais de dois ao mesmo tempo", l1.max >= 1 && l1.max <= 2, l1);
  ve(
    "os outros esperam à volta, sem se amontoarem",
    l1.dist.filter((d) => d > 2.6).length >= 2 && l1.junto > 0.68,
    l1,
  );
  await g.avaliar("void (globalThis.v0 = O('M0').vida, O('M0').levar(5, { de: J, empurrao: 6 }))");
  await pausa(60);
  ve(
    "levar tira vida, atordoa e empurra",
    await g.avaliar(
      "O('M0').vida === v0 - 5 && O('M0').estado === 'atordoado' && Math.hypot(...O('M0').aAndarA) > 2",
    ),
    await g.avaliar("[O('M0').estado, O('M0').aAndarA]"),
  );
  await g.avaliar("void (O('M1').desaparece = 0.5, O('M1').levar(999, { de: J }))");
  await pausa(300);
  ve(
    "morto: avisa e deixa de ocupar lugar",
    await g.avaliar(
      "O('M1').estado === 'morto' && O('M1').corpo === null && reg.some((r) => r[0] === 'M1' && r[1] === 'morreu')",
    ),
  );
  await pausa(700);
  ve("e desaparece", await g.avaliar("O('M1') === null"));
  await g.avaliar(
    "void (J.vida = J.vidaMax = 1000, O('M2').foge = 60, O('M2').levar(20, { de: J }))",
  );
  ve(
    "com pouca vida, foge",
    await g.ate(
      "reg.some((r) => r[0] === 'M2' && r[1] === 'fugiu') && O('M2').distancia(J) > 6",
      8000,
    ),
    await g.avaliar("[O('M2').estado, O('M2').distancia(J)]"),
  );
  await g.avaliar("void J.levar(99999)");
  await pausa(1500);
  ve(
    "com o jogador morto, param de atacar",
    await g.avaliar("['M0','M3','M4'].every((n) => !O(n).presa) && J.morto"),
    await g.avaliar("['M0','M3','M4'].map((n) => O(n).estado)"),
  );
  await limpo(g, "luta");
  await g.fechar();

  console.log("\nDe longe");
  g = await abre("longe", PRONTA);
  const at = await g.ate(
    "reg.filter((r) => r[0] === 'Arqueiro' && r[1] === 'atacou').length > 1",
    9000,
  );
  await pausa(100);
  await foto(g, "longe");
  ve(
    "dispara, e o que dispara é a cena escolhida",
    at &&
      (await g.avaliar(
        "reg.some((r) => r[0] === 'Arqueiro' && r[1] === 'atacou' && r[3] === 'Seta')",
      )),
    await g.avaliar("reg"),
  );
  await pausa(1200);
  const l2 = await g.avaliar(
    "reg.filter((r) => r[0] === 'Jogador' && r[1] === 'levou').map((r) => r[2])",
  );
  ve("as duas armas acertam, cada uma com o seu dano", l2.includes(7) && l2.includes(3), l2);
  await g.avaliar(
    "void (J.vida = 1e5, O('Arqueiro').pontaria = O('Mago').pontaria = 1, J.velocidade = 2, J.irAte([4, 0, -9]))",
  );
  await pausa(1500);
  const n0 = await g.avaliar("reg.filter((r) => r[1] === 'levou').length");
  await pausa(3500);
  ve(
    "aponta para onde o alvo vai",
    (await g.avaliar("reg.filter((r) => r[1] === 'levou').length")) > n0,
  );
  await pausa(4500);
  ve(
    "os projéteis não se acumulam",
    (await g.avaliar("__arvore.cena.filhos.filter((n) => n.lancar).length")) < 6,
  );
  await limpo(g, "de longe");
  await g.fechar();

  console.log("\nSem mapa, multidões e camadas");
  g = await abre("semMapa");
  ve(
    "sem Navegacao contorna um pilar",
    await g.ate("M.distancia(J) < 3", 14000),
    await g.avaliar("[M.mundo, M.estado, reg]"),
  );
  await limpo(g, "sem mapa");
  await g.fechar();
  g = await abre("cruzar", PRONTA);
  await g.avaliar(
    "void (globalThis.G = [...Array(8)].map((_, i) => O('P' + i)), globalThis.perto = 9, G.forEach((n, i) => n.irAte([-n.mundo[0], 0, -n.mundo[2]])), setInterval(() => { for (const a of G) for (const b of G) if (a !== b) perto = Math.min(perto, a.distancia(b)); }, 25))",
  );
  await pausa(2200);
  await foto(g, "cruzar");
  const cr = await g.ate("reg.filter((r) => r[1] === 'chegou').length === 8", 14000);
  ve("oito cruzam-se no meio e chegam todos", cr, await g.avaliar("[reg, G.map((n) => n.mundo)]"));
  ve("sem entrarem uns nos outros", (await g.avaliar("perto")) > 0.7, await g.avaliar("perto"));
  await limpo(g, "cruzar");
  await g.fechar();
  g = await abre("camadas");
  await g.avaliar("void (O('Fantasma').querer = [1, 0], O('Gente').querer = [1, 0])");
  await pausa(2200);
  const cm = await g.avaliar(
    "['Fantasma', 'Gente', 'Bala', 'Pedra'].map((n) => O(n).mundo.map((v) => +v.toFixed(2)))",
  );
  ve("a camada escolhida atravessa a grade, os outros não", cm[0][0] > 1 && cm[1][0] < 0, cm);
  ve("e vale para os corpos que caem", cm[2][1] < 0.3 && cm[3][1] > 1.9, cm);
  ve(
    "um raio pode ignorar camadas",
    await g.avaliar(
      "(() => { const f = __motor.fisica, r = (o) => f.raio([-3, 1, 5.5], [1, 0, 0], 6, null, o)?.corpo.dados?.nome ?? null; return r(null) === 'Grade' && f.raio([0, 9, -1], [0, -1, 0], 20, null, { fixos: true }).corpo.dados.nome !== 'Bala'; })()",
    ),
  );
  await limpo(g, "camadas");
  await g.fechar();
  g = await abre("muitos", PRONTA);
  await pausa(3000);
  await g.avaliar("void __arvore.diagnostico()");
  await pausa(3000);
  await foto(g, "muitos");
  const d = await g.avaliar(
    "(() => { const d = __arvore.diagnostico(); return { fps: d.fps, cpu: d.msCpu, presos: reg.filter((r) => r[1] === 'preso').length, perto: [...Array(40)].filter((_, i) => O('M' + i).distancia(J) < 9).length }; })()",
  );
  console.log("  40 inimigos a perseguir: ", JSON.stringify(d));
  ve("quarenta perseguem ao mesmo tempo, a mais de 55 fps", d.fps > 55 && d.perto > 25, d);
  await limpo(g, "muitos");
  await g.fechar();

  const f = await fugasDoJogo(s, proj, { cena: "cenas/longe.cena.json", vezes: 5 });
  ve(
    "trocar de cena não deixa nada para trás",
    f.ok && !f.erros.length,
    f.contas.filter((c) => c.fuga).concat(f.erros),
  );
  const v = await verificarProjeto(proj);
  ve("o verificador conhece os nós novos", v.ok && !v.avisos.length, [v.erros, v.avisos]);
  console.log("\nNo editor");
  const e = await abrir(s.url + "#" + p.id, { largura: 1440, altura: 900, quadros: true });
  await e.ate("!!window.__oficina?.E.vista", 35000);
  await e.avaliar("void __oficina.acoes.abrir('cenas/longe.cena.json')");
  await pausa(2500);
  await e
    .avaliar(
      "(() => { const E = __oficina.E, n = E.aba.doc.raiz.filhos.find((x) => x.nome === 'Mago'); (__oficina.acoes.escolher ?? E.escolher)?.([n._id]); return Object.keys(__oficina.acoes).join(); })()",
    )
    .then((k) => fotos && console.log("  ", k));
  await pausa(900);
  if (fotos) writeFileSync(join(fotos, "inimigos-editor.png"), await e.imagem());
  const mal = e.consola.filter((x) => x.tipo === "erro" && !/favicon/.test(x.texto));
  ve("a cena abre no editor sem erros", !mal.length, mal.slice(0, 3));
  await e.fechar();
} catch (e) {
  falhou++;
  console.error(e);
}
await fechar();
s.parar();
setTimeout(() => {
  try {
    rmSync(obra, { recursive: true, force: true });
  } catch {
    /* em uso */
  }
  console.log(`\n${passou} certos, ${falhou} falhados`);
  process.exit(falhou ? 1 : 0);
}, 500);
