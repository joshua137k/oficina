// O lado do jogo no depurador do editor: recebe os pedidos por mensagem e responde.
import { tirarEcraDoAutor } from "../core/erros.js";
import { mostrarColisoes } from "./depurador-debug.js";
import { depuradorDaPagina } from "./depurador.js";

/**
 * O que o editor quer saber, várias vezes por segundo.
 * @typedef {object} Pergunta
 * @property {number} versao A árvore que ele já tem: só se envia outra se tiver mudado.
 * @property {boolean} painel false: o painel está fechado, basta o estado.
 * @property {number} no O nó escolhido, ou 0.
 */

const PEDIDOS = {
  /** @param {Pergunta} pergunta */
  ver({ versao, painel, no }) {
    const depurador = depuradorDaPagina();
    const resposta = { ...depurador.estado, versao: depurador.versao };
    if (!painel) return resposta;
    if (versao !== depurador.versao) resposta.nos = depurador.nos();
    if (no) resposta.ficha = depurador.achar(no) ? depurador.ler(no) : null;
    return resposta;
  },
  parar: () => depuradorDaPagina().jogo.relogio.parar(),
  continuar: () => depuradorDaPagina().jogo.relogio.continuar(),
  /** @param {number} quantos */
  avancar: (quantos) => depuradorDaPagina().jogo.relogio.avancar(quantos),
  /** @param {number} velocidade */
  velocidade(velocidade) {
    depuradorDaPagina().jogo.relogio.velocidade = velocidade;
  },
  /**
   * @param {number} no
   * @param {string} caminho
   * @param {any} valor
   */
  mudar: (no, caminho, valor) => depuradorDaPagina().mudar(no, caminho, valor),
  /** Liga ou desliga o Debug Draw 3D de colisões, áreas e hitboxes. @param {boolean} ligar */
  colisoes: (ligar) => mostrarColisoes(depuradorDaPagina(), !!ligar),
  /** Tira o ecrã vermelho: o editor mostra o erro no painel, e por baixo vê-se como o jogo ficou. */
  mostrarOJogo() {
    tirarEcraDoAutor();
    // o ciclo parou e não volta a desenhar: com o painel aberto, a última imagem não se pode esticar
    depuradorDaPagina().jogo.canvas.style.objectFit = "contain";
  },
};

/**
 * Responde a um pedido do editor.
 * @param {MessageEvent<{ pedido: number, nome: string, a: any[] }>} mensagem
 */
export async function atender({ data, origin }) {
  const resposta = { oficina: "resposta", resposta: data.pedido };
  try {
    resposta.valor = await PEDIDOS[data.nome](...data.a);
  } catch (erro) {
    resposta.erro = String(erro?.message ?? erro);
  }
  parent.postMessage(resposta, origin);
}
