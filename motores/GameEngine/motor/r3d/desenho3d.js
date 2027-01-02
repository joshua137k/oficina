// Desenho 3D em WebGL2. A cena é retida: crias objetos uma vez e mexes neles; cópias da mesma malha
// com o mesmo material são desenhadas numa só chamada. Y para cima, unidades em metros.
// O Desenho3D é grande: cada assunto está na sua classe, em desenho-*.js, e cada uma estende a anterior:
//   texturas > programas > malhas > qualidade > visao > cena > sombras > valores > telas > Desenho3D (aqui: o fotograma)
import { DesenhoTelas } from "./desenho-telas.js";
import { MultiDesenho } from "./multi-desenho.js";
import { MultiMalhaGpu } from "./multimalha.js";
import { contarMemoria } from "../gl/memoria.js";
import { contarPlaca, textura, programaEfeito, uniforme } from "../gl/gl.js";
import { FLOATS_UBO, VARIANTE, NIVEIS, UNIDADE_SOL_LONGE } from "./desenho-partilhado.js";
import { MAX_FOCOS_SOMBRA } from "./shaders.js";
import { identidade, corLinear, inverter, multiplicar } from "../core/mat.js";
import * as malhas from "./malhas.js";
import { Campo } from "./campo.js";
import { Volumes } from "./volumes.js";
import { Arredores } from "./arredores.js";
import { Cabelos } from "./cabelos.js";
import { Enxames } from "./enxames.js";
import { Liquidos } from "./liquidos.js";
import { Vistas } from "./vistas.js";
import { Pos } from "./pos.js";
import { Lente } from "./lente.js";
import { correcaoDe } from "./cor-da-imagem.js";

export { NIVEIS } from "./desenho-partilhado.js";

