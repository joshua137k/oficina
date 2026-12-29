// Bocados: um mundo grande em quadrados. Só existe o que está perto da câmara ou de um nó.
import { No3D, P } from "./no3d.js";

/** Fotogramas depois de largar até a placa devolver o que ficou sem uso. */
const ATE_DEVOLVER = 4;
/** Riscos a mais do que isto só atrapalham. */
const MAIOR_GRELHA = 400;
const COR_DE_PERTO = "#54e08a";

/**
 * @typedef {object} Bocado
 * @property {number} x
 * @property {number} z
 * @property {string} ficheiro A cena a montar, ou "" se não há.
 * @property {"a ler" | "lido" | "a encher" | "pronto"} estado
 * @property {No3D | null} no O nó onde está o que o bocado tem.
 */

/**
 * Um nó e tudo o que tem dentro ficam só de leitura no editor, e não se gravam na cena.
 * @param {No3D} no
 */
function marcarGerado(no) {
  no._gerado = true;
  no.filhos.forEach(marcarGerado);
}

export class Bocados extends No3D {
  static marca = "bocados";
  static juntavel = false;
  static descricao =
    "Um mundo grande aos quadrados: carrega os que estão perto da câmara e larga os outros. Cada bocado vem de " +
    "uma cena (pelo nome) ou do método encherBocado(x, z, no) do guião.";
  static props = {
    lado: P.numero(32, {
      grupo: "Bocados",
      min: 1,
      max: 10000,
      passo: 1,
      unidade: "m",
      dica: "O bocado (x, z) vai de x × lado até (x + 1) × lado, e o mesmo em Z.",
    }),
    padrao: P.texto("", {
      grupo: "Bocados",
      rotulo: "Nome das cenas",
      dica: "Por exemplo cenas/mundo/{x}_{z}.cena.json. A origem de cada cena é o canto do bocado. Vazio: só código.",
    }),
    existem: P.texto("", {
      grupo: "Bocados",
      rotulo: "Têm cena própria",
      linhas: 3,
      dica:
        "Os bocados que têm ficheiro, assim: 0_0 1_0 -1_2. Só esses são pedidos. " +
        "Vazio: pede todos, e o navegador escreve um 404 por cada um que não existe.",
    }),
    cenaPorOmissao: P.recurso("json", {
      grupo: "Bocados",
      acaba: ".cena.json",
      rotulo: "Cena por omissão",
      dica: "Para os bocados que não têm cena com o seu nome.",
    }),
    perto: P.numero(96, {
      grupo: "Distâncias",
      min: 0,
      max: 100000,
      passo: 1,
      unidade: "m",
      rotulo: "Carregar até",
      dica: "Distância, no chão, do ponto seguido à borda do bocado.",
    }),
    folga: P.numero(16, {
      grupo: "Distâncias",
      min: 0,
      max: 10000,
      passo: 1,
      unidade: "m",
      dica: "Só se larga a «Carregar até» mais isto. Evita carregar e largar sem parar na fronteira.",
    }),
    aoMesmoTempo: P.inteiro(2, {
      grupo: "Distâncias",
      min: 1,
      max: 64,
      rotulo: "Ao mesmo tempo",
      dica: "Quantos bocados podem estar a ser lidos ou enchidos de uma vez.",
    }),
    seguir: P.no({
      grupo: "Distâncias",
      rotulo: "Nó a seguir",
      dica: "Vazio: segue a câmara. Com o ecrã dividido, escolhe um nó.",
    }),
    verNoEditor: P.sim(false, {
      grupo: "Bocados",
      rotulo: "Ver no editor",
      dica: "Carrega no editor os bocados à volta deste nó. O código do jogo não corre no editor.",
    }),
  };
  static sinais = ["bocadoPronto", "bocadoLargado"];

