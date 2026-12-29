// As traduções de um jogo: junta tudo o que o jogador lê (cenas e código) e completa textos/<língua>.json. Nunca apaga nem troca o que já lá está.
import * as P from "./projetos.mjs";
import { tiposDe } from "./cenas.mjs";

const UM = new Set(["texto", "rotulo", "titulo", "dicaDoBotao", "legenda", "quem", "exemplo"]);
const POR_LINHA = new Set(["opcoes", "titulos", "itens"]);
const letras = (s) => /\p{L}{2}/u.test(s);
// t("...")   ui.aviso("...")   ui.anuncio("...", "...")   texto: "..."
const CODIGO = [
  /(?<![\w.$])t\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g,
  /\.(?:aviso|anuncio|legenda|escrever)\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g,
  /\b(?:texto|titulo|subtitulo|rotulo|quem|descricao|rodape)\s*:\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g,
];

export const validaLingua = (l) => /^[a-z]{2}(-[A-Z]{2})?$/.test(l);
/** Todos os textos do projeto: Map texto -> onde aparece primeiro. */
export async function textosDoProjeto(p) {
  const r = new Map();
  const junta = (s, onde) => {
    if (typeof s === "string" && letras(s) && !r.has(s)) r.set(s, onde);
  };
  const T = await tiposDe(p);
  for (const { caminho, pasta } of P.ficheiros(p)) {
    if (pasta || /^(motor|dist|textos|backoffice|node_modules)\//.test(caminho)) continue;
    if (caminho.endsWith(".cena.json")) {
      let j;
      try {
        j = JSON.parse(P.ler(p, caminho).texto);
      } catch {
        continue;
      } // o verificador diz o erro
      (function ver(n) {
        if (!n || typeof n !== "object") return;
        for (const { props } of Object.values(n.mudancas ?? {})) ver({ cena: n.cena, props });
        const props = { ...n.props };
        const info = T.tipos.get(n.tipo);
        // um texto por mudar não está no ficheiro, mas o jogador lê-o
        if (info && !n.cena)
          for (const [k, e] of Object.entries(info.props))
            if (e.tipo === "texto" && !(k in props)) props[k] = e.valor;
        for (const [k, v] of Object.entries(props))
          if (UM.has(k)) junta(v, caminho);
          else if (POR_LINHA.has(k) && typeof v === "string")
            v.split("\n").forEach((x) => junta(x.trim(), caminho));
        if (n.tipo === "Separadores" && !props.titulos)
          for (const f of n.filhos ?? []) junta(f.nome, caminho);
        for (const f of n.filhos ?? []) ver(f);
      })(j.raiz);
    } else if (/\.m?js$/.test(caminho)) {
      const c = P.ler(p, caminho).texto;
      for (const re of CODIGO)
        for (const [, aspas, s] of c.matchAll(re))
          if (aspas !== "`" || !s.includes("${"))
            junta(s.replace(/\\n/g, "\n").replace(/\\(.)/g, "$1"), caminho);
    }
  }
  return r;
}
const linguasDe = (p) => {
  const { j } = lerProjeto(p);
  return Array.isArray(j.linguas) && j.linguas.length ? j.linguas : ["pt"];
};
const lerProjeto = (p) => {
  const { texto, marca } = P.ler(p, "projeto.json");
  return { j: JSON.parse(texto), marca };
};
const lerLingua = (p, l) => {
  try {
    const { texto, marca } = P.ler(p, `textos/${l}.json`);
    return { j: JSON.parse(texto), marca };
  } catch (e) {
    if (e.codigo === 404) return { j: null };
    throw new P.Erro(`textos/${l}.json tem um erro: ${e.message}`);
  }
};

/** O que falta traduzir em cada língua: [{ lingua, ficheiro (false: não existe), total, faltam: [texto] }]. */
export async function estadoDosTextos(p) {
  const outras = linguasDe(p).slice(1);
  if (!outras.length) return [];
  const textos = await textosDoProjeto(p);
  return outras.map((lingua) => {
    const { j } = lerLingua(p, lingua);
    return {
      lingua,
      ficheiro: !!j,
      total: textos.size,
      faltam: [...textos.keys()].filter((s) => !j?.[s]),
    };
  });
}
/** Escolhe as línguas do jogo (a primeira é a dele) e completa os ficheiros: os textos novos entram vazios, e vazio mostra o original. */
export async function completarTextos(p, linguas = null) {
  if (linguas) {
    linguas = [...new Set(linguas.map((l) => String(l).trim()).filter(Boolean))];
    const ma = linguas.find((l) => !validaLingua(l));
    if (ma)
      throw new P.Erro(`«${ma}» não é uma língua: usa o código de duas letras (pt, en, es, fr)`);
    const { j, marca } = lerProjeto(p);
    if (linguas.length > 1) j.linguas = linguas;
    else delete j.linguas;
    P.gravar(p, "projeto.json", JSON.stringify(j, null, 2) + "\n", marca);
  }
  const estado = await estadoDosTextos(p);
  for (const e of estado) {
    const { j, marca } = lerLingua(p, e.lingua);
    const novos = e.faltam.filter((s) => !(s in (j ?? {})));
    if (j && !novos.length) continue;
    P.gravar(
      p,
      `textos/${e.lingua}.json`,
      JSON.stringify({ ...j, ...Object.fromEntries(novos.map((s) => [s, ""])) }, null, 2) + "\n",
      marca,
    );
  }
  return estado;
}
