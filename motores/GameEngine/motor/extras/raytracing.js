// Raytracing em WebGL2, para cenas de demonstração, fundos de menu e imagens bonitas.
// Faz «path tracing» progressivo: cada fotograma junta um raio por píxel, e a imagem limpa enquanto a
// câmara estiver parada. É independente do desenho 2D/3D e da física (usa o seu próprio canvas).
// Não serve para o jogo em si: sem placa gráfica razoável é lento.
import { programa, textura, VS_ECRA } from "../gl/gl.js";
import { corLinear } from "../core/mat.js";

const MAX_ESFERAS = 32;
const MAX_CAIXAS = 16;
const TIPOS = { fosco: 0, metal: 1, vidro: 2, luz: 3 };

const COMUM = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
uniform vec2 uRes;
uniform uint uFotograma;
uniform vec3 uOlho, uDirX, uDirY, uDirZ;
uniform vec2 uLente;          // raio da abertura, distância de foco
uniform sampler2D uAnterior;
uniform float uPeso;
uniform float uTempo;
uniform bool uCodificado;     // aparelhos sem texturas decimais
uniform vec3 uCeuCima, uCeuBaixo;
uniform vec3 uSolDir, uSolCor;
out vec4 saida_;

uint acaso_;
float rnd(){
  acaso_ = acaso_ * 747796405u + 2891336453u;
  uint w = ((acaso_ >> ((acaso_ >> 28u) + 4u)) ^ acaso_) * 277803737u;
  return float((w >> 22u) ^ w) / 4294967296.0;
}
vec3 naEsfera(){
  float z = rnd() * 2.0 - 1.0, a = rnd() * 6.2831853, r = sqrt(max(0.0, 1.0 - z * z));
  return vec3(r * cos(a), r * sin(a), z);
}
vec3 ceu(vec3 d, bool comSol){
  vec3 c = mix(uCeuBaixo, uCeuCima, pow(clamp(d.y * 0.9 + 0.1, 0.0, 1.0), 0.6));
  if (comSol) c += uSolCor * (smoothstep(0.9993, 0.9997, dot(d, uSolDir)) * 12.0);
  return c;
}
// raio da câmara com desfoque de profundidade
void raioCamara(out vec3 o, out vec3 d){
  vec2 p = (gl_FragCoord.xy + vec2(rnd(), rnd()) - 0.5) / uRes * 2.0 - 1.0;
  vec3 dir = uDirZ + uDirX * p.x + uDirY * p.y;
  o = uOlho;
  if (uLente.x > 0.0) {
    vec3 alvo = uOlho + dir * uLente.y;
    float a = rnd() * 6.2831853, r = sqrt(rnd()) * uLente.x;
    o += normalize(uDirX) * cos(a) * r + normalize(uDirY) * sin(a) * r;
    dir = alvo - o;
  }
  d = normalize(dir);
}
void semearPixel(){ acaso_ = uint(gl_FragCoord.x) * 1973u + uint(gl_FragCoord.y) * 9277u + uFotograma * 26699u; rnd(); }
void acumular(vec3 c){
  c = min(c, vec3(24.0));
  vec3 a = texture(uAnterior, vUv).rgb;
  if (uCodificado) { a = a * a * 8.0; saida_ = vec4(sqrt(clamp(mix(a, c, uPeso) / 8.0, 0.0, 1.0)), 1.0); return; }
  saida_ = vec4(mix(a, c, uPeso), 1.0);
}
`;

const FS_OBJETOS = `${COMUM}
uniform int uRessaltos, uNEsferas, uNCaixas;
uniform vec4 uEsf[${MAX_ESFERAS}], uEsfCor[${MAX_ESFERAS}], uEsfMais[${MAX_ESFERAS}];
uniform vec4 uCxPos[${MAX_CAIXAS}], uCxMeio[${MAX_CAIXAS}], uCxCor[${MAX_CAIXAS}], uCxMais[${MAX_CAIXAS}];
uniform vec4 uChao;           // altura, tamanho do xadrez, ligado, tipo
uniform vec3 uChaoCor, uChaoCor2;
uniform float uChaoRug;

