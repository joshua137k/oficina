// O corte do que está atrás de paredes: para cada posição da câmara, a imagem tem de ser igual, píxel a píxel, com o corte ligado e desligado.
//   node testes/testar-tapados.mjs [pasta para as imagens]
import http from "node:http";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
const { abrir, fechar } = await import("../programa/nucleo/ver.mjs");
const MOTOR = fileURLToPath(new URL("../motores/GameEngine/", import.meta.url));
const fotos = process.argv[2] ?? null;
const T = { ".js": "text/javascript", ".wasm": "application/wasm" };
const s = http
  .createServer((r, a) => {
    const u = r.url.split("?")[0];
    if (u === "/") {
      a.writeHead(200, { "content-type": "text/html" });
      return a.end("<!doctype html><body style='margin:0'><canvas width=1280 height=720></canvas>");
    }
    const f = join(MOTOR, u);
    if (!existsSync(f)) {
      a.writeHead(404);
      return a.end();
    }
    a.writeHead(200, { "content-type": T[extname(f)] ?? "application/octet-stream" });
    a.end(readFileSync(f));
  })
  .listen(0, "127.0.0.1");
await new Promise((r) => s.on("listening", r));
const p = await abrir(`http://127.0.0.1:${s.address().port}/`);
let passou = 0;
let falhou = 0;
const ve = (nome, ok, extra = "") => {
  ok ? passou++ : falhou++;
  console.log(
    `${ok ? "  certo" : "FALHOU "}  ${nome}${extra === "" ? "" : "  " + (typeof extra === "string" ? extra : JSON.stringify(extra))}`,
  );
};
const cenas = {
  "parede à frente de mil objetos": {
    espera: 0.6,
    cena: `
    R.criar(R.malha.caixa(40, 8, 0.5), R.material({ cor: "#a08060" }), { pos: [0, 4, 0] });
    const b = R.malha.esfera(0.4, 20), m = R.material({ cor: "#ffffff" });
    for (let i = 0; i < 1000; i++) R.criar(b, m, { pos: [-14 + (i % 40) * 0.7, 0.5 + (i % 5) * 1.1, -3 - Math.floor(i / 40) * 0.8], cor: ["#d04040", "#40a040", "#4060d0"][i % 3] });
    const anda = Array.from({ length: 12 }, () => R.criar(R.malha.cilindro(0.3, 1, 40), R.material({ cor: "#ffd040" }), {}));
    return { mexer: (k) => anda.forEach((o, i) => o.pos(-16 + i * 3 + Math.sin(k * 0.2 + i) * 3, 1, -2 + Math.cos(k * 0.3 + i) * 4)), camara: (k) => [[-24 + k * 0.8, 2 + Math.sin(k * 0.21) * 1.5, 16 - Math.abs(30 - k) * 0.1], [-6 + k * 0.2, 3, 0]] };`,
  },
  "salas com portas e frestas": {
    espera: 0.35,
    cena: `
    const c = R.malha.caixa(1, 1, 1), m = R.material({ cor: "#b0a090" }), muro = (x, z, l, a, p, y = 0) => R.criar(c, m, { pos: [x, y + a / 2, z], escala: [l, a, p] });
    muro(0, 0, 80, 0.2, 80, -0.2);
    for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) { muro(i * 8 - 2.6, j * 8, 2.8, 4, 0.3); muro(i * 8 + 2.6, j * 8, 2.8, 4, 0.3); muro(i * 8, j * 8, 2.4, 1.6, 0.3, 2.4); muro(i * 8 + 4, j * 8 + 2.3, 0.3, 4, 3.35); muro(i * 8 + 4, j * 8 + 5.85, 0.3, 4, 3.6); }
    const e = R.malha.esfera(0.35, 24), n = R.material({ cor: "#ffffff" }); let q = 7; const s = () => (q = (q * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 1500; i++) R.criar(e, n, { pos: [s() * 70 - 35, 0.35 + s() * 3, s() * 70 - 35], cor: ["#d04040", "#40a040", "#4060d0", "#e0b030"][i % 4] });
    return { camara: (k) => { const a = k * 0.13, x = 4 * Math.sin(k * 0.05), z = 30 - k; return [[x, 1.7, z], [x + Math.sin(a) * 5, 1.6, z - Math.cos(a) * 5]]; } };`,
  },
  "montes à frente da mata": {
    espera: 0.95,
    cena: `
    const { criarTerreno } = await import("/motor/extras/terreno.js"), t = criarTerreno({ tamanho: 300, divisoes: 150, altura: 26, escala: 60, ilha: false, semente: 5 });
    R.criar(t.malha, R.material({ brilho: 0 }));
    const f = R.lod([{ malha: R.malha.cilindro(1, 3, 40, 0), ate: 30 }, { malha: R.malha.cilindro(1, 3, 8, 0), ate: Infinity }]), m = R.material({ cor: "#2f7a3a" });
    for (const [x, y, z] of t.pontos(2500, { minAltura: -99, maxInclinacao: 1, distancia: 2 })) R.criar(f, m, { pos: [x, y + 1.5, z] });
    return { camara: (k) => { const a = k * 0.05, x = Math.sin(a) * 60, z = Math.cos(a) * 60; return [[x, t.alturaEm(x, z) + 2, z], [Math.sin(a + 1.2) * 90, t.alturaEm(x, z) + 1, Math.cos(a + 1.2) * 90]]; } };`,
  },
  "multidão que não pára": {
    espera: 0.35,
    cena: `
    R.criar(R.malha.caixa(20, 6, 0.4), R.material({ cor: "#a08060" }), { pos: [0, 3, 0] });
    const g = R.malha.esfera(0.5, 16), m = R.material({ cor: "#ffffff" }), l = Array.from({ length: 1200 }, (_, i) => R.criar(g, m, { cor: ["#d04040", "#40a040", "#4060d0"][i % 3], escala: [0.6, 1.4, 0.6] }));
    return { mexer: (k) => l.forEach((o, i) => { const a = i * 2.4 + k * 0.02, d = 3 + (i % 40); o.pos(Math.sin(a) * d, 0.7, Math.cos(a) * d).rodar(0, a, 0.3); }), camara: (k) => [[-6 + k * 0.2, 2, 8], [k * 0.1 - 3, 2, 0]] };`,
  },
  "detalhe com troca suave": {
    espera: 0.5,
    suave: true,
    cena: `
    R.lodSuave = 0.3; R.criar(R.malha.caixa(30, 6, 0.4), R.material({ cor: "#a08060" }), { pos: [0, 3, 0] });
    const f = R.lod([{ malha: R.malha.esfera(0.5, 40), ate: 14 }, { malha: R.malha.esfera(0.5, 10), ate: Infinity }]), m = R.material({ cor: "#60a0d0" });
    for (let i = 0; i < 900; i++) R.criar(f, m, { pos: [-13 + (i % 30) * 0.9, 0.6 + (i % 4), -3 - Math.floor(i / 30)] });
    return { camara: (k) => [[-20 + k * 0.6, 2, 13], [-4 + k * 0.1, 2, 0]] };`,
  },
};
for (const [nome, { cena, espera, suave }] of Object.entries(cenas)) {
  const r = await p
    .avaliar(
      `(async () => {
    const { Desenho3D } = await import("/motor/r3d/desenho3d.js"), malhas = await import("/motor/r3d/malhas.js"), velho = document.querySelector("canvas"), c = velho.cloneNode(); velho.replaceWith(c);
    const R = new Desenho3D(c); R.malha ??= malhas; R.qualidade = "normal"; R.sol.area = 60; const cena = await (async () => { ${cena} })(), gl = R.gl, saida = { tri: [0, 0], tapados: 0, diferentes: [], js: [[], []] };
    const pinta = (liga, dt) => { R.cortarTapados = liga; R._paredesEspera = 0; const t = performance.now(); R.comecar(1); R.apresentar(dt); const j = performance.now() - t; const px = new Uint8Array(1280 * 720 * 4); gl.readPixels(0, 0, 1280, 720, gl.RGBA, gl.UNSIGNED_BYTE, px); return [px, R.estatisticas.trianguloImagem, j]; };
    R.camara.fov = 60; R.camara.longe = 400;
    for (let i = 0; i < 12; i++) { const [a, b] = cena.camara(0); R.camara.pos = a; R.camara.alvo = b; pinta(false, 1); }
    for (let k = 0; k < 60; k++) {
      const [a, b] = cena.camara(k); R.camara.pos = a; R.camara.alvo = b; cena.mexer?.(k);
      // com troca suave, as trocas a meio acabam antes de comparar
      const acaba = ${!!suave} ? () => { for (let i = 0; i < 12; i++) R.apresentar(1); } : () => {};
      R.cortarTapados = false; acaba(); const [x, tx, jx] = pinta(false, 0); R.cortarTapados = true; acaba(); pinta(true, 0); pinta(true, 0); pinta(true, 0); const [y, ty, jy] = pinta(true, 0);
      const dif = (a, b) => { let d = 0; for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) d++; return d; }, d = dif(x, y);
      // de quem é a culpa: a mesma imagem outra vez, sem corte e com corte. Se alguma não se repete, o problema não é (só) o corte
      if (d) { const [y2] = pinta(true, 0); R.cortarTapados = false; acaba(); saida.diferentes.push({ imagem: k, pixeis: d, semCorteNaoRepete: dif(x, pinta(false, 0)[0]), comCorteNaoRepete: dif(y, y2) }); }
      saida.tri[0] += tx / 60; saida.tri[1] += ty / 60; saida.tapados += R.estatisticas.tapados / 60; saida.js[0].push(jx); saida.js[1].push(jy);
      if (k === 20) window.__foto = c.toDataURL("image/png");
    }
    saida.js = saida.js.map((l) => +l.sort((a, b) => a - b)[30].toFixed(2)); saida.erro = gl.getError(); return saida;
  })()`,
    )
    .catch((e) => ({ erro: e.message }));
  if (!r.tri) {
    ve(nome, false, r);
    continue;
  }
  const resta = r.tri[1] / r.tri[0];
  ve(
    `${nome}: 60 imagens iguais`,
    !r.diferentes.length && !r.erro,
    r.diferentes.length ? r.diferentes : "",
  );
  ve(
    `${nome}: corta`,
    resta < espera,
    `${Math.round(r.tri[0]).toLocaleString("pt")} → ${Math.round(r.tri[1]).toLocaleString("pt")} triângulos, ${Math.round(r.tapados)} tapados, js ${r.js[0]} → ${r.js[1]} ms`,
  );
  if (fotos)
    writeFileSync(
      join(fotos, `tapados-${nome.replaceAll(" ", "-")}.png`),
      Buffer.from((await p.avaliar("__foto")).split(",")[1], "base64"),
    );
}
const maus = p.consola.filter((c) => c.tipo === "erro" && !c.texto.includes("favicon"));
ve("consola sem erros", !maus.length, maus.length ? maus.slice(0, 3) : "");
await p.fechar();
fechar();
s.close();
console.log(`\n${passou} certos, ${falhou} falhados`);
setTimeout(() => process.exit(falhou ? 1 : 0), 300);
