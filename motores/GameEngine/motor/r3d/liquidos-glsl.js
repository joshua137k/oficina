// O código da placa que transforma gotas numa superfície de água (ver liquidos.js).
import { BLOCO, FS_LUZ } from "./shaders.js";

const CABECA = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

// a distância à câmara, a partir do que ficou guardado na profundidade
const DISTANCIA = `
uniform vec4 uProj; // P00, P11, perto, longe
uniform float uOrto;
float distanciaDe(float fundo){
  float n = uProj.z, f = uProj.w;
  return uOrto > 0.5 ? mix(n, f, fundo) : 2.0 * n * f / (f + n - (fundo * 2.0 - 1.0) * (f - n));
}
`;

/** Uma gota: um quadrado virado para a câmara. */
export const VS_GOTA = `${CABECA}${BLOCO}
layout(location=0) in vec4 iGota; // o sítio, em casas da grelha, e 0 (não existe) ou 1 mais a espuma
uniform vec4 uOrigem;             // o canto da grelha, e o lado de uma casa
uniform float uRaio;
out vec2 vLugar;
out float vEspuma;
flat out vec3 vCentro;
void main(){
  if (iGota.w <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 mundo = uOrigem.xyz + iGota.xyz * uOrigem.w;
  vLugar = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  vEspuma = iGota.w - 1.0;
  vCentro = (uVista * vec4(mundo, 1.0)).xyz;
  vec3 dir = vec3(uVista[0][0], uVista[1][0], uVista[2][0]);
  vec3 cima = vec3(uVista[0][1], uVista[1][1], uVista[2][1]);
  gl_Position = uVP * vec4(mundo + (dir * vLugar.x + cima * vLugar.y) * uRaio, 1.0);
}`;

/** A distância da câmara à frente da água. */
export const FS_DISTANCIA = `${CABECA}${DISTANCIA}
in vec2 vLugar;
flat in vec3 vCentro;
uniform float uRaio;
uniform sampler2D uFundo;
uniform float uPorPonto; // pontos do ecrã por cada ponto desta imagem
layout(location=0) out float distancia;
void main(){
  float longe2 = dot(vLugar, vLugar);
  if (longe2 > 1.0) discard;
  distancia = -vCentro.z - uRaio * sqrt(1.0 - longe2);
  if (distancia < uProj.z) discard;
  if (distancia > distanciaDe(texelFetch(uFundo, ivec2(gl_FragCoord.xy * uPorPonto), 0).r)) discard;
  gl_FragDepth = clamp((distancia - uProj.z) / (uProj.w - uProj.z), 0.0, 1.0);
}`;

/** Quanta água há em cada ponto do ecrã (r), e quanta dela é espuma (g). Soma-se gota a gota. */
export const FS_GROSSURA = `${CABECA}${DISTANCIA}
in vec2 vLugar;
in float vEspuma;
flat in vec3 vCentro;
uniform float uRaio;
uniform float uLargura; // de uma gota, em metros
uniform sampler2D uFundo;
uniform float uPorPonto;
layout(location=0) out vec4 grossura;
void main(){
  float perto = 1.0 - dot(vLugar, vLugar);
  if (perto <= 0.0) discard;
  float atras = distanciaDe(texelFetch(uFundo, ivec2(gl_FragCoord.xy * uPorPonto), 0).r);
  // só conta a que está à frente da cena
  float dentro = clamp((atras + vCentro.z) / uLargura + 0.5, 0.0, 1.0);
  // o volume da gota espalhado por uma mancha macia, para não se ver cada uma
  dentro *= uLargura * uLargura * uLargura * 3.0 * perto * perto / (3.14159 * uRaio * uRaio);
  if (dentro <= 0.0) discard;
  grossura = vec4(dentro, dentro * vEspuma, 0.0, 1.0);
}`;

