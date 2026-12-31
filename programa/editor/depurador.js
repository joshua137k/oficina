// O depurador do «Jogar»: parar, avançar um passo, mudar a velocidade, e ver e mudar os nós do jogo que está a correr.
// O jogo está noutra origem: só se fala com ele por mensagens. Do lado dele responde motor/cena/depurador-editor.js.
import { avisar, botao, el, icone, lembrar, puxador, tenta } from "./base.js";
import { ArvoreDoJogo } from "./depurador-arvore.js";
import { ValoresDoNo } from "./depurador-valores.js";
import { vistaDe } from "./ponte.js";

/** @type {number} De quanto em quanto tempo se pergunta ao jogo como está, em milissegundos. */
const INTERVALO = 250;
/** @type {number} Uma pergunta sem resposta há mais do que isto perdeu-se: a página recarregou. */
const DESISTIR = 2000;
/** @type {[string, string][]} */
const VELOCIDADES = [
  ["0.1", "10 % da velocidade"],
  ["0.25", "25 % da velocidade"],
  ["0.5", "Metade da velocidade"],
  ["1", "Velocidade normal"],
  ["2", "2 vezes mais rápido"],
  ["4", "4 vezes mais rápido"],
];

export class Depurador {
  /**
   * @param {HTMLIFrameElement} quadro O jogo.
   * @param {string} endereco
   * @param {(caminho: string, linha: number) => void} abrirSitio Abre um guião nessa linha.
   */
  constructor(quadro, endereco, abrirSitio) {
    /** @type {any} jogo.parar(), jogo.mudar(…): cada chamada é uma mensagem, e devolve uma promessa. */
    this.jogo = vistaDe(quadro, endereco);
    /** @type {(caminho: string, linha: number) => void} */
    this.abrirSitio = abrirSitio;
    /** @type {boolean} O jogo já abriu e responde. */
    this.vivo = false;
    /** @type {boolean} */
    this.parado = false;
    /** @type {number} A árvore que está no ecrã. */
    this.versao = 0;
    /** @type {number} O erro que está à vista. 0: nenhum. O mesmo erro outra vez já é outro. */
    this.erro = 0;
    /** @type {number} Quando se fez a pergunta que ainda não teve resposta. 0: nenhuma. */
    this.aEspera = 0;
    /** @type {number} Muda com cada página: a resposta de uma página antiga não conta. */
    this.pagina = 0;
    /** @type {ArvoreDoJogo} */
    this.arvore = new ArvoreDoJogo((id) => this.escolher(id));
    /** @type {ValoresDoNo} */
    this.valores = new ValoresDoNo(
      (id, caminho, valor) => this.mandar("mudar", id, caminho, valor),
      (id) => this.escolher(id),
    );
    this.criarBotoes();
    this.criarPainel();
    this.acertarBotoes({ parado: false, velocidade: 1 });
    /** @type {number} */
    this.relogio = setInterval(() => this.perguntar(), INTERVALO);
  }

  // ---------- o que se vê ----------

  criarBotoes() {
    /** @type {HTMLButtonElement} */
    this.botaoParar = botao("Pausar", () => this.mandar(this.parado ? "continuar" : "parar"), {
      dica: "Parar e continuar o tempo do jogo",
    });
    /** @type {HTMLButtonElement} */
    this.botaoPasso = botao("Avançar um passo", () => this.mandar("avancar", 1), {
      dica: "Dar um passo do jogo (1/60 de segundo) e ficar em pausa",
    });
    /** @type {HTMLSelectElement} */
    this.escolhaDaVelocidade = el(
      "select.campo",
      {
        style: { width: "160px" },
        "aria-label": "Velocidade do tempo",
        onchange: () => this.mandar("velocidade", Number(this.escolhaDaVelocidade.value)),
      },
      VELOCIDADES.map(([value, texto]) => el("option", { value }, texto)),
    );
    /** @type {HTMLButtonElement} */
    this.botaoPainel = botao("Nós e valores", () => this.abrirPainel(this.painel.hidden), {
      dica: "Ver e mudar os nós do jogo que está a correr",
      premido: false,
    });
    this.verColisoes = lembrar.ler("depuradorColisoes", false);
    /** @type {HTMLButtonElement} */
    this.botaoColisoes = botao("Colisões", () => this.alternarColisoes(!this.verColisoes), {
      dica: "Desenhar formas de colisão, áreas e hitboxes ao vivo sobre o jogo",
      premido: this.verColisoes,
    });
    /** @type {HTMLElement} */
    this.nota = el("span.fraco", { role: "status" });
    /** @type {HTMLElement[]} */
    this.botoes = [
      this.botaoParar,
      this.botaoPasso,
      this.escolhaDaVelocidade,
      this.botaoColisoes,
      this.botaoPainel,
      this.nota,
    ];
  }

  /** @param {boolean} ligar */
  alternarColisoes(ligar) {
    this.verColisoes = !!ligar;
    lembrar.por("depuradorColisoes", this.verColisoes);
    this.botaoColisoes.setAttribute("aria-pressed", String(this.verColisoes));
    if (this.vivo) this.mandar("colisoes", this.verColisoes);
  }

  criarPainel() {
    const largura = lembrar.ler("depurador", 320);
    /** @type {HTMLElement} */
    this.caixaDoErro = el("div.erro-do-jogo", { hidden: true, role: "alert" });
    /** @type {HTMLElement} */
    this.painel = el(
      "aside.depurador",
      { "aria-label": "Depurador", style: { width: `${largura}px` } },
      this.caixaDoErro,
      this.arvore.el,
      this.valores.el,
    );
    /** @type {HTMLElement} */
    this.puxador = puxador(
      "v",
      () => this.painel.offsetWidth,
      (antes, andou) => {
        const nova = Math.max(240, Math.min(560, antes - andou));
        lembrar.por("depurador", nova);
        this.painel.style.width = `${nova}px`;
      },
    );
    this.abrirPainel(lembrar.ler("depuradorAberto", false));
  }

