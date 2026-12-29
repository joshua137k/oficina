// GLSL das sondas de reflexo: ler o que se vê à volta de um sítio, e preparar essas imagens.

/** Quantas sondas de reflexo a placa conhece ao mesmo tempo. */
export const MAX_SITIOS = 8;
/** As versões de cada imagem, da mais nítida (metal polido) à mais desfocada (metal baço). */
export const NIVEIS_DO_SITIO = 6;

/** O que vai no fim do bloco comum. Tem de bater certo com Arredores.enviar(). */
export const BLOCO_SITIOS = `
  mat4 uSitioCaixa[${MAX_SITIOS}];  // do mundo para dentro da caixa: de -1 a 1 em cada eixo
  vec4 uSitioCentro[${MAX_SITIOS}]; // de onde se tirou a imagem, força
  vec4 uSitioBorda[${MAX_SITIOS}];  // meio tamanho a dividir pela margem
  vec4 uSitioMais[${MAX_SITIOS}];   // camada da imagem, o reflexo bate nas paredes da caixa
`;

/** Uma direção guarda-se num quadrado: a esfera aberta como um octaedro. */
const DOBRAR = `
vec2 sinalDe(vec2 v){ return vec2(v.x >= 0.0 ? 1.0 : -1.0, v.y >= 0.0 ? 1.0 : -1.0); }
`;

export const FS_SITIOS = `
#if defined(ARREDORES) || defined(MAPA_AMBIENTE)
${DOBRAR}
vec2 quadradoDe(vec3 d){
  d /= abs(d.x) + abs(d.y) + abs(d.z);
  vec2 p = d.y >= 0.0 ? d.xz : (1.0 - abs(d.zx)) * sinalDe(d.xz);
  return p * 0.5 + 0.5;
}
#endif
#ifdef ARREDORES
uniform highp sampler2DArray uArredores;
// cada nível tem uma borda de um píxel, para o filtro não ver a costura
vec3 lerNivel(vec2 p, float camada, float nivel){
  float lado = float(textureSize(uArredores, int(nivel)).x);
  return textureLod(uArredores, vec3((p * (lado - 2.0) + 1.0) / lado, camada), nivel).rgb;
}
vec3 lerSitio(vec3 d, float camada, float nivel){
  vec2 p = quadradoDe(d);
  float a = floor(nivel);
  return mix(lerNivel(p, camada, a), lerNivel(p, camada, min(a + 1.0, ${NIVEIS_DO_SITIO - 1}.0)), nivel - a);
}
// O que se vê do ponto «mundo» na direção d. O alfa diz quanto disso as sondas sabem: 0 fora de todas as caixas.
vec4 reflexoDoSitio(vec3 mundo, vec3 d, float polido){
  float nivel = (1.0 - polido) * ${NIVEIS_DO_SITIO - 1}.0;
  vec4 soma = vec4(0.0);
  int quantos = int(uEcra.z);
  for (int i = 0; i < quantos; i++) {
    vec3 o = (uSitioCaixa[i] * vec4(mundo, 1.0)).xyz;
    vec3 fora = (abs(o) - 1.0) * uSitioBorda[i].xyz;
    float peso = clamp(1.0 - max(fora.x, max(fora.y, fora.z)), 0.0, 1.0) * (1.0 - soma.a);
    if (peso <= 0.0) continue;
    vec3 v = d;
    if (uSitioMais[i].y > 0.5) {
      // onde o raio bate na parede da caixa, visto do sítio de onde se tirou a imagem
      vec3 r = mat3(uSitioCaixa[i]) * d;
      r = mix(r, vec3(1e-5), lessThan(abs(r), vec3(1e-5)));
      vec3 t = (sign(r) - clamp(o, -0.999, 0.999)) / r;
      v = mundo + d * min(t.x, min(t.y, t.z)) - uSitioCentro[i].xyz;
    }
    soma += vec4(lerSitio(v, uSitioMais[i].x, nivel) * uSitioCentro[i].w, 1.0) * peso;
    if (soma.a > 0.995) break;
  }
  return soma;
}
#endif
`;

/** De seis imagens (um cubo) para o quadrado, com o desfoque de cada nível de aspereza (GGX). */
export const FS_PREPARAR = `#version 300 es
precision highp float;
precision highp samplerCube;
uniform samplerCube uCubo;
uniform vec4 uNivel; // lado deste nível, aspereza, lado de uma face do cubo, as cores vêm como no ecrã
uniform float uTeto;
out vec4 saida_;
${DOBRAR}
vec3 direcaoDe(vec2 p){
  if (abs(p.x) > 1.0) p = vec2(sign(p.x) * (2.0 - abs(p.x)), -p.y);
  if (abs(p.y) > 1.0) p = vec2(-p.x, sign(p.y) * (2.0 - abs(p.y)));
  vec3 d = vec3(p.x, 1.0 - abs(p.x) - abs(p.y), p.y);
  if (d.y < 0.0) d.xz = (1.0 - abs(p.yx)) * sinalDe(p);
  return normalize(d);
}
vec3 ler(vec3 d, float nivel){
  vec3 c = textureLod(uCubo, d, nivel).rgb;
  if (uNivel.w > 0.5) c = pow(c, vec3(2.2));
  return min(c, vec3(uTeto)); // um ponto muito forte (o sol) fazia manchas
}
float aoContrario(uint b){
  b = (b << 16u) | (b >> 16u);
  b = ((b & 0x55555555u) << 1u) | ((b & 0xAAAAAAAAu) >> 1u);
  b = ((b & 0x33333333u) << 2u) | ((b & 0xCCCCCCCCu) >> 2u);
  b = ((b & 0x0F0F0F0Fu) << 4u) | ((b & 0xF0F0F0F0u) >> 4u);
  b = ((b & 0x00FF00FFu) << 8u) | ((b & 0xFF00FF00u) >> 8u);
  return float(b) * 2.3283064365386963e-10;
}
void main(){
  vec3 n = direcaoDe((gl_FragCoord.xy - 1.0) / (uNivel.x - 2.0) * 2.0 - 1.0);
  if (uNivel.y <= 0.0) { saida_ = vec4(ler(n, 0.0), 1.0); return; }
  vec3 x = normalize(cross(abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), n));
  vec3 y = cross(n, x);
  float a = uNivel.y * uNivel.y;
  float porPixel = 12.566371 / (6.0 * uNivel.z * uNivel.z);
  vec4 soma = vec4(0.0);
  const uint AMOSTRAS = 64u;
  for (uint i = 0u; i < AMOSTRAS; i++) {
    float volta = 6.2831853 * float(i) / float(AMOSTRAS), acaso = aoContrario(i);
    float c = sqrt((1.0 - acaso) / (1.0 + (a * a - 1.0) * acaso)), s = sqrt(1.0 - c * c);
    vec3 h = x * (cos(volta) * s) + y * (sin(volta) * s) + n * c;
    vec3 l = 2.0 * c * h - n;
    float nl = dot(n, l);
    if (nl <= 0.0) continue;
    // cada amostra lê uma versão pequena da imagem, do tamanho da parte que lhe cabe: menos grão
    float k = c * c * (a * a - 1.0) + 1.0;
    float densidade = a * a / (3.1415927 * k * k) * 0.25;
    float nivel = 0.5 * log2(1.0 / (float(AMOSTRAS) * densidade * porPixel)) + 1.0;
    soma += vec4(ler(l, max(nivel, 0.0)), 1.0) * nl;
  }
  saida_ = vec4(soma.rgb / max(soma.a, 1e-4), 1.0);
}`;
