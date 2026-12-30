// NOME_DA_APP. Muda os parâmetros e a conta; o painel (corridas, gráficos, malhas, sorteio, CSV) faz-se sozinho.
// Exemplo: uma chávena que arrefece. dT/dt = −(T − sala) / tau. A solução exata é T = sala + (início − sala)·exp(−t / tau).
export default {
  nome: "NOME_DA_APP",
  descricao: "Uma chávena de café arrefece até à temperatura da sala.",
  parametros: {
    inicio: { rotulo: "Temperatura no início", valor: 80, unidade: "°C", min: 0, max: 100 },
    sala: { rotulo: "Temperatura da sala", valor: 20, unidade: "°C", min: -20, max: 50 },
    tau: {
      rotulo: "Tempo próprio",
      valor: 25,
      unidade: "min",
      min: 0.1,
      max: 1000,
      fonte: "exemplo, sem medida",
    },
    duracao: { rotulo: "Duração", valor: 120, unidade: "min", min: 1, max: 10000 },
    passo: {
      rotulo: "Passo de tempo",
      valor: 0.5,
      unidade: "min",
      min: 0.001,
      max: 5,
      malha: true,
    },
  },
  /**
   * Calcula a temperatura ao longo do tempo pelo método do ponto médio (erro de ordem 2) e compara com
   * a solução exata. Cada «yield» diz a parte já feita, de 0 a 1: deixa ver o avanço e parar a meio.
   */
  *calcular(p, s) {
    const curva = s.serie("Calculado", { x: "tempo (min)", y: "temperatura (°C)" });
    const certa = s.serie("Solução exata", { x: "tempo (min)", y: "temperatura (°C)" });
    const n = Math.ceil(p.duracao / p.passo);
    const dt = p.duracao / n;
    const exata = (t) => p.sala + (p.inicio - p.sala) * Math.exp(-t / p.tau);
    let T = p.inicio;
    let meia = NaN;
    for (let i = 0; i <= n; i++) {
      const t = i * dt;
      if (i % Math.ceil(n / 400) === 0 || i === n) {
        curva.junta(t, T);
        certa.junta(t, exata(t));
      }
      if (i === n) break;
      const antes = T;
      const k = (v) => -(v - p.sala) / p.tau;
      T += dt * k(T + (dt / 2) * k(T));
      const alvo = (p.inicio + p.sala) / 2;
      if (Number.isNaN(meia) && (antes - alvo) * (T - alvo) <= 0)
        meia = t + (dt * (antes - alvo)) / (antes - T);
      if (i % 1000 === 0) yield i / n;
    }
    s.resultado("temperatura no fim", T, "°C");
    s.resultado("tempo até meio caminho", meia, "min");
    s.resultado(
      "maior erro contra a solução exata",
      Math.max(...curva.ys.map((v, i) => Math.abs(v - certa.ys[i]))),
      "°C",
    );
  },
};
