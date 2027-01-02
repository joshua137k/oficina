// Pequenos auxiliares de WebGL2.
import { separarNomes } from "./nomes.js";
import { transcodificarKtx2 } from "../r3d/descomprimir.js";

/**
 * Com `adiar`, só pede a compilação (a placa trabalha em paralelo) e devolve `acabar()`, que espera e mostra os erros.
 * u(nome): o lugar de um uniform. largar(): devolve os shaders, que depois de ligados já não servem para nada.
 */
export function programa(gl, vs, fs, nome = "shader", adiar = false, saidas = null) {
  const p = gl.createProgram();
  const partes = [];
  const largar = () => {
    for (const [, , s] of partes.splice(0)) gl.deleteShader(s);
  };
  const acabar = () => {
    try {
      if (gl.getProgramParameter(p, gl.LINK_STATUS) || gl.isContextLost()) return;
      for (const [tipo, fonte, s] of partes) verShader(gl, tipo, fonte, s, nome);
      throw new Error(`${nome}: ${gl.getProgramInfoLog(p)}`);
    } finally {
      largar();
    }
  };
  try {
    for (const [tipo, fonte] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs],
    ]) {
      const s = gl.createShader(tipo);
      gl.shaderSource(s, fonte);
      gl.compileShader(s);
      gl.attachShader(p, s);
      partes.push([tipo, fonte, s]);
      if (!adiar) verShader(gl, tipo, fonte, s, nome);
    }
    if (saidas) gl.transformFeedbackVaryings(p, saidas, gl.INTERLEAVED_ATTRIBS);
    gl.linkProgram(p);
    if (!adiar) acabar();
  } catch (e) {
    largar();
    gl.deleteProgram(p);
    throw e;
  }
  const locais = new Map();
  return {
    p,
    acabar,
    largar,
    u(nome) {
      let l = locais.get(nome);
      if (l === undefined) locais.set(nome, (l = gl.getUniformLocation(p, nome)));
      return l;
    },
    /** Nomes do jogo que mudaram por o motor já os usar (ver nomes.js), ou null. */
    nomes: null,
    /** O lugar de um uniform do jogo. */
    meu(nome) {
      return this.u(this.nomes?.[nome] ?? nome);
    },
  };
}

/**
 * Conta em `onde` o que está vivo na placa: { texturas, buffers, programas }. Um objeto que o jogo largou sem apagar
 * também desconta, quando o navegador o recolhe. aoApagar(p): devolve true se o programa ainda serve a alguém e não se apaga.
 */
export function contarPlaca(gl, onde, aoApagar = null) {
  for (const [tipo, nome] of [
    ["Texture", "texturas"],
    ["Buffer", "buffers"],
    ["Program", "programas"],
  ]) {
    onde[nome] = 0;
    const criar = gl["create" + tipo];
    const apagar = gl["delete" + tipo];
    const vivos = new WeakSet();
    const perdidos = new FinalizationRegistry(() => {
      onde[nome]--;
    });
    gl["create" + tipo] = function () {
      const o = criar.call(this);
      if (o) {
        vivos.add(o);
        perdidos.register(o, 0, o);
        onde[nome]++;
      }
      return o;
    };
    gl["delete" + tipo] = function (o) {
      if (tipo === "Program" && o && aoApagar?.(o)) return;
      if (o && vivos.delete(o)) {
        perdidos.unregister(o);
        onde[nome]--;
      }
      apagar.call(this, o);
    };
  }
}

function verShader(gl, tipo, fonte, s, nome) {
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
    const log = gl.getShaderInfoLog(s) || "";
    const linhas = fonte.split("\n");
    const contexto = [...log.matchAll(/ERROR: \d+:(\d+)/g)]
      .slice(0, 4)
      .map((m) => `  linha ${m[1]}: ${linhas[m[1] - 1]?.trim()}`)
      .join("\n");
    throw new Error(
      `${nome} (${tipo === gl.VERTEX_SHADER ? "vértices" : "fragmentos"}):\n${log}\n${contexto}`,
    );
  }
}

/** Define um uniform a partir de um número ou array (1 a 4, 9 ou 16 valores). */
export function uniforme(gl, local, v) {
  if (local === null) return;
  if (typeof v === "number") return gl.uniform1f(local, v);
  switch (v.length) {
    case 1:
      return gl.uniform1fv(local, v);
    case 2:
      return gl.uniform2fv(local, v);
    case 3:
      return gl.uniform3fv(local, v);
    case 4:
      return gl.uniform4fv(local, v);
    case 9:
      return gl.uniformMatrix3fv(local, false, v);
    case 16:
      return gl.uniformMatrix4fv(local, false, v);
  }
}

