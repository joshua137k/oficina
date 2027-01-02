// Painel «Medir e diagnosticar»: CPU/GPU/memória, gasto por nó, orçamento, teste de fugas e verificador de cenas.
// Com o jogo a correr mede-se o jogo (guiões e física incluídos); parado, mede-se a vista do editor.
import { api, botao, el, icone, lembrar, puxador, tenta } from "./base.js";
import { E, doc, dizer, quando } from "./estado.js";

const casas = (v, n) =>
  v.toLocaleString("pt-PT", { minimumFractionDigits: n, maximumFractionDigits: n });
const mb = (b) => (Number.isFinite(b) ? casas(b / 1048576, 1) + " MB" : "n/d");
const ms = (v) => (Number.isFinite(v) ? casas(v, 2) + " ms" : "n/d");
const num = (v) => (Number.isFinite(v) ? Math.round(v).toLocaleString("pt-PT") : "0");

/** correr: { jogar(), guardarTudo() } */
export function painelMedir(acoes, correr) {
  let aberta = false;
  let aba = "desempenho";
  let temporizador = 0;
  let ultimoFugas = null;
  let ultimoVer = null;
  let aCorrerFugas = false;
  let aVerificar = false;
  const altura = () => lembrar.ler("medir", 240);
  const corpo = el("div.medir-corpo");
  const caixa = el("section.fundo.medir", {
    hidden: true,
    "aria-label": "Medir e diagnosticar",
    style: { height: altura() + "px" },
  });
  const puxa = puxador(
    "h",
    () => caixa.offsetHeight,
    (h, d) => {
      const n = Math.max(140, Math.min(innerHeight - 260, h - d));
      lembrar.por("medir", n);
      caixa.style.height = n + "px";
    },
  );
  puxa.hidden = true;

  const btD = botao("Desempenho", () => ir("desempenho"), { icone: "medir" });
  const btF = botao("Fugas", () => ir("fugas"), { icone: "recarregar" });
  const btV = botao("Verificar cenas", () => ir("verificar"), { icone: "visto" });
  for (const b of [btD, btF, btV]) b.setAttribute("role", "tab");

  caixa.append(
    el(
      "div.cabeca",
      el("div.valor", { role: "tablist" }, btD, btF, btV),
      el("span.cresce"),
      botao("", () => fechar(), { icone: "fechar", dica: "Fechar" }),
    ),
    corpo,
  );

  function marcarAbas() {
    btD.setAttribute("aria-selected", String(aba === "desempenho"));
    btF.setAttribute("aria-selected", String(aba === "fugas"));
    btV.setAttribute("aria-selected", String(aba === "verificar"));
  }

  function abrir(qual = "desempenho") {
    E.ia?.fechar?.();
    aberta = true;
    aba = qual;
    caixa.hidden = puxa.hidden = false;
    marcarAbas();
    if (qual === "desempenho") atualizarDesempenho();
    else if (qual === "fugas") desenharFugas();
    else {
      desenharVerificar();
      if (!ultimoVer && !aVerificar) correrVerificar();
    }
    clearInterval(temporizador);
    temporizador = setInterval(() => {
      if (aberta && aba === "desempenho" && (E.corre || (doc() && E.vista))) atualizarDesempenho();
    }, 1000);
  }

  function fechar() {
    aberta = false;
    caixa.hidden = puxa.hidden = true;
    clearInterval(temporizador);
  }

  function alternar(qual = "desempenho") {
    if (aberta && aba === qual) fechar();
    else abrir(qual);
  }

  function ir(qual) {
    aba = qual;
    marcarAbas();
    if (qual === "desempenho") atualizarDesempenho();
    else if (qual === "fugas") desenharFugas();
    else {
      desenharVerificar();
      if (!ultimoVer && !aVerificar) correrVerificar();
    }
  }

  const cartao = (rotulo, valor, detalhe = "", mal = false) =>
    el(
      "div.medir-cartao",
      { class: mal ? "mal" : "" },
      el("small", rotulo),
      el("strong", valor),
      detalhe && el("small", detalhe),
    );

  /** O nó da cena aberta com este caminho («Raiz/Casa/Porta»). */
  function noDe(caminho) {
    let n = doc()?.raiz;
    for (const parte of String(caminho).split("/").slice(1)) {
      n = (n?.filhos ?? []).find((x) => x.nome === parte);
      if (!n) return null;
    }
    return n ?? null;
  }
  const COLUNAS = [
    ["ms", "CPU", "Tempo do código deste nó e dos filhos, num fotograma a 60 por segundo"],
    ["msProprio", "CPU só dele", "Tempo do código deste nó, sem os filhos"],
    ["triangulos", "Triângulos", "Com os filhos, sem sombras"],
    ["triangulosProprios", "Só dele", "Triângulos deste nó, sem os filhos"],
    ["objetos", "Objetos", "Objetos visíveis, com os filhos"],
    [
      "chamadas",
      "Chamadas",
      "Sem sombras. Uma chamada dividida por vários nós conta a cada um a sua parte",
    ],
  ];
  let ordem = "triangulos";
  let aMedir = false;
  let ultima = null;
  let origem = null;

  const atualizarDesempenho = tenta(async () => {
    if (!aberta || aba !== "desempenho" || aMedir) return;
    const jogo = E.corre ?? null;
    if (!jogo && (!doc() || !E.vista)) {
      corpo.replaceChildren(el("p.fraco", "Abre uma cena ou corre o jogo para medir."));
      return;
    }
    aMedir = true;
    let s;
    try {
      s = await (jogo ? jogo.medir() : E.vista.diagnostico());
    } catch (e) {
      // o jogo ainda está a abrir, ou parou a meio da pergunta
      if (jogo) {
        if (E.corre === jogo && aberta && aba === "desempenho")
          corpo.replaceChildren(el("p.fraco", "À espera do jogo…"));
        return;
      }
      throw e;
    } finally {
      aMedir = false;
    }
    if (!aberta || aba !== "desempenho" || (E.corre ?? null) !== jogo) return;
    if (!s) {
      corpo.replaceChildren(
        el(
          "p.fraco",
          "Este jogo não usa cenas, ou o motor dele é antigo e não sabe medir-se. Atualiza o motor em Projeto.",
        ),
      );
      return;
    }
    if (origem !== (jogo?.f ?? "vista")) {
      origem = jogo?.f ?? "vista";
      if (jogo && ordem === "triangulos") ordem = "ms";
      else if (!jogo && ordem.startsWith("ms")) ordem = "triangulos";
    }
    ultima = { s, jogo: !!jogo };
    desenharDesempenho();
  });

  function desenharDesempenho() {
    const { s, jogo } = ultima;
    const o = E.orcamento;
    const malTri = s.triangulos > o.triangulos;
    const malCham = s.chamadas > o.chamadas;
    const memMb = (s.memoriaGpu ?? 0) / 1048576;
    const malMem = o.memoriaMb && memMb > o.memoriaMb;
    const malCpu = o.msCpu && s.msCpu > o.msCpu;
    const topo = el(
      "div.medir-linha",
      el("strong", jogo ? "O jogo a correr" : "A vista do editor"),
      el(
        "span.fraco",
        jogo ? "Com guiões e física." : "Sem guiões. Corre o jogo para o medir a ele.",
      ),
      !jogo &&
        E.p?.tipo !== "app" &&
        botao("Correr e medir", () => correr.jogar(), { icone: "jogar", classe: "cheio" }),
      el("span.cresce"),
      el(
        "span.fraco",
        `Orçamento: ${num(o.triangulos)} triângulos, ${num(o.chamadas)} chamadas${o.memoriaMb ? `, ${o.memoriaMb} MB` : ""}${o.msCpu ? `, ${o.msCpu.toLocaleString("pt-PT")} ms de CPU` : ""}.`,
      ),
      botao("Orçamento…", () => acoes.definicoes(), { icone: "definicoes", classe: "cheio" }),
    );
    const passou = (mal, texto) => (mal ? "ACIMA DO ORÇAMENTO · " : "") + texto;
    const cartoes = el(
      "div.medir-cartoes",
      cartao(
        "CPU / fotograma",
        ms(s.msCpu),
        passou(
          malCpu,
          `5% piores ${ms(s.msCpuPiores5)} · máx ${ms(s.msCpuMaximo)} · física ${ms(s.msFisica)} · ${Math.round(s.fps || 0)} fps`,
        ),
        malCpu,
      ),
      cartao(
        "GPU / fotograma",
        ms(s.msGpu),
        Number.isFinite(s.msGpu) ? "tempo na placa gráfica" : "a medir, ou este browser não o diz",
      ),
      cartao(
        "Chamadas",
        num(s.chamadas),
        passou(malCham, `limite ${num(o.chamadas)} · ${num(s.instancias)} instâncias`),
        malCham,
      ),
      cartao(
        "Triângulos",
        num(s.triangulos),
        passou(malTri, `imagem ${num(s.trianguloImagem)} · sombras ${num(s.trianguloSombra)}`),
        malTri,
      ),
      cartao(
        "Memória na placa",
        mb(s.memoriaGpu),
        passou(
          malMem,
          `${num(s.texturas)} texturas · ${num(s.malhas)} malhas · ${num(s.programas)} shaders`,
        ),
        malMem,
      ),
      cartao(
        "Memória do JavaScript",
        mb(s.memoriaJs),
        `${s.nos ? num(s.nos) + " nós · " : ""}${num(s.cortados)} cortados · ${num(s.tapados)} tapados`,
      ),
    );
    if (!s.porNo) {
      trocar(
        topo,
        cartoes,
        el(
          "p.fraco",
          "O motor deste projeto é antigo e não diz quanto gasta cada nó. Atualiza-o em Projeto.",
        ),
      );
      return;
    }
    const linhas = [...s.porNo].sort((a, b) => b[ordem] - a[ordem]);
    const valor = (r, k) =>
      k.startsWith("ms")
        ? casas(r[k], 3)
        : k === "chamadas"
          ? r[k].toLocaleString("pt-PT")
          : num(r[k]);
    const tabela = linhas.length
      ? el(
          "table.medir-tabela",
          el(
            "thead",
            el(
              "tr",
              el("th", "Nó"),
              el("th", "Tipo"),
              COLUNAS.map(([k, nome, dica]) =>
                el(
                  "th.direita",
                  { "aria-sort": ordem === k ? "descending" : "none" },
                  el(
                    "button.medir-ordem",
                    {
                      type: "button",
                      title: dica + ". Carrega para ordenar.",
                      "data-foco": "o:" + k,
                      onclick: () => {
                        ordem = k;
                        desenharDesempenho();
                      },
                    },
                    nome + (ordem === k ? " ▾" : ""),
                  ),
                ),
              ),
            ),
          ),
          el(
            "tbody",
            linhas.map((r) => {
              const alvo = r.id ? { _id: r.id } : r.gerado ? null : noDe(r.caminho);
              return el(
                "tr",
                el(
                  "td",
                  { title: r.caminho },
                  alvo
                    ? el(
                        "button.medir-no",
                        {
                          type: "button",
                          title: "Escolher este nó",
                          "data-foco": "n:" + r.caminho,
                          onclick: () => {
                            acoes.escolher([alvo._id]);
                            if (!E.corre) E.vista?.focar(alvo._id);
                          },
                        },
                        r.nome,
                      )
                    : r.nome,
                ),
                el("td", null, String(r.tipo)),
                COLUNAS.map(([k]) => el("td.direita", valor(r, k))),
              );
            }),
          ),
        )
      : el("p.fraco", "Nenhum nó gasta nada que se veja nesta cena.");
    const partesLinha = s.partes
      ? el(
          "div.medir-linha",
          el("strong", "Por parte:"),
          el(
            "span.fraco",
            `lógica ${ms(s.partes.logica)} · física ${ms(s.partes.fisica)} · níveis ${ms(s.partes.niveis)} · tapados ${ms(s.partes.tapados)} · sombras ${ms(s.partes.sombras)} · lotes ${ms(s.partes.lotes)} · acabamento ${ms(s.partes.acabamento)}`,
          ),
        )
      : null;
    const avisosLinha =
      s.avisos?.length > 0
        ? el(
            "div.medir-linha",
            el("strong", "Avisos:"),
            el("span.fraco", s.avisos.join(" · ")),
          )
        : null;
    const materiaisLinha =
      s.porMaterial?.length > 0
        ? el(
            "div.medir-linha",
            el("strong", "Materiais mais pesados:"),
            el(
              "span.fraco",
              s.porMaterial
                .slice(0, 6)
                .map((m) => `${m.nome} (${num(m.triangulos)} tri, ${num(m.chamadas)} ch)`)
                .join(" · "),
            ),
          )
        : null;
    trocar(
      topo,
      cartoes,
      ...[partesLinha, avisosLinha, materiaisLinha].filter(Boolean),
      el("strong", "Gasto por nó"),
      tabela,
    );
  }
  /** Troca o conteúdo sem perder o lugar nem o foco do teclado: isto refaz-se a cada segundo. */
  function trocar(...partes) {
    const foco = corpo.contains(document.activeElement)
      ? (document.activeElement.dataset.foco ?? document.activeElement.innerText)
      : null;
    const y = corpo.scrollTop;
    corpo.replaceChildren(...partes);
    corpo.scrollTop = y;
    if (foco)
      [...corpo.querySelectorAll("button")]
        .find((b) => (b.dataset.foco ?? b.innerText) === foco)
        ?.focus({ preventScroll: true });
  }

  let vezesFugas = 5;
  const correrFugas = tenta(async () => {
    const cena = doc()?.ficheiro ?? E.principal;
    if (!cena) throw new Error("abre primeiro uma cena para testar fugas");
    aCorrerFugas = true;
    desenharFugas();
    try {
      await correr.guardarTudo();
      ultimoFugas = await api("fugas", { id: E.p.id, cena, vezes: vezesFugas });
    } finally {
      aCorrerFugas = false;
      if (aberta && aba === "fugas") desenharFugas();
    }
  });

  function desenharFugas() {
    const campo = el("input.campo", {
      type: "number",
      min: 3,
      max: 30,
      value: vezesFugas,
      style: { width: "68px" },
      "aria-label": "Número de trocas",
      onchange: () => {
        vezesFugas = Math.max(3, Math.min(30, Math.round(+campo.value || 5)));
        campo.value = vezesFugas;
      },
    });
    const barra = el(
      "div.medir-linha",
      el("span", "Entrar e sair da cena"),
      campo,
      el("span", "vezes:"),
      botao(aCorrerFugas ? "A testar…" : "Testar fugas", correrFugas, {
        icone: "recarregar",
        classe: "forte",
        desligado: aCorrerFugas || !(doc() || E.principal),
      }),
      el(
        "span.fraco",
        "Guarda, e corre o jogo à parte, com os guiões, sem janela e sem mexer no save.",
      ),
    );
    if (!ultimoFugas) {
      corpo.replaceChildren(
        barra,
        el(
          "p.fraco",
          { role: "status" },
          aCorrerFugas
            ? "A entrar e a sair da cena. Demora uns segundos."
            : "Ainda não correste o teste nesta sessão.",
        ),
      );
      return;
    }
    const r = ultimoFugas;
    const v = (c, x) => (c.bytes ? mb(x) : num(x));
    const dif = (c) => {
      const d = c.depois - c.antes;
      return (d > 0 ? "+" : "") + (c.bytes ? casas(d / 1048576, 2) + " MB" : num(d));
    };
    const mas = r.contas.filter((c) => c.fuga);
    const estado = el(
      "p",
      { class: r.ok ? "medir-ok" : "medir-mal", role: "status" },
      r.ok
        ? `Sem fugas em ${r.vezes} trocas de cena.`
        : `Atenção: sobe a cada troca de cena: ${mas.map((c) => c.nome[0].toLowerCase() + c.nome.slice(1)).join(", ")}.`,
    );
    const tabela = el(
      "table.medir-tabela",
      el(
        "thead",
        el(
          "tr",
          el("th", "O que fica vivo"),
          el("th.direita", "1.ª volta"),
          el("th.direita", "Última"),
          el("th.direita", "Diferença"),
          el("th", "Resultado"),
        ),
      ),
      el(
        "tbody",
        [...mas, ...r.contas.filter((c) => !c.fuga)].map((c) =>
          el(
            "tr",
            { title: c.voltas.map((x) => v(c, x)).join(" → ") },
            el("td", c.nome),
            el("td.direita", v(c, c.antes)),
            el("td.direita", v(c, c.depois)),
            el("td.direita", dif(c)),
            el("td", { class: c.fuga ? "medir-mal" : "medir-ok" }, c.fuga ? "Fuga" : "Certo"),
          ),
        ),
      ),
    );
    corpo.replaceChildren(
      barra,
      estado,
      el(
        "span.fraco",
        `Cena: ${r.cena}. A primeira volta enche o que se guarda de propósito, por isso não conta.`,
      ),
      r.erros.length
        ? el(
            "p.medir-mal",
            `Erros na consola durante o teste: ${r.erros.join(" | ").slice(0, 600)}`,
          )
        : "",
      tabela,
    );
  }

  const correrVerificar = tenta(async () => {
    if (!E.p) return;
    aVerificar = true;
    desenharVerificar();
    try {
      ultimoVer = await api("verificar", { id: E.p.id });
    } finally {
      aVerificar = false;
      if (aberta && aba === "verificar") desenharVerificar();
    }
  });

  async function irParaProblema(item) {
    if (!item.cena) return;
    if (E.ficheiros.some((f) => f.caminho === item.cena)) await acoes.abrir(item.cena);
    if (item.no && doc()?.ficheiro === item.cena) {
      const n = noDe(item.no);
      if (n?._id) acoes.escolher([n._id]);
    }
  }

  function desenharVerificar() {
    const barra = el(
      "div.medir-linha",
      botao(aVerificar ? "A verificar…" : "Verificar cenas", correrVerificar, {
        icone: "visto",
        classe: "forte",
        desligado: aVerificar,
      }),
      el(
        "span.fraco",
        "Todas as cenas: tipos, propriedades dos nós e dos guiões, sinais e métodos das ligações, nomes repetidos e ficheiros em falta.",
      ),
    );
    if (!ultimoVer) {
      corpo.replaceChildren(
        barra,
        el("p.fraco", "Carrega em «Verificar cenas» para inspecionar o projeto."),
      );
      return;
    }
    const r = ultimoVer;
    const estado = el(
      "p",
      { class: r.ok ? (r.avisos.length ? "medir-aviso" : "medir-ok") : "medir-mal" },
      r.resumo,
    );
    const itens = [...r.erros, ...r.avisos];
    const lista = itens.length
      ? el(
          "table.medir-tabela",
          el(
            "thead",
            el("tr", el("th", "Tipo"), el("th", "Cena"), el("th", "Nó"), el("th", "Problema")),
          ),
          el(
            "tbody",
            itens.map((it) =>
              el(
                "tr",
                el(
                  "td",
                  { class: it.severidade === "erro" ? "medir-mal" : "medir-aviso" },
                  it.severidade === "erro" ? "Erro" : "Aviso",
                ),
                el(
                  "td",
                  el(
                    "button.medir-no",
                    {
                      type: "button",
                      title: "Abrir a cena e escolher o nó",
                      onclick: () => irParaProblema(it),
                    },
                    it.cena,
                  ),
                ),
                el("td", it.no || "—"),
                el("td", it.mensagem),
              ),
            ),
          ),
        )
      : el("p.fraco", "Todas as cenas estão íntegras.");
    const ler = (r.codigo ?? []).length
      ? el(
          "details",
          el("summary", `Código difícil de ler (${r.codigo.length})`),
          el(
            "p.fraco",
            "O jogo corre na mesma. O botão «Arrumar», no editor de código, trata da indentação. Os nomes e os tipos ficam para quem escreve.",
          ),
          el(
            "table.medir-tabela",
            el(
              "tbody",
              r.codigo.map((c) =>
                el(
                  "tr",
                  el(
                    "td",
                    el(
                      "button.medir-no",
                      {
                        type: "button",
                        title: "Abrir nesta linha",
                        onclick: () => acoes.abrir(c.ficheiro, c.linha),
                      },
                      c.ficheiro,
                    ),
                  ),
                  el("td", c.mensagem),
                ),
              ),
            ),
          ),
        )
      : null;
    corpo.replaceChildren(...[barra, estado, lista, ler].filter(Boolean));
  }

  quando("doc", () => {
    if (aberta && aba === "desempenho") atualizarDesempenho();
  });
  quando("aba", () => {
    if (aberta && aba === "desempenho") atualizarDesempenho();
  });

  return {
    el: caixa,
    puxa,
    get aberta() {
      return aberta;
    },
    abrir,
    fechar,
    alternar,
    limpar() {
      ultimoFugas = ultimoVer = ultima = origem = null;
      fechar();
    },
  };
}
