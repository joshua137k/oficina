// O aspeto da app, e levar os dados para uma folha de cálculo.
import { avisar, criar } from "../pecas/base.js";
import { textoDoValor } from "../pecas/validar.js";
import { guardarDefinicao, lerArtigos, lerDefinicao } from "../dados.js";

const ASPETOS = [
  ["sistema", "Como o sistema"],
  ["claro", "Claro"],
  ["escuro", "Escuro"],
];

/**
 * Aplica o tema claro, escuro ou o do sistema.
 *
 * @param {string} aspeto
 */
function aplicarAspeto(aspeto) {
  const esquemas = { claro: "light", escuro: "dark" };
  document.documentElement.style.colorScheme = esquemas[aspeto] ?? "";
}

/** Corre ao abrir a app. */
export const lembrarAspeto = async () => aplicarAspeto(await lerDefinicao("aspeto", "sistema"));

/** Uma célula de CSV. O «'» impede que a folha de cálculo corra um texto que comece por «=». @param {any} valor */
function celula(valor) {
  const texto = typeof valor === "string" && /^[=+\-@\t\r]/.test(valor) ? "'" + valor : valor;
  return `"${String(texto).replaceAll('"', '""')}"`;
}

/** Com «;» e a marca do início, o Excel em português abre-o com as colunas e os acentos certos. */
async function exportar() {
  const linhas = (await lerArtigos()).map((artigo) => [
    artigo.referencia,
    artigo.nome,
    artigo.categoria,
    textoDoValor(artigo.preco, "euros"),
    artigo.stock,
    artigo.minimo,
  ]);
  const titulos = ["Referência", "Nome", "Categoria", "Preço", "Stock", "Mínimo"];
  const texto = [titulos, ...linhas].map((linha) => linha.map(celula).join(";")).join("\r\n");
  try {
    const guardado = await AppBridge.saveFileAs("artigos.csv", "\ufeff" + texto);
    if (guardado) avisar("Lista de artigos exportada.");
  } catch (erro) {
    avisar("Não consegui exportar: " + erro.message, "erro");
  }
}

/** O ecrã das definições: o aspeto e a exportação da lista. */
export async function desenharDefinicoes() {
  const titulo = "Definições";
  const atual = await lerDefinicao("aspeto", "sistema");
  const opcoes = ASPETOS.map(([valor, texto]) => {
    const escolher = async () => {
      aplicarAspeto(valor);
      await guardarDefinicao("aspeto", valor);
    };
    const entrada = criar("input", { type: "radio", name: "aspeto", value: valor });
    entrada.checked = valor === atual;
    entrada.addEventListener("change", escolher);
    return criar("label.escolha", {}, entrada, texto);
  });
  const aspeto = criar(
    "section.cartao",
    {},
    criar("fieldset", {}, criar("legend", {}, "Aspeto"), ...opcoes),
  );
  const dados = criar(
    "section.cartao",
    {},
    criar("h2", {}, "Os teus dados"),
    criar("p", {}, "A lista de artigos, com o stock de agora, num ficheiro CSV que o Excel abre."),
    criar("button", { type: "button", onclick: exportar }, "Exportar artigos"),
  );
  const cabeca = criar("header.cabeca", {}, criar("h1", {}, titulo));
  return { titulo, elementos: [cabeca, aspeto, dados] };
}
