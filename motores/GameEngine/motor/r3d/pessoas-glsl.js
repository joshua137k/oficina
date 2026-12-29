// O que a pele e o cabelo mudam no shader do motor. Cada troca entra no lugar de um bocado de shaders.js.
import { CABELO } from "./cabelo-glsl.js";
import { OLHO } from "./olho-glsl.js";
import { PELE } from "./pele-glsl.js";
import { COBERTURA, GRAO } from "./recorte-glsl.js";

/**
 * Os bocados do fragment shader que um material de pessoa troca. Os que ficam a null deixam o texto do motor.
 * @typedef {object} PartesDePessoa
 * @property {string} valores Os valores que a primeira função já usa.
 * @property {string} reflexo O que se faz ao reflexo de uma luz, em contribuicao().
 * @property {string} arRefletido O que multiplica o reflexo do que está à volta.
 * @property {string} mapa A função que dá o reflexo do mapa de luz.
 * @property {string} mapaRefletido O que multiplica esse reflexo.
 * @property {string} funcoes As funções e os valores novos, antes de iluminar().
 * @property {string | null} sol A luz do sol, em iluminar(). Tem de declarar «float sombra».
 * @property {string | null} luz A luz de uma lâmpada, dentro do ciclo de iluminar().
 * @property {string} preparar O que se calcula uma vez por píxel, em main(), antes de iluminar().
 * @property {string | null} corte O recorte pela imagem, em main().
 * @property {string} fim O fim de main(), depois de escrita a cor.
 */

/** @type {PartesDePessoa} */
export const SEM_PESSOAS = Object.freeze({
  valores: "",
  reflexo: "",
  arRefletido: "",
  mapa: "reflexoComMapa",
  mapaRefletido: "",
  funcoes: "",
  sol: null,
  luz: null,
  preparar: "",
  corte: null,
  fim: "",
});

/** A força e a cor do reflexo que o ficheiro diz (KHR_materials_specular). Num metal não contam. */
const REFLEXO = {
  valores: "uniform vec3 uReflexo;\n",
  reflexo: `#ifdef METAL
  spec *= mix(uReflexo, vec3(1.0), s.metal);
#else
  spec *= uReflexo;
#endif
`,
  arRefletido: " * uReflexo",
  mapaRefletido: " * mix(uReflexo, vec3(1.0), s.metal)",
};

/** Camada de verniz transparente (KHR_materials_clearcoat): lábios húmidos, couro, olhos, pintura. */
const VERNIZ = {
  valores: "uniform vec2 uVerniz;\n",
  reflexo: `{
  vec3 hV_ = normalize(L + V);
  float nvV_ = max(dot(s.normal, V), 0.0);
  float nhV_ = max(dot(s.normal, hV_), 0.0);
  float rV_ = max(uVerniz.y * uVerniz.y, 0.004);
  float a2V_ = rV_ * rV_;
  float dV_ = (nhV_ * nhV_ * (a2V_ - 1.0) + 1.0);
  float specV_ = a2V_ / max(3.14159 * dV_ * dV_, 1e-4);
  float fV_ = 0.04 + 0.96 * pow(1.0 - nvV_, 5.0);
  spec += vec3(specV_ * fV_ * uVerniz.x * 0.25);
}
`,
};

/** Penugem / brilho macio de veludo e tecido (KHR_materials_sheen). */
const VELUDO = {
  valores: "uniform vec4 uVeludo;\n",
  reflexo: `{
  float nvS_ = max(dot(s.normal, V), 0.0);
  float nlS_ = max(dot(s.normal, L), 0.0);
  float invR_ = 1.0 / max(uVeludo.w, 0.1);
  float sinT_ = sqrt(max(1.0 - nvS_ * nvS_, 0.0));
  float charlie_ = (2.0 + invR_) * pow(sinT_, invR_) / 6.28318;
  spec += uVeludo.rgb * charlie_ * nlS_ * 0.18;
}
`,
};

/** Vidro / transmissão (KHR_materials_transmission + KHR_materials_ior). */
const TRANSMISSAO = {
  valores: "uniform vec2 uTransmissao;\n", // x: transmissao (0..1), y: ior
  preparar: `
  {
    float n1_ = 1.0, n2_ = max(uTransmissao.y, 1.01);
    float f0T_ = (n1_ - n2_) / (n1_ + n2_);
    f0T_ = f0T_ * f0T_;
    float nvT_ = max(dot(s.normal, normalize(uCamara.xyz - vMundo)), 0.0);
    float fresT_ = f0T_ + (1.0 - f0T_) * pow(1.0 - nvT_, 5.0);
    float tF_ = clamp(uTransmissao.x, 0.0, 1.0);
    s.alfa = mix(s.alfa, max(fresT_, 0.08), tF_);
    s.brilho = max(s.brilho, mix(s.brilho, 0.92, tF_));
  }
`,
};

/**
 * Junta as partes ativas concatenando os blocos aditivos (em vez de se pisarem uns aos outros).
 * @param {string[]} definicoes
 * @returns {PartesDePessoa}
 */
export function partesDePessoas(definicoes) {
  const partes = [];
  if (definicoes.includes("PELE")) partes.push(PELE);
  if (definicoes.includes("CABELO")) partes.push(CABELO);
  if (definicoes.includes("OLHO")) partes.push(OLHO);
  if (definicoes.includes("REFLEXO")) partes.push(REFLEXO);
  if (definicoes.includes("VERNIZ")) partes.push(VERNIZ);
  if (definicoes.includes("VELUDO")) partes.push(VELUDO);
  if (definicoes.includes("TRANSMISSAO")) partes.push(TRANSMISSAO);
  if (definicoes.includes("COBERTURA")) partes.push(COBERTURA);
  if (definicoes.includes("RECORTE_GRAO")) partes.push(GRAO);
  if (!partes.length) return SEM_PESSOAS;
  const saida = { ...SEM_PESSOAS };
  for (const parte of partes) {
    for (const k of ["valores", "reflexo", "arRefletido", "mapaRefletido", "funcoes", "preparar", "fim"])
      if (parte[k]) saida[k] += parte[k];
    for (const k of ["mapa", "sol", "luz", "corte"])
      if (parte[k] !== undefined && parte[k] !== null) saida[k] = parte[k];
  }
  return saida;
}
