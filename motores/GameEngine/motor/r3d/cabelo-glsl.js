// A luz no cabelo. Cada fio é um cilindro de vidro com cor lá dentro: há a luz que bate e volta (branca), a que entra,
// bate no fundo e volta (com a cor do cabelo, mais perto da ponta) e a que o atravessa (contra a luz).
// É o modelo de Marschner, com as contas curtas de Karis («Physically Based Hair Shading in Unreal», 2016).

const FUNCOES = `
uniform vec4 uCabelo; // largura do brilho, força dele, força da luz que atravessa, eixo da imagem que segue o fio
#ifdef MAPA_DOS_FIOS
uniform sampler2D uFios; // o dobro do ângulo do fio na imagem (ver fios.js)
#endif
vec3 fioDoCabelo_;    // a direção do fio aqui, da ponta para a raiz
float claroDoFio_;    // quanto este fio é mais claro do que os do lado: à volta de 1

// os fios não estão todos na mesma: os claros da imagem levantam-se e brilham mais, e a faixa desfaz-se em fios
float claroDoFio(vec3 cor, vec3 media){
  const vec3 LUMA = vec3(0.3, 0.59, 0.11);
  return clamp((dot(cor, LUMA) + 0.002) / (dot(media, LUMA) + 0.002), 0.25, 1.75);
}

// para que lado o fio corre na imagem, da raiz para a ponta. Tem sempre o tamanho 1
vec2 fioNaImagem(vec2 uv){
  vec2 eixo = uCabelo.w > 0.5 ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
#ifdef MAPA_DOS_FIOS
  vec2 dobro = texture(uFios, uv).rg * 2.0 - 1.0;
  float certeza = length(dobro);
  float c = dobro.x / max(certeza, 1e-3);
  vec2 fio = sqrt(max(vec2(0.5 + 0.5 * c, 0.5 - 0.5 * c), 0.0));
  if (dobro.y < 0.0) fio.y = -fio.y;
  if (dot(fio, eixo) < 0.0) fio = -fio;
  // onde a imagem não diz nada (lisa, ou fios cruzados), fica o eixo
  return normalize(mix(eixo, fio, smoothstep(0.1, 0.3, certeza)) / vec2(textureSize(uFios, 0)));
#else
  return eixo;
#endif
}
// a direção em que a imagem anda ao longo do fio, encostada à superfície
vec3 direcaoDoFio(vec3 mundo, vec2 uv, vec3 n){
  vec3 dpx = dFdx(mundo), dpy = dFdy(mundo);
  vec2 dux = dFdx(uv), duy = dFdy(uv);
  vec2 naImagem = fioNaImagem(uv);
  vec3 fio = (dpx * duy.y - dpy * dux.y) * naImagem.x + (dpy * dux.x - dpx * duy.x) * naImagem.y;
  fio *= dux.x * duy.y - dux.y * duy.x > 0.0 ? -1.0 : 1.0;
  fio -= n * dot(fio, n);
  // sem imagem estendida não há direção: fica um cabelo caído. Num grande plano os números já são muito pequenos
  if (dot(fio, fio) < 1e-30) fio = cross(n, vec3(n.z + 0.001, 0.0, -n.x));
  return normalize(fio);
}
float sinoAoLongo(float largura, float desvio){
  return exp(-0.5 * desvio * desvio / (largura * largura)) / (2.5066283 * largura);
}
float refletido(float c){ return 0.0465 + 0.9535 * pow(1.0 - c, 5.0); }

// brilhos: o que volta para quem vê. atravessa: o que passa por dentro do fio. As luzes do motor já trazem o pi
void fiosAoLume(vec3 cor, vec3 L, vec3 V, out vec3 brilhos, out vec3 atravessa){
  float sinL = dot(fioDoCabelo_, L), sinV = dot(fioDoCabelo_, V), VL = dot(V, L);
  float cosD = max(cos(0.5 * abs(asin(clamp(sinV, -1.0, 1.0)) - asin(clamp(sinL, -1.0, 1.0)))), 0.1);
  vec3 Lp = L - sinL * fioDoCabelo_, Vp = V - sinV * fioDoCabelo_;
  float cosF = dot(Lp, Vp) * inversesqrt(dot(Lp, Lp) * dot(Vp, Vp) + 1e-4);
  float meioF = sqrt(clamp(0.5 + 0.5 * cosF, 0.0, 1.0));
  float largura = max(uCabelo.x * uCabelo.x, 0.01), soma = sinL + sinV;
  vec3 c = clamp(cor, vec3(0.001), vec3(1.0));
  // as escamas do fio estão inclinadas: o brilho branco anda para a raiz, o da cor para a ponta
  float desce = 0.07 * meioF * sqrt(max(1.0 - sinV * sinV, 0.0));
  float branco = sinoAoLongo(largura * 1.4142 * max(meioF, 0.2), soma + desce);
  branco *= 0.25 * meioF * refletido(sqrt(clamp(0.5 + 0.5 * VL, 0.0, 1.0)));
  float f = refletido(cosD * 0.5);
  float daCor = sinoAoLongo(largura * 2.0, soma - 0.14) * (1.0 - f) * (1.0 - f) * f * exp(17.0 * cosF - 16.78);
  brilhos = 3.1416 * uCabelo.y * claroDoFio_ * (vec3(branco) + daCor * pow(c, vec3(0.8 / cosD)));
#ifdef REFLEXO
  brilhos *= uReflexo;
#endif
  float a = 1.0 / (1.19 / cosD + 0.36 * cosD), h = meioF * (1.0 + a * (0.6 - 0.8 * cosF));
  float g = 1.0 - refletido(cosD * sqrt(clamp(1.0 - h * h, 0.0, 1.0)));
  float passa = sinoAoLongo(largura * 0.5 + 0.02, soma - 0.035) * g * g * exp(-3.65 * cosF - 3.98);
  atravessa = 3.1416 * uCabelo.z * passa * pow(c, vec3(0.5 * sqrt(max(1.0 - h * h * a * a, 0.0)) / cosD));
}
// a cor que se vê sem brilho: a luz anda de fio em fio, e por isso dá a volta à cabeça mais do que numa parede
vec3 difusaNoCabelo(Superficie s, vec3 L){
  float volta = clamp((dot(s.normal, L) + 0.4) / 1.96, 0.0, 1.0);
  float aoLongo = dot(fioDoCabelo_, L);
  return s.cor * volta * mix(1.0, sqrt(max(1.0 - aoLongo * aoLongo, 0.0)), 0.5);
}
// lado: 1 de frente para a luz, 0 de costas. De raspão, os fios vizinhos tapam-na.
// chega: a sombra. contraLuz: quanto do que atravessa pode passar
vec3 luzNoFio(Superficie s, vec3 L, vec3 V, float chega, float contraLuz){
  vec3 brilhos, atravessa;
  fiosAoLume(s.cor, L, V, brilhos, atravessa);
  float lado = clamp((dot(s.normal, L) + 0.15) / 1.15, 0.0, 1.0);
  return (difusaNoCabelo(s, L) + brilhos * lado + atravessa * contraLuz) * chega;
}
// quanto sol chega aqui: conta-se quanto cabelo há nos 3 cm a caminho da luz. As camadas de dentro ficam mais escuras
float solNoCabelo(vec3 mundo, vec3 L){
  float grao = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), soma = 0.0;
  float ate = max(0.03, uSolCor.w * 3.0);
  mundo += L * uSolCor.w * 2.0; // sai de cima do próprio fio
  for (int i = 0; i < 4; i++) soma += solEm(mundo + L * (ate * (float(i) + grao) * 0.25));
  return soma * 0.25;
}
// sem mapa de sombra não se sabe se a cabeça está à frente: a luz só passa nas margens, onde o cabelo é fino
float margemDoCabelo(Superficie s, vec3 V){ return 1.0 - smoothstep(0.1, 0.5, abs(dot(s.normal, V))); }
#ifdef MAPA_AMBIENTE
// o que está à volta também faz faixa: um fio reflete num cone, e no meio dele está a direção em que se lê o mapa
vec3 mapaNoCabelo(Superficie s, vec3 mundo, vec3 V){
  vec3 deFrente = V - fioDoCabelo_ * dot(V, fioDoCabelo_);
  vec3 d = reflect(-V, normalize(deFrente + s.normal * 0.5));
  float aspereza = clamp(0.4 + uCabelo.x, 0.0, 1.0);
  vec3 ar = uMapaMais.w > 0.5 ? mapaEm(d, aspereza) : ambienteEm(mundo, d);
#ifdef ARREDORES
  vec4 sitio = reflexoDoSitio(mundo, d, 1.0 - aspereza); // dentro da caixa de uma sonda, manda ela
  ar = mix(ar, sitio.rgb, sitio.a);
#endif
  float claro = claroDoFio_ * uCabelo.y;
  return ar * claro * (vec3(0.04) + 0.25 * s.cor);
}
#endif

`;

