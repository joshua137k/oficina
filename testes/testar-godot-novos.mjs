// Testa as 5 adições de paridade com a Godot:
// toroide/prisma/tubo, Raio (RayCast3D), Som com variações, OssoComMola e TextoRico (XSS-safe).
//   node testes/testar-godot-novos.mjs
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { toroide, prisma, tubo, fita } = await import("../motores/GameEngine/motor/r3d/malhas.js");
const { Raio } = await import("../motores/GameEngine/motor/cena/raio.js");
const { Som } = await import("../motores/GameEngine/motor/cena/som.js");
const { OssoComMola } = await import("../motores/GameEngine/motor/cena/osso-com-mola.js");
const { ossosDe } = await import("../motores/GameEngine/motor/r3d/ossos.js");

let passou = 0;
let falhou = 0;
const ve = (nome, ok, extra = "") => {
  ok ? passou++ : falhou++;
  console.log(`${ok ? "  certo" : "FALHOU "}  ${nome}${ok ? "" : "  " + JSON.stringify(extra)}`);
};

// 1) Novas formas 3D
for (const [nome, g] of [
  ["toroide", toroide(0.35, 0.15, 24)],
  ["prisma", prisma(1, 1, 1)],
  ["tubo", tubo(0.5, 0.35, 1, 24)],
  ["fita", fita(0.3, 1, 12, 0.1)],
]) {
  const nVerts = g.posicao.length / 3;
  const finitos =
    g.posicao.every(Number.isFinite) &&
    g.normal.every(Number.isFinite) &&
    g.uv.every(Number.isFinite);
  const idxOk = g.indices.length > 0 && g.indices.length % 3 === 0 && g.indices.every((i) => i < nVerts);
  const normOk = (() => {
    for (let i = 0; i < nVerts; i++) {
      const l = Math.hypot(g.normal[i * 3], g.normal[i * 3 + 1], g.normal[i * 3 + 2]);
      if (Math.abs(l - 1) > 0.02) return false;
    }
    return true;
  })();
  ve(`forma ${nome}: vértices, índices e normais válidas`, finitos && idxOk && normOk, {
    nVerts,
    tris: g.indices.length / 3,
    finitos,
    idxOk,
    normOk,
  });
}

// 2) Raio (RayCast3D)
{
  const raio = new Raio();
  raio.direcao = [0, 0, -1];
  raio.comprimento = 10;
  raio.ligado = true;
  raio.ignorarPai = false;
  raio.construir();
  let acertar = true;
  const alvoNo = { nome: "Parede" };
  raio.arvore = {
    jogo: {
      fisica: {
        raio: () =>
          acertar
            ? { distancia: 3.5, ponto: [0, 0, -3.5], normal: [0, 0, 1], corpo: { dados: alvoNo } }
            : null,
      },
    },
  };
  Object.defineProperty(raio, "matriz", { value: Float32Array.from([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]) });
  const eventos = [];
  raio.sinal("entrou").ligar((n) => eventos.push("entrou:" + n.nome));
  raio.sinal("saiu").ligar((n) => eventos.push("saiu:" + n.nome));
  raio.atualizarAgora();
  const hitOk = raio.colide && raio.distancia === 3.5 && raio.no === alvoNo && raio.ponto[2] === -3.5;
  acertar = false;
  raio.atualizarAgora();
  const saiOk = !raio.colide && raio.distancia === 10 && raio.no === null;
  ve("Raio deteta colisão e emite entrou/saiu", hitOk && saiOk && eventos.join(",") === "entrou:Parede,saiu:Parede", {
    hitOk,
    saiOk,
    eventos,
  });
}

// 3) Som com variações aleatórias
{
  const rec = Som.recursos({ ficheiro: "a.ogg", variacoes: "b.ogg\nc.ogg\n " });
  const som = new Som();
  som.ficheiro = "a.ogg";
  som.variacoes = "b.ogg\nc.ogg";
  som.volume = 1;
  som.variacaoVolume = 0.2;
  som.tom = 1;
  som.variacaoTom = 0.15;
  const escolhidos = new Set();
  let minV = Infinity;
  let maxV = -Infinity;
  let minT = Infinity;
  let maxT = -Infinity;
  for (let i = 0; i < 60; i++) {
    escolhidos.add(som._escolherFicheiro());
    const v = som._sortear(som.volume, som.variacaoVolume, 0);
    const t = som._sortear(som.tom, som.variacaoTom, 0.1);
    minV = Math.min(minV, v);
    maxV = Math.max(maxV, v);
    minT = Math.min(minT, t);
    maxT = Math.max(maxT, t);
  }
  ve("Som.recursos inclui ficheiros de variações", rec.join(",") === "a.ogg,b.ogg,c.ogg", rec);
  ve(
    "Som sorteia ficheiros, volume e tom dentro dos limites",
    escolhidos.size >= 2 && minV >= 0.8 && maxV <= 1.2 && minT >= 0.85 && maxT <= 1.15,
    { escolhidos: [...escolhidos], minV, maxV, minT, maxT },
  );
}

