// O tema de um Ecra, no Inspetor: cores, letra e molduras partilhadas por vários ecrãs. Fica num ficheiro .tema.json, que se grava sozinho.
import { api, avisar, botao, el, nomeDe, perguntar, tenta } from "./base.js";
import { E, doc, existe, lerFicheiros, nomeNovo } from "./estado.js";

const lidos = new Map(); // ficheiro -> { v, marca }
let espera = 0;
let porGravar = null;
export async function lerTema(f) {
  if (!lidos.has(f)) {
    const r = await api("ler", { id: E.p.id, caminho: f });
    lidos.set(f, { v: JSON.parse(r.texto), marca: r.marca });
  }
  return lidos.get(f);
}
export const esquecerTema = (f, marca) => {
  if (lidos.get(f)?.marca !== marca && porGravar?.f !== f) lidos.delete(f);
};
async function gravar() {
  clearTimeout(espera);
  const g = porGravar;
  porGravar = null;
  if (!g) return;
  const t = lidos.get(g.f);
  try {
    t.marca = (
      await api("gravar", {
        id: g.id,
        caminho: g.f,
        texto: JSON.stringify(t.v, null, 2) + "\n",
        marca: t.marca,
      })
    ).marca;
  } catch (e) {
    lidos.delete(g.f);
    throw e;
  }
}
export const gravarDepois = (f) => {
  if (porGravar && porGravar.f !== f) gravar();
  porGravar = { f, id: E.p.id };
  clearTimeout(espera);
  espera = setTimeout(tenta(gravar), 350);
};
export const gravarTema = gravar;

/** Os grupos do tema, para o Inspetor. linhaDe é a dele. avisa() quando os valores mudam. */
export function camposDoTema(n, i, { linhaDe, acoes, abrirGrupo }) {
  const d = doc();
  const ficheiro = () => {
    const a = d.no(n._id);
    return a?.props?.tema ?? i.props.tema ?? "";
  };
  const f = ficheiro();
  const caixa = el("div");
  if (!E.tipos?.tema || !("tema" in i.props)) return null;
  const criar = tenta(async () => {
    const r = await perguntar(
      "Tema novo",
      [
        {
          nome: "nome",
          rotulo: "Nome",
          valor: "principal",
          obrigatorio: true,
          ajuda: "Vários ecrãs podem usar o mesmo tema.",
        },
      ],
      { botao: "Criar" },
    );
    if (!r) return;
    const c = nomeNovo("recursos/" + r.nome.trim().replace(/[\\/:*?"<>|]/g, ""), ".tema.json");
    await api("gravar", { id: E.p.id, caminho: c, texto: "{}\n" });
    await lerFicheiros();
    d.definir([n._id], "tema", c, "", false);
  });
  if (!f) {
    caixa.append(
      abrirGrupo("Tema", [
        el("p.fraco", "Cores, letra e molduras, iguais em todos os ecrãs que usem o mesmo tema."),
        botao("Criar tema", criar, { icone: "mais", classe: "cheio" }),
      ]),
    );
    return caixa;
  }
  if (!existe(f)) {
    caixa.append(abrirGrupo("Tema", [el("p.fraco", `O ficheiro ${f} não existe.`)]));
    return caixa;
  }
  tenta(async () => {
    const t = await lerTema(f);
    const grupos = new Map();
    const linhas = [];
    if (ficheiro() !== f || !caixa.isConnected) return;
    const muda = (p, v) => {
      if (v === undefined) delete t.v[p];
      else t.v[p] = v;
      E.vista?.porTema(f, structuredClone(t.v));
      gravarDepois(f);
      for (const l of linhas) l();
    };
    for (const [p, e] of Object.entries(E.tipos.tema)) {
      const l = linhaDe(
        "tema-" + p,
        { rotulo: p[0].toUpperCase() + p.slice(1), ...e },
        (v) => muda(p, JSON.stringify(v) === JSON.stringify(e.valor) ? undefined : v),
        () => muda(p),
        { no: () => d.no(n._id), abrir: acoes.abrir },
      );
      const por = () => l.por(t.v[p] ?? e.valor, e.valor);
      por();
      linhas.push(por);
      grupos.set(e.grupo, [...(grupos.get(e.grupo) ?? []), l.el]);
    }
    const ver = el(
      "select.campo",
      { "aria-label": "Ver os botões", onchange: () => E.vista?.estadoDosBotoes(ver.value) },
      [
        ["", "Normal"],
        ["cima", "Com o rato por cima"],
        ["premido", "Premido"],
        ["desligado", "Desligado"],
      ].map(([value, t2]) => el("option", { value }, t2)),
    );
    grupos
      .get("Botões")
      ?.unshift(el("div.prop", el("div.rotulo", el("span", "Ver na vista")), ver));
    caixa.replaceChildren(
      el(
        "p.nota-tema",
        { class: "fraco" },
        `Tema ${nomeDe(f)}: o que mudares aqui grava-se logo e vale para todos os ecrãs que o usam. Ctrl+Z não o desfaz.`,
      ),
      ...[...grupos].map(([g, els]) => abrirGrupo("Tema: " + g.toLowerCase(), els)),
    );
  })();
  return caixa;
}
