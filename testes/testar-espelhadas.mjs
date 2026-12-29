// Peças com escala negativa: têm de se ver iguais às direitas, soltas, com ossos, na sombra e no reflexo da água.   node testes/testar-espelhadas.mjs [pasta]
import { noProjetos } from "../programa/nucleo/pasta-projetos.mjs";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const casa = mkdtempSync(join(tmpdir(), "oficina-espelho-"));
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
mkdirSync(join(pasta, "recursos"), { recursive: true });
copyFileSync(
  noProjetos("Ilha3D/recursos/robot.glb"),
  join(pasta, "recursos/robo.glb"),
);
// uma caixa é simétrica: espelhada tem de dar a mesma imagem, ponto por ponto
const cena = (nome, escala, mais = []) =>
  writeFileSync(
    join(pasta, `cenas/${nome}.cena.json`),
    JSON.stringify({
      formato: 1,
      raiz: N("No3D", "R", {}, [
        N("Ambiente", "Ar", { qualidade: "alta" }),
        N("Sol", "Sol", { rot: [-50, 35, 0] }),
        N("Camara", "Cam", { pos: [0, 3, 7], rot: [-18, 0, 0], ativa: true }),
        N("Malha", "Peca", { pos: [0, 1.5, 0], tamanho: [2, 2, 2], cor: "#c05030", escala }),
        ...mais,
      ]),
    }),
  );
const chao = N("Malha", "Chao", { pos: [0, -0.5, 0], tamanho: [30, 1, 30], cor: "#59634f" });
const mar = N("Agua", "Mar", { tamanho: [60, 60], espelho: true, ondas: 0 });
cena("direita", [1, 1, 1], [chao]);
cena("espelhada", [-1, 1, 1], [chao]);
cena("mar", [1, 1, 1], [mar]);
cena("marEspelhada", [-1, 1, 1], [mar]);
const robo = (nome, x) =>
  N("Modelo", nome, {
    ficheiro: "recursos/robo.glb",
    pos: [x, 0, 2],
    escala: [x < 0 ? 1 : -1, 1, 1],
  });
const po = (nome, x, naPlaca) =>
  N("Particulas", nome, {
    imagem: "bolha",
    naPlaca,
    quantas: 400,
    maximo: 400,
    porSegundo: 400,
    pos: [x, 2, 0],
    raio: 0.4,
    velocidade: [0, 0.2],
    gravidade: 0,
    tamanho: [0.25, 0.3],
    cor: naPlaca ? "#ff0000" : "#00ff00",
    cor2: naPlaca ? "#ff0000" : "#00ff00",
    luz: 0,
    soma: 0,
    jaCheio: true,
  });
cena("marPo", [0.01, 0.01, 0.01], [mar, po("Verde", -1.5, false), po("Vermelho", 1.5, true)]);
cena("lod", [0.01, 0.01, 0.01], [chao]);
cena("robos", [0.01, 0.01, 0.01], [chao, robo("A", -1.5), robo("B", 1.5)]);
const abre = async (nome) => {
  const w = await abrir(`${s.enderecoDoJogo(p)}index.html?cena=cenas/${nome}.cena.json`, {
    largura: 640,
    altura: 400,
  });
  await w.ate("window.__motor?.tempo > 0.4 && !!__arvore.cena", 20000);
  await pausa(500);
  return w;
};
// diferença média e máxima entre duas imagens (0 a 255); com espelho, compara a metade direita com a esquerda ao contrário
const difere = (w, a, b, espelho = false) =>
  w.avaliar(
    `(async () => { const ler = async (x) => { const m = await createImageBitmap(await (await fetch("data:image/png;base64," + x)).blob()), c = new OffscreenCanvas(m.width, m.height).getContext("2d"); c.drawImage(m, 0, 0); return c.getImageData(0, 0, m.width, m.height); }; const a = await ler("${a.toString("base64")}"), b = await ler("${b.toString("base64")}"); let s = 0, muito = 0, n = 0; for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) { const i = (y * a.width + x) * 4, j = (y * a.width + (${espelho} ? a.width - 1 - x : x)) * 4; let d = 0; for (let k = 0; k < 3; k++) d = Math.max(d, Math.abs(a.data[i + k] - b.data[j + k])); s += d; n++; if (d > 40) muito++; } return { media: +(s / n).toFixed(3), muito: +(muito / n * 100).toFixed(2) }; })()`,
  );
