// Pessoas realistas: que materiais são pele, e o que cada um pede ao shader. Só entra em quem o pede.
import { corLinear } from "../core/mat.js";
import { VARIANTE } from "./desenho-partilhado.js";
import { varianteDoRecorte } from "./recorte.js";

/**
 * As opções de render.material() para pessoas.
 * @typedef {object} OpcoesDePessoa
 * @property {"" | "pele" | "cabelo" | "olho"} [tipo] "pele": a luz espalha-se por baixo e atravessa o que é fino.
 *   "cabelo": brilhos em faixa, atravessados ao fio. O «brilho» do material deixa de contar.
 *   "olho": córnea nítida e escurecimento suave nas bordas/pálpebras.
 * @property {number} [forcaReflexo] A força do reflexo de quem não é metal: 1 é o normal.
 * @property {number[]} [corReflexo] A cor dele, em vermelho, verde e azul lineares.
 * @property {number} [verniz] Força do verniz (KHR_materials_clearcoat), de 0 a 1.
 * @property {number} [vernizRugosidade] Rugosidade do verniz, de 0 a 1.
 * @property {number[]} [veludoCor] Cor da penugem de tecido (KHR_materials_sheen), RGB linear.
 * @property {number} [veludoRugosidade] Rugosidade da penugem de tecido, de 0 a 1.
 * @property {number} [poros] Pele: força dos micro-poros procedurais (0 desliga, sem textura extra).
 * @property {number} [penugem] Pele: força do brilho quente nas margens (0 desliga).
 * @property {number} [brilhoCornea] Olho: nitidez do reflexo da córnea (0..1).
 * @property {number} [reflexoOlho] Olho: intensidade do reflexo da córnea.
 * @property {number} [escurecerMargens] Olho: escurecimento suave perto das pálpebras (0..0.7).
 * @property {number} [larguraDoBrilho] Cabelo: 0,1 é molhado, 0,3 é são, 0,6 é baço.
 * @property {number} [forcaDoBrilho] Cabelo: a força dos dois brilhos.
 * @property {number} [contraLuz] Cabelo: a força da luz que atravessa os fios.
 * @property {"imagem" | "v" | "u"} [fio] Cabelo: para que lado corre o fio na textura, da raiz para a ponta.
 *   "imagem" (o normal) descobre-o nos fios pintados; "v" e "u" obrigam a um eixo.
 * @property {string} [corPorBaixo] Até onde anda cada cor por baixo da pele. O vermelho é o que vai mais longe.
 * @property {boolean} [recorteSuave] Com «corte»: bordas suaves, e a mesma área coberta ao perto e ao longe.
 * @property {number} [passagem] A largura da passagem da luz para a sombra: 0 é seca, 1 é cera.
 * @property {number} [atravessa] A força da luz que atravessa orelhas e narinas. 0 desliga.
 * @property {number} [espessura] Em milímetros. Sem ela (0), mede-se no mapa de sombra da luz.
 * @property {object | null} [mapaEspessura] Uma imagem (lê o verde): branco é «espessura», preto é muito fino.
 */

/** Os tipos de material de pessoa. */
export const TIPOS_DE_PESSOA = ["pele", "cabelo", "olho"];

/** O começo do nome dos materiais, como saem do criador de personagens. */
const COMECOS = { pele: ["pele__"], cabelo: ["hair__"], olho: ["eye__", "olho__", "eyeball"] };

/** A espessura do branco de um mapa de espessura, em milímetros, quando não se diz outra. */
const ESPESSURA_DO_MAPA = 20;

/**
 * O que um material de pessoa junta ao programa. Os valores entram logo em `por`.
 * @param {OpcoesDePessoa} opcoes
 * @param {(nome: string, valor: unknown) => void} por Põe um valor (uniform) no material.
 * @param {(imagem: object) => object} mapa Faz a textura de dados de uma imagem.
 * @param {() => object | null} fios Faz o mapa dos fios da textura deste material (ver fios.js).
 * @returns {string[] | null} As definições do shader, ou null se o material não é de pessoa.
 */