export class Desenho3D extends DesenhoTelas {
  /** suave: anti-serrilhado. transparente: o fundo fica transparente (usado para gerar sprites). */
  constructor(canvas, { suave = true, transparente = false } = {}) {
    super();
    const gl = canvas.getContext("webgl2", {
      alpha: transparente,
      premultipliedAlpha: false,
      antialias: suave,
      depth: true,
      stencil: false,
      powerPreference: "high-performance",
    });
    if (!gl) throw new Error("este aparelho não tem WebGL2");
    this.gl = gl;
    this._memoria = contarMemoria(gl);
    this.canvas = canvas;
    this.suave = suave;
    this.transparente = transparente;
    /**
     * ortografica: altura visível em metros (em vez de perspetiva), ou null.
     * foco: o desfoque de foco, { desfoque: 0..1, distancia, zona } em metros, ou null (ver lente.js).
     */
    this.camara = {
      pos: [0, 5, 10],
      alvo: [0, 0, 0],
      fov: 55,
      perto: 0.1,
      longe: 200,
      ortografica: null,
      foco: null,
    };
    /** Mais de uma câmara no ecrã: [{ camara, antes, lugar, aCada }], ou null. De 2 a 4 dividem-no; as que têm «lugar» ficam por cima (um mapa num canto). A primeira costuma ser a própria render.camara. Ver vistas.js. */
    this.vistas = null;
    /** Com duas vistas: "auto" (lado a lado num ecrã deitado), "lado a lado" ou "um por cima do outro". */
    this.arrumarVistas = "auto";
    this._vistas = null; // quem as desenha
    this._vista3 = 0; // onde começam as listas do que esta vista vê (Lote.vistas)
    this._lugar = null; // a parte que se está a desenhar agora
    /**
     * A luz geral: { ceu, chao }, ou um mapa .hdr à volta de tudo: { mapa, intensidade: 1, rodar: 0 (graus) }.
     * Com «mapa» não contam o «ceu» nem o «chao». O mapa vem de carregarAmbiente() ou de prepararAmbiente().
     */
    this.ambiente = { ceu: "#8fa6c8", chao: "#4a4036" };
    this.sol = {
      direcao: [-0.4, -1, -0.3],
      cor: "#fff2dd",
      intensidade: 0.9,
      sombra: true,
      area: 30,
      centro: null,
      longe: 0,
    };
    this.nevoa = null; // { cor, perto, longe }
    /** Névoa rasteira e raios de sol: { cor, densidade: 0.03, base: 0, altura: 4, raios: 0.5 }. Os raios só aparecem em «alta» e «ultra». */
    this.ar = null;
    /** Água da cena: { nivel, causticas: 0..2, espelho: true }. O espelho desenha a cena outra vez, a meia resolução («alta» e «ultra»). */
    this.agua = null;
    this.fundo = "#6f87a8";
    /** @type {{ topo: string, horizonte: string } | null} O céu que os metais refletem. null: a cor do fundo. */
    this.ceu = null;
    this.luzes = new Set();
    this.efeito = null;
    /** Valores próprios do efeito de ecrã: { uForca: 0.5 }. Mudam a cada fotograma sem recompilar. */
    this.efeitoUniforms = {};
    /** "normais" desenha as normais no espaço da câmara (para a ferramenta de sprites). */
    this.mostrar = null;
    this._modo = null;
    /** false: sem o acabamento em HDR (halo, oclusão, tom de cinema, reflexos) nem o efeito de ecrã. */
    this.acabamento = true;
    /** triangulos é a soma de trianguloImagem, trianguloSombra e trianguloReflexo. tapados: cópias cortadas por estarem atrás de paredes. */
    this.estatisticas = {
      chamadas: 0,
      triangulos: 0,
      trianguloImagem: 0,
      trianguloSombra: 0,
      trianguloReflexo: 0,
      instancias: 0,
      cortados: 0,
      tapados: 0,
      texturas: 0,
      malhas: 0,
      buffers: 0,
      programas: 0,
      compilacoes: 0,
      msGpu: null,
      memoriaGpu: 0,
      tempos: {
        niveis: 0,
        tapados: 0,
        sombras: 0,
        lotes: 0,
        acabamento: 0,
      },
    };
    /** true: mede os ms da placa (estatisticas.msGpu). Custa uma consulta por fotograma: liga-o só enquanto olhas (arvore.diagnostico() trata disso). */
    this.medirGpu = false;
    this._consultasGpu = [];
    // texturas, malhas, buffers e programas: o que está vivo na placa. Se sobem a cada troca de cena, alguma coisa não foi devolvida
    this._programasVivos = new Map(); // código -> programa partilhado por todos os materiais iguais
    this._geridos = new WeakMap();
    contarPlaca(gl, this.estatisticas, (q) => {
      const p = this._geridos.get(q);
      if (!p || p.morto) return false;
      p.fora++; // o jogo devolveu este lugar por conta própria: não se desconta outra vez
      return !this._devolver(p);
    });
    this._malhasPerdidas = new FinalizationRegistry(() => {
      this.estatisticas.malhas--;
    });
    // um material que o jogo largou sem libertar: quando o navegador o recolhe, os programas dele também se devolvem
    this._programasDe = new WeakMap(); // m._programas -> os programas que lá foram postos
    this._programasPerdidos = new FinalizationRegistry((tem) => this._devolverTodos(tem, true));
    this._materiaisPerdidos = new FinalizationRegistry(({ id, nossas }) => {
      this._largarSombras(id, true);
      if (!nossas.soltas) for (const t of nossas) t.usos--;
    });
    // listas fracas: não seguram nada do que o jogo já largou
    this._todosMateriais = new Set();
    this._todasMalhas = new Set();
    this._todasTexturas = new Set();
    /** Não desenhar o que fica todo atrás de paredes. As paredes são escolhidas sozinhas: malhas opacas e simples. Numa malha complicada (terreno, casa), dá-lhe uma simples em geo.ocultador. */
    this.cortarTapados = true;
    /** true: junta malhas paradas do mesmo material com WEBGL_multi_draw quando disponível. */
    this.usarMultiDraw = true;
    this._multi = new MultiDesenho(this);
    /** Modelos fora da vista, com os ossos por atualizar (ver acordarAdiados). */
    this._adiados = new Set();
    /** @type {Map<string, object> | null} O que cada material gastou na última imagem. null: ninguém perguntou. */
    this._gastos = null;
    this.tempo = 0;
    this._planos = new Float32Array(24);
    this._planosSombra = new Float32Array(24);

    this._lotes = new Map();
    this._ordem = [];
    this._multiMalhas = new Set();
    this._grupoVisual = ""; // o do que se está a criar agora: ver comGrupoVisual()
    this._seguem = new Set();
    this._lods = new Set();
    /** Multiplica todos os «ate» dos LOD: 2 = o detalhe aguenta o dobro da distância. */
    this.distanciaLod = 1;
    /**
     * Segundos que demora a trocar de nível (0 = troca seca). Põe-no antes de criares os objetos. Com isto ligado, a câmara só
     * desenha as cópias que vê e a sombra de cada uma não muda quando a câmara roda.
     */
    this.adiarShaders = false;
    this.lodSuave = 0;
    /** Com `lodSuave`: o nível mais detalhado que as sombras usam (1 = nunca usam o de muito perto). */
    this.lodSombra = 0;
    /** Com `lodSuave`: multiplica os «ate» só nas sombras. 0.4 = a sombra troca para malhas simples a 40% da distância da imagem. */
    this.alcanceSombra = 1;
    this._aTrocar = new Set();
    this._lodsMudados = new Set();
    this._lodsVelhos = true; // a lista compacta tem de ser refeita
    this._lotesLonge = new Map();
    this._sombraLongeVelha = true;
    /** true = a distância do LOD mede-se até à caixa do objeto e não até à origem. Usa em árvores, trepadeiras e edifícios. */
    this.lodPelaCaixa = false;
    this._ajustes = {};
    this._modelos = new Set();
    this._comLonge = new Set(); // os modelos que ao longe trocam por outro (modelo-ao-longe.js)
    this._malhasGpu = new WeakMap();
    this._texturasGpu = new WeakMap();
    this._dadosGpu = new WeakMap();
    this._recortadas = new WeakMap();
    this._fios = new WeakMap(); // textura de cabelo -> mapa dos fios
    this._nitidasGpu = new Map(); // «cor8», «dados8»... -> imagem -> textura com essa anisotropia
    this._mapasDeLuz = new WeakMap(); // a imagem .hdr lida -> MapaDeLuz
    this._materiaisGltf = new WeakMap();
    this._materiaisGltfMapas = new WeakMap();
    this._programasSombra = new Map();
    this._nMateriais = 0;
    this._nMalhas = 0;
    this._largura = 0;
    this._altura = 0;

    this.branco = {
      t: textura(
        gl,
        { width: 1, height: 1, data: new Uint8Array([255, 255, 255, 255]) },
        { filtro: "nearest", formato: gl.SRGB8_ALPHA8 },
      ).t,
      largura: 1,
      altura: 1,
    };
    this._ubo = gl.createBuffer();
    this._dados = new Float32Array(FLOATS_UBO);
    gl.bindBuffer(gl.UNIFORM_BUFFER, this._ubo);
    gl.bufferData(gl.UNIFORM_BUFFER, this._dados.byteLength, gl.DYNAMIC_DRAW);

    /**
     * Acabamento dos níveis alta e ultra. A saturação, o contraste (1 é como está) e a temperatura (-1 fria a 1 quente)
     * valem em todos os níveis.
     */
    this.cinema = {
      exposicao: 1,
      halo: 0.5,
      oclusao: 1,
      reflexos: 1,
      vinheta: 0.25,
      grao: 0,
      movimento: 0,
      sombraContacto: 0,
      luzRebatida: 0,
      nitidez: 0,
      tom: "aces",
      suavizar: "",
      saturacao: 1,
      contraste: 1,
      temperatura: 0,
    };
    this._nivel = "normal";
    this._opcoes = null;
    this._variante = VARIANTE.LEVE;
    this._fotogramas = 0;
    this._houveLuzes = false;
    this._haPessoas = false; // algum material é de pessoa (ver pessoas.js)
    this._haRecortes = false; // algum tem o recorte suave (ver recorte.js)
    this._aCompilar = null;
    this._auto = null;
    /** Fração da resolução escolhida pelo modo «auto» (1 = toda). O ciclo do jogo multiplica-a pela `escala` do jogador. */
    this.escalaAuto = 1;
    // o mapa de sombra do sol só se refaz quando alguma coisa muda
    this._sombraAntes = { conta: NaN, vp: new Float32Array(16), mapa: null, vez: 0 };
    this._pos = null;
    this._lente = null;
    this._sondas = null;
    this._campo = null;
    this._volumes = null;
    this._enxames = null;
    this._cabelos = null;
    this._arredores = null;
    this._liquidos = null;
    this._semSondas = this._textura3d(1, 1, 1, new Float32Array(4));
    this._hdrPossivel =
      !transparente &&
      !!(
        gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float")
      );
    this._mapaSol = this._mapaSombra(NIVEIS.normal.sol);
    this._mapaFocos = [this._mapaSombra(NIVEIS.normal.foco * 2)];
    this._mapaPonto = { ...this._mapaSombra(1), larg: 1, alt: 1 }; // cresce para atlas 3x2 se uma luz de ponto pedir sombra
    this._mapaLonge = this._mapaSombra(1); // só cresce se sol.longe for usado
    this._vistaLonge = identidade();
    this._projLonge = identidade();
    this._vpLonge = identidade();
    this._vista = identidade();
    this._proj = identidade();
    this._vp = identidade();
    this._vistaSol = identidade();
    this._projSol = identidade();
    this._vpSol = identidade();
    this._vpFocos = Array.from({ length: MAX_FOCOS_SOMBRA }, () => identidade());
    this._vistaFoco = identidade();
    this._projFoco = identidade();
    this._luzesUsadas = [];
    this._focosComSombra = [];
    this._pontoComSombra = null;

    /** render.malha.caixa(l, a, c) | esfera(raio) | capsula(raio, altura) | cilindro(raio, altura) | plano(l, c) */
    this.malha = malhas;
    this._padrao = this.material();
  }

