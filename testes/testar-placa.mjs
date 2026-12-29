// O que o motor faz na placa gráfica: 0 erros de WebGL ao mudar o tamanho da janela, nada fica para trás ao trocar de cena, e os nomes do GLSL do motor não chocam com os do jogo.
//   node testes/testar-placa.mjs [--motor <pasta do GameEngine>]      (--motor serve para comparar com uma versão antiga)
import http from "node:http";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
const { abrir, fechar } = await import("../programa/nucleo/ver.mjs");
const i = process.argv.indexOf("--motor");
const MOTOR =
  i > 0 ? process.argv[i + 1] : fileURLToPath(new URL("../motores/GameEngine/", import.meta.url));
const T = { ".js": "text/javascript", ".wasm": "application/wasm" };
const s = http
  .createServer((r, a) => {
    const u = r.url.split("?")[0];
    if (u === "/") {
      a.writeHead(200, { "content-type": "text/html" });
      return a.end(
        "<!doctype html><link rel=icon href='data:,'><body style='margin:0'><canvas width=1280 height=720></canvas>",
      );
    }
    const f = join(MOTOR, u);
    if (!u.startsWith("/motor/") || !existsSync(f)) {
      a.writeHead(404);
      return a.end();
    }
    a.writeHead(200, { "content-type": T[extname(f)] ?? "application/octet-stream" });
    a.end(readFileSync(f));
  })
  .listen(0, "127.0.0.1");
await new Promise((r) => s.on("listening", r));
let passou = 0;
let falhou = 0;
const ve = (nome, ok, extra = "") => {
  ok ? passou++ : falhou++;
  console.log(
    `${ok ? "  certo" : "FALHOU "}  ${nome}${extra === "" ? "" : "  " + (typeof extra === "string" ? extra : JSON.stringify(extra))}`,
  );
};

// cada prova corre numa página limpa. O Chrome cala-se ao fim de uns quantos avisos de WebGL: aqui pergunta-se à placa depois de cada desenho
const PREPARA = `
  const P = WebGL2RenderingContext.prototype, placa = { desenhos: 0, perdidos: 0, erros: {} };
  for (const n of ["drawElementsInstanced", "drawElements", "drawArrays", "drawArraysInstanced"]) { const o = P[n]; P[n] = function (...a) {
    const antes = this.getError(); o.apply(this, a); placa.desenhos++; const e = this.getError();
    if (antes) placa.erros["antes de " + n + " " + antes] = (placa.erros["antes de " + n + " " + antes] ?? 0) + 1;
    if (e) { placa.perdidos++; placa.erros[n + " " + e] = (placa.erros[n + " " + e] ?? 0) + 1; } }; }
  const { Desenho3D } = await import("/motor/r3d/desenho3d.js"), c = document.querySelector("canvas"), R = new Desenho3D(c);
  const pinta = (n = 1) => { for (let k = 0; k < n; k++) { R.comecar(k / 60); R.apresentar(1 / 60); } };`;
async function prova(js) {
  const p = await abrir(`http://127.0.0.1:${s.address().port}/`);
  try {
    const r = await p.avaliar(`(async () => { ${PREPARA} ${js} })()`);
    return { ...r, consola: p.consola.filter((x) => x.tipo !== "info").map((x) => x.texto) };
  } finally {
    await p.fechar();
  }
}

