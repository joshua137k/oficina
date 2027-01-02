// Prova integrada dos 4 pilares IA-First + Ponte Humano da Oficina:
//   1. Visão espacial (mapaEspacial, alertas flutuação/sobreposição, multi-vista grade, câmara livre, etiquetas/colisões)
//   2. Ensaios reprodutíveis em ensaios/*.json (asserções, esperarAte, segurar, histórico) + exclusão na exportação final
//   3. Autossuficiência (oficina_contexto + autocorrigirProjeto com checkpoint automático + dicas acionáveis)
//   4. Ponte humano (nota em todos os nós sem reconstrução + checkpoints criar/comparar/restaurar + UI real do editor)
// Uso: node testes/testar-ia-primeira.mjs
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const obra = mkdtempSync(join(tmpdir(), "oficina-ia-pilares-"));
process.env.OFICINA_CASA = join(obra, "casa");
process.env.OFICINA_SEM_BROWSER = "1";
mkdirSync(process.env.OFICINA_CASA, { recursive: true });

const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const P = await import("../programa/nucleo/projetos.mjs");
const C = await import("../programa/nucleo/cenas.mjs");
const { exportarHtml } = await import("../programa/nucleo/exportar-html.mjs");
const Motor = await import("../motores/GameEngine/ferramentas/partilhado.mjs");
const { formatarMapaEspacial, inspecionarVista } = await import("../programa/nucleo/visao-espacial.mjs");
const {
  apagarEnsaio,
  correrEnsaio,
  correrTodosEnsaios,
  gravarEnsaio,
  listarEnsaios,
} = await import("../programa/nucleo/ensaios-jogo.mjs");
const { contextoDoProjeto, formatarContexto } = await import("../programa/nucleo/contexto-projeto.mjs");
const { autocorrigirProjeto, dicaDeCorrecao } = await import("../programa/nucleo/autocorrigir.mjs");
const {
  compararCheckpoint,
  criarCheckpoint,
  listarCheckpoints,
  restaurarCheckpoint,
} = await import("../programa/nucleo/checkpoints.mjs");
const { verificarProjeto } = await import("../programa/nucleo/verificar.mjs");
const { No3D } = await import("../motores/GameEngine/motor/cena/no3d.js");
const { No2D } = await import("../motores/GameEngine/motor/cena/no2d.js");
const { Ecra } = await import("../motores/GameEngine/motor/cena/interface.js");

let certos = 0;
let falhados = 0;

/**
 * Regista o resultado de uma verificação.
 * @param {string} nome
 * @param {boolean} passou
 * @param {unknown} [visto]
 */
function verifica(nome, passou, visto) {
  if (passou) certos++;
  else falhados++;
  console.log(passou ? `  certo  ${nome}` : `FALHOU   ${nome}  ${JSON.stringify(visto)?.slice(0, 500)}`);
}

