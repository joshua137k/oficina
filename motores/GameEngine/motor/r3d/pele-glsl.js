// A luz na pele: a que se espalha por baixo e passa a fronteira da sombra, e a que atravessa o que é fino.
// O espalhar é o de uma esfera desfocada: cada cor anda uma distância diferente (o vermelho é o que vai mais longe).

const FUNCOES = `
uniform vec4 uPele;     // quanto cada cor anda por baixo da pele (o vermelho é 1), e a força da luz que a atravessa
uniform vec4 uPeleMais; // largura da passagem para a sombra, espessura em mm (0: mede no mapa), força dos poros, penugem
#ifdef MAPA_ESPESSURA
uniform sampler2D uMapaEspessura;
#endif
#define ALCANCE 4.0 // milímetros que o vermelho anda por dentro da pele até sobrar um terço
vec3 peleLisa_;  // a normal sem o relevo: é a que diz para que lado o corpo está virado
float peleFina_; // a espessura aqui, em milímetros, se foi dada

// max(x, 0) desfocado, com a largura de cada cor. O total numa esfera é o mesmo: o que passa para a sombra sai da luz
vec3 espalharNaPele(vec3 x){
  vec3 w = max(uPele.rgb * uPeleMais.x, vec3(0.01));
  vec3 meio = clamp(x + w, vec3(0.0), 2.0 * w);
  return (meio * meio / (4.0 * w) + max(x - w, vec3(0.0))) / (1.0 + w * w / 3.0);
}
// o que sobra da luz depois de andar isto (em milímetros) por dentro da pele
vec3 passarNaPele(float milimetros){
  return exp(-milimetros / (uPele.rgb * ALCANCE + 0.01));
}
// a luz que entrou pelo outro lado e chega aqui. O mapa de sombra diz quanto corpo há até à luz: experimentam-se
// distâncias na direção dela, mais vezes as curtas, e conta-se em quantas já não há sombra. Cada píxel experimenta
// outras, e um pouco ao lado, para o mapa não fazer degraus. texel: o tamanho de um ponto do mapa, no mundo
vec3 atravessarNoMapa(sampler2DShadow mapa, mat4 paraMapa, vec3 mundo, vec3 L, float texel, int focoIdx){
  float grao = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 lado = normalize(cross(L, abs(L.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))), cima = cross(L, lado);
  vec3 alcance = uPele.rgb * ALCANCE + 0.01, soma = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    float anda = uPeleMais.y > 0.0 ? peleFina_ * 1.3 + 3.0 : -alcance.r * log(1.0 - (float(i) + grao) / 8.0);
    float volta = 2.3999632 * (float(i) + 8.0 * grao);
    vec3 onde = mundo + (L * anda + (lado * cos(volta) + cima * sin(volta)) * min(anda, 2.5)) * 0.001;
    vec4 c = paraMapa * vec4(onde, 1.0);
    vec3 q = c.xyz / c.w * 0.5 + 0.5;
    bool fora = c.w <= 0.0 || min(q.x, q.y) < 0.0 || max(q.x, max(q.y, q.z)) > 1.0;
    if (!fora && focoIdx >= 0) q.xy = uvNoFoco(focoIdx, q.xy);
    // a distância já foi escolhida pelo vermelho: as outras cores descontam o que não chegavam a andar
    vec3 peso = alcance.r / alcance * exp(anda / alcance.r - anda / alcance);
    if (uPeleMais.y > 0.0) peso = passarNaPele(peleFina_);
    if (!fora) soma += peso * textureLod(mapa, q, 0.0); // fora do mapa não se sabe o que lá está
  }
  // com pontos do tamanho de uma orelha, o mapa já não sabe o que é fino
  return soma / 8.0 * (1.0 - smoothstep(0.004, 0.015, texel));
}
// uma luz sem sombra não sabe quanto corpo tem pela frente: só atravessa se a espessura foi dada
vec3 semMapaNaPele(){ return uPeleMais.y > 0.0 ? passarNaPele(peleFina_) : vec3(0.0); }
// quem reflete deixa a cor da pele na luz duas vezes, a entrar e a sair; o que atravessa, por este lado, só uma
vec3 corDeDentro(Superficie s){ return sqrt(max(s.cor, vec3(0.0))); }
// só conta do lado de lá da luz
float ladoDeLa(float virada){ return smoothstep(-0.15, -0.95, virada); }

vec3 difusaNaPele(Superficie s, vec3 L){
  // o relevo vê-se menos nas cores que andam mais por baixo
  vec3 virada = mix(vec3(dot(s.normal, L)), vec3(dot(peleLisa_, L)), uPele.rgb * 0.7);
  return s.cor * espalharNaPele(virada);
}
// o reflexo é o do motor, um pouco mais fraco: a pele reflete 2,8% de frente e não 4%, com penugem quente nas margens
vec3 brilhoNaPele(Superficie s, vec3 L, vec3 V, vec3 cor){
  s.cor = vec3(0.0);
  float nv = max(dot(s.normal, V), 0.0);
  float penugem = pow(1.0 - nv, 4.0) * max(dot(peleLisa_, L), 0.0) * uPeleMais.w * min(uPeleMais.x * 2.5, 1.0);
  return contribuicao(s, L, V, cor) * 0.7 + cor * uPele.rgb * penugem;
}
#ifdef MAPA_AMBIENTE
vec3 mapaNaPele(Superficie s, vec3 mundo, vec3 V){ return reflexoComMapa(s, mundo, V) * 0.7; }
#endif
// a sombra também se espalha: a borda dela fica vermelha
vec3 sombraNaPele(float sombra){
  return mix(vec3(sombra), vec3(sqrt(sombra)), uPele.rgb * min(uPeleMais.x, 1.0));
}
vec3 solNaPele(Superficie s, vec3 mundo, vec3 V, out float sombra){
  vec3 L = uSolDir.xyz;
  float virada = dot(peleLisa_, L);
  sombra = max(virada, dot(s.normal, L)) > -uPeleMais.x ? 1.0 : 0.0;
  // na passagem o corpo tapa-se a si próprio: mede-se a sombra uns centímetros mais perto da luz
  vec3 perto = mundo + L * (0.02 * smoothstep(0.3, 0.0, virada));
  if (uSolDir.w > 0.5 && sombra > 0.0) sombra = sombraDoSol(perto, peleLisa_);
  vec3 r = difusaNaPele(s, L) * uSolCor.rgb * sombraNaPele(sombra);
  r += brilhoNaPele(s, L, V, uSolCor.rgb) * sombra;
  float la = ladoDeLa(virada) * uPele.a;
  if (la > 0.0) {
    vec3 passa = uSolDir.w > 0.5 ? atravessarNoMapa(uMapaSol, uSombraSol, mundo, L, uSolCor.w, -1) : semMapaNaPele();
    r += corDeDentro(s) * uSolCor.rgb * passa * la;
  }
  return r;
}
// k: o que chega da lâmpada, já com a sombra. semSombra: o que chegava sem ela
vec3 luzNaPele(Superficie s, int i, vec3 mundo, vec3 L, vec3 V, float k, float semSombra){
  vec3 r = (difusaNaPele(s, L) * uLuzCor[i].rgb + brilhoNaPele(s, L, V, uLuzCor[i].rgb)) * k;
  float la = ladoDeLa(dot(peleLisa_, L)) * uPele.a * semSombra;
  if (la > 0.0) {
    float mapa = uLuzCor[i].w > 0.5 ? uLuzMais[i].y : -1.0;
    // 2 * tangente de meio ângulo * distância / pontos do mapa (uSondaN.w é meio ponto)
    float beira = max(uLuzDir[i].w, 0.1);
    float texel = 4.0 * uSondaN.w * distance(uLuzPos[i].xyz, mundo) * sqrt(max(1.0 - beira * beira, 0.0)) / beira;
    vec3 passa = mapa >= 0.0 ? atravessarNoMapa(uMapaFoco0, matrizFoco(int(mapa)), mundo, L, texel, int(mapa)) : semMapaNaPele();
    r += corDeDentro(s) * uLuzCor[i].rgb * passa * la;
  }
  return r;
}

`;

