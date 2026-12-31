// Desenho 2D: sprites agrupados por textura, luzes pontuais com mapas de normais e sombras.
// Coordenadas do mundo em unidades (metros), com o Y para cima.
import { programa, programaEfeito, textura, uniforme, VS_ECRA } from "../gl/gl.js";
import { separarNomes } from "../gl/nomes.js";
import { cor as lerCor } from "../core/mat.js";
import { Atlas2D } from "./atlas2d.js";

const FLOATS = 16; // por sprite: x,y,w,h | rot,ancX,ancY,espelho | u0,v0,u1,v1 | r,g,b,a

const VS_SPRITE = `#version 300 es
layout(location=0) in vec4 aPos;
layout(location=1) in vec4 aRot;
layout(location=2) in vec4 aUv;
layout(location=3) in vec4 aCor;
uniform vec4 uCam;    // x, y, meia largura, meia altura
uniform vec2 uCamRot; // cos, sin
out vec2 vUv; out vec4 vCor; out vec2 vMundo; flat out vec3 vRot;
void main(){
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 l = (c - aRot.yz) * aPos.zw;
  float s = sin(aRot.x), k = cos(aRot.x);
  vec2 w = aPos.xy + vec2(k*l.x - s*l.y, s*l.x + k*l.y);
  vUv = vec2(mix(aUv.x, aUv.z, aRot.w > 0.0 ? c.x : 1.0 - c.x), mix(aUv.w, aUv.y, c.y));
  vCor = aCor; vMundo = w; vRot = vec3(k, s, aRot.w);
  vec2 d = w - uCam.xy;
  gl_Position = vec4(vec2(uCamRot.x*d.x + uCamRot.y*d.y, -uCamRot.y*d.x + uCamRot.x*d.y) / uCam.zw, 0.0, 1.0);
}`;

const fsSprite = (comLuz, codigo) => `#version 300 es
precision highp float;
in vec2 vUv; in vec4 vCor; in vec2 vMundo; flat in vec3 vRot;
uniform sampler2D uTextura, uNormais;
uniform float uTempo;
layout(location=0) out vec4 o0;
${comLuz ? "layout(location=1) out vec4 o1;" : ""}
${codigo || "void superficie(inout vec4 cor, inout vec3 normal, vec2 uv){}"}
void main(){
  vec4 cor = texture(uTextura, vUv) * vCor;
  vec3 n = texture(uNormais, vUv).xyz * 2.0 - 1.0;
  n.x *= vRot.z;
  n.xy = vec2(vRot.x*n.x - vRot.y*n.y, vRot.y*n.x + vRot.x*n.y);
  superficie(cor, n, vUv);
  if (cor.a < 0.004) discard;
  o0 = cor;
  ${comLuz ? "o1 = vec4(normalize(n) * 0.5 + 0.5, 1.0) * cor.a;" : ""}
}`;

// o que um material 2D lê do motor sem declarar
const PUBLICOS = {
  uTempo: "o tempo, em segundos",
  vUv: "a posição na textura",
  vMundo: "a posição no mundo",
  vCor: "a cor do sprite",
  main: "o motor já a tem: escreve void superficie(...)",
};

const FS_AMBIENTE = `#version 300 es
precision mediump float;
in vec2 vUv;
uniform sampler2D uAlbedo;
uniform vec3 uAmbiente, uFundo;
out vec4 o;
void main(){ vec4 a = texture(uAlbedo, vUv); o = vec4(a.rgb * uAmbiente + uFundo * (1.0 - a.a), 1.0); }`;

