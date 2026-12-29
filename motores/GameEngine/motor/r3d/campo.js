// O campo que reage: um quadrado do mundo à volta de quem joga, calculado na placa gráfica. O fumo, a água e o chão leem-no.
//   fumo:   velocidade do ar e o que foi arrastado (um boneco a passar abre caminho e faz redemoinhos)
//   agua:   altura das ondas e espuma, com as rochas e as margens a devolverem a onda
//   marcas: pegadas e rastos que ficam no chão
// Cada parte só existe enquanto alguém a usa. As texturas dão a volta (o texel é a posição no mundo, módulo o tamanho):
// quando o quadrado anda, só se limpa a tira que entra, e o resto fica no sítio sem perder nitidez.
import { programa, VS_ECRA } from "../gl/gl.js";

export const MAX_MEXE = 16;
const PASSO = 1 / 60;
const SALTOS = 64; // o quadrado anda aos saltos de 1/64 do lado
const ACIMA = 3;
const ABAIXO = 8; // metros à volta da superfície que o mapa das margens vê

const CABECA = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
uniform vec4 uCampo; // centro x, z, 1 / lado, lado
uniform vec2 uTexel; // 1 / texels, metros por texel
uniform vec4 uMexe[${MAX_MEXE}];  // x, z, raio, força
uniform vec4 uMexe2[${MAX_MEXE}]; // velocidade x, z, subida, espuma
uniform int uQuantos;
// a posição no mundo deste texel, dentro do quadrado
vec2 noMundo(vec2 uv){ return uCampo.xy + uCampo.w * (fract(uv - uCampo.xy * uCampo.z + 0.5) - 0.5); }
// 0 na borda, 1 no meio: nada passa de um lado para o outro do quadrado
float longeDaBorda(vec2 p){ vec2 d = abs(p - uCampo.xy) * uCampo.z; return smoothstep(0.5, 0.45, max(d.x, d.y)); }
`;

// ar em duas dimensões numa só passagem («Simple and Fast Fluids», Guay e outros, 2011): velocidade, densidade e rotação
const DT = 0.15;
const FS_AR =
  CABECA +
  `
uniform sampler2D uAntes;
layout(location=0) out vec4 saida_;
void main(){
  vec2 w = vec2(uTexel.x, 0.0), p = noMundo(vUv);
  vec4 c = textureLod(uAntes, vUv, 0.0);
  vec4 r = textureLod(uAntes, vUv + w.xy, 0.0), l = textureLod(uAntes, vUv - w.xy, 0.0), u = textureLod(uAntes, vUv + w.yx, 0.0), d = textureLod(uAntes, vUv - w.yx, 0.0);
  vec3 dx = (r.xyz - l.xyz) * 0.5, dy = (u.xyz - d.xyz) * 0.5;
  vec2 pressao = vec2(dx.z, dy.z);
  c.z -= ${DT} * dot(vec3(pressao, dx.x + dy.y), c.xyz);
  vec2 visc = 0.35 * (u.xy + d.xy + r.xy + l.xy - 4.0 * c.xy);
  c.xyw = textureLod(uAntes, vUv - ${DT} * c.xy * uTexel.x, 0.0).xyw;
  c.xy += ${DT} * visc - 0.2 * pressao;
  // de m/s para as unidades da conta
  float k = ${(PASSO / DT).toFixed(5)} / uTexel.y;
  for (int i = 0; i < uQuantos; i++) {
    vec2 q = p - uMexe[i].xy; float a = exp(-dot(q, q) / (uMexe[i].z * uMexe[i].z));
    if (a < 0.004) continue;
    // empurra para onde vai e abre para os lados
    vec2 alvo = (uMexe2[i].xy + q / uMexe[i].z * length(uMexe2[i].xy) * 0.7) * k;
    c.xy = mix(c.xy, alvo, a * clamp(uMexe[i].w * 0.35, 0.0, 1.0) * min(length(uMexe2[i].xy), 1.0));
  }
  c.xy *= 0.992;
  c.w = r.y - l.y - u.x + d.x;
  vec2 v = vec2(abs(u.w) - abs(d.w), abs(l.w) - abs(r.w));
  c.xy += v * (0.09 / length(v + 1e-9) * c.w);
  c = clamp(c, vec4(-10.0, -10.0, 0.5, -10.0), vec4(10.0, 10.0, 3.0, 10.0));
  c = mix(vec4(0.0, 0.0, 1.0, 0.0), c, longeDaBorda(p));
  saida_ = c;
}`;
// o que o ar leva: quanto fumo ficou (1 = como estava) e quanto cada pedaço se deslocou, em metros
const FS_ARRASTO =
  CABECA +
  `