struct Toque { float t; vec3 n; vec3 cor; int tipo; float rug; float ior; float emi; bool dentro; };

bool procurar(vec3 o, vec3 d, inout Toque q){
  bool houve = false;
  for (int i = 0; i < uNEsferas; i++) {
    vec3 oc = o - uEsf[i].xyz;
    float b = dot(oc, d), r = uEsf[i].w;
    float h = b * b - dot(oc, oc) + r * r;
    if (h <= 0.0) continue;
    h = sqrt(h);
    float t = -b - h;
    bool dentro = false;
    if (t < 0.001) { t = -b + h; dentro = true; }
    if (t < 0.001 || t >= q.t) continue;
    vec3 n = (oc + d * t) / r;
    q = Toque(t, dentro ? -n : n, uEsfCor[i].rgb, int(uEsfCor[i].w), uEsfMais[i].x, uEsfMais[i].y, uEsfMais[i].z, dentro);
    houve = true;
  }
  for (int i = 0; i < uNCaixas; i++) {
    float c = cos(uCxPos[i].w), s = sin(uCxPos[i].w);
    vec3 p = o - uCxPos[i].xyz;
    vec3 lo = vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
    vec3 ld = vec3(c * d.x - s * d.z, d.y, s * d.x + c * d.z);
    vec3 inv = 1.0 / ld;
    vec3 a = (-uCxMeio[i].xyz - lo) * inv, b = (uCxMeio[i].xyz - lo) * inv;
    vec3 mn = min(a, b), mx = max(a, b);
    float perto = max(max(mn.x, mn.y), mn.z), longe = min(min(mx.x, mx.y), mx.z);
    if (perto > longe || longe < 0.001) continue;
    bool dentro = perto < 0.001;
    float t = dentro ? longe : perto;
    if (t >= q.t) continue;
    vec3 eixo = dentro ? step(mx, vec3(t)) : step(vec3(t), mn);
    vec3 nl = -sign(ld) * eixo;
    vec3 n = normalize(vec3(c * nl.x + s * nl.z, nl.y, -s * nl.x + c * nl.z));
    q = Toque(t, n, uCxCor[i].rgb, int(uCxMeio[i].w), uCxCor[i].w, uCxMais[i].x, uCxMais[i].y, dentro);
    houve = true;
  }
  if (uChao.z > 0.5 && abs(d.y) > 1e-5) {
    float t = (uChao.x - o.y) / d.y;
    if (t > 0.001 && t < q.t) {
      vec3 p = o + d * t;
      float casa = mod(floor(p.x / uChao.y) + floor(p.z / uChao.y), 2.0);
      q = Toque(t, vec3(0.0, -sign(d.y), 0.0), mix(uChaoCor, uChaoCor2, casa), int(uChao.w), uChaoRug, 1.0, 0.0, false);
      houve = true;
    }
  }
  return houve;
}

