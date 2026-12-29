#!/usr/bin/env node
// Guardas da interface modular: um módulo ou um estilo não pode estragar os outros.
//   node ferramentas/testar-ui.mjs
// Não desenha nada. Para ver os ecrãs: exemplos/estilos, que tem window.__exemplo.verificar().
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ui = join(dirname(fileURLToPath(import.meta.url)), "..", "motor", "ui");
const ficheiros = (pasta) =>
  readdirSync(pasta, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? ficheiros(join(pasta, e.name)) : [join(pasta, e.name)],
  );
const curto = (f) => relative(ui, f).split(sep).join("/");
const todos = ficheiros(ui);
const ler = (f) => readFileSync(f, "utf8");

let bem = 0;
let mal = 0;
const ver = (nome, condicao) => {
  if (condicao) bem++;
  else {
    mal++;
    console.log("FALHOU: " + nome);
  }
};

// ---------- JavaScript ----------
for (const f of todos.filter((f) => f.endsWith(".js"))) {
  for (const [, alvo] of ler(f).matchAll(/^import [^;]*?from "(\.[^"]+)";/gm)) {
    ver(`${curto(f)} importa ${alvo}, que não existe`, existsSync(resolve(dirname(f), alvo)));
  }
}
const modulo = await import(pathToFileURL(join(ui, "index.js")));
const { ESTILOS, Interface } = modulo;
const API = [
  "abrir",
  "mostrar",
  "voltar",
  "fechar",
  "titulo",
  "resultado",
  "ligarPausa",
  "pausar",
  "ajuda",
  "definicoes",
  "confirmar",
  "dialogo",
  "inventario",
  "loja",
  "niveis",
  "botao",
  "deslizador",
  "interruptor",
  "escolha",
  "campo",
  "comandos",
  "texto",
  "aviso",
  "anuncio",
  "transicao",
  "som",
  "registarEstilo",
  "tema",
  "livre",
  "caixaH",
  "caixaV",
  "grelha",
  "painel",
  "margem",
  "espacador",
  "rotulo",
  "barra",
];
for (const m of API) ver(`falta ui.${m}`, typeof Interface.prototype[m] === "function");

// os nomes de ícones usados na interface têm de existir
const { nomesDeIcones } = await import(pathToFileURL(join(ui, "icones.js")));
for (const f of todos.filter((f) => f.endsWith(".js") && !f.endsWith("icones.js"))) {
  for (const [, nome] of ler(f).matchAll(/(?:icone\(|icone: |simbolo = )"([a-z]+)"/g))
    ver(`${curto(f)} usa o ícone «${nome}», que não existe`, nomesDeIcones.includes(nome));
}

// ---------- CSS ----------
/** Todos os seletores de uma folha (sem comentários, @keyframes e o próprio @media). */
function seletores(css) {
  const s = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out = [];
  let inicio = 0;
  let i = 0;
  const bloco = (fim) => {
    let nivel = 1;
    let j = fim + 1;
    for (; nivel && j < s.length; j++) nivel += s[j] === "{" ? 1 : s[j] === "}" ? -1 : 0;
    return j;
  };
  while ((i = s.indexOf("{", inicio)) >= 0) {
    const antes = s
      .slice(inicio, i)
      .replace(/^[\s;}]+/, "")
      .trim();
    if (antes.startsWith("@media")) inicio = i + 1;
    else {
      if (!antes.startsWith("@")) out.push(...antes.split(/,(?![^()]*\))/).map((p) => p.trim()));
      inicio = bloco(i);
    }
  }
  return out;
}

const folhas = todos.filter((f) => f.endsWith(".css"));
const indice = ler(join(ui, "index.js"));
for (const f of folhas) {
  const css = ler(f).replace(/\/\*[\s\S]*?\*\//g, "");
  ver(`${curto(f)}: chavetas desencontradas`, css.split("{").length === css.split("}").length);
  const estilo = curto(f).match(/^estilos\/(\w+)\.css$/)?.[1];
  if (!estilo) ver(`${curto(f)} não está na lista FOLHAS`, indice.includes(`"./${curto(f)}"`));
}

for (const nome of Object.keys(ESTILOS)) {
  if (nome === "classico") continue;
  const f = join(ui, "estilos", nome + ".css");
  ver(`falta estilos/${nome}.css`, existsSync(f));
  if (!existsSync(f)) continue;
  const fora = seletores(ler(f)).filter((s) => !s.startsWith(`html[data-ui="${nome}"]`));
  ver(
    `estilos/${nome}.css tem regras que mexem noutros estilos: ${fora.slice(0, 3).join(" | ")}`,
    fora.length === 0,
  );
  for (const v of ["cartao", "cartao-borda", "painel", "painel-borda"])
    ver(`estilos/${nome}.css não define --ui-${v}`, ler(f).includes(`--ui-${v}:`));
}
for (const f of folhas.filter((f) => curto(f).startsWith("estilos/")))
  ver(`${curto(f)} não está em ESTILOS`, curto(f).slice(8, -4) in ESTILOS);

const DO_MODAL = {
  "modais/dialogo.css": /\.ui-(dialogo|ecra\.dialogo)\b/,
  "modais/grelha.css": /\.ui-(grelha|lugar|nivel|artigo|estrelas|saldo|ficha)\b/,
};
for (const f of folhas.filter((f) => curto(f).startsWith("modais/"))) {
  const regra = DO_MODAL[curto(f)];
  ver(`${curto(f)}: diz em testar-ui.mjs que classes são deste modal`, !!regra);
  const fora = regra ? seletores(ler(f)).filter((s) => !regra.test(s)) : [];
  ver(
    `${curto(f)} tem regras que mexem fora do modal: ${fora.slice(0, 3).join(" | ")}`,
    fora.length === 0,
  );
}

console.log(`${bem} verificações, ${mal} falhas`);
process.exitCode = mal ? 1 : 0;