uniform sampler2D uAntes, uAr;
layout(location=0) out vec4 saida_;
void main(){
  vec2 p = noMundo(vUv), v = textureLod(uAr, vUv, 0.0).xy * ${DT};
  vec4 a = textureLod(uAntes, vUv - v * uTexel.x, 0.0);
  a.yz -= v * uTexel.y;
  float rapido = length(v) * uTexel.y / ${PASSO.toFixed(6)};
  for (int i = 0; i < uQuantos; i++) {
    vec2 q = p - uMexe[i].xy; float raio = uMexe[i].z * 0.8;
    a.x *= 1.0 - exp(-dot(q, q) / (raio * raio)) * clamp(uMexe[i].w, 0.0, 1.0) * (0.10 + 0.12 * min(length(uMexe2[i].xy) * 0.4, 1.0));
  }
  a.x = min(1.0, a.x + max((1.0 - a.x) * 0.0035, 0.0006)); // o fumo volta a encher devagar. Pelo menos uma casa do RGBA16F: menos do que isso perde-se e nunca fecha
  a.yz *= 0.9965;
  a.w = mix(a.w, min(rapido * 0.25, 1.0), 0.06);
  a.yz = clamp(a.yz, vec2(-6.0), vec2(6.0));
  saida_ = mix(vec4(1.0, 0.0, 0.0, 0.0), a, longeDaBorda(p));
}`;
const MARGENS = `
uniform sampler2D uTopo;
uniform vec4 uTopoLugar; // centro x, z quando foi desenhado, 1 / lado, ligado
// quantos metros de água há aqui. Negativo: uma rocha ou a margem
float fundura(vec2 p){
  if (uTopoLugar.w < 0.5) return 5.0;
  vec2 q = (p - uTopoLugar.xy) * uTopoLugar.z + 0.5;
  if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return 5.0;
  // quatro alturas misturadas à mão: uma textura de profundidade não se filtra sozinha
  vec2 n = vec2(textureSize(uTopo, 0)), t = q * n - 0.5, i = floor(t), f = t - i; ivec2 a = ivec2(i), m = ivec2(n) - 1;
#define TOPO(X, Y) texelFetch(uTopo, clamp(a + ivec2(X, Y), ivec2(0), m), 0).r
  float h = mix(mix(TOPO(0, 0), TOPO(1, 0), f.x), mix(TOPO(0, 1), TOPO(1, 1), f.x), f.y);
  return h * ${(ACIMA + ABAIXO).toFixed(1)} - ${ACIMA.toFixed(1)};
}
`;
// equação das ondas: x altura (m), y velocidade (m/s), z espuma
const FS_ONDA =
  CABECA +
  MARGENS +
  `
