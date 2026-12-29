// Pontos 11, 12 e 13 da Parte B: juntar no jogo, nós geradores com semente, e medir/diagnosticar/fugas/verificar cenas.
//   node testes/testar-parte-b.mjs [pasta para as imagens]
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = dirname(fileURLToPath(import.meta.url));
const obra = mkdtempSync(join(tmpdir(), "oficina-b1113-"));
process.env.OFICINA_CASA = join(obra, "casa");
process.env.OFICINA_SEM_BROWSER = "1";
mkdirSync(process.env.OFICINA_CASA);

const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const { verificarProjeto } = await import("../programa/nucleo/verificar.mjs");
const { Filho } = await import("../programa/nucleo/filho.mjs");
const P = await import("../programa/nucleo/projetos.mjs");

const fotos = process.argv[2] ?? null;
const s = await criarServidor({});
const pasta = join(obra, "jogo");
let passou = 0;
let falhou = 0;
const ve = (nome, ok, extra = "") => {
  ok ? passou++ : falhou++;
  console.log(
    `${ok ? "  certo  " : "FALHOU   "}${nome}${ok ? "" : "  " + JSON.stringify(extra).slice(0, 500)}`,
  );
};
const post = async (n, d = {}) => {
  const r = await fetch(s.url + "api/" + n, { method: "POST", body: JSON.stringify(d) });
  const j = await r.json();
  if (!r.ok) throw Object.assign(new Error(j.erro), { codigo: r.status });
  return j;
};

const p = await post("criar", { tipo: "jogo", nome: "ParteB", pasta });

// módulo com um nó Gerador de exemplo (tipo Masmorra) que gera salas de forma determinística e assíncrona
writeFileSync(
  join(pasta, "nos-gen.js"),
  `import { Gerador, Malha, No3D, P, registarTipo } from "./motor/cena/index.js";

export class MasmorraTeste extends Gerador {
  static descricao = "Dungeon de ensaio gerada por semente.";
  static props = {
    tema: P.opcao("cripta", ["cripta", "torre"], { grupo: "Dungeon" }),
    nivel: P.inteiro(1, { grupo: "Dungeon", min: 1, max: 20 }),
    atrasoMs: P.inteiro(0, { grupo: "Dungeon", min: 0, max: 2000 }),
  };
  async gerar(semente, rng) {
    if (this.atrasoMs > 0) await new Promise((ok) => setTimeout(ok, this.atrasoMs));
    const cor = this.tema === "torre" ? "#8899bb" : "#8b6b50";
    const salas = 3 + this.nivel;
    const grupo = new No3D("Salas");
    for (let i = 0; i < salas; i++) {
      const x = Math.round((rng() * 12 - 6) * 10) / 10;
      const z = Math.round((rng() * 12 - 6) * 10) / 10;
      const forma = rng.escolher(["caixa", "cilindro", "cone"]);
      grupo.juntar(new Malha("Sala_" + (i + 1), { forma, pos: [x, 0.5, z], tamanho: [1.5, 1, 1.5], cor }));
    }
    return grupo;
  }
}
registarTipo("MasmorraTeste", MasmorraTeste, "Dungeon");
`,
);

// guião gerador para testar um nó Gerador genérico com guião
writeFileSync(
  join(pasta, "guioes/pilares.js"),
  `import { Guiao, Malha } from "../motor/cena/index.js";
export default class extends Guiao {
  gerar(semente, rng) {
    const lista = [];
    for (let i = 0; i < 4; i++) {
      lista.push(new Malha("Pilar_" + (i + 1), { forma: "cilindro", pos: [i * 2 - 3, 1, -6], tamanho: [0.5, 1 + rng() * 2, 0.5], cor: "#aabbcc" }));
    }
    return lista;
  }
}
`,
);

// atualiza projeto.json com o módulo e um orçamento próprio
const pjPath = join(pasta, "projeto.json");
const pj = JSON.parse(readFileSync(pjPath, "utf8"));
pj.modulos = ["nos-gen.js"];
pj.orcamento = { triangulos: 250000, chamadas: 120, memoriaMb: 128 };
writeFileSync(pjPath, JSON.stringify(pj, null, 2));

