// MultiMalhaGpu: conjuntos instanciados em GPU com blocos espaciais, frustum culling e LOD de densidade.
import { corLinear } from "../core/mat.js";
import { dentroDosPlanos } from "./desenho-partilhado.js";
import { bolaDe } from "./objetos.js";
import {
  BYTES_INSTANCIA,
  FLOATS_INSTANCIA,
  baralharIndices,
  criarVaoInstanciado,
  esferaDoBloco,
  eulerParaQuat,
} from "./multimalha-contas.js";

export { eulerParaQuat };

/**
 * Conjunto instanciado em GPU sem objetos JS por instância, com blocos espaciais, frustum culling e LOD de densidade.
 */
export class MultiMalhaGpu {
  /** @type {import("./desenho3d.js").Desenho3D} */ desenho;
  /** @type {WebGL2RenderingContext} */ contexto;
  /** @type {object} */ malha;
  /** @type {object} */ material;
  /** @type {boolean} */ sombra;
  /** @type {boolean} */ visivel;
  /** @type {number} */ verAte;
  /** @type {number} */ densidadeLonge;
  /** @type {boolean} */ eRelva;
  /** @type {string} */ grupoVisual;
  /** @type {number} */ n;
  /** @type {number} */ cap;
  /** @type {Float32Array} */ t;
  /** @type {Float32Array} */ e;
  /** @type {object[] | null} */ blocos;
  /** @type {{ centroX: number, centroY: number, centroZ: number, raio: number } | null} */ esferaGeral;
  /** @type {WebGLBuffer} */ bufT;
  /** @type {WebGLBuffer} */ bufE;
  /** @type {WebGLVertexArrayObject} */ vaoGeral;
  /** @type {number} */ sujoMin;
  /** @type {number} */ sujoMax;
  /** @type {boolean} */ precisaSubirTudo;
  /** @type {number} */ versao;
  /** @type {boolean} */ morto;
  /** @type {number} */ ultimasChamadas;
  /** @type {number} */ ultimosTriangulos;
  /** @type {number} */ ultimasInstancias;

  /**
   * Cria um conjunto instanciado em GPU e regista-o no Desenho3D.
   * @param {import("./desenho3d.js").Desenho3D} desenho
   * @param {object} geo
   * @param {object} material
   * @param {object} [opcoes]
   */
  constructor(desenho, geo, material, opcoes = {}) {
    this.desenho = desenho;
    this.contexto = desenho.gl;
    this.malha = desenho._malhaDe(geo);
    this.material = material ?? desenho._padrao;
    this.sombra = !!opcoes.sombra;
    this.visivel = opcoes.visivel !== false;
    this.verAte = opcoes.verAte ?? 0;
    this.densidadeLonge = opcoes.densidadeLonge ?? 1;
    this.eRelva = !!opcoes.eRelva;
    this.grupoVisual = opcoes.grupoVisual ?? desenho._grupoVisual ?? "";
    this.n = 0;
    this.cap = 0;
    this.t = new Float32Array(0);
    this.e = new Float32Array(0);
    this.blocos = null;
    this.esferaGeral = null;
    this.bufT = this.contexto.createBuffer();
    this.bufE = this.contexto.createBuffer();
    this.vaoGeral = criarVaoInstanciado(this.contexto, this.malha, this.bufT, this.bufE, 0);
    this.sujoMin = Infinity;
    this.sujoMax = -1;
    this.precisaSubirTudo = false;
    this.versao = 0;
    this.morto = false;
    this.ultimasChamadas = 0;
    this.ultimosTriangulos = 0;
    this.ultimasInstancias = 0;
    if (opcoes.capacidade > 0) this.redimensionar(opcoes.capacidade);
    desenho._multiMalhas.add(this);
  }