export function definicoesDePessoa(opcoes, por, mapa, fios) {
  const {
    tipo,
    forcaReflexo = 1,
    corReflexo = [1, 1, 1],
    verniz = 0,
    vernizRugosidade = 0.1,
    veludoCor = [0, 0, 0],
    veludoRugosidade = 0.5,
    transmissao = 0,
    ior = 1.5,
  } = opcoes;
  const definicoes = [];
  if (tipo === "pele") definicoes.push(...definicoesDaPele(opcoes, por, mapa));
  else if (tipo === "cabelo") definicoes.push(...definicoesDoCabelo(opcoes, por, fios));
  else if (tipo === "olho") definicoes.push(...definicoesDoOlho(opcoes, por));
  else if (tipo) {
    console.warn(`material: não há o tipo «${tipo}». Há: ${TIPOS_DE_PESSOA.join(", ")}`);
  }
  const reflexo = corReflexo.map((valor) => valor * forcaReflexo);
  if (reflexo.some((valor) => valor !== 1)) {
    por("uReflexo", reflexo);
    definicoes.push("REFLEXO");
  }
  if (verniz > 0) {
    por("uVerniz", [verniz, vernizRugosidade]);
    definicoes.push("VERNIZ");
  }
  if (veludoCor.some((v) => v > 0)) {
    por("uVeludo", [veludoCor[0], veludoCor[1], veludoCor[2], veludoRugosidade]);
    definicoes.push("VELUDO");
  }
  if (transmissao > 0) {
    por("uTransmissao", [transmissao, ior]);
    definicoes.push("TRANSMISSAO");
  }
  return definicoes.length ? definicoes : null;
}

function definicoesDoOlho(opcoes, por) {
  const {
    brilhoCornea = 0.92,
    reflexoOlho = 1.0,
    escurecerMargens = 0.35,
    profundidadeIris = 0.05,
  } = opcoes;
  por("uOlho", [brilhoCornea, reflexoOlho, escurecerMargens, profundidadeIris]);
  return ["OLHO"];
}

/**
 * @param {OpcoesDePessoa} opcoes
 * @param {(nome: string, valor: unknown) => void} por
 * @param {() => object | null} fios
 * @returns {string[]}
 */
function definicoesDoCabelo(opcoes, por, fios) {
  const { larguraDoBrilho = 0.35, forcaDoBrilho = 0.5, contraLuz = 0.2, fio = "imagem" } = opcoes;
  por("uCabelo", [larguraDoBrilho, forcaDoBrilho, contraLuz, fio === "u" ? 1 : 0]);
  const mapa = fio === "imagem" ? fios() : null;
  if (!mapa) return ["CABELO"];
  por("uFios", mapa);
  return ["CABELO", "MAPA_DOS_FIOS"];
}

/**
 * @param {OpcoesDePessoa} opcoes
 * @param {(nome: string, valor: unknown) => void} por
 * @param {(imagem: object) => object} mapa
 * @returns {string[]}
 */
function definicoesDaPele(opcoes, por, mapa) {
  const {
    corPorBaixo = "#ffa07c",
    passagem = 0.2,
    atravessa = 1,
    mapaEspessura = null,
    poros = 0,
    penugem = 0.06,
  } = opcoes;
  const espessura = opcoes.espessura || (mapaEspessura ? ESPESSURA_DO_MAPA : 0);
  const cor = corLinear(corPorBaixo);
  const maior = Math.max(...cor, 1e-3);
  por("uPele", [...cor.map((valor) => valor / maior), atravessa]);
  por("uPeleMais", [passagem, espessura, poros, penugem]);
  if (!mapaEspessura) return ["PELE"];
  por("uMapaEspessura", mapa(mapaEspessura));
  return ["PELE", "MAPA_ESPESSURA"];
}

