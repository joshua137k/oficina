// O código GLSL do jogo vai para dentro do código do motor. Se os dois derem o mesmo nome a coisas diferentes, o do jogo
// muda de nome sozinho (uAr passa a jogo_uAr) e tudo compila. Os nomes que o jogo lê do motor não se podem declarar outra vez: dão um erro claro.

const QUALIFICADORES =
  /\blayout\s*\([^)]*\)\s*|\b(?:uniform|in|out|inout|const|flat|smooth|centroid|invariant|highp|mediump|lowp)\b\s*/g;
const semComentarios = (t) => t.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, " ");

/**
 * Os nomes que um texto GLSL declara fora das funções: nome -> [{ que, tipo }]. O que está num #ifdef desligado não conta.
 * que: "uniform" | "variável" | "função" | "struct" | "macro"      tipo: o tipo, ou os tipos dos parâmetros de uma função
 */
export function declarados(texto, defines = []) {
  const nomes = new Map();
  const ligados = new Set(defines);
  const pilha = [];
  const juntar = (nome, que, tipo) => {
    const l = nomes.get(nome);
    if (l) l.push({ que, tipo });
    else nomes.set(nome, [{ que, tipo }]);
  };
  let corpo = "";
  for (const linha of semComentarios(texto)
    .replace(/\\\r?\n/g, " ")
    .split("\n")) {
    const d = /^\s*#\s*(\w+)\s*(\w*)(.*)/.exec(linha);
    const ativo = pilha.every((x) => x);
    if (!d) {
      if (ativo) corpo += linha + "\n";
      continue;
    }
    if (d[1] === "ifdef") pilha.push(ligados.has(d[2]));
    else if (d[1] === "ifndef") pilha.push(!ligados.has(d[2]));
    else if (d[1] === "if")
      pilha.push(true); // não se fazem as contas: conta tudo
    else if (d[1] === "else") pilha.push(!pilha.pop());
    else if (d[1] === "endif") pilha.pop();
    else if (d[1] === "define" && ativo) {
      ligados.add(d[2]);
      juntar(d[2], "macro", d[3].trim());
    }
  }
  const variaveis = (frase) => {
    const uniform = /\buniform\b/.test(frase);
    const limpa = frase.replace(QUALIFICADORES, "").trim();
    const m = /^(\w+)\s*(\[[^\]]*\])?\s+([\s\S]+)$/.exec(limpa);
    if (!m || m[1] === "precision") return;
    // vírgulas dentro de parênteses são de valores, e não de nomes
    let fundo = 0;
    let atual = "";
    const partes = [];
    for (const c of m[3]) {
      if ("([".includes(c)) fundo++;
      else if (")]".includes(c)) fundo--;
      if (c === "," && !fundo) {
        partes.push(atual);
        atual = "";
      } else atual += c;
    }
    for (const p of [...partes, atual]) {
      const n = /^\s*(\w+)\s*(\[[^\]]*\])?/.exec(p);
      if (n)
        juntar(
          n[1],
          uniform ? "uniform" : "variável",
          m[1] + (m[2] ?? n[2] ?? "").replace(/\s/g, ""),
        );
    }
  };
  const funcao = (cabeca) => {
    const m = /(\w+)\s*\(([^()]*)\)\s*$/.exec(cabeca);
    if (!m || cabeca.includes("=")) return false;
    juntar(
      m[1],
      "função",
      m[2]
        .split(",")
        .map((a) => {
          const p = a.replace(QUALIFICADORES, "").trim().split(/\s+/);
          return p[0] === "void" ? "" : p[0] + (/\[[^\]]*\]/.exec(a)?.[0] ?? "");
        })
        .join(),
    );
    return true;
  };
  let i = 0;
  let frase = "";
  while (i < corpo.length) {
    const c = corpo[i++];
    if (c === ";") {
      if (!(!frase.includes("=") && /\)\s*$/.test(frase) && funcao(frase))) variaveis(frase);
      frase = "";
    } else if (c === "{") {
      const de = i;
      for (let fundo = 1; i < corpo.length && fundo; i++)
        fundo += corpo[i] === "{" ? 1 : corpo[i] === "}" ? -1 : 0;
      const dentro = corpo.slice(de, i - 1);
      const estrutura = /\bstruct\s+(\w+)\s*$/.exec(frase);
      const bloco =
        !frase.includes("(") || /layout/.test(frase) ? /\buniform\s+(\w+)\s*$/.exec(frase) : null;
      if (estrutura) {
        juntar(estrutura[1], "struct", "");
        frase = estrutura[1] + " ";
      } else if (bloco) {
        juntar(bloco[1], "uniform", "bloco");
        for (const m of dentro.split(";")) variaveis("uniform " + m.trim());
        frase = "uniform bloco ";
      } else {
        funcao(frase);
        frase = "";
      }
    } else frase += c;
  }
  return nomes;
}