/** Alisa a superfície num sentido, sem misturar a água da frente com a de trás. */
export const FS_ALISAR = `${CABECA}
in vec2 vUv;
uniform sampler2D uDistancia;
uniform vec2 uSentido;  // um ponto para o lado, ou para cima
uniform float uAlcance; // em metros
uniform float uEscala;  // pontos por metro, a um metro da câmara
uniform float uOrto;
uniform float uDegrau;  // em metros: uma dobra maior do que isto já é outra água
layout(location=0) out float saida_;
const int VEZES = 10;
void main(){
  ivec2 aqui = ivec2(gl_FragCoord.xy);
  float d = texelFetch(uDistancia, aqui, 0).r;
  if (d <= 0.0) { saida_ = 0.0; return; }
  float pontos = uAlcance * uEscala / (uOrto > 0.5 ? 1.0 : d);
  int passo = max(1, int(pontos / float(VEZES) + 0.5));
  // um buraco estreito entre gotas, com água à frente dos dois lados: tapa-se
  ivec2 margem = ivec2(uSentido * max(2.0, pontos * 0.3));
  float antes = texelFetch(uDistancia, aqui - margem, 0).r, depois = texelFetch(uDistancia, aqui + margem, 0).r;
  if (antes > 0.0 && depois > 0.0) {
    float tampa = max(antes, depois);
    if (d - tampa > uDegrau * 0.5) d = tampa;
  }
  float soma = d, peso = 1.0;
  for (int i = 1; i <= VEZES; i++) {
    if (float(i * passo) > max(pontos, 2.0)) break;
    ivec2 lado = ivec2(uSentido) * i * passo;
    float a = texelFetch(uDistancia, aqui + lado, 0).r, b = texelFetch(uDistancia, aqui - lado, 0).r;
    if (a <= 0.0 || b <= 0.0) break;
    // a média dos dois lados não depende da inclinação: só conta a dobra
    if (abs((a + b) * 0.5 - d) > uDegrau) break;
    float t = float(i) / float(VEZES);
    float w = exp(-3.0 * t * t);
    soma += (a + b) * w;
    peso += 2.0 * w;
  }
  saida_ = soma / peso;
}`;