  construir() {
    /** @type {Map<string, Bocado>} */
    this._bocados = new Map();
    /** @type {number[] | null} Ponto pedido por carregarAVolta(): conta até o que se segue lá chegar. */
    this._preso = null;
    /** @type {number} Conta os pedidos de carregarAVolta(): um novo acaba com a espera do anterior. */
    this._vez = 0;
    /** @type {Set<string>} O que já se avisou. */
    this._avisos = new Set();
    /** @type {Record<string, unknown>} O que guardarBocado() devolveu, por "x_z". O jogo pode gravá-lo. */
    this.guardados ??= {};
    /** @type {number} O maior tempo que um bocado levou a montar, em ms. */
    this.maiorMs = 0;
  }
  /** Depois de todos os nós da cena entrarem: no arranque, o jogo só começa com o que está à volta. */
  pronto() {
    super.pronto();
    const { arvore } = this;
    if (this.editor || arvore._aCorrer) return;
    arvore.depois(() => {
      if (this.arvore) arvore.esperarPor(this._esperarAVolta(this._pontoDePartida()));
    });
  }
  desconstruir() {
    for (const bocado of this._bocados.values()) bocado.no?.libertar();
    this._bocados.clear();
  }
  /** @param {string} nome */
  _mudarLeve(nome) {
    return !["lado", "padrao", "existem", "cenaPorOmissao"].includes(nome);
  }
  /** Os bocados não se copiam com o nó (ver clonar()). */
  get _gerados() {
    return [...(this._bocados?.values() ?? [])].map((bocado) => bocado.no);
  }

  /** @param {number} dt */
  desenhar(dt) {
    super.desenhar(dt);
    if (this.editor && !this.verNoEditor) {
      if (this._bocados.size) this.desconstruir();
      return;
    }
    this._acertar(this._foco());
  }

  // ---------- o que o jogo pode pedir ----------
  /** @param {number[]} ponto No mundo. @returns {number[]} [x, z] do bocado onde o ponto está. */
  bocadoEm(ponto) {
    const [px, pz] = this._noChao(ponto);
    return [Math.floor(px / this.lado), Math.floor(pz / this.lado)];
  }
  /** O nó de um bocado carregado, ou null. @param {number} x @param {number} z @returns {No3D | null} */
  obterBocado(x, z) {
    const bocado = this._bocados.get(`${x}_${z}`);
    return bocado?.estado === "pronto" ? bocado.no : null;
  }
  /** O bocado onde este ponto está já está pronto? @param {number[]} ponto */
  estaCarregado(ponto) {
    return !!this.obterBocado(...this.bocadoEm(ponto));
  }
  /** Quantos estão prontos e quantos ainda a caminho. */
  get contagem() {
    const todos = [...this._bocados.values()];
    const prontos = todos.filter((bocado) => bocado.estado === "pronto").length;
    return { prontos, aCarregar: todos.length - prontos };
  }
  /**
   * Carrega à volta de um ponto e espera: para o começo do jogo ou antes de um teletransporte.
   *   await bocados.carregarAVolta([500, 0, -80]);
   *   jogador.porEm(500, 1, -80);
   * Os bocados ficam até o que se segue chegar lá, ou até ao pedido seguinte.
   * @param {number[]} ponto No mundo.
   */
  carregarAVolta(ponto) {
    this._preso = [...ponto];
    this._vez++;
    return this._esperarAVolta(ponto);
  }
  /** Pergunta a guardarBocado() de cada bocado carregado, para gravar o jogo. Devolve this.guardados. */
  recolher() {
    for (const bocado of this._bocados.values()) this._guardar(bocado);
    return this.guardados;
  }

