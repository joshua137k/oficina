// O que propor enquanto se escreve um guião. Só contas com texto: a janela com a lista está no codigo.js.
// api: o que o api-motor.js leu. sabe: o que o editor sabe do projeto:
//   { tipos (props e sinais), nos: [{ nome, tipo, caminho }], tipoDoNo, ficheiros: [caminho], grupos: [nome], acoes: [nome] }
const PALAVRAS =
  "async await break case catch class const continue default else export extends false finally for function if import in instanceof let new null of return static super switch this throw true try typeof undefined while".split(
    " ",
  );
const DO_JS = {
  Math: "abs(x) acos(x) asin(x) atan2(y,x) cbrt(x) ceil(x) cos(x) exp(x) floor(x) hypot(...n) log(x) max(...n) min(...n) pow(a,b) random() round(x) sign(x) sin(x) sqrt(x) tan(x) trunc(x) PI E",
  Object: "assign(alvo,...de) entries(o) freeze(o) fromEntries(pares) keys(o) values(o)",
  JSON: "parse(texto) stringify(valor)",
  console: "error(...x) info(...x) log(...x) warn(...x)",
  performance: "now()",
  Lista:
    "at(i) concat(...l) every(fn) fill(v) filter(fn) find(fn) findIndex(fn) flat() flatMap(fn) forEach(fn) includes(v) indexOf(v) join(sep) length map(fn) pop() push(...v) reduce(fn,inicio) reverse() shift() slice(de,ate) some(fn) sort(fn) splice(i,quantos,...novos) unshift(...v)",
  Texto:
    "at(i) endsWith(t) includes(t) indexOf(t) length match(rx) padEnd(n,c) padStart(n,c) repeat(n) replace(a,b) replaceAll(a,b) slice(de,ate) split(sep) startsWith(t) toLowerCase() toUpperCase() trim()",
};
const FORMA = {
  cor: 'Uma cor: "#ff8800".',
  numero: "Um número.",
  inteiro: "Um número inteiro.",
  vetor: "Uma lista: [x, y, z].",
  sim: "true ou false.",
  texto: "Um texto.",
  recurso: "Um ficheiro do projeto.",
  no: "O caminho de um nó.",
};
const CICLO = {
  pronto: ["", "Corre uma vez, quando o nó e os filhos já estão na cena."],
  atualizar: ["dt", "Corre 60 vezes por segundo. dt é o tempo do passo, em segundos."],
  desenhar: ["dt, alfa", "Corre a cada fotograma, antes de desenhar."],
  sair: ["", "Corre quando o nó sai da cena."],
};
// o que devolve um método, quando não se vê pelo nome: a classe, ou "no" (depende do caminho)
const DEVOLVE = {
  obter: "no",
  encontrar: "no",
  instanciar: "No3D",
  criar: "No3D",
  primeiro: "No3D",
  sinal: "Sinal",
  grupo: "Lista",
  filter: "Lista",
  map: "Lista",
  slice: "Lista",
  concat: "Lista",
};

const semTextos = (t) =>
  t.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, (m) =>
    m[0] === "/" ? " ".repeat(m.length) : m,
  );

/** Parte «this.obter("A").pos» em [["this"], ["obter", '"A"'], ["pos"]]. null se não for uma cadeia simples. */
export function cadeia(t) {
  const r = [];
  let i = t.length;
  for (;;) {
    let args = null;
    if (t[i - 1] === "!") return null;
    if (t[i - 1] === ")") {
      let fundo = 0;
      let j = i - 1;
      for (; j >= 0; j--) {
        if (t[j] === ")") fundo++;
        else if (t[j] === "(" && --fundo === 0) break;
      }
      if (j < 0) return null;
      args = t.slice(j + 1, i - 1);
      i = j;
    } else if (t[i - 1] === "]") {
      let fundo = 0;
      let j = i - 1;
      for (; j >= 0; j--) {
        if (t[j] === "]") fundo++;
        else if (t[j] === "[" && --fundo === 0) break;
      }
      if (j < 0) return null;
      i = j;
      r.unshift(["[]"]);
      if (!/[\w$)\]]/.test(t[i - 1] ?? "")) return null;
      continue;
    }
    const m = t.slice(Math.max(0, i - 80), i).match(/[A-Za-z_$][\w$]*$/);
    if (!m) return null;
    r.unshift(args === null ? [m[0]] : [m[0], args]);
    i -= m[0].length;
    const p = t.slice(0, i).match(/\s*\??\.\s*$/);
    if (!p || /\.\.\.\s*$/.test(t.slice(0, i))) return r;
    i -= p[0].length;
  }
}

