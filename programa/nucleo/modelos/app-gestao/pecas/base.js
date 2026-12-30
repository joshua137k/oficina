// O que todas as peças usam: criar elementos, escrever números e datas, avisar e perguntar.

/**
 * Cria um elemento. As propriedades com «on» são ouvintes; as que têm «-» e o «role» são atributos.
 * @param {string} nome A etiqueta, com as classes atrás: "button.forte".
 * @param {Record<string, any>} [propriedades]
 * @param {...(Node | string | null | false)} filhos
 * @returns {HTMLElement}
 */
export function criar(nome, propriedades = {}, ...filhos) {
  const [etiqueta, ...classes] = nome.split(".");
  const elemento = document.createElement(etiqueta);
  if (classes.length) elemento.className = classes.join(" ");
  for (const [chave, valor] of Object.entries(propriedades)) {
    if (valor === undefined || valor === null) continue;
    if (chave.startsWith("on")) elemento.addEventListener(chave.slice(2), valor);
    else if (chave.includes("-") || chave === "role") elemento.setAttribute(chave, String(valor));
    else elemento[chave] = valor;
  }
  elemento.append(...filhos.filter((filho) => filho !== null && filho !== false));
  return elemento;
}

const NUMERO = new Intl.NumberFormat("pt-PT", { maximumFractionDigits: 3 });
const EUROS = new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" });
const DIA_E_HORA = new Intl.DateTimeFormat("pt-PT", { dateStyle: "short", timeStyle: "short" });

/**
 * Escreve um número como se lê em português.
 *
 * @param {number} numero
 */
export const escreverNumero = (numero) => NUMERO.format(numero);
/** O dinheiro guarda-se em cêntimos, sem vírgulas: as contas dão sempre certas. @param {number} centimos */
export const escreverEuros = (centimos) => EUROS.format(centimos / 100);
/**
 * Escreve o dia e a hora de uma data guardada em texto ISO.
 *
 * @param {string} iso
 */
export const escreverMomento = (iso) => DIA_E_HORA.format(new Date(iso));

/** O texto sem acentos nem maiúsculas, para procurar. @param {string} texto */
export const simplificar = (texto) => texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const TEMPO_DO_AVISO = 5000;

/** Uma frase curta que aparece em baixo e sai sozinha. @param {string} texto @param {"certo" | "erro"} [tipo] */
export function avisar(texto, tipo = "certo") {
  const aviso = criar("p.aviso", {}, texto);
  aviso.dataset.tipo = tipo;
  document.querySelector("#avisos").replaceChildren(aviso);
  setTimeout(() => aviso.remove(), TEMPO_DO_AVISO);
}

/**
 * Pergunta antes de fazer uma coisa que não tem volta.
 * @param {{ titulo: string, texto: string, botao: string }} pergunta
 * @returns {Promise<boolean>}
 */
export function confirmar({ titulo, texto, botao }) {
  const janela = criar(
    "dialog",
    { "aria-labelledby": "titulo-da-pergunta" },
    criar("h2", { id: "titulo-da-pergunta" }, titulo),
    criar("p", {}, texto),
    criar(
      "form.botoes",
      { method: "dialog" },
      criar("button", { value: "nao" }, "Cancelar"),
      criar("button.perigo", { value: "sim" }, botao),
    ),
  );
  document.body.append(janela);
  janela.showModal();
  return new Promise((responder) => {
    janela.addEventListener("close", () => {
      janela.remove();
      responder(janela.returnValue === "sim");
    });
  });
}
