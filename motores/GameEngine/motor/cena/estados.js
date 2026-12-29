// A árvore de animação: que animação toca em cada momento, por estados e regras, como o AnimationTree do Godot.
import { NoCena, P } from "./no3d.js";
import { DO_PERSONAGEM, Valores, passagemAFazer, pesosDaMistura } from "./estados-contas.js";
import { erroNoGrafo } from "./estados-validar.js";

const RAD = Math.PI / 180;
const FADE = 0.2;

export class ArvoreDeAnimacao extends NoCena {
  static descricao =
    "Escolhe a animação de um Modelo por estados e regras: parado, correr, saltar. " +
    "As camadas mexem só alguns ossos. Dentro de um Personagem já sabe a velocidade e se está no chão.";
  static marca = "animador";
  static folha = true;
  static props = {
    grafo: { tipo: "grafo", valor: {}, grupo: "Animação", rotulo: "Estados" },
    modelo: P.no({
      grupo: "Animação",
      dica: "O Modelo a animar. Vazio: o pai, ou o primeiro que houver dentro dele.",
    }),
    ligada: P.sim(true, { grupo: "Animação", dica: "Desligada, o modelo fica para o guião." }),
  };
  static sinais = ["mudou", "acabou"];

  construir() {
    this._valores = new Valores(this.grafo.valores);
    /** @type {{ estado: string, acabou: boolean }[]} Onde vai cada camada. */
    this._onde = [];
    /** @type {object | null} O modelo onde a árvore já começou. */
    this._comecada = null;
    this._erro = erroNoGrafo(this.grafo);
    if (this._erro && !this.editor) console.error(`${this.caminho}: ${this._erro}`);
  }
  desconstruir() {
    this._largar();
  }
  _largar() {
    const modelo = this._comecada;
    for (const { nome } of this.grafo.camadas?.slice(1) ?? []) modelo?.camada(null, { qual: nome });
    if (this._dono?._estados === this) this._dono._estados = null;
    this._comecada = null;
  }
  /** @param {string} nome */
  _mudarLeve(nome) {
    if (nome !== "ligada") return false;
    if (!this.ligada) this._largar();
    return true;
  }

  /** O nó Modelo que esta árvore anima. */
  get alvo() {
    if (this.modelo) return this.obter(this.modelo);
    const eModelo = (no) => "modelo" in no && !!no.tocar;
    return eModelo(this.pai) ? this.pai : this.pai?.encontrar(eModelo);
  }
  /** O Personagem de onde vêm a velocidade e o chão. */
  get _personagem() {
    let no = this.pai;
    while (no && !no.aAndarA) no = no.pai;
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
    if (this._comecar()) this._entrar(qual, estado, fade);
    return this;
  }
  /** @param {string} [camada] */
  _qual(camada) {
    if (camada === undefined) return 0;
    return (this.grafo.camadas ?? []).findIndex(({ nome }) => nome === camada);
  }

  /** Começa no modelo, se ele já lá estiver. @returns {object | null} O modelo. */
  _comecar() {
    const dono = this.alvo;
    const modelo = dono?.modelo;
    if (!modelo || this._erro || !this.grafo.camadas) return null;
    if (modelo === this._comecada) return modelo;
    this._largar();
    this._comecada = modelo;
    this._dono = dono;
    dono._estados = this; // o Personagem e o Inimigo deixam de escolher as animações
    this.grafo.camadas.forEach(({ inicial }, qual) => this._entrar(qual, inicial, 0));
    return modelo;
  }

  /** @param {number} qual A camada. @param {string} nome O estado. @param {number} fade */
  _entrar(qual, nome, fade) {
    const antes = this._onde[qual]?.estado ?? null;
    this._onde[qual] = { estado: nome, acabou: false };
    const camada = this.grafo.camadas[qual];
    const estado = camada.estados[nome];
    const { ciclo = true, anim } = estado;
    const opcoes = { ciclo, fade, reiniciar: true, velocidade: this._velocidadeDe(estado) };
    const oque = estado.mistura ? pesosDaMistura(estado, this._valores.agora) : (anim ?? null);
    const modelo = this._comecada;
    if (qual > 0) {
      const { ossos, peso = 1 } = camada;
      modelo.camada(oque, { ...opcoes, ossos, peso, qual: camada.nome });
    } else if (estado.mistura) modelo.misturar(oque, opcoes);
    else modelo.tocar(oque, opcoes);
    if (antes !== null) this.emitir("mudou", nome, antes, camada.nome);
  }

  /** @param {{ velocidade?: number | string }} estado */
  _velocidadeDe({ velocidade = 1 }) {
    return typeof velocidade === "string"
      ? Number(this._valores.agora[velocidade] ?? 1)
      : velocidade;
  }

  /** @param {number} qual A camada. @returns {import("../r3d/leitor.js").Leitor | undefined} */
  _leitor(qual) {
    if (qual === 0) return this._comecada.leitor;
    return this._comecada.camadas.get(this.grafo.camadas[qual].nome)?.leitor;
  }

  /** O que o Personagem está a fazer. */
  _lerPersonagem() {
    const quem = this._personagem;
    if (!quem) return;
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
    this.grafo.camadas.forEach((camada, qual) => this._passarCamada(camada, qual));
    this._valores.passar(dt);
  }

  /** @param {object} camada @param {number} qual */
  _passarCamada(camada, qual) {
    const onde = this._onde[qual];
    const { agora } = this._valores;
    const acabou = !!this._leitor(qual)?.acabou;
    if (acabou && !onde.acabou) this.emitir("acabou", onde.estado, camada.nome);
    onde.acabou = acabou;
    const passagem = passagemAFazer(camada, onde.estado, agora, acabou);
    if (passagem) {
      this._valores.gastar(passagem.quando);
      this._entrar(qual, passagem.para, passagem.fade ?? FADE);
      return;
    }
    const estado = camada.estados[onde.estado];
    const leitor = this._leitor(qual);
    if (!leitor) return;
    if (estado.mistura) leitor.misturar(pesosDaMistura(estado, agora));
    leitor.velocidade = this._velocidadeDe(estado);
  }
}
