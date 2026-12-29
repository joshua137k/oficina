// Os movimentos prontos (Mesh2Motion e mocap) para o painel Movimentos do editor: procurar, reconhecer o esqueleto de um modelo,
// dar cada um num .glb que o motor lê, e juntá-los ao modelo. Junta sem Blender: só acrescenta ao ficheiro, e o resto fica igual.
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { interpretarGltf } from "../../motores/GameEngine/motor/r3d/gltf.js";
import { ossosDe, porNoEsqueleto } from "../editor/esqueleto.js";
import { TOOLS } from "./caminhos.mjs";
import { GlbComAnimacoes, fazerGlb, jsonDoGlb, partirGlb } from "./glb.mjs";
import { ficheiroAnimado } from "./poses.mjs";
import { Erro, dentro, gravar } from "./projetos.mjs";

const RECURSOS = join(TOOLS, "Mesh2Motion", "static", "assets");
/** A versão pública não traz os movimentos prontos: o editor nem mostra o painel. @returns {boolean} */
export const temMovimentos = () => existsSync(join(RECURSOS, "manifest.json"));
let lido = null; // { quando, rigs }
function rigs() {
  const f = join(RECURSOS, "manifest.json");
  if (!existsSync(f)) throw new Erro("não encontrei os movimentos em tools/Mesh2Motion", 404);
  const quando = statSync(f).mtimeMs;
  if (lido?.quando !== quando)
    lido = { quando, rigs: JSON.parse(readFileSync(f, "utf8")).rigs, ossos: new Map() };
  return lido.rigs;
}
function ossosDoRig(nome) {
  const r = rigs()[nome];
  if (!lido.ossos.has(nome)) {
    const j = jsonDoGlb(readFileSync(join(RECURSOS, r.skeleton.file ?? r.skeleton)));
    lido.ossos.set(
      nome,
      (j.skins?.[0]?.joints ?? j.nodes.map((_, i) => i)).map((i) => j.nodes[i].name),
    );
  }
  return lido.ossos.get(nome);
}
/** O esqueleto conhecido com mais ossos iguais aos do modelo: { rig, certos, total }. rig é null se menos de metade condiz. */
export function rigDe(ossos) {
  const tem = new Set(ossos);
  let melhor = { rig: null, certos: 0, total: 0 };
  for (const nome of Object.keys(rigs())) {
    const l = ossosDoRig(nome);
    const certos = l.filter((o) => tem.has(o)).length;
    if (certos > melhor.certos) melhor = { rig: nome, certos, total: l.length };
  }
  return melhor.certos * 2 >= melhor.total ? melhor : { ...melhor, rig: null };
}

// os nomes estão em inglês; quem procura escreve em português
const PT = {
  andar: "walk",
  anda: "walk",
  caminhar: "walk",
  correr: "run",
  corrida: "run",
  trote: "jog",
  saltar: "jump",
  salto: "jump",
  dancar: "dance",
  danca: "dance",
  atacar: "attack",
  ataque: "attack",
  espada: "sword",
  escudo: "shield",
  arco: "bow",
  pistola: "pistol",
  arma: "gun",
  disparar: "shoot",
  tiro: "shoot",
  murro: "punch",
  soco: "punch",
  pontape: "kick",
  chutar: "kick",
  lutar: "fight",
  luta: "fight",
  defender: "block",
  bloquear: "block",
  esquivar: "dodge",
  rolar: "roll",
  morrer: "death",
  morte: "death",
  cair: "fall",
  queda: "fall",
  sentar: "sit",
  sentado: "sit",
  levantar: "stand",
  parado: "idle",
  esperar: "idle",
  repouso: "idle",
  falar: "talk",
  conversar: "talk",
  acenar: "wave",
  aplaudir: "clap",
  rir: "laugh",
  chorar: "cry",
  zangado: "angry",
  triste: "sad",
  feliz: "happy",
  nadar: "swim",
  voar: "fly",
  trepar: "climb",
  escalar: "climb",
  agachar: "crouch",
  agachado: "crouch",
  rastejar: "crawl",
  empurrar: "push",
  puxar: "pull",
  apanhar: "pick",
  atirar: "throw",
  lancar: "throw",
  conduzir: "driv",
  beber: "drink",
  comer: "eat",
  dormir: "sleep",
  feitico: "spell",
  magia: "spell",
  bola: "ball",
  futebol: "soccer",
  velho: "old",
  bebado: "drunk",
  tras: "back",
  esquerda: "left",
  direita: "right",
  frente: "forward",
  virar: "turn",
  rodar: "turn",
  morder: "bite",
  ladrar: "bark",
  coxear: "limp",
  zombie: "zombie",
};
const simples = (s) =>
  String(s)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
