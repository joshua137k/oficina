// Junta malhas paradas do mesmo material num só buffer e desenha-as com uma chamada (WEBGL_multi_draw).
// Cada peça continua a ser cortada sozinha. Uma peça que mexe, muda de cor, se esconde ou é removida deixa logo de
// contar no grupo e volta a desenhar-se à parte: o grupo não se refaz por causa dela.
// Sem a extensão, não faz nada.

/** Fotogramas que uma peça tem de estar quieta para entrar num grupo. Dobra cada vez que ela sai. */
const ESPERA = 30;
const ESPERA_MAXIMA = 1920;
/** De quantos em quantos fotogramas se procuram peças novas. */
const PROCURAR = 15;
/** Com menos peças do que isto, um grupo não poupa nada. */
const PECAS_MINIMAS = 3;
/** Uma malha maior do que isto já gasta bem a chamada dela. */
const VERTICES_POR_PECA = 3000;
/** O que se copia num fotograma, no máximo. Um grupo novo nunca passa disto. */
const VERTICES_POR_GRUPO = 12000;

/**
 * Uma peça dentro de um grupo.
 * @typedef {object} Entrada
 * @property {object} lote
 * @property {object} grupo
 * @property {number} versao Do lote, quando entrou.
 * @property {number} mudancas Da malha, quando entrou.
 * @property {number} onde Em bytes, nos índices do grupo.
 * @property {number} quantos Índices.
 */

/**
 * Os arrays de um grupo, à espera de irem para a placa.
 * @param {number} vertices
 * @param {number} indices
 */
function criarArrays(vertices, indices) {
  return {
    posicao: new Float32Array(vertices * 3),
    normal: new Float32Array(vertices * 3),
    uv: new Float32Array(vertices * 2),
    cor: new Float32Array(vertices * 4),
    indices: new Uint32Array(indices),
  };
}

/**
 * Escreve um vetor rodado por um quaternião.
 * @param {Float32Array} para
 * @param {number} onde
 * @param {Float32Array} giro O quaternião está em 4..7.
 * @param {number} x
 * @param {number} y
 * @param {number} z
 */
function escreverRodado(para, onde, giro, x, y, z) {
  const qx = giro[4];
  const qy = giro[5];
  const qz = giro[6];
  const qw = giro[7];
  const ax = qy * z - qz * y + qw * x;
  const ay = qz * x - qx * z + qw * y;
  const az = qx * y - qy * x + qw * z;
  para[onde] = x + 2 * (qy * az - qz * ay);
  para[onde + 1] = y + 2 * (qz * ax - qx * az);
  para[onde + 2] = z + 2 * (qx * ay - qy * ax);
}

/**
 * Passa uma peça para o espaço do mundo, com a cor da cópia.
 * As contas são as do shader (ver objeto() em shaders.js).
 * @param {object} lote
 * @param {ReturnType<typeof criarArrays>} para
 * @param {number} primeiro O primeiro vértice dela no grupo.
 */
function copiarVertices(lote, para, primeiro) {
  const { posicao, normal, uv, cor } = lote.malha.geo;
  const { t, e } = lote;
  const vertices = posicao.length / 3;
  for (let i = 0; i < vertices; i++) {
    const de = i * 3;
    const onde = (primeiro + i) * 3;
    escreverRodado(para.posicao, onde, t, posicao[de] * e[0], posicao[de + 1] * e[1], posicao[de + 2] * e[2]);
    para.posicao[onde] += t[0];
    para.posicao[onde + 1] += t[1];
    para.posicao[onde + 2] += t[2];
    // sem normais, a placa recebe 0,577 em cada eixo (ver _malhaDe)
    const nx = normal ? normal[de] : 0.577;
    const ny = normal ? normal[de + 1] : 0.577;
    const nz = normal ? normal[de + 2] : 0.577;
    escreverRodado(para.normal, onde, t, nx / e[0], ny / e[1], nz / e[2]);
    acertarTamanho(para.normal, onde);
    if (uv) {
      para.uv[(primeiro + i) * 2] = uv[i * 2];
      para.uv[(primeiro + i) * 2 + 1] = uv[i * 2 + 1];
    }
    for (let k = 0; k < 4; k++)
      para.cor[(primeiro + i) * 4 + k] = (cor ? cor[i * 4 + k] : 1) * e[4 + k];
  }
}

/** Uma normal passa a ter comprimento 1, como no shader. @param {Float32Array} normais @param {number} onde */
function acertarTamanho(normais, onde) {
  const tamanho = Math.hypot(normais[onde], normais[onde + 1], normais[onde + 2]) || 1;
  normais[onde] /= tamanho;
  normais[onde + 1] /= tamanho;
  normais[onde + 2] /= tamanho;
}

