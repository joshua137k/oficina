// Partículas com imagem e materiais partilhados, no jogo e no editor.   node testes/testar-particulas.mjs [pasta para as imagens]
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync, inflateSync, crc32 } from "node:zlib";
const obra = mkdtempSync(join(tmpdir(), "oficina-particulas-"));
const fotos = process.argv[2];
process.env.OFICINA_CASA = join(obra, "casa");
process.env.OFICINA_SEM_BROWSER = "1";
mkdirSync(process.env.OFICINA_CASA);
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const { verificarProjeto } = await import("../programa/nucleo/verificar.mjs");
const P = await import("../programa/nucleo/projetos.mjs");
const C = await import("../programa/nucleo/cenas.mjs");
const s = await criarServidor({});
const pasta = join(obra, "jogo");
let passou = 0;
let falhou = 0;
const ve = (nome, ok, extra = "") => {
  ok ? passou++ : falhou++;
  console.log(`${ok ? "  certo" : "FALHOU "}  ${nome}${ok ? "" : "  " + JSON.stringify(extra)}`);
};
const post = async (n, d) => {
  const r = await fetch(s.url + "api/" + n, { method: "POST", body: JSON.stringify(d ?? {}) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.erro);
  return j;
};
const p = await post("criar", { tipo: "jogo", nome: "Particulas", pasta });
const proj = P.achar(pasta);
const N = (tipo, nome, props = {}, mais = {}) => ({ tipo, nome, props, ...mais });

// ---------- PNG: escrever uma folha e ler as imagens do ecrã ----------
const pedaco = (t, d) => {
  const b = Buffer.alloc(12 + d.length);
  b.writeUInt32BE(d.length, 0);
  b.write(t, 4, "latin1");
  d.copy(b, 8);
  b.writeUInt32BE(crc32(b.subarray(4, 8 + d.length)), 8 + d.length);
  return b;
};
const png = (l, a, cor) => {
  const c = Buffer.alloc((l * 4 + 1) * a);
  for (let y = 0; y < a; y++)
    for (let x = 0; x < l; x++) c.set(cor(x, y), y * (l * 4 + 1) + 1 + x * 4);
  const h = Buffer.alloc(13);
  h.writeUInt32BE(l, 0);
  h.writeUInt32BE(a, 4);
  h[8] = 8;
  h[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pedaco("IHDR", h),
    pedaco("IDAT", deflateSync(c)),
    pedaco("IEND", Buffer.alloc(0)),
  ]);
};
function lerPng(b) {
  let i = 8;
  let l;
  let a;
  let n;
  const d = [];
  while (i < b.length) {
    const t = b.readUInt32BE(i);
    const q = b.toString("latin1", i + 4, i + 8);
    const x = b.subarray(i + 8, i + 8 + t);
    if (q === "IHDR") {
      l = x.readUInt32BE(0);
      a = x.readUInt32BE(4);
      n = x[9] === 6 ? 4 : 3;
    } else if (q === "IDAT") d.push(x);
    i += 12 + t;
  }
  const c = inflateSync(Buffer.concat(d));
  const r = Buffer.alloc(l * a * n);
  const L = l * n;
  for (let y = 0; y < a; y++) {
    const f = c[y * (L + 1)];
    for (let x = 0; x < L; x++) {
      const e = x >= n ? r[y * L + x - n] : 0;
      const u = y ? r[(y - 1) * L + x] : 0;
      const k = x >= n && y ? r[(y - 1) * L + x - n] : 0;
      const pa = Math.abs(u - k);
      const pb = Math.abs(e - k);
      const pc = Math.abs(e + u - 2 * k);
      r[y * L + x] =
        c[y * (L + 1) + 1 + x] +
        (f === 1
          ? e
          : f === 2
            ? u
            : f === 3
              ? (e + u) >> 1
              : f === 4
                ? pa <= pb && pa <= pc
                  ? e
                  : pb <= pc
                    ? u
                    : k
                : 0);
    }
  }
  return {
    l,
    a,
    em: (x, y, m = 4) => {
      const s = [0, 0, 0];
      let q = 0;
      for (let j = -m; j <= m; j++)
        for (let k = -m; k <= m; k++) {
          const o = (Math.round(y + j) * l + Math.round(x + k)) * n;
          for (let z = 0; z < 3; z++) s[z] += r[o + z];
          q++;
        }
      return s.map((v) => Math.round(v / q));
    },
  };
}

