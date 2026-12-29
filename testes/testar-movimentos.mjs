// O painel Movimentos, como uma pessoa o usa, e o que fica no ficheiro: node testes/testar-movimentos.mjs [pasta para as imagens]
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const obra = mkdtempSync(join(tmpdir(), "oficina-mov-"));
process.env.OFICINA_CASA = join(obra, "casa");
mkdirSync(process.env.OFICINA_CASA);
globalThis.document ??= { baseURI: "file:///" };
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const M = await import("../programa/nucleo/movimentos.mjs");
const { interpretarGltf } = await import("../motores/GameEngine/motor/r3d/gltf.js");
const { ossosDe, porNoEsqueleto } = await import("../programa/editor/esqueleto.js");
const { compor, multiplicar } = await import("../motores/GameEngine/motor/core/mat.js");
const s = await criarServidor({});
const fotos = process.argv[2];
let mal = 0;
let n = 0;
const ve = (nome, ok, extra = "") => {
  n++;
  if (!ok) mal++;
  console.log(`${ok ? "  certo" : "FALHOU "}  ${nome}${ok ? "" : "  " + JSON.stringify(extra)}`);
};
const aqui = (f) => fileURLToPath(new URL("../" + f, import.meta.url));
const MODELOS = aqui("tools/Mesh2Motion/static/assets/");
const pedir = async (c, d) => {
  const r = await fetch(s.url + "api/" + c, { method: "POST", body: JSON.stringify(d) });
  return { ok: r.ok, codigo: r.status, ...(await r.json()) };
};
const jsonDe = (b) => JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString("utf8"));
/** Só ossos e animações: em Node não há imagens para ler. */
const ler = (b) => {
  const j = jsonDe(b);
  const o = 28 + b.readUInt32LE(12);
  j.images = [];
  j.materials = [];
  j.textures = [];
  for (const m of j.meshes ?? []) for (const p of m.primitives) delete p.material;
  j.buffers = [
    {
      byteLength: b.length - o,
      uri: "data:application/octet-stream;base64," + b.subarray(o).toString("base64"),
    },
  ];
  return interpretarGltf(Uint8Array.from(Buffer.from(JSON.stringify(j))).buffer);
};
/** Onde fica cada osso num instante. */
function ondeOssos(g, clip, t) {
  const L = g.nos.map((x) => ({ t: [...x.t], r: [...x.r], s: [...x.s] }));
  const F = new Float32Array(g.nos.length * 16);
  const l = new Float32Array(16);
  const r = {};
  for (const c of clip.canais) {
    const k = c.alvo === "r" ? 4 : 3;
    const T = c.tempos;
    let a = 0;
    while (a < T.length - 1 && T[a + 1] <= t) a++;
    const b = Math.min(a + 1, T.length - 1);
    const f = T[b] > T[a] ? Math.min(1, Math.max(0, (t - T[a]) / (T[b] - T[a]))) : 0;
    const p = [...c.valores.subarray(a * k, a * k + k)];
    let q = [...c.valores.subarray(b * k, b * k + k)];
    if (k === 4 && p.reduce((x, y, i) => x + y * q[i], 0) < 0) q = q.map((x) => -x);
    let v = p.map((x, i) => x + (q[i] - x) * f);
    if (k === 4) {
      const h = Math.hypot(...v);
      v = v.map((x) => x / h);
    }
    L[c.no][c.alvo] = v;
  }
  for (const i of g.ordem) {
    compor(l, L[i].t, L[i].r, L[i].s);
    if (g.nos[i].pai < 0) F.set(l, i * 16);
    else multiplicar(F, F, l, g.nos[i].pai * 16, 0, i * 16);
    r[g.nos[i].nome] = [...F.subarray(i * 16 + 12, i * 16 + 15)];
  }
  return r;
}
const longe = (a, b, nomes) =>
  Math.max(...nomes.map((o) => Math.hypot(...a[o].map((v, i) => v - b[o][i]))));
