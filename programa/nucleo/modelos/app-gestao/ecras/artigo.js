// A ficha de um artigo: os dados, o stock, e registar o que entra e o que sai.
import { avisar, confirmar, criar, escreverMomento, escreverNumero } from "../pecas/base.js";
import { Formulario } from "../pecas/formulario.js";
import { Tabela } from "../pecas/tabela.js";
import {
  arquivarArtigo,
  estaAAcabar,
  guardarArtigo,
  lerArtigo,
  lerCategorias,
  lerMovimentosDoArtigo,
  registarMovimento,
} from "../dados.js";

/** @typedef {import("../pecas/navegacao.js").Navegacao} Navegacao */

/**
 * Os campos do formulário de um artigo, com as categorias já usadas como sugestões.
 *
 * @param {string[]} categorias @returns {import("../pecas/formulario.js").Campo[]}
 */
const camposDoArtigo = (categorias) => [
  { nome: "nome", rotulo: "Nome", obrigatorio: true, maxLetras: 120, largo: true },
  { nome: "referencia", rotulo: "Referência", obrigatorio: true, maxLetras: 40 },
  { nome: "categoria", rotulo: "Categoria", maxLetras: 40, sugestoes: categorias },
  { nome: "preco", rotulo: "Preço", aceita: "euros", obrigatorio: true, ajuda: "Em euros." },
  {
    nome: "minimo",
    rotulo: "Avisar quando houver",
    aceita: "inteiro",
    menor: 0,
    ajuda: "Com esta quantidade ou menos, aparece «A acabar».",
  },
];

/** O topo do ecrã: a ligação para voltar e o título. */
const cabeca = (texto) =>
  criar(
    "header.cabeca",
    {},
    criar("div", {}, criar("a.voltar", { href: "#/artigos" }, "Artigos"), criar("h1", {}, texto)),
  );

/**
 * O ecrã para criar um artigo novo.
 *
 * @param {Navegacao} navegacao
 */
export async function desenharArtigoNovo(navegacao) {
  const formulario = new Formulario({
    campos: camposDoArtigo(await lerCategorias()),
    botao: "Criar artigo",
    aoGuardar: async (valores) => {
      const id = await guardarArtigo(valores);
      avisar("Artigo criado. Regista agora a primeira entrada.");
      navegacao.ir("artigos/" + id);
    },
  });
  const titulo = "Novo artigo";
  return {
    titulo,
    elementos: [cabeca(titulo), criar("section.cartao", {}, formulario.elemento)],
    porGuardar: () => formulario.mudou,
  };
}

/** Entrada ou saída, com o stock de agora. @param {import("../dados.js").Artigo} artigo @param {Navegacao} navegacao */
function painelDoStock(artigo, navegacao) {
  const formulario = new Formulario({
    campos: [
      {
        nome: "tipo",
        rotulo: "O que aconteceu",
        obrigatorio: true,
        opcoes: [
          { valor: "entrada", texto: "Entrou" },
          { valor: "saida", texto: "Saiu" },
        ],
      },
      { nome: "quantos", rotulo: "Quantos", aceita: "inteiro", obrigatorio: true, menor: 1 },
      { nome: "nota", rotulo: "Nota", maxLetras: 200, largo: true },
    ],
    botao: "Registar",
    aoGuardar: async ({ tipo, quantos, nota }) => {
      const sinal = tipo === "saida" ? -1 : 1;
      await registarMovimento({ artigo: artigo.id, quantos: quantos * sinal, nota });
      avisar(tipo === "saida" ? "Saída registada." : "Entrada registada.");
      navegacao.ir("artigos/" + artigo.id);
    },
  });
  const estado = estaAAcabar(artigo) ? criar("span.marca", {}, "A acabar") : null;
  const elemento = criar(
    "section.cartao",
    {},
    criar("h2", {}, "Stock"),
    criar("p.quantidade", {}, criar("strong", {}, escreverNumero(artigo.stock)), " ", estado),
    formulario.elemento,
  );
  return { elemento, formulario };
}

/**
 * A tabela com as entradas e saídas de um artigo.
 *
 * @param {number} id
 */
async function historico(id) {
  const tabela = new Tabela({
    titulo: "Movimentos deste artigo",
    colunas: [
      { campo: "momento", titulo: "Quando", mostrar: escreverMomento },
      { campo: "quantos", titulo: "Quantos", mostrar: comSinal },
      { campo: "nota", titulo: "Nota" },
    ],
    vazia: "Ainda não entrou nem saiu nada.",
  });
  tabela.porLinhas(await lerMovimentosDoArtigo(id));
  return criar("section.cartao.historico", {}, criar("h2", {}, "Movimentos"), tabela.elemento);
}

/** «+5» ou «−3». @param {number} quantos */
export const comSinal = (quantos) => (quantos > 0 ? "+" : "−") + escreverNumero(Math.abs(quantos));

/**
 * O ecrã de um artigo: os dados, as entradas e saídas e o botão de arquivar.
 *
 * @param {Navegacao} navegacao @param {{ id: string }} partes
 */
export async function desenharArtigo(navegacao, { id }) {
  const artigo = await lerArtigo(Number(id));
  if (!artigo) {
    const texto = "Este artigo não existe, ou foi arquivado.";
    return { titulo: "Artigo", elementos: [cabeca("Artigo"), criar("p", {}, texto)] };
  }
  const arquivar = async () => {
    const certeza = await confirmar({
      titulo: `Arquivar «${artigo.nome}»?`,
      texto: "Sai da lista de artigos. Os movimentos dele ficam no histórico.",
      botao: "Arquivar",
    });
    if (!certeza) return;
    await arquivarArtigo(artigo.id);
    avisar("Artigo arquivado.");
    navegacao.ir("artigos");
  };
  const ficha = new Formulario({
    campos: camposDoArtigo(await lerCategorias()),
    valores: artigo,
    botao: "Guardar",
    aoGuardar: async (valores) => {
      await guardarArtigo(valores, artigo.id);
      avisar("Guardado.");
      navegacao.ir("artigos/" + artigo.id);
    },
    outros: [criar("button.perigo", { type: "button", onclick: arquivar }, "Arquivar")],
  });
  const stock = painelDoStock(artigo, navegacao);
  const dados = criar("section.cartao", {}, criar("h2", {}, "Dados"), ficha.elemento);
  return {
    titulo: artigo.nome,
    elementos: [
      cabeca(artigo.nome),
      criar("div.colunas", {}, stock.elemento, dados),
      await historico(artigo.id),
    ],
    porGuardar: () => ficha.mudou || stock.formulario.mudou,
  };
}