mkdirSync(join(pasta, "recursos"), { recursive: true });
writeFileSync(
  join(pasta, "recursos/folha.png"),
  png(64, 32, (x, y) => {
    const d = Math.hypot((x % 32) - 15.5, y - 15.5) < 14 ? 255 : 0;
    return x < 32 ? [255, 30, 30, d] : [30, 255, 30, d];
  }),
);
writeFileSync(
  join(pasta, "recursos/xadrez.png"),
  png(32, 32, (x, y) => (((x >> 3) + (y >> 3)) & 1 ? [255, 255, 255, 255] : [60, 60, 60, 255])),
);
writeFileSync(
  join(pasta, "recursos/pedra.material.json"),
  JSON.stringify({ cor: "#2040ff", brilho: 0.1 }),
);
writeFileSync(
  join(pasta, "recursos/tinta.material.json"),
  JSON.stringify({ corDaPeca: true, textura: "recursos/xadrez.png" }),
);
const cena = (nome, filhos) =>
  writeFileSync(
    join(pasta, `cenas/${nome}.cena.json`),
    JSON.stringify({ formato: 1, raiz: { tipo: "No3D", nome: "Raiz", filhos } }),
  );
const chao = N("Malha", "Chao", {
  forma: "caixa",
  pos: [0, -0.5, 0],
  tamanho: [60, 1, 60],
  cor: "#6b7a5c",
});
const sol = N("Sol", "Sol", { rot: [-50, 35, 0], sombra: true });
// uma partícula quieta e certa: vive muito, não anda, não roda
const quieta = {
  imagem: "ficheiro",
  ficheiro: "recursos/folha.png",
  folha: [2, 1],
  animacao: "parada",
  ligado: false,
  rebenta: 1,
  maximo: 4,
  raio: 0,
  vida: [500, 500],
  velocidade: [0, 0],
  tamanho: [2, 2],
  direita: true,
  cor1: "#ffffff",
  cor2: "#ffffff",
  aparece: 0,
  desaparece: 0,
  suave: 0,
};
const fria = (qual, mais = [], ar = {}) => [
  N("Ambiente", "Ar", { qualidade: qual, ...ar }),
  sol,
  chao,
  N("Camara", "Camara", { pos: [0, 2, 8], rot: [0, 0, 0] }),
  N("Particulas", "Uma", { ...quieta, pos: [-2, 2, 0] }),
  N("Particulas", "Tapada", { ...quieta, pos: [2.5, 2, 0] }),
  N("Malha", "Muro", { tamanho: [2.6, 3, 0.2], pos: [2.2, 2, 1.5], cor: "#808080" }),
  ...mais,
];
for (const q of ["baixa", "normal", "alta", "ultra"])
  cena(
    "q-" + q,
    fria(q, [
      N("Particulas", "Suave", { ...quieta, pos: [0.3, 3.2, 0], suave: 0.2, tamanho: [0.5, 0.5] }),
    ]),
  );
