// Escolha de nível: números, cadeados e estrelas.
import { deHtml, el } from "../dom.js";
import { icone } from "../icones.js";

/** ui.niveis({ total: 12, abertos: 4, estrelas: [3, 2, 1], ao: (n) => comecar(n) });   // n começa em 1 */
export function niveis(
  ui,
  { titulo = "Níveis", total = 12, abertos = 1, estrelas = [], ao, pausar = false } = {},
) {
  const grelha = el("div", "ui-grelha niveis");
  for (let n = 1; n <= total; n++) {
    const fechado = n > abertos;
    const feitas = estrelas[n - 1] ?? 0;
    const b = el(
      "button",
      "ui-nivel",
      fechado ? deHtml(icone("cadeado")) : el("b", "", String(n)),
      !fechado &&
        el(
          "span",
          "ui-estrelas",
          ...[0, 1, 2].map((k) => el("i", k < feitas ? "cheia" : "", deHtml(icone("estrela")))),
        ),
    );
    b.type = "button";
    b.disabled = fechado;
    b.setAttribute("aria-label", fechado ? `nível ${n}, fechado` : `nível ${n}`);
    b.addEventListener("click", () => {
      ui.som("carregar");
      ao?.(n);
    });
    grelha.append(b);
  }
  return ui.abrir({
    nome: "niveis",
    titulo,
    larga: true,
    pausar,
    conteudo: [grelha],
    botoes: [{ texto: "Voltar", icone: "voltar", principal: true, ao: () => ui.voltar() }],
  });
}