void main(){
  semearPixel();
  vec3 o, d;
  raioCamara(o, d);
  vec3 luz = vec3(0.0), peso = vec3(1.0);
  bool nitido = true;   // o disco do sol só entra por raios da câmara, espelhos e vidro
  for (int r = 0; r < uRessaltos; r++) {
    Toque q;
    q.t = 1e9;
    if (!procurar(o, d, q)) { luz += peso * ceu(d, nitido); break; }
    vec3 p = o + d * q.t;
    if (q.tipo == 3) { luz += peso * q.cor * q.emi; break; }
    if (q.tipo == 0) {
      peso *= q.cor;
      o = p + q.n * 0.001;
      vec3 sd = normalize(uSolDir + naEsfera() * 0.03);
      float k = dot(q.n, sd);
      if (k > 0.0 && dot(uSolCor, uSolCor) > 0.0) {
        Toque s;
        s.t = 1e9;
        if (!procurar(o, sd, s)) luz += peso * uSolCor * k;
      }
      d = normalize(q.n + naEsfera());
      nitido = false;
    } else if (q.tipo == 1) {
      vec3 e = normalize(reflect(d, q.n) + naEsfera() * q.rug);
      if (dot(e, q.n) <= 0.0) break;
      // nos ângulos rasantes todos os metais refletem quase branco
      peso *= mix(q.cor, vec3(1.0), pow(1.0 - max(dot(-d, q.n), 0.0), 5.0));
      o = p + q.n * 0.001;
      d = e;
      nitido = q.rug < 0.2;
    } else {
      float eta = q.dentro ? q.ior : 1.0 / q.ior;
      float cosi = min(dot(-d, q.n), 1.0);
      float f0 = (1.0 - q.ior) / (1.0 + q.ior);
      f0 *= f0;
      float fresnel = f0 + (1.0 - f0) * pow(1.0 - cosi, 5.0);
      vec3 t = refract(d, q.n, eta);
      if (dot(t, t) < 0.5 || rnd() < fresnel) {
        d = reflect(d, q.n);
        o = p + q.n * 0.001;
      } else {
        d = normalize(t + naEsfera() * q.rug);
        o = p - q.n * 0.001;
        if (!q.dentro) peso *= q.cor;
      }
      nitido = true;
    }
    // roleta russa: os raios que já contam pouco acabam cedo, sem mudar o resultado médio
    if (r > 2) {
      float fica = clamp(max(peso.r, max(peso.g, peso.b)), 0.05, 1.0);
      if (rnd() > fica) break;
      peso /= fica;
    }
  }
  acumular(luz);
}`;

// cenas descritas por uma função de distância (fractais, formas fundidas, mundos procedurais)
const fsSdf = (codigo) => `${COMUM}
${codigo}
float marchar(vec3 o, vec3 d, float maximo){
  float t = 0.0;
  for (int i = 0; i < 128; i++) {
    float h = mapa(o + d * t);
    if (h < 0.0006 * t + 0.0002) return t;
    t += h;
    if (t > maximo) break;
  }
  return -1.0;
}
vec3 normalEm(vec3 p, float e){
  vec2 k = vec2(1.0, -1.0);
  return normalize(k.xyy * mapa(p + k.xyy * e) + k.yyx * mapa(p + k.yyx * e) + k.yxy * mapa(p + k.yxy * e) + k.xxx * mapa(p + k.xxx * e));
}
float sombraSuave(vec3 o, vec3 d){
  float r = 1.0, t = 0.02;
  for (int i = 0; i < 48; i++) {
    float h = mapa(o + d * t);
    r = min(r, 10.0 * h / t);
    t += clamp(h, 0.01, 0.4);
    if (r < 0.002 || t > 12.0) break;
  }
  return clamp(r, 0.0, 1.0);
}
float oclusao(vec3 p, vec3 n){
  float o = 0.0, k = 1.0;
  for (int i = 1; i <= 5; i++) {
    float h = 0.025 * float(i);
    o += (h - mapa(p + n * h)) * k;
    k *= 0.75;
  }
  return clamp(1.0 - 4.0 * o, 0.0, 1.0);
}
vec3 pintar(vec3 p, vec3 n, vec3 d){
  vec3 base = corDe(p);
  float ao = oclusao(p, n);
  float sol = max(dot(n, uSolDir), 0.0);
  if (sol > 0.0) sol *= sombraSuave(p + n * 0.003, uSolDir);
  vec3 c = base * (uSolCor * sol + ceu(n, false) * (0.5 + 0.5 * n.y) * 0.6 * ao + uCeuBaixo * 0.08 * ao);
  return c + uSolCor * pow(max(dot(reflect(d, n), uSolDir), 0.0), 40.0) * 0.25 * sol;
}
void main(){
  semearPixel();
  vec3 o, d;
  raioCamara(o, d);
  float t = marchar(o, d, 40.0);
  vec3 c = ceu(d, true);
  if (t >= 0.0) {
    vec3 p = o + d * t, n = normalEm(p, 0.0004 * t + 0.0002);
    c = pintar(p, n, d);
    float k = reflexo(p);
    if (k > 0.0) {
      vec3 r = reflect(d, n), q = p + n * 0.004;
      float t2 = marchar(q, r, 20.0);
      vec3 c2 = t2 >= 0.0 ? pintar(q + r * t2, normalEm(q + r * t2, 0.002), r) : ceu(r, true);
      c = mix(c, c2, k * (0.4 + 0.6 * pow(1.0 - max(dot(-d, n), 0.0), 4.0)));
    }
    c = mix(c, ceu(d, false), smoothstep(18.0, 40.0, t));
  }
  acumular(c);
}`;

const FS_ECRA_FINAL = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uImagem;
uniform float uExposicao;
uniform bool uCodificado;
out vec4 saida_;
void main(){
  vec3 c = texture(uImagem, vUv).rgb;
  if (uCodificado) c = c * c * 8.0;
  c *= uExposicao;
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);   // curva de filme (ACES aproximado)
  saida_ = vec4(pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`;