  /**
   * Ajusta o número total de instâncias preservando as existentes.
   * @param {number} total
   */
  redimensionar(total) {
    const quantidade = Math.max(0, Math.floor(total));
    if (quantidade > this.cap) {
      const novaCap = Math.max(quantidade, Math.max(16, this.cap * 2));
      const novoT = new Float32Array(novaCap * FLOATS_INSTANCIA);
      const novoE = new Float32Array(novaCap * FLOATS_INSTANCIA);
      if (this.n > 0) {
        novoT.set(this.t.subarray(0, this.n * FLOATS_INSTANCIA));
        novoE.set(this.e.subarray(0, this.n * FLOATS_INSTANCIA));
      }
      this.t = novoT;
      this.e = novoE;
      this.cap = novaCap;
      this.precisaSubirTudo = true;
    }
    for (let i = this.n; i < quantidade; i++) {
      const off = i * FLOATS_INSTANCIA;
      this.t[off + 7] = 1;
      this.e[off] = 1;
      this.e[off + 1] = 1;
      this.e[off + 2] = 1;
      this.e[off + 4] = 1;
      this.e[off + 5] = 1;
      this.e[off + 6] = 1;
      this.e[off + 7] = 1;
    }
    this.n = quantidade;
    this.precisaSubirTudo = true;
    this._limparBlocos();
    this.esferaGeral = null;
    this.versao++;
  }

  /**
   * Define posição, rotação, escala, cor e emissão de uma instância.
   * @param {number} indice
   * @param {object} dados
   */
  definir(indice, dados) {
    if (indice < 0 || indice >= this.n) return;
    const off = indice * FLOATS_INSTANCIA;
    if (dados.pos) {
      this.t[off] = dados.pos[0];
      this.t[off + 1] = dados.pos[1];
      this.t[off + 2] = dados.pos[2];
    }
    if (dados.extra !== undefined) this.t[off + 3] = dados.extra;
    if (dados.quat) {
      this.t[off + 4] = dados.quat[0];
      this.t[off + 5] = dados.quat[1];
      this.t[off + 6] = dados.quat[2];
      this.t[off + 7] = dados.quat[3];
    } else if (dados.rot) {
      const quat = eulerParaQuat(dados.rot);
      this.t[off + 4] = quat[0];
      this.t[off + 5] = quat[1];
      this.t[off + 6] = quat[2];
      this.t[off + 7] = quat[3];
    }
    if (dados.escala !== undefined) {
      const esc = Array.isArray(dados.escala) ? dados.escala : [dados.escala, dados.escala, dados.escala];
      this.e[off] = esc[0];
      this.e[off + 1] = esc[1];
      this.e[off + 2] = esc[2];
    }
    if (dados.emissivo !== undefined) this.e[off + 3] = dados.emissivo;
    if (dados.cor !== undefined) {
      const rgb = typeof dados.cor === "string" ? corLinear(dados.cor) : dados.cor;
      this.e[off + 4] = rgb[0];
      this.e[off + 5] = rgb[1];
      this.e[off + 6] = rgb[2];
    }
    if (dados.alfa !== undefined) this.e[off + 7] = dados.alfa;
    if (dados.pos || dados.escala !== undefined) {
      this.esferaGeral = null;
      if (this.blocos) this._atualizarEsferaDoIndice(indice);
    }
    if (indice < this.sujoMin) this.sujoMin = indice;
    if (indice > this.sujoMax) this.sujoMax = indice;
    this.versao++;
  }

  /**
   * Atualiza a esfera envolvente do bloco espacial que contém o índice alterado.
   * @param {number} indice
   */
  _atualizarEsferaDoIndice(indice) {
    const raioMalha = bolaDe(this.malha)[3] || 1;
    const folga = this.material.desloca ?? 0;
    for (const bloco of this.blocos) {
      if (indice >= bloco.inicio && indice < bloco.inicio + bloco.n) {
        const esf = esferaDoBloco(this.t, this.e, bloco.inicio, bloco.n, raioMalha, folga);
        bloco.centroX = esf.centroX;
        bloco.centroY = esf.centroY;
        bloco.centroZ = esf.centroZ;
        bloco.raio = esf.raio;
        return;
      }
    }
  }