/** Junta a água à imagem: o que se vê através dela, o que ela reflete e a espuma. */
export const fsAgua = (defines) => `#version 300 es
#define LEVE
${defines}${FS_LUZ}
${DISTANCIA}
in vec2 vUv;
uniform highp sampler2D uCena, uFundo, uDistancia, uGrossura;
uniform mat4 uProjecao;
uniform vec4 uCor;    // cor, e quantos metros até tapar o que está atrás
uniform vec4 uAspeto; // quanto entorta, brilho, espuma, raio de uma gota
uniform vec3 uLonge;  // a cor do céu
out vec4 saida_;

vec3 naCamara(vec2 uv, float d){
  vec2 q = uv * 2.0 - 1.0;
  vec2 lado = (q + vec2(uProjecao[2][0], uProjecao[2][1])) / vec2(uProjecao[0][0], uProjecao[1][1]);
  return vec3(uOrto > 0.5 ? lado : lado * d, -d);
}
float distanciaEm(vec2 uv){ return textureLod(uDistancia, uv, 0.0).r; }
// a inclinação da superfície, pelo lado onde há menos salto
vec3 normalEm(vec2 uv, vec3 p, vec2 t){
  float a = distanciaEm(uv + vec2(t.x, 0.0)), b = distanciaEm(uv - vec2(t.x, 0.0));
  float c = distanciaEm(uv + vec2(0.0, t.y)), d = distanciaEm(uv - vec2(0.0, t.y));
  bool dir = b <= 0.0 || (a > 0.0 && abs(a + p.z) < abs(b + p.z));
  bool cima = d <= 0.0 || (c > 0.0 && abs(c + p.z) < abs(d + p.z));
  if ((dir ? a : b) <= 0.0 || (cima ? c : d) <= 0.0) return vec3(0.0, 0.0, 1.0);
  vec3 x = dir ? naCamara(uv + vec2(t.x, 0.0), a) - p : p - naCamara(uv - vec2(t.x, 0.0), b);
  vec3 y = cima ? naCamara(uv + vec2(0.0, t.y), c) - p : p - naCamara(uv - vec2(0.0, t.y), d);
  return normalize(cross(x, y));
}
vec3 cenaEm(vec2 uv){
  vec3 c = textureLod(uCena, uv, 0.0).rgb;
  return uQual.y < 0.5 ? pow(c, vec3(2.2)) : c;
}
void main(){
  float d = texelFetch(uDistancia, ivec2(vUv * vec2(textureSize(uDistancia, 0))), 0).r;
  if (d <= 0.0) discard;
  vec2 agua = textureLod(uGrossura, vUv, 0.0).rg;
  vec3 p = naCamara(vUv, d), n = normalEm(vUv, p, 1.0 / vec2(textureSize(uDistancia, 0)));
  mat3 deVolta = transpose(mat3(uVista));
  vec3 mundo = deVolta * (p - uVista[3].xyz), N = deVolta * n;
  vec3 V = uOrto > 0.5 ? deVolta * vec3(0.0, 0.0, 1.0) : normalize(uCamara.xyz - mundo);

  // o que se vê através da água, entortado; nunca o que está à frente dela
  vec2 desvio = -n.xy * uAspeto.x * min(agua.x, 0.6) * uProj.xy * 0.5 / (uOrto > 0.5 ? 1.0 : d);
  for (int i = 0; i < 4; i++) {
    if (distanciaDe(textureLod(uFundo, vUv + desvio, 0.0).r) >= d) break;
    desvio = i < 3 ? desvio * 0.5 : vec2(0.0);
  }
  vec3 atras = cenaEm(vUv + desvio);

  float sol = dot(uSolCor.rgb, uSolCor.rgb) > 0.0 ? solEm(mundo) : 0.0;
  vec3 luz = ambienteEm(mundo, N) + uSolCor.rgb * sol * (0.25 + 0.5 * max(dot(N, uSolDir.xyz), 0.0));
  // cada metro de água come a luz das outras cores
  vec3 passa = exp(-(1.0 - uCor.rgb) * agua.x * 2.2 / uCor.a);
  float tapa = 1.0 - exp(-agua.x * agua.x * 1.4 / (uCor.a * uCor.a));
  vec3 c = mix(atras * passa, uCor.rgb * luz, tapa);

  float rasante = pow(1.0 - max(dot(N, V), 0.0), 5.0);
  vec3 R = reflect(-V, N);
  vec3 ceu = mix(ambienteEm(mundo, R), uLonge, smoothstep(-0.1, 0.35, R.y) * 0.75);
  // numa beira fina a superfície ainda é a curva das gotas, e não a da água: reflete pouco
  float funda = smoothstep(uAspeto.w * 0.3, uAspeto.w * 1.8, agua.x);
  c = mix(c, ceu, (0.03 + 0.97 * rasante * funda) * uAspeto.y);
  vec3 meio = normalize(V + uSolDir.xyz);
  c += uSolCor.rgb * sol * pow(max(dot(N, meio), 0.0), 160.0) * 1.6 * uAspeto.y * funda;

  float espuma = smoothstep(0.12, 0.75, agua.y / max(agua.x, 1e-4)) * uAspeto.z;
  c = mix(c, vec3(0.92, 0.96, 1.0) * luz, espuma * 0.9);

  float nevoa = uNevoa.a > 0.5 ? smoothstep(uContagem.y, uContagem.z, distance(mundo, uCamara.xyz)) : 0.0;
  vec3 ar = uNevoa.rgb;
#ifdef ALTURA
  nevoa = 1.0 - (1.0 - nevoa) * (1.0 - nevoaAltura(mundo));
  ar = corDaNevoa(mundo);
#endif
  c = mix(c, ar, nevoa);
  // onde a água é muito fina desfaz-se na cena
  c = mix(cenaEm(vUv), c, smoothstep(uAspeto.w * 0.1, uAspeto.w * 0.9, agua.x));
  if (uQual.y < 0.5) c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
  // o alfa em HDR é o brilho para os reflexos de ecrã: a água já fez os seus
  saida_ = vec4(c, uQual.y < 0.5 ? 1.0 : 0.0);
}`;

export const FS_COPIAR = `${CABECA}
in vec2 vUv;
out vec4 saida_;
uniform sampler2D uCena;
void main(){ saida_ = vec4(texture(uCena, vUv).rgb, 1.0); }`;
