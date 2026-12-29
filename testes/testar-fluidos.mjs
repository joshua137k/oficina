// Névoa, fumo, fogo, ondas e pegadas: a conta na placa, o que reage, e o que sobra ao sair.   node testes/testar-fluidos.mjs [pasta para as imagens]
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const obra = mkdtempSync(join(tmpdir(), "oficina-fluidos-"));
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
    body: JSON.stringify({ tipo: "jogo", nome: "Fluidos", pasta }),
  })
).json();
const proj = P.achar(pasta);
const N = (tipo, nome, props = {}, mais = {}) => ({ tipo, nome, props, ...mais });
const base = (mais = {}) => [
  N("Ambiente", "Ar", mais),
  N("Sol", "Sol", { rot: [-40, 35, 0], sombra: true }),
  N("Camara", "Camara", { pos: [0, 4, 9], rot: [-22, 0, 0] }),
];
const chao = (props = {}) =>
  N("Malha", "Chao", {
    forma: "plano",
    tamanho: [200, 1, 200],
    cor: "#606860",
    colisao: "fixa",
    ...props,
  });
const boneco = (pos = [0, 0, 0]) =>
  N(
    "Personagem",
    "Boneco",
    { pos, controlado: false, velocidade: 3 },
    {
      filhos: [
        N("Malha", "Corpo", {
          forma: "capsula",
          tamanho: [0.6, 1.8, 0.6],
          pos: [0, 0.9, 0],
          cor: "#d2553a",
        }),
      ],
    },
  );
const cena = (nome, filhos) =>
  writeFileSync(
    join(pasta, `cenas/${nome}.cena.json`),
    JSON.stringify({ formato: 1, raiz: { tipo: "No3D", nome: "Raiz", filhos } }),
  );
cena("nada", [...base(), chao(), boneco()]);
cena("nevoa", [
  ...base(),
  chao(),
  boneco(),
  N("NevoaRasteira", "Nevoa", { area: [20, 20], vento: [0, 0], cor: "#ffffff" }),
]);
cena("agua", [
  ...base(),
  N("Malha", "Fundo", { forma: "caixa", tamanho: [100, 1, 100], pos: [0, -2, 0], colisao: "fixa" }),
  N("Malha", "Rocha", {
    forma: "cilindro",
    tamanho: [3, 3, 3],
    pos: [4, -0.5, 0],
    colisao: "fixa",
  }),
  N("Agua", "Mar", { tamanho: [90, 90], ondas: 0, reage: true, boiar: 2 }),
  boneco([0, -1.4, 0]),
  N("CorpoDinamico", "Caixote", { pos: [-5, 1.5, -3], tamanho: [1, 1, 1] }),
  N("CorpoDinamico", "Fora", { pos: [-60, 1.5, 0], tamanho: [1, 1, 1] }),
]);
cena("chao", [
  ...base({ marcasDuram: 0 }),
  chao({ marcas: "neve" }),
  boneco(),
  N("CorpoDinamico", "Bola", { forma: "bola", tamanho: [0.8, 0.8, 0.8], pos: [-3, 0.4, 3] }),
]);
cena("desbota", [...base({ marcasDuram: 2 }), chao({ marcas: "areia" }), boneco()]);
cena("fogo", [
  ...base(),
  chao(),
  N("Fogo", "Fogueira", { pos: [0, 0, 0] }),
  N("Fumo", "Chamine", { pos: [3, 0, 0] }),
  N("Malha", "Tapa", { pos: [0, 1, 3], tamanho: [2, 2, 0.2], cor: "#2040ff", visivel: false }),
]);
cena("tudo", [
  ...base({ qualidade: "alta" }),
  N("Terreno", "Terra", { tamanho: 60, divisoes: 40, marcas: "areia" }),
  N("Agua", "Mar", { tamanho: [90, 90], reage: true, espelho: true, causticas: 0.6 }),
  N("NevoaRasteira", "Nevoa", { pos: [0, 0.5, 0] }),
  N("Fogo", "Fogueira", { pos: [2, 3, 0] }),
  N("Fumo", "Chamine", { pos: [-3, 3, 0] }),
  N("No3D", "Roda", {}, { filhos: [N("Agitador", "Ag", { pegadas: "rasto" })] }),
  boneco([0, 6, 0]),
]);
// lê o campo num ponto do mundo
const LER = `globalThis.campoEm = (qual, x, z) => { const r = __motor.render, gl = r.gl, c = r.campo, t = c[qual].t; if (!t) return null; const f = gl.createFramebuffer(), n = Math.round((qual === "marcas" ? c._partes.marcas.chao.n : qual === "onda" ? c._partes.agua.onda.n : c._partes.fumo[qual].n)); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); const i = (v) => ((Math.floor(v / c.tamanho * n) % n) + n) % n, b = qual === "marcas" ? new Uint8Array(4) : new Float32Array(4); gl.readPixels(i(x), i(z), 1, 1, gl.RGBA, qual === "marcas" ? gl.UNSIGNED_BYTE : gl.FLOAT, b); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f); return [...b]; };
globalThis.maior = (qual, canal, x, z, r, passo = 0.1) => { let m = 0; for (let a = -r; a <= r; a += passo) for (let b = -r; b <= r; b += passo) m = Math.max(m, Math.abs(campoEm(qual, x + a, z + b)[canal])); return m; }; globalThis.B = __arvore.cena.obter("Boneco"); 0`;
const abre = async (nome, q = "") => {
  const g = await abrir(`${s.enderecoDoJogo(p)}index.html?cena=cenas/${nome}.cena.json`, {
    largura: 640,
    altura: 400,
  });
  await g.ate("window.__motor?.tempo > 0.5", 30000);
  await g.avaliar(LER);
  if (q) await g.avaliar(`void (__motor.render.qualidade = "${q}")`);
  return g;
};
const limpo = (g, nome) => {
  const e = g.consola.filter(
    (x) => x.tipo !== "info" && !/favicon/.test(x.texto) && x.tipo !== "log",
  );
  ve(`sem erros nem avisos na consola (${nome})`, !e.length, e.slice(0, 3));
  return g
    .avaliar("__motor.render.gl.getError()")
    .then((c) => ve(`sem erros da placa gráfica (${nome})`, c === 0, c));
};
const cor = async (g, x, y, l = 6) =>
  g.avaliar(
    `(async () => { const m = await createImageBitmap(await (await fetch("data:image/png;base64,${(await g.imagem()).toString("base64")}")).blob()), c = new OffscreenCanvas(m.width, m.height).getContext("2d"); c.drawImage(m, 0, 0); const d = c.getImageData(${x - l}, ${y - l}, ${l * 2}, ${l * 2}).data, s = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) s[k] += d[i + k]; return s.map((v) => Math.round(v / (d.length / 4))); })()`,
  );

