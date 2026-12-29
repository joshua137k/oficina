// Mede o desenho em três cenas, sempre do mesmo sítio e com a mesma câmara, para comparar antes e depois de uma mudança.
//   node testes/medir.mjs [ilha,habitat,floresta] [baixa,normal,alta,ultra] [--guardar nome] [--contra nome] [--fotos pasta] [--fraco]
// --fraco desenha por software (sem placa): mostra o que pesa num aparelho lento.
// «quadro» é o tempo até a placa gráfica acabar. «js» é só o JavaScript do desenho. Depende deste PC: serve para comparar, não para prever um telemóvel.
import { PROJETOS } from "../programa/nucleo/pasta-projetos.mjs";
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
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const AQUI = dirname(fileURLToPath(import.meta.url));
const obra = mkdtempSync(join(tmpdir(), "oficina-medir-"));
process.env.OFICINA_CASA = join(obra, "casa");
mkdirSync(process.env.OFICINA_CASA);
const arg = process.argv.slice(2);
const fraco = arg.includes("--fraco");
if (fraco) {
  arg.splice(arg.indexOf("--fraco"), 1);
  process.env.OFICINA_CHROME = "--use-angle=swiftshader --enable-unsafe-swiftshader";
}
const opcao = (n) => {
  const i = arg.indexOf("--" + n);
  return i < 0 ? null : arg.splice(i, 2)[1];
};
const guardar = opcao("guardar");
const contra = opcao("contra");
const fotos = opcao("fotos");
const quais = (arg[0] ?? "ilha,habitat,floresta").split(",");
const niveis = (arg[1] ?? "normal,alta").split(",");
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const s = await criarServidor({});
const post = async (n, d) => {
  const r = await fetch(s.url + "api/" + n, { method: "POST", body: JSON.stringify(d ?? {}) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.erro);
  return j;
};
const base = [
  { tipo: "Ambiente", nome: "Ar", props: { nevoa: true, nevoaPerto: 80, nevoaLonge: 260 } },
  { tipo: "Sol", nome: "Sol", props: { pos: [0, 30, 0], rot: [-55, 30, 0] } },
  { tipo: "Camara", nome: "Camara", props: { pos: [0, 20, 20] } },
];
const CENAS = {
  habitat: [...base, { tipo: "Habitat", nome: "Vale" }],
  floresta: [
    ...base,
    {
      tipo: "Terreno",
      nome: "Chao",
      props: { tamanho: 400, divisoes: 200, altura: 14, relevo: 60, ilha: false },
    },
    {
      tipo: "Dispersao",
      nome: "Arvores",
      props: {
        quantas: 5000,
        distancia: 2,
        alturaMin: -50,
        alturaMax: 50,
        inclinacaoMax: 1,
        colisao: false,
      },
    },
  ],
};
const tudo = {};
for (const nome of quais) {
  let p;
  if (nome === "ilha") {
    cpSync(join(PROJETOS, "Ilha3D"), join(obra, nome), {
      recursive: true,
      filter: (f) => !/[\\/](dist|backoffice[\\/]target)$/.test(f),
    });
    rmSync(join(obra, nome, "motor"), { recursive: true, force: true });
    cpSync(join(AQUI, "../motores/GameEngine/motor"), join(obra, nome, "motor"), {
      recursive: true,
    });
    p =
      (await post("juntar", { pasta: join(obra, nome) }).catch(() => null)) ??
      (await post("abrir", { pasta: join(obra, nome) }));
  } else {
    p = await post("criar", { tipo: "jogo", nome, pasta: join(obra, nome) });
    writeFileSync(
      join(obra, nome, "cenas/principal.cena.json"),
      JSON.stringify({ formato: 1, raiz: { tipo: "No3D", nome: "Raiz", filhos: CENAS[nome] } }),
    );
    if (nome === "habitat") {
      const f = join(obra, nome, "projeto.json");
      const j = JSON.parse(readFileSync(f));
      j.modulos = ["motor/vida/no.js"];
      writeFileSync(f, JSON.stringify(j));
    }
  }
  const g = await abrir(`${s.url}p/${p.id}/index.html`, { largura: 1280, altura: 720 });
  if (!(await g.ate("window.__motor?.tempo > 0.5 && !!window.__arvore?.cena", 25000))) {
    console.log(
      nome,
      "não arrancou",
      JSON.stringify(g.consola.slice(0, 3)),
      await g.avaliar("document.body.innerText.slice(0,300) + (window.__motor?.tempo)"),
    );
    await g.fechar();
    continue;
  }
  await pausa(400);
  const r = await g.avaliar(`(async () => {
    const jogo = __motor, r = jogo.render, gl = r.gl, px = new Uint8Array(4), saida = { arranque: jogo.estatisticas.msArranque, niveis: {} };
    jogo.parar(); await new Promise((f) => setTimeout(f, 100));
    let chao = 0; for (const t of __arvore.grupo("_terreno")) chao = Math.max(chao, t.alturaEm(0, 0));
    const med = (l) => l.sort((a, b) => a - b)[l.length >> 1], fim = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    for (const q of ${JSON.stringify(niveis)}) {
      r.qualidade = q; for (let i = 0; i < 200 && (i < 2 || r._aCompilar); i++) { r.comecar(3); jogo.desenhar(1 / 60, 1); r.apresentar(1 / 60); await new Promise((f) => setTimeout(f, 5)); }
      const lados = [], fotos = [];
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI / 2 + 0.4, js = [], quadro = [];
        for (let i = 0; i < ${fraco ? 6 : 24}; i++) {
          const t0 = performance.now(); jogo.fisica?._interpolar(1); r.comecar(3); jogo.desenhar(1 / 60, 1);
          r.camara.pos = [Math.sin(a) * 9, chao + 6, Math.cos(a) * 9]; r.camara.alvo = [0, chao + 1.5, 0]; r.camara.fov = 55;
          const t1 = performance.now(); r.apresentar(1 / 60); const t2 = performance.now(); fim(); const t3 = performance.now();
          if (i > ${fraco ? 1 : 7}) { js.push(t2 - t1); quadro.push(t3 - t0); }
        }
        lados.push({ js: med(js), quadro: med(quadro), tri: r.estatisticas.triangulos, chamadas: r.estatisticas.chamadas });
        if (${!!fotos}) { r.apresentar(0); fotos.push(r.canvas.toDataURL("image/png")); }
      }
      const m = (c) => lados.reduce((x, l) => x + l[c], 0) / 4;
      saida.niveis[q] = { js: m("js"), quadro: m("quadro"), triangulos: Math.round(m("tri")), chamadas: Math.round(m("chamadas")), fotos };
    }
    return saida;
  })()`);
  for (const [q, v] of Object.entries(r.niveis)) {
    if (fotos) {
      mkdirSync(fotos, { recursive: true });
      v.fotos.forEach((f, i) =>
        writeFileSync(join(fotos, `${nome}-${q}-${i}.png`), Buffer.from(f.split(",")[1], "base64")),
      );
    }
    delete v.fotos;
  }
  r.erros = g.consola.filter((c) => c.tipo === "erro" && !c.texto.includes("favicon")).length;
  tudo[nome] = r;
  await g.fechar();
}
const pasta = join(AQUI, "medidas");
const ler = (n) => JSON.parse(readFileSync(join(pasta, n + ".json"), "utf8"));
const antes = contra && existsSync(join(pasta, contra + ".json")) ? ler(contra) : {};
const com = (v, a, casas = 2) =>
  v.toFixed(casas) +
  (a === undefined
    ? ""
    : ` (${a.toFixed(casas)} → ${v <= a ? "-" : "+"}${Math.abs((1 - v / a) * 100).toFixed(0)}%)`);
for (const [n, r] of Object.entries(tudo)) {
  console.log(`\n${n}: arranque ${com(r.arranque, antes[n]?.arranque, 0)} ms, ${r.erros} erros`);
  for (const [q, v] of Object.entries(r.niveis)) {
    const a = antes[n]?.niveis[q];
    console.log(
      `  ${q.padEnd(7)} quadro ${com(v.quadro, a?.quadro)} ms | js ${com(v.js, a?.js)} ms | ${com(v.triangulos, a?.triangulos, 0)} triângulos | ${com(v.chamadas, a?.chamadas, 0)} chamadas`,
    );
  }
}
if (guardar) {
  mkdirSync(pasta, { recursive: true });
  writeFileSync(join(pasta, guardar + ".json"), JSON.stringify(tudo, null, 1));
}
fechar();
s.parar();
await pausa(600);
try {
  rmSync(obra, { recursive: true, force: true });
} catch {
  /* o Chrome ainda a fechar */
}
process.exit();
