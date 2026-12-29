// Rasto: a fita de luz, de fogo ou de fumo que fica atrás de uma arma ou de uma nave.
import { No3D, P } from "./no3d.js";
import { ponto } from "./contas.js";
import { criarRasto } from "../extras/rasto.js";
import { IMAGENS_DE_RASTO } from "../extras/imagens-de-rasto.js";

/** Menos do que isto, em metros, é estar parado: não se junta um pedaço à fita. */
const PARADO = 0.002;
/** Quantos pontos a fita guarda por segundo de «dura», e o mínimo. */
const PONTOS_POR_SEGUNDO = 75;
const PONTOS_NO_MINIMO = 16;
const PONTOS_NO_MAXIMO = 240;

export class Rasto extends No3D {
  static marca = "rasto";
  static descricao =
    "Uma fita que fica atrás do nó quando ele se mexe: o corte de uma espada, fogo, magia, fumo. Vai da base à " +
    "ponta. Põe-no dentro do que se mexe e afina a ponta.";
  static props = {
    ligado: P.sim(true, {
      grupo: "Rasto",
      dica: "Desligado, o que já lá está apaga-se e não nasce mais. Liga-o só enquanto o golpe corta.",
    }),
    imagem: P.opcao("nenhuma", ["nenhuma", ...IMAGENS_DE_RASTO, "ficheiro"], {
      grupo: "Rasto",
      dica: "«nenhuma»: cor lisa, com um fio de luz na ponta. «ficheiro»: uma imagem tua.",
    }),
    textura: P.recurso("png,webp,jpg,jpeg", {
      grupo: "Rasto",
      so: { imagem: ["ficheiro"] },
      dica: "O lado direito da imagem fica junto ao nó, e o de cima na ponta.",
    }),
    fundoPreto: P.sim(false, {
      grupo: "Rasto",
      so: { imagem: ["ficheiro"] },
      rotulo: "O preto não se vê",
      dica: "Para imagens de fogo ou de luz sobre preto, sem transparência.",
    }),
    modo: P.opcao("repetida", ["repetida", "esticada"], {
      grupo: "Rasto",
      menos: { imagem: ["nenhuma"] },
      dica:
        "«repetida»: a imagem fica presa ao caminho e repete-se. " +
        "«esticada»: vai uma vez de uma ponta à outra do rasto.",
    }),
    repeteACada: P.numero(2, {
      grupo: "Rasto",
      min: 0.05,
      max: 200,
      passo: 0.1,
      unidade: "m",
      rotulo: "Repete a cada",
      menos: { imagem: ["nenhuma"] },
      so: { modo: ["repetida"] },
      dica: "Metros de caminho por cada imagem. As que vêm feitas são quatro vezes mais compridas do que altas.",
    }),
    cor: P.cor("#ffffff", { grupo: "Rasto", dica: "A cor na base. Com imagem, tinge-a." }),
    corPonta: P.cor("#ffffff", { grupo: "Rasto", rotulo: "Cor na ponta" }),
    brilho: P.numero(1.6, {
      grupo: "Rasto",
      min: 0,
      max: 20,
      passo: 0.1,
      dica: "Acima de 1 fica com halo (qualidade alta). O rasto tem luz própria: não escurece à noite.",
    }),
    dura: P.numero(0.25, {
      grupo: "Rasto",
      min: 0.02,
      max: 10,
      passo: 0.05,
      unidade: "s",
      dica: "Segundos que cada pedaço fica à vista.",
    }),
    base: P.vetor([0, 0, 0], {
      grupo: "Rasto",
      unidade: "m",
      dica: "Um dos lados da fita, a partir do nó.",
    }),
    ponta: P.vetor([0, 1, 0], {
      grupo: "Rasto",
      unidade: "m",
      dica: "O outro lado da fita, a partir do nó: a ponta da espada.",
    }),
  };
  /** @param {Record<string, unknown>} props */
  static recursos = ({ imagem, textura }) =>
    imagem === "ficheiro" && textura ? [String(textura)] : [];

