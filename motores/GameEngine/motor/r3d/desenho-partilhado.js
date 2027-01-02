// Os números, os nomes e as contas que várias partes do desenho usam.
import { MAX_LUZES, MAX_FOCOS_SOMBRA } from "./shaders.js";
import { MAX_SITIOS } from "./arredores-glsl.js";
import { NUMEROS_DA_LUZ } from "./luz-difusa.js";

/** Onde começa uCamara no bloco comum (após uVP, uVista, uSombraSol e uSombraFoco[MAX_FOCOS_SOMBRA]). */
export const BASE_CAM = (3 + MAX_FOCOS_SOMBRA) * 16;
/** Onde começa uLuzPos no bloco comum (após 7 vec4). */
export const BASE_LUZ = BASE_CAM + 7 * 4;
/** Onde começam as sondas de reflexo no bloco comum. */
export const ONDE_SITIOS = BASE_LUZ + MAX_LUZES * 16 + 4 * 4 + 20 + 12 + 8;
/** Onde começa o mapa de luz no bloco comum. */
export const ONDE_MAPA = ONDE_SITIOS + MAX_SITIOS * 28;
export const FLOATS_UBO = ONDE_MAPA + NUMEROS_DA_LUZ * 4 + 4;

// daqui para cima, as texturas dos uniforms do utilizador
export const UNIDADE_PROPRIA = 5;

export const UNIDADE_ESPELHO = 12;

export const UNIDADE_RUIDO = 13;

export const UNIDADE_SOL_LONGE = 14;

export const UNIDADE_SONDAS = 15;

// só a lê o vertex shader: cada um dos dois tem 16 lugares seus, e a placa dá pelo menos 32
export const UNIDADE_FORMAS = 16;

// as sondas de reflexo
export const UNIDADE_ARREDORES = 17;

// o reflexo do mapa de luz
export const UNIDADE_MAPA = 18;

// a unidade de cada leitor do motor
export const UNIDADES = {
  uTextura: 0,
  uMapaSol: 1,
  uMapaFoco0: 2,
  uMapaPonto: 3,
  uOssos: 4,
  uFormas: UNIDADE_FORMAS,
  uArredores: UNIDADE_ARREDORES,
  uMapaReflexo: UNIDADE_MAPA,
  uEspelho: UNIDADE_ESPELHO,
  uRuido: UNIDADE_RUIDO,
  uMapaSolLonge: UNIDADE_SOL_LONGE,
  uSondas: UNIDADE_SONDAS,
};

/** O que cada nível de qualidade liga. «raytrace» é o mesmo que «ultra». */
export const NIVEIS = {
  baixa: {
    sol: 1024,
    foco: 512,
    amostras: 1,
    hdr: false,
    ggx: false,
    oclusao: false,
    sombraContacto: false,
    halo: false,
    reflexos: false,
    raios: false,
    espelho: false,
    detalhe: 0.35,
    minPixeis: 6,
    ervaDistancia: 0.45,
    ervaDensidade: 0.35,
    alcanceSombra: 0.35,
    areaSombra: 0.35,
    lodSombra: 1,
  },
  normal: {
    sol: 1024,
    foco: 512,
    amostras: 4,
    hdr: false,
    ggx: false,
    oclusao: false,
    sombraContacto: false,
    halo: false,
    reflexos: false,
    raios: false,
    espelho: false,
    detalhe: 0.75,
    minPixeis: 3,
    ervaDistancia: 0.75,
    ervaDensidade: 0.7,
    alcanceSombra: 0.75,
    areaSombra: 1,
    lodSombra: 0,
  },
  alta: {
    sol: 2048,
    foco: 1024,
    amostras: 12,
    hdr: true,
    ggx: true,
    oclusao: true,
    sombraContacto: true,
    halo: true,
    reflexos: false,
    raios: true,
    espelho: true,
    detalhe: 1,
    minPixeis: 0,
    ervaDistancia: 1,
    ervaDensidade: 1,
    alcanceSombra: 1,
    areaSombra: 1,
    lodSombra: 0,
  },
  ultra: {
    sol: 4096,
    foco: 1024,
    amostras: 12,
    hdr: true,
    ggx: true,
    oclusao: true,
    sombraContacto: true,
    halo: true,
    reflexos: true,
    raios: true,
    espelho: true,
    detalhe: 1.35,
    minPixeis: 0,
    ervaDistancia: 1.25,
    ervaDensidade: 1,
    alcanceSombra: 1,
    areaSombra: 1,
    lodSombra: 0,
  },
};