// ---------- mudar o tamanho da janela ----------
{
  const r = await prova(`
    const saida = [];
    R.criar(R.malha.caixa(40, 0.2, 40), R.material({ cor: "#a08060" }));
    for (let i = 0; i < 60; i++) R.criar(R.malha.esfera(0.4, 12), R.material({ cor: "#ffffff", brilho: i / 60 }), { pos: [(i % 20) - 10, 0.5, -(i / 20 | 0)] });
    R.criar(R.malha.plano(10, 10), R.material({ cor: "#205070", espelho: true, ruido: 0.4 }), { pos: [0, 0.3, 6] });
    R.luz({ tipo: "foco", pos: [0, 6, 0], sombra: true, alcance: 20 });
    for (const q of ["baixa", "normal", "alta", "ultra"]) for (const longe of [0, 200]) for (const efeito of [null, "vec4 efeito(vec2 uv){ return texture(uCena, uv); }"]) {
      R.qualidade = q; R.sol.longe = longe; R.efeito = efeito; R.ar = { cor: "#ffffff", raios: 1, densidade: 0.02 }; R.agua = { nivel: 0.3, causticas: 1, espelho: true };
      for (const [w, h] of [[1280, 720], [900, 600], [640, 700], [333, 517], [1280, 720]]) { c.width = w; c.height = h; const antes = placa.perdidos; pinta(3); if (placa.perdidos > antes) saida.push([q, longe, !!efeito, w + "x" + h, placa.perdidos - antes]); }
    }
    return { ...placa, saida };`);
  ve(
    "80 mudanças de tamanho, em todas as qualidades: nenhum desenho perdido",
    r.perdidos === 0 && !Object.keys(r.erros).length,
    `${r.perdidos} de ${r.desenhos}${r.saida.length ? "  " + JSON.stringify(r.saida.slice(0, 4)) : ""}`,
  );
  ve("e a consola não tem erros", !r.consola.length, r.consola.slice(0, 3).join(" | "));
}