  construir() {
    const { render, recursos } = this.jogo;
    const meu = this.imagem === "ficheiro" && this.textura;
    const feita = this.imagem === "nenhuma" || this.imagem === "ficheiro" ? null : this.imagem;
    const pontos = Math.ceil(this.dura * PONTOS_POR_SEGUNDO);
    /** @type {ReturnType<typeof criarRasto>} */
    this._fita = criarRasto(render, {
      cor: this.cor,
      ponta: this.corPonta,
      dura: this.dura,
      brilho: this.brilho,
      maximo: Math.min(PONTOS_NO_MAXIMO, Math.max(PONTOS_NO_MINIMO, pontos)),
      suave: this.dura > 1 ? 2 : 5,
      textura: meu ? recursos.get(this.textura) : feita,
      modo: this.modo,
      repeteACada: this.repeteACada,
      fundoPreto: this.fundoPreto,
    });
    /** @type {number[][] | null} A base e a ponta do último pedaço. */
    this._antes = null;
    /** @type {number[][] | null} A base e a ponta que um guião deu para este fotograma. */
    this._dados = null;
    /** @type {boolean} Um guião manda no caminho: a fita deixa de seguir o nó. */
    this._aMao = false;
    /** @type {number} Segundos desde o último pedaço. */
    this._espera = 0;
  }

  /** @param {string} nome */
  _mudarLeve(nome) {
    if (nome === "cor" || nome === "corPonta") this._fita.cores(this.cor, this.corPonta);
    else if (nome === "brilho") this._fita.material.uniforms.uForca = this.brilho;
    else return ["ligado", "base", "ponta"].includes(nome); // estas leem-se a cada fotograma
    return true;
  }

  /** Acaba esta fita: o próximo pedaço começa outra. Chama-o depois de mudar o nó de sítio de repente. */
  cortar() {
    this._fita?.cortar();
    this._antes = null;
    return this;
  }

  /** Apaga já o rasto todo. */
  limpar() {
    this._fita?.limpar();
    this._antes = null;
    return this;
  }

  /**
   * A fita passa por aqui e deixa de seguir o nó: chama-o a cada fotograma. Para seguir a mão de um modelo com ossos:
   *   rasto.passarPor(modelo.obj.ponto("mao_d"), modelo.obj.ponto("mao_d", [0, 0.9, 0]));
   * @param {number[]} base Ponto no mundo.
   * @param {number[]} ponta Ponto no mundo.
   */
  passarPor(base, ponta) {
    this._dados = [[...base], [...ponta]];
    this._aMao = true;
    return this;
  }

  /** @param {number} dt */
  desenhar(dt) {
    super.desenhar(dt);
    this._espera += dt;
    if (this.ligado) this._juntar();
    else if (this._antes) this.cortar(); // senão, ao ligar outra vez, a fita vinha de onde tinha ficado
    this._dados = null;
    this._fita.atualizar(dt);
    if (!this.visivelNoMundo) this._fita.objeto.visivel = false;
  }

  /** Junta um pedaço à fita, se o nó andou. */
  _juntar() {
    if (this._aMao && !this._dados) return;
    const { matriz } = this;
    const [base, ponta] = this._dados ?? [ponto(matriz, this.base), ponto(matriz, this.ponta)];
    const andou = (antes, agora) =>
      Math.hypot(...agora.map((metros, eixo) => metros - antes[eixo]));
    const parado =
      this._antes && andou(this._antes[0], base) + andou(this._antes[1], ponta) < PARADO;
    if (parado) return;
    // com muitos fotogramas por segundo a fita enchia-se antes de «dura»
    if (this._antes && this._espera < 1 / PONTOS_POR_SEGUNDO) return;
    this._espera = 0;
    this._antes = [base, ponta];
    this._fita.ponto(base, ponta);
  }

  /** O que o editor desenha quando está escolhido. */
  riscos() {
    const { matriz } = this;
    return [[ponto(matriz, this.base), ponto(matriz, this.ponta)]];
  }

  /** @param {boolean} visivel */
  mostrar(visivel) {
    if (!visivel && this._fita) this._fita.objeto.visivel = false;
  }

  desconstruir() {
    this._fita?.remover();
    this._fita = null;
  }
}
