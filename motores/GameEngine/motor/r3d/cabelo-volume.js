// Quanto cabelo há em cada sítio à volta da cabeça, e quanta luz chega lá dentro.
import { FS_VOLUME, LUZES_NO_VOLUME } from "./cabelo-luz-glsl.js";
import { VS_TUDO } from "./cabelo-fios-glsl.js";
import { alvoPara, enviarCapsulas, texturaDeNumeros, UNIDADE_DOS_FIOS } from "./cabelo-placa.js";

/** Casas de cada lado do volume. */
export const CASAS_DO_VOLUME = 32;
const TODAS = CASAS_DO_VOLUME ** 3;
/** Quatro luzes em cada grupo: o sol, o ambiente e oito da cena. */
const GRUPOS = 3;

/** O valor mais alto que uma casa guarda. O mesmo número está em cabelo-luz-glsl.js. */
const MAIOR_DENSIDADE = 4;
/** Onde se conta o cabelo em cada bocado de uma guia. */
const ENTRE_PONTOS = [0.25, 0.75];

const densidade = new Float32Array(TODAS);
const bytes = new Uint8Array(TODAS);

/**
 * Junta um lugar às oito casas à volta dele: assim nada salta quando um fio anda.
 * @param {number} x Em casas.
 * @param {number} y
 * @param {number} z
 */
function repartir(x, y, z) {
  const casas = CASAS_DO_VOLUME;
  const casaX = Math.min(casas - 2, Math.floor(x));
  const casaY = Math.min(casas - 2, Math.floor(y));
  const casaZ = Math.min(casas - 2, Math.floor(z));
  for (let canto = 0; canto < 8; canto++) {
    const ladoX = canto & 1;
    const ladoY = (canto >> 1) & 1;
    const ladoZ = canto >> 2;
    const parte =
      (ladoX ? x - casaX : 1 - x + casaX) *
      (ladoY ? y - casaY : 1 - y + casaY) *
      (ladoZ ? z - casaZ : 1 - z + casaZ);
    densidade[casaX + ladoX + casas * (casaY + ladoY + casas * (casaZ + ladoZ))] += parte;
  }
}

/** O volume de uma pessoa. Anda preso à cabeça. */
export class VolumeDoCabelo {
  /** @param {WebGL2RenderingContext} gl */
  constructor(gl) {
    /** @type {WebGL2RenderingContext} */
    this.gl = gl;
    /** @type {number[]} */
    this.canto = [0, 0, 0];
    /** @type {number} O lado, em metros. */
    this.lado = 1;
    /** @type {WebGLTexture} */
    this.cheio = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + UNIDADE_DOS_FIOS);
    gl.bindTexture(gl.TEXTURE_3D, this.cheio);
    const casas = CASAS_DO_VOLUME;
    gl.texStorage3D(gl.TEXTURE_3D, 1, gl.R8, casas, casas, casas);
    for (const filtro of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) {
      gl.texParameteri(gl.TEXTURE_3D, filtro, gl.LINEAR);
    }
    for (const eixo of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) {
      gl.texParameteri(gl.TEXTURE_3D, eixo, gl.CLAMP_TO_EDGE);
    }
    /** @type {WebGLTexture} As fatias lado a lado, e cada grupo de luzes por cima do outro. */
    this.luz = texturaDeNumeros(gl, gl.RGBA8, casas * casas, casas * GRUPOS);
    for (const filtro of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) {
      gl.texParameteri(gl.TEXTURE_2D, filtro, gl.LINEAR);
    }
    /** @type {WebGLFramebuffer} */
    this.fbo = alvoPara(gl, this.luz);
    gl.clearColor(1, 1, 1, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    /** @type {number} */
    this.versao = 0;
    /** @type {string} */
    this._tem = "";
  }

