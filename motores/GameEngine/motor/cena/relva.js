// Relva: campo de relva GPU otimizado em blocos espaciais com ondas de vento, reação ao jogador e LOD automático.
import { No3D, P } from "./no3d.js";
import { ArNoNo } from "./ar.js";
import { criarAcaso } from "../extras/acaso.js";
import { corLinear } from "../core/mat.js";
import { ponto } from "./contas.js";
import {
  MAX_PISAR,
  SUPERFICIE_RELVA,
  VERTICE_RELVA,
  criarMalhaRelva,
  preencherTufos,
} from "./relva-malha.js";

export { criarMalhaRelva };

/**
 * Campo de relva GPU otimizado (blocos espaciais, ondas de vento, reação ao passar por cima e LOD automático).
 */
export class Relva extends No3D {
  /** @type {object | null} */ _terreno = null;
  /** @type {object | null} */ _geo = null;
  /** @type {Float32Array[] | null} */ _pisar = null;
  /** @type {object | null} */ _material = null;
  /** @type {object | null} */ _camada = null;
  /** @type {ArNoNo | null} */ _arAqui = null;

  static juntavel = false;
  static descricao =
    "Campo de relva otimizado em GPU por blocos espaciais (dezenas de milhares de tufos numa chamada por bloco), " +
    "com vento, reação ao jogador e redução automática em telemóvel.";
  static props = {
    estilo: P.opcao("laminas", ["laminas", "estilizada", "alta"], { grupo: "Relva", rotulo: "Estilo" }),
    quantas: P.inteiro(12000, { grupo: "Relva", min: 0, max: 120000, rotulo: "Tufos" }),
    semente: P.inteiro(1, { grupo: "Relva", min: 0, max: 999999 }),
    altura: P.numero(0.45, { grupo: "Relva", min: 0.08, max: 4, passo: 0.02, unidade: "m" }),
    largura: P.numero(0.08, { grupo: "Relva", min: 0.02, max: 0.5, passo: 0.01, unidade: "m" }),
    escalas: P.vetor([0.75, 1.35], { grupo: "Relva", min: 0.1, passo: 0.05, rotulo: "Escala (de, a)" }),
    corBase: P.cor("#2d5a27", { grupo: "Cor", rotulo: "Cor na raiz" }),
    corPonta: P.cor("#84c94b", { grupo: "Cor", rotulo: "Cor na ponta" }),
    misturarChao: P.numero(0.55, {
      grupo: "Cor",
      min: 0,
      max: 1,
      passo: 0.05,
      rotulo: "Misturar com o terreno",
    }),
    translucido: P.numero(0.65, {
      grupo: "Cor",
      min: 0,
      max: 2,
      passo: 0.05,
      rotulo: "Luz do sol nas pontas",
    }),
    semLuz: P.sim(false, { grupo: "Cor", rotulo: "Sem luz (unlit)" }),
    terreno: P.no({ grupo: "Onde", dica: "Vazio usa o 1.º Terreno da cena; sem terreno espalha num quadrado." }),
    area: P.numero(45, { grupo: "Onde", min: 2, max: 2000, passo: 1, unidade: "m", rotulo: "Lado (sem terreno)" }),
    chao: P.opcao("relva", ["qualquer", "areia", "relva", "mata", "rocha", "neve", "fundo"], {
      grupo: "Onde",
      rotulo: "Só neste chão",
    }),
    alturaMin: P.numero(0.3, { grupo: "Onde", min: -500, max: 500, unidade: "m" }),
    alturaMax: P.numero(50, { grupo: "Onde", min: -500, max: 500, unidade: "m" }),
    inclinacaoMax: P.numero(0.35, { grupo: "Onde", min: 0, max: 1, passo: 0.02 }),
    clareira: P.numero(0, { grupo: "Onde", min: 0, max: 500, unidade: "m" }),
    vento: P.numero(1, { grupo: "Movimento", min: 0, max: 4, passo: 0.05, rotulo: "Força do vento" }),
    dobrar: P.numero(1, {
      grupo: "Movimento",
      min: 0,
      max: 3,
      passo: 0.05,
      rotulo: "Dobrar ao passar",
      dica: "A relva abre caminho à volta de Personagem, Inimigo, CorpoDinamico e Agitador.",
    }),
    verAte: P.numero(65, {
      grupo: "Otimização",
      min: 5,
      max: 1000,
      passo: 5,
      unidade: "m",
      rotulo: "Ver até",
    }),
    tamanhoBloco: P.numero(16, {
      grupo: "Otimização",
      min: 4,
      max: 128,
      passo: 2,
      unidade: "m",
      rotulo: "Tamanho do bloco",
    }),
    densidadeLonge: P.numero(0.3, {
      grupo: "Otimização",
      min: 0.05,
      max: 1,
      passo: 0.05,
      rotulo: "Densidade ao longe",
    }),
    sombra: P.sim(false, {
      grupo: "Otimização",
      rotulo: "Faz sombra",
      dica: "Desligado por defeito para manter 60 FPS em Web e telemóvel.",
    }),
  };

