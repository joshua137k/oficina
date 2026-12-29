// Contas na placa gráfica (WebGPU) e o nó Multidao: as mesmas regras na placa e no processador.
// Corre: node testes/testar-multidao.mjs [pasta para as fotos ou -] [contas | luta | porta | processador | iguais | mistura | editor | mil]   (sem parte: todas)
import { PROJETOS } from "../programa/nucleo/pasta-projetos.mjs";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const casa = mkdtempSync(join(tmpdir(), "oficina-multidao-"));
const fotos = process.argv[2] === "-" ? null : process.argv[2];
const parte = (n) => !process.argv[3] || process.argv[3] === n;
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
const pasta = join(casa, "Horda");
try {
  const p = P.criar({ pasta, nome: "Horda", tipo: "jogo" });
  const N = (tipo, nome, props = {}, filhos = []) => ({ tipo, nome, props, filhos });
  copyFileSync(join(PROJETOS, "Ilha3D/recursos/robot.glb"), join(pasta, "recursos/robo2.glb"));
  const jogador = (pos) => ({
    ...N("Personagem", "Eu", { pos, vida: 100000 }),
    grupos: ["jogador"],
  });
  const muro = (nome, pos, tamanho) =>
    N("CorpoFixo", nome, { pos, tamanho }, [N("Malha", "Vista", { tamanho })]);
  const cena = (nome, filhos) =>
    writeFileSync(
      join(pasta, `cenas/${nome}.cena.json`),
      JSON.stringify({
        formato: 1,
        raiz: N("No3D", "Raiz", {}, [
          N("Ambiente", "Ar"),
          N("Sol", "Sol", { rot: [-50, 35, 0] }),
          N("Camara", "Cam", { pos: [0, 26, 30], rot: [-42, 0, 0], ativa: true }),
          N("CorpoFixo", "Chao", { pos: [0, -0.5, 0], tamanho: [120, 1, 120] }, [
            N("Malha", "Vista", { tamanho: [120, 1, 120], cor: "#59634f" }),
          ]),
          ...filhos,
        ]),
      }),
    );
  const M = (props) =>
    N("Multidao", "Horda", {
      quantos: 60,
      maximo: 200,
      area: [10, 10],
      pos: [0, 0, -20],
      ...props,
    });
  // uma parede com uma porta de 3 m, fora do caminho a direito
  cena("porta", [
    jogador([0, 0.1, 14]),
    muro("Esq", [-13, 1.5, 0], [34, 3, 1]),
    muro("Dir", [20, 1.5, 0], [26, 3, 1]),
    N("Navegacao", "Nav", { tamanho: [60, 8, 60] }),
    M({ dano: 0 }),
  ]);
  cena("luta", [
    jogador([0, 0.1, 0]),
    M({
      quantos: 24,
      area: [8, 8],
      pos: [0, 0, -8],
      ficheiro: "recursos/robo2.glb",
      altura: 1.6,
      vida: 20,
      dano: 7,
      desaparece: 1,
    }),
  ]);
  cena("mil", [
    jogador([0, 0.1, 0]),
    M({
      quantos: 1000,
      maximo: 1000,
      area: [90, 90],
      pos: [0, 0, 0],
      ficheiro: "recursos/robo2.glb",
      dano: 0,
      velocidade: [1.5, 2.5],
    }),
  ]);
  const G =
    "globalThis.O = (n) => { let r = null; (function v(k) { if (k.nome === n) r ??= k; k.filhos.forEach(v); })(__arvore.raiz); return r; }, globalThis.jogo = __motor, globalThis.H = O('Horda'), globalThis.J = O('Eu'), 0";
  const abre = async (nome) => {
    const w = await abrir(`${s.enderecoDoJogo(p)}index.html?cena=cenas/${nome}.cena.json`, {
      largura: 1280,
      altura: 720,
    });
    await w.ate("window.__motor?.tempo > 0.2 && !!__arvore.cena", 30000);
    await w.avaliar(G);
    await w.ate("!!H._cheia", 20000);
    return w;
  };
  const limpo = async (w, q) => {
    const e = w.consola.filter((x) => x.tipo !== "info" && !/favicon/.test(x.texto));
    ve(`${q}: sem erros nem avisos na consola`, !e.length, e.slice(0, 3));
  };

  let w = await abre("luta");
  const js = (c) => w.avaliar(c);
  console.log("\nContas na placa");
  const placa = await js(
    "jogo.calculo().then((g) => { globalThis.g = g; return g?.nome ?? null; })",
  );
  console.log("  placa:", placa);
  if (!placa) console.log("  este PC não tem WebGPU: só se testa o caminho do processador");
  else if (parte("contas")) {
    ve(
      "uma conta soma 1000 números certos",
      (await js(
        `(async () => { const a = g.lista("f32", 1000, Array.from({ length: 1000 }, (_, i) => i)), b = g.lista("f32", 1000); const c = await g.conta({ nome: "somar", listas: { a, b }, valores: { k: "f32", d: "vec3f", n: "i32" }, codigo: "fn cada(i: u32) { b[i] = a[i] * v.k + v.d.z + f32(v.n); }" }); c.correr(1000, { k: 2, d: [9, 9, 5], n: -3 }); const r = await b.ler(); globalThis.c = c; globalThis.a = a; globalThis.b = b; return r.every((x, i) => x === i * 2 + 2) || [...r.slice(0, 5)]; })()`,
      )) === true,
    );
    ve(
      "cada pedido leva os seus valores, e correm por ordem",
      (await js(
        `(async () => { a.escrever([1, 1, 1]); c.correr(3, { k: 1, d: [0, 0, 0], n: 0 }); c.correr(3, { k: 10 }, { a: b, b: a }); const r = await a.ler(null, 4); return JSON.stringify([...r]); })()`,
      )) === "[10,10,10,3]",
      await js("a.ler(null, 4).then((r) => [...r])"),
    );
    ve(
      "mais elementos do que cabem numa direção de grupos",
      await js(
        `(async () => { const n = 5000001, l = g.lista("u32", n), q = await g.conta({ listas: { l }, codigo: "fn cada(i: u32) { l[i] = i + 1u; }" }); q.correr(n); const r = await l.ler(); l.remover(); return r[0] === 1 && r[4194304] === 4194305 && r[n - 1] === n; })()`,
      ),
    );
    ve(
      "um erro no código diz a linha",
      /linha 2.*\n.*nada\(/s.test(
        await js(
          `g.conta({ nome: "má", listas: { a }, codigo: "fn cada(i: u32) {\\n  a[i] = nada(i);\\n}" }).then(() => "passou", (e) => e.message)`,
        ),
      ),
      await js(
        `g.conta({ nome: "má", listas: { a }, codigo: "fn cada(i: u32) {\\n  a[i] = nada(i);\\n}" }).then(() => "passou", (e) => e.message)`,
      ),
    );
    ve(
      "um valor que não existe diz os que há",
      /não tem o valor «z».*k, d, n/.test(
        await js("(() => { try { c.correr(1, { z: 1 }); } catch (e) { return e.message; } })()"),
      ),
    );
  }

  if (parte("luta")) {
    console.log("\nLuta");
    await w.ate("H.naPlaca", 6000).catch(() => {});
    ve("a multidão passou para a placa", (await js("H.naPlaca")) === !!placa);
    ve(
      "nasceram todos, com os pés no chão",
      await js(
        "H.vivos === 24 && [...Array(24).keys()].every((i) => Math.abs(H.ondeEsta(i)[1]) < 0.05)",
      ),
      await js("[H.vivos, H.ondeEsta(0)]"),
    );
    await js("globalThis.v0 = J.vida, globalThis.quantos = [], 0");
    ve(
      "chegam ao jogador e atacam",
      await w.ate("J.vida < v0 - 20", 12000).then(
        () => true,
        () => false,
      ),
      await js("[J.vida, H.ondeEsta(0), H.enxame.passos, H.enxame.lidos]"),
    );
    ve("nunca mais de quatro ao mesmo tempo", await js("H._atacam <= 4 && H._atacam >= 0"));
    await pausa(800);
    const junto = await js(
      "(() => { let m = 9, eu = 9; const p = [...Array(24).keys()].map((i) => H.ondeEsta(i)); for (let a = 0; a < 24; a++) { eu = Math.min(eu, Math.hypot(p[a][0] - J.mundo[0], p[a][2] - J.mundo[2])); for (let b = 0; b < a; b++) m = Math.min(m, Math.hypot(p[a][0] - p[b][0], p[a][2] - p[b][2])); } return [m, eu]; })()",
    );
    ve("não se atravessam uns aos outros nem ao jogador", junto[0] > 0.5 && junto[1] > 0.55, junto);
    if (fotos) writeFileSync(join(fotos, "multidao-luta.png"), await w.imagem());
    ve(
      "o raio de um tiro acerta no primeiro",
      (await js(
        "(() => { const i = H.maisPerto(J.mundo), p = H.ondeEsta(i), o = [p[0], 0.8, p[2] + 6], q = H.raioEm([p[0], 9, p[2]], [0, -1, 0]); return q?.i === i && Math.abs(q.distancia - 7.4) < 0.3 ? true : [i, q]; })()",
      )) === true,
    );
    await js(
      "globalThis.i0 = H.maisPerto(J.mundo), globalThis.p0 = H.ondeEsta(i0), H.levar(i0, 5, { de: J, empurrao: 12 }), 0",
    );
    // espera pelo empurrão em vez de um tempo fixo: com o PC ocupado, o jogo anda mais devagar
    ve(
      "levar tira vida e empurra para longe",
      await w.ate(
        "H.vidas[i0] === 15 && Math.hypot(H.ondeEsta(i0)[0] - J.mundo[0], H.ondeEsta(i0)[2] - J.mundo[2]) > Math.hypot(p0[0] - J.mundo[0], p0[2] - J.mundo[2]) + 0.5",
        2000,
      ),
      await js("[H.vidas[i0], p0, H.ondeEsta(i0)]"),
    );
    const antes = await js("H.vivos");
    const n = await js("H.explodir(J.mundo, 6, 100, { empurrao: 10 })");
    ve("uma explosão mata os que apanha", n > 3 && (await js("H.vivos")) === antes - n, [antes, n]);
    await pausa(1500);
    ve(
      "e os mortos desaparecem e dão lugar a outros",
      await js(
        "H.estado.filter((e) => e === 2).length === 0 && H.juntar(5, 0, 5) >= 0 && H._livres.length > 0",
      ),
      await js("[[...H.estado], H._livres.length]"),
    );
  }
  await limpo(w, "luta");
  await w.fechar();

  console.log("\nPela porta");
  for (const modo of placa ? ["placa", "processador"] : ["processador"]) {
    if (!parte(modo === "placa" ? "porta" : modo)) continue;
    w = await abre("porta");
    if (modo === "processador")
      await w.avaliar("(H.enxame.remover(), H.enxame.removido = true, 0)");
    else await w.ate("H.naPlaca", 6000);
    await w.avaliar(
      "globalThis.passou = [], globalThis.antes = [], setInterval(() => { for (let i = 0; i < H.n; i++) { const p = H.ondeEsta(i), a = antes[i]; if (a && a[2] < 0 && p[2] >= 0) passou.push(p[0]); antes[i] = p; } }, 30), 0",
    );
    const chegou = await w.ate("passou.length >= 55", 26000).then(
      () => true,
      () => false,
    );
    const r = await w.avaliar(
      "({ n: passou.length, min: Math.min(...passou), max: Math.max(...passou), naPlaca: H.naPlaca })",
    );
    if (fotos) writeFileSync(join(fotos, `multidao-porta-${modo}.png`), await w.imagem());
    ve(
      `${modo}: passam todos pela porta (x de 4 a 7), nenhum pela parede`,
      chegou && r.min > 3.8 && r.max < 7.2 && r.naPlaca === (modo === "placa"),
      r,
    );
    await limpo(w, modo);
    await w.fechar();
  }

  if (parte("mistura")) {
    console.log("\nPassar de uma animação para outra");
    w = await abre("luta");
    await w.ate("H.vivos > 0", 20000);
    await pausa(500);
    // à mão: uma só cópia, com a pose A, a pose B e a meio das duas
    const q = await w.avaliar(`(async () => {
      const { Copias } = await import("./motor/r3d/gravada.js"), r = jogo.render, g = H.gravacao, C = new Copias(r, g, 4), [a, b] = [g.linha(H._clip.andar, 0.1), g.linha(H._clip.andar, H._clip.andar.duracao * 0.6)], cor = [1, 1, 1], gl = r.gl, foto = async (...x) => { C.limpar(); C.por(0, 60, 0, x[0], 0, 1, 1, cor, 0, x[1], x[2]); C.pronto(); await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); r.desenhar?.(); };
      return { a, b, t: (await foto(b, a, 0.5), [...C.t.slice(0, 8)]) , erro: gl.getError(), fim: (C.remover(), true) }; })()`);
    ve(
      "a cópia leva a pose nova, a antiga e o peso",
      q.t[3] === Math.fround(q.b) && q.t[4] === Math.fround(q.a) && q.t[6] === 0.5 && q.erro === 0,
      q,
    );
    const v =
      await w.avaliar(`(async () => { const vistos = [], h = H, por = h._longe.por; let maior = 0, trocas = 0, antes = new Map(); const espia = (C) => { const p = C.por; C.por = function (...a) { const peso = a[10] ?? 0; vistos.push(peso); return p.apply(this, a); }; return () => { delete C.por; }; };
      const largar = [h._longe, h._perto].filter(Boolean).map(espia); for (let i = 0; i < h.n; i++) h.levar(i, 0.001); await new Promise((ok) => setTimeout(ok, 700)); largar.forEach((f) => f()); const meio = vistos.filter((x) => x > 0 && x < 1).length; h.mistura = 0; await new Promise((ok) => setTimeout(ok, 300)); const l2 = [h._longe, h._perto].filter(Boolean).map(espia); vistos.length = 0; for (let i = 0; i < h.n; i++) h.levar(i, 0.001); await new Promise((ok) => setTimeout(ok, 400)); l2.forEach((f) => f()); return { meio, max: Math.max(...vistos), semMistura: vistos.filter((x) => x > 0).length, nan: vistos.some(Number.isNaN) }; })()`);
    ve(
      "em jogo há poses a meio, e com mistura 0 não há nenhuma",
      v.meio > 20 && v.semMistura === 0 && !v.nan,
      v,
    );
    await limpo(w, "mistura");
    await w.fechar();
  }

  if (placa && parte("iguais")) {
    console.log("\nA placa e o processador dão o mesmo");
    w = await abre("luta");
    const dif = await w.avaliar(`(async () => {
      const { Enxame } = await import("./motor/gpu/enxame.js"), a = new Enxame(300, 0.4), b = new Enxame(300, 0.4), g = await jogo.calculo(); let x = 7; const r = () => (x = (x * 16807) % 2147483647) / 2147483647;
      for (let i = 0; i < 300; i++) { const p = [r() * 30 - 15, 0, r() * 30 - 15]; for (const e of [a, b]) { e.por(i, ...p, 0.4, i); e.mandar(i, 1 + (i % 3), 1); } }
      const D = new Float32Array(40 * 40 * 4); for (let i = 0; i < 40; i++) for (let k = 0; k < 40; k++) D.set([0, 1, 0, i === 20 && k > 5 ? -1 : 0], (i * 40 + k) * 4);
      for (const e of [a, b]) { e.alvo = [6, 0, 3]; e.temAlvo = true; e.corpos = [[6, 0, 3, 0.5]]; e.porMapa({ dados: D, min: [-20, -20], celula: 1, nx: 40, nz: 40, andares: 1, degrau: 1 }); }
      await b.ligar(g); const v = [];
      for (let k = 1; k <= 120; k++) { a.passo(1 / 60, 300); b.passo(1 / 60, 300); if (k === 1 || k === 30 || k === 120) { const q = await b.L.pos.ler(null, 300); let m = 0, s = 0; for (let i = 0; i < 300; i++) { const d = Math.hypot(q[i * 4] - a.pos[i * 4], q[i * 4 + 2] - a.pos[i * 4 + 2]); m = Math.max(m, d); s += d / 300; } v.push([k, m, s]); } }
      b.remover(); return v; })()`);
    console.log("   passo, maior diferença e média (m):", JSON.stringify(dif));
    ve("um passo: diferença menor do que um milímetro", dif[0][1] < 0.001, dif);
    ve("dois segundos: em média, menos de 10 cm", dif[2][2] < 0.1, dif);
    await w.fechar();
  }

  if (parte("editor")) {
    console.log("\nNo editor");
    const e = await abrir(s.url + "#" + p.id, { largura: 1440, altura: 900, quadros: true });
    const naV = (c) => e.em(/\/vista\//, c);
    writeFileSync(
      join(pasta, "cenas/principal.cena.json"),
      '{"formato":1,"raiz":{"tipo":"No3D","nome":"Raiz","filhos":[]}}',
    );
    writeFileSync(
      join(pasta, "cenas/principal.cena.json"),
      JSON.stringify({
        formato: 1,
        raiz: N("No3D", "Raiz", {}, [
          N("Ambiente", "Ar"),
          N("Sol", "Sol", { rot: [-50, 35, 0] }),
          M({ quantos: 30, pos: [0, 0, 0], ficheiro: "recursos/robo2.glb" }),
          N("Particulas", "Po", { imagem: "brilho", naPlaca: true, quantas: 5000 }),
        ]),
      }),
    );
    await e.ate("window.__oficina?.E.vista?.estatisticas().then((x) => x.nos >= 5)", 40000);
    await e.avaliar(
      "globalThis.no = (nome) => { let r; (function v(k) { if (k.nome === nome) r ??= k; k.filhos?.forEach(v); })(__oficina.E.aba.doc.raiz); return r; }, 0",
    );
    await naV(
      "globalThis.Q = () => { let r; (function v(n) { if (n.nome === 'Horda') r = n; n.filhos.forEach(v); })(vista.arvore.raiz); return r; }, 0",
    );
    ve(
      "veem-se onde vão nascer, parados",
      await naV(
        "Q().vivos === 30 && Q()._longe.n + (Q()._perto?.n ?? 0) === 30 && !Q().enxame.passos",
      ),
      await naV("[Q().vivos, Q()._longe.n]"),
    );
    await e.avaliar("__oficina.acoes.escolher([no('Horda')._id])");
    await pausa(300);
    await e.avaliar(
      "(() => { const i = document.querySelector('#p-quantos'); i.value = '80'; i.dispatchEvent(new Event('change', { bubbles: true })); })()",
    );
    await e.avaliar("__oficina.espera()");
    await pausa(500);
    ve("mudar quantos vê-se logo", (await naV("Q().vivos")) === 80, await naV("Q().vivos"));
    if (fotos) writeFileSync(join(fotos, "multidao-editor.png"), await e.imagem());
    await e.avaliar("__oficina.acoes.escolher([no('Po')._id])");
    await pausa(300);
    ve(
      "com «naPlaca» o Inspetor mostra «quantas» e esconde «máximo»",
      await e.avaliar(
        "!document.querySelector('#p-quantas').closest('.prop').hidden && document.querySelector('#p-maximo').closest('.prop').hidden",
      ),
    );
    await limpo(e, "editor");
    await e.fechar();
  }

  if (parte("mil")) {
    console.log("\nMil bonecos");
    w = await abre("mil");
    await pausa(2500);
    const m = await w.avaliar(
      "({ vivos: H.vivos, fps: jogo.estatisticas.fps, cpu: jogo.estatisticas.msCpu, chamadas: jogo.render.estatisticas.chamadas, tri: jogo.render.estatisticas.triangulos })",
    );
    console.log("  ", JSON.stringify(m));
    if (fotos) writeFileSync(join(fotos, "multidao-mil.png"), await w.imagem());
    ve("mil robôs animados a mais de 60 fps", m.vivos === 1000 && m.fps > 60, m);
    ve("em poucas chamadas de desenho", m.chamadas < 40, m);
    const mem = await w.avaliar("[jogo.render._memoria.total(), jogo.render._lotes.size]");
    await w.avaliar("void H.libertar()");
    await pausa(300);
    const mem2 = await w.avaliar("[jogo.render._memoria.total(), jogo.render._lotes.size]");
    ve("tirar o nó devolve a memória", mem2[0] < mem[0] - 1e5 && mem2[1] < mem[1], [mem, mem2]);
    await limpo(w, "mil");
    await w.fechar();
  }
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
