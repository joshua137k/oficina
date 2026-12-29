// Fumo, névoa rasteira e fogo com volume: raios marchados dentro de uma caixa, a meia resolução, que param no que está à frente.
// Só corre se a cena tiver algum. O fumo lê o campo (campo.js): abre caminho e faz redemoinhos por onde alguém passa.
import { programa, VS_ECRA } from "../gl/gl.js";
import { FS_LUZ } from "./shaders.js";

const PROFUNDIDADE = `
uniform highp sampler2D uFundo;
uniform vec4 uProj; // P00, P11, perto, longe
uniform float uOrto;
#ifdef ESPELHO
// no reflexo o plano de perto é o da água, e a profundidade depende também do sítio do ecrã
uniform mat4 uProjEspelho;
float distanciaEm(vec2 uv){
  float z = textureLod(uFundo, uv, 0.0).r;
  mat4 P = uProjEspelho;
  vec2 lado = (uv * 2.0 - 1.0 + vec2(P[2][0], P[2][1])) / vec2(P[0][0], P[1][1]);
  float distancia = P[3][2] / (z * 2.0 - 1.0 + P[2][2] - P[0][2] * lado.x - P[1][2] * lado.y);
  return z >= 1.0 || !(distancia > 0.0) ? uProj.w : min(distancia, uProj.w);
}
#else
float distanciaEm(vec2 uv){
  float n = uProj.z, f = uProj.w, z = textureLod(uFundo, uv, 0.0).r;
  return uOrto > 0.5 ? mix(n, f, z) : 2.0 * n * f / (f + n - (z * 2.0 - 1.0) * (f - n));
}
#endif
`;
const VS = `#version 300 es
precision highp float;
uniform mat4 uVPv;
uniform vec3 uMin, uMax;
out vec3 vP;
void main(){
  int b = 1 << gl_VertexID; // os 14 vértices de um cubo numa só tira
  vec3 c = vec3((0x287a & b) != 0, (0x02af & b) != 0, (0x31e3 & b) != 0);
  vP = mix(uMin, uMax, c);
  gl_Position = uVPv * vec4(vP, 1.0);
}`;

const COMUM =
  PROFUNDIDADE +
  `
in vec3 vP;
out vec4 saida_;
uniform vec3 uMin, uMax, uFrente;
uniform vec2 uTam;        // 1 / tamanho da imagem de trabalho
uniform float uPassos;
uniform highp sampler3D uRuido;
uniform vec4 uCampo;
uniform vec2 uVento;      // quanto já andou, em metros
float grao(){ return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); }
float dentroDoCampo(vec2 p){ vec2 d = abs(p - uCampo.xy) * uCampo.z; return uCampo.w > 0.0 ? smoothstep(0.49, 0.42, max(d.x, d.y)) : 0.0; }
// o troço do raio que está dentro da caixa e à frente do que se vê. false: nada
bool raio(out vec3 o, out vec3 d, out float a, out float b){
  if (uOrto > 0.5) { d = uFrente; o = vP - d * dot(vP - uCamara.xyz, d); } else { o = uCamara.xyz; d = normalize(vP - o); }
  vec3 i = 1.0 / (abs(d) + 1e-6) * mix(vec3(-1.0), vec3(1.0), step(0.0, d)), t0 = (uMin - o) * i, t1 = (uMax - o) * i, m = min(t0, t1), M = max(t0, t1);
  a = max(max(max(m.x, m.y), m.z), 0.0);
  b = min(min(min(M.x, M.y), M.z), distanciaEm(gl_FragCoord.xy * uTam) / max(dot(d, uFrente), 1e-3));
  return b > a + 1e-3;
}
// luzes da cena num ponto do ar, de todos os lados por igual
vec3 luzesNoAr(vec3 p){
  vec3 r = vec3(0.0);
  for (int i = 0; i < Q_LUZES; i++) {
    vec3 d = uLuzPos[i].xyz - p; float l = length(d), q = clamp(1.0 - l / uLuzPos[i].w, 0.0, 1.0), k = q * q;
    if (k <= 0.0) continue;
    if (uLuzCor[i].w > 0.5) k *= smoothstep(uLuzDir[i].w, uLuzMais[i].x, dot(-d / max(l, 1e-4), uLuzDir[i].xyz));
    r += uLuzCor[i].rgb * k;
  }
  return r;
}
vec4 comNevoa(vec3 luz, float passa, float t){
  float longe = uNevoa.a > 0.5 ? smoothstep(uContagem.y, uContagem.z, t) : 0.0;
  return vec4(mix(luz, uNevoa.rgb * (1.0 - passa), longe), passa);
}
`;

