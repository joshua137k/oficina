// O jogo aberto por abrirJogo(): avançar o tempo, achar nós, mandar nas personagens, ouvir sinais, fechar.
import { DT, assentar, darPasso } from "../core/passo.js";
import { Sinal } from "../nos/sinal.js";

/** @type {number} Um servidor atrasado abranda em vez de encravar: não recupera mais do que isto de uma vez. */
const MAIS_PASSOS_DE_UMA_VEZ = 15;
/** @type {number} Passos seguidos com um erro no próprio ciclo, até se desistir. */
const MAIS_FALHAS_SEGUIDAS = 30;
/** @type {number} Quanto se espera por arvore.esperarPor(), em milissegundos. */
const ESPERA_AO_ABRIR = 30000;

/**
 * A promessa, ou um erro se ela não acabar a tempo.
 * @param {Promise<any>} promessa
 * @param {string} cena
 */
async function semFicarPreso(promessa, cena) {
  let relogio;
  const demais = new Promise((_, falhar) => {
    const erro = new Error(
      `${cena}: um guião pediu arvore.esperarPor() por uma coisa que não acabou em ${ESPERA_AO_ABRIR / 1000} s. ` +
        "Sem janela não há cliques, nem sons, nem imagens por que esperar.",
    );
    relogio = setTimeout(() => falhar(erro), ESPERA_AO_ABRIR);
  });
  try {
    await Promise.race([promessa, demais]);
  } finally {
    clearTimeout(relogio);
  }
}

export class JogoSemJanela {
  /**
   * @param {object} estado O «jogo» dos guiões.
   * @param {import("../cena/index.js").ArvoreDeCenas} arvore
   * @param {((erro: Error, onde: string) => void) | null} [aoErro]
   */
  constructor(estado, arvore, aoErro = null) {
    /** @type {object} O mesmo objeto que os guiões têm em this.jogo. */
    this.jogo = estado;
    /** @type {import("../cena/index.js").ArvoreDeCenas} */
    this.arvore = arvore;
    /** @type {Sinal} Emitido no fim de cada passo, com o número do passo. */
    this.passou = new Sinal("passou");
    /** @type {number} Quantos passos já se deram. */
    this.passos = 0;
    /** @type {boolean} */
    this.fechado = false;
    /** @type {number} Segundos pedidos a passar() que ainda não chegam para um passo. */
    this.porPassar = 0;
    /** @type {number} */
    this.falhasSeguidas = 0;
    /** @type {object | null} O setInterval de correr(). */
    this.relogio = null;
    estado.arvore = arvore;
    if (aoErro) this.contarErrosA(aoErro);
  }

  /** @param {(erro: Error, onde: string) => void} aoErro */
  contarErrosA(aoErro) {
    const { registo } = this.jogo;
    const juntar = registo.juntar.bind(registo);
    registo.juntar = (erro, onde) => {
      juntar(erro, onde);
      aoErro(erro, onde);
    };
  }

  // ---------- o tempo ----------

  /** @returns {number} Os segundos de jogo que já passaram. */
  get tempo() {
    return this.jogo.tempo;
  }

  /**
   * Dá passos de 1/60 de segundo, já. O que um guião espera com «await» só continua quando esta função acaba:
   * para muitos passos seguidos com guiões desses, usa deixarPassar().
   * @param {number} [quantos]
   * @returns {this}
   */
  avancar(quantos = 1) {
    if (this.fechado) throw new Error("este jogo já foi fechado com fechar()");
    for (let i = 0; i < quantos; i++) this.umPasso();
    return this;
  }

  umPasso() {
    const { jogo } = this;
    if (jogo.pausado) {
      jogo.emPausa?.();
      if (jogo.pausado) return;
    }
    try {
      darPasso(jogo);
      assentar(jogo, DT, 1);
      jogo.render.avancar(DT);
      this.falhasSeguidas = 0;
    } catch (erro) {
      this.falhasSeguidas++;
      const demais = this.falhasSeguidas >= MAIS_FALHAS_SEGUIDAS;
      if (demais || !jogo.aguentar(erro, "ciclo do jogo")) {
        this.parar();
        throw erro;
      }
    }
    this.passos++;
    this.passou.emitir(this.passos);
  }

