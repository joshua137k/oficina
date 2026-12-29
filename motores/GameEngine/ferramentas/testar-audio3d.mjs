// Testes do núcleo de áudio 3D (Acoustic Engine em WebAssembly) no Node. Não precisa de navegador nem de colunas.
//   node ferramentas/testar-audio3d.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { criarNucleo } from "../motor/audio3d/nucleo.js";

const pasta = join(dirname(fileURLToPath(import.meta.url)), "..", "motor", "audio3d");
let falhas = 0;
const ok = (cond, msg, extra = "") => {
  console.log((cond ? "  ok  " : " FALHA ") + msg + (extra ? "  (" + extra + ")" : ""));
  if (!cond) falhas++;
};
const energia = (v) => v.reduce((s, x) => s + x * x, 0);
const novo = () =>
  criarNucleo({
    wasm: readFileSync(join(pasta, "acustica.wasm")),
    hrtf: readFileSync(join(pasta, "hrtf.bin")),
  });

// ---------- HRTF: lado e orientação da cabeça ----------
{
  console.log("HRTF");
  const n = await novo();
  ok(
    n.medicoes === 368 && n.taps === 128,
    "368 medições de 128 amostras",
    `${n.medicoes} x ${n.taps}`,
  );
  const lado = (dx, dy, dz, yaw = 0) => {
    const h = n.hrir(dx, dy, dz, yaw);
    return [energia(h.slice(0, n.taps)), energia(h.slice(n.taps))];
  };
  let [L, R] = lado(1, 0, 0);
  ok(R > 2 * L, "fonte à direita: o ouvido direito domina", `L=${L.toFixed(2)} R=${R.toFixed(2)}`);
  [L, R] = lado(-1, 0, 0);
  ok(
    L > 2 * R,
    "fonte à esquerda: o ouvido esquerdo domina",
    `L=${L.toFixed(2)} R=${R.toFixed(2)}`,
  );
  [L, R] = lado(0, 0, -1);
  ok(
    Math.abs(L - R) < 0.15 * (L + R),
    "fonte à frente: ouvidos equilibrados",
    `L=${L.toFixed(2)} R=${R.toFixed(2)}`,
  );
  [L, R] = lado(1, 0, 0, 90); // cabeça virada para +X: a fonte em +X fica à frente
  ok(
    Math.abs(L - R) < 0.15 * (L + R),
    "cabeça virada para a fonte (yaw 90): fica à frente",
    `L=${L.toFixed(2)} R=${R.toFixed(2)}`,
  );
  [L, R] = lado(1, 0, 0, 180); // cabeça virada para +Z (costas para +X... a fonte fica à esquerda)
  ok(
    L > 2 * R,
    "cabeça virada para trás (yaw 180): a fonte da direita passa à esquerda",
    `L=${L.toFixed(2)} R=${R.toFixed(2)}`,
  );
  const media =
    (energia(n.hrir(0, 0, -1)) / 2 +
      energia(n.hrir(1, 0, 0)) / 2 +
      energia(n.hrir(-1, 0.3, 0.5)) / 2) /
    3;
  ok(
    media > 0.4 && media < 2.5,
    "energia média por ouvido ≈ 1 (o nível 1/distância fica certo)",
    media.toFixed(2),
  );
}

