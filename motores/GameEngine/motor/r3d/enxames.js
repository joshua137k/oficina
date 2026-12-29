// Partículas com imagem: um retângulo por partícula, virado para a câmara, e uma só chamada de desenho por emissor.
// Desenham-se depois da cena. Com qualidade «normal» ou melhor leem a profundidade e desfazem-se junto ao que tocam.
import { programa, VS_ECRA } from "../gl/gl.js";
import { ANIMACOES, BATE, FORMAS, FS_NADA, LEVAS, VS_ABRIR, VS_PASSO } from "./enxame-placa.js";
import { BLOCO, FS_LUZ } from "./shaders.js";

/** Números por partícula: x y z tamanho | r g b opacidade | vx vy vz ângulo | quadro, quadro seguinte, mistura dos dois, soma (0 tapa, 1 só junta luz) */
export const POR_PARTICULA = 16;
export const VIRADAS = ["camara", "de pe", "deitada"];

const ATRIBUTOS = `
layout(location=0) in vec4 iPos;
layout(location=1) in vec4 iCor;
layout(location=2) in vec4 iVel;
layout(location=3) in vec4 iFolha;
bool abrir(){ return true; }
`;
const VS = `
uniform vec4 uGrelhaP;  // colunas, linhas, meio ponto da imagem em x e y
uniform vec4 uJeito;    // virada, quanto estica com a velocidade, distância do suave, luz da cena
uniform float uBase;    // 1: a posição é o pé da imagem, não o centro
uniform float uVira;    // -1 no reflexo da água: a imagem aparece de pernas para o ar
out vec2 vA, vB, vQ;
out vec3 vMundo;
out vec4 vCor;
flat out vec2 vMais;
flat out vec3 vDir, vCima;
vec2 canto(vec2 q, float n){
  vec2 c = vec2(mod(n, uGrelhaP.x), floor(n / uGrelhaP.x + 1e-4));
  return (c + clamp(q, uGrelhaP.zw, 1.0 - uGrelhaP.zw)) / uGrelhaP.xy;
}
void main(){
  if (!abrir()) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1), p = q * 2.0 - 1.0;
  vec3 dir = vec3(uVista[0][0], uVista[1][0], uVista[2][0]), cima = vec3(uVista[0][1], uVista[1][1], uVista[2][1]), frente = vec3(uVista[0][2], uVista[1][2], uVista[2][2]);
  cima *= uVira;
  if (uJeito.x > 1.5) { dir = vec3(1.0, 0.0, 0.0); cima = vec3(0.0, 0.0, -1.0); }
  else if (uJeito.x > 0.5) { cima = vec3(0.0, 1.0, 0.0); dir = normalize(vec3(dir.x, 0.0, dir.z) + vec3(1e-5, 0.0, 0.0)); }
  float r = iPos.w * 0.5, alto = r, a = iVel.w;
  float v = length(iVel.xyz);
  if (uJeito.y > 0.0 && v > 1e-3) {
    // a imagem fica com o cimo para onde a partícula vai, e tanto mais comprida quanto mais depressa
    vec3 eixo = iVel.xyz / v;
    if (uJeito.x < 0.5) {
      vec3 lado = cross(eixo, normalize(uCamara.xyz - iPos.xyz)); float l = length(lado);
      if (l > 1e-3) { dir = lado / l; cima = eixo; }
    } else { cima = eixo; dir = normalize(cross(eixo, uJeito.x > 1.5 ? vec3(0.0, 1.0, 0.0) : frente) + vec3(1e-5, 0.0, 0.0)); }
    alto = r + v * uJeito.y * 0.5; a = 0.0;
  }
  float s = sin(a), c = cos(a);
  vec3 d2 = dir * c + cima * s, c2 = cima * c - dir * s;
  vec3 m = iPos.xyz + d2 * (p.x * r) + c2 * ((p.y + uBase) * alto);
  vDir = d2; vCima = c2; vQ = p; vMundo = m; vCor = iCor; vMais = iFolha.zw;
  q.y = 1.0 - q.y; // a primeira linha da imagem é a de cima
  vA = canto(q, iFolha.x); vB = canto(q, iFolha.y);
  gl_Position = uVP * vec4(m, 1.0);
}`;