const FS_NEVOA = `
uniform highp sampler2D uArrasto;
uniform vec4 uCor;      // cor, densidade por metro
uniform vec4 uLugar;    // centro x, z, base, altura
uniform vec4 uArea;     // meia largura, meio comprimento, cosseno, seno
uniform vec4 uFeitio;   // 1 / tamanho dos novelos, borda, redonda, solto (0 liso, 1 farrapos)
float densidade(vec3 p){
  float y = (p.y - uLugar.z) / uLugar.w;
  if (y < 0.0 || y > 1.0) return 0.0;
  vec2 q = p.xz - uLugar.xy; q = vec2(q.x * uArea.z - q.y * uArea.w, q.x * uArea.w + q.y * uArea.z) / uArea.xy;
  float borda = 1.0 - smoothstep(1.0 - uFeitio.y, 1.0, uFeitio.z > 0.5 ? length(q) : max(abs(q.x), abs(q.y)));
  if (borda <= 0.0) return 0.0;
  float d = dentroDoCampo(p.xz); vec4 a = d > 0.0 ? mix(vec4(1.0, 0.0, 0.0, 0.0), textureLod(uArrasto, p.xz * uCampo.z, 0.0), d) : vec4(1.0, 0.0, 0.0, 0.0);
  vec3 r = vec3(p.x + a.y - uVento.x, p.y * 1.25 - uTempo * 0.05, p.z + a.z - uVento.y) * uFeitio.x;
  // cada escala dobra a seguinte: os novelos enrolam-se em vez de serem manchas
  vec4 g1 = textureLod(uRuido, r, 0.0); vec3 r2 = r * 2.7 + 0.31 + (g1.rgb - 0.5) * 0.22; vec4 g2 = textureLod(uRuido, r2, 0.0);
  float n = g1.a * 0.5 + g2.a * 0.32 + textureLod(uRuido, r2 * 2.9 + 0.7 + (g2.rgb - 0.5) * 0.3, 0.0).a * 0.24 - 0.03;
  // o topo é irregular: onde há mais novelo sobe mais. Quem corre levanta o fumo
  float topo = mix(1.0, clamp(n * 1.7 - 0.12 + a.w * 0.5, 0.05, 1.0), 0.35 + 0.6 * uFeitio.w);
  float corpo = 1.0 - smoothstep(topo * 0.35, topo, y);
  return corpo * borda * mix(1.0, smoothstep(0.34, 0.66, n), uFeitio.w) * a.x;
}
void main(){
  if (gl_FrontFacing == uDeFrente) discard;
  vec3 o, d; float a, b;
  if (!raio(o, d, a, b)) discard;
  b = min(b, a + 90.0);
  float passa = 1.0, passo = (b - a) / uPassos, t = a + passo * grao(), meio = 0.0, peso = 1e-4; vec3 luz = vec3(0.0);
  float c = dot(d, uSolDir.xyz), fase = 0.55 + 0.9 * pow(max(c * 0.5 + 0.5, 0.0), 6.0);
  for (float i = 0.0; i < uPassos; i++, t += passo) {
    vec3 p = o + d * t; float n = densidade(p);
    if (n < 0.004) continue;
    float ext = n * uCor.a, fica = exp(-ext * passo);
    // o fumo faz sombra a si próprio na direção do sol
#ifdef BONITO
    float sombra = exp(-densidade(p + uSolDir.xyz * uLugar.w * 0.22) * uCor.a * uLugar.w * 0.45);
#else
    float sombra = exp(-(1.0 - (p.y - uLugar.z) / uLugar.w) * n * uCor.a * uLugar.w * 0.4);
#endif
    vec3 L = uCor.rgb * (ambienteEm(p, vec3(0.0, 0.6, 0.0)) + uSolCor.rgb * (solEm(p) * sombra * fase) + luzesNoAr(p) * 0.8);
    float k = passa * (1.0 - fica);
    luz += L * k; meio += t * k; peso += k; passa *= fica;
    if (passa < 0.015) { passa = 0.0; break; }
  }
  saida_ = comNevoa(luz, passa, meio / peso);
}`;