uniform sampler2D uAntes;
uniform float uSemente;
layout(location=0) out vec4 saida_;
float viz(vec2 uv, vec2 passo, float eu){ return fundura(noMundo(uv + passo)) < 0.0 ? eu : textureLod(uAntes, uv + passo, 0.0).x; }
void main(){
  vec2 p = noMundo(vUv), t = vec2(uTexel.x, 0.0);
  vec4 c = textureLod(uAntes, vUv, 0.0);
  float fundo = fundura(p);
  if (fundo < 0.0) { saida_ = vec4(0.0); return; }
  float soma = viz(vUv, t.xy, c.x) + viz(vUv, -t.xy, c.x) + viz(vUv, t.yx, c.x) + viz(vUv, -t.yx, c.x);
  // em água baixa a onda anda mais devagar: c = raiz(g h), com um teto que mantém a conta estável
  float vel = min(sqrt(9.8 * max(fundo, 0.03)), min(2.6, 0.62 * uTexel.y / ${PASSO.toFixed(6)})), k = vel / uTexel.y;
  c.y += ${PASSO.toFixed(6)} * k * k * (soma - 4.0 * c.x);
  for (int i = 0; i < uQuantos; i++) {
    vec2 q = p - uMexe[i].xy; float raio = uMexe[i].z, a = exp(-dot(q, q) / (raio * raio) * 1.6);
    if (a < 0.004) continue;
    float v = length(uMexe2[i].xy);
    c.y += a * uMexe[i].w * (dot(q / raio, uMexe2[i].xy) * 0.42 + uMexe2[i].z * 0.16);
    c.z += a * uMexe2[i].w * (smoothstep(0.4, 3.0, v) * 0.09 + min(abs(uMexe2[i].z), 6.0) * 0.02);
  }
  c.y *= 0.991;
  c.x = (c.x + ${PASSO.toFixed(6)} * c.y) * 0.999;
  c.z = min(c.z + max(abs(c.y) - 0.45, 0.0) * 0.02, 1.4);
  // a espuma espalha-se um pouco e desfaz-se
  float e = (textureLod(uAntes, vUv + t.xy, 0.0).z + textureLod(uAntes, vUv - t.xy, 0.0).z + textureLod(uAntes, vUv + t.yx, 0.0).z + textureLod(uAntes, vUv - t.yx, 0.0).z) * 0.25;
  c.z = mix(c.z, e, 0.12) * 0.9875;
  c.xy = clamp(c.xy, vec2(-0.6, -6.0), vec2(0.6, 6.0));
  saida_ = c * longeDaBorda(p);
}`;
// uma marca no chão: r fundura, g o monte que fica à volta
const FS_MARCA =
  CABECA +
  `
