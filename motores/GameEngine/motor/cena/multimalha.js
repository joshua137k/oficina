// MultiMalha: nó de instâncias em GPU (equivalente ao MultiMeshInstance3D da Godot) com blocos espaciais.
import { No3D, P } from "./no3d.js";
import { PROPS_MATERIAL, materialDe, ficheirosDoMaterial } from "./materiais.js";
import { malhaDe } from "./malha.js";
import { criarAcaso } from "../extras/acaso.js";
import { corLinear } from "../core/mat.js";
import { multiplicar, partes, ponto } from "./contas.js";
import { eulerParaQuat } from "../r3d/multimalha.js";

const FORMAS = ["caixa", "esfera", "cilindro", "cone", "capsula", "plano", "modelo"];
const LADOS = { caixa: 1, esfera: 12, cilindro: 10, cone: 10, capsula: 10, plano: 1 };
const SEM_OSSOS = new WeakMap();

/**
 * Devolve em cache a geometria sem ossos/pesos para instancing rígido de modelos glTF.
 * @param {object} geo
 * @returns {object}
 */
function geoSemOssos(geo) {
  if (!geo.ossos && !geo.pesos) return geo;
  let limpa = SEM_OSSOS.get(geo);
  if (!limpa) {
    limpa = { ...geo, ossos: null, pesos: null };
    SEM_OSSOS.set(geo, limpa);
  }
  return limpa;
}

/**
 * Constrói a matriz 4x4 local de uma parte de modelo glTF a partir de (pos+quat, escala).
 * @param {ArrayLike<number>} transf
 * @param {ArrayLike<number>} esc
 * @returns {Float32Array}
 */
function matrizDaParte(transf, esc) {
  const mat = new Float32Array(16);
  const rotX = transf[4];
  const rotY = transf[5];
  const rotZ = transf[6];
  const rotW = transf[7];
  const eixos = [
    [1 - 2 * (rotY * rotY + rotZ * rotZ), 2 * (rotX * rotY + rotW * rotZ), 2 * (rotX * rotZ - rotW * rotY)],
    [2 * (rotX * rotY - rotW * rotZ), 1 - 2 * (rotX * rotX + rotZ * rotZ), 2 * (rotY * rotZ + rotW * rotX)],
    [2 * (rotX * rotZ + rotW * rotY), 2 * (rotY * rotZ - rotW * rotX), 1 - 2 * (rotX * rotX + rotY * rotY)],
  ];
  for (let eixo = 0; eixo < 3; eixo++) {
    for (let comp = 0; comp < 3; comp++) mat[eixo * 4 + comp] = eixos[eixo][comp] * esc[eixo];
    mat[eixo * 4 + 3] = 0;
  }
  mat.set([transf[0], transf[1], transf[2], 1], 12);
  return mat;
}

/**
 * Constrói a matriz 4x4 de uma instância a partir de posição, quaternião e escala.
 * @param {Float32Array} saida
 * @param {number[]} pos
 * @param {number[]} quat
 * @param {number[]} esc
 * @returns {Float32Array}
 */
function matrizInstancia(saida, pos, quat, esc) {
  const rotX = quat[0];
  const rotY = quat[1];
  const rotZ = quat[2];
  const rotW = quat[3];
  saida[0] = (1 - 2 * (rotY * rotY + rotZ * rotZ)) * esc[0];
  saida[1] = 2 * (rotX * rotY + rotW * rotZ) * esc[0];
  saida[2] = 2 * (rotX * rotZ - rotW * rotY) * esc[0];
  saida[3] = 0;
  saida[4] = 2 * (rotX * rotY - rotW * rotZ) * esc[1];
  saida[5] = (1 - 2 * (rotX * rotX + rotZ * rotZ)) * esc[1];
  saida[6] = 2 * (rotY * rotZ + rotW * rotX) * esc[1];
  saida[7] = 0;
  saida[8] = 2 * (rotX * rotZ + rotW * rotY) * esc[2];
  saida[9] = 2 * (rotY * rotZ - rotW * rotX) * esc[2];
  saida[10] = (1 - 2 * (rotX * rotX + rotY * rotY)) * esc[2];
  saida[11] = 0;
  saida[12] = pos[0];
  saida[13] = pos[1];
  saida[14] = pos[2];
  saida[15] = 1;
  return saida;
}