const LUZ = `    float aberto = q * q;
    if (uLuzCor[i].w > 0.5) aberto *= smoothstep(uLuzDir[i].w, uLuzMais[i].x, dot(-L, uLuzDir[i].xyz));
    r += luzNaPele(s, i, mundo, L, V, k, aberto);`;

const SOL = `  float sombra;
  r += solNaPele(s, mundo, V, sombra);`;

const PREPARAR = `  peleLisa_ = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  peleFina_ = uPeleMais.y;
#ifdef MAPA_ESPESSURA
  peleFina_ = max(peleFina_ * texture(uMapaEspessura, vUv).g, 0.1);
#endif
  if (uPeleMais.z > 0.0) {
    // Micro-poros procedurais sem textura extra: varia ligeiramente normal e brilho em alta frequência.
    vec2 pUv_ = vUv * 240.0;
    float pA_ = fract(sin(dot(floor(pUv_), vec2(127.1, 311.7))) * 43758.5453);
    float pB_ = fract(sin(dot(floor(pUv_) + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
    float pC_ = fract(sin(dot(floor(pUv_) + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
    float pForca_ = clamp(uPeleMais.z, 0.0, 1.0);
    float pD_ = pForca_ * 0.18;
    vec3 pTx_ = dFdx(vMundo);
    vec3 pTy_ = dFdy(vMundo);
    float lTx_ = dot(pTx_, pTx_);
    float lTy_ = dot(pTy_, pTy_);
    if (lTx_ > 1e-10 && lTy_ > 1e-10) {
      s.normal = normalize(s.normal + (pTx_ * inversesqrt(lTx_) * (pB_ - pA_) + pTy_ * inversesqrt(lTy_) * (pC_ - pA_)) * pD_);
    }
    s.brilho = clamp(s.brilho + (pA_ - 0.5) * 0.08 * pForca_, 0.0, 1.0);
  }
`;

/** A pele. @type {Partial<import("./pessoas-glsl.js").PartesDePessoa>} */
export const PELE = Object.freeze({
  funcoes: FUNCOES,
  sol: SOL,
  luz: LUZ,
  preparar: PREPARAR,
  mapa: "mapaNaPele",
});