const SOL = `  float sombra = solNoCabelo(mundo, uSolDir.xyz);
  if (sombra > 0.0) {
    float passa = uSolDir.w > 0.5 ? 1.0 : margemDoCabelo(s, V);
    r += luzNoFio(s, uSolDir.xyz, V, sombra, passa) * uSolCor.rgb;
  }`;

const LUZ = `    float mapa = uLuzCor[i].w > 0.5 ? uLuzMais[i].y : -1.0;
    r += luzNoFio(s, L, V, k, mapa >= 0.0 ? 1.0 : margemDoCabelo(s, V)) * uLuzCor[i].rgb;`;

const PREPARAR = `  s.brilho = 0.0; // o espelho das outras superfícies não serve: o cabelo tem o dele
  // a média dos fios à volta é um dos níveis pequenos da mesma imagem
  claroDoFio_ = claroDoFio(s.cor, textureLod(uTextura, vUv, 5.0).rgb * uCorMat.rgb * vCor.rgb);
  fioDoCabelo_ = normalize(direcaoDoFio(vMundo, vUv, s.normal) + s.normal * (claroDoFio_ - 1.0) * 0.2);
`;

/** O cabelo. @type {Partial<import("./pessoas-glsl.js").PartesDePessoa>} */
export const CABELO = Object.freeze({
  funcoes: FUNCOES,
  sol: SOL,
  luz: LUZ,
  preparar: PREPARAR,
  mapa: "mapaNoCabelo",
});
