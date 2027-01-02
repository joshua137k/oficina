// GLSL do desenho 3D. Tudo o que é comum aos shaders do motor e aos do utilizador está aqui.
import { VS_FORMAS } from "./formas.js";
import { BLOCO_SITIOS, FS_SITIOS } from "./arredores-glsl.js";
import { SEM_PESSOAS, partesDePessoas } from "./pessoas-glsl.js";
import { BLOCO_MAPA, FS_LUZ_DO_MAPA, FS_REFLEXO_DO_MAPA } from "./mapa-de-luz-glsl.js";

export const MAX_LUZES = 32;
export const MAX_FOCOS_SOMBRA = 4;

// tem de bater certo com a escrita do buffer em desenho3d.js (_uniformsFotograma)
export const BLOCO = `
layout(std140) uniform Frame {
  mat4 uVP;
  mat4 uVista;
  mat4 uSombraSol;
  mat4 uSombraFoco[${MAX_FOCOS_SOMBRA}];
  vec4 uCamara;      // posição, tempo
  vec4 uCeu;         // luz ambiente de cima
  vec4 uChao;        // luz ambiente de baixo
  vec4 uSolDir;      // direção PARA o sol, tem sombra
  vec4 uSolCor;      // cor, tamanho de um texel da sombra no mundo
  vec4 uNevoa;       // cor, ligada
  vec4 uContagem;    // luzes, névoa perto, névoa longe, modo (1 = normais)
  vec4 uLuzPos[${MAX_LUZES}];   // posição, alcance
  vec4 uLuzCor[${MAX_LUZES}];   // cor, tipo (0 ponto, 1 foco)
  vec4 uLuzDir[${MAX_LUZES}];   // direção do foco, cosseno exterior
  vec4 uLuzMais[${MAX_LUZES}];  // cosseno interior, mapa de sombra (-1 sem)
  vec4 uQual;        // amostras de sombra, saída HDR, brilho físico (GGX), há sondas
  vec4 uSondaO;      // origem da grelha de sondas, força
  vec4 uSondaP;      // 1 / passo, meio texel da sombra do sol
  vec4 uSondaN;      // nº de sondas em x, y, z, meio texel da sombra dos focos
  mat4 uSombraLonge; // segundo mapa do sol, para o que fica fora do primeiro
  vec4 uSolLonge;    // ligado, texel no mundo, meio texel, folga da profundidade
  vec4 uAgua;        // altura da água, força das cáusticas, há espelho, livre
  vec4 uAr;          // névoa rasteira: densidade, altura da base, 1 / grossura, força dos raios de sol
  vec4 uEcra;        // 1 / largura, 1 / altura, quantas sondas de reflexo
  vec4 uCeuTopo;     // o céu que se vê, no alto
  vec4 uCeuFundo;    // o céu que se vê, no horizonte
${BLOCO_SITIOS}${BLOCO_MAPA}};
#define uTempo uCamara.w
`;

const VS_COMUM = `
precision highp float;
precision highp int;
layout(location=0) in vec3 aVert;
layout(location=1) in vec3 aNorm;
layout(location=2) in vec2 aTex;
layout(location=3) in vec4 aVCor;
layout(location=4) in vec4 iPos;
layout(location=5) in vec4 iRot;
layout(location=6) in vec4 iEsc;
layout(location=7) in vec4 iCor;
#ifdef OSSOS
layout(location=8) in uvec4 aOssos;
layout(location=9) in vec4 aPesos;
uniform highp sampler2D uOssos;
#endif
${BLOCO}
vec3 rodarQuat(vec4 q, vec3 v){ return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
${VS_FORMAS}`;

