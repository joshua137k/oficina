// O primeiro ecrã: os projetos.
import { BASE, api, botao, dialogo, el, icone, perguntar, tenta } from "./base.js";

const NOMES = { jogo: "Jogo com cenas", "jogo-codigo": "Jogo em código", app: "App" };
const FILTROS = [
  ["todos", "Todos"],
  ["jogo", "Jogos"],
  ["app", "Apps"],
  ["simulacao", "Simulações"],
];
export async function ecraProjetos(raiz, abrir) {
  const todos = await api("projetos");
  let categoria = "todos";
  const filtro = el("input.campo", {
    type: "search",
    placeholder: "Procurar projetos",
    "aria-label": "Procurar projetos",
    oninput: () => desenhar(),
  });
  const barraFiltros = el(
    "div.filtros-proj",
    { role: "tablist", "aria-label": "Filtrar projetos" },
    ...FILTROS.map(([chave, rotulo]) => {
      const b = el(
        "button.pilula-proj",
        {
          type: "button",
          role: "tab",
          "aria-selected": String(chave === categoria),
          onclick: () => {
            categoria = chave;
            for (const filho of barraFiltros.children)
              filho.setAttribute("aria-selected", String(filho.dataset.cat === categoria));
            desenhar();
          },
        },
        rotulo,
      );
      b.dataset.cat = chave;
      return b;
    }),
  );
  const lista = el("div.rolar");
  const tipoDe = (p) => (p.simulacao ? "Simulação" : (NOMES[p.tipo] ?? p.tipo));
  const cabeNaCategoria = (p) => {
    if (categoria === "todos") return true;
    if (categoria === "simulacao") return !!p.simulacao;
    if (categoria === "app") return p.tipo === "app" && !p.simulacao;
    return p.tipo !== "app" && !p.simulacao;
  };
  const linha = (p) =>
    el(
      "button.linha-projeto",
      { type: "button", onclick: () => abrir(p.id) },
      el(
        "span.figura",
        p.icone
          ? el("img", { src: `${BASE}p/${p.id}/${p.icone}`, alt: "", loading: "lazy" })
          : icone(p.tipo === "app" ? "app" : p.tipo === "jogo" ? "malha" : "guiao"),
      ),
      el("span", { style: { "min-width": 0 } }, el("strong", p.nome), el("small", p.pasta)),
      el("span.etiqueta-proj", tipoDe(p)),
    );
  function desenhar() {
    const q = filtro.value.trim().toLowerCase();
    const l = todos.filter(
      (p) => cabeNaCategoria(p) && (p.nome + p.pasta).toLowerCase().includes(q),
    );
    const meus = l.filter((p) => !p.exemplo);
    const ex = l.filter((p) => p.exemplo);
    lista.replaceChildren(
      ...(meus.length ? [el("div.grelha-projetos", ...meus.map(linha))] : []),
      ...(ex.length
        ? [el("h2", "Exemplos e simulações"), el("div.grelha-projetos", ...ex.map(linha))]
        : []),
    );
    if (!l.length) lista.append(el("p.vazio", "Nenhum projeto com esse nome."));
  }
  const novo = tenta(async () => {
    const r = await perguntar(
      "Projeto novo",
      [
        { nome: "nome", rotulo: "Nome", valor: "", obrigatorio: true },
        {
          nome: "tipo",
          rotulo: "O que vais fazer",
          tipo: "opcoes",
          valor: "jogo",
          opcoes: [
            { valor: "jogo", texto: "Jogo 3D", ajuda: "Com cenas e nós 3D, no editor" },
            { valor: "jogo2d", texto: "Jogo 2D", ajuda: "Com cenas e nós 2D, no editor" },
            { valor: "app", texto: "App", ajuda: "HTML, CSS e JavaScript" },
            {
              valor: "app-gestao",
              texto: "App de gestão",
              ajuda: "Lista, ficha, formulários e base de dados",
            },
            { valor: "simulacao", texto: "Simulação", ajuda: "Parâmetros, gráficos, malhas e CSV" },
            { valor: "app-rust", texto: "App com Rust", ajuda: "Para contas pesadas" },
            { valor: "jogo-2d", texto: "Jogo 2D em código", ajuda: "O motor, sem editor de cenas" },
            { valor: "jogo-3d", texto: "Jogo 3D em código", ajuda: "O motor, sem editor de cenas" },
          ],
        },
      ],
      { botao: "Criar" },
    );
    if (r) abrir((await api("criar", r)).id);
  });
  const abrirPasta = tenta(async () => {
    const p = await escolherPasta();
    if (p) abrir((await api("juntar", { pasta: p })).id);
  });
  raiz.replaceChildren(
    el(
      "main.projetos",
      el(
        "header",
        el(
          "div.marca-oficina",
          el("img.logo-oficina", { src: "editor/icone.svg", alt: "", width: 28, height: 28 }),
          el("h1", "Oficina"),
        ),
        filtro,
        botao("Abrir pasta", abrirPasta, { icone: "pasta", classe: "cheio" }),
        botao("Projeto novo", novo, { icone: "mais", classe: "forte" }),
      ),
      barraFiltros,
      lista,
    ),
  );
  document.title = "Oficina";
  desenhar();
}
function escolherPasta() {
  return dialogo("Abrir uma pasta com app.json", (fechar) => {
    const caminho = el("input.campo", {
      "aria-label": "Caminho",
      spellcheck: false,
      onchange: () => ver(caminho.value),
    });
    const lista = el("div", { style: { height: "300px", overflow: "auto" } });
    const ver = tenta(async (em) => {
      const r = await api("pastas", { em });
      caminho.value = r.em;
      const b = (t, i, fn) =>
        el(
          "button.bt",
          {
            type: "button",
            style: { display: "flex", width: "100%", "justify-content": "flex-start" },
            onclick: fn,
          },
          icone(i),
          t,
        );
      lista.replaceChildren(
        r.pai ? b("Subir uma pasta", "repor", () => ver(r.pai)) : "",
        ...(r.pai ? [] : r.discos.map((d) => b(d, "pasta", () => ver(d)))),
        ...r.pastas.map((p) =>
          p.projeto
            ? el(
                "div.valor",
                el(
                  "span.cresce",
                  b(p.nome, "malha", () => ver(r.em + "\\" + p.nome)),
                ),
                botao("Abrir", () => fechar(r.em.replace(/\\$/, "") + "\\" + p.nome), {
                  classe: "forte",
                }),
              )
            : b(p.nome, "pasta", () => ver(r.em.replace(/\\$/, "") + "\\" + p.nome)),
        ),
      );
      abrir.disabled = !r.projeto;
      atual = r.em;
    });
    let atual = "";
    const abrir = botao("Abrir esta pasta", () => fechar(atual), {
      classe: "forte",
      desligado: true,
    });
    ver("");
    return [caminho, lista, el("div.valor", { style: { "justify-content": "flex-end" } }, abrir)];
  });
}