  /** @param {boolean} abrir */
  abrirPainel(abrir) {
    lembrar.por("depuradorAberto", abrir);
    this.painel.hidden = !abrir;
    this.puxador.hidden = !abrir;
    this.botaoPainel.setAttribute("aria-pressed", String(abrir));
    this.perguntar();
  }

  /** @param {{ parado: boolean, velocidade: number }} estado */
  acertarBotoes({ parado, velocidade }) {
    this.parado = parado;
    for (const controlo of [this.botaoParar, this.botaoPasso, this.escolhaDaVelocidade])
      controlo.disabled = !this.vivo;
    this.botaoParar.replaceChildren(
      icone(parado ? "jogar" : "pausa"),
      parado ? "Continuar" : "Pausar",
    );
    this.escolhaDaVelocidade.value = String(velocidade);
  }

  // ---------- falar com o jogo ----------

  /** O jogo deu sinal de vida, já com o motor a correr. */
  acordar() {
    if (this.vivo) return;
    this.vivo = true;
    if (this.verColisoes) this.mandar("colisoes", true);
    this.perguntar();
  }

  /** A página vai abrir outra vez: os nós que se conheciam já não existem. */
  esquecer() {
    this.pagina++;
    this.vivo = false;
    this.versao = 0;
    this.aEspera = 0;
    this.jogo.desistir("o jogo recomeçou");
    this.mostrarErro(null);
    this.arvore.limpar();
    this.valores.vazio("O jogo está a abrir.");
    this.nota.textContent = "";
    this.acertarBotoes({ parado: false, velocidade: 1 });
  }

  fechar() {
    clearInterval(this.relogio);
    this.jogo.desistir("o jogo parou");
  }

  /** @param {object} mensagem A resposta do jogo a um pedido. */
  responder(mensagem) {
    this.jogo.responder(mensagem);
  }

  /**
   * Um pedido que muda o jogo. A seguir vê-se logo como ele ficou.
   * @param {string} nome
   * @param {...any} dados
   */
  async mandar(nome, ...dados) {
    try {
      await this.jogo[nome](...dados);
    } catch (erro) {
      if (!erro.desistiu) avisar(erro, "erro");
    }
    this.aEspera = 0;
    await this.perguntar();
  }

  async perguntar() {
    const agora = performance.now();
    if (!this.vivo || (this.aEspera && agora - this.aEspera < DESISTIR)) return;
    this.aEspera = agora;
    const { pagina } = this;
    const no = this.arvore.escolhido;
    try {
      const pergunta = { versao: this.versao, painel: !this.painel.hidden, no };
      const estado = await this.jogo.ver(pergunta);
      if (pagina === this.pagina) this.mostrar(estado, no);
    } catch (erro) {
      if (pagina === this.pagina && !erro.desistiu) this.semDepurador(erro);
    }
    if (this.aEspera === agora) this.aEspera = 0;
  }

  /** Um projeto com uma cópia antiga do motor, por exemplo. @param {Error} erro */
  semDepurador(erro) {
    clearInterval(this.relogio);
    this.vivo = false;
    this.acertarBotoes({ parado: false, velocidade: 1 });
    this.nota.textContent = "Sem depurador";
    this.nota.title = erro.message;
    this.valores.vazio(erro.message);
  }

  // ---------- o que o jogo respondeu ----------

  /**
   * @param {object} estado
   * @param {number} perguntado O nó que estava escolhido quando se perguntou.
   */
  mostrar(estado, perguntado) {
    this.acertarBotoes(estado);
    this.nota.textContent = estado.parado
      ? `Parado no passo ${estado.passo} (${estado.tempo.toFixed(2)} s)`
      : "";
    if (estado.nos) {
      this.versao = estado.versao;
      this.arvore.por(estado.nos);
      if (!estado.nos.length) this.valores.vazio("Este jogo não usa nós.");
    }
    if (estado.ficha && perguntado === this.arvore.escolhido) this.valores.por(estado.ficha);
    if (estado.ficha === null) this.valores.vazio("Este nó já saiu do jogo.");
    this.mostrarErro(estado.erro);
  }

  /** @param {{ vez: number, mensagem: string, pilha: string, no: number, podeSeguir: boolean } | null} erro */
  mostrarErro(erro) {
    const vez = erro?.vez ?? 0;
    if (vez === this.erro) return;
    this.erro = vez;
    this.caixaDoErro.hidden = !erro;
    if (!erro) return;
    const sitio = erro.pilha.match(/\/p\/[0-9a-f]{10}\/([^?:\s)]+)[^:\s)]*:(\d+)/);
    const caminho = sitio && decodeURIComponent(sitio[1]);
    const partes = [
      el("strong", "O jogo parou num erro"),
      el("p", erro.mensagem),
      !erro.podeSeguir && el("p", "Não chegou a abrir. Corrige o erro e recomeça."),
      caminho && botao(`${caminho}:${sitio[2]}`, () => this.abrirSitio(caminho, Number(sitio[2]))),
    ];
    this.caixaDoErro.replaceChildren(...partes.filter(Boolean));
    if (erro.podeSeguir) tenta(() => this.jogo.mostrarOJogo())();
    if (erro.no) this.arvore.escolher(erro.no);
    this.abrirPainel(true);
  }

  /** @param {number} id */
  escolher(id) {
    this.arvore.escolher(id);
    this.aEspera = 0;
    this.perguntar();
  }
}