/**
 * As opções de render.material() para um material de um .glb, com `realista` ligado.
 * O reflexo que o ficheiro diz também só entra aqui: sem `realista`, o modelo fica como sempre foi.
 * @param {{ nome: string, corte: number, forcaReflexo?: number, corReflexo?: number[] }} material
 *   O material, como o gltf.js o leu.
 * @param {boolean | Record<string, string>} realista Com true decide o nome. Ou diz-se à mão: { "Cara": "pele" };
 *   "nenhum" deixa esse material como estava, e os que lá não estão continuam a escolher-se pelo nome.
 * @returns {OpcoesDePessoa | null} null: não é de pessoa, fica como estava.
 */
export function opcoesDoFicheiro(material, realista) {
  const {
    nome,
    corte,
    forcaReflexo = 1,
    corReflexo = [1, 1, 1],
    verniz = 0,
    vernizRugosidade = 0.1,
    veludoCor = [0, 0, 0],
    veludoRugosidade = 0.5,
    transmissao = 0,
    ior = 1.5,
  } = material;
  const amao =
    typeof realista === "object" && Object.hasOwn(realista, nome) ? realista[nome] : null;
  if (amao === "nenhum") return null;
  const tipo =
    amao ??
    TIPOS_DE_PESSOA.find((qual) => COMECOS[qual].some((pref) => nome.toLowerCase().startsWith(pref)));
  const comReflexo = corReflexo.some((valor) => valor * forcaReflexo !== 1);
  const comVerniz = verniz > 0;
  const comVeludo = veludoCor.some((v) => v > 0);
  const comTransmissao = transmissao > 0;
  if (!tipo && !(corte > 0) && !comReflexo && !comVerniz && !comVeludo && !comTransmissao) return null;
  return {
    ...(tipo ? { tipo } : null),
    ...(comReflexo ? { forcaReflexo, corReflexo } : null),
    ...(comVerniz ? { verniz, vernizRugosidade } : null),
    ...(comVeludo ? { veludoCor, veludoRugosidade } : null),
    ...(comTransmissao ? { transmissao, ior } : null),
    recorteSuave: corte > 0,
  };
}

/**
 * A variante do programa que serve a este material: o que é das pessoas só conta nos materiais delas.
 * @param {{ pessoa: string[] | null, recorteSuave: boolean }} material
 * @param {number} variante
 * @returns {number}
 */
export function variantePara(material, variante) {
  if (!material.pessoa) variante &= ~VARIANTE.REALISTA;
  if (!material.recorteSuave) variante &= ~(VARIANTE.COBERTURA | VARIANTE.RECORTE_GRAO);
  return variante;
}

/**
 * O que a cena precisa agora para as pessoas que tem. Na qualidade «baixa», nada.
 * @param {import("./desenho3d.js").Desenho3D} desenho
 * @returns {number}
 */
export function varianteDasPessoas(desenho) {
  if (desenho._nivel === "baixa") return 0;
  const recorte = desenho._haRecortes ? varianteDoRecorte(desenho) : 0;
  return recorte | (desenho._haPessoas ? VARIANTE.REALISTA : 0);
}

/**
 * O que as propriedades de um nó Modelo dão a `realista`.
 * Os nomes vêm separados por vírgulas.
 * @param {{ realista: boolean, materiaisDePele: string, materiaisDeCabelo: string }} props
 * @returns {boolean | Record<string, string>}
 */
export function realistaDoNo({ realista, materiaisDePele, materiaisDeCabelo, materiaisDeOlho }) {
  if (!realista) return false;
  const cadaUm = (lista, tipo) =>
    (lista ?? "")
      .split(",")
      .map((nome) => nome.trim())
      .filter(Boolean)
      .map((nome) => [nome, tipo]);
  return Object.fromEntries([
    ...cadaUm(materiaisDePele, "pele"),
    ...cadaUm(materiaisDeCabelo, "cabelo"),
    ...cadaUm(materiaisDeOlho, "olho"),
  ]);
}
