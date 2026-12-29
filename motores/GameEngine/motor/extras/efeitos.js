// Efeitos sonoros sintetizados: não é preciso nenhum ficheiro de som.

/**
 * const sfx = criarEfeitos(jogo.som);
 * sfx.moeda() sfx.salto() sfx.explosao() sfx.laser() sfx.dano() sfx.apanhar() sfx.passo() sfx.vitoria() sfx.derrota()
 * Cada um aceita { volume, tom } (tom 1 = normal). Só se ouvem depois do primeiro toque ou tecla.
 */
export function criarEfeitos(som) {
  let ruido = null;
  // com o jogo em pausa o efeito sai pelo canal dos menus (loja, mochila)
  let canal = som;
  const pronto = () => {
    canal = som._canal?.() ?? som;
    const ctx = canal._contexto();
    return ctx && ctx.state === "running" ? ctx : null;
  };

  function nota(f, ate, duracao, { tipo = "square", volume = 0.12, atraso = 0 } = {}) {
    const ctx = pronto();
    if (!ctx) return;
    const t = ctx.currentTime + atraso;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = tipo;
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, ate), t + duracao);
    g.gain.setValueAtTime(Math.max(0.001, volume), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duracao);
    o.connect(g).connect(canal.saida);
    o.start(t);
    o.stop(t + duracao);
  }

  function chiado(duracao, { volume = 0.25, de = 2000, ate = 100, atraso = 0 } = {}) {
    const ctx = pronto();
    if (!ctx) return;
    if (!ruido) {
      ruido = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = ruido.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const t = ctx.currentTime + atraso;
    const fonte = ctx.createBufferSource();
    const filtro = ctx.createBiquadFilter();
    const g = ctx.createGain();
    fonte.buffer = ruido;
    fonte.loop = true;
    filtro.type = "lowpass";
    filtro.frequency.setValueAtTime(de, t);
    filtro.frequency.exponentialRampToValueAtTime(Math.max(20, ate), t + duracao);
    g.gain.setValueAtTime(Math.max(0.001, volume), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duracao);
    fonte.connect(filtro).connect(g).connect(canal.saida);
    fonte.start(t, Math.random());
    fonte.stop(t + duracao);
  }

  const efeito =
    (fn) =>
    ({ volume = 1, tom = 1 } = {}) =>
      fn(volume, tom);
  return {
    moeda: efeito((v, k) => {
      nota(988 * k, 988 * k, 0.07, { volume: 0.09 * v });
      nota(1319 * k, 1319 * k, 0.22, { volume: 0.09 * v, atraso: 0.07 });
    }),
    salto: efeito((v, k) => nota(220 * k, 560 * k, 0.14, { volume: 0.08 * v })),
    laser: efeito((v, k) => nota(1200 * k, 140 * k, 0.18, { tipo: "sawtooth", volume: 0.09 * v })),
    dano: efeito((v, k) => {
      nota(180 * k, 60 * k, 0.25, { tipo: "sawtooth", volume: 0.16 * v });
      chiado(0.12, { volume: 0.14 * v, de: 1200 * k });
    }),
    explosao: efeito((v, k) => {
      chiado(0.6, { volume: 0.35 * v, de: 2400 * k, ate: 60 });
      nota(120 * k, 30, 0.4, { tipo: "triangle", volume: 0.2 * v });
    }),
    apanhar: efeito((v, k) =>
      [523, 659, 784, 1047].forEach((f, i) =>
        nota(f * k, f * k, 0.08, { tipo: "triangle", volume: 0.14 * v, atraso: i * 0.05 }),
      ),
    ),
    passo: efeito((v, k) => chiado(0.05, { volume: 0.07 * v, de: 700 * k, ate: 200 })),
    vitoria: efeito((v, k) =>
      [523, 659, 784, 659, 784, 1047].forEach((f, i) =>
        nota(f * k, f * k, i === 5 ? 0.5 : 0.12, { volume: 0.1 * v, atraso: i * 0.11 }),
      ),
    ),
    derrota: efeito((v, k) =>
      [392, 330, 262, 196].forEach((f, i) =>
        nota(f * k, f * 0.96 * k, 0.25, { tipo: "triangle", volume: 0.18 * v, atraso: i * 0.18 }),
      ),
    ),
  };
}
