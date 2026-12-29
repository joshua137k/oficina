// Modos de vista do editor: arame, sólido, textura e completo, e o que se pode desligar. Mede chamadas e ms em cada um.
//   node testes/testar-modos.mjs [pasta para as imagens]
import { PROJETOS } from "../programa/nucleo/pasta-projetos.mjs";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const AQUI = dirname(fileURLToPath(import.meta.url));
const obra = mkdtempSync(join(tmpdir(), "oficina-modos-"));
process.env.OFICINA_CASA = join(obra, "casa");
mkdirSync(process.env.OFICINA_CASA);
const P = await import("../programa/nucleo/projetos.mjs");
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const fotos = process.argv[2] ?? null;
const s = await criarServidor({});
const jogo = join(obra, "jogo");
let passou = 0;
let falhou = 0;
const ve = (nome, ok, extra = "") => {
  ok ? passou++ : falhou++;
  console.log(`${ok ? "  certo" : "FALHOU "}  ${nome}${ok ? "" : "  " + JSON.stringify(extra)}`);
};
const post = async (n, d) => {
  const r = await fetch(s.url + "api/" + n, { method: "POST", body: JSON.stringify(d) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.erro);
  return j;
};
const p = await post("criar", { tipo: "jogo", nome: "Modos", pasta: jogo });
// materiais com código próprio: um com superficie, um com shader completo, um que mexe os vértices
writeFileSync(
  join(jogo, "nos.js"),
  `import { No3D, registarTipo } from "./motor/cena/index.js";
const tipo = (nome, material, geo) => registarTipo(nome, class extends No3D { construir() { const R = this.jogo.render, [x, y, z] = this.mundo; this.objetos = [R.criar(geo ? geo(R) : R.malha.caixa(2, 2, 2), R.material(material), { pos: [x, y, z], sombra: "Cupula" !== nome })]; } desconstruir() { this.objetos.forEach((o) => o.remover()); } });
tipo("Pinta", { nome: "pinta", cor: "#ffffff", superficie: "uniform float uForca; void superficie(inout Superficie s){ s.cor = vec3(0.0); s.emissivo = vec3(uForca, 0.0, uForca); }", uniforms: { uForca: 1 } });
tipo("Mascara", { nome: "mascara", cor: "#ffffff", superficie: "void superficie(inout Superficie s){ s.cor = vec3(0.4) * (0.5 + 0.5 * vCor.r); }" }, (R) => { const g = R.malha.caixa(2, 2, 2); return { ...g, cor: Float32Array.from({ length: g.posicao.length / 3 * 4 }, (_, i) => [1, 0, 1, 1][i % 4]) }; });
tipo("Cupula", { nome: "cupula", cor: "#ffffff", duplaFace: true, fragmento: "#include <motor>\\nin vec3 vMundo; out vec4 cor_; void main(){ cor_ = vec4(0.9, 0.5, 0.1, 1.0); }" }, (R) => R.malha.esfera(300, 24));
tipo("Inteiro", { nome: "inteiro", cor: "#ffffff", fragmento: "#include <motor>\\nin vec3 vMundo; in vec3 vNormal; in vec2 vUv; in vec4 vCor; out vec4 cor_; void main(){ cor_ = vec4(0.0, 1.0, 1.0, 1.0); }" });
tipo("Sobe", { nome: "sobe", cor: "#ffd000", vertice: "void vertice(inout vec3 pos, inout vec3 normal){ pos.y += 3.0; }" });\n`,
);
const pj = join(jogo, "projeto.json");
writeFileSync(pj, JSON.stringify({ ...JSON.parse(readFileSync(pj, "utf8")), modulos: ["nos.js"] }));
const caixa = (nome, cor, pos, tamanho = [2, 2, 2]) => ({
  tipo: "Malha",
  nome,
  props: { cor, pos, tamanho },
});
writeFileSync(
  join(jogo, "cenas/principal.cena.json"),
  JSON.stringify({
    formato: 1,
    raiz: {
      tipo: "No3D",
      nome: "Raiz",
      filhos: [
        { tipo: "Sol", nome: "Sol", props: { rot: [-50, 30, 0], sombra: true } },
        {
          tipo: "Ambiente",
          nome: "Ambiente",
          props: { nevoa: true, nevoaPerto: 5, nevoaLonge: 60, qualidade: "alta" },
        },
        caixa("Chao", "#808080", [0, -0.5, 0], [40, 1, 40]),
        caixa("Caixa", "#d04040", [-9, 1, 0]),
        { tipo: "Pinta", nome: "Pinta", props: { pos: [-5, 1, 0] } },
        { tipo: "Inteiro", nome: "Inteiro", props: { pos: [-1, 1, 0] } },
        { tipo: "Sobe", nome: "Sobe", props: { pos: [3, 1, 0] } },
        { tipo: "Mascara", nome: "Mascara", props: { pos: [-13, 1, 0] } },
        { tipo: "Cupula", nome: "Cupula", props: { pos: [0, 0, 0] } },
        { tipo: "Modelo", nome: "Robo", props: { ficheiro: "recursos/robo.glb", pos: [7, 0, 0] } },
        {
          tipo: "LuzPonto",
          nome: "Lampada",
          props: { pos: [-9, 3, 2], cor: "#00ff00", intensidade: 4, alcance: 8 },
        },
        { tipo: "Particulas", nome: "Fumo", props: { pos: [10, 0, 2], porSegundo: 200 } },
        { tipo: "Camara", nome: "Camara", props: { pos: [0, 5, 16], rot: [-14, 0, 0] } },
      ],
    },
  }),
);

// ---------- a vista sozinha: o que se desenha em cada modo ----------
const v = await abrir(s.enderecoDaVista(p), { largura: 1100, altura: 600 });
await v.ate("!!window.vista", 25000);
const montar = async (g, cena) => {
  let i = 1;
  (function n(x) {
    x._id = i++;
    x.filhos?.forEach(n);
  })(cena.raiz);
  const f = await g.avaliar(`vista.montar(${JSON.stringify(cena.raiz)})`);
  await pausa(1500);
  return f;
};
const cena = JSON.parse(readFileSync(join(jogo, "cenas/principal.cena.json"), "utf8"));
const falhas = await montar(v, cena);
const idDe = (n) => cena.raiz.filhos.find((f) => f.nome === n)._id;
ve("a cena de ensaio monta sem falhas", !falhas?.length, falhas);
await v.avaliar(`vista.pelaCamara(${idDe("Camara")}); vista.mostrar({ marcas: false })`);
await pausa(400);
// por: muda o modo e espera pelos shaders. ler e cor: a cor num ponto do mundo
await v.avaliar(`globalThis.por = async (o) => { vista.verComo(o); const r = __motor.render; for (let i = 0; i < 400 && (i < 3 || r._aCompilar); i++) await new Promise(requestAnimationFrame); await new Promise((f) => setTimeout(f, 150)); };
globalThis.ler = async () => { const u = await vista.fotografia(), i = new Image(); i.src = u; await i.decode(); const c = document.createElement("canvas"); c.width = i.width; c.height = i.height; const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(i, 0, 0); return (globalThis.im = { d: g.getImageData(0, 0, c.width, c.height).data, l: c.width, a: c.height }); };
globalThis.cor = (x, y, z) => { const r = __motor.render, m = r._vp, w = m[3]*x+m[7]*y+m[11]*z+m[15], X = (m[0]*x+m[4]*y+m[8]*z+m[12])/w, Y = (m[1]*x+m[5]*y+m[9]*z+m[13])/w, i = (Math.floor((0.5 - Y/2) * im.a) * im.l + Math.floor((X/2 + 0.5) * im.l)) * 4; return [...im.d.slice(i, i + 3)]; };
// #2a303a na placa sai (46, 51, 61): o motor usa a potência 2,2 e não a curva sRGB certa
globalThis.fundo = () => { let n = 0; for (let i = 0; i < im.d.length; i += 4) if (Math.abs(im.d[i] - 46) < 4 && Math.abs(im.d[i+1] - 51) < 4 && Math.abs(im.d[i+2] - 61) < 4) n++; return n / (im.d.length / 4); };
globalThis.custo = async () => { const r = __motor.render, gl = r.gl, px = new Uint8Array(4), t = []; for (let i = 0; i < 40; i++) { const a = performance.now(); r.comecar(__motor.tempo); r.apresentar(1/60); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); t.push(performance.now() - a); } t.sort((a, b) => a - b); const e = r.estatisticas; return { chamadas: e.chamadas, triangulos: e.triangulos, ms: +t[20].toFixed(2) }; };`);
const PONTOS = {
  mascara: [-13, 1, 1],
  caixa: [-9, 1, 1],
  pinta: [-5, 1, 1],
  inteiro: [-1, 1, 1],
  sobe: [3, 4, 1],
  ondeEstava: [3, 1, 1],
  ceu: [0, 14, -30],
};
const ver = {};
for (const m of ["completo", "textura", "solido", "arame"]) {
  ver[m] = await v.avaliar(
    `(async () => { await por({ modo: "${m}" }); await ler(); const s = {}; for (const [k, q] of Object.entries(${JSON.stringify(PONTOS)})) s[k] = cor(...q); return { ...s, fundo: fundo(), custo: await custo(), sombra: __motor.render._emHdr }; })()`,
  );
  if (fotos) writeFileSync(join(fotos, `modos-${m}.png`), await v.imagem());
}
const { completo, textura, solido, arame } = ver;
const magenta = (c) => c[0] > 200 && c[1] < 60 && c[2] > 200;
const ciano = (c) => c[0] < 60 && c[1] > 200 && c[2] > 200;
const cinza = (c) => Math.max(...c) - Math.min(...c) < 12 && c[0] > 90;
const amarelo = (c) => c[0] > 100 && c[1] > 80 && c[2] < c[0] * 0.5;
ve(
  "textura: o código dos materiais continua a valer",
  magenta(textura.pinta) && ciano(textura.inteiro),
  textura,
);
ve(
  "sólido: os materiais com código próprio ficam com a cor lisa",
  cinza(solido.pinta) && cinza(solido.inteiro),
  solido,
);
ve(
  "sólido: cores dos vértices usadas como máscara não aparecem",
  cinza(solido.mascara),
  solido.mascara,
);
ve(
  "sólido: o código que mexe os vértices continua a valer",
  amarelo(solido.sobe) && !amarelo(solido.ondeEstava),
  solido,
);
ve(
  "sólido e textura: a lâmpada verde da cena não conta",
  [solido, textura].every((x) => x.caixa[0] > x.caixa[1] * 1.8),
  [solido.caixa, textura.caixa],
);
ve(
  "sólido: sem céu, o fundo é o do editor",
  Math.abs(solido.ceu[0] - 46) < 4 && Math.abs(completo.ceu[0] - 46) > 10,
  [solido.ceu, completo.ceu],
);
ve(
  "arame: quase tudo é fundo, mas há linhas",
  arame.fundo > 0.6 && arame.fundo < 0.995 && arame.fundo > solido.fundo + 0.2,
  [arame.fundo, solido.fundo],
);
ve(
  "nenhum modo simples passa pelo acabamento em HDR",
  completo.sombra && !textura.sombra && !solido.sombra && !arame.sombra,
);
ve(
  "os modos simples fazem menos chamadas do que o completo",
  [textura, solido, arame].every((x) => x.custo.chamadas < completo.custo.chamadas),
  Object.fromEntries(Object.entries(ver).map(([k, x]) => [k, x.custo])),
);
const depois = await v.avaliar(
  `(async () => { await por({ modo: "completo" }); await ler(); return { caixa: cor(-9, 1, 1), pinta: cor(-5, 1, 1), arestas: [...__motor.render._todasMalhas].filter((r) => (r.deref?.() ?? r)?.arestas).length }; })()`,
);
ve(
  "de volta ao completo, a imagem é a de antes",
  ["caixa", "pinta"].every((k) => depois[k].every((c, i) => Math.abs(c - completo[k][i]) <= 3)),
  [depois, completo.caixa, completo.pinta],
);
ve("e as listas de arestas saíram da placa", depois.arestas === 0, depois);

// ---------- o que se desliga ----------
const sem = async (...x) =>
  v.avaliar(
    `(async () => { await por({ sem: ${JSON.stringify(x)} }); await ler(); const r = __motor.render, e = await custo(); return { caixa: cor(-9, 1, 1), ...e, sombras: r.estatisticas.trianguloSombra, hdr: r._emHdr, sol: r.sol.sombra, nevoa: !!r.nevoa, luz: [...r.luzes].every((l) => l.visivel) }; })()`,
  );
const inteiro = await sem();
const a = {};
for (const x of ["sombras", "nevoa", "particulas", "acabamento", "luzes"]) a[x] = await sem(x);
ve(
  "sem sombras: nenhum triângulo no mapa de sombras",
  inteiro.sombras > 0 && a.sombras.sombras === 0,
  [inteiro, a.sombras],
);
ve(
  "sem névoa: a caixa fica com a cor mais viva",
  Math.max(...a.nevoa.caixa) - Math.min(...a.nevoa.caixa) >
    Math.max(...inteiro.caixa) - Math.min(...inteiro.caixa),
  [a.nevoa.caixa, inteiro.caixa],
);
ve("sem partículas: menos uma chamada na imagem", a.particulas.chamadas < inteiro.chamadas, [
  a.particulas.chamadas,
  inteiro.chamadas,
]);
ve("sem pós-processamento: não há HDR", inteiro.hdr && !a.acabamento.hdr);
ve("sem luzes da cena: o verde da lâmpada desaparece", a.luzes.caixa[1] < inteiro.caixa[1] - 10, [
  a.luzes.caixa,
  inteiro.caixa,
]);
ve(
  "a cena fica como estava: só a imagem muda",
  Object.values(a).every((x) => x.sol && x.nevoa && x.luz),
  a,
);
const erro = await v.avaliar(
  "(() => { try { vista.verComo({ modo: 'xpto' }); } catch (e) { return e.message; } })()",
);
ve("um modo que não existe diz quais há", /arame, solido, textura, completo/.test(erro), erro);
const mausV = v.consola.filter((c) => c.tipo === "erro" && !/favicon/.test(c.texto));
ve("consola da vista sem erros", !mausV.length, mausV);
await v.fechar();

// ---------- no editor: botões, teclas, e a escolha guardada ----------
const g = await abrir(s.url + "#" + p.id, { largura: 1440, altura: 900, quadros: true });
const js = (c) => g.avaliar(c);
const premido = () =>
  js(
    "[...document.querySelectorAll('.modos .bt')].map((b) => b.getAttribute('aria-pressed') === 'true' ? b.title.split(':')[0] : '').join('')",
  );
const naVista = (c) => g.em(/v-\w+\./, c);
await g.ate("window.__oficina?.E.vista?.estatisticas().then(e => e.nos > 8)");
await pausa(800);
ve("abre no modo Completo", (await premido()) === "Completo", await premido());
await js("[...document.querySelectorAll('.modos .bt')][1].click()");
await pausa(500);
ve(
  "o botão Sólido muda a vista",
  (await premido()) === "Sólido" && (await naVista("__motor.render.modo")) === "solido",
  [await premido(), await naVista("__motor.render.modo")],
);
if (fotos) writeFileSync(join(fotos, "modos-editor-solido.png"), await g.imagem());
const alt = async (n) => {
  for (const type of ["keyDown", "keyUp"])
    await g.pedir("Input.dispatchKeyEvent", {
      type,
      code: "Digit" + n,
      key: String(n),
      modifiers: 1,
      windowsVirtualKeyCode: 48 + n,
    });
  await pausa(400);
};
await alt(1);
ve(
  "Alt+1 é o Arame",
  (await premido()) === "Arame" && (await naVista("__motor.render.modo")) === "arame",
  await premido(),
);
if (fotos) writeFileSync(join(fotos, "modos-editor-arame.png"), await g.imagem());
await alt(4);
ve(
  "Alt+4 volta ao Completo",
  (await premido()) === "Completo" && (await naVista("__motor.render.modo")) === null,
  await premido(),
);
await js(
  "[...document.querySelectorAll('.barra .bt')].find((b) => b.innerText.trim() === 'Mostrar').click()",
);
await pausa(200);
if (fotos) writeFileSync(join(fotos, "modos-editor-mostrar.png"), await g.imagem());
const itens = await js(
  "[...document.querySelectorAll('.menu [role=menuitemcheckbox]')].map((b) => b.innerText.trim() + '=' + b.getAttribute('aria-checked')).join(' ')",
);
ve(
  "«Mostrar» tem as seis partes, todas ligadas",
  itens ===
    "Sombras=true Névoa=true Partículas=true Pós-processamento=true Luzes da cena=true Interface=true",
  itens,
);
await js(
  "[...document.querySelectorAll('.menu button')].find((b) => b.innerText.trim() === 'Névoa').click()",
);
await alt(3);
await js("__oficina.guardarTudo()");
await pausa(300);
await js("location.reload()");
await pausa(1500);
await g.ate("window.__oficina?.E.vista?.estatisticas().then(e => e.nos > 8)");
await pausa(800);
ve(
  "ao abrir outra vez, o modo e o que se desligou estão lá",
  (await premido()) === "Textura" &&
    (await naVista("__motor.render.modo")) === "textura" &&
    /névoa/.test(
      await js(
        "[...document.querySelectorAll('.barra .bt')].find((b) => b.innerText.trim() === 'Mostrar').title",
      ),
    ),
  await premido(),
);
const maus = g.consola.filter((c) => c.tipo === "erro" && !/favicon/.test(c.texto));
ve("consola do editor sem erros", !maus.length, maus);
await g.fechar();

// ---------- medidas nos projetos a sério (só se lê: é uma cópia) ----------
for (const nome of ["Ilha3D", "FlorestaEncantada"]) {
  const para = join(obra, nome);
  cpSync(join(PROJETOS, nome), para, {
    recursive: true,
    filter: (f) => !/[\\/](dist|target|\.git)$/.test(f),
  });
  const q = P.juntarPasta(para);
  const w = await abrir(s.enderecoDaVista(q), { largura: 1280, altura: 720 });
  await w.ate("!!window.vista", 40000);
  const c = JSON.parse(
    readFileSync(
      join(para, JSON.parse(readFileSync(join(para, "projeto.json"), "utf8")).cenaPrincipal),
      "utf8",
    ),
  );
  await montar(w, c);
  await w.avaliar("vista.assentar()");
  await pausa(1500);
  await w.avaliar(`globalThis.por = async (o) => { vista.verComo(o); const r = __motor.render; for (let i = 0; i < 900 && (i < 3 || r._aCompilar); i++) await new Promise(requestAnimationFrame); await new Promise((f) => setTimeout(f, 300)); };
  globalThis.custo = async () => { const r = __motor.render, gl = r.gl, px = new Uint8Array(4), t = []; for (let i = 0; i < 40; i++) { const a = performance.now(); r.comecar(__motor.tempo); r.apresentar(1/60); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); t.push(performance.now() - a); } t.sort((a, b) => a - b); const e = r.estatisticas; return { chamadas: e.chamadas, triangulos: e.triangulos, ms: +t[20].toFixed(2) }; };`);
  console.log(`  ${nome}:`);
  const r = {};
  // a placa muda de velocidade sozinha: os modos alternam, e conta o melhor tempo de cada um em sete rondas
  for (let volta = 0; volta < 7; volta++)
    for (const m of ["completo", "textura", "solido", "arame"]) {
      const x = await w.avaliar(`(async () => { await por({ modo: "${m}" }); return custo(); })()`);
      r[m] = { ...x, ms: Math.min(x.ms, r[m]?.ms ?? Infinity) };
    }
  for (const m of ["completo", "textura", "solido", "arame"]) {
    if (fotos) await w.avaliar(`por({ modo: "${m}" })`);
    console.log(
      `    ${m.padEnd(9)} ${String(r[m].chamadas).padStart(5)} chamadas  ${String(r[m].triangulos).padStart(8)} triângulos  ${r[m].ms} ms`,
    );
    if (fotos) writeFileSync(join(fotos, `modos-${nome}-${m}.png`), await w.imagem());
  }
  ve(
    `${nome}: o sólido faz menos chamadas do que o completo`,
    r.solido.chamadas < r.completo.chamadas,
    r,
  );
  // na Ilha3D (9 chamadas) todos os modos custam o mesmo, 2,1 a 2,2 ms: só numa cena pesada há tempo para ganhar
  if (nome === "FlorestaEncantada") ve(`${nome}: e demora menos`, r.solido.ms < r.completo.ms, r);
  const mq = w.consola.filter((x) => x.tipo === "erro" && !/favicon/.test(x.texto));
  ve(`${nome}: consola sem erros`, !mq.length, mq.slice(0, 4));
  await w.fechar();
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