const VS_OBJETO = `
#ifdef PELE_DUPLA
vec4 matParaQuat_(vec3 c0, vec3 c1, vec3 c2){
  float tr = c0.x + c1.y + c2.z;
  vec4 q;
  if (tr > 0.0) {
    float s = sqrt(tr + 1.0) * 2.0;
    q = vec4((c2.y - c1.z) / s, (c0.z - c2.x) / s, (c1.x - c0.y) / s, 0.25 * s);
  } else if (c0.x > c1.y && c0.x > c2.z) {
    float s = sqrt(1.0 + c0.x - c1.y - c2.z) * 2.0;
    q = vec4(0.25 * s, (c0.y + c1.x) / s, (c0.z + c2.x) / s, (c2.y - c1.z) / s);
  } else if (c1.y > c2.z) {
    float s = sqrt(1.0 + c1.y - c0.x - c2.z) * 2.0;
    q = vec4((c0.y + c1.x) / s, 0.25 * s, (c1.z + c2.y) / s, (c0.z - c2.x) / s);
  } else {
    float s = sqrt(1.0 + c2.z - c0.x - c1.y) * 2.0;
    q = vec4((c0.z + c2.x) / s, (c1.z + c2.y) / s, 0.25 * s, (c1.x - c0.y) / s);
  }
  return normalize(q);
}
void lerOssoDuplo_(int j, int li, float entre, out vec4 qr, out vec4 qd, out vec3 sc){
  vec4 r0 = texelFetch(uOssos, ivec2(j, li), 0);
  vec4 r1 = texelFetch(uOssos, ivec2(j + 1, li), 0);
  vec4 r2 = texelFetch(uOssos, ivec2(j + 2, li), 0);
  if (entre > 0.0) {
    r0 = mix(r0, texelFetch(uOssos, ivec2(j, li + 1), 0), entre);
    r1 = mix(r1, texelFetch(uOssos, ivec2(j + 1, li + 1), 0), entre);
    r2 = mix(r2, texelFetch(uOssos, ivec2(j + 2, li + 1), 0), entre);
  }
  sc = vec3(max(length(r0.xyz), 1e-5), max(length(r1.xyz), 1e-5), max(length(r2.xyz), 1e-5));
  qr = matParaQuat_(r0.xyz / sc.x, r1.xyz / sc.y, r2.xyz / sc.z);
  vec3 t = vec3(r0.w, r1.w, r2.w);
  qd = 0.5 * vec4(
    t.x * qr.w + t.y * qr.z - t.z * qr.y,
    -t.x * qr.z + t.y * qr.w + t.z * qr.x,
    t.x * qr.y - t.y * qr.x + t.z * qr.w,
    -t.x * qr.x - t.y * qr.y - t.z * qr.z
  );
}
#endif
void objeto(out vec3 mundo, out vec3 normal){
  vec3 p = aVert, n = aNorm;
#ifdef FORMAS
  somarFormas(p, n);
#endif
  vertice(p, n);
#ifdef OSSOS
  // numa multidão, a textura tem as animações gravadas e iPos.w diz em que instante vai (ver gravada.js)
  bool gravada = iPos.w > 1.5;
  int li = gravada ? int(iPos.w - 2.0) : gl_InstanceID;
  float entre = gravada ? fract(iPos.w) : 0.0;
  // uma cópia gravada só roda à volta de Y: iRot.x traz o instante da animação anterior e iRot.z quanto dela ainda se vê
  vec4 giro = gravada ? vec4(0.0, iRot.y, 0.0, iRot.w) : iRot;
#ifdef PELE_DUPLA
  vec4 qrS = vec4(0.0), qdS = vec4(0.0), qRef = vec4(0.0, 0.0, 0.0, 1.0);
  vec3 scS = vec3(0.0);
  bool temRef = false;
  for (int k = 0; k < 4; k++) {
    float w = aPesos[k];
    if (w <= 0.0) continue;
    vec4 qr, qd; vec3 sc;
    lerOssoDuplo_(int(aOssos[k]) * 3, li, entre, qr, qd, sc);
    if (!temRef) { qRef = qr; temRef = true; }
    else if (dot(qr, qRef) < 0.0) { qr = -qr; qd = -qd; }
    qrS += w * qr;
    qdS += w * qd;
    scS += w * sc;
  }
  if (gravada && iRot.z > 0.0) {
    int la = int(iRot.x - 2.0);
    vec4 aR = vec4(0.0), aD = vec4(0.0); vec3 aS = vec3(0.0);
    for (int k = 0; k < 4; k++) {
      float w = aPesos[k];
      if (w <= 0.0) continue;
      vec4 qr, qd; vec3 sc;
      lerOssoDuplo_(int(aOssos[k]) * 3, la, 0.0, qr, qd, sc);
      if (dot(qr, qRef) < 0.0) { qr = -qr; qd = -qd; }
      aR += w * qr; aD += w * qd; aS += w * sc;
    }
    qrS = mix(qrS, aR, iRot.z);
    qdS = mix(qdS, aD, iRot.z);
    scS = mix(scS, aS, iRot.z);
  }
  float invL = 1.0 / max(length(qrS), 1e-6);
  qrS *= invL;
  qdS *= invL;
  vec3 tD = 2.0 * (qrS.w * qdS.xyz - qdS.w * qrS.xyz + cross(qrS.xyz, qdS.xyz));
  p = rodarQuat(qrS, p * scS) + tD;
  n = rodarQuat(qrS, n / max(scS, vec3(1e-5)));
#else
  vec4 r0 = vec4(0.0), r1 = vec4(0.0), r2 = vec4(0.0);
  for (int k = 0; k < 4; k++) {
    int j = int(aOssos[k]) * 3;
    float w = aPesos[k];
    r0 += w * texelFetch(uOssos, ivec2(j, li), 0);
    r1 += w * texelFetch(uOssos, ivec2(j + 1, li), 0);
    r2 += w * texelFetch(uOssos, ivec2(j + 2, li), 0);
    if (entre > 0.0) {
      w *= entre;
      r0 += w * (texelFetch(uOssos, ivec2(j, li + 1), 0) - texelFetch(uOssos, ivec2(j, li), 0));
      r1 += w * (texelFetch(uOssos, ivec2(j + 1, li + 1), 0) - texelFetch(uOssos, ivec2(j + 1, li), 0));
      r2 += w * (texelFetch(uOssos, ivec2(j + 2, li + 1), 0) - texelFetch(uOssos, ivec2(j + 2, li), 0));
    }
  }
  if (gravada && iRot.z > 0.0) {
    int la = int(iRot.x - 2.0); vec4 a0 = vec4(0.0), a1 = vec4(0.0), a2 = vec4(0.0);
    for (int k = 0; k < 4; k++) {
      int j = int(aOssos[k]) * 3;
      a0 += aPesos[k] * texelFetch(uOssos, ivec2(j, la), 0);
      a1 += aPesos[k] * texelFetch(uOssos, ivec2(j + 1, la), 0);
      a2 += aPesos[k] * texelFetch(uOssos, ivec2(j + 2, la), 0);
    }
    r0 = mix(r0, a0, iRot.z); r1 = mix(r1, a1, iRot.z); r2 = mix(r2, a2, iRot.z);
  }
  vec4 p4 = vec4(p, 1.0);
  p = vec3(dot(r0, p4), dot(r1, p4), dot(r2, p4));
  n = vec3(dot(r0.xyz, n), dot(r1.xyz, n), dot(r2.xyz, n));
#endif
#else
  vec4 giro = iRot;
#endif
  mundo = iPos.xyz + rodarQuat(giro, p * iEsc.xyz);
  normal = normalize(rodarQuat(giro, n / iEsc.xyz));
}
`;

const VERTICE_VAZIO = "void vertice(inout vec3 pos, inout vec3 normal){}";