/** Os grupos de peças paradas de um Desenho3D. */
export class MultiDesenho {
  /** @param {import("./desenho3d.js").Desenho3D} desenho */
  constructor(desenho) {
    this.desenho = desenho;
    this.gl = desenho.gl;
    this.ext = this.gl.getExtension("WEBGL_multi_draw");
    /** @type {Set<object>} */
    this.grupos = new Set();
    /** @type {object[][]} Listas de lotes à espera de virar grupo: faz-se uma por fotograma. */
    this._porFazer = [];
    /** @type {number} Muda em cada passagem: diz se um grupo já foi desenhado nela. */
    this._passagem = 0;
    /** @type {WebGLBuffer | null} O sítio de uma cópia que não mexe em nada: os vértices já estão no mundo. */
    this._sitio = null;
    /** @type {WebGLBuffer | null} A escala e a cor dessa cópia. */
    this._escala = null;
  }

  // só existe enquanto houver grupos
  _criarIdentidade() {
    const { gl } = this;
    const criar = (valores) => {
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(valores), gl.STATIC_DRAW);
      return buffer;
    };
    this._sitio = criar([0, 0, 0, 1, 0, 0, 0, 1]);
    this._escala = criar([1, 1, 1, 0, 1, 1, 1, 1]);
  }

  /**
   * Esta peça pode ir para um grupo? Fica de fora tudo o que o shader não consegue refazer a partir do mundo.
   * @param {object} lote
   * @returns {boolean}
   */
  _podeEntrar(lote) {
    const { malha, material } = lote;
    if (lote.n !== 1 || lote.uso !== "" || lote.juntas || lote.gravada || lote.espelhado) return false;
    if (lote.deNivel || malha.geo.viva || malha.geo.ossos) return false;
    if (malha.geo.posicao.length > VERTICES_POR_PECA * 3) return false;
    // o vértice do jogo conta com a posição e a normal da malha, e o ruído com a posição dela
    if (material.vertice || material.fragmento || material.defines.includes("RUIDO")) return false;
    // os transparentes desenham-se pela ordem em que estão
    if (material.transparente || material.fundo || material.ferramenta) return false;
    return lote.e[3] === 0 && lote.t[3] === 1;
  }

  /**
   * O grupo em que esta peça está, se ainda está como entrou.
   * @param {object} lote
   * @returns {object | null}
   */
  grupoDe(lote) {
    const entrada = lote._noGrupo;
    return entrada && this._vale(entrada) ? entrada.grupo : null;
  }

  /** @param {Entrada} entrada @returns {boolean} */
  _vale({ lote, versao, mudancas }) {
    return lote.versao === versao && lote.n === 1 && !lote.morto && (lote.malha.mudancas ?? 0) === mudancas;
  }

  /**
   * Uma vez por fotograma: procura peças que já pararam e faz, no máximo, um grupo.
   * @param {object[]} ativos Os lotes com alguma cópia.
   */
  atualizar(ativos) {
    if (!this.ext) return;
    if (this.desenho._vez % PROCURAR === 0) {
      this._desfazerVazios();
      this._procurar(ativos);
      return;
    }
    const lista = this._porFazer.pop();
    if (lista) this._criarGrupo(lista.filter((lote) => this._parada(lote)));
  }

  // um grupo com mais de metade das peças fora ocupa memória para nada: as que restam entram noutro
  _desfazerVazios() {
    for (const grupo of this.grupos) {
      const restam = grupo.entradas.filter((entrada) => this._vale(entrada)).length;
      if (restam < PECAS_MINIMAS || restam * 2 < grupo.entradas.length) this._apagarGrupo(grupo);
    }
  }

  /** @param {object} lote @returns {boolean} Parada há tempo que chegue, e fora de um grupo. */
  _parada(lote) {
    return (
      lote._versaoVista === lote.versao &&
      this.desenho._vez - lote._paradaDesde >= (lote._esperaGrupo ?? ESPERA) &&
      !lote.morto &&
      !this.grupoDe(lote) &&
      this._podeEntrar(lote)
    );
  }

  /** @param {object[]} ativos */
  _procurar(ativos) {
    /** @type {Map<string, object[]>} */
    const porMaterial = new Map();
    for (const lote of ativos) {
      if (lote._versaoVista !== lote.versao) {
        if (lote._noGrupo) lote._esperaGrupo = Math.min(ESPERA_MAXIMA, (lote._esperaGrupo ?? ESPERA) * 2);
        lote._noGrupo = null;
        lote._versaoVista = lote.versao;
        lote._paradaDesde = this.desenho._vez;
        continue;
      }
      if (!this._parada(lote)) continue;
      const chave = `${lote.material.id}|${lote.grupoVisual}`;
      const lista = porMaterial.get(chave);
      if (lista) lista.push(lote);
      else porMaterial.set(chave, [lote]);
    }
    this._porFazer = [...porMaterial.values()].flatMap((lista) => this._repartir(lista));
  }

  /**
   * Parte uma lista em grupos que se copiam num só fotograma sem se notar.
   * @param {object[]} lista
   * @returns {object[][]}
   */
  _repartir(lista) {
    const grupos = [];
    let atual = [];
    let vertices = 0;
    for (const lote of lista) {
      const dele = lote.malha.geo.posicao.length / 3;
      if (vertices + dele > VERTICES_POR_GRUPO) {
        grupos.push(atual);
        atual = [];
        vertices = 0;
      }
      atual.push(lote);
      vertices += dele;
    }
    grupos.push(atual);
    return grupos.filter((grupo) => grupo.length >= PECAS_MINIMAS);
  }

  /** @param {object[]} lotes */
  _criarGrupo(lotes) {
    if (lotes.length < PECAS_MINIMAS) return;
    const contar = (quantos) => lotes.reduce((soma, lote) => soma + quantos(lote.malha), 0);
    const arrays = criarArrays(
      contar((malha) => malha.geo.posicao.length / 3),
      contar((malha) => malha.n),
    );
    const grupo = { entradas: [], quantos: null, onde: null, vao: null, buffers: [], passagem: -1 };
    let vertices = 0;
    let indices = 0;
    for (const lote of lotes) {
      const { malha } = lote;
      copiarVertices(lote, arrays, vertices);
      for (let i = 0; i < malha.n; i++) arrays.indices[indices + i] = malha.geo.indices[i] + vertices;
      lote._noGrupo = {
        lote,
        grupo,
        versao: lote.versao,
        mudancas: malha.mudancas ?? 0,
        onde: indices * 4,
        quantos: malha.n,
      };
      grupo.entradas.push(lote._noGrupo);
      vertices += malha.geo.posicao.length / 3;
      indices += malha.n;
    }
    grupo.quantos = new Int32Array(lotes.length);
    grupo.onde = new Int32Array(lotes.length);
    this._enviar(grupo, arrays);
    this.grupos.add(grupo);
  }

  /** @param {object} grupo @param {ReturnType<typeof criarArrays>} arrays */
  _enviar(grupo, arrays) {
    const { gl } = this;
    if (!this._sitio) this._criarIdentidade();
    grupo.vao = gl.createVertexArray();
    gl.bindVertexArray(grupo.vao);
    const enviar = (alvo, dados) => {
      const buffer = gl.createBuffer();
      gl.bindBuffer(alvo, buffer);
      gl.bufferData(alvo, dados, gl.STATIC_DRAW);
      grupo.buffers.push(buffer);
    };
    const { posicao, normal, uv, cor } = arrays;
    for (const [local, dados, numeros] of [[0, posicao, 3], [1, normal, 3], [2, uv, 2], [3, cor, 4]]) {
      enviar(gl.ARRAY_BUFFER, dados);
      gl.enableVertexAttribArray(local);
      gl.vertexAttribPointer(local, numeros, gl.FLOAT, false, 0, 0);
    }
    enviar(gl.ELEMENT_ARRAY_BUFFER, arrays.indices);
    for (const [buffer, primeiro] of [[this._sitio, 4], [this._escala, 6]]) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      for (let i = 0; i < 2; i++) {
        gl.enableVertexAttribArray(primeiro + i);
        gl.vertexAttribPointer(primeiro + i, 4, gl.FLOAT, false, 32, i * 16);
        gl.vertexAttribDivisor(primeiro + i, 1);
      }
    }
    gl.bindVertexArray(null);
  }

  /** Vai começar uma passagem: nela, cada grupo desenha-se uma vez. */
  comecarPassagem() {
    this._passagem++;
  }

  /** Este grupo já foi desenhado nesta passagem? @param {object} grupo */
  jaDesenhado(grupo) {
    return grupo.passagem === this._passagem;
  }

  /**
   * Desenha as peças de um grupo que ainda valem e que a câmara vê.
   * @param {object} grupo
   * @param {Float32Array} planos
   * @param {object | null} paredes
   * @param {number} cortePx2
   */
  desenharGrupo(grupo, planos, paredes, cortePx2) {
    grupo.passagem = this._passagem;
    const { desenho, gl } = this;
    let pecas = 0;
    let indices = 0;
    for (const entrada of grupo.entradas) {
      if (!this._vale(entrada)) continue;
      if (desenho._foraDeVista(entrada.lote, planos, paredes, cortePx2)) {
        desenho.estatisticas.cortados++;
        continue;
      }
      grupo.quantos[pecas] = entrada.quantos;
      grupo.onde[pecas] = entrada.onde;
      indices += entrada.quantos;
      pecas++;
    }
    if (!pecas) return;
    gl.bindVertexArray(grupo.vao);
    this.ext.multiDrawElementsWEBGL(
      gl.TRIANGLES,
      grupo.quantos,
      0,
      gl.UNSIGNED_INT,
      grupo.onde,
      0,
      pecas,
    );
    desenho._contar(grupo.entradas[0].lote.material, indices / 3, pecas);
  }

  /** @param {object} grupo */
  _apagarGrupo(grupo) {
    const { gl } = this;
    gl.deleteVertexArray(grupo.vao);
    for (const buffer of grupo.buffers) gl.deleteBuffer(buffer);
    for (const entrada of grupo.entradas)
      if (entrada.lote._noGrupo === entrada) entrada.lote._noGrupo = null;
    this.grupos.delete(grupo);
    if (this.grupos.size) return;
    gl.deleteBuffer(this._sitio);
    gl.deleteBuffer(this._escala);
    this._sitio = this._escala = null;
  }

  apagarGrupos() {
    for (const grupo of this.grupos) this._apagarGrupo(grupo);
    this._porFazer = [];
  }
}
