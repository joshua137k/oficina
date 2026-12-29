// As peças com que os menus se fazem. Algumas recebem a interface (só para o som).
import { t } from "../core/lingua.js";
import { deHtml, el } from "./dom.js";
import { icone } from "./icones.js";

export function botao(
  ui,
  texto,
  ao,
  { icone: nome, principal, perigo, pequeno, redondo, titulo } = {},
) {
  const b = el(
    "button",
    [
      "ui-botao",
      principal && "principal",
      perigo && "perigo",
      pequeno && "pequeno",
      redondo && "redondo",
    ]
      .filter(Boolean)
      .join(" "),
  );
  b.type = "button";
  if (nome) b.append(deHtml(icone(nome)));
  if (texto) b.append(el("span", "", texto));
  if (titulo) {
    b.title = t(titulo);
    b.setAttribute("aria-label", t(titulo));
  }
  b.addEventListener("click", () => {
    ui.som("carregar");
    ao?.(b);
  });
  return b;
}

export function deslizador(
  ui,
  rotulo,
  {
    min = 0,
    max = 1,
    passo = 0.01,
    valor = min,
    formato = (v) => String(v),
    textoMin = "",
    textoMax = "",
    mostrarValor = true,
    ao,
  } = {},
) {
  const i = el("input");
  const saida = el("output");
  saida.hidden = !mostrarValor;
  Object.assign(i, { type: "range", min, max, step: passo, value: valor });
  i.setAttribute("aria-label", t(rotulo));
  const pintar = () => {
    i.style.setProperty("--p", ((i.value - min) / (max - min)) * 100 + "%");
    saida.textContent = formato(Number(i.value));
  };
  i.addEventListener("input", () => {
    pintar();
    ao?.(Number(i.value));
  });
  pintar();
  const controle = el(
    "span",
    "ui-deslizador",
    textoMin && el("small", "ui-deslizador-extremo", textoMin),
    i,
    textoMax && el("small", "ui-deslizador-extremo", textoMax),
    saida,
  );
  return el("div", "ui-campo", el("span", "", rotulo), controle);
}

export function interruptor(ui, rotulo, { valor = false, ao } = {}) {
  const b = el("button", "ui-interruptor", el("i"));
  b.type = "button";
  b.setAttribute("role", "switch");
  b.setAttribute("aria-checked", String(!!valor));
  b.setAttribute("aria-label", t(rotulo));
  b.addEventListener("click", () => {
    const novo = b.getAttribute("aria-checked") !== "true";
    b.setAttribute("aria-checked", String(novo));
    ui.som("carregar");
    ao?.(novo);
  });
  return el("div", "ui-campo", el("span", "", rotulo), b);
}

/** pares: [[valor, texto], ...]. Sem rótulo devolve só o grupo. */
export function escolha(ui, rotulo, pares, { valor, ao } = {}) {
  // com muitas opções, em grelha: uma última sozinha numa linha parece um erro
  const grupo = el("div", "ui-escolha" + (pares.length > 4 ? " grelha" : ""));
  const marcar = (v) =>
    botoes.forEach((b, i) => b.setAttribute("aria-pressed", String(pares[i][0] === v)));
  const botoes = pares.map(([v, texto]) => {
    const b = el("button", "", texto);
    b.type = "button";
    b.addEventListener("click", () => {
      marcar(v);
      ui.som("carregar");
      ao?.(v);
    });
    grupo.append(b);
    return b;
  });
  marcar(valor);
  const raiz = rotulo ? el("div", "ui-campo", el("span", "", rotulo), grupo) : grupo;
  raiz.definir = marcar;
  return raiz;
}

/** Caixa de texto. O valor atual lê-se em .valor */
export function campo(rotulo, { valor = "", max = 40, ao } = {}) {
  const i = el("input");
  Object.assign(i, {
    type: "text",
    value: valor,
    maxLength: max,
    spellcheck: false,
    autocomplete: "off",
  });
  i.addEventListener("input", () => ao?.(i.value));
  const raiz = el("label", "ui-campo", el("span", "", rotulo), i);
  Object.defineProperty(raiz, "valor", {
    get: () => i.value,
    set: (v) => {
      i.value = v;
    },
  });
  return raiz;
}

export const tecla = (nome) => el("kbd", "ui-tecla", nome);

/** lista: [[["Espaço"], "saltar"], ...] */
export function comandos(lista) {
  return el(
    "dl",
    "ui-comandos",
    ...lista.flatMap(([teclas, texto]) => [
      el("dt", "", ...[teclas].flat().map(tecla)),
      el("dd", "", texto),
    ]),
  );
}
