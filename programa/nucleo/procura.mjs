// Procurar em todo o projeto: nos textos e nos nós das cenas. O motor/ e o dist/ ficam de fora (ficheiros() já os tira).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as P from "./projetos.mjs";

const TEXTO = /\.(m?js|cena\.json|json|glsl|rs|toml|html?|css|md|txt|csv|svg|webmanifest)$/i;
const GRANDE = 4e6;
/** Um ficheiro onde se pode procurar e substituir texto? */
export const eDeTexto = (caminho, tamanho) => TEXTO.test(caminho) && tamanho <= GRANDE;
const semAcentos = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Um teste para uma linha: devolve [início, tamanho] ou null. Sem «igual», não liga a maiúsculas nem a acentos. */
function teste(texto, { igual = false, palavra = false } = {}) {
  const q = igual ? texto : semAcentos(texto.toLowerCase());
  const letra = /[\p{L}\p{N}_$]/u;
  return (linha) => {
    // sem acentos cada letra continua a ser uma só, menos nas raras que se partem: aí o sítio pode falhar uma letra, nunca a linha
    const l = igual ? linha : semAcentos(linha.normalize("NFC").toLowerCase());
    for (let i = l.indexOf(q); i >= 0; i = l.indexOf(q, i + 1))
      if (!palavra || (!letra.test(l[i - 1] ?? " ") && !letra.test(l[i + q.length] ?? " ")))
        return [i, q.length];
    return null;
  };
}
/** O bocado da linha à volta do que se encontrou. */
function trecho(linha, i, n) {
  const a = linha.length <= 180 ? 0 : Math.max(0, i - 50);
  const t = linha.slice(a, a + 180);
  const corta = t.length - t.trimStart().length;
  return {
    trecho: (a ? "…" : "") + t.trim() + (a + 180 < linha.length ? "…" : ""),
    em: i - a - corta + (a ? 1 : 0),
    n,
  };
}

/**
 * { nos: [{ ficheiro, caminho, indices, nome, tipo, onde, valor }], linhas: [{ ficheiro, linha, coluna, trecho, em, n }], mais }
 * indices: o caminho do nó por números, desde a raiz (os nomes podem repetir-se). abertos: { ficheiro: texto } do que está por guardar.
 */
export function procurar(
  p,
  texto,
  { igual = false, palavra = false, limite = 300, abertos = {} } = {},
) {
  texto = String(texto ?? "");
  if (!texto.trim()) throw new P.Erro("escreve o que queres procurar");
  if (texto.length > 200 || /[\r\n]/.test(texto))
    throw new P.Erro("procura uma linha só, com menos de 200 letras");
  limite = Math.max(1, Math.min(2000, Math.round(+limite || 300)));
  const acha = teste(texto, { igual, palavra });
  const r = { nos: [], linhas: [], mais: false, ficheiros: 0 };
  const cheio = () => (r.nos.length + r.linhas.length >= limite ? (r.mais = true) : false);
  // o backoffice/ traz a física do motor em Rust: vai para o fim, para não tapar o que é do jogo
  const doFim = (f) => +f.caminho.startsWith("backoffice/");
  for (const f of P.ficheiros(p).sort((a, b) => doFim(a) - doFim(b))) {
    if (f.pasta || !eDeTexto(f.caminho, f.tamanho)) continue;
    if (cheio()) break;
    let t;
    try {
      t =
        typeof abertos[f.caminho] === "string"
          ? abertos[f.caminho]
          : readFileSync(join(p.pasta, f.caminho), "utf8");
    } catch {
      continue;
    } // apagado entretanto
    r.ficheiros++;
    if (/\.cena\.json$/.test(f.caminho)) {
      let raiz = null;
      try {
        raiz = JSON.parse(t).raiz;
      } catch {
        /* uma cena estragada procura-se como texto */
      }
      if (raiz) {
        const ver = (n, caminho, indices) => {
          if (!n || typeof n !== "object" || cheio()) return;
          const da = (onde, valor) => {
            if (!cheio())
              r.nos.push({
                ficheiro: f.caminho,
                caminho,
                indices,
                nome: String(n.nome ?? ""),
                tipo: n.tipo ?? n.cena ?? "",
                onde,
                valor: String(valor).slice(0, 180),
              });
          };
          const dentro = (o, pre) => {
            for (const [k, v] of Object.entries(o ?? {})) {
              const s = typeof v === "string" ? v : JSON.stringify(v);
              if (acha(k) || acha(s)) da(pre + k, s);
            }
          };
          if (acha(String(n.nome ?? ""))) da("nome", n.nome);
          else if (acha(String(n.tipo ?? n.cena ?? ""))) da("tipo", n.tipo ?? n.cena);
          dentro(n.props, "");
          if (n.guiao) {
            if (acha(n.guiao.ficheiro ?? "")) da("guião", n.guiao.ficheiro);
            dentro(n.guiao.props, "guião: ");
          }
          for (const [sitio, mudanca] of Object.entries(n.mudancas ?? {}))
            dentro(mudanca, `lá dentro, ${sitio}: `);
          for (const g of n.grupos ?? []) if (acha(g)) da("grupo", g);
          for (const l of n.ligacoes ?? []) {
            const s = Object.values(l)
              .filter((x) => typeof x === "string")
              .join(" → ");
            if (acha(s)) da("ligação", s);
          }
          (n.filhos ?? []).forEach((x, i) =>
            ver(x, caminho + "/" + (x?.nome ?? "?"), [...indices, i]),
          );
        };
        ver(raiz, String(raiz.nome ?? ""), []);
        continue;
      }
    }
    const L = t.split(/\r?\n/);
    for (let i = 0; i < L.length && !cheio(); i++) {
      const m = acha(L[i]);
      if (m)
        r.linhas.push({
          ficheiro: f.caminho,
          linha: i + 1,
          coluna: m[0] + 1,
          ...trecho(L[i], ...m),
        });
    }
  }
  return r;
}
