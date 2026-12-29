// GLSL dos fios de cabelo: pôr cada fio atrás das três guias dele, e fazer de cada fio uma fita virada para quem olha.
// A luz está em cabelo-luz-glsl.js.
import { BLOCO } from "./shaders.js";
import { AFINAM } from "./cabelo-distancia.js";

/** Quantas cápsulas empurram os fios para fora do corpo. */
export const MAX_CAPSULAS = 12;

const CABECA = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;
`;

/** Onde uma guia está a uma certa distância da raiz. Serve ao repouso e ao movimento, para darem o mesmo. */
const NAS_GUIAS = `
uniform usampler2D uQuais;   // as três guias, e o comprimento do fio em partes do maior
uniform sampler2D uPesos;    // o peso de cada uma, e um número ao acaso
uniform sampler2D uGuias;    // x, y, z e a força do vento
uniform sampler2D uTamanhos; // que parte da guia resta, brasa, chamuscado, comprimento
uniform ivec4 uForma;        // fios por linha, pontos do fio, pontos da guia, livre
uniform float uMaior;        // o comprimento do fio maior
out vec4 saida_;
vec4 naGuia(int guia, float onde){
  int ultimo = uForma.z - 1;
  float t = clamp(onde, 0.0, 1.0) * float(ultimo);
  int i = min(int(t), ultimo - 1);
  float f = t - float(i);
  vec4 b = texelFetch(uGuias, ivec2(i, guia), 0), c = texelFetch(uGuias, ivec2(i + 1, guia), 0);
  vec4 a = i > 0 ? texelFetch(uGuias, ivec2(i - 1, guia), 0) : 2.0 * b - c;
  vec4 d = i + 2 <= ultimo ? texelFetch(uGuias, ivec2(i + 2, guia), 0) : 2.0 * c - b;
  return b + 0.5 * f * (c - a + f * (2.0 * a - 5.0 * b + 4.0 * c - d + f * (3.0 * (b - c) + d - a)));
}
`;

export const VS_TUDO = `${CABECA}
void main(){
  gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0);
}`;

/** Uma vez por penteado: quanto se afasta cada ponto do caminho das guias, e quanto entra nas cápsulas em repouso. */
export const FS_DESVIO = `${CABECA}${NAS_GUIAS}
uniform usampler2D uPosicoes;
uniform vec3 uCanto, uTamanho;
uniform vec4 uCapsulas[${MAX_CAPSULAS * 2}]; // uma ponta e o raio; o vetor até à outra ponta
uniform int uQuantasCapsulas;
void main(){
  ivec2 aqui = ivec2(gl_FragCoord.xy), fio = ivec2(aqui.x / uForma.y, aqui.y);
  uvec4 quais = texelFetch(uQuais, fio, 0);
  vec3 pesos = texelFetch(uPesos, fio, 0).rgb;
  float longe = float(quais.w) / 65535.0 * uMaior * float(aqui.x % uForma.y) / float(uForma.y - 1);
  vec3 meio = vec3(0.0);
  for (int k = 0; k < 3; k++) {
    int guia = int(quais[k]);
    meio += pesos[k] * naGuia(guia, longe / texelFetch(uTamanhos, ivec2(0, guia), 0).w).xyz;
  }
  meio /= pesos.x + pesos.y + pesos.z;
  vec3 lugar = uCanto + vec3(texelFetch(uPosicoes, aqui, 0).xyz) / 65535.0 * uTamanho;
  float dentro = 0.0;
  for (int i = 0; i < uQuantasCapsulas; i++) {
    vec4 ponta = uCapsulas[i * 2];
    vec3 eixo = uCapsulas[i * 2 + 1].xyz, dela = lugar - ponta.xyz;
    dela -= eixo * clamp(dot(dela, eixo) / max(dot(eixo, eixo), 1e-9), 0.0, 1.0);
    dentro = max(dentro, ponta.w - length(dela));
  }
  saida_ = vec4(lugar - meio, dentro);
}`;

/** Em cada fotograma: onde está cada ponto de cada fio, preso à cabeça. */
export const FS_SEGUIR = `${CABECA}${NAS_GUIAS}
uniform sampler2D uDesvios, uGiros;
uniform vec4 uJeito;  // o tempo, molhado, quanto as madeixas abrem, livre
uniform vec4 uCapsulas[${MAX_CAPSULAS * 2}];
uniform int uQuantasCapsulas;
vec3 rodarQuat(vec4 q, vec3 v){ return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main(){
  ivec2 aqui = ivec2(gl_FragCoord.xy), fio = ivec2(aqui.x / uForma.y, aqui.y);
  uvec4 quais = texelFetch(uQuais, fio, 0);
  vec4 pesos = texelFetch(uPesos, fio, 0);
  float acaso = pesos.w, todos = pesos.x + pesos.y + pesos.z;
  vec4 estados[3];
  float resta = 0.0, brasa = 0.0, chamuscado = 0.0;
  for (int k = 0; k < 3; k++) {
    estados[k] = texelFetch(uTamanhos, ivec2(0, int(quais[k])), 0);
    resta += estados[k].x * pesos[k] / todos;
    brasa += estados[k].y * pesos[k] / todos;
    chamuscado += estados[k].z * pesos[k] / todos;
  }
  // um fio que ardeu tem os mesmos pontos em menos comprimento
  if (resta < 0.999) resta *= 0.9 + 0.15 * acaso;
  float ponto = float(aqui.x % uForma.y) * min(resta, 1.0), s = ponto / float(uForma.y - 1);
  float longe = float(quais.w) / 65535.0 * uMaior * s;
  vec4 meio = vec4(0.0), giro = vec4(0.0), primeiro = vec4(0.0);
  for (int k = 0; k < 3; k++) {
    int guia = int(quais[k]);
    float peso = pesos[k] / todos, onde = longe / estados[k].w;
    meio += peso * naGuia(guia, onde);
    float t = clamp(onde, 0.0, 1.0) * float(uForma.z - 1);
    int i = min(int(t), uForma.z - 2);
    vec4 uma = texelFetch(uGiros, ivec2(i, guia), 0), outra = texelFetch(uGiros, ivec2(i + 1, guia), 0);
    vec4 q = mix(uma, dot(uma, outra) < 0.0 ? -outra : outra, t - float(i));
    if (k == 0) primeiro = q;
    giro += peso * (dot(q, primeiro) < 0.0 ? -q : q);
  }
  int linha = aqui.x - aqui.x % uForma.y, i = int(ponto);
  vec4 desvio = mix(texelFetch(uDesvios, ivec2(linha + i, aqui.y), 0),
    texelFetch(uDesvios, ivec2(linha + min(i + 1, uForma.y - 1), aqui.y), 0), ponto - float(i));
  float vento = clamp(meio.w, 0.0, 1.0);
  // molhado cola-se em madeixas; com vento abrem-se
  float abre = 1.0 + s * (vento * uJeito.z * 0.6 - uJeito.y * 0.65);
  vec3 lugar = meio.xyz + rodarQuat(normalize(giro), desvio.xyz) * abre;
  // cada fio treme à sua maneira, para o vento não levar tudo como um pano
  if (vento > 0.0) {
    vec3 fase = vec3(1.0, 1.7, 2.3) * (acaso * 40.0) + uJeito.x * (5.0 + 6.0 * acaso + vec3(0.0, 1.3, 2.1));
    lugar += sin(fase - s * 4.0) * (s * s * vento * (1.0 - uJeito.y) * 0.014 * (0.3 + acaso));
  }
  float perto = smoothstep(0.55, 1.0, float(aqui.x % uForma.y) / float(uForma.y - 1)) * chamuscado;
  // a ponta queimada encarquilha
  if (perto > 0.0) {
    vec3 volta = vec3(acaso * 6.28, acaso * 25.0, acaso * 71.0) + s * 60.0;
    lugar += sin(volta) * 0.004 * perto;
  }
  // entre duas guias, um fio pode passar por dentro do corpo: sai, menos o que já entrava em repouso
  for (int i = 0; i < uQuantasCapsulas; i++) {
    vec4 ponta = uCapsulas[i * 2];
    vec3 eixo = uCapsulas[i * 2 + 1].xyz, dela = lugar - ponta.xyz;
    dela -= eixo * clamp(dot(dela, eixo) / max(dot(eixo, eixo), 1e-9), 0.0, 1.0);
    float fora = length(dela), falta = ponta.w - desvio.w - 0.0004 - fora;
    if (falta > 0.0) lugar += dela / max(fora, 1e-5) * falta;
  }
  float ponta = smoothstep(0.86, 1.0, float(aqui.x % uForma.y) / float(uForma.y - 1));
  saida_ = vec4(lugar, floor(perto * 63.0) + min(brasa * ponta, 0.99));
}`;

/** Ler os fios já no lugar, e a largura que cada um tem no ecrã. */
const UM_FIO = `
uniform sampler2D uFiosAgora, uPesos;
uniform ivec4 uForma;     // fios por linha, pontos do fio, níveis da fita, livre
uniform vec4 uGrossura;   // raio na raiz, raio na ponta, vezes, fios à vista (com casas decimais)
uniform mat4 uCabeca;     // de preso à cabeça para o mundo
vec4 lerPonto(int fio, int ponto){
  return texelFetch(uFiosAgora, ivec2(fio % uForma.x * uForma.y + ponto, fio / uForma.x), 0);
}
// o lugar e a direção a meio do fio (s de 0 a 1), por uma curva que passa nos pontos
vec4 noFio(int fio, float s, out vec3 direcao){
  float t = s * float(uForma.y - 1);
  int i = min(int(t), uForma.y - 2);
  float f = t - float(i);
  vec4 b = lerPonto(fio, i), c = lerPonto(fio, i + 1);
  vec4 a = i > 0 ? lerPonto(fio, i - 1) : 2.0 * b - c;
  vec4 d = i + 2 < uForma.y ? lerPonto(fio, i + 2) : 2.0 * c - b;
  vec3 u = c.xyz - a.xyz, v = 2.0 * a.xyz - 5.0 * b.xyz + 4.0 * c.xyz - d.xyz;
  vec3 w = 3.0 * (b.xyz - c.xyz) + d.xyz - a.xyz;
  direcao = u + f * (2.0 * v + 3.0 * f * w);
  return vec4(b.xyz + 0.5 * f * (u + f * (v + f * w)), f < 0.5 ? b.w : c.w);
}
// os últimos a sair vão afinando: a conta de fios muda sem se ver nenhum desaparecer
float raioEm(int fio, float s){
  float fica = clamp((uGrossura.w - float(fio)) / max(uGrossura.w * ${AFINAM}, 1.0), 0.0, 1.0);
  return mix(uGrossura.x, uGrossura.y, s * s) * uGrossura.z * fica * length(uCabeca[0].xyz);
}
`;

/** @param {string[]} defines */
export const vsDosFios = (defines) => `#version 300 es
${defines.map((nome) => `#define ${nome}\n`).join("")}
precision highp float;
precision highp int;
precision highp sampler2D;
${BLOCO}${UM_FIO}
uniform vec4 uOlho;       // metade da fita mais fina, a um metro; 1 em ortográfica; livres
uniform vec3 uEixo;       // o meio da cabeça: o cabelo está à volta dele
uniform sampler2D uLuzNoVolume;
uniform vec3 uVolumeCanto, uVolumeTamanho;
uniform ivec2 uVolume;    // casas de cada lado, grupos de luzes
out vec3 vMundo, vFio, vFora;
out vec4 vJeito;          // ao longo do fio, cobertura, chamuscado, brasa
flat out vec2 vAcaso;
out vec4 vChega0;         // quanto chega do sol, do ambiente e das duas primeiras luzes
#ifdef LUZES
out vec4 vChega1, vChega2;
#endif
vec4 noVolume(vec3 p, int grupo){
  float lado = float(uVolume.x);
  vec3 q = clamp((p - uVolumeCanto) / uVolumeTamanho, 0.0, 1.0) * (lado - 1.0);
  float baixo = min(floor(q.z), lado - 2.0);
  vec2 uv = (vec2(q.x + baixo * lado, q.y + float(grupo) * lado) + 0.5) / vec2(lado * lado, lado * float(uVolume.y));
  return mix(textureLod(uLuzNoVolume, uv, 0.0), textureLod(uLuzNoVolume, uv + vec2(1.0 / lado, 0.0), 0.0), q.z - baixo);
}
void main(){
  int fio = gl_InstanceID;
  float s = float(gl_VertexID >> 1) / float(uForma.z - 1);
  vec3 direcao;
  vec4 ponto = noFio(fio, s, direcao);
  vec3 mundo = (uCabeca * vec4(ponto.xyz, 1.0)).xyz;
  vec3 T = normalize(mat3(uCabeca) * direcao + vec3(0.0, 1e-9, 0.0));
  vec3 olha = uOlho.y > 0.5 ? vec3(uVista[0][2], uVista[1][2], uVista[2][2]) : uCamara.xyz - mundo;
  float longe = length(olha), raio = raioEm(fio, s), minimo = uOlho.x * (uOlho.y > 0.5 ? 1.0 : longe);
  vec3 lado = cross(T, olha);
  lado /= max(length(lado), 1e-6);
  // uma fita mais fina do que a placa sabe pintar cintila: fica com essa largura, e tapa só a parte que lhe cabia
  float largo = max(raio, minimo);
  vJeito = vec4(s, raio / largo, floor(ponto.w) / 63.0, fract(ponto.w));
  mundo += lado * largo * (float(gl_VertexID & 1) * 2.0 - 1.0);
  vMundo = mundo;
  vFio = T;
  vec3 fora = ponto.xyz - vec3(uEixo.x, min(ponto.y, uEixo.y), uEixo.z);
  vFora = mat3(uCabeca) * (fora / max(length(fora), 1e-5));
  float acaso = texelFetch(uPesos, ivec2(fio % uForma.x, fio / uForma.x), 0).w;
  vAcaso = vec2(acaso, fract(float(fio) * 0.61803399));
#ifndef SIMPLES
  vChega0 = noVolume(ponto.xyz, 0);
#ifdef LUZES
  vChega1 = noVolume(ponto.xyz, 1);
  vChega2 = noVolume(ponto.xyz, 2);
#endif
#endif
  gl_Position = raio > 0.0 ? uVP * vec4(mundo, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;

/** Os fios no mapa de sombra: poucos, e nunca mais finos do que um ponto do mapa. */
export const VS_SOMBRA = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
${UM_FIO}
uniform mat4 uLuzVP;
uniform float uPonto; // meio ponto do mapa, de -1 a 1
void main(){
  float s = float(gl_VertexID >> 1) / float(uForma.z - 1);
  vec3 direcao;
  vec3 ponto = noFio(gl_InstanceID, s, direcao).xyz;
  vec4 aqui = uLuzVP * (uCabeca * vec4(ponto, 1.0));
  vec4 adiante = uLuzVP * (uCabeca * vec4(ponto + direcao * 0.01, 1.0));
  vec2 anda = adiante.xy / adiante.w - aqui.xy / aqui.w;
  vec2 lado = vec2(-anda.y, anda.x) / max(length(anda), 1e-7);
  float raio = raioEm(gl_InstanceID, s) * length(vec3(uLuzVP[0][0], uLuzVP[1][0], uLuzVP[2][0])) / aqui.w;
  aqui.xy += lado * max(raio, uPonto) * (float(gl_VertexID & 1) * 2.0 - 1.0) * aqui.w;
  gl_Position = aqui;
}`;

export const FS_SOMBRA = `#version 300 es
precision highp float;
void main(){}`;
