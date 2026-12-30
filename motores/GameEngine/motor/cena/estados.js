// A árvore de animação: que animação toca em cada momento, por estados e regras, como o AnimationTree do Godot.
import { NoCena, P } from "./no3d.js";
import { adaptadorDe, procurarAlvo } from "./estados-alvos.js";
import { DO_PERSONAGEM, Valores, passagemAFazer, pesosDaMistura } from "./estados-contas.js";
import { erroNoGrafo } from "./estados-validar.js";

const RAD = Math.PI / 180;
const FADE = 0.2;

export class ArvoreDeAnimacao extends NoCena {
  static descricao =
    "Escolhe a animação por estados e regras: parado, correr, saltar. Anima um Modelo, um SpriteAnimado2D " +
    "ou um Animador (bonecos por peças, sem esqueleto). As camadas mexem só alguns ossos, e só num Modelo. " +
    "Dentro de um Personagem ou de um Personagem2D já sabe a velocidade e se está no chão.";
  static marca = "animador";
  static folha = true;
  static props = {
    grafo: { tipo: "grafo", valor: {}, grupo: "Animação", rotulo: "Estados" },
    modelo: P.no({
      grupo: "Animação",
      rotulo: "Alvo",
      dica:
        "O Modelo, o SpriteAnimado2D ou o Animador a conduzir. Vazio: o pai, ou o que houver dentro dele " +
        "(primeiro um Modelo, depois um SpriteAnimado2D, depois um Animador).",
    }),
    ligada: P.sim(true, { grupo: "Animação", dica: "Desligada, as animações ficam para o guião." }),
  };
  static sinais = ["mudou", "acabou"];

  construir() {
    this._valores = new Valores(this.grafo.valores);
    /** @type {{ estado: string, acabou: boolean }[]} Onde vai cada camada. */
    this._onde = [];
    /** @type {object | null} A montagem do alvo onde a árvore já começou. */
    this._comecada = null;
    /** @type {object | null} O adaptador do alvo: ver estados-alvos.js. */
    this._conduz = null;
    this._avisou = false;
    this._erro = erroNoGrafo(this.grafo);
    if (this._erro && !this.editor) console.error(`${this.caminho}: ${this._erro}`);
  }
  desconstruir() {
    this._largar();
  }
  _largar() {
    this._conduz?.largar();
    if (this._dono?._estados === this) this._dono._estados = null;
    this._comecada = null;
    this._conduz = null;
  }
  /** @param {string} nome */
  _mudarLeve(nome) {
    if (nome !== "ligada") return false;
    if (!this.ligada) this._largar();
    return true;
  }

  /** O nó que esta árvore anima: um Modelo, um SpriteAnimado2D ou um Animador. */
  get alvo() {
    return this.modelo ? this.obter(this.modelo) : procurarAlvo(this.pai);
  }
  /** O Personagem ou o Personagem2D de onde vêm a velocidade e o chão. */
  get _personagem() {
    let no = this.pai;
    while (no && !no.aAndarA && !no.valoresDaAnimacao) no = no.pai;
    return no;
  }

  /**
   * Muda um valor: por("armado", true).
   * @param {string} nome
   * @param {number | boolean} valor
   */
  por(nome, valor) {
    this._conferir(nome);
    if (this._valores.gatilhos.has(nome)) {
      if (valor) this._valores.ligar(nome);
    } else this._valores.agora[nome] = valor;
    return this;
  }
  /** Liga um gatilho: ligar("atacar"). Vale para a primeira passagem que o use. @param {string} nome */
  ligar(nome) {
    this._conferir(nome);
    this._valores.ligar(nome);
    return this;
  }
  /** @param {string} nome @returns {number | boolean} */
  valor(nome) {
    return this._valores.agora[nome];
  }
  /** Tem este valor? @param {string} nome */
  tem(nome) {
    return nome in this._valores.agora || nome in DO_PERSONAGEM;
  }
  /** @param {string} nome */
  _conferir(nome) {
    if (this.tem(nome)) return;
    const ha = Object.keys({ ...DO_PERSONAGEM, ...this.grafo.valores }).join(", ");
    throw new Error(`${this.caminho}: não há o valor «${nome}». Há: ${ha}`);
  }

  /**
   * O estado em que está uma camada (a primeira, se não disseres).
   * @param {string} [camada]
   * @returns {string | null}
   */
  estado(camada) {
    return this._onde[this._qual(camada)]?.estado ?? null;
  }
  /** O estado de cada camada. @returns {(string | null)[]} */
  get estados() {
    return (this.grafo.camadas ?? []).map((_, qual) => this._onde[qual]?.estado ?? null);
  }
  /**
   * Vai já para um estado, sem esperar pelas regras.
   * @param {string} estado
   * @param {{ camada?: string, fade?: number }} [opcoes]
   */
  ir(estado, { camada, fade = FADE } = {}) {
    const qual = this._qual(camada);
    if (!(estado in (this.grafo.camadas?.[qual]?.estados ?? {})))
      throw new Error(`${this.caminho}: não há o estado «${estado}»`);
    if (!this._comecar()) return this;
    if (qual > 0 && !this._conduz.constructor.comCamadas) throw new Error(this._semCamadas());
    this._entrar(qual, estado, fade);
    return this;
  }
  /** @param {string} [camada] */
  _qual(camada) {
    if (camada === undefined) return 0;
    return (this.grafo.camadas ?? []).findIndex(({ nome }) => nome === camada);
  }