const limpo = async (w, q) => {
  const e = w.consola.filter((x) => x.tipo !== "info" && !/favicon/.test(x.texto));
  ve(
    `${q}: sem erros nem avisos`,
    !e.length && (await w.avaliar("__motor.render.gl.getError()")) === 0,
    e.slice(0, 3),
  );
};
try {
  for (const [a, b, nome] of [
    ["direita", "espelhada", "solta, com a sombra"],
    ["mar", "marEspelhada", "no reflexo da água"],
  ]) {
    const w = await abre(a);
    const v = await abre(b);
    await w.avaliar("void (__motor.pausado = true)");
    await v.avaliar("void (__motor.pausado = true)");
    await pausa(200);
    const i = await w.imagem();
    const j = await v.imagem();
    const d = await difere(w, i, j);
    if (fotos) {
      writeFileSync(join(fotos, `esp-${a}.png`), i);
      writeFileSync(join(fotos, `esp-${b}.png`), j);
    }
    console.log("  ", nome, JSON.stringify(d));
    ve(`uma caixa espelhada vê-se igual à direita: ${nome}`, d.media < 1 && d.muito < 0.5, d);
    if (a === "direita") {
      await v.avaliar("void (__motor.pausado = false)");
      const conta = () =>
        v.avaliar(
          "(() => { const l = __motor.render._ordem.filter((l) => l.n); return [l.filter((x) => x.espelhado).length, l.length, l.every((x) => x.usos >= x.n)]; })()",
        );
      const c1 = await conta();
      await v.avaliar("void (__arvore.cena.obter('Peca').escala = [1, 1, 1])");
      await pausa(300);
      const c2 = await conta();
      await v.avaliar("void (__arvore.cena.obter('Peca').escala = [1, -1, -1])");
      await pausa(300);
      const c3 = await conta();
      await v.avaliar("void (__arvore.cena.obter('Peca').escala = [-1, -1, -1])");
      await pausa(300);
      const c4 = await conta();
      ve(
        "muda de lado em jogo, e volta",
        c1[0] === 1 &&
          c2[0] === 0 &&
          c3[0] === 0 &&
          c4[0] === 1 &&
          [c1, c2, c3, c4].every((c) => c[2]),
        [c1, c2, c3, c4],
      );
      const u = await v.avaliar(
        "(() => { __arvore.cena.obter('Peca').libertar(); return new Promise((ok) => setTimeout(() => ok(__motor.render._ordem.filter((l) => l.espelhado).length), 600)); })()",
      );
      ve(
        "tirada a peça, o grupo fica sem usos e a limpeza tira-o da placa",
        u <= 1 &&
          (await v.avaliar(
            "(__motor.render.libertarSemUso(), __motor.render._ordem.filter((l) => l.espelhado).length)",
          )) === 0,
        u,
      );
    }
    await limpo(w, a);
    await limpo(v, b);
    await w.fechar();
    await v.fechar();
  }
  {
    const w = await abre("marPo");
    await w.avaliar("void (__motor.pausado = true)");
    await pausa(300);
    const com = await w.imagem();
    await w.avaliar("void (__motor.render.enxames.noEspelho = () => {})");
    await pausa(300);
    const sem = await w.imagem();
    if (fotos) writeFileSync(join(fotos, "esp-particulas.png"), com);
    // pontos que mudam: [em cima, em baixo à esquerda (processador), em baixo à direita (placa)]
    const m = await w.avaliar(
      `(async () => { const ler = async (x) => { const m = await createImageBitmap(await (await fetch("data:image/png;base64," + x)).blob()), c = new OffscreenCanvas(m.width, m.height).getContext("2d"); c.drawImage(m, 0, 0); return c.getImageData(0, 0, m.width, m.height); }; const a = await ler("${com.toString("base64")}"), b = await ler("${sem.toString("base64")}"), r = [0, 0, 0]; for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) { const i = (y * a.width + x) * 4; let d = 0; for (let k = 0; k < 3; k++) d = Math.max(d, Math.abs(a.data[i + k] - b.data[i + k])); if (d > 5) r[y < a.height * 0.55 ? 0 : x < a.width / 2 ? 1 : 2]++; } return r; })()`,
    );
    console.log("   pontos que o reflexo muda: em cima, processador, placa:", m);
    ve(
      "as partículas aparecem no reflexo da água, as do processador e as da placa, e só lá",
      m[0] < 20 && m[1] > 150 && m[2] > 150,
      m,
    );
    await limpo(w, "partículas na água");
    await w.fechar();
  }
  // com níveis de detalhe: de perto e de longe, a trocar de repente (0) e aos poucos (0.3), e com a sombra de longe
  for (const suave of [0, 0.3])
    for (const longe of [0, 200]) {
      const duas = [];
      for (const lado of [1, -1]) {
        const w = await abre("lod");
        await w.avaliar(
          `void (() => { const r = __motor.render, c = r.malha.caixa; r.lodSuave = ${suave}; if (${longe}) { r.sol.longe = ${longe}; r.sol.area = 6; } globalThis.peca = r.criar(r.lod([{ malha: c(2, 2, 2), ate: 12 }, { malha: c(2, 1.6, 2), ate: Infinity }]), r.material({ cor: "#c05030" }), { pos: [0, 1.5, 0], escala: [${lado}, 1, 1] }); })()`,
        );
        await pausa(500);
        const perto = await w.imagem();
        await w.avaliar("void (globalThis.peca.pos(0, 1.5, -12))");
        await pausa(700);
        const ao = await w.imagem();
        duas.push({
          w,
          perto,
          ao,
          nivel: await w.avaliar("peca.nivel"),
          longe: await w.avaliar(
            "[...__motor.render._lotesLonge.values()].some((l) => l.n && l.espelhado)",
          ),
        });
      }
      const [a, b] = duas;
      const q = `LOD ${suave ? "aos poucos" : "de repente"}${longe ? ", com a sombra de longe" : ""}`;
      const d1 = await difere(a.w, a.perto, b.perto);
      const d2 = await difere(a.w, a.ao, b.ao);
      const d3 = await difere(a.w, a.perto, a.ao);
      if (fotos) {
        writeFileSync(join(fotos, `esp-lod-${suave}-${longe}.png`), b.perto);
        writeFileSync(join(fotos, `esp-lod-${suave}-${longe}-ao-longe.png`), b.ao);
      }
      console.log("  ", q, JSON.stringify([d1, d2, d3]));
      ve(
        `${q}: igual à direita, de perto e de longe`,
        a.nivel === 1 &&
          b.nivel === 1 &&
          d3.muito > 1 &&
          [d1, d2].every((d) => d.media < 1 && d.muito < 0.2),
        [d1, d2, d3, a.nivel, b.nivel],
      );
      const c = await b.w.avaliar(
        `(async () => { const r = __motor.render, f = () => new Promise((ok) => setTimeout(ok, 400)), conta = () => { const l = r._ordem.filter((x) => x.usos), n = (e) => l.filter((x) => x.n && x.espelhado === e && x.deNivel).length; return [n(true), n(false), l.every((x) => x.usos >= x.n)]; }, s = [conta()]; peca.escala(1, 1, 1); await f(); s.push(conta()); peca.visivel = false; peca.escala(1, -1, 1); await f(); s.push(conta()); peca.visivel = true; await f(); s.push(conta()); peca.remover(); r.libertarSemUso(); s.push(r._ordem.filter((x) => x.espelhado).length); return s; })()`,
      );
      ve(
        `${q}: muda de lado em jogo, também escondida, e não deixa nada na placa`,
        JSON.stringify(c) === "[[1,0,true],[0,1,true],[0,0,true],[1,0,true],0]",
        c,
      );
      if (longe) ve(`${q}: a sombra de longe tem um grupo de espelhadas`, b.longe, b);
      await limpo(a.w, q + ", direita");
      await limpo(b.w, q + ", espelhada");
      await a.w.fechar();
      await b.w.fechar();
    }
  const w = await abre("robos");
  await w.avaliar("void (__motor.render.sol.sombra = false, __motor.render.sol.intensidade = 0)");
  await w.avaliar("void (__motor.pausado = true)");
  await pausa(300);
  const i = await w.imagem();
  const d = await difere(w, i, i, true);
  if (fotos) writeFileSync(join(fotos, "esp-robos.png"), i);
  console.log("   robôs", JSON.stringify(d));
  ve("um modelo com ossos espelhado é o reflexo do outro", d.muito < 0.3, d);
  await limpo(w, "robos");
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
