// Mochila: grelha de lugares, com a descrição do que está escolhido.
import { porTexto } from "../../core/lingua.js";
import { deHtml, el } from "../dom.js";
import { icone } from "../icones.js";

/**
 * const mochila = ui.inventario({ itens: [{ nome: "Poção", icone: "coracao", quantidade: 3, descricao: "Cura." }],
 *   ao: (item, i) => usar(item), acao: "Usar" });
 * mochila.definir(itensNovos);
 */
export function inventario(
  ui,
  { titulo = "Mochila", itens = [], lugares = 18, ao, acao = "Usar", pausar = true } = {},
) {
  const grelha = el("div", "ui-grelha lugares");
  const nome = el("b");
  const descricao = el("span");
  const ficha = el("div", "ui-ficha", nome, descricao);
  let escolhido = -1;
  const usar =
    ao &&
    ui.botao(acao, () => itens[escolhido] && ao(itens[escolhido], escolhido), { principal: true });

  const escolher = (i) => {
    escolhido = i;
    const item = itens[i];
    [...grelha.children].forEach((b, k) => b.setAttribute("aria-pressed", String(k === i)));
    porTexto(nome, item?.nome ?? "Vazio");
    porTexto(descricao, item?.descricao);
    if (usar) usar.disabled = !item;
  };
  const pintar = () => {
    grelha.replaceChildren(
      ...Array.from({ length: Math.max(lugares, itens.length) }, (_, i) => {
        const item = itens[i];
        const b = el(
          "button",
          "ui-lugar" + (item ? "" : " vazio"),
          item && deHtml(item.html ?? icone(item.icone ?? "bloco")),
          item?.quantidade > 1 && el("small", "", String(item.quantidade)),
        );
        b.type = "button";
        b.setAttribute("aria-label", item?.nome ?? "lugar vazio");
        b.addEventListener("click", () => {
          ui.som("carregar");
          escolher(i);
        });
        return b;
      }),
    );
    escolher(itens[escolhido] ? escolhido : itens.length ? 0 : -1);
  };
  pintar();
  ui.abrir({
    nome: "inventario",
    titulo,
    larga: true,
    pausar,
    conteudo: [grelha, ficha],
    botoes: [usar, { texto: "Fechar", icone: "fechar", principal: !usar, ao: () => ui.voltar() }],
  });
  return {
    definir: (novos) => {
      itens = novos;
      pintar();
    },
  };
}
