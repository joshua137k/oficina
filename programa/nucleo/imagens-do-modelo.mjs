// Faz um .material.json a partir de um material de um .glb: o aspeto e as imagens que tem lá dentro.
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { MATERIAL } from "../../motores/GameEngine/motor/cena/materiais.js";
import * as P from "./projetos.mjs";

const MARCA_DO_GLB = 0x46546c67;
const TIPO_JSON = 0x4e4f534a;
const TIPO_BINARIO = 0x004e4942;
const FIM_DO_NOME = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/ktx2": "ktx2",
};

// o motor dá este nome e esta cor às partes que não têm material nenhum
const SEM_MATERIAL = "padrão";
const PADRAO = {
  pbrMetallicRoughness: { baseColorFactor: [0.8, 0.8, 0.8, 1], roughnessFactor: 0.9 },
};

/** @typedef {{ json: object, binario: Buffer | null }} Modelo */

/**
 * @param {string} caminho Um .glb ou um .gltf.
 * @returns {Modelo}
 */
function lerModelo(caminho) {
  const dados = readFileSync(caminho);
  if (dados.length < 12 || dados.readUInt32LE(0) !== MARCA_DO_GLB)
    return { json: JSON.parse(dados.toString("utf8")), binario: null };
  let json = {};
  let binario = null;
  for (let onde = 12; onde + 8 <= dados.length;) {
    const tamanho = dados.readUInt32LE(onde);
    const tipo = dados.readUInt32LE(onde + 4);
    const bocado = dados.subarray(onde + 8, onde + 8 + tamanho);
    if (tipo === TIPO_JSON) json = JSON.parse(bocado.toString("utf8"));
    if (tipo === TIPO_BINARIO) binario ??= bocado;
    onde += 8 + tamanho;
  }
  return { json, binario };
}

/**
 * Os bytes de um endereço do modelo: escrito lá dentro (data:) ou um ficheiro ao lado.
 * @param {{ pasta: string }} projeto
 * @param {string} modelo O caminho do modelo no projeto.
 * @param {string} endereco
 * @returns {Buffer}
 */
function lerEndereco(projeto, modelo, endereco) {
  const escrito = endereco.match(/^data:[^,]*;base64,(.*)$/s);
  if (escrito) return Buffer.from(escrito[1], "base64");
  const aoLado = join(dirname(modelo), decodeURIComponent(endereco)).replaceAll("\\", "/");
  return readFileSync(P.dentro(projeto, aoLado));
}

/**
 * O tipo de uma imagem, pelos primeiros bytes: o que o modelo diz pode estar errado.
 * @param {Buffer} dados
 * @returns {string} A terminação do ficheiro, ou "".
 */
function terminacaoDe(dados) {
  if (dados.length > 8 && dados.readUInt32BE(0) === 0x89504e47) return FIM_DO_NOME["image/png"];
  if (dados.length > 3 && dados.readUInt16BE(0) === 0xffd8) return FIM_DO_NOME["image/jpeg"];
  if (dados.length >= 12 && dados.readUInt32BE(0) === 0xab4b5458 && dados.readUInt32BE(4) === 0x203230bb)
    return FIM_DO_NOME["image/ktx2"];
  const eWebp = dados.length > 12 && dados.toString("latin1", 8, 12) === "WEBP";
  return eWebp ? FIM_DO_NOME["image/webp"] : "";
}

/**
 * Os bytes de uma textura do modelo.
 * @param {{ pasta: string }} projeto
 * @param {string} modelo
 * @param {Modelo} lido
 * @param {number} qual O número da textura.
 * @returns {Buffer | null}
 */
function lerTextura(projeto, modelo, { json, binario }, qual) {
  const textura = json.textures?.[qual];
  const imagem =
    json.images?.[
      textura?.extensions?.KHR_texture_basisu?.source ??
        textura?.extensions?.EXT_texture_webp?.source ??
        textura?.source
    ];
  if (!imagem) return null;
  if (imagem.uri) return lerEndereco(projeto, modelo, imagem.uri);
  const vista = json.bufferViews[imagem.bufferView];
  const { uri } = json.buffers[vista.buffer];
  const dados = uri ? lerEndereco(projeto, modelo, uri) : binario;
  const inicio = vista.byteOffset ?? 0;
  return dados?.subarray(inicio, inicio + vista.byteLength) ?? null;
}

/**
 * Grava uma imagem em recursos/. Se já lá estiver uma igual com este nome, fica essa.
 * @param {{ pasta: string }} projeto
 * @param {string} nome Sem a terminação.
 * @param {Buffer} dados
 * @returns {string} O caminho no projeto, ou "" se não for uma imagem que o motor leia.
 */
function gravarImagem(projeto, nome, dados) {
  const fim = terminacaoDe(dados);
  if (!fim) return "";
  for (let vez = 1; ; vez++) {
    const caminho = `recursos/${nome}${vez > 1 ? `-${vez}` : ""}.${fim}`;
    const inteiro = P.dentro(projeto, caminho);
    if (existsSync(inteiro)) {
      if (readFileSync(inteiro).equals(dados)) return caminho;
      continue;
    }
    P.gravar(projeto, caminho, dados);
    return caminho;
  }
}

/**
 * @param {Modelo} lido
 * @param {string} modelo
 * @param {string} nome
 */
function acharMaterial({ json }, modelo, nome) {
  const material = json.materials?.find((um) => (um.name || "") === nome);
  if (material) return material;
  if (nome === SEM_MATERIAL) return PADRAO;
  throw new P.Erro(`o modelo ${modelo} não tem o material «${nome}»`, 404);
}

