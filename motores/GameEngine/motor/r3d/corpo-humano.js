// Descobre, pelos nomes, que osso é cada parte do corpo. Conhece os esqueletos do Mixamo, do Unreal (e do
// Mesh2Motion), do Unity, do VRM, do Rigify e nomes em português.

/**
 * @typedef {object} Lado
 * @property {number} [clavicula]
 * @property {number} [braco]
 * @property {number} [antebraco]
 * @property {number} [mao]
 * @property {number} [coxa]
 * @property {number} [canela]
 * @property {number} [pe]
 * @property {number} [dedos] A ponta do pé, onde ele dobra.
 */

/**
 * @typedef {object} CorpoHumano Os nós de cada parte. Falta o que não se achou.
 * @property {number} [anca]
 * @property {number[]} costas De baixo para cima, sem o pescoço.
 * @property {number} [pescoco]
 * @property {number} [cabeca]
 * @property {Lado} esquerda
 * @property {Lado} direita
 */

/** O que nunca é o osso principal: pontas, torções, ossos de comando, dedos da mão e a cara. */
const NAO_CONTAM = new RegExp(
  [
    "twist|roll|leaf|nub|_end$|\\bend\\b",
    "(^|[^a-z])(ik|pole|ctrl|mch|target)([^a-z]|$)",
    "thumb|index|middle|ring|pinky|eye|jaw|dedo_|polegar",
  ].join("|"),
);
const PREFIXOS = /^(mixamorig\d*[:_]?|bip0*1?[\s_.-]*|def[-_.]|org[-_.]|j_bip_|b_|bone_)/;

/** Pela ordem em que se experimentam: «upperarm» tem de vir antes de «arm». */
const PARTES = [
  ["clavicula", /clavicle|clavicula|collar|shoulder|ombro/],
  ["antebraco", /fore_?arm|lower_?arm|ante_?braco|^ante|elbow|cotovelo/],
  ["braco", /upper_?arm|up_?arm|braco|arm/],
  ["mao", /hand|wrist|mao|pulso/],
  ["dedos", /toe|ball/],
  ["pe", /foot|ankle|^pe$|tornozelo/],
  ["coxa", /thigh|up_?leg|upper_?leg|coxa|femur/],
  ["canela", /calf|shin|lower_?leg|canela|knee|joelho|perna_?baixo/],
  ["perna", /leg|perna/],
];
const DO_MEIO = [
  ["anca", /pelvis|hips?$|^hips?|anca|bacia/],
  ["pescoco", /neck|pescoco/],
  ["cabeca", /head|cabeca/],
  ["costas", /spine|chest|torso|tronco|peito|coluna|costas/],
];

/**
 * @param {string} nome
 * @returns {string} Sem maiúsculas, acentos nem o prefixo do programa. «LeftUpLeg» fica «left_up_leg».
 */
function simplificar(nome) {
  return nome
    .replace(/([a-z\d])([A-Z])/g, "$1_$2")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(PREFIXOS, "")
    .replace(/[\s.:-]+/g, "_");
}

/**
 * O lado, e o nome sem ele.
 * @param {string} nome Já simplificado.
 * @returns {[("esquerda" | "direita" | null), string]}
 */
function separarLado(nome) {
  const lados = [
    ["esquerda", /(^|_)(left|esquerd[oa]|esq|l|e)(_|$)/],
    ["direita", /(^|_)(right|direit[oa]|dir|r|d)(_|$)/],
  ];
  for (const [lado, padrao] of lados) {
    if (padrao.test(nome)) return [lado, nome.replace(padrao, "_").replace(/^_+|_+$/g, "")];
  }
  return [null, nome];
}

/** @param {[string, RegExp][]} partes @param {string} nome */
const acharParte = (partes, nome) => partes.find(([, padrao]) => padrao.test(nome))?.[0];

/**
 * No Mixamo a canela chama-se só «Leg»; noutros, «Leg» é a coxa. Decide-se pelo que falta.
 * @param {Lado & { perna?: number }} lado
 */
function arrumarPerna(lado) {
  if (lado.perna === undefined) return;
  if (lado.coxa === undefined) lado.coxa = lado.perna;
  else lado.canela ??= lado.perna;
  delete lado.perna;
}

/**
 * @param {import("./ossos.js").Ossos} ossos
 * @returns {CorpoHumano}
 */
export function corpoHumano(ossos) {
  const corpo = { costas: [], esquerda: {}, direita: {} };
  for (const i of ossos.ordem) {
    const { nome, malha } = ossos.nos[i];
    const simples = simplificar(nome);
    if (!nome || malha >= 0 || NAO_CONTAM.test(simples)) continue;
    const [lado, resto] = separarLado(simples);
    if (lado) {
      const parte = acharParte(PARTES, resto);
      // o primeiro a contar da raiz: a seguir vêm os segmentos do mesmo osso
      if (parte) corpo[lado][parte] ??= i;
      continue;
    }
    const parte = acharParte(DO_MEIO, resto);
    if (parte === "costas") corpo.costas.push(i);
    else if (parte) corpo[parte] ??= i;
  }
  arrumarPerna(corpo.esquerda);
  arrumarPerna(corpo.direita);
  if (corpo.anca === undefined) corpo.anca = ancaPelasPernas(ossos, corpo);
  if (corpo.anca === undefined) delete corpo.anca;
  // no Rigify a anca é a primeira «spine»
  corpo.costas = corpo.costas.filter((no) => no !== corpo.anca);
  return corpo;
}

/**
 * Sem um osso com nome de anca, é o que leva as duas pernas e as costas.
 * @param {import("./ossos.js").Ossos} ossos
 * @param {CorpoHumano} corpo
 * @returns {number | undefined}
 */
function ancaPelasPernas(ossos, corpo) {
  const { coxa } = corpo.esquerda;
  if (coxa === undefined || corpo.direita.coxa === undefined) return undefined;
  const leva = [corpo.direita.coxa, ...corpo.costas.slice(0, 1)];
  let no = ossos.nos[coxa].pai;
  while (no >= 0 && !leva.every((outro) => ossos.desceDe(outro, no))) no = ossos.nos[no].pai;
  return no >= 0 ? no : undefined;
}