  /**
   * Carrega todos os dados de instância de uma só vez.
   * @param {Float32Array} posicoes
   * @param {Float32Array} escalas
   * @param {number} quantidade
   */
  definirTudo(posicoes, escalas, quantidade) {
    this.n = quantidade;
    this.cap = Math.max(quantidade, Math.floor(posicoes.length / FLOATS_INSTANCIA));
    this.t = posicoes;
    this.e = escalas;
    this.precisaSubirTudo = true;
    this.sujoMin = Infinity;
    this.sujoMax = -1;
    this._limparBlocos();
    this.esferaGeral = null;
    this.versao++;
  }

  /**
   * Esconde uma instância sem realocar os buffers.
   * @param {number} indice
   */
  esconder(indice) {
    this.definir(indice, { escala: 0 });
  }

  /**
   * Agrupa as instâncias em blocos espaciais XZ para frustum culling e redução uniforme de densidade.
   * @param {number} [tamanhoBloco]
   * @param {number} [semente]
   */
  particionar(tamanhoBloco = 16, semente = 1) {
    this._limparBlocos();
    if (this.n === 0) return;
    const lado = Math.max(2, tamanhoBloco);
    const celulas = new Map();
    for (let i = 0; i < this.n; i++) {
      const off = i * FLOATS_INSTANCIA;
      if (this.e[off] === 0 && this.e[off + 1] === 0 && this.e[off + 2] === 0) continue;
      const celX = Math.floor(this.t[off] / lado);
      const celZ = Math.floor(this.t[off + 2] / lado);
      const chave = `${celX},${celZ}`;
      let lista = celulas.get(chave);
      if (!lista) {
        lista = [];
        celulas.set(chave, lista);
      }
      lista.push(i);
    }
    const novoT = new Float32Array(this.cap * FLOATS_INSTANCIA);
    const novoE = new Float32Array(this.cap * FLOATS_INSTANCIA);
    const raioMalha = bolaDe(this.malha)[3] || 1;
    const folga = this.material.desloca ?? 0;
    const blocos = [];
    let escrita = 0;
    let contador = semente;
    for (const lista of celulas.values()) {
      baralharIndices(lista, ++contador);
      const inicio = escrita;
      for (const origem of lista) {
        const offOrigem = origem * FLOATS_INSTANCIA;
        const offDestino = escrita * FLOATS_INSTANCIA;
        for (let canal = 0; canal < FLOATS_INSTANCIA; canal++) {
          novoT[offDestino + canal] = this.t[offOrigem + canal];
          novoE[offDestino + canal] = this.e[offOrigem + canal];
        }
        escrita++;
      }
      const quantidade = escrita - inicio;
      const esfera = esferaDoBloco(novoT, novoE, inicio, quantidade, raioMalha, folga);
      const vao = criarVaoInstanciado(
        this.contexto,
        this.malha,
        this.bufT,
        this.bufE,
        inicio * BYTES_INSTANCIA,
      );
      blocos.push({ inicio, n: quantidade, vao, ...esfera });
    }
    this.t = novoT;
    this.e = novoE;
    this.n = escrita;
    this.blocos = blocos;
    this.esferaGeral = esferaDoBloco(this.t, this.e, 0, this.n, raioMalha, folga);
    this.precisaSubirTudo = true;
    this.sujoMin = Infinity;
    this.sujoMax = -1;
    this.versao++;
    this.enviar();
  }