  /**
   * Conta o cabelo que há em cada casa.
   * @param {Float32Array} lugares Os pontos das guias presos à cabeça, quatro números cada um.
   * @param {number} pontosDaGuia
   * @param {number} area O que tapam os fios de cada ponto, em metros quadrados.
   */
  encher(lugares, pontosDaGuia, area) {
    this._porCaixa(lugares);
    const { canto, gl } = this;
    const casas = CASAS_DO_VOLUME;
    const casa = this.lado / (casas - 1);
    densidade.fill(0);
    // dois lugares por bocado: com um só, a luz via as guias às pintas
    for (let ponto = 0; ponto < lugares.length / 4; ponto++) {
      if (ponto % pontosDaGuia === 0) continue;
      const o = ponto * 4;
      for (const entre of ENTRE_PONTOS) {
        const x = lugares[o] + (lugares[o - 4] - lugares[o]) * entre;
        const y = lugares[o + 1] + (lugares[o - 3] - lugares[o + 1]) * entre;
        const z = lugares[o + 2] + (lugares[o - 2] - lugares[o + 2]) * entre;
        repartir((x - canto[0]) / casa, (y - canto[1]) / casa, (z - canto[2]) / casa);
      }
    }
    const tapa = ((area / ENTRE_PONTOS.length / (casa * casa)) * 255) / MAIOR_DENSIDADE;
    for (let i = 0; i < TODAS; i++) bytes[i] = Math.min(255, densidade[i] * tapa);
    gl.activeTexture(gl.TEXTURE0 + UNIDADE_DOS_FIOS);
    gl.bindTexture(gl.TEXTURE_3D, this.cheio);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const [ordem, tipo] = [gl.RED, gl.UNSIGNED_BYTE];
    gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, casas, casas, casas, ordem, tipo, bytes);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    this.versao++;
  }
  /** @param {Float32Array} lugares */
  _porCaixa(lugares) {
    const menor = [Infinity, Infinity, Infinity];
    const maior = [-Infinity, -Infinity, -Infinity];
    for (let o = 0; o < lugares.length; o += 4) {
      for (let eixo = 0; eixo < 3; eixo++) {
        const valor = lugares[o + eixo];
        if (valor < menor[eixo]) menor[eixo] = valor;
        if (valor > maior[eixo]) maior[eixo] = valor;
      }
    }
    const lado = Math.max(maior[0] - menor[0], maior[1] - menor[1], maior[2] - menor[2]) * 1.12;
    // cresce aos degraus: com a caixa a mudar um pouco em cada fotograma, a luz fervia
    this.lado = Math.ceil(lado / 0.05) * 0.05;
    this.canto = menor.map((valor, eixo) => {
      const centro = Math.round((valor + maior[eixo]) / 2 / 0.02) * 0.02;
      return centro - this.lado / 2;
    });
  }

  /**
   * Segue cada luz para dentro do cabelo.
   * @param {object} p O programa.
   * @param {Float32Array} luzes Quatro números cada uma, presas à cabeça: direção e 0, ou lugar e 1.
   * @param {number} quantas
   * @param {Float32Array} capsulas
   */
  iluminar(p, luzes, quantas, capsulas) {
    const quer = [this.versao, quantas, ...luzes.subarray(0, quantas * 4)].join();
    if (quer === this._tem) return;
    this._tem = quer;
    const { gl } = this;
    const casas = CASAS_DO_VOLUME;
    gl.useProgram(p.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, casas * casas, casas * Math.ceil(quantas / 4));
    gl.activeTexture(gl.TEXTURE0 + UNIDADE_DOS_FIOS);
    gl.bindTexture(gl.TEXTURE_3D, this.cheio);
    gl.uniform1i(p.u("uDensidade"), UNIDADE_DOS_FIOS);
    this.enviar(p);
    gl.uniform4fv(p.u("uPara"), luzes);
    gl.uniform1i(p.u("uQuantasLuzes"), quantas);
    enviarCapsulas(gl, p, capsulas);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  /**
   * Onde está o volume, para quem o lê.
   * @param {object} p
   */
  enviar(p) {
    const { gl, canto, lado } = this;
    gl.uniform3f(p.u("uVolumeCanto"), canto[0], canto[1], canto[2]);
    gl.uniform3f(p.u("uVolumeTamanho"), lado, lado, lado);
    gl.uniform2i(p.u("uVolume"), CASAS_DO_VOLUME, GRUPOS);
  }

  libertar() {
    this.gl.deleteTexture(this.cheio);
    this.gl.deleteTexture(this.luz);
    this.gl.deleteFramebuffer(this.fbo);
  }
}

export { FS_VOLUME, LUZES_NO_VOLUME, VS_TUDO };
