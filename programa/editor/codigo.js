// O editor de código: cores, números de linha, indentação, procurar. Sem bibliotecas.
import { botao, el, extDe, icone } from "./base.js";
import { sugerir } from "./completar.js";

const JS =
  "as async await break case catch class const continue default delete do else export extends false finally for from function get if import in instanceof let new null of return set static super switch this throw true try typeof undefined var void while yield";
const RS =
  "as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while u8 u16 u32 u64 usize i8 i16 i32 i64 f32 f64 bool str String Vec Option Some None Ok Err Result";
const GL =
  "attribute break const continue discard do else false float for highp if in inout int layout lowp mat2 mat3 mat4 mediump out precision return sampler2D struct true uint uniform varying vec2 vec3 vec4 void while ivec2 ivec3 ivec4";
const LINGUAS = { js: JS, mjs: JS, rs: RS, glsl: GL, toml: "true false", json: "true false null" };
const limpo = (t) => t.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);

export function colorir(texto, ext) {
  if (texto.length > 300000) return limpo(texto);
  if (ext === "html" || ext === "svg")
    return limpo(texto).replace(
      /(&lt;!--[\s\S]*?--&gt;)|(&lt;\/?)([\w-]+)|("[^"\n]*")/g,
      (m, c, a, n, s) =>
        c
          ? `<span class="c-c">${c}</span>`
          : n
            ? `${a}<span class="c-p">${n}</span>`
            : `<span class="c-t">${s}</span>`,
    );
  if (ext === "css")
    return limpo(texto).replace(
      /(\/\*[\s\S]*?\*\/)|("[^"\n]*"|'[^'\n]*')|(--[\w-]+|@[\w-]+)|(#[0-9a-fA-F]{3,8}\b|\b\d[\d.]*(?:px|rem|em|%|s|ms|vh|vw|fr|deg)?)/g,
      (m, c, s, p, n) => `<span class="c-${c ? "c" : s ? "t" : p ? "f" : "n"}">${m}</span>`,
    );
  if (!LINGUAS[ext]) return limpo(texto);
  const palavras = new Set(LINGUAS[ext].split(" "));
  const nota =
    ext === "toml"
      ? "#[^\\n]*"
      : ext === "json"
        ? "(?!)"
        : "\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?(?:\\*\\/|$)";
  const aspas =
    ext === "rs"
      ? '"(?:\\\\.|[^"\\\\])*"'
      : "\"(?:\\\\.|[^\"\\\\\\n])*\"|'(?:\\\\.|[^'\\\\\\n])*'|`(?:\\\\.|[^`\\\\])*`";
  const rx = new RegExp(
    `(${nota})|(${aspas})|\\b(0x[\\da-fA-F]+|\\d[\\d_.]*(?:e[-+]?\\d+)?)|([A-Za-z_$][\\w$]*)(?=(\\s*\\()?)`,
    "g",
  );
  let s = "";
  let i = 0;
  for (const m of texto.matchAll(rx)) {
    s += limpo(texto.slice(i, m.index));
    i = m.index + m[0].length;
    const c = m[1] ? "c" : m[2] ? "t" : m[3] ? "n" : palavras.has(m[4]) ? "p" : m[5] ? "f" : "";
    s += c ? `<span class="c-${c}">${limpo(m[0])}</span>` : limpo(m[0]);
  }
  return s + limpo(texto.slice(i));
}

