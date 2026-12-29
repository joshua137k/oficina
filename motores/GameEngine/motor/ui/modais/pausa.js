// Menu de pausa (Esc, P ou Start).

/**
 * Opções: botoes() (a seguir a «Continuar»), comandos ([[["W","A","S","D"], "andar"]]),
 * pode() (false = agora não há pausa), pararJogo (false numa partida em rede, ou uma função),
 * definicoes() (elementos extra no menu de definições), musica (um som de recursos.get: toca em ciclo só durante a pausa),
 * volumeMusica (0 a 1).
 */
export function ligarPausa(
  ui,
  {
    botoes = () => [],
    comandos = null,
    pode = () => true,
    pararJogo = true,
    definicoes = null,
    musica = null,
    volumeMusica = 0.5,
  } = {},
) {
  const primeira = !ui._pausa;
  ui._pausa = { botoes, comandos, pode, pararJogo, definicoes, musica, volumeMusica };
  // sair da janela a meio de um jogo também pausa
  if (primeira)
    document.addEventListener("visibilitychange", () => document.hidden && ui.pausar(), {
      signal: ui._fim.signal,
    });
}

export function pausar(ui) {
  const p = ui._pausa;
  if (!p || ui.desligada || ui.aberta || !p.pode()) return;
  const parar = typeof p.pararJogo === "function" ? p.pararJogo() : p.pararJogo;
  const parado =
    p.musica && ui.jogo
      ? ui.jogo.som.menu.tocar(p.musica, { ciclo: true, volume: p.volumeMusica, canal: "musica" })
      : null;
  parado?.catch((e) => console.error("música da pausa:", e.message));
  ui.abrir({
    aoSair: () =>
      parado?.then(
        (parar) => parar(),
        () => {},
      ),
    nome: "pausa",
    titulo: "Pausa",
    pausar: parar,
    botoes: [
      { texto: "Continuar", icone: "jogar", principal: true, ao: () => ui.fechar() },
      ...p.botoes(),
      p.comandos &&
        !ui.toque && { texto: "Comandos", icone: "info", ao: () => ui.ajuda(p.comandos) },
      { texto: "Definições", icone: "definicoes", ao: () => ui.definicoes() },
    ],
  });
  ui._pausaEm = performance.now();
  ui.som("abrir");
}
