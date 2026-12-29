// Partículas feitas na placa gráfica: nascem, andam, batem e morrem como as outras.   node testes/testar-particulas-placa.mjs [pasta para as fotos]
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const casa = mkdtempSync(join(tmpdir(), "oficina-placa-"));
const fotos = process.argv[2];
process.env.OFICINA_CASA = join(casa, "casa");
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const P = await import("../programa/nucleo/projetos.mjs");
let certos = 0;
let falhados = 0;
const ve = (nome, ok, extra) => {
  ok ? certos++ : falhados++;
  console.log(
    (ok ? "  certo  " : "FALHOU   ") +
      nome +
      (ok ? "" : "  " + JSON.stringify(extra)?.slice(0, 700)),
  );
};
const s = await criarServidor({ porta: 0 });
const pasta = join(casa, "Q");
const p = P.criar({ pasta, nome: "Q", tipo: "jogo" });
const N = (tipo, nome, props = {}, filhos = []) => ({ tipo, nome, props, filhos });
const cena = (nome, props, qualidade = "normal", mais = []) =>
  writeFileSync(
    join(pasta, `cenas/${nome}.cena.json`),
    JSON.stringify({
      formato: 1,
      raiz: N("No3D", "R", {}, [
        N("Ambiente", "Ar", { qualidade }),
        N("Sol", "Sol", { rot: [-50, 35, 0] }),
        N("Camara", "Cam", { pos: [0, 5, 12], rot: [-18, 0, 0], ativa: true }),
        N("Malha", "Chao", { pos: [0, -0.5, 0], tamanho: [30, 1, 30], cor: "#59634f" }),
        ...mais,
        N("Particulas", "Po", {
          imagem: "brilho",
          naPlaca: true,
          quantas: 20000,
          pos: [0, 4, 0],
          abertura: 0,
          velocidade: [0, 0],
          atrito: 0,
          gravidade: -9.8,
          vida: [1.5, 1.5],
          tamanho: [0.05, 0.05],
          emissor: "caixa",
          caixa: [6, 0, 6],
          ...props,
        }),
      ]),
    }),
  );
// lê da placa o que lá está
const LER =
  "globalThis.O = (n) => __arvore.cena.obter(n), globalThis.E = () => O('Po').po.e, globalThis.lePo = () => { const gl = __motor.render.gl, e = E(), d = new Float32Array(e.max * 8); gl.bindBuffer(gl.ARRAY_BUFFER, e.buffers[e.lado]); gl.getBufferSubData(gl.ARRAY_BUFFER, 0, d); gl.bindBuffer(gl.ARRAY_BUFFER, null); const l = []; for (let i = 0; i < d.length; i += 8) if (d[i + 3] > 0) l.push([d[i], d[i + 1], d[i + 2], d[i + 3], d[i + 4], d[i + 5], d[i + 6], d[i + 7]]); return l; }, 0";
// onde estão as partículas que saltam: no chão, atrás da mesa e no tampo
const MEDIR_SALTA =
  "(() => { const l = lePo().filter((q) => Math.abs(q[0]) < 2.9 && Math.abs(q[2]) < 2.9), fora = l.filter((q) => Math.abs(q[0]) > 1.3 || Math.abs(q[2]) > 1.3), escondida = (q) => q[2] < -0.9 && Math.abs(q[0]) < 1.5, tras = fora.filter(escondida), aVista = fora.filter((q) => !escondida(q)), mesa = l.filter((q) => Math.abs(q[0]) < 0.8 && Math.abs(q[2]) < 0.8); return { n: l.length, abaixo: aVista.filter((q) => q[1] < -0.35).length / aVista.length, atras: tras.filter((q) => q[1] < -0.35).length / tras.length, quantasAtras: tras.length, sobem: l.filter((q) => q[5] > 0.5).length / l.length, naMesa: mesa.filter((q) => q[1] > 1.35).length / mesa.length }; })()";