// o que cada fonte deixa fazer: tools/mocap-fontes/README.md
const FONTES = [
  ["bandai", "Bandai Namco", "Só uso não comercial, com atribuição (CC BY-NC 4.0)"],
  ["cmu", "CMU", "Livre em jogos. Não se podem vender os movimentos em si"],
  ["mocaponline", "MoCap Online", "Vê a licença do pacote antes de publicar"],
  ["100style", "100STYLE", "Livre com atribuição (CC BY 4.0)"],
  ["quaternius", "Quaternius", "Livre (CC0)"],
  ["ual", "Quaternius", "Livre (CC0)"],
];
const NAO_SAO_ASSUNTO = new Set([...FONTES.map((f) => f[0]), "motion-capture", "style"]);
const fonteDe = (a) => {
  const f = FONTES.find(([t]) => a.tags?.includes(t));
  return f
    ? { fonte: f[1], licenca: f[2], livre: f[0] !== "bandai" && f[0] !== "mocaponline" }
    : { fonte: "Mesh2Motion", licenca: "Livre (CC0)", livre: true };
};

/** { rig, texto, assunto, livres, desde, limite } → { total, itens, assuntos }. Todas as palavras têm de aparecer no nome, na fonte ou nas etiquetas. */
export function procurarMovimentos({
  rig,
  texto = "",
  assunto = "",
  livres = false,
  desde = 0,
  limite = 60,
}) {
  const r = Object.hasOwn(rigs(), rig ?? "") ? rigs()[rig] : null;
  if (!r) throw new Erro("esqueleto desconhecido: " + rig, 404);
  const palavras = simples(texto)
    .split(/[\s_]+/)
    .filter(Boolean)
    .map((p) => [p, PT[p]].filter(Boolean));
  const assuntos = {};
  for (const a of r.animations)
    for (const t of a.tags ?? []) if (!NAO_SAO_ASSUNTO.has(t)) assuntos[t] = (assuntos[t] ?? 0) + 1;
  const l = r.animations.filter((a) => {
    if ((assunto && !a.tags?.includes(assunto)) || (livres && !fonteDe(a).livre)) return false;
    const s = simples(`${a.name} ${a.source ?? ""} ${(a.tags ?? []).join(" ")}`).replace(/_/g, " ");
    return palavras.every((p) => p.some((q) => s.includes(q)));
  });
  return {
    total: l.length,
    assuntos,
    itens: l
      .slice(desde, desde + Math.min(200, limite))
      .map((a) => ({ nome: a.name, duracao: a.duration, repete: !!a.loop, ...fonteDe(a) })),
  };
}

/** Um movimento em .glb sem compressão. */
export function movimentoGlb(rig, nome) {
  const a = Object.hasOwn(rigs(), rig) ? rigs()[rig].animations.find((x) => x.name === nome) : null;
  if (!a) throw new Erro("não há este movimento: " + nome, 404);
  return semCompressao(readFileSync(join(RECURSOS, a.file)));
}

const lerGltf = (b) =>
  interpretarGltf(Uint8Array.from(b).buffer, () => {
    throw new Error("falta um ficheiro ao lado");
  });
/** Junta movimentos (nomes) a um modelo em bytes. Devolve { dados, juntos, ja }: ja são os que o modelo já tinha. */
export async function comMovimentos(bytes, rig, nomes) {
  const glb = new GlbComAnimacoes(bytes);
  const { asset, scene, scenes, nodes = [], skins = [] } = glb.json;
  const ha = new Set(glb.nomes);
  // do modelo só interessam os ossos: sem malhas nem imagens lê-se depressa e em qualquer lado
  const leve = {
    asset,
    scene,
    scenes,
    nodes: nodes.map(({ mesh, ...no }) => no),
    skins: skins.map(({ inverseBindMatrices, ...pele }) => pele),
  };
  const alvo = await lerGltf(Buffer.from(JSON.stringify(leve)));
  if (!ossosDe(alvo).length) throw new Erro("este modelo não tem ossos");
  const pedidos = [...new Set(nomes)];
  const juntos = pedidos.filter((nome) => !ha.has(nome));
  const ja = pedidos.filter((nome) => ha.has(nome));
  for (const nome of juntos) {
    const { clip } = porNoEsqueleto(alvo, await lerGltf(movimentoGlb(rig, nome)));
    if (!clip.canais.length)
      throw new Erro(`«${nome}» não tem nenhum osso em comum com este modelo`);
    glb.juntar(nome, clip.canais);
  }
  return { dados: juntos.length ? glb.fechar() : bytes, juntos, ja };
}
/** Junta-os a um modelo de um projeto. O original não muda: nasce um «-animado» ao lado. Um que já seja «-animado» recebe-os ele próprio. */
export async function juntarMovimentos(p, caminho, rig, nomes) {
  if (!/\.(glb|gltf)$/i.test(caminho)) throw new Erro("só junto movimentos a .glb e .gltf");
  if (!Array.isArray(nomes) || !nomes.length || nomes.length > 60)
    throw new Erro("escolhe entre 1 e 60 movimentos");
  const r = await comMovimentos(readFileSync(dentro(p, caminho)), rig, nomes);
  if (!r.juntos.length) return { caminho, juntos: [], ja: r.ja };
  const novo = ficheiroAnimado(p, caminho);
  gravar(p, novo, r.dados);
  return { caminho: novo, juntos: r.juntos, ja: r.ja };
}

