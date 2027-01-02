// Acabamento dos níveis "alta" e "ultra": a cena é desenhada em HDR e depois leva oclusão ambiente,
// reflexos de ecrã (raios marchados sobre a profundidade), halo das luzes e tom de cinema (ACES,
// o mesmo do Light Render).
import { programa, VS_ECRA } from "../gl/gl.js";
import { FS_LUZ } from "./shaders.js";
import { GLSL_CORRIGIR, porCorrecao } from "./cor-da-imagem.js";

const CABECA = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 saida_;
`;

// posição no espaço da câmara a partir da profundidade
const POSICAO = `
uniform sampler2D uFundo;
uniform vec4 uProj; // P00, P11, perto, longe
float distanciaEm(vec2 uv){
  float n = uProj.z, f = uProj.w;
  return 2.0 * n * f / (f + n - (textureLod(uFundo, uv, 0.0).r * 2.0 - 1.0) * (f - n));
}
vec3 posicaoEm(vec2 uv){
  // no centro do texel: a meia resolução cairia entre píxeis e faria riscas
  vec2 tam = vec2(textureSize(uFundo, 0));
  uv = (floor(uv * tam) + 0.5) / tam;
  float d = distanciaEm(uv);
  return vec3((uv * 2.0 - 1.0) * d / uProj.xy, -d);
}
// normal pelas vizinhas mais próximas em profundidade (não se engana nas bordas)
vec3 normalEm(vec2 uv, vec3 p){
  vec2 t = 1.0 / vec2(textureSize(uFundo, 0));
  vec3 a = posicaoEm(uv + vec2(t.x, 0.0)) - p, b = p - posicaoEm(uv - vec2(t.x, 0.0));
  vec3 c = posicaoEm(uv + vec2(0.0, t.y)) - p, d = p - posicaoEm(uv - vec2(0.0, t.y));
  return normalize(cross(abs(a.z) < abs(b.z) ? a : b, abs(c.z) < abs(d.z) ? c : d));
}
`;

const FS_OCLUSAO =
  CABECA +
  POSICAO +
  `
float integrarFatia(float h1, float h2, float gamma, float cosN) {
  float a1 = gamma + max(-acos(clamp(h1, -1.0, 1.0)) - gamma, -1.5707963);
  float a2 = gamma + min(acos(clamp(h2, -1.0, 1.0)) - gamma, 1.5707963);
  float sinG = sin(gamma);
  float i1 = -cos(2.0 * a1 - gamma) + cosN + 2.0 * a1 * sinG;
  float i2 = -cos(2.0 * a2 - gamma) + cosN + 2.0 * a2 * sinG;
  return 0.25 * (i1 + i2);
}
void main(){
  // GTAO (Ground Truth Ambient Occlusion): integra o horizonte em 3 fatias rotacionadas por píxel
  vec2 tam = vec2(textureSize(uFundo, 0));
  vec2 uv = (floor(vUv * tam - 0.25) + 0.5) / tam;
  vec3 p = posicaoEm(uv);
  float dist = -p.z;
  if (dist > uProj.w * 0.95) { saida_ = vec4(1.0); return; }
  vec3 n = normalEm(uv, p);
  vec3 V = normalize(-p);
  const float RAIO = 0.85;
  vec2 alcance = clamp(0.5 * RAIO * uProj.xy / max(dist, 0.08), vec2(0.002), vec2(0.16));
  float dBias = 0.025 + 0.0025 * dist;
  float ruidoA = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float ruidoB = fract(ruidoA * 17.137);
  float vis = 0.0;
  for (int f = 0; f < 3; f++) {
    float ang = (float(f) + ruidoA) * 1.04719755;
    vec2 dir2 = vec2(cos(ang), sin(ang));
    vec3 dirV = vec3(dir2, 0.0);
    vec3 orthoDir = dirV - dot(dirV, V) * V;
    vec3 eixo = normalize(cross(dirV, V));
    vec3 projN = n - eixo * dot(n, eixo);
    float projNLen = max(length(projN), 1e-4);
    float cosN = clamp(dot(projN, V) / projNLen, -1.0, 1.0);
    float gamma = sign(dot(orthoDir, projN)) * acos(cosN);
    float h1 = -1.0;
    float h2 = -1.0;
    for (int s = 0; s < 3; s++) {
      float passo = (float(s) + 0.35 + 0.65 * ruidoB) / 3.0;
      vec2 desvio = dir2 * (passo * passo) * alcance;
      vec3 q1 = posicaoEm(clamp(uv - desvio, vec2(0.002), vec2(0.998))) - p;
      float d1 = length(q1);
      float queda1 = 1.0 - smoothstep(RAIO * 0.5, RAIO, d1);
      if (d1 > dBias && queda1 > 0.0 && dot(q1, n) > dBias) {
        float c1 = dot(q1 / d1, V);
        h1 = max(h1, mix(-1.0, c1, queda1));
      }
      vec3 q2 = posicaoEm(clamp(uv + desvio, vec2(0.002), vec2(0.998))) - p;
      float d2 = length(q2);
      float queda2 = 1.0 - smoothstep(RAIO * 0.5, RAIO, d2);
      if (d2 > dBias && queda2 > 0.0 && dot(q2, n) > dBias) {
        float c2 = dot(q2 / d2, V);
        h2 = max(h2, mix(-1.0, c2, queda2));
      }
    }
    vis += projNLen * integrarFatia(h1, h2, gamma, cosN);
  }
  float ao = clamp(vis / 3.0, 0.0, 1.0);
  ao = mix(0.22, 1.0, clamp(ao + 0.16 * ao * (1.0 - ao), 0.0, 1.0));
  saida_ = vec4(ao);
}`;

const FS_REDUZIR =
  CABECA +
  `
