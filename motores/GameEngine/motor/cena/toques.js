// Várias formas, um só «entrou»: conta os pares de corpos que se tocam entre um nó e outro.

/**
 * Regista um toque que começou ou acabou e diz se o sinal deve sair: «entrou» só no primeiro par que toca,
 * «saiu» só quando já nenhum par toca. Os pares de corpos que entretanto foram removidos não contam.
 * @param {object} no O nó que vai emitir o sinal.
 * @param {object} quem O nó do outro lado.
 * @param {import("../core/fisica.js").Corpo} meu
 * @param {import("../core/fisica.js").Corpo} outro
 * @param {boolean} comecou
 * @returns {boolean}
 */
export function mudouOToque(no, quem, meu, outro, comecou) {
  const toques = (no._toques ??= new Map());
  const antes = (toques.get(quem) ?? []).filter(([a, b]) => a.vivo && b.vivo);
  const restantes = antes.filter(([a, b]) => a !== meu || b !== outro);
  const agora = comecou ? [...restantes, [meu, outro]] : restantes;
  if (agora.length) toques.set(quem, agora);
  else toques.delete(quem);
  return comecou ? !antes.length : !agora.length;
}
