// Medir o jogo a sério, sem janela: quanto gasta e se deixa coisas para trás a cada troca de cena.
import { tiposDe } from "./cenas.mjs";
import { Erro } from "./projetos.mjs";
import { abrir, pausa } from "./ver.mjs";

/** O que se conta, e como se diz. folga: quanto pode subir por volta sem ser fuga (a memória do browser mexe-se sozinha). */
export const CONTAS = {
  texturas: { nome: "Texturas" },
  malhas: { nome: "Malhas" },
  buffers: { nome: "Buffers" },
  programas: { nome: "Shaders" },
  memoriaGpu: { nome: "Memória na placa", bytes: true, folga: 1024 },
  nos: { nome: "Nós na árvore" },
  grupos: { nome: "Nós em grupos" },
  animacoes: { nome: "Animações da árvore" },
  luzes: { nome: "Luzes" },
  modelos: { nome: "Modelos" },
  objetosQueSeguem: { nome: "Objetos presos à física" },
  corpos: { nome: "Corpos da física" },
  pagina: { nome: "Elementos na página" },
  soltos: { nome: "Elementos da página em memória" },
  ouvintes: { nome: "Ouvintes de eventos" },
  memoriaJs: { nome: "Memória do JavaScript", bytes: true, folga: 40 * 1024 },
};
/** Uma fuga sobe em quase todas as voltas. O que sobe uma vez e fica é memória guardada de propósito. */
export function sobe(valores, folga = 0) {
  let n = 0;
  for (let i = 1; i < valores.length; i++) if (valores[i] - valores[i - 1] > folga) n++;
  const voltas = valores.length - 1;
  return valores.at(-1) - valores[0] > folga * voltas && n >= Math.max(1, Math.ceil(voltas * 0.6));
}

async function abrirJogo(s, p, cena) {
  if (p.tipo === "app") throw new Erro("uma app sem cenas não se mede aqui");
  const T = await tiposDe(p);
  if (T.preso) throw new Erro("não abri o jogo, porque ficava preso: " + T.avisos.join("; "));
  const g = await abrir(
    `${s.enderecoDoJogo(p)}index.html${cena ? "?cena=" + encodeURIComponent(cena) : ""}`,
    { largura: 1280, altura: 720 },
  );
  try {
    if (
      !(await g.ate(
        "!!window.__arvore?.cena && (window.__motor?.tempo > 0.3 || window.__motor?.pausado)",
        p.rust ? 200000 : 30000,
      ))
    )
      throw new Erro(
        "o jogo não chegou a arrancar. " +
          (g.consola.find((x) => x.tipo === "erro")?.texto.split("\n")[0] ?? ""),
      );
    if (!(await g.avaliar("typeof __arvore.darUmaVolta === 'function'")))
      throw new Erro(
        "a cópia do motor deste projeto é antiga e não sabe medir: em Projeto, passa-o a usar o motor da Oficina",
      );
    return g;
  } catch (e) {
    await g.fechar();
    throw e;
  }
}

/** Quanto gasta o jogo, com guiões e física, durante uns segundos. */
export async function medirJogo(s, p, { cena = "", segundos = 3 } = {}) {
  const g = await abrirJogo(s, p, cena);
  try {
    await g.avaliar("void __arvore.diagnostico()");
    await pausa(Math.max(1, Math.min(3.5, segundos)) * 1000); // o medidor desliga-se ao fim de 4 s sem perguntas
    return {
      ...(await g.avaliar("__arvore.diagnostico(40)")),
      cena: await g.avaliar("__arvore.cena?.cena ?? ''"),
      consola: g.consola,
    };
  } finally {
    await g.fechar();
  }
}

/** Entra e sai da cena, com a memória limpa a cada volta. A primeira volta não conta: enche o que se guarda de propósito. */
export async function fugasDoJogo(s, p, { cena = "", vezes = 5, aoAndar = null } = {}) {
  const n = Math.max(3, Math.min(30, Math.round(+vezes || 5)));
  const g = await abrirJogo(s, p, cena);
  try {
    await g.pedir("Performance.enable");
    await g.pedir("Runtime.enable");
    const f = cena || (await g.avaliar("__arvore.cena.cena"));
    const voltas = [];
    if (!f) throw new Erro("o jogo não está numa cena em ficheiro");
    const contar = () =>
      Object.entries(CONTAS).map(([k, c]) => {
        const l = voltas.map((v) => v[k] ?? 0);
        return {
          chave: k,
          nome: c.nome,
          bytes: !!c.bytes,
          antes: l[0],
          depois: l.at(-1),
          voltas: l,
          fuga: sobe(l, c.folga),
        };
      });
    let ate = n;
    let duvida = false;
    for (let i = 0; i <= ate; i++) {
      const v = await g.avaliar(`__arvore.darUmaVolta(${JSON.stringify(f)})`);
      for (let k = 0; k < 2; k++) {
        await g.pedir("HeapProfiler.collectGarbage");
        await pausa(60);
      }
      const m = Object.fromEntries(
        (await g.pedir("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]),
      );
      const h = await g.pedir("Runtime.getHeapUsage"); // backingStorageSize: os arrays de números, que ficam fora da outra conta
      voltas.push({
        ...v,
        soltos: m.Nodes,
        ouvintes: m.JSEventListeners,
        memoriaJs: h.usedSize + (h.backingStorageSize ?? 0),
      });
      aoAndar?.(i, ate);
      // só a memória do JavaScript subiu: pode ser o browser ainda a aquecer. Dá mais voltas e conta só essas: uma fuga continua a subir
      if (i === ate && !duvida && contar().every((c) => c.fuga === (c.chave === "memoriaJs"))) {
        duvida = true;
        voltas.splice(0, voltas.length - 1);
        ate += Math.max(6, n);
      }
    }
    const contas = contar();
    return {
      ok: !contas.some((c) => c.fuga),
      cena: f,
      vezes: ate,
      contas,
      erros: g.consola
        .filter((x) => x.tipo === "erro" && !/favicon/.test(x.texto))
        .slice(0, 5)
        .map((x) => x.texto),
    };
  } finally {
    await g.fechar();
  }
}