/**
 * Uma cor do .glb (linear, de 0 a 1) como se escreve numa cena.
 * @param {number[]} linear
 * @returns {string}
 */
function corEscrita(linear) {
  const partes = linear.slice(0, 3).map((valor) => {
    const visto = valor <= 0.0031308 ? valor * 12.92 : 1.055 * valor ** (1 / 2.4) - 0.055;
    return Math.round(255 * Math.min(1, Math.max(0, visto)))
      .toString(16)
      .padStart(2, "0");
  });
  return `#${partes.join("")}`;
}

const arredondar = (valor) => Math.round(valor * 100) / 100;

/**
 * Quanto um material do modelo é metal, como o motor o lê (motor/r3d/gltf.js).
 * @param {object} material Como está escrito no modelo.
 * @returns {number}
 */
const metalDe = ({ pbrMetallicRoughness: pbr }) => pbr?.metallicFactor ?? (pbr ? 1 : 0);

/**
 * O aspeto de um material do modelo, sem as imagens.
 * @param {object} material Como está escrito no modelo.
 */
function aspetoSemImagens({ pbrMetallicRoughness: pbr = {}, alphaMode, alphaCutoff, doubleSided, extensions }) {
  const cor = pbr.baseColorFactor ?? [1, 1, 1, 1];
  return {
    cor: corEscrita(cor),
    brilho: arredondar(Math.max(0, 1 - (pbr.roughnessFactor ?? 1))),
    alfa: alphaMode === "BLEND" ? arredondar(cor[3]) : 1,
    duplaFace: !!doubleSided,
    semLuz: !!extensions?.KHR_materials_unlit,
    corte: alphaMode === "MASK" ? arredondar(alphaCutoff ?? 0.5) : 0,
  };
}

/**
 * Põe as imagens de um material do modelo em ficheiros do projeto.
 * @param {{ pasta: string }} projeto
 * @param {string} modelo O caminho do .glb ou .gltf no projeto.
 * @param {string} nome O nome do material lá dentro.
 * @param {boolean} [mapas] Também o mapa de normais e o de rugosidade.
 * @returns {{ textura?: string, normais?: string, rugosidade?: string, mapaMetal?: string }} As
 *   propriedades do .material.json. Só as que o material tem.
 */
export function imagensDoMaterial(projeto, modelo, nome, mapas = true) {
  const lido = lerModelo(P.dentro(projeto, modelo));
  const material = acharMaterial(lido, modelo, nome);
  const pbr = material.pbrMetallicRoughness ?? {};
  const texturas = { textura: [pbr.baseColorTexture, "cor"] };
  if (mapas) {
    texturas.normais = [material.normalTexture, "normais"];
    texturas.rugosidade = [pbr.metallicRoughnessTexture, "rugosidade"];
  }
  const doModelo = basename(modelo).replace(/\.gl(b|tf)$/i, "");
  const limpo = `${doModelo}-${nome || "material"}`.replace(/[\\/:*?"<>|]/g, "");
  const saida = {};
  for (const [prop, [textura, sufixo]] of Object.entries(texturas)) {
    const dados = textura ? lerTextura(projeto, modelo, lido, textura.index) : null;
    const caminho = dados ? gravarImagem(projeto, `${limpo}-${sufixo}`, dados) : "";
    if (caminho) saida[prop] = caminho;
  }
  // no .glb, o metal vem no azul da mesma imagem
  if (saida.rugosidade && metalDe(material) > 0) saida.mapaMetal = saida.rugosidade;
  return saida;
}

/**
 * O que escrever num .material.json para ficar com o aspeto deste material. As imagens saem para
 * recursos/. A luz própria não vem: no modelo é uma cor, e aqui é só uma força.
 * @param {{ pasta: string }} projeto
 * @param {string} modelo
 * @param {string} nome
 * @param {boolean} [mapas] Também o mapa de normais e o de rugosidade.
 * @returns {Record<string, unknown>} Só o que não é o valor de origem.
 */
export function aspetoDoMaterial(projeto, modelo, nome, mapas = true) {
  const { json } = lerModelo(P.dentro(projeto, modelo));
  const material = acharMaterial({ json, binario: null }, modelo, nome);
  const todo = {
    ...aspetoSemImagens(material),
    metal: mapas ? arredondar(metalDe(material)) : 0,
    ...imagensDoMaterial(projeto, modelo, nome, mapas),
  };
  return Object.fromEntries(
    Object.entries(todo).filter(([prop, valor]) => valor !== MATERIAL[prop].valor),
  );
}

/**
 * Faz o ficheiro do material. Não escreve por cima de outro.
 * @param {{ pasta: string }} projeto
 * @param {string} modelo
 * @param {string} nome
 * @param {{ mapas?: boolean, ficheiro?: string }} [opcoes] ficheiro: por omissão,
 *   recursos/<nome>.material.json.
 * @returns {{ ficheiro: string, valores: Record<string, unknown> }}
 */
export function fazerMaterial(projeto, modelo, nome, { mapas = true, ficheiro } = {}) {
  const limpo = (nome || "material").replace(/[\\/:*?"<>|]/g, "");
  const caminho = ficheiro ?? `recursos/${limpo}.material.json`;
  if (!caminho.endsWith(".material.json"))
    throw new P.Erro("o ficheiro tem de acabar em .material.json");
  if (existsSync(P.dentro(projeto, caminho)))
    throw new P.Erro(`já existe ${caminho}: escolhe outro nome em «ficheiro»`, 409);
  const valores = aspetoDoMaterial(projeto, modelo, nome, mapas);
  P.gravar(projeto, caminho, JSON.stringify(valores, null, 2) + "\n");
  return { ficheiro: caminho, valores };
}