const guardados = new Map(); // texto e defines -> nomes: o motor repete sempre os mesmos
function nomesDe(texto, defines) {
  const k = defines.join() + "\0" + texto;
  let n = guardados.get(k);
  if (!n) {
    if (guardados.size > 400) guardados.clear();
    guardados.set(k, (n = declarados(texto, defines)));
  }
  return n;
}

const palavra = (nome) => new RegExp(`(?<![\\w.])${nome}\\b`, "g"); // depois de um ponto é um campo: s.cor

/**
 * Separa os nomes do jogo dos do motor.
 *   partes: [{ motor, jogo }] para vértices e fragmentos. motor: o texto do motor sem o do jogo. jogo: o texto do jogo, ou null
 *   publicos: { nome: "o que é" }: o que o jogo lê do motor.   dono: quem se queixa, no erro
 *   temValor(nome): o jogo dá um valor a este uniform
 *   ligados: { uTextura: "sampler2D" }: uniforms que o motor preenche pelo nome em todos os programas, com o tipo deles
 *   outro: código do jogo que não entra neste programa. Os valores que são só dele não podem ir parar a um uniform do motor
 * Devolve { jogo: [texto, texto], nomes: { uAr: "jogo_uAr" } | null }.
 */
export function separarNomes(
  partes,
  {
    defines = [],
    publicos = {},
    dono = "shader",
    temValor = () => false,
    ligados = {},
    outro = null,
  } = {},
) {
  const motor = partes.map((p) => nomesDe(p.motor, defines));
  const meus = partes.map((p) => (p.jogo ? nomesDe(p.jogo, defines) : null));
  const nomes = {};
  let ha = false;
  meus.forEach((lista, i) => {
    if (!lista) return;
    for (const [nome, vezes] of lista) {
      const deles =
        motor[i].get(nome) ?? (defines.includes(nome) ? [{ que: "macro", tipo: "" }] : null);
      let choca =
        !!deles &&
        !vezes.every(
          (a) => a.que === "função" && deles.every((b) => b.que === "função" && b.tipo !== a.tipo),
        );
      // uma macro do jogo troca o texto do motor que vem a seguir, mesmo onde o nome é só de uma variável
      if (!choca && vezes[0].que === "macro")
        choca = palavra(nome).test(semComentarios(partes[i].motor));
      // um uniform tem de ser igual nos vértices e nos fragmentos
      if (!choca && vezes[0].que === "uniform")
        choca = motor.some(
          (m, k) =>
            k !== i &&
            !meus[k]?.has(nome) &&
            m
              .get(nome)
              ?.some((b) => b.que === "uniform" && (b.tipo !== vezes[0].tipo || temValor(nome))),
        );
      if (!choca && vezes[0].que === "uniform" && Object.hasOwn(ligados, nome))
        choca = ligados[nome] !== vezes[0].tipo;
      if (!choca) continue;
      if (Object.hasOwn(publicos, nome))
        throw new Error(
          `${dono}: «${nome}» já existe no motor (${publicos[nome]}). Usa-o sem o declarar, ou dá outro nome ao teu.`,
        );
      nomes[nome] = "jogo_" + nome;
      ha = true;
    }
  });
  if (outro)
    for (const nome of nomesDe(outro, defines).keys())
      if (!meus.some((m) => m?.has(nome)) && motor.some((m) => m.has(nome))) {
        nomes[nome] = "jogo_" + nome;
        ha = true;
      }
  const jogo = partes.map((p, i) => {
    let t = p.jogo;
    if (ha && t) for (const n in nomes) if (meus[i]?.has(n)) t = t.replace(palavra(n), nomes[n]);
    return t;
  });
  return { jogo, nomes: ha ? nomes : null };
}