// ---------- Salas: caverna fechada contra espaço aberto ----------
{
  console.log("Sala");
  const n = await novo();
  n.caixa([0, 5, 0], [30, 10, 20], "rocha"); // «caverna»: 30 x 10 x 20 m, vista por dentro
  n.fecharCena();
  let t0 = performance.now();
  const caverna = n.calcularSalaAgora([0, 1.6, 0], { maxSegundos: 12 });
  const curta = await (async () => {
    const m = await novo();
    m.caixa([0, 5, 0], [30, 10, 20], "rocha");
    m.fecharCena();
    return m.calcularSalaAgora([0, 1.6, 0]);
  })();
  ok(
    curta.amostras === 3 * 44100 && curta.info.rt60Real > 12,
    "limite de duração: a resposta fica com 3 s mas o RT60 real continua a ser medido",
    `${curta.info.rt60Real.toFixed(1)} s`,
  );
  const ms = performance.now() - t0;
  console.log(
    "   caverna:",
    JSON.stringify(
      Object.fromEntries(Object.entries(caverna.info).map(([k, v]) => [k, +v.toFixed(3)])),
    ),
    `${ms.toFixed(0)} ms`,
  );
  ok(
    caverna.amostras > 5 * 44100,
    "caverna: resposta de sala com mais de 5 s",
    `${(caverna.amostras / 44100).toFixed(2)} s`,
  );
  ok(
    Math.abs(caverna.info.volume - 6000) / 6000 < 0.25,
    "volume estimado ≈ 6000 m³ (30x10x20)",
    caverna.info.volume.toFixed(0),
  );
  // Eyring/Sabine para esta sala: 0.161*V / (S*alpha) com alpha ~0.04 -> ~7 s
  const sabine = (0.161 * 6000) / (2 * (30 * 10 + 30 * 20 + 10 * 20) * 0.04);
  ok(
    Math.abs(caverna.info.rt60 - sabine) / sabine < 0.35,
    "RT60 perto da fórmula de Sabine",
    `${caverna.info.rt60.toFixed(2)} s contra ${sabine.toFixed(2)} s`,
  );
  ok(caverna.info.ecos > 3, "há ecos discretos das paredes", String(caverna.info.ecos));
  ok(
    Math.abs(caverna.info.nivelFinal - caverna.info.nivel) / caverna.info.nivel < 0.1,
    "nível da resposta = nível pedido pela distância crítica",
    `${caverna.info.nivelFinal.toFixed(3)} contra ${caverna.info.nivel.toFixed(3)}`,
  );
  const finito = caverna.esq.every(Number.isFinite) && caverna.dir.every(Number.isFinite);
  ok(finito, "resposta sem NaN nem infinitos");
  // decaimento: energia nos primeiros 0,5 s maior que entre 1,5 s e 2 s
  const janela = (v, a, b) => energia(v.slice(Math.floor(a * 44100), Math.floor(b * 44100)));
  ok(
    janela(caverna.esq, 0.3, 0.8) > 3 * janela(caverna.esq, 2.0, 2.5),
    "a reverberação decai com o tempo",
  );

  // mais absorção -> RT60 mais curto
  const n2 = await novo();
  n2.caixa([0, 5, 0], [30, 10, 20], "cortina");
  n2.fecharCena();
  const abafada = n2.calcularSalaAgora([0, 1.6, 0]);
  ok(
    abafada.info.rt60 < caverna.info.rt60 / 2,
    "sala forrada a cortinas: RT60 bem mais curto",
    `${abafada.info.rt60.toFixed(2)} s`,
  );
  ok(
    abafada.info.rt60Agudos < abafada.info.rt60Graves,
    "cortinas: os agudos morrem antes dos graves",
    `${abafada.info.rt60Graves.toFixed(2)} → ${abafada.info.rt60Agudos.toFixed(2)} s`,
  );

  // espaço aberto: só um chão enorme
  const n3 = await novo();
  n3.caixa([0, -0.5, 0], [400, 1, 400], "terra");
  n3.fecharCena();
  const aberto = n3.calcularSalaAgora([0, 1.6, 0]);
  ok(
    aberto.amostras === 0,
    "espaço aberto: sem reverberação (nada à volta)",
    `abertura ${(aberto.info.abertura * 100).toFixed(0)} %`,
  );

  // em fatias: dá o mesmo que de uma vez, e cada fatia é curta
  const n4 = await novo();
  n4.caixa([0, 5, 0], [30, 10, 20], "rocha");
  n4.fecharCena();
  n4.salaIniciar([0, 1.6, 0]);
  let passos = 0;
  let maior = 0;
  for (;;) {
    const a = performance.now();
    const falta = n4.salaPasso(300);
    maior = Math.max(maior, performance.now() - a);
    passos++;
    if (!falta) break;
  }
  const fatias = n4.salaTerminar();
  ok(
    fatias.amostras === curta.amostras && Math.abs(fatias.info.rt60 - curta.info.rt60) < 1e-3,
    "em fatias dá o mesmo resultado que de uma vez",
    `${passos} fatias`,
  );
  console.log(`   a maior fatia de 300 raios demorou ${maior.toFixed(2)} ms`);
}

