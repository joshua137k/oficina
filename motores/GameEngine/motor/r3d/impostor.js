// Impostores: de longe, uma coisa feita de muitos triângulos desenha-se como uma imagem dela, com a luz da cena.
// Fotografa-se uma vez, de 60 lados: a cor numa textura, e noutra para onde cada ponto está virado e a que fundura.
import { programa } from "../gl/gl.js";
import {
  ALTURAS,
  FS_FOTOGRAFAR,
  SUPERFICIE_DO_IMPOSTOR,
  VERTICE_DO_IMPOSTOR,
  VOLTAS,
  VS_FOTOGRAFAR,
} from "./impostor-glsl.js";

/**
 * @typedef {object} Peca Uma das malhas da coisa.
 * @property {object} geo
 * @property {object} material
 * @property {ArrayLike<number>} matriz Da peça para a coisa.
 * @property {number[] | null} cor Linear, de 0 a 1: multiplica a do material. null é branco.
 * @property {boolean} tinge Esta peça tem a cor de cada cópia.
 * @typedef {{ malha: object, material: object, apagar: () => void }} Impostor
 * @typedef {{ t: WebGLTexture, largura: number, altura: number, imagem: null }} Textura
 */

/** Uma folga à volta da coisa, para uma fotografia não apanhar a do lado. */
const FOLGA = 1.07;
/** Os níveis mais pequenos da textura já misturavam fotografias vizinhas. */
const NIVEIS = 4;
/** Amostras por ponto ao fotografar: o WebGL2 garante pelo menos 4. */
const AMOSTRAS = 4;

/**
 * A bola que leva a coisa toda.
 * @param {Peca[]} pecas
 * @returns {{ centro: number[], raio: number }}
 */
function bolaDasPecas(pecas) {
  const menor = [Infinity, Infinity, Infinity];
  const maior = [-Infinity, -Infinity, -Infinity];
  const pontos = [];
  for (const { geo, matriz } of pecas) {
    for (let i = 0; i < geo.posicao.length; i += 3) {
      const ponto = [0, 1, 2].map(
        (eixo) =>
          matriz[eixo] * geo.posicao[i] +
          matriz[4 + eixo] * geo.posicao[i + 1] +
          matriz[8 + eixo] * geo.posicao[i + 2] +
          matriz[12 + eixo],
      );
      pontos.push(ponto);
      ponto.forEach((valor, eixo) => {
        menor[eixo] = Math.min(menor[eixo], valor);
        maior[eixo] = Math.max(maior[eixo], valor);
      });
    }
  }
  const centro = menor.map((valor, eixo) => (valor + maior[eixo]) / 2);
  const longe = pontos.reduce(
    (raio, ponto) => Math.max(raio, Math.hypot(...ponto.map((v, eixo) => v - centro[eixo]))),
    0,
  );
  return { centro, raio: longe * FOLGA };
}

/**
 * O retângulo onde a imagem aparece. É o shader que o vira para a câmara.
 * @param {{ centro: number[], raio: number }} bola
 */
function retangulo({ centro: [x, y, z], raio }) {
  const cantos = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  return {
    // com fundo, para a bola e a caixa da malha servirem para qualquer lado
    posicao: new Float32Array(
      cantos.flatMap(([lado, alto], i) => [x + lado * raio, y + alto * raio, z + (i % 2) * raio]),
    ),
    normal: new Float32Array(cantos.flatMap(() => [0, 0, 1])),
    uv: new Float32Array(cantos.flatMap(([lado, alto]) => [(lado + 1) / 2, (alto + 1) / 2])),
    cor: null,
    indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
  };
}

/** O estúdio onde se tiram as fotografias. Nasce para um impostor e apaga-se no fim. */
class Estudio {
  /**
   * @param {object} render O Desenho3D.
   * @param {number} lado Pontos de cada fotografia.
   * @param {number[]} corDaCopia A cor que as cópias têm na fotografia.
   */
  constructor(render, lado, corDaCopia) {
    /** @type {object} */
    this.render = render;
    /** @type {WebGL2RenderingContext} */
    this.gl = render.gl;
    /** @type {number} */
    this.lado = lado;
    /** @type {number[]} */
    this.corDaCopia = corDaCopia;
    /** @type {number} */
    this.largura = lado * VOLTAS;
    /** @type {number} */
    this.altura = lado * ALTURAS;
    /** @type {(() => void)[]} O que há para apagar no fim. */
    this.restos = [];
  }

