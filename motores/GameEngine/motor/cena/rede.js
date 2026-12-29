// O multijogador por salas (motor/net/multijogador.js) como nó de uma cena. Fala com o servidor de salas da engine
// (motor/sem-janela/salas.js).
import { Multijogador } from "../net/multijogador.js";
import { NoCena, P } from "./no3d.js";

/** O servidor corta quem passa das 300 mensagens por segundo: aqui fica-se abaixo, com folga para o resto. */
const ESCRITAS_POR_SEGUNDO = 200;
/** As chaves partilhadas deste nó começam assim, para não se misturarem com as do jogo. */
const PREFIXO = "no:";

/**
 * Um nó da cena que anda a ser igualado entre jogadores.
 * @typedef {object} Alvo
 * @property {any} no O nó.
 * @property {string[]} props As propriedades dele que viajam.
 * @property {string} ultimo O último estado visto, em texto: só se envia o que muda.
 */

export class SincronizadorRede extends NoCena {
  static descricao =
    "Liga a cena a uma sala: os nós registados com sincronizar() ficam iguais em todos os jogadores. " +
    "Quem mexe no nó manda; quem entra depois recebe o último estado.";
  static props = {
    endereco: P.texto("ws://127.0.0.1:8123", { grupo: "Rede" }),
    sala: P.texto("sala1", { grupo: "Rede" }),
    jogador: P.texto("jogador", { grupo: "Rede", rotulo: "Nome do jogador" }),
    ligarAoAbrir: P.sim(false, { grupo: "Rede", rotulo: "Ligar ao abrir" }),
    taxaHz: P.numero(15, { grupo: "Rede", min: 1, max: 60, passo: 1, rotulo: "Envios/s" }),
  };
  static sinais = ["ligou", "desligou", "entrou", "saiu", "mensagem", "erro"];

  construir() {
    /** @type {Multijogador | null} A ligação; dá o resto (partilhar, rpc, souAnfitriao). */
    this.rede = null;
    /** @type {Map<string, Alvo>} */
    this.alvos = new Map();
    this._passado = 0;
    if (!this.editor && this.ligarAoAbrir && this.endereco) this.ligar();
  }

  /** @returns {boolean} */
  get ligado() {
    return this.rede?.ligado ?? false;
  }

  /**
   * @param {string} [endereco]
   * @param {string} [sala]
   * @returns {Promise<boolean>} true quando já está dentro da sala.
   */
  async ligar(endereco = this.endereco, sala = this.sala) {
    this.desligar();
    const rede = new Multijogador(endereco);
    this.rede = rede;
    rede.jogadorEntrou.ligar((j) => this.emitir("entrou", j));
    rede.jogadorSaiu.ligar((j) => this.emitir("saiu", j));
    rede.desligado.ligar(() => this.emitir("desligou"));
    rede.erro.ligar((erro) => this.emitir("erro", erro));
    rede.partilhadoMudou.ligar((chave, valor, de) => this._receber(chave, valor, de));
    rede.quando("mensagem", (mensagem, de) => this.emitir("mensagem", { ...mensagem, de }));
    try {
      await rede.entrar(sala, { nome: this.jogador });
    } catch (erro) {
      if (this.rede === rede) this.emitir("erro", erro);
      return false;
    }
    this.emitir("ligou", { endereco, sala });
    return true;
  }

  desligar() {
    this.rede?.sair();
    this.rede = null;
  }

  /**
   * Passa a igualar um nó entre os jogadores. A chave é a mesma em todos: por omissão é o nome do nó.
   * Para um nó que é só de um jogador (o boneco dele), usa uma chave com o id dele.
   * @param {any} no
   * @param {string[]} [props]
   * @param {string} [chave]
   * @returns {this}
   */
  sincronizar(no, props = ["pos", "rot"], chave = no?.nome) {
    if (!no || !chave) return this;
    const alvo = { no, props, ultimo: "" };
    alvo.ultimo = JSON.stringify(this._ler(alvo));
    this.alvos.set(chave, alvo);
    const jaHavia = this.rede?.partilhado.get(PREFIXO + chave);
    if (jaHavia) this._aplicar(alvo, jaHavia);
    return this;
  }

  /** @param {string} chave O que se deu a sincronizar() (o nome do nó, se não se deu outra). */
  pararSincronizar(chave) {
    this.alvos.delete(chave);
    return this;
  }

  /**
   * Manda um aviso aos outros jogadores; chega-lhes pelo sinal «mensagem», como { tipo, dados, de }.
   * @param {string} tipo
   * @param {unknown} [dados]
   * @returns {boolean}
   */
  enviar(tipo, dados = null) {
    if (!this.ligado) return false;
    this.rede.rpc("mensagem", { tipo, dados });
    return true;
  }

  atualizar(dt) {
    if (this.editor || !this.ligado) return;
    this._passado += dt;
    const passo = 1 / Math.max(1, this.taxaHz);
    if (this._passado < passo) return;
    this._passado %= passo;
    this._enviarMudancas(Math.max(1, Math.floor(ESCRITAS_POR_SEGUNDO / this.taxaHz)));
  }

  /** @param {number} quantas O máximo de nós que se enviam desta vez; o resto fica para a seguinte. */
  _enviarMudancas(quantas) {
    const mudados = [];
    for (const [chave, alvo] of this.alvos) {
      const estado = this._ler(alvo);
      const texto = JSON.stringify(estado);
      if (texto === alvo.ultimo) continue;
      alvo.ultimo = texto;
      this.rede.partilhar(PREFIXO + chave, estado);
      mudados.push([chave, alvo]);
      if (mudados.length >= quantas) break;
    }
    // quem já enviou passa para o fim da fila, para os outros também terem vez
    for (const [chave, alvo] of mudados) {
      this.alvos.delete(chave);
      this.alvos.set(chave, alvo);
    }
  }

  /** @param {Alvo} alvo @returns {Record<string, unknown>} */
  _ler({ no, props }) {
    const estado = {};
    for (const nome of props) {
      const valor = no[nome];
      if (valor === undefined) continue;
      estado[nome] = ArrayBuffer.isView(valor) || Array.isArray(valor) ? Array.from(valor) : valor;
    }
    return estado;
  }

  /** @param {Alvo} alvo @param {Record<string, unknown>} estado */
  _aplicar(alvo, estado) {
    for (const [nome, valor] of Object.entries(estado)) {
      if (alvo.props.includes(nome)) alvo.no[nome] = Array.isArray(valor) ? [...valor] : valor;
    }
    alvo.ultimo = JSON.stringify(this._ler(alvo));
  }

  /** @param {string} chave @param {any} valor @param {unknown} de Quem escreveu. */
  _receber(chave, valor, de) {
    if (!chave.startsWith(PREFIXO) || !valor || de === this.rede?.id) return;
    const alvo = this.alvos.get(chave.slice(PREFIXO.length));
    if (alvo) this._aplicar(alvo, valor);
  }

  desconstruir() {
    this.desligar();
    this.alvos.clear();
  }
}
