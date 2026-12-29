// Um passo do jogo. É o mesmo no browser (core/jogo.js) e sem janela (sem-janela/): por isso dá o mesmo nos dois.

/** @type {number} Quanto dura um passo, em segundos: 60 por segundo. */
export const DT = 1 / 60;

/**
 * Corre um passo: comandos, lógica e física, por esta ordem.
 * @param {object} jogo
 * @returns {number} Quantos milissegundos levou a física.
 */
export function darPasso(jogo) {
  jogo.input._passo();
  jogo.atualizar?.(DT);
  let gastos = 0;
  if (jogo.fisica) {
    const antes = performance.now();
    jogo.fisica._passo(DT);
    gastos = performance.now() - antes;
  }
  jogo.tempo += DT;
  return gastos;
}

/**
 * Depois dos passos: leva os nós para onde a física os pôs e corre o desenhar() de cada um.
 * @param {object} jogo
 * @param {number} passou Segundos desde a última vez.
 * @param {number} alfa Entre o passo anterior (0) e o último (1).
 */
export function assentar(jogo, passou, alfa) {
  jogo.fisica?._interpolar(alfa);
  jogo.render.comecar(jogo.tempo);
  jogo.desenhar?.(passou, alfa);
}
