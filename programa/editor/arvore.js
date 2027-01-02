// O painel Cena: a árvore de nós.
import { ICONE_DE_TIPO, botao, el, icone, menu, tenta } from "./base.js";
import { partirId } from "./dentro.js";
import { E, doc, dizer, infoDe, quando } from "./estado.js";

export function painelCena(acoes) {
  const filtro = el("input.campo.cresce", {
    type: "search",
    placeholder: "Procurar nós",
    "aria-label": "Procurar nós",
    oninput: () => desenhar(),
  });
  const lista = el("div.arvore", {
    role: "tree",
    tabindex: 0,
    "aria-label": "Nós da cena",
    "aria-multiselectable": "true",
  });
  const rolar = el("div.rolar", lista);
  const bJuntar = botao("", () => acoes.juntarNo(), { icone: "mais", dica: "Juntar nó (Ctrl+A)" });
  const bInstancia = botao("", (e) => acoes.instanciar(e.currentTarget), {
    icone: "cena",
    dica: "Meter outra cena aqui dentro",
  });
  let linhas = [];
  let aNomear = null;
  let ancora = null;
  let aArrastar = null;
  let alvo = null;
  // Só existem na página as linhas à vista. tudo: as que a lista tem, com quem as faz; de, ate: as que estão feitas agora.
  // Uma lista curta fica toda feita. As linhas têm todas a mesma altura (.item no estilo.css).
  const ALTURA = 26;
  const CURTA = 300;
  const FOLGA = 12;
  const cima = el("div", { "aria-hidden": "true" });
  const baixo = el("div", { "aria-hidden": "true" });
  let tudo = [];
  let de = 0;
  let ate = 0;
  const feita = (i) => {
    const l = tudo[i].faz();
    if (tudo.length > CURTA) l.dataset.linha = i;
    return l;
  };
  function pintar(outraVez = false) {
    let a = 0;
    let b = tudo.length;
    if (b > CURTA) {
      const y = rolar.scrollTop - lista.offsetTop + rolar.offsetTop;
      a = Math.max(0, Math.min(b - 1, Math.floor(y / ALTURA) - FOLGA));
      b = Math.min(b, Math.ceil((y + (rolar.clientHeight || 600)) / ALTURA) + FOLGA);
      if (!outraVez && (aArrastar || aNomear !== null)) {
        a = Math.min(a, de);
        b = Math.max(b, ate);
      } // não tira a linha que se está a arrastar ou a escrever
    }
    if (outraVez || a >= ate || b <= de)
      lista.replaceChildren(cima, ...Array.from({ length: b - a }, (_, i) => feita(a + i)), baixo);
    else {
      for (; de < a; de++) cima.nextSibling.remove();
      for (; ate > b; ate--) baixo.previousSibling.remove();
      for (let i = de - 1; i >= a; i--) cima.after(feita(i));
      for (let i = ate; i < b; i++) baixo.before(feita(i));
    }
    de = a;
    ate = b;
    cima.style.height = a * ALTURA + "px";
    baixo.style.height = (tudo.length - b) * ALTURA + "px";
  }
  function mostrar(id) {
    const i = tudo.findIndex((l) => l._id === id);
    if (i < 0) return;
    const y = lista.offsetTop - rolar.offsetTop + 2 + i * ALTURA;
    if (y < rolar.scrollTop) rolar.scrollTop = y;
    else if (y + ALTURA > rolar.scrollTop + rolar.clientHeight)
      rolar.scrollTop = y + ALTURA - rolar.clientHeight;
    pintar();
  }
  let pedida = 0;
  const outraJanela = () => {
    if (tudo.length > CURTA && !pedida)
      pedida = requestAnimationFrame(() => {
        pedida = 0;
        pintar();
      });
  };
  rolar.addEventListener("scroll", outraJanela, { passive: true });
  new ResizeObserver(outraJanela).observe(rolar);

  function desenhar() {
    const d = doc();
    linhas = [];
    tudo = [];
    bJuntar.disabled = bInstancia.disabled = !d;
    if (!d) {
      lista.replaceChildren(el("p.vazio", "Abre uma cena para veres os nós."));
      return;
    }
    const q = filtro.value.trim().toLowerCase();
    const combina = (n) =>
      n.nome.toLowerCase().includes(q) ||
      (n.tipo ?? "").toLowerCase().includes(q) ||
      (n.grupos ?? []).some((g) => g.toLowerCase().includes(q));
    const filhosDe = (n) => (d.estaAberta(n) ? d.filhosDe(n) : (n.filhos ?? []));
    const temGerado = (g) => combina(g) || (g.filhos ?? []).some(temGerado);
    const temDentro = (n) =>
      combina(n) ||
      filhosDe(n).some(temDentro) ||
      (E.gerados.get(n._id)?.filhos ?? []).some(temGerado);
    const sel = new Set(d.escolhidos);
    const umaGerado = (gn, nivel, paiId, paiNome, caminho) => {
      if (q && !temGerado(gn)) return;
      const chave = `g:${paiId}:${caminho}`;
      const temF = gn.filhos?.length > 0;
      const aberto = q || !d.fechados.has(chave);
      const selG = E.geradoSel?.paiId === paiId && E.geradoSel?.caminho === caminho;
      const _gerado = { paiId, caminho, chave, no: gn, temF };
      tudo.push({
        _gerado,
        faz: () => {
          const linha = el(
            "div.item.gerado",
            {
              class: selG ? "sel" : "",
              role: "treeitem",
              "aria-level": nivel + 1,
              "aria-selected": String(selG),
              "aria-expanded": temF ? String(!!aberto) : null,
              draggable: false,
              title: `Gerado por «${paiNome}» (só leitura)`,
              style: { "padding-left": 2 + nivel * 14 + "px" },
            },
            el("span.seta", { class: aberto ? "aberta" : "" }, temF && icone("seta")),
            icone(ICONE_DE_TIPO[gn.tipo] ?? "no3d"),
            el("span.texto", gn.nome),
            el("span.tag-gerado", gn.tipo),
          );
          linha._gerado = _gerado;
          return linha;
        },
      });
      if (temF && aberto)
        for (const f of gn.filhos) umaGerado(f, nivel + 1, paiId, paiNome, caminho + "/" + f.nome);
    };
    const uma = (n, nivel) => {
      if (q && !temDentro(n)) return;
      const gen = E.gerados.get(n._id);
      const filhosG = gen?.filhos ?? [];
      const seus = filhosDe(n);
      const filhos = seus.length > 0 || filhosG.length > 0;
      const aberto = q || !d.fechados.has(n._id);
      const linhaDe = () => {
        const i = infoDe(n);
        const ocultoEditor = E.escondidosEditor.has(n._id);
        const visivel = (n.props?.visivel ?? i.props.visivel) !== false && !ocultoEditor;
        const linha = el(
          "div.item",
          {
            class: `${sel.has(n._id) ? "sel" : ""}${n.deDentro ? " de-dentro" : ""}`,
            role: "treeitem",
            "aria-level": nivel + 1,
            "aria-selected": String(sel.has(n._id)),
            "aria-expanded": filhos ? String(!!aberto) : null,
            draggable: n !== d.raiz && !n.deDentro && aNomear !== n._id,
            title: n.deDentro
              ? `Vem de ${n.copia.cena}. O que mudares só muda em «${n.copia.nome}».`
              : (n.cena ?? i.T?.descricao ?? ""),
            style: { "padding-left": 2 + nivel * 14 + "px" },
          },
          el("span.seta", { class: aberto ? "aberta" : "" }, filhos && icone("seta")),
          icone(ICONE_DE_TIPO[i.tipo] ?? "no3d"),
          aNomear === n._id ? caixaDoNome(n) : el("span.texto", n.nome),
          n.props?.nota &&
            el("span.com-nota", { title: "Nota: " + n.props.nota }, "nota"),
          (n.mudado || (n.mudancas && !d.estaAberta(n))) &&
            el("span.mudado", { title: "Diferente da cena de onde vem" }, "mudado"),
          gen?.estado === "aGerar" &&
            el("span.marca-gerar", { title: "A gerar conteúdo…" }, "a gerar…"),
          gen?.estado === "erro" &&
            el("span.marca-gerar.erro", { title: gen.erro || "Erro ao gerar" }, "erro"),
          n.cena &&
            el(
              "button.marca",
              {
                type: "button",
                tabindex: -1,
                title: "Abrir " + n.cena,
                onclick: () => acoes.abrir(n.cena),
              },
              icone("cena"),
            ),
          i.guiao &&
            el(
              "button.marca",
              {
                type: "button",
                tabindex: -1,
                title: "Abrir " + i.guiao,
                onclick: () => acoes.abrir(i.guiao),
              },
              icone("guiao"),
            ),
          n.ligacoes?.length > 0 &&
            el(
              "button.marca",
              {
                type: "button",
                tabindex: -1,
                title: `${n.ligacoes.length} ligações de sinais`,
                onclick: () => {
                  acoes.escolher([n._id]);
                  dizer("verNo");
                },
              },
              icone("sinal"),
            ),
          (i.T?.espaco || i.T?.interface) &&
            el(
              "button.marca",
              {
                type: "button",
                tabindex: -1,
                title: ocultoEditor ? "Mostrar no editor" : "Esconder só no editor",
                "aria-label": ocultoEditor ? "Mostrar no editor" : "Esconder só no editor",
                onclick: () => {
                  if (E.escondidosEditor.has(n._id)) E.escondidosEditor.delete(n._id);
                  else E.escondidosEditor.add(n._id);
                  E.vista?.esconderEditor([...E.escondidosEditor]);
                  desenhar();
                },
              },
              icone(visivel ? "olho" : "olhofechado"),
            ),
        );
        linha._id = n._id;
        return linha;
      };
      const l = { _id: n._id, faz: linhaDe };
      linhas.push(l);
      tudo.push(l);
      if (filhos && aberto) {
        for (const f of seus) uma(f, nivel + 1);
        for (const gn of filhosG) umaGerado(gn, nivel + 1, n._id, n.nome, gn.nome);
      }
    };
    uma(d.raiz, 0);
    pintar(true);
    if (!linhas.length) lista.append(el("p.vazio", "Nenhum nó com esse nome."));
  }
  function caixaDoNome(n) {
    const c = el("input.campo", { value: n.nome, "aria-label": "Nome do nó", spellcheck: false });
    let feito = false;
    const acabar = (vale) => {
      if (feito) return;
      feito = true;
      aNomear = null;
      const v = c.value.trim().replace(/[\\/]/g, "");
      if (vale && v && v !== n.nome) acoes.nome(n._id, v);
      else desenhar();
      lista.focus();
    };
    c.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") acabar(true);
      if (e.key === "Escape") acabar(false);
    });
    c.addEventListener("blur", () => acabar(true));
    setTimeout(() => {
      c.focus();
      c.select();
    });
    return c;
  }
  const mudarNome = (id) => {
    aNomear = null;
    mostrar(id);
    aNomear = id;
    desenhar();
  };
  const daLinha = (e) => e.target.closest(".item");

  lista.addEventListener("click", (e) => {
    const l = daLinha(e);
    const d = doc();
    if (!l || e.target.closest(".marca, input")) return;
    if (l._gerado) {
      if (e.target.closest(".seta") && l._gerado.temF) {
        d.fechados.has(l._gerado.chave)
          ? d.fechados.delete(l._gerado.chave)
          : d.fechados.add(l._gerado.chave);
        return desenhar();
      }
      return acoes.escolherGerado(l._gerado.paiId, l._gerado.caminho, l._gerado.no);
    }
    if (
      e.target.closest(".seta") &&
      (d.filhosDe(d.no(l._id)).length || E.gerados.get(l._id)?.filhos?.length)
    ) {
      d.fechados.has(l._id) ? d.fechados.delete(l._id) : d.fechados.add(l._id);
      return desenhar();
    }
    let s = [l._id];
    if (e.ctrlKey)
      s = d.escolhidos.includes(l._id)
        ? d.escolhidos.filter((i) => i !== l._id)
        : [...d.escolhidos, l._id];
    else if (e.shiftKey && ancora !== null) {
      const a = linhas.findIndex((x) => x._id === ancora);
      const b = linhas.findIndex((x) => x._id === l._id);
      if (a >= 0) s = linhas.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x._id);
    }
    if (!e.shiftKey) ancora = l._id;
    acoes.escolher(s);
  });
  lista.addEventListener("dblclick", (e) => {
    const l = daLinha(e);
    if (l && !l._gerado && !e.target.closest(".marca, .seta, input"))
      partirId(l._id) ? E.vista?.focar(l._id) : mudarNome(l._id);
    else if (l?._gerado) E.vista?.focarGerado(l._gerado.paiId, l._gerado.caminho);
  });
  lista.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    const l = daLinha(e);
    if (!doc()) return;
    if (l?._gerado)
      return menu(
        [
          {
            texto: "Focar",
            icone: "procurar",
            fn: () => E.vista?.focarGerado(l._gerado.paiId, l._gerado.caminho),
          },
          {
            texto: "Ir para o gerador",
            icone: "gerador",
            fn: () => acoes.escolher([l._gerado.paiId]),
          },
        ],
        e.clientX,
        e.clientY,
      );
    if (l && !doc().escolhidos.includes(l._id)) acoes.escolher([l._id]);
    acoes.menuDoNo(e.clientX, e.clientY);
  });
  lista.addEventListener("keydown", (e) => {
    const d = doc();
    if (!d || e.target !== lista) return;
    const i = linhas.findIndex((l) => l._id === d.escolhidos.at(-1));
    const vai = (k) => {
      const l = linhas[Math.max(0, Math.min(linhas.length - 1, k))];
      if (l) {
        ancora = l._id;
        acoes.escolher([l._id]);
      }
    };
    const n = d.escolhido;
    if (e.key === "ArrowDown") vai(i + 1);
    else if (e.key === "ArrowUp") vai(i - 1);
    else if (e.key === "Home") vai(0);
    else if (e.key === "ArrowRight" && n?.filhos?.length) {
      if (d.fechados.has(n._id)) {
        d.fechados.delete(n._id);
        desenhar();
      } else vai(i + 1);
    } else if (e.key === "ArrowLeft" && n) {
      if (n.filhos?.length && !d.fechados.has(n._id)) {
        d.fechados.add(n._id);
        desenhar();
      } else {
        const pai = d.paiDe(n._id);
        if (pai) acoes.escolher([pai._id]);
      }
    } else if (e.key === "F2" && n && !n.deDentro) mudarNome(n._id);
    else return;
    e.preventDefault();
    e.stopPropagation();
  });

  // arrastar nós (mudar de pai ou de ordem) e largar ficheiros em cima de um nó
  const limpar = () => {
    alvo?.l.classList.remove("antes", "depois", "dentro");
    alvo = null;
  };
  lista.addEventListener("dragstart", (e) => {
    const l = daLinha(e);
    const d = doc();
    if (!l || l._gerado) return e.preventDefault();
    if (!d.escolhidos.includes(l._id)) acoes.escolher([l._id]);
    aArrastar = d.topo().map((t) => t.no._id);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("application/x-oficina-no", aArrastar.join());
  });
  lista.addEventListener("dragend", () => {
    limpar();
    aArrastar = null;
  });
  lista.addEventListener("dragover", (e) => {
    const l = daLinha(e);
    const fich = e.dataTransfer.types.includes("application/x-oficina");
    limpar();
    if (!l || l._gerado || partirId(l._id) || (!aArrastar && !fich)) return;
    const r = l.getBoundingClientRect();
    const y = (e.clientY - r.top) / r.height;
    const sitio =
      fich || l._id === doc().raiz._id
        ? "dentro"
        : y < 0.28
          ? "antes"
          : y > 0.72
            ? "depois"
            : "dentro";
    alvo = { l, sitio };
    l.classList.add(sitio);
    e.preventDefault();
  });
  lista.addEventListener("dragleave", (e) => {
    if (!lista.contains(e.relatedTarget)) limpar();
  });
  lista.addEventListener(
    "drop",
    tenta(async (e) => {
      const a = alvo;
      const d = doc();
      const f = e.dataTransfer.getData("application/x-oficina");
      limpar();
      if (!a) return;
      e.preventDefault();
      if (f) return acoes.largarNoNo(f, a.l._id);
      const { no, pai } = d.achar(a.l._id);
      const destino = a.sitio === "dentro" ? no : pai;
      const indice =
        a.sitio === "dentro" ? null : pai.filhos.indexOf(no) + (a.sitio === "depois" ? 1 : 0);
      acoes.moverNos(aArrastar, destino._id, indice);
    }),
  );

  for (const n of ["doc", "aba", "info", "tipos", "gerados"]) quando(n, desenhar);
  quando("escolha", () => {
    const d = doc();
    if (d)
      for (const id of d.escolhidos)
        for (let pai = d.paiDe(id); pai; pai = d.paiDe(pai._id)) d.fechados.delete(pai._id);
    desenhar();
    if (d?.escolhidos.length) mostrar(d.escolhidos.at(-1));
  });
  desenhar();
  return {
    el: el(
      "section.doca",
      { "aria-label": "Cena" },
      el("div.cabeca", el("h2", "Cena"), filtro, bJuntar, bInstancia),
      rolar,
    ),
    mudarNome,
    focar: () => lista.focus(),
  };
}