  // ---------- por dentro ----------
  /** @param {number[]} ponto No mundo. @returns {number[]} [x, z] em relação a este nó. */
  _noChao([x, , z]) {
    const [meuX, , meuZ] = this.mundo;
    return [x - meuX, z - meuZ];
  }
  /** O ponto que se segue agora, no mundo. */
  _foco() {
    if (this.editor) return this.mundo;
    return (this.seguir && this.obter(this.seguir)?.mundo) || this.jogo.render.camara.pos;
  }
  /** No arranque a câmara do desenho ainda não está no sítio: usa os nós. */
  _pontoDePartida() {
    const camara = this.arvore.camara;
    const alvo = this.seguir
      ? this.obter(this.seguir)
      : camara?.seguir && camara.obter(camara.seguir);
    return (alvo || camara || this).mundo;
  }
  /**
   * Distância no chão de um ponto à borda do bocado.
   * @param {number[]} ponto [x, z] em relação a este nó.
   * @param {{ x: number, z: number }} bocado
   */
  _distancia([px, pz], { x, z }) {
    const { lado } = this;
    const dx = Math.max(x * lado - px, 0, px - (x + 1) * lado);
    const dz = Math.max(z * lado - pz, 0, pz - (z + 1) * lado);
    return Math.hypot(dx, dz);
  }
  /** A distância ao ponto mais perto. @param {number[][]} focos @param {{ x: number, z: number }} bocado */
  _maisPerto(focos, bocado) {
    return Math.min(...focos.map((foco) => this._distancia(foco, bocado)));
  }
  /**
   * Os bocados até «perto» de algum dos pontos, do mais próximo para o mais afastado.
   * @param {number[][]} focos
   */
  _queridos(focos) {
    const { lado, perto } = this;
    const queridos = new Map();
    for (const [px, pz] of focos)
      for (let x = Math.floor((px - perto) / lado); x <= Math.floor((px + perto) / lado); x++)
        for (let z = Math.floor((pz - perto) / lado); z <= Math.floor((pz + perto) / lado); z++) {
          const longe = this._maisPerto(focos, { x, z });
          if (longe <= perto) queridos.set(`${x}_${z}`, { x, z, longe });
        }
    return [...queridos.values()].sort((a, b) => a.longe - b.longe);
  }
  /** Um passo: larga um, pede os que faltam e monta um. @param {number[]} ponto O que se segue. */
  _acertar(ponto) {
    const focos = [this._noChao(ponto)];
    if (this._preso) {
      const preso = this._noChao(this._preso);
      const falta = Math.hypot(preso[0] - focos[0][0], preso[1] - focos[0][1]);
      if (falta <= Math.max(this.perto / 2, this.lado)) this._preso = null;
      else focos.push(preso);
    }
    this._largarUm(focos);
    this._pedir(this._queridos(focos), this.aoMesmoTempo);
    this._montarUm(focos);
  }
  /** Deita fora os pedidos que já não interessam e, do resto, larga o mais afastado. @param {number[][]} focos */
  _largarUm(focos) {
    const limite = this.perto + this.folga;
    let pior = null;
    let piorLonge = limite;
    for (const [chave, bocado] of this._bocados) {
      const longe = this._maisPerto(focos, bocado);
      if (longe <= limite) continue;
      if (!bocado.no) this._bocados.delete(chave);
      else if (longe > piorLonge) [pior, piorLonge] = [bocado, longe];
    }
    if (pior) this._largar(pior);
  }
  /** @param {Bocado} bocado */
  _largar(bocado) {
    const { x, z, no, estado } = bocado;
    this._guardar(bocado);
    this._bocados.delete(`${x}_${z}`);
    no.libertar();
    // a árvore devolve à placa, daqui a uns fotogramas, o que mais ninguém usa (texturas, malhas, materiais)
    this.arvore._sobras = ATE_DEVOLVER;
    if (estado === "pronto") this.emitir("bocadoLargado", x, z);
  }
  /** O método do guião (ou do nó) com este nome, se houver e o jogo estiver a correr. @param {string} nome */
  _temMetodo(nome) {
    return !this.editor && typeof (this.guiao?.[nome] ?? this[nome]) === "function";
  }
  /** @param {Bocado} bocado */
  _guardar({ x, z, no, estado }) {
    if (estado !== "pronto" || !this._temMetodo("guardarBocado")) return;
    const guardado = this.chamar("guardarBocado", x, z, no);
    if (guardado !== undefined) this.guardados[`${x}_${z}`] = guardado;
  }
  /**
   * Começa a ler os que faltam, até haver «maximo» a caminho.
   * @param {{ x: number, z: number }[]} queridos
   * @param {number} maximo
   */
  _pedir(queridos, maximo) {
    let aCaminho = this.contagem.aCarregar;
    for (const { x, z } of queridos) {
      if (aCaminho >= maximo) return;
      const chave = `${x}_${z}`;
      if (this._bocados.has(chave)) continue;
      /** @type {Bocado} */
      const bocado = { x, z, ficheiro: this._ficheiroDe(x, z), estado: "lido", no: null };
      this._bocados.set(chave, bocado);
      aCaminho++;
      if (bocado.ficheiro) this._ler(bocado);
    }
  }
  /** A cena a pedir para um bocado, ou "" se não há nenhuma. @param {number} x @param {number} z */
  _ficheiroDe(x, z) {
    const proprios = this.existem.split(/[\s,;]+/).filter(Boolean);
    if (!this.padrao || (proprios.length && !proprios.includes(`${x}_${z}`))) return this.cenaPorOmissao;
    return this.padrao.replaceAll("{x}", x).replaceAll("{z}", z);
  }
  /** Lê a cena do bocado e tudo o que ela usa. @param {Bocado} bocado */
  async _ler(bocado) {
    // o nó pode ter saído enquanto se esperava pela cena com o nome do bocado
    if (!this.arvore) return;
    bocado.estado = "a ler";
    const { cenas } = this.arvore;
    const { ficheiro } = bocado;
    const porOmissao = this.cenaPorOmissao;
    try {
      await cenas.cena(ficheiro);
    } catch (erro) {
      const naoExiste = String(erro?.message).endsWith("(404)") && erro.message.includes(ficheiro);
      if (naoExiste && porOmissao && ficheiro !== porOmissao) {
        bocado.ficheiro = porOmissao;
        return this._ler(bocado);
      }
      if (!naoExiste) this._avisar(ficheiro, `o bocado fica vazio. ${erro.message}`);
      else if (!this._temMetodo("encherBocado"))
        this._avisar(
          "falta",
          `falta ${ficheiro} e não há cena por omissão. Os bocados sem cena ficam vazios.`,
        );
      bocado.ficheiro = "";
    }
    bocado.estado = "lido";
  }
  /** Um aviso de cada assunto. @param {string} assunto @param {string} texto */
  _avisar(assunto, texto) {
    if (this._avisos.has(assunto)) return;
    this._avisos.add(assunto);
    console.warn(`Bocados «${this.nome}»: ${texto}`);
  }
  /** Monta o bocado já lido que está mais perto. Só um de cada vez. @param {number[][]} focos */
  _montarUm(focos) {
    let melhor = null;
    let melhorLonge = Infinity;
    for (const bocado of this._bocados.values()) {
      if (bocado.estado !== "lido") continue;
      const longe = this._maisPerto(focos, bocado);
      if (longe < melhorLonge) [melhor, melhorLonge] = [bocado, longe];
    }
    if (melhor) this._montar(melhor);
  }
  /** @param {Bocado} bocado */
  _montar(bocado) {
    const antes = performance.now();
    const { x, z, ficheiro } = bocado;
    const no = new No3D(`${x}_${z}`, { pos: [x * this.lado, 0, z * this.lado] });
    bocado.no = no;
    bocado.estado = "a encher";
    this.juntar(no);
    let enchido;
    try {
      if (ficheiro) no.juntar(this.arvore.cenas.criar({ cena: ficheiro }));
      if (this._temMetodo("encherBocado"))
        enchido = this.chamar("encherBocado", x, z, no, this.guardados[`${x}_${z}`]);
    } catch (erro) {
      console.error(`Bocados «${this.nome}», bocado ${x}_${z}:`, erro);
    }
    this.maiorMs = Math.max(this.maiorMs, performance.now() - antes);
    if (typeof enchido?.then !== "function") return this._acabar(bocado);
    enchido.then(
      () => this._acabar(bocado),
      (erro) => {
        console.error(`Bocados «${this.nome}», bocado ${x}_${z}:`, erro);
        this._acabar(bocado);
      },
    );
  }
  /** @param {Bocado} bocado */
  _acabar(bocado) {
    const { x, z, no } = bocado;
    // o que encherBocado() juntou depois de o bocado ser largado vai-se com o nó, já destruído
    if (this._bocados.get(`${x}_${z}`) !== bocado) return;
    marcarGerado(no);
    bocado.estado = "pronto";
    this.emitir("bocadoPronto", x, z, no);
  }
  /**
   * Pede e monta tudo o que está à volta do ponto, e só volta quando estiver pronto.
   * @param {number[]} ponto No mundo.
   */
  async _esperarAVolta(ponto) {
    const bocados = this._bocados;
    const vez = this._vez;
    const queridos = this._queridos([this._noChao(ponto)]);
    const falta = () => queridos.some(({ x, z }) => bocados.get(`${x}_${z}`)?.estado !== "pronto");
    while (this.arvore && this._bocados === bocados && this._vez === vez && falta()) {
      this._pedir(queridos, Infinity);
      // com o jogo a correr monta o desenhar(); antes disso não há fotogramas
      if (!this.arvore._aCorrer) this._montarUm([this._noChao(ponto)]);
      await new Promise((seguir) => setTimeout(seguir, 0));
    }
  }

  /** O que o editor desenha quando está escolhido: os bocados que carregaria à volta do nó. */
  riscos() {
    const { lado } = this;
    const [meuX, y, meuZ] = this.mundo;
    const riscos = [];
    for (const { x, z } of this._queridos([[0, 0]]).slice(0, MAIOR_GRELHA)) {
      const [ax, az] = [meuX + x * lado, meuZ + z * lado];
      const cantos = [
        [ax, y, az],
        [ax + lado, y, az],
        [ax + lado, y, az + lado],
        [ax, y, az + lado],
      ];
      cantos.forEach((canto, i) => riscos.push([canto, cantos[(i + 1) % 4], COR_DE_PERTO]));
    }
    return riscos;
  }
}