/**
 * Mistura duas cores lineares pelo fator t (0..1).
 * @param {number[]} corA
 * @param {number[]} corB
 * @param {number} fator
 * @returns {number[]}
 */
function misturarCor(corA, corB, fator) {
  return [
    corA[0] + (corB[0] - corA[0]) * fator,
    corA[1] + (corB[1] - corA[1]) * fator,
    corA[2] + (corB[2] - corA[2]) * fator,
  ];
}

/**
 * Escreve posição, rotação, escala e cor de uma instância nos buffers de uma camada.
 * @param {Float32Array} posicoes
 * @param {Float32Array} escalas
 * @param {number} indice
 * @param {number[]} pos
 * @param {number[]} quat
 * @param {number[]} esc
 * @param {number[]} corInst
 * @param {number} emissivo
 */
function gravarInstancia(posicoes, escalas, indice, pos, quat, esc, corInst, emissivo) {
  const off = indice * 8;
  posicoes[off] = pos[0];
  posicoes[off + 1] = pos[1];
  posicoes[off + 2] = pos[2];
  posicoes[off + 4] = quat[0];
  posicoes[off + 5] = quat[1];
  posicoes[off + 6] = quat[2];
  posicoes[off + 7] = quat[3];
  escalas[off] = esc[0];
  escalas[off + 1] = esc[1];
  escalas[off + 2] = esc[2];
  escalas[off + 3] = emissivo;
  escalas[off + 4] = corInst[0];
  escalas[off + 5] = corInst[1];
  escalas[off + 6] = corInst[2];
  escalas[off + 7] = 1;
}

/**
 * Nó de instâncias em GPU (equivalente ao MultiMeshInstance3D da Godot): desenha milhares de cópias
 * sem criar objetos JS por cópia, com divisão por blocos e frustum culling.
 */
export class MultiMalha extends No3D {
  /** @type {object | null} */ _terreno = null;
  /** @type {object[] | null} */ _camadas = null;
  /** @type {(Float32Array | null)[]} */ _locais = [];
  /** @type {Float32Array | null} */ _alturasBase = null;

  static juntavel = false;
  static descricao =
    "Desenha milhares de cópias da mesma malha ou modelo em buffers GPU compactos " +
    "(como o MultiMesh da Godot), com blocos espaciais e frustum culling.";
  static props = {
    oque: P.opcao("caixa", FORMAS, { grupo: "Forma", rotulo: "Malha" }),
    ficheiro: P.recurso("glb,gltf", {
      grupo: "Forma",
      rotulo: "Modelo",
      dica: "Usado quando «Malha» está em «modelo».",
    }),
    ...PROPS_MATERIAL,
    variarCor: P.sim(false, { grupo: "Material", rotulo: "Variar cor entre cópias" }),
    corB: P.cor("#8ecae6", { grupo: "Material", rotulo: "Segunda cor" }),
    sombra: P.sim(true, { grupo: "Forma", rotulo: "Faz sombra" }),
    modo: P.opcao("espalhar", ["espalhar", "grelha", "manual"], {
      grupo: "Instâncias",
      rotulo: "Distribuição",
      dica: "«manual» deixa o guião definir cada cópia via definir(i, { pos, rot, escala, cor }).",
    }),
    quantas: P.inteiro(500, { grupo: "Instâncias", min: 0, max: 100000 }),
    semente: P.inteiro(1, { grupo: "Instâncias", min: 0, max: 999999 }),
    area: P.numero(40, { grupo: "Instâncias", min: 1, max: 4000, passo: 1, unidade: "m" }),
    colunas: P.inteiro(20, { grupo: "Instâncias", min: 1, max: 500 }),
    espaco: P.numero(2, { grupo: "Instâncias", min: 0.05, max: 200, passo: 0.1, unidade: "m" }),
    escalas: P.vetor([0.8, 1.25], { grupo: "Instâncias", min: 0.01, passo: 0.05, rotulo: "Escala (de, a)" }),
    rodarY: P.sim(true, { grupo: "Instâncias", rotulo: "Rotação Y aleatória" }),
    terreno: P.no({ grupo: "Terreno", dica: "Assenta as cópias sobre o terreno escolhido (ou o 1.º da cena)." }),
    chao: P.opcao("qualquer", ["qualquer", "areia", "relva", "mata", "rocha", "neve", "fundo"], {
      grupo: "Terreno",
      rotulo: "Só neste chão",
    }),
    alturaMin: P.numero(-500, { grupo: "Terreno", min: -1000, max: 1000, unidade: "m" }),
    alturaMax: P.numero(500, { grupo: "Terreno", min: -1000, max: 1000, unidade: "m" }),
    inclinacaoMax: P.numero(0.6, { grupo: "Terreno", min: 0, max: 1, passo: 0.02 }),
    clareira: P.numero(0, { grupo: "Terreno", min: 0, max: 500, unidade: "m" }),
    tamanhoBloco: P.numero(16, {
      grupo: "Otimização",
      min: 4,
      max: 256,
      passo: 2,
      unidade: "m",
      rotulo: "Tamanho do bloco",
      dica: "Divide as instâncias em quadrados para cortar fora do ecrã sem percorrer cópia a cópia.",
    }),
    verAte: P.numero(0, {
      grupo: "Otimização",
      min: 0,
      max: 5000,
      passo: 5,
      unidade: "m",
      rotulo: "Ver até",
      dica: "0 vê sempre. Limita a distância de desenho para poupar GPU em Web/telemóvel.",
    }),
    densidadeLonge: P.numero(1, {
      grupo: "Otimização",
      min: 0.05,
      max: 1,
      passo: 0.05,
      rotulo: "Densidade ao longe",
      dica: "Fração das cópias desenhadas perto de «Ver até» (ex.: 0.35 reduz triângulos ao longe).",
    }),
  };