uniform sampler2D uImagem;
uniform float uLimiar;
float lumaBloom(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 joelhoSuave(vec3 c) {
  float l = max(lumaBloom(c), 1e-4);
  float joelho = uLimiar * 0.5;
  float suave = clamp(l - uLimiar + joelho, 0.0, 2.0 * joelho);
  suave = (suave * suave) / max(4.0 * joelho, 1e-4);
  float peso = max(suave, l - uLimiar) / l;
  return min(c * max(peso, 0.0), vec3(16.0));
}
vec3 karis(vec3 a, vec3 b, vec3 c, vec3 d) {
  vec3 m = (a + b + c + d) * 0.25;
  return m / (1.0 + lumaBloom(m));
}
void main(){
  // Filtro de 13 amostras (estilo Unreal Engine) com média de Karis no 1.º nível para eliminar cintilação
  vec2 t = 1.0 / vec2(textureSize(uImagem, 0));
  vec3 a = texture(uImagem, vUv + t * vec2(-2.0,  2.0)).rgb;
  vec3 b = texture(uImagem, vUv + t * vec2( 0.0,  2.0)).rgb;
  vec3 c = texture(uImagem, vUv + t * vec2( 2.0,  2.0)).rgb;
  vec3 d = texture(uImagem, vUv + t * vec2(-2.0,  0.0)).rgb;
  vec3 e = texture(uImagem, vUv).rgb;
  vec3 f = texture(uImagem, vUv + t * vec2( 2.0,  0.0)).rgb;
  vec3 g = texture(uImagem, vUv + t * vec2(-2.0, -2.0)).rgb;
  vec3 h = texture(uImagem, vUv + t * vec2( 0.0, -2.0)).rgb;
  vec3 i = texture(uImagem, vUv + t * vec2( 2.0, -2.0)).rgb;
  vec3 j = texture(uImagem, vUv + t * vec2(-1.0,  1.0)).rgb;
  vec3 k = texture(uImagem, vUv + t * vec2( 1.0,  1.0)).rgb;
  vec3 l = texture(uImagem, vUv + t * vec2(-1.0, -1.0)).rgb;
  vec3 m = texture(uImagem, vUv + t * vec2( 1.0, -1.0)).rgb;
  vec3 saida;
  if (uLimiar > 0.0) {
    vec3 g0 = karis(joelhoSuave(j), joelhoSuave(k), joelhoSuave(l), joelhoSuave(m));
    vec3 g1 = karis(joelhoSuave(a), joelhoSuave(b), joelhoSuave(d), joelhoSuave(e));
    vec3 g2 = karis(joelhoSuave(b), joelhoSuave(c), joelhoSuave(e), joelhoSuave(f));
    vec3 g3 = karis(joelhoSuave(d), joelhoSuave(e), joelhoSuave(g), joelhoSuave(h));
    vec3 g4 = karis(joelhoSuave(e), joelhoSuave(f), joelhoSuave(h), joelhoSuave(i));
    saida = g0 * 0.5 + (g1 + g2 + g3 + g4) * 0.125;
  } else {
    saida = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  }
  saida_ = vec4(max(saida, vec3(0.0)), 1.0);
}`;

const FS_AMPLIAR =
  CABECA +
  `
uniform sampler2D uImagem;
void main(){
  vec2 t = 1.0 / vec2(textureSize(uImagem, 0));
  vec3 c = texture(uImagem, vUv).rgb * 4.0;
  c += (texture(uImagem, vUv + vec2(t.x, 0.0)).rgb + texture(uImagem, vUv - vec2(t.x, 0.0)).rgb
      + texture(uImagem, vUv + vec2(0.0, t.y)).rgb + texture(uImagem, vUv - vec2(0.0, t.y)).rgb) * 2.0;
  c += texture(uImagem, vUv + t).rgb + texture(uImagem, vUv - t).rgb
     + texture(uImagem, vUv + vec2(t.x, -t.y)).rgb + texture(uImagem, vUv + vec2(-t.x, t.y)).rgb;
  saida_ = vec4(c / 16.0, 1.0);
}`;

// comCor: leva também a correção de cor da cena, na mesma passagem
// luz rebatida (SSGI), a meia resolução: sai com grão, que o acabamento desfoca
const FS_REBATE =
  CABECA +
  POSICAO +
  `
uniform sampler2D uCena;
uniform float uRebate;
vec3 calcularLuzRebatida(vec3 p, vec3 n) {
  float raio = 2.0;
  float volta = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec2 alcance = min(0.5 * raio * uProj.xy / max(-p.z, 0.15), vec2(0.28));
  vec3 rebate = vec3(0.0);
  float peso = 0.0;
  for (int i = 0; i < 24; i++) {
    float r = sqrt((float(i) + 0.5) / 24.0);
    float a = volta + float(i) * 2.3999632;
    vec2 uv = clamp(vUv + vec2(cos(a), sin(a)) * r * alcance, vec2(0.002), vec2(0.998));
    float dq = distanciaEm(uv);
    if (dq > uProj.w * 0.9) continue;
    vec3 q = posicaoEm(uv);
    vec3 dir = q - p;
    float d2 = dot(dir, dir);
    if (d2 < 0.004 || d2 > raio * raio) continue;
    vec3 L = dir * inversesqrt(d2);
    float facing = max(0.0, dot(n, L));
    if (facing <= 0.02) continue;
    float atten = (1.0 - smoothstep(raio * 0.5, raio, sqrt(d2))) / (1.0 + d2 * 1.4);
    vec3 amostra = min(textureLod(uCena, uv, 0.0).rgb, vec3(4.0));
    rebate += amostra * facing * atten;
    peso += 1.0;
  }
  if (peso <= 0.0) return vec3(0.0);
  return (rebate / max(peso, 8.0)) * clamp(uRebate, 0.0, 2.0) * 0.75;
}
void main(){
  vec2 tam = vec2(textureSize(uFundo, 0));
  vec2 uv = (floor(vUv * tam - 0.25) + 0.5) / tam;
  vec3 p = posicaoEm(uv);
  if (-p.z > uProj.w * 0.95) { saida_ = vec4(0.0); return; }
  saida_ = vec4(calcularLuzRebatida(p, normalEm(uv, p)), 1.0);
}`;

const fsFinal = (comCor) =>
  CABECA +
  POSICAO +
  (comCor ? GLSL_CORRIGIR : "") +
  `
uniform sampler2D uCena, uOclusao, uHalo, uRaios, uVolume, uRebatida;
uniform float uComRaios, uComVolume;
uniform vec4 uForcas; // oclusão, halo, reflexos, vinheta
uniform float uExposicao, uGrao, uAgx, uFxaa, uMovimento, uContacto, uRebate, uNitidez;
uniform mat4 uReproj;
uniform vec3 uSolVista;

vec3 aplicarMovimento(vec2 uv, vec3 base) {
  float z = textureLod(uFundo, uv, 0.0).r * 2.0 - 1.0;
  vec4 clip = vec4(uv * 2.0 - 1.0, z, 1.0);
  vec4 ant = uReproj * clip;
  if (ant.w <= 1e-4) return base;
  vec2 prevUv = ant.xy / ant.w * 0.5 + 0.5;
  vec2 vel = (uv - prevUv) * uMovimento;
  float len = length(vel);
  if (len < 0.0005) return base;
  if (len > 0.035) vel *= 0.035 / len;
  vec3 acc = base;
  for (int i = 1; i <= 5; i++) {
    vec2 s = clamp(uv - vel * (float(i) / 5.0), vec2(0.001), vec2(0.999));
    acc += textureLod(uCena, s, 0.0).rgb;
  }
  return acc / 6.0;
}

// desfoque de uma imagem a meia resolução que não atravessa as bordas dos objetos
vec3 desfocarNasBordas(sampler2D imagem, float dist) {
  vec2 t = 1.0 / vec2(textureSize(imagem, 0));
  vec3 soma = vec3(0.0);
  float peso = 0.0;
  for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) {
    vec2 uv = vUv + (vec2(x, y) + 0.5) * t;
    float w = max(0.001, 1.0 - abs(distanciaEm(uv) - dist) / (0.05 * dist + 0.05));
    soma += texture(imagem, uv).rgb * w;
    peso += w;
  }
  return soma / peso;
}