  /** Constrói o campo se o nó já estiver na cena. */
  construir() {
    if (this._pronto || this._refazer) this._montar();
  }

  /** Espera que o Terreno esteja pronto antes de gerar os tufos. */
  pronto() {
    this.arvore.depois(() => this.arvore && this._criarNoGrupo(() => this._montar()));
    super.pronto();
  }

  /** Calcula os pontos de colocação e a cor do chão sob cada tufo. */
  _pontos() {
    const terrenoNo = (this.terreno ? this.obter(this.terreno) : null) ?? this.arvore.grupo("_terreno")[0];
    this._terreno = terrenoNo?.dados ? terrenoNo : null;
    const total = Math.max(0, Math.round(this.quantas));
    const [centroX, , centroZ] = this.mundo;
    const foraClareira = (posX, posZ) =>
      this.clareira <= 0 || Math.hypot(posX - centroX, posZ - centroZ) >= this.clareira;
    const corBaseLin = corLinear(this.corBase);
    const coresTerreno = this._terreno
      ? {
          areia: corLinear(this._terreno.areia),
          relva: corLinear(this._terreno.relva),
          mata: corLinear(this._terreno.mata),
          rocha: corLinear(this._terreno.rocha),
          neve: corLinear(this._terreno.neve),
          fundo: corLinear(this._terreno.fundo),
        }
      : null;
    if (this._terreno) {
      const lista = this._terreno.dados.pontos(total, {
        minAltura: this.alturaMin,
        maxAltura: this.alturaMax,
        maxInclinacao: this.inclinacaoMax,
        distancia: 0,
        semente: this.semente + "-relva",
      });
      const saida = [];
      for (const local of lista) {
        const mundo = ponto(this._terreno.matriz, local);
        if (!foraClareira(mundo[0], mundo[2])) continue;
        const chao = this._terreno.chaoEm(mundo[0], mundo[2]);
        if (this.chao !== "qualquer" && chao !== this.chao) continue;
        const corChao = coresTerreno[chao] ?? (chao?.startsWith?.("#") ? corLinear(chao) : corBaseLin);
        saida.push({ pos: mundo, corChao });
      }
      return saida;
    }
    const acaso = criarAcaso(this.semente + "-relva");
    const saida = [];
    for (let i = 0; i < total; i++) {
      const local = [acaso.entre(-0.5, 0.5) * this.area, 0, acaso.entre(-0.5, 0.5) * this.area];
      const mundo = ponto(this.matriz, local);
      if (foraClareira(mundo[0], mundo[2])) saida.push({ pos: mundo, corChao: corBaseLin });
    }
    return saida;
  }

  /** Monta a geometria, o material GPU e os blocos espaciais da relva. */
  _montar() {
    this._limpar();
    const { render } = this.jogo;
    const pontos = this._pontos();
    if (!pontos.length) return;
    this._geo = criarMalhaRelva(this.estilo, this.altura, this.largura);
    this._pisar = Array.from({ length: MAX_PISAR }, () => new Float32Array(4));
    this._material = render.material({
      brilho: 0.08,
      duplaFace: true,
      semLuz: this.semLuz,
      vertice: VERTICE_RELVA,
      superficie: SUPERFICIE_RELVA,
      desloca: Math.max(0.5, this.altura * 1.1),
      uniforms: {
        uVento: [0.85, 0.45],
        uForcaVento: this.vento,
        uAlcance: this.verAte,
        uDobrar: this.dobrar,
        uPisar0: this._pisar[0],
        uPisar1: this._pisar[1],
        uPisar2: this._pisar[2],
        uPisar3: this._pisar[3],
        uCorBase: corLinear(this.corBase),
        uCorPonta: corLinear(this.corPonta),
        uTranslucido: this.translucido,
      },
    });
    const { posicoes, escalas } = preencherTufos(pontos, this);
    this._camada = render.multiMalha(this._geo, this._material, {
      sombra: this.sombra,
      visivel: this.visivelNoMundo,
      verAte: this.verAte,
      densidadeLonge: this.densidadeLonge,
      eRelva: true,
    });
    this._camada.definirTudo(posicoes, escalas, pontos.length);
    this._camada.particionar(this.tamanhoBloco, this.semente);
  }

