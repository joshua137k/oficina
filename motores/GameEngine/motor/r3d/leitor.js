// Quem toca as animações de um esqueleto: uma só, várias misturadas, e as passagens entre elas.
// O corpo todo tem um leitor, e cada camada (só os braços, só a cabeça) tem o seu.
import { amostrar, misturarPoses, passarPose, pose, posesDeRascunho } from "./poses.js";

/**
 * @typedef {object} AToca O que está a tocar.
 * @property {string | null} animacao
 * @property {{ duracao: number, canais: object[] } | null} clip O que essa animação tem dentro.
 * @property {number} tempo Em segundos.
 * @property {boolean} ciclo
 * @property {number} velocidade
 * @property {Mistura | null} mistura
 * @property {number} fase Da mistura: 0 é o princípio de todas, 1 o fim.
 * @property {import("./poses.js").Pose} [foto] Uma pose parada, no lugar de uma animação.
 */

/**
 * @typedef {object} Mistura
 * @property {string[]} nomes
 * @property {number[]} pesos Somam 1.
 * @property {number} duracao A média das durações.
 */

/** Um tempo dentro da duração: dá a volta, ou para no fim. */
function dentroDe(duracao, tempo, ciclo) {
  if (!ciclo) return Math.max(0, Math.min(tempo, duracao));
  return duracao > 0 ? ((tempo % duracao) + duracao) % duracao : 0;
}

export class Leitor {
  /** @type {string | null} */
  animacao = null;
  /** @type {{ duracao: number, canais: object[] } | null} */
  clip = null;
  /** @type {number} */
  tempo = 0;
  /** @type {boolean} */
  acabou = false;
  /** @type {number} Quantas vezes tocar() começou um clip do início: distingue um recomeço de uma volta. */
  arranques = 0;
  /** @type {boolean} */
  ciclo = true;
  /** @type {number} */
  velocidade = 1;
  /** @type {Mistura | null} */
  mistura = null;
  /** @type {number} */
  fase = 0;
  /** @type {AToca | null} De onde se vem, durante uma passagem. */
  anterior = null;
  /** @type {number} Há quantos segundos começou a passagem. */
  fade = 0;
  /** @type {number} */
  duracaoFade = 0;
  /** @type {boolean} Posto num instante por pose(): o tempo não anda sozinho. */
  parado = false;
  /** @type {import("./raiz.js").Raiz | null} Andar pela animação: o caminho sai da pose e vai para «andou». */
  raiz = null;
  /** @type {number[]} O que o corpo andou no último avancar(): x, z e a volta, no espaço do modelo. */
  andou = [0, 0, 0];

  /** @param {object} gltf */
  constructor(gltf) {
    this.gltf = gltf;
  }

  /** @param {string} nome */
  _ler(nome) {
    const animacao = this.gltf.animacoes[nome];
    if (animacao) return animacao;
    const ha = Object.keys(this.gltf.animacoes).join(", ");
    throw new Error(`o modelo não tem a animação "${nome}". Há: ${ha}`);
  }

  /** Começa uma passagem: o que está a tocar fica por baixo, a desaparecer. @param {number} fade */
  _passar(fade) {
    const aTocar = this.animacao || this.mistura;
    if (!(fade > 0) || !aTocar) return void (this.anterior = null);
    // a meio de outra passagem, parte-se da pose que se está a ver: o boneco não dá um salto
    if (this.anterior) {
      const { nos, totalDeFormas } = this.gltf;
      const agora = pose(nos.length, totalDeFormas);
      this.escrever(agora);
      this.anterior = { foto: agora };
    } else {
      const { animacao, clip, tempo, ciclo, velocidade, mistura, fase } = this;
      this.anterior = { animacao, clip, tempo, ciclo, velocidade, mistura, fase };
    }
    this.fade = 0;
    this.duracaoFade = fade;
  }

  /**
   * Troca de animação. Chamar com a mesma não a reinicia.
   * @param {string} nome
   * @param {{ ciclo?: boolean, velocidade?: number, fade?: number, reiniciar?: boolean }} [opcoes]
   * @returns {boolean} Mudou de animação?
   */
  tocar(nome, { ciclo = true, velocidade = 1, fade = 0.15, reiniciar = false } = {}) {
    const clip = this._ler(nome);
    const nova = nome !== this.animacao || reiniciar || !!this.mistura;
    if (nova) this._passar(fade);
    this.ciclo = ciclo;
    this.velocidade = velocidade;
    this.parado = false;
    this.clip = clip;
    if (!nova) return false;
    this.mistura = null;
    this.animacao = nome;
    this.tempo = 0;
    this.acabou = false;
    this.arranques++;
    return true;
  }

