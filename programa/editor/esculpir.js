// Esculpir e pintar um Terreno à mão: o painel no Inspetor e a gravação do ficheiro .terreno.json, que se faz sozinha a cada traço.
// O pincel em si vive na vista 3D (vista.js), que avisa aqui quando um traço acaba.
import { api, botao, el, lembrar, tenta } from "./base.js";
import { E, dizer, doc, existe, infoDe, lerFicheiros, nomeNovo, quando, saida } from "./estado.js";

const MODOS = [
  ["subir", "Subir", "Sobe o chão. Com o Shift, desce"],
  ["descer", "Descer", "Escava. Com o Shift, sobe"],
  ["alisar", "Alisar", "Tira os bicos. O Ctrl faz isto em qualquer pincel"],
  ["aplanar", "Aplanar", "Leva tudo à altura do sítio onde começas o traço"],
  ["rugoso", "Rugoso", "Junta altos e baixos"],
  ["pintar", "Pintar", "Muda a cor do chão"],
  ["repor", "Repor", "Volta ao terreno da semente e tira a tinta"],
];
const CHAOS = ["areia", "relva", "mata", "rocha", "neve", "fundo"];
const CAMPOS = {
  raio: {
    tipo: "numero",
    rotulo: "Tamanho",
    min: 0.2,
    max: 200,
    passo: 0.5,
    unidade: "m",
    valor: 5,
    dica: "Ctrl + roda do rato, na vista",
  },
  forca: {
    tipo: "numero",
    rotulo: "Força",
    min: 0.02,
    max: 1,
    passo: 0.02,
    valor: 0.4,
    dica: "Shift + roda do rato, na vista",
  },
  suave: {
    tipo: "numero",
    rotulo: "Borda suave",
    min: 0,
    max: 1,
    passo: 0.05,
    valor: 0.7,
    dica: "Com 0 a borda é a direito",
  },
};
const P = {
  modo: null,
  raio: 5,
  forca: 0.4,
  suave: 0.7,
  tinta: "areia",
  cor: "#8a5a30",
  ...lembrar.ler("pincel", {}),
  modo: null,
};
const guardaPincel = () =>
  lembrar.por("pincel", {
    raio: P.raio,
    forca: P.forca,
    suave: P.suave,
    tinta: P.tinta,
    cor: P.cor,
  });