// `pessoa`: o que a pele e o cabelo mudam aqui (ver pessoas-glsl.js). Sem eles, fica o texto que está escrito
const fsLuz = (pessoa) => `
precision highp float;
precision highp sampler2DShadow;
precision highp sampler3D;
${pessoa.valores}${BLOCO}
uniform sampler2DShadow uMapaSol, uMapaFoco0, uMapaPonto, uMapaSolLonge;
uniform sampler3D uSondas;
// cada programa só leva o que a cena usa (ver VARIANTE em desenho3d.js): os ramos por usar custavam mais do que a própria luz
#ifdef LEVE
#define Q_GGX false
#define Q_SUAVE false
#else
#define Q_GGX (uQual.z > 0.5)
#define Q_SUAVE (uQual.x > 4.5)
#endif
#ifdef SONDAS
#define Q_SONDAS (uQual.w > 0.5)
#else
#define Q_SONDAS false
#endif
#if !defined(LEVE) || defined(LONGE)
#define Q_LONGE (uSolLonge.x > 0.5)
#else
#define Q_LONGE false
#endif
#if !defined(LEVE) || defined(ALTURA)
// quanto da névoa rasteira há entre a câmara e um ponto (a conta certa, sem marchar)
float nevoaAltura(vec3 p){
  vec3 d = p - uCamara.xyz;
  float h = clamp(d.y * uAr.z, -30.0, 30.0), a = exp(-clamp((uCamara.y - uAr.y) * uAr.z, -4.0, 40.0));
  return 1.0 - exp(-uAr.x * length(d) * a * (abs(h) > 1e-3 ? (1.0 - exp(-h)) / h : 1.0));
}
// a névoa aquece na direção do sol
vec3 corDaNevoa(vec3 p){
  float k = max(dot(normalize(p - uCamara.xyz), uSolDir.xyz), 0.0);
  return mix(uNevoa.rgb, uSolCor.rgb, k * k * k * k * 0.35);
}
#endif
#if !defined(LEVE) || defined(CAUSTICAS)
// a rede de luz que a água desenha no fundo
float redeDeLuz(vec2 p){
  vec2 q = mod(p * 6.2831853, 6.2831853) - 250.0, i = q;
  float c = 1.0;
  for (int n = 0; n < 3; n++) {
    float t = uTempo * 0.6 * (1.0 - 3.5 / float(n + 1));
    i = q + vec2(cos(t - i.x) + sin(t + i.y), sin(t - i.y) + cos(t + i.x));
    c += 1.0 / length(vec2(q.x * 0.005 / sin(i.x + t), q.y * 0.005 / cos(i.y + t)));
  }
  c = 1.17 - pow(c / 3.0, 1.4);
  c *= c; c *= c;
  return min(c * c * 3.5, 5.0);
}
#endif
#if !defined(LEVE) || defined(LUZES)
#define Q_LUZES int(uContagem.x)
#else
#define Q_LUZES 0
#endif
struct Superficie { vec3 cor; float alfa; vec3 normal; vec3 emissivo; float brilho; float metal; };

float sombraMapa(sampler2DShadow mapa, mat4 m, vec3 p, float texel){
  vec4 c = m * vec4(p, 1.0);
  vec3 q = c.xyz / c.w * 0.5 + 0.5;
  if (c.w <= 0.0 || q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0 || q.z > 1.0) return 1.0;
  q.z -= 0.0008;
  if (Q_SUAVE) {
    // penumbra suave: 12 amostras num disco rodado por píxel (o serrilhado vira grão fino)
    const vec2 D[12] = vec2[](vec2(-.326,-.406), vec2(-.840,-.074), vec2(-.696,.457), vec2(-.203,.621), vec2(.962,-.195), vec2(.473,-.480),
      vec2(.519,.767), vec2(.185,-.893), vec2(.507,.064), vec2(.896,.412), vec2(-.322,-.933), vec2(-.792,-.598));
    float a = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    mat2 rodar = mat2(cos(a), sin(a), -sin(a), cos(a)) * (texel * 5.0);
    float soma = 0.0;
    for (int k = 0; k < 12; k++) soma += texture(mapa, q + vec3(rodar * D[k], 0.0));
    return soma / 12.0;
  }
  if (uQual.x < 1.5) return texture(mapa, q);
  // 4 amostras; cada uma já é filtrada pelo hardware
  return 0.25 * (texture(mapa, q + vec3(-texel, -texel, 0.0)) + texture(mapa, q + vec3(texel, -texel, 0.0))
               + texture(mapa, q + vec3(-texel, texel, 0.0)) + texture(mapa, q + vec3(texel, texel, 0.0)));
}

// matriz do foco idx (0..MAX_FOCOS_SOMBRA-1) no atlas 2x2 uMapaFoco0
mat4 matrizFoco(int idx){
  if (idx == 0) return uSombraFoco[0];
  if (idx == 1) return uSombraFoco[1];
  if (idx == 2) return uSombraFoco[2];
  return uSombraFoco[3];
}
// converte UV local [0,1] do foco idx para o seu quadrante no atlas 2x2 uMapaFoco0
vec2 uvNoFoco(int idx, vec2 uv){
  float col = float(idx & 1), lin = float(idx >> 1);
  float pad = uSondaN.w * 2.0;
  return clamp(vec2(col * 0.5, lin * 0.5) + uv * 0.5, vec2(col * 0.5 + pad, lin * 0.5 + pad), vec2(col * 0.5 + 0.5 - pad, lin * 0.5 + 0.5 - pad));
}
float sombraFoco(int idx, vec3 p){
  vec4 c = matrizFoco(idx) * vec4(p, 1.0);
  vec3 q = c.xyz / c.w * 0.5 + 0.5;
  if (c.w <= 0.0 || q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0 || q.z > 1.0) return 1.0;
  float col = float(idx & 1), lin = float(idx >> 1);
  float pad = uSondaN.w * 2.0;
  vec2 uvMin = vec2(col * 0.5 + pad, lin * 0.5 + pad);
  vec2 uvMax = vec2(col * 0.5 + 0.5 - pad, lin * 0.5 + 0.5 - pad);
  q.xy = clamp(vec2(col * 0.5, lin * 0.5) + q.xy * 0.5, uvMin, uvMax);
  q.z -= 0.0008;
  float texel = uSondaN.w;
  if (Q_SUAVE) {
    const vec2 D[12] = vec2[](vec2(-.326,-.406), vec2(-.840,-.074), vec2(-.696,.457), vec2(-.203,.621), vec2(.962,-.195), vec2(.473,-.480),
      vec2(.519,.767), vec2(.185,-.893), vec2(.507,.064), vec2(.896,.412), vec2(-.322,-.933), vec2(-.792,-.598));
    float a = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    mat2 rodar = mat2(cos(a), sin(a), -sin(a), cos(a)) * (texel * 5.0);
    float soma = 0.0;
    for (int k = 0; k < 12; k++) soma += texture(uMapaFoco0, vec3(clamp(q.xy + rodar * D[k], uvMin, uvMax), q.z));
    return soma / 12.0;
  }
  if (uQual.x < 1.5) return texture(uMapaFoco0, q);
  return 0.25 * (texture(uMapaFoco0, vec3(clamp(q.xy + vec2(-texel, -texel), uvMin, uvMax), q.z))
               + texture(uMapaFoco0, vec3(clamp(q.xy + vec2(texel, -texel), uvMin, uvMax), q.z))
               + texture(uMapaFoco0, vec3(clamp(q.xy + vec2(-texel, texel), uvMin, uvMax), q.z))
               + texture(uMapaFoco0, vec3(clamp(q.xy + vec2(texel, texel), uvMin, uvMax), q.z)));
}
// Sombra omnidirecional de luz de ponto (atlas 3x2 com 6 faces perspetiva 90° em uMapaPonto).
float sombraPonto(vec3 p, vec3 lp, float alcance){
  vec3 v = p - lp;
  vec3 av = abs(v);
  int face;
  float xc, yc, zc;
  if (av.x >= av.y && av.x >= av.z) {
    if (v.x > 0.0) { face = 0; xc = -v.z; yc = -v.y; zc = v.x; }
    else           { face = 1; xc =  v.z; yc = -v.y; zc = -v.x; }
  } else if (av.y >= av.z) {
    if (v.y > 0.0) { face = 2; xc =  v.x; yc =  v.z; zc = v.y; }
    else           { face = 3; xc =  v.x; yc = -v.z; zc = -v.y; }
  } else {
    if (v.z > 0.0) { face = 4; xc =  v.x; yc = -v.y; zc = v.z; }
    else           { face = 5; xc = -v.x; yc = -v.y; zc = -v.z; }
  }
  float perto = 0.1, longe = max(alcance, 0.2);
  if (zc <= perto || zc >= longe) return 1.0;
  vec2 uv = vec2(xc / zc, yc / zc) * 0.5 + 0.5;
  float col = float(face % 3), lin = float(face / 3);
  vec2 tamAtlas = vec2(textureSize(uMapaPonto, 0));
  vec2 pad = 2.0 / tamAtlas;
  vec2 uvMin = vec2(col / 3.0, lin * 0.5) + pad;
  vec2 uvMax = vec2((col + 1.0) / 3.0, (lin + 1.0) * 0.5) - pad;
  vec2 qxy = clamp(vec2(col / 3.0 + uv.x / 3.0, lin * 0.5 + uv.y * 0.5), uvMin, uvMax);
  float zNdc = ((longe + perto) * zc - 2.0 * longe * perto) / ((longe - perto) * zc);
  float qz = zNdc * 0.5 + 0.5 - 0.0018;
  vec2 tex = 1.0 / tamAtlas;
  return 0.25 * (texture(uMapaPonto, vec3(clamp(qxy + vec2(-tex.x, -tex.y), uvMin, uvMax), qz))
               + texture(uMapaPonto, vec3(clamp(qxy + vec2( tex.x, -tex.y), uvMin, uvMax), qz))
               + texture(uMapaPonto, vec3(clamp(qxy + vec2(-tex.x,  tex.y), uvMin, uvMax), qz))
               + texture(uMapaPonto, vec3(clamp(qxy + vec2( tex.x,  tex.y), uvMin, uvMax), qz)));
}
// quanto do mapa de perto se usa em p: 1 no meio, 0 a partir da borda
float pesoSolPerto(vec3 p){
  vec4 c = uSombraSol * vec4(p, 1.0);
  return 1.0 - smoothstep(0.84, 0.98, max(max(abs(c.x), abs(c.y)), c.z));
}
float sombraLonge(vec3 p, bool suave){
  vec3 q = (uSombraLonge * vec4(p, 1.0)).xyz * 0.5 + 0.5;
  if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0 || q.z > 1.0) return 1.0;
  q.z -= uSolLonge.w;
  if (!suave) return texture(uMapaSolLonge, q);
  float t = uSolLonge.z * 1.5;
  return 0.25 * (texture(uMapaSolLonge, q + vec3(-t, -t, 0.0)) + texture(uMapaSolLonge, q + vec3(t, -t, 0.0))
               + texture(uMapaSolLonge, q + vec3(-t, t, 0.0)) + texture(uMapaSolLonge, q + vec3(t, t, 0.0)));
}
// 0 = à sombra do sol, 1 = ao sol; junta o mapa de perto com o de longe sem se ver a costura
float sombraDoSol(vec3 mundo, vec3 n){
  float w = Q_LONGE ? pesoSolPerto(mundo) : 1.0, s = 0.0;
  if (w > 0.0) s = w * sombraMapa(uMapaSol, uSombraSol, mundo + n * uSolCor.w * (Q_SUAVE ? 4.5 : 1.5), uSondaP.w);
  if (Q_LONGE && w < 1.0) s += (1.0 - w) * sombraLonge(mundo + n * uSolLonge.y * 2.0, true);
  return s;
}
// uma só leitura, sem normal: para luz que atravessa folhas, água e raios
float solEm(vec3 p){
  if (uSolDir.w < 0.5) return 1.0;
  float w = Q_LONGE ? pesoSolPerto(p) : 1.0, s = 0.0;
  if (w > 0.0) {
    vec3 q = (uSombraSol * vec4(p, 1.0)).xyz * 0.5 + 0.5;
    s = w * (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0 || q.z > 1.0 ? 1.0 : textureLod(uMapaSol, vec3(q.xy, q.z - 0.0012), 0.0));
  }
  if (Q_LONGE && w < 1.0) s += (1.0 - w) * sombraLonge(p, false);
  return s;
}

// um metal não espalha luz nenhuma: só a reflete, tingida pela cor dele
#ifdef METAL
vec3 corDifusa(Superficie s){ return s.cor * (1.0 - s.metal); }
vec3 corDoReflexo(Superficie s){ return mix(vec3(0.04), s.cor, s.metal); }
#else
#define corDifusa(s) s.cor
#define corDoReflexo(s) vec3(0.04)
#endif

vec3 contribuicao(Superficie s, vec3 L, vec3 V, vec3 cor){
  float d = max(dot(s.normal, L), 0.0);
  if (d <= 0.0) return vec3(0.0);
  vec3 spec = vec3(0.0);
  // brilho negativo: mate de verdade, sem reflexo nenhum que deslize quando a câmara anda
  if (s.brilho < 0.0) return s.cor * cor * d;
  if (Q_GGX) {
    // GGX com Fresnel e anti-cintilação (variância geométrica das normais no ecrã)
    float a0 = max(0.04, (1.0 - s.brilho) * (1.0 - s.brilho));
    vec3 dnX = dFdx(s.normal), dnY = dFdy(s.normal);
    float varN = clamp(dot(dnX, dnX) + dot(dnY, dnY), 0.0, 1.0);
    float a = clamp(sqrt(a0 * a0 + varN * 0.18), 0.04, 1.0);
    vec3 H = normalize(L + V);
    float nh = max(dot(s.normal, H), 0.0), nv = max(dot(s.normal, V), 1e-4), vh = max(dot(V, H), 0.0);
    float k = nh * nh * (a * a - 1.0) + 1.0;
    float vis = 0.5 / (d * sqrt(nv * nv * (1.0 - a * a) + a * a) + nv * sqrt(d * d * (1.0 - a * a) + a * a) + 1e-5);
    vec3 f0 = corDoReflexo(s);
    spec = min(a * a / (k * k) * vis * (f0 + (1.0 - f0) * pow(1.0 - vh, 5.0)), vec3(20.0));
  } else if (s.brilho > 0.0) {
    spec = vec3(pow(max(dot(s.normal, normalize(L + V)), 0.0), exp2(2.0 + 8.0 * s.brilho)) * s.brilho);
#ifdef METAL
    spec *= mix(vec3(1.0), s.cor, s.metal);
#endif
  }
${pessoa.reflexo}  return (corDifusa(s) + spec) * cor * d;
}

${FS_LUZ_DO_MAPA}
// luz que vem da direção n: das sondas (luz assada), do mapa de luz, ou do céu e do chão
vec3 ambienteEm(vec3 mundo, vec3 n){
#ifdef MAPA_AMBIENTE
  if (!Q_SONDAS) return luzDoMapa(n);
#endif
  if (!Q_SONDAS) return mix(uChao.rgb, uCeu.rgb, n.y * 0.5 + 0.5);
  vec3 g = clamp((mundo + n * 0.25 - uSondaO.xyz) * uSondaP.xyz, vec3(0.0), uSondaN.xyz - 1.0);
  vec3 soma = vec3(0.0);
  for (int eixo = 0; eixo < 3; eixo++) {
    float face = float(eixo * 2 + (n[eixo] < 0.0 ? 1 : 0));
    vec3 uvw = vec3((face * uSondaN.x + g.x + 0.5) / (6.0 * uSondaN.x), (g.y + 0.5) / uSondaN.y, (g.z + 0.5) / uSondaN.z);
    soma += textureLod(uSondas, uvw, 0.0).rgb * n[eixo] * n[eixo];
  }
  return soma * uSondaO.w;
}

${FS_SITIOS}${FS_REFLEXO_DO_MAPA}
#ifdef METAL
// o que se vê à volta na direção d, ao ar livre: o céu, e um chão da cor da luz que vem de baixo, com o sol a bater-lhe.
// polido: de 0 (tudo desfocado) a 1 (vê-se a linha do horizonte)
vec3 arredoresEm(vec3 d, float polido){
  vec3 ceu = mix(uCeuFundo.rgb, uCeuTopo.rgb, pow(clamp(d.y, 0.0, 1.0), 0.55));
  vec3 chao = uChao.rgb * (1.0 + uSolCor.rgb * max(uSolDir.y, 0.0));
  float k = mix(1.0, 0.08, polido);
  return mix(chao, mix(uCeu.rgb, ceu, polido), smoothstep(-k, k, d.y));
}
// o que um metal reflete. Com luz assada (interiores) são as sondas; sem ela, o céu e o chão
vec3 reflexoDoMetal(Superficie s, vec3 mundo, vec3 V){
  vec3 d = reflect(-V, s.normal), f0 = corDoReflexo(s);
  float polido = clamp(s.brilho, 0.0, 1.0);
  vec3 ar = Q_SONDAS ? ambienteEm(mundo, normalize(mix(s.normal, d, polido))) : arredoresEm(d, polido);
#ifdef ARREDORES
  vec4 sitio = reflexoDoSitio(mundo, d, polido);
  ar = mix(ar, sitio.rgb, sitio.a);
#endif
  float f = pow(1.0 - max(dot(s.normal, V), 0.0), 5.0) * polido;
  return ar * (f0 + (1.0 - f0) * f) * s.metal;
}
#endif

#ifdef OCLUSAO
float oclusao_ = 1.0;
#else
const float oclusao_ = 1.0;
#endif
${pessoa.funcoes}// cor final em espaço linear
vec3 iluminar(Superficie s, vec3 mundo){
  vec3 V = normalize(uCamara.xyz - mundo);
  vec3 r = corDifusa(s) * ambienteEm(mundo, s.normal) * oclusao_;
#ifdef MAPA_AMBIENTE
  r += ${pessoa.mapa}(s, mundo, V)${pessoa.mapaRefletido} * oclusao_;
#else
#ifdef METAL
  r += reflexoDoMetal(s, mundo, V) * oclusao_;
#endif
#ifdef ARREDORES
  bool reflete = s.brilho > 0.0;
#else
  bool reflete = Q_GGX && s.brilho >= 0.0;
#endif
  if (reflete) {
    float f = 0.04 + 0.96 * pow(1.0 - max(dot(s.normal, V), 0.0), 5.0);
#ifdef METAL
    f *= 1.0 - s.metal; // a parte de metal já refletiu
#endif
    vec3 d = reflect(-V, s.normal), ar = ambienteEm(mundo, d);
#ifdef ARREDORES
    vec4 sitio = reflexoDoSitio(mundo, d, clamp(s.brilho, 0.0, 1.0));
    ar = mix(Q_GGX ? ar : vec3(0.0), sitio.rgb, sitio.a);
#endif
    r += ar * f * s.brilho * s.brilho${pessoa.arRefletido} * oclusao_;
  }
#endif
${
    pessoa.sol ??
    `  // de costas para o sol a luz já é zero: não vale a pena ler a sombra
  float sombra = dot(s.normal, uSolDir.xyz) > 0.0 ? 1.0 : 0.0;
  if (uSolDir.w > 0.5 && sombra > 0.0) sombra = sombraDoSol(mundo, s.normal);
  r += contribuicao(s, uSolDir.xyz, V, uSolCor.rgb) * sombra;`
  }
#if !defined(LEVE) || defined(CAUSTICAS)
  if (uAgua.y > 0.0) {
    float fundura = uAgua.x - mundo.y;
    if (fundura > 0.0 && uSolDir.y > 0.05 && s.normal.y > 0.0)
      r += corDifusa(s) * uSolCor.rgb * (uAgua.y * sombra * s.normal.y * smoothstep(0.0, 0.5, fundura) * exp(-fundura * 0.22) * redeDeLuz((mundo.xz + uSolDir.xz / uSolDir.y * fundura) * 0.26));
  }
#endif
  int n = Q_LUZES;
  for (int i = 0; i < n; i++) {
    vec3 d = uLuzPos[i].xyz - mundo;
    float dist = length(d);
    float q = clamp(1.0 - dist / uLuzPos[i].w, 0.0, 1.0);
    if (q <= 0.0) continue;
    vec3 L = d / max(dist, 1e-4);
    float k = q * q;
    if (uLuzCor[i].w > 0.5) {
      k *= smoothstep(uLuzDir[i].w, uLuzMais[i].x, dot(-L, uLuzDir[i].xyz));
      if (k <= 0.0) continue;
      vec3 p = mundo + s.normal * 0.03;
      if (uLuzMais[i].y >= 0.0) k *= sombraFoco(int(uLuzMais[i].y), p);
    } else if (uLuzMais[i].y >= 0.0) {
      k *= sombraPonto(mundo + s.normal * 0.04, uLuzPos[i].xyz, uLuzPos[i].w);
    }
${pessoa.luz ?? `    r += contribuicao(s, L, V, uLuzCor[i].rgb) * k;`}
  }
  return r + s.emissivo;
}

/**
 * Inclina a normal n com um mapa de normais (OpenGL: verde para cima). t = os canais vermelho e verde da textura, 0..1.
 * As tangentes saem das derivadas no ecrã: a malha não precisa de as trazer. p = posição no mundo.
 */
vec3 normalDoMapa(vec3 n, vec3 p, vec2 uv, vec2 t, float forca){
  vec3 dpx = dFdx(p), dpy = dFdy(p);
  vec2 dux = dFdx(uv), duy = dFdy(uv);
  vec3 a = cross(dpy, n), b = cross(n, dpx);
  vec3 T = a * dux.x + b * duy.x, B = a * dux.y + b * duy.y;
  float m = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-20));
  vec2 xy = t * 2.0 - 1.0;
  float z = sqrt(max(1.0 - dot(xy, xy), 0.04));
  xy *= forca;
  return normalize(T * (m * xy.x) - B * (m * xy.y) + n * z);
}

#ifdef SIMPLES
// luz de trabalho (render.modo): vem de quem olha, um pouco de cima. Não lê sombras nem as luzes da cena
vec3 luzSimples(Superficie s, vec3 mundo){
  vec3 V = normalize(uCamara.xyz - mundo);
  float d = max(dot(s.normal, normalize(V + vec3(0.25, 0.7, 0.15))), 0.0);
  return s.cor * (0.3 + 0.14 * (s.normal.y * 0.5 + 0.5) + 0.62 * d) + min(s.emissivo, vec3(1.0));
}
#endif

// névoa e conversão para as cores do ecrã
vec3 paraEcra(vec3 c, vec3 mundo){
  float longe = uNevoa.a > 0.5 ? smoothstep(uContagem.y, uContagem.z, distance(mundo, uCamara.xyz)) : 0.0;
#if !defined(LEVE) || defined(ALTURA)
  if (uAr.x > 0.0) c = mix(c, corDaNevoa(mundo), 1.0 - (1.0 - longe) * (1.0 - nevoaAltura(mundo)));
  else c = mix(c, uNevoa.rgb, longe);
#else
  c = mix(c, uNevoa.rgb, longe);
#endif
  // em HDR a cor segue linear; o tom de cinema é feito no fim (pos.js)
  if (uQual.y > 0.5) return c;
  return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
}
`;

