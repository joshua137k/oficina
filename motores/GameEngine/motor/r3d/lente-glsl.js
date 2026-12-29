// Os shaders da lente: o desfoque de foco (profundidade de campo) e a passagem final para o ecrã.
//   reduzir   a imagem a metade, e no alfa quanto cada ponto está desfocado (de perto a longe, 0,5 é nítido)
//   espalhar  cada ponto junta os vizinhos que lhe chegam: o fundo numa imagem, o que está à frente noutra
//   alisar    tira o picotado que sobra das poucas amostras
//   juntar    o nítido, por cima dele o fundo desfocado, e por cima de tudo o que está à frente
import { GLSL_CORRIGIR } from "./cor-da-imagem.js";

const CABECA = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
`;

/** Quanto está desfocado um ponto: -1 (à frente, no máximo) a 1 (ao fundo, no máximo). 0 é nítido. */
const CIRCULO = `
uniform sampler2D uFundo;
uniform vec3 uPlanos; // perto, longe, sem perspetiva
uniform vec2 uNitido; // onde começa e onde acaba o que está em foco, em metros
float circuloEm(ivec2 ponto){
  float fundo = texelFetch(uFundo, ponto, 0).r;
  float perto = uPlanos.x, longe = uPlanos.y;
  float metros = uPlanos.z > 0.5
    ? mix(perto, longe, fundo)
    : perto * longe / (longe - fundo * (longe - perto));
  float fora = metros - clamp(metros, uNitido.x, uNitido.y);
  return clamp(fora / metros, -1.0, 1.0);
}
`;

export const FS_REDUZIR = `${CABECA}${CIRCULO}
uniform sampler2D uImagem;
out vec4 saida_;
void main(){
  ivec2 fim = textureSize(uImagem, 0) - 1;
  ivec2 canto = ivec2(gl_FragCoord.xy) * 2;
  vec3 soma = vec3(0.0);
  float peso = 0.0, menor = 1.0, maior = -1.0;
  for (int i = 0; i < 4; i++) {
    ivec2 ponto = min(canto + ivec2(i & 1, i >> 1), fim);
    float circulo = circuloEm(ponto);
    // o que está nítido quase não conta: senão o contorno dele manchava o fundo
    float conta = 0.02 + abs(circulo);
    soma += texelFetch(uImagem, ponto, 0).rgb * conta;
    peso += conta;
    menor = min(menor, circulo);
    maior = max(maior, circulo);
  }
  float circulo = -menor > maior ? menor : maior;
  saida_ = vec4(soma / peso, circulo * 0.5 + 0.5);
}`;

/**
 * Pontos espalhados por um disco de raio 1, em anéis.
 * @param {number} aneis
 * @returns {number[][]}
 */
function pontosDoDisco(aneis) {
  const pontos = [];
  for (let anel = 1; anel <= aneis; anel++) {
    const quantos = anel * 7;
    for (let i = 0; i < quantos; i++) {
      const volta = ((i + (anel % 2) * 0.5) / quantos) * Math.PI * 2;
      const raio = anel / aneis;
      pontos.push([Math.cos(volta) * raio, Math.sin(volta) * raio]);
    }
  }
  return pontos;
}

/**
 * @param {number} aneis 2 são 21 leituras; 3 são 42.
 * @returns {string}
 */
export function fsEspalhar(aneis) {
  const pontos = pontosDoDisco(aneis);
  const lista = pontos.map((par) => `vec2(${par.map((valor) => valor.toFixed(5)).join(", ")})`);
  return `${CABECA}