const FS_FOGO = `
uniform highp sampler2D uArVivo;
uniform vec4 uLugar;    // centro x, y, z, semente
uniform vec4 uChama;    // raio, altura, força, ritmo
uniform vec4 uFumo;     // densidade, altura, abertura, chama ligada
uniform vec3 uCorBase, uCorPonta, uCorFumo;
uniform vec4 uLevado;   // o ar no sítio (vento e quem passa), x, z; brilho, livre
float R(vec3 p){ return textureLod(uRuido, p, 0.0).a; }
void main(){
  if (gl_FrontFacing == uDeFrente) discard;
  vec3 o, d; float a, b;
  if (!raio(o, d, a, b)) discard;
  float raioF = uChama.x, alt = uChama.y, passa = 1.0, passo = (b - a) / uPassos, t = a + passo * grao(), tempo = uTempo * uChama.w + uLugar.w * 7.0;
  vec3 luz = vec3(0.0);
  vec2 ar = uLevado.xy;
  if (dentroDoCampo(uLugar.xz) > 0.0) ar += textureLod(uArVivo, uLugar.xz * uCampo.z, 0.0).xy * 0.5;
  for (float i = 0.0; i < uPassos; i++, t += passo) {
    vec3 p = o + d * t - uLugar.xyz; float y = p.y / alt;
    p.xz -= ar * y * y * alt * 0.22 / (1.0 + y);
    // a chama: larga em baixo, a rasgar-se para cima
    float r = length(p.xz) / raioF;
    if (y < 1.25 && uFumo.w > 0.0) {
      vec3 q = vec3(p.x, p.y * 0.42 - tempo * 0.62 * alt, p.z) / (raioF * 9.0) + uLugar.w;
      vec4 g = textureLod(uRuido, q, 0.0); vec3 q2 = q * 2.6 + 0.4 + (g.rgb - 0.5) * 0.35; float fino = R(q2);
      float n = g.a * 0.5 + fino * 0.34 + R(q2 * 2.3 + 0.2) * 0.22 - 0.03;
      // línguas: o eixo ondula cada vez mais para cima, e o ruído rasga a chama
      vec2 torce = (vec2(R(q * 1.3 + 0.2), R(q * 1.3 + 0.65)) - 0.5) * (0.2 + y * 1.9);
      r = length(p.xz / raioF + torce);
      float perfil = mix(1.0, 0.2, pow(clamp(y, 0.0, 1.0), 0.9)) * smoothstep(-0.02, 0.12, y);
      float c = clamp((perfil - r) * 1.45 + 0.14 + (n - 0.5) * (1.1 + y * 2.5) - y * y * 0.22, 0.0, 1.0) * uChama.z * (1.0 - smoothstep(0.85, 1.25, y)); // apaga-se antes do limite, sem corte
      if (c > 0.01) {
        float quente = clamp(c * (1.35 - y * 0.75), 0.0, 1.0);
        vec3 cor = mix(uCorPonta, uCorBase, smoothstep(0.05, 0.5, quente)); cor = mix(cor, vec3(1.0, 0.78, 0.36), smoothstep(0.6, 1.0, quente) * 0.75);
        float ext = c * 2.4 / raioF, k = 1.0 - exp(-ext * passo);
        luz += cor * (0.35 + 2.1 * quente * quente) * uLevado.z * k * passa;
        passa *= 1.0 - k * 0.5;
      }
    }
    // o fumo: nasce na ponta da chama, abre e desfaz-se
    if (uFumo.x > 0.0) {
      float s = (p.y - alt * 0.45 * uFumo.w) / uFumo.y;
      if (s > 0.0 && s < 1.0) {
        float largo = raioF * (0.55 + uFumo.z * s * uFumo.y / raioF * 0.5);
        // o tamanho dos novelos é o mesmo de cima a baixo: se mudasse com a altura, o movimento virava riscas
        vec3 q = vec3(p.x, p.y - tempo * 0.4 * max(alt, uFumo.y * 0.3), p.z) / (raioF * 7.0 + uFumo.z * uFumo.y * 1.6) + uLugar.w * 1.7;
        vec4 g = textureLod(uRuido, q, 0.0); vec3 q2 = q * 2.6 + 0.3 + (g.rgb - 0.5) * 0.4;
        float n = g.a * 0.5 + R(q2) * 0.34 + R(q2 * 2.5 + 0.8) * 0.2 - 0.02;
        vec2 anda = (g.rb - 0.5) * largo * 1.6 * s;
        float rr = length(p.xz + anda) / largo, f = clamp((1.0 - rr) * 1.2 + (n - 0.55) * 2.2, 0.0, 1.0) * smoothstep(0.0, 0.18, s) * (1.0 - smoothstep(0.45, 1.0, s));
        if (f > 0.01) {
          vec3 P = p + uLugar.xyz;
          float ext = f * uFumo.x / largo * 1.6, k = 1.0 - exp(-ext * passo);
          vec3 brasa = uCorBase * (exp(-s * 5.0) * 0.9 * uChama.z * uFumo.w);
          luz += (uCorFumo * (ambienteEm(P, vec3(0.0, 0.5, 0.0)) + uSolCor.rgb * solEm(P) * (0.35 + 0.4 * clamp(rr, 0.0, 1.0)) + luzesNoAr(P) * 0.25) + brasa * uCorFumo) * k * passa;
          passa *= 1.0 - k;
        }
      }
    }
    if (passa < 0.015) { passa = 0.0; break; }
  }
  if (passa > 0.998 && dot(luz, luz) < 1e-6) discard;
  saida_ = comNevoa(luz, passa, a);
}`;

