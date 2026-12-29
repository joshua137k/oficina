// O tema dos ecrãs: as cores, as letras e a escala, a partir das propriedades do nó Ecra.
import { P } from "./no3d.js";
import { t } from "../core/lingua.js";

const LETRAS = {
  sistema: "system-ui, sans-serif",
  redonda: 'ui-rounded, "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif',
  serifa: 'Georgia, "Times New Roman", serif',
  maquina: "ui-monospace, Consolas, monospace",
  estreita: '"Arial Narrow", "Roboto Condensed", Impact, sans-serif',
};

// ---------- a raiz ----------
/** O que um tema pode mudar. O editor mostra isto no Inspetor. */
export const TEMA = {
  destaque: P.cor("#7ff3ff", { grupo: "Cores" }),
  tinta: P.cor("#06222a", { grupo: "Cores", rotulo: "Letra sobre o destaque" }),
  texto: P.cor("#f3f6ff", { grupo: "Cores" }),
  fraco: P.cor("#aab4d4", { grupo: "Cores", rotulo: "Texto fraco" }),
  perigo: P.cor("#ff6b6b", { grupo: "Cores" }),
  letra: P.opcao("redonda", Object.keys(LETRAS), { grupo: "Letra", rotulo: "Tipo" }),
  letraFicheiro: P.recurso("woff2,woff,ttf,otf", { grupo: "Letra", rotulo: "Ficheiro da letra" }),
  letraTamanho: P.numero(15, {
    grupo: "Letra",
    min: 8,
    max: 60,
    passo: 1,
    unidade: "px",
    rotulo: "Tamanho",
  }),
  painel: P.cor("#101426", { grupo: "Painéis", rotulo: "Fundo" }),
  painelOpacidade: P.numero(0.94, {
    grupo: "Painéis",
    min: 0,
    max: 1,
    passo: 0.05,
    rotulo: "Opacidade",
  }),
  painelBorda: P.cor("#3a4260", { grupo: "Painéis", rotulo: "Moldura" }),
  painelLinha: P.numero(1, {
    grupo: "Painéis",
    min: 0,
    max: 20,
    passo: 1,
    unidade: "px",
    rotulo: "Espessura",
  }),
  painelRaio: P.numero(16, {
    grupo: "Painéis",
    min: 0,
    max: 100,
    passo: 1,
    unidade: "px",
    rotulo: "Cantos",
  }),
  moldura: P.recurso("png,webp,svg", {
    grupo: "Painéis",
    rotulo: "Imagem da moldura",
    dica: "Uma imagem cortada em nove: os cantos ficam como estão e os lados esticam.",
  }),
  molduraCorte: P.numero(24, {
    grupo: "Painéis",
    min: 1,
    max: 200,
    passo: 1,
    unidade: "px",
    rotulo: "Corte da imagem",
  }),
  botao: P.cor("#262c44", { grupo: "Botões", rotulo: "Normal" }),
  botaoCima: P.cor("#343c5c", { grupo: "Botões", rotulo: "Por cima" }),
  botaoPremido: P.cor("#1a1f33", { grupo: "Botões", rotulo: "Premido" }),
  botaoDesligado: P.cor("#20243a", { grupo: "Botões", rotulo: "Desligado" }),
  botaoTexto: P.cor("#f3f6ff", { grupo: "Botões", rotulo: "Letra" }),
  botaoBorda: P.cor("#4a5270", { grupo: "Botões", rotulo: "Contorno" }),
  botaoRaio: P.numero(14, {
    grupo: "Botões",
    min: 0,
    max: 100,
    passo: 1,
    unidade: "px",
    rotulo: "Cantos",
  }),
};

export const rgb = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).join(", ");

const letras = new Map();

/** Põe um tema num elemento, por variáveis de CSS. endereco: de ficheiro do projeto para URL. */
export function porTema(el, tema, endereco = (f) => f) {
  const s = el.style;
  for (const n of [...s])
    if (n.startsWith("--ui-") || n === "--uc-letra" || n === "--uc-moldura" || n.startsWith("--uc-bt"))
      s.removeProperty(n);
  el.classList.toggle("com-tema", !!tema);
  if (!tema) return;
  const t = {};
  for (const [k, e] of Object.entries(TEMA)) t[k] = tema[k] ?? e.valor;
  let letra = LETRAS[t.letra] ?? LETRAS.redonda;
  if (t.letraFicheiro) {
    const u = endereco(t.letraFicheiro);
    if (!letras.has(u)) {
      const nome = "uc-letra-" + letras.size;
      const f = new FontFace(nome, `url("${u}")`);
      letras.set(u, nome);
      document.fonts.add(f);
      f.load().catch((e) => console.error(`a letra ${t.letraFicheiro} não abriu: ${e.message}`));
    }
    letra = `"${letras.get(u)}", ${letra}`;
  }
  const v = {
    "--ui-destaque": t.destaque,
    "--ui-tinta": t.tinta,
    "--ui-texto": t.texto,
    "--ui-fraco": t.fraco,
    "--ui-perigo": t.perigo,
    "--ui-letra": letra,
    "--uc-letra": t.letraTamanho + "px",
    "--ui-raio": t.botaoRaio + "px",
    "--ui-fundo": rgb(t.painel),
    "--ui-painel": `rgba(${rgb(t.painel)}, ${t.painelOpacidade})`,
    "--ui-painel-texto": t.texto,
    "--ui-linha": t.painelBorda,
    "--ui-painel-borda": `${t.painelLinha}px solid ${t.painelBorda}`,
    "--ui-painel-raio": t.painelRaio + "px",
    "--ui-cartao-texto": t.texto,
    "--ui-cartao-fraco": t.fraco,
    "--ui-cartao-realce": t.destaque,
    "--uc-moldura": t.moldura
      ? `url("${endereco(t.moldura)}") ${t.molduraCorte} fill / ${t.molduraCorte}px stretch`
      : "none",
    "--uc-bt": t.botao,
    "--uc-bt-cima": t.botaoCima,
    "--uc-bt-premido": t.botaoPremido,
    "--uc-bt-desligado": t.botaoDesligado,
    "--uc-bt-texto": t.botaoTexto,
    "--uc-bt-borda": t.botaoBorda,
  };
  for (const [k, x] of Object.entries(v)) s.setProperty(k, x);
}

/** A escala de um ecrã desenhado para outro tamanho. */
export function escalaDoEcra({ ajustar, desenhado, escalaMinima, escalaMaxima = 0 }, l, a) {
  const [dl, da] = desenhado;
  const k =
    {
      nao: 1,
      "lado menor": Math.min(l, a) / Math.min(dl, da),
      altura: a / da,
      caber: Math.min(l / dl, a / da),
    }[ajustar] ?? 1;
  if (ajustar === "nao") return 1;
  const baixo = Math.max(escalaMinima, k || 1);
  return +(escalaMaxima > 0 ? Math.min(escalaMaxima, baixo) : baixo).toFixed(4);
}

// ---------- caixas ----------
export const FUNDO = { grupo: "Fundo" };