// ---------- O mundo do exemplo: campo ao lado da entrada da caverna ----------
{
  console.log("Exemplo (campo + caverna)");
  const n = await novo();
  n.material("caverna", [0.07, 0.08, 0.1, 0.12, 0.14, 0.16, 0.18]);
  const B = (c, t, m) => n.caixa(c, t, m);
  B([0, 4, -34.5], [26, 8, 1], "caverna");
  B([-12.5, 4, -20], [1, 8, 28], "caverna");
  B([12.5, 4, -20], [1, 8, 28], "caverna");
  B([0, 8.5, -20], [26, 1, 28], "caverna");
  B([-7.75, 4, -5.5], [10.5, 8, 1], "caverna");
  B([7.75, 4, -5.5], [10.5, 8, 1], "caverna");
  B([0, 6.75, -5.5], [5, 2.5, 1], "caverna");
  B([0, 0.02, -20], [24, 0.04, 28], "caverna");
  for (const [x, z] of [
    [-6, -14],
    [6, -14],
    [-6, -26],
    [6, -26],
  ])
    B([x, 4, z], [1.6, 8, 1.6], "caverna");
  B([0, -0.5, 0], [300, 1, 300], "terra");
  B([0, 1.75, 5], [10, 3.5, 0.5], "betao");
  n.fecharCena();
  const fora = n.calcularSalaAgora([0, 1.7, 0], { raios: 7000, maxSegundos: 3.2 });
  ok(
    fora.amostras === 0,
    "no campo, mesmo ao lado da gruta: sem reverberação",
    `abertura ${(fora.info.abertura * 100).toFixed(0)} %`,
  );
  const dentro = n.calcularSalaAgora([0, 1.7, -12], { raios: 7000, maxSegundos: 3.2 });
  console.log(
    "   gruta:",
    JSON.stringify(
      Object.fromEntries(Object.entries(dentro.info).map(([k, v]) => [k, +v.toFixed(2)])),
    ),
  );
  ok(
    dentro.amostras > 2 * 44100,
    "dentro da gruta: reverberação de mais de 2 s",
    `${(dentro.amostras / 44100).toFixed(1)} s`,
  );
  ok(
    dentro.info.abertura < 0.1,
    "dentro da gruta: abertura pequena (a entrada)",
    `${(dentro.info.abertura * 100).toFixed(1)} %`,
  );
  const o = n.oclusao([0, 1.7, 0], [0, 1.5, 10]);
  ok(o.fracao === 1, "o orbe do exemplo, a 10 m atrás do muro, está tapado", JSON.stringify(o));
  const o2 = n.oclusao([0, 1.7, 0], [14, 1.5, 10]);
  ok(o2.fracao === 0, "e quando passa para lá do fim do muro, fica livre", JSON.stringify(o2));
  const o3 = n.oclusao([0, 1.7, -12], [0, 1.5, 10]);
  ok(o3.fracao === 1, "a gruta tapa o orbe que está no campo", JSON.stringify(o3));
}

// ---------- Oclusão ----------
{
  console.log("Oclusão");
  const n = await novo();
  n.caixa([0, 2, 5], [20, 4, 0.3], "betao"); // parede em z=5
  n.fecharCena();
  const ouv = [0, 1.6, 0];
  let o = n.oclusao(ouv, [0, 1.6, 10]);
  ok(o.fracao === 1 && o.paredes >= 1, "fonte atrás da parede: bloqueada", JSON.stringify(o));
  o = n.oclusao(ouv, [0, 1.6, 3]);
  ok(o.fracao === 0, "fonte antes da parede: livre", JSON.stringify(o));
  o = n.oclusao(ouv, [30, 1.6, 4]);
  ok(o.fracao === 0, "fonte para lá da ponta da parede, com linha livre", JSON.stringify(o));
  // perto da esquina, só alguns raios batem: transição suave
  const passos = [];
  for (let x = 16; x <= 24; x += 0.5) passos.push(n.oclusao(ouv, [x * 1.0, 1.6, 10]).fracao);
  console.log("   fração ao passar a esquina da parede:", passos.join(" "));
  ok(
    passos[0] === 1 && passos[passos.length - 1] === 0,
    "passa de bloqueada a livre ao contornar a parede",
  );
  ok(
    passos.some((f) => f > 0 && f < 1),
    "há valores intermédios (transição suave)",
  );
  const t0 = performance.now();
  for (let i = 0; i < 1000; i++) n.oclusao(ouv, [(i % 20) - 10, 1.6, 10]);
  console.log(`   1000 testes de oclusão: ${(performance.now() - t0).toFixed(1)} ms`);
}

console.log(falhas ? `\n${falhas} FALHA(S)` : "\ntudo certo");
process.exit(falhas ? 1 : 0);
