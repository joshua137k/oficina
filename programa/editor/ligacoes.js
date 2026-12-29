// Quando um nó muda de nome ou de sítio, os caminhos que apontam para ele têm de mudar também: «../Jogador» passa a «../Heroi».
// Serve ao editor e ao MCP: não usa o browser nem o disco.
// Os caminhos podem atravessar cenas metidas dentro de outras: por isso compara-se a árvore como o jogo a monta, antes e depois.

const numeros = new WeakMap();
let seguinte = 1;
const idDe = (no) => {
  if (no._id !== undefined) return no._id;
  if (!numeros.has(no)) numeros.set(no, "w" + seguinte++);
  return numeros.get(no);
};
const partes = (c) =>
  String(c)
    .split("/")
    .filter((x) => x && x !== ".");

/** A árvore que o jogo monta. Cada nó sabe de que ficheiros vem (fontes, de fora para dentro). fechado: a cena de dentro não se conhece. */
function compor(raizDe, ficheiro) {
  const indice = new Map();
  // deFora: o que as cópias por fora mudam aqui dentro, [{ ficheiro, copia, chave, resto }]. resto: os nomes que faltam até ao nó
  const montar = (dados, deQuem, pai, prefixo, pais, deFora = []) => {
    const n = {
      chave: prefixo + "#" + idDe(dados),
      nome: dados.nome,
      pai,
      filhos: [],
      fontes: [
        ...deFora
          .filter(({ resto }) => !resto.length)
          .map(({ ficheiro, copia, chave }) => ({
            ficheiro,
            no: copia.mudancas[chave],
            copia,
            chave,
          })),
        { ficheiro: deQuem, no: dados },
      ],
      fechado: false,
      tipo: dados.tipo ?? null,
    };
    const grupos = [[dados.filhos ?? [], deQuem, prefixo, pais]];
    let d = dados;
    let visto = pais;
    let p = n.chave;
    while (d.cena) {
      const r = visto.includes(d.cena) ? null : raizDe(d.cena);
      if (!r) {
        n.fechado = true;
        break;
      }
      visto = [...visto, d.cena];
      p += ">" + d.cena;
      n.fontes.push({ ficheiro: d.cena, no: r });
      n.nome ??= r.nome;
      n.tipo = r.tipo ?? null;
      grupos.unshift([r.filhos ?? [], d.cena, p, visto]);
      d = r;
    }
    if (!n.fechado) n.tipo ??= "No3D";
    indice.set(n.chave, n);
    const paraDentro = [
      ...deFora.filter(({ resto }) => resto.length),
      ...n.fontes.flatMap(({ ficheiro, no }) => mudancasDe(ficheiro, no)),
    ];
    const paraO = (nome) =>
      paraDentro
        .filter(({ resto }) => resto[0] === nome)
        .map((mudanca) => ({ ...mudanca, resto: mudanca.resto.slice(1) }));
    for (const [l, f, pre, v] of grupos)
      for (const x of l) n.filhos.push(montar(x, f, n, pre, v, paraO(x.nome)));
    return n;
  };
  const r = raizDe(ficheiro);
  return { raiz: r && montar(r, ficheiro, null, ficheiro, [ficheiro]), indice };
}
/** O que uma cópia muda nos nós lá de dentro. */
const mudancasDe = (ficheiro, copia) =>
  Object.keys(copia.mudancas ?? {}).map((chave) => ({
    ficheiro,
    copia,
    chave,
    resto: chave.split("/"),
  }));
/** O nó num caminho. resto: o que falta, quando entra numa cena que não se conhece. */
function seguir(n, caminho) {
  const p = partes(caminho);
  for (let i = 0; i < p.length; i++) {
    const s = p[i] === ".." ? n.pai : n.filhos.find((f) => f.nome === p[i]);
    if (!s)
      return n.fechado && p[i] !== ".." && !p.slice(i).includes("..")
        ? { no: n, resto: p.slice(i) }
        : null;
    n = s;
  }
  return { no: n, resto: [] };
}
const fila = (n) => {
  const l = [];
  for (; n; n = n.pai) l.unshift(n);
  return l;
};
function entre(de, ate) {
  const a = fila(de);
  const b = fila(ate);
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return [...a.slice(i).map(() => ".."), ...b.slice(i).map((n) => n.nome)].join("/") || ".";
}

/**
 * Os caminhos de nós escritos num nó: [{ ficheiro, no, onde, de, certo, daRaiz }]. certo: false quando pode ser só um texto.
 * O que uma cópia muda lá dentro está escrito na cópia: no é a cópia, e onde começa por "mudancas" e o caminho.
 */