// 4) OssoComMola (2 ossos verticais com gravidade e vento)
{
  const gltf = {
    nos: [
      { nome: "hair_01", pai: -1, t: [0, 1.5, 0], r: [0, 0, 0, 1], s: [1, 1, 1] },
      { nome: "hair_02", pai: 0, t: [0, -0.3, 0], r: [0, 0, 0, 1], s: [1, 1, 1] },
    ],
    ordem: [0, 1],
  };
  const mundo = new Float32Array([
    1, 0, 0, 0,  0, 1, 0, 0,  0, 0, 1, 0,  0, 1.5, 0, 1,
    1, 0, 0, 0,  0, 1, 0, 0,  0, 0, 1, 0,  0, 1.2, 0, 1,
  ]);
  const modelo = { gltf, _mundo: mundo };
  const ossos = ossosDe(gltf);
  const mola = new OssoComMola();
  mola.ossos = "hair_01, hair_02";
  mola.rigidez = 10;
  mola.amortecimento = 0.2;
  mola.gravidade = 0.5;
  mola.seguirVento = true;
  mola.anguloMaximo = 45;
  mola.comprimentoPonta = 0.2;
  mola.ligado = true;
  mola._quanto = 1;
  mola._ossos = ossos;
  mola.arvore = { ar: { ha: true, em: () => [8, 0, 0] } };
  mola.preparar(modelo);
  for (let i = 0; i < 30; i++) {
    mola._dt = 1 / 60;
    mola.ajustar(modelo);
  }
  const finitos = [...modelo._mundo].every(Number.isFinite);
  const mexeu = mola._elos[0].pos[0] > 0.01;
  ve("OssoComMola reage ao vento/gravidade com matrizes finitas", finitos && mexeu, {
    finitos,
    pontaX: mola._elos[0].pos[0],
  });
}

// 5) TextoRico no browser (formatação + proteção XSS)
const obra = mkdtempSync(join(tmpdir(), "oficina-godot-novos-"));
process.env.OFICINA_CASA = join(obra, "casa");
mkdirSync(process.env.OFICINA_CASA);
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const s = await criarServidor({});
const jogo = join(obra, "jogo");
const post = async (n, d) => {
  const r = await fetch(s.url + "api/" + n, { method: "POST", body: JSON.stringify(d) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.erro);
  return j;
};
const p = await post("criar", { tipo: "jogo", nome: "GodotNovos", pasta: jogo });
writeFileSync(
  join(jogo, "cenas/rico.cena.json"),
  JSON.stringify({
    raiz: {
      tipo: "Ecra",
      nome: "Rico",
      props: {},
      filhos: [
        {
          tipo: "TextoRico",
          nome: "TR",
          props: {
            texto:
              "Olá [b]forte[/b] [i]itálico[/i] [cor=#ff5500]cor[/cor] [tamanho=24]G[/tamanho][br]<script>window.__xss=1</script>[cor=javascript:alert(1)]ok[/cor]",
          },
          filhos: [],
        },
        { tipo: "Malha", nome: "Toro", props: { forma: "toroide" }, filhos: [] },
        { tipo: "Malha", nome: "Pri", props: { forma: "prisma" }, filhos: [] },
        { tipo: "Malha", nome: "Tub", props: { forma: "tubo" }, filhos: [] },
        { tipo: "Malha", nome: "Fit", props: { forma: "fita" }, filhos: [] },
      ],
    },
  }),
);
writeFileSync(join(jogo, "projeto.json"), JSON.stringify({ cenaPrincipal: "cenas/rico.cena.json", fisica: "nenhuma" }));

const g = await abrir(s.url + `p/${p.id}/index.html`, { largura: 1280, altura: 720, quadros: true });
try {
  await g.ate("!!window.__arvore?.cena && !!window.__arvore.cena.obter('TR')", 30000);
  await pausa(300);
  const res = await g.avaliar(`(() => {
    const el = __arvore.cena.obter("TR").el;
    return {
      b: el.querySelector("strong")?.textContent,
      i: el.querySelector("em")?.textContent,
      cor: el.querySelector("span[style*='color']")?.style.color,
      tam: el.querySelector("span[style*='font-size']")?.style.fontSize,
      br: !!el.querySelector("br"),
      scripts: el.querySelectorAll("script").length,
      xss: !!window.__xss,
      texto: el.textContent,
      erros: !__arvore.cena.obter("Toro") || !__arvore.cena.obter("Pri") || !__arvore.cena.obter("Tub") || !__arvore.cena.obter("Fit"),
      graoProp: __arvore.jogo.original.render.cinema.grao === 0,
    };
  })()`);
  ve(
    "TextoRico formata [b]/[i]/[cor]/[tamanho]/[br] sem XSS",
    res.b === "forte" &&
      res.i === "itálico" &&
      res.cor === "rgb(255, 85, 0)" &&
      res.tam === "24px" &&
      res.br &&
      res.scripts === 0 &&
      !res.xss &&
      !res.erros &&
      res.graoProp,
    res,
  );
} finally {
  await fechar(g);
  await s.fechar?.();
  rmSync(obra, { recursive: true, force: true });
}

console.log(`\nResultado: ${passou} certos, ${falhou} falhados`);
process.exit(falhou ? 1 : 0);