  /** Cria um conjunto instanciado em GPU sem objetos JS por instância (MultiMalha / Relva). */
  multiMalha(geo, material = null, opcoes = {}) {
    return new MultiMalhaGpu(this, geo, material, opcoes);
  }

  /** O campo que reage a quem passa: ar, água e marcas no chão (ver campo.js). Só gasta quando alguém o usa. */
  get campo() {
    return (this._campo ||= new Campo(this));
  }
  /** Fumo e fogo com volume (ver volumes.js). */
  get volumes() {
    return (this._volumes ||= new Volumes(this));
  }
  /** Sondas de reflexo: o que brilha mostra o sítio onde está (ver arredores.js). */
  get arredores() {
    return (this._arredores ||= new Arredores(this));
  }
  /** Partículas com imagem (ver enxames.js). */
  get enxames() {
    return (this._enxames ||= new Enxames(this));
  }
  /** Cabelo em fios verdadeiros, por cima de um modelo (ver cabelos.js). */
  get cabelos() {
    return (this._cabelos ||= new Cabelos(this));
  }
  /** Água feita de gotas (ver liquidos.js). */
  get liquidos() {
    return (this._liquidos ||= new Liquidos(this));
  }
  /** O tamanho do que se está a desenhar, em píxeis: o ecrã, ou a parte de um jogador. */
  get largura() {
    return this._lugar?.largura ?? this.canvas.width;
  }
  get altura() {
    return this._lugar?.altura ?? this.canvas.height;
  }