// ---------- EXT_meshopt_compression, só o que os movimentos usam: atributos, com os filtros dos quaterniões e dos expoentes ----------
export function semCompressao(b) {
  const { json: j, dados: bin } = partirGlb(b);
  const X = "EXT_meshopt_compression";
  const partes = [];
  if (!j.extensionsRequired?.includes(X)) return b;
  let o = 0;
  for (const v of j.bufferViews) {
    const c = v.extensions?.[X];
    const q = c
      ? abrir(bin.subarray(c.byteOffset ?? 0, (c.byteOffset ?? 0) + c.byteLength), c)
      : bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
    if (c && v.extensions) {
      delete v.extensions[X];
      if (!Object.keys(v.extensions).length) delete v.extensions;
    }
    v.buffer = 0;
    v.byteOffset = o;
    v.byteLength = q.length;
    partes.push(q, Buffer.alloc(-q.length & 3));
    o += q.length + (-q.length & 3);
  }
  j.buffers = [{ byteLength: o }];
  for (const k of ["extensionsUsed", "extensionsRequired"]) {
    j[k] = (j[k] ?? []).filter((e) => e !== X);
    if (!j[k].length) delete j[k];
  }
  return fazerGlb(j, Buffer.concat(partes));
}
function abrir(d, { mode, filter = "NONE", byteStride: passo, count: n }) {
  if (mode !== "ATTRIBUTES" || d[0] !== 0xa0)
    throw new Erro(`compressão desconhecida neste movimento (${mode}, ${d[0]})`);
  const s = Buffer.alloc(n * passo);
  const porBloco = Math.min(256, Math.floor(8192 / passo) & ~15);
  const antes = Uint8Array.from(d.subarray(d.length - passo));
  const dif = new Uint8Array(256);
  let p = 1;
  for (let v0 = 0; v0 < n; v0 += porBloco) {
    const quantos = Math.min(porBloco, n - v0);
    const grupos = Math.ceil(quantos / 16);
    for (let k = 0; k < passo; k++) {
      const cab = p;
      p += Math.ceil(grupos / 4);
      for (let g = 0; g < grupos; g++) {
        const bits = [0, 2, 4, 8][(d[cab + (g >> 2)] >> ((g & 3) * 2)) & 3];
        const o = g * 16;
        if (!bits) dif.fill(0, o, o + 16);
        else if (bits === 8) {
          dif.set(d.subarray(p, p + 16), o);
          p += 16;
        } else {
          const cheio = (1 << bits) - 1;
          const cada = 8 / bits;
          const base = p;
          p += 2 * bits;
          for (let i = 0; i < 16; i++) {
            const x = (d[base + Math.floor(i / cada)] >> (8 - bits - (i % cada) * bits)) & cheio;
            dif[o + i] = x === cheio ? d[p++] : x;
          }
        }
      }
      for (let i = 0; i < quantos; i++) {
        const z = dif[i];
        antes[k] += (z >> 1) ^ -(z & 1);
        s[(v0 + i) * passo + k] = antes[k];
      }
    }
  }
  if (filter === "QUATERNION")
    for (let o = 0; o < s.length; o += 8) {
      const w = s.readInt16LE(o + 6);
      const e = Math.SQRT1_2 / (w | 3);
      const q = [0, 2, 4].map((k) => s.readInt16LE(o + k) * e);
      const r = Math.sqrt(Math.max(0, 1 - q[0] ** 2 - q[1] ** 2 - q[2] ** 2));
      [r, ...q].forEach((v, i) =>
        s.writeInt16LE(Math.round(v * 32767), o + (((w & 3) + i) % 4) * 2),
      );
    }
  else if (filter === "EXPONENTIAL")
    for (let o = 0; o < s.length; o += 4) {
      const v = s.readInt32LE(o);
      s.writeFloatLE(2 ** (v >> 24) * ((v << 8) >> 8), o);
    }
  else if (filter !== "NONE") throw new Erro("compressão desconhecida neste movimento: " + filter);
  return s;
}
