// Geometria procedural, shaders GLSL e preenchimento de instâncias do nó Relva.
import { criarAcaso } from "../extras/acaso.js";
import { corLinear } from "../core/mat.js";
import { eulerParaQuat } from "../r3d/multimalha.js";

export const MAX_PISAR = 4;

export const VERTICE_RELVA = `
uniform vec2 uVento;
uniform float uForcaVento;
uniform float uAlcance;
uniform float uDobrar;
uniform vec4 uPisar0;
uniform vec4 uPisar1;
uniform vec4 uPisar2;
uniform vec4 uPisar3;

vec2 empurraoPisar(vec4 alvo, float h, inout float abaixa) {
  float raio = alvo.w;
  if (raio <= 0.0) return vec2(0.0);
  vec2 delta = iPos.xz - alvo.xz;
  float d = length(delta);
  float dy = abs(iPos.y - alvo.y);
  if (d >= raio || dy >= raio * 2.2) return vec2(0.0);
  float forca = 1.0 - d / raio;
  forca = forca * forca * uDobrar;
  vec2 dir = d > 0.001 ? delta / d : vec2(1.0, 0.0);
  abaixa = max(abaixa, clamp(forca * 0.55, 0.0, 0.72));
  return dir * forca * 0.48 * h;
}

void vertice(inout vec3 pos, inout vec3 normal) {
  float h = clamp(aTex.y, 0.0, 1.0);
  float dist = length(iPos.xyz - uCamara.xyz);
  float encolhe = uAlcance > 0.0 ? 1.0 - smoothstep(uAlcance * 0.72, uAlcance, dist) : 1.0;
  pos *= encolhe;
  if (encolhe <= 0.001) return;
  float h2 = h * h;
  vec2 ventoDir = length(uVento) > 0.05 ? uVento : vec2(0.85, 0.45);
  float faseOnda = dot(iPos.xz, vec2(0.24, 0.19)) - uTempo * 2.1;
  float rajada = sin(faseOnda) * 0.65 + sin(faseOnda * 2.13 + iPos.x * 0.6) * 0.35;
  float tremor = sin(uTempo * 4.8 + iPos.x * 3.1 + iPos.z * 2.7) * 0.14;
  float amp = uForcaVento * h2;
  vec2 empurrao = ventoDir * (rajada * 0.18 + 0.08) * amp + vec2(-ventoDir.y, ventoDir.x) * tremor * amp;
  float abaixa = 0.0;
  vec2 pisar = empurraoPisar(uPisar0, h, abaixa)
    + empurraoPisar(uPisar1, h, abaixa)
    + empurraoPisar(uPisar2, h, abaixa)
    + empurraoPisar(uPisar3, h, abaixa);
  vec2 total = empurrao + pisar;
  vec3 totalLocal = rodarQuat(vec4(-iRot.xyz, iRot.w), vec3(total.x, 0.0, total.y));
  pos.x += totalLocal.x / max(abs(iEsc.x), 0.05);
  pos.z += totalLocal.z / max(abs(iEsc.z), 0.05);
  pos.y *= 1.0 - abaixa * h2;
  pos.y -= min(dot(total, total) * 0.35 / max(abs(iEsc.y), 0.05), pos.y * 0.35);
}`;

export const SUPERFICIE_RELVA = `
uniform vec3 uCorBase;
uniform vec3 uCorPonta;
uniform float uTranslucido;

void superficie(inout Superficie s) {
  float h = clamp(vUv.y, 0.0, 1.0);
  s.normal = normalize(vec3(s.normal.x * 0.22, abs(s.normal.y) + 0.88, s.normal.z * 0.22));
  vec3 base = mix(uCorBase, s.cor, 0.65);
  float oclusaoBase = mix(0.68, 1.0, smoothstep(0.0, 0.65, h));
  s.cor = mix(base, uCorPonta * (0.78 + 0.22 * s.cor), smoothstep(0.18, 1.0, h)) * oclusaoBase;
  if (uTranslucido > 0.0) {
    vec3 vista = normalize(uCamara.xyz - vMundo);
    float contraSol = pow(max(0.0, dot(vista, -uSolDir.xyz)), 2.8);
    float solCima = max(0.0, uSolDir.y);
    s.emissivo += uCorPonta * uSolCor.rgb * ((contraSol * 0.55 + solCima * 0.12) * uTranslucido * h * h);
  }
}`;

/**
 * Adiciona uma lâmina de relva afilada e curva aos arrays de malha.
 * @param {number[]} posicoes
 * @param {number[]} normais
 * @param {number[]} uvs
 * @param {number[]} indices
 * @param {number} angulo
 * @param {number} altura
 * @param {number} largura
 * @param {number} segmentos
 * @param {number} curva
 * @param {number} deslocaRaio
 */