const abre = async (nome) => {
  const w = await abrir(`${s.enderecoDoJogo(p)}index.html?cena=cenas/${nome}.cena.json`, {
    largura: 960,
    altura: 600,
  });
  await w.ate("window.__motor?.tempo > 0.2 && !!__arvore.cena", 20000);
  await w.avaliar(LER);
  return w;
};
const limpo = async (w, q) => {
  const e = w.consola.filter((x) => x.tipo !== "info" && !/favicon/.test(x.texto));
  ve(`${q}: sem erros nem avisos`, !e.length, e.slice(0, 3));
  ve(`${q}: sem erros da placa`, (await w.avaliar("__motor.render.gl.getError()")) === 0);
};
cena("cai", {});
cena("salta", { bate: "salta", salta: 0.6, vida: [3, 3] }, "normal", [
  N("Malha", "Mesa", { pos: [0, 1, 0], tamanho: [2, 1, 2], cor: "#a06a35" }),
]);
cena("morre", { bate: "morre", vida: [3, 3] });
cena("para", { bate: "para", vida: [3, 3] });
cena("baixa", { bate: "salta" }, "baixa");
cena("milhao", {
  quantas: 1000000,
  vida: [3, 5],
  turbulencia: 1,
  gravidade: 0,
  atrito: 1,
  caixa: [20, 8, 20],
  jaCheio: true,
  tamanho: [0.02, 0.04],
  soma: 1,
  cor1: "#6fd0ff",
  cor2: "#ff8ad0",
});
cena("rebenta", {
  ligado: false,
  vida: [2, 2],
  velocidade: [3, 3],
  abertura: 360,
  gravidade: 0,
  emissor: "esfera",
  raio: 0,
});
try {
  let w = await abre("cai");
  await pausa(2600);
  const r = await w.avaliar(
    "(() => { const l = lePo(); let mau = 0; for (const q of l) { const t = 1.5 - q[3]; mau = Math.max(mau, Math.abs(q[1] - (4 - 4.9 * t * t)), Math.abs(q[5] + 9.8 * t) / 3); } return { n: l.length, mau, x: Math.max(...l.map((q) => Math.abs(q[0]))), sementes: new Set(l.map((q) => q[7])).size, fps: __motor.estatisticas.fps }; })()",
  );
  ve("estão vivas quase todas as pedidas", r.n > 18500 && r.n <= 20000, r);
  ve("caem como manda a gravidade (menos de 20 cm em 11 m)", r.mau < 0.2, r);
  ve("nascem dentro da caixa", r.x <= 3.001 && r.x > 2.9, r);
  ve("cada uma tem a sua sorte", r.sementes > r.n * 0.99, r);
  await limpo(w, "cai");
  await w.fechar();
  w = await abre("salta");
  await pausa(3000);
  const q = await w.avaliar(MEDIR_SALTA);
  if (fotos) writeFileSync(join(fotos, "placa-salta.png"), await w.imagem());
  console.log("  ", JSON.stringify(q));
  ve(
    "onde a câmara vê, batem no chão e saltam (menos de 2 % passam)",
    q.abaixo < 0.02 && q.sobem > 0.1,
    q,
  );
  ve("e no tampo da mesa", q.naMesa > 0.97, q);
  await limpo(w, "salta");
  await w.fechar();
  // com o ecrã lento cada passo é comprido: uma gota a 7 m/s anda 25 cm de uma vez
  w = await abre("salta");
  await w.avaliar(
    "void requestAnimationFrame(function pesar() { const t = performance.now(); " +
      "while (performance.now() - t < 35); requestAnimationFrame(pesar); })",
  );
  await pausa(3000);
  const lento = await w.avaliar(MEDIR_SALTA);
  console.log("   com o ecrã lento", JSON.stringify(lento));
  ve("com poucas imagens por segundo também batem no chão", lento.abaixo < 0.02, lento);
  ve("e não atravessam o tampo da mesa", lento.naMesa > 0.97, lento);
  await w.fechar();
  w = await abre("morre");
  await pausa(2600);
  const m = await w.avaliar(
    "(() => { const l = lePo(); return [l.length, l.filter((q) => q[1] < -0.3).length]; })()",
  );
  ve("«morre»: acabam ao tocar no chão", m[0] > 4000 && m[0] < 9000 && m[1] < m[0] * 0.02, m);
  await limpo(w, "morre");
  await w.fechar();
  w = await abre("para");
  await pausa(3000);
  const a = await w.avaliar(
    "(() => { const l = lePo(); return [l.length, l.filter((q) => q[1] < 0.15 && q[1] > -0.2).length, l.filter((q) => q[1] < -0.3).length]; })()",
  );
  ve("«para»: ficam pousadas", a[1] > a[0] * 0.5 && a[2] < a[0] * 0.02, a);
  await limpo(w, "para");
  await w.fechar();
  w = await abre("baixa");
  await pausa(1500);
  ve("com qualidade baixa caem na mesma, sem bater", (await w.avaliar("lePo().length")) > 5000);
  await limpo(w, "baixa");
  await w.fechar();
  w = await abre("rebenta");
  ve("desligado, não nasce nenhuma", (await w.avaliar("lePo().length")) === 0);
  await w.avaliar("void (O('Po').rebentar(500), O('Po').rebentar(300, [5, 1, 0]))");
  await pausa(500);
  const b = await w.avaliar(
    "(() => { const l = lePo(), t = 2 - l[0]?.[3]; return [l.length, l.filter((q) => Math.abs(Math.hypot(q[0] - 5, q[1] - 1, q[2]) - 3 * (2 - q[3])) < 0.05).length, l.filter((q) => Math.abs(Math.hypot(q[0], q[1] - 4, q[2]) - 3 * (2 - q[3])) < 0.05).length]; })()",
  );
  ve(
    "rebentar: 500 aqui e 300 ali, a 3 m/s para todos os lados",
    b[0] === 800 && b[1] >= 300 && b[2] >= 500,
    b,
  );
  await limpo(w, "rebenta");
  await w.fechar();
  w = await abre("milhao");
  await w.avaliar("void (__motor.limiteFps = 0)"); // aqui mede-se o que a placa aguenta
  await pausa(3500);
  const M = await w.avaliar(
    "({ fps: __motor.estatisticas.fps, cpu: __motor.estatisticas.msCpu, n: lePo().length, mem: __motor.render._memoria.total() })",
  );
  console.log("   um milhão:", JSON.stringify(M));
  if (fotos) writeFileSync(join(fotos, "placa-milhao.png"), await w.imagem());
  ve("um milhão, a mais de 60 fps", M.fps > 60 && M.n > 900000, M);
  await w.avaliar("void O('Po').libertar()");
  await pausa(300);
  const m2 = await w.avaliar("__motor.render._memoria.total()");
  ve("tirar o nó devolve a memória (64 MB)", M.mem - m2 > 60e6, [M.mem, m2]);
  await limpo(w, "milhão");
  await w.fechar();
} finally {
  fechar();
  await s.fechar?.();
  await pausa(600);
  try {
    rmSync(casa, { recursive: true, force: true });
  } catch {
    /* o Windows ainda o tem aberto */
  }
}
console.log(`\n${certos} certos, ${falhados} falhados`);
process.exit(falhados ? 1 : 0);
