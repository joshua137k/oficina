// A lista de artigos, com procura e um filtro para os que estão a acabar.
import { criar, escreverEuros } from "../pecas/base.js";
import { Tabela } from "../pecas/tabela.js";
import { estaAAcabar, juntarExemplos, lerArtigos } from "../dados.js";

/** @type {import("../pecas/tabela.js").Coluna[]} */
const COLUNAS = [
  { campo: "nome", titulo: "Artigo" },
  { campo: "referencia", titulo: "Referência" },
  { campo: "categoria", titulo: "Categoria" },
  { campo: "preco", titulo: "Preço", mostrar: escreverEuros },
  {
    campo: "stock",
    titulo: "Stock",
    marca: (artigo) => {
      if (artigo.stock === 0) return "Esgotado";
      return estaAAcabar(artigo) ? "A acabar" : "";
    },
  },
];

/** Quando ainda não há nada. @param {import("../pecas/navegacao.js").Navegacao} navegacao */
function semArtigos(navegacao) {
  const exemplos = async (evento) => {
    evento.currentTarget.disabled = true;
    await juntarExemplos();
    navegacao.ir("artigos");
  };
  return criar(
    "section.inicio",
    {},
    criar("h2", {}, "Ainda não há artigos"),
    criar("p", {}, "Junta o primeiro, ou experimenta com cinco de exemplo."),
    criar(
      "div.botoes",
      {},
      criar("a.botao.forte", { href: "#/artigos/novo" }, "Novo artigo"),
      criar("button", { type: "button", onclick: exemplos }, "Usar exemplos"),
    ),
  );
}

/**
 * O ecrã da lista de artigos, com procura e exportação.
 *
 * @param {import("../pecas/navegacao.js").Navegacao} navegacao
 */
export async function desenharArtigos(navegacao) {
  const artigos = await lerArtigos();
  const titulo = "Artigos";
  if (!artigos.length)
    return { titulo, elementos: [criar("h1", {}, titulo), semArtigos(navegacao)] };

  const tabela = new Tabela({
    titulo,
    colunas: COLUNAS,
    ordem: "nome",
    vazia: "Nenhum artigo com essas palavras.",
    aoAbrir: (artigo) => navegacao.ir("artigos/" + artigo.id),
  });
  tabela.porLinhas(artigos);

  const quantosAcabam = artigos.filter(estaAAcabar).length;
  const procurar = criar("input", {
    type: "search",
    placeholder: "Procurar",
    "aria-label": "Procurar artigos",
    oninput: () => tabela.filtrar(procurar.value),
  });
  const soAAcabar = criar("input", {
    type: "checkbox",
    onchange: () => tabela.porLinhas(soAAcabar.checked ? artigos.filter(estaAAcabar) : artigos),
  });
  const cabeca = criar(
    "header.cabeca",
    {},
    criar("h1", {}, titulo),
    criar("a.botao.forte", { href: "#/artigos/novo" }, "Novo artigo"),
  );
  const filtros = criar(
    "div.filtros",
    {},
    procurar,
    criar("label.escolha", {}, soAAcabar, `Só os que estão a acabar (${quantosAcabam})`),
  );
  return { titulo, elementos: [cabeca, filtros, tabela.elemento] };
}
