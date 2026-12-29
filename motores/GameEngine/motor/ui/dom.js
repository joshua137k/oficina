// Ajudas de DOM usadas por todos os módulos da interface.
import { textoVivo } from "../core/lingua.js";

/** el("div", "classe", filho, "texto", ...): filhos null, undefined ou false são ignorados. Um texto sai na língua do jogador (core/lingua.js). */
export function el(etiqueta, classe = "", ...filhos) {
  const e = document.createElement(etiqueta);
  if (classe) e.className = classe;
  for (const f of filhos)
    if (f !== null && f !== undefined && f !== false)
      e.append(typeof f === "string" ? textoVivo(f) : f);
  return e;
}

/** Só para HTML do próprio jogo (ícones): nunca para texto de jogadores. */
export function deHtml(html) {
  const t = document.createElement("template");
  t.innerHTML = html;
  return t.content;
}

/**
 * Carrega folhas de estilo pela ordem dada. Ficam no início do <head>:
 * assim o <style> de um jogo ganha sempre ao estilo do motor.
 */
export function carregarCss(caminhos, base) {
  const antes = document.head.firstChild;
  return Promise.all(
    caminhos.map(
      (caminho) =>
        new Promise((feito) => {
          const l = el("link");
          l.rel = "stylesheet";
          l.href = new URL(caminho, base).href;
          l.onload = l.onerror = () => feito();
          document.head.insertBefore(l, antes);
        }),
    ),
  );
}