cena(
  "q-tudo",
  fria("alta", [
    N("Particulas", "Suave", { ...quieta, pos: [0.3, 3.2, 0], suave: 0.2, tamanho: [0.5, 0.5] }),
    N("NevoaRasteira", "Nevoa", { pos: [0, 0, -12] }),
  ]),
);
cena(
  "q-tudoNormal",
  fria("normal", [
    N("Particulas", "Suave", { ...quieta, pos: [0.3, 3.2, 0], suave: 0.2, tamanho: [0.5, 0.5] }),
    N("Fumo", "Fumo", { pos: [0, 0, -12] }),
  ]),
);
cena("prontos", [
  N("Ambiente", "Ar", { qualidade: "alta" }),
  sol,
  chao,
  N("Camara", "Camara", { pos: [0, 11, 17], rot: [-30, 0, 0] }),
  N("Particulas", "E", { pos: [0, 0.2, 0] }),
  N("Particulas", "Cubos", { pos: [4, 0.2, 0] }),
]);
cena("contas", [
  N("Ambiente", "Ar", { qualidade: "alta" }),
  sol,
  chao,
  N("Camara", "Camara", { pos: [0, 3, 8], rot: [-8, 0, 0] }),
  N("Particulas", "Neve", {
    imagem: "neve",
    porSegundo: 100,
    maximo: 900,
    jaCheio: true,
    vida: [6, 6],
    velocidade: [0, 0],
    emissor: "caixa",
    caixa: [10, 1, 10],
    gravidade: -1,
    atrito: 1,
    pos: [0, 6, 0],
  }),
  N("Particulas", "Segue", { ...quieta, segue: true, pos: [-3, 1, 0] }),
  N("Particulas", "Fica", { ...quieta, pos: [3, 1, 0] }),
  N("Particulas", "Vento", {
    imagem: "fumo",
    ligado: false,
    rebenta: 20,
    maximo: 40,
    vida: [9, 9],
    velocidade: [0, 0],
    vento: [2, 0, 0],
    atrito: 3,
    pos: [0, 2, 0],
  }),
]);
cena("muitas", [
  N("Ambiente", "Ar", { qualidade: "alta" }),
  sol,
  chao,
  N("Camara", "Camara", { pos: [0, 5, 16], rot: [-12, 0, 0] }),
  N("Particulas", "Mar", {
    imagem: "fumo",
    porSegundo: 2000,
    maximo: 5000,
    jaCheio: true,
    vida: [2.4, 2.4],
    emissor: "caixa",
    caixa: [16, 5, 10],
    velocidade: [0, 0.5],
    tamanho: [0.15, 0.3],
    turbulencia: 0.5,
    luz: 1,
    pos: [0, 3, 0],
  }),
]);
cena("cor", [
  N("Ambiente", "Ar", { qualidade: "alta" }),
  N("Sol", "Sol", { rot: [-89, 0, 0], sombra: true }),
  chao,
  N("Malha", "Telhado", { tamanho: [4, 0.2, 4], pos: [3, 6, 0], cor: "#888888" }),
  N("Camara", "Camara", { pos: [0, 2, 9], rot: [0, 0, 0] }),
  N("Malha", "Fundo", { tamanho: [20, 10, 0.2], pos: [0, 3, -6], cor: "#ffffff", emissivo: 0.4 }),
  N("Particulas", "Sol1", {
    ...quieta,
    imagem: "brilho",
    luz: 1,
    pos: [-3, 2, 0],
    tamanho: [3, 3],
  }),
  N("Particulas", "Sombra", {
    ...quieta,
    imagem: "brilho",
    luz: 1,
    pos: [3, 2, 0],
    tamanho: [3, 3],
  }),
  N("Particulas", "Tapa", {
    ...quieta,
    imagem: "brilho",
    cor1: "#000000",
    cor2: "#000000",
    pos: [-1, 4.2, 0],
  }),
  N("Particulas", "Soma", {
    ...quieta,
    imagem: "brilho",
    cor1: "#000000",
    cor2: "#000000",
    soma: 1,
    pos: [1, 4.2, 0],
  }),
]);
cena("chao", [
  N("Ambiente", "Ar", { qualidade: "normal" }),
  sol,
  N("Malha", "Branco", { forma: "caixa", pos: [0, -0.5, 0], tamanho: [60, 1, 60], cor: "#ffffff" }),
  N("Camara", "Camara", { pos: [0, 3, 7], rot: [-22, 0, 0] }),
  N("Particulas", "Corta", {
    ...quieta,
    animacao: "parada",
    cor1: "#000000",
    cor2: "#000000",
    pos: [-1.6, 0, 0],
  }),
  N("Particulas", "Macia", {
    ...quieta,
    cor1: "#000000",
    cor2: "#000000",
    suave: 1.2,
    pos: [1.6, 0, 0],
  }),
]);
cena("materiais", [
  N("Ambiente", "Ar", { qualidade: "normal" }),
  sol,
  N("Camara", "Camara", { pos: [0, 2, 9], rot: [0, 0, 0] }),
  N("Malha", "A", {
    pos: [-3, 2, 0],
    tamanho: [1.6, 1.6, 1.6],
    material: "recursos/pedra.material.json",
    cor: "#ff0000",
    brilho: 1,
  }),
  N("Malha", "B", {
    pos: [-1, 2, 0],
    tamanho: [1.6, 1.6, 1.6],
    material: "recursos/pedra.material.json",
  }),
  N("Malha", "Ca", {
    pos: [1, 2, 0],
    tamanho: [1.6, 1.6, 1.6],
    material: "recursos/tinta.material.json",
    cor: "#ff2020",
  }),
  N("Malha", "D", {
    pos: [3, 2, 0],
    tamanho: [1.6, 1.6, 1.6],
    material: "recursos/tinta.material.json",
    cor: "#20ff20",
  }),
]);

