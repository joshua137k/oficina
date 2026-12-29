// Menus com teclado (setas ou WASD, Enter, Esc, P) e comando (direções, A, B, Start).

export function focaveis(ui) {
  const ecra = ui._pilha.at(-1)?.raiz;
  return ecra
    ? [...ecra.querySelectorAll("button:not(:disabled), input")].filter(
        (e) => e.offsetParent !== null,
      )
    : [];
}

/** Passa o foco para a peça mais próxima nessa direção (dx, dy). */
export function mover(ui, dx, dy) {
  const lista = focaveis(ui);
  if (!lista.length) return;
  document.body.classList.add("ui-teclas-ativas");
  const atual = lista.includes(document.activeElement) ? document.activeElement : null;
  if (!atual) return lista[0].focus();
  const centro = (e) => {
    const r = e.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  };
  const [x, y] = centro(atual);
  let melhor = null;
  let nota = Infinity;
  for (const e of lista) {
    if (e === atual) continue;
    const [a, b] = centro(e);
    const frente = (a - x) * dx + (b - y) * dy;
    if (frente <= 4) continue;
    const n = frente + Math.abs((a - x) * dy - (b - y) * dx) * 2;
    if (n < nota) {
      nota = n;
      melhor = e;
    }
  }
  if (melhor) {
    melhor.focus();
    ui.som("mover");
  }
}

const DIRECOES = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  KeyW: [0, -1],
  KeyS: [0, 1],
  KeyA: [-1, 0],
  KeyD: [1, 0],
};

export function ligarTeclado(ui) {
  // em captura: com um menu aberto, as teclas não chegam ao jogo
  addEventListener(
    "keydown",
    (e) => {
      if (ui.jogo?.input?.aEspera) return; // o menu «Mudar teclas» está à espera de uma
      if (!ui.aberta) {
        if (
          (e.code === "Escape" || e.code === "KeyP") &&
          !e.repeat &&
          !e.target.closest?.("input, textarea")
        )
          ui.pausar();
        return;
      }
      e.stopPropagation();
      const a = document.activeElement;
      const aEscrever = a?.tagName === "INPUT" && a.type === "text";
      if (e.code === "Escape" || (e.code === "KeyP" && ui.ecraAtual === "pausa")) {
        e.preventDefault();
        // quando o Esc solta o rato, a pausa abre-se sozinha: a mesma tecla não a pode fechar
        if (!e.repeat && performance.now() - (ui._pausaEm ?? 0) > 250) ui.voltar();
        return;
      }
      if (aEscrever) {
        if (e.code === "Enter") ui._pilha.at(-1).raiz.querySelector(".ui-botao.principal")?.click();
        else if (e.code === "ArrowUp" || e.code === "ArrowDown") mover(ui, ...DIRECOES[e.code]);
        return;
      }
      const d = DIRECOES[e.code];
      if (d) {
        if (a?.type === "range" && d[0]) return; // o deslizador mexe-se sozinho
        e.preventDefault();
        mover(ui, ...d);
      }
    },
    { capture: true, signal: ui._fim.signal },
  );
}

export function ligarComando(ui) {
  let proximo = 0;
  let antes = new Set();
  const ler = (agora) => {
    if (ui.desligada) return;
    requestAnimationFrame(ler);
    // qualquer comando anda nos menus: com dois jogadores, os dois
    const pads = [...(navigator.getGamepads?.() ?? [])].filter(Boolean);
    if (!pads.length) return;
    const premidos = new Set(
      pads.flatMap((p) => p.buttons.flatMap((b, i) => (b.pressed ? [i] : []))),
    );
    const eixo = (i) =>
      pads.map((p) => p.axes[i] ?? 0).reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0);
    const pad = { axes: [eixo(0), eixo(1)] };
    if (ui.jogo?.input?.aEspera) {
      antes = premidos;
      return;
    }
    const novo = (i) => premidos.has(i) && !antes.has(i);
    if (!ui.aberta) {
      if (novo(9)) ui.pausar();
    } else {
      const dx =
        (premidos.has(15) || pad.axes[0] > 0.6 ? 1 : 0) -
        (premidos.has(14) || pad.axes[0] < -0.6 ? 1 : 0);
      const dy =
        (premidos.has(13) || pad.axes[1] > 0.6 ? 1 : 0) -
        (premidos.has(12) || pad.axes[1] < -0.6 ? 1 : 0);
      if (!dx && !dy) proximo = 0;
      else if (agora >= proximo) {
        proximo = agora + (proximo ? 130 : 340);
        const a = document.activeElement;
        if (a?.type === "range" && dx) {
          dx > 0 ? a.stepUp() : a.stepDown();
          a.dispatchEvent(new Event("input"));
        } else mover(ui, dx, dy);
      }
      if (novo(0)) {
        document.body.classList.add("ui-teclas-ativas");
        if (focaveis(ui).includes(document.activeElement)) document.activeElement.click();
      } else if (novo(1) || (novo(9) && ui.ecraAtual === "pausa")) ui.voltar();
    }
    antes = premidos;
  };
  requestAnimationFrame(ler);
}