// nitidez na imagem ainda por converter: numa superfície lisa não muda nada, só mexe nas bordas
vec3 agucar(vec3 c) {
  vec2 px = 1.0 / vec2(textureSize(uCena, 0));
  vec3 meio = textureLod(uCena, vUv, 0.0).rgb;
  vec3 n = textureLod(uCena, vUv + vec2(0.0, px.y), 0.0).rgb, s = textureLod(uCena, vUv - vec2(0.0, px.y), 0.0).rgb;
  vec3 e = textureLod(uCena, vUv + vec2(px.x, 0.0), 0.0).rgb, o = textureLod(uCena, vUv - vec2(px.x, 0.0), 0.0).rgb;
  vec3 menor = min(meio, min(min(n, s), min(e, o))), maior = max(meio, max(max(n, s), max(e, o)));
  vec3 borda = meio - (n + s + e + o) * 0.25;
  return clamp(c + borda * clamp(uNitidez, 0.0, 1.0), menor * 0.9, maior * 1.1);
}

float sombraDeContacto(vec3 p, vec3 L) {
  float passo = 0.03;
  float grao = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float t = passo * (0.4 + 0.6 * grao);
  float sombra = 0.0;
  for (int i = 0; i < 12; i++) {
    vec3 q = p + L * t;
    if (q.z > -uProj.z) break;
    vec2 uv = q.xy * uProj.xy / -q.z * 0.5 + 0.5;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
    float d = distanciaEm(uv);
    float fundo = -q.z - d;
    if (fundo > 0.008 && fundo < 0.14) {
      sombra = max(sombra, 1.0 - float(i) / 12.0);
      break;
    }
    t += passo;
    passo *= 1.08;
  }
  return 1.0 - sombra * clamp(uContacto, 0.0, 1.0) * 0.72;
}