  /** Envia alterações pendentes para os buffers da placa gráfica. */
  enviar() {
    if (this.morto) return;
    const contexto = this.contexto;
    if (this.precisaSubirTudo) {
      this.precisaSubirTudo = false;
      this.sujoMin = Infinity;
      this.sujoMax = -1;
      const uso = this.blocos ? contexto.STATIC_DRAW : contexto.DYNAMIC_DRAW;
      contexto.bindBuffer(contexto.ARRAY_BUFFER, this.bufT);
      contexto.bufferData(contexto.ARRAY_BUFFER, this.t.subarray(0, this.cap * FLOATS_INSTANCIA), uso);
      contexto.bindBuffer(contexto.ARRAY_BUFFER, this.bufE);
      contexto.bufferData(contexto.ARRAY_BUFFER, this.e.subarray(0, this.cap * FLOATS_INSTANCIA), uso);
      if (!this.esferaGeral && this.n > 0) {
        const raioMalha = bolaDe(this.malha)[3] || 1;
        this.esferaGeral = esferaDoBloco(this.t, this.e, 0, this.n, raioMalha, this.material.desloca ?? 0);
      }
      return;
    }
    if (this.sujoMin > this.sujoMax) return;
    const inicio = this.sujoMin * FLOATS_INSTANCIA;
    const fim = (this.sujoMax + 1) * FLOATS_INSTANCIA;
    const bytes = this.sujoMin * BYTES_INSTANCIA;
    contexto.bindBuffer(contexto.ARRAY_BUFFER, this.bufT);
    contexto.bufferSubData(contexto.ARRAY_BUFFER, bytes, this.t.subarray(inicio, fim));
    contexto.bindBuffer(contexto.ARRAY_BUFFER, this.bufE);
    contexto.bufferSubData(contexto.ARRAY_BUFFER, bytes, this.e.subarray(inicio, fim));
    this.sujoMin = Infinity;
    this.sujoMax = -1;
    if (!this.blocos && !this.esferaGeral && this.n > 0) {
      const raioMalha = bolaDe(this.malha)[3] || 1;
      this.esferaGeral = esferaDoBloco(this.t, this.e, 0, this.n, raioMalha, this.material.desloca ?? 0);
    }
  }

  /**
   * Calcula a distância máxima efetiva e a densidade base segundo o nível de qualidade.
   * @returns {{ limite: number, densidadeBase: number }}
   */
  _orcamentoAtual() {
    const opcoes = this.desenho._opcoesNivel();
    const fatorDist = this.eRelva
      ? (opcoes.ervaDistancia ?? 1)
      : (opcoes.detalhe ?? 1) * (this.desenho._detalheAuto ?? 1);
    const densidadeBase = this.eRelva ? (opcoes.ervaDensidade ?? 1) : 1;
    const limite = this.verAte > 0 ? this.verAte * fatorDist * (this.desenho.distanciaLod ?? 1) : Infinity;
    return { limite, densidadeBase };
  }

  /**
   * Desenha os blocos visíveis quando o conjunto está particionado em células.
   * @param {Float32Array} planos
   * @param {object | null} paredes
   * @param {boolean} soSombra
   * @param {number} limite
   * @param {number} densidadeBase
   * @returns {{ chamadas: number, instancias: number }}
   */
  _desenharBlocos(planos, paredes, soSombra, limite, densidadeBase) {
    const [camX, camY, camZ] = this.desenho.camara.pos;
    let chamadas = 0;
    let instancias = 0;
    for (const bloco of this.blocos) {
      if (!bloco.n) continue;
      if (!dentroDosPlanos(planos, bloco.centroX, bloco.centroY, bloco.centroZ, -bloco.raio)) {
        if (!soSombra) this.desenho.estatisticas.cortados++;
        continue;
      }
      const dist = Math.hypot(bloco.centroX - camX, bloco.centroY - camY, bloco.centroZ - camZ);
      const distBorda = Math.max(0, dist - bloco.raio);
      if (distBorda > limite) {
        if (!soSombra) this.desenho.estatisticas.cortados++;
        continue;
      }
      if (!soSombra && paredes && paredes.tapada(bloco.centroX, bloco.centroY, bloco.centroZ, bloco.raio)) {
        this.desenho.estatisticas.tapados++;
        continue;
      }
      const fracLonge = Number.isFinite(limite) && limite > 0 ? Math.min(1, distBorda / limite) : 0;
      const fatorLod = 1 + (this.densidadeLonge - 1) * fracLonge * fracLonge;
      const contagem = Math.max(1, Math.min(bloco.n, Math.round(bloco.n * densidadeBase * fatorLod)));
      this._emitirDesenho(bloco.vao, contagem);
      chamadas++;
      instancias += contagem;
    }
    return { chamadas, instancias };
  }