  /**
   * Como avancar(), mas deixa os «await» dos guiões continuarem entre os passos, como no browser.
   * @param {number} quantos
   */
  async deixarPassar(quantos) {
    for (let i = 0; i < quantos && !this.fechado; i++) {
      this.avancar();
      await new Promise((seguir) => setImmediate(seguir));
    }
  }

  /**
   * Avança o tempo que passou no teu relógio. Dá os passos que couberem e guarda o resto para a próxima vez.
   * @param {number} segundos
   * @returns {number} Quantos passos deu.
   */
  passar(segundos) {
    this.porPassar += Math.max(0, segundos);
    // sem a folga, 0.05 s dariam ora 2 passos, ora 3
    const cabem = Math.floor(this.porPassar / DT + 1e-6);
    const passos = Math.min(MAIS_PASSOS_DE_UMA_VEZ, cabem);
    this.porPassar = cabem > passos ? 0 : Math.max(0, this.porPassar - passos * DT);
    this.avancar(passos);
    return passos;
  }

  /**
   * Corre sozinho, ao ritmo do relógio, até parar() ou fechar().
   * @returns {this}
   */
  correr() {
    if (this.relogio) return this;
    let antes = performance.now();
    this.relogio = setInterval(() => {
      const agora = performance.now();
      this.passar((agora - antes) / 1000);
      antes = agora;
    }, DT * 1000);
    return this;
  }

  /** @returns {this} */
  parar() {
    clearInterval(this.relogio);
    this.relogio = null;
    return this;
  }

  // ---------- a cena ----------

  /** @returns {object | null} A raiz da cena aberta. */
  get cena() {
    return this.arvore.cena;
  }

  /**
   * Um nó da cena, pelo caminho a partir da raiz ("Salas/Porta") ou só pelo nome, esteja onde estiver.
   * @param {string} qual
   * @returns {object | null}
   */
  obter(qual) {
    return this.cena?.obter(qual) ?? this.cena?.encontrar(qual) ?? null;
  }

  /**
   * @param {string} nome
   * @returns {object[]} Os nós desse grupo.
   */
  grupo(nome) {
    return this.arvore.grupo(nome);
  }

  /**
   * Ouve um sinal de um nó.
   * @param {object | string} no O nó, ou o nome dele.
   * @param {string} sinal
   * @param {(...dados: any[]) => void} fazer
   * @returns {() => void} Para deixar de ouvir.
   */
  ligar(no, sinal, fazer) {
    const alvo = typeof no === "string" ? this.obter(no) : no;
    if (!alvo) throw new Error(`ligar «${sinal}»: não há nenhum nó «${no}» na cena`);
    return alvo.sinal(sinal).ligar(fazer);
  }

  /**
   * Mete uma cena dentro da que está aberta: a personagem de quem acabou de entrar, por exemplo.
   * @param {string} ficheiro
   * @param {{ em?: object, pos?: number[], nome?: string }} [opcoes]
   * @returns {Promise<object>} O nó novo.
   */
  async juntar(ficheiro, { em = null, pos = null, nome = null } = {}) {
    await this.arvore.cenas.cena(ficheiro);
    if (this.fechado) throw new Error(`o jogo fechou enquanto se lia ${ficheiro}`);
    const no = this.arvore.cenas.criar({ cena: ficheiro });
    if (pos) no.pos = [...pos];
    if (nome) no.nome = nome;
    return (em ?? this.cena).juntar(no);
  }

  /**
   * Troca de cena e espera que ela esteja pronta.
   * @param {string} ficheiro
   * @returns {Promise<object>} A raiz da cena nova.
   */
  async irPara(ficheiro) {
    const cena = await this.arvore.irPara(ficheiro);
    await semFicarPreso(Promise.all(this.arvore._esperas.splice(0)), ficheiro);
    return cena;
  }

  /** Acaba com o jogo e devolve a memória. */
  fechar() {
    if (this.fechado) return;
    this.parar();
    this.fechado = true;
    this.arvore.fechar();
    this.jogo.fisica?.w.free();
    this.passou.limpar();
  }
}