// ---------- os ficheiros ----------
const lidos = new Map(); // ficheiro -> { texto, marca }
const minhas = new Map(); // ficheiro -> as marcas do que eu gravei
let fila = Promise.resolve();
const naFila = (fn) => (fila = fila.then(tenta(fn)));
/** Espera que os traços acabados estejam gravados. */
export const gravarEsculturas = () => fila;
const ler = async (f) => {
  if (!lidos.has(f)) {
    const r = await api("ler", { id: E.p.id, caminho: f });
    lidos.set(f, { texto: r.texto.trim(), marca: r.marca });
  }
  return lidos.get(f);
};
async function gravar(f, texto) {
  const { marca } = await api("gravar", { id: E.p.id, caminho: f, texto: texto + "\n" });
  lidos.set(f, { texto, marca });
  minhas.set(f, [...(minhas.get(f) ?? []), marca].slice(-30));
}
/** Esta mudança no disco foi o editor que a fez? */
export async function minhaGravacao(f, marca) {
  if (!f.endsWith(".terreno.json")) return false;
  await fila;
  return !!marca && !!minhas.get(f)?.includes(marca);
}
/** Outro programa mudou a escultura: fica como um passo, para se poder desfazer. */
export async function esquecerEscultura(f) {
  const era = lidos.get(f);
  lidos.delete(f);
  minhas.delete(f);
  const d = doc();
  if (!era || !d || !JSON.stringify(d.raiz).includes(JSON.stringify(f)) || !existe(f)) return;
  try {
    const { texto } = await ler(f);
    JSON.parse(texto);
    if (texto !== era.texto)
      d.mudarFicheiro("Escultura mudada de fora", { f, antes: era.texto, depois: texto });
  } catch (e) {
    saida("aviso", `${f}: ${e.message}`);
  }
}
/** Um traço acabou na vista. */
export const esculpiu = (id, nome, texto) =>
  naFila(async () => {
    const d = doc();
    const n = d?.no(id);
    if (!n) return;
    const f = n.props?.escultura ?? infoDe(n).props.escultura ?? "";
    if (f && existe(f)) {
      const antes = (await ler(f)).texto;
      await gravar(f, texto);
      await E.vista?.porEscultura(f, texto);
      return d.mudarFicheiro(nome, { f, antes, depois: texto });
    }
    const novo = nomeNovo(
      "recursos/" +
        (n.nome
          .trim()
          .replace(/[\\/:*?"<>|]/g, "")
          .toLowerCase() || "terreno"),
      ".terreno.json",
    );
    await gravar(novo, texto);
    await lerFicheiros();
    await E.vista?.porEscultura(novo, texto);
    d.mudarFicheiro(nome, { f: novo, antes: null, depois: texto }, () => {
      const a = d.no(id);
      a.props = { ...a.props, escultura: novo };
    });
  });
/** Desfazer e refazer. */
export const aoFicheiro = (f, texto) =>
  naFila(async () => {
    await gravar(f, texto);
    await E.vista?.porEscultura(f, texto);
  });

// ---------- o painel ----------
/** A vista mudou o pincel com a roda, ou largou-o (null). */
export function pincelMudou(o) {
  if (o) {
    Object.assign(P, o);
    guardaPincel();
  } else P.modo = null;
  dizer("pincel");
}
let atualizar = () => {};
quando("pincel", () => atualizar());
export function painelEsculpir(n, i, { linhaDe, abrirGrupo }) {
  if (i.tipo !== "Terreno" || !("escultura" in i.props)) return null; // um motor antigo não o tem
  const liga = () => {
    guardaPincel();
    E.vista?.pincel(
      P.modo
        ? { id: n._id, modo: P.modo, raio: P.raio, forca: P.forca, suave: P.suave, tinta: P.tinta }
        : null,
    );
    dizer("pincel");
  };
  const modos = MODOS.map(([k, t, dica]) => [
    k,
    botao(
      t,
      () => {
        P.modo = P.modo === k ? null : k;
        liga();
      },
      { classe: "cheio", dica, premido: P.modo === k },
    ),
  ]);
  const campos = Object.entries(CAMPOS).map(([k, e]) => [
    k,
    linhaDe(
      "pincel-" + k,
      e,
      (v) => {
        P[k] = v;
        if (P.modo) liga();
        else guardaPincel();
      },
      () => {
        P[k] = e.valor;
        liga();
      },
      {},
    ),
  ]);
  const escolheTinta = (t) => {
    P.tinta = t;
    P.modo = "pintar";
    liga();
  };
  const corDe = (t) => n.props?.[t] ?? i.props[t];
  const tintas = [
    ...CHAOS.map((t) => [
      t,
      el("button.tinta", {
        type: "button",
        title: t[0].toUpperCase() + t.slice(1),
        "aria-label": "Pintar com " + t,
        style: { background: corDe(t) },
        onclick: () => escolheTinta(t),
      }),
    ]),
    [
      null,
      el("button.tinta.sem", {
        type: "button",
        title: "A cor que a altura manda",
        "aria-label": "Tirar a tinta",
        onclick: () => escolheTinta(null),
      }),
    ],
  ];
  const livre = el("input", {
    type: "color",
    value: P.cor,
    title: "Outra cor",
    "aria-label": "Pintar com outra cor",
    oninput: () => {
      P.cor = livre.value;
      escolheTinta(livre.value);
    },
    onclick: () => escolheTinta(P.cor),
  });
  const linhaTintas = el(
    "div.prop.alta",
    el("div.rotulo", el("span", "Tinta")),
    el(
      "div.tintas",
      tintas.map(([, b]) => b),
      livre,
    ),
  );
  const tudo = el(
    "div.valor",
    botao(
      "Pintar tudo",
      tenta(() => E.vista?.esculpirTudo(n._id, { modo: "pintar", tinta: P.tinta })),
      { classe: "cheio", dica: "Pinta o terreno todo com a tinta escolhida" },
    ),
    botao(
      "Tirar tudo",
      tenta(() => E.vista?.esculpirTudo(n._id, { modo: "repor", forca: 1 })),
      { classe: "cheio", dica: "Volta ao terreno da semente. Ctrl+Z desfaz" },
    ),
  );
  atualizar = () => {
    for (const [k, b] of modos) b.setAttribute("aria-pressed", String(P.modo === k));
    for (const [k, l] of campos) l.por(P[k], CAMPOS[k].valor);
    for (const [t, b] of tintas) b.setAttribute("aria-pressed", String(P.tinta === t));
    livre.classList.toggle("sim", P.tinta?.[0] === "#");
  };
  atualizar();
  return abrirGrupo("Esculpir", [
    el(
      "div.pinceis",
      { role: "group", "aria-label": "Pincel" },
      modos.map(([, b]) => b),
    ),
    ...campos.map(([, l]) => l.el),
    linhaTintas,
    tudo,
    el(
      "p.fraco",
      "Escolhe um pincel e arrasta no terreno. Cada traço grava-se sozinho e desfaz-se com Ctrl+Z. Esc larga o pincel.",
    ),
  ]);
}
