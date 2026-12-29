// O que está aberto, partilhado por todos os painéis, e os avisos entre eles.
import { api } from "./base.js";

export const E = {
  p: null, // o projeto aberto
  ficheiros: [], // [{ caminho, tamanho | pasta }]
  abas: [],
  aba: null, // { tipo: "cena"|"codigo"|"ver", caminho, doc?, ... }
  vista: null,
  tipos: null, // a janela 3D e os tipos de nó do motor deste projeto
  guioes: new Map(), // ficheiro -> { props, sinais, metodos } | { erro }
  raizes: new Map(), // cena -> os dados da raiz (para cenas metidas dentro de outras)
  area: null, // nós copiados
  isolados: null, // ids dos nós que se veem sozinhos na vista 3D, ou null
  escondidosEditor: new Set(), // ids dos nós escondidos só no editor (não muda o ficheiro da cena)
  gerados: new Map(), // id do nó gerador -> { estado: "aGerar"|"pronto"|"erro", erro, filhos }
  geradoSel: null, // { paiId, caminho, no } quando o utilizador escolhe um nó gerado (só leitura)
  orcamento: { triangulos: 300000, chamadas: 150, memoriaMb: 256, msCpu: 16.6 },
  corre: null, // o jogo a correr
  linha: null,
  movimentos: null,
  medir: null, // painéis de baixo
};
const ouvintes = {};
export const quando = (nome, fn) => {
  (ouvintes[nome] ??= []).push(fn);
};
export const dizer = (nome, ...a) => {
  for (const f of ouvintes[nome] ?? []) f(...a);
};
export const doc = () => E.aba?.doc ?? null;
export const url = (caminho) => caminho.split("/").map(encodeURIComponent).join("/");
export const enderecoDe = (caminho) =>
  `${location.pathname.replace(/[^/]*$/, "")}p/${E.p.id}/${url(caminho)}`;

/** onde: { caminho, linha } põe um botão que abre esse sítio. */
export const saida = (tipo, texto, onde = null) => dizer("saida", tipo, texto, onde);

export async function lerFicheiros() {
  E.ficheiros = await api("ficheiros", { id: E.p.id });
  dizer("ficheiros");
}
export const existe = (c) => E.ficheiros.some((f) => f.caminho === c);
/** Um nome que ainda não existe: nomeNovo("guioes/porta", ".js"). */
export function nomeNovo(base, fim) {
  if (!existe(base + fim)) return base + fim;
  for (let i = 2; ; i++) if (!existe(base + i + fim)) return base + i + fim;
}

const aLer = new Set();
/** A raiz de uma cena usada dentro de outra. undefined enquanto se lê. */
export function raizDe(cena) {
  if (E.raizes.has(cena)) return E.raizes.get(cena);
  if (!aLer.has("c" + cena)) {
    aLer.add("c" + cena);
    api("ler", { id: E.p.id, caminho: cena })
      .then(
        (r) => JSON.parse(r.texto).raiz,
        () => null,
      )
      .then((r) => {
        aLer.delete("c" + cena);
        E.raizes.set(cena, r);
        dizer("info");
      });
  }
  return undefined;
}
export function guiaoDe(ficheiro) {
  if (!ficheiro) return null;
  if (E.guioes.has(ficheiro)) return E.guioes.get(ficheiro);
  if (E.vista && !aLer.has("g" + ficheiro)) {
    aLer.add("g" + ficheiro);
    E.vista
      .guiao(ficheiro)
      .catch((e) => {
        saida("erro", `${ficheiro}: ${e.message}`);
        return { erro: e.message, props: {}, sinais: [], metodos: [] };
      })
      .then((r) => {
        aLer.delete("g" + ficheiro);
        E.guioes.set(ficheiro, r);
        dizer("info");
      });
  }
  return undefined;
}
/** Tudo o que se sabe de um nó: tipo, propriedades por omissão, guião. */
export function infoDe(n) {
  let raiz = n;
  let props = {};
  let guiaoProps = {};
  let sinais = [];
  let cadeia = 0;
  const camadas = [n];
  if (n.deDentro) {
    // o que ele é na cena de onde vem, por baixo do que se muda nesta
    raiz = n.original;
    camadas.push(raiz);
  }
  while (raiz?.cena && cadeia++ < 8) {
    raiz = raizDe(raiz.cena);
    if (raiz) camadas.push(raiz);
  }
  const tipo = raiz?.tipo ?? (raiz ? "No3D" : null);
  const T = E.tipos?.tipos[tipo] ?? null;
  for (const [k, e] of Object.entries(T?.props ?? {})) props[k] = e.valor;
  for (const c of camadas.slice(1).reverse()) Object.assign(props, c.props);
  const g = camadas.find((c) => c.guiao?.ficheiro)?.guiao.ficheiro ?? null;
  const G = guiaoDe(g);
  for (const [k, e] of Object.entries(G?.props ?? {})) guiaoProps[k] = e.valor;
  for (const c of camadas.slice(1).reverse()) Object.assign(guiaoProps, c.guiao?.props);
  sinais = [...(T?.sinais ?? []), ...(G?.sinais ?? [])];
  return { tipo, T, props, guiao: g, guiaoSeu: !!n.guiao?.ficheiro, G, guiaoProps, sinais };
}
export const valorDe = (n, nome) => n.props?.[nome] ?? infoDe(n).props[nome];