  /**
   * Várias animações com pesos. As fases ficam certas mesmo que tenham durações diferentes.
   * @param {Record<string, number>} pesos
   * @param {{ velocidade?: number, fade?: number, reiniciar?: boolean }} [opcoes]
   */
  misturar(pesos, { velocidade = 1, fade = 0.15, reiniciar = false } = {}) {
    const nomes = Object.keys(pesos).filter((nome) => pesos[nome] > 0);
    if (!nomes.length) throw new Error("misturar: dá pelo menos um peso maior que 0");
    const duracoes = nomes.map((nome) => this._ler(nome).duracao);
    const soma = nomes.reduce((total, nome) => total + pesos[nome], 0);
    const certos = nomes.map((nome) => pesos[nome] / soma);
    if (!this.mistura || reiniciar) {
      this._passar(fade);
      this.fase = 0;
    }
    this.animacao = null;
    this.acabou = false;
    this.parado = false;
    this.velocidade = velocidade;
    const duracao = duracoes.reduce((total, segundos, i) => total + segundos * certos[i], 0);
    this.mistura = { nomes, pesos: certos, duracao };
  }

  parar() {
    this.animacao = null;
    this.mistura = null;
    this.anterior = null;
  }

  /**
   * Uma animação num instante, misturada com outra: é o que uma linha do tempo precisa.
   * @param {string} nome
   * @param {number} tempo Pode passar da duração.
   * @param {object} [opcoes]
   * @param {boolean} [opcoes.ciclo]
   * @param {number} [opcoes.velocidade] 0 fica parada; outra continua a partir daqui.
   * @param {{ nome: string, tempo: number, ciclo?: boolean } | null} [opcoes.de]
   * @param {number} [opcoes.k] 0: só a de trás. 1: só esta.
   */
  pose(nome, tempo, { ciclo = true, velocidade = 0, de = null, k = 1 } = {}) {
    const clip = this._ler(nome);
    const outra = de && k < 1 ? this.gltf.animacoes[de.nome] : null;
    this.animacao = nome;
    this.clip = clip;
    this.mistura = null;
    this.ciclo = ciclo;
    this.velocidade = velocidade;
    this.parado = velocidade === 0;
    this.tempo = dentroDe(clip.duracao, tempo, ciclo);
    this.acabou = !ciclo && tempo >= clip.duracao;
    this.anterior = null;
    if (outra) {
      const cicloDela = de.ciclo ?? true;
      const tempoDela = dentroDe(outra.duracao, de.tempo, cicloDela);
      this.anterior = {
        animacao: de.nome,
        clip: outra,
        tempo: tempoDela,
        ciclo: cicloDela,
        velocidade,
      };
    }
    this.fade = k;
    this.duracaoFade = 1;
  }

  /**
   * @param {AToca} oque
   * @param {number} dt
   * @returns {number[]} O que o corpo andou: x, z e a volta. Zeros, se não se anda pela animação.
   */
  _andar(oque, dt) {
    let andou = [0, 0, 0];
    if (oque.mistura) {
      const { duracao } = oque.mistura;
      const passo = duracao > 0 ? (dt * oque.velocidade) / duracao : 0;
      if (this.raiz) andou = this._andarNaMistura(oque.mistura, oque.fase, oque.fase + passo);
      oque.fase = dentroDe(1, oque.fase + passo, true);
    } else if (oque.animacao) {
      const depois = oque.tempo + dt * oque.velocidade;
      if (this.raiz) andou = this.raiz.entre(oque.clip, oque.tempo, depois, oque.ciclo);
      oque.tempo = dentroDe(oque.clip.duracao, depois, oque.ciclo);
    }
    return andou;
  }

  /** @param {Mistura} mistura @param {number} de @param {number} ate @returns {number[]} */
  _andarNaMistura({ nomes, pesos }, de, ate) {
    const andou = [0, 0, 0];
    nomes.forEach((nome, i) => {
      const clip = this.gltf.animacoes[nome];
      const passo = this.raiz.entre(clip, de * clip.duracao, ate * clip.duracao, true);
      passo.forEach((valor, e) => (andou[e] += valor * pesos[i]));
    });
    return andou;
  }

  /** O que está a tocar leva o corpo a algum lado? Só conta com «raiz». @returns {boolean} */
  get anda() {
    if (!this.raiz) return false;
    const nomes = this.mistura?.nomes ?? (this.animacao ? [this.animacao] : []);
    return nomes.some((nome) => this.raiz.percurso(this.gltf.animacoes[nome]).anda);
  }

  /**
   * Passa o tempo.
   * @param {number} dt Em segundos.
   * @returns {boolean} A pose mudou?
   */
  avancar(dt) {
    if (this.raiz) this.andou = [0, 0, 0];
    if (!this.animacao && !this.mistura) return false;
    if (this.parado || (this.velocidade === 0 && !this.anterior)) return false;
    const andou = this._andar(this, dt);
    if (this.raiz) this.andou = andou;
    if (this.animacao && !this.ciclo) {
      const { duracao } = this.clip;
      this.acabou = this.velocidade < 0 ? this.tempo <= 0 : this.tempo >= duracao;
    }
    // a de onde se vem continua ao seu ritmo; se era de uma só vez, fica parada no fim
    if (this.anterior) {
      this.fade += dt;
      const antes = this._andar(this.anterior, dt);
      if (this.raiz) {
        const quanto = Math.min(1, this.fade / this.duracaoFade);
        this.andou = andou.map((valor, e) => antes[e] + (valor - antes[e]) * quanto);
      }
      if (this.fade >= this.duracaoFade) this.anterior = null;
    }
    return true;
  }

