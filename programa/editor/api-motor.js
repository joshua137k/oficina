// O que se pode escrever num guião: lê-se do motor do próprio projeto, a correr na vista 3D, e dos comentários do código dele.
// Assim nunca fica desatualizado. Devolve só dados: { classes: { Nome: { de, m: { membro: [forma, argumentos, explicação, classe] } } }, raizes }.
// forma: "f" função, "p" propriedade. classe: o que está lá dentro, se se souber.
const PRINCIPIOS = ["index.js", "cena/index.js"];
const DE_TODOS = Object.prototype;
const DE_FORA =
  /^(HTML|CSS|WebGL|Window|Document|Audio(?!Motor)|Media|Promise|Map|Set|WeakMap|WeakSet|Array|ArrayBuffer|Function|RegExp|Date|Error|Proxy)/;

/** Os argumentos de uma função, como estão no código: "ponto, { raio = 1 }". */
export function argumentosDe(f) {
  const t = Function.prototype.toString.call(f);
  if (/^class\b/.test(t) || /\{\s*\[native code\]\s*\}$/.test(t)) return "";
  const a = t.indexOf("(");
  const seta = t.match(/^(?:async\s+)?([\w$]+)\s*=>/);
  if (seta) return seta[1];
  if (a < 0) return "";
  let fundo = 0;
  let i = a;
  let aspas = null;
  for (; i < t.length; i++) {
    const c = t[i];
    if (aspas) {
      if (c === "\\") i++;
      else if (c === aspas) aspas = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") aspas = c;
    else if ("([{".includes(c)) fundo++;
    else if (")]}".includes(c) && --fundo === 0) break;
  }
  const s = t
    .slice(a + 1, i)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ")
    .trim();
  return s.length > 160 ? s.slice(0, 157) + "…" : s;
}

/** As explicações de um ficheiro: Map "Classe.membro" -> texto. São os comentários logo por cima de cada membro. */
export function explicacoesDe(texto, classeSolta = "") {
  const r = new Map();
  const classes = [...texto.matchAll(/^(?:export\s+(?:default\s+)?)?class\s+([\w$]+)/gm)].map(
    (m) => [m.index, m[1]],
  );
  for (const m of texto.matchAll(
    /\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*(?:static\s+|async\s+|get\s+|set\s+|\*\s*|this\.|jogo\.)*([\w$]+)\s*(?=[(=:,])/g,
  )) {
    const c = classes.filter((k) => k[0] < m.index).at(-1)?.[1] ?? classeSolta;
    const limpo = m[1]
      .split("\n")
      .map((l) => l.replace(/^\s*\*? ?/, "").trimEnd())
      .join("\n")
      .trim();
    const k = `${c}.${m[2]}`;
    if (limpo && !r.has(k)) r.set(k, limpo.length > 420 ? limpo.slice(0, 417) + "…" : limpo);
  }
  return r;
}

/**
 * Os ficheiros do motor deste projeto: segue as importações, a partir dos principais. Uma lista fixa
 * ficava desatualizada, e um projeto pode ter um motor mais antigo.
 * @param {(ficheiro: string) => Promise<string>} ler
 * @returns {Promise<Map<string, string>>} O texto de cada um.
 */
async function lerMotor(ler) {
  const textos = new Map();
  const seguir = async (ficheiro) => {
    if (textos.has(ficheiro)) return;
    textos.set(ficheiro, "");
    const texto = await ler(ficheiro).catch(() => "");
    textos.set(ficheiro, texto);
    const pedidos = [...texto.matchAll(/^(?:import|export|\}).*?"(\.{1,2}\/[^"]+\.js)"/gm)];
    const base = new URL(ficheiro, "http://motor/");
    await Promise.all(pedidos.map(([, pedido]) => seguir(new URL(pedido, base).pathname.slice(1))));
  };
  await Promise.all(PRINCIPIOS.map(seguir));
  return textos;
}

export async function apiDoMotor({ jogo, arvore, TIPOS, Guiao, ler }) {
  const fontes = await lerMotor(ler);
  const textos = [...fontes].map(([ficheiro, texto]) =>
    explicacoesDe(texto, ficheiro === "core/jogo.js" ? "Jogo" : ""),
  );
  const doc = new Map(textos.flatMap((m) => [...m]));
  const classes = {};
  const vistos = new Map();
  const nomeDaClasse = (v) => {
    const n = v?.constructor?.name;
    return n && n !== "Object" && !DE_FORA.test(n) && !ArrayBuffer.isView(v) && !(v instanceof Node)
      ? n
      : null;
  };
  const publica = (k) =>
    typeof k === "string" && !k.startsWith("_") && k !== "constructor" && /^[\w$]+$/.test(k);
  // os métodos e os get/set de um protótipo. Um «get» não se chama: podia criar coisas
  function classe(proto) {
    const n = proto.constructor.name;
    if (classes[n]) return n;
    const c = (classes[n] = { de: null, m: {} });
    const pai = Object.getPrototypeOf(proto);
    for (const k of Object.getOwnPropertyNames(proto)) {
      if (!publica(k)) continue;
      const d = Object.getOwnPropertyDescriptor(proto, k);
      c.m[k] =
        typeof d.value === "function"
          ? ["f", argumentosDe(d.value), doc.get(`${n}.${k}`) ?? "", null]
          : ["p", "", doc.get(`${n}.${k}`) ?? "", null];
    }
    if (pai && pai !== DE_TODOS) c.de = classe(pai);
    return n;
  }
  // as propriedades de um objeto que existe mesmo, e as dos que ele tem dentro
  function objeto(v, nome, fundo) {
    if (vistos.has(v)) return vistos.get(v);
    const seu = nomeDaClasse(v);
    const n = seu ?? nome;
    vistos.set(v, n);
    const c =
      classes[seu ? classe(Object.getPrototypeOf(v)) : n] ?? (classes[n] = { de: null, m: {} });
    for (const k of Object.getOwnPropertyNames(v)) {
      if (!publica(k)) continue;
      const d = Object.getOwnPropertyDescriptor(v, k);
      const x = d.value;
      if (typeof x === "function") {
        c.m[k] ??= ["f", argumentosDe(x), doc.get(`${n}.${k}`) ?? "", null];
        continue;
      }
      let dentro = null;
      if (
        x &&
        typeof x === "object" &&
        fundo > 0 &&
        !Array.isArray(x) &&
        !ArrayBuffer.isView(x) &&
        (nomeDaClasse(x) || (Object.getPrototypeOf(x) === DE_TODOS && Object.keys(x).length < 60))
      )
        dentro = objeto(x, `${n}.${k}`, fundo - 1);
      c.m[k] ??= ["p", "", doc.get(`${n}.${k}`) ?? "", dentro];
      if (dentro) c.m[k][3] = dentro;
    }
    return n;
  }
  objeto(jogo.original ?? jogo, "Jogo", 2);
  objeto(arvore, "Arvore", 1);
  classe(Guiao.prototype);
  classes.Guiao.m.no ??= ["p", "", "O nó deste guião.", null]; // é o construtor que o põe
  const tipos = {};
  for (const [nome, K] of TIPOS) {
    tipos[nome] = classe(K.prototype);
    // o que o construtor põe também conta (noChao, vivos...). Se não se deixar criar fora de uma cena, ficam os métodos
    try {
      const n = new K();
      for (const k of Object.getOwnPropertyNames(n))
        if (publica(k))
          classes[tipos[nome]].m[k] ??= [
            "p",
            "",
            doc.get(`${tipos[nome]}.${k}`) ?? "",
            vistos.get(n[k]) ??
              (n[k]?.constructor?.name === "Sinal" ? objeto(n[k], "Sinal", 0) : null),
          ];
    } catch {
      /* sem ele */
    }
  }
  // a física só existe com o jogo a correr: ficam os métodos dela
  try {
    const { Fisica } = await import(new URL("./motor/core/fisica.js", document.baseURI));
    classes.Jogo.m.fisica = [
      "p",
      "",
      "A física (null se o jogo não a usa).",
      classe(Fisica.prototype),
    ];
  } catch {
    /* sem ela */
  }
  const liga = (c, m, para) => {
    if (classes[c]?.m[m] && classes[para]) classes[c].m[m][3] = para;
  };
  liga("Guiao", "jogo", "Jogo");
  liga("Guiao", "arvore", arvore.constructor.name);
  liga("Guiao", "input", jogo.input?.constructor.name);
  for (const c of ["No", "No3D"]) {
    liga(c, "arvore", arvore.constructor.name);
    liga(c, "pai", "No3D");
  }
  liga("Arvore", "jogo", "Jogo");
  liga(arvore.constructor.name, "jogo", "Jogo");
  liga("Arvore", "cena", "No3D");
  liga(arvore.constructor.name, "cena", "No3D");
  return { classes, tipos };
}