try {
  console.log("\nQuem não usa não paga");
  let g = await abre("nada");
  ve(
    "sem fluidos não há campo nem volumes",
    await g.avaliar(
      "__motor.render._campo === null && __motor.render._volumes === null && !__arvore._reacao",
    ),
  );
  await g.fechar();

  console.log("\nNévoa");
  g = await abre("nevoa");
  await pausa(600);
  ve(
    "parada, está inteira",
    (await g.avaliar("campoEm('arrasto', 5, 5)[0]")) > 0.98,
    await g.avaliar("campoEm('arrasto', 5, 5)"),
  );
  await g.avaliar("void (B.querer = [1, 0])");
  await pausa(1500);
  const n = await g.avaliar(
    "(() => { const [x, , z] = B.mundo; return { x, atras: campoEm('arrasto', x - 0.4, z), ar: campoEm('ar', x, z), longe: campoEm('arrasto', x, z + 9) }; })()",
  );
  ve("o boneco abre caminho", n.atras[0] < 0.6, n);
  ve("empurra o ar para onde vai", n.ar[0] > 0.3 && Math.abs(n.ar[1]) < n.ar[0], n.ar);
  ve("e longe dele nada muda", n.longe[0] > 0.97, n.longe);
  if (fotos) writeFileSync(join(fotos, "fluidos-nevoa.png"), await g.imagem());
  await g.avaliar("void (B.querer = [0, 0])");
  const t0 = Date.now();
  const curva = [];
  for (let i = 0; i < 12; i++) {
    await pausa(3000);
    curva.push(Math.round((await g.avaliar(`campoEm("arrasto", ${n.x - 3}, 0)[0]`)) * 100) / 100);
    if (curva.at(-1) > 0.9) break;
  }
  console.log(`  a névoa fecha-se: ${curva.join(", ")} (de 3 em 3 s)`);
  ve("depois fecha-se outra vez, em menos de 36 s", curva.at(-1) > 0.9, curva);
  for (const q of ["baixa", "normal", "alta", "ultra"]) {
    await g.avaliar(`void (__motor.render.qualidade = "${q}")`);
    await pausa(500);
    const [a, b] = [
      await cor(g, 320, 330),
      await g
        .avaliar("void (__arvore.cena.obter('Nevoa').visivel = false)")
        .then(() => pausa(200))
        .then(() => cor(g, 320, 330)),
    ];
    await g.avaliar("void (__arvore.cena.obter('Nevoa').visivel = true)");
    ve(`vê-se com a qualidade ${q}`, a[0] > b[0] + 25, [a, b]);
  }
  await limpo(g, "névoa");
  await g.fechar();

  console.log("\nÁgua");
  g = await abre("agua");
  await pausa(2500);
  const y = await g.avaliar("['Caixote', 'Fora'].map((n) => __arvore.cena.obter(n).mundo[1])");
  ve("o caixote boia", y[0] > -0.35 && y[0] < 0.45, y);
  ve("o que está fora da água não", y[1] < -5, y);
  await g.avaliar("void (B.querer = [0, 1])");
  await pausa(1200);
  const a1 = await g.avaliar(
    "(() => { const [x, , z] = B.mundo; return { onda: maior('onda', 0, x, z, 2, 0.2), espuma: maior('onda', 2, x, z, 1, 0.1), rocha: campoEm('onda', 4, 0), v: B.mundo }; })()",
  );
  ve("quem anda faz ondas", a1.onda > 0.01 && a1.onda < 0.6, a1);
  ve("e espuma", a1.espuma > 0.15, a1);
  ve(
    "dentro de uma rocha não há onda",
    a1.rocha.slice(0, 3).every((v) => v === 0),
    a1.rocha,
  );
  if (fotos) writeFileSync(join(fotos, "fluidos-agua.png"), await g.imagem());
  await g.avaliar("void (B.querer = [0, 0], __arvore.cena.obter('Caixote').libertar())");
  await pausa(12000);
  const a2 = await g.avaliar("maior('onda', 0, 0, 0, 10, 0.5)");
  ve("parada, a água acalma (a conta é estável)", a2 < a1.onda * 0.15 && Number.isFinite(a2), [
    a1.onda,
    a2,
  ]);
  await limpo(g, "água");
  await g.fechar();

  console.log("\nPegadas");
  g = await abre("chao");
  await g.avaliar("void (B.querer = [1, 0])");
  await pausa(1500);
  const pe = await g.avaliar(
    "(() => { const r = []; for (let x = 0.3; x < B.mundo[0]; x += 0.03) { let m = 0; for (let z = -0.25; z < 0.25; z += 0.03) m = Math.max(m, campoEm('marcas', x, z)[0]); r.push(m > 90 ? 1 : 0); } let n = 0; for (let i = 1; i < r.length; i++) if (r[i] && !r[i - 1]) n++; return { n, x: B.mundo[0] }; })()",
  );
  ve(
    "um pé de cada vez, com a passada do boneco",
    pe.n >= pe.x / 0.72 - 2 && pe.n <= pe.x / 0.72 + 1,
    pe,
  );
  await g.avaliar(
    "void (__arvore.cena.obter('Bola').empurrar(__arvore.cena.obter('Bola').corpo.massa * 3, 0, 0))",
  );
  await pausa(1000);
  const bola = await g.avaliar(
    "(() => { const b = __arvore.cena.obter('Bola').mundo; let cheio = 0, n = 0; for (let x = -2.8; x < b[0] - 0.2; x += 0.05) { n++; if (campoEm('marcas', x, 3)[0] > 90) cheio++; } return [cheio / n, b[0]]; })()",
  );
  ve("o que rola deixa um rasto sem falhas", bola[0] > 0.95, bola);
  if (fotos) writeFileSync(join(fotos, "fluidos-chao.png"), await g.imagem());
  // o quadrado anda: o que já lá estava fica igual, e o que entra vem limpo
  const antes = await g.avaliar(
    "(() => { let m = 0; for (let x = 0.3; x < 1.5; x += 0.02) for (let z = -0.25; z < 0.25; z += 0.02) m += campoEm('marcas', x, z)[0]; return m; })()",
  );
  await g.avaliar(
    "void (B.teleportar(9, 0.1, 5), __motor.render.camara, __arvore.cena.obter('Camara').pos[0] = 9)",
  );
  await pausa(700);
  const depois = await g.avaliar(
    "(() => { let m = 0, novo = 0; for (let x = 0.3; x < 1.5; x += 0.02) for (let z = -0.25; z < 0.25; z += 0.02) m += campoEm('marcas', x, z)[0]; const c = __motor.render.campo; for (let x = c.lugar[0] + 17; x < c.lugar[0] + 23; x += 0.4) for (let z = -20; z < 20; z += 0.4) novo += campoEm('marcas', x, z)[0]; return [m, novo, c.lugar[0]]; })()",
  );
  ve(
    "o campo segue a câmara e as pegadas ficam no sítio",
    depois[0] === antes && depois[2] > 5 && antes > 1000,
    [antes, depois],
  );
  ve("a parte nova do chão vem limpa", depois[1] === 0, depois);
  await g.avaliar("void (__arvore.cena.obter('Camara').pos[0] = 200)");
  await pausa(500);
  await g.avaliar("void (__arvore.cena.obter('Camara').pos[0] = 0)");
  await pausa(500);
  ve(
    "quem vai muito longe e volta encontra o chão limpo",
    (await g.avaliar("maior('marcas', 0, 1, 0, 0.5, 0.03)")) === 0,
  );
  await limpo(g, "pegadas");
  await g.fechar();
  g = await abre("desbota");
  await g.avaliar("void (B.querer = [1, 0])");
  await pausa(900);
  const d1 = await g.avaliar("maior('marcas', 0, 1, 0, 0.6, 0.03)");
  await g.avaliar("void (B.querer = [0, 0])");
  await pausa(2800);
  ve(
    "com duração, desaparecem a tempo",
    d1 > 60 && (await g.avaliar("maior('marcas', 0, 1, 0, 0.6, 0.03)")) === 0,
    d1,
  );
  await g.fechar();

  console.log("\nFogo e fumo");
  g = await abre("fogo");
  await pausa(900);
  const q1 = await cor(g, 320, 190, 14);
  ve("a chama vê-se, quente", q1[0] > 120 && q1[0] > q1[2] * 1.4, q1);
  ve("e faz luz", await g.avaliar("[...__motor.render.luzes].some((l) => l.intensidade > 1)"));
  if (fotos) writeFileSync(join(fotos, "fluidos-fogo.png"), await g.imagem());
  await g.avaliar("void (__arvore.cena.obter('Tapa').visivel = true)");
  await pausa(300);
  const q2 = await cor(g, 320, 200, 5);
  ve("uma parede à frente tapa-a", q2[2] > q2[0] * 1.5, q2);
  await g.avaliar("void (__arvore.cena.obter('Tapa').visivel = false)");
  await g.avaliar(
    "void (globalThis.apagou = 0, __arvore.cena.obter('Fogueira').sinal('apagou').ligar(() => apagou++), __arvore.cena.obter('Fogueira').apagar())",
  );
  await pausa(1800);
  const q3 = await cor(g, 320, 190, 14);
  ve(
    "apagar() apaga a chama e a luz, e avisa",
    q3[0] < q1[0] * 0.7 &&
      (await g.avaliar(
        "apagou === 1 && [...__motor.render.luzes].every((l) => l.intensidade === 0)",
      )),
    [q1, q3],
  );
  await g.avaliar(
    "void (__arvore.cena.obter('Fogueira').acender(), __motor.render.camara.ortografica = 8)",
  );
  await pausa(1200);
  await g.avaliar(
    "void (__motor.render.efeito = 'vec4 efeito(vec2 uv){ return texture(uCena, uv).bgra; }')",
  );
  await pausa(400);
  const q4 = await cor(g, 320, 190, 30);
  await limpo(g, "fogo, câmara ortográfica e efeito de ecrã");
  ve("com um efeito de ecrã, o fogo passa por ele", q4[2] > q4[0], q4);
  await g.fechar();

  console.log("\nTudo junto");
  g = await abre("tudo");
  await g.avaliar("void (__arvore.cena.obter('Roda').pos[1] = 0.4)");
  await pausa(1500);
  for (const q of ["ultra", "baixa", "alta"]) {
    await g.avaliar(`void (__motor.render.qualidade = "${q}")`);
    await pausa(500);
  }
  await g.avaliar("void __arvore.diagnostico()");
  await pausa(1500);
  const d = await g.avaliar(
    "(() => { const d = __arvore.diagnostico(); return [d.fps, d.msCpu, d.msGpu, d.chamadas]; })()",
  );
  console.log(
    "  medido (640 × 400, qualidade alta): fps, ms CPU, ms GPU, chamadas =",
    d.map((v) => v && Math.round(v * 100) / 100).join(", "),
  );
  if (fotos) writeFileSync(join(fotos, "fluidos-tudo.png"), await g.imagem());
  await limpo(g, "tudo");
  await g.fechar();
  // nesta cena a memória do JavaScript sobe e desce 0,8 MB de 3 em 3 voltas: em 5 ou 6 voltas, uma janela em cada
  // cinco parece uma fuga. Com 15 o sobe e desce já não passa por uma
  const f = await fugasDoJogo(s, proj, { cena: "cenas/tudo.cena.json", vezes: 15 });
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
  await e.avaliar("void __oficina.acoes.abrir('cenas/tudo.cena.json')");
  await pausa(2500);
  if (fotos) writeFileSync(join(fotos, "fluidos-editor.png"), await e.imagem());
  await e.avaliar(
    "(() => { const E = __oficina.E, n = E.aba.doc.raiz.filhos.find((x) => x.nome === 'Nevoa'); E.aba.doc.definir([n._id], 'densidade', 2, '', false); return 0; })()",
  );
  await pausa(600);
  const mal = e.consola.filter((x) => x.tipo === "erro" && !/favicon/.test(x.texto));
  ve("a cena abre e muda-se no editor sem erros", !mal.length, mal.slice(0, 3));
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