// ---------- trocar de cena ----------
const CONTAS = `const conta = () => { const e = R.estatisticas; return [e.programas, e.texturas, e.buffers, e.malhas]; };`;
{
  const r = await prova(`${CONTAS}
    const { Arvore, No } = await import("/motor/nos/index.js"), { Particulas3D } = await import("/motor/extras/index.js"), px = new Uint8Array(4);
    const quadro = (n) => ({ width: 32, height: 32, data: new Uint8Array(32 * 32 * 4).fill(n) });
    // o que um jogo faz sem cuidado nenhum: malhas, materiais, imagens e GLSL novos de cada vez, coisas escondidas e nada libertado
    class Lugar extends No {
      constructor(q) { super("lugar"); this.q = q; }
      pronto() {
        const q = this.q, o = (this.o = []);
        for (let i = 0; i < 6; i++) o.push(R.criar(R.malha.esfera(0.4, 8 + i), R.material({ cor: "#a0" + q + "0" + i + "0", textura: quadro(100 + i), normais: quadro(128), uniforms: { uTom: i / 6 }, superficie: "uniform float uTom; void superficie(inout Superficie s){ s.cor *= uTom + " + q + ".0; }" }), { pos: [i - 3, 1, 0] }));
        const folha = R.material({ cor: "#208030", vertice: "void vertice(inout vec3 pos, inout vec3 normal){ pos.x += sin(uTempo + pos.y) * " + q + ".1; }" });
        o.push(R.criar(R.lod([{ malha: R.malha.cilindro(0.5, 2, 20), ate: 5 }, { malha: R.malha.cilindro(0.5, 2, 6), ate: Infinity }]), folha, { pos: [0, 1, -3] }));
        o.push(R.criar(R.malha.caixa(20, 0.2, 20), R.material({ ruido: 0.3, translucido: 0.4 })));
        const e = R.criar(R.malha.caixa(1, 1, 1), R.material({ cor: "#ff0000", contorno: 0.5 })); e.visivel = false; o.push(e);
        this.po = new Particulas3D(R, { max: 20 }); this.po.emitir([0, 1, 0], 10);
      }
      desenhar(dt) { this.po.desenhar(); }
      saiu() { for (const x of this.o) x.remover(); for (const p of this.po.lista) p.obj.remover(); }
      _destruir() { this.saiu(); super._destruir(); }
    }
    const a = new Arvore(); a.jogo = { render: R }; R.sol.longe = 80;
    const passo = (n) => { for (let k = 0; k < n; k++) { a.atualizar(1 / 60); R.comecar(k / 60); a.desenhar(1 / 60, 1); R.apresentar(1 / 60); } }, contas = [[], []];
    for (let i = 0; i < 22; i++) { a.mudarCena(new Lugar(1 + (i & 1))); passo(8); contas[i & 1].push(conta()); }
    a.mudarCena(null); passo(8);
    return { ...placa, contas, fim: conta() };`);
  const iguais = (l) => l.slice(1).every((x) => x.join() === l[1].join());
  ve(
    "10 idas e voltas entre duas cenas que não libertam nada: os contadores não sobem",
    r.contas.every((l) => iguais(l) && l.length === 11 && l[1][0] > 0),
    r.contas.map((l) => `${l[1].join("/")} -> ${l.at(-1).join("/")}`).join("  "),
  );
  ve(
    "sem cena nenhuma quase tudo sai da placa",
    r.fim[3] === 0 && r.fim[2] <= 1,
    `programas/texturas/buffers/malhas ${r.fim.join("/")}`,
  );
  ve(
    "nenhum desenho perdido nas trocas",
    r.perdidos === 0 && !Object.keys(r.erros).length,
    `${r.perdidos} de ${r.desenhos}`,
  );
}
{
  // as cenas do editor, com os nós a sério
  const obra = mkdtempSync(join(tmpdir(), "oficina-placa-"));
  process.env.OFICINA_CASA = join(obra, "casa");
  mkdirSync(process.env.OFICINA_CASA);
  const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
  const o = await criarServidor({});
  const p = await (
    await fetch(o.url + "api/criar", {
      method: "POST",
      body: JSON.stringify({ tipo: "jogo", nome: "Placa", pasta: join(obra, "jogo") }),
    })
  ).json();
  // com uma cópia do motor dentro dele, um projeto usa essa
  if (i > 0) cpSync(join(MOTOR, "motor"), join(obra, "jogo/motor"), { recursive: true });
  const base = [
    { tipo: "Sol", nome: "Sol", props: { pos: [0, 30, 0], rot: [-55, 30, 0] } },
    { tipo: "Camara", nome: "Camara", props: { pos: [0, 8, 20] } },
  ];
  const cena = (nome, filhos) =>
    writeFileSync(
      join(obra, "jogo/cenas", nome + ".cena.json"),
      JSON.stringify({
        formato: 1,
        raiz: { tipo: "No3D", nome: "Raiz", filhos: [...base, ...filhos] },
      }),
    );
  cena("a", [
    { tipo: "Ambiente", nome: "Ar", props: { nevoa: true } },
    { tipo: "Terreno", nome: "Chao", props: { tamanho: 100, divisoes: 50, altura: 4 } },
    { tipo: "Dispersao", nome: "Arvores", props: { quantas: 60, colisao: false } },
    { tipo: "Agua", nome: "Mar" },
    { tipo: "Particulas", nome: "Fumo" },
  ]);
  cena("b", [
    { tipo: "Ambiente", nome: "Ar", props: { nevoa: false } },
    ...Array.from({ length: 6 }, (_, k) => ({
      tipo: "Malha",
      nome: "M" + k,
      props: {
        pos: [k * 2, 1, 0],
        cor: `#${k}0${k}0ff`,
        lados: 8 + k,
        forma: ["esfera", "caixa", "cilindro"][k % 3],
      },
    })),
    { tipo: "Particulas", nome: "Faiscas", props: { emissivo: 3 } },
  ]);
  const g = await abrir(`${o.url}p/${p.id}/index.html`);
  try {
    if (!(await g.ate("window.__motor?.tempo > 0.5 && !!window.__arvore?.cena", 30000)))
      throw new Error("o jogo de prova não arrancou: " + JSON.stringify(g.consola.slice(0, 3)));
    const r =
      await g.avaliar(`(async () => { const saida = [[], []], e = __motor.render.estatisticas, espera = (n) => new Promise((f) => { const k = () => (n-- ? requestAnimationFrame(k) : f()); k(); });
      for (let i = 0; i < 22; i++) { await __arvore.irPara("cenas/" + "ab"[i & 1] + ".cena.json"); await espera(12); saida[i & 1].push([e.programas, e.texturas, e.buffers, e.malhas]); }
      return { saida, erros: __motor.estatisticas.erros, gl: __motor.render.gl.getError() }; })()`);
    // um programa pode ainda estar a compilar quando se conta: compara-se a segunda volta com as últimas
    ve(
      "10 idas e voltas entre cenas do editor (terreno, água, árvores, partículas): os contadores não sobem",
      r.saida.every(
        (l) =>
          l.length === 11 &&
          l[1][0] > 0 &&
          l.slice(2).every((x) => x.every((n, k) => n <= l[1][k])),
      ),
      r.saida.map((l) => `${l[1].join("/")} -> ${l.at(-1).join("/")}`).join("  "),
    );
    ve(
      "e sem erros",
      !r.erros && !r.gl && !g.consola.some((c) => c.tipo === "erro" && !/favicon/.test(c.texto)),
      g.consola
        .filter((c) => c.tipo === "erro")
        .slice(0, 2)
        .map((c) => c.texto)
        .join(" | "),
    );
  } finally {
    await g.fechar();
    await o.fechar?.();
  }
  try {
    rmSync(obra, { recursive: true, force: true });
  } catch {
    /* fica na pasta temporária */
  }
}