  // ---------- fotograma ----------

  comecar(tempo) {
    this.tempo = tempo;
    this._css = null; // o tamanho do ecrã volta a ler-se, uma vez, neste fotograma
  }

  apresentar(dt = 0) {
    const gl = this.gl;
    const e = this.estatisticas;
    // lê consultas de tempo da placa que já acabaram, sem bloquear
    if (!this.medirGpu && !this._consultasGpu.length) {
      e.msGpu = null;
      return this._apresentarInterno(dt);
    }
    const ext = (this._extTempo ??= gl.getExtension("EXT_disjoint_timer_query_webgl2"));
    if (ext && this._consultasGpu.length && !gl.isContextLost()) {
      const disjunto = gl.getParameter(ext.GPU_DISJOINT_EXT);
      while (this._consultasGpu.length) {
        const q = this._consultasGpu[0];
        if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
        this._consultasGpu.shift();
        if (!disjunto) {
          const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6;
          e.msGpu = e.msGpu === null ? ms : e.msGpu + (ms - e.msGpu) * 0.15;
        }
        gl.deleteQuery(q);
      }
    }
    const consulta =
      ext && this.medirGpu && this._consultasGpu.length < 4 && !gl.isContextLost()
        ? gl.createQuery()
        : null;
    if (consulta) gl.beginQuery(ext.TIME_ELAPSED_EXT, consulta);
    try {
      this._apresentarInterno(dt);
    } finally {
      if (consulta) {
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        this._consultasGpu.push(consulta);
      }
    }
  }