  /**
   * Lista de ficheiros externos usados por este nó.
   * @param {object} props
   * @returns {string[]}
   */
  static recursos(props) {
    return [
      ...(props.oque === "modelo" && props.ficheiro ? [props.ficheiro] : []),
      ...ficheirosDoMaterial(props),
    ];
  }

  /** Constrói as camadas GPU assim que a cena permite resolver o terreno. */
  construir() {
    if (this._pronto || this._refazer) this._montar();
  }

  /** Espera que todos os nós (como Terreno) estejam prontos antes de espalhar. */
  pronto() {
    this.arvore.depois(() => this.arvore && this._criarNoGrupo(() => this._montar()));
    super.pronto();
  }

  /** Resolve a lista de malhas, materiais e matrizes locais (forma simples ou partes de um modelo glTF). */
  _pecas() {
    const { render, recursos } = this.jogo;
    if (this.oque === "modelo") {
      if (!this.ficheiro) return [];
      const molde = render.modelo(recursos.get(this.ficheiro));
      const lista = molde._partes.map(({ obj, geo }) => ({
        geo: geoSemOssos(geo),
        mat: obj._lote.material,
        local: matrizDaParte(obj.t, obj.e),
      }));
      molde.remover();
      return lista;
    }
    return [
      {
        geo: malhaDe(render, this.oque, LADOS[this.oque] ?? 10),
        mat: materialDe(render, recursos, this),
        local: null,
      },
    ];
  }

