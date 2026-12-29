#!/usr/bin/env node
// Gera o modelo de exemplo: um robô com esqueleto, textura e as animações "parado", "andar" e "saltar".
// É feito por este código, por isso não tem licença de terceiros.
//   node ferramentas/sprites/exemplo-robot.mjs [saida.glb]
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { png } from "./png.mjs";

const saida = resolve(
  process.argv[2] ??
    resolve(dirname(fileURLToPath(import.meta.url)), "../../exemplos/modelos/robot.glb"),
);

// ossos: nome, pai, posição absoluta na pose de repouso (o robô olha para +Z; a esquerda dele é +X)
const OSSOS = [
  ["anca", -1, [0, 0.74, 0]],
  ["tronco", 0, [0, 0.84, 0]],
  ["cabeca", 1, [0, 1.32, 0]],
  ["bracoE", 1, [0.31, 1.24, 0]],
  ["anteE", 3, [0.31, 0.98, 0]],
  ["bracoD", 1, [-0.31, 1.24, 0]],
  ["anteD", 5, [-0.31, 0.98, 0]],
  ["coxaE", 0, [0.12, 0.72, 0]],
  ["canelaE", 7, [0.12, 0.39, 0]],
  ["coxaD", 0, [-0.12, 0.72, 0]],
  ["canelaD", 9, [-0.12, 0.39, 0]],
];
const osso = Object.fromEntries(OSSOS.map(([n], i) => [n, i]));

// cores em sRGB
const MATERIAIS = [
  { nome: "chapa", cor: "#e8a13a", rugosidade: 0.45 },
  { nome: "escuro", cor: "#3b4252", rugosidade: 0.6 },
  { nome: "claro", cor: "#dfe6ee", rugosidade: 0.35 },
  { nome: "visor", cor: "#7ff3ff", rugosidade: 0.2, emite: 0.9 },
  { nome: "painel", cor: "#ffffff", rugosidade: 0.5, textura: true },
];

// peças: material, osso, centro, tamanho
const PECAS = [
  [1, "anca", [0, 0.75, 0], [0.34, 0.13, 0.22]],
  [0, "tronco", [0, 1.07, 0], [0.46, 0.46, 0.28]],
  [4, "tronco", [0, 1.09, 0.145], [0.26, 0.2, 0.012]],
  [1, "tronco", [0, 0.85, 0], [0.28, 0.06, 0.2]],
  [2, "cabeca", [0, 1.49, 0], [0.38, 0.3, 0.32]],
  [3, "cabeca", [0, 1.52, 0.162], [0.28, 0.085, 0.015]],
  [1, "cabeca", [0, 1.69, 0], [0.03, 0.12, 0.03]],
  [0, "cabeca", [0, 1.77, 0], [0.075, 0.075, 0.075]],
];
for (const [lado, s] of [
  ["E", 1],
  ["D", -1],
]) {
  PECAS.push(
    [2, "braco" + lado, [0.31 * s, 1.13, 0], [0.13, 0.27, 0.15]],
    [1, "ante" + lado, [0.31 * s, 0.87, 0], [0.1, 0.25, 0.12]],
    [0, "ante" + lado, [0.31 * s, 0.72, 0], [0.13, 0.09, 0.15]],
    [1, "coxa" + lado, [0.12 * s, 0.55, 0], [0.15, 0.33, 0.17]],
    [2, "canela" + lado, [0.12 * s, 0.24, 0], [0.14, 0.3, 0.16]],
    [0, "canela" + lado, [0.12 * s, 0.05, 0.04], [0.18, 0.1, 0.28]],
  );
}

// ---------- escrita do GLB ----------
const pedacos = [];
let tamanho = 0;
const vistas = [];
const acessores = [];

function vista(dados, alvo) {
  const bytes = Buffer.from(dados.buffer, dados.byteOffset, dados.byteLength);
  const enchimento = Buffer.alloc((4 - (bytes.length % 4)) % 4);
  vistas.push({
    buffer: 0,
    byteOffset: tamanho,
    byteLength: bytes.length,
    ...(alvo ? { target: alvo } : {}),
  });
  pedacos.push(bytes, enchimento);
  tamanho += bytes.length + enchimento.length;
  return vistas.length - 1;
}

function acessor(dados, tipo, comp, alvo, limites = false) {
  const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[tipo];
  const a = {
    bufferView: vista(dados, alvo),
    componentType: comp,
    count: dados.length / n,
    type: tipo,
  };
  if (limites) {
    a.min = Array.from({ length: n }, (_, k) => Math.min(...dados.filter((_, i) => i % n === k)));
    a.max = Array.from({ length: n }, (_, k) => Math.max(...dados.filter((_, i) => i % n === k)));
  }
  acessores.push(a);
  return acessores.length - 1;
}

