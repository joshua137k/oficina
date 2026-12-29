// Definições comuns: volumes, língua, legendas, imagem e ecrã inteiro. extra: elementos do jogo.
import { lingua, NOMES } from "../../core/lingua.js";

export function definicoes(ui, extra = null) {
  extra ??= ui._pausa?.definicoes?.() ?? [];
  const itens = [];
  const volume = (nome, qual) =>
    ui.deslizador(nome, {
      min: 0,
      max: 1,
      passo: 0.05,
      valor: ui.opcoes[qual] ?? 1,
      formato: (v) => Math.round(v * 100) + "%",
      ao: (v) => ui._mudar(qual, v),
    });
  if (ui.jogo) {
    itens.push(
      volume("Volume geral", "volume"),
      volume("Música", "musica"),
      volume("Efeitos", "efeitos"),
      ui.opcoes.temVoz && volume("Voz", "voz"),
      lingua.disponiveis.length > 1 &&
        ui.escolha(
          "Idioma",
          lingua.disponiveis.map((l) => [l, NOMES[l] ?? l]),
          { valor: lingua.atual, ao: (l) => lingua.mudar(l).catch((e) => console.error(e)) },
        ),
      ui.opcoes.temLegendas &&
        ui.interruptor("Legendas", {
          valor: ui.opcoes.legendas !== false,
          ao: (v) => ui._mudar("legendas", v),
        }),
      ui.opcoes.temLegendas &&
        ui.escolha(
          "Tamanho das legendas",
          [
            ["pequeno", "Pequenas"],
            ["normal", "Normais"],
            ["grande", "Grandes"],
          ],
          {
            valor: ui.opcoes.legendasTamanho ?? "normal",
            ao: (v) => ui._mudar("legendasTamanho", v),
          },
        ),
      ui.jogo.input?.esperarEntrada &&
        (!ui.toque || ui.jogo.input.temComando) &&
        ui.botao("Mudar teclas", () => ui.teclas(), { icone: "definicoes" }),
      (ui.jogo.input?.usouVibracao || ui.jogo.input?.temComando) &&
        ui.interruptor("Vibração", {
          valor: ui.opcoes.vibracao !== false,
          ao: (v) => {
            ui._mudar("vibracao", v);
            if (v) ui.jogo.input.vibrar(200);
          },
        }),
      ui.escolha(
        "Resolução",
        [
          [0.5, "50%"],
          [0.75, "75%"],
          [1, "100%"],
          [1.5, "150%"],
        ],
        { valor: ui.opcoes.escala, ao: (v) => ui._mudar("escala", v) },
      ),
      ui.escolha(
        "Tamanho da interface",
        [
          [0.85, "Pequena"],
          [1, "Normal"],
          [1.15, "Grande"],
          [1.3, "Muito grande"],
        ],
        { valor: ui.opcoes.escalaUi ?? 1, ao: (v) => ui._mudar("escalaUi", v) },
      ),
      ...("qualidade" in ui.jogo.render
        ? [
            ui.escolha(
              "Gráficos",
              [
                ["auto", "Auto"],
                ["baixa", "Baixa"],
                ["normal", "Normal"],
                ["alta", "Alta"],
                ["ultra", "Ray trace"],
              ],
              {
                valor:
                  ui.opcoes.graficos ??
                  (ui.jogo.render.qualidadeAutomatica ? "auto" : ui.jogo.render.qualidade),
                ao: (v) => ui._mudar("graficos", v),
              },
            ),
          ]
        : []),
      ...("ajustes" in ui.jogo.render
        ? [ui.botao("Gráficos ao pormenor", () => ui.graficos(), { icone: "definicoes" })]
        : []),
      ui.escolha(
        "Limite de FPS",
        [
          [30, "30"],
          [60, "60"],
          [120, "120"],
          [0, "Sem limite"],
        ],
        {
          valor: ui.opcoes.limiteFps ?? ui.jogo.limiteFps ?? 60,
          ao: (v) => ui._mudar("limiteFps", v),
        },
      ),
      ui.interruptor("Mostrar FPS", { valor: ui.opcoes.fps, ao: (v) => ui._mudar("fps", v) }),
    );
  }
  if (document.fullscreenEnabled && !ui.toque) {
    itens.push(
      ui.interruptor("Ecrã inteiro", {
        valor: !!document.fullscreenElement,
        ao: (v) =>
          (v ? document.documentElement.requestFullscreen() : document.exitFullscreen())?.catch?.(
            () => {},
          ),
      }),
    );
  }
  return ui.abrir({
    nome: "definicoes",
    titulo: "Definições",
    conteudo: [...itens, ...extra].filter(Boolean),
    botoes: [{ texto: "Voltar", icone: "voltar", principal: true, ao: () => ui.voltar() }],
  });
}