vec3 lumaFxaa(vec3 c) { return vec3(dot(c, vec3(0.299, 0.587, 0.114))); }

vec3 lerFxaa(vec2 uv) {
  vec2 px = 1.0 / vec2(textureSize(uCena, 0));
  vec3 cM = texture(uCena, uv).rgb;
  vec3 cN = texture(uCena, uv + vec2(0.0, px.y)).rgb;
  vec3 cS = texture(uCena, uv - vec2(0.0, px.y)).rgb;
  vec3 cE = texture(uCena, uv + vec2(px.x, 0.0)).rgb;
  vec3 cW = texture(uCena, uv - vec2(px.x, 0.0)).rgb;
  float lM = lumaFxaa(cM).r;
  float lMin = min(lM, min(min(lumaFxaa(cN).r, lumaFxaa(cS).r), min(lumaFxaa(cE).r, lumaFxaa(cW).r)));
  float lMax = max(lM, max(max(lumaFxaa(cN).r, lumaFxaa(cS).r), max(lumaFxaa(cE).r, lumaFxaa(cW).r)));
  float dif = lMax - lMin;
  if (dif < max(0.0312, lMax * 0.125)) return cM;
  return (cM * 2.0 + cN + cS + cE + cW) / 6.0;
}

vec3 curvaAgx(vec3 x) {
  vec3 v = max(vec3(0.0), x);
  mat3 m1 = mat3(
    0.84247906, 0.04232824, 0.04237565,
    0.07843360, 0.87846864, 0.07843360,
    0.07922375, 0.07916613, 0.87914297
  );
  mat3 m2 = mat3(
    1.19687900, -0.05289685, -0.05297163,
    -0.09802088, 1.15190313, -0.09804345,
    -0.09902975, -0.09896118, 1.15107368
  );
  v = m1 * v;
  v = clamp((log2(max(v, vec3(1e-6))) + 12.47393) / 16.5, 0.0, 1.0);
  vec3 v2 = v * v;
  vec3 v4 = v2 * v2;
  v = 15.5 * v4 * v2 - 40.14 * v4 * v + 31.96 * v4 - 6.868 * v2 * v + 0.4298 * v2 + 0.1191 * v - 0.00232;
  return clamp(m2 * max(vec3(0.0), v), 0.0, 1.0);
}