  /** Calcula os pontos de colocação para os modos espalhar e grelha. */
  _pontos() {
    const total = Math.max(0, Math.round(this.quantas));
    if (this.modo === "manual" || total === 0) return [];
    const terrenoNo = (this.terreno ? this.obter(this.terreno) : null) ?? this.arvore.grupo("_terreno")[0];
    this._terreno = terrenoNo?.dados ? terrenoNo : null;
    const [centroX, , centroZ] = this.mundo;
    const foraClareira = (posX, posZ) =>
      this.clareira <= 0 || Math.hypot(posX - centroX, posZ - centroZ) >= this.clareira;
    if (this.modo === "grelha") {
      const colunas = Math.max(1, Math.round(this.colunas));
      const linhas = Math.ceil(total / colunas);
      const pontos = [];
      for (let i = 0; i < total; i++) {
        const localX = ((i % colunas) - (colunas - 1) * 0.5) * this.espaco;
        const localZ = (Math.floor(i / colunas) - (linhas - 1) * 0.5) * this.espaco;
        const mundo = ponto(this.matriz, [localX, 0, localZ]);
        if (this._terreno) {
          const altura = this._terreno.alturaEm(mundo[0], mundo[2]);
          if (Number.isFinite(altura)) mundo[1] = altura;
        }
        if (foraClareira(mundo[0], mundo[2])) pontos.push(mundo);
      }
      return pontos;
    }
    if (this._terreno) {
      return this._terreno.dados
        .pontos(total, {
          minAltura: this.alturaMin,
          maxAltura: this.alturaMax,
          maxInclinacao: this.inclinacaoMax,
          distancia: 0,
          semente: this.semente + "-mm",
        })
        .map((local) => ponto(this._terreno.matriz, local))
        .filter(
          (mundo) =>
            foraClareira(mundo[0], mundo[2]) &&
            (this.chao === "qualquer" || this._terreno.chaoEm(mundo[0], mundo[2]) === this.chao),
        );
    }
    const acaso = criarAcaso(this.semente + "-mm");
    const pontos = [];
    for (let i = 0; i < total; i++) {
      const local = [acaso.entre(-0.5, 0.5) * this.area, 0, acaso.entre(-0.5, 0.5) * this.area];
      const mundo = ponto(this.matriz, local);
      if (foraClareira(mundo[0], mundo[2])) pontos.push(mundo);
    }
    return pontos;
  }

  /** Cor base de cada cópia: modelos glTF mantêm branco [1,1,1] salvo tinta explícita ou variação. */
  _corBaseInstancia() {
    if (this.oque === "modelo" && !this.variarCor && this.cor === MultiMalha.props.cor.valor) {
      return [1, 1, 1];
    }
    return corLinear(this.cor);
  }

  /** Cria as camadas MultiMalhaGpu e preenche os buffers compactos respeitando a hierarquia glTF. */
  _montar() {
    this._limpar();
    const { render } = this.jogo;
    const pecas = this._pecas();
    if (!pecas.length) return;
    const pontos = this._pontos();
    const total = this.modo === "manual" ? Math.max(0, Math.round(this.quantas)) : pontos.length;
    this._locais = pecas.map((peca) => peca.local);
    this._camadas = pecas.map(({ geo, mat }) =>
      render.multiMalha(geo, mat, {
        sombra: this.sombra,
        visivel: this.visivelNoMundo,
        verAte: this.verAte,
        densidadeLonge: this.densidadeLonge,
        capacidade: total,
      }),
    );
    if (this.modo === "manual") {
      for (const camada of this._camadas) camada.enviar();
      return;
    }
    const acaso = criarAcaso(this.semente + "-mm-forma");
    const corA = this._corBaseInstancia();
    const corB = corLinear(this.corB);
    const minEsc = this.escalas[0] ?? 1;
    const maxEsc = this.escalas[1] ?? minEsc;
    const listasT = pecas.map(() => new Float32Array(total * 8));
    const listasE = pecas.map(() => new Float32Array(total * 8));
    const baseMat = new Float32Array(16);
    const resMat = new Float32Array(16);
    this._alturasBase = new Float32Array(total);
    for (let i = 0; i < total; i++) {
      const lugar = pontos[i];
      this._alturasBase[i] = lugar[1];
      const escala = acaso.entre(minEsc, maxEsc);
      const escVec = [escala, escala, escala];
      const quat = eulerParaQuat([0, this.rodarY ? acaso.n() * 360 : 0, 0]);
      const corInst = this.variarCor ? misturarCor(corA, corB, acaso.n()) : corA;
      matrizInstancia(baseMat, lugar, quat, escVec);
      for (let qual = 0; qual < pecas.length; qual++) {
        const local = pecas[qual].local;
        if (local) {
          multiplicar(resMat, baseMat, local);
          const dec = partes(resMat);
          gravarInstancia(listasT[qual], listasE[qual], i, dec.pos, dec.quat, dec.escala, corInst, this.emissivo ?? 0);
        } else {
          gravarInstancia(listasT[qual], listasE[qual], i, lugar, quat, escVec, corInst, this.emissivo ?? 0);
        }
      }
    }
    this._camadas.forEach((camada, indice) => {
      camada.definirTudo(listasT[indice], listasE[indice], total);
      camada.particionar(this.tamanhoBloco, this.semente + indice);
    });
  }

