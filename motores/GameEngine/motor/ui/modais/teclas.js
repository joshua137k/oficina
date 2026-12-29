// Mudar as teclas e os botões do comando. As trocas ficam guardadas com as outras definições.
import { t } from "../../core/lingua.js";
import { el } from "../dom.js";
import { tecla } from "../pecas.js";

const doPad = (e) => e?.startsWith("pad");

/** ui.teclas(): uma linha por ação do jogo, com duas teclas e um botão do comando. Os nomes das ações dizem-se em input.nomes. */
export function teclas(ui) {
  const input = ui.jogo.input;
  const caixa = el("div", "ui-teclas");
  const guardar = () => ui._mudar("teclas", structuredClone(input.todasAsTrocas));
  let dito = "";

  const mudar = async (j, acao, de, tipo) => {
    const fim = new AbortController();
    const cancelar = ui.botao("Cancelar", () => ui.voltar());
    ui.abrir({
      nome: "esperar-tecla",
      titulo: input.nomeDaAcao(acao),
      subtitulo: tipo === "comando" ? "Carrega num botão…" : "Carrega numa tecla…",
      rodape: "Esc cancela",
      botoes: [cancelar],
      aoSair: () => fim.abort(),
    });
    const e = await input.esperarEntrada(tipo, { sinal: fim.signal, foraDe: cancelar });
    if (ui.ecraAtual === "esperar-tecla") ui.voltar();
    if (!e || e === de) return;
    const outra = j.mudarTecla(acao, de ?? null, e);
    dito = outra ? `${t("Trocada com")} «${t(input.nomeDaAcao(outra))}»` : "";
    guardar();
    pintar(`${j.numero}:${acao}:${tipo}`);
  };
  const lugar = (j, acao, e, tipo, i = 0) => {
    const b = ui.botao("", () => mudar(j, acao, e, tipo), { pequeno: true });
    b.classList.add("ui-lugar-de-tecla");
    b.dataset.lugar = `${j.numero}:${acao}:${tipo}`;
    b.append(tecla(e ? input.nomeDaEntrada(e, j.numero) : "—"));
    b.setAttribute(
      "aria-label",
      `${t(input.nomeDaAcao(acao))}, ${t(tipo === "comando" ? "Comando" : "Teclado")}${i ? " 2" : ""}: ${e ? input.nomeDaEntrada(e, j.numero) : "—"}`,
    );
    return b;
  };
  const pintar = (focar = null) => {
    const linhas = [];
    for (const j of input.jogadoresTodos()) {
      linhas.push(
        el("b", "", input.jogadores > 1 ? `${t("Jogador")} ${j.numero}` : ""),
        el("small", "", "Teclado"),
        el("small", "", "Comando"),
      );
      for (const a of j.acoes) {
        if (input.nomes[a] === null) continue;
        const l = j.entradasDe(a);
        const k = l.filter((e) => !doPad(e));
        linhas.push(
          el("span", "", input.nomeDaAcao(a)),
          el(
            "div",
            "",
            lugar(j, a, k[0], "teclado"),
            k.length > 0 && lugar(j, a, k[1], "teclado", 1),
          ),
          el("div", "", lugar(j, a, l.find(doPad), "comando")),
        );
      }
    }
    caixa.replaceChildren(...linhas, el("p", "", dito));
    if (focar) caixa.querySelector(`[data-lugar="${focar}"]`)?.focus({ preventScroll: true });
  };
  pintar();
  return ui.abrir({
    nome: "teclas",
    titulo: "Mudar teclas",
    larga: true,
    conteudo: [caixa],
    botoes: [
      {
        texto: "Repor tudo",
        icone: "repetir",
        ao: () => {
          for (const j of input.jogadoresTodos()) j.reporTeclas();
          dito = "";
          guardar();
          pintar();
        },
      },
      { texto: "Voltar", icone: "voltar", principal: true, ao: () => ui.voltar() },
    ],
  });
}
