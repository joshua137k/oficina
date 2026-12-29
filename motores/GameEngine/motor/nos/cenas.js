// Cenas como dados (o PackedScene do Godot): descrever, instanciar e guardar árvores de nós em JSON.
import { No } from "./no.js";
import { Area, Temporizador } from "./prontos.js";

const tipos = new Map([
  ["No", No],
  ["Area", Area],
  ["Temporizador", Temporizador],
]);

/** registarNo("Moeda", Moeda): para as cenas poderem criar esta classe. */
export function registarNo(nome, classe) {
  if (!(classe === No || classe.prototype instanceof No))
    throw new Error(`${nome} tem de ser uma classe que estende No`);
  tipos.set(nome, classe);
}

/**
 * const nivel = instanciar({ tipo: "No", nome: "nivel", filhos: [
 *   { tipo: "Moeda", nome: "m1", props: { x: 3, y: 1 }, grupos: ["moedas"] },
 * ] });
 */
export function instanciar(cena) {
  const Classe = tipos.get(cena.tipo ?? "No");
  if (!Classe) throw new Error(`tipo de nó não registado: ${cena.tipo} (usa registarNo)`);
  const no = new Classe(cena.nome ?? cena.tipo ?? "");
  Object.assign(no, structuredClone(cena.props ?? {}));
  for (const g of cena.grupos ?? []) no.grupo(g);
  for (const f of cena.filhos ?? []) no.juntar(instanciar(f));
  return no;
}

/** O contrário: guarda o nó e os filhos (as propriedades listadas em static exportar). */
export function serializar(no) {
  const tipo = [...tipos].find(([, c]) => c === no.constructor)?.[0];
  if (!tipo) throw new Error(`a classe ${no.constructor.name} não está registada (usa registarNo)`);
  const props = {};
  for (const p of no.constructor.exportar ?? [])
    if (no[p] !== undefined) props[p] = structuredClone(no[p]);
  const cena = { tipo, nome: no.nome };
  if (Object.keys(props).length) cena.props = props;
  if (no.grupos.size) cena.grupos = [...no.grupos];
  // os filhos que o próprio nó cria em entrar() marcam-se com guardar = false para não duplicarem
  const filhos = no.filhos.filter((f) => f.guardar !== false);
  if (filhos.length) cena.filhos = filhos.map(serializar);
  return cena;
}