// ---------- programas partilhados e libertarMaterial ----------
{
  const r = await prova(`${CONTAS}
    const px = new Uint8Array(1280 * 720 * 4), foto = () => { pinta(2); R.gl.readPixels(0, 0, 1280, 720, R.gl.RGBA, R.gl.UNSIGNED_BYTE, px); let h = 7; for (let k = 0; k < px.length; k += 4) h = (h * 31 + px[k] * 65536 + px[k + 1] * 256 + px[k + 2]) % 2147483647; return h; };
    const meio = (x) => { const o = (360 * 1280 + x) * 4; return [px[o], px[o + 1], px[o + 2]]; };
    R.cortarTapados = false; R.camara.pos = [0, 0, 6]; R.camara.alvo = [0, 0, 0]; R.sol.sombra = false;
    const glsl = "uniform float uAceso; uniform vec3 uLume; uniform sampler2D uMapaMeu; void superficie(inout Superficie s){ s.cor = vec3(0.0); s.brilho = 0.0; s.emissivo = vec3(uAceso, 0.0, 0.0) + uLume + texture(uMapaMeu, vec2(0.5)).rgb * 0.0; }";
    const antes = conta(), im = { width: 4, height: 4, data: new Uint8Array(64).fill(255) }, aceso = R.material({ superficie: glsl, uniforms: { uAceso: 1, uLume: [0, 1, 0], uMapaMeu: R.textura(im) } }), nada = R.material({ superficie: glsl }), geo = R.malha.caixa(1, 1, 1);
    const saida = { um: conta()[0] - antes[0] };
    R.criar(geo, aceso, { pos: [-1.5, 0, 0], sombra: false }); R.criar(geo, nada, { pos: [1.5, 0, 0], sombra: false });
    const h1 = foto(); saida.aceso = meio(420); saida.nada = meio(860);
    // devolver um não estraga o outro; o devolvido volta a servir
    R.libertarMaterial(aceso); foto(); saida.semAceso = [meio(420), meio(860)];
    R.criar(geo, aceso, { pos: [-1.5, 0, 0], sombra: false }); saida.voltou = foto() === h1;
    // varrer com tudo em uso não tira nada; esvaziar e voltar a pôr dá a mesma imagem
    const c1 = conta().join(); saida.varreu = R.libertarSemUso(); saida.igual = conta().join() === c1 && foto() === h1;
    const quadro = { width: 8, height: 8, data: Uint8Array.from({ length: 256 }, (_, k) => (k * 37) % 256) }, lona = R.material({ textura: quadro }), p1 = R.criar(geo, lona, { sombra: false }), h2 = foto(), c2 = conta();
    p1.remover(); foto(); R.libertarSemUso(); saida.saiu = conta().map((n, k) => n - c2[k]); R.criar(geo, lona, { sombra: false }); saida.textura = foto() === h2 && conta().join() === c2.join();
    // duas materiais com a mesma imagem: a textura só sai com o último
    const lona2 = R.material({ textura: quadro }), t0 = conta()[1]; R.criar(geo, lona2, { pos: [0, 2, 0] }); foto(); R.libertarMaterial(lona2); saida.fica = conta()[1] - t0; R.libertarMaterial(lona); saida.sai = conta()[1] - t0;
    return { ...placa, ...saida };`);
  ve("dois materiais com o mesmo código usam um só programa", r.um === 1, r.um);
  ve(
    "o que um material não define fica a zero, mesmo depois do outro",
    r.nada.join() === "0,0,0" && r.aceso[0] > 200 && r.aceso[1] > 200,
    { aceso: r.aceso, nada: r.nada },
  );
  ve(
    "libertarMaterial tira os objetos dele, não mexe nos outros, e o material volta a servir",
    r.semAceso[1].join() === "0,0,0" && r.semAceso[0][0] < 200 && r.voltou,
    r.semAceso,
  );
  ve(
    "libertarSemUso com tudo em uso não muda nada",
    r.igual && Object.values(r.varreu).every((n) => n === 0),
    r.varreu,
  );
  ve("o que foi varrido volta sozinho, com a mesma imagem", r.textura && r.saiu[1] === -1, r.saiu);
  ve(
    "a textura de uma imagem só sai com o último material que a usa",
    r.fica === 0 && r.sai === -1,
    [r.fica, r.sai],
  );
  ve("nenhum desenho perdido", r.perdidos === 0 && !Object.keys(r.erros).length, r.erros);
}
{
  // jogos que já apagavam por conta própria: gl.deleteProgram em _programas, listas partilhadas entre materiais, _programasSombra
  const r = await prova(`${CONTAS}
    const gl = R.gl, geo = R.malha.caixa(1, 1, 1), folha = "void vertice(inout vec3 pos, inout vec3 normal){ pos.x += 0.1 * sin(uTempo); }", contas = [];
    const fica = R.material({ vertice: folha }); R.criar(geo, fica, { pos: [0, 2, 0] }); pinta(3);
    for (let v = 0; v < 10; v++) {
      const ms = Array.from({ length: 4 }, (_, k) => R.material({ cor: "#80808" + k, vertice: folha })), lisos = [R.material({ brilho: 0.1 }), R.material({ brilho: 0.2 })]; lisos[1]._programas = lisos[0]._programas;
      const os = [...ms, ...lisos].map((m, k) => R.criar(geo, m, { pos: [k - 3, 0, 0] })); pinta(3);
      for (const x of os) x.remover();
      for (const m of [...ms, ...lisos]) for (const p of m._programas ?? []) if (p?.p ?? p) gl.deleteProgram(p.p ?? p);
      const S = R._programasSombra, ids = new Set(ms.map((m) => m.id)); S.forEach((p, k) => { const d = /^[-o]t?(\\d+)$/.exec(k); if (d && ids.has(+d[1])) { gl.deleteProgram(p.p); S.delete(k); } });
      pinta(3); R.libertarSemUso(); contas.push(conta());
    }
    return { ...placa, contas, ok: fica._programas.some((p) => p && !p.morto) };`);
  ve(
    "um jogo que apaga programas por conta própria continua certo",
    r.perdidos === 0 &&
      !Object.keys(r.erros).length &&
      r.ok &&
      r.contas.at(-1).join() === r.contas[1].join(),
    `${r.contas[1].join("/")} -> ${r.contas.at(-1).join("/")}  ${JSON.stringify(r.erros)}`,
  );
}