// junta à imagem: escolhe, das quatro amostras vizinhas, as que estão à mesma distância (sem halos nas margens)
const JUNTAR = `
uniform highp sampler2D uVolume;
vec4 volumeEm(vec2 uv){
  vec2 tam = vec2(textureSize(uVolume, 0)), q = uv * tam - 0.5, i = floor(q), f = q - i;
  float d = distanciaEm(uv), soma = 0.0; vec4 r = vec4(0.0);
  for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) {
    vec2 s = clamp((i + vec2(x, y) + 0.5) / tam, 0.5 / tam, 1.0 - 0.5 / tam);
    float w = (x == 0 ? 1.0 - f.x : f.x) * (y == 0 ? 1.0 - f.y : f.y) + 0.02;
    w *= 1.0 / (0.02 + abs(distanciaEm(s) - d) / (0.04 * d + 0.05));
    // o grão do salto inicial alisa-se com as quatro vizinhas de cada uma
    vec2 t = 0.75 / tam;
    r += w * 0.25 * (textureLod(uVolume, s + vec2(t.x, t.y), 0.0) + textureLod(uVolume, s + vec2(-t.x, t.y), 0.0) + textureLod(uVolume, s + vec2(t.x, -t.y), 0.0) + textureLod(uVolume, s - t, 0.0));
    soma += w;
  }
  return r / soma;
}
`;
const CABECA =
  "#version 300 es\nprecision highp float;\nprecision highp sampler2D;\nin vec2 vUv;\nout vec4 saida_;\n";
const FS_HDR = CABECA + PROFUNDIDADE + JUNTAR + "void main(){ saida_ = volumeEm(vUv); }";
const FS_SIMPLES =
  CABECA +
  PROFUNDIDADE +
  JUNTAR +
  `uniform sampler2D uCena;
void main(){ vec4 c = texture(uCena, vUv), v = volumeEm(vUv); c.rgb = pow(clamp(pow(c.rgb, vec3(2.2)) * v.a + v.rgb, 0.0, 1.0), vec3(1.0 / 2.2)); saida_ = vec4(c.rgb + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0, 1.0); }`;

