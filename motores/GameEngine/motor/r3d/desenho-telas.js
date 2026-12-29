// As imagens de trabalho: o reflexo da água e as telas do acabamento.
import { DesenhoValores } from "./desenho-valores.js";
import { textura } from "../gl/gl.js";
import { identidade, multiplicar, corLinear } from "../core/mat.js";
import { MAX_LUZES } from "./shaders.js";
import { BASE_CAM, BASE_LUZ, UNIDADE_ESPELHO } from "./desenho-partilhado.js";

/** As imagens onde o Desenho3D desenha antes do ecrã. */
export class DesenhoTelas extends DesenhoValores {
  _largarEspelho() {
    const { gl, _espelho: e } = this;
    if (!e) return;
    gl.deleteFramebuffer(e.fbo);
    gl.deleteFramebuffer(e.fboCor);
    gl.deleteTexture(e.t);
    gl.deleteTexture(e.fundo);
    this._espelho = null;
  }

  // a cena vista por baixo do espelho, cortada à altura da água
  _desenharEspelho() {
    const gl = this.gl;
    const h = this.agua.nivel;
    const d = this._dados;
    const hdr = this._emHdr;
    const l = Math.max(1, this.largura >> 1);
    const a = Math.max(1, this.altura >> 1);
    let e = this._espelho;
    if (!e || e.l !== l || e.a !== a || e.hdr !== hdr) {
      this._largarEspelho();
      e = this._espelho = {
        l,
        a,
        hdr,
        fbo: gl.createFramebuffer(),
        fboCor: gl.createFramebuffer(),
        t: textura(gl, null, { largura: l, altura: a, formato: hdr ? gl.RGBA16F : gl.RGBA8 }).t,
        fundo: textura(gl, null, {
          largura: l,
          altura: a,
          formato: gl.DEPTH_COMPONENT24,
          filtro: "nearest",
        }).t,
        vista: identidade(),
        proj: identidade(),
        vp: identidade(),
        planos: new Float32Array(24),
      };
      gl.bindFramebuffer(gl.FRAMEBUFFER, e.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, e.t, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, e.fundo, 0);
      // só a cor: o fumo e o fogo leem a profundidade, e não se pode ler o que está ligado ao destino
      gl.bindFramebuffer(gl.FRAMEBUFFER, e.fboCor);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, e.t, 0);
    }
    // vista espelhada: V · (y -> 2h - y)
    const V = e.vista;
    const P = e.proj;
    V.set(this._vista);
    for (let i = 0; i < 3; i++) {
      V[12 + i] += V[4 + i] * 2 * h;
      V[4 + i] = -V[4 + i];
    }
    // o plano da água passa a ser o plano de perto (Lengyel): nada do que está debaixo de água entra no reflexo
    P.set(this._proj);
    const chao = h - 0.04;
    const nx = V[4];
    const ny = V[5];
    const nz = V[6];
    const nw = -(
      nx * (V[4] * chao + V[12]) +
      ny * (V[5] * chao + V[13]) +
      nz * (V[6] * chao + V[14])
    );
    const qx = (Math.sign(nx) + P[8]) / P[0];
    const qy = (Math.sign(ny) + P[9]) / P[5];
    const qw = (1 + P[10]) / P[14];
    const k = 2 / (nx * qx + ny * qy - nz + nw * qw);
    P[2] = nx * k;
    P[6] = ny * k;
    P[10] = nz * k + 1;
    P[14] = nw * k;
    multiplicar(e.vp, P, V);
    const nosso = d.slice(0, 32);
    const camY = d[BASE_CAM + 1];
    const fim = BASE_LUZ + MAX_LUZES * 16 + 36;
    const enviar = () => {
      gl.bindBuffer(gl.UNIFORM_BUFFER, this._ubo);
      gl.bufferSubData(gl.UNIFORM_BUFFER, 0, d);
    };
    d.set(e.vp, 0);
    d.set(V, 16);
    d[BASE_CAM + 1] = 2 * h - camY;
    d[fim + 2] = 0;
    enviar();
    gl.activeTexture(gl.TEXTURE0 + UNIDADE_ESPELHO);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, e.fbo);
    gl.viewport(0, 0, l, a);
    const f = corLinear(this.fundo).map((x) => (hdr ? x : Math.pow(x, 1 / 2.2)));
    gl.clearColor(f[0], f[1], f[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.frontFace(gl.CW); // o espelho troca o lado das faces
    this._noEspelho = true;
    // para cortar o que não se vê serve a projeção normal: o plano de longe da outra não é de fiar
    this._desenharLotes(
      this._planosDe(multiplicar((this._vpEspelho ||= identidade()), this._proj, V), e.planos),
      2,
    );
    this._noEspelho = false;
    gl.frontFace(gl.CCW);
    const comVolumes = this._volumes?.noEspelho(e, this._vpEspelho, h);
    this._enxames?.noEspelho(e.fbo, l, a, V, e.planos, h);
    if (comVolumes) this._porMapasDeSombra();
    d.set(nosso, 0);
    d[BASE_CAM + 1] = camY;
    d[fim + 2] = 1;
    enviar();
    gl.enable(gl.CULL_FACE);
    gl.activeTexture(gl.TEXTURE0 + UNIDADE_ESPELHO);
    gl.bindTexture(gl.TEXTURE_2D, e.t);
    gl.activeTexture(gl.TEXTURE0);
  }

  // as imagens de trabalho voltam a nascer quando forem precisas
  _largarAlvos() {
    const gl = this.gl;
    if (!this._fbo) return;
    gl.deleteFramebuffer(this._fbo);
    gl.deleteFramebuffer(this._fboCena);
    gl.deleteRenderbuffer(this._rbCor);
    gl.deleteRenderbuffer(this._rbFundo);
    gl.deleteTexture(this._cena);
    if (this._fundoCena) {
      gl.deleteTexture(this._fundoCena);
      gl.deleteTexture(this._cena2);
      gl.deleteFramebuffer(this._fboCena2);
      this._fundoCena = this._cena2 = this._fboCena2 = null;
    }
    this._fbo = this._fboCena = this._cena = this._rbCor = this._rbFundo = null;
    this._largura = this._altura = 0;
  }

  // comFundo: a profundidade também em textura, e uma segunda imagem (para o fumo e o fogo)
  _alvos(comFundo = false) {
    const gl = this.gl;
    const w = this.largura;
    const h = this.altura;
    if (w === this._largura && h === this._altura && (!comFundo || this._fundoCena)) return;
    this._largarAlvos();
    this._largura = w;
    this._altura = h;
    const amostras = this.suave ? Math.min(4, gl.getParameter(gl.MAX_SAMPLES)) : 0;
    const rb = (formato, ligacao) => {
      const r = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, r);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, amostras, formato, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, ligacao, gl.RENDERBUFFER, r);
      return r;
    };
    this._fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this._fbo);
    this._rbCor = rb(gl.RGBA8, gl.COLOR_ATTACHMENT0);
    this._rbFundo = rb(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT);
    this._cena = textura(gl, null, { largura: w, altura: h }).t;
    this._fboCena = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this._fboCena);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this._cena, 0);
    if (!comFundo) return;
    this._fundoCena = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this._fundoCena);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, w, h);
    for (const [q, v] of [
      [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
      [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ])
      gl.texParameteri(gl.TEXTURE_2D, q, v);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this._fundoCena, 0);
    this._cena2 = textura(gl, null, { largura: w, altura: h }).t;
    this._fboCena2 = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this._fboCena2);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this._cena2, 0);
  }
}
