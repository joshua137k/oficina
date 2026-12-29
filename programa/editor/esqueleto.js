// Põe um movimento feito num esqueleto noutro com os mesmos nomes de ossos, para o ver antes de o juntar ao modelo.
// É a conta do Blender quando junta: o que o osso se afasta do repouso de lá, aplicado ao repouso de cá.
// Assim o que se vê é o que fica no ficheiro (testes/testar-movimentos.mjs compara os dois).
const vezes = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const inverso = (q) => [-q[0], -q[1], -q[2], q[3]];
const rodar = (q, v) => vezes(vezes(q, [...v, 0]), inverso(q)).slice(0, 3);

/** Os nomes dos ossos de um modelo já lido: os das peles. */
export const ossosDe = (g) =>
  [...new Set(g.peles.flatMap((p) => p.juntas))].map((i) => g.nos[i].nome);

/**
 * alvo: o modelo. fonte: o ficheiro do movimento. Devolve { clip: { duracao, canais }, ossos, faltam }:
 * o clip serve em alvo.animacoes; faltam são os ossos do movimento que o modelo não tem (esses não mexem nada).
 */
export function porNoEsqueleto(alvo, fonte) {
  const a = Object.values(fonte.animacoes)[0];
  const de = new Map(alvo.nos.map((n, i) => [n.nome, i]));
  const sabidos = new Set(ossosDe(alvo));
  const canais = [];
  const certos = new Set();
  const faltam = new Set();
  if (!a) throw new Error("este ficheiro não tem nenhum movimento");
  for (const c of a.canais) {
    if (c.alvo === "f") continue; // as caras são do modelo de onde vêm: não se passam a outro
    const f = fonte.nos[c.no];
    const i = sabidos.has(f.nome) ? de.get(f.nome) : -1;
    if (i < 0) {
      faltam.add(f.nome);
      continue;
    }
    certos.add(f.nome);
    const n = alvo.nos[i];
    const k = c.alvo === "r" ? 4 : 3;
    const troca = vezes(n.r, inverso(f.r));
    const v = new Float32Array(c.valores.length);
    const cubica = c.modo === "CUBICSPLINE";
    for (let o = 0, j = 0; o < v.length; o += k, j++) {
      const x = Array.from(c.valores.subarray(o, o + k));
      const derivada = cubica && j % 3 !== 1; // numa derivada não há repouso para somar
      const y =
        c.alvo === "r"
          ? vezes(troca, x)
          : c.alvo === "t"
            ? rodar(troca, derivada ? x : x.map((q, e) => q - f.t[e])).map((q, e) =>
                derivada ? q : q + n.t[e],
              )
            : x.map((q, e) => (q / (f.s[e] || 1)) * n.s[e]);
      v.set(y, o);
    }
    canais.push({ ...c, no: i, valores: v });
  }
  return { clip: { duracao: a.duracao, canais }, ossos: certos.size, faltam: [...faltam] };
}