function adicionarLamina(posicoes, normais, uvs, indices, angulo, altura, largura, segmentos, curva, deslocaRaio) {
  const cosAng = Math.cos(angulo);
  const sinAng = Math.sin(angulo);
  const baseX = cosAng * deslocaRaio;
  const baseZ = sinAng * deslocaRaio;
  const tangX = -sinAng;
  const tangZ = cosAng;
  const baseVertice = posicoes.length / 3;
  const normX = cosAng * 0.32;
  const normY = 0.94;
  const normZ = sinAng * 0.32;
  for (let seg = 0; seg < segmentos; seg++) {
    const frac = seg / segmentos;
    const meiaLarg = largura * 0.5 * (1 - frac * 0.72);
    const avanco = frac * frac * curva * altura;
    const centroY = frac * altura;
    const centroX = baseX + cosAng * avanco;
    const centroZ = baseZ + sinAng * avanco;
    posicoes.push(
      centroX - tangX * meiaLarg,
      centroY,
      centroZ - tangZ * meiaLarg,
      centroX + tangX * meiaLarg,
      centroY,
      centroZ + tangZ * meiaLarg,
    );
    normais.push(normX, normY, normZ, normX, normY, normZ);
    uvs.push(0, frac, 1, frac);
  }
  const pontaX = baseX + cosAng * curva * altura;
  const pontaZ = baseZ + sinAng * curva * altura;
  posicoes.push(pontaX, altura, pontaZ);
  normais.push(normX * 0.5, 0.98, normZ * 0.5);
  uvs.push(0.5, 1);
  for (let seg = 0; seg < segmentos - 1; seg++) {
    const vertA = baseVertice + seg * 2;
    const vertB = vertA + 1;
    const vertC = vertA + 2;
    const vertD = vertA + 3;
    indices.push(vertA, vertB, vertC, vertB, vertD, vertC);
  }
  const topo = baseVertice + (segmentos - 1) * 2;
  const ponta = baseVertice + segmentos * 2;
  indices.push(topo, topo + 1, ponta);
}

/**
 * Gera a geometria de um tufo de 3 lâminas leves de relva.
 * @param {"laminas" | "estilizada" | "alta"} estilo
 * @param {number} altura
 * @param {number} largura
 */
export function criarMalhaRelva(estilo, altura, largura) {
  const posicoes = [];
  const normais = [];
  const uvs = [];
  const indices = [];
  const segmentos = estilo === "alta" ? 3 : 2;
  const fatorLarg = estilo === "estilizada" ? 1.55 : estilo === "alta" ? 0.85 : 1;
  const curva = estilo === "alta" ? 0.34 : estilo === "estilizada" ? 0.24 : 0.28;
  const desloca = largura * 0.45;
  const escalas = [1, 0.86, 1.12];
  for (let i = 0; i < 3; i++) {
    const angulo = (i * Math.PI * 2) / 3 + i * 0.23;
    adicionarLamina(
      posicoes,
      normais,
      uvs,
      indices,
      angulo,
      altura * escalas[i],
      largura * fatorLarg,
      segmentos,
      curva,
      desloca,
    );
  }
  return {
    posicao: new Float32Array(posicoes),
    normal: new Float32Array(normais),
    uv: new Float32Array(uvs),
    indices: new Uint16Array(indices),
  };
}

/**
 * Preenche os buffers instanciados dos tufos de relva com variação de escala, rotação e cor do chão.
 * @param {object[]} pontos
 * @param {object} noRelva
 * @returns {{ posicoes: Float32Array, escalas: Float32Array }}
 */
export function preencherTufos(pontos, noRelva) {
  const total = pontos.length;
  const posicoes = new Float32Array(total * 8);
  const escalas = new Float32Array(total * 8);
  const acaso = criarAcaso(noRelva.semente + "-relva-var");
  const minEsc = noRelva.escalas[0] ?? 0.75;
  const maxEsc = noRelva.escalas[1] ?? 1.35;
  const corBase = corLinear(noRelva.corBase);
  const mistura = noRelva.misturarChao;
  for (let i = 0; i < total; i++) {
    const off = i * 8;
    const { pos, corChao } = pontos[i];
    const esc = acaso.entre(minEsc, maxEsc);
    const escY = esc * acaso.entre(0.82, 1.18);
    const quat = eulerParaQuat([0, acaso.n() * 360, 0]);
    posicoes[off] = pos[0];
    posicoes[off + 1] = pos[1] - 0.02;
    posicoes[off + 2] = pos[2];
    posicoes[off + 4] = quat[0];
    posicoes[off + 5] = quat[1];
    posicoes[off + 6] = quat[2];
    posicoes[off + 7] = quat[3];
    escalas[off] = esc;
    escalas[off + 1] = escY;
    escalas[off + 2] = esc;
    const tom = acaso.entre(0.88, 1.14);
    escalas[off + 4] = (corBase[0] * (1 - mistura) + corChao[0] * mistura) * tom;
    escalas[off + 5] = (corBase[1] * (1 - mistura) + corChao[1] * mistura) * tom;
    escalas[off + 6] = (corBase[2] * (1 - mistura) + corChao[2] * mistura) * tom;
    escalas[off + 7] = 1;
  }
  return { posicoes, escalas };
}
