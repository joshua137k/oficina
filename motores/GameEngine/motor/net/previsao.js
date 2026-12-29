// Previsão no cliente e reconciliação, para servidores com autoridade (mundo na criarServidor).
// O jogador vê o resultado do que carrega logo (sem esperar a rede) e, quando o servidor responde,
// o jogo corrige o que estava diferente. É o que fazem os jogos de ação online.

/**
 * const p = criarPrevisao({ inicial: { x: 0, y: 0 }, simular: (estado, entrada, dt) => ({ ...estado, x: estado.x + entrada.dx * dt * 5 }) });
 *
 * a cada passo do jogo:   const n = rede.enviarEntrada(entrada);   p.entrada(entrada, dt, n);   desenhar(p.estado)
 * ao receber o estado:    rede.estado.ligar((estado, tick, ultima) => p.servidor(estado.eu, ultima));
 *
 * simular(estado, entrada, dt) tem de ser a MESMA regra que o servidor usa e devolver o estado novo (sem depender de nada de fora).
 * O estado tem de poder ser copiado (números, texto, listas, objetos simples).
 */
export function criarPrevisao({ inicial, simular, max = 120 }) {
  let atual = structuredClone(inicial);
  const pendentes = [];
  return {
    /** O estado que o jogador vê (o do servidor mais as entradas que o servidor ainda não confirmou). */
    get estado() {
      return atual;
    },
    get pendentes() {
      return pendentes.length;
    },
    /** Aplica já uma entrada e guarda-a até o servidor a confirmar. n = número devolvido por rede.enviarEntrada. */
    entrada(entrada, dt, n) {
      pendentes.push({ n, entrada, dt });
      if (pendentes.length > max) pendentes.shift();
      atual = simular(atual, entrada, dt) ?? atual;
      return atual;
    },
    /** O servidor respondeu: o estado dele, e a última entrada nossa que já tinha processado. */
    servidor(estadoServidor, ultima) {
      while (pendentes.length && pendentes[0].n <= ultima) pendentes.shift();
      let s = structuredClone(estadoServidor);
      for (const p of pendentes) s = simular(s, p.entrada, p.dt) ?? s;
      atual = s;
      return atual;
    },
  };
}
