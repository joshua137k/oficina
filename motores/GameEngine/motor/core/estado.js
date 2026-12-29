// O objeto «jogo» que os guiões e os nós recebem. No browser completa-o o core/jogo.js; num servidor, o sem-janela/.
import { calculo } from "../gpu/calculo.js";

/**
 * As peças com que um jogo se faz.
 * @typedef {object} Pecas
 * @property {object} canvas
 * @property {"2d" | "3d"} modo
 * @property {boolean} desenvolvimento
 * @property {import("./erros.js").Registo} registo
 * @property {object} render
 * @property {object} input
 * @property {object} recursos
 * @property {object} som
 */

/**
 * @param {Pecas} pecas
 * @returns {object}
 */
export function criarEstado(pecas) {
  let pausado = false;
  let somNaPausa = false;
  const jogo = {
    canvas: pecas.canvas,
    modo: pecas.modo,
    tempo: 0,
    /** Em desenvolvimento um erro pára o jogo e mostra tudo. Com false só se desliga a peça que falhou. */
    desenvolvimento: pecas.desenvolvimento,
    /** Os erros que o jogo aguentou: jogo.registo.erros e jogo.registo.texto(). */
    registo: pecas.registo,
    /** Pára a lógica, a física e o som do jogo. O desenho continua. */
    get pausado() {
      return pausado;
    },
    set pausado(sim) {
      pausado = !!sim;
      jogo._acertarSom();
    },
    /** true: o som do jogo continua a ouvir-se com o jogo em pausa. */
    get somNaPausa() {
      return somNaPausa;
    },
    set somNaPausa(sim) {
      somNaPausa = !!sim;
      jogo._acertarSom();
    },
    _acertarSom() {
      const emPausa = (pausado || !!jogo._arvorePausada) && !somNaPausa;
      jogo.som.pausado = emPausa || !!jogo.relogio?.parado;
    },
    /** Corre a cada fotograma, só com o jogo em pausa: é onde a árvore acaba uma troca de cena. */
    emPausa: null,
    /** Fração da resolução (0.5 = metade): o botão de desempenho do menu de definições. */
    escala: 1,
    /** Limite de fotogramas desenhados por segundo (0 = sem limite). A lógica corre sempre a 60 Hz. */
    limiteFps: 60,
    atualizar: null,
    desenhar: null,
    render: pecas.render,
    input: pecas.input,
    recursos: pecas.recursos,
    som: pecas.som,
    /** Contas na placa gráfica (WebGPU): const g = await jogo.calculo(). null se não as há. Ver gpu/calculo.js. */
    calculo,
    fisica: null,
    rust: null,
    estatisticas: {
      fps: 0,
      msCpu: 0,
      msCpuPiores5: 0,
      msCpuMaximo: 0,
      msLogica: 0,
      msFisica: 0,
      passos: 0,
      erros: 0,
      msArranque: 0,
    },
    /** Um erro numa peça do jogo. Devolve false se quem chamou o deve deixar seguir (em desenvolvimento). */
    aguentar(erro, onde = "") {
      if (pecas.desenvolvimento) return false;
      jogo.estatisticas.erros++;
      console.error(erro);
      jogo.registo.juntar(erro, onde);
      return true;
    },
  };
  return jogo;
}