/**
 * const rt = new Raytracer(canvas, { escala: 0.6 });
 * rt.cena({
 *   esferas: [{ pos: [0, 1, 0], raio: 1, cor: "#fff", tipo: "vidro" }],   // fosco | metal | vidro | luz
 *   caixas:  [{ pos: [2, .5, 0], tamanho: [1, 1, 1], rodar: 0.4, tipo: "metal", rugosidade: 0.1 }],
 *   chao: { y: 0, cor: "#ddd", cor2: "#333", casa: 1, tipo: "fosco" },     // ou null
 *   ceu: { cima: "#5b8dd9", baixo: "#dfe6ee", forca: 1 },
 *   sol: { direcao: [0.5, 0.8, 0.3], cor: "#fff1dc", intensidade: 2 },     // ou null
 *   camara: { alvo: [0, 1, 0], distancia: 6, azimute: 0.4, elevacao: 0.25, fov: 45, abertura: 0.05 },
 *   exposicao: 1,
 * });
 * rt.controlos();  rt.iniciar();
 * Cena por função de distância: rt.cena({ sdf: "float mapa(vec3 p){...} vec3 corDe(vec3 p){...} float reflexo(vec3 p){...}", ... })
 * Esferas: luz tem «intensidade»; vidro tem «indice» (1.5). Limites: 32 esferas e 16 caixas.
 */