// cena do ponto 11: várias formas diferentes (caixa, cilindro, cone, esfera) com o mesmo material em 2 zonas + um corpo dinâmico
const pecas = [];
const formas = ["caixa", "cilindro", "cone", "esfera"];
const cores = ["#cc4444", "#44aa66", "#4477cc", "#ddaa33"];
for (let i = 0; i < 20; i++) {
  const zona = i < 10 ? 0 : 40; // duas zonas separadas (tamanhoZona = 28)
  pecas.push({
    tipo: "Malha",
    nome: "Peca_" + i,
    props: {
      forma: formas[i % formas.length],
      pos: [zona + (i % 5) * 2.2, 0.5, Math.floor((i % 10) / 5) * 2.5],
      tamanho: [1.2, 1.2, 1.2],
      cor: cores[i % cores.length],
      lados: 12 + (i % 4) * 2, // geometrias distintas -> sem juntar seriam 16 chamadas distintas!
      colisao: i === 0 ? "fixa" : "nenhuma",
    },
  });
}
// peça dinâmica que NÃO deve ser fundida
pecas.push({
  tipo: "CorpoDinamico",
  nome: "BolaSolta",
  props: { pos: [0, 4, 0] },
  filhos: [{ tipo: "Malha", nome: "BolaMalha", props: { forma: "esfera", cor: "#ff00ff" } }],
});

const cenaJuntar = (ligado, zona = 28) => ({
  formato: 1,
  raiz: {
    tipo: "No3D",
    nome: "Raiz",
    filhos: [
      { tipo: "Sol", nome: "Sol", props: { pos: [0, 12, 0], rot: [-45, 30, 0], sombra: false } },
      { tipo: "Camara", nome: "Camara", props: { pos: [20, 18, 42], rot: [-22, 0, 0] } },
      {
        tipo: "No3D",
        nome: "Cidade",
        props: { juntarNoJogo: ligado, tamanhoZona: zona },
        filhos: pecas,
      },
    ],
  },
});

writeFileSync(
  join(pasta, "cenas/sem-juntar.cena.json"),
  JSON.stringify(cenaJuntar(false, 28), null, 2),
);
writeFileSync(
  join(pasta, "cenas/com-juntar.cena.json"),
  JSON.stringify(cenaJuntar(true, 28), null, 2),
);
writeFileSync(
  join(pasta, "cenas/juntar-uma-zona.cena.json"),
  JSON.stringify(cenaJuntar(true, 0), null, 2),
);

// cena do ponto 12: MasmorraTeste + Gerador com guião
writeFileSync(
  join(pasta, "cenas/geradores.cena.json"),
  JSON.stringify(
    {
      formato: 1,
      raiz: {
        tipo: "No3D",
        nome: "Raiz",
        filhos: [
          { tipo: "Sol", nome: "Sol", props: { pos: [0, 12, 0], rot: [-45, 30, 0] } },
          { tipo: "Camara", nome: "Camara", props: { pos: [0, 12, 18], rot: [-30, 0, 0] } },
          {
            tipo: "MasmorraTeste",
            nome: "Masmorra",
            props: { tema: "cripta", nivel: 2, semente: "a1", juntarNoJogo: true, tamanhoZona: 0 },
          },
          {
            tipo: "Gerador",
            nome: "Pilares",
            props: { semente: "p1" },
            guiao: { ficheiro: "guioes/pilares.js" },
          },
        ],
      },
    },
    null,
    2,
  ),
);