const FACES = [
  [
    [1, 0, 0],
    [0, 0, -1],
    [0, 1, 0],
  ],
  [
    [-1, 0, 0],
    [0, 0, 1],
    [0, 1, 0],
  ],
  [
    [0, 1, 0],
    [1, 0, 0],
    [0, 0, -1],
  ],
  [
    [0, -1, 0],
    [1, 0, 0],
    [0, 0, 1],
  ],
  [
    [0, 0, 1],
    [1, 0, 0],
    [0, 1, 0],
  ],
  [
    [0, 0, -1],
    [-1, 0, 0],
    [0, 1, 0],
  ],
];

const primitivas = MATERIAIS.map((_, m) => {
  const pos = [];
  const nor = [];
  const uv = [];
  const jun = [];
  const pes = [];
  const idx = [];
  for (const [mat, nome, c, t] of PECAS) {
    if (mat !== m) continue;
    for (const [f, d, s] of FACES) {
      const base = pos.length / 3;
      for (const [x, y] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        for (let k = 0; k < 3; k++) pos.push(c[k] + (f[k] + d[k] * x + s[k] * y) * (t[k] / 2));
        nor.push(...f);
        uv.push((x + 1) / 2, (1 - y) / 2);
        jun.push(osso[nome], 0, 0, 0);
        pes.push(1, 0, 0, 0);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  return {
    attributes: {
      POSITION: acessor(new Float32Array(pos), "VEC3", 5126, 34962, true),
      NORMAL: acessor(new Float32Array(nor), "VEC3", 5126, 34962),
      TEXCOORD_0: acessor(new Float32Array(uv), "VEC2", 5126, 34962),
      JOINTS_0: acessor(new Uint8Array(jun), "VEC4", 5121, 34962),
      WEIGHTS_0: acessor(new Float32Array(pes), "VEC4", 5126, 34962),
    },
    indices: acessor(new Uint16Array(idx), "SCALAR", 5123, 34963),
    material: m,
  };
});

// textura do painel do peito
const T = 32;
const img = new Uint8Array(T * T * 4);
for (let y = 0; y < T; y++)
  for (let x = 0; x < T; x++) {
    const borda = x < 2 || y < 2 || x >= T - 2 || y >= T - 2;
    const barra = y > 20 && y < 27 && x > 4 && x < 27 && x % 4 < 3;
    const luz = Math.hypot(x - 10, y - 11) < 5;
    const luz2 = Math.hypot(x - 22, y - 11) < 3.5;
    const c = borda
      ? [70, 78, 96]
      : luz
        ? [255, 92, 92]
        : luz2
          ? [120, 240, 140]
          : barra
            ? [255, 210, 90]
            : [40, 46, 60];
    img.set([...c, 255], (y * T + x) * 4);
  }
const vistaImagem = vista(png(T, T, img));

// matrizes inversas da pose de repouso (só há translações)
const inversas = new Float32Array(OSSOS.length * 16);
OSSOS.forEach(([, , p], i) =>
  inversas.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -p[0], -p[1], -p[2], 1], i * 16),
);
const acInversas = acessor(inversas, "MAT4", 5126);

const nos = OSSOS.map(([nome, pai, p]) => {
  const base = pai < 0 ? [0, 0, 0] : OSSOS[pai][2];
  return { name: nome, translation: p.map((v, k) => +(v - base[k]).toFixed(5)), children: [] };
});
OSSOS.forEach(([, pai], i) => {
  if (pai >= 0) nos[pai].children.push(i);
});
nos.forEach((n) => {
  if (!n.children.length) delete n.children;
});
nos.push({ name: "corpo", mesh: 0, skin: 0 });

// ---------- animações ----------
const GRAUS = Math.PI / 180;
const SEN = (f) => Math.sin(f * Math.PI * 2);
const quatX = (g) => [Math.sin((g * GRAUS) / 2), 0, 0, Math.cos((g * GRAUS) / 2)];
const quatY = (g) => [0, Math.sin((g * GRAUS) / 2), 0, Math.cos((g * GRAUS) / 2)];
const quatZ = (g) => [0, 0, Math.sin((g * GRAUS) / 2), Math.cos((g * GRAUS) / 2)];

/** rot: { osso: fase => quaternião }, anca: fase => [dx, dy, dz]; fase vai de 0 a 1. */
function animacao(nome, duracao, chaves, rot, anca) {
  const tempos = Float32Array.from({ length: chaves + 1 }, (_, i) => (i / chaves) * duracao);
  const entrada = acessor(tempos, "SCALAR", 5126, undefined, true);
  const samplers = [];
  const channels = [];
  const canal = (no, path, valores, tipo) => {
    samplers.push({
      input: entrada,
      output: acessor(new Float32Array(valores), tipo, 5126),
      interpolation: "LINEAR",
    });
    channels.push({ sampler: samplers.length - 1, target: { node: no, path } });
  };
  for (const [nomeOsso, f] of Object.entries(rot))
    canal(
      osso[nomeOsso],
      "rotation",
      Array.from({ length: chaves + 1 }, (_, i) => f(i / chaves)).flat(),
      "VEC4",
    );
  if (anca) {
    const base = nos[osso.anca].translation;
    canal(
      osso.anca,
      "translation",
      Array.from({ length: chaves + 1 }, (_, i) =>
        anca(i / chaves).map((v, k) => v + base[k]),
      ).flat(),
      "VEC3",
    );
  }
  return { name: nome, samplers, channels };
}

// rotação negativa em X leva um membro para a frente (+Z)
const animacoes = [
  animacao(
    "parado",
    2,
    16,
    {
      tronco: (f) => quatX(1.5 * SEN(f)),
      cabeca: (f) => quatY(14 * SEN(f)),
      bracoE: (f) => quatZ(5 + 2 * SEN(f)),
      bracoD: (f) => quatZ(-5 - 2 * SEN(f)),
      anteE: () => quatX(-8),
      anteD: () => quatX(-8),
    },
    (f) => [0, 0.012 * SEN(f), 0],
  ),
  animacao(
    "andar",
    0.8,
    16,
    {
      coxaE: (f) => quatX(-32 * SEN(f)),
      coxaD: (f) => quatX(32 * SEN(f)),
      canelaE: (f) => quatX(8 + 50 * Math.max(0, Math.cos(f * Math.PI * 2))),
      canelaD: (f) => quatX(8 + 50 * Math.max(0, -Math.cos(f * Math.PI * 2))),
      bracoE: (f) => quatX(28 * SEN(f)),
      bracoD: (f) => quatX(-28 * SEN(f)),
      anteE: () => quatX(-22),
      anteD: () => quatX(-22),
      tronco: () => quatX(5),
    },
    (f) => [0, 0.03 * Math.abs(Math.cos(f * Math.PI * 2)) - 0.015, 0],
  ),
  animacao(
    "saltar",
    0.6,
    12,
    (() => {
      // 0: agacha; meio: esticado com os braços no ar; fim: pernas recolhidas
      const curva = (a, b, c) => (f) =>
        f < 0.5 ? a + (b - a) * (f * 2) : b + (c - b) * (f * 2 - 1);
      const x = (a, b, c) => (f) => quatX(curva(a, b, c)(f));
      return {
        coxaE: x(-40, 5, -35),
        coxaD: x(-40, 5, -20),
        canelaE: x(75, 5, 60),
        canelaD: x(75, 5, 40),
        bracoE: x(30, -150, -120),
        bracoD: x(30, -150, -120),
        anteE: x(-20, -10, -35),
        anteD: x(-20, -10, -35),
        tronco: x(18, -4, 4),
      };
    })(),
    (f) => [0, f < 0.5 ? -0.12 * (1 - f * 2) : 0, 0],
  ),
];

const json = {
  asset: { version: "2.0", generator: "GameEngine exemplo-robot" },
  scene: 0,
  scenes: [{ nodes: [osso.anca, OSSOS.length] }],
  nodes: nos,
  meshes: [{ name: "robot", primitives: primitivas }],
  skins: [{ joints: OSSOS.map((_, i) => i), inverseBindMatrices: acInversas, skeleton: osso.anca }],
  materials: MATERIAIS.map((m) => {
    const linear = [1, 3, 5].map((i) => {
      const c = parseInt(m.cor.slice(i, i + 2), 16) / 255;
      return +(c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).toFixed(5);
    });
    return {
      name: m.nome,
      pbrMetallicRoughness: {
        baseColorFactor: [...linear, 1],
        metallicFactor: 0,
        roughnessFactor: m.rugosidade,
        ...(m.textura ? { baseColorTexture: { index: 0 } } : {}),
      },
      ...(m.emite ? { emissiveFactor: linear.map((v) => +(v * m.emite).toFixed(5)) } : {}),
    };
  }),
  images: [{ bufferView: vistaImagem, mimeType: "image/png" }],
  textures: [{ source: 0 }],
  animations: animacoes,
  accessors: acessores,
  bufferViews: vistas,
  buffers: [{ byteLength: tamanho }],
};

let texto = Buffer.from(JSON.stringify(json));
texto = Buffer.concat([texto, Buffer.alloc((4 - (texto.length % 4)) % 4, 0x20)]);
const binario = Buffer.concat(pedacos);
const cabeca = (a, b) => {
  const c = Buffer.alloc(8);
  c.writeUInt32LE(a, 0);
  c.writeUInt32LE(b, 4);
  return c;
};
const total = 12 + 8 + texto.length + 8 + binario.length;
const topo = Buffer.alloc(12);
topo.writeUInt32LE(0x46546c67, 0);
topo.writeUInt32LE(2, 4);
topo.writeUInt32LE(total, 8);
mkdirSync(dirname(saida), { recursive: true });
writeFileSync(
  saida,
  Buffer.concat([
    topo,
    cabeca(texto.length, 0x4e4f534a),
    texto,
    cabeca(binario.length, 0x004e4942),
    binario,
  ]),
);
console.log(
  `${saida}: ${total} bytes, ${OSSOS.length} ossos, animações ${animacoes.map((a) => a.name).join(", ")}`,
);
