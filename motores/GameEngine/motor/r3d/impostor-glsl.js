// Os shaders dos impostores: os que tiram as fotografias e os que as mostram.

/** Fotografias à volta (uma a cada 30 graus) e em altura (de lado a de cima, uma a cada 22,5 graus). */
export const VOLTAS = 12;
export const ALTURAS = 5;

// de onde se fotografa: para a direita, para cima e para a câmara
const VISTA_DE = `
mat3 vistaDe(float volta, float altura){
  float giro = volta * ${((Math.PI * 2) / VOLTAS).toFixed(8)};
  float subida = altura * ${(Math.PI / 2 / (ALTURAS - 1)).toFixed(8)};
  vec3 direita = vec3(cos(giro), 0.0, -sin(giro));
  vec3 frente = vec3(sin(giro) * cos(subida), sin(subida), cos(giro) * cos(subida));
  return mat3(direita, cross(frente, direita), frente);
}`;

export const VS_FOTOGRAFAR = `#version 300 es
precision highp float;
layout(location=0) in vec3 aVert;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec2 aTex;
layout(location=3) in vec4 aVCor;
uniform mat4 uPeca;
uniform vec4 uBola; // centro e raio
uniform vec2 uDeOnde;
uniform vec2 uRepetir;
out vec3 vNormal;
out vec2 vUv;
out vec4 vCor;
out float vFundura;
${VISTA_DE}
void main(){
  mat3 vista = vistaDe(uDeOnde.x, uDeOnde.y);
  vec3 ponto = ((uPeca * vec4(aVert, 1.0)).xyz - uBola.xyz) * vista / uBola.w;
  vNormal = (transpose(inverse(mat3(uPeca))) * aNorm) * vista;
  vUv = aTex * uRepetir;
  vCor = aVCor;
  vFundura = ponto.z;
  gl_Position = vec4(ponto.xy, -ponto.z * 0.98, 1.0);
}`;

export const FS_FOTOGRAFAR = `#version 300 es
precision highp float;
in vec3 vNormal;
in vec2 vUv;
in vec4 vCor;
in float vFundura;
uniform sampler2D uTextura;
uniform vec4 uCor;
uniform float uCorte;
uniform float uTinge; // 1: esta peça leva a cor de cada cópia
layout(location=0) out vec4 cor_;
layout(location=1) out vec4 forma_;
void main(){
  vec4 cor = texture(uTextura, vUv) * uCor * vCor;
  if (cor.a < uCorte) discard;
  vec3 normal = normalize(vNormal);
  if (!gl_FrontFacing) normal = -normal;
  cor_ = vec4(cor.rgb, 1.0);
  forma_ = vec4(normal.xy, vFundura, uTinge * 2.0 - 1.0) * 0.5 + 0.5;
}`;

/** O retângulo vira-se para quem olha, à volta do centro da coisa. */
export const VERTICE_DO_IMPOSTOR = `
uniform vec4 uBolaDeLonge;
flat out vec2 vDeOnde;
flat out vec4 vGiroDaCopia;
flat out vec4 vParaMim; // para onde está a câmara, e o raio em metros
void vertice(inout vec3 pos, inout vec3 normal){
  vec3 centro = iPos.xyz + rodarQuat(iRot, uBolaDeLonge.xyz * iEsc.xyz);
  vec3 paraMim = normalize(uCamara.xyz - centro);
  vec3 daqui = rodarQuat(vec4(-iRot.xyz, iRot.w), paraMim);
  float giro = atan(daqui.x, daqui.z);
  vec3 direita = vec3(cos(giro), 0.0, -sin(giro));
  vec3 cima = cross(daqui, direita);
  pos = uBolaDeLonge.xyz + (direita * (aTex.x * 2.0 - 1.0) + cima * (aTex.y * 2.0 - 1.0)) * uBolaDeLonge.w;
  normal = daqui;
  float subida = asin(clamp(daqui.y, 0.0, 1.0));
  vDeOnde = vec2(giro * ${(VOLTAS / (Math.PI * 2)).toFixed(8)}, subida * ${((ALTURAS - 1) / (Math.PI / 2)).toFixed(8)});
  vGiroDaCopia = iRot;
  vParaMim = vec4(paraMim, uBolaDeLonge.w * iEsc.y);
}`;

export const SUPERFICIE_DO_IMPOSTOR = `
uniform sampler2D uFormaDeLonge;
uniform vec3 uCorDaFoto;
flat in vec2 vDeOnde;
flat in vec4 vGiroDaCopia;
flat in vec4 vParaMim;
${VISTA_DE}
vec3 rodarNormal(vec4 giro, vec3 v){
  return v + 2.0 * cross(giro.xyz, cross(giro.xyz, v) + giro.w * v);
}
vec4 somaCor;
vec3 somaNormal;
vec2 somaFundura; // e quanto a cor da cópia tinge
void juntarVista(float volta, float altura, float peso, vec2 dx, vec2 dy){
  if (peso <= 0.0) return;
  vec2 quantas = vec2(${VOLTAS}.0, ${ALTURAS}.0);
  vec2 uv = (vec2(mod(volta, quantas.x), altura) + vUv) / quantas;
  // na borda de um triângulo a normal vem misturada com o vazio: a cor traz no alfa quanto dela é a sério
  vec4 cor = textureGrad(uTextura, uv, dx, dy) * peso;
  vec4 forma = textureGrad(uFormaDeLonge, uv, dx, dy) * peso;
  vec2 lado = forma.xy * 2.0 - cor.a;
  float frente = sqrt(max(cor.a * cor.a - dot(lado, lado), 0.0));
  somaCor += cor;
  somaNormal += vistaDe(volta, altura) * vec3(lado, frente);
  somaFundura += vec2(forma.z * 2.0 - cor.a, forma.w);
}
void superficie(inout Superficie s){
  vec2 dx = dFdx(vUv) / vec2(${VOLTAS}.0, ${ALTURAS}.0);
  vec2 dy = dFdy(vUv) / vec2(${VOLTAS}.0, ${ALTURAS}.0);
  vec2 antes = floor(vDeOnde);
  antes.y = min(antes.y, ${ALTURAS - 2}.0);
  // quase sempre uma fotografia só; perto do meio passa-se de uma para a outra
  vec2 passa = smoothstep(0.3, 0.7, vDeOnde - antes);
  somaCor = vec4(0.0);
  somaNormal = vec3(0.0);
  somaFundura = vec2(0.0);
  juntarVista(antes.x, antes.y, (1.0 - passa.x) * (1.0 - passa.y), dx, dy);
  juntarVista(antes.x + 1.0, antes.y, passa.x * (1.0 - passa.y), dx, dy);
  juntarVista(antes.x, antes.y + 1.0, (1.0 - passa.x) * passa.y, dx, dy);
  juntarVista(antes.x + 1.0, antes.y + 1.0, passa.x * passa.y, dx, dy);
  float cobre = max(somaCor.a, 1e-3);
  s.alfa = somaCor.a;
  s.cor = somaCor.rgb / cobre * mix(vec3(1.0), vCor.rgb / uCorDaFoto, clamp(somaFundura.y / cobre, 0.0, 1.0));
  s.normal = normalize(rodarNormal(vGiroDaCopia, somaNormal) + vParaMim.xyz * 1e-3);
  // a luz e a sombra são as do sítio a sério, e não as do retângulo: senão a copa fazia sombra a si própria
  noSitio = vMundo + vParaMim.xyz * (somaFundura.x / cobre * vParaMim.w);
}`;