  /** @param {number} formato @returns {Textura} */
  criarTextura(formato) {
    const { gl, largura, altura } = this;
    const imagem = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, imagem);
    gl.texStorage2D(gl.TEXTURE_2D, NIVEIS, formato, largura, altura);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return { t: imagem, largura, altura, imagem: null };
  }

  /** @returns {WebGLFramebuffer} */
  criarAlvo() {
    const { gl } = this;
    const alvo = gl.createFramebuffer();
    this.restos.push(() => gl.deleteFramebuffer(alvo));
    gl.bindFramebuffer(gl.FRAMEBUFFER, alvo);
    return alvo;
  }

  /** @param {number} ligacao @param {number} formato */
  juntarAmostras(ligacao, formato) {
    const { gl, largura, altura } = this;
    const memoria = gl.createRenderbuffer();
    this.restos.push(() => gl.deleteRenderbuffer(memoria));
    gl.bindRenderbuffer(gl.RENDERBUFFER, memoria);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, AMOSTRAS, formato, largura, altura);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, ligacao, gl.RENDERBUFFER, memoria);
  }

  /**
   * As malhas das peças na placa, só para isto.
   * @param {object} geo
   * @returns {{ vao: WebGLVertexArrayObject, quantos: number, comIndices: boolean }}
   */
  carregar(geo) {
    const { gl } = this;
    const vao = gl.createVertexArray();
    this.restos.push(() => gl.deleteVertexArray(vao));
    gl.bindVertexArray(vao);
    const porNumeros = (local, numeros, porVertice, vazio) => {
      if (!numeros) {
        gl.disableVertexAttribArray(local);
        gl.vertexAttrib4f(local, ...vazio);
        return;
      }
      this.guardar(gl.ARRAY_BUFFER, Float32Array.from(numeros));
      gl.enableVertexAttribArray(local);
      gl.vertexAttribPointer(local, porVertice, gl.FLOAT, false, 0, 0);
    };
    porNumeros(0, geo.posicao, 3, [0, 0, 0, 1]);
    porNumeros(1, geo.normal, 3, [0, 1, 0, 0]);
    porNumeros(2, geo.uv, 2, [0, 0, 0, 0]);
    porNumeros(3, coresAte1(geo.cor), 4, [1, 1, 1, 1]);
    if (geo.indices) this.guardar(gl.ELEMENT_ARRAY_BUFFER, Uint32Array.from(geo.indices));
    const quantos = geo.indices ? geo.indices.length : geo.posicao.length / 3;
    return { vao, quantos, comIndices: !!geo.indices };
  }

  /** @param {number} onde @param {ArrayBufferView} dados */
  guardar(onde, dados) {
    const { gl } = this;
    const memoria = gl.createBuffer();
    this.restos.push(() => gl.deleteBuffer(memoria));
    gl.bindBuffer(onde, memoria);
    gl.bufferData(onde, dados, gl.STATIC_DRAW);
  }

  /**
   * @param {Peca[]} pecas
   * @param {{ centro: number[], raio: number }} bola
   * @returns {Textura[]} A cor e a forma.
   */
  fotografar(pecas, bola) {
    const { gl, largura, altura } = this;
    const formatos = [gl.SRGB8_ALPHA8, gl.RGBA8];
    const ligacoes = [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1];
    const corDeFundo = gl.getParameter(gl.COLOR_CLEAR_VALUE);
    const comAmostras = this.criarAlvo();
    formatos.forEach((formato, i) => this.juntarAmostras(ligacoes[i], formato));
    this.juntarAmostras(gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT24);
    gl.drawBuffers(ligacoes);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 0);
    gl.viewport(0, 0, largura, altura);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.pintarPecas(pecas, bola);
    gl.clearColor(...corDeFundo);

    const texturas = formatos.map((formato) => this.criarTextura(formato));
    texturas.forEach((textura, i) => this.resolver(comAmostras, textura, ligacoes[i]));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    return texturas;
  }

  /** @param {Peca[]} pecas @param {{ centro: number[], raio: number }} bola */
  pintarPecas(pecas, { centro, raio }) {
    const { gl, lado } = this;
    const prog = programa(gl, VS_FOTOGRAFAR, FS_FOTOGRAFAR, "impostor");
    this.restos.push(() => gl.deleteProgram(prog.p));
    gl.useProgram(prog.p);
    gl.uniform4f(prog.u("uBola"), ...centro, raio);
    gl.uniform1i(prog.u("uTextura"), 0);
    gl.activeTexture(gl.TEXTURE0);
    for (const peca of pecas) {
      const { vao, quantos, comIndices } = this.carregar(peca.geo);
      this.vestir(prog, peca);
      gl.bindVertexArray(vao);
      for (let foto = 0; foto < VOLTAS * ALTURAS; foto++) {
        const coluna = foto % VOLTAS;
        const linha = Math.floor(foto / VOLTAS);
        gl.viewport(coluna * lado, linha * lado, lado, lado);
        gl.uniform2f(prog.u("uDeOnde"), coluna, linha);
        if (comIndices) gl.drawElements(gl.TRIANGLES, quantos, gl.UNSIGNED_INT, 0);
        else gl.drawArrays(gl.TRIANGLES, 0, quantos);
      }
    }
  }

  /** O material de uma peça. @param {object} prog @param {Peca} peca */
  vestir(prog, { material, matriz, cor, tinge }) {
    const { gl, render } = this;
    const [vermelho, verde, azul, opaco] = material.cor;
    const [maisVermelho, maisVerde, maisAzul] = (tinge ? this.corDaCopia : cor) ?? [1, 1, 1];
    const { textura } = material;
    gl.bindTexture(gl.TEXTURE_2D, textura ? render._naPlaca(textura) : render.branco.t);
    gl.uniformMatrix4fv(prog.u("uPeca"), false, matriz);
    gl.uniform4f(
      prog.u("uCor"),
      vermelho * maisVermelho,
      verde * maisVerde,
      azul * maisAzul,
      opaco,
    );
    gl.uniform2f(prog.u("uRepetir"), ...material.repetir);
    gl.uniform1f(prog.u("uCorte"), material.corte);
    gl.uniform1f(prog.u("uTinge"), tinge ? 1 : 0);
    if (material.duplaFace) gl.disable(gl.CULL_FACE);
    else gl.enable(gl.CULL_FACE);
  }

  /**
   * Junta as amostras de cada ponto e faz os níveis mais pequenos.
   * @param {WebGLFramebuffer} origem
   * @param {Textura} textura
   * @param {number} ligacao De onde se lê.
   */
  resolver(origem, { t }, ligacao) {
    const { gl, largura, altura } = this;
    this.criarAlvo();
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, origem);
    gl.readBuffer(ligacao);
    const tamanho = [0, 0, largura, altura];
    gl.blitFramebuffer(...tamanho, ...tamanho, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  fechar() {
    for (const apagar of this.restos.splice(0)) apagar();
  }
}