// ---------- nomes do motor e do jogo ----------
{
  const r = await prova(`
    const { declarados } = await import("/motor/gl/nomes.js").catch(() => ({})), sh = await import("/motor/r3d/shaders.js"), px = new Uint8Array(4), saida = { maus: [], quantos: 0, erros: {} };
    // tudo ligado: todos os nomes do motor entram em jogo
    R.qualidade = "alta"; R.sol.longe = 80; R.ar = { cor: "#ffffff", raios: 0, densidade: 1e-6 }; R.agua = { nivel: -50, causticas: 1 }; R.luz({ pos: [0, 50, 0], alcance: 1 }); R.cinema.halo = R.cinema.oclusao = R.cinema.vinheta = 0;
    R.camara.pos = [0, 0, 3]; R.camara.alvo = [0, 0, 0]; R.sol.direcao = [0, 0, -1]; pinta(2);
    const geo = R.malha.caixa(2, 2, 2), le = () => { pinta(2); R.gl.readPixels(640, 360, 1, 1, R.gl.RGBA, R.gl.UNSIGNED_BYTE, px); return [...px]; }, tenta = (nome, op, espera = "verde") => { saida.quantos++; let o, m; try { m = R.material({ nome, ruido: 0.01, contorno: 0.001, translucido: 0.001, normais: { width: 1, height: 1, data: new Uint8Array([128, 128, 255, 255]) }, ...op }); o = R.criar(geo, m); const c = le(); if (!(c[1] > 150 && c[0] < 60 && c[2] < 60)) saida.maus.push([nome, c]); } catch (e) { saida.maus.push([nome, e.message.slice(0, 200)]); } o?.remover(); if (m) R.libertarMaterial?.(m); };
    const VERDE = "s.cor = vec3(0.0); s.brilho = -1.0; s.emissivo = vec3(0.0, X, 0.0) * 3.0;", publicos = ["uTempo", "uCamara", "vUv", "vMundo", "vNormal", "vCor", "Superficie", "main"];
    const D = ["RUIDO", "CONTORNO", "TRANSLUCIDO", "NORMAIS", "LONGE", "LUZES", "CAUSTICAS", "ALTURA"], nomes = declarados ? [...new Set([...declarados(sh.fsMotor(D, "\\n"), D).keys(), ...declarados(sh.vsMotor([], "\\n")).keys()])].filter((n) => !publicos.includes(n)) : ["uAr", "uRuido", "uAgua", "uGrao"];
    for (const n of nomes) tenta(n, { uniforms: { [n]: 1 }, superficie: "uniform float " + n + "; void superficie(inout Superficie s){ " + VERDE.replace("X", n) + " }" });
    saida.nomes = nomes.length;
    // o mesmo nome nos vértices, com outro tipo, e lido nos dois lados
    for (const n of ["uAr", "uGrao", "uCorte", "uOssos", "uRepetir"]) tenta(n + " nos dois lados", { uniforms: { [n]: 1 }, vertice: "uniform float " + n + "; void vertice(inout vec3 pos, inout vec3 normal){ pos *= " + n + "; }", superficie: "uniform float " + n + "; void superficie(inout Superficie s){ " + VERDE.replace("X", n) + " }" });
    tenta("só nos vértices", { cor: "#000000", emissivo: 0, uniforms: { uCorte: 1 }, vertice: "uniform float uCorte; out float vMeu; void vertice(inout vec3 pos, inout vec3 normal){ vMeu = uCorte; }", superficie: "in float vMeu; void superficie(inout Superficie s){ " + VERDE.replace("X", "vMeu") + " }" });
    tenta("passagem vLocal", { vertice: "out vec4 vLocal; void vertice(inout vec3 pos, inout vec3 normal){ vLocal = vec4(1.0); }", superficie: "in vec4 vLocal; void superficie(inout Superficie s){ " + VERDE.replace("X", "vLocal.w") + " }" });
    tenta("função igual", { superficie: "float solEm(vec3 p){ return 1.0; } float redeDeLuz(vec2 p){ return 1.0; } void trocar(){} void superficie(inout Superficie s){ " + VERDE.replace("X", "solEm(vMundo) * redeDeLuz(vUv)") + " }" });
    tenta("função com outros parâmetros", { superficie: "float contribuicao(float a){ return a; } void superficie(inout Superficie s){ " + VERDE.replace("X", "contribuicao(1.0) * min(1.0, 1.0 + solEm(vMundo))") + " }" });
    tenta("macros e constantes", { superficie: "#define n 1.0\\n#define Q_GGX 1.0\\nconst float LUZES = 1.0;\\n/* uniform float uCamara; */ // uniform float vUv;\\nvoid superficie(inout Superficie s){ " + VERDE.replace("X", "n * Q_GGX * LUZES") + " }" });
    tenta("estrutura", { superficie: "struct Frame { float x; }; void superficie(inout Superficie s){ Frame uAgua = Frame(1.0); " + VERDE.replace("X", "uAgua.x") + " }" });
    tenta("shader completo", { uniforms: { uAr: 1, uSondaO: 1 }, vertice: "#include <motor>\\nuniform float uAr; out float vX; void main(){ vec3 m, k; objeto(m, k); vX = uAr; gl_Position = uVP * vec4(m, 1.0); }", fragmento: "#include <motor>\\nuniform float uSondaO; in float vX; out vec4 cor_; void main(){ cor_ = vec4(0.0, uSondaO * vX * 3.0, 0.0, 1.0); }" });
    // o valor do motor continua a chegar ao motor: o corte de alfa não muda com o uCorte do jogo
    for (const n of publicos) { try { R.material({ nome: "cristal", superficie: (n === "main" ? "void main(){}" : n === "Superficie" ? "struct Superficie { float x; };" : "uniform float " + n + ";") + " void superficie(inout Superficie s){}" }); saida.erros[n] = "não se queixou"; } catch (e) { saida.erros[n] = e.message; } }
    // efeito de ecrã
    R.efeitoUniforms = { saida_: 1 }; R.efeito = "uniform float saida_; vec4 efeito(vec2 uv){ return vec4(0.0, saida_, 0.0, 1.0); }"; try { saida.efeito = le(); } catch (e) { saida.efeito = e.message.slice(0, 200); }
    // 2D
    try { const { Desenho2D } = await import("/motor/r2d/desenho2d.js"), k = c.cloneNode(), d = new Desenho2D(k), m = d.material("uniform float o0; void superficie(inout vec4 cor, inout vec3 normal, vec2 uv){ cor = vec4(0.0, o0, 0.0, 1.0); }", { o0: 1 });
      d.comecar?.(0); d.sprite(d.branco, 0, 0, 50, 50, { material: m, semLuz: true }); d.apresentar(0); d.gl.readPixels(640, 360, 1, 1, d.gl.RGBA, d.gl.UNSIGNED_BYTE, px); saida.dois = [...px]; try { d.material("uniform float uTempo; void superficie(inout vec4 cor, inout vec3 normal, vec2 uv){}"); saida.erro2 = ""; } catch (e) { saida.erro2 = e.message; } } catch (e) { saida.dois = e.message.slice(0, 200); }
    return { ...placa, ...saida, gl: placa.erros };`);
  ve(
    `um jogo pode usar qualquer nome interno do motor (${r.nomes} nomes, ${r.quantos} materiais)`,
    !r.maus.length && r.nomes > 60,
    r.maus.slice(0, 6),
  );
  const semNome = Object.entries(r.erros).filter(
    ([n, e]) => !e.includes(`«${n}» já existe`) || !e.includes("«cristal»"),
  );
  ve(
    "declarar outra vez um nome público dá um erro com o nome e o material",
    !semNome.length,
    semNome.length ? semNome : r.erros.uTempo,
  );
  ve(
    "o mesmo no efeito de ecrã e nos sprites 2D",
    r.efeito[1] > 200 && r.dois[1] > 200 && /uTempo/.test(r.erro2),
    [r.efeito, r.dois, r.erro2],
  );
  ve("nenhum desenho perdido", r.perdidos === 0 && !Object.keys(r.gl).length, r.gl);
}

fechar();
s.close();
console.log(`\n${passou} certos, ${falhou} falhados`);
setTimeout(() => process.exit(falhou ? 1 : 0), 300);