  /** Reconstroi os tufos após alterações no editor. */
  _refazerEspalhamento() {
    this._montar();
  }

  /** Reassenta a relva quando o terreno muda de altura. @param {object} terreno */
  _assentar(terreno) {
    if (this._terreno !== terreno || !this._camada) return;
    const camada = this._camada;
    for (let i = 0; i < camada.n; i++) {
      const off = i * 8;
      const altura = terreno.alturaEm(camada.t[off], camada.t[off + 2]);
      if (Number.isFinite(altura)) camada.t[off + 1] = altura - 0.02;
    }
    camada.particionar(this.tamanhoBloco, this.semente);
  }

  /** Recolhe os nós móveis mais próximos para dobrar a relva sob os pés. */
  _atualizarPisar() {
    if (!this._pisar) return;
    if (!this._material || this.dobrar <= 0 || this.editor) {
      for (const vetor of this._pisar) vetor[3] = 0;
      return;
    }
    const [camX, camY, camZ] = this.jogo.render.camara.pos;
    const candidatos = [];
    const visitar = (no) => {
      if (no.visivel === false) return;
      const nomeTipo = no.constructor.name;
      if (
        nomeTipo === "Personagem" ||
        nomeTipo === "Inimigo" ||
        nomeTipo === "CorpoDinamico" ||
        nomeTipo === "Agitador"
      ) {
        const pos = no.mundo;
        const dist2 = (pos[0] - camX) ** 2 + (pos[1] - camY) ** 2 + (pos[2] - camZ) ** 2;
        const raio = Math.max(0.55, (no.raio ?? 0.45) * 1.8);
        candidatos.push({ x: pos[0], y: pos[1], z: pos[2], raio, dist2 });
      }
      for (const filho of no.filhos) visitar(filho);
    };
    visitar(this.arvore.raiz);
    if (candidatos.length > MAX_PISAR) candidatos.sort((a, b) => a.dist2 - b.dist2);
    for (let i = 0; i < MAX_PISAR; i++) {
      const alvo = candidatos[i];
      const destino = this._pisar[i];
      if (alvo) {
        destino[0] = alvo.x;
        destino[1] = alvo.y;
        destino[2] = alvo.z;
        destino[3] = alvo.raio;
      } else {
        destino[3] = 0;
      }
    }
  }

  /** Atualiza vento, alcance efetivo e entidades que pisam a relva a cada imagem. */
  desenhar() {
    if (!this._material || !this._camada) return;
    const uniforms = this._material.uniforms;
    const opcoes = this.jogo.render.opcoesNivel ?? {};
    uniforms.uAlcance = this.verAte * (opcoes.ervaDistancia ?? 1) * (this.jogo.render.distanciaLod ?? 1);
    uniforms.uForcaVento = this.vento;
    uniforms.uDobrar = this.dobrar;
    if (!this.editor && this.arvore?.ar?.ha) {
      const vento = (this._arAqui ??= new ArNoNo()).ler(this);
      uniforms.uVento[0] = vento[0];
      uniforms.uVento[1] = vento[2];
    } else {
      uniforms.uVento[0] = 0.85;
      uniforms.uVento[1] = 0.45;
    }
    this._atualizarPisar();
  }

  /** Número total de tufos ativos. */
  get contagem() {
    return this._camada?.n ?? 0;
  }

  /** Estatísticas vivas do último fotograma. */
  get estatisticas() {
    if (!this._camada) return { chamadas: 0, triangulos: 0, instancias: 0 };
    return {
      chamadas: this._camada.ultimasChamadas,
      triangulos: this._camada.ultimosTriangulos,
      instancias: this._camada.ultimasInstancias,
    };
  }

  /** Liberta buffers e material da placa gráfica. */
  _limpar() {
    this._camada?.remover();
    if (this._material) this.jogo.render.libertarMaterial(this._material);
    if (this._geo) this.jogo.render.libertarMalha(this._geo);
    this._camada = null;
    this._material = null;
    this._geo = null;
  }

  /** Limpa recursos GPU ao sair da cena. */
  desconstruir() {
    this._limpar();
  }

  /** Mostra ou esconde o campo de relva. @param {boolean} visivel */
  mostrar(visivel) {
    if (this._camada) this._camada.visivel = visivel;
  }
}