const abre = async (nome) => {
  const g = await abrir(`${s.enderecoDoJogo(p)}index.html?cena=cenas/${nome}.cena.json`, {
    largura: 960,
    altura: 600,
  });
  await g.ate("window.__motor?.tempo > 0.3", 40000);
  await g.avaliar(
    "globalThis.O = (n) => __arvore.raiz.filhos[0].obter(n), globalThis.R = __motor.render, 0",
  );
  return g;
};
const limpo = (g, nome) => {
  const e = g.consola.filter(
    (x) => x.tipo !== "info" && !/favicon/.test(x.texto) && x.tipo !== "log",
  );
  ve(`sem erros nem avisos na consola (${nome})`, !e.length, e.slice(0, 3));
};
const ver = async (g, n) => {
  const b = await g.imagem();
  if (fotos && n) writeFileSync(join(fotos, `particulas-${n}.png`), b);
  return lerPng(b);
};
const noEcra = (g, pt) =>
  g.avaliar(`(() => { const q = R.projetar(${JSON.stringify(pt)}, {}); return [q.x, q.y]; })()`);
const corEm = async (g, i, pt, m) => i.em(...(await noEcra(g, pt)), m);
try {
  console.log("\nDesenhar em todas as qualidades");
  for (const q of ["baixa", "normal", "alta", "ultra", "tudo", "tudoNormal"]) {
    const g = await abre("q-" + q);
    await pausa(400);
    let i = await ver(g, "q-" + q);
    const c = await corEm(g, i, [-2, 2, 0]);
    const t = await corEm(g, i, [2.5, 2, 1.6]);
    ve(
      `${q}: vê-se a primeira imagem da folha (vermelha)`,
      c[0] > 150 && c[1] < 110 && c[2] < 110,
      c,
    );
    ve(`${q}: atrás do muro não se vê`, Math.abs(t[0] - t[1]) < 14, t);
    await g.avaliar(
      "void (R.efeito = 'vec4 efeito(vec2 uv){ vec4 c = texture(uCena, uv); return vec4(c.g, c.r, c.b, 1.0); }')",
    );
    await pausa(300);
    i = await ver(g);
    const e = await corEm(g, i, [-2, 2, 0]);
    ve(`${q}: o efeito de ecrã apanha-a`, e[1] > 150 && e[0] < 110, e);
    await limpo(g, q);
    await g.fechar();
  }

  console.log("\nLuz, soma e margens");
  let g = await abre("cor");
  await pausa(400);
  let i = await ver(g, "cor");
  const aoSol = await corEm(g, i, [-3, 2, 0], 2);
  const aSombra = await corEm(g, i, [3, 2, 0], 2);
  ve("com a luz da cena, à sombra fica mais escura do que ao sol", aSombra[0] < aoSol[0] - 25, {
    aoSol,
    aSombra,
  });
  const fundo = await corEm(g, i, [0, 4.9, 0], 2);
  const tapa = await corEm(g, i, [-1, 4.2, 0], 2);
  const soma = await corEm(g, i, [1, 4.2, 0], 2);
  ve(
    "preto que tapa escurece, preto que soma não muda nada",
    tapa[0] < fundo[0] - 50 && Math.abs(soma[0] - fundo[0]) < 12,
    { fundo, tapa, soma },
  );
  await limpo(g, "cor");
  await g.fechar();
  g = await abre("chao");
  await pausa(400);
  i = await ver(g, "chao");
  const junto = 0.12;
  const corta = await corEm(g, i, [-1.6, junto, 0], 1);
  const macia = await corEm(g, i, [1.6, junto, 0], 1);
  const altoM = await corEm(g, i, [1.6, 0.8, 0], 1);
  ve(
    "rente ao chão, a suave desfaz-se e a outra corta",
    corta[0] < 40 && macia[0] > corta[0] + 60 && altoM[0] < macia[0] - 40,
    { corta, macia, altoM },
  );
  await limpo(g, "chao");
  await g.fechar();

  console.log("\nEmissor");
  g = await abre("contas");
  const n0 = await g.avaliar("O('Neve').po.vivas");
  ve("«começa já cheio»: abre com a neve toda no ar", n0 > 500 && n0 < 700, n0);
  const caixa = await g.avaliar(
    "(() => { const l = O('Neve').po.lista.filter((q) => q.vida > 0); return [Math.max(...l.map((q) => Math.abs(q.x))), Math.min(...l.map((q) => q.y)), Math.max(...l.map((q) => q.y))]; })()",
  );
  ve(
    "nasce dentro da caixa e cai",
    caixa[0] <= 5.01 && caixa[0] > 4 && caixa[1] < 3 && caixa[2] <= 6.6,
    caixa,
  );
  await g.avaliar("void (O('Segue').pos[0] += 1, O('Fica').pos[0] += 1)");
  await pausa(300);
  const sg = await g.avaliar("[O('Segue').po.lista[0].x, O('Fica').po.lista[0].x]");
  ve(
    "«vão com o nó»: uma acompanha, a outra fica",
    Math.abs(sg[0] + 2) < 0.01 && Math.abs(sg[1] - 3) < 0.01,
    sg,
  );
  await pausa(1500);
  const vt = await g.avaliar("O('Vento').po.lista.filter((q) => q.vida > 0).map((q) => q.vx)");
  ve(
    "o vento leva-as até à velocidade dele",
    vt.length === 20 && vt.every((v) => Math.abs(v - 2) < 0.05),
    vt,
  );
  await g.avaliar("void O('Vento').definir('imagem', 'cubo')");
  ve(
    "trocar para cubos e voltar",
    await g.avaliar(
      "O('Vento').po.constructor.name === 'Particulas3D' && (O('Vento').definir('imagem', 'estrela'), O('Vento').po.e.textura.largura === 64)",
    ),
  );
  await g.avaliar("void O('Vento').rebentar(7, [1, 1, 1])");
  ve(
    "rebentar(7, ponto) solta sete ali",
    (await g.avaliar(
      "O('Vento').po.lista.filter((q) => q.vida > 0 && Math.abs(q.z - 1) < 0.01).length",
    )) === 7,
  );
  await limpo(g, "contas");
  await g.fechar();
  g = await abre("prontos");
  const nomes = Object.keys(
    (await import("../motores/GameEngine/motor/cena/efeitos-prontos.js")).PRONTAS,
  );
  const maus = [];
  ve(
    "sem escolher imagem continuam a ser os cubos de sempre",
    (await g.avaliar("O('Cubos').po.constructor.name")) === "Particulas3D",
  );
  for (const n of nomes) {
    await g.avaliar(`void O('E').usar(${JSON.stringify(n)})`);
    await pausa(260);
    if (
      !(await g.avaliar(
        "O('E').po.e.n > 0 && O('E').po.e.dados.subarray(0, O('E').po.e.n * 16).every(Number.isFinite)",
      ))
    )
      maus.push(n);
    if (fotos) writeFileSync(join(fotos, `particulas-pronto-${n}.png`), await g.imagem());
  }
  ve(`os ${nomes.length} efeitos prontos funcionam`, !maus.length, maus);
  let erro = "";
  try {
    await g.avaliar("O('E').usar('Nada')");
  } catch (e) {
    erro = e.message;
  }
  ve("um nome errado diz os que há", /Fogueira/.test(erro), erro);
  const v = await g.avaliar(
    "__arvore.testarFugas(4, 'cenas/contas.cena.json').then((r) => ({ ok: r.ok, sobem: r.sobem }))",
  );
  ve("trocar de cena não deixa nada para trás", v.ok, v);
  await limpo(g, "prontos");
  await g.fechar();
  g = await abre("muitas");
  await pausa(2500);
  const m = await g.avaliar(
    "(() => { const e = __motor.estatisticas, a = O('Mar').po, t = performance.now(); for (let k = 0; k < 30; k++) { a.atualizar(0); a.desenhar(); } return { vivas: a.vivas, fps: e.fps, cpu: e.msCpu, contas: (performance.now() - t) / 30, chamadas: R.estatisticas.chamadas }; })()",
  );
  console.log("  " + JSON.stringify(m));
  if (fotos) await ver(g, "muitas");
  const semElas = await g.avaliar(
    "new Promise((r) => { O('Mar').visivel = false; setTimeout(() => r(R.estatisticas.chamadas), 400); })",
  );
  ve(
    "4800 partículas são uma só chamada de desenho",
    m.vivas > 4500 && m.chamadas - semElas === 1,
    { ...m, semElas },
  );
  ve("e cabem num fotograma de 60 por segundo", m.fps > 60, m);
  await limpo(g, "muitas");
  await g.fechar();

  console.log("\nMateriais partilhados");
  g = await abre("materiais");
  await pausa(300);
  i = await ver(g, "materiais");
  const cores = async (im) => [
    await corEm(g, im, [-3, 2, 0.8]),
    await corEm(g, im, [-1, 2, 0.8]),
    await corEm(g, im, [1, 2, 0.8], 14),
    await corEm(g, im, [3, 2, 0.8], 14),
  ];
  let k = await cores(i);
  ve(
    "as duas peças ficam com a cor do ficheiro, e não com a delas",
    k[0][2] > k[0][0] + 60 && Math.abs(k[0][0] - k[1][0]) < 8 && Math.abs(k[0][2] - k[1][2]) < 8,
    k,
  );
  ve(
    "«cada peça com a sua cor»: a mesma textura, cores diferentes",
    k[2][0] > k[2][1] + 50 && k[3][1] > k[3][0] + 50,
    k,
  );
  ve(
    "com valores iguais, é o mesmo material na placa",
    await g.avaliar("O('A').objetos[0]._lote.material === O('B').objetos[0]._lote.material"),
  );
  await g.avaliar("__arvore.mudarMaterial('recursos/pedra.material.json', { cor: '#20d040' })");
  await pausa(300);
  k = await cores(await ver(g));
  ve(
    "mudarMaterial() muda todas de uma vez",
    k[0][1] > k[0][2] + 50 && k[1][1] > k[1][2] + 50 && k[2][0] > k[2][1] + 50,
    k,
  );
  await g.avaliar("void (O('A').definir('brilho', 0.9), O('Ca').definir('cor', '#2020ff'))");
  await pausa(200);
  k = await cores(await ver(g));
  ve("a cor de uma peça só conta quando o material o permite", k[2][2] > k[2][0] + 40, k);
  await limpo(g, "materiais");
  await g.fechar();
  let vr = await verificarProjeto(proj);
  ve("o verificador aceita tudo isto", !vr.erros.length, vr.erros);
  await post("renomear", { id: p.id, de: "recursos/xadrez.png", para: "recursos/quadros.png" });
  ve(
    "mudar o nome da textura acerta o material",
    JSON.parse(readFileSync(join(pasta, "recursos/tinta.material.json"), "utf8")).textura ===
      "recursos/quadros.png",
  );
  writeFileSync(
    join(pasta, "recursos/mau.material.json"),
    JSON.stringify({ textura: "recursos/nada.png", brlho: 1 }),
  );
  cena("mau", [N("Malha", "M", { material: "recursos/mau.material.json" })]);
  vr = await verificarProjeto(proj);
  ve(
    "o verificador avisa da imagem em falta e do nome mal escrito",
    vr.erros.some((e) => /nada\.png/.test(JSON.stringify(e))) &&
      [...vr.erros, ...vr.avisos].some((e) => /brlho/.test(JSON.stringify(e))),
    vr,
  );
  rmSync(join(pasta, "recursos/mau.material.json"));
  rmSync(join(pasta, "cenas/mau.cena.json"));
  ve("oficina_tipos mostra os efeitos prontos", /Fogueira/.test(C.guiaDosTipos("Particulas")));

  console.log("\nEditor");
  cena("principal", [
    N("Ambiente", "Ar"),
    sol,
    chao,
    N("Camara", "Camara", { pos: [0, 3, 8], rot: [-12, 0, 0] }),
    N("Particulas", "Efeito", { pos: [0, 0.2, 0] }),
    N("Malha", "Um", { pos: [-3, 1, 0], cor: "#d08040", brilho: 0.6 }),
    N("Malha", "Dois", { pos: [3, 1, 0] }),
  ]);
  g = await abrir(s.url + "#" + p.id, { largura: 1440, altura: 900, quadros: true });
  const js = (c) => g.avaliar(c);
  const naV = (c) => g.em(/\/vista\//, c);
  await g.ate("window.__oficina?.E.vista?.estatisticas().then(e => e.nos > 5)", 40000);
  await js(
    `globalThis.no = (nome) => { let r; (function v(k) { if (k.nome === nome) r ??= k; k.filhos?.forEach(v); })(__oficina.E.aba.doc.raiz); return r; }; globalThis.campo = (n) => [...document.querySelectorAll('.prop')].find((l) => l.querySelector('label,.rotulo')?.textContent.trim() === n); globalThis.bt = (t) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === t && b.offsetParent); 0`,
  );
  await js("__oficina.acoes.escolher([no('Efeito')._id])");
  await pausa(400);
  ve(
    "nos cubos, o que só serve às imagens está escondido",
    await js(
      "campo('Suave ao tocar').hidden && !campo('Raio').hidden && campo('Caixa').hidden && campo('Quadrícula').hidden",
    ),
  );
  await js("bt('Efeitos prontos').click()");
  await pausa(200);
  await js(
    "[...document.querySelectorAll('.menu button, [role=menuitem]')].find((b) => /Neve/.test(b.textContent)).click()",
  );
  await js("__oficina.espera()");
  await pausa(700);
  ve(
    "«Efeitos prontos» → Neve: muda o nó num só passo",
    await js("no('Efeito').props.imagem === 'neve' && no('Efeito').props.emissor === 'caixa'"),
  );
  ve(
    "e aparecem os campos que agora servem",
    await js("!campo('Suave ao tocar').hidden && campo('Raio').hidden && !campo('Caixa').hidden"),
  );
  ve(
    "vê-se logo na vista",
    await naV("[...vista.jogo.render._enxames.lista].some((e) => e.n > 20)"),
  );
  if (fotos) writeFileSync(join(fotos, "particulas-editor.png"), await g.imagem());
  await js("__oficina.E.aba.doc.desfazer()");
  ve(
    "Ctrl+Z tira-o todo de uma vez",
    await js("no('Efeito').props.imagem === undefined && no('Efeito').props.emissor === undefined"),
  );
  await js("__oficina.acoes.escolher([no('Dois')._id, no('Um')._id])");
  await pausa(300);
  await js("bt('Partilhar este material').click()");
  await pausa(300);
  await js(
    "(() => { const c = document.querySelector('dialog input, .dialogo input'); c.value = 'barro'; c.dispatchEvent(new Event('input')); })()",
  );
  await js("bt('Criar').click()");
  await pausa(900);
  await js("__oficina.espera()");
  const mt = JSON.parse(readFileSync(join(pasta, "recursos/barro.material.json"), "utf8"));
  ve(
    "partilhar faz o ficheiro com o aspeto da peça que o Inspetor mostra",
    mt.cor === "#d08040" && mt.brilho === 0.6,
    mt,
  );
  ve(
    "e as duas passam a usá-lo",
    await js(
      "['Um', 'Dois'].every((n) => no(n).props.material === 'recursos/barro.material.json' && no(n).props.brilho === undefined)",
    ),
  );
  await js("__oficina.acoes.escolher([no('Dois')._id])");
  await g.ate("!!campo('Cada peça com a sua cor')", 4000);
  await js(
    "(() => { const c = [...document.querySelectorAll('#p-material-cor')].at(-1); c.value = '#2050ff'; c.dispatchEvent(new Event('change')); })()",
  );
  await pausa(900);
  ve(
    "mudar a cor no Inspetor grava o ficheiro",
    JSON.parse(readFileSync(join(pasta, "recursos/barro.material.json"), "utf8")).cor === "#2050ff",
  );
  const cv = await naV(
    "[...vista.jogo.render._ordem].filter((l) => l.objetos).flatMap((l) => l.objetos).filter((o) => Math.abs(Math.abs(o.t[0]) - 3) < 0.01 && Math.abs(o.t[1] - 1) < 0.01).map((o) => +o.e[6].toFixed(2))",
  );
  ve("e pinta as duas na vista", cv.length === 2 && cv.every((x) => x > 0.9), cv);
  if (fotos) writeFileSync(join(fotos, "particulas-editor-material.png"), await g.imagem());
  await limpo(g, "editor");
  await g.fechar();
} catch (e) {
  falhou++;
  console.log("FALHOU  " + e.stack);
}
await fechar();
s.parar();
try {
  rmSync(obra, { recursive: true, force: true });
} catch {
  /* o Windows ainda a tem presa */
}
console.log(`\n${passou} certos, ${falhou} falhados`);
process.exit(falhou ? 1 : 0);