vec3 reflexo(vec3 p, vec3 n, out float achou){
  vec3 r = reflect(normalize(p), n);
  achou = 0.0;
  float passo = 0.12, t = passo * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float antes = t;
  for (int i = 0; i < 32; i++) {
    antes = t; t += passo; passo *= 1.1;
    vec3 q = p + r * t;
    if (q.z > -uProj.z) break;
    vec2 uv = q.xy * uProj.xy / -q.z * 0.5 + 0.5;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
    float fundo = -q.z - distanciaEm(uv);
    if (fundo > 0.02 && fundo < passo * 1.5 + 0.2) {
      float a = antes, b = t;
      for (int k = 0; k < 5; k++) {
        float m = (a + b) * 0.5;
        vec3 s = p + r * m;
        if (-s.z > distanciaEm(s.xy * uProj.xy / -s.z * 0.5 + 0.5)) b = m; else a = m;
      }
      vec3 s = p + r * b;
      uv = s.xy * uProj.xy / -s.z * 0.5 + 0.5;
      vec2 borda = smoothstep(0.0, 0.12, uv) * smoothstep(0.0, 0.12, 1.0 - uv);
      achou = borda.x * borda.y * (1.0 - float(i) / 32.0);
      return textureLod(uCena, uv, 0.0).rgb;
    }
  }
  return vec3(0.0);
}

void main(){
  vec4 cena = texture(uCena, vUv);
  vec3 c = uFxaa > 0.5 ? lerFxaa(vUv) : cena.rgb;
  if (uNitidez > 0.0) c = agucar(c);
  if (uMovimento > 0.0) c = aplicarMovimento(vUv, c);
  float dist = distanciaEm(vUv);
  bool perto = dist < uProj.w * 0.95;
  if (uContacto > 0.0 && perto) {
    c *= sombraDeContacto(posicaoEm(vUv), uSolVista);
  }
  if (uRebate > 0.0 && perto) c += desfocarNasBordas(uRebatida, dist);
  if (uForcas.z > 0.0 && perto && cena.a > 0.3 && cena.a < 0.93) {
    vec3 p = posicaoEm(vUv), n = normalEm(vUv, p);
    float achou;
    vec3 cor = reflexo(p, n, achou);
    float f = 0.04 + 0.96 * pow(1.0 - max(0.0, dot(n, -normalize(p))), 5.0);
    float gloss = (cena.a - 0.3) / 0.6;
    c = mix(c, cor, clamp(achou * gloss * (f + 0.25 * gloss) * uForcas.z, 0.0, 0.9));
  }
  if (uForcas.x > 0.0 && perto) {
    float aberto = desfocarNasBordas(uOclusao, dist).r;
    // a sombra nos cantos fica por baixo do fumo, não por cima
    c *= mix(1.0, aberto, uForcas.x * (uComVolume > 0.5 ? texture(uVolume, vUv).a : 1.0));
  }
  if (uComRaios > 0.5) {
    vec2 t = 1.0 / vec2(textureSize(uRaios, 0));
    c += 0.25 * (texture(uRaios, vUv + t * vec2(-1.0, -1.0)).rgb + texture(uRaios, vUv + t * vec2(1.0, -1.0)).rgb + texture(uRaios, vUv + t * vec2(-1.0, 1.0)).rgb + texture(uRaios, vUv + t).rgb);
  }
  if (uForcas.y > 0.0) c += texture(uHalo, vUv).rgb * uForcas.y;
  c *= uExposicao * 0.8;
  vec3 aces = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  c = uAgx > 0.5 ? curvaAgx(c) : pow(clamp(aces, 0.0, 1.0), vec3(1.0 / 2.2));${comCor ? "\n  c = corrigir(c);" : ""}
  vec2 q = vUv - 0.5;
  c *= 1.0 - dot(q, q) * uForcas.w;
  c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * uGrao;
  saida_ = vec4(c, 1.0);
}`;

// raios de sol e névoa volumétrica iluminada pelas luzes (12 passos, meia resolução)
const fsRaios = (longe) =>
  CABECA.replace(
    "#version 300 es\n",
    "#version 300 es\n#define LEVE\n" + (longe ? "#define LONGE\n" : ""),
  ) +
  FS_LUZ +
  POSICAO +
  `
