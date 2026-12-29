// Quem usa um ficheiro ou o nome de um nó. As cenas, o projeto.json e o app.json acertam-se; o código só se avisa, com a linha.
import { existsSync, readFileSync, renameSync, statSync, mkdirSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import * as P from "./projetos.mjs";

const CODIGO = /\.(m?js|html?|css|gltf|json|glsl|webmanifest)$/i;
const SO_JS = /\.m?js$/i;
const acerta = (c) =>
  c === "projeto.json" || c === "app.json" || /\.(cena|material|tema)\.json$/.test(c);
const lidos = (p, rx) =>
  P.ficheiros(p)
    .filter(
      (f) =>
        !f.pasta && f.tamanho < 4e6 && rx.test(f.caminho) && !f.caminho.startsWith("backoffice/"),
    )
    .map((f) => f.caminho);
const chaveDe = (c) => c.replace(/^\.\//, "").toLowerCase(); // no Windows, maiúsculas e minúsculas são o mesmo ficheiro

/** Os textos entre aspas de um ficheiro, com a linha: { linha, texto, trecho, modelo }. Salta os comentários de linha inteira. */
function* literais(t, css) {
  const L = t.split(/\r?\n/);
  for (let i = 0; i < L.length; i++) {
    if (/^\s*(\/\/|\*|\/\*)/.test(L[i])) continue;
    for (const m of L[i].matchAll(/(["'`])((?:\\.|(?!\1).)*)\1/g))
      yield { linha: i + 1, texto: m[2], trecho: L[i].trim(), modelo: m[1] === "`" };
    if (css)
      for (const m of L[i].matchAll(/url\(\s*([^"')\s]+)\s*\)/g))
        yield { linha: i + 1, texto: m[1], trecho: L[i].trim(), modelo: false };
  }
}
const curto = (t) => (t.length > 140 ? t.slice(0, 137) + "..." : t);

/** Guiões que falam de nós com estes nomes: [{ ficheiro, linha, trecho, de, para }]. nomes: [{ de, para }]. */
export function guioesComNos(p, nomes) {
  const l = [];
  if (!nomes.length) return l;
  for (const f of lidos(p, SO_JS))
    for (const x of literais(readFileSync(join(p.pasta, f), "utf8"))) {
      const partes = x.texto.split("/");
      const n = nomes.find((q) => partes.includes(q.de));
      if (!n || (partes.length > 1 && /\.\w{2,5}$/.test(x.texto))) continue; // é um ficheiro
      if (
        partes.length === 1 &&
        !/\b(obter|encontrar|seguir|filho|tipo\s*:\s*["']no["'])|\.nome\b/.test(x.trecho)
      )
        continue; // um texto qualquer
      l.push({
        ficheiro: f,
        linha: x.linha,
        trecho: curto(x.trecho),
        de: x.texto,
        para: partes.map((q) => (q === n.de ? n.para : q)).join("/"),
      });
    }
  return l;
}

/** Troca os textos de um JSON que são um destes ficheiros, sem mexer em mais nada do ficheiro. */
export function trocarNoJson(t, mapa) {
  let vezes = 0;
  const texto = t.replace(/"(?:[^"\\]|\\.)*"(\s*:)?/g, (s, chave) => {
    if (chave) return s;
    let v;
    try {
      v = JSON.parse(s);
    } catch {
      return s;
    }
    const para = mapa.get(chaveDe(v));
    if (!para) return s;
    vezes++;
    return JSON.stringify((v.startsWith("./") ? "./" : "") + para);
  });
  return { texto, vezes };
}

/**
 * Muda o nome ou o sítio de um ficheiro ou pasta, e tudo o que aponta para ele.
 * Devolve { mapa: [[de, para]], mudados: [{ caminho, marca, vezes }], avisos: [{ ficheiro, linha, trecho, de, para }] }.
 */
export function mudarFicheiro(p, de, para) {
  const limpo = (c) =>
    posix.normalize(String(c).replaceAll("\\", "/")).replace(/^\.\//, "").replace(/\/+$/, "");
  de = limpo(de);
  para = limpo(para);
  const a = P.paraEscrever(p, de);
  const b = P.paraEscrever(p, para);
  if (!existsSync(a)) throw new P.Erro("não existe: " + de, 404);
  if (existsSync(b) && a.toLowerCase() !== b.toLowerCase())
    throw new P.Erro("já existe: " + para, 409);
  if ((para + "/").startsWith(de + "/") && para !== de)
    throw new P.Erro("uma pasta não pode ir para dentro dela própria");
  const pasta = statSync(a).isDirectory();
  const todos = P.ficheiros(p)
    .filter((f) => !f.pasta)
    .map((f) => f.caminho);
  const mapa = new Map(
    todos
      .filter((c) => (pasta ? c.startsWith(de + "/") : c === de))
      .map((c) => [chaveDe(c), para + c.slice(de.length)]),
  );
  const novoDe = (c) => mapa.get(chaveDe(c)) ?? c;

  // 1. tudo pensado antes de mexer no disco
  const escrever = [];
  const avisos = [];
  for (const f of lidos(p, CODIGO)) {
    const t = readFileSync(join(p.pasta, f), "utf8");
    if (acerta(f)) {
      const r = trocarNoJson(t, mapa);
      if (r.vezes)
        escrever.push({ de: f, caminho: novoDe(f), texto: r.texto, vezes: r.vezes, antes: t });
      continue;
    }
    const aqui = posix.dirname(f);
    const la = posix.dirname(novoDe(f));
    for (const x of literais(t, /\.(css|html?)$/i.test(f))) {
      const s = x.texto.replace(/[?#].*$/, "");
      const avisar = (novo) =>
        avisos.push({
          ficheiro: novoDe(f),
          linha: x.linha,
          trecho: curto(x.trecho),
          de: x.texto,
          para: novo,
        });
      if (!s || /^(\w+:|\/\/|data:)/.test(s)) continue;
      if (x.modelo && s.includes("${")) {
        // `recursos/${nome}.glb`: só se sabe o princípio
        const inicio = chaveDe(s.slice(0, s.indexOf("${")));
        if (inicio.includes("/") && [...mapa.keys()].some((c) => c.startsWith(inicio)))
          avisar(null);
        continue;
      }
      if (
        pasta &&
        [chaveDe(s), chaveDe(posix.join(aqui, s))].some(
          (c) => c.replace(/\/$/, "") === chaveDe(de),
        ) &&
        s.includes("/")
      ) {
        avisar(para + (s.endsWith("/") ? "/" : ""));
        continue;
      }
      const direto = mapa.get(chaveDe(s));
      if (direto && !/^\.\.?\//.test(s)) {
        avisar(direto);
        continue;
      }
      // caminhos a partir do próprio ficheiro: import "./x.js", src="recursos/a.png", uri de um .gltf
      if (!/^\.\.?\//.test(s) && !/\.(html?|css|gltf)$/i.test(f)) continue;
      const alvo = posix.join(aqui, s);
      if (!/\.\w+$/.test(alvo) || alvo.startsWith("..") || !existsSync(P.resolver(p, alvo)))
        continue;
      let r = posix.relative(la, novoDe(alvo));
      if (/^\.\.?\//.test(s) && !r.startsWith(".")) r = "./" + r;
      if (posix.join(la, s) !== novoDe(alvo)) avisar(r);
    }
  }

  // 2. o disco. Se alguma coisa falhar, fica como estava
  mkdirSync(dirname(b), { recursive: true });
  renameSync(a, b);
  const mudados = [];
  try {
    for (const e of escrever)
      mudados.push({ caminho: e.caminho, vezes: e.vezes, ...P.gravar(p, e.caminho, e.texto) });
  } catch (x) {
    for (const e of escrever.slice(0, mudados.length))
      try {
        P.gravar(p, e.caminho, e.antes);
      } catch {
        /* o erro de baixo diz o resto */
      }
    renameSync(b, a);
    throw new P.Erro("não consegui acertar as ligações, e por isso não mudei o nome: " + x.message);
  }
  return {
    mapa: [...mapa].map(([c, n]) => [todos.find((t) => chaveDe(t) === c) ?? c, n]),
    mudados,
    avisos,
  };
}
export const textoDoAviso = (a) =>
  `${a.ficheiro}:${a.linha}  ${a.trecho}\n    «${a.de}»${a.para ? ` devia passar a «${a.para}»` : " pode deixar de encontrar o ficheiro"}`;
