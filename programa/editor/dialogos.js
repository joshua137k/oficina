// Os diálogos do projeto: juntar nó, ligar sinal, definições, luz e animações. O de exportar está em exportar.js.
import {
  ICONE_DE_TIPO,
  api,
  avisar,
  botao,
  dialogo,
  el,
  icone,
  nomeDe,
  perguntar,
  tenta,
} from "./base.js";
import { E, doc, infoDe, lerFicheiros, saida } from "./estado.js";
import { esperar } from "./trabalhos.js";

export function juntarNo() {
  return dialogo(
    "Juntar nó",
    (fechar) => {
      const q = el("input.campo", {
        type: "search",
        placeholder: "Procurar",
        "aria-label": "Procurar tipo de nó",
      });
      const caixa = el("div.tipos");
      const nota = el("p.fraco", { style: { "min-height": "38px" } });
      let bs = [];
      let i = 0;
      const marcar = (k) => {
        i = Math.max(0, Math.min(bs.length - 1, k));
        bs.forEach((b, j) => b.setAttribute("aria-selected", j === i));
        nota.textContent = bs[i]?._d ?? "Nenhum tipo com esse nome.";
        bs[i]?.scrollIntoView({ block: "nearest" });
      };
      const encher = () => {
        const t = q.value.trim().toLowerCase();
        bs = [];
        caixa.replaceChildren(
          ...Object.entries(E.tipos.grupos).map(([g, ns]) => {
            const l = ns.filter((n) =>
              (n + " " + E.tipos.tipos[n].descricao).toLowerCase().includes(t),
            );
            return l.length
              ? el(
                  "section",
                  el("h3", g),
                  l.map((n) => {
                    const b = el(
                      "button",
                      {
                        type: "button",
                        onclick: () => fechar(n),
                        onmouseenter: () => marcar(bs.indexOf(b)),
                        onfocus: () => marcar(bs.indexOf(b)),
                      },
                      icone(ICONE_DE_TIPO[n] ?? "no3d"),
                      n,
                    );
                    b._d = E.tipos.tipos[n].descricao;
                    bs.push(b);
                    return b;
                  }),
                )
              : "";
          }),
        );
        const e = bs.findIndex((b) => b.textContent.toLowerCase().startsWith(t));
        marcar(t && e > 0 ? e : 0);
      };
      q.addEventListener("input", encher);
      q.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown") marcar(i + 1);
        else if (e.key === "ArrowUp") marcar(i - 1);
        else if (e.key === "Enter") bs[i]?.click();
        else return;
        e.preventDefault();
      });
      encher();
      setTimeout(() => q.focus());
      const temPersonagem =
        E.tipos.tipos.Personagem && E.tipos.tipos.Modelo && E.tipos.tipos.ArvoreDeAnimacao;
      const rapido = temPersonagem
        ? el(
            "button.modelo-rapido",
            { type: "button", onclick: () => fechar("__personagem_completo__") },
            icone("personagem"),
            el(
              "span",
              el("strong", "Personagem completo (estilo Godot)"),
              el(
                "small",
                "Cria Personagem com Modelo, Animador e ArvoreDeAnimacao separados e ligados.",
              ),
            ),
          )
        : "";
      return [q, rapido, nota, caixa];
    },
    { pe: (fechar) => botao("Cancelar", () => fechar(), { classe: "cheio" }) },
  );
}