uniform vec4 uMarca;  // de x, z, até x, z (no pé: centro e direção)
uniform vec4 uMarca2; // meia largura, comprimento, força, tipo (0 rasto, 1 pé, 2 redonda)
layout(location=0) out vec4 saida_;
void main(){
  vec2 p = noMundo(vUv); float d;
  if (uMarca2.w > 0.5 && uMarca2.w < 1.5) {
    vec2 q = p - uMarca.xy, f = uMarca.zw; q = vec2(q.x * f.y - q.y * f.x, dot(q, f));
    float m = uMarca2.y * 0.5, L = uMarca2.x;
    // calcanhar, planta e o meio mais estreito
    float a = length(q - vec2(0.0, -m + L * 0.78)) - L * 0.78, b = length((q - vec2(0.0, m - L * 1.45)) * vec2(1.0, 0.7)) - L;
    float h = clamp((q.y + m - L * 0.78) / max(2.0 * m - L * 2.2, 1e-3), 0.0, 1.0), c = max(abs(q.x) - mix(L * 0.72, L * 0.92, h), max(-(q.y + m - L * 0.78), q.y - m + L * 1.45));
    d = min(min(a, b), c);
  } else {
    vec2 ab = uMarca.zw - uMarca.xy, q = p - uMarca.xy; float h = uMarca2.w > 1.5 ? 0.0 : clamp(dot(q, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
    d = length(q - ab * h) - uMarca2.x;
  }
  float mole = max(uTexel.y * 1.2, uMarca2.x * 0.22), fora = max(uTexel.y * 2.5, uMarca2.x * 0.5);
  float dentro = 1.0 - smoothstep(-mole, mole * 0.4, d), monte = smoothstep(-mole * 0.3, fora * 0.3, d) * (1.0 - smoothstep(fora * 0.3, fora, d));
  saida_ = vec4(dentro * uMarca2.z, monte * uMarca2.z * 0.8, 0.0, 1.0);
}`;
const FS_COR = `#version 300 es
precision highp float;
uniform vec4 uCor;
out vec4 saida_;
void main(){ saida_ = uCor; }`;

/** GLSL para um material ler o campo: uv no campo e quanto conta (0 fora do quadrado). */
export const LER_CAMPO = `
uniform vec4 uCampo;
float dentroDoCampo(vec2 p){ vec2 d = abs(p - uCampo.xy) * uCampo.z; return uCampo.w > 0.0 ? smoothstep(0.49, 0.42, max(d.x, d.y)) : 0.0; }
`;
export const LER_MARGENS = MARGENS;

export class Campo {
  constructor(render) {
    this.render = render;
    this.gl = render.gl;
    /** Lado do quadrado, em metros. */
    this.tamanho = 48;
    /** Segundos que uma marca demora a desaparecer. 0: não desaparece enquanto o quadrado não sair dali. */
    this.duracaoMarcas = 120;
    /** O nível da água que faz ondas. */
    this.nivel = 0;
    /** Fora da placa: { uCampo } vai por referência para os materiais, que o leem sempre atualizado. */
    this.lugar = new Float32Array(4);
    this.topoLugar = new Float32Array(4);
    this.ar = { t: null };
    this.arrasto = { t: null };
    this.onda = { t: null };
    this.marcas = { t: null };
    this.topo = { t: null };
    this._usos = { fumo: 0, agua: 0, marcas: 0 };
    this._partes = {};
    this._mexe = [];
    this._porMarcar = [];
    this._centro = null;
    this._alvo = [0, 0];
    this._resto = 0;
    this._desbota = 0;
    this._topoIdade = 0;
    this._c = null;
  }

  /** Liga uma parte: "fumo", "agua" ou "marcas". Devolve a função que a larga. Quando ninguém a usa, sai da placa. */
  usar(parte) {
    if (!(parte in this._usos)) throw new Error("o campo não tem a parte " + parte);
    this._usos[parte]++;
    let feito = false;
    return () => {
      if (feito) return;
      feito = true;
      if (--this._usos[parte] <= 0) {
        this._usos[parte] = 0;
        this._largar(parte);
      }
    };
  }
  get ligado() {
    const u = this._usos;
    return !!(u.fumo || u.agua || u.marcas) && this.render._hdrPossivel;
  }
  usa(parte) {
    return this._usos[parte] > 0 && this.render._hdrPossivel;
  }

  /** Por fotograma: o centro, e o que mexe: { x, y, z, vx, vy, vz, raio, altura, fumo, agua }. */
  avancar(dt, centro, mexe) {
    this._resto = Math.min(this._resto + dt, PASSO * 3);
    this._topoIdade += dt;
    this._desbota += dt;
    this._alvo = centro;
    this._mexe = mexe;
  }
  /** tipo: "pe" (x, z, direção dx, dz, largura, comprimento), "rasto" (de x, z até x2, z2) ou "redonda". */
  marcar(m) {
    if (this.usa("marcas") && this._porMarcar.length < 256) this._porMarcar.push(m);
  }

  _textura(n, formato, filtro) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, formato, n, n);
    for (const [q, v] of [
      [gl.TEXTURE_MIN_FILTER, filtro],
      [gl.TEXTURE_MAG_FILTER, filtro],
      [gl.TEXTURE_WRAP_S, gl.REPEAT],
      [gl.TEXTURE_WRAP_T, gl.REPEAT],
    ])
      gl.texParameteri(gl.TEXTURE_2D, q, v);
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, f };
  }
  // duas texturas que trocam entre si (lê-se uma, escreve-se na outra), já no estado de repouso
  _par(n, formato, repouso, duas = true) {
    const gl = this.gl;
    const p = {
      n,
      repouso,
      a: this._textura(n, formato, gl.LINEAR),
      b: duas ? this._textura(n, formato, gl.LINEAR) : null,
    };
    for (const x of [p.a, p.b])
      if (x) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, x.f);
        gl.clearColor(...repouso);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
    return p;
  }
  _programa(nome, fs) {
    return ((this._c ||= {})[nome] ||= programa(this.gl, VS_ECRA, fs, "campo: " + nome));
  }

  _criar(parte) {
    const gl = this.gl;
    const q = this.render.qualidade;
    const fina = q === "alta" || q === "ultra";
    if (parte === "fumo")
      this._partes.fumo = {
        ar: this._par(256, gl.RGBA16F, [0, 0, 1, 0]),
        arrasto: this._par(fina ? 512 : 256, gl.RGBA16F, [1, 0, 0, 0]),
      };
    else if (parte === "agua") {
      this._partes.agua = {
        onda: this._par(q === "baixa" ? 256 : 512, gl.RGBA16F, [0, 0, 0, 0]),
        topo: this.render._mapaSombra(q === "baixa" ? 256 : 512),
      };
      gl.bindTexture(gl.TEXTURE_2D, this._partes.agua.topo.t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.NONE); // lê-se como altura, não como sombra
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      this._topoIdade = Infinity;
    } else
      this._partes.marcas = { chao: this._par(fina ? 2048 : 1024, gl.RG8, [0, 0, 0, 0], false) };
    this._mostrar();
  }
  _largar(parte) {
    const gl = this.gl;
    const p = this._partes[parte];
    if (!p) return;
    for (const x of Object.values(p)) {
      if (x.fbo) {
        gl.deleteFramebuffer(x.fbo);
        gl.deleteTexture(x.t);
        continue;
      }
      for (const y of [x.a, x.b])
        if (y) {
          gl.deleteFramebuffer(y.f);
          gl.deleteTexture(y.t);
        }
    }
    delete this._partes[parte];
    if (parte === "marcas") this._porMarcar.length = 0;
    if (parte === "agua") this.topoLugar.fill(0);
    this._mostrar();
    if (!Object.keys(this._partes).length) {
      for (const c of Object.values(this._c ?? {})) gl.deleteProgram(c.p);
      this._c = null;
      if (this._vao) gl.deleteVertexArray(this._vao);
      this._vao = null;
      this._centro = null;
      this.lugar.fill(0);
    }
  }
  // o que os materiais leem: as texturas trocam, o objeto que as leva fica
  _mostrar() {
    const { fumo, agua, marcas } = this._partes;
    this.ar.t = fumo?.ar.a.t ?? null;
    this.arrasto.t = fumo?.arrasto.a.t ?? null;
    this.onda.t = agua?.onda.a.t ?? null;
    this.topo.t = agua?.topo.t ?? null;
    this.marcas.t = marcas?.chao.a.t ?? null;
  }
  *_todas() {
    for (const p of Object.values(this._partes))
      for (const x of Object.values(p)) if (!x.fbo) yield x;
  }

  // o quadrado anda: limpa só a tira que acabou de entrar
  _andar() {
    const T = this.tamanho;
    const s = T / SALTOS;
    const novo = [Math.round(this._alvo[0] / s) * s, Math.round(this._alvo[1] / s) * s];
    const gl = this.gl;
    const era = this._centro;
    if (!era || this.lugar[3] !== T) {
      if (era)
        for (const x of this._todas())
          for (const y of [x.a, x.b])
            if (y) {
              gl.bindFramebuffer(gl.FRAMEBUFFER, y.f);
              gl.clearColor(...x.repouso);
              gl.clear(gl.COLOR_BUFFER_BIT);
            }
    } else if (novo[0] !== era[0] || novo[1] !== era[1]) {
      gl.enable(gl.SCISSOR_TEST);
      for (const x of this._todas()) {
        gl.clearColor(...x.repouso);
        const f = x.n / T;
        for (const eixo of [0, 1]) {
          const de = era[eixo];
          const ate = novo[eixo];
          if (de === ate) continue;
          const quantos = Math.min(x.n, Math.round(Math.abs(ate - de) * f));
          const ini = Math.round((ate > de ? de + T / 2 : ate - T / 2) * f);
          const i = ((ini % x.n) + x.n) % x.n;
          for (const [a, n] of [
            [i, Math.min(quantos, x.n - i)],
            [0, quantos - (x.n - i)],
          ]) {
            if (n <= 0) continue;
            eixo ? gl.scissor(0, a, x.n, n) : gl.scissor(a, 0, n, x.n);
            for (const y of [x.a, x.b])
              if (y) {
                gl.bindFramebuffer(gl.FRAMEBUFFER, y.f);
                gl.clear(gl.COLOR_BUFFER_BIT);
              }
          }
        }
      }
      gl.disable(gl.SCISSOR_TEST);
    }
    this._centro = novo;
    this.lugar[0] = novo[0];
    this.lugar[1] = novo[1];
    this.lugar[2] = 1 / T;
    this.lugar[3] = T;
  }

  _preparar(p, n, mexe = null) {
    const gl = this.gl;
    gl.useProgram(p.p);
    gl.uniform4fv(p.u("uCampo"), this.lugar);
    gl.uniform2f(p.u("uTexel"), 1 / n, this.tamanho / n);
    if (!mexe) return;
    gl.uniform1i(p.u("uQuantos"), mexe.n);
    if (mexe.n) {
      gl.uniform4fv(p.u("uMexe"), mexe.a);
      gl.uniform4fv(p.u("uMexe2"), mexe.b);
    }
  }
  _ler(p, nome, unidade, t) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unidade);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.uniform1i(p.u(nome), unidade);
  }
  _escrever(x) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, x.b.f);
    gl.viewport(0, 0, x.n, x.n);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    [x.a, x.b] = [x.b, x.a];
  }
  _lista(para) {
    const T = this.tamanho * 0.55;
    const [cx, cz] = this._centro;
    const l = [];
    for (const m of this._mexe) {
      const forca = m[para];
      if (!(forca > 0) || Math.abs(m.x - cx) > T || Math.abs(m.z - cz) > T) continue;
      if (para === "agua" && (m.y > this.nivel + 0.05 || m.y + m.altura < this.nivel - 0.1))
        continue; // não toca na superfície
      l.push(m);
    }
    if (l.length > MAX_MEXE)
      l.sort(
        (a, b) => (a.x - cx) ** 2 + (a.z - cz) ** 2 - (b.x - cx) ** 2 - (b.z - cz) ** 2,
      ).length = MAX_MEXE;
    const r = (this["_l" + para] ||= {
      n: 0,
      a: new Float32Array(MAX_MEXE * 4),
      b: new Float32Array(MAX_MEXE * 4),
    });
    const min = para === "agua" ? (this.tamanho / 512) * 2 : (this.tamanho / 256) * 1.5;
    r.n = l.length;
    l.forEach((m, i) => {
      r.a.set([m.x, m.z, Math.max(min, m.raio * (para === "fumo" ? 1.5 : 1)), m[para]], i * 4);
      r.b.set([m.vx, m.vz, m.vy, para === "agua" ? 1 : 0], i * 4);
    });
    return r;
  }

  /** Chamado pelo desenho, depois das sombras e antes da cena. */
  passar() {
    if (!this.ligado) return;
    const gl = this.gl;
    const r = this.render;
    for (const parte in this._usos)
      if (this._usos[parte] && !this._partes[parte]) this._criar(parte);
    this._andar();
    const { fumo, agua, marcas } = this._partes;
    if (
      agua &&
      (this._topoIdade > 0.4 ||
        this.topoLugar[0] !== this.lugar[0] ||
        this.topoLugar[1] !== this.lugar[1] ||
        this._topoNivel !== this.nivel)
    )
      this._desenharTopo(agua.topo);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    this._vao ||= gl.createVertexArray();
    gl.bindVertexArray(this._vao);
    while (this._resto >= PASSO - 1e-6) {
      this._resto -= PASSO;
      if (fumo) {
        const m = this._lista("fumo");
        let p = this._programa("ar", FS_AR);
        this._preparar(p, fumo.ar.n, m);
        this._ler(p, "uAntes", 0, fumo.ar.a.t);
        this._escrever(fumo.ar);
        p = this._programa("arrasto", FS_ARRASTO);
        this._preparar(p, fumo.ar.n, m);
        this._ler(p, "uAntes", 0, fumo.arrasto.a.t);
        this._ler(p, "uAr", 1, fumo.ar.a.t);
        this._escrever(fumo.arrasto);
      }
      if (agua) {
        const p = this._programa("onda", FS_ONDA);
        this._preparar(p, agua.onda.n, this._lista("agua"));
        this._ler(p, "uAntes", 0, agua.onda.a.t);
        this._ler(p, "uTopo", 1, agua.topo.t);
        gl.uniform4fv(p.u("uTopoLugar"), this.topoLugar);
        this._escrever(agua.onda);
      }
    }
    if (marcas) this._marcar(marcas.chao);
    for (const i of [1, 0]) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.bindVertexArray(null);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    this._mostrar();
    r.gl.viewport(0, 0, r.largura, r.altura);
  }

  // a cena vista de cima, só em altura: onde há margem, rochas e o fundo
  _desenharTopo(mapa) {
    const gl = this.gl;
    const m = (this._vpTopo ||= new Float32Array(16));
    const k = 2 / this.tamanho;
    m.fill(0);
    m[0] = k;
    m[9] = k;
    m[6] = -2 / (ACIMA + ABAIXO);
    m[12] = -this.lugar[0] * k;
    m[13] = -this.lugar[1] * k;
    m[14] = (2 * (this.nivel + ACIMA)) / (ACIMA + ABAIXO) - 1;
    m[15] = 1;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.frontFace(gl.CW); // de cima para baixo com z para cima no mapa: o desenho fica espelhado
    this.render._desenharSombra(mapa, m, true);
    gl.frontFace(gl.CCW);
    this.topoLugar.set([this.lugar[0], this.lugar[1], this.lugar[2], 1]);
    this._topoIdade = 0;
    this._topoNivel = this.nivel;
  }

  _marcar(x) {
    const gl = this.gl;
    const T = this.tamanho;
    const f = x.n / T;
    gl.bindFramebuffer(gl.FRAMEBUFFER, x.a.f);
    gl.viewport(0, 0, x.n, x.n);
    gl.enable(gl.BLEND);
    // desbota um 1/255 de cada vez: é o mais fino que a textura guarda
    if (this.duracaoMarcas > 0) {
      const n = Math.floor((this._desbota * 255) / this.duracaoMarcas);
      if (n > 0) {
        this._desbota -= (n * this.duracaoMarcas) / 255;
        const p = this._programa("cor", FS_COR);
        gl.useProgram(p.p);
        gl.uniform4f(p.u("uCor"), n / 255, n / 255, 0, 0);
        gl.blendEquation(gl.FUNC_REVERSE_SUBTRACT);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    } else this._desbota = 0;
    if (this._porMarcar.length) {
      const p = this._programa("marca", FS_MARCA);
      this._preparar(p, x.n);
      gl.blendEquation(gl.MAX);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.enable(gl.SCISSOR_TEST);
      for (const m of this._porMarcar) {
        const x2 = m.x2 ?? m.x;
        const z2 = m.z2 ?? m.z;
        const folga = Math.max(m.largura, m.comprimento ?? 0) + 4 / f;
        if (
          Math.max(
            Math.abs(m.x - this.lugar[0]),
            Math.abs(m.z - this.lugar[1]),
            Math.abs(x2 - this.lugar[0]),
            Math.abs(z2 - this.lugar[1]),
          ) +
            folga >
          T / 2
        )
          continue;
        if (m.tipo === "pe") gl.uniform4f(p.u("uMarca"), m.x, m.z, m.dx, m.dz);
        else gl.uniform4f(p.u("uMarca"), m.x, m.z, x2, z2);
        gl.uniform4f(
          p.u("uMarca2"),
          m.largura / 2,
          m.comprimento ?? 0,
          m.forca ?? 1,
          m.tipo === "pe" ? 1 : m.tipo === "redonda" ? 2 : 0,
        );
        const de = [Math.min(m.x, x2) - folga, Math.min(m.z, z2) - folga];
        const ate = [Math.max(m.x, x2) + folga, Math.max(m.z, z2) + folga];
        const partes = (e) => {
          const i0 = Math.floor(de[e] * f);
          const n = Math.min(x.n, Math.ceil(ate[e] * f) - i0);
          const i = ((i0 % x.n) + x.n) % x.n;
          return i + n > x.n
            ? [
                [i, x.n - i],
                [0, i + n - x.n],
              ]
            : [[i, n]];
        };
        for (const [a, l] of partes(0))
          for (const [b, c] of partes(1)) {
            gl.scissor(a, b, l, c);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
          }
      }
      gl.disable(gl.SCISSOR_TEST);
      this._porMarcar.length = 0;
    }
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
  }
}