  /** Reconstroi a distribuição após alterações de terreno no editor. */
  _refazerEspalhamento() {
    this._montar();
  }

  /** Reassenta as instâncias quando o terreno é esculpido. @param {object} terreno */
  _assentar(terreno) {
    if (this._terreno !== terreno || !this._camadas?.length) return;
    this._montar();
  }

  /** Número atual de instâncias no buffer. */
  get contagem() {
    return this._camadas?.[0]?.n ?? 0;
  }

  /** Estatísticas vivas do último fotograma (chamadas, instâncias e triângulos). */
  get estatisticas() {
    let chamadas = 0;
    let triangulos = 0;
    let instancias = 0;
    for (const camada of this._camadas ?? []) {
      chamadas += camada.ultimasChamadas;
      triangulos += camada.ultimosTriangulos;
      instancias = Math.max(instancias, camada.ultimasInstancias);
    }
    return { chamadas, triangulos, instancias };
  }

  /**
   * Altera o número de instâncias em modo manual ou dinâmico.
   * @param {number} total
   */
  redimensionar(total) {
    for (const camada of this._camadas ?? []) camada.redimensionar(total);
  }

  /**
   * Define a transformação e a cor de uma instância pelo índice, compondo a hierarquia glTF se existir.
   * @param {number} indice
   * @param {object} dados
   */
  definir(indice, dados) {
    const camadas = this._camadas ?? [];
    if (!camadas.length) return;
    const temLocal = this._locais.some(Boolean);
    if (!temLocal) {
      for (const camada of camadas) camada.definir(indice, dados);
      return;
    }
    const baseMat = new Float32Array(16);
    const resMat = new Float32Array(16);
    const pos = dados.pos ?? [0, 0, 0];
    const quat = dados.quat ?? (dados.rot ? eulerParaQuat(dados.rot) : [0, 0, 0, 1]);
    const esc =
      dados.escala === undefined
        ? [1, 1, 1]
        : Array.isArray(dados.escala)
          ? dados.escala
          : [dados.escala, dados.escala, dados.escala];
    matrizInstancia(baseMat, pos, quat, esc);
    camadas.forEach((camada, qual) => {
      const local = this._locais[qual];
      if (!local) {
        camada.definir(indice, dados);
        return;
      }
      multiplicar(resMat, baseMat, local);
      const dec = partes(resMat);
      camada.definir(indice, { ...dados, pos: dec.pos, quat: dec.quat, escala: dec.escala });
    });
  }

  /**
   * Lê posição, escala e cor atuais de uma instância.
   * @param {number} indice
   * @returns {{ pos: number[], escala: number[], cor: number[] } | null}
   */
  ler(indice) {
    const camada = this._camadas?.[0];
    if (!camada || indice < 0 || indice >= camada.n) return null;
    const off = indice * 8;
    return {
      pos: [camada.t[off], camada.t[off + 1], camada.t[off + 2]],
      escala: [camada.e[off], camada.e[off + 1], camada.e[off + 2]],
      cor: [camada.e[off + 4], camada.e[off + 5], camada.e[off + 6]],
    };
  }

  /**
   * Esconde uma instância sem realocar os buffers.
   * @param {number} indice
   */
  esconder(indice) {
    for (const camada of this._camadas ?? []) camada.esconder(indice);
  }

  /** Envia as alterações feitas via definir() para a GPU. */
  enviar() {
    for (const camada of this._camadas ?? []) camada.enviar();
  }

  /**
   * Reorganiza os blocos espaciais após alterar posições por código.
   * Atenção: agrupa por célula XZ (reordenando os índices das instâncias).
   */
  reorganizarBlocos() {
    for (const camada of this._camadas ?? []) camada.particionar(this.tamanhoBloco, this.semente);
  }

  /** Liberta todas as camadas GPU. */
  _limpar() {
    for (const camada of this._camadas ?? []) camada.remover();
    this._camadas = null;
    this._locais = [];
    this._alturasBase = null;
  }

  /** Limpa recursos GPU ao sair da cena. */
  desconstruir() {
    this._limpar();
  }

  /** Mostra ou esconde todas as camadas. @param {boolean} visivel */
  mostrar(visivel) {
    for (const camada of this._camadas ?? []) camada.visivel = visivel;
  }
}