const servidor = await criarServidor({});
const pastaProj = join(obra, "jogo-ia");
try {
  const proj = P.criar({ nome: "JogoIA", tipo: "jogo", pasta: pastaProj });
  const principal = "cenas/principal.cena.json";
  writeFileSync(join(pastaProj, "recursos/dados.json"), JSON.stringify({ versao: 1 }));
  mkdirSync(join(pastaProj, "guioes"), { recursive: true });
  writeFileSync(
    join(pastaProj, "guioes/controlador.js"),
    [
      'import { Guiao } from "../motor/cena/index.js";',
      "export default class extends Guiao {",
      "  /** Inicializa o controlador e guarda flag global para teste. */",
      "  pronto() {",
      '    this.cfg = this.jogo.recursos.get("recursos/dados.json");',
      "    window.__iaPronto = true;",
      "    window.__teclaW = false;",
      "  }",
      "  /** Deteta tecla W (ação cima) premida. @param {number} dt */",
      "  atualizar(dt) {",
      '    if (this.input.botao("cima")) window.__teclaW = true;',
      "  }",
      "}",
      "",
    ].join("\n"),
  );

  const cenaObj = {
    formato: 1,
    raiz: {
      tipo: "No3D",
      nome: "Mundo",
      props: { nota: "Cena principal de teste criada pela IA para os 4 pilares." },
      guiao: { ficheiro: "guioes/controlador.js" },
      filhos: [
        { tipo: "Sol", nome: "Sol", props: { rot: [-45, 35, 0] } },
        { tipo: "Ambiente", nome: "Ambiente", props: { qualidade: "ultra", estilo: "dia_sol" } },
        { tipo: "Camara", nome: "Camara", props: { pos: [0, 4, 12], olharPara: [0, 1, 0] } },
        {
          tipo: "CorpoFixo",
          nome: "Chao",
          props: { pos: [0, -0.5, 0], tamanho: [24, 1, 24], nota: "Plataforma base do nível." },
          filhos: [{ tipo: "Malha", nome: "MalhaChao", props: { oque: "caixa", escala: [24, 1, 24], cor: "#5c7a4c" } }],
        },
        {
          tipo: "Malha",
          nome: "CuboNoChao",
          props: { oque: "caixa", pos: [-3, 0.5, 0], cor: "#3388dd", nota: "Cubo assente no chão." },
        },
        {
          tipo: "Malha",
          nome: "CuboFlutuante",
          props: { oque: "caixa", pos: [0, 3.5, 0], cor: "#ee5533", nota: "Cubo a flutuar de propósito." },
        },
        { tipo: "Malha", nome: "BlocoA", props: { oque: "caixa", pos: [3, 0.5, 0], escala: [2, 1, 2], cor: "#ddaa22" } },
        { tipo: "Malha", nome: "BlocoB", props: { oque: "caixa", pos: [3.4, 0.5, 0], escala: [2, 1, 2], cor: "#aa44dd" } },
        { tipo: "Relva", nome: "RelvaCampo", props: { quantas: 200, area: 12, chao: "qualquer", sombra: true } },
      ],
    },
  };
  C.gravarCena(proj, principal, cenaObj);

  // ============================================================================
  // PILAR 1: VISÃO ESPACIAL
  // ============================================================================
  console.log("\n1. Pilar 1 — Visão espacial (mapaEspacial, alertas, grade, câmara livre, etiquetas/colisões)");
  {
    const { cena } = C.lerCena(proj, principal);
    const soMapa = await inspecionarVista(servidor, proj, structuredClone(cena), { semImagem: true });
    const textoMapa = formatarMapaEspacial(soMapa.mapa);
    verifica("mapaEspacial devolve posições e AABBs dos nós 3D", soMapa.mapa?.modo === "3d" && soMapa.mapa.nos.length >= 8, soMapa.mapa?.nos?.length);
    verifica(
      "mapaEspacial deteta CuboFlutuante no alerta [FLUTUANDO] e não marca CuboNoChao",
      soMapa.mapa.alertas.flutuando.some((f) => f.caminho.endsWith("CuboFlutuante")) &&
        !soMapa.mapa.alertas.flutuando.some((f) => f.caminho.endsWith("CuboNoChao")),
      soMapa.mapa.alertas.flutuando,
    );
    verifica(
      "mapaEspacial deteta BlocoA ∩ BlocoB no alerta [SOBREPOSTOS]",
      soMapa.mapa.alertas.sobrepostos.some(
        (s) =>
          (s.a.endsWith("BlocoA") && s.b.endsWith("BlocoB")) ||
          (s.a.endsWith("BlocoB") && s.b.endsWith("BlocoA")),
      ),
      soMapa.mapa.alertas.sobrepostos,
    );
    verifica("formatarMapaEspacial inclui notas e alertas legíveis", /CuboFlutuante/.test(textoMapa) && /FLUTUANDO/.test(textoMapa) && /SOBREPOSTOS/.test(textoMapa));

    const grade = await inspecionarVista(servidor, proj, structuredClone(cena), {
      de: "grade",
      etiquetas: true,
      colisoes: true,
      espacial: true,
      largura: 640,
      altura: 360,
    });
    const errosGrade = grade.consola.filter((c) => c.tipo === "erro" && !/favicon/.test(c.texto));
    verifica(
      "oficina_ver (grade + etiquetas + colisoes + espacial) devolve 4 PNGs válidos sem erros",
      grade.capturas.length === 4 &&
        grade.capturas.every((c) => c.imagem?.length > 1000) &&
        !!grade.mapa &&
        errosGrade.length === 0,
      { n: grade.capturas.length, erros: errosGrade },
    );

    const livre = await inspecionarVista(servidor, proj, structuredClone(cena), {
      camara: { de: [8, 5, 8], para: [0, 1, 0] },
      largura: 480,
      altura: 270,
    });
    verifica(
      "oficina_ver com câmara livre { de, para } devolve captura válida",
      livre.capturas.length === 1 && livre.capturas[0].imagem?.length > 1000,
    );
  }

  // ============================================================================
  // PILAR 3 (ANTES DO ENSAIO): AUTOSSUFICIÊNCIA + AUTOCORREÇÃO
  // ============================================================================
  console.log("\n2. Pilar 3 — Autossuficiência (oficina_contexto, dicas acionáveis e autocorrigirProjeto)");
  {
    const verAntes = await verificarProjeto(proj);
    const dicaRelva = dicaDeCorrecao({ no: "RelvaCampo", mensagem: "Relva com sombra ligada" });
    verifica("dicaDeCorrecao produz instrução concreta para Relva com sombra", /oficina_cena_mudar|oficina_corrigir/.test(dicaRelva), dicaRelva);

    const prev = await autocorrigirProjeto(proj, { experimentar: true, otimizarCenas: true });
    verifica(
      "autocorrigirProjeto(experimentar:true) deteta precarregar em falta e otimizações sem alterar o disco",
      prev.precarregar.some((x) => x.caminho === "guioes/controlador.js" && x.faltam.includes("recursos/dados.json")) &&
        prev.cenasOtimizadas.length === 2 &&
        prev.checkpoint === null &&
        !/static precarregar/.test(readFileSync(join(pastaProj, "guioes/controlador.js"), "utf8")),
      prev,
    );

    const apl = await autocorrigirProjeto(proj, { experimentar: false, otimizarCenas: true });
    const guiaoDepois = readFileSync(join(pastaProj, "guioes/controlador.js"), "utf8");
    const verDepois = await verificarProjeto(proj);
    verifica(
      "autocorrigirProjeto injeta static precarregar, otimiza Relva/Ambiente e cria checkpoint automático",
      !!apl.checkpoint &&
        /static precarregar = \["recursos\/dados\.json"\];/.test(guiaoDepois) &&
        verDepois.otimizacao.length < verAntes.otimizacao.length,
      { cp: apl.checkpoint?.id, otimAntes: verAntes.otimizacao.length, otimDepois: verDepois.otimizacao.length },
    );

    const ctx = await contextoDoProjeto(proj, { detalhe: "completo" });
    const txtCtx = formatarContexto(ctx, "completo");
    verifica(
      "oficina_contexto reúne cenas, notas dos nós, guiões (precarregar), checkpoints e saúde num só resumo",
      ctx.notas.length >= 3 &&
        ctx.guioes[0]?.precarregar.includes("recursos/dados.json") &&
        ctx.checkpoints.length >= 1 &&
        /Notas da IA/.test(txtCtx) &&
        /Checkpoints recentes/.test(txtCtx),
      { notas: ctx.notas.length, checkpoints: ctx.checkpoints.length },
    );
  }

  // ============================================================================
  // PILAR 2: ENSAIOS REPRODUTÍVEIS (ensaios/*.json) + EXCLUSÃO NA EXPORTAÇÃO
  // ============================================================================
  console.log("\n3. Pilar 2 — Ensaios reprodutíveis em ensaios/*.json e exclusão automática na exportação");
  {
    const salvo = gravarEnsaio(proj, "basico", {
      nome: "Arranque e controlo W",
      descricao: "Valida arranque do controlador, tecla W, existência de nós e 0 erros.",
      passos: [
        { esperarAte: "window.__iaPronto === true", limiteMs: 5000, nome: "Controlador arrancou" },
        { afirmarExiste: "CuboNoChao" },
        { tecla: "KeyW", ms: 200 },
        { segurar: ["KeyW", "Space"], ms: 150 },
        { afirmar: "window.__teclaW === true", nome: "Tecla W detetada pelo guião" },
        { afirmarIgual: "window.__arvore.cena.obter('CuboNoChao').nota", esperado: "Cubo assente no chão." },
        { afirmarFps: 5 },
        { afirmarSemErros: true },
        { foto: "apos-tecla" },
      ],
    });
    verifica("gravarEnsaio escreve em ensaios/basico.json", existsSync(join(pastaProj, salvo.caminho)), salvo.caminho);

    const rOk = await correrEnsaio(servidor, proj, "basico");
    verifica(
      "correrEnsaio executa passos, esperarAte, segurar e asserções com PASSOU e 0 erros",
      rOk.ok && rOk.passou >= 6 && rOk.falhou === 0 && rOk.errosConsola === 0 && rOk.fotos.length >= 2,
      { ok: rOk.ok, passou: rOk.passou, falhou: rOk.falhou, af: rOk.afirmacoes },
    );

    gravarEnsaio(proj, "falha-teste", {
      nome: "Falha propositada",
      passos: [{ afirmar: "1 === 2", nome: "Deve falhar" }],
    });
    const rTodos = await correrTodosEnsaios(servidor, proj);
    verifica(
      "correrTodosEnsaios distingue ensaio verde de ensaio falhado",
      rTodos.total === 2 && rTodos.passaram === 1 && rTodos.falharam === 1,
      { total: rTodos.total, passaram: rTodos.passaram, falharam: rTodos.falharam },
    );
    apagarEnsaio(proj, "falha-teste");
    const lista = listarEnsaios(proj);
    verifica("listarEnsaios mostra o último resultado guardado do ensaio", lista.length === 1 && lista[0].ultimo?.ok === true, lista);

    // Exclusão automática na exportação final para o jogador (HTML e montar semEnsaios)
    const destHtml = join(obra, "export-html");
    await exportarHtml(pastaProj, destHtml, undefined, { comZip: false });
    verifica(
      "exportarHtml exclui automaticamente a pasta ensaios/ da versão do jogador",
      existsSync(join(destHtml, "index.html")) && !existsSync(join(destHtml, "ensaios")),
    );
    const destBuild = join(obra, "export-build");
    Motor.montar(pastaProj, destBuild, { semEnsaios: true });
    verifica(
      "Motor.montar(..., { semEnsaios: true }) exclui ensaios/ nos builds compilados",
      existsSync(join(destBuild, "projeto.json")) && !existsSync(join(destBuild, "ensaios")),
    );
  }

  // ============================================================================
  // PILAR 4: PONTE HUMANO (nota sem reconstrução + checkpoints + editor real)
  // ============================================================================
  console.log("\n4. Pilar 4 — Nota em todos os nós, Checkpoints e UI real do Editor");
  {
    let reconstrucoes = 0;
    class NoTeste extends No3D {
      desconstruir() {
        reconstrucoes++;
      }
      construir() {
        reconstrucoes++;
      }
    }
    const no3 = new NoTeste("Teste3D", { nota: "inicial" });
    no3.arvore = {};
    no3.definir("nota", "editada sem reconstruir");
    const no2 = new No2D("Teste2D", { nota: "nota 2d" });
    const ui = new Ecra("Hud", { nota: "nota interface" });
    verifica(
      "nota existe em No3D, No2D e Interface (Ecra) e editar nota não dispara reconstrução",
      no3.nota === "editada sem reconstruir" &&
        reconstrucoes === 0 &&
        no2.nota === "nota 2d" &&
        ui.nota === "nota interface",
      { reconstrucoes, n3: no3.nota, n2: no2.nota, ui: ui.nota },
    );

    const cp = criarCheckpoint(proj, { titulo: "Antes de mudar cena", autor: "ia", resumo: "Teste" });
    const { cena, marca } = C.lerCena(proj, principal);
    cena.raiz.props.nota = "Nota temporária modificada";
    C.gravarCena(proj, principal, cena, marca);
    const diff = compararCheckpoint(proj, cp.id);
    verifica("compararCheckpoint deteta alteração em cenas/principal.cena.json", diff.alterados.includes(principal), diff);
    const rest = restaurarCheckpoint(proj, cp.id);
    const cenaRest = C.lerCena(proj, principal).cena;
    verifica(
      "restaurarCheckpoint repõe o ficheiro anterior e cria checkpoint de segurança",
      rest.repostos.includes(principal) &&
        cenaRest.raiz.props.nota === "Cena principal de teste criada pela IA para os 4 pilares." &&
        listarCheckpoints(proj).some((x) => x.id === rest.seguranca.id),
      { nota: cenaRest.raiz.props.nota, seg: rest.seguranca.id },
    );

    // Abrir o editor REAL em Chromium e testar Inspetor (nota no topo) + Painel «Ensaios IA» em 1 clique!
    const pagina = await abrir(servidor.url, { largura: 1280, altura: 780 });
    try {
      const abriuProjetos = await pagina.ate(
        `[...document.querySelectorAll("button, .cartao")].some((e) => /JogoIA/.test(e.textContent || ""))`,
        15000,
      );
      verifica("Editor abriu lista de projetos com JogoIA", abriuProjetos);
      await pagina.avaliar(`(() => {
        const alvo = [...document.querySelectorAll("button, .cartao")].find((e) => /JogoIA/.test(e.textContent || ""));
        alvo?.click();
      })()`);
      const abriuCena = await pagina.ate(
        `[...document.querySelectorAll(".item .texto")].some((e) => e.textContent === "CuboNoChao")`,
        20000,
      );
      verifica("Editor abriu a cena principal e mostra CuboNoChao na árvore", abriuCena);

      const estadoNota = await pagina.avaliar(`(async () => {
        const textoNo = [...document.querySelectorAll(".item .texto")].find((e) => e.textContent === "CuboNoChao");
        const temBadgeArvore = !!textoNo?.parentElement?.querySelector(".com-nota");
        textoNo?.parentElement?.click();
        for (let t = 0; t < 30; t++) {
          if (document.querySelector(".nota-no") && document.querySelector("details.grupo")) break;
          await new Promise((r) => setTimeout(r, 150));
        }
        const caixa = document.querySelector(".nota-no");
        const campo = document.querySelector(".nota-campo");
        const primeiroGrupo = document.querySelector("details.grupo");
        const acimaDosGrupos =
          !!caixa &&
          (!primeiroGrupo || !!(caixa.compareDocumentPosition(primeiroGrupo) & Node.DOCUMENT_POSITION_FOLLOWING));
        return {
          temBadgeArvore,
          temClasse: caixa?.classList.contains("tem-nota") ?? false,
          valor: campo?.value ?? "",
          acimaDosGrupos,
        };
      })()`);
      verifica(
        "Inspetor mostra «Nota» no topo (acima dos grupos) com o texto da IA e badge na árvore",
        estadoNota.temBadgeArvore &&
          estadoNota.temClasse &&
          estadoNota.valor === "Cubo assente no chão." &&
          estadoNota.acimaDosGrupos,
        estadoNota,
      );

      // Clicar no botão «Ensaios IA» da barra superior e correr o ensaio num clique!
      await pagina.avaliar(`(() => {
        const bt = [...document.querySelectorAll("header.topo button")].find((b) => /Ensaios IA/.test(b.textContent || ""));
        bt?.click();
      })()`);
      const abriuPainel = await pagina.ate(
        `!document.querySelector(".ia-painel")?.hidden && /Arranque e controlo W/.test(document.querySelector(".ia-painel")?.textContent || "")`,
        10000,
      );
      verifica("Botão «Ensaios IA» abre o painel curto e lista ensaios/basico.json", abriuPainel);

      await pagina.avaliar(`(() => {
        const bt = [...document.querySelectorAll(".ia-painel button")].find((b) => b.textContent?.trim() === "Correr");
        bt?.click();
      })()`);
      const correuNoEditor = await pagina.ate(
        `!!document.querySelector(".ia-painel .ia-foto") && /PASSOU/.test(document.querySelector(".ia-painel")?.textContent || "")`,
        25000,
      );
      verifica("Botão «Correr» no painel executa o ensaio num clique, mostra PASSOU e miniatura da captura", correuNoEditor);

      // Conferir também as abas Resumo / Notas e Checkpoints
      await pagina.avaliar(`(() => {
        const bt = [...document.querySelectorAll(".ia-painel [role=tab]")].find((b) => /Resumo/.test(b.textContent || ""));
        bt?.click();
      })()`);
      const viuNotas = await pagina.ate(
        `/Cubo assente no chão/.test(document.querySelector(".ia-painel")?.textContent || "")`,
        10000,
      );
      await pagina.avaliar(`(() => {
        const bt = [...document.querySelectorAll(".ia-painel [role=tab]")].find((b) => /Checkpoints/.test(b.textContent || ""));
        bt?.click();
      })()`);
      const viuCheckpoints = await pagina.ate(
        `/Antes de mudar cena/.test(document.querySelector(".ia-painel")?.textContent || "")`,
        10000,
      );
      const errosEditor = pagina.consola.filter((c) => c.tipo === "erro" && !/favicon/.test(c.texto));
      verifica(
        "Abas «Resumo / Notas» e «Checkpoints» carregam dados reais com 0 erros na consola do editor",
        viuNotas && viuCheckpoints && errosEditor.length === 0,
        { viuNotas, viuCheckpoints, errosEditor },
      );
    } finally {
      await pagina.fechar();
    }
  }
} finally {
  await fechar?.();
  servidor.parar();
  await pausa(300);
  try {
    rmSync(obra, { recursive: true, force: true });
  } catch {
    /* Windows ainda pode ter handle temporário */
  }
}

console.log(`\n${certos} certos, ${falhados} falhados`);
process.exit(falhados ? 1 : 0);
