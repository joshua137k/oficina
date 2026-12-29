// Som por canais, música que se funde, voz com legendas, línguas e definições guardadas.   node testes/testar-som.mjs [pasta para as imagens]
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const obra = mkdtempSync(join(tmpdir(), "oficina-som-"));
const fotos = process.argv[2];
process.env.OFICINA_CASA = join(obra, "casa");
process.env.OFICINA_SEM_BROWSER = "1";
mkdirSync(process.env.OFICINA_CASA);
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const { verificarProjeto } = await import("../programa/nucleo/verificar.mjs");
const P = await import("../programa/nucleo/projetos.mjs");
const { completarTextos } = await import("../programa/nucleo/textos.mjs");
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
    body: JSON.stringify({ tipo: "jogo", nome: "Som", pasta }),
  })
).json();
const proj = P.achar(pasta);
const N = (tipo, nome, props = {}, mais = {}) => ({ tipo, nome, props, ...mais });
// um tom puro em WAV: cada canal tem a sua frequência, e assim mede-se o que sai de cada um
const wav = (hz, seg) => {
  const t = 22050;
  const n = Math.round(t * seg);
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(t, 24);
  b.writeUInt32LE(t * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++)
    b.writeInt16LE(Math.round(Math.sin((i / t) * hz * 2 * Math.PI) * 9000), 44 + i * 2);
  return b;
};
mkdirSync(join(pasta, "recursos"), { recursive: true });
for (const [n, hz, seg] of [
  ["musica", 440, 3],
  ["musica2", 660, 3],
  ["efeito", 1500, 3],
  ["voz", 3000, 4],
])
  writeFileSync(join(pasta, `recursos/${n}.wav`), wav(hz, seg));
const cena = (nome, filhos) =>
  writeFileSync(
    join(pasta, `cenas/${nome}.cena.json`),
    JSON.stringify({ formato: 1, raiz: { tipo: "No3D", nome: "Raiz", filhos } }),
  );
const base = [
  N("Ambiente", "Ar"),
  N("Sol", "Sol", { rot: [-50, 35, 0] }),
  N("Camara", "Camara", { pos: [0, 3, 8], rot: [-15, 0, 0] }),
  N("Malha", "Chao", { forma: "caixa", tamanho: [20, 1, 20], pos: [0, -0.5, 0], cor: "#59634f" }),
];
const musica = (f, m = {}) =>
  N("Som", "Musica", { ficheiro: `recursos/${f}.wav`, canal: "musica", ciclo: true, ...m });
