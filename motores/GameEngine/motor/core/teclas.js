// Os nomes das teclas, dos botões do rato e dos botões do comando, como o jogador os lê.
import { t } from "./lingua.js";

const NOMES = {
  Space: "Espaço",
  ArrowUp: "Seta ↑",
  ArrowDown: "Seta ↓",
  ArrowLeft: "Seta ←",
  ArrowRight: "Seta →",
  ShiftLeft: "Shift esq.",
  ShiftRight: "Shift dir.",
  ControlLeft: "Ctrl esq.",
  ControlRight: "Ctrl dir.",
  AltLeft: "Alt",
  AltRight: "Alt Gr",
  MetaLeft: "Win",
  Enter: "Enter",
  NumpadEnter: "Num Enter",
  Tab: "Tab",
  Backspace: "Backspace",
  CapsLock: "Caps",
  Delete: "Delete",
  Insert: "Insert",
  Home: "Home",
  End: "End",
  PageUp: "PgUp",
  PageDown: "PgDn",
  NumpadAdd: "Num +",
  NumpadSubtract: "Num -",
  NumpadMultiply: "Num *",
  NumpadDivide: "Num /",
  NumpadDecimal: "Num ,",
  rato0: "Rato esq.",
  rato1: "Rato meio",
  rato2: "Rato dir.",
  rato3: "Rato 4",
  rato4: "Rato 5",
};
const PAD = [
  "A",
  "B",
  "X",
  "Y",
  "LB",
  "RB",
  "LT",
  "RT",
  "View",
  "Menu",
  "Alavanca esq.",
  "Alavanca dir.",
  "Cruz ↑",
  "Cruz ↓",
  "Cruz ←",
  "Cruz →",
  "Guia",
];
const PAD_PS = [
  "✕",
  "○",
  "□",
  "△",
  "L1",
  "R1",
  "L2",
  "R2",
  "Create",
  "Options",
  "L3",
  "R3",
  ...PAD.slice(12),
];
const SINAIS = {
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Semicolon: ";",
  Quote: "'",
  Backquote: "`",
  Backslash: "\\",
  Comma: ",",
  Period: ".",
  Slash: "/",
  IntlBackslash: "<",
};
let teclado = null; // o que está mesmo escrito nas teclas deste aparelho (um AZERTY tem o Z onde está o KeyW)
if (typeof navigator !== "undefined")
  try {
    navigator.keyboard?.getLayoutMap?.().then(
      (m) => {
        teclado = m;
      },
      () => {},
    );
  } catch {
    /* só em páginas seguras */
  }

const daSony = (id) => /054c|playstation|dualshock|dualsense/i.test(id ?? "");
/** nomeDaEntrada("KeyE") → "E"; ("pad0", idDoComando) → "A" ou "✕". */
export function nomeDaEntrada(e, idDoComando = "") {
  if (!e) return "—";
  if (e.startsWith("pad"))
    return t((daSony(idDoComando) ? PAD_PS : PAD)[+e.slice(3)] ?? "Botão " + e.slice(3));
  if (NOMES[e]) return t(NOMES[e]);
  if (/^(Key|Digit)/.test(e) || SINAIS[e])
    return (teclado?.get(e) ?? SINAIS[e] ?? e.replace(/^(Key|Digit)/, "")).toUpperCase();
  return e.replace(/^Numpad/, "Num ");
}
const ACOES = {
  esquerda: "Esquerda",
  direita: "Direita",
  cima: "Cima",
  baixo: "Baixo",
  saltar: "Saltar",
  acao: "Ação",
  correr: "Correr",
};
/** "abrirPorta" → "Abrir porta", para uma ação a que o jogo não deu nome. */
export const nomeDaAcao = (a) =>
  ACOES[a] ??
  a.charAt(0).toUpperCase() +
    a.slice(1).replace(/([a-z\u00e0-\u00ff])([A-Z\d])/g, (_, x, y) => x + " " + y.toLowerCase());
