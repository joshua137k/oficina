// Gráficos ao pormenor: cada efeito à parte, por cima da qualidade escolhida. Fica guardado com as outras definições.

/** extra: elementos do jogo (ou uma função que os devolve), a seguir aos do motor. Sem extra usa ui.graficosExtra. */
export function graficos(ui, extra = ui.graficosExtra) {
  const render = ui.jogo.render;
  const guardar = () => ui._mudar("ajustes", { ...ui.opcoes.ajustes });
  const posto = (k, omissao) => ui.opcoes.ajustes?.[k] ?? omissao;
  const mudar = (k) => (v) => {
    (ui.opcoes.ajustes ||= {})[k] = v;
    guardar();
  };
  const montar = () => {
    const n = render._opcoesNivel();
    return [
      ui.escolha(
        "Sombras",
        [
          [1024, "Baixas"],
          [2048, "Médias"],
          [4096, "Altas"],
          [8192, "Máximas"],
        ],
        { valor: n.sol, ao: mudar("sombras") },
      ),
      ui.deslizador("Detalhe ao longe", {
        min: 0.5,
        max: 3,
        passo: 0.25,
        valor: posto("detalhe", 1),
        formato: (v) => Math.round(v * 100) + "%",
        ao: mudar("detalhe"),
      }),
      ui.interruptor("Reflexos na água e no metal", { valor: n.reflexos, ao: mudar("reflexos") }),
      ui.interruptor("Sombras nos cantos", { valor: n.oclusao, ao: mudar("oclusao") }),
      ui.interruptor("Brilho das luzes", { valor: n.halo, ao: mudar("halo") }),
      ui.interruptor("Cantos escurecidos", { valor: posto("vinheta", true), ao: mudar("vinheta") }),
      ...((typeof extra === "function" ? extra() : extra) ?? []),
    ];
  };
  return ui.abrir({
    nome: "graficos",
    larga: true,
    titulo: "Gráficos",
    conteudo: montar(),
    botoes: [
      {
        texto: "Repor",
        icone: "repetir",
        ao: () => {
          ui._mudar("ajustes", {});
          ui.aoReporGraficos?.();
          ui.voltar();
          ui.graficos(extra);
        },
      },
      { texto: "Voltar", icone: "voltar", principal: true, ao: () => ui.voltar() },
    ],
  });
}