/** Liga um sinal de um nó a um método do guião de outro. */
export async function ligarSinal(id, sinal) {
  const d = doc();
  const alvos = [];
  (function ver(n) {
    const i = infoDe(n);
    alvos.push({ n, i });
    n.filhos?.forEach(ver);
  })(d.raiz);
  const r = await dialogo(`Ligar o sinal «${sinal}»`, (fechar) => {
    const metodo = el("input.campo", {
      list: "",
      placeholder: "nome do método",
      spellcheck: false,
    });
    const dl = el("datalist", { id: "metodos" });
    metodo.setAttribute("list", "metodos");
    const s = el(
      "select.campo",
      { onchange: () => encher() },
      alvos.map(({ n, i }) =>
        el(
          "option",
          { value: n._id, selected: n._id === id },
          `${"  ".repeat(0)}${n.nome}${i.guiao ? ` (${nomeDe(i.guiao)})` : ""}`,
        ),
      ),
    );
    const nota = el("p.fraco");
    const encher = () => {
      const a = alvos.find((x) => x.n._id === +s.value);
      dl.replaceChildren(...(a.i.G?.metodos ?? []).map((m) => el("option", { value: m })));
      if (a.i.G?.metodos?.length) metodo.value = a.i.G.metodos[0];
      nota.textContent = a.i.guiao
        ? a.i.G?.metodos?.length
          ? "Métodos do guião: " + a.i.G.metodos.join(", ")
          : "O guião ainda não tem métodos seus. Escreve o nome e cria-o depois."
        : "Este nó não tem guião. Podes chamar os métodos do próprio nó, por exemplo libertar.";
    };
    encher();
    return [
      el("label.linha-campo", el("span", "Chama o nó"), s),
      el("label.linha-campo", el("span", "E corre o método"), metodo, dl),
      nota,
      el(
        "div.valor",
        { style: { "justify-content": "flex-end" } },
        botao(
          "Ligar",
          () => {
            const m = metodo.value.trim();
            if (/^[\w$]+$/.test(m)) fechar({ para: +s.value, metodo: m });
            else metodo.focus();
          },
          { classe: "forte" },
        ),
      ),
    ];
  });
  if (!r) return;
  const l = { sinal, para: d.caminho(id, r.para), metodo: r.metodo };
  d.mudar("Ligar sinal", () => {
    const n = d.no(id);
    n.ligacoes = [...(n.ligacoes ?? []).filter((x) => JSON.stringify(x) !== JSON.stringify(l)), l];
  });
}

export async function lerJson(caminho) {
  const r = await api("ler", { id: E.p.id, caminho });
  return { j: JSON.parse(r.texto), marca: r.marca };
}
export async function gravarJson(caminho, j, marca) {
  return api("gravar", { id: E.p.id, caminho, texto: JSON.stringify(j, null, 2) + "\n", marca });
}

