// Números aleatórios com semente: a mesma semente dá sempre o mesmo mundo.

/** Transforma um texto ou número numa semente de 32 bits. */
export function semear(s) {
  if (typeof s === "number") return s >>> 0;
  let h = 2166136261;
  for (const c of String(s)) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  return h >>> 0;
}

/**
 * const sorte = criarAcaso("nivel-3");
 * sorte.n()               0..1
 * sorte.entre(2, 5)       decimal
 * sorte.inteiro(1, 6)     inclui os dois extremos
 * sorte.escolher(lista)   sorte.baralhar(lista)   sorte.chance(0.2)
 * sorte.pesado({ moeda: 8, bau: 1 })
 */
export function criarAcaso(semente = Date.now()) {
  let a = semear(semente);
  const n = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const r = {
    semente,
    n,
    entre: (min, max) => min + n() * (max - min),
    inteiro: (min, max) => min + Math.floor(n() * (max - min + 1)),
    escolher: (lista) => lista[Math.floor(n() * lista.length)],
    chance: (p) => n() < p,
    /** Baralha a própria lista e devolve-a. */
    baralhar(lista) {
      for (let i = lista.length - 1; i > 0; i--) {
        const j = Math.floor(n() * (i + 1));
        [lista[i], lista[j]] = [lista[j], lista[i]];
      }
      return lista;
    },
    pesado(pesos) {
      const entradas = Object.entries(pesos);
      let resto = n() * entradas.reduce((s, [, p]) => s + p, 0);
      for (const [nome, p] of entradas) if ((resto -= p) < 0) return nome;
      return entradas[entradas.length - 1][0];
    },
  };
  return r;
}