let g;
try {
  // ---------- o núcleo ----------
  const jay = readFileSync(join(MODELOS, "human/variations/jay.glb"));
  const gj = await ler(jay);
  const ossos = ossosDe(gj);
  ve("reconhece uma pessoa", M.rigDe(ossos).rig === "human", M.rigDe(ossos));
  ve(
    "e uma raposa",
    M.rigDe(ossosDe(await ler(readFileSync(join(MODELOS, "fox/model.glb"))))).rig === "fox",
  );
  ve("e diz que não conhece os outros", M.rigDe(["raiz", "perna_d", "perna_e"]).rig === null);
  const pt = M.procurarMovimentos({ rig: "human", texto: "dançar" });
  const en = M.procurarMovimentos({ rig: "human", texto: "dance" });
  ve("procurar em português dá o mesmo que em inglês", pt.total === en.total && pt.total > 20, [
    pt.total,
    en.total,
  ]);
  ve(
    "«só os que se podem vender» tira os da Bandai",
    M.procurarMovimentos({ rig: "human", texto: "bandai" }).total > 200 &&
      M.procurarMovimentos({ rig: "human", texto: "bandai", livres: true }).total === 0,
  );
  const CLIP = "Attack_Ground_Pound";
  const r = await M.comMovimentos(
    jay,
    "human",
    [CLIP, "Walk_Loop", "Bandai_Bow_Active"].filter((x) =>
      M.procurarMovimentos({ rig: "human", texto: x }).itens.some((i) => i.nome === x),
    ),
  );
  const antes = jsonDe(jay);
  const depois = jsonDe(r.dados);
  const g2 = await ler(r.dados);
  ve(
    "junta e o resto do modelo fica igual",
    r.juntos.length >= 2 &&
      ["meshes", "nodes", "skins", "materials", "textures", "images"].every(
        (k) => JSON.stringify(antes[k]) === JSON.stringify(depois[k]),
      ) &&
      Buffer.compare(
        jay.subarray(
          28 + jay.readUInt32LE(12),
          28 + jay.readUInt32LE(12) + antes.buffers[0].byteLength,
        ),
        r.dados.subarray(
          28 + r.dados.readUInt32LE(12),
          28 + r.dados.readUInt32LE(12) + antes.buffers[0].byteLength,
        ),
      ) === 0,
    r.juntos,
  );
  ve(
    "o tamanho escrito no ficheiro está certo",
    r.dados.readUInt32LE(8) === r.dados.length &&
      depois.bufferViews.every(
        (v) =>
          v.byteOffset + v.byteLength <= depois.buffers[0].byteLength && v.byteOffset % 4 === 0,
      ),
  );
  const clip = porNoEsqueleto(gj, await ler(M.movimentoGlb("human", CLIP))).clip;
  const t = clip.duracao * 0.4;
  ve(
    "o que fica no ficheiro é o que se viu",
    longe(ondeOssos(gj, clip, t), ondeOssos(g2, g2.animacoes[CLIP], t), ossos) < 1e-6,
  );
  const outra = await M.comMovimentos(r.dados, "human", [CLIP]);
  ve(
    "não junta duas vezes o mesmo",
    !outra.juntos.length && outra.ja[0] === CLIP && outra.dados === r.dados,
  );
  const { Filho } = await import("../programa/nucleo/filho.mjs");
  const h = new Filho("animacoes", aqui("tools/animacoes-mcp/mcp.mjs"));
  const saida = join(obra, "mcp-animado.glb");
  for (const [rig, mod, c] of [
    ["human", "human/variations/zombie.glb", CLIP],
    ["fox", "fox/model.glb", "Bark"],
  ]) {
    const f = join(MODELOS, mod);
    const rMcp = await h.chamar("animar_aplicar", { modelo: f, animacoes: [c], saida, rig });
    const a = await ler(readFileSync(saida));
    const b = await ler((await M.comMovimentos(readFileSync(f), rig, [c])).dados);
    const os = ossosDe(b);
    let pior = 0;
    for (let k = 0; k <= 8; k++) {
      const q = (b.animacoes[c].duracao * k) / 8;
      pior = Math.max(
        pior,
        longe(ondeOssos(a, a.animacoes[c], q), ondeOssos(b, b.animacoes[c], q), os),
      );
    }
    ve(
      `animar_aplicar sem Blender (${rig}): exato a menos de 0,1 mm`,
      !rMcp.isError && pior < 1e-4,
      [rMcp, pior],
    );
    console.log(`           pior osso: ${(pior * 1000).toFixed(3)} mm`);
  }
  const rep = await h.chamar("animar_aplicar", {
    modelo: saida,
    animacoes: ["Bark"],
    saida,
    rig: "fox",
  });
  ve(
    "animar_aplicar não duplica uma animação já presente",
    !rep.isError && JSON.parse(rep.content[0].text).ja_existiam.includes("Bark"),
    rep,
  );
  h.fechar();

  // ---------- o painel ----------
  const pasta = join(obra, "jogo");
  const p = await pedir("criar", { tipo: "jogo", nome: "Bonecos", pasta });
  copyFileSync(join(MODELOS, "human/variations/jay.glb"), join(pasta, "recursos", "jay.glb"));
  copyFileSync(join(MODELOS, "fox/model.glb"), join(pasta, "recursos", "raposa.glb"));
  const cena = join(pasta, "cenas", "principal.cena.json");
  const j = JSON.parse(readFileSync(cena, "utf8"));
  j.raiz.filhos.push(
    { tipo: "Modelo", nome: "Jay", props: { ficheiro: "recursos/jay.glb", pos: [2, 0, 3] } },
    { tipo: "Modelo", nome: "Raposa", props: { ficheiro: "recursos/raposa.glb", pos: [-2, 0, 3] } },
  );
  writeFileSync(cena, JSON.stringify(j, null, 2));
  g = await abrir(s.url + "#" + p.id, { largura: 1440, altura: 900, quadros: true });
  const js = (c) => g.avaliar(c);
  const V = /\/vista\//;
  const naV = (c) => g.em(V, c);
  const foto = async (x) =>
    fotos && writeFileSync(join(fotos, x + ".png"), Buffer.from(await g.imagem(), "base64"));
  const tecla = async (key, code = key, extra = {}) => {
    const b = {
      key,
      code,
      windowsVirtualKeyCode: { ArrowDown: 40, Escape: 27, " ": 32 }[key],
      ...extra,
    };
    await g.pedir("Input.dispatchKeyEvent", { type: extra.text ? "keyDown" : "rawKeyDown", ...b });
    await g.pedir("Input.dispatchKeyEvent", { type: "keyUp", ...b });
    await pausa(250);
  };
  await g.ate("!!window.__oficina?.E.vista", 30000);
  await js("__oficina.acoes.abrir('cenas/principal.cena.json')");
  await js("__oficina.espera()");
  await js(
    `window.no=(x)=>{let r;(function v(n){if(n.nome===x)r=n;(n.filhos??[]).forEach(v)})(__oficina.E.aba.doc.raiz);return r};window.L=()=>[...document.querySelectorAll('.mov')];window.bt=(t)=>[...document.querySelectorAll('button')].find(b=>b.offsetParent&&(b.textContent.trim()===t||b.getAttribute('aria-label')===t));0`,
  );
  const boneco = (nome) =>
    naV(
      `(()=>{let r;(function v(n){if(n.nome==='${nome}')r=n;n.filhos.forEach(v)})(vista.arvore.raiz);const m=r.modelo;return m&&{a:m.animacao,t:m.tempo,n:m.animacoes.length,o:m.osso?0:0,y:[...m._mundo].reduce((s,x)=>s+Math.abs(x),0)}})()`,
    );
  ve("fechado ao princípio", await js("document.querySelector('.movimentos').hidden"));
  await js("__oficina.acoes.escolher([no('Jay')._id])");
  await pausa(300);
  await js("bt('Movimentos').click()");
  ve(
    "o botão do Inspetor abre-o e mostra movimentos",
    await g.ate("L().length===60", 15000),
    await js("document.querySelector('.movimentos').innerText.slice(0,300)"),
  );
  ve(
    "diz que esqueleto é",
    /pessoa, 66 de 66 ossos/.test(
      await js("document.querySelector('.movimentos .cabeca').innerText"),
    ),
    await js("document.querySelector('.movimentos .cabeca').innerText"),
  );
  await js(
    "(()=>{const q=document.querySelector('.procura');q.focus();q.value='andar';q.dispatchEvent(new Event('input'))})()",
  );
  await pausa(700);
  const quantos = await js("__oficina.E.movimentos.estado.quantos");
  ve(
    "procurar encurta a lista",
    quantos === M.procurarMovimentos({ rig: "human", texto: "walk" }).total && quantos < 1000,
    quantos,
  );
  await foto("mov-1-lista");
  await js("bt('Focar este modelo na vista (F)').click()");
  await pausa(700);
  const cenaAntes = await js("JSON.stringify(no('Jay').props)");
  const parado = await boneco("Jay");
  await tecla("ArrowDown");
  ve(
    "a seta desce da procura para a lista",
    await js("document.activeElement.className==='quem-e'"),
  );
  await js("document.activeElement.click()");
  await g.ate("!!__oficina.E.movimentos.estado.ve", 8000);
  await pausa(500);
  const b1 = await boneco("Jay");
  await pausa(300);
  const b2 = await boneco("Jay");
  ve("o boneco mexe-se", b1.a === "(a ver)" && b1.t !== b2.t && Math.abs(b2.y - parado.y) > 0.01, [
    parado,
    b1,
    b2,
  ]);
  await foto("mov-2-ver");
  ve(
    "a cena não mudou",
    (await js("JSON.stringify(no('Jay').props)")) === cenaAntes &&
      !(await js("__oficina.E.aba.sujo")),
  );
  const n1 = await js("__oficina.E.movimentos.estado.ve.nome");
  await tecla("ArrowDown");
  await pausa(400);
  ve(
    "a seta passa ao seguinte e mostra-o",
    (await js("__oficina.E.movimentos.estado.ve.nome")) !== n1,
  );
  await tecla(" ", "Space", { text: " " });
  const c1 = await boneco("Jay");
  await pausa(250);
  ve("Espaço pára", (await boneco("Jay")).t === c1.t);
  await js(
    "(()=>{const t=document.querySelector('.movimentos input[type=range]');t.value=.3;t.dispatchEvent(new Event('input'))})()",
  );
  await pausa(250);
  ve("arrastar o tempo põe nesse instante", Math.abs((await boneco("Jay")).t - 0.3) < 0.01);
  await js("__oficina.E.vista.definir(no('Jay')._id,'sombra',false)");
  await pausa(400);
  ve("se o nó se refaz, o movimento fica", (await boneco("Jay")).a === "(a ver)");
  await js("__oficina.E.vista.definir(no('Jay')._id,'sombra',true)");
  await js("L()[1].querySelector('.quem-e').focus()");
  await tecla("Escape");
  await pausa(300);
  const b3 = await boneco("Jay");
  ve("Escape volta ao que era", b3.a === parado.a && b3.n === parado.n, [b3, parado]);
  await js("L()[0].querySelector('input').click(); L()[2].querySelector('input').click()");
  const quais = await js("[...__oficina.E.movimentos.estado.cesto]");
  await foto("mov-3-cesto");
  await js("bt('Juntar 2 ao modelo').click()");
  ve(
    "junta-os e o nó passa a usar o ficheiro novo",
    await g.ate("no('Jay').props.ficheiro==='recursos/jay-animado.glb'", 15000),
    await js("no('Jay').props"),
  );
  await js("__oficina.espera()");
  await pausa(900);
  ve("com a primeira animação posta", (await js("no('Jay').props.animacao")) === quais[0]);
  const b4 = await boneco("Jay");
  ve("e o boneco toca-a", b4.a === quais[0] && b4.n === parado.n + 2, b4);
  ve(
    "o original fica como estava",
    Buffer.compare(readFileSync(join(pasta, "recursos", "jay.glb")), jay) === 0,
  );
  await js("L()[4].querySelector('input').click()");
  await js("bt('Juntar 1 ao modelo').click()");
  await g.ate("!__oficina.E.movimentos.estado.cesto.size", 10000);
  await pausa(1200);
  ve(
    "juntar mais usa o mesmo ficheiro",
    !existsSync(join(pasta, "recursos", "jay-animado-2.glb")) &&
      jsonDe(readFileSync(join(pasta, "recursos", "jay-animado.glb"))).animations.length === 3 &&
      (await boneco("Jay")).n === parado.n + 3,
    await boneco("Jay"),
  );
  await js("document.activeElement.blur(); __oficina.E.aba.doc.desfazer(); 0");
  await pausa(500);
  ve(
    "Ctrl+Z volta ao modelo de antes",
    (await js("no('Jay').props.ficheiro")) === "recursos/jay.glb",
  );
  await js("__oficina.acoes.escolher([no('Raposa')._id])");
  ve(
    "segue o boneco escolhido: a raposa tem os movimentos dela",
    await g.ate(
      "/raposa/.test(document.querySelector('.movimentos .cabeca').innerText) && L().length===21",
      10000,
    ),
    await js("document.querySelector('.movimentos .cabeca').innerText"),
  );
  await foto("mov-4-raposa");
  await js("__oficina.acoes.escolher([no('Robo')._id])");
  ve(
    "um esqueleto que não serve é recusado com a razão",
    await g.ate(
      "/não servem neste modelo/.test(document.querySelector('.movimentos').innerText)",
      10000,
    ),
    await js("document.querySelector('.movimentos').innerText"),
  );
  await foto("mov-5-recusa");
  await js("__oficina.acoes.escolher([no('Jay')._id])");
  await g.ate("L().length===60", 10000);
  await js("L()[0].querySelector('.quem-e').click()");
  await g.ate("!!__oficina.E.movimentos.estado.ve", 8000);
  await js("(()=>{const d=__oficina.E.aba.doc;d.apagar();__oficina.acoes.escolher([])})()");
  await pausa(500);
  ve("apagar o nó fecha o painel", await js("document.querySelector('.movimentos').hidden"));
  // no visualizador, a partir do ficheiro
  await js("__oficina.acoes.movimentosDe('recursos/raposa.glb')");
  ve(
    "num ficheiro abre o visualizador e o painel",
    await g.ate("L().length===21", 20000),
    await js("document.querySelector('.movimentos').innerText.slice(0,200)"),
  );
  const Q = /\/modelo\//;
  await js("L()[0].querySelector('.quem-e').click()");
  await pausa(800);
  const m1 = await g.em(Q, "modeloVisto.modelo.tempo");
  await pausa(200);
  ve(
    "vê-se lá",
    (await g.em(Q, "modeloVisto.anim.nome")) === "(a ver)" &&
      (await g.em(Q, "modeloVisto.modelo.tempo")) !== m1,
  );
  await foto("mov-6-ficheiro");
  await js("L()[0].querySelector('input').click()");
  await js("bt('Juntar 1 ao modelo').click()");
  ve(
    "junta e abre o ficheiro novo",
    (await g.ate("__oficina.E.aba?.caminho==='recursos/raposa-animado.glb'", 15000)) &&
      (await g.ate(
        "window.modeloVisto?.g && Object.keys(modeloVisto.g.animacoes).length===1",
        15000,
        Q,
      )),
  );
  const maus = g.consola.filter((c) => c.tipo === "erro" && !/favicon/.test(c.texto));
  ve("consola sem erros", !maus.length, maus);
} catch (e) {
  mal++;
  console.log("FALHOU ", e.stack);
  if (g && fotos)
    writeFileSync(join(fotos, "mov-falha.png"), Buffer.from(await g.imagem(), "base64"));
}
await g?.fechar();
fechar();
s.parar();
console.log(`\n${n - mal} certos, ${mal} falhados`);
setTimeout(() => {
  try {
    rmSync(obra, { recursive: true, force: true });
  } catch {
    /* em uso */
  }
  process.exit(mal ? 1 : 0);
}, 800);