export async function definicoes() {
  const a = await lerJson("app.json");
  const q = E.p.tipo === "jogo" ? await lerJson("projeto.json") : null;
  const P = q?.j;
  const r = await perguntar(
    "Definições do projeto",
    [
      { nome: "name", rotulo: "Nome", valor: a.j.name, obrigatorio: true },
      {
        nome: "version",
        rotulo: "Versão",
        valor: a.j.version,
        ajuda: "Sobe a versão antes de publicares uma atualização.",
      },
      {
        nome: "id",
        rotulo: "Identificador",
        valor: a.j.id,
        ajuda: "Se o mudares, o telemóvel trata a app como outra app.",
      },
      ...(P
        ? [
            {
              nome: "cena",
              rotulo: "Cena principal",
              tipo: "lista",
              valor: P.cenaPrincipal,
              opcoes: E.ficheiros
                .filter((f) => f.caminho.endsWith(".cena.json"))
                .map((f) => f.caminho),
            },
            {
              nome: "gravidade",
              rotulo: "Gravidade para baixo (m/s²)",
              tipo: "numero",
              valor: -(P.gravidade?.[1] ?? -20),
              ajuda:
                "Na Terra é 9,81. Os jogos costumam usar 15 a 25, para os saltos serem rápidos.",
            },
            {
              nome: "fisica",
              rotulo: "Física",
              tipo: "lista",
              valor: P.fisica ?? "jogo",
              opcoes:
                P.modo === "2d"
                  ? [
                      { valor: "jogo", texto: "Jogo 2D (Rapier)" },
                      { valor: "nenhuma", texto: "Nenhuma" },
                    ]
                  : [
                      { valor: "jogo", texto: "Jogo (rápida, muitos corpos)" },
                      { valor: "real", texto: "Real (mais exata, até cerca de 200 corpos)" },
                      { valor: "preciso", texto: "Real precisa (simulação, poucos corpos)" },
                    ],
              ajuda:
                P.modo === "2d"
                  ? "Os jogos 2D usam a física 2D rápida."
                  : "As duas reais usam o motor de física da Oficina. O jogo não precisa de mudanças.",
            },
            {
              nome: "resolucao",
              rotulo: "Nitidez no telemóvel",
              tipo: "lista",
              valor: String(P.resolucao ?? 1.5),
              opcoes: [
                { valor: "1", texto: "1 (mais rápido)" },
                { valor: "1.5", texto: "1,5 (equilibrado)" },
                { valor: "2", texto: "2 (mais nítido)" },
              ],
            },
            {
              nome: "limiteFps",
              rotulo: "Limite de FPS",
              tipo: "lista",
              valor: String(P.limiteFps ?? 60),
              opcoes: [
                { valor: "30", texto: "30" },
                { valor: "60", texto: "60 (recomendado)" },
                { valor: "120", texto: "120" },
                { valor: "0", texto: "Sem limite" },
              ],
              ajuda: "Limita quantas imagens por segundo se desenham. A lógica continua a 60 Hz.",
            },
            {
              nome: "alavanca",
              rotulo: "Alavanca no ecrã, em telemóveis",
              tipo: "sim",
              valor: P.toque?.alavanca,
            },
            {
              nome: "linguas",
              rotulo: "Línguas",
              valor: (P.linguas ?? ["pt"]).join(", "),
              ajuda:
                "A primeira é aquela em que o jogo está escrito. Cada uma das outras tem um ficheiro em textos/ com o que falta traduzir. Exemplo: pt, en",
            },
            {
              nome: "orcTriangulos",
              rotulo: "Orçamento: triângulos",
              tipo: "numero",
              valor: P.orcamento?.triangulos ?? 300000,
              ajuda: "Acima deste valor, o editor avisa na barra de estado e em Medir.",
            },
            {
              nome: "orcChamadas",
              rotulo: "Orçamento: chamadas de desenho",
              tipo: "numero",
              valor: P.orcamento?.chamadas ?? 150,
              ajuda: "Para telemóveis, costuma ficar entre 100 e 200.",
            },
            {
              nome: "orcMemoriaMb",
              rotulo: "Orçamento: memória na placa (MB)",
              tipo: "numero",
              valor: P.orcamento?.memoriaMb ?? 256,
              ajuda: "Malhas, texturas, sombras e imagens de trabalho, e o próprio ecrã.",
            },
            {
              nome: "orcMsCpu",
              rotulo: "Orçamento: CPU por fotograma (ms)",
              tipo: "numero",
              valor: P.orcamento?.msCpu ?? 16.6,
              ajuda:
                "16,6 ms dão 60 fotogramas por segundo neste PC. Um telemóvel é várias vezes mais lento.",
            },
            {
              nome: "servidor",
              rotulo: "Servidor do projeto",
              tipo: "lista",
              valor: P.servidor?.ficheiro ?? P.servidor ?? "",
              opcoes: [
                { valor: "", texto: "(nenhum)" },
                ...[
                  ...new Set([
                    P.servidor?.ficheiro ?? P.servidor,
                    ...E.ficheiros.map((f) => f.caminho).filter((c) => /\.mjs$/.test(c)),
                  ]),
                ]
                  .filter(Boolean)
                  .map((valor) => ({ valor, texto: valor })),
              ],
              ajuda: "Para jogos a vários. Corre-se no botão Abrir. Recebe a porta em PORT.",
            },
          ]
        : []),
    ],
    { botao: "Guardar" },
  );
  if (!r) return;
  Object.assign(a.j, { name: r.name.trim(), version: r.version.trim(), id: r.id.trim() });
  await gravarJson("app.json", a.j, a.marca);
  if (P) {
    const orcamento = {
      ...P.orcamento,
      triangulos: Math.max(1000, Math.round(r.orcTriangulos || 300000)),
      chamadas: Math.max(1, Math.round(r.orcChamadas || 150)),
      memoriaMb: Math.max(16, Math.round(r.orcMemoriaMb || 256)),
      msCpu: Math.max(0.5, r.orcMsCpu || 16.6),
    };
    Object.assign(P, {
      cenaPrincipal: r.cena,
      gravidade:
        P.modo === "2d"
          ? [P.gravidade?.[0] ?? 0, -r.gravidade]
          : [P.gravidade?.[0] ?? 0, -r.gravidade, P.gravidade?.[2] ?? 0],
      resolucao: +r.resolucao,
      limiteFps: Number(r.limiteFps ?? 60),
      orcamento,
      toque: { ...P.toque, alavanca: r.alavanca },
    });
    if (P.modo === "2d") P.fisica = r.fisica;
    E.orcamento = { ...E.orcamento, ...orcamento };
    if (!r.servidor) delete P.servidor;
    else if (r.servidor !== (P.servidor?.ficheiro ?? P.servidor)) P.servidor = r.servidor;
    await gravarJson("projeto.json", P, q.marca);
    E.principal = P.cenaPrincipal;
    const linguas = r.linguas.split(/[\s,;]+/).filter(Boolean);
    if (linguas.length > 1 || P.linguas)
      for (const e of await api("textos", { id: E.p.id, linguas }))
        if (e.faltam.length)
          saida(
            "aviso",
            `textos/${e.lingua}.json: ${e.faltam.length} de ${e.total} textos por traduzir.`,
          );
    if (P.modo !== "2d" && r.fisica !== (P.fisica ?? "jogo")) {
      const dito = await api("fisica", { id: E.p.id, qual: r.fisica });
      E.fisicaReal = r.fisica !== "jogo";
      if (/Aviso/.test(dito)) saida("aviso", dito);
    }
  }
  E.p.nome = a.j.name;
  avisar("Definições guardadas");
  await lerFicheiros();
}