export function textura(
  gl,
  fonte,
  {
    filtro = "linear",
    repetir = false,
    mipmaps = false,
    formato = null,
    anisotropia = 1,
    largura,
    altura,
  } = {},
) {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  const f = filtro === "nearest" ? gl.NEAREST : gl.LINEAR;
  const w = repetir ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  if (fonte?.ktx2) {
    const linear = formato === gl.RGBA8;
    const dec = transcodificarKtx2(fonte, gl, linear);
    const temMips = dec.niveis.length > 1;
    if (dec.comprimida) {
      for (let i = 0; i < dec.niveis.length; i++) {
        const m = dec.niveis[i];
        gl.compressedTexImage2D(gl.TEXTURE_2D, i, dec.formatoInterno, m.largura, m.altura, 0, m.dados);
      }
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, dec.niveis.length - 1);
    } else {
      const gerarMips = !temMips && mipmaps;
      const totalNiveis = temMips
        ? dec.niveis.length
        : gerarMips
          ? Math.floor(Math.log2(Math.max(dec.largura, dec.altura))) + 1
          : 1;
      gl.texStorage2D(gl.TEXTURE_2D, totalNiveis, dec.formatoInterno, dec.largura, dec.altura);
      for (let i = 0; i < dec.niveis.length; i++) {
        const m = dec.niveis[i];
        gl.texSubImage2D(gl.TEXTURE_2D, i, 0, 0, m.largura, m.altura, gl.RGBA, gl.UNSIGNED_BYTE, m.dados);
      }
      if (gerarMips) gl.generateMipmap(gl.TEXTURE_2D);
    }
    const usaMips = temMips || (!dec.comprimida && mipmaps);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, usaMips ? gl.LINEAR_MIPMAP_LINEAR : f);
    if (anisotropia > 1 && usaMips) {
      const ext = gl.getExtension("EXT_texture_filter_anisotropic");
      if (ext)
        gl.texParameterf(
          gl.TEXTURE_2D,
          ext.TEXTURE_MAX_ANISOTROPY_EXT,
          Math.min(anisotropia, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)),
        );
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, w);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, w);
    return { t, largura: dec.largura, altura: dec.altura, comprimida: dec.comprimida };
  }
  const interno = formato ?? gl.RGBA8;
  if (fonte) {
    largura = fonte.width;
    altura = fonte.height;
  }
  const niveis = mipmaps ? Math.floor(Math.log2(Math.max(largura, altura))) + 1 : 1;
  gl.texStorage2D(gl.TEXTURE_2D, niveis, interno, largura, altura);
  if (fonte) {
    const dados = ArrayBuffer.isView(fonte.data) ? fonte.data : fonte;
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, largura, altura, gl.RGBA, gl.UNSIGNED_BYTE, dados);
    if (mipmaps) gl.generateMipmap(gl.TEXTURE_2D);
  }
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmaps ? gl.LINEAR_MIPMAP_LINEAR : f);
  if (anisotropia > 1 && mipmaps) {
    const ext = gl.getExtension("EXT_texture_filter_anisotropic");
    if (ext)
      gl.texParameterf(
        gl.TEXTURE_2D,
        ext.TEXTURE_MAX_ANISOTROPY_EXT,
        Math.min(anisotropia, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)),
      );
  }
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, w);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, w);
  return { t, largura, altura };
}

/** Triângulo de ecrã inteiro (sem buffers). vUv vai de 0 a 1. */
export const VS_ECRA = `#version 300 es
out vec2 vUv;
void main(){ vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2); vUv = p; gl_Position = vec4(p*2.0-1.0, 0.0, 1.0); }`;

/** Efeito de ecrã inteiro escrito pelo utilizador: vec4 efeito(vec2 uv) */
export function programaEfeito(gl, codigo) {
  const s = separarNomes(
    [
      { motor: VS_ECRA, jogo: null },
      { motor: fsEfeito("\n"), jogo: codigo },
    ],
    {
      dono: "efeito de ecrã",
      publicos: {
        uCena: "a imagem",
        uTempo: "o tempo, em segundos",
        uResolucao: "o tamanho do ecrã",
        vUv: "a posição no ecrã, de 0 a 1",
        main: "o motor já a tem: escreve vec4 efeito(vec2 uv)",
      },
    },
  );
  const p = programa(gl, VS_ECRA, fsEfeito(s.jogo[1]), "efeito de ecrã");
  p.nomes = s.nomes;
  return p;
}
const fsEfeito = (codigo) => `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uCena;
uniform float uTempo;
uniform vec2 uResolucao;
out vec4 saida_;
${codigo}
void main(){ saida_ = efeito(vUv); }`;
