// Ponte leve de Discord Rich Presence para jogos da Oficina a correr no navegador.
// Envia o estado atual para o programa local OficinaDiscord (127.0.0.1:6490) quando estiver aberto.

const ENDERECO_PONTE = "http://127.0.0.1:6490";
const INTERVALO_BATIDA_MS = 12000;

/**
 * Converte o caminho de uma cena num rótulo legível para mostrar no Discord.
 *
 * @param {string} caminho Caminho da cena (ex.: "cenas/masmorra-gelo.cena.json").
 * @returns {string}
 */
function nomeBonitoDaCena(caminho) {
  const base = String(caminho ?? "")
    .split("/")
    .pop()
    .replace(/\.cena\.json$/i, "")
    .replace(/[-_]+/g, " ")
    .trim();
  if (!base) return "";
  return base[0].toUpperCase() + base.slice(1);
}

/**
 * Decide se a página atual deve tentar falar com o programa local OficinaDiscord.
 * Evita ligações em testes automáticos sem janela e em iframes do editor.
 *
 * @returns {boolean}
 */
function deveTentarPonte() {
  if (typeof window === "undefined" || typeof fetch !== "function") return false;
  if (navigator.webdriver) return false;
  if (window.parent && window.parent !== window) return false;
  return true;
}

/**
 * Controla o envio silencioso do estado do jogo para o programa externo OficinaDiscord.
 */
class PresencaDiscord {
  /** @type {boolean} */
  disponivel = false;

  /** @type {boolean} */
  ligado = false;

  /** @type {number | null} */
  temporizador = null;

  /** @type {boolean} */
  temDetalheFixo = false;

  /** @type {Record<string, unknown>} */
  estado = {};

  /** @type {(() => void) | null} */
  aoSair = null;

  /**
   * Cria o controlador com os metadados do projeto.
   *
   * @param {{ nome?: string, discord?: Record<string, unknown> }} dados Configuração lida de projeto.json.
   */
  constructor(dados = {}) {
    const conf = dados.discord ?? {};
    const nomePadrao = typeof document !== "undefined" ? document.title : "";
    const jogo = String(dados.nome || nomePadrao || "Jogo da Oficina");
    this.temDetalheFixo = Boolean(conf.detalhe);
    this.disponivel = conf.ativo !== false && deveTentarPonte();
    this.estado = {
      jogo,
      detalhe: String(conf.detalhe ?? ""),
      estado: String(conf.estado ?? "A jogar no navegador"),
      imagem: String(conf.imagem ?? ""),
      textoImagem: String(conf.textoImagem ?? jogo),
      appId: String(conf.appId ?? ""),
      inicio: Math.floor(Date.now() / 1000),
    };
    this.aoSair = () => this.limpar();
  }

  /** Envia o estado atual para o OficinaDiscord; se não estiver aberto, desliga silenciosamente. */
  async enviar() {
    if (!this.disponivel) return;
    try {
      const resposta = await fetch(`${ENDERECO_PONTE}/presenca`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(this.estado),
      });
      if (!resposta.ok) {
        this.desativar();
        return;
      }
      if (!this.ligado) {
        this.ligado = true;
        this.iniciarBatidas();
      }
    } catch {
      this.desativar();
    }
  }

  /** Desliga futuras tentativas quando o programa local não responde. */
  desativar() {
    this.disponivel = false;
    this.pararTemporizador();
  }

  /** Inicia as batidas periódicas para manter o estado vivo no Discord. */
  iniciarBatidas() {
    if (this.temporizador !== null) return;
    this.temporizador = window.setInterval(() => this.enviar(), INTERVALO_BATIDA_MS);
  }

  /** Para o temporizador de batidas periódicas. */
  pararTemporizador() {
    if (this.temporizador === null) return;
    window.clearInterval(this.temporizador);
    this.temporizador = null;
  }

  /**
   * Atualiza os textos ou a imagem mostrados no perfil do Discord durante o jogo.
   *
   * @param {Record<string, unknown>} [opcoes] Campos a atualizar.
   */
  atualizar(opcoes = {}) {
    const chaves = ["jogo", "detalhe", "estado", "imagem", "textoImagem", "appId"];
    for (const chave of chaves) {
      if (typeof opcoes[chave] === "string") this.estado[chave] = opcoes[chave];
    }
    if (this.disponivel) this.enviar();
  }

  /**
   * Atualiza o detalhe automático quando a cena muda.
   *
   * @param {string} caminho Caminho do ficheiro da cena aberta.
   */
  aoMudarCena(caminho) {
    const nomeCena = nomeBonitoDaCena(caminho);
    if (nomeCena && !this.temDetalheFixo) {
      this.estado.detalhe = `${this.estado.jogo} · ${nomeCena}`;
    } else if (!this.estado.detalhe) {
      this.estado.detalhe = this.estado.jogo;
    }
    this.enviar();
  }

  /** Limpa a presença no Discord quando o jogador sai da página. */
  limpar() {
    this.pararTemporizador();
    if (!this.ligado) return;
    this.ligado = false;
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      navigator.sendBeacon(`${ENDERECO_PONTE}/limpar`, "{}");
      return;
    }
    fetch(`${ENDERECO_PONTE}/limpar`, { method: "POST", keepalive: true }).catch(() => {});
  }

  /** Remove os eventos de saída da página e limpa a presença. */
  parar() {
    if (typeof window !== "undefined") {
      window.removeEventListener("pagehide", this.aoSair);
    }
    this.limpar();
  }
}

/**
 * Liga um jogo da Oficina ao programa externo OficinaDiscord (se estiver a correr no PC).
 *
 * @param {import("../cena/index.js").ArvoreDeCenas} arvore Árvore de cenas do jogo.
 * @param {{ nome?: string, discord?: Record<string, unknown> }} [dados] Configuração do projeto.
 * @returns {PresencaDiscord}
 */
export function ligarPresencaDiscord(arvore, dados = {}) {
  const presenca = new PresencaDiscord(dados);
  if (!presenca.disponivel) return presenca;
  window.addEventListener("pagehide", presenca.aoSair);
  const irParaOriginal = arvore.irPara.bind(arvore);
  arvore.irPara = async (caminho, ...resto) => {
    const saida = await irParaOriginal(caminho, ...resto);
    presenca.aoMudarCena(caminho);
    return saida;
  };
  return presenca;
}
