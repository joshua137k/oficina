// Interface à medida: estilos e temas próprios, ecrãs livres e peças de layout (ao estilo dos Control do Godot).
// Nada aqui é obrigatório: os seis estilos prontos continuam a servir quase tudo.
//
//   ui.registarEstilo("neon", { descricao: "...", variaveis: { destaque: "#ff2ea6" }, css: "& .ui-botao { ... }" });
//   ui.estilo = "neon";
//   ui.tema({ destaque: "#ffcf4a", letra: "Orbitron, sans-serif", raio: "4px" });      // como o Theme do Godot
//   ui.livre({ nome: "inventario", elemento: meuElemento, pausar: true });            // ecrã sem caixa nem moldura
//   ui.caixaH([ui.rotulo("Vida"), ui.barra(0.5)], { espaco: 8 });                       // HBoxContainer
import { ESTILOS } from "./estilos.js";
import { el } from "./dom.js";

const NOME = /^[a-z][a-z0-9-]{1,23}$/;

/** Chaves do tema -> variáveis CSS. Qualquer outra chave vira --ui-<chave> (ou --<chave>, se já começar por --). */
const CHAVES = {
  destaque: "--ui-destaque",
  tinta: "--ui-tinta",
  texto: "--ui-texto",
  fraco: "--ui-fraco",
  linha: "--ui-linha",
  perigo: "--ui-perigo",
  raio: "--ui-raio",
  letra: "--ui-letra",
  fundo: "--ui-fundo", // "r, g, b" (ex.: "16, 20, 38")
  cartao: "--ui-cartao",
  cartaoBorda: "--ui-cartao-borda",
  cartaoRaio: "--ui-cartao-raio",
  painel: "--ui-painel",
  painelBorda: "--ui-painel-borda",
  painelRaio: "--ui-painel-raio",
};

const nomeVariavel = (chave) =>
  CHAVES[chave] ??
  (chave.startsWith("--")
    ? chave
    : `--ui-${chave.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase())}`);

function bloco(seletor, variaveis) {
  const linhas = Object.entries(variaveis).map(([k, v]) => `${nomeVariavel(k)}: ${v};`);
  return linhas.length ? `${seletor} { ${linhas.join(" ")} }\n` : "";
}

/**
 * Cria um estilo novo. Escreve as regras com «&» no início do seletor: vira html[data-ui="nome"].
 *   css: "& .ui-botao { border-radius: 0 } & .ui-ecra.titulo > .ui-caixa { margin: auto }"
 * opcoes: { descricao, variaveis (como em tema), css }. Depois: ui.estilo = nome.
 * As classes que podes usar estão em motor/ui/css/ e motor/ui/estilos/ (por exemplo papel.css).
 */
export function registarEstilo(
  nome,
  { descricao = "estilo próprio", variaveis = {}, css = "" } = {},
) {
  if (!NOME.test(nome))
    throw new Error(
      `registarEstilo: o nome «${nome}» tem de ter minúsculas, dígitos e -, começando por letra`,
    );
  if (Object.hasOwn(ESTILOS, nome) && !document.querySelector(`style[data-ui-estilo="${nome}"]`)) {
    throw new Error(`registarEstilo: «${nome}» é um estilo do motor. Usa outro nome.`);
  }
  const seletor = `html[data-ui="${nome}"]`;
  const regras = css.replace(/(^|[{},]\s*)&/g, `$1${seletor}`);
  document.head.querySelector(`style[data-ui-estilo="${nome}"]`)?.remove();
  const folha = el("style");
  folha.dataset.uiEstilo = nome;
  folha.textContent = bloco(seletor, variaveis) + regras;
  document.head.append(folha);
  ESTILOS[nome] = descricao;
}

/** Muda cores, letra e raios de todos os estilos, já. Como o Theme do Godot. */
export function tema(variaveis) {
  for (const [k, v] of Object.entries(variaveis))
    document.documentElement.style.setProperty(nomeVariavel(k), String(v));
}

/**
 * Ecrã sem caixa, título nem botões do motor: pões o teu elemento e fazes o resto em HTML e CSS.
 * Mantém a pilha de ecrãs (Esc volta), o bloqueio do input do jogo e a pausa.
 * config: { nome, elemento, pausar, aoVoltar (false = não se pode voltar), aoSair }
 */
export function livre(ui, { elemento, ...config }) {
  if (!(elemento instanceof Node)) throw new Error("ui.livre: falta o elemento (um nó DOM)");
  return ui.abrir({ ...config, tipo: "livre", elementoLivre: elemento });
}

// ---------- layout ao estilo dos Control do Godot ----------

const px = (v) => (typeof v === "number" ? `${v}px` : v);

/** HBoxContainer / VBoxContainer. direcao: "h" | "v". opcoes: { espaco, alinhar, justificar, quebrar }. */
export function caixa(
  direcao,
  filhos = [],
  { espaco = 8, alinhar, justificar, quebrar = false, classe = "" } = {},
) {
  const c = el(
    "div",
    `ui-lay ui-lay-${direcao === "h" ? "h" : "v"} ${classe}`.trim(),
    ...[filhos].flat(),
  );
  c.style.gap = px(espaco);
  if (alinhar) c.style.alignItems = alinhar;
  if (justificar) c.style.justifyContent = justificar;
  if (quebrar) c.style.flexWrap = "wrap";
  return c;
}

/** GridContainer. */
export function grelha(colunas, filhos = [], { espaco = 8, classe = "" } = {}) {
  const g = el("div", `ui-lay ui-lay-grelha ${classe}`.trim(), ...[filhos].flat());
  g.style.gridTemplateColumns = `repeat(${colunas}, minmax(0, 1fr))`;
  g.style.gap = px(espaco);
  return g;
}

/** PanelContainer: usa as variáveis --ui-painel* do estilo atual. */
export function painel(filhos = [], { margem = 14, espaco = 8, classe = "" } = {}) {
  const p = el("div", `ui-lay ui-lay-v ui-lay-painel ${classe}`.trim(), ...[filhos].flat());
  p.style.padding = px(margem);
  p.style.gap = px(espaco);
  return p;
}

/** MarginContainer. */
export function margem(filho, valor = 12) {
  const m = el("div", "ui-lay ui-lay-margem", ...[filho].flat());
  m.style.padding = px(valor);
  return m;
}

/** Espaço que empurra o resto (Control com size_flags expand). */
export const espacador = () => el("div", "ui-lay-espaco");

/** Label. Sem HTML: o texto é sempre texto. */
export function rotulo(texto, { fraco = false, grande = false, classe = "" } = {}) {
  return el(
    "div",
    `ui-lay-rotulo${fraco ? " fraco" : ""}${grande ? " grande" : ""} ${classe}`.trim(),
    String(texto),
  );
}

/** ProgressBar. .definir(0..1) */
export function barra(valor = 0, { cor, classe = "" } = {}) {
  const dentro = el("i");
  const b = el("div", `ui-lay-barra ${classe}`.trim(), dentro);
  if (cor) dentro.style.background = cor;
  b.definir = (v) => {
    dentro.style.transform = `scaleX(${Math.min(1, Math.max(0, v))})`;
  };
  b.definir(valor);
  return b;
}