  /**
   * Desenha os blocos visíveis na passagem atual (cor ou sombra).
   * @param {Float32Array} planos
   * @param {object | null} paredes
   * @param {boolean} [soSombra]
   * @param {Float32Array | null} [vpLuz]
   */
  desenhar(planos, paredes, soSombra = false, vpLuz = null) {
    if (this.morto || !this.visivel || !this.n || this.material.visivel === false) return;
    if (soSombra && !this.sombra) return;
    if (!soSombra && this.desenho._naoSeVe(this)) return;
    const prog = soSombra
      ? this.desenho._sombraSemParar(this.material, 0, false)
      : this.desenho._programaSemParar(this.material, 0, false);
    if (!prog) return;
    this.enviar();
    const contexto = this.contexto;
    contexto.useProgram(prog.p);
    if (soSombra && vpLuz) contexto.uniformMatrix4fv(prog.u("uLuzVP"), false, vpLuz);
    this.desenho._uniformsMaterial(prog, this.material);
    if (!soSombra) {
      if (this.material.duplaFace) contexto.disable(contexto.CULL_FACE);
      else contexto.enable(contexto.CULL_FACE);
    }
    const { limite, densidadeBase } = this._orcamentoAtual();
    let chamadas = 0;
    let instancias = 0;
    if (this.blocos) {
      ({ chamadas, instancias } = this._desenharBlocos(planos, paredes, soSombra, limite, densidadeBase));
    } else {
      const esf = this.esferaGeral;
      const dentro = !esf || dentroDosPlanos(planos, esf.centroX, esf.centroY, esf.centroZ, -esf.raio);
      if (dentro) {
        const contagem = Math.max(1, Math.min(this.n, Math.round(this.n * densidadeBase)));
        this._emitirDesenho(this.vaoGeral, contagem);
        chamadas = 1;
        instancias = contagem;
      } else if (!soSombra) {
        this.desenho.estatisticas.cortados++;
      }
    }
    if (!soSombra) {
      this.ultimasChamadas = chamadas;
      this.ultimasInstancias = instancias;
      this.ultimosTriangulos = Math.round((this.malha.n / 3) * instancias);
    }
  }

  /**
   * Executa a chamada WebGL instanciada e contabiliza nas estatísticas do motor.
   * @param {WebGLVertexArrayObject} vao
   * @param {number} contagem
   */
  _emitirDesenho(vao, contagem) {
    const contexto = this.contexto;
    contexto.bindVertexArray(vao);
    if (this.desenho._modo === "arame" && !this.material.ferramenta) {
      const arestas = this.desenho._arestasDe(this.malha);
      contexto.bindBuffer(contexto.ELEMENT_ARRAY_BUFFER, arestas.b);
      contexto.drawElementsInstanced(contexto.LINES, arestas.n, this.malha.tipo, 0, contagem);
      contexto.bindBuffer(contexto.ELEMENT_ARRAY_BUFFER, this.malha.indices);
    } else {
      contexto.drawElementsInstanced(contexto.TRIANGLES, this.malha.n, this.malha.tipo, 0, contagem);
    }
    this.desenho._contar(this.material, (this.malha.n / 3) * contagem, contagem);
  }

  /** Liberta os VAOs dos blocos espaciais. */
  _limparBlocos() {
    if (!this.blocos) return;
    for (const bloco of this.blocos) this.contexto.deleteVertexArray(bloco.vao);
    this.blocos = null;
  }

  /** Remove o conjunto e devolve todos os buffers e VAOs à placa gráfica. */
  remover() {
    if (this.morto) return;
    this.morto = true;
    this._limparBlocos();
    this.contexto.deleteVertexArray(this.vaoGeral);
    this.contexto.deleteBuffer(this.bufT);
    this.contexto.deleteBuffer(this.bufE);
    this.desenho._multiMalhas.delete(this);
  }
}
