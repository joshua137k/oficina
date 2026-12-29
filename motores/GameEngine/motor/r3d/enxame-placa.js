// Partículas que vivem na placa gráfica: nascem, andam, batem nas coisas e morrem sem passar pelo processador. Até um milhão.
// É WebGL2 (transform feedback), por isso não precisa de WebGPU. Desenham-se pelo enxames.js, com a mesma luz e as mesmas margens suaves.
// Cada uma guarda 8 números: posição e vida que falta; velocidade e semente. O resto (tamanho, cor, rotação) sai da semente.
import { BLOCO } from "./shaders.js";

const LEVAS = 8; // quantos sítios diferentes podem nascer numa só passagem
export const FORMAS = ["disco", "anel", "esfera", "caixa"];
export const ANIMACOES = ["parada", "vida", "repete", "acaso"];
export const BATE = ["nao", "salta", "para", "morre"];

const SORTE = `
uint baralha(uint x){ x = x * 747796405u + 2891336453u; x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u; return (x >> 22u) ^ x; }
float sorte(float s, uint k){ return float(baralha(floatBitsToUint(s) ^ (k * 2654435769u)) >> 8u) / 16777216.0; }
`;

export const VS_PASSO = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location=0) in vec4 a;
layout(location=1) in vec4 b;
out vec4 A; out vec4 B;
${BLOCO}${SORTE}
uniform float uDt, uAgora, uAbre;
uniform int uMax, uLevas, uForma, uBate;
uniform ivec2 uNasce[${LEVAS}];  // o primeiro lugar, quantos
uniform vec4 uOnde[${LEVAS}];
uniform mat3 uEixos;
uniform vec4 uCaixa;    // lados, raio
uniform vec4 uDirige;   // direção (0 = todos os lados), segue
uniform vec4 uVida;     // vida de, a; velocidade de, a
uniform vec4 uAr2;      // gravidade, atrito, redemoinhos, quanto salta
uniform vec3 uVento, uAnda;
uniform vec4 uProj;
uniform float uOrto;
#ifdef FUNDO
uniform sampler2D uFundo;
float linear(float z){ float n = uProj.z, f = uProj.w; return uOrto > 0.5 ? mix(n, f, z) : 2.0 * n * f / (f + n - (z * 2.0 - 1.0) * (f - n)); }
vec3 naVista(ivec2 t, vec2 tam){
  float z = linear(texelFetch(uFundo, clamp(t, ivec2(0), ivec2(tam) - 1), 0).r); vec2 q = (vec2(t) + 0.5) / tam * 2.0 - 1.0;
  return vec3(q / uProj.xy * (uOrto > 0.5 ? 1.0 : z), -z);
}
#endif
void main(){
  vec3 p = a.xyz, v = b.xyz; float vida = a.w, s = b.w;
  gl_Position = vec4(2.0);
  for (int i = 0; i < uLevas; i++) {
    int k = (gl_VertexID - uNasce[i].x + uMax) % uMax;
    if (k >= uNasce[i].y) continue;
    // a hora baralha-se antes de se juntar ao número: senão duas nascidas em horas diferentes calhavam com a mesma sorte
    s = float(baralha(uint(gl_VertexID) ^ baralha(floatBitsToUint(uAgora + float(i) * 0.37))) >> 9u) / 8388608.0 + 1e-6;
    float an = sorte(s, 1u) * 6.2831853, r = sorte(s, 2u); vec3 d;
    if (uForma == 3) d = uEixos * ((vec3(r, sorte(s, 3u), sorte(s, 4u)) - 0.5) * uCaixa.xyz);
    else if (uForma == 2) { float u = r * 2.0 - 1.0, q = pow(sorte(s, 3u), 1.0 / 3.0) * uCaixa.w, l = sqrt(1.0 - u * u) * q; d = vec3(cos(an) * l, u * q, sin(an) * l); }
    else { float q = (uForma == 1 ? 1.0 : sqrt(r)) * uCaixa.w; d = vec3(cos(an) * q, 0.0, sin(an) * q); }
    float u = sorte(s, 5u) * 2.0 - 1.0, t = sorte(s, 6u) * 6.2831853, l = sqrt(1.0 - u * u); vec3 dir = vec3(cos(t) * l, u, sin(t) * l);
    if (dot(uDirige.xyz, uDirige.xyz) > 0.0) dir = uDirige.xyz + dir * uAbre;
    v = dir * mix(uVida.z, uVida.w, sorte(s, 7u)); vida = mix(uVida.x, uVida.y, sorte(s, 8u));
    p = uOnde[i].xyz + d + v * uDt * sorte(s, 9u); // espalhadas pelo tempo que passou, e não aos solavancos
    A = vec4(p, vida); B = vec4(v, s); return;
  }
  if (vida <= 0.0) { A = vec4(p, 0.0); B = b; return; }
  vida -= uDt;
  vec3 w = uVento;
  if (uAr2.z > 0.0) {
    float t = uAgora * 0.7; vec3 q = p * 0.9;
    w += uAr2.z * vec3(sin(q.y * 1.3 + t) + sin(q.z * 2.1 - t * 1.7) * 0.6, 0.6 * (sin(q.x * 1.7 - t * 1.3) + sin(q.z * 1.1 + t) * 0.6), cos(q.y * 1.5 - t * 1.1) + sin(q.x * 2.3 + t * 1.9) * 0.6);
  }
  v = w + (v - w) * exp(-uAr2.y * uDt); v.y += uAr2.x * uDt;
  if (uDirige.w > 0.5) p += uAnda;
  vec3 novo = p + v * uDt;
#ifdef FUNDO
  // bate no que a câmara vê: a profundidade da imagem diz onde estão as coisas
  if (uBate > 0) {
    // Um passo comprido prova-se aos bocados de 5 cm: com poucas imagens por segundo e de vista rasante, o passo
    // inteiro salta um tampo, ou vai cair atrás de outra face dele, e a partícula atravessa-o.
    int bocados = int(clamp(ceil(length(v) * uDt / 0.05), 1.0, 8.0));
    float dt = uDt / float(bocados);
    vec3 passo = v * dt;
    vec2 tam = vec2(textureSize(uFundo, 0));
    for (int k = 0; k < bocados; k++) {
      vec3 antes = p + passo * float(k);
      vec4 c = uVP * vec4(antes + passo, 1.0); vec3 n = c.xyz / c.w;
      if (c.w <= 0.0 || abs(n.x) >= 1.0 || abs(n.y) >= 1.0) continue;
      ivec2 t = ivec2((n.xy * 0.5 + 0.5) * tam);
      float eu = linear(n.z * 0.5 + 0.5), cena = linear(texelFetch(uFundo, t, 0).r);
      if (eu <= cena || eu >= cena + 0.35 + length(v) * dt * 1.5) continue;
      vec3 o = naVista(t, tam), dx = naVista(t + ivec2(1, 0), tam) - o, dx2 = o - naVista(t - ivec2(1, 0), tam), dy = naVista(t + ivec2(0, 1), tam) - o, dy2 = o - naVista(t - ivec2(0, 1), tam);
      if (abs(dx2.z) < abs(dx.z)) dx = dx2; if (abs(dy2.z) < abs(dy.z)) dy = dy2;
      vec3 m = normalize(transpose(mat3(uVista)) * cross(dx, dy));
      if (uBate == 3) vida = 0.0;
      else if (dot(v, m) < 0.0) { v = uBate == 2 ? vec3(0.0) : reflect(v, m) * vec3(1.0) - m * dot(reflect(v, m), m) * (1.0 - uAr2.w); if (uBate == 1) v -= (v - m * dot(v, m)) * 0.25; novo = antes + v * dt * float(bocados - k); }
      else if (uBate == 2) novo = antes;
      else continue;
      break;
    }
  }
#endif
  A = vec4(novo, max(vida, 0.0)); B = vec4(v, s);
}`;
export const FS_NADA =
  "#version 300 es\nprecision lowp float;\nout vec4 o; void main(){ o = vec4(1.0); }";

/** No lugar dos quatro atributos do enxames.js: os mesmos números, tirados da semente. */
export const VS_ABRIR = `
layout(location=0) in vec4 a;
layout(location=1) in vec4 b;
uniform vec4 uP[8];
vec4 iPos, iCor, iVel, iFolha;
${SORTE}
bool abrir(){
  if (a.w <= 0.0) return false;
  float total = mix(uP[0].x, uP[0].y, sorte(b.w, 8u)), k = clamp(1.0 - a.w / total, 0.0, 1.0), t = mix(uP[0].z, uP[0].w, sorte(b.w, 10u));
  vec3 cor = sorte(b.w, 11u) < 0.5 ? uP[1].rgb : uP[2].rgb; if (uP[3].w > 0.5) cor = mix(cor, uP[3].rgb, k);
  float ap = uP[4].x, de = uP[4].y, op = uP[1].w * (ap > 0.0 && k < ap ? k / ap : 1.0) * (de > 0.0 && k > 1.0 - de ? (1.0 - k) / de : 1.0);
  iPos = vec4(a.xyz, t * mix(1.0, uP[2].w, 1.0 - (1.0 - k) * (1.0 - k))); iCor = vec4(cor * uP[4].w, op);
  iVel = vec4(b.xyz, (uP[5].z > 0.5 ? 0.0 : sorte(b.w, 12u) * 6.2831853) + mix(uP[5].x, uP[5].y, sorte(b.w, 13u)) * (total - a.w));
  float Q = uP[6].x, q = 0.0, nasceu = floor(sorte(b.w, 14u) * Q);
  if (Q > 1.0) { if (uP[6].y > 2.5) q = nasceu; else if (uP[6].y > 1.5) q = mod(nasceu + (total - a.w) * uP[6].z, Q); else if (uP[6].y > 0.5) q = k * (Q - 1.0); }
  float q0 = floor(q); iFolha = vec4(q0, uP[6].y > 1.5 && uP[6].y < 2.5 ? mod(q0 + 1.0, Q) : min(q0 + 1.0, Q - 1.0), q - q0, uP[4].z);
  return true;
}
`;
export { LEVAS };