export const ORDEM_NIVEIS = ["baixa", "normal", "alta", "ultra"];

/** Resoluções que o modo «auto» experimenta quando o nível mais baixo ainda não chega. */
export const ESCALAS = [1, 0.85, 0.7, 0.55];

// o motor liga-os pelo nome, mesmo em programas que não os trazem: um uniform do jogo só fica com o nome se for do mesmo tipo
export const LEITORES = {
  uTextura: "sampler2D",
  uMapaSol: "sampler2DShadow",
  uMapaFoco0: "sampler2DShadow",
  uMapaPonto: "sampler2DShadow",
  uOssos: "sampler2D",
  uFormas: "sampler2D",
  uArredores: "sampler2DArray",
  uMapaReflexo: "sampler2D",
  uEspelho: "sampler2D",
  uRuido: "sampler3D",
  uMapaSolLonge: "sampler2DShadow",
  uSondas: "sampler3D",
};

/** O que o código do jogo lê do motor sem declarar. Os outros nomes do motor podem repetir-se: o do jogo muda sozinho (ver nomes.js). */
export const PUBLICOS = {
  uTempo: "o tempo, em segundos",
  uCamara: "a posição da câmara",
  vUv: "a posição na textura",
  vMundo: "a posição no mundo",
  vNormal: "a normal da malha",
  vCor: "a cor da cópia",
  Superficie: "a estrutura que superficie() recebe",
  main: "o motor já a tem: escreve void superficie(...) ou void vertice(...), ou dá um «fragmento» completo",
};

/** O que um programa traz compilado. O que a cena não usa fica de fora: num telemóvel é o que mais pesa. */
export const VARIANTE = {
  LEVE: 1,
  SONDAS: 2,
  LONGE: 4,
  LUZES: 8,
  CAUSTICAS: 16,
  ALTURA: 32,
  SIMPLES: 64,
  LISO: 128,
  ARAME: 256,
  ARREDORES: 512,
  MAPA_AMBIENTE: 1024,
  REALISTA: 2048, // só nos materiais de pessoas (ver pessoas.js)
  COBERTURA: 4096, // estes dois, só nos recortes de bordas suaves (ver recorte.js)
  RECORTE_GRAO: 8192,
};

export const MODOS = {
  textura: VARIANTE.SIMPLES,
  solido: VARIANTE.SIMPLES | VARIANTE.LISO,
  arame: VARIANTE.SIMPLES | VARIANTE.LISO | VARIANTE.ARAME,
};

export const NADA = Object.freeze({});

// quanto andaram as câmaras desde a última vez: todas juntas, e a que andou mais (sem fim se são outras)
export const andaram = (antes, agora) => {
  if (antes?.length !== agora.length) return { soma: Infinity, maior: Infinity };
  const cada = agora.map((o, i) =>
    Math.hypot(o[0] - antes[i][0], o[1] - antes[i][1], o[2] - antes[i][2]),
  );
  return { soma: cada.reduce((a, b) => a + b, 0), maior: Math.max(...cada) };
};

export const dentroDosPlanos = (V, x, y, z, r) => {
  for (let i = 0; i < 24; i += 4)
    if (V[i] * x + V[i + 1] * y + V[i + 2] * z + V[i + 3] < r) return false;
  return true;
};

export const PAREDE_MAX = 2000;

export const PAREDES_POR_QUADRO = 5000;

// triângulos de uma parede e de todas, no corte do que está tapado
export const POR_ZONA = 24;

export const TRI_POR_ZONA = 16000;