export const FS_LUZ = fsLuz(SEM_PESSOAS);

// troca suave de nível: quem entra e quem sai repartem os píxeis entre si (pontos finos que não se notam)
const VS_TROCA = `
#ifdef TROCA
flat out float vTroca;
#endif
`;
const FS_TROCA = `
#ifdef TROCA
flat in float vTroca;
void trocar(){
  float g = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (vTroca > 0.0 ? g >= vTroca : g < -vTroca) discard;
}
#else
void trocar(){}
#endif
`;

const cabeca = (defines) => "#version 300 es\n" + defines.map((d) => `#define ${d}\n`).join("");

export function vsMotor(defines, vertice) {
  return `${cabeca(defines)}${VS_COMUM}
uniform vec2 uRepetir;
uniform float uTamanhoVertice;
out vec3 vMundo; out vec3 vNormal; out vec2 vUv; out vec4 vCor; out float vEmite;
#ifdef RUIDO
out vec3 vLocal;
#endif
${VS_TROCA}${vertice || VERTICE_VAZIO}
${VS_OBJETO}
void main(){
  vec3 m, n;
  objeto(m, n);
  vMundo = m; vNormal = n; vUv = aTex * uRepetir; vCor = iCor * aVCor; vEmite = iEsc.w;
#ifdef TROCA
  vTroca = iPos.w;
#endif
#ifdef RUIDO
  vLocal = aVert * iEsc.xyz; // o grão anda com o objeto
#endif
  gl_Position = uVP * vec4(m, 1.0);
}`;
}