uniform sampler2D uMetade;
uniform vec2 uRaio;    // o maior círculo, em partes da imagem
uniform float uMargem; // um ponto e meio da imagem, em partes do maior círculo
layout(location=0) out vec4 fundo_;
layout(location=1) out vec4 frente_;
const float POR_LEITURA = ${(1 / (pontos.length + 1)).toFixed(6)};
const vec2 DISCO[${pontos.length}] = vec2[](${lista.join(", ")});
// as luzes fortes chegam cortadas ao branco: dá-se-lhes força outra vez, para ficarem discos e não manchas cinzentas
vec3 acender(vec3 cor){
  cor *= cor;
  return cor / (1.06 - max(cor.r, max(cor.g, cor.b)));
}
vec3 apagar(vec3 cor){
  return sqrt(cor * 1.06 / (1.0 + max(cor.r, max(cor.g, cor.b))));
}
// um ponto espalhado por um círculo grande dá menos a cada sítio do que um espalhado por um pequeno
float forcaDe(float circulo){
  float raio = abs(circulo) + uMargem * 0.5;
  return 1.0 / max(raio * raio, POR_LEITURA);
}
void main(){
  vec4 meu = textureLod(uMetade, vUv, 0.0);
  float meuCirculo = meu.a * 2.0 - 1.0;
  vec3 minhaCor = acender(meu.rgb);
  float estouAFrente = clamp(-meuCirculo / uMargem, 0.0, 1.0);
  // por trás do que está à frente não se vê nada: adivinha-se com o que há de mais fundo ali à volta
  vec4 fundo = vec4(minhaCor, 1.0) * mix(1.0, 0.5, estouAFrente);
  vec4 frente = vec4(minhaCor, 1.0) * (estouAFrente * forcaDe(meuCirculo));
  for (int i = 0; i < ${pontos.length}; i++) {
    float distancia = length(DISCO[i]);
    vec4 outro = textureLod(uMetade, vUv + DISCO[i] * uRaio, 0.0);
    float circulo = outro.a * 2.0 - 1.0;
    vec3 cor = acender(outro.rgb);
    // o fundo só recebe do que está tão desfocado como ele: o que está nítido não escorre para trás
    float chegaFundo = clamp((min(circulo, meuCirculo) - distancia + uMargem) / uMargem, 0.0, 1.0);
    chegaFundo *= step(uMargem * 0.5, circulo);
    float maisFundo = clamp((circulo - meuCirculo) / uMargem - 0.4, 0.0, 1.0);
    maisFundo *= clamp((-meuCirculo - distancia) / uMargem + 2.0, 0.0, 1.0);
    fundo += vec4(cor, 1.0) * mix(chegaFundo, maisFundo, estouAFrente);
    // o que está à frente tapa o resto até onde o círculo dele chega
    float chegaFrente = clamp((-circulo - distancia + uMargem) / uMargem, 0.0, 1.0);
    chegaFrente *= clamp(-circulo / uMargem, 0.0, 1.0);
    frente += vec4(cor, 1.0) * (chegaFrente * forcaDe(circulo));
  }
  float tapa = clamp(frente.a * POR_LEITURA * 1.15, 0.0, 1.0);
  fundo_ = vec4(apagar(fundo.rgb / fundo.a), meu.a);
  frente_ = vec4(apagar(frente.rgb / max(frente.a, 1e-4)) * tapa, tapa);
}`;
}

export const FS_ALISAR = `${CABECA}
uniform sampler2D uFundoDesfocado, uFrenteDesfocada;
layout(location=0) out vec4 fundo_;
layout(location=1) out vec4 frente_;
void main(){
  vec2 passo = 1.0 / vec2(textureSize(uFundoDesfocado, 0));
  vec4 meu = textureLod(uFundoDesfocado, vUv, 0.0);
  vec4 fundo = vec4(meu.rgb, 1.0) * 4.0;
  vec4 frente = textureLod(uFrenteDesfocada, vUv, 0.0) * 4.0;
  float circulo = meu.a * 2.0 - 1.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    if (x == 0 && y == 0) continue;
    vec2 uv = vUv + vec2(x, y) * passo;
    float peso = x == 0 || y == 0 ? 2.0 : 1.0;
    vec4 outro = textureLod(uFundoDesfocado, uv, 0.0);
    // só se mistura fundo com fundo, e o que se adivinhou com o que se adivinhou
    float deLa = outro.a * 2.0 - 1.0;
    fundo += vec4(outro.rgb, 1.0) * peso * step(0.02, min(abs(circulo), abs(deLa))) * step(0.0, circulo * deLa);
    frente += textureLod(uFrenteDesfocada, uv, 0.0) * peso;
  }
  fundo_ = vec4(fundo.rgb / fundo.a, meu.a);
  frente_ = frente / 16.0;
}`;

/**
 * A última passagem: escreve a imagem no destino.
 * @param {boolean} comFoco
 * @param {boolean} comCor
 * @returns {string}
 */
export function fsJuntar(comFoco, comCor) {
  const foco = `
uniform sampler2D uFundoDesfocado, uFrenteDesfocada;
uniform float uPixeis; // o raio do maior círculo, em píxeis da imagem
// a imagem de metade do tamanho. No fundo, sem apanhar pontos do que está nítido ali ao pé
vec3 fundoEm(vec2 uv, vec3 nitida, float sentido){
  vec2 tamanho = vec2(textureSize(uFundoDesfocado, 0));
  vec2 onde = uv * tamanho - 0.5;
  ivec2 canto = ivec2(floor(onde));
  vec2 resto = fract(onde);
  vec4 soma = vec4(nitida, 1.0) * 1e-3;
  for (int i = 0; i < 4; i++) {
    ivec2 lado = ivec2(i & 1, i >> 1);
    vec4 ponto = texelFetch(uFundoDesfocado, clamp(canto + lado, ivec2(0), ivec2(tamanho) - 1), 0);
    vec2 perto = mix(1.0 - resto, resto, vec2(lado));
    soma += vec4(ponto.rgb, 1.0) * (perto.x * perto.y * max(step(0.02, ponto.a - 0.5), step(sentido, 0.0)));
  }
  return soma.rgb / soma.a;
}
vec3 desfocar(vec3 nitida){
  ivec2 ponto = ivec2(gl_FragCoord.xy);
  float raio = circuloEm(ponto) * uPixeis;
  vec4 frente = textureLod(uFrenteDesfocada, vUv, 0.0);
  // um píxel do contorno já vem misturado com o que está à frente: conta como dele, senão ficava lá uma linha
  if (frente.a > 0.05) {
    float acima = min(circuloEm(ponto + ivec2(0, 1)), circuloEm(ponto - ivec2(0, 1)));
    float aoLado = min(circuloEm(ponto + ivec2(1, 0)), circuloEm(ponto - ivec2(1, 0)));
    float vizinho = min(acima, aoLado) * uPixeis;
    if (vizinho < min(raio, 0.0) - 2.0) raio = vizinho;
  }
  float quanto = smoothstep(0.4, 2.0, abs(raio));
  vec3 cor = mix(nitida, fundoEm(vUv, nitida, sign(raio)), quanto);
  cor = cor * (1.0 - frente.a) + frente.rgb;
  // um grão que não se vê: um desfoque grande em 8 bits fazia degraus
  float grao = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  return cor + (grao - 0.5) / 255.0;
}`;
  return `${CABECA}${comFoco ? CIRCULO + foco : ""}${comCor ? GLSL_CORRIGIR : ""}
uniform sampler2D uImagem;
out vec4 saida_;
void main(){
  vec3 cor = texelFetch(uImagem, ivec2(gl_FragCoord.xy), 0).rgb;
  ${comFoco ? "cor = desfocar(cor);" : ""}
  ${comCor ? "cor = corrigir(cor);" : ""}
  saida_ = vec4(cor, 1.0);
}`;
}