void main(){
  float d = min(distanciaEm(vUv), 45.0);
  vec3 v = transpose(mat3(uVista)) * vec3((vUv * 2.0 - 1.0) / uProj.xy, -1.0);
  float grao = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), soma = 0.0;
  vec3 somaLuz = vec3(0.0);
  int nl = min(int(uContagem.x), 8);
  for (int i = 0; i < 12; i++) {
    float t = (float(i) + grao) / 12.0;
    vec3 p = uCamara.xyz + v * d * t;
    float dens = exp(-clamp((p.y - uAr.y) * uAr.z * 0.35, 0.0, 20.0));
    soma += solEm(p) * dens;
    for (int li = 0; li < nl; li++) {
      vec3 dl = uLuzPos[li].xyz - p;
      float distL = length(dl);
      float qL = clamp(1.0 - distL / uLuzPos[li].w, 0.0, 1.0);
      if (qL <= 0.0) continue;
      float kL = qL * qL;
      if (uLuzCor[li].w > 0.5) kL *= smoothstep(uLuzDir[li].w, uLuzMais[li].x, dot(-dl / max(distL, 1e-4), uLuzDir[li].xyz));
      somaLuz += uLuzCor[li].rgb * (kL * dens * 0.25);
    }
  }
  float k = max(dot(normalize(v), uSolDir.xyz), 0.0);
  float att = uAr.w * (1.0 - exp(-d * 0.03));
  vec3 doSol = uSolCor.rgb * (soma / 12.0 * att * (0.05 + 0.45 * k * k * k * k));
  vec3 dasLuzes = (somaLuz / 12.0) * att;
  saida_ = vec4(doSol + dasLuzes, 1.0);
}`;

const NIVEIS_HALO = 5;

/** Os passes que só alguns efeitos usam: onde se guarda, o código e o nome que aparece nos erros. */
const PASSES_OPCIONAIS = [
  ["pRebate", () => FS_REBATE, "luz rebatida"],
  ["pRaios", () => fsRaios(true), "raios de sol"],
  ["pFinalCor", () => fsFinal(true), "acabamento com cor"],
];

export class Pos {
  constructor(gl, suave) {
    this.gl = gl;
    this.suave = suave;
    this.l = 0;
    this.a = 0;
    const paralelo = !!gl.getExtension("KHR_parallel_shader_compile");
    this.pOclusao = this._criarPasse(FS_OCLUSAO, "oclusão ambiente", paralelo);
    this.pReduzir = this._criarPasse(FS_REDUZIR, "halo (reduzir)", paralelo);
    this.pAmpliar = this._criarPasse(FS_AMPLIAR, "halo (ampliar)", paralelo);
    this.pFinal = this._criarPasse(fsFinal(false), "acabamento", paralelo);
    this.vao = gl.createVertexArray();
    this.alvos = [];
    if (paralelo) this._pedirOpcionais();
  }

  _criarPasse(fragmentos, nome, paralelo) {
    const p = programa(this.gl, VS_ECRA, fragmentos, nome, paralelo);
    p.porLigar = paralelo;
    return p;
  }

  /** Garante que um programa de pós-processamento terminou de ligar. */
  _pronto(p) {
    if (p.porLigar) {
      p.porLigar = false;
      p.acabar();
    }
    return p;
  }

  /** Todos os programas do Pos ainda em compilação paralela, para render.pronto() esperar por eles. */
  programasPendentes() {
    const todos = [this.pOclusao, this.pReduzir, this.pAmpliar, this.pFinal];
    for (const [campo] of PASSES_OPCIONAIS) if (this[campo]) todos.push(this[campo]);
    return todos.filter((p) => p?.porLigar);
  }

  /**
   * Os passes que só alguns efeitos usam compilam ao lado, logo de início. Quando um é preciso, a meio do jogo, já está
   * pronto e o jogo não pára; e o efeito entra na própria imagem em que o ligaram.
   */
  _pedirOpcionais() {
    for (const [campo, fragmentos, nome] of PASSES_OPCIONAIS) {
      this[campo] = this._criarPasse(fragmentos(), nome, true);
    }
  }

  /**
   * Um passe opcional pronto a usar. Se a placa ainda o compila, espera por ele.
   * @param {"pRebate" | "pRaios" | "pFinalCor"} campo Onde o programa fica guardado.
   * @returns {object}
   */
  _passeOpcional(campo) {
    let p = this[campo];
    if (!p) {
      const [, fragmentos, nome] = PASSES_OPCIONAIS.find((passe) => passe[0] === campo);
      p = this[campo] = programa(this.gl, VS_ECRA, fragmentos(), nome);
    }
    return this._pronto(p);
  }

  _textura(l, a, formato, filtro) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, formato, l, a);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filtro);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filtro);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  _alvo(l, a, formato) {
    const gl = this.gl;
    const t = this._textura(l, a, formato, gl.LINEAR);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    const alvo = { t, fbo, l, a };
    this.alvos.push(alvo);
    return alvo;
  }

  _criar(l, a) {
    const gl = this.gl;
    this.apagar();
    this.l = l;
    this.a = a;
    const amostras = this.suave
      ? Math.min(4, gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)[0] ?? 0)
      : 0;
    const rb = (formato, ligacao) => {
      const r = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, r);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, amostras, formato, l, a);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, ligacao, gl.RENDERBUFFER, r);
      return r;
    };
    this.fboCena = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboCena);
    this.rbs = [
      rb(gl.RGBA16F, gl.COLOR_ATTACHMENT0),
      rb(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT),
    ];
    // resolve: cor e profundidade em texturas
    this.cena = this._alvo(l, a, gl.RGBA16F);
    this.fundo = this._textura(l, a, gl.DEPTH_COMPONENT24, gl.NEAREST);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.fundo, 0);
    // a mesma imagem sem a profundidade: o fumo escreve nela enquanto lê a profundidade
    this.soCor = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.soCor);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.cena.t, 0);
    const metade = (x, n) => Math.max(1, x >> n);
    this.oclusao = this._alvo(metade(l, 1), metade(a, 1), gl.RGBA8);
    this.raios = null; // só existe se a cena tiver raios de sol
    this.rebate = null; // só existe com luz rebatida
    this.halo = Array.from({ length: NIVEIS_HALO }, (_, i) =>
      this._alvo(metade(l, i + 1), metade(a, i + 1), gl.RGBA16F),
    );
  }

  apagar() {
    const gl = this.gl;
    for (const x of this.alvos) {
      gl.deleteFramebuffer(x.fbo);
      gl.deleteTexture(x.t);
    }
    this.alvos = [];
    if (!this.fboCena) return;
    gl.deleteFramebuffer(this.fboCena);
    gl.deleteFramebuffer(this.soCor);
    for (const r of this.rbs) gl.deleteRenderbuffer(r);
    gl.deleteTexture(this.fundo);
    this.fboCena = null;
  }

  /** A cena desenha-se a seguir a isto. */
  comecar(l, a) {
    if (l !== this.l || a !== this.a) this._criar(l, a);
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, this.fboCena);
  }

  _ligar(p, nome, unidade, t) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unidade);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.uniform1i(p.u(nome), unidade);
  }

  _passar(alvo) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, alvo.fbo);
    gl.viewport(0, 0, alvo.l, alvo.a);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  terminar(destino, o) {
    const gl = this.gl;
    const passeRebate = o.luzRebatida > 0 ? this._passeOpcional("pRebate") : null;
    const passeRaios = o.raios ? this._passeOpcional("pRaios") : null;
    const passeCor = o.cor ? this._passeOpcional("pFinalCor") : null;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fboCena);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.cena.fbo);
    gl.blitFramebuffer(
      0,
      0,
      this.l,
      this.a,
      0,
      0,
      this.l,
      this.a,
      gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT,
      gl.NEAREST,
    );
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    if (o.liquidos) o.liquidos.desenhar(this.cena.t, this.fundo);
    if (o.volumes) {
      o.volumes.marchar(this.fundo);
      o.volumes.juntarA(this.soCor, this.fundo);
    }
    if (o.enxames) {
      o.enxames.desenhar(this.soCor, this.fundo);
      gl.disable(gl.DEPTH_TEST);
    }
    gl.bindVertexArray(this.vao);
    // as sombras ocupam as unidades 1 a 3: liberta a que vamos usar para escrever
    for (let i = 0; i < 4; i++) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }

    if (o.oclusao > 0) {
      const p = this._pronto(this.pOclusao);
      gl.useProgram(p.p);
      this._ligar(p, "uFundo", 0, this.fundo);
      gl.uniform4fv(p.u("uProj"), o.proj);
      this._passar(this.oclusao);
    }
    if (passeRebate) {
      this.rebate ||= this._alvo(Math.max(1, this.l >> 1), Math.max(1, this.a >> 1), gl.RGBA16F);
      const p = passeRebate;
      gl.useProgram(p.p);
      this._ligar(p, "uFundo", 0, this.fundo);
      this._ligar(p, "uCena", 1, this.cena.t);
      gl.uniform4fv(p.u("uProj"), o.proj);
      gl.uniform1f(p.u("uRebate"), o.luzRebatida);
      this._passar(this.rebate);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    if (passeRaios) {
      this.raios ||= this._alvo(Math.max(1, this.l >> 1), Math.max(1, this.a >> 1), gl.RGBA16F);
      const p = passeRaios;
      gl.useProgram(p.p);
      const bloco = gl.getUniformBlockIndex(p.p, "Frame");
      if (bloco !== gl.INVALID_INDEX) gl.uniformBlockBinding(p.p, bloco, 0);
      this._ligar(p, "uFundo", 0, this.fundo);
      this._ligar(p, "uMapaSol", 1, o.raios.sol);
      if (o.raios.longe) this._ligar(p, "uMapaSolLonge", 2, o.raios.longe);
      // sem isto os leitores por usar ficavam na unidade 0, de outro tipo, e a placa recusava o desenho todo
      else gl.uniform1i(p.u("uMapaSolLonge"), 14);
      gl.uniform1i(p.u("uMapaFoco0"), 14);
      gl.uniform1i(p.u("uMapaPonto"), 14);
      gl.uniform1i(p.u("uSondas"), 15);
      gl.uniform4fv(p.u("uProj"), o.proj);
      this._passar(this.raios);
      for (const i of [1, 2]) {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, null);
      }
    }
    if (o.halo > 0) {
      let p = this._pronto(this.pReduzir);
      gl.useProgram(p.p);
      for (let i = 0; i < NIVEIS_HALO; i++) {
        this._ligar(p, "uImagem", 0, i ? this.halo[i - 1].t : this.cena.t);
        gl.uniform1f(p.u("uLimiar"), i ? 0 : 1);
        this._passar(this.halo[i]);
      }
      p = this._pronto(this.pAmpliar);
      gl.useProgram(p.p);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = NIVEIS_HALO - 2; i >= 0; i--) {
        this._ligar(p, "uImagem", 0, this.halo[i + 1].t);
        this._passar(this.halo[i]);
      }
      gl.disable(gl.BLEND);
    }

    const p = passeCor ?? this._pronto(this.pFinal);
    gl.bindFramebuffer(gl.FRAMEBUFFER, destino);
    gl.viewport(0, 0, this.l, this.a);
    gl.useProgram(p.p);
    this._ligar(p, "uCena", 0, this.cena.t);
    this._ligar(p, "uFundo", 1, this.fundo);
    this._ligar(p, "uOclusao", 2, this.oclusao.t);
    this._ligar(p, "uHalo", 3, this.halo[0].t);
    this._ligar(p, "uRaios", 4, (passeRaios ? this.raios : this.halo[0]).t);
    gl.uniform1f(p.u("uComRaios"), passeRaios ? 1 : 0);
    this._ligar(p, "uVolume", 5, o.volumes ? o.volumes._alvo.t : this.halo[0].t);
    gl.uniform1f(p.u("uComVolume"), o.volumes ? 1 : 0);
    this._ligar(p, "uRebatida", 6, passeRebate ? this.rebate.t : this.halo[0].t);
    gl.uniform4fv(p.u("uProj"), o.proj);
    gl.uniform4f(p.u("uForcas"), o.oclusao, o.halo / NIVEIS_HALO, o.reflexos, o.vinheta);
    gl.uniform1f(p.u("uExposicao"), o.exposicao);
    gl.uniform1f(p.u("uGrao"), 1 / 255 + Math.max(0, o.grao ?? 0) * 0.08);
    gl.uniform1f(p.u("uAgx"), o.tom === "agx" ? 1 : 0);
    gl.uniform1f(p.u("uFxaa"), o.suavizar === "fxaa" ? 1 : 0);
    gl.uniform1f(p.u("uNitidez"), o.nitidez ?? 0);
    gl.uniform1f(p.u("uMovimento"), o.movimento ?? 0);
    gl.uniform1f(p.u("uContacto"), o.sombraContacto ?? 0);
    gl.uniform1f(p.u("uRebate"), passeRebate ? o.luzRebatida : 0);
    if (o.reproj) gl.uniformMatrix4fv(p.u("uReproj"), false, o.reproj);
    if (o.solVista) gl.uniform3fv(p.u("uSolVista"), o.solVista);
    if (passeCor) porCorrecao(gl, p, o.cor);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(null);
  }
}
