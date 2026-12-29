// Os «olhos» das IAs e da vista do editor: de que lado se olha, a névoa e o modo de isolar um nó. Lê os píxeis das imagens.
//   node testes/testar-ver.mjs [pasta para as imagens]
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
const obra = mkdtempSync(join(tmpdir(), "oficina-ver-teste-"));
process.env.OFICINA_CASA = join(obra, "casa");
mkdirSync(process.env.OFICINA_CASA);
const { Filho } = await import("../programa/nucleo/filho.mjs");
const f = new Filho(
  "oficina",
  join(dirname(fileURLToPath(import.meta.url)), "..", "programa", "nucleo", "mcp.mjs"),
);
const fotos = process.argv[2] ?? null;
let certo = 0;
let mal = 0;
const ve = (n, ok, x = "") => {
  ok ? certo++ : mal++;
  console.log(
    (ok ? "  certo  " : "FALHOU   ") + n + (ok ? "" : "  " + JSON.stringify(x).slice(0, 700)),
  );
};

// um PNG de 8 bits, sem dependências
function abrirPng(b) {
  let i = 8;
  let l = 0;
  let a = 0;
  let canais = 4;
  const partes = [];
  while (i < b.length) {
    const n = b.readUInt32BE(i);
    const t = b.toString("latin1", i + 4, i + 8);
    const d = b.subarray(i + 8, i + 8 + n);
    if (t === "IHDR") {
      l = d.readUInt32BE(0);
      a = d.readUInt32BE(4);
      canais = { 2: 3, 6: 4 }[d[9]];
    }
    if (t === "IDAT") partes.push(d);
    i += 12 + n;
  }
  const s = inflateSync(Buffer.concat(partes));
  const passo = l * canais;
  const p = Buffer.alloc(passo * a);
  for (let y = 0; y < a; y++) {
    const filtro = s[y * (passo + 1)];
    for (let x = 0; x < passo; x++) {
      const e = x >= canais ? p[y * passo + x - canais] : 0;
      const c = y ? p[(y - 1) * passo + x] : 0;
      const ec = y && x >= canais ? p[(y - 1) * passo + x - canais] : 0;
      const k = e + c - ec;
      const [pe, pc, pec] = [Math.abs(k - e), Math.abs(k - c), Math.abs(k - ec)];
      p[y * passo + x] =
        s[y * (passo + 1) + 1 + x] +
        [0, e, c, (e + c) >> 1, pe <= pc && pe <= pec ? e : pc <= pec ? c : ec][filtro];
    }
  }
  return { l, a, p, canais };
}
const COR = {
  vermelho: (r, g, b) => r > 90 && r > 1.8 * g && r > 1.8 * b,
  verde: (r, g, b) => g > 70 && g > 1.5 * r && g > 1.5 * b,
  azul: (r, g, b) => b > 90 && b > 1.6 * r && b > 1.35 * g,
};
/** Quantos píxeis tem cada cor e onde está o centro dela (de -1 a 1, com y para cima). O canto da bússola não conta. */
function cores({ l, a, p, canais }) {
  const r = Object.fromEntries(Object.keys(COR).map((k) => [k, { n: 0, x: 0, y: 0 }]));
  for (let y = 0; y < a; y++)
    for (let x = 0; x < l; x++) {
      if (x > l - 100 && y < 100) continue;
      const i = (y * l + x) * canais;
      for (const k in COR)
        if (COR[k](p[i], p[i + 1], p[i + 2])) {
          const c = r[k];
          c.n++;
          c.x += (x / l) * 2 - 1;
          c.y += 1 - (y / a) * 2;
        }
    }
  for (const c of Object.values(r))
    if (c.n) {
      c.x = +(c.x / c.n).toFixed(3);
      c.y = +(c.y / c.n).toFixed(3);
    }
  return r;
}
let quantas = 0;
const olhar = async (nome, a) => {
  const r = await f.chamar("oficina_ver", { projeto, ...a });
  const t = r.content
    .filter((c) => c.type === "text")
    .map((c) => c.text)
    .join("\n");
  const i = r.content.find((c) => c.type === "image");
  if (!i) return { mal: !!r.isError, t, vermelho: {}, verde: {}, azul: {} };
  const b = Buffer.from(i.data, "base64");
  if (fotos) writeFileSync(join(fotos, `ver-${++quantas}-${nome}.png`), b);
  return { mal: !!r.isError, t, ...cores(abrirPng(b)) };
};

