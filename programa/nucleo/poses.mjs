// As animações de um modelo mudadas à mão: ler, pôr ossos em poses, e gravar no .glb.
import { existsSync, readFileSync } from "node:fs";
import { interpretarGltf } from "../../motores/GameEngine/motor/r3d/gltf.js";
import {
  chavesDe,
  comDuracao,
  eGravacao,
  porChave,
  rodarMais,
  tirarChaves,
  valorDoOsso,
  valorEm,
} from "../editor/poses-editar.js";
import { GlbComAnimacoes } from "./glb.mjs";
import { Erro, dentro, gravar } from "./projetos.mjs";

const ALCANCE_DE_GRAVACAO = 0.25;
const NOME_MAIOR = 80;

/**
 * Onde se grava um modelo com animações novas. O original não muda: nasce um «-animado» ao lado.
 * Um que já seja «-animado» recebe-as ele próprio.
 * @param {object} projeto
 * @param {string} caminho
 * @returns {string}
 */
export function ficheiroAnimado(projeto, caminho) {
  const [, raiz, extensao] = caminho.match(/^(.*?)(\.\w+)$/);
  if (/-animado(-\d+)?$/.test(raiz)) return caminho;
  let novo = `${raiz}-animado${extensao}`;
  for (let vez = 2; existsSync(dentro(projeto, novo)); vez++)
    novo = `${raiz}-animado-${vez}${extensao}`;
  return novo;
}

/** Só os ossos e as animações: sem malhas nem imagens lê-se depressa. @param {GlbComAnimacoes} glb */
async function lerAnimacoes(glb) {
  const { json, _dados: dados } = glb;
  const { nodes = [], skins = [] } = json;
  const leve = {
    ...json,
    meshes: undefined,
    materials: undefined,
    textures: undefined,
    images: undefined,
    extensionsRequired: undefined,
    nodes: nodes.map(({ mesh, skin, ...no }) => no),
    skins: skins.map(({ inverseBindMatrices, ...pele }) => pele),
  };
  if (dados && json.buffers?.[0] && !json.buffers[0].uri) {
    const uri = `data:application/octet-stream;base64,${dados.toString("base64")}`;
    leve.buffers = [{ byteLength: dados.length, uri }, ...json.buffers.slice(1)];
  }
  const texto = Uint8Array.from(Buffer.from(JSON.stringify(leve)));
  return interpretarGltf(texto.buffer, () => {
    throw new Erro("este .gltf tem ficheiros ao lado: guarda-o como .glb");
  });
}

/** @param {string} nome */
function conferirNome(nome) {
  if (typeof nome !== "string" || !nome.trim() || nome.length > NOME_MAIOR)
    throw new Erro("a animação precisa de um nome");
}

/**
 * Garante uma chave no último instante: a duração no glTF é a da última chave.
 * @param {import("../editor/poses-editar.js").Clip} clip
 * @returns {import("../editor/poses-editar.js").Clip}
 */
function acabarNoFim(clip) {
  const { duracao, canais } = clip;
  const fim = Math.max(0, ...canais.map(({ tempos }) => tempos.at(-1)));
  const canal = canais.find(({ alvo }) => alvo !== "f");
  if (!canal || fim >= duracao - 1e-4) return clip;
  const { no, alvo } = canal;
  const valor = valorEm(canal, duracao);
  return porChave(clip, { no, alvo, tempo: duracao, valor, repouso: valor });
}

/**
 * Grava uma animação num modelo do projeto: troca a que tem o mesmo nome, ou junta-a.
 * @param {object} projeto
 * @param {string} caminho
 * @param {string} nome
 * @param {{ duracao: number, canais: { no: number, alvo: string, tempos: ArrayLike<number>, valores: ArrayLike<number>, modo: string }[] }} clip
 * @returns {{ caminho: string }} O ficheiro que ficou com ela.
 */
export function gravarAnimacao(projeto, caminho, nome, { duracao, canais }) {
  if (!/\.(glb|gltf)$/i.test(caminho)) throw new Erro("só gravo animações em .glb e .gltf");
  conferirNome(nome);
  const glb = new GlbComAnimacoes(readFileSync(dentro(projeto, caminho)));
  const quantosNos = glb.json.nodes?.length ?? 0;
  const certos = canais.map(({ no, alvo, tempos, valores, modo }) => {
    const [emTempos, emValores] = [Float32Array.from(tempos), Float32Array.from(valores)];
    const bom =
      Number.isInteger(no) &&
      no >= 0 &&
      no < quantosNos &&
      "trsf".includes(alvo) &&
      /^(LINEAR|STEP|CUBICSPLINE)$/.test(modo) &&
      emTempos.length > 0 &&
      [...emTempos, ...emValores].every(Number.isFinite);
    if (!bom) throw new Erro("esta animação traz um canal estragado");
    return { no, alvo, tempos: emTempos, valores: emValores, modo };
  });
  if (!certos.length) throw new Erro("a animação ainda não mexe nenhum osso");
  if (glb.nomes.includes(nome)) glb.tirar(nome);
  glb.juntar(nome, acabarNoFim({ duracao, canais: certos }).canais);
  const novo = ficheiroAnimado(projeto, caminho);
  gravar(projeto, novo, glb.fechar());
  return { caminho: novo };
}

/**
 * @typedef {object} PoseDeUmOsso
 * @property {string} osso
 * @property {number} t Segundos.
 * @property {number[]} [rodar] Graus a mais, nos eixos do modelo: X para o lado, Y para cima, Z para a frente.
 * @property {number[]} [mover] Metros a mais, nos eixos do pai do osso.
 * @property {boolean} [repouso] Volta à pose de repouso antes de rodar e de mover.
 * @property {boolean} [tirar] Tira as chaves deste instante.
 * @property {number | "tudo"} [alcance] Segundos para cada lado que acompanham.
 */

