// As regras do que se escreve num campo: obrigatório, número, euros, email, data, limites e uma regra própria.
// Só contas, sem página: serve também num servidor.

const NUMERO = /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/;
const EUROS = /^\d+([.,]\d{1,2})?$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DATA = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;
const DATA_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

const NAO_E = {
  numero: "Escreve um número.",
  inteiro: "Escreve um número sem vírgula.",
  euros: "Escreve um valor em euros, como 12,50.",
  email: "Escreve um email, como ana@exemplo.pt.",
  data: "Escreve uma data, como 25/12/2026.",
};

/**
 * Uma data escrita «25/12/2026» ou «2026-12-25», como «2026-12-25». Uma que não existe dá null.
 * @param {string} texto
 * @returns {string | null}
 */
export function lerData(texto) {
  const iso = DATA_ISO.exec(texto);
  const [ano, mes, dia] = iso ? iso.slice(1) : (DATA.exec(texto)?.slice(1).reverse() ?? []);
  if (!ano) return null;
  const data = new Date(Date.UTC(+ano, mes - 1, +dia));
  const existe = data.getUTCMonth() === mes - 1 && data.getUTCDate() === +dia;
  return existe ? data.toISOString().slice(0, 10) : null;
}

/** «1250» cêntimos a partir de «12,50», sem contas com vírgulas. @param {string} texto */
function lerEuros(texto) {
  if (!EUROS.test(texto)) return null;
  const [euros, centimos = ""] = texto.split(/[.,]/);
  return Number(euros) * 100 + Number(centimos.padEnd(2, "0"));
}

/**
 * O valor que um texto quer dizer.
 * @param {string} texto
 * @param {string} aceita "texto", "numero", "inteiro", "euros", "email" ou "data".
 * @returns {string | number | null} null: vazio, ou não é do tipo pedido. Os euros vêm em cêntimos.
 */
export function valorDoTexto(texto, aceita) {
  const limpo = String(texto ?? "").trim();
  if (aceita === "texto") return limpo;
  if (!limpo) return null;
  if (aceita === "data") return lerData(limpo);
  if (aceita === "euros") return lerEuros(limpo);
  if (aceita === "email") return EMAIL.test(limpo) ? limpo : null;
  if (!NUMERO.test(limpo)) return null;
  const numero = Number(limpo.replace(",", "."));
  return aceita === "inteiro" && !Number.isInteger(numero) ? null : numero;
}

/** Um valor guardado, como se escreve num campo. @param {any} valor @param {string} aceita */
export function textoDoValor(valor, aceita) {
  if (valor === null || valor === undefined) return "";
  if (aceita === "euros") return (valor / 100).toFixed(2).replace(".", ",");
  if (aceita === "data") return DATA_ISO.exec(valor)?.slice(1).reverse().join("/") ?? valor;
  if (typeof valor === "number") return String(valor).replace(".", ",");
  return String(valor);
}

/**
 * @typedef {object} Regras
 * @property {string} [aceita]
 * @property {boolean} [obrigatorio]
 * @property {number} [menor] O menor valor. Nos euros, em cêntimos.
 * @property {number} [maior]
 * @property {number} [maxLetras]
 * @property {(valor: any) => string} [regra] Uma regra própria: devolve o que está mal, ou "".
 */

/**
 * O que está mal num texto, para mostrar a quem o escreveu. "" se estiver bem.
 * @param {string} texto
 * @param {Regras} regras
 * @returns {string}
 */
export function erroNoTexto(texto, regras) {
  const { aceita = "texto", obrigatorio, menor, maior, maxLetras, regra } = regras;
  const limpo = String(texto ?? "").trim();
  if (!limpo) return obrigatorio ? "Falta preencher." : "";
  const valor = valorDoTexto(limpo, aceita);
  if (valor === null) return NAO_E[aceita];
  if (maxLetras && limpo.length > maxLetras) return `No máximo ${maxLetras} letras.`;
  if (menor !== undefined && valor < menor) return `O mínimo é ${textoDoValor(menor, aceita)}.`;
  if (maior !== undefined && valor > maior) return `O máximo é ${textoDoValor(maior, aceita)}.`;
  return regra?.(valor) ?? "";
}