  /**
   * O que anda com o tempo mesmo que ninguém o veja: as animações dos modelos e os objetos presos a corpos.
   * @param {number} dt
   */
  avancar(dt) {
    for (const modelo of this._modelos) modelo._avancar(dt);
    for (const objeto of this._seguem) objeto._acompanhar();
  }

  /**
   * Atualiza o descanso exponencial do corte de tapados e o aviso de custo sem proveito.
   */
  _reverParedes() {
    if (!this._paredes) return;
    const e = this.estatisticas;
    const pouco = e.tapados < this._desenhadas * 0.03;
    if (pouco) {
      const passo = this._paredesPasso ?? 8;
      this._paredesEspera = passo;
      this._paredesPasso = Math.min(240, passo * 2);
      const [cx, cy, cz] = this.camara.pos;
      const dir = this._direcaoCamara();
      this._paredesCamara = [cx, cy, cz, dir[0], dir[1], dir[2]];
      this._paredesSemProveito = (this._paredesSemProveito ?? 0) + 1;
      const ms = this._paredesUltimoMs ?? 0;
      if (this._paredesSemProveito >= 2 && ms > 0.3) {
        this._avisoTapados = `Corte de tapados gasta ${ms.toFixed(2)} ms para esconder ${e.tapados} de ${this._desenhadas} cópias; considera desligar render.cortarTapados nesta cena.`;
      }
      return;
    }
    this._paredesPasso = 8;
    this._paredesSemProveito = 0;
    this._avisoTapados = null;
  }

  /**
   * Junta uma chamada ao que o material dela já gastou nesta imagem.
   * @param {object} material
   * @param {number} triangulos
   * @param {number} instancias
   */
  _juntarGasto(material, triangulos, instancias) {
    const nome = material.nome || `material #${material.id ?? 0}`;
    let gasto = this._gastos.get(nome);
    if (!gasto) {
      gasto = { nome, triangulos: 0, chamadas: 0, instancias: 0 };
      this._gastos.set(nome, gasto);
    }
    gasto.triangulos += Math.round(triangulos);
    gasto.chamadas++;
    gasto.instancias += instancias;
  }

  /**
   * Os materiais mais pesados na última imagem, por triângulos e chamadas. Só conta o que se desenhou.
   * Começa a contar na primeira vez que se pergunta: essa resposta vem vazia.
   * @param {number} [limite]
   * @returns {Array<{ nome: string, triangulos: number, chamadas: number, instancias: number }>}
   */
  resumoMateriais(limite = 10) {
    this._gastos ??= new Map();
    return [...this._gastos.values()]
      .sort((a, b) => b.triangulos - a.triangulos || b.chamadas - a.chamadas)
      .slice(0, limite);
  }

  /**
   * Atualiza a média móvel de um tempo interno do desenho.
   * @param {"niveis" | "tapados" | "sombras" | "lotes" | "acabamento"} chave
   * @param {number} valor
   */
  _somarTempo(chave, valor) {
    const t = this.estatisticas.tempos;
    t[chave] += (valor - t[chave]) * 0.1;
  }

