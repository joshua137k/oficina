// Loja: cartões com preço. O dinheiro é do jogo: a loja só pergunta quanto há.
import { deHtml, el } from "../dom.js";
import { icone } from "../icones.js";

/**
 * ui.loja({ saldo: () => moedas, artigos: [{ nome: "Botas", preco: 50, icone: "saltar", descricao: "Salto duplo", unico: true }],
 *   comprar: (artigo) => { moedas -= artigo.preco; } });   // devolve false para recusar
 * Um artigo com unico: true fica «Comprado» (artigo.comprado) depois da primeira compra.
 */
export function loja(
  ui,
  { titulo = "Loja", artigos = [], saldo = () => 0, comprar, moeda = "moeda", pausar = true } = {},
) {
  const dinheiro = el("b");
  const topo = el("div", "ui-saldo", deHtml(icone(moeda)), dinheiro);
  const grelha = el("div", "ui-grelha artigos");

  const pintar = (focar = -1) => {
    const ha = saldo();
    dinheiro.textContent = String(ha);
    grelha.replaceChildren(
      ...artigos.map((a, i) => {
        const esgotado = !!(a.esgotado || a.comprado);
        const preco = ui.botao(
          esgotado ? "Comprado" : String(a.preco),
          () => {
            if (comprar?.(a, i) === false) return;
            if (a.unico) a.comprado = true;
            pintar(i);
          },
          { icone: esgotado ? "certo" : moeda, pequeno: true },
        );
        preco.disabled = esgotado || a.preco > ha;
        return el(
          "div",
          "ui-artigo",
          el("i", "", deHtml(a.html ?? icone(a.icone ?? "bloco"))),
          el("b", "", a.nome),
          el("span", "", a.descricao ?? ""),
          preco,
        );
      }),
    );
    if (focar >= 0) {
      const alvo =
        grelha.children[focar]?.querySelector("button:not(:disabled)") ??
        grelha.querySelector("button:not(:disabled)");
      alvo?.focus({ preventScroll: true });
    }
  };
  pintar();
  ui.abrir({
    nome: "loja",
    titulo,
    larga: true,
    pausar,
    conteudo: [topo, grelha],
    botoes: [{ texto: "Fechar", icone: "fechar", principal: true, ao: () => ui.voltar() }],
  });
  return { atualizar: () => pintar() };
}
