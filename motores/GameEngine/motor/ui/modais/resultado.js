// Fim de nível: ícone grande, números e o que fazer a seguir. dados: [["Tempo", "31 s"]]
import { el } from "../dom.js";

export function resultado(
  ui,
  { titulo, subtitulo, simbolo = "trofeu", dados = [], botoes = [], pausar = false },
) {
  const caixa = el(
    "div",
    "ui-dados",
    ...dados.map(([rotulo, valor]) =>
      el("div", "", el("small", "", rotulo), el("b", "", String(valor))),
    ),
  );
  return ui.mostrar({
    nome: "resultado",
    simbolo,
    titulo,
    subtitulo,
    conteudo: dados.length ? [caixa] : [],
    botoes,
    pausar,
    aoVoltar: false,
  });
}