function referencias(n, ehNo, ehNoDoGuiao) {
  const l = [];
  const vistas = new Set();
  let guiao = null;
  let dono = true;
  for (const { ficheiro, no: escrito, copia, chave } of n.fontes) {
    const no = copia ?? escrito;
    const sitio = copia ? ["mudancas", chave] : [];
    for (const de of Object.keys(escrito.mudancas ?? {}))
      l.push({ ficheiro, no, onde: ["mudancas", de], de, certo: true });
    for (const [k, v] of Object.entries(escrito.props ?? {})) {
      if (vistas.has(k)) continue; // quem usa a cena já lhe pôs outro valor
      vistas.add(k);
      if (typeof v === "string" && v && ehNo(n.tipo, k, escrito))
        l.push({ ficheiro, no, onde: [...sitio, "props", k], de: v, certo: true });
      // as pistas de um Animador: { nome: { duracao, pistas: [{ no: "../Porta", ... }] } }
      if (v && typeof v === "object" && !Array.isArray(v))
        for (const [a, x] of Object.entries(v))
          if (Array.isArray(x?.pistas))
            x.pistas.forEach((p, i) => {
              if (typeof p?.no === "string" && p.no)
                l.push({
                  ficheiro,
                  no,
                  onde: [...sitio, "props", k, a, "pistas", i, "no"],
                  de: p.no,
                  certo: true,
                });
            });
    }
    (escrito.ligacoes ?? []).forEach((x, i) => {
      if (x.para)
        l.push({ ficheiro, no, onde: [...sitio, "ligacoes", i, "para"], de: x.para, certo: true });
    });
    if (dono && escrito.guiao) {
      if (escrito.guiao.ficheiro) dono = false; // os guiões mais de dentro já não contam
      guiao =
        escrito.guiao.ficheiro ??
        n.fontes.find((f) => f.no.guiao?.ficheiro)?.no.guiao.ficheiro ??
        null;
      for (const [k, v] of Object.entries(escrito.guiao.props ?? {})) {
        if (typeof v !== "string" || !v || vistas.has("guiao." + k)) continue;
        vistas.add("guiao." + k);
        const dito = guiao ? ehNoDoGuiao(guiao, k) : undefined;
        l.push({
          ficheiro,
          no,
          onde: [...sitio, "guiao", "props", k],
          de: v,
          certo: dito === true || /^(\.\.?|)\//.test(v),
          daRaiz: v.startsWith("/"),
        });
      }
    }
  }
  return l;
}
const usa = (raiz, qual) =>
  raiz && (raiz.cena === qual || (raiz.filhos ?? []).some((f) => usa(f, qual)));

/** O nome do sítio, para mostrar: "ligação do sinal entrou", "seguir". */
export function nomeDoSitio({ no, onde }) {
  if (onde[0] === "mudancas") {
    if (onde.length === 2) return `o que muda em «${onde[1]}»`;
    return `«${onde[1]}», ${nomeDoSitio({ no: no.mudancas[onde[1]], onde: onde.slice(2) })}`;
  }
  if (onde[0] === "ligacoes") return `ligação do sinal ${no.ligacoes?.[onde[1]]?.sinal ?? "?"}`;
  if (onde[3] === "pistas") return `pista ${onde[4] + 1} da animação ${onde[2]}`;
  return onde.at(-1);
}
export function caminhoNaCena(raiz, no) {
  const ver = (n) => {
    if (n === no) return [];
    for (const f of n.filhos ?? []) {
      const r = ver(f);
      if (r) return [f.nome, ...r];
    }
    return null;
  };
  return ver(raiz)?.join("/") || raiz?.nome || "";
}

/**
 * O que tem de mudar depois de uma cena passar de «antes» a «depois» (o mesmo nó tem o mesmo _id nas duas).
 *  ficheiro   a cena que mudou
 *  cenas      Map ficheiro → raiz, das outras cenas do projeto. Sem isto, só se acertam os caminhos dentro da própria cena.
 *  lerRaiz    a raiz de outra cena, para ver dentro das cópias quando não há «cenas»
 *  ehNo(tipo, propriedade, no) e ehNoDoGuiao(ficheiro, propriedade): se essa propriedade é um caminho de nó (undefined: não se sabe)
 * Devolve mudancas [{ ficheiro, no, onde, de, para }], para passar a aplicar(), e avisos [{ ficheiro, caminho, sitio, de, para, porque }].
 */