const FS_LUZ = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uAlbedo, uNormal;
uniform vec4 uCam; uniform vec2 uCamRot;
uniform vec4 uLuz;     // x, y, altura, raio
uniform vec4 uLuzCone; // cosDir, sinDir, cosInterno, cosExterno (cosExterno < -1.5 = 360°)
uniform vec3 uCor;
out vec4 o;
void main(){
  vec2 d = (vUv * 2.0 - 1.0) * uCam.zw;
  vec2 mundo = uCam.xy + vec2(uCamRot.x*d.x - uCamRot.y*d.y, uCamRot.y*d.x + uCamRot.x*d.y);
  vec3 L = vec3(uLuz.xy - mundo, uLuz.z);
  float dist = length(L.xy);
  float q = clamp(1.0 - dist / uLuz.w, 0.0, 1.0);
  if (q <= 0.0) discard;
  float cone = 1.0;
  if (uLuzCone.w > -1.5 && dist > 0.02) {
    vec2 dirFrag = (-L.xy) / dist;
    float c = dot(dirFrag, uLuzCone.xy);
    cone = smoothstep(uLuzCone.w, uLuzCone.z, c);
    if (cone <= 0.0) discard;
  }
  vec4 a = texture(uAlbedo, vUv);
  vec4 t = texture(uNormal, vUv);
  vec3 n = normalize(t.rgb / max(t.a, 0.001) * 2.0 - 1.0);
  o = vec4(a.rgb * uCor * max(dot(n, normalize(L)), 0.0) * q * q * cone, 1.0);
}`;

const FS_LUZ_DIR = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uAlbedo, uNormal;
uniform vec3 uDir;
uniform vec3 uCor;
out vec4 o;
void main(){
  vec4 a = texture(uAlbedo, vUv);
  if (a.a < 0.004) discard;
  vec4 t = texture(uNormal, vUv);
  vec3 n = normalize(t.rgb / max(t.a, 0.001) * 2.0 - 1.0);
  o = vec4(a.rgb * uCor * max(dot(n, uDir), 0.0), 1.0);
}`;

const VS_SOMBRA = `#version 300 es
layout(location=0) in vec2 aPos;
uniform vec4 uCam; uniform vec2 uCamRot;
void main(){
  vec2 d = aPos - uCam.xy;
  gl_Position = vec4(vec2(uCamRot.x*d.x + uCamRot.y*d.y, -uCamRot.y*d.x + uCamRot.x*d.y) / uCam.zw, 0.0, 1.0);
}`;
const FS_NADA = `#version 300 es
precision lowp float;
out vec4 o;
void main(){ o = vec4(0.0); }`;

export class Luz2D {
  constructor({
    x = 0,
    y = 0,
    cor = "#ffffff",
    intensidade = 1,
    raio = 6,
    altura = 1.5,
    sombra = true,
    direcao = 0,
    abertura = 360,
    suavidade = 0.25,
    mascaraLuz = 255,
    mascaraSombra = 255,
  } = {}) {
    Object.assign(this, {
      x,
      y,
      cor,
      intensidade,
      raio,
      altura,
      sombra,
      direcao,
      abertura,
      suavidade,
      mascaraLuz,
      mascaraSombra,
      visivel: true,
    });
  }
}

export class LuzDirecional2D {
  constructor({
    angulo = 45,
    elevacao = 1.2,
    cor = "#fff2d6",
    intensidade = 0.65,
    mascaraLuz = 255,
  } = {}) {
    Object.assign(this, { angulo, elevacao, cor, intensidade, mascaraLuz, visivel: true });
  }
}