const FS = `
in vec2 vA, vB, vQ;
in vec3 vMundo;
in vec4 vCor;
flat in vec2 vMais;
flat in vec3 vDir, vCima;
uniform sampler2D uImagem;
uniform vec4 uJeito;
uniform vec4 uProj; // P00, P11, perto, longe
uniform float uOrto;
out vec4 saida_;
#ifdef SUAVE
uniform highp sampler2D uFundo;
#endif
float distanciaDe(float z){
  float n = uProj.z, f = uProj.w;
  return uOrto > 0.5 ? mix(n, f, z) : 2.0 * n * f / (f + n - (z * 2.0 - 1.0) * (f - n));
}
vec3 luzesPerto(vec3 p, vec3 n){
  vec3 r = vec3(0.0);
  for (int i = 0; i < Q_LUZES; i++) {
    vec3 d = uLuzPos[i].xyz - p; float l = length(d), q = clamp(1.0 - l / uLuzPos[i].w, 0.0, 1.0), k = q * q;
    if (k <= 0.0) continue;
    if (uLuzCor[i].w > 0.5) k *= smoothstep(uLuzDir[i].w, uLuzMais[i].x, dot(-d / max(l, 1e-4), uLuzDir[i].xyz));
    r += uLuzCor[i].rgb * (k * (0.5 + 0.5 * dot(n, d / max(l, 1e-4))));
  }
  return r;
}
void main(){
  vec4 t = texture(uImagem, vA);
  if (vMais.x > 0.004) t = mix(t, texture(uImagem, vB), vMais.x);
  float a = t.a * vCor.a, eu = distanciaDe(gl_FragCoord.z);
#ifdef SUAVE
  float atras = distanciaDe(texelFetch(uFundo, ivec2(gl_FragCoord.xy), 0).r) - eu;
  if (atras <= 0.0) discard;
  if (uJeito.z > 0.0) a *= smoothstep(0.0, uJeito.z, atras);
#endif
  if (uOrto < 0.5) a *= smoothstep(uProj.z, uProj.z + 0.5, eu); // não corta de repente quando a câmara passa por dentro
  if (a < 0.003) discard;
  vec3 c = t.rgb * vCor.rgb;
  if (uJeito.w > 0.0) {
    // a imagem é tratada como uma bola: o lado virado ao sol fica claro e o outro escuro
    vec3 V = normalize(uCamara.xyz - vMundo), n = normalize(vDir * vQ.x + vCima * vQ.y + V * sqrt(max(1.0 - dot(vQ, vQ), 0.08)));
    float sol = clamp(dot(n, uSolDir.xyz) * 0.6 + 0.4, 0.0, 1.0);
    vec3 luz = ambienteEm(vMundo, n) + luzesPerto(vMundo, n);
    if (sol > 0.0 && dot(uSolCor.rgb, uSolCor.rgb) > 0.0) luz += uSolCor.rgb * (sol * solEm(vMundo));
    c *= mix(vec3(1.0), luz, uJeito.w);
  }
  // luz somada: a névoa apaga-a em vez de a pintar
  float longe = uNevoa.a > 0.5 ? smoothstep(uContagem.y, uContagem.z, distance(vMundo, uCamara.xyz)) : 0.0;
  vec3 ar = uNevoa.rgb;
#ifdef ALTURA
  longe = 1.0 - (1.0 - longe) * (1.0 - nevoaAltura(vMundo)); ar = corDaNevoa(vMundo);
#endif
  c = mix(c, ar * (1.0 - vMais.y), longe);
  if (uQual.y < 0.5) c = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
  saida_ = vec4(c * a, a * (1.0 - vMais.y));
}`;
const FS_COPIA = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 saida_; uniform sampler2D uCena;
void main(){ saida_ = vec4(texture(uCena, vUv).rgb, 1.0); }`;

let numeros = new Float32Array(0);
let ordem = new Uint32Array(0);
let chaves = new Float32Array(0);

export class Enxames {
  constructor(render) {
    this.render = render;
    this.gl = render.gl;
    this.lista = new Set();
    this._p = {};
    this._vaoVazio = null;
  }
  /**
   * Um grupo de partículas: { dados: Float32Array, n, textura, colunas, linhas, virada, estica, base, suave, luz, ordenar, visivel, min, max }.
   * Escreve em «dados» (POR_PARTICULA números cada uma) e em «n». Tira-o com tirar(e).
   */
  juntar(e) {
    e.grupoVisual = this.render._grupoVisual;
    const gl = this.gl;
    e.vao = gl.createVertexArray();
    e.buffer = gl.createBuffer();
    e.cabem = 0;
    gl.bindVertexArray(e.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, e.buffer);
    for (let i = 0; i < 4; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, POR_PARTICULA * 4, i * 16);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.bindVertexArray(null);
    this.lista.add(e);
    return e;
  }
  /**
   * Um grupo que vive na placa (enxame-placa.js): { max, textura, colunas, linhas, virada, estica, base, suave, luz, visivel, bate, p: as opções }.
   * nascer(e, [x, y, z], quantas) e e.dt += dt; o resto acontece ao desenhar.
   */
  juntarNaPlaca(e) {
    e.grupoVisual = this.render._grupoVisual;
    const gl = this.gl;
    const vazio = new Float32Array(e.max * 8);
    e.placa = true;
    e.n = e.max;
    e.dt = 0;
    e.tempo = Math.random() * 100;
    e.proximo = 0;
    e.levas = [];
    e.lado = 0;
    e.anda = [0, 0, 0];
    e.buffers = [0, 1].map(() => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, vazio, gl.DYNAMIC_COPY);
      return b;
    });
    const vao = (b, porCopia) => {
      const v = gl.createVertexArray();
      gl.bindVertexArray(v);
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      for (const i of [0, 1]) {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16);
        if (porCopia) gl.vertexAttribDivisor(i, 1);
      }
      return v;
    };
    e.vaos = e.buffers.map((b) => [vao(b, false), vao(b, true)]);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.lista.add(e);
    return e;
  }
  nascer(e, onde, quantas) {
    quantas = Math.min(Math.floor(quantas), e.max);
    if (quantas < 1 || e.levas.length > 63) return;
    e.levas.push([e.proximo, quantas, onde[0], onde[1], onde[2]]);
    e.proximo = (e.proximo + quantas) % e.max;
  }
  // um passo de todas, na placa. fundo: a profundidade da cena, para baterem nas coisas
  _passo(e, dt, fundo) {
    const gl = this.gl;
    const r = this.render;
    const c = r.camara;
    const o = e.p;
    const bate = fundo ? Math.max(0, BATE.indexOf(e.bate ?? "nao")) : 0;
    const nome = "passo" + (bate ? "F" : "");
    const p = (this._p[nome] ||= programa(
      gl,
      bate ? VS_PASSO.replace("300 es", "300 es\n#define FUNDO") : VS_PASSO,
      FS_NADA,
      "partículas na placa",
      false,
      ["A", "B"],
    ));
    const U = (n) => p.u(n);
    gl.useProgram(p.p);
    const bloco = gl.getUniformBlockIndex(p.p, "Frame");
    if (bloco !== gl.INVALID_INDEX) gl.uniformBlockBinding(p.p, bloco, 0);
    const levas = e.levas.splice(0, LEVAS);
    const M = o.eixos;
    if (levas.length) {
      const n = new Int32Array(LEVAS * 2);
      const w = new Float32Array(LEVAS * 4);
      levas.forEach((l, i) => {
        n[i * 2] = l[0];
        n[i * 2 + 1] = l[1];
        w.set([l[2], l[3], l[4], 0], i * 4);
      });
      gl.uniform2iv(U("uNasce[0]"), n);
      gl.uniform4fv(U("uOnde[0]"), w);
    }
    e.tempo += dt || 0.001;
    gl.uniform1f(U("uDt"), dt);
    gl.uniform1f(U("uAgora"), e.tempo);
    gl.uniform1i(U("uMax"), e.max);
    gl.uniform1i(U("uLevas"), levas.length);
    gl.uniform1i(U("uForma"), Math.max(0, FORMAS.indexOf(o.forma)));
    gl.uniform1i(U("uBate"), bate);
    gl.uniformMatrix3fv(U("uEixos"), false, M);
    gl.uniform4f(U("uCaixa"), o.caixa[0], o.caixa[1], o.caixa[2], o.raio);
    const d = o.direcao ?? [0, 0, 0];
    gl.uniform4f(U("uDirige"), d[0], d[1], d[2], o.segue ? 1 : 0);
    gl.uniform1f(U("uAbre"), Math.min(1, o.abertura / Math.PI));
    gl.uniform4f(U("uVida"), o.vida[0], o.vida[1], o.velocidade[0], o.velocidade[1]);
    gl.uniform4f(U("uAr2"), o.gravidade, o.atrito, o.turbulencia, e.salta ?? 0.3);
    gl.uniform3fv(U("uVento"), o.vento);
    gl.uniform3fv(U("uAnda"), e.anda);
    e.anda = [0, 0, 0];
    gl.uniform4f(U("uProj"), r._proj[0], r._proj[5], c.perto, c.longe);
    gl.uniform1f(U("uOrto"), c.ortografica ? 1 : 0);
    if (bate) {
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, fundo);
      gl.uniform1i(U("uFundo"), 3);
    }
    gl.bindVertexArray(e.vaos[e.lado][0]);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, e.buffers[1 - e.lado]);
    gl.enable(gl.RASTERIZER_DISCARD);
    gl.beginTransformFeedback(gl.POINTS);
    gl.drawArrays(gl.POINTS, 0, e.max);
    gl.endTransformFeedback();
    gl.disable(gl.RASTERIZER_DISCARD);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
    e.lado = 1 - e.lado;
  }
  _passos(e, fundo) {
    if (e.encher) {
      const n = e.encher;
      e.encher = null;
      e.levas.length = 0;
      for (let i = 0; i < n.passos; i++) {
        this.nascer(e, n.onde, n.porPasso * (i + 1) - Math.floor(n.porPasso * i));
        this._passo(e, n.dt, null);
      }
    }
    if (e.dt > 0 || e.levas.length) {
      this._passo(e, Math.min(e.dt, 0.1), fundo);
      e.dt = 0;
    }
    while (e.levas.length) this._passo(e, 0, null);
  }
  tirar(e) {
    if (!this.lista.delete(e)) return;
    if (e.placa) {
      for (const v of e.vaos.flat()) this.gl.deleteVertexArray(v);
      for (const b of e.buffers) this.gl.deleteBuffer(b);
    } else {
      this.gl.deleteVertexArray(e.vao);
      this.gl.deleteBuffer(e.buffer);
    }
    if (this.lista.size) return;
    for (const p of Object.values(this._p)) this.gl.deleteProgram(p.p);
    this._p = {};
    if (this._vaoVazio) {
      this.gl.deleteVertexArray(this._vaoVazio);
      this._vaoVazio = null;
    }
  }
  /** Há alguma para desenhar neste fotograma? */
  get ha() {
    this._ver = [];
    if (!this.lista.size) return false;
    const r = this.render;
    this._ver = this._dentro(r._planosDe(r._vp, (this._planos ||= new Float32Array(24))));
    return this._ver.length > 0;
  }
  // os grupos que tocam no que se vê
  _dentro(pl) {
    const lista = [];
    ver: for (const e of this.lista) {
      if (!e.n || e.visivel === false || this.render._naoSeVe(e)) continue;
      if (e.min)
        for (let i = 0; i < 24; i += 4) {
          const a = pl[i];
          const b = pl[i + 1];
          const c = pl[i + 2];
          if (
            a * (a > 0 ? e.max[0] : e.min[0]) +
              b * (b > 0 ? e.max[1] : e.min[1]) +
              c * (c > 0 ? e.max[2] : e.min[2]) +
              pl[i + 3] <
            0
          )
            continue ver;
        }
      lista.push(e);
    }
    return lista;
  }
  /** No reflexo da água. agua: a altura dela. A vista espelhada já está no bloco comum; as da placa mostram-se como estavam no fotograma anterior. */
  noEspelho(destino, largura, altura, vista, planos, agua) {
    if (!this.lista.size) return;
    const nossas = this._ver;
    this._ver = this._dentro(planos).filter(
      (e) => !(e.max?.[1] < agua) && !(e.placa && !e.tempoVisto),
    );
    if (this._ver.length) this.desenhar(destino, null, { largura, altura, vista });
    this._ver = nossas;
  }
  /** Pode ler a profundidade da cena? Sem isso desenham-se na mesma, com o corte à vista onde tocam no chão. */
  get suaves() {
    const r = this.render;
    return (
      r._hdrPossivel &&
      !r._modo &&
      !r.transparente &&
      r.mostrar !== "normais" &&
      r.qualidade !== "baixa" &&
      this._ver.some((e) => e.suave > 0 || (e.placa && e.bate && e.bate !== "nao"))
    );
  }
  /** A imagem da cena passa para o destino, para se desenhar por cima. */
  copiar(destino, cena) {
    const gl = this.gl;
    const p = (this._p.copia ||= programa(gl, VS_ECRA, FS_COPIA, "copiar a cena"));
    gl.bindVertexArray((this._vaoVazio ||= gl.createVertexArray()));
    gl.bindFramebuffer(gl.FRAMEBUFFER, destino);
    gl.viewport(0, 0, this.render.largura, this.render.altura);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.useProgram(p.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, cena);
    gl.uniform1i(p.u("uCena"), 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
  /** Desenha-as no destino. fundo: a profundidade da cena em textura, ou null para usar a do próprio destino. */
  desenhar(destino, fundo = null, espelho = null) {
    if (!espelho)
      for (const e of this._ver)
        if (e.placa) {
          this._passos(e, fundo);
          e.tempoVisto = true;
        }
    const gl = this.gl;
    const r = this.render;
    const c = r.camara;
    const P = c.pos;
    const longe = r._longeLigado;
    const luzes = r._luzesUsadas.length > 0;
    const altura = r.ar?.densidade > 0;
    gl.bindFramebuffer(gl.FRAMEBUFFER, destino);
    gl.viewport(0, 0, espelho?.largura ?? r.largura, espelho?.altura ?? r.altura);
    if (fundo) gl.disable(gl.DEPTH_TEST);
    else gl.enable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    // o alfa da imagem HDR guarda o brilho das superfícies: não se mexe nele
    if (r._emHdr) gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    let p = null;
    let qual = null;
    const preparar = (placa) => {
      qual = placa;
      const nome =
        (placa ? "P" : "") +
        (fundo ? "S" : "") +
        (longe ? "L" : "") +
        (luzes ? "Z" : "") +
        (altura ? "A" : "");
      p = this._p[nome] ||= programa(
        gl,
        `#version 300 es\nprecision highp float;\nprecision highp int;\n${BLOCO}${placa ? VS_ABRIR : ATRIBUTOS}${VS}`,
        `#version 300 es\n#define LEVE\n${fundo ? "#define SUAVE\n" : ""}${longe ? "#define LONGE\n" : ""}${luzes ? "#define LUZES\n" : ""}${altura ? "#define ALTURA\n" : ""}${FS_LUZ}${FS}`,
        "partículas com imagem",
      );
      gl.useProgram(p.p);
      const bloco = gl.getUniformBlockIndex(p.p, "Frame");
      if (bloco !== gl.INVALID_INDEX) gl.uniformBlockBinding(p.p, bloco, 0);
      const ler = (n, unidade, t) => {
        gl.activeTexture(gl.TEXTURE0 + unidade);
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.uniform1i(p.u(n), unidade);
      };
      ler("uMapaSol", 1, r._mapaSol.t);
      if (longe) ler("uMapaSolLonge", 2, r._mapaLonge.t);
      else gl.uniform1i(p.u("uMapaSolLonge"), 14);
      gl.uniform1i(p.u("uMapaFoco0"), 14);
      gl.uniform1i(p.u("uMapaPonto"), 14);
      gl.uniform1i(p.u("uSondas"), 15);
      if (fundo) ler("uFundo", 3, fundo);
      gl.uniform4f(p.u("uProj"), r._proj[0], r._proj[5], c.perto, c.longe);
      // no espelho a profundidade vem cortada pela água e não diz a distância: sem o apagar de perto
      gl.uniform1f(p.u("uOrto"), c.ortografica || espelho ? 1 : 0);
      gl.uniform1f(p.u("uVira"), espelho ? -1 : 1);
    };
    const ler = (n, unidade, t) => {
      gl.activeTexture(gl.TEXTURE0 + unidade);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.uniform1i(p.u(n), unidade);
    };
    const dist = (e) =>
      e.min ? [0, 1, 2].reduce((s, i) => s + ((e.min[i] + e.max[i]) / 2 - P[i]) ** 2, 0) : 0;
    if (this._ver.length > 1)
      this._ver = this._ver
        .map((e) => [dist(e), e])
        .sort((a, b) => b[0] - a[0])
        .map((x) => x[1]);
    for (const e of this._ver) {
      if (qual !== !!e.placa) preparar(!!e.placa);
      if (e.placa) {
        const o = e.p;
        const u = (this._u ||= new Float32Array(32));
        const g = Math.PI / 180;
        const F = o.corFim;
        u.set([
          o.vida[0],
          o.vida[1],
          o.tamanho[0],
          o.tamanho[1],
          ...o.cor1,
          o.opacidade,
          ...o.cor2,
          o.fim,
          ...(F ?? [0, 0, 0]),
          F ? 1 : 0,
          o.aparece,
          o.desaparece,
          o.soma,
          o.brilho,
          o.roda[0] * g,
          o.roda[1] * g,
          o.direita ? 1 : 0,
          0,
          (e.colunas ?? 1) * (e.linhas ?? 1),
          Math.max(0, ANIMACOES.indexOf(o.animacao)),
          o.ritmo,
          0,
        ]);
        gl.uniform4fv(p.u("uP[0]"), u);
        gl.bindVertexArray(e.vaos[e.lado][1]);
      } else {
        const dados = e.ordenar && e.n > 1 ? porDistancia(e, espelho?.vista ?? r._vista) : e.dados;
        const n = e.n * POR_PARTICULA;
        gl.bindVertexArray(e.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, e.buffer);
        if (e.cabem < e.dados.length) {
          e.cabem = e.dados.length;
          gl.bufferData(gl.ARRAY_BUFFER, e.cabem * 4, gl.DYNAMIC_DRAW);
        }
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, dados, 0, n);
      }
      ler("uImagem", 0, r._naPlaca(e.textura));
      const C = e.colunas ?? 1;
      const L = e.linhas ?? 1;
      gl.uniform4f(
        p.u("uGrelhaP"),
        C,
        L,
        (0.5 * C) / Math.max(1, e.textura.largura),
        (0.5 * L) / Math.max(1, e.textura.altura),
      );
      gl.uniform4f(
        p.u("uJeito"),
        Math.max(0, VIRADAS.indexOf(e.virada ?? "camara")),
        e.estica ?? 0,
        e.suave ?? 0,
        e.luz ?? 0,
      );
      gl.uniform1f(p.u("uBase"), e.base ? 1 : 0);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, e.n);
      r.estatisticas.chamadas++;
      r.estatisticas.triangulos += e.n * 2;
    }
    gl.bindVertexArray(null);
    if (fundo) {
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    if (espelho && r._mapaFocos[0]) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, r._mapaFocos[0].t);
    } // a cena ainda vai precisar dele
    gl.activeTexture(gl.TEXTURE0);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
  }
}

// as de trás primeiro: uma imagem que tapa tem de vir depois do que está atrás dela
function porDistancia(e, V) {
  const { n, dados } = e;
  const K = POR_PARTICULA;
  if (ordem.length < n) {
    ordem = new Uint32Array(n);
    chaves = new Float32Array(n);
  }
  if (numeros.length < n * K) numeros = new Float32Array(n * K);
  for (let i = 0, j = 0; i < n; i++, j += K) {
    ordem[i] = i;
    chaves[i] = V[2] * dados[j] + V[6] * dados[j + 1] + V[10] * dados[j + 2];
  }
  ordem.subarray(0, n).sort((a, b) => chaves[a] - chaves[b]);
  for (let i = 0; i < n; i++) {
    const o = ordem[i] * K;
    const d = i * K;
    for (let k = 0; k < K; k++) numeros[d + k] = dados[o + k];
  }
  return numeros;
}