/** Os membros da classe que está escrita no ficheiro: métodos, «static propriedades» e o que se põe em this. */
export function doFicheiro(texto) {
  const m = {};
  const t = semTextos(texto);
  const props = t.match(/static\s+propriedades\s*=\s*\{/);
  if (props) {
    let i = props.index + props[0].length;
    let fundo = 1;
    let nivel = "";
    for (; i < t.length && fundo; i++) {
      const c = t[i];
      if ("{[(".includes(c)) fundo++;
      else if ("}])".includes(c)) fundo--;
      if (fundo === 1 && !"}])".includes(c)) nivel += c;
    }
    for (const k of nivel.matchAll(/(?:^|,)\s*([A-Za-z_$][\w$]*)\s*:/g))
      m[k[1]] = ["p", "", "Propriedade deste guião, no Inspetor."];
  }
  for (const k of t.matchAll(
    /^ {2}(?:async\s+)?(?:get\s+|set\s+)?([A-Za-z_$][\w$]*)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)\s*\{/gm,
  ))
    if (!PALAVRAS.includes(k[1]) && k[1] !== "constructor")
      m[k[1]] ??= ["f", k[2].replace(/\s+/g, " ").trim(), CICLO[k[1]]?.[1] ?? "Neste guião."];
  for (const k of t.matchAll(/\bthis\.([A-Za-z_$][\w$]*)\s*=(?!=)/g))
    m[k[1]] ??= ["p", "", "Neste guião."];
  return m;
}

/** A expressão que se deu a um nome: «const x = ...» ou «this.x = ...». A última antes do cursor ganha. */
function valorDado(texto, nome, deThis) {
  const rx = new RegExp(
    deThis
      ? `\\bthis\\.${nome}\\s*=(?!=)\\s*`
      : `\\b(?:const|let|var)\\s+(?:[^;\\n]*?,\\s*)?${nome}\\s*=(?!=)\\s*`,
    "g",
  );
  const m = [...texto.matchAll(rx)].at(-1);
  if (!m) return null;
  const resto = texto.slice(m.index + m[0].length);
  const fim = resto.search(/[;\n]|,\s*[\w$]+\s*=|\?\?|\|\|/);
  return (fim < 0 ? resto : resto.slice(0, fim)).trim().replace(/^await\s+/, "");
}

export function sugerir({ texto, pos, api, sabe = {}, pedido = false }) {
  const antes = texto.slice(0, pos);
  const linhaDe = antes.lastIndexOf("\n") + 1;
  const linha = antes.slice(linhaDe);
  const nada = { de: pos, itens: [] };
  const seu = doFicheiro(texto);
  const C = api?.classes ?? {};
  const membrosDa = (classe, tipo) => {
    const r = new Map();
    if (classe === "Lista" || classe === "Texto" || DO_JS[classe]) {
      for (const x of DO_JS[classe].split(" ")) {
        const m = x.match(/^(\w+)(?:\((.*)\))?$/);
        r.set(m[1], [m[2] === undefined ? "p" : "f", (m[2] ?? "").replaceAll(",", ", "), ""]);
      }
      return r;
    }
    const T = sabe.tipos?.[tipo];
    for (const [k, e] of Object.entries(T?.props ?? {}))
      r.set(k, [
        "p",
        e.tipo === "opcao"
          ? (e.opcoes ?? [])
              .map((o) => JSON.stringify(o?.valor ?? o))
              .join(" | ")
              .slice(0, 80)
          : "",
        ([e.rotulo, e.dica].filter(Boolean).join(". ") || FORMA[e.tipo] || "") +
          (e.unidade ? ` (${e.unidade})` : ""),
      ]);
    for (let c = classe, i = 0; c && C[c] && i < 12; c = C[c].de, i++)
      for (const [k, m] of Object.entries(C[c].m))
        if (!r.has(k)) r.set(k, m);
        else if (!r.get(k)[2] && m[2]) r.get(k)[2] = m[2];
    return r;
  };
  const noPor = (caminho) => {
    const n = String(caminho).split("/").at(-1);
    return (sabe.nos ?? []).find((x) => x.nome === n) ?? null;
  };
  const doNo = (tipo) => ({ classe: api?.tipos?.[tipo] ?? "No3D", tipo });
  // { classe, tipo } do que uma expressão vale, ou null
  function vale(e, ate, fundo = 0) {
    if (fundo > 5 || !e) return null;
    if (/^\[/.test(e)) return { classe: "Lista" };
    if (/^["'`]/.test(e) && /["'`]$/.test(e) && !/["'`]\s*[),]/.test(e)) return { classe: "Texto" };
    const l = cadeia(e);
    if (!l || l.reduce((n, p) => n + p[0].length, 0) === 0) return null;
    let onde = null;
    let i = 1;
    const [raiz, args] = l[0];
    if (raiz === "this") onde = { classe: "Guiao", eu: true };
    else if (args === undefined && DO_JS[raiz] && raiz !== "Lista" && raiz !== "Texto")
      onde = { classe: raiz };
    else if (args === undefined) {
      const v = valorDado(texto.slice(0, ate), raiz, false);
      onde = v && vale(v, ate, fundo + 1);
    }
    for (; onde && i < l.length; i++) {
      const [n, a] = l[i];
      if (n === "[]") {
        onde = onde.classe === "Lista" ? { classe: "No3D" } : null;
        continue;
      }
      if (onde.eu && n === "no") {
        onde = doNo(sabe.tipoDoNo ?? "No3D");
        continue;
      }
      if (a !== undefined) {
        const d = DEVOLVE[n];
        const texto1 = a.match(/^\s*["'`]([^"'`]*)["'`]/)?.[1];
        onde = d === "no" ? doNo(noPor(texto1 ?? "")?.tipo ?? "No3D") : d ? { classe: d } : null;
        continue;
      }
      if (onde.eu && seu[n] && !C.Guiao?.m[n]) {
        const v = valorDado(texto, n, true);
        onde = v && vale(v, ate, fundo + 1);
        continue;
      }
      const prop = sabe.tipos?.[onde.tipo]?.props?.[n];
      if (prop) {
        onde =
          prop.tipo === "vetor"
            ? { classe: "Lista" }
            : ["texto", "cor", "opcao", "recurso", "no"].includes(prop.tipo)
              ? { classe: "Texto" }
              : null;
        continue;
      }
      const m = membrosDa(onde.classe, onde.tipo).get(n);
      onde = m?.[3]
        ? { classe: m[3], tipo: Object.keys(api?.tipos ?? {}).find((t) => api.tipos[t] === m[3]) }
        : null;
    }
    return onde;
  }
  const filtrar = (lista, q, de) => {
    const b = q.toLowerCase();
    const nota = (n) => {
      const l = n.toLowerCase();
      return l === b ? 0 : n.startsWith(q) ? 1 : l.startsWith(b) ? 2 : l.includes(b) ? 3 : 9;
    };
    const itens = lista
      .map((x) => [nota(x.nome), x])
      .filter(([k]) => k < 9)
      .sort(
        (x, y) =>
          x[0] - y[0] || (y[1].peso ?? 0) - (x[1].peso ?? 0) || x[1].nome.localeCompare(y[1].nome),
      )
      .slice(0, 200)
      .map(([, x]) => x);
    return { de, itens: itens.length === 1 && itens[0].nome === q && !itens[0].resto ? [] : itens };
  };
  const item = ([k, [forma, args, doc]], peso = 0) => ({
    nome: k,
    forma,
    args: forma === "f" ? `(${args})` : args ? ` ${args}` : "",
    doc: doc ?? "",
    peso,
  });

  // dentro de um comentário não se propõe nada
  const codigo = semTextos(linha);
  if (
    /\/\/|^\s*\*/.test(
      linha.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g, ""),
    ) ||
    antes.lastIndexOf("/*") > antes.lastIndexOf("*/")
  )
    return nada;

  // dentro de um texto: nós, sinais, grupos, ações, tipos e ficheiros
  const aspas = codigo
    .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g, (m) => "_".repeat(m.length))
    .match(/["'`]([^"'`]*)$/);
  if (aspas) {
    const q = aspas[1];
    const de = pos - q.length;
    const a = linha.slice(0, linha.length - q.length - 1);
    const chama = a.match(/([\w$]+)\(\s*(?:[^()"'`]*,\s*)?$/)?.[1];
    const textos = (l, doc) =>
      filtrar(
        [...new Set(l)].map((n) => ({ nome: n, forma: "t", args: "", doc })),
        q,
        de,
      );
    if (/^(obter|encontrar)$/.test(chama ?? "")) {
      const daRaiz = /\bcena\??\.obter\(\s*$/.test(a);
      return filtrar(
        (sabe.nos ?? [])
          .map((n) => ({
            nome: daRaiz ? n.raiz : n.caminho,
            forma: "n",
            args: "",
            doc: n.tipo,
            peso: -n.caminho.split("/").length,
          }))
          .filter((n) => n.nome && n.nome !== "."),
        q,
        de,
      );
    }
    if (/^(sinal|ligar|emitir|esperarPor)$/.test(chama ?? "")) {
      const quem =
        a.match(/([\w$.()"'/]+)\.sinal\(\s*$/)?.[1] ??
        a.match(/\.ligar\(\s*([\w$.()"'/]+)\s*,\s*$/)?.[1];
      const o = quem && vale(quem, pos);
      const t = o?.tipo ?? sabe.tipoDoNo;
      return textos(
        [
          ...(sabe.tipos?.[t]?.sinais ?? []),
          ...(!o || o.eu
            ? [
                ...(texto.match(/static\s+sinais\s*=\s*\[([^\]]*)\]/)?.[1] ?? "").matchAll(
                  /["'](\w+)["']/g,
                ),
              ].map((m) => m[1])
            : []),
        ],
        "Sinal" + (t ? " de " + t : ""),
      );
    }
    if (/^(grupo|emGrupo|primeiro|juntarAoGrupo|tirarDoGrupo)$/.test(chama ?? ""))
      return textos(sabe.grupos ?? [], "Grupo");
    if (/^(premido|botao|eixo|acao|entradasDe|nomeDe|mudarTecla)$/.test(chama ?? ""))
      return textos(
        [...(chama === "eixo" ? ["x", "y"] : []), ...(sabe.acoes ?? [])],
        "Ação dos controlos",
      );
    if (/\btipo\s*:\s*$/.test(a)) return textos(Object.keys(sabe.tipos ?? {}), "Tipo de nó");
    if (/^\.\.?\//.test(q) && /\bfrom\s*$|import\s*$/.test(a))
      return textos(
        (sabe.ficheiros ?? [])
          .filter((f) => /\.m?js$/.test(f))
          .map((f) => (f.startsWith("guioes/") ? "./" + f.slice(7) : "../" + f))
          .concat("../motor/index.js", "../motor/cena/index.js", "../motor/extras/index.js"),
        "Módulo",
      );
    if (
      pedido ||
      /\//.test(q) ||
      /^(instanciar|irPara|get|carregar|tocar|musica)$/.test(chama ?? "") ||
      /precarregar\s*=\s*\[[^\]]*$/.test(a)
    )
      return textos(
        (sabe.ficheiros ?? []).filter(
          (f) => !/\.(js|mjs|md|html|css)$|^app\.json$|^projeto\.json$/.test(f),
        ),
        "Ficheiro",
      );
    return nada;
  }

  const q = linha.match(/[A-Za-z_$][\w$]*$/)?.[0] ?? "";
  const de = pos - q.length;
  const dantes = antes.slice(0, de);
  if (/\d$/.test(dantes) && q) return nada;
  if (/\?*\.\s*$/.test(dantes) && !/\.\.\.\s*$/.test(dantes)) {
    const corpo = dantes.replace(/\s*\??\.\s*$/, "");
    const curto = corpo.slice(Math.max(0, corpo.length - 600));
    const l = cadeia(curto);
    if (/(^|[^\w$)\]])\d+$/.test(corpo)) return nada;
    const o = l
      ? vale(
          l
            .map(([n, a]) => (n === "[]" ? "[0]" : n + (a === undefined ? "" : `(${a})`)))
            .join(".")
            .replaceAll(".[0]", "[0]"),
          pos,
        )
      : /["'`]$/.test(corpo)
        ? { classe: "Texto" }
        : /\]$/.test(corpo)
          ? { classe: "Lista" }
          : null;
    if (!o) return nada;
    const todos = membrosDa(o.classe, o.tipo);
    if (o.eu) for (const [k, m] of Object.entries(seu)) todos.set(k, m);
    return filtrar(
      [...todos].map((x) =>
        item(x, o.eu && seu[x[0]] ? 3 : sabe.tipos?.[o.tipo]?.props?.[x[0]] ? 2 : x[1][2] ? 1 : 0),
      ),
      q,
      de,
    );
  }
  if (!pedido && q.length < 2) return nada;
  if (/\b(const|let|var|class|function)\s+$/.test(dantes)) return nada;
  // no corpo da classe: o que o motor chama
  if (
    /^ {0,4}(async )?$/.test(linha.slice(0, linha.length - q.length)) &&
    /extends\s+Guiao/.test(antes) &&
    linha.slice(0, linha.length - q.length).length === 2
  ) {
    const r = filtrar(
      Object.entries(CICLO)
        .filter(([k]) => !new RegExp(`^ {2}(async )?${k}\\(`, "m").test(texto))
        .map(([k, [a, d]]) => ({
          nome: k,
          forma: "f",
          args: `(${a})`,
          doc: d,
          insere: `${k}(${a}) {\n    `,
          depois: "\n  }",
        })),
      q,
      de,
    );
    if (r.itens.length) return r;
  }
  const soltas = new Map(
    PALAVRAS.map((k) => [k, { nome: k, forma: "k", args: "", doc: "", peso: 1 }]),
  );
  for (const k of [
    "Math",
    "Object",
    "JSON",
    "console",
    "performance",
    "Array",
    "Map",
    "Set",
    "Promise",
    "Number",
    "String",
  ])
    soltas.set(k, { nome: k, forma: "p", args: "", doc: "" });
  for (const m of semTextos(texto.slice(0, de) + " " + texto.slice(pos))
    .replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, " ")
    .matchAll(/(?<![.\w$])[A-Za-z_$][\w$]{2,}/g))
    if (!soltas.has(m[0]))
      soltas.set(m[0], { nome: m[0], forma: "v", args: "", doc: "Neste ficheiro.", peso: 2 });
  return filtrar([...soltas.values()], q, de);
}
