// Tudo o que entrou e saiu, do mais recente para o mais antigo.
import { criar, escreverMomento } from "../pecas/base.js";
import { Tabela } from "../pecas/tabela.js";
import { lerMovimentos } from "../dados.js";
import { comSinal } from "./artigo.js";

/**
 * O ecrã com todas as entradas e saídas.
 *
 * @param {import("../pecas/navegacao.js").Navegacao} navegacao
 */
export async function desenharMovimentos(navegacao) {
  const titulo = "Movimentos";
  const tabela = new Tabela({
    titulo,
    colunas: [
      { campo: "nome", titulo: "Artigo" },
      { campo: "momento", titulo: "Quando", mostrar: escreverMomento },
      { campo: "quantos", titulo: "Quantos", mostrar: comSinal },
      { campo: "nota", titulo: "Nota" },
    ],
    vazia: "Nenhum movimento para mostrar.",
    aoAbrir: (movimento) => navegacao.ir("artigos/" + movimento.artigo),
  });
  tabela.porLinhas(await lerMovimentos());
  const procurar = criar("input", {
    type: "search",
    placeholder: "Procurar",
    "aria-label": "Procurar movimentos",
    oninput: () => tabela.filtrar(procurar.value),
  });
  const cabeca = criar("header.cabeca", {}, criar("h1", {}, titulo));
  return { titulo, elementos: [cabeca, criar("div.filtros", {}, procurar), tabela.elemento] };
}
