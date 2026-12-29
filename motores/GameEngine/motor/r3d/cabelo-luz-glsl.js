// GLSL da luz nos fios. A cor e o brilho de cada fio são os das tiras de cabelo (cabelo-glsl.js). Aqui junta-se o que
// só os fios têm: a direção verdadeira de cada um, e a luz que se vai perdendo para dentro do cabelo.
import { CABELO } from "./cabelo-glsl.js";
import { FS_LUZ } from "./shaders.js";
import { MAX_CAPSULAS } from "./cabelo-fios-glsl.js";

/** Quantas luzes se seguem para dentro do cabelo: o sol, o ambiente, e as luzes da cena. */
export const LUZES_NO_VOLUME = 12;

/** Para cada casa do volume, quanto de cada luz lá chega: anda-se até à luz a contar o cabelo que há no caminho. */
export const FS_VOLUME = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler3D;
uniform sampler3D uDensidade; // o que uma casa tapa, em quartos
uniform vec3 uVolumeCanto, uVolumeTamanho;
uniform ivec2 uVolume;
uniform vec4 uPara[${LUZES_NO_VOLUME}]; // direção (w = 0) ou lugar (w = 1) de cada luz, presos à cabeça
uniform int uQuantasLuzes;
uniform vec4 uCapsulas[${MAX_CAPSULAS * 2}];
uniform int uQuantasCapsulas;
out vec4 saida_;
const int PASSOS = 9;
float cabeloEm(vec3 p){
  vec3 q = (p - uVolumeCanto) / uVolumeTamanho;
  if (any(lessThan(q, vec3(0.0))) || any(greaterThan(q, vec3(1.0)))) return 0.0;
  float lado = float(uVolume.x);
  return textureLod(uDensidade, (q * (lado - 1.0) + 0.5) / lado, 0.0).r * 4.0;
}
// quanto uma cápsula tapa neste ponto: a borda é mole, para a sombra não ter degraus
float corpoEm(vec3 p){
  float tapa = 0.0;
  for (int i = 0; i < uQuantasCapsulas; i++) {
    vec4 ponta = uCapsulas[i * 2];
    vec3 eixo = uCapsulas[i * 2 + 1].xyz, dela = p - ponta.xyz;
    dela -= eixo * clamp(dot(dela, eixo) / max(dot(eixo, eixo), 1e-9), 0.0, 1.0);
    tapa = max(tapa, 1.0 - smoothstep(ponta.w * 0.72, ponta.w * 0.98, length(dela)));
  }
  return tapa;
}
vec3 foraDoCorpo(vec3 p){
  for (int i = 0; i < uQuantasCapsulas; i++) {
    vec4 ponta = uCapsulas[i * 2];
    vec3 eixo = uCapsulas[i * 2 + 1].xyz, dela = p - ponta.xyz;
    dela -= eixo * clamp(dot(dela, eixo) / max(dot(eixo, eixo), 1e-9), 0.0, 1.0);
    float fora = length(dela);
    if (fora < ponta.w) p += dela / max(fora, 1e-5) * (ponta.w - fora);
  }
  return p;
}
float chega(vec3 p, vec3 L, float ate, int passos){
  float casa = uVolumeTamanho.x / float(uVolume.x - 1), anda = casa * 0.5, passo = casa, tapa = 0.0, corpo = 0.0;
  for (int i = 0; i < passos; i++) {
    vec3 q = p + L * (anda + passo * 0.5);
    if (anda > ate) break;
    tapa += cabeloEm(q) * passo / casa;
    corpo = max(corpo, corpoEm(q));
    anda += passo;
    passo *= 1.25;
  }
  return exp(-tapa) * (1.0 - corpo);
}
void main(){
  ivec2 aqui = ivec2(gl_FragCoord.xy);
  int lado = uVolume.x, grupo = aqui.y / lado;
  vec3 casa = vec3(aqui.x % lado, aqui.y % lado, aqui.x / lado) / float(lado - 1);
  vec3 p = foraDoCorpo(uVolumeCanto + casa * uVolumeTamanho);
  vec4 r = vec4(1.0);
  for (int k = 0; k < 4; k++) {
    int qual = grupo * 4 + k;
    if (qual >= uQuantasLuzes) break;
    if (qual == 1) {
      // o ambiente vem de todo o lado, mais de cima
      r[k] = 0.3 * chega(p, vec3(0.0, 1.0, 0.0), 9.0, 5) + 0.15 * chega(p, vec3(0.9, 0.44, 0.0), 9.0, 5)
        + 0.15 * chega(p, vec3(-0.9, 0.44, 0.0), 9.0, 5) + 0.15 * chega(p, vec3(0.0, 0.44, 0.9), 9.0, 5)
        + 0.15 * chega(p, vec3(0.0, 0.44, -0.9), 9.0, 5) + 0.1 * chega(p, vec3(0.0, -1.0, 0.0), 9.0, 5);
      continue;
    }
    vec3 L = uPara[qual].w > 0.5 ? uPara[qual].xyz - p : uPara[qual].xyz;
    float longe = length(L);
    r[k] = chega(p, L / max(longe, 1e-4), uPara[qual].w > 0.5 ? longe : 9.0, PASSOS);
  }
  saida_ = r;
}`;

const FUNCOES = `
// o que resta da luz depois de passar por outros fios: o cabelo claro deixa passar mais, e tinge-a
vec3 passaPorFios(float chega, vec3 cor){
  return pow(vec3(max(chega, 1e-4)), 1.15 - 0.85 * sqrt(clamp(cor, 0.0, 1.0)));
}
vec3 luzNumFio(Superficie s, vec3 L, vec3 V, vec3 passa){
  vec3 brilhos, atravessa;
  fiosAoLume(s.cor, L, V, brilhos, atravessa);
  return (difusaNoCabelo(s, L) + brilhos * min(passa * 1.4, vec3(1.0)) + atravessa) * passa;
}
vec3 luzDeUma(int i, Superficie s, vec3 V, float chega){
  vec3 d = uLuzPos[i].xyz - vMundo;
  float dist = length(d), q = clamp(1.0 - dist / uLuzPos[i].w, 0.0, 1.0), k = q * q;
  if (k <= 0.0) return vec3(0.0);
  vec3 L = d / max(dist, 1e-4);
  if (uLuzCor[i].w > 0.5) {
    k *= smoothstep(uLuzDir[i].w, uLuzMais[i].x, dot(-L, uLuzDir[i].xyz));
    if (k <= 0.0) return vec3(0.0);
    vec3 p = vMundo + L * min(uSai, dist * 0.5);
    if (uLuzMais[i].y >= 0.0) k *= sombraFoco(int(uLuzMais[i].y), p);
  }
  return luzNumFio(s, L, V, passaPorFios(chega, s.cor)) * uLuzCor[i].rgb * k;
}
vec3 luzNosFios(Superficie s, vec3 V){
  vec3 doAr = passaPorFios(vChega0.y, s.cor);
  vec3 r = s.cor * ambienteEm(vMundo, s.normal) * doAr;
#ifdef MAPA_AMBIENTE
  r += mapaNoCabelo(s, vMundo, V) * doAr;
#endif
  // a sombra do que não é cabelo lê-se já fora dele: a do próprio cabelo está no volume
  float sol = vChega0.x > 0.004 ? solEm(vMundo + uSolDir.xyz * uSai) : 0.0;
  if (sol > 0.0) r += luzNumFio(s, uSolDir.xyz, V, passaPorFios(vChega0.x, s.cor)) * uSolCor.rgb * sol;
#ifdef LUZES
  for (int i = 0; i < Q_LUZES; i++) {
    float chega = i < 2 ? vChega0[i + 2] : i < 6 ? vChega1[i - 2] : vChega2[i - 6];
    r += luzDeUma(i, s, V, chega);
  }
#endif
  return r + s.emissivo;
}
`;

/** @param {string[]} defines */
export const fsDosFios = (defines) => `#version 300 es
${defines.map((nome) => `#define ${nome}\n`).join("")}${FS_LUZ}
in vec3 vMundo, vFio, vFora;
in vec4 vJeito;
flat in vec2 vAcaso;
in vec4 vChega0;
#ifdef LUZES
in vec4 vChega1, vChega2;
#endif
uniform vec3 uCorDaRaiz, uCorDaPonta;
uniform vec4 uAspeto;     // molhado, quanto variam de fio para fio, livre, livre
uniform float uSai;       // a que distância já se está fora do cabelo
out vec4 saida_;
${CABELO.funcoes}${FUNCOES}
// um píxel ou fica com o fio ou não: o acaso é do fio e do sítio, e não do fotograma, para não ferver. Repartir as
// amostras pelo alfa não serve: com o mesmo alfa a placa pinta sempre as mesmas, e muitos fios nunca chegavam a tapar
bool falha(float cobertura){
  float grao = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))) + vAcaso.y);
  return cobertura < 0.999 && cobertura <= grao;
}
void main(){
  if (falha(vJeito.y)) discard;
  vec3 T = normalize(vFio), V = normalize(uCamara.xyz - vMundo);
  vec3 cor = mix(uCorDaRaiz, uCorDaPonta, smoothstep(0.0, 1.0, vJeito.x));
  cor *= 1.0 + (vAcaso.x - 0.5) * uAspeto.y;
  cor *= mix(1.0, 0.45, uAspeto.x);
  cor = mix(cor, vec3(0.006), vJeito.z * 0.95);
  vec3 fora = normalize(vFora);
  fora = normalize(fora - T * dot(fora, T) * 0.9 + V * 0.15);
  vec3 emite = vec3(4.0, 0.75, 0.08) * vJeito.w * vJeito.w * 2.0;
  Superficie s = Superficie(cor, 1.0, fora, emite, 0.0, 0.0);
  if (uContagem.w > 0.5) { saida_ = vec4(normalize(mat3(uVista) * fora) * 0.5 + 0.5, 1.0); return; }
#ifdef SIMPLES
  vec3 r = luzSimples(s, vMundo);
#else
  // nem todos os fios estão certinhos: cada um inclina um pouco o brilho
  claroDoFio_ = (0.55 + 0.9 * vAcaso.y) * (1.0 - vJeito.z);
  fioDoCabelo_ = normalize(-T + fora * (vAcaso.x - 0.5) * 0.24);
  vec3 r = luzNosFios(s, V);
#endif
  saida_ = vec4(paraEcra(r, vMundo), uQual.y > 0.5 ? 0.0 : 1.0);
}`;