const NO_ESPELHO = "#define ESPELHO\n";
/** Uma variante de um programa: o «#version» tem de ficar na primeira linha. */
const comDefinicao = (codigo, definicao) => codigo.replace("\n", "\n" + definicao);
const PASSOS_NO_ESPELHO = 0.6; // a água mexe a imagem: menos passos não se notam

const QUALIDADE = {
  baixa: [2, 9, false],
  normal: [1, 16, false],
  alta: [1, 24, true],
  ultra: [1, 34, true],
}; // metades, passos, sombra própria

export class Volumes {
  constructor(render) {
    this.render = render;
    this.gl = render.gl;
    this.lista = new Set();
    this._p = {};
    this._alvo = null;
    this._alvoEspelho = null;
    this._copia = null;
    this._vao = null;
  }
  /** Junta um volume: { tipo: "nevoa" | "fogo", min, max, visivel, u: { nome: valor } }. Tira-o com volumes.lista.delete(v). */
  juntar(v) {
    v.grupoVisual = this.render._grupoVisual;
    this.lista.add(v);
    return v;
  }
  tirar(v) {
    this.lista.delete(v);
    if (!this.lista.size) this.apagar();
  }
  /** Há alguma coisa para desenhar neste fotograma? */
  get ha() {
    const r = this.render;
    if (!this.lista.size || r._modo || r.transparente || r.mostrar === "normais" || !r._hdrPossivel)
      return false;
    const planos = r._planosDe(r._vp, (this._planos ||= new Float32Array(24)));
    this._ver = [];
    for (const v of this.lista)
      if (v.visivel !== false && !r._naoSeVe(v) && naVista(planos, v)) this._ver.push(v);
    return this._ver.length > 0;
  }
  apagar() {
    const gl = this.gl;
    for (const p of Object.values(this._p)) gl.deleteProgram(p.p);
    this._p = {};
    this.apagarTelas();
    if (this._vao) {
      gl.deleteVertexArray(this._vao);
      this._vao = null;
    }
  }
  apagarTelas() {
    const gl = this.gl;
    for (const alvo of [this._alvo, this._alvoEspelho, this._copia])
      if (alvo) {
        gl.deleteFramebuffer(alvo.f);
        gl.deleteTexture(alvo.t);
      }
    this._alvo = this._alvoEspelho = this._copia = null;
  }
  /** Uma imagem de trabalho deste tamanho. velha: a que lá estava, que serve se for igual. */
  _tela(velha, l, a, formato = this.gl.RGBA16F) {
    const gl = this.gl;
    if (velha?.l === l && velha.a === a) return velha;
    if (velha) {
      gl.deleteFramebuffer(velha.f);
      gl.deleteTexture(velha.t);
    }
    const t = gl.createTexture();
    const f = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, formato, l, a);
    for (const q of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, q, gl.LINEAR);
    for (const q of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, q, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, f, l, a };
  }
  _ler(p, nome, unidade, t, alvo = this.gl.TEXTURE_2D) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unidade);
    gl.bindTexture(alvo, t);
    gl.uniform1i(p.u(nome), unidade);
  }

  /**
   * O fumo e o fogo no reflexo da água.
   * @param {object} e O espelho do desenho: { l, a, t, fundo, fboCor, vista, proj, planos, hdr }.
   * @param {Float32Array} vp A vista espelhada com a projeção normal.
   * @param {number} agua A altura da água.
   * @returns {boolean} true se desenhou: as unidades de textura 0 a 3 ficaram mexidas.
   */
  noEspelho(e, vp, agua) {
    if (!this.lista.size || !this.render._hdrPossivel) return false;
    const gl = this.gl;
    const { pos } = this.render.camara;
    const ver = [];
    for (const v of this.lista) {
      if (v.visivel === false || this.render._naoSeVe(v) || v.max[1] <= agua) continue;
      // o que está debaixo de água não entra no reflexo: a caixa começa à superfície
      const acima = { ...v, min: [v.min[0], Math.max(v.min[1], agua), v.min[2]] };
      if (naVista(e.planos, acima)) ver.push(acima);
    }
    if (!ver.length) return false;
    const olhar = {
      largura: e.l,
      altura: e.a,
      vp,
      vista: e.vista,
      pos: [pos[0], 2 * agua - pos[1], pos[2]],
      ver,
      proj: e.proj,
    };
    gl.frontFace(gl.CW); // o espelho troca o lado das faces
    this.marchar(e.fundo, olhar);
    gl.frontFace(gl.CCW);
    if (!e.hdr) {
      // em cores de ecrã a conta precisa de ler a imagem: lê de uma cópia
      this._copia = this._tela(this._copia, e.l, e.a, gl.RGBA8);
      gl.bindFramebuffer(gl.FRAMEBUFFER, e.fboCor);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this._copia.t);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, e.l, e.a);
    }
    this.juntarA(e.fboCor, e.fundo, e.hdr ? null : this._copia.t, olhar);
    gl.enable(gl.DEPTH_TEST); // a cena desenha-se a seguir
    return true;
  }

  /** Desenha os volumes numa imagem à parte. fundo: a profundidade da cena, em textura. olhar: o do reflexo (ver noEspelho). */
  marchar(fundo, olhar = null) {
    const gl = this.gl;
    const r = this.render;
    const [metades, todos, bonito] = QUALIDADE[r.qualidade] ?? QUALIDADE.normal;
    const L = olhar?.largura ?? r.largura;
    const A = olhar?.altura ?? r.altura;
    const passos = olhar ? Math.ceil(todos * PASSOS_NO_ESPELHO) : todos;
    const qual = olhar ? "_alvoEspelho" : "_alvo";
    const l = Math.max(1, L >> metades);
    const a = Math.max(1, A >> metades);
    const alvo = (this[qual] = this._tela(this[qual], l, a));
    const c = r.camara;
    const longe = r._longeLigado;
    const luzes = r._luzesUsadas.length > 0;
    r._criarRuido();
    this._vao ||= gl.createVertexArray();
    gl.bindVertexArray(this._vao);
    for (let i = 0; i < 4; i++) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, alvo.f);
    gl.viewport(0, 0, l, a);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.SRC_ALPHA, gl.ZERO, gl.SRC_ALPHA); // de trás para a frente: luz + o que passa
    const P = olhar?.pos ?? c.pos;
    const V = olhar?.vista ?? r._vista;
    const dist = (v) =>
      Math.max(v.min[0] - P[0], P[0] - v.max[0], 0) ** 2 +
      Math.max(v.min[1] - P[1], P[1] - v.max[1], 0) ** 2 +
      Math.max(v.min[2] - P[2], P[2] - v.max[2], 0) ** 2;
    for (const v of (olhar?.ver ?? this._ver)
      .map((v) => [dist(v), v])
      .sort((x, y) => y[0] - x[0])
      .map((x) => x[1])) {
      const nome =
        v.tipo + (longe ? "L" : "") + (luzes ? "Z" : "") + (bonito ? "B" : "") + (olhar ? "E" : "");
      const p = (this._p[nome] ||= programa(
        gl,
        VS,
        `#version 300 es\n${olhar ? NO_ESPELHO : ""}#define LEVE\n${longe ? "#define LONGE\n" : ""}${luzes ? "#define LUZES\n" : ""}${bonito ? "#define BONITO\n" : ""}#define uDeFrente true\n` +
          FS_LUZ +
          COMUM +
          (v.tipo === "fogo" ? FS_FOGO : FS_NEVOA),
        "volume: " + v.tipo,
      ));
      gl.useProgram(p.p);
      const bloco = gl.getUniformBlockIndex(p.p, "Frame");
      if (bloco !== gl.INVALID_INDEX) gl.uniformBlockBinding(p.p, bloco, 0);
      this._ler(p, "uFundo", 0, fundo);
      this._ler(p, "uMapaSol", 1, r._mapaSol.t);
      if (longe) this._ler(p, "uMapaSolLonge", 2, r._mapaLonge.t);
      else gl.uniform1i(p.u("uMapaSolLonge"), 14);
      gl.uniform1i(p.u("uMapaFoco0"), 14);
      gl.uniform1i(p.u("uMapaPonto"), 14);
      gl.uniform1i(p.u("uSondas"), 15);
      this._ler(p, "uRuido", 13, r._ruido, gl.TEXTURE_3D);
      const campo = r.campo;
      const t = campo?.ligado ? (v.tipo === "fogo" ? campo.ar.t : campo.arrasto.t) : null;
      this._ler(p, v.tipo === "fogo" ? "uArVivo" : "uArrasto", 3, t ?? r.branco.t);
      gl.uniform4fv(p.u("uCampo"), t ? campo.lugar : [0, 0, 0, 0]);
      gl.uniformMatrix4fv(p.u("uVPv"), false, olhar?.vp ?? r._vp);
      if (olhar) gl.uniformMatrix4fv(p.u("uProjEspelho"), false, olhar.proj);
      gl.uniform3fv(p.u("uMin"), v.min);
      gl.uniform3fv(p.u("uMax"), v.max);
      gl.uniform3f(p.u("uFrente"), -V[2], -V[6], -V[10]);
      gl.uniform2f(p.u("uTam"), 1 / l, 1 / a);
      gl.uniform1f(p.u("uPassos"), v.tipo === "fogo" ? Math.round(passos * 1.25) : passos);
      gl.uniform1f(p.u("uOrto"), c.ortografica ? 1 : 0);
      gl.uniform4f(p.u("uProj"), r._proj[0], r._proj[5], c.perto, c.longe);
      for (const n in v.u) {
        const x = v.u[n];
        x.length === 2
          ? gl.uniform2fv(p.u(n), x)
          : x.length === 3
            ? gl.uniform3fv(p.u(n), x)
            : gl.uniform4fv(p.u(n), x);
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 14);
      r.estatisticas.chamadas++;
    }
    gl.disable(gl.BLEND);
    return alvo;
  }
  /** Junta-os à imagem. cena: null em HDR (soma-se ao que o destino já tem), ou a textura da imagem em cores de ecrã. */
  juntarA(destino, fundo, cena = null, olhar = null) {
    const gl = this.gl;
    const r = this.render;
    const c = r.camara;
    const codigo = cena ? FS_SIMPLES : FS_HDR;
    const p = (this._p[(cena ? "simples" : "hdr") + (olhar ? "E" : "")] ||= programa(
      gl,
      VS_ECRA,
      olhar ? comDefinicao(codigo, NO_ESPELHO) : codigo,
      "juntar volumes",
    ));
    gl.bindVertexArray(this._vao);
    gl.bindFramebuffer(gl.FRAMEBUFFER, destino);
    gl.viewport(0, 0, olhar?.largura ?? r.largura, olhar?.altura ?? r.altura);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(p.p);
    if (olhar) gl.uniformMatrix4fv(p.u("uProjEspelho"), false, olhar.proj);
    this._ler(p, "uFundo", 0, fundo);
    this._ler(p, "uVolume", 1, (olhar ? this._alvoEspelho : this._alvo).t);
    if (cena) this._ler(p, "uCena", 2, cena);
    gl.uniform4f(p.u("uProj"), r._proj[0], r._proj[5], c.perto, c.longe);
    gl.uniform1f(p.u("uOrto"), c.ortografica ? 1 : 0);
    if (!cena) {
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.ONE, gl.SRC_ALPHA, gl.ZERO, gl.ONE);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
    for (const i of [2, 1, 0]) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.bindVertexArray(null);
  }
}

function naVista(planos, v) {
  for (let i = 0; i < 24; i += 4) {
    const [a, b, c] = [planos[i], planos[i + 1], planos[i + 2]];
    if (
      a * (a > 0 ? v.max[0] : v.min[0]) +
        b * (b > 0 ? v.max[1] : v.min[1]) +
        c * (c > 0 ? v.max[2] : v.min[2]) +
        planos[i + 3] <
      0
    )
      return false;
  }
  return true;
}