const projeto = join(obra, "jogo");
await f.chamar("oficina_criar", { nome: "Olhos", tipo: "jogo", pasta: projeto });
// três caixas: vermelha em -X, verde em +X e atrás, azul em cima. Névoa que tapa tudo a 30 m, como numa cidade à noite.
const caixa = (nome, cor, pos, tamanho = [2, 2, 2], filhos) => ({
  tipo: "Malha",
  nome,
  props: { cor, pos, tamanho },
  ...(filhos ? { filhos } : {}),
});
const cena = (nevoa, resto = []) => ({
  formato: 1,
  raiz: {
    tipo: "No3D",
    nome: "Raiz",
    filhos: [
      { tipo: "Sol", nome: "Sol", props: { rot: [-50, 30, 0], sombra: false } },
      {
        tipo: "Ambiente",
        nome: "Ambiente",
        props: {
          ceu: "cor",
          horizonte: "#8a8a8a",
          nevoa,
          corNevoa: "#8a8a8a",
          nevoaPerto: 5,
          nevoaLonge: 30,
          vinheta: 0,
          ...(nevoa ? { rasteira: 0.2, rasteiraAltura: 20 } : {}),
        },
      },
      caixa("Vermelha", "#ff0000", [-5, 1, 0]),
      caixa("Verde", "#00ff00", [5, 1, -4]),
      caixa("Azul", "#0000ff", [0, 6, 0]),
      ...resto,
    ],
  },
});
const por = (n, c) =>
  writeFileSync(join(projeto, "cenas", n + ".cena.json"), JSON.stringify(c, null, 2));
por("nevoa", cena(true));
por("limpa", cena(false));

for (const c of ["limpa", "nevoa"]) {
  const v = (de, no) =>
    olhar(`${c}-${de}`, { cena: `cenas/${c}.cena.json`, de, ...(no ? { no } : {}) });
  const tudo = (r) => r.vermelho.n > 300 && r.verde.n > 300 && r.azul.n > 300;
  // o que está à esquerda, à direita, em cima e em baixo em cada vista
  let r = await v("frente");
  ve(
    `${c}: de frente, as três caixas veem-se e estão no sítio`,
    tudo(r) &&
      r.vermelho.x < -0.2 &&
      r.verde.x > 0.2 &&
      Math.abs(r.azul.x) < 0.08 &&
      r.azul.y > r.vermelho.y + 0.3 &&
      Math.abs(r.vermelho.y - r.verde.y) < 0.03,
    r,
  );
  r = await v("tras");
  ve(`${c}: de trás, ao contrário`, tudo(r) && r.vermelho.x > 0.2 && r.verde.x < -0.2, r);
  r = await v("direita");
  ve(
    `${c}: da direita, a verde (atrás) fica à direita e a azul em cima`,
    tudo(r) && r.verde.x > r.azul.x + 0.15 && r.azul.y > r.verde.y + 0.3,
    r,
  );
  r = await v("esquerda");
  ve(
    `${c}: da esquerda, a verde fica à esquerda`,
    tudo(r) && r.verde.x < r.azul.x - 0.15 && r.azul.y > r.verde.y + 0.3,
    r,
  );
  r = await v("cima");
  ve(
    `${c}: de cima, a verde (atrás) fica mais acima e as outras alinhadas`,
    tudo(r) &&
      r.vermelho.x < -0.2 &&
      r.verde.x > 0.2 &&
      r.verde.y > r.vermelho.y + 0.15 &&
      Math.abs(r.vermelho.y - r.azul.y) < 0.03,
    r,
  );
  r = await v("frente", "Verde");
  ve(
    `${c}: de frente com um nó, o nó fica no meio`,
    r.verde.n > 5000 && Math.abs(r.verde.x) < 0.05 && Math.abs(r.verde.y) < 0.05,
    r,
  );
  r = await v("cima", "Vermelha");
  ve(
    `${c}: de cima com um nó, o nó fica no meio`,
    r.vermelho.n > 5000 && Math.abs(r.vermelho.x) < 0.05 && Math.abs(r.vermelho.y) < 0.05,
    r,
  );
}
// isolar: uma parede vermelha tapa a caixa verde, que tem uma azul dentro. Há dois nós do projeto: um guarda o que desenha, o outro não.
writeFileSync(
  join(projeto, "nos.js"),
  `import { No3D, registarTipo } from "./motor/cena/index.js";
const faz = (no, cor) => { const { render } = no.jogo, [x, y, z] = no.mundo; return render.criar(render.malha.caixa(2, 2, 2), render.material({ cor }), { pos: [x, y, z] }); };
registarTipo("Guarda", class extends No3D { construir() { this.partes = { corpo: { feito: [faz(this, "#0000ff")] } }; } desconstruir() { this.partes.corpo.feito[0].remover(); } });
registarTipo("NaoGuarda", class extends No3D { construir() { const o = faz(this, "#0000ff"); this.desfazer = () => o.remover(); } desconstruir() { this.desfazer(); } });\n`,
);
const pj = join(projeto, "projeto.json");
writeFileSync(pj, JSON.stringify({ ...JSON.parse(readFileSync(pj, "utf8")), modulos: ["nos.js"] }));
const parede = caixa("Parede", "#ff0000", [0, 4, 6], [30, 16, 0.5]);
const dentro = caixa("Dentro", "#0000ff", [0, 2.5, 0], [1, 1, 1]);
por("tapada", {
  formato: 1,
  raiz: {
    ...cena(true).raiz,
    filhos: [
      ...cena(true).raiz.filhos.slice(0, 2),
      parede,
      caixa("Alvo", "#00ff00", [0, 1, 0], [2, 2, 2], [dentro]),
      { tipo: "Modelo", nome: "Robo", props: { ficheiro: "recursos/robo.glb", pos: [6, 0, -3] } },
      {
        tipo: "Particulas",
        nome: "Fumo",
        props: {
          pos: [-6, 1, -3],
          cor1: "#0000ff",
          cor2: "#0000ff",
          porSegundo: 200,
          tamanho: [0.3, 0.5],
        },
      },
      { tipo: "Guarda", nome: "Guarda", props: { pos: [-8, 1, 0] } },
      { tipo: "NaoGuarda", nome: "NaoGuarda", props: { pos: [8, 1, 0] } },
    ],
  },
});
const t = (nome, a) =>
  olhar("isolar-" + nome, { cena: "cenas/tapada.cena.json", de: "frente", ...a });
