// O painel da direita: Inspetor (propriedades) e Nó (sinais e grupos).
import { ICONE_DE_TIPO, avisar, botao, dialogo, el, extDe, icone, menuDe, nomeDe, tenta } from "./base.js";
import { E, doc, enderecoDe, infoDe, quando } from "./estado.js";
import { painelEsculpir } from "./esculpir.js";
import { painelPintar } from "./pintar-mapa.js";
import { camposDoTema } from "./tema.js";
import {
  campoDosMateriais,
  camposDoMaterial,
  criarMaterial,
  materiaisDo,
  materialDo,
} from "./material.js";
import { campoDasFormas } from "./formas.js";

const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const curto = (v) => (Number.isFinite(v) ? String(+(+v).toFixed(4)) : "0");
/** Aceita contas simples: 2*3+1 */
function conta(t) {
  t = t.replace(/,/g, ".").trim();
  if (!t || !/^[-+*/().\d\s]+$/.test(t)) return NaN;
  try {
    return Number(Function(`"use strict";return (${t})`)());
  } catch {
    return NaN;
  }
}

// ---------- um campo por tipo de propriedade: { el, por(valor) } ----------
function numero(e, muda, { eixo = null, classe = "" } = {}) {
  const inteiro = e.tipo === "inteiro";
  const c = el("input.campo", {
    type: "text",
    inputMode: "decimal",
    spellcheck: false,
    "aria-label": eixo ?? null,
  });
  let valor = 0;
  const limita = (v) => {
    if (e.min !== undefined) v = Math.max(e.min, v);
    if (e.max !== undefined) v = Math.min(e.max, v);
    return inteiro ? Math.round(v) : +v.toFixed(4);
  };
  const envia = (v) => {
    v = limita(v);
    if (!Number.isFinite(v)) return;
    valor = v;
    c.value = curto(v);
    if (faixa) faixa.value = v;
    muda(v);
  };
  c.addEventListener("change", () => {
    const v = conta(c.value);
    Number.isFinite(v) ? envia(v) : (c.value = curto(valor));
  });
  c.addEventListener("focus", () => c.select());
  c.addEventListener("keydown", (k) => {
    const d = k.key === "ArrowUp" ? 1 : k.key === "ArrowDown" ? -1 : 0;
    if (d) {
      k.preventDefault();
      envia(valor + d * (e.passo ?? 0.1) * (k.shiftKey ? 10 : 1));
    }
    if (k.key === "Enter") {
      c.blur();
      c.focus();
    }
  });
  const caixa = el(
    "span.num",
    { class: classe },
    eixo && el("span.eixo", { "aria-hidden": "true" }, eixo),
    c,
    e.unidade && !eixo && el("span.unidade", e.unidade),
  );
  const faixa =
    !eixo && e.min !== undefined && e.max !== undefined && e.max - e.min <= 2000
      ? el("input", {
          type: "range",
          min: e.min,
          max: e.max,
          step: e.passo ?? "any",
          tabindex: -1,
          "aria-hidden": "true",
          oninput: () => envia(+faixa.value),
        })
      : null;
  const puxar = (alvo) => {
    alvo.classList.add("puxar");
    alvo.title ||= "Arrasta para mudar (Shift: mais fino)";
    alvo.addEventListener("pointerdown", (p) => {
      if (p.button) return;
      p.preventDefault();
      let x = p.clientX;
      let v = valor;
      alvo.setPointerCapture(p.pointerId);
      const m = (q) => {
        v += (q.clientX - x) * (e.passo ?? 0.1) * (q.shiftKey ? 0.05 : 0.4);
        x = q.clientX;
        envia(v);
      };
      alvo.addEventListener("pointermove", m);
      alvo.addEventListener(
        "lostpointercapture",
        () => alvo.removeEventListener("pointermove", m),
        { once: true },
      );
    });
  };
  if (eixo) puxar(caixa.firstChild);
  return {
    el: faixa
      ? el("div.valor", faixa, el("span", { style: { width: "74px", display: "flex" } }, caixa))
      : caixa,
    puxar,
    entrada: c,
    por(v) {
      valor = +v || 0;
      if (document.activeElement !== c) c.value = curto(valor);
      if (faixa) faixa.value = valor;
    },
  };
}
const FABRICA = {
  numero: (e, muda) => numero(e, muda),
  inteiro: (e, muda) => numero(e, muda),
  vetor(e, muda) {
    let v = [...e.valor];
    const nomes = ["x", "y", "z", "w"];
    const cs = v.map((_, i) =>
      numero(
        { ...e, tipo: "numero" },
        (n) => {
          v = [...v];
          v[i] = n;
          muda([...v]);
        },
        { eixo: e.eixos?.[i] ?? nomes[i].toUpperCase(), classe: e.eixos ? "" : nomes[i] },
      ),
    );
    return {
      el: el(
        "div.valor",
        cs.map((c) => c.el),
      ),
      por(n) {
        v = [...n];
        cs.forEach((c, i) => c.por(n[i]));
      },
      alta: true,
    };
  },
  texto(e, muda, ctx) {
    if (e.rotulo === "Osso" && ctx?.no && E.vista?.ossos) {
      const dlId = "ossos-" + Math.random().toString(36).slice(2, 7);
      const dl = el("datalist", { id: dlId });
      const c = el("input.campo", {
        list: dlId,
        placeholder: "Escolher osso…",
        spellcheck: false,
        oninput: () => muda(c.value),
      });
      const carregarOssos = async () => {
        const d = doc();
        const atual = ctx.no();
        if (!d || !atual) return;
        const pai = d.paiDe(atual._id);
        const mod =
          infoDe(pai ?? atual).tipo === "Modelo"
            ? pai
            : (pai?.filhos ?? []).find((f) => infoDe(f).tipo === "Modelo");
        if (!mod) return;
        const lista = await E.vista.ossos(mod._id).catch(() => []);
        dl.replaceChildren(...(lista ?? []).map((nome) => el("option", { value: nome })));
      };
      carregarOssos();
      return {
        el: el("div.valor", c, dl),
        entrada: c,
        por(v) {
          if (document.activeElement !== c) c.value = v ?? "";
        },
      };
    }
    const c = el(e.linhas ? "textarea.campo" : "input.campo", {
      spellcheck: false,
      oninput: () => muda(c.value),
    });
    return {
      el: c,
      entrada: c,
      por(v) {
        if (document.activeElement !== c) c.value = v ?? "";
      },
      alta: !!e.linhas,
    };
  },
  sim(e, muda) {
    const c = el("input", { type: "checkbox", onchange: () => muda(c.checked) });
    return {
      el: el("div.valor", c),
      entrada: c,
      por(v) {
        c.checked = !!v;
      },
    };
  },
  cor(e, muda) {
    const c = el("input", {
      type: "color",
      "aria-label": "Escolher cor",
      oninput: () => {
        t.value = c.value;
        muda(c.value);
      },
    });
    const t = el("input.campo", {
      spellcheck: false,
      maxLength: 7,
      onchange: () => {
        let v = t.value.trim();
        if (v[0] !== "#") v = "#" + v;
        if (/^#[0-9a-f]{3}$/i.test(v)) v = "#" + [...v.slice(1)].map((x) => x + x).join("");
        if (/^#[0-9a-f]{6}$/i.test(v)) {
          c.value = v;
          muda(v.toLowerCase());
        } else t.value = c.value;
      },
    });
    return {
      el: el("div.valor", c, t),
      entrada: t,
      por(v) {
        c.value = v;
        if (document.activeElement !== t) t.value = v;
      },
    };
  },
  opcao(e, muda) {
    const c = el(
      "select.campo",
      { onchange: () => muda(c.value) },
      e.opcoes.map((o) => el("option", { value: o }, o || "(nenhum)")),
    );
    const cantos = [
      "cima-esquerda",
      "cima",
      "cima-direita",
      "esquerda",
      "centro",
      "direita",
      "baixo-esquerda",
      "baixo",
      "baixo-direita",
    ];
    if (cantos.every((k) => e.opcoes.includes(k))) {
      const botoes = cantos.map((k) =>
        el("button.ponto-ancora", {
          type: "button",
          title: k,
          "aria-label": "Prender a " + k,
          onclick: () => muda(k),
        }),
      );
      const grelha = el("div.grelha-ancora", { role: "group", "aria-label": "Ancoragem" }, ...botoes);
      return {
        el: el("div.campo-ancora", grelha, c),
        entrada: c,
        por(v) {
          c.value = v;
          botoes.forEach((b, i) => b.setAttribute("aria-pressed", String(cantos[i] === v)));
        },
      };
    }
    return {
      el: c,
      entrada: c,
      por(v) {
        c.value = v;
      },
    };
  },
  recurso(e, muda, { abrir }) {
    const aceita = (e.aceita ?? "").split(",").filter(Boolean);
    const serve = (f) => (!aceita.length || aceita.includes(extDe(f))) && f.endsWith(e.acaba ?? "");
    const t = el("span");
    const b = el(
      "button.bt.cheio",
      {
        type: "button",
        onclick: () => {
          const l = E.ficheiros.filter(
            (f) => !f.pasta && serve(f.caminho) && !/^(projeto|app|package)\.json$/.test(f.caminho),
          );
          menuDe(
            b,
            [
              { texto: "Nenhum", icone: "fechar", fn: () => muda("") },
              "-",
              ...l.slice(0, 200).map((f) => ({
                texto: f.caminho,
                icone: iconeDoFicheiro(f.caminho),
                fn: () => muda(f.caminho),
              })),
              !l.length && {
                texto: `Não há ficheiros ${e.acaba ?? "." + aceita.join(", .")} no projeto`,
                desligado: true,
              },
            ],
            { largura: 340 },
          );
        },
      },
      icone("ficheiro"),
      t,
    );
    let valor = "";
    const bAbrir = botao("", () => abrir(valor), { icone: "fora", dica: "Abrir este ficheiro" });
    const r = el("div.recurso", b, bAbrir);
    r.addEventListener("dragover", (ev) => {
      if (ev.dataTransfer.types.includes("application/x-oficina")) {
        ev.preventDefault();
        r.classList.add("dentro");
      }
    });
    r.addEventListener("dragleave", () => r.classList.remove("dentro"));
    r.addEventListener("drop", (ev) => {
      ev.preventDefault();
      r.classList.remove("dentro");
      const f = ev.dataTransfer.getData("application/x-oficina");
      if (f && serve(f)) muda(f);
    });
    return {
      el: r,
      entrada: b,
      por(v) {
        valor = v ?? "";
        t.textContent = valor ? nomeDe(valor) : "Nenhum";
        b.title = valor || "Escolhe um ficheiro, ou arrasta um para aqui";
        bAbrir.hidden = !valor;
      },
    };
  },
  no(e, muda, { no }) {
    const t = el("span");
    const b = el(
      "button.bt.cheio",
      {
        type: "button",
        onclick: tenta(async () => {
          const id = await escolherNo("Escolhe um nó", no());
          if (id === "nenhum") muda("");
          else if (id) muda(doc().caminho(no()._id, id));
        }),
      },
      icone("no3d"),
      t,
    );
    return {
      el: el("div.recurso", b),
      entrada: b,
      por(v) {
        t.textContent = v ? nomeDe(v) : "Nenhum";
        b.title = v || "";
      },
    };
  },
  animacao(e, muda, { no }) {
    const c = el("select.campo", { onchange: () => muda(c.value) });
    let valor = "";
    const encher = (l) =>
      c.replaceChildren(
        el("option", { value: "" }, e.de === "eu" ? "Nenhuma" : "Automática"),
        ...[...new Set([...l, valor].filter(Boolean))].map((a) =>
          el("option", { value: a, selected: a === valor }, a),
        ),
      );
    const ler = async () => {
      const n = no();
      if (e.de === "eu")
        return encher(Object.keys(n.props?.animacoes ?? infoDe(n).props.animacoes ?? {}));
      const alvo = e.de === "filho" ? (n.filhos ?? []).find((f) => infoDe(f).tipo === "Modelo") : n;
      const f = alvo && (alvo.props?.ficheiro ?? infoDe(alvo).props.ficheiro);
      encher(f && E.vista ? await E.vista.animacoes(f) : []);
    };
    return {
      el: c,
      entrada: c,
      por(v) {
        valor = v ?? "";
        encher([]);
        ler();
      },
    };
  },
};
FABRICA.animacoes = (e, muda, { no }) => {
  const b = botao("", () => E.linha?.abrir(no()._id), {
    icone: "animador",
    classe: "cheio cresce",
  });
  const t = el("span");
  b.classList.remove("so");
  b.removeAttribute("aria-label");
  b.append(t);
  return {
    el: el("div.valor", b),
    entrada: b,
    por(v) {
      const n = Object.keys(v ?? {}).length;
      t.textContent = n === 1 ? "1, na linha do tempo" : `${n}, na linha do tempo`;
      b.title = "Abrir a linha do tempo";
    },
  };
};
FABRICA.grafo = (e, muda, { no }) => {
  const abrir = botao("Abrir o quadro", () => E.estados?.abrir(no()._id), {
    icone: "estados",
    classe: "cheio cresce",
  });
  const quantos = el("span.fraco");
  return {
    el: el("div.valor", abrir, quantos),
    entrada: abrir,
    por({ camadas = [] } = {}) {
      const soma = camadas.reduce((total, { estados }) => total + Object.keys(estados).length, 0);
      quantos.textContent = soma === 1 ? "1 estado" : `${soma} estados`;
    },
  };
};
FABRICA.eventosAnimacao = (e, muda, { no, acoes }) => {
  const abrir = botao("Editar nas Poses", () => acoes.poses(no()._id), {
    icone: "animador",
    classe: "cheio cresce",
  });
  const quantos = el("span.fraco");
  return {
    el: el("div.valor", abrir, quantos),
    entrada: abrir,
    por(v = {}) {
      const total = Object.values(v ?? {}).reduce(
        (s, l) => s + (Array.isArray(l) ? l.length : 0),
        0,
      );
      quantos.textContent = total === 0 ? "Nenhum" : total === 1 ? "1 evento" : `${total} eventos`;
    },
  };
};
// as animações de um Sprite escrevem-se em JSON; só passam para o nó quando estão certas
FABRICA.quadros = (e, muda) => {
  const caixa = el("textarea.campo", {
    spellcheck: false,
    rows: 4,
    onchange: async () => {
      let valor;
      try {
        valor = JSON.parse(caixa.value || "{}");
      } catch {
        return avisar("Isto não é JSON.", "erro");
      }
      const regras = new URL("./motor/cena/sprite-animacoes.js", document.baseURI);
      const erro = (await import(regras)).erroNasAnimacoesDoSprite(valor);
      if (erro) return avisar(erro, "erro");
      muda(valor);
    },
  });
  return {
    el: caixa,
    entrada: caixa,
    alta: true,
    por(v) {
      if (document.activeElement !== caixa) caixa.value = JSON.stringify(v ?? {}, null, 1);
    },
  };
};
FABRICA.materiais = campoDosMateriais;
FABRICA.formas = (e, muda, ctx) => campoDasFormas(e, muda, { ...ctx, campo: campoDe });
/** O campo para um tipo de propriedade: { el, por(valor), entrada? }. */
export const campoDe = (e, muda, ctx = {}) => (FABRICA[e.tipo] ?? FABRICA.texto)(e, muda, ctx);
export const iconeDoFicheiro = (c) => {
  const x = extDe(c);
  return x === "cena"
    ? "cena"
    : /^(js|mjs|rs|glsl|css|html|json|toml|md|txt)$/.test(x)
      ? "guiao"
      : /^(png|jpe?g|webp|svg|gif|ico|hdr)$/.test(x)
        ? "imagem"
        : /^(glb|gltf)$/.test(x)
          ? "malha"
          : /^(mp3|ogg|wav|m4a)$/.test(x)
            ? "som"
            : "ficheiro";
};

/** Deixa escolher um nó da cena. Devolve o id, "nenhum" ou null. */
export function escolherNo(titulo, menos = null, serve = () => true, nenhum = true) {
  return dialogo(
    titulo,
    (fechar) => {
      const l = el("div.arvore");
      (function ver(n, nivel) {
        if (n !== menos)
          l.append(
            el(
              "button.bt",
              {
                type: "button",
                style: {
                  display: "flex",
                  width: "100%",
                  "justify-content": "flex-start",
                  "padding-left": 8 + nivel * 16 + "px",
                },
                disabled: !serve(n),
                onclick: () => fechar(n._id),
              },
              icone(ICONE_DE_TIPO[infoDe(n).tipo] ?? "no3d"),
              n.nome,
            ),
          );
        n.filhos?.forEach((f) => ver(f, nivel + 1));
      })(doc().raiz, 0);
      return l;
    },
    {
      pe: (fechar) => [
        nenhum && botao("Nenhum", () => fechar("nenhum"), { classe: "cheio" }),
        botao("Cancelar", () => fechar(), { classe: "cheio" }),
      ],
    },
  );
}

export const legivel = (n) => {
  const t = n.replace(/([a-z])([A-Z0-9])/g, "$1 $2").toLowerCase();
  return t[0].toUpperCase() + t.slice(1);
};
function linhaDe(nome, e, muda, repor, ctx, ids = [], prop = nome) {
  const f = campoDe(e, muda, ctx);
  const id = "p-" + nome;
  const r = el(
    "button.repor",
    {
      type: "button",
      title: "Voltar ao valor de origem",
      "aria-label": "Repor " + nome,
      onclick: repor,
    },
    icone("repor"),
  );
  if (f.entrada) f.entrada.id = id;
  const rot = el(
    f.entrada ? "label" : "div.rotulo",
    { htmlFor: f.entrada ? id : undefined, title: [e.dica, nome].filter(Boolean).join("\n") },
    el("span", e.rotulo ?? legivel(nome)),
    r,
  );
  // com a linha do tempo aberta, cada propriedade tem um losango que põe uma chave no instante atual
  const c = el("button.por-chave", {
    type: "button",
    hidden: true,
    onclick: (ev) => {
      ev.preventDefault();
      E.linha.chave(ids.map((x) => ({ id: x, prop })));
    },
  });
  let cheia = null;
  const verChave = () => {
    const L = E.linha;
    const ha = !!L?.aberta && ids.length > 0 && ids.every((x) => L.serve(x, e));
    c.hidden = !ha;
    const v = ha && ids.every((x) => L.temChave(x, prop));
    if (v !== cheia) {
      cheia = v;
      c.replaceChildren(icone(v ? "chave-cheia" : "chave"));
      c.title = v
        ? "Já há uma chave neste instante. Carrega para a mudar"
        : "Pôr uma chave neste instante";
      c.setAttribute("aria-label", c.title + ": " + nome);
    }
  };
  rot.append(c);
  if (f.puxar) f.puxar(rot.firstChild);
  const linha = el("div.prop", { class: f.alta ? "alta" : "" }, rot, f.el);
  return {
    el: linha,
    por(v, omissao) {
      verChave();
      f.por(v);
      const m = !igual(v, omissao);
      linha.classList.toggle("mudada", m);
      r.hidden = !m;
    },
  };
}

export function painelInspetor(acoes) {
  const corpo = el("div.rolar");
  const abaI = botao("Inspetor", () => ver("inspetor"));
  const abaN = botao("Sinais e grupos", () => ver("no"));
  for (const b of [abaI, abaN]) b.setAttribute("role", "tab");
  let qual = "inspetor";
  let chave = "";
  let linhas = [];
  let fechados = new Set(["Desempenho"]);
  const ver = (q) => {
    qual = q;
    chave = "";
    desenhar();
  };

  function montarGerado(sel) {
    linhas = [];
    const d = doc();
    const pai = d?.no(sel.paiId);
    const gn = sel.no;
    const fmt = (v) =>
      Array.isArray(v)
        ? v.map((x) => (typeof x === "number" ? +x.toFixed(3) : x)).join(", ")
        : String(v);
    const itens = [
      ...(gn.pos
        ? [
            ["Posição", fmt(gn.pos)],
            ["Rotação", fmt(gn.rot)],
            ["Escala", fmt(gn.escala)],
          ]
        : []),
      ...Object.entries(gn.props ?? {}).map(([k, v]) => [legivel(k), fmt(v)]),
    ];
    corpo.replaceChildren(
      el(
        "div",
        el("div.quem", icone(ICONE_DE_TIPO[gn.tipo] ?? "no3d"), el("strong", gn.nome)),
        el(
          "p.fraco",
          { style: { padding: "0 12px 8px" } },
          `${gn.tipo} · gerado por «${pai?.nome ?? "?"}» (só leitura). Muda a semente ou o código do gerador para o alterar.`,
        ),
        el(
          "div.valor",
          { style: { padding: "0 12px 10px" } },
          botao("Ir para o gerador", () => acoes.escolher([sel.paiId]), {
            icone: "gerador",
            classe: "cheio",
          }),
          botao("Focar", () => E.vista?.focarGerado(sel.paiId, sel.caminho), {
            icone: "procurar",
            classe: "cheio",
          }),
        ),
      ),
      itens.length
        ? el(
            "details.grupo",
            { open: true },
            el("summary", "Propriedades (só leitura)"),
            el(
              "div.props",
              itens.map(([k, v]) =>
                el("div.prop", el("div.rotulo", el("span", k)), el("span.fraco", v)),
              ),
            ),
          )
        : "",
    );
  }

  function desenhar() {
    abaI.setAttribute("aria-selected", qual === "inspetor");
    abaN.setAttribute("aria-selected", qual === "no");
    const d = doc();
    const n = d?.escolhido;
    if (!n && E.geradoSel) {
      const k = "gerado|" + E.geradoSel.paiId + "|" + E.geradoSel.caminho;
      if (k !== chave) {
        chave = k;
        montarGerado(E.geradoSel);
      }
      return;
    }
    if (!n) {
      chave = "";
      linhas = [];
      corpo.replaceChildren(
        el(
          "p.vazio",
          d
            ? "Escolhe um nó na cena para o editar."
            : "Aqui aparecem as propriedades do nó escolhido.",
        ),
      );
      return;
    }
    const gen = E.gerados.get(n._id);
    const i = infoDe(n);
    const k = [
      qual,
      d.escolhidos.join(),
      i.tipo,
      !!i.T,
      i.guiao,
      !!i.G,
      Object.keys(i.G?.props ?? {}).join(),
      n.cena,
      qual === "no" ? JSON.stringify([n.ligacoes, n.grupos]) : "",
      emFila(n),
      "tema" in i.props ? (n.props?.tema ?? i.props.tema) : "",
      materiaisDo(n, i).join(),
      gen?.estado ?? "",
      gen?.filhos?.length ?? 0,
    ].join("|");
    if (k !== chave) {
      chave = k;
      const topo = corpo.scrollTop;
      qual === "no" ? montarNo(n, i) : montar(n, i);
      corpo.scrollTop = topo;
    }
    for (const l of linhas) l();
  }
  /** O nó de interface está dentro de um contentor, que é quem lhe dá o lugar? */
  const emFila = (n) => {
    for (let r = doc().paiDe(n._id); r; r = doc().paiDe(r._id)) {
      const T = infoDe(r).T;
      if (T?.interface) return !!T.fluem;
    }
    return false;
  };
  function montar(n, i) {
    linhas = [];
    const d = doc();
    const ids = [...d.escolhidos];
    const outros = ids.length - 1;
    const nome = el("input.campo", {
      value: n.nome,
      "aria-label": "Nome do nó",
      spellcheck: false,
      disabled: !!n.deDentro,
      onchange: () => acoes.nome(n._id, nome.value.trim().replace(/[\\/]/g, "")),
    });
    linhas.push(() => {
      const a = d.no(n._id);
      if (a && document.activeElement !== nome) nome.value = a.nome;
    });
    const cab = el(
      "div",
      el("div.quem", icone(ICONE_DE_TIPO[i.tipo] ?? "no3d"), nome),
      el(
        "p.fraco",
        { style: { padding: "0 12px 8px" } },
        outros
          ? `E mais ${outros} ${outros === 1 ? "nó" : "nós"}: o que mudares aqui muda em todos.`
          : `${i.tipo ?? "Nó"}${n.cena ? ", da cena " + n.cena : ""}. ${i.T?.descricao ?? ""}`,
      ),
      n.deDentro &&
        el(
          "p.fraco.de-dentro",
          `Vem de ${n.copia.cena}. O que mudares aqui só muda em «${n.copia.nome}».`,
        ),
    );
    // Nota da IA / humano sempre visível no topo do Inspetor
    if (!outros && (!i.T || i.T.props?.nota)) {
      const caixaNota = el("div.nota-no");
      const campoNota = el("textarea.campo.nota-campo", {
        rows: 2,
        placeholder: "Nota do nó (o que a IA ou tu fizeste aqui)…",
        "aria-label": "Nota do nó",
        disabled: !!n.deDentro,
        oninput: () => {
          campoNota.style.height = "auto";
          campoNota.style.height = Math.min(140, Math.max(40, campoNota.scrollHeight)) + "px";
          caixaNota.classList.toggle("tem-nota", !!campoNota.value.trim());
        },
        onchange: () => {
          const val = campoNota.value.trim();
          acoes.mudarProp(ids, "nota", val, () => d.definir(ids, "nota", val || undefined, ""));
        },
      });
      linhas.push(() => {
        const a = d.no(n._id);
        if (!a) return;
        const val = a.props?.nota ?? "";
        if (document.activeElement !== campoNota) {
          campoNota.value = val;
          campoNota.style.height = "auto";
          campoNota.style.height = val ? Math.min(140, Math.max(44, campoNota.scrollHeight)) + "px" : "38px";
        }
        caixaNota.classList.toggle("tem-nota", !!val.trim());
      });
      caixaNota.append(
        el("div.nota-cab", el("span", "Nota"), el("span.fraco", "Explicação IA / humano")),
        campoNota,
      );
      cab.append(caixaNota);
    }
    // Régua rápida quando dois nós espaciais estão escolhidos
    if (outros === 1) {
      const b = d.no(ids[1]);
      const p1 = n.props?.pos ?? i.props?.pos;
      const p2 = b?.props?.pos ?? infoDe(b)?.props?.pos;
      if (Array.isArray(p1) && Array.isArray(p2)) {
        const dx = (p2[0] ?? 0) - (p1[0] ?? 0);
        const dy = (p2[1] ?? 0) - (p1[1] ?? 0);
        const dz = (p2[2] ?? 0) - (p1[2] ?? 0);
        const dist = Math.hypot(dx, dy, dz);
        cab.append(
          el(
            "p.fraco",
            { style: { padding: "0 12px 8px" }, title: "Distância entre as posições locais dos dois nós" },
            `Régua: ${dist.toFixed(2)} m (Δ ${dx.toFixed(2)}, ${dy.toFixed(2)}, ${dz.toFixed(2)})`,
          ),
        );
      }
    }
    // Ouvir o ficheiro de som selecionado diretamente no Inspetor
    if (!outros && i.tipo === "Som") {
      const arq = n.props?.ficheiro;
      if (arq) {
        let tocando = null;
        const btSom = el(
          "button.bt",
          {
            type: "button",
            style: { margin: "0 12px 8px" },
            onclick: () => {
              if (tocando) {
                tocando.pause();
                tocando = null;
                btSom.textContent = "Ouvir som";
                return;
              }
              const a = new Audio(enderecoDe(arq));
              a.volume = Math.max(0, Math.min(1, n.props?.volume ?? 1));
              a.onended = () => {
                if (tocando === a) {
                  tocando = null;
                  btSom.textContent = "Ouvir som";
                }
              };
              a.play().catch(() => {});
              tocando = a;
              btSom.textContent = "Parar som";
            },
          },
          "Ouvir som",
        );
        cab.append(btSom);
      }
    }
    const grupos = new Map();
    const ctx = { no: () => d.no(n._id), abrir: acoes.abrir };
    const tem = ids.map((id) => infoDe(d.no(id)));
    const fila = i.T?.interface && emFila(n);
    // com um material partilhado, o que é do material muda-se no ficheiro
    const partilhado = materialDo(n, i);
    const doFicheiro = partilhado
      ? new Set(Object.keys(E.tipos.material).filter((k) => k !== "cor"))
      : null;
    let corDaPeca = false;
    for (const [p, e] of Object.entries(i.T?.props ?? {})) {
      if (p === "nota") continue;
      if (doFicheiro?.has(p)) continue;
      if (
        i.T.interface &&
        (fila ? p === "canto" || p === "desvio" : e.grupo === "Dentro de um contentor")
      )
        continue; // ali não faz nada
      if (outros && !tem.every((t) => t.T?.props[p]?.tipo === e.tipo)) continue;
      const om = () => infoDe(d.no(n._id)).props[p];
      const l = linhaDe(
        p,
        e,
        (v) => acoes.mudarProp(ids, p, v, () => d.definir(ids, p, v, om())),
        () => d.definir(ids, p, undefined, om(), false),
        ctx,
        ids,
      );
      linhas.push(() => {
        const a = d.no(n._id);
        if (!a) return;
        l.por(a._aoVivo?.[p] ?? E.linha?.valor(n._id, p) ?? a.props?.[p] ?? om(), om());
        // so e menos: { outra propriedade: [valores] }. O que não faz nada agora não se mostra
        const v = (k) => a.props?.[k] ?? infoDe(a).props[k];
        l.el.hidden =
          (!!e.so && Object.entries(e.so).some(([k, q]) => !q.includes(v(k)))) ||
          (!!e.menos && Object.entries(e.menos).some(([k, q]) => q.includes(v(k)))) ||
          (p === "cor" && !!partilhado && !corDaPeca);
      });
      const g = e.grupo ?? "Geral";
      grupos.set(g, [...(grupos.get(g) ?? []), l.el]);
    }
    // na interface, primeiro o que é próprio do tipo e só depois o que todos têm
    if (i.T?.interface)
      for (const g of ["Lugar", "Dentro de um contentor", "Aspeto", "Entrar e sair"])
        if (grupos.has(g)) {
          const v = grupos.get(g);
          grupos.delete(g);
          grupos.set(g, v);
        }
    const abrirGrupo = (g, els) =>
      el(
        "details.grupo",
        {
          open: g === "Desempenho" && n.props?.juntarNoJogo ? true : !fechados.has(g),
          ontoggle: (ev) => (ev.target.open ? fechados.delete(g) : fechados.add(g)),
        },
        el("summary", g),
        el("div.props", els),
      );
    if (i.T?.prontos) {
      const g = Object.values(i.T.props)
        .map((e) => e.grupo)
        .find((x) => x !== "Lugar" && x !== "Desempenho");
      grupos.get(g)?.unshift(
        el(
          "div.prop",
          el("span"),
          botao(
            "Efeitos prontos",
            (ev) =>
              menuDe(
                ev.currentTarget,
                Object.entries(i.T.prontos).map(([texto, valores]) => ({
                  texto,
                  icone: ICONE_DE_TIPO[i.tipo],
                  fn: () => acoes.porPronto(ids, texto, valores),
                })),
              ),
            {
              icone: ICONE_DE_TIPO[i.tipo],
              classe: "cheio",
              dica: "Começar por um efeito já feito. Ctrl+Z desfaz.",
            },
          ),
        ),
      );
    }
    if ("material" in (i.props ?? {}) && E.tipos?.material && !partilhado)
      grupos.get("Material")?.unshift(
        el(
          "div.prop",
          el("span"),
          botao("Partilhar este material", () => criarMaterial(ids, { ...i.props, ...n.props }), {
            icone: "mais",
            classe: "cheio",
            dica: "Faz um ficheiro com este aspeto, para o usar em várias peças. Mudas num sítio e mudam todas.",
          }),
        ),
      );
    if (i.tipo === "Modelo" && !outros)
      grupos.get("Modelo")?.push(
        el(
          "div.prop",
          el("span"),
          E.p.temMovimentos &&
            botao("Movimentos", () => acoes.movimentos(n._id), {
              icone: "personagem",
              classe: "cheio",
              dica: "Procurar movimentos prontos e vê-los neste modelo",
            }),
          botao("Editar poses", () => acoes.poses(n._id), {
            icone: "osso",
            classe: "cheio",
            dica: "Mudar uma animação à mão, osso a osso, ou fazer uma nova",
          }),
        ),
      );
    if ((i.T?.gerador || "semente" in (i.T?.props ?? {})) && !outros) {
      const gen = E.gerados.get(n._id);
      const grupoG = grupos.get("Gerador") ?? (grupos.set("Gerador", []), grupos.get("Gerador"));
      grupoG.push(
        el(
          "div.prop",
          el("span"),
          el(
            "div.valor",
            botao("Outra semente", () => acoes.outraSemente(n._id), {
              icone: "gerador",
              classe: "cheio",
              dica: "Sortear outra semente e voltar a gerar",
            }),
            i.T?.gerador &&
              botao("Regerar", () => acoes.regerar(n._id), {
                icone: "recarregar",
                classe: "cheio",
                dica: "Voltar a gerar com a mesma semente",
              }),
          ),
        ),
      );
      if (gen?.estado === "aGerar") grupoG.push(el("p.fraco", "A gerar…"));
      else if (gen?.estado === "erro")
        grupoG.push(
          el("p", { style: { color: "var(--erro)" } }, "Erro ao gerar: " + (gen.erro || "")),
        );
      else if (gen?.filhos?.length)
        grupoG.push(
          el(
            "p.fraco",
            `${gen.filhos.length} ${gen.filhos.length === 1 ? "nó gerado" : "nós gerados"} (só leitura na árvore).`,
          ),
        );
    }
    corpo.replaceChildren(
      cab,
      outros ? "" : (painelEsculpir(n, i, { linhaDe, abrirGrupo }) ?? ""),
      outros ? "" : (painelPintar(n, i, { abrirGrupo }) ?? ""),
      ...[...grupos].map(([g, els]) => abrirGrupo(g, els)),
      camposDoMaterial(n, i, {
        linhaDe,
        acoes,
        abrirGrupo,
        aoLer: (m) => {
          if (corDaPeca !== !!m.corDaPeca) {
            corDaPeca = !!m.corDaPeca;
            for (const l of linhas) l();
          }
        },
      }) ?? "",
      outros ? "" : (camposDoTema(n, i, { linhaDe, acoes, abrirGrupo }) ?? ""),
      outros ? "" : abrirGrupo("Guião", guiao(n, i, ctx)),
    );
  }
  function guiao(n, i, ctx) {
    const d = doc();
    if (!i.guiao)
      return [
        el("p.fraco", "Um guião dá comportamento a este nó."),
        el(
          "div.valor",
          botao("Criar guião", () => acoes.criarGuiao(n._id), { icone: "mais", classe: "cheio" }),
          botao(
            "Usar um que já existe",
            (e) => {
              const l = E.ficheiros.filter(
                (f) =>
                  f.caminho.startsWith("guioes/") &&
                  f.caminho.endsWith(".js") &&
                  f.guiao !== false,
              );
              menuDe(
                e.currentTarget,
                l.length
                  ? l.map((f) => ({
                      texto: f.caminho,
                      icone: "guiao",
                      fn: () => acoes.porGuiao(n._id, f.caminho),
                    }))
                  : [{ texto: "Ainda não há guiões", desligado: true }],
              );
            },
            { classe: "cheio" },
          ),
        ),
      ];
    const saida = [
      el(
        "div.valor",
        botao(nomeDe(i.guiao), () => acoes.abrir(i.guiao), {
          icone: "guiao",
          classe: "cheio cresce",
          dica: "Abrir " + i.guiao,
        }),
        i.guiaoSeu &&
          botao("", () => acoes.porGuiao(n._id, null), {
            icone: "fechar",
            dica: "Tirar o guião deste nó",
          }),
      ),
    ];
    if (i.G?.erro) saida.push(el("p", { style: { color: "var(--erro)" } }, i.G.erro));
    for (const [p, e] of Object.entries(i.G?.props ?? {})) {
      const om = () => infoDe(d.no(n._id)).guiaoProps[p];
      const poe = (v, junta) =>
        d.mudar(
          "Mudar " + p,
          () => {
            const a = d.no(n._id);
            const g = { ...a.guiao, props: { ...a.guiao?.props } };
            if (v === undefined || igual(v, om())) delete g.props[p];
            else g.props[p] = v;
            if (!Object.keys(g.props).length) delete g.props;
            if (Object.keys(g).length) a.guiao = g;
            else delete a.guiao;
          },
          junta ? "g" + p + n._id : null,
        );
      const l = linhaDe(
        p,
        e,
        (v) => acoes.mudarProp([n._id], "guiao:" + p, v, () => poe(v, true)),
        () => poe(undefined, false),
        ctx,
        [n._id],
        "guiao:" + p,
      );
      linhas.push(() => {
        const a = d.no(n._id);
        if (a) l.por(E.linha?.valor(n._id, "guiao:" + p) ?? a.guiao?.props?.[p] ?? om(), om());
      });
      saida.push(l.el);
    }
    return saida;
  }
  function montarNo(n, i) {
    linhas = [];
    const d = doc();
    const sinais = i.sinais.map((s) =>
      el(
        "div.sinal",
        el(
          "div.linha",
          icone("sinal"),
          el("span.cresce", null, String(s)),
          botao("Ligar", () => acoes.ligar(n._id, s), { classe: "cheio" }),
        ),
        (n.ligacoes ?? [])
          .filter((l) => l.sinal === s)
          .map((l) =>
            el(
              "div.linha.ligado",
              el(
                "span.cresce",
                `${d.seguir(n._id, l.para) ? "" : "(não existe) "}${l.para}: ${l.metodo}()`,
              ),
              botao(
                "",
                () =>
                  d.mudar("Desligar sinal", () => {
                    const a = d.no(n._id);
                    a.ligacoes = a.ligacoes.filter((x) => !igual(x, l));
                    if (!a.ligacoes.length) delete a.ligacoes;
                  }),
                { icone: "fechar", dica: "Desligar" },
              ),
            ),
          ),
      ),
    );
    const novo = el("input.campo", {
      placeholder: "Nome do grupo",
      "aria-label": "Nome do grupo novo",
    });
    const poe = (g) =>
      d.mudar("Mudar grupos", () => {
        const a = d.no(n._id);
        g.length ? (a.grupos = g) : delete a.grupos;
      });
    const juntar = () => {
      const v = novo.value.trim();
      if (v && !(n.grupos ?? []).includes(v)) poe([...(n.grupos ?? []), v]);
    };
    novo.addEventListener("keydown", (e) => {
      if (e.key === "Enter") juntar();
    });
    corpo.replaceChildren(
      el(
        "details.grupo",
        { open: true },
        el("summary", "Sinais"),
        el("div.lista-sinais", sinais.length ? sinais : el("p.fraco", "Este nó não tem sinais.")),
      ),
      el(
        "details.grupo",
        { open: true },
        el("summary", "Grupos"),
        el(
          "div.lista-sinais",
          (n.grupos ?? []).map((g) =>
            el(
              "div.linha.sinal",
              { style: { display: "flex", "align-items": "center" } },
              el("span.cresce", g),
              botao("", () => poe(n.grupos.filter((x) => x !== g)), {
                icone: "fechar",
                dica: "Tirar deste grupo",
              }),
            ),
          ),
          el(
            "div.valor",
            { style: { "margin-top": "8px" } },
            novo,
            botao("Juntar", juntar, { classe: "cheio" }),
          ),
        ),
      ),
    );
  }
  for (const s of ["doc", "escolha", "aba", "info", "tipos", "lugar", "gerados"])
    quando(s, desenhar);
  quando("aovivo", () => {
    for (const l of linhas) l();
  });
  quando("verNo", () => ver("no"));
  desenhar();
  return {
    el: el(
      "section.doca",
      { "aria-label": "Inspetor" },
      el("div.cabeca", { role: "tablist" }, abaI, abaN),
      corpo,
    ),
  };
}