cena("um", [
  ...base,
  musica("musica", { continua: true, fundir: 0.6 }),
  N("Som", "Efeito", { ficheiro: "recursos/efeito.wav", ciclo: true }),
  N("Som", "Voz", {
    ficheiro: "recursos/voz.wav",
    canal: "voz",
    auto: false,
    quem: "Guarda",
    legenda: "0 Quem vem lá?\n2 Pára!",
  }),
  N("Som", "Muda", { auto: false, legenda: "Uma frase sem som nenhum." }),
]);
cena("dois", [...base, musica("musica", { continua: true, fundir: 0.6 })]);
cena("tres", [...base, musica("musica2", { continua: true, fundir: 0.6 })]);
cena("menu", [
  ...base,
  N(
    "Ecra",
    "Menu",
    {},
    {
      filhos: [
        N(
          "Coluna",
          "C",
          { canto: "centro" },
          {
            filhos: [
              N("Texto", "T", { texto: "Vidas: {}", vemDe: "vidas" }),
              N("Deslizar", "D", { rotulo: "Música", vemDe: "definicoes.musica", unidade: "%" }),
              N("Botao", "B", { aspeto: "principal", texto: "Definições", abre: "definicoes" }),
              N("Botao", "J", { aspeto: "normal", texto: "Abrir a porta" }),
            ],
          },
        ),
      ],
    },
  ),
]);
const abre = async (nome) => {
  const g = await abrir(`${s.enderecoDoJogo(p)}index.html?cena=cenas/${nome}.cena.json`, {
    largura: 1000,
    altura: 640,
  });
  await g.ate("window.__motor?.tempo > 0.2", 40000);
  await g.rato("mover", 5, 5);
  await g.rato("descer", 5, 5);
  await g.rato("subir", 5, 5);
  await g.avaliar(`globalThis.O = (n) => __arvore.cena.obter(n); globalThis.S = __motor.som; S._contexto();
  globalThis.ouvido ??= (() => { const a = S.ctx.createAnalyser(); a.fftSize = 8192; a.smoothingTimeConstant = 0; S._mestre.connect(a); const d = new Float32Array(a.frequencyBinCount); return (hz) => { a.getFloatFrequencyData(d); const k = Math.round(hz / (S.ctx.sampleRate / a.fftSize)); return Math.max(-200, Math.round(Math.max(...d.slice(k - 2, k + 3)) * 10) / 10); }; })(); globalThis.niveis = () => ({ musica: ouvido(440), musica2: ouvido(660), efeitos: ouvido(1500), voz: ouvido(3000) }); 0`);
  return g;
};
const niveis = async (g, espera = 350) => {
  await pausa(espera);
  return g.avaliar("niveis()");
};
const limpo = (g, nome) => {
  const e = g.consola.filter(
    (x) => x.tipo !== "info" && !/favicon/.test(x.texto) && x.tipo !== "log",
  );
  ve(`sem erros nem avisos na consola (${nome})`, !e.length, e.slice(0, 3));
};
const perto = (a, b, margem = 1.5) => Math.abs(a - b) < margem;
try {
  console.log("\nCanais");
  let g = await abre("um");
  ve(
    "o som toca depois de um clique",
    await g.ate("S.ctx.state === 'running' && ouvido(440) > -60", 6000),
    await g.avaliar("S.ctx.state"),
  );
  const n0 = await niveis(g, 800);
  await g.avaliar("void S.mudarVolume('musica', 0.25)");
  const n1 = await niveis(g);
  ve("baixar a música a um quarto tira-lhe 12 dB", perto(n0.musica - n1.musica, 12), [n0, n1]);
  ve("e não mexe nos efeitos", perto(n0.efeitos, n1.efeitos), [n0, n1]);
  await g.avaliar("void (S.mudarVolume('musica', 1), S.mudarVolume('efeitos', 0))");
  const n2 = await niveis(g);
  ve(
    "efeitos a zero: calados, com a música igual",
    n2.efeitos < n0.efeitos - 50 && perto(n2.musica, n0.musica),
    n2,
  );
  await g.avaliar("void (S.mudarVolume('efeitos', 1), S.volume = 0.4)");
  const n3 = await niveis(g);
  ve(
    "o volume geral baixa tudo por igual",
    perto(n0.musica - n3.musica, 6) && perto(n0.efeitos - n3.efeitos, 6),
    n3,
  );
  ve(
    "um canal que não existe diz quais há",
    /há: geral, musica/.test(
      await g.avaliar(
        "(() => { try { S.mudarVolume('x', 1); } catch (e) { return e.message; } })()",
      ),
    ),
  );
  await g.avaliar("void (S.volume = 0.8)");
  console.log("\nVoz e legendas");
  await g.avaliar("void O('Voz').tocar()");
  const n4 = await niveis(g, 1000);
  const l1 = await g.avaliar("document.querySelector('.ui-legendas')?.innerText");
  ve(
    "ouve-se a voz e a música baixa sozinha",
    n4.voz > -60 && perto(n0.musica - n4.musica, 8, 2),
    n4,
  );
  ve("a legenda aparece com quem fala", /Guarda/.test(l1) && /Quem vem lá\?/.test(l1), l1);
  if (fotos) writeFileSync(join(fotos, "som-legenda.png"), await g.imagem());
  await g.ate("/Pára!/.test(document.querySelector('.ui-legendas').innerText)", 3000);
  const l2 = await g.avaliar("document.querySelector('.ui-legendas').innerText");
  const rel = await g.avaliar(
    "(() => { const l = O('Voz')._falas; return l ? l.ctx.currentTime - l.inicio : -1; })()",
  );
  ve(
    "a segunda frase entra no segundo dela",
    /Pára!/.test(l2) && !/Quem/.test(l2) && rel >= 2 && rel < 2.4,
    [l2, rel],
  );
  await g.avaliar("void (__motor.pausado = true)");
  await pausa(2600);
  const l3 = await g.avaliar(
    "[document.querySelector('.ui-legendas').innerText, S.ctx.state, S.ctx.currentTime, O('Voz')._falas?.inicio]",
  );
  ve("em pausa a fala espera", /Pára!/.test(l3[0]), [rel, l3]);
  await g.avaliar("void (__motor.pausado = false)");
  ve(
    "no fim a legenda sai e a música volta",
    await g.ate("!document.querySelector('.ui-legendas p') && !O('Voz').aTocar", 5000),
  );
  const n5 = await niveis(g, 1800);
  ve("ao nível que tinha", perto(n5.musica, n0.musica), [n0, n5]);
  await g.avaliar("void O('Muda').tocar()");
  await pausa(300);
  ve(
    "uma legenda sem ficheiro de som também aparece",
    /sem som nenhum/.test(await g.avaliar("document.querySelector('.ui-legendas').innerText")),
  );
  ve("e sai sozinha", await g.ate("!document.querySelector('.ui-legendas p')", 6000));
  console.log("\nMúsica entre cenas");
  await g.avaliar("void (globalThis.m0 = S._musica, __arvore.irPara('cenas/dois.cena.json'))");
  await g.ate("!O('Efeito')", 5000);
  const n6 = await niveis(g, 900);
  ve(
    "a mesma música não recomeça na cena seguinte",
    (await g.avaliar("S._musica === m0")) && perto(n6.musica, n0.musica),
    n6,
  );
  await g.avaliar("void __arvore.irPara('cenas/tres.cena.json')");
  await pausa(1800);
  const n7 = await niveis(g);
  ve(
    "outra música: a antiga some e a nova entra",
    n7.musica2 > -60 && n7.musica < n7.musica2 - 30,
    n7,
  );
  await g.avaliar("void S.musica(null, { fundir: 0.2 })");
  const n8 = await niveis(g, 900);
  ve("musica(null) cala", n8.musica2 < -80, n8);
  await g
    .avaliar(
      "void (() => { const r = __motor.arvore.cenas; for (let i = 0; i < 6; i++) S.musica(r.get(i % 2 ? 'recursos/musica.wav' : 'recursos/musica2.wav'), { fundir: 0.2 }).catch(() => {}); })()",
    )
    .catch(() => {});
  const n9 = await niveis(g, 1200);
  ve(
    "pedidos seguidos: fica só a última",
    [n9.musica, n9.musica2].filter((v) => v > -70).length === 1,
    n9,
  );
  await limpo(g, "som");
  await g.fechar();
  console.log("\nLínguas e definições");
  const est = await completarTextos(proj, ["pt", "en"]);
  const ing = join(pasta, "textos/en.json");
  const j = JSON.parse(readFileSync(ing, "utf8"));
  ve(
    "junta os textos das cenas ao ficheiro de tradução",
    ["Vidas: {}", "Abrir a porta", "Guarda", "0 Quem vem lá?\n2 Pára!"].every((k) => j[k] === ""),
    Object.keys(j),
  );
  let v = await verificarProjeto(proj);
  ve(
    "o verificador diz o que falta traduzir",
    v.ok && v.avisos.some((a) => /por traduzir/.test(a.mensagem)),
    v.avisos,
  );
  Object.assign(j, { "Vidas: {}": "Lives: {}", "Abrir a porta": "Open the door" });
  writeFileSync(ing, JSON.stringify(j));
  await completarTextos(proj);
  ve(
    "completar outra vez não apaga traduções",
    JSON.parse(readFileSync(ing, "utf8"))["Abrir a porta"] === "Open the door" && est.length === 1,
  );
  g = await abre("menu");
  await g.avaliar("import('./motor/index.js').then((m) => { globalThis.L = m.lingua; })");
  await g.avaliar("L.mudar('pt')");
  await g.avaliar("void (__arvore.valores.vidas = 3)");
  await pausa(300);
  ve("em português", /Vidas: 3/.test(await g.avaliar("document.body.innerText")));
  await g.avaliar("L.mudar('en')");
  await pausa(200);
  const t1 = await g.avaliar("document.body.innerText");
  ve(
    "a mudar de língua, muda o que está no ecrã",
    /Lives: 3/.test(t1) && /Open the door/.test(t1) && /Settings/.test(t1) && /Music/.test(t1),
    t1,
  );
  await g.avaliar("void O('Menu/C/B').carregar()");
  await g.ate("!!document.querySelector('.ui-ecra')", 4000);
  await pausa(400);
  const t2 = await g.avaliar("document.querySelector('.ui-ecra').innerText");
  ve(
    "o botão abre as definições, traduzidas",
    ["Settings", "Master volume", "Music", "Effects", "Language", "English", "Back"].every((k) =>
      t2.includes(k),
    ),
    t2,
  );
  if (fotos) writeFileSync(join(fotos, "som-definicoes.png"), await g.imagem());
  await g.avaliar(
    "void (() => { const i = document.querySelector('.ui-ecra input[aria-label=\"Music\"]'); i.value = 0.3; i.dispatchEvent(new Event('input')); [...document.querySelectorAll('.ui-ecra button')].find((b) => b.innerText === 'Português').click(); })()",
  );
  await pausa(300);
  const t3 = await g.avaliar("document.querySelector('.ui-ecra').innerText");
  ve(
    "a língua escolhe-se ali, e o menu muda logo",
    /Definições/.test(t3) && /Volume geral/.test(t3),
    t3,
  );
  ve("e a música também", await g.avaliar("S.volumeDe('musica') === 0.3"));
  ve(
    "o «Deslizar» da cena acompanha",
    (await g.avaliar("O('Menu/C/D').valor")) === 30,
    await g.avaliar("O('Menu/C/D').valor"),
  );
  await limpo(g, "menu");
  await g.avaliar("void location.reload()");
  await pausa(1000);
  await g.ate("window.__motor?.tempo > 0.3", 30000);
  ve(
    "fica tudo guardado",
    await g.avaliar(
      "__motor.som.volumeDe('musica') === 0.3 && /Vidas/.test(document.body.innerText)",
    ),
    await g.avaliar("[__motor.som.volumeDe('musica'), document.body.innerText]"),
  );
  await g.fechar();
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