const so = (r, ...c) =>
  ["vermelho", "verde", "azul"].every((k) => (c.includes(k) ? r[k].n > 1500 : r[k].n === 0));
let r = await t("sem", { no: "Alvo" });
ve("sem isolar, a parede tapa o nó", r.vermelho.n > 1e5 && r.verde.n < 600, r); // o verde que há é a seta do editor
r = await t("alvo", { no: "Alvo", isolar: true });
ve(
  "isolar mostra só o nó, com os filhos",
  so(r, "verde", "azul") &&
    r.azul.y > r.verde.y &&
    Math.abs(r.verde.x) < 0.05 &&
    r.t.includes("Só se vê «Alvo»"),
  r,
);
r = await t("alvo-3d", { no: "Alvo", isolar: true, de: "perspetiva" });
ve("isolar em perspetiva, sem a névoa", so(r, "verde", "azul"), r);
r = await t("dentro", { no: "Alvo/Dentro", isolar: true });
ve("isolar um filho esconde o pai", so(r, "azul"), r);
r = await t("robo", { no: "Robo", isolar: true });
ve(
  "isolar um modelo",
  r.vermelho.n < 1000 &&
    r.verde.n < 1000 &&
    +r.t.match(/([\d]+) triângulos/)[1] > 50 &&
    r.t.includes("0 erros"),
  r,
);
r = await t("fumo", { no: "Fumo", isolar: true });
ve("isolar partículas", so(r, "azul"), r);
r = await t("guarda", { no: "Guarda", isolar: true });
ve("isolar um nó do projeto", so(r, "azul"), r);
r = await t("naoguarda", { no: "NaoGuarda", isolar: true });
ve(
  "isolar um nó que não guarda o que desenha: vê-se à mesma, sem os outros",
  r.azul.n > 1500 && r.vermelho.n === 0 && r.verde.n === 0,
  r,
);
r = await t("falta", { isolar: true });
ve("isolar sem dizer o nó dá um erro claro", r.mal && r.t.includes("«no»"), r.t);
f.fechar();
console.log(`\n${certo} certos, ${mal} falhados`);
setTimeout(() => {
  try {
    rmSync(obra, { recursive: true, force: true });
  } catch {
    /* em uso */
  }
  process.exit(mal ? 1 : 0);
}, 2200);
