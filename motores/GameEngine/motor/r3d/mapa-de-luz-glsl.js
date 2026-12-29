// GLSL do mapa de luz: a luz que chega de todos os lados e o que se vê refletido, tirados de uma imagem .hdr.
import { NIVEIS_DO_SITIO } from "./arredores-glsl.js";
import { NUMEROS_DA_LUZ } from "./luz-difusa.js";

/** O que vai no fim do bloco comum. Tem de bater certo com enviarMapa() em mapa-de-luz.js. */
export const BLOCO_MAPA = `
  vec4 uMapaLuz[${NUMEROS_DA_LUZ}]; // a luz para uma superfície baça, já com a força (ver luz-difusa.js)
  vec4 uMapaMais;   // cosseno e seno da rotação, força, há reflexo (0 na qualidade baixa)
`;

/** A luz que chega. Vem antes de ambienteEm(), que a usa. */
export const FS_LUZ_DO_MAPA = `
#ifdef MAPA_AMBIENTE
// do mundo para dentro do mapa, que se pode rodar à volta de Y
vec3 noMapa(vec3 d){
  return vec3(d.x * uMapaMais.x - d.z * uMapaMais.y, d.y, d.x * uMapaMais.y + d.z * uMapaMais.x);
}
vec3 luzDoMapa(vec3 n){
  n = noMapa(n);
  vec3 luz = uMapaLuz[0].rgb + uMapaLuz[1].rgb * n.y + uMapaLuz[2].rgb * n.z + uMapaLuz[3].rgb * n.x
    + uMapaLuz[4].rgb * (n.x * n.y) + uMapaLuz[5].rgb * (n.y * n.z) + uMapaLuz[6].rgb * (3.0 * n.z * n.z - 1.0)
    + uMapaLuz[7].rgb * (n.x * n.z) + uMapaLuz[8].rgb * (n.x * n.x - n.y * n.y);
  return max(luz, vec3(0.0));
}
#endif
`;

/** O que se reflete. Vem depois de FS_SITIOS: dentro da caixa de uma sonda manda a sonda. */
export const FS_REFLEXO_DO_MAPA = `
#ifdef MAPA_AMBIENTE
uniform highp sampler2D uMapaReflexo;
vec3 lerMapa(vec2 p, float nivel){
  float lado = float(textureSize(uMapaReflexo, int(nivel)).x);
  return textureLod(uMapaReflexo, (p * (lado - 2.0) + 1.0) / lado, nivel).rgb;
}
// o que se vê no mapa na direção d. aspereza: de 0 (nítido) a 1 (todo desfocado)
vec3 mapaEm(vec3 d, float aspereza){
  vec2 p = quadradoDe(noMapa(d));
  float nivel = aspereza * ${NIVEIS_DO_SITIO - 1}.0, a = floor(nivel);
  vec3 cor = lerMapa(p, a);
  if (nivel > a) cor = mix(cor, lerMapa(p, a + 1.0), nivel - a);
  return cor * uMapaMais.z;
}
// quanto de uma luz que vem de todos os lados se reflete: a cor do reflexo vezes x, mais y.
// É a aproximação de Karis à tabela da BRDF: poupa uma textura
vec2 parteRefletida(float aspereza, float nv){
  vec4 r = aspereza * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  return vec2(-1.04, 1.04) * a + r.zw;
}
vec3 reflexoComMapa(Superficie s, vec3 mundo, vec3 V){
  vec3 d = reflect(-V, s.normal);
  // num olho pequeno no ecrã, o mapa inteiro cabe em poucos píxeis: lê-se a versão desfocada que
  // cobre um píxel, senão cintila
  float porPixel = sqrt(0.35 * max(length(dFdx(d)), length(dFdy(d))));
  if (s.brilho < 0.0 && s.metal <= 0.0) return vec3(0.0); // mate de verdade
  float polido = clamp(s.brilho, 0.0, 1.0);
  vec3 ar = uMapaMais.w > 0.5 ? mapaEm(d, clamp(porPixel, 1.0 - polido, 1.0)) : ambienteEm(mundo, d);
#ifdef ARREDORES
  vec4 sitio = reflexoDoSitio(mundo, d, polido);
  ar = mix(ar, sitio.rgb, sitio.a);
#endif
  vec2 parte = parteRefletida(1.0 - polido, max(dot(s.normal, V), 0.0));
  // a conta de um só ressalto perde luz no que é áspero: devolve-se, senão um metal branco e baço ficava cinzento
  vec3 f0 = corDoReflexo(s), perdida = 1.0 + f0 * (1.0 / (parte.x + parte.y) - 1.0);
  return ar * (f0 * parte.x + parte.y) * perdida;
}
#endif
`;

/** Da imagem deitada (duas vezes mais larga do que alta) para uma face de um cubo. */
export const FS_CUBO_DO_MAPA = `#version 300 es
precision highp float;
uniform highp sampler2D uImagem;
uniform vec4 uFace; // qual, lado em píxeis, leituras por lado de um píxel, guarda as cores como no ecrã
out vec4 saida_;
vec3 direcaoDaFace(int face, vec2 p){
  if (face == 0) return vec3(1.0, -p.y, -p.x);
  if (face == 1) return vec3(-1.0, -p.y, p.x);
  if (face == 2) return vec3(p.x, 1.0, p.y);
  if (face == 3) return vec3(p.x, -1.0, -p.y);
  if (face == 4) return vec3(p.x, -p.y, 1.0);
  return vec3(-p.x, -p.y, -1.0);
}
void main(){
  vec3 soma = vec3(0.0);
  int n = int(uFace.z);
  for (int y = 0; y < n; y++) for (int x = 0; x < n; x++) {
    vec2 p = (gl_FragCoord.xy - 0.5 + (vec2(x, y) + 0.5) / uFace.z) / uFace.y * 2.0 - 1.0;
    vec3 d = normalize(direcaoDaFace(int(uFace.x), p));
    // o meio da imagem é -Z e a direita dela é +X (ver direcaoNoMapa em luz-difusa.js)
    vec2 uv = vec2(atan(d.x, -d.z) / 6.2831853 + 0.5, acos(clamp(d.y, -1.0, 1.0)) / 3.1415927);
    soma += textureLod(uImagem, uv, 0.0).rgb;
  }
  vec3 c = soma / float(n * n);
  if (uFace.w > 0.5) c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
  saida_ = vec4(c, 1.0);
}`;