  _apresentarInterno(dt = 0) {
    const gl = this.gl;
    const e = this.estatisticas;
    this.avancar(dt);
    this._reverParedes();
    this._desenhadas = 0;
    e.chamadas =
      e.triangulos =
      e.trianguloImagem =
      e.trianguloSombra =
      e.trianguloReflexo =
      e.instancias =
      e.cortados =
      e.tapados =
        0;
    this._vez = (this._vez | 0) + 1;
    let msTapados = 0;
    let msNiveis = 0;
    const vistas = this._prepararVistas();
    if (vistas) {
      this.acordarTodos();
      const tN = performance.now();
      this._escolherNiveis(
        this.vistas.map((v) => v.camara.pos),
        dt,
        vistas.partes,
      );
      msNiveis = performance.now() - tN;
    } else {
      this._camara();
      this.acordarAdiados();
      const tP = performance.now();
      this._paredes = this._porParedes();
      msTapados = performance.now() - tP;
      const tN = performance.now();
      this._escolherNiveis([this.camara.pos], dt);
      msNiveis = performance.now() - tN;
    }
    this._somarTempo("tapados", msTapados);
    this._somarTempo("niveis", msNiveis);
    this._cabelos?.avancar(dt);
    const ativos = this._obterAtivos();
    for (const l of ativos) {
      l.enviar();
      e.instancias += l.n;
    }
    for (const mm of this._multiMalhas) {
      if (!mm.visivel) continue;
      mm.enviar();
      e.instancias += mm.n;
    }
    if (this.usarMultiDraw) this._multi.atualizar(ativos);
    this._gastos?.clear();

    if (this._vez % 60 === 0) this._varrerLotes();

    this._ajustarSozinho(dt);
    this._emHdr =
      this._opcoesNivel().hdr &&
      this._hdrPossivel &&
      this.mostrar !== "normais" &&
      this.acabamento &&
      !this._modo;
    this.ambiente.mapa?.preparar();
    this._arredores?.passar();
    if (vistas) vistas.desenhar((qual, fbo) => this._desenharVista(qual, fbo));
    else this._desenharVista();
  }

  // quem reparte o ecrã neste fotograma, ou null com uma câmara só
  _prepararVistas() {
    if (!(this.vistas?.length > 1)) {
      if (this._vistas) {
        this._vistas.apagar();
        this._vistas = null;
        this._largarAlvos();
      }
      if (this._lente?.telas && !this._pedidoDaLente()) this._lente.apagarTelas();
      return null;
    }
    (this._vistas ||= new Vistas(this)).comecar(this.vistas, this.arrumarVistas);
    return this._vistas;
  }