export function acertarNos({
  ficheiro,
  antes,
  depois,
  cenas = null,
  lerRaiz = () => null,
  ehNo,
  ehNoDoGuiao = () => undefined,
}) {
  const deOutra = (f) => (cenas ? cenas.get(f) : lerRaiz(f)) ?? null;
  const raizAntes = (f) => (f === ficheiro ? antes : deOutra(f));
  const raizDepois = (f) => (f === ficheiro ? depois : deOutra(f));
  const contextos = [ficheiro];
  if (cenas) {
    // e as cenas onde esta está metida, também através de outras
    for (let i = 0; i < contextos.length; i++)
      for (const [f, r] of cenas)
        if (!contextos.includes(f) && usa(r, contextos[i])) contextos.push(f);
  }
  const propostas = new Map();
  for (const c of contextos) {
    const A = compor(raizAntes, c);
    const D = compor(raizDepois, c);
    for (const m of D.indice.values()) {
      const n = A.indice.get(m.chave);
      if (!n) continue; // nó novo
      for (const r of referencias(m, ehNo, ehNoDoGuiao)) {
        // com «cenas», os caminhos da própria cena já foram acertados quando ela mudou
        if (!!cenas === (r.ficheiro === ficheiro)) continue; // e sem «cenas» só se mexe na própria
        const era = seguir(r.daRaiz ? A.raiz : n, r.de);
        if (!era || !partes(r.de).length) continue; // já não apontava para nada
        const alvo = D.indice.get(era.no.chave);
        if (!alvo) continue; // apagado: o motor avisa quando correr
        const e = seguir(r.daRaiz ? D.raiz : m, r.de);
        const mesmo = e && e.no === alvo && e.resto.join("/") === era.resto.join("/");
        const novo = mesmo
          ? r.de
          : [
              r.daRaiz
                ? "/" +
                  fila(alvo)
                    .slice(1)
                    .map((x) => x.nome)
                    .join("/")
                : entre(m, alvo),
              ...era.resto,
            ]
              .filter((x) => x !== "." || !era.resto.length)
              .join("/");
        const k = `${r.ficheiro}|${idDe(r.no)}|${r.onde.join(".")}`;
        const p = propostas.get(k) ?? { ...r, para: new Set() };
        p.para.add(novo);
        propostas.set(k, p);
      }
    }
  }
  const mudancas = [];
  const avisos = [];
  for (const { ficheiro: f, no, onde, de, certo, para } of propostas.values()) {
    const l = [...para];
    if (l.length === 1 && l[0] === de) continue;
    const m = { ficheiro: f, no, onde, de, para: l[0] };
    if (l.length === 1 && certo) mudancas.push(m);
    else
      avisos.push({
        ficheiro: f,
        caminho: caminhoNaCena(raizDepois(f), no),
        sitio: nomeDoSitio(m),
        de,
        para: l.filter((x) => x !== de),
        porque: certo
          ? "esta cena está em vários sítios, e o caminho certo não é o mesmo em todos"
          : "pode ser um caminho para esse nó",
      });
  }
  // o caminho de uma mudança é a chave dela: troca-se no fim, depois do que está escrito lá dentro
  mudancas.sort((a, b) => eChave(a) - eChave(b));
  return { mudancas, avisos };
}
const eChave = ({ onde }) => onde[0] === "mudancas" && onde.length === 2;
export function aplicar({ no, onde, para }) {
  if (eChave({ onde })) {
    const trocada = ([caminho, mudanca]) => [caminho === onde[1] ? para : caminho, mudanca];
    no.mudancas = Object.fromEntries(Object.entries(no.mudancas).map(trocada));
    return;
  }
  let o = no;
  for (const k of onde.slice(0, -1)) o = o[k];
  o[onde.at(-1)] = para;
}
/** Os nós que mudaram de nome entre duas árvores: [{ de, para }]. Para procurar nos guiões. */
export function nomesMudados(antes, depois) {
  const eram = new Map();
  const l = [];
  (function ver(n) {
    eram.set(idDe(n), n.nome);
    n.filhos?.forEach(ver);
  })(antes);
  (function ver(n) {
    const e = eram.get(idDe(n));
    if (e !== undefined && e !== n.nome) l.push({ de: e, para: n.nome });
    n.filhos?.forEach(ver);
  })(depois);
  return l;
}
/** true se algum nó mudou de nome, de pai ou desapareceu. */
export function mudouArvore(antes, depois) {
  const pais = (r) => {
    const m = new Map();
    (function ver(n, p) {
      m.set(idDe(n), p + "/" + n.nome);
      n.filhos?.forEach((f) => ver(f, idDe(n)));
    })(r, "");
    return m;
  };
  const a = pais(antes);
  const d = pais(depois);
  return [...a].some(([i, x]) => d.has(i) && d.get(i) !== x);
}
export const textoDoAviso = (a) =>
  `${a.ficheiro}, «${a.caminho}», ${a.sitio}: «${a.de}»${a.para.length ? ` devia passar a «${a.para.join("» ou «")}»` : ""} (${a.porque}). Não mudei.`;