  /** Começa no alvo, se ele já lá estiver. @returns {boolean} */
  _comecar() {
    if (this._erro || !this.grafo.camadas) return false;
    const dono = this.alvo;
    const Adaptador = dono && adaptadorDe(dono);
    if (this.modelo && dono && !Adaptador) this._avisar(this._naoServe(dono));
    const montagem = Adaptador?.montagemDe(dono);
    if (!montagem) return false;
    if (montagem === this._comecada) return true;
    this._largar();
    this._comecada = montagem;
    this._conduz = new Adaptador(dono, this.grafo);
    this._dono = dono;
    dono._estados = this; // o Personagem e o Inimigo deixam de escolher as animações
    if (this.grafo.camadas.length > 1 && !Adaptador.comCamadas) this._avisar(this._semCamadas());
    if (this._conduz.falta) this._avisar(`${this.caminho}: ${this._conduz.falta}`);
    this._camadas.forEach(({ inicial }, qual) => this._entrar(qual, inicial, 0));
    return true;
  }
  /** As camadas que o alvo aceita: todas num Modelo, só a primeira nos outros. */
  get _camadas() {
    const { camadas } = this.grafo;
    return this._conduz.constructor.comCamadas ? camadas : camadas.slice(0, 1);
  }
  /** Uma vez por montagem, e só no jogo. @param {string} frase */
  _avisar(frase) {
    if (this._avisou || this.editor) return;
    this._avisou = true;
    console.error(frase);
  }
  /** @param {object} dono */
  _naoServe(dono) {
    const tipo = dono.constructor.name;
    return `${this.caminho}: «${this.modelo}» é um ${tipo}. Escolhe um Modelo, um SpriteAnimado2D ou um Animador`;
  }
  _semCamadas() {
    const aMais = this.grafo.camadas.slice(1).map(({ nome }) => `«${nome}»`);
    const { caminho, constructor } = this._dono;
    return (
      `${this.caminho}: as camadas precisam dos ossos de um Modelo, e «${caminho}» é um ${constructor.name}. ` +
      `Só conta a primeira; ${aMais.join(", ")} não toca. Para isso usa outra ArvoreDeAnimacao com outro Animador`
    );
  }

  /** @param {number} qual A camada. @param {string} nome O estado. @param {number} fade */
  _entrar(qual, nome, fade) {
    const antes = this._onde[qual]?.estado ?? null;
    this._onde[qual] = { estado: nome, acabou: false };
    const camada = this.grafo.camadas[qual];
    const estado = camada.estados[nome];
    const { ciclo, anim } = estado;
    const oque = estado.mistura ? pesosDaMistura(estado, this._valores.agora) : (anim ?? null);
    this._conduz.tocar(qual, oque, { ciclo, fade, velocidade: this._velocidadeDe(estado) });
    if (antes !== null) this.emitir("mudou", nome, antes, camada.nome);
  }

  /** @param {{ velocidade?: number | string }} estado */
  _velocidadeDe({ velocidade = 1 }) {
    return typeof velocidade === "string"
      ? Number(this._valores.agora[velocidade] ?? 1)
      : velocidade;
  }

  /** O que o Personagem está a fazer. */
  _lerPersonagem() {
    const quem = this._personagem;
    if (!quem) return;
    if (quem.valoresDaAnimacao) return void Object.assign(this._valores.agora, quem.valoresDaAnimacao());
    // a andar pela animação, a velocidade é a que se pede: a que se tem sai da animação que se escolher
    const [x, z] = quem.velocidadePedida ?? quem.aAndarA;
    const virado = (quem.rot[1] + (quem.frenteZ ? 0 : 180)) * RAD;
    const [seno, cosseno] = [Math.sin(virado), Math.cos(virado)];
    Object.assign(this._valores.agora, {
      velocidade: Math.hypot(x, z),
      frente: x * seno + z * cosseno,
      lado: z * seno - x * cosseno,
      sobe: quem.noAr > 0 ? quem.vy : 0,
      noChao: !(quem.noAr > 0.1),
      trepa: !!quem.travessia?.trepa,
    });
  }

  /** @param {number} dt */
  desenhar(dt) {
    if (this.editor || !this.ligada) return;
    this.passar(dt);
  }

  /**
   * Vê as regras e acerta as misturas.
   * @param {number} dt
   * @param {{ lerPersonagem?: boolean }} [opcoes] O editor experimenta a árvore com valores à mão.
   */
  passar(dt, { lerPersonagem = true } = {}) {
    if (!this._comecar()) return;
    if (lerPersonagem) this._lerPersonagem();
    this._camadas.forEach((camada, qual) => this._passarCamada(camada, qual));
    this._valores.passar(dt);
  }

  /** @param {object} camada @param {number} qual */
  _passarCamada(camada, qual) {
    const onde = this._onde[qual];
    const { agora } = this._valores;
    const acabou = this._conduz.acabou(qual);
    if (acabou && !onde.acabou) this.emitir("acabou", onde.estado, camada.nome);
    onde.acabou = acabou;
    const passagem = passagemAFazer(camada, onde.estado, agora, acabou);
    if (passagem) {
      this._valores.gastar(passagem.quando);
      this._entrar(qual, passagem.para, passagem.fade ?? FADE);
      return;
    }
    const estado = camada.estados[onde.estado];
    const pesos = estado.mistura ? pesosDaMistura(estado, agora) : null;
    this._conduz.acertar(qual, pesos, this._velocidadeDe(estado));
  }
}