  /**
   * Desenha os mapas de sombra que a câmara de agora precisa, e deixa a placa pronta para a cena.
   * @param {boolean} sombraSol
   */
  _sombras(sombraSol) {
    const { gl } = this;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    // desligados das unidades de leitura, para não haver ciclo
    for (const i of [1, 2, 3, UNIDADE_SOL_LONGE]) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.5, 2);
    if (sombraSol && !this._sombraServe()) this._desenharSombraSol();
    if (this._refazLonge) {
      this._encherLonge();
      this._desenharSombra(this._mapaLonge, this._vpLonge, true);
    }
    this._focosComSombra.forEach((_, i) =>
      this._desenharSombra(this._mapaFocos[0], this._vpFocos[i], false, false, i),
    );
    if (this._pontoComSombra) this._desenharSombraPonto(this._pontoComSombra);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    this._porMapasDeSombra();
  }

  /** A correção de cor que a cena pede, ou null. */
  _correcao() {
    return this.acabamento && !this._modo && !this.transparente ? correcaoDe(this.cinema) : null;
  }

  /**
   * O que a câmara de agora quer da lente, ou null se a imagem vai direita para o ecrã.
   * Com HDR a cor já foi no acabamento.
   */
  _pedidoDaLente() {
    if (!this.acabamento || this._modo || this.transparente || this.mostrar === "normais")
      return null;
    const { foco } = this.camara;
    const comFoco = foco?.desfoque > 0 && this._ajustes.foco !== false;
    const cor = this._emHdr ? null : this._correcao();
    return comFoco || cor ? { foco: comFoco ? foco : null, cor } : null;
  }

  /** Onde a imagem fica à espera da lente. */
  _entradaDaLente() {
    return (this._lente ??= new Lente(this.gl)).entrada(this.largura, this.altura);
  }

  /**
   * Sem HDR nem fumo: a cena sai das várias amostras diretamente para a lente.
   * @param {boolean} comFundo Também a profundidade.
   */
  _cenaParaALente(comFundo) {
    const { gl, largura, altura } = this;
    const tamanho = [0, 0, largura, altura, 0, 0, largura, altura];
    const entrada = this._entradaDaLente();
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this._fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, entrada);
    gl.blitFramebuffer(...tamanho, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    if (!comFundo) return;
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this._fboCena);
    gl.blitFramebuffer(...tamanho, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
  }

  // Tudo o que uma câmara vê, com as sombras dela. ecra: onde a imagem acaba (null: o próprio ecrã).
  _desenharVista(qual = 0, ecra = null) {
    const gl = this.gl;
    this._vista3 = qual * 3;
    this._camara();
    if (ecra) this._paredes = this._porParedes();
    this._escolherLuzes();
    const sombraSol = this._uniformsFotograma();
    this._escolherVariante();
    // cor fixa para os vértices sem cor própria
    gl.vertexAttrib4f(3, 1, 1, 1, 1);

    this._cabelos?.iluminar();
    // 1. mapas de sombra
    const tSombras = performance.now();
    this._sombras(sombraSol);
    if (this._campo?.ligado && !qual) {
      this._campo.passar();
      this._porMapasDeSombra(); // o campo usa as mesmas unidades de textura
    }
    this._somarTempo("sombras", performance.now() - tSombras);

    // 2. a cena
    if (this._comEspelho) this._desenharEspelho();
    const efeito = this.acabamento && !this._modo ? this.efeito : null;
    const liquidos = this._liquidos?.ha ? this._liquidos : null;
    const volumes = this._volumes?.ha ? this._volumes : null;
    const enxames = this._enxames?.ha ? this._enxames : null;
    const suaves = enxames && (liquidos || volumes || enxames.suaves) ? enxames : null;
    const aParte = !this._emHdr && !!(liquidos || volumes || suaves);
    const lente = this._pedidoDaLente();
    const trabalho = !!efeito || aParte || (!!(ecra || lente) && !this._emHdr);
    if (trabalho) this._alvos(aParte || (!!lente?.foco && !this._emHdr));
    if (this._emHdr) (this._pos ||= new Pos(gl, this.suave)).comecar(this.largura, this.altura);
    else gl.bindFramebuffer(gl.FRAMEBUFFER, trabalho ? this._fbo : null);
    gl.viewport(0, 0, this.largura, this.altura);
    if (this.transparente) gl.clearColor(0, 0, 0, 0);
    else {
      const f = corLinear(this.fundo).map((x) => (this._emHdr ? x : Math.pow(x, 1 / 2.2)));
      gl.clearColor(f[0], f[1], f[2], this._emHdr ? 0 : 1);
    }
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const tLotes = performance.now();
    this._desenharLotes(this._planosDe(this._vp, this._planos), 0);
    if (enxames && !suaves)
      enxames.desenhar(this._emHdr ? this._pos.fboCena : trabalho ? this._fbo : null);
    this._somarTempo("lotes", performance.now() - tLotes);

    // 3. acabamento (HDR) e efeito de ecrã
    const tAcabamento = performance.now();
    if (this._emHdr) {
      const nivel = this._opcoesNivel();
      const movAtivo = !this.camara.ortografica && (this.cinema.movimento ?? 0) > 0;
      let reproj = null;
      if (movAtivo) {
        const inv = (this._invVp ||= new Float32Array(16));
        const rM = (this._reproj ||= new Float32Array(16));
        if (this._vpAnterior && inverter(inv, this._vp)) {
          multiplicar(rM, this._vpAnterior, inv);
          reproj = rM;
        }
      }
      const contAtivo =
        nivel.sombraContacto !== false &&
        !this.camara.ortografica &&
        (this.cinema.sombraContacto ?? 0) > 0 &&
        this.sol &&
        this.sol.intensidade > 0;
      let solVista = null;
      if (contAtivo) {
        const sd = this.sol.direcao ?? [0.5, -1, 0.3];
        const l = Math.hypot(sd[0], sd[1], sd[2]) || 1;
        // direção PARA o sol = -sol.direcao
        const sx = -sd[0] / l, sy = -sd[1] / l, sz = -sd[2] / l;
        const vM = this._vista;
        solVista = [
          vM[0] * sx + vM[4] * sy + vM[8] * sz,
          vM[1] * sx + vM[5] * sy + vM[9] * sz,
          vM[2] * sx + vM[6] * sy + vM[10] * sz,
        ];
      }
      this._pos.terminar(lente ? this._entradaDaLente() : efeito ? this._fboCena : ecra, {
        ...this.cinema,
        cor: this._correcao(),
        liquidos,
        volumes,
        enxames: suaves,
        oclusao: nivel.oclusao && !this.camara.ortografica ? this.cinema.oclusao : 0,
        halo: nivel.halo ? this.cinema.halo : 0,
        vinheta: this._ajustes.vinheta === false ? 0 : this.cinema.vinheta,
        grao: this.cinema.grao ?? 0,
        movimento: reproj ? this.cinema.movimento : 0,
        reproj,
        sombraContacto: contAtivo ? this.cinema.sombraContacto : 0,
        luzRebatida: !this.camara.ortografica ? (this.cinema.luzRebatida ?? 0) : 0,
        nitidez: this.cinema.nitidez ?? 0,
        solVista,
        tom: this.cinema.tom ?? "aces",
        suavizar: this.cinema.suavizar ?? "",
        reflexos: nivel.reflexos && !this.camara.ortografica ? this.cinema.reflexos : 0,
        proj: [this._proj[0], this._proj[5], this.camara.perto, this.camara.longe],
        // os raios de sol e a névoa volumétrica das luzes atravessam o ar
        raios:
          nivel.raios &&
          this.ar?.raios > 0 &&
          !this.camara.ortografica &&
          (sombraSol || this._luzesUsadas.length > 0)
            ? { sol: this._mapaSol.t, longe: this._longeLigado ? this._mapaLonge.t : null }
            : null,
      });
      (this._vpAnterior ||= new Float32Array(16)).set(this._vp);
    }
    let imagem = this._cena;
    if (aParte) {
      const w = this.largura;
      const h = this.altura;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this._fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this._fboCena);
      gl.blitFramebuffer(
        0,
        0,
        w,
        h,
        0,
        0,
        w,
        h,
        gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT,
        gl.NEAREST,
      );
      const destino = lente ? this._entradaDaLente() : efeito ? this._fboCena2 : ecra;
      liquidos?.desenhar(this._cena, this._fundoCena);
      if (volumes) {
        volumes.marchar(this._fundoCena);
        volumes.juntarA(destino, this._fundoCena, this._cena);
      } else (suaves ?? liquidos).copiar(destino, this._cena);
      suaves?.desenhar(destino, this._fundoCena);
      imagem = this._cena2;
    } else if (lente && !this._emHdr) this._cenaParaALente(!!lente.foco);
    else if (ecra && !efeito && !this._emHdr) {
      const w = this.largura;
      const h = this.altura;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this._fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, ecra);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    if (lente)
      this._lente.passar(efeito ? (aParte ? this._fboCena2 : this._fboCena) : ecra, {
        ...lente,
        fundo: this._emHdr ? this._pos.fundo : this._fundoCena,
        camara: this.camara,
        fino: this._opcoesNivel().hdr,
      });
    if (efeito) {
      if (this._efeitoCodigo !== this.efeito) {
        this._efeitoCodigo = this.efeito;
        if (this._efeitoProg) gl.deleteProgram(this._efeitoProg.p);
        this._efeitoProg = null;
        this._efeitoProg = programaEfeito(gl, this.efeito);
      }
      const w = this.largura;
      const h = this.altura;
      const p = this._efeitoProg;
      if (!this._emHdr && !aParte && !lente) {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this._fbo);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this._fboCena);
        gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, ecra);
      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(p.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, imagem);
      gl.uniform1i(p.u("uCena"), 0);
      gl.uniform1f(p.u("uTempo"), this.tempo);
      gl.uniform2f(p.u("uResolucao"), w, h);
      for (const [nome, valor] of Object.entries(this.efeitoUniforms))
        uniforme(gl, p.meu(nome), valor);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    this._somarTempo("acabamento", performance.now() - tAcabamento);
  }
}