/** @param {object} clip @param {object[]} nos @param {PoseDeUmOsso} pose @param {number} alcanceNormal */
function porPose(clip, nos, pose, alcanceNormal) {
  const no = nos.findIndex(({ nome }) => nome === pose.osso);
  if (no < 0) {
    const ha = nos.map(({ nome }) => nome).filter(Boolean);
    throw new Erro(`não há o osso «${pose.osso}». Há: ${ha.join(", ")}`);
  }
  const { t: tempo, rodar, mover, repouso = false, tirar = false } = pose;
  if (!(tempo >= 0 && tempo <= clip.duracao))
    throw new Erro(`«${pose.osso}»: t tem de estar entre 0 e ${clip.duracao.toFixed(3)}`);
  for (const [nome, valor] of Object.entries({ rodar, mover }))
    if (
      valor !== undefined &&
      !(Array.isArray(valor) && valor.length === 3 && valor.every(Number.isFinite))
    )
      throw new Erro(`«${pose.osso}»: «${nome}» são três números`);
  if (tirar) return tirarChaves(clip, no, tempo);
  if (!rodar && !mover && !repouso)
    throw new Erro(`«${pose.osso}»: diz «rodar», «mover», «repouso» ou «tirar»`);
  const alcance = pose.alcance === "tudo" ? Infinity : (pose.alcance ?? alcanceNormal);
  if (!(alcance >= 0)) throw new Erro(`«${pose.osso}»: «alcance» são segundos, ou "tudo"`);
  let novo = clip;
  const por = (alvo, valor) => {
    const { [alvo]: deRepouso } = nos[no];
    novo = porChave(novo, { no, alvo, tempo, valor, repouso: Array.from(deRepouso), alcance });
  };
  if (repouso) por("r", Array.from(nos[no].r));
  if (repouso && mover) por("t", Array.from(nos[no].t));
  if (rodar) por("r", rodarMais(novo, nos, no, tempo, rodar));
  if (mover)
    por(
      "t",
      valorDoOsso(novo, nos, no, "t", tempo).map((valor, i) => valor + mover[i]),
    );
  return novo;
}

/**
 * Muda ou faz uma animação de um modelo.
 * @param {object} projeto
 * @param {string} caminho
 * @param {object} pedido
 * @param {string} pedido.animacao A que fica gravada.
 * @param {string} [pedido.de] Começa como uma cópia desta.
 * @param {number} [pedido.duracao] Segundos. Obrigatório numa animação nova sem «de».
 * @param {PoseDeUmOsso[]} pedido.poses
 * @returns {Promise<{ caminho: string, duracao: number, mudados: string[] }>}
 */
export async function mudarAnimacao(projeto, caminho, { animacao, de, duracao, poses }) {
  conferirNome(animacao);
  const { nos, animacoes } = await lerAnimacoes(
    new GlbComAnimacoes(readFileSync(dentro(projeto, caminho))),
  );
  const origem = de ?? animacao;
  const ha = Object.keys(animacoes).join(", ") || "nenhuma";
  if (de && !animacoes[de]) throw new Erro(`o modelo não tem a animação «${de}». Há: ${ha}`);
  if (!animacoes[origem] && !(duracao > 0))
    throw new Erro(`«${animacao}» é nova: diz a «duracao», ou de qual começa em «de». Há: ${ha}`);
  let clip = animacoes[origem] ?? { duracao, canais: [] };
  if (duracao > 0 && duracao !== clip.duracao) clip = comDuracao(clip, duracao);
  const alcance = eGravacao(clip) ? ALCANCE_DE_GRAVACAO : 0;
  for (const pose of poses) clip = porPose(clip, nos, pose, alcance);
  const { caminho: novo } = gravarAnimacao(projeto, caminho, animacao, clip);
  const mudados = [...new Set(poses.map(({ osso }) => osso))];
  return { caminho: novo, duracao: clip.duracao, mudados };
}

/**
 * O que há num modelo para animar.
 * @param {object} projeto
 * @param {string} caminho
 * @param {string} [animacao] Diz também as chaves desta.
 */
export async function verAnimacoes(projeto, caminho, animacao) {
  const { nos, animacoes, peles } = await lerAnimacoes(
    new GlbComAnimacoes(readFileSync(dentro(projeto, caminho))),
  );
  const daPele = new Set(peles.flatMap(({ juntas }) => juntas));
  const ossos = nos
    .map(({ nome, pai }, no) => ({ no, nome, pai: nos[pai]?.nome ?? null }))
    .filter(({ no, nome }) => nome && (!daPele.size || daPele.has(no)));
  const duracoes = Object.fromEntries(
    Object.entries(animacoes).map(([nome, { duracao }]) => [nome, +duracao.toFixed(3)]),
  );
  const clip = animacao && animacoes[animacao];
  if (animacao && !clip)
    throw new Erro(`o modelo não tem «${animacao}». Há: ${Object.keys(animacoes).join(", ")}`);
  const chaves = clip
    ? Object.fromEntries(
        ossos
          .map(({ no, nome }) => [nome, chavesDe(clip, no).map((tempo) => +tempo.toFixed(3))])
          .filter(([, tempos]) => tempos.length),
      )
    : null;
  return { animacoes: duracoes, ossos: ossos.map(({ nome, pai }) => ({ nome, pai })), chaves };
}