try {
  // ---------- PONTO 11: Juntar no jogo ----------
  console.log("\nPonto 11: Juntar no jogo");
  const medirJogo = async (cena) => {
    const g = await abrir(`${s.enderecoDoJogo(p)}index.html?cena=${encodeURIComponent(cena)}`, {
      largura: 800,
      altura: 500,
    });
    await g.ate("window.__motor?.tempo > 0.4", 25000);
    await pausa(300);
    const info = await g.avaliar(`(() => {
      const c = __arvore.cena.obter("Cidade");
      const bola = __arvore.cena.obter("Cidade/BolaSolta/BolaMalha");
      const p0 = __arvore.cena.obter("Cidade/Peca_0");
      return {
        chamadas: __motor.render.estatisticas.chamadas,
        triangulos: __motor.render.estatisticas.triangulos,
        resumo: c._juntasResumo ?? null,
        bolaViva: !!(bola?.objetos?.[0]?.vivo && bola.objetos[0].visivel),
        p0Corpo: !!p0?.corpo,
        zonasLimites: (c._juntos ?? []).every((j) => !!j.geo.limites),
      };
    })()`);
    const erros = g.consola.filter((x) => x.tipo === "erro" && !/favicon/.test(x.texto));
    await g.fechar();
    return { info, erros };
  };

  const semJ = await medirJogo("cenas/sem-juntar.cena.json");
  const comJ = await medirJogo("cenas/com-juntar.cena.json");
  const umaZ = await medirJogo("cenas/juntar-uma-zona.cena.json");
  console.log(
    `  medido: sem juntar = ${semJ.info.chamadas} chamadas, com juntar (28 m) = ${comJ.info.chamadas} chamadas, 1 zona (0 m) = ${umaZ.info.chamadas} chamadas`,
  );

  ve("sem juntar: 0 erros na consola", !semJ.erros.length, semJ.erros);
  ve("com juntar (28 m): 0 erros na consola", !comJ.erros.length, comJ.erros);
  ve(
    "juntar reduz chamadas de desenho no jogo",
    comJ.info.chamadas < semJ.info.chamadas && umaZ.info.chamadas < comJ.info.chamadas,
    { sem: semJ.info.chamadas, com: comJ.info.chamadas, uma: umaZ.info.chamadas },
  );
  ve(
    "agrupa 20 peças em 2 zonas (28 m)",
    comJ.info.resumo?.antes === 20 &&
      comJ.info.resumo?.depois === 2 &&
      comJ.info.resumo?.zonas === 2,
    comJ.info.resumo,
  );
  ve(
    "tamanhoZona = 0 junta tudo numa só malha",
    umaZ.info.resumo?.antes === 20 &&
      umaZ.info.resumo?.depois === 1 &&
      umaZ.info.resumo?.zonas === 1,
    umaZ.info.resumo,
  );
  ve(
    "os triângulos desenhados mantêm-se iguais",
    comJ.info.triangulos === semJ.info.triangulos && umaZ.info.triangulos === semJ.info.triangulos,
    { sem: semJ.info.triangulos, com: comJ.info.triangulos, uma: umaZ.info.triangulos },
  );
  ve("peças dinâmicas (CorpoDinamico) não são fundidas", comJ.info.bolaViva === true, comJ.info);
  ve("colisões fixas continuam ativas após fundir", comJ.info.p0Corpo === true, comJ.info);
  ve(
    "cada zona fundida tem caixa de limites para corte da câmara",
    comJ.info.zonasLimites === true,
    comJ.info,
  );

  // no editor as peças continuam separadas
  const v = await abrir(s.enderecoDaVista(p), { largura: 800, altura: 500 });
  await v.ate("!!window.vista", 25000);
  const cJson = JSON.parse(readFileSync(join(pasta, "cenas/com-juntar.cena.json"), "utf8"));
  let nid = 1;
  (function num(x) {
    x._id = nid++;
    x.filhos?.forEach(num);
  })(cJson.raiz);
  await v.avaliar(`vista.montar(${JSON.stringify(cJson.raiz)})`);
  await pausa(300);
  const edJ = await v.avaliar(
    `(() => { const c = vista.arvore.cena.obter("Cidade"); return { resumo: c._juntasResumo ?? null, p0Viva: !!vista.arvore.cena.obter("Cidade/Peca_0")?.objetos?.[0]?.vivo }; })()`,
  );
  ve(
    "no editor as peças ficam separadas (não funde)",
    edJ.resumo === null && edJ.p0Viva === true,
    edJ,
  );
  await v.fechar();

  // fugas ao trocar uma cena com juntarNoJogo N vezes no jogo
  const gFuga = await abrir(
    `${s.enderecoDoJogo(p)}index.html?cena=${encodeURIComponent("cenas/com-juntar.cena.json")}`,
    { largura: 640, altura: 360 },
  );
  await gFuga.ate("window.__motor?.tempo > 0.4", 25000);
  const fugaJogo = await gFuga.avaliar("__arvore.testarFugas(4)");
  ve("juntarNoJogo: 0 fugas após 4 trocas de cena no jogo", fugaJogo.ok, fugaJogo.diferenca);
  await gFuga.fechar();

  // ---------- PONTO 12: Nós geradores ----------
  console.log("\nPonto 12: Nós geradores com semente");
  const gGen = await abrir(
    `${s.enderecoDoJogo(p)}index.html?cena=${encodeURIComponent("cenas/geradores.cena.json")}`,
    { largura: 800, altura: 500 },
  );
  await gGen.ate("window.__motor?.tempo > 0.4", 25000);
  await pausa(300);
  const genJogo = await gGen.avaliar(`(() => {
    const m = __arvore.cena.obter("Masmorra");
    const pi = __arvore.cena.obter("Pilares");
    const posA = m._gerados[0]?.filhos.map((f) => f.pos.join(",")).join("|");
    return {
      salas: m._gerados[0]?.filhos.length ?? 0,
      junto: m._juntasResumo,
      pilares: pi._gerados.length,
      posA,
      todosMarcados: m._gerados[0]?.filhos.every((f) => f._gerado === true),
    };
  })()`);
  ve(
    "subclasse de Gerador cria nós e compõe com juntarNoJogo",
    genJogo.salas === 5 &&
      genJogo.junto?.antes === 5 &&
      genJogo.junto?.depois === 1 &&
      genJogo.todosMarcados,
    genJogo,
  );
  ve("nó Gerador com guião também gera filhos", genJogo.pilares === 4, genJogo);
  const det = await gGen.avaliar(`(async () => {
    const m = __arvore.cena.obter("Masmorra");
    const a1 = m._gerados[0].filhos.map((f) => f.pos.join(",")).join("|");
    m.definir("semente", "b2");
    await m._promessaGerar;
    const b2 = m._gerados[0].filhos.map((f) => f.pos.join(",")).join("|");
    m.definir("semente", "a1");
    await m._promessaGerar;
    const a1DeNovo = m._gerados[0].filhos.map((f) => f.pos.join(",")).join("|");
    return { mudou: a1 !== b2, deterministico: a1 === a1DeNovo };
  })()`);
  ve(
    "semente é determinística e mudar a semente muda o conteúdo",
    det.mudou && det.deterministico,
    det,
  );
  await gGen.fechar();

  // no editor: árvore só leitura, aviso «a gerar», botão «Outra semente», gravação sem nós gerados
  const ed = await abrir(s.url + "#" + p.id, { largura: 1440, altura: 860, quadros: true });
  const js = (x) => ed.avaliar(x);
  await ed.ate("!!window.__oficina?.E.vista", 35000);
  await js("__oficina.acoes.abrir('cenas/geradores.cena.json')");
  await ed.ate("document.querySelectorAll('.arvore .item.gerado').length >= 5", 15000);
  const arvoreInfo = await js(`(() => {
    const g = [...document.querySelectorAll('.arvore .item.gerado')];
    return { quantos: g.length, nomes: g.map((x) => x.innerText.trim()), arrastavel: g.some((x) => x.draggable) };
  })()`);
  ve(
    "editor mostra os nós gerados na árvore, sem arrastar",
    arvoreInfo.quantos >= 9 &&
      !arvoreInfo.arrastavel &&
      arvoreInfo.nomes.some((n) => n.startsWith("Sala_1")),
    arvoreInfo,
  );

  // clicar num nó gerado mostra o Inspetor em modo só leitura
  await js("document.querySelector('.arvore .item.gerado').click()");
  await pausa(250);
  const inspG = await js("document.querySelector('[aria-label=\"Inspetor\"]')?.innerText ?? ''");
  ve(
    "escolher um nó gerado abre o Inspetor só para leitura",
    /só leitura/.test(inspG) && /Ir para o gerador/.test(inspG),
    inspG.slice(0, 250),
  );

  // escolher o gerador, ver «Outra semente», carregar e confirmar mudança + Ctrl+Z
  await js(
    "[...document.querySelectorAll('[aria-label=\"Inspetor\"] .bt')].find((b) => b.innerText.trim() === 'Ir para o gerador').click()",
  );
  await pausa(250);
  const sementeAntes = await js("__oficina.E.aba.doc.escolhido.props.semente");
  const temBotao = await js(
    "[...document.querySelectorAll('[aria-label=\"Inspetor\"] .bt')].some((b) => b.innerText.trim() === 'Outra semente')",
  );
  ve("Inspetor do gerador tem botão «Outra semente»", temBotao);
  await js(
    "[...document.querySelectorAll('[aria-label=\"Inspetor\"] .bt')].find((b) => b.innerText.trim() === 'Outra semente').click()",
  );
  await pausa(400);
  const sementeDepois = await js("__oficina.E.aba.doc.escolhido.props.semente");
  ve("«Outra semente» sorteia uma nova semente", sementeDepois && sementeDepois !== sementeAntes, {
    sementeAntes,
    sementeDepois,
  });
  const gravado = await js("__oficina.E.aba.doc.texto()");
  ve(
    "a cena guardada só guarda os parâmetros, nunca os filhos gerados",
    gravado.includes('"semente"') && !gravado.includes("Sala_1") && !gravado.includes("Pilar_1"),
  );

  // aviso «A gerar…» com geração lenta
  await js(
    "const d = __oficina.E.aba.doc, id = d.escolhido._id; d.definir([id], 'atrasoMs', 700, 0, false);",
  );
  await pausa(180);
  const viuGerar = await js(
    "!document.querySelector('.gerar-aviso')?.hidden || [...document.querySelectorAll('.marca-gerar')].some((x) => /a gerar/i.test(x.innerText))",
  );
  ve("mostra aviso «A gerar…» enquanto um gerador assíncrono corre", viuGerar);
  await pausa(900);
  const acabouGerar = await js("document.querySelector('.gerar-aviso')?.hidden === true");
  ve("o aviso desaparece quando a geração acaba", acabouGerar);
  if (fotos) writeFileSync(join(fotos, "b12-gerador.png"), await ed.imagem());

  // ---------- PONTO 13: Medir, orçamento, fugas e verificar cenas ----------
  console.log("\nPonto 13: Medir e diagnosticar");
  // abre o painel Medir carregando nos números da barra em baixo
  await js("document.querySelector('.numeros-bt').click()");
  await ed.ate("document.querySelector('.medir:not([hidden]) .medir-cartao') !== null", 10000);
  await pausa(400);
  const medirTexto = await js("document.querySelector('.medir').innerText");
  ve(
    "painel Medir mostra CPU, GPU, chamadas, triângulos, memória e gasto por nó",
    /CPU/.test(medirTexto) &&
      /GPU/.test(medirTexto) &&
      /Chamadas/.test(medirTexto) &&
      /Triângulos/.test(medirTexto) &&
      /Memória na placa/.test(medirTexto) &&
      /Gasto por nó/.test(medirTexto),
    medirTexto.slice(0, 350),
  );
  ve(
    "mostra o orçamento configurado em projeto.json (250 000 / 120)",
    /250/.test(medirTexto) && /120/.test(medirTexto),
    medirTexto.slice(0, 200),
  );
  if (fotos) writeFileSync(join(fotos, "b13-medir.png"), await ed.imagem());

  // orçamento apertado faz acender o aviso
  await js("__oficina.E.orcamento.chamadas = 1;");
  await ed.ate("document.querySelector('.numeros-bt.mal') !== null", 6000);
  ve(
    "ultrapassar o orçamento do projeto acende o aviso na barra",
    /acima do orçamento/.test(await js("document.querySelector('.numeros-bt').innerText")),
  );
  await js("__oficina.E.orcamento.chamadas = 120;");

  // teste automático de fugas no editor
  await js(
    "[...document.querySelectorAll('.medir [role=tab]')].find((b) => b.innerText.trim() === 'Fugas').click()",
  );
  await pausa(200);
  await js(
    "[...document.querySelectorAll('.medir .bt')].find((b) => b.innerText.trim() === 'Testar fugas').click()",
  );
  await ed.ate(
    "/Sem fugas|Atenção/.test(document.querySelector('.medir')?.innerText ?? '')",
    30000,
  );
  const fugasTxt = await js("document.querySelector('.medir').innerText");
  ve(
    "teste automático de fugas no editor corre e passa sem fugas",
    /Sem fugas em \d+ trocas/.test(fugasTxt),
    fugasTxt.slice(0, 300),
  );
  if (fotos) writeFileSync(join(fotos, "b13-fugas.png"), await ed.imagem());

  // separador Verificar cenas no editor
  await js(
    "[...document.querySelectorAll('.medir [role=tab]')].find((b) => b.innerText.trim() === 'Verificar cenas').click()",
  );
  await ed.ate(
    "/cenas verificadas/.test(document.querySelector('.medir')?.innerText ?? '')",
    15000,
  );
  const verTxt = await js("document.querySelector('.medir').innerText");
  ve(
    "verificador de cenas no editor valida o projeto sem erros",
    /0 erros/.test(verTxt),
    verTxt.slice(0, 300),
  );
  const errosEd = ed.consola.filter((x) => x.tipo === "erro" && !/favicon/.test(x.texto));
  ve("editor sem erros na consola", !errosEd.length, errosEd);
  await ed.fechar();

  // verificador de cenas geral: detetar todos os tipos de erro
  console.log("\nVerificador de cenas geral e MCP");
  const bom = await verificarProjeto(P.achar(pasta));
  ve("projeto válido passa no verificador geral", bom.ok && bom.erros.length === 0, bom.erros);

  writeFileSync(
    join(pasta, "cenas/partida.cena.json"),
    JSON.stringify(
      {
        formato: 1,
        raiz: {
          tipo: "No3D",
          nome: "Raiz",
          filhos: [
            { tipo: "TipoQueNaoExiste", nome: "Estranho" },
            {
              tipo: "Malha",
              nome: "Dup",
              props: { forma: "piramide", propFalsa: 1, textura: "recursos/nao-existe.png" },
            },
            {
              tipo: "Malha",
              nome: "Dup",
              guiao: { ficheiro: "guioes/falta.js" },
              ligacoes: [{ sinal: "entrou", para: "../Fantasma", metodo: "oi" }],
            },
            { cena: "cenas/inexistente.cena.json", nome: "CenaFalta" },
          ],
        },
      },
      null,
      2,
    ),
  );

  const mau = await verificarProjeto(P.achar(pasta));
  const msgs = mau.erros.map((e) => e.mensagem).join(" | ");
  ve("deteta tipo desconhecido", /TipoQueNaoExiste/.test(msgs), msgs);
  ve(
    "deteta propriedade desconhecida e opção inválida",
    /propFalsa/.test(msgs) && /piramide/.test(msgs),
    msgs,
  );
  ve(
    "deteta ficheiro de textura, guião e cena em falta",
    /nao-existe\.png/.test(msgs) && /falta\.js/.test(msgs) && /inexistente\.cena\.json/.test(msgs),
    msgs,
  );
  ve("deteta nomes repetidos nos filhos", /nomes repetidos.*Dup/.test(msgs), msgs);
  ve("deteta ligação de sinal para nó inexistente", /Fantasma/.test(msgs), msgs);

  // MCP oficina_verificar
  rmSync(join(pasta, "cenas/partida.cena.json"));
  const mcp = new Filho("oficina", join(AQUI, "..", "programa", "nucleo", "mcp.mjs"));
  try {
    const r = await mcp.chamar("oficina_verificar", {
      projeto: pasta,
      medir: true,
      fugas: 2,
      cena: "cenas/com-juntar.cena.json",
    });
    const txt = r.content.map((c) => c.text).join("\n");
    ve(
      "MCP oficina_verificar verifica, mede orçamento e testa fugas",
      !r.isError && /0 erros/.test(txt) && /Medição do jogo/.test(txt) && /SEM FUGAS/.test(txt),
      txt,
    );
  } finally {
    mcp.fechar();
  }
} finally {
  await fechar();
  s.parar();
  setTimeout(() => {
    try {
      rmSync(obra, { recursive: true, force: true });
    } catch {
      /* em uso */
    }
    console.log(`\n${passou} certos, ${falhou} falhados`);
    process.exit(falhou ? 1 : 0);
  }, 500);
}