export class Desenho2D {
  constructor(canvas) {
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      stencil: true,
      depth: false,
      powerPreference: "high-performance",
    });
    if (!gl) throw new Error("este aparelho não tem WebGL2");
    this.gl = gl;
    this.canvas = canvas;
    this.camara = { x: 0, y: 0, altura: 12, rotacao: 0 };
    /** Ativa o empacotamento automático de sprites pequenos em atlas 2D partilhados. */
    this.atlasAutomatico = true;
    this._atlas = new Map();
    /** Luz que chega a todo o lado (0 = escuro, 1 = cores originais). */
    this.ambiente = [0.45, 0.45, 0.5];
    this.fundo = "#101828";
    this.luzes = new Set();
    this.luzesDirecionais = new Set();
    /** Código GLSL "vec4 efeito(vec2 uv)" para o ecrã inteiro, ou null. */
    this.efeito = null;
    this.estatisticas = { chamadas: 0, sprites: 0, luzes: 0 };
    this.tempo = 0;

    this._camadas = new Map();
    this._semLuz = new Map();
    this._oclusores = [];
    this._nOclusores = 0;
    this._materiais = new Map();
    this._base = this._criarMaterial(null, {});
    this._ambienteProg = programa(gl, VS_ECRA, FS_AMBIENTE, "ambiente");
    this._luzProg = programa(gl, VS_ECRA, FS_LUZ, "luz 2D");
    this._luzDirProg = programa(gl, VS_ECRA, FS_LUZ_DIR, "luz direcional 2D");
    this._sombraProg = programa(gl, VS_SOMBRA, FS_NADA, "sombra 2D");

    const plano = this._pixel([128, 128, 255, 255]);
    this._normalPlana = plano;
    this.branco = { t: this._pixel([255, 255, 255, 255]), n: plano, largura: 1, altura: 1 };
    this.disco = this._criarDisco();

    this._vao = gl.createVertexArray();
    this._inst = gl.createBuffer();
    this._capInst = 0;
    gl.bindVertexArray(this._vao);
    for (let i = 0; i < 4; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribDivisor(i, 1);
    }
    this._vaoSombra = gl.createVertexArray();
    this._bufSombra = gl.createBuffer();
    this._sombraDados = new Float32Array(1024);
    gl.bindVertexArray(this._vaoSombra);
    gl.bindBuffer(gl.ARRAY_BUFFER, this._bufSombra);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this._largura = 0;
    this._altura = 0;
  }

  _pixel(rgba) {
    const gl = this.gl;
    return textura(gl, { width: 1, height: 1, data: new Uint8Array(rgba) }, { filtro: "nearest" })
      .t;
  }

  _criarDisco() {
    const n = 64;
    const d = new Uint8Array(n * n * 4);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const r = Math.hypot((x + 0.5) / n - 0.5, (y + 0.5) / n - 0.5) * 2;
        const a = Math.round(255 * Math.max(0, Math.min(1, (1 - r) * 3)));
        d.fill(a, (y * n + x) * 4, (y * n + x) * 4 + 4);
      }
    return {
      t: textura(this.gl, { width: n, height: n, data: d }).t,
      n: this._normalPlana,
      largura: n,
      altura: n,
    };
  }

  /** Cria uma textura de sprite. normais: imagem com o mesmo tamanho (opcional). */
  textura(imagem, { normais = null, filtro = "linear", repetir = false } = {}) {
    const gl = this.gl;
    const a = textura(gl, imagem, { filtro, repetir });
    return {
      t: a.t,
      n: normais ? textura(gl, normais, { filtro, repetir }).t : this._normalPlana,
      largura: a.largura,
      altura: a.altura,
    };
  }

  /**
   * Shader de sprite do utilizador:
   *   void superficie(inout vec4 cor, inout vec3 normal, vec2 uv) { ... }   (cor premultiplicada)
   * uniforms: valores a enviar; declara-os no código. uTempo já existe.
   */
  material(codigo, uniforms = {}) {
    return this._criarMaterial(codigo, uniforms);
  }

  _criarMaterial(codigo, uniforms) {
    const gl = this.gl;
    const criar = (comLuz) => {
      const s = separarNomes(
        [
          { motor: VS_SPRITE, jogo: null },
          { motor: fsSprite(comLuz, "\n"), jogo: codigo },
        ],
        { dono: "material 2D", publicos: PUBLICOS, temValor: (n) => Object.hasOwn(uniforms, n) },
      );
      const p = programa(gl, VS_SPRITE, fsSprite(comLuz, s.jogo[1]), "sprite 2D");
      p.nomes = s.nomes;
      gl.useProgram(p.p);
      gl.uniform1i(p.u("uTextura"), 0);
      gl.uniform1i(p.u("uNormais"), 1);
      return p;
    };
    return { uniforms, comLuz: criar(true), semLuz: criar(false), id: this._materiais.size };
  }

  luz(opcoes) {
    const l = new Luz2D(opcoes);
    this.luzes.add(l);
    return l;
  }
  removerLuz(l) {
    this.luzes.delete(l);
  }
  luzDirecional(opcoes) {
    const l = new LuzDirecional2D(opcoes);
    this.luzesDirecionais.add(l);
    return l;
  }
  removerLuzDirecional(l) {
    this.luzesDirecionais.delete(l);
  }

  /** Converte píxeis CSS do canvas (rato, toque) em coordenadas do mundo. */
  paraMundo(px, py) {
    const c = this.camara;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const dx = ((px / w) * 2 - 1) * (c.altura / 2) * (w / h);
    const dy = (1 - (py / h) * 2) * (c.altura / 2);
    const k = Math.cos(c.rotacao);
    const s = Math.sin(c.rotacao);
    return [c.x + k * dx - s * dy, c.y + s * dx + k * dy];
  }

  /** Metade da largura e da altura visíveis, em unidades do mundo. */
  meiaVista() {
    const h = this.camara.altura / 2;
    return [h * (this.canvas.width / this.canvas.height), h];
  }

  /**
   * Desenha um sprite neste fotograma.
   * opções: quadro [x,y,l,a] em píxeis, rot (radianos), cor, alfa, espelhar, ancora [0..1, 0..1] a partir
   * de baixo à esquerda, camada (número; maior fica à frente), semLuz, material.
   */
  sprite(
    tex,
    x,
    y,
    largura = 1,
    altura = 1,
    {
      quadro = null,
      uv = null,
      rot = 0,
      cor = null,
      alfa = 1,
      espelhar = false,
      ancora = null,
      camada = 0,
      semLuz = false,
      material = null,
      camadaLuz = 1,
    } = {},
  ) {
    const c = this.camara;
    const meiaH = c.altura / 2;
    const meiaL = meiaH * (this.canvas.width / this.canvas.height);
    const alcance = largura + altura;
    const folga = c.rotacao ? Math.max(meiaL, meiaH) * 0.5 : 0;
    if (
      x + alcance < c.x - meiaL - folga ||
      x - alcance > c.x + meiaL + folga ||
      y + alcance < c.y - meiaH - folga ||
      y - alcance > c.y + meiaH + folga
    )
      return;

    const mapa = semLuz ? this._semLuz : this._camadas;
    let cam = mapa.get(camada);
    if (!cam)
      mapa.set(
        camada,
        (cam = { dados: new Float32Array(FLOATS * 64), n: 0, grupos: [], nGrupos: 0 }),
      );
    if ((cam.n + 1) * FLOATS > cam.dados.length) {
      const maior = new Float32Array(cam.dados.length * 2);
      maior.set(cam.dados);
      cam.dados = maior;
    }
    const mat = material || this._base;
    let g = cam.nGrupos ? cam.grupos[cam.nGrupos - 1] : null;
    if (!g || g.tex.t !== tex.t || g.tex.n !== tex.n || g.mat !== mat || g.camadaLuz !== camadaLuz) {
      g = cam.grupos[cam.nGrupos] ||= { tex: null, mat: null, camadaLuz: 1, inicio: 0, n: 0 };
      g.tex = tex;
      g.mat = mat;
      g.camadaLuz = camadaLuz;
      g.inicio = cam.n;
      g.n = 0;
      cam.nGrupos++;
    }
    g.n++;
    const d = cam.dados;
    const o = cam.n++ * FLOATS;
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = largura;
    d[o + 3] = altura;
    d[o + 4] = rot;
    d[o + 5] = ancora ? ancora[0] : 0.5;
    d[o + 6] = ancora ? ancora[1] : 0.5;
    d[o + 7] = espelhar ? -1 : 1;
    let u0 = 0;
    let v0 = 0;
    let u1 = 1;
    let v1 = 1;
    if (uv) {
      [u0, v0, u1, v1] = uv;
    } else if (quadro) {
      u0 = quadro[0] / tex.largura;
      v0 = quadro[1] / tex.altura;
      u1 = (quadro[0] + quadro[2]) / tex.largura;
      v1 = (quadro[1] + quadro[3]) / tex.altura;
    }
    if (tex._atlasUv) {
      const [au0, av0, au1, av1] = tex._atlasUv;
      const du = au1 - au0;
      const dv = av1 - av0;
      d[o + 8] = au0 + u0 * du;
      d[o + 9] = av0 + v0 * dv;
      d[o + 10] = au0 + u1 * du;
      d[o + 11] = av0 + v1 * dv;
    } else {
      d[o + 8] = u0;
      d[o + 9] = v0;
      d[o + 10] = u1;
      d[o + 11] = v1;
    }
    let r = 1;
    let v = 1;
    let a = 1;
    if (cor) [r, v, a] = lerCor(cor, (this._corTmp ||= [0, 0, 0]));
    d[o + 12] = r * alfa;
    d[o + 13] = v * alfa;
    d[o + 14] = a * alfa;
    d[o + 15] = alfa;
  }

  retangulo(x, y, largura, altura, cor, opcoes = {}) {
    this.sprite(this.branco, x, y, largura, altura, { ...opcoes, cor });
  }
  circulo(x, y, raio, cor, opcoes = {}) {
    this.sprite(this.disco, x, y, raio * 2, raio * 2, { ...opcoes, cor });
  }

  /** Empacota uma imagem pequena num atlas 2D automático partilhado (devolve null se não couber). */
  noAtlas(imagem, filtro = "linear") {
    if (!this.atlasAutomatico) return null;
    let atlas = this._atlas.get(filtro);
    if (!atlas) {
      atlas = new Atlas2D(this.gl, this._normalPlana, filtro);
      this._atlas.set(filtro, atlas);
    }
    return atlas.juntar(imagem);
  }

  /** Caixa que faz sombra neste fotograma (centro, tamanho, rotação, camadaSombra). */
  oclusor(x, y, largura, altura, rot = 0, camadaSombra = 1) {
    const k = Math.cos(rot);
    const s = Math.sin(rot);
    const a = largura / 2;
    const b = altura / 2;
    const o = (this._oclusores[this._nOclusores] ||= { p: new Float64Array(8), n: 4, x: 0, y: 0, r: 0, camadaSombra: 1 });
    if (o.p.length < 8) o.p = new Float64Array(8);
    o.n = 4;
    o.camadaSombra = camadaSombra;
    this._nOclusores++;
    // cantos no sentido contrário ao dos ponteiros do relógio
    const cantos = [-a, -b, a, -b, a, b, -a, b];
    for (let i = 0; i < 8; i += 2) {
      o.p[i] = x + k * cantos[i] - s * cantos[i + 1];
      o.p[i + 1] = y + s * cantos[i] + k * cantos[i + 1];
    }
    o.x = x;
    o.y = y;
    o.r = Math.hypot(a, b);
  }

  /** Polígono arbitrário (lista de [x, y] no mundo) que projeta sombra 2D neste fotograma. */
  oclusorPoligono(pontos, camadaSombra = 1) {
    const count = pontos?.length ?? 0;
    if (count < 3) return;
    // garante orientação anti-horária (área com sinal > 0) para as normais apontarem para fora
    let area = 0;
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < count; i++) {
      const a = pontos[i];
      const b = pontos[(i + 1) % count];
      area += a[0] * b[1] - b[0] * a[1];
      cx += a[0];
      cy += a[1];
    }
    cx /= count;
    cy /= count;
    const inverter = area < 0;
    const o = (this._oclusores[this._nOclusores] ||= { p: new Float64Array(count * 2), n: count, x: 0, y: 0, r: 0, camadaSombra: 1 });
    if (o.p.length < count * 2) o.p = new Float64Array(count * 2);
    o.n = count;
    o.camadaSombra = camadaSombra;
    let raio = 0;
    for (let i = 0; i < count; i++) {
      const pt = pontos[inverter ? count - 1 - i : i];
      o.p[i * 2] = pt[0];
      o.p[i * 2 + 1] = pt[1];
      const d = Math.hypot(pt[0] - cx, pt[1] - cy);
      if (d > raio) raio = d;
    }
    o.x = cx;
    o.y = cy;
    o.r = raio;
    this._nOclusores++;
  }

  comecar(tempo) {
    this.tempo = tempo;
    this._nOclusores = 0;
    for (const mapa of [this._camadas, this._semLuz])
      for (const c of mapa.values()) c.n = c.nGrupos = 0;
  }

  _alvos() {
    const gl = this.gl;
    const w = this.canvas.width;
    const h = this.canvas.height;
    if (w === this._largura && h === this._altura && (!this.efeito || this._cena)) return;
    this._largura = w;
    this._altura = h;
    for (const t of [this._albedo, this._normal, this._cena]) if (t) gl.deleteTexture(t.t);
    for (const f of [this._gbuffer, this._fboCena]) if (f) gl.deleteFramebuffer(f);
    if (this._rbCena) gl.deleteRenderbuffer(this._rbCena);
    this._albedo = textura(gl, null, { largura: w, altura: h, filtro: "nearest" });
    this._normal = textura(gl, null, { largura: w, altura: h, filtro: "nearest" });
    this._gbuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this._gbuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this._albedo.t, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this._normal.t, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    this._cena = this._fboCena = this._rbCena = null;
    if (this.efeito) {
      this._cena = textura(gl, null, { largura: w, altura: h });
      this._fboCena = gl.createFramebuffer();
      this._rbCena = gl.createRenderbuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this._fboCena);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this._cena.t, 0);
      gl.bindRenderbuffer(gl.RENDERBUFFER, this._rbCena);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, w, h);
      gl.framebufferRenderbuffer(
        gl.FRAMEBUFFER,
        gl.DEPTH_STENCIL_ATTACHMENT,
        gl.RENDERBUFFER,
        this._rbCena,
      );
    }
  }

  _camaraUniforms(prog) {
    const gl = this.gl;
    const c = this.camara;
    const [l, h] = this.meiaVista();
    gl.uniform4f(prog.u("uCam"), c.x, c.y, l, h);
    gl.uniform2f(prog.u("uCamRot"), Math.cos(c.rotacao), Math.sin(c.rotacao));
  }

  _desenharCamadas(mapa, comLuz, mascaraLuz = 255) {
    const gl = this.gl;
    gl.bindVertexArray(this._vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this._inst);
    let atual = null;
    for (const chave of [...mapa.keys()].sort((a, b) => a - b)) {
      const cam = mapa.get(chave);
      if (!cam.n) continue;
      const floats = cam.n * FLOATS;
      if (floats > this._capInst) this._capInst = Math.max(floats, this._capInst * 2);
      gl.bufferData(gl.ARRAY_BUFFER, this._capInst * 4, gl.STREAM_DRAW);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, cam.dados, 0, floats);
      for (let i = 0; i < cam.nGrupos; i++) {
        const g = cam.grupos[i];
        if (mascaraLuz !== 255 && ((g.camadaLuz ?? 1) & mascaraLuz) === 0) continue;
        const prog = comLuz ? g.mat.comLuz : g.mat.semLuz;
        if (prog !== atual) {
          atual = prog;
          gl.useProgram(prog.p);
          this._camaraUniforms(prog);
          gl.uniform1f(prog.u("uTempo"), this.tempo);
          for (const [nome, v] of Object.entries(g.mat.uniforms)) uniforme(gl, prog.meu(nome), v);
        }
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, g.tex.n);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, g.tex.t);
        const base = g.inicio * FLOATS * 4;
        for (let a = 0; a < 4; a++)
          gl.vertexAttribPointer(a, 4, gl.FLOAT, false, FLOATS * 4, base + a * 16);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, g.n);
        this.estatisticas.chamadas++;
        this.estatisticas.sprites += g.n;
      }
    }
  }

  // quadriláteros de sombra: cada aresta de costas para a luz é prolongada para longe dela
  _volumes(luz) {
    const longe = luz.raio * 4;
    const masc = luz.mascaraSombra ?? 255;
    let n = 0;
    for (let i = 0; i < this._nOclusores; i++) {
      const o = this._oclusores[i];
      if (((o.camadaSombra ?? 1) & masc) === 0) continue;
      const p = o.p;
      const nv = o.n ?? 4;
      if (Math.hypot(o.x - luz.x, o.y - luz.y) > luz.raio + o.r) continue;
      let dentro = true;
      for (let e = 0; e < nv; e++) {
        const a = e * 2;
        const b = ((e + 1) % nv) * 2;
        if ((p[b] - p[a]) * (luz.y - p[a + 1]) - (p[b + 1] - p[a + 1]) * (luz.x - p[a]) < 0)
          dentro = false;
      }
      if (dentro) continue;
      for (let e = 0; e < nv; e++) {
        const a = e * 2;
        const b = ((e + 1) % nv) * 2;
        const ax = p[a];
        const ay = p[a + 1];
        const bx = p[b];
        const by = p[b + 1];
        // normal para fora (polígono anti-horário): (dy, -dx)
        if ((by - ay) * (ax - luz.x) - (bx - ax) * (ay - luz.y) <= 0) continue;
        const la = Math.hypot(ax - luz.x, ay - luz.y) || 1;
        const lb = Math.hypot(bx - luz.x, by - luz.y) || 1;
        const cx = ax + ((ax - luz.x) / la) * longe;
        const cy = ay + ((ay - luz.y) / la) * longe;
        const dx = bx + ((bx - luz.x) / lb) * longe;
        const dy = by + ((by - luz.y) / lb) * longe;
        if (n + 12 > this._sombraDados.length) {
          const maior = new Float32Array(this._sombraDados.length * 2);
          maior.set(this._sombraDados);
          this._sombraDados = maior;
        }
        const s = this._sombraDados;
        s[n++] = ax;
        s[n++] = ay;
        s[n++] = bx;
        s[n++] = by;
        s[n++] = cx;
        s[n++] = cy;
        s[n++] = cx;
        s[n++] = cy;
        s[n++] = bx;
        s[n++] = by;
        s[n++] = dx;
        s[n++] = dy;
      }
    }
    return n;
  }

  apresentar() {
    const gl = this.gl;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const e = this.estatisticas;
    e.chamadas = e.sprites = e.luzes = 0;
    this._alvos();

    // 1. cores e normais
    gl.bindFramebuffer(gl.FRAMEBUFFER, this._gbuffer);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this._desenharCamadas(this._camadas, true);

    // 2. luz
    const alvo = this.efeito ? this._fboCena : null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, alvo);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this._normal.t);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this._albedo.t);
    const amb = this._ambienteProg;
    gl.useProgram(amb.p);
    gl.uniform1i(amb.u("uAlbedo"), 0);
    gl.uniform3fv(
      amb.u("uAmbiente"),
      typeof this.ambiente === "number"
        ? [this.ambiente, this.ambiente, this.ambiente]
        : lerCor(this.ambiente),
    );
    gl.uniform3fv(amb.u("uFundo"), lerCor(this.fundo));
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);

    // 2a. luzes direcionais globais (sol / lua 2D)
    let mascaraAtual = 255;
    const prepararMascara = (masc) => {
      const m = masc ?? 255;
      if (m === mascaraAtual) return;
      mascaraAtual = m;
      gl.disable(gl.SCISSOR_TEST);
      gl.disable(gl.STENCIL_TEST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this._gbuffer);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      this._desenharCamadas(this._camadas, true, m);
      gl.bindFramebuffer(gl.FRAMEBUFFER, alvo);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindVertexArray(null);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this._normal.t);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this._albedo.t);
    };

    if (this.luzesDirecionais.size) {
      const dp = this._luzDirProg;
      for (const luzDir of this.luzesDirecionais) {
        if (!luzDir.visivel || luzDir.intensidade <= 0) continue;
        prepararMascara(luzDir.mascaraLuz);
        gl.useProgram(dp.p);
        gl.uniform1i(dp.u("uAlbedo"), 0);
        gl.uniform1i(dp.u("uNormal"), 1);
        const rad = (luzDir.angulo * Math.PI) / 180;
        const elev = Math.max(0.05, Number(luzDir.elevacao ?? 1.2));
        const dx = Math.cos(rad);
        const dy = Math.sin(rad);
        const len = Math.hypot(dx, dy, elev) || 1;
        const cl = lerCor(luzDir.cor);
        gl.uniform3f(dp.u("uDir"), dx / len, dy / len, elev / len);
        gl.uniform3f(
          dp.u("uCor"),
          cl[0] * luzDir.intensidade,
          cl[1] * luzDir.intensidade,
          cl[2] * luzDir.intensidade,
        );
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        e.chamadas++;
        e.luzes++;
      }
    }

    // 2b. luzes pontuais e focos (cone) com sombras
    const lp = this._luzProg;
    const sp = this._sombraProg;
    const c = this.camara;
    const [meiaL, meiaH] = this.meiaVista();
    const k = Math.cos(c.rotacao);
    const s = Math.sin(c.rotacao);
    for (const luz of this.luzes) {
      if (!luz.visivel || luz.intensidade <= 0) continue;
      prepararMascara(luz.mascaraLuz);
      gl.useProgram(lp.p);
      gl.uniform1i(lp.u("uAlbedo"), 0);
      gl.uniform1i(lp.u("uNormal"), 1);
      this._camaraUniforms(lp);
      const dx = luz.x - c.x;
      const dy = luz.y - c.y;
      const ex = ((k * dx + s * dy) / meiaL + 1) * 0.5 * w;
      const ey = ((-s * dx + k * dy) / meiaH + 1) * 0.5 * h;
      const r = (luz.raio / meiaH) * 0.5 * h;
      if (ex + r < 0 || ey + r < 0 || ex - r > w || ey - r > h) continue;
      // só se processam os píxeis à volta da luz
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(
        Math.floor(ex - r),
        Math.floor(ey - r),
        Math.ceil(r * 2) + 1,
        Math.ceil(r * 2) + 1,
      );
      const floats = luz.sombra ? this._volumes(luz) : 0;
      if (floats) {
        gl.enable(gl.STENCIL_TEST);
        gl.stencilMask(0xff);
        gl.clearStencil(0);
        gl.clear(gl.STENCIL_BUFFER_BIT);
        gl.stencilFunc(gl.ALWAYS, 1, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
        gl.colorMask(false, false, false, false);
        gl.useProgram(sp.p);
        this._camaraUniforms(sp);
        gl.bindVertexArray(this._vaoSombra);
        gl.bindBuffer(gl.ARRAY_BUFFER, this._bufSombra);
        gl.bufferData(gl.ARRAY_BUFFER, this._sombraDados.subarray(0, floats), gl.STREAM_DRAW);
        gl.drawArrays(gl.TRIANGLES, 0, floats / 2);
        gl.colorMask(true, true, true, true);
        gl.stencilFunc(gl.EQUAL, 0, 0xff);
        gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
        gl.bindVertexArray(null);
        gl.useProgram(lp.p);
        e.chamadas++;
      }
      const cl = lerCor(luz.cor);
      gl.uniform4f(lp.u("uLuz"), luz.x, luz.y, luz.altura, luz.raio);
      const ab = Number(luz.abertura ?? 360);
      if (ab >= 359.5) {
        gl.uniform4f(lp.u("uLuzCone"), 1, 0, -2, -2);
      } else {
        const dir = Number(luz.direcao ?? 0);
        const meia = (Math.max(1, ab) * Math.PI) / 360;
        const suav = Math.max(0.01, Math.min(0.95, Number(luz.suavidade ?? 0.25)));
        const cosExt = Math.cos(meia);
        const cosInt = Math.cos(meia * (1 - suav));
        gl.uniform4f(lp.u("uLuzCone"), Math.cos(dir), Math.sin(dir), cosInt, cosExt);
      }
      gl.uniform3f(
        lp.u("uCor"),
        cl[0] * luz.intensidade,
        cl[1] * luz.intensidade,
        cl[2] * luz.intensidade,
      );
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.STENCIL_TEST);
      e.chamadas++;
      e.luzes++;
    }
    gl.disable(gl.SCISSOR_TEST);

    // 3. o que não leva luz, por cima
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this._desenharCamadas(this._semLuz, false);
    gl.disable(gl.BLEND);

    // 4. efeito de ecrã
    if (this.efeito) {
      if (this._efeitoCodigo !== this.efeito) {
        if (this._efeitoProg) gl.deleteProgram(this._efeitoProg.p);
        this._efeitoCodigo = this.efeito;
        this._efeitoProg = programaEfeito(gl, this.efeito);
      }
      const p = this._efeitoProg;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindVertexArray(null);
      gl.useProgram(p.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this._cena.t);
      gl.uniform1i(p.u("uCena"), 0);
      gl.uniform1f(p.u("uTempo"), this.tempo);
      gl.uniform2f(p.u("uResolucao"), w, h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } else if (this._efeitoProg) {
      gl.deleteProgram(this._efeitoProg.p);
      this._efeitoProg = null;
      this._efeitoCodigo = null;
    }
  }
}
