// Pergunta de sim ou não. Devolve uma promessa: true só se carregarem em «sim».

/** if (await ui.confirmar({ titulo: "Apagar o mundo?", texto: "Não há volta.", sim: "Apagar", perigo: true })) ... */
export function confirmar(
  ui,
  {
    titulo = "Tens a certeza?",
    texto = "",
    sim = "Sim",
    nao = "Não",
    perigo = false,
    pausar = true,
  } = {},
) {
  return new Promise((responder) => {
    let resposta = false;
    const escolher = (r) => {
      resposta = r;
      ui.voltar();
    };
    ui.abrir({
      nome: "confirmar",
      titulo,
      subtitulo: texto,
      pausar,
      // se o ecrã sair de outra forma (Esc, ui.fechar), conta como «não»
      aoSair: () => responder(resposta),
      botoes: [
        // numa ação perigosa o botão escolhido à partida é o «não»
        { texto: sim, principal: !perigo, perigo, ao: () => escolher(true) },
        { texto: nao, principal: perigo, ao: () => escolher(false) },
      ],
    });
  });
}