/**
 * As cores dos vértices, de 0 a 1.
 * @param {ArrayLike<number> | null | undefined} cores
 */
function coresAte1(cores) {
  if (!cores || cores instanceof Float32Array) return cores;
  const maior = cores instanceof Uint16Array ? 65535 : 255;
  return Float32Array.from(cores, (valor) => valor / maior);
}

/**
 * Faz a imagem de uma coisa, para se usar no nível mais longe de um LOD:
 *   const impostor = criarImpostor(render, pecas, { lado: 128 });
 *   const longe = { malha: impostor.malha, material: impostor.material, ate: Infinity, imagem: true };
 *   render.lod([..., longe], { suave: 0.5 });
 * @param {object} render O Desenho3D.
 * @param {Peca[]} pecas
 * @param {object} [opcoes]
 * @param {number} [opcoes.lado] Pontos de cada fotografia (64 a 192).
 * @param {number[]} [opcoes.corDaCopia] Uma cor linear parecida com as das cópias. Onde a copa toca no tronco a imagem
 *   mistura os dois, e quanto mais perto estiver da cor a sério menos se nota.
 * @returns {Impostor}
 */
export function criarImpostor(render, pecas, { lado = 128, corDaCopia = [1, 1, 1] } = {}) {
  const bola = bolaDasPecas(pecas);
  const estudio = new Estudio(render, lado, corDaCopia);
  let texturas;
  try {
    texturas = estudio.fotografar(pecas, bola);
  } finally {
    estudio.fechar();
  }
  const [textura, forma] = texturas;
  const material = render.material({
    nome: "impostor",
    textura,
    brilho: 0,
    corte: 0.5,
    recorteSuave: true,
    vertice: VERTICE_DO_IMPOSTOR,
    superficie: SUPERFICIE_DO_IMPOSTOR,
    desloca: 0,
    uniforms: {
      uFormaDeLonge: forma,
      uBolaDeLonge: [...bola.centro, bola.raio],
      uCorDaFoto: corDaCopia,
    },
  });
  const malha = retangulo(bola);
  const apagar = () => {
    render.libertarMaterial(material);
    render.libertarMalha(malha);
    for (const uma of texturas) render.libertarTextura(uma);
  };
  return { malha, material, apagar };
}