/** contexto(): { api, sabe } para completar o código (ver completar.js), ou uma promessa disso. Sem ele não se propõe nada. */
export function editorDeCodigo({
  caminho,
  texto,
  mudar,
  guardar,
  contexto = null,
  arrumar = null,
}) {
  const ext = extDe(caminho) === "cena" ? "json" : extDe(caminho);
  const pre = el("pre", { "aria-hidden": "true" });
  const area = el("textarea", {
    value: texto,
    spellcheck: false,
    autocapitalize: "off",
    autocomplete: "off",
    "aria-label": "Código de " + caminho,
    wrap: "off",
  });
  const numeros = el("div.numeros", { "aria-hidden": "true" });
  const folha = el("div.folha", el("div.dentro-folha", numeros, pre, area));
  const sitio = el("span.fraco");
  const achar = el("input.campo", {
    type: "search",
    placeholder: "Procurar",
    "aria-label": "Procurar no código",
    style: { width: "190px" },
  });
  let pedido = 0;
  let linhas = 0;
  let deFora = false;
  let espera = null;
  const pintar = () => {
    pedido = 0;
    pre.innerHTML = colorir(area.value, ext) + "\n";
    const n = area.value.split("\n").length;
    if (n !== linhas) {
      linhas = n;
      numeros.textContent = Array.from({ length: n }, (_, i) => i + 1).join("\n");
    }
  };
  const onde = () => {
    const a = area.value.slice(0, area.selectionStart).split("\n");
    sitio.textContent = `Linha ${a.length}, coluna ${a.at(-1).length + 1}`;
  };
  const mudou = () => {
    if (!pedido) pedido = requestAnimationFrame(pintar);
    if (!deFora) mudar(area.value);
    onde();
  };
  const meter = (t) => {
    document.execCommand("insertText", false, t);
  };
  /**
   * Troca o texto pelo que veio de fora, como se fosse escrito: o desfazer do browser continua a servir e traz o anterior de volta.
   * Só mexe na parte que mudou. O browser só deixa com o cursor no texto; sem isso (o jogo a correr, outro separador) fica à espera.
   */
  function porEspera() {
    if (espera === null || !area.isConnected || document.activeElement?.tagName === "IFRAME")
      return;
    const t = espera.replace(/\r\n?/g, "\n");
    const v = area.value;
    const tinha = document.activeElement;
    const y = folha.scrollTop;
    espera = null;
    if (t === v) return;
    let a = 0;
    let f = 0;
    while (a < v.length && v[a] === t[a]) a++;
    while (f < v.length - a && f < t.length - a && v[v.length - 1 - f] === t[t.length - 1 - f]) f++;
    const { selectionStart: s, selectionEnd: e } = area;
    const salto = t.length - v.length;
    const meio = t.slice(a, t.length - f);
    const certo = (p) => (p <= a ? p : p >= v.length - f ? p + salto : a);
    deFora = true;
    try {
      if (tinha !== area) area.focus({ preventScroll: true });
      area.setSelectionRange(a, v.length - f);
      if (
        !(meio
          ? document.execCommand("insertText", false, meio)
          : document.execCommand("delete")) ||
        area.value !== t
      ) {
        area.value = t;
        pintar();
      }
      area.setSelectionRange(certo(s), certo(e));
    } finally {
      deFora = false;
    }
    if (tinha !== area) tinha?.focus?.({ preventScroll: true });
    folha.scrollTop = y;
  }
  // ---------- completar ----------
  const lista = el("div.completar", { role: "listbox", "aria-label": "Sugestões", hidden: true });
  const explica = el("div.explica", { hidden: true });
  let propostas = null;
  let qual = 0;
  let largura = 0;
  let pedidas = 0;
  const fecharLista = () => {
    propostas = null;
    pedidas++;
    lista.hidden = explica.hidden = true;
    area.removeAttribute("aria-activedescendant");
  };
  function marcar(i) {
    const n = propostas.itens.length;
    qual = (i + n) % n;
    [...lista.children].forEach((l, k) => l.setAttribute("aria-selected", String(k === qual)));
    lista.children[qual].scrollIntoView({ block: "nearest" });
    area.setAttribute("aria-activedescendant", "proposta" + qual);
    const x = propostas.itens[qual];
    explica.hidden = !x.doc && !x.args;
    explica.replaceChildren(el("b", x.nome + x.args), x.doc && el("p", x.doc));
    const r = lista.getBoundingClientRect();
    const dir = innerWidth - r.right - 12 >= 220;
    explica.style.left = (dir ? r.right + 4 : Math.max(8, r.left - 324)) + "px";
    explica.style.top = r.top + "px";
  }
  async function propor(pedido = false) {
    if (!contexto || !/^m?js$/.test(ext)) return;
    const eu = ++pedidas;
    const c = await contexto(); // da primeira vez lê-se o motor: entretanto pode ter-se escrito mais
    if (
      eu !== pedidas ||
      document.activeElement !== area ||
      area.selectionStart !== area.selectionEnd
    )
      return;
    const pos = area.selectionStart;
    const r = sugerir({ texto: area.value, pos, pedido, ...c });
    if (!r.itens.length) return fecharLista();
    propostas = { ...r, pos, texto: area.value };
    lista.replaceChildren(
      ...r.itens.slice(0, 60).map((x, i) =>
        el(
          "div.proposta",
          {
            id: "proposta" + i,
            role: "option",
            class: "f-" + x.forma,
            onpointerdown: (e) => {
              e.preventDefault();
              aceitar(i);
            },
          },
          el(
            "span.letra",
            { "aria-hidden": "true" },
            { f: "ƒ", p: "•", k: "k", v: "x", t: "“", n: "◇" }[x.forma],
          ),
          el("span.nome", x.nome),
          el("span.args", x.args),
        ),
      ),
    );
    propostas.itens = r.itens.slice(0, 60);
    lista.hidden = false;
    largura ||= (() => {
      const m = el(
        "span",
        { style: { position: "absolute", visibility: "hidden", "white-space": "pre" } },
        "0".repeat(100),
      );
      pre.after(m);
      const l = m.getBoundingClientRect().width / 100;
      m.remove();
      return l;
    })();
    const antes = area.value.slice(0, r.de).split("\n");
    const f = area.getBoundingClientRect();
    const x = f.left + 62 + antes.at(-1).replaceAll("\t", "  ").length * largura;
    const y = f.top + 8 + antes.length * 20;
    const h = Math.min(lista.scrollHeight + 2, 262);
    lista.style.left = Math.max(8, Math.min(x - 28, innerWidth - 330)) + "px";
    lista.style.top = (y + h + 6 > innerHeight ? y - 20 - h - 4 : y + 2) + "px";
    marcar(0);
  }
  function aceitar(i = qual) {
    const x = propostas.itens[i];
    const { de, pos } = propostas;
    fecharLista();
    area.setSelectionRange(de, pos);
    // uma função fica com os parênteses e o cursor lá dentro, se ainda não os tiver
    const v = area.value;
    const chama = x.forma === "f" && !x.insere && !/^\s*\(/.test(v.slice(pos));
    const texto = x.insere ?? x.nome + (chama ? "()" : "");
    aceite = true;
    try {
      document.execCommand("insertText", false, texto + (x.depois ?? ""));
    } finally {
      aceite = false;
    }
    const p = de + texto.length - (chama && x.args !== "()" ? 1 : 0);
    area.setSelectionRange(p, p);
    onde();
    if (chama && x.args !== "()") propor();
  }
  let aceite = false;
  area.addEventListener("input", (e) => {
    if (deFora || aceite) return;
    const c = area.value[area.selectionStart - 1];
    if (
      /^(insertText|insertCompositionText|deleteContentBackward)$/.test(e.inputType) &&
      (propostas || (e.inputType !== "deleteContentBackward" && /[\w$."'`/]/.test(c ?? "")))
    )
      propor();
    else fecharLista();
  });
  area.addEventListener("blur", fecharLista);
  area.addEventListener("pointerdown", fecharLista);
  folha.addEventListener("scroll", fecharLista);
  area.addEventListener("keydown", (e) => {
    if (e.key === " " && e.ctrlKey) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return void propor(true);
    }
    if (!propostas) return;
    if (propostas.texto !== area.value || propostas.pos !== area.selectionStart) {
      if (!/^(ArrowUp|ArrowDown|Enter|Tab|Escape)$/.test(e.key)) return;
      fecharLista();
      return;
    }
    if (e.key === "ArrowDown") marcar(qual + 1);
    else if (e.key === "ArrowUp") marcar(qual - 1);
    else if (e.key === "PageDown") marcar(Math.min(propostas.itens.length - 1, qual + 8));
    else if (e.key === "PageUp") marcar(Math.max(0, qual - 8));
    else if (e.key === "Escape") fecharLista();
    else if ((e.key === "Enter" || e.key === "Tab") && !e.ctrlKey && !e.shiftKey) aceitar();
    else {
      if (/^(ArrowLeft|ArrowRight|Home|End)$/.test(e.key)) fecharLista();
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
  });
  area.addEventListener("focus", porEspera);
  area.addEventListener("input", mudou);
  area.addEventListener("keyup", onde);
  area.addEventListener("click", onde);
  area.addEventListener("keydown", (e) => {
    const { selectionStart: a, selectionEnd: b, value: v } = area;
    if (e.key === "Tab") {
      e.preventDefault();
      const ini = v.lastIndexOf("\n", a - 1) + 1;
      if (a === b && !e.shiftKey) return meter("  ");
      const bloco = v.slice(ini, b);
      const novo = e.shiftKey ? bloco.replace(/^ {1,2}|^\t/gm, "") : bloco.replace(/^/gm, "  ");
      area.setSelectionRange(ini, b);
      meter(novo);
      area.setSelectionRange(ini, ini + novo.length);
    } else if (e.key === "Enter" && !e.ctrlKey) {
      e.preventDefault();
      const l = v.slice(v.lastIndexOf("\n", a - 1) + 1, a);
      const ind = l.match(/^\s*/)[0];
      const abre = /[{([]\s*$/.test(l);
      const fecha = abre && /^[})\]]/.test(v.slice(b));
      meter("\n" + ind + (abre ? "  " : ""));
      if (fecha) {
        const p = area.selectionStart;
        meter("\n" + ind);
        area.setSelectionRange(p, p);
      }
    } else if (
      (e.ctrlKey && e.code === "Slash") ||
      (e.ctrlKey && e.shiftKey && e.code === "Digit7")
    ) {
      e.preventDefault();
      const ini = v.lastIndexOf("\n", a - 1) + 1;
      const c = ext === "toml" ? "# " : "// ";
      const bloco = v.slice(ini, b);
      const todas = bloco.split("\n").every((l) => !l.trim() || l.trimStart().startsWith(c.trim()));
      const novo = bloco
        .split("\n")
        .map((l) =>
          !l.trim()
            ? l
            : todas
              ? l.replace(new RegExp("^(\\s*)" + c.trim() + " ?"), "$1")
              : l.replace(/^(\s*)/, "$1" + c),
        )
        .join("\n");
      area.setSelectionRange(ini, b);
      meter(novo);
      area.setSelectionRange(ini, ini + novo.length);
    } else if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "f") {
      e.preventDefault();
      e.stopPropagation();
      const s = v.slice(a, b);
      if (s && !s.includes("\n")) achar.value = s;
      achar.focus();
      achar.select();
    } else if (e.key === "Escape") area.blur();
    // o que é do texto não chega aos atalhos da cena
    if ((e.ctrlKey && /^[zyacvxd]$/i.test(e.key)) || (!e.ctrlKey && !/^F\d/.test(e.key)))
      e.stopPropagation();
  });
  const irPara = (linha, col = 1) => {
    const p =
      area.value
        .split("\n")
        .slice(0, linha - 1)
        .join("\n").length +
      (linha > 1 ? 1 : 0) +
      col -
      1;
    area.focus();
    area.setSelectionRange(p, p);
    folha.scrollTop = Math.max(0, (linha - 8) * 20);
    onde();
  };
  const seguinte = (tras) => {
    const q = achar.value.toLowerCase();
    const v = area.value.toLowerCase();
    if (!q) return;
    let i = tras ? v.lastIndexOf(q, area.selectionStart - 1) : v.indexOf(q, area.selectionEnd);
    if (i < 0) i = tras ? v.lastIndexOf(q) : v.indexOf(q);
    if (i < 0) {
      sitio.textContent = "Não encontrei";
      return;
    }
    area.setSelectionRange(i, i + q.length);
    const l = v.slice(0, i).split("\n").length;
    folha.scrollTop = Math.max(0, (l - 8) * 20);
    onde();
  };
  achar.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") {
      e.preventDefault();
      seguinte(e.shiftKey);
    }
    if (e.key === "Escape") area.focus();
  });
  // o texto novo entra como se fosse escrito: Ctrl+Z desfaz
  const arruma =
    arrumar && /^m?js$/.test(ext)
      ? async () => {
          const antes = area.value;
          const linha = antes.slice(0, area.selectionStart).split("\n").length;
          const novo = await arrumar(antes);
          if (novo === null || novo === antes || area.value !== antes) return;
          area.focus();
          area.select();
          document.execCommand("insertText", false, novo);
          irPara(Math.min(linha, novo.split("\n").length));
        }
      : null;
  if (arruma)
    area.addEventListener("keydown", (e) => {
      if (e.shiftKey && e.altKey && e.code === "KeyF") {
        e.preventDefault();
        e.stopPropagation();
        arruma();
      }
    });
  const no = el(
    "div.codigo",
    el(
      "div.barra",
      el("span.cresce", caminho),
      sitio,
      achar,
      arruma &&
        botao("Arrumar", arruma, {
          icone: "linha",
          dica: "Indenta e põe uma instrução por linha, sem mudar o que o código faz (Shift+Alt+F)",
        }),
      botao("Guardar", guardar, { icone: "guardar", dica: "Guardar (Ctrl+S)" }),
    ),
    folha,
    lista,
    explica,
  );
  pintar();
  onde();
  return {
    el: no,
    irPara,
    focar: () => area.focus(),
    por(t) {
      espera = t;
      porEspera();
    },
    porEspera,
  };
}