export function fsMotor(defines, superficie) {
  const pessoa = partesDePessoas(defines);
  return `${cabeca(defines)}${pessoa === SEM_PESSOAS ? FS_LUZ : fsLuz(pessoa)}
in vec3 vMundo; in vec3 vNormal; in vec2 vUv; in vec4 vCor; in float vEmite;
uniform sampler2D uTextura;
uniform vec4 uCorMat;
uniform vec3 uEmissivo;
uniform vec2 uBrilho;   // brilho, quanto a própria cor emite
uniform float uCorte;
#ifdef NORMAIS
uniform sampler2D uNormais;
uniform float uForcaNormais;
#endif
#ifdef RUGOSIDADE
uniform sampler2D uRugosidade;
#endif
#ifdef METAL
uniform float uMetal;
#endif
#ifdef MAPA_METAL
uniform sampler2D uMapaMetal;
#endif
#ifdef MAPA_EMISSIVO
uniform sampler2D uMapaEmissivo;
#endif
#ifdef OCLUSAO
uniform sampler2D uOclusao;
uniform float uForcaOclusao;
#endif
#ifdef RUIDO
in vec3 vLocal;
uniform highp sampler3D uRuido; // inclinação (rgb) e valor (a)
uniform vec2 uGrao;             // força, 1 / tamanho
#endif
#ifdef CONTORNO
uniform vec4 uContorno;
#endif
#ifdef TRANSLUCIDO
uniform float uTransluz;
#endif
#ifdef ESPELHO
uniform sampler2D uEspelho;
#endif
out vec4 saida_;
${FS_TROCA}
#ifdef NO_SITIO
vec3 noSitio; // o material diz onde está a sério o ponto que pinta (impostor-glsl.js): a luz e a sombra são as de lá
#endif
${superficie || "void superficie(inout Superficie s){}"}
#ifdef NO_SITIO
#define vMundo noSitio
#endif
void main(){
  trocar();
#ifdef LISO
  // sem textura: a cor média dela (o nível mais pequeno), com o recorte da imagem a sério
  vec4 t = vec4(textureLod(uTextura, vUv, 16.0).rgb, uCorte > 0.0 ? texture(uTextura, vUv).a : 1.0) * uCorMat;
#ifdef COM_CODIGO
  t.rgb = min(t.rgb, vec3(0.7)); // o código do material pode usar a cor dos vértices como máscara: não é cor para mostrar
#else
  t *= vCor;
#endif
#else
  vec4 t = texture(uTextura, vUv) * uCorMat * vCor;
#endif
  Superficie s = Superficie(t.rgb, t.a, normalize(vNormal), uEmissivo, uBrilho.x, 0.0);
#ifdef METAL
  s.metal = uMetal;
#endif
  if (!gl_FrontFacing) s.normal = -s.normal;
#ifdef LISO
#ifdef MAPA_EMISSIVO
  s.emissivo = vec3(0.0); // sem o mapa não se sabe que partes acendem
#endif
#else
#ifdef NORMAIS
  vec3 mapa_ = texture(uNormais, vUv).rgb;
  s.normal = normalDoMapa(s.normal, vMundo, vUv, mapa_.rg, uForcaNormais);
#ifdef RUGOSIDADE_AZUL
  s.brilho = 1.0 - mapa_.b;
#endif
#endif
#ifdef RUGOSIDADE
  vec4 rugoso_ = texture(uRugosidade, vUv);
  s.brilho = 1.0 - rugoso_.g;
#ifdef METAL_NO_AZUL
  s.metal *= rugoso_.b;
#endif
#endif
#ifdef MAPA_METAL
  s.metal *= texture(uMapaMetal, vUv).b;
#endif
#ifdef MAPA_EMISSIVO
  s.emissivo *= texture(uMapaEmissivo, vUv).rgb;
#endif
#ifdef OCLUSAO
  oclusao_ = mix(1.0, texture(uOclusao, vUv).r, uForcaOclusao);
#endif
#ifdef RUIDO
  // ruído procedural em três escalas: mancha a cor e enruga a luz
  vec4 g1_ = texture(uRuido, vLocal * uGrao.y), g2_ = texture(uRuido, vLocal * (uGrao.y * 4.3) + 0.37), g3_ = texture(uRuido, vLocal * (uGrao.y * 17.0) + 0.71);
  s.cor *= max(0.0, 1.0 + ((g1_.a - 0.5) * 0.6 + (g2_.a - 0.5) * 0.6 + (g3_.a - 0.5) * 0.7) * uGrao.x);
  vec3 g_ = (g1_.rgb - 0.5) * 0.5 + (g2_.rgb - 0.5) * 0.8 + (g3_.rgb - 0.5);
  s.normal = normalize(s.normal - (g_ - s.normal * dot(g_, s.normal)) * uGrao.x * 1.3);
#endif
  superficie(s);
#endif
${pessoa.corte ?? `  if (s.alfa < uCorte) discard;`}
  if (uContagem.w > 0.5) { saida_ = vec4(normalize(mat3(uVista) * s.normal) * 0.5 + 0.5, 1.0); return; }
  s.emissivo += s.cor * (uBrilho.y + vEmite);
#ifdef ARAME
  saida_ = vec4(pow(mix(vec3(0.2, 0.25, 0.33), clamp(s.cor, 0.0, 1.0), 0.4), vec3(1.0 / 2.2)), 1.0);
  return;
#endif
#ifdef SIMPLES
#ifdef TRANSPARENTE
#ifdef LISO
  s.alfa = min(s.alfa, 0.35); // não se sabe o que o código do material fazia à transparência: vê-se o que está atrás
#endif
  saida_ = vec4(paraEcra(luzSimples(s, vMundo), vMundo), s.alfa);
#else
  saida_ = vec4(paraEcra(luzSimples(s, vMundo), vMundo), 1.0);
#endif
  return;
#endif
${pessoa.preparar}#ifdef CONTORNO
  { // luz de recorte: acende nas margens (Fresnel), mais por cima do que por baixo
    float f = 1.0 - max(dot(s.normal, normalize(uCamara.xyz - vMundo)), 0.0);
    s.emissivo += uContorno.rgb * (uContorno.a * f * f * f * (0.65 + 0.35 * s.normal.y));
  }
#endif
#ifdef TRANSLUCIDO
  { // o sol por trás atravessa: folhas, bandeiras, orelhas, cera
    float atras = max(dot(-s.normal, uSolDir.xyz), 0.0), olha = max(dot(normalize(vMundo - uCamara.xyz), uSolDir.xyz), 0.0);
    olha *= olha;
    s.emissivo += s.cor * uSolCor.rgb * (uTransluz * (atras * 0.6 + olha * olha * 0.8) * (0.45 + 0.55 * solEm(vMundo + uSolDir.xyz * 0.3)));
  }
#endif
#ifdef SEM_LUZ
#ifdef TRANSPARENTE
  saida_ = vec4(paraEcra(s.cor + s.emissivo, vMundo), s.alfa);
#else
  saida_ = vec4(paraEcra(s.cor + s.emissivo, vMundo), uQual.y > 0.5 ? 0.0 : 1.0);
#endif
#else
#ifdef TRANSPARENTE
  saida_ = vec4(paraEcra(iluminar(s, vMundo), vMundo), s.alfa);
#else
  // em HDR o alfa leva o brilho da superfície (usado nos reflexos de ecrã)
  saida_ = vec4(paraEcra(iluminar(s, vMundo), vMundo), uQual.y > 0.5 ? clamp(s.brilho, 0.0, 1.0) * 0.9 : 1.0);
#endif
#endif
${pessoa.fim}}`;
}