  /**
   * @param {object | null} clip
   * @param {number} tempo
   * @param {import("./poses.js").Pose} saida
   */
  _amostrar(clip, tempo, saida) {
    amostrar(this.gltf, clip, tempo, saida);
    if (clip) this.raiz?.tirarDaPose(clip, tempo, saida);
  }

  /**
   * @param {AToca} oque
   * @param {import("./poses.js").Pose} saida
   * @param {number} atraso Em segundos: a pose de há bocadinho.
   */
  _escreverUm(oque, saida, atraso) {
    const { gltf } = this;
    if (oque.foto) return passarPose(oque.foto, saida);
    const antes = atraso * (oque.velocidade ?? 1);
    if (!oque.mistura) {
      const { clip, tempo, ciclo } = oque;
      const quando = antes ? dentroDe(clip?.duracao ?? 0, tempo - antes, ciclo) : tempo;
      return this._amostrar(oque.animacao ? clip : null, quando, saida);
    }
    const { duracao } = oque.mistura;
    const fase = antes && duracao > 0 ? dentroDe(1, oque.fase - antes / duracao, true) : oque.fase;
    const rascunho = posesDeRascunho(gltf)[2];
    let soma = 0;
    oque.mistura.nomes.forEach((nome, i) => {
      const animacao = gltf.animacoes[nome];
      const peso = oque.mistura.pesos[i];
      soma += peso;
      this._amostrar(animacao, fase * animacao.duracao, i ? rascunho : saida);
      if (i) misturarPoses(gltf, saida, rascunho, peso / soma);
    });
  }

  /**
   * Escreve a pose de agora.
   * @param {import("./poses.js").Pose} saida
   * @param {number} [atraso] Em segundos: a pose de há bocadinho, entre os dois últimos passos do jogo.
   */
  escrever(saida, atraso = 0) {
    if (!this.anterior) return this._escreverUm(this, saida, atraso);
    const nova = posesDeRascunho(this.gltf)[0];
    this._escreverUm(this.anterior, saida, atraso);
    this._escreverUm(this, nova, atraso);
    misturarPoses(this.gltf, saida, nova, this.fade / this.duracaoFade);
  }
}

/** Uma animação por cima da do corpo, só em alguns ossos. */
export class Camada {
  /** @type {number} Quanto se vê agora. */
  peso = 0;
  /** @type {boolean} Já acabou de sair: pode deitar-se fora. */
  saiu = false;
  /** @type {number} */
  _alvo = 1;
  /** @type {number} Quanto o peso muda por segundo. */
  _ritmo = 0;

  /** @param {object} gltf */
  constructor(gltf) {
    this.gltf = gltf;
    this.leitor = new Leitor(gltf);
    this.mascara = new Uint8Array(gltf.nos.length);
  }

  get nome() {
    return this.leitor.animacao;
  }
  get tempo() {
    return this.leitor.tempo;
  }
  set tempo(segundos) {
    this.leitor.tempo = segundos;
  }

  /** Os ossos que esta camada mexe. Os filhos deles também entram. @param {string[]} ossos */
  porOssos(ossos) {
    const { nos, ordem } = this.gltf;
    const pedidos = new Set(ossos);
    if (!nos.some((no) => pedidos.has(no.nome))) {
      const ha = nos.map((no) => no.nome).filter(Boolean);
      const quais = JSON.stringify(ossos);
      throw new Error(`camada: nenhum dos ossos ${quais} existe. Há: ${ha.join(", ")}`);
    }
    for (const i of ordem) {
      const { nome, pai } = nos[i];
      this.mascara[i] = pedidos.has(nome) || (pai >= 0 && this.mascara[pai]) ? 1 : 0;
    }
  }

  /** @param {string | Record<string, number>} oque @param {object} opcoes As de Leitor.tocar(). */
  tocar(oque, opcoes) {
    if (typeof oque === "string") this.leitor.tocar(oque, opcoes);
    else this.leitor.misturar(oque, opcoes);
  }

  /** @param {number} peso @param {number} fade */
  entrar(peso, fade) {
    this.saiu = false;
    this._alvo = peso;
    this._ritmo = fade > 0 ? 1 / fade : 0;
    if (!(fade > 0)) this.peso = peso;
  }

  /** @param {number} fade */
  sair(fade) {
    this._alvo = 0;
    this._ritmo = 1 / fade;
  }

  /** @param {number} dt @returns {boolean} A pose mudou? */
  avancar(dt) {
    const falta = this._alvo - this.peso;
    if (falta) {
      const passo = this._ritmo * dt;
      this.peso = Math.abs(falta) <= passo ? this._alvo : this.peso + Math.sign(falta) * passo;
      this.saiu = this._alvo === 0 && this.peso === 0;
    }
    return this.leitor.avancar(dt) || falta !== 0;
  }
}
