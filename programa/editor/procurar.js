// «Procurar em tudo» (Ctrl+Shift+F ou Ctrl+P): nós, ficheiros e texto, num só sítio. A substituição está em substituir.js.
import { ICONE_DE_TIPO, api, botao, el, extDe, icone, lembrar } from "./base.js";
import { E } from "./estado.js";
import { iconeDoFicheiro } from "./inspetor.js";

let aberto = null;
let ultimo = "";
/** abrir(caminho, linha, coluna) e verNo(ficheiro, indices, nome) levam ao sítio escolhido. substituir(texto, por, opcoes): pergunta e troca. */
export function procurarEmTudo({ abrir, verNo, substituir, inicio = "" }) {
  if (aberto) return aberto.focar();
  const antes = document.activeElement;
  const op = lembrar.ler("procurar", { igual: false, palavra: false });
  const caixa = el("input.campo.cresce", {
    type: "search",
    value: inicio || ultimo,
    placeholder: "Nome de um nó ou ficheiro, propriedade, texto…",
    "aria-label": "Procurar em tudo",
    role: "combobox",
    "aria-expanded": "true",
    "aria-controls": "achados",
    spellcheck: false,
  });
  const lista = el("div.achados", { id: "achados", role: "listbox", "aria-label": "Resultados" });
  const conta = el("span.fraco", { role: "status" });
  const por = el("input.campo.cresce", {
    type: "text",
    placeholder: "Substituir por…",
    "aria-label": "Substituir por",
    spellcheck: false,
    onkeydown: (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        trocar.click();
      }
    },
  });
  const trocar = botao(
    "Substituir…",
    () => {
      const q = caixa.value;
      if (!q.trim()) return caixa.focus();
      d.close();
      substituir(q, por.value, { ...op });
    },
    { dica: "Mostra o que vai mudar, antes de mudar" },
  );
  const opcao = (nome, texto, dica) =>
    el(
      "label.opcao-procurar",
      { title: dica },
      el("input", {
        type: "checkbox",
        checked: op[nome],
        onchange: (e) => {
          op[nome] = e.target.checked;
          lembrar.por("procurar", op);
          correr();
        },
      }),
      texto,
    );
  const d = el(
    "dialog.procurar",
    { "aria-label": "Procurar em tudo" },
    el("div.cabeca", icone("procurar"), caixa),
    el(
      "div.cabeca.opcoes-procurar",
      opcao("igual", "Maiúsculas e acentos", "Só o que está escrito exatamente assim"),
      opcao("palavra", "Palavra inteira", "Não encontra bocados de palavras"),
      el("span.cresce"),
      conta,
    ),
    el("div.cabeca.opcoes-procurar", por, trocar),
    lista,
  );
  let itens = [];
  let qual = 0;
  let vez = 0;
  let relogio = 0;
  const marcar = (i, ver = true) => {
    itens[qual]?.el.setAttribute("aria-selected", "false");
    qual = Math.max(0, Math.min(itens.length - 1, i));
    const x = itens[qual]?.el;
    x?.setAttribute("aria-selected", "true");
    if (x) caixa.setAttribute("aria-activedescendant", x.id);
    else caixa.removeAttribute("aria-activedescendant");
    if (ver) x?.scrollIntoView({ block: "nearest" });
  };
  const ir = (i) => {
    const x = itens[i];
    if (!x) return;
    ultimo = caixa.value;
    d.close();
    x.fn();
  };
  const juntar = (ic, titulo, resto, onde, fn) => {
    const i = itens.length;
    const l = el(
      "div.achado",
      {
        id: "achado" + i,
        role: "option",
        "aria-selected": "false",
        onclick: () => ir(i),
        onpointermove: () => {
          if (qual !== i) marcar(i, false);
        },
      },
      icone(ic),
      el("span.que", titulo),
      resto && el("span.resto", resto),
      el("span.onde", onde),
    );
    itens.push({ el: l, fn });
    lista.append(l);
  };
  // o bocado encontrado, a cheio
  const comMarca = (t, em, n) =>
    em < 0 || em >= t.length
      ? [t]
      : [t.slice(0, em), el("mark", t.slice(em, em + n)), t.slice(em + n)];
  async function correr() {
    clearTimeout(relogio);
    const q = caixa.value.trim();
    const eu = ++vez;
    if (!q) {
      lista.replaceChildren(
        el(
          "p.vazio",
          "Escreve para procurar nos nós de todas as cenas, nos nomes dos ficheiros e no texto dos guiões. O que ainda não guardaste também conta.",
        ),
      );
      itens = [];
      conta.textContent = "";
      return;
    }
    const abertos = Object.fromEntries(
      E.abas
        .filter((a) => a.sujo && (a.doc || typeof a.texto === "string"))
        .map((a) => [a.caminho, a.doc ? a.doc.texto() : a.texto]),
    );
    let r;
    try {
      r = await api("procurar", { id: E.p.id, texto: q, ...op, abertos });
    } catch (e) {
      if (eu === vez) {
        lista.replaceChildren(el("p.vazio", e.message));
        itens = [];
        conta.textContent = "";
      }
      return;
    }
    if (eu !== vez || !d.isConnected) return; // já se escreveu outra coisa
    lista.replaceChildren();
    itens = [];
    const grupo = (nome, l, faz) => {
      if (l.length) {
        lista.append(el("div.grupo-achados", { role: "presentation" }, `${nome} (${l.length})`));
        l.forEach(faz);
      }
    };
    const b = q.toLowerCase();
    const nomes = E.ficheiros
      .filter((f) => !f.pasta && f.caminho.toLowerCase().includes(b))
      .slice(0, 50);
    grupo("Ficheiros", nomes, (f) =>
      juntar(iconeDoFicheiro(f.caminho), f.caminho.split("/").at(-1), null, f.caminho, () =>
        abrir(f.caminho),
      ),
    );
    grupo("Nós", r.nos, (n) =>
      juntar(
        ICONE_DE_TIPO[n.tipo] ?? (extDe(n.tipo) === "cena" ? "cena" : "no3d"),
        n.nome,
        n.onde === "nome" ? n.tipo : `${n.onde}: ${n.valor}`,
        `${n.ficheiro.replace(/^cenas\/|\.cena\.json$/g, "")} › ${n.caminho}`,
        () => verNo(n.ficheiro, n.indices, n.nome),
      ),
    );
    grupo("Texto", r.linhas, (l) =>
      juntar(
        iconeDoFicheiro(l.ficheiro),
        comMarca(l.trecho, l.em, l.n),
        null,
        `${l.ficheiro}:${l.linha}`,
        () => abrir(l.ficheiro, l.linha, l.coluna),
      ),
    );
    conta.textContent = itens.length
      ? `${itens.length} ${itens.length === 1 ? "resultado" : "resultados"}${r.mais ? ", e há mais: escreve mais letras" : ""}`
      : "";
    if (!itens.length) lista.append(el("p.vazio", "Não encontrei nada com «" + q + "»."));
    marcar(0);
  }
  caixa.addEventListener("input", () => {
    clearTimeout(relogio);
    relogio = setTimeout(correr, 120);
  });
  d.addEventListener("keydown", (e) => {
    e.stopPropagation();
    const k = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[e.key];
    if (e.key === "Escape")
      d.close(); // senão o browser só limpa a caixa
    else if (k) marcar(qual + k);
    else if (e.key === "Enter" && e.target === caixa) {
      if (relogio && !itens.length) return;
      ir(qual);
    } else return;
    e.preventDefault();
  });
  d.addEventListener("pointerdown", (e) => {
    if (e.target === d) d.close();
  }); // fora da caixa
  d.addEventListener("close", () => {
    ultimo = caixa.value;
    vez++;
    clearTimeout(relogio);
    d.remove();
    aberto = null;
    if (antes?.isConnected && document.activeElement === document.body)
      antes.focus({ preventScroll: true });
  });
  document.body.append(d);
  d.showModal();
  aberto = {
    focar: () => {
      caixa.focus();
      caixa.select();
    },
  };
  aberto.focar();
  correr();
}
