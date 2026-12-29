// Os trabalhos longos do núcleo (compilar, assar a luz): mostrar o que vão escrevendo e saber quando acabam.
import { quando } from "./estado.js";

/** @typedef {{ id: string, nome: string, estado: string, registo: string[], ficheiros: object[] }} Trabalho */

const vivos = new Map();
quando("trabalho", (m) => vivos.get(m.id)?.(m));
/**
 * Escreve o registo de um trabalho e avisa quando ele acaba.
 * @param {Trabalho} t
 * @param {{ append: (texto: string) => void }} registo
 * @param {(fim: Trabalho) => void} acabou
 */
export function seguir(t, registo, acabou) {
  const meter = (l) => {
    registo.append(l + "\n");
    registo.scrollTop = registo.scrollHeight;
  };
  t.registo.forEach(meter);
  vivos.set(t.id, (m) => {
    if (m.linha) meter(m.linha);
    if (m.estado && m.estado !== "a correr") {
      vivos.delete(t.id);
      acabou(m);
    }
  });
  if (t.estado !== "a correr") {
    vivos.delete(t.id);
    acabou(t);
  }
}
/** @param {Trabalho} t @returns {Promise<Trabalho>} Falha se o trabalho falhar */
export const esperar = (t) =>
  new Promise((ok, mal) =>
    seguir(t, { append() {} }, (m) =>
      m.estado === "pronto" ? ok(m) : mal(new Error(`${t.nome}: falhou. Vê a Saída.`)),
    ),
  );