// só profundidade, para os mapas de sombra (usa o mesmo vertice() do material)
export function vsSombra(defines, vertice) {
  return `${cabeca(defines)}${VS_COMUM}
uniform mat4 uLuzVP;
uniform vec2 uRepetir;
out vec2 vUv;
${VS_TROCA}
${vertice || VERTICE_VAZIO}
${VS_OBJETO}
void main(){
  vec3 m, n;
  objeto(m, n);
  vUv = aTex * uRepetir;
#ifdef TROCA
  vTroca = iPos.w;
#endif
  gl_Position = uLuzVP * vec4(m, 1.0);
}`;
}

export const fsSombra = (defines) => `${cabeca(defines)}
precision highp float;
in vec2 vUv;
uniform sampler2D uTextura;
uniform float uCorte;
${FS_TROCA}
void main(){ trocar(); if (uCorte > 0.0 && texture(uTextura, vUv).a < uCorte) discard; }`;

// material com shaders completos do utilizador
export function vsProprio(defines, codigo) {
  return (
    cabeca(defines) +
    codigo.replace("#include <motor>", `${VS_COMUM}\n${VERTICE_VAZIO}\n${VS_OBJETO}`)
  );
}
export function fsProprio(defines, codigo) {
  return cabeca(defines) + codigo.replace("#include <motor>", FS_LUZ);
}