// ---------- luz ----------
export async function assarLuz() {
  const d = doc();
  const amb = (function ver(n) {
    if (infoDe(n).tipo === "Ambiente") return n;
    for (const f of n.filhos ?? []) {
      const r = ver(f);
      if (r) return r;
    }
    return null;
  })(d.raiz);
  if (!amb) throw new Error("junta primeiro um nó Ambiente à cena: é ele que usa a luz assada");
  const r = await perguntar(
    "Assar a luz indireta",
    [
      {
        nome: "passo",
        rotulo: "Distância entre pontos de luz (m)",
        tipo: "numero",
        valor: 2,
        ajuda: "Menos distância dá mais detalhe e um ficheiro maior.",
      },
      {
        nome: "amostras",
        rotulo: "Raios por ponto",
        tipo: "lista",
        valor: "512",
        opcoes: [
          { valor: "128", texto: "128 (rascunho)" },
          { valor: "512", texto: "512 (normal)" },
          { valor: "2048", texto: "2048 (final)" },
        ],
      },
    ],
    {
      botao: "Assar",
      texto:
        "O Light Render calcula como a luz ressalta nas paredes e no chão. Só conta o que está parado. No jogo não custa quase nada.",
    },
  );
  if (!r) return;
  const saida = "recursos/" + nomeDe(d.ficheiro).replace(".cena.json", "") + ".sondas.json";
  const cena = await E.vista.exportar({ soParado: true });
  avisar("A assar a luz. Podes continuar a trabalhar.");
  const m = await esperar(
    await api("luz", {
      id: E.p.id,
      cena,
      modo: "sondas",
      saida,
      opcoes: { passo: r.passo, amostras: +r.amostras },
    }),
  );
  await lerFicheiros();
  E.vista.esquecer(saida);
  if (d.no(amb._id)?.props?.luzAssada === saida) await E.vista.definir(amb._id, "luzAssada", saida);
  else d.definir([amb._id], "luzAssada", saida, "", false);
  avisar(`Luz assada em ${saida} (${Math.round(m.ficheiros[0].tamanho / 1024)} KB)`);
}
export async function imagemFinal() {
  const r = await perguntar(
    "Imagem com ray tracing",
    [
      {
        nome: "tamanho",
        rotulo: "Tamanho",
        tipo: "lista",
        valor: "1280x720",
        opcoes: ["1280x720", "1920x1080", "2560x1440", "1080x1920"],
      },
      {
        nome: "amostras",
        rotulo: "Raios por píxel",
        tipo: "lista",
        valor: "256",
        opcoes: [
          { valor: "64", texto: "64 (rascunho)" },
          { valor: "256", texto: "256 (normal)" },
          { valor: "1024", texto: "1024 (final)" },
        ],
      },
      { nome: "exposicao", rotulo: "Exposição", tipo: "numero", valor: 1 },
      {
        nome: "fisico",
        rotulo: "Ótica física no vidro (Fresnel exato)",
        tipo: "sim",
        valor: E.fisicaReal,
      },
    ],
    {
      botao: "Desenhar",
      texto: "O Light Render calcula a luz de verdade a partir do ponto de vista em que estás.",
    },
  );
  if (!r) return;
  const [largura, altura] = r.tamanho.split("x").map(Number);
  const saida =
    "imagens/" +
    nomeDe(doc().ficheiro).replace(".cena.json", "") +
    "-" +
    Date.now().toString(36) +
    ".png";
  await api("pasta", { id: E.p.id, caminho: "imagens" });
  const cena = await E.vista.exportar({ largura, altura });
  avisar("A calcular a imagem na placa gráfica.");
  await esperar(
    await api("luz", {
      id: E.p.id,
      cena,
      modo: "imagem",
      saida,
      opcoes: { largura, altura, amostras: +r.amostras, exposicao: r.exposicao, fisico: r.fisico },
    }),
  );
  await lerFicheiros();
  return saida;
}

export async function documento(qual, titulo) {
  const t = await api("documentos", { qual });
  return dialogo(
    titulo,
    () =>
      el(
        "div",
        { style: { "white-space": "pre-wrap", "font-size": "13px", "line-height": 1.55 } },
        t,
      ),
    { largo: true },
  );
}
