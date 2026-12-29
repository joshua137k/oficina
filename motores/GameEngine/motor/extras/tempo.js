// Temporizadores, animações de valores, tremor de câmara e máquina de estados.
// Tudo avança com o dt de jogo.atualizar: pára com o jogo em pausa e é igual em todos os aparelhos.
import { cor } from "../core/mat.js";

/** Mistura duas cores ("#rrggbb" ou [r,g,b]); t de 0 a 1. Devolve [r,g,b], que o motor aceita como cor. */
export function lerpCor(a, b, t) {
  const x = cor(a);
  const y = cor(b);
  return [x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t];
}

export const curvas = {
  linear: (t) => t,
  suave: (t) => t * t * (3 - 2 * t),
  entrar: (t) => t * t * t,
  sair: (t) => 1 - (1 - t) ** 3,
  mola: (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2,
  ressalto: (t) => {
    const k = 7.5625;
    const d = 2.75;
    if (t < 1 / d) return k * t * t;
    if (t < 2 / d) return k * (t -= 1.5 / d) * t + 0.75;
    if (t < 2.5 / d) return k * (t -= 2.25 / d) * t + 0.9375;
    return k * (t -= 2.625 / d) * t + 0.984375;
  },
};

/**
 * const agenda = criarAgenda();  ... em jogo.atualizar: agenda.atualizar(dt)
 * agenda.depois(2, () => abrirPorta());
 * const parar = agenda.cada(0.5, () => disparar());
 * agenda.animar(porta, { y: 4 }, 1.2, { curva: "ressalto", fim: () => {} });
 * agenda.limpar()    // ao mudar de nível
 */
export function criarAgenda() {
  let tarefas = [];
  const por = (t) => {
    tarefas.push(t);
    return () => {
      t.morta = true;
    };
  };
  return {
    depois: (segundos, fn) => por({ resta: segundos, fn }),
    cada: (segundos, fn) => por({ resta: segundos, periodo: segundos, fn }),
    animar(alvo, valores, segundos, { curva = "suave", fim = null } = {}) {
      const de = {};
      for (const k in valores) de[k] = alvo[k];
      return por({
        alvo,
        de,
        valores,
        duracao: Math.max(1e-6, segundos),
        passou: 0,
        curva: typeof curva === "function" ? curva : curvas[curva],
        fim,
      });
    },
    atualizar(dt) {
      // as tarefas criadas durante este passo só começam no próximo
      const n = tarefas.length;
      for (let i = 0; i < n; i++) {
        const t = tarefas[i];
        if (!t || t.morta) continue;
        if (t.alvo) {
          t.passou += dt;
          const k = Math.min(1, t.passou / t.duracao);
          const v = t.curva(k);
          for (const nome in t.valores)
            t.alvo[nome] = t.de[nome] + (t.valores[nome] - t.de[nome]) * v;
          if (k >= 1) {
            t.morta = true;
            t.fim?.();
          }
        } else if ((t.resta -= dt) <= 1e-9) {
          if (t.periodo) t.resta += t.periodo;
          else t.morta = true;
          t.fn();
        }
      }
      tarefas = tarefas.filter((t) => !t.morta);
    },
    limpar() {
      tarefas = [];
    },
    get ativas() {
      return tarefas.length;
    },
  };
}

/**
 * const tremor = criarTremor();  tremor.bater(0.4);          // força em metros
 * em jogo.desenhar: const [dx, dy] = tremor.atualizar(dt);  camara.x = alvo + dx;
 */
export function criarTremor({ queda = 6 } = {}) {
  let forca = 0;
  let t = 0;
  const saida = [0, 0];
  return {
    bater(f) {
      forca = Math.max(forca, f);
    },
    atualizar(dt) {
      t += dt;
      forca *= Math.exp(-queda * dt);
      if (forca < 0.001) forca = 0;
      saida[0] = (Math.sin(t * 91) + Math.sin(t * 47.3)) * 0.5 * forca;
      saida[1] = (Math.sin(t * 83.7 + 2) + Math.sin(t * 39.1)) * 0.5 * forca;
      return saida;
    },
  };
}

/**
 * const ia = criarMaquina({ patrulha: { atualizar(dt) { if (veHeroi) ia.ir("perseguir"); } },
 *                           perseguir: { entrar() {}, atualizar(dt) {}, sair() {} } }, "patrulha");
 * ia.atualizar(dt);  ia.estado  ia.tempo (segundos no estado atual)
 */
export function criarMaquina(estados, inicial) {
  const m = {
    estado: null,
    tempo: 0,
    ir(nome, dados) {
      if (!estados[nome]) throw new Error(`estado desconhecido: ${nome}`);
      if (nome === m.estado) return;
      estados[m.estado]?.sair?.(dados);
      m.estado = nome;
      m.tempo = 0;
      estados[nome].entrar?.(dados);
    },
    atualizar(dt) {
      m.tempo += dt;
      estados[m.estado]?.atualizar?.(dt);
    },
  };
  m.ir(inicial);
  return m;
}
