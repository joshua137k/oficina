// Largar o que a cena anterior usava e já ninguém usa: ficheiros lidos, cenas, guiões e as texturas 2D deles.
// Corre depois de cada troca de cena, com «largarRecursos» no projeto.json. Um guião também o pode pedir:
// this.arvore.largarSemUso(). O que o código pediu com carregar() ou ler() nunca se larga.
import { TIPOS, usados } from "./cenas.js";
import { cacheDe } from "./materiais.js";
import { esquemaDe } from "./no3d.js";
import { ficheirosDoMaterial } from "./visuais.js";

/**
 * @typedef {import("./cenas.js").Biblioteca} Biblioteca
 * @typedef {{ ficheiros: number, cenas: number, guioes: number }} Largado Quantos de cada saíram da memória.
 */

/**
 * Tira da memória o que nenhum nó da árvore, cena guardada, guião vivo ou pedido do código refere.
 * @param {import("./index.js").ArvoreDeCenas} arvore
 * @returns {Largado}
 */
export function largarSemUso(arvore) {
  const biblioteca = arvore.cenas;
  const largado = { ficheiros: 0, cenas: 0, guioes: 0 };
  // uma cena a meio de ser lida ainda não diz de que ficheiros precisa: fica para a próxima
  if (biblioteca.aCarregar > 0) return largado;
  const precisos = oQueEPreciso(arvore);
  const largados = [];
  for (const [ficheiro, valor] of [...biblioteca._valores]) {
    if (precisos.has(ficheiro)) continue;
    largarTexturas2d(arvore.jogo.render, valor);
    biblioteca.esquecer(ficheiro);
    largados.push(ficheiro);
    largado.ficheiros++;
  }
  largarMateriais(arvore.jogo.render, largados);
  for (const [mapa, nome] of [
    [biblioteca.cenas, "cenas"],
    [biblioteca.guioes, "guioes"],
  ]) {
    for (const ficheiro of [...mapa.keys()]) {
      if (precisos.has(ficheiro)) continue;
      biblioteca.esquecer(ficheiro);
      largado[nome]++;
    }
  }
  return largado;
}

/**
 * Os nomes de tudo o que ainda é preciso. São textos: um a mais não faz mal, um a menos partia o jogo.
 * @param {import("./index.js").ArvoreDeCenas} arvore
 * @returns {Set<string>}
 */
function oQueEPreciso(arvore) {
  const precisos = new Set(arvore.cenas.fixos);
  juntarTextos(arvore.valores, precisos);
  juntarDaArvore(arvore.raiz, precisos);
  if (arvore._proximaCena) juntarDaArvore(arvore._proximaCena, precisos);
  // o conjunto cresce enquanto se percorre: o que se junta também é visto
  for (const nome of precisos) juntarDoFicheiro(arvore.cenas, nome, precisos);
  return precisos;
}

/** O que um nó vivo e os filhos referem, pelas propriedades e pelos campos do guião. */
function juntarDaArvore(no, precisos) {
  const Classe = no.constructor;
  const propriedades = {};
  for (const nome of Object.keys(esquemaDe(Classe))) propriedades[nome] = no[nome];
  juntarTextos(propriedades, precisos);
  for (const ficheiro of Classe.recursos?.(propriedades) ?? []) precisos.add(ficheiro);
  if (no.cena) precisos.add(no.cena);
  if (no.guiao) {
    precisos.add(no.guiao.ficheiro);
    for (const valor of Object.values(no.guiao)) juntarTextos(valor, precisos);
  }
  for (const filho of no.filhos) juntarDaArvore(filho, precisos);
}

/**
 * O que uma cena, um guião ou um material guardado precisa, para ficar inteiro.
 * @param {Biblioteca} biblioteca
 * @param {string} nome
 * @param {Set<string>} precisos
 */
function juntarDoFicheiro(biblioteca, nome, precisos) {
  const cena = biblioteca.cenas.get(nome);
  if (cena) {
    juntarTextos(cena, precisos);
    juntarDaDescricao(cena.raiz, precisos);
  }
  for (const ficheiro of biblioteca.guioes.get(nome)?.precarregar ?? []) precisos.add(ficheiro);
  const material = nome.endsWith(".material.json") ? biblioteca._valores.get(nome) : null;
  if (material) for (const ficheiro of ficheirosDoMaterial(material)) precisos.add(ficheiro);
}

// os ficheiros que um tipo de nó tira das propriedades por omissão não aparecem escritos na cena
function juntarDaDescricao(dados, precisos) {
  const Classe = TIPOS.get(dados.tipo ?? "No3D");
  if (Classe && !dados.cena) for (const ficheiro of usados(Classe, dados)) precisos.add(ficheiro);
  for (const filho of dados.filhos ?? []) juntarDaDescricao(filho, precisos);
}

/**
 * Junta todos os textos que há num valor de dados: texto, lista, objeto simples, Map ou Set.
 * @param {unknown} valor
 * @param {Set<string>} textos
 * @param {Set<object>} [vistos]
 */
function juntarTextos(valor, textos, vistos = new Set()) {
  if (typeof valor === "string") {
    textos.add(valor);
    const cardinal = valor.indexOf("#");
    if (cardinal > 0) textos.add(valor.slice(0, cardinal));
    return;
  }
  if (!valor || typeof valor !== "object" || vistos.has(valor)) return;
  // um nó ou a placa gráfica levariam o jogo inteiro atrás: só se entra em dados
  const tipo = Object.getPrototypeOf(valor);
  const simples = Array.isArray(valor) || tipo === Object.prototype || tipo === null;
  const colecao = valor instanceof Map || valor instanceof Set;
  if (!simples && !colecao) return;
  vistos.add(valor);
  for (const dentro of colecao ? valor.values() : Object.values(valor)) {
    juntarTextos(dentro, textos, vistos);
  }
}

/**
 * Os materiais das cenas guardam-se pelo nome dos ficheiros que usam, e seguram as imagens: saem com eles.
 * @param {object} render
 * @param {string[]} largados
 */
function largarMateriais(render, largados) {
  if (!render || !largados.length) return;
  const { materiais } = cacheDe(render);
  const nomes = largados.map((ficheiro) => JSON.stringify(ficheiro));
  for (const chave of [...materiais.keys()]) {
    if (nomes.some((nome) => chave.includes(nome))) materiais.delete(chave);
  }
}

/** O desenho 2D guarda uma textura por imagem: sem isto a imagem e a textura ficavam para sempre. */
function largarTexturas2d(render, imagem) {
  const cache = render?._cacheTex2d;
  if (!cache || !imagem || typeof imagem !== "object") return;
  const apagar = (textura) => {
    if (textura.t !== render.branco.t) render.gl.deleteTexture(textura.t);
    if (textura.n && textura.n !== render._normalPlana) render.gl.deleteTexture(textura.n);
  };
  for (const porNormais of cache.get(imagem)?.values() ?? []) {
    for (const textura of porNormais.values()) apagar(textura);
  }
  cache.delete(imagem);
  // a mesma imagem pode estar como mapa de normais de outra
  for (const porImagem of cache.values()) {
    for (const textura of porImagem.get(imagem)?.values() ?? []) apagar(textura);
    porImagem.delete(imagem);
  }
}