export class Raytracer {
  constructor(canvas, { escala = 0.6, maxAmostras = 500, ressaltos = 6, automatico = true } = {}) {
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
    });
    if (!gl) throw new Error("este aparelho não tem WebGL2");
    this.gl = gl;
    this.canvas = canvas;
    /** Fração da resolução do ecrã que é calculada: o principal botão de desempenho. */
    this.escala = escala;
    this.automatico = automatico;
    this.ressaltos = ressaltos;
    this.decimal = !!gl.getExtension("EXT_color_buffer_float");
    this.maxAmostras = this.decimal ? maxAmostras : 32;
    this.amostras = 0;
    this.camara = {
      alvo: [0, 1, 0],
      distancia: 6,
      azimute: 0.5,
      elevacao: 0.25,
      fov: 45,
      abertura: 0,
      foco: null,
    };
    this.estatisticas = { fps: 0, largura: 0, altura: 0 };
    this._fotograma = 0;
    this._programas = new Map();
    this._ecra = programa(gl, VS_ECRA, FS_ECRA_FINAL, "raytracing: ecrã");
    this._alvos = [];
    this._cena = null;
    this._ajustes = this._janelas = this._lentas = 0;
  }

  /** A câmara ou a cena mudaram: recomeça a imagem. */
  mudou() {
    this.amostras = 0;
  }

  cena(c) {
    const gl = this.gl;
    if ((c.esferas?.length ?? 0) > MAX_ESFERAS) throw new Error(`no máximo ${MAX_ESFERAS} esferas`);
    if ((c.caixas?.length ?? 0) > MAX_CAIXAS) throw new Error(`no máximo ${MAX_CAIXAS} caixas`);
    const chave = c.sdf ?? "";
    let p = this._programas.get(chave);
    if (!p)
      this._programas.set(
        chave,
        (p = programa(gl, VS_ECRA, c.sdf ? fsSdf(c.sdf) : FS_OBJETOS, "raytracing")),
      );
    this._cena = c;
    this._prog = p;
    this.camara = {
      alvo: [0, 1, 0],
      distancia: 6,
      azimute: 0.5,
      elevacao: 0.25,
      fov: 45,
      abertura: 0,
      foco: null,
      ...structuredClone(c.camara ?? {}),
    };
    gl.useProgram(p.p);
    const linear = (cor, f = 1) => corLinear(cor).map((v) => v * f);
    const ceu = { cima: "#5b8dd9", baixo: "#dfe6ee", forca: 1, ...c.ceu };
    gl.uniform3fv(p.u("uCeuCima"), linear(ceu.cima, ceu.forca));
    gl.uniform3fv(p.u("uCeuBaixo"), linear(ceu.baixo, ceu.forca));
    const sol =
      c.sol === null
        ? null
        : { direcao: [0.5, 0.8, 0.3], cor: "#fff1dc", intensidade: 2, ...c.sol };
    const d = sol?.direcao ?? [0, 1, 0];
    const l = Math.hypot(...d) || 1;
    gl.uniform3f(p.u("uSolDir"), d[0] / l, d[1] / l, d[2] / l);
    gl.uniform3fv(p.u("uSolCor"), sol ? linear(sol.cor, sol.intensidade) : [0, 0, 0]);
    gl.uniform1i(p.u("uAnterior"), 0);
    if (!c.sdf) this._objetos(c);
    this.mudou();
    this._ajustes = this._janelas = this._lentas = 0;
    return this;
  }

  _objetos(c) {
    const gl = this.gl;
    const p = this._prog;
    const tipo = (o) => {
      const t = TIPOS[o.tipo ?? "fosco"];
      if (t === undefined) throw new Error(`tipo de material desconhecido: ${o.tipo}`);
      return t;
    };
    const esferas = c.esferas ?? [];
    const caixas = c.caixas ?? [];
    const e = new Float32Array(MAX_ESFERAS * 4);
    const ec = new Float32Array(MAX_ESFERAS * 4);
    const em = new Float32Array(MAX_ESFERAS * 4);
    esferas.forEach((s, i) => {
      e.set([...s.pos, s.raio ?? 1], i * 4);
      ec.set([...corLinear(s.cor ?? "#ffffff"), tipo(s)], i * 4);
      em.set([s.rugosidade ?? 0, s.indice ?? 1.5, s.intensidade ?? 5, 0], i * 4);
    });
    const cp = new Float32Array(MAX_CAIXAS * 4);
    const cm = new Float32Array(MAX_CAIXAS * 4);
    const cc = new Float32Array(MAX_CAIXAS * 4);
    const cx = new Float32Array(MAX_CAIXAS * 4);
    caixas.forEach((b, i) => {
      const t = b.tamanho ?? [1, 1, 1];
      cp.set([...b.pos, b.rodar ?? 0], i * 4);
      cm.set([t[0] / 2, t[1] / 2, t[2] / 2, tipo(b)], i * 4);
      cc.set([...corLinear(b.cor ?? "#ffffff"), b.rugosidade ?? 0], i * 4);
      cx.set([b.indice ?? 1.5, b.intensidade ?? 5, 0, 0], i * 4);
    });
    gl.uniform4fv(p.u("uEsf"), e);
    gl.uniform4fv(p.u("uEsfCor"), ec);
    gl.uniform4fv(p.u("uEsfMais"), em);
    gl.uniform4fv(p.u("uCxPos"), cp);
    gl.uniform4fv(p.u("uCxMeio"), cm);
    gl.uniform4fv(p.u("uCxCor"), cc);
    gl.uniform4fv(p.u("uCxMais"), cx);
    gl.uniform1i(p.u("uNEsferas"), esferas.length);
    gl.uniform1i(p.u("uNCaixas"), caixas.length);
    const chao =
      c.chao === null
        ? null
        : {
            y: 0,
            cor: "#c9c9c9",
            cor2: "#5a5a5a",
            casa: 1,
            tipo: "fosco",
            rugosidade: 0,
            ...c.chao,
          };
    gl.uniform4f(p.u("uChao"), chao?.y ?? 0, chao?.casa ?? 1, chao ? 1 : 0, chao ? tipo(chao) : 0);
    if (chao) {
      gl.uniform3fv(p.u("uChaoCor"), corLinear(chao.cor));
      gl.uniform3fv(p.u("uChaoCor2"), corLinear(chao.cor2));
      gl.uniform1f(p.u("uChaoRug"), chao.rugosidade);
    }
  }

  /** Arrastar roda à volta do alvo; roda do rato ou dois dedos aproximam. */
  controlos() {
    const el = this.canvas;
    const dedos = new Map();
    const cam = () => this.camara;
    const aproximar = (k) => {
      cam().distancia = Math.max(1, Math.min(30, cam().distancia * k));
      this.mudou();
    };
    const afastamento = () => {
      const [a, b] = [...dedos.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    el.style.touchAction = "none";
    el.addEventListener("pointerdown", (e) => {
      dedos.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try {
        el.setPointerCapture(e.pointerId);
      } catch {}
    });
    el.addEventListener("pointermove", (e) => {
      const d = dedos.get(e.pointerId);
      if (!d) return;
      const antes = dedos.size === 2 ? afastamento() : 0;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      d.x = e.clientX;
      d.y = e.clientY;
      if (dedos.size === 2) aproximar(antes / Math.max(1, afastamento()));
      else if (dx || dy) {
        cam().azimute -= dx * 0.006;
        cam().elevacao = Math.max(-0.05, Math.min(1.45, cam().elevacao + dy * 0.006));
        this.mudou();
      }
    });
    const larga = (e) => dedos.delete(e.pointerId);
    el.addEventListener("pointerup", larga);
    el.addEventListener("pointercancel", larga);
    el.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        aproximar(e.deltaY > 0 ? 1.1 : 0.9);
      },
      { passive: false },
    );
    return this;
  }

  _preparar() {
    const gl = this.gl;
    const c = this.canvas;
    const W = Math.max(1, Math.round(c.clientWidth));
    const H = Math.max(1, Math.round(c.clientHeight));
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
    }
    const w = Math.max(16, Math.round(W * this.escala));
    const h = Math.max(16, Math.round(H * this.escala));
    if (this.estatisticas.largura === w && this.estatisticas.altura === h) return;
    this.estatisticas.largura = w;
    this.estatisticas.altura = h;
    for (const a of this._alvos) {
      gl.deleteTexture(a.t);
      gl.deleteFramebuffer(a.fbo);
    }
    this._alvos = [0, 1].map(() => {
      const t = textura(gl, null, {
        largura: w,
        altura: h,
        formato: this.decimal ? gl.RGBA16F : gl.RGBA8,
      }).t;
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      return { t, fbo };
    });
    this.mudou();
  }

  /** Um fotograma: junta mais uma amostra (até ao máximo) e mostra a imagem. */
  desenhar(tempo = 0) {
    if (!this._cena) return;
    this._preparar();
    const gl = this.gl;
    const p = this._prog;
    const { largura: w, altura: h } = this.estatisticas;
    gl.activeTexture(gl.TEXTURE0);
    if (this.amostras < this.maxAmostras) {
      const cam = this.camara;
      const ce = Math.cos(cam.elevacao);
      const olho = [
        cam.alvo[0] + Math.sin(cam.azimute) * ce * cam.distancia,
        cam.alvo[1] + Math.sin(cam.elevacao) * cam.distancia,
        cam.alvo[2] + Math.cos(cam.azimute) * ce * cam.distancia,
      ];
      const z = cam.alvo.map((v, i) => (v - olho[i]) / cam.distancia);
      let x = [-z[2], 0, z[0]];
      const l = Math.hypot(...x) || 1;
      x = x.map((v) => v / l);
      const y = [x[1] * z[2] - x[2] * z[1], x[2] * z[0] - x[0] * z[2], x[0] * z[1] - x[1] * z[0]];
      const tg = Math.tan((cam.fov * Math.PI) / 360);
      const aspeto = w / h;
      const [lido, escrito] = this._alvos;
      gl.bindFramebuffer(gl.FRAMEBUFFER, escrito.fbo);
      gl.viewport(0, 0, w, h);
      gl.useProgram(p.p);
      gl.bindTexture(gl.TEXTURE_2D, lido.t);
      gl.uniform2f(p.u("uRes"), w, h);
      gl.uniform1ui(p.u("uFotograma"), ++this._fotograma);
      gl.uniform3fv(p.u("uOlho"), olho);
      gl.uniform3fv(
        p.u("uDirX"),
        x.map((v) => v * tg * aspeto),
      );
      gl.uniform3fv(
        p.u("uDirY"),
        y.map((v) => v * tg),
      );
      gl.uniform3fv(p.u("uDirZ"), z);
      gl.uniform2f(p.u("uLente"), cam.abertura, cam.foco ?? cam.distancia);
      gl.uniform1f(p.u("uPeso"), 1 / (this.amostras + 1));
      gl.uniform1f(p.u("uTempo"), tempo);
      gl.uniform1i(p.u("uCodificado"), this.decimal ? 0 : 1);
      gl.uniform1i(p.u("uRessaltos"), this.ressaltos);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this._alvos.reverse();
      this.amostras++;
    }
    const f = this._ecra;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(f.p);
    gl.bindTexture(gl.TEXTURE_2D, this._alvos[0].t);
    gl.uniform1i(f.u("uImagem"), 0);
    gl.uniform1f(f.u("uExposicao"), this._cena.exposicao ?? 1);
    gl.uniform1i(f.u("uCodificado"), this.decimal ? 0 : 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Ciclo próprio. porFotograma(dt, rt) corre antes de cada desenho. Devolve this. */
  iniciar(porFotograma = null) {
    let antes = 0;
    let janela = 0;
    let n = 0;
    this._parado = false;
    const quadro = (agora) => {
      if (this._parado) return;
      requestAnimationFrame(quadro);
      const dt = antes ? Math.min(1, (agora - antes) / 1000) : 0;
      antes = agora;
      janela += dt;
      n++;
      if (janela >= 1) {
        const fps = n / janela;
        this.estatisticas.fps = Math.round(fps * 10) / 10;
        this._ajustar(fps);
        janela = 0;
        n = 0;
      }
      porFotograma?.(dt, this);
      this.desenhar(agora / 1000);
    };
    requestAnimationFrame(quadro);
    return this;
  }

  parar() {
    this._parado = true;
  }

  // aparelho lento: calcula menos píxeis (uma imagem a poucos fps não se consegue rodar).
  // O primeiro segundo não conta (a compilar os shaders) e são precisos dois segundos maus seguidos.
  _ajustar(fps) {
    if (++this._janelas < 2 || !this.automatico || this.amostras >= this.maxAmostras) return;
    this._lentas = fps < 20 ? this._lentas + 1 : 0;
    if (this._lentas < 2 || this._ajustes >= 4 || this.escala <= 0.25) return;
    this.escala = Math.max(0.25, this.escala * 0.72);
    this._ajustes++;
    this._lentas = 0;
  }
}
