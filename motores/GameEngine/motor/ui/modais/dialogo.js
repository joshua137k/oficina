// Conversa numa caixa em baixo, letra a letra, com escolhas.
import { porTexto, t } from "../../core/lingua.js";
import { el } from "../dom.js";

/**
 * const r = await ui.dialogo([
 *   { quem: "Guarda", texto: "Quem vem lá?" },
 *   { quem: "Guarda", texto: "Queres passar?", opcoes: [{ texto: "Quero", valor: "sim" }, { texto: "Agora não", valor: "nao" }] },
 * ]);
 * Devolve o valor da última escolha, ou null. Esc sai da conversa.
 */
export function dialogo(ui, falas, { pausar = true, letrasPorSegundo = 60 } = {}) {
  const lista = [falas].flat().map((f) => (typeof f === "string" ? { texto: f } : f));
  if (!lista.length) return Promise.resolve(null);
  return new Promise((acabar) => {
    let i = 0;
    let escolhido = null;
    let relogio = 0;
    const quem = el("b", "ui-quem");
    const fala = el("p", "ui-fala");
    const botoes = el("div", "ui-botoes");

    const completar = () => {
      clearInterval(relogio);
      relogio = 0;
      porTexto(fala, lista[i].texto);
    };
    const seguinte = () => {
      if (relogio) return completar(); // o primeiro toque só acaba de escrever
      if (i + 1 < lista.length) {
        i++;
        mostrar();
      } else ui.voltar();
    };
    const mostrar = () => {
      const f = lista[i];
      porTexto(quem, f.quem);
      quem.hidden = !f.quem;
      const opcoes = f.opcoes?.length
        ? f.opcoes.map((o, k) =>
            ui.botao(
              o.texto,
              () => {
                if (relogio) return completar();
                escolhido = o.valor ?? o.texto;
                seguinte();
              },
              { principal: k === 0 },
            ),
          )
        : [
            ui.botao(i === lista.length - 1 ? "Fechar" : "Continuar", seguinte, {
              principal: true,
            }),
          ];
      botoes.replaceChildren(...opcoes);
      opcoes[0].focus({ preventScroll: true });
      let n = 0;
      const passo = Math.max(1, Math.round(letrasPorSegundo / 30));
      fala.textContent = "";
      const texto = t(f.texto);
      clearInterval(relogio);
      relogio = setInterval(() => {
        n += passo;
        fala.textContent = texto.slice(0, n);
        if (n >= texto.length) completar();
      }, 33);
    };

    const caixa = el("div", "ui-dialogo", quem, fala, botoes);
    // tocar na caixa avança, como nos jogos
    caixa.addEventListener("click", (e) => {
      if (!e.target.closest("button") && !lista[i].opcoes?.length) seguinte();
    });
    ui.abrir({
      nome: "dialogo",
      tipo: "dialogo",
      pausar,
      conteudo: [caixa],
      aoSair: () => {
        clearInterval(relogio);
        acabar(escolhido);
      },
    });
    mostrar();
  });
}
