// As malhas e os lotes na memória da placa: criar, mudar e largar o que já ninguém usa.
import { DesenhoProgramas } from "./desenho-programas.js";
import * as malhas from "./malhas.js";
import { UNIDADE_FORMAS } from "./desenho-partilhado.js";
import { Lote } from "./desenho-lote.js";
import { imagemDasFormas } from "./formas.js";

/** O que o Desenho3D sabe de malhas e de lotes. */
export class DesenhoMalhas extends DesenhoProgramas {
  _malhaDe(geo) {
    let m = this._malhasGpu.get(geo);
    if (m) return m;
    const gl = this.gl;
    const n = geo.posicao.length / 3;
    gl.bindVertexArray(null);
    const atributos = [];
    const atributo = (local, dados, comp, tipo = gl.FLOAT, inteiro = false) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, dados, geo.viva ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
      atributos.push([local, b, comp, tipo, false, inteiro]);
    };
    atributo(0, geo.posicao, 3);
    atributo(1, geo.normal ?? new Float32Array(n * 3).fill(0.577), 3);
    atributo(2, geo.uv ?? new Float32Array(n * 2), 2);
    if (geo.cor) atributo(3, geo.cor, 4);
    if (geo.ossos) {
      atributo(
        8,
        geo.ossos instanceof Uint16Array ? geo.ossos : Uint16Array.from(geo.ossos),
        4,
        gl.UNSIGNED_SHORT,
        true,
      );
      atributo(9, geo.pesos, 4);
    }
    const idx = n < 65536 ? Uint16Array.from(geo.indices) : Uint32Array.from(geo.indices);
    const indices = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    m = {
      id: this._nMalhas++,
      geo,
      atributos,
      indices,
      n: geo.viva ? (geo.usados ?? idx.length) : idx.length,
      tipo: n < 65536 ? gl.UNSIGNED_SHORT : gl.UNSIGNED_INT,
      comOssos: !!geo.ossos,
      // as formas precisam dos ossos: os pesos viajam com eles
      texFormas: geo.formas && geo.ossos ? this._imagemDasFormas(geo.formas) : null,
      limites: null,
    };
    // geo.limites = { min, max }: quando há uma só cópia, não é desenhada se estiver fora de vista
    if (geo.limites) {
      const { min, max } = geo.limites;
      m.limites = {
        x: (min[0] + max[0]) / 2,
        y: (min[1] + max[1]) / 2,
        z: (min[2] + max[2]) / 2,
        raio: Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2,
      };
    }
    this._malhasGpu.set(geo, m);
    this._lembrar(this._todasMalhas, m);
    this._malhasPerdidas.register(m, 0, m);
    this.estatisticas.malhas++;
    return m;
  }

  _imagemDasFormas(formas) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + UNIDADE_FORMAS);
    const imagem = imagemDasFormas(gl, formas);
    gl.activeTexture(gl.TEXTURE0);
    return imagem;
  }

  /**
   * Uma malha viva: a forma muda a cada fotograma (rastos, cordas, panos, água feita à mão).
   *   const m = render.malhaViva({ vertices: 64, indices: 180 });  // o máximo que vai precisar
   *   const o = render.criar(m, material);
   *   m.posicao.set(...); m.indices.set(...); render.atualizarMalha(m, { indices: 90 });  // só desenha os primeiros 90
   * Escreve nos arrays (posicao, normal, uv, cor, indices) e chama atualizarMalha. Os arrays têm tamanho fixo.
   */
  malhaViva({ vertices, indices }) {
    if (!(vertices > 0 && indices > 0))
      throw new Error("malhaViva: dá o número máximo de «vertices» e de «indices»");
    return {
      viva: true,
      posicao: new Float32Array(vertices * 3),
      normal: new Float32Array(vertices * 3),
      uv: new Float32Array(vertices * 2),
      cor: new Float32Array(vertices * 4).fill(1),
      indices: new Uint32Array(indices),
    };
  }

  /** Apaga alguns triângulos de uma malha parada (índices de «de» a «de + n»), sem a refazer. */
  apagarTriangulos(geo, de, n) {
    geo.indices.fill(0, de, de + n);
    const m = this._malhasGpu.get(geo);
    const gl = this.gl;
    if (!m || gl.isContextLost()) return;
    this._malhaMudou(m);
    const zeros = m.tipo === gl.UNSIGNED_SHORT ? new Uint16Array(n) : new Uint32Array(n);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.indices);
    gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, de * zeros.BYTES_PER_ELEMENT, zeros);
  }

  /**
   * Envia só alguns vértices de uma malha parada cujos arrays mudaram (um terreno que se escava): partes = [[o primeiro, quantos], ...].
   * Numa malha parada é preciso passar por aqui: o tamanho dela, a sombra e o que ela tapa também se refazem.
   */
  atualizarParte(geo, partes) {
    const m = this._malhasGpu.get(geo);
    const gl = this.gl;
    if (!m) return; // ainda não foi desenhada: vai certa quando for
    if (!gl.isContextLost()) {
      gl.bindVertexArray(null);
      const fonte = [geo.posicao, geo.normal, geo.uv, geo.cor];
      for (const [local, buffer, comp] of m.atributos) {
        if (!fonte[local]) continue;
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        for (const [de, n] of partes)
          gl.bufferSubData(gl.ARRAY_BUFFER, de * comp * 4, fonte[local], de * comp, n * comp);
      }
    }
    m.raioOrigem = undefined;
    m.bola = m.caixa = null;
    this._malhaMudou(m);
    for (const l of this._ordem)
      if (l.malha === m) {
        l.parede = l._parede();
        l.zonas = null;
        l._bola = null;
        l._bolaVersao = -1;
        for (const o of l.objetos) if (o._medidas) o._medidas = null;
      }
    this._sombraLongeVelha = true;
  }

  // a forma de uma malha parada mudou: o que se guardou dela (grupos, mapa de sombras, mapa de paredes) já não serve
  _malhaMudou(m) {
    m.mudancas = (m.mudancas ?? 0) + 1;
    this._sombraAntes.mapa = null;
    if (this._paredesUsadas) this._paredesUsadas.length = 0;
  }

  /** Envia para a placa gráfica o que mudou numa malha viva. `vertices` e `indices` dizem quantos estão em uso (por omissão, todos). */
  atualizarMalha(geo, { vertices = geo.posicao.length / 3, indices = geo.indices.length } = {}) {
    if (!geo.viva)
      throw new Error("atualizarMalha: só para malhas criadas com render.malhaViva(...)");
    if (vertices * 3 > geo.posicao.length || indices > geo.indices.length)
      throw new Error("atualizarMalha: passa do máximo dado em malhaViva");
    const gl = this.gl;
    const m = this._malhaDe(geo);
    const fonte = [geo.posicao, geo.normal, geo.uv, geo.cor];
    gl.bindVertexArray(null);
    for (const [local, buffer, comp] of m.atributos) {
      if (!fonte[local] || !vertices) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, fonte[local], 0, vertices * comp);
    }
    if (indices) {
      const dados =
        m.tipo === gl.UNSIGNED_SHORT
          ? (m.curtos ||= new Uint16Array(geo.indices.length))
          : geo.indices;
      if (dados !== geo.indices) for (let i = 0; i < indices; i++) dados[i] = geo.indices[i];
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.indices);
      gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, dados, 0, indices);
    }
    m.n = geo.usados = indices;
  }

  // tira da cena os grupos que «quem» escolher; os objetos deles deixam de existir
  _tirarLotes(quem) {
    for (const o of [...this._lods]) if (o._niveis.some((n) => quem(n.lote))) o.remover();
    let tirou = false;
    for (const [chave, lote] of this._lotes) {
      if (!quem(lote)) continue;
      for (const o of lote.objetos) {
        o._i = -1;
        if (o.dono) continue; // a fatia de um LOD: o dono já foi removido em cima
        o.vivo = false;
        this._seguem.delete(o);
      }
      lote.apagar();
      this._lotes.delete(chave);
      tirou = true;
    }
    if (tirou) {
      this._ordem = this._ordem.filter((l) => !l.morto);
      this._ativosSujo = true;
    }
    for (const [chave, lote] of this._lotesLonge)
      if (quem(lote)) {
        lote.apagar();
        this._lotesLonge.delete(chave);
      }
    this._sombraLongeVelha = true;
  }

  _largarMalha(m) {
    for (const a of m.atributos) this.gl.deleteBuffer(a[1]);
    this.gl.deleteBuffer(m.indices);
    if (m.texFormas) this.gl.deleteTexture(m.texFormas);
    if (m.arestas) {
      this.gl.deleteBuffer(m.arestas.b);
      this._comArestas?.delete(m);
    }
    if (this._malhasGpu.get(m.geo) !== m) return;
    this._malhasGpu.delete(m.geo);
    this._malhasPerdidas.unregister(m);
    this.estatisticas.malhas--;
  }

  /** Memória reservada na placa gráfica, em bytes: malhas, texturas, sombras, alvos de imagem e o próprio ecrã. */
  memoriaGpu() {
    const gl = this.gl;
    return (this.estatisticas.memoriaGpu =
      this._memoria.total() +
      gl.drawingBufferWidth * gl.drawingBufferHeight * 4 * (this.suave ? 4 : 1) * 2);
  }

  /**
   * Varre o que já serviu e agora não é de nenhum objeto vivo: malhas, materiais, programas e texturas. Devolve quantos de cada.
   * A árvore de cenas chama-o a cada troca de cena. Se trocas de lugar à mão, chama-o depois de montares o lugar novo:
   * o que os dois têm em comum fica. Nada se estraga: o que for preciso outra vez volta a ser enviado sozinho.
   */
  libertarSemUso() {
    const e = this.estatisticas;
    const antes = {
      texturas: e.texturas,
      malhas: e.malhas,
      buffers: e.buffers,
      programas: e.programas,
    };
    const malhas = new Set();
    const materiais = new Set();
    const texturas = new Set();
    this._varrerLotes(true);
    for (const l of this._ordem) {
      malhas.add(l.malha);
      materiais.add(l.material);
    }
    for (const mm of this._multiMalhas) {
      malhas.add(mm.malha);
      materiais.add(mm.material);
    }
    for (const [chave, l] of this._lotesLonge)
      if (!malhas.has(l.malha) || !materiais.has(l.material)) {
        l.apagar();
        this._lotesLonge.delete(chave);
        this._sombraLongeVelha = true;
      }
    const cada = (lista, faz) => {
      for (const r of lista) {
        const x = r.deref();
        if (x) faz(x, r);
        else lista.delete(r);
      }
    };
    cada(this._todasMalhas, (m, r) => {
      if (malhas.has(m)) return;
      if (this._malhasGpu.get(m.geo) === m) this._largarMalha(m);
      this._todasMalhas.delete(r);
    });
    // um material feito e ainda não usado está à espera da vez dele: fica
    cada(this._todosMateriais, (m) => {
      if (m._usado && !materiais.has(m) && m !== this._padrao) return this._largarMaterial(m, true);
      for (const t of [m.textura, ...Object.values(m.uniforms)]) if (t?.t) texturas.add(t);
    });
    // só se tira o que se sabe refazer: com a imagem fechada ou esquecida, a textura é de quem a fez
    cada(this._todasTexturas, (t) => {
      if (t.t && t.usada && t.imagem?.width && !texturas.has(t)) this._tirarDaPlaca(t);
    });
    for (const k in antes) antes[k] -= e[k];
    return antes;
  }

  // grupos onde já não há objetos, nem escondidos: passado um bocado (ou já), saem da placa
  _varrerLotes(ja = false) {
    let tirou = false;
    for (const [chave, l] of this._lotes) {
      if (l.usos > 0) {
        l._semUso = 0;
        continue;
      }
      if (!ja && (l._semUso += 1) < 10) continue;
      l.apagar();
      this._lotes.delete(chave);
      tirou = true;
    }
    if (tirou) {
      this._ordem = this._ordem.filter((l) => !l.morto);
      this._ativosSujo = true;
    }
    for (const [chave, l] of this._lotesLonge)
      if (!l.n) {
        l.apagar();
        this._lotesLonge.delete(chave);
      }
  }

  /** Atualiza a contagem de utilizadores de um objeto no seu lote (ou nos níveis de LOD). */
  usar(o, quantos) {
    return this._usar(o, quantos);
  }
  // conta quem usa cada grupo de cópias: todos os níveis de um LOD, e não só o que está à vista
  _usar(o, quantos) {
    if (!o._niveis) {
      o._lote.usos += quantos;
      return;
    }
    for (const n of o._niveis)
      for (const l of n.camara || n.sombra
        ? [n.camara?.fixo, n.camara?.troca, n.sombra?.fixo, n.sombra?.troca]
        : [n.lote])
        if (l) l.usos += quantos;
  }

  /**
   * Apaga da placa gráfica uma malha que já não vais usar (malhas refeitas, como pedaços de um mundo).
   * Os objetos que a usavam deixam de existir.
   */
  libertarMalha(geo) {
    const m = this._malhasGpu.get(geo);
    if (!m) return;
    this._tirarLotes((l) => l.malha === m);
    this._largarMalha(m);
  }

  /**
   * O que se criar lá dentro fica neste grupo visual: uma câmara com o nome dele em «naoVe» não o
   * desenha. A sombra fica. Cada grupo tem os seus lotes, por isso escondê-lo não custa nada.
   *   render.comGrupoVisual("telhados", () => render.criar(malha, material));
   * @template Resultado
   * @param {string} grupo "" é nenhum.
   * @param {() => Resultado} fazer
   * @returns {Resultado}
   */
  comGrupoVisual(grupo, fazer) {
    const antes = this._grupoVisual;
    this._grupoVisual = grupo;
    try {
      return fazer();
    } finally {
      this._grupoVisual = antes;
    }
  }

  /**
   * A câmara de agora não quer ver isto?
   * @param {{ grupoVisual: string }} coisa Um lote, umas partículas, um fumo ou uma água.
   * @returns {boolean}
   */
  _naoSeVe({ grupoVisual }) {
    return !!grupoVisual && !!this.camara.naoVe?.includes(grupoVisual);
  }

  /** Obtém ou cria o lote partilhado para uma malha e material. */
  lote(geo, material, sombra, pele = "", juntas = 0, uso = "", espelhado = false) {
    return this._lote(geo, material, sombra, pele, juntas, uso, espelhado);
  }
  _lote(geo, material, sombra, pele = "", juntas = 0, uso = "", espelhado = false) {
    const malha = this._malhaDe(geo);
    const grupo = this._grupoVisual;
    const fim = (espelhado ? "|espelho" : "") + (grupo && `|grupo ${grupo}`);
    const chave = `${malha.id}|${material.id}|${+sombra}|${pele}|${uso}${fim}`;
    let l = this._lotes.get(chave);
    if (!l) {
      material._usado = true;
      if (material._nossas.soltas) {
        material._nossas.soltas = false;
        for (const t of material._nossas) t.usos++;
      }
      if (!this.adiarShaders && this._fotogramas) {
        this._pedirProgramas(material, malha.texFormas ? 2 : Number(juntas > 0), sombra, uso);
      }
      l = new Lote(this, malha, material, sombra, juntas, uso);
      l.pele = pele;
      l.grupoVisual = grupo;
      if (espelhado) {
        l.espelhado = true;
        l.parede = null;
      }
      this._lotes.set(chave, l);
      this._ordem.push(l);
      this._ordem.sort(
        (a, b) =>
          a.material.transparente - b.material.transparente ||
          b.material.colado - a.material.colado ||
          a.material.fundo - b.material.fundo ||
          a.material.id - b.material.id,
      );
      this._ativosSujo = true;
    }
    return l;
  }

  /**
   * Pede já os programas de um grupo novo, o da cor e o da sombra, para compilarem ao lado.
   * @param {object} material
   * @param {number} ossatura Ver Lote.ossatura.
   * @param {boolean} sombra
   * @param {string} uso Ver Lote.
   */
  _pedirProgramas(material, ossatura, sombra, uso) {
    const troca = uso === "troca" || uso === "sombraTroca";
    if (uso !== "sombra" && uso !== "sombraTroca") {
      this._programa(material, ossatura, true, troca);
    }
    if (sombra && !material.transparente) this._sombraDe(material, ossatura, true, troca);
  }

  /**
   * Lista compacta dos lotes com pelo menos uma cópia ativa (reconstruída só quando um lote fica vazio ou deixa de estar).
   * @returns {Lote[]}
   */
  _obterAtivos() {
    if (this._ativosSujo || !this._ativos) {
      this._ativos = this._ordem.filter((l) => l.n > 0);
      this._ativosSujo = false;
    }
    return this._ativos;
  }

  // o grupo igual a este, mas para as cópias do outro lado do espelho
  _outroLado(l) {
    const n = this.comGrupoVisual(l.grupoVisual, () =>
      this._lote(l.malha.geo, l.material, l.sombra, l.pele, l.juntas, l.uso, !l.espelhado),
    );
    n.trocaLado = true;
    n.deLod ||= l.deLod;
    n.deNivel ||= l.deNivel;
    return n;
  }

  _loteGravado(geo, material, sombra, gravacao) {
    const l = this._lote(geo, material, sombra, "gravada", gravacao.juntas);
    l.gravada = gravacao;
    l.texOssos = gravacao.tex.t;
    l.usos++;
    return l;
  }
}
