// Visão espacial para IAs: múltiplas vistas de câmara, etiquetas/colisões e mapa geométrico (AABBs e alertas).
import * as C from "./cenas.mjs";
import * as P from "./projetos.mjs";
import { abrir, pausa } from "./ver.mjs";

const LADOS = { frente: "z", direita: "x", cima: "y", tras: "-z", esquerda: "-x" };
const GRADE_PADRAO = ["perspetiva", "cima", "frente", "camara"];

/**
 * Formata uma linha compacta de um nó no mapa espacial.
 * @param {object} item
 * @returns {string}
 */
function linhaEspacial(item) {
  const caixaTxt = item.caixa
    ? ` caixa=${JSON.stringify(item.caixa.tamanho)} y[${item.caixa.min[1]}..${item.caixa.max[1]}]`
    : "";
  const chao = item.alturaDoChao !== undefined && item.alturaDoChao !== null ? ` chaoΔ=${item.alturaDoChao}m` : "";
  const dist = item.distAlvo !== undefined ? ` dist=${item.distAlvo}m` : ` cam=${item.distCamara}m`;
  const vis = item.naCamara ? "" : " [fora-câmara]";
  const col = item.colisor ? " [colisor]" : "";
  const nota = item.nota ? ` nota="${item.nota.slice(0, 80)}"` : "";
  return `  ${item.caminho} [${item.tipo}] pos=${JSON.stringify(item.pos)}${caixaTxt}${chao}${dist}${vis}${col}${nota}`;
}

/**
 * Formata o mapa espacial devolvido por vista.mapaEspacial() em texto compacto para a IA.
 * @param {object} mapa
 * @returns {string}
 */
export function formatarMapaEspacial(mapa) {
  if (!mapa) return "Mapa espacial indisponível.";
  const camNome = mapa.camaraAtiva?.nome;
  const camPos = JSON.stringify(mapa.camaraAtiva?.pos);
  const linhas = [`Mapa espacial (${mapa.modo}, ${mapa.totalNos} nós, câmara ativa: ${camNome} em ${camPos}):`];
  if (mapa.limitesCena) {
    const minTxt = JSON.stringify(mapa.limitesCena.min);
    const maxTxt = JSON.stringify(mapa.limitesCena.max);
    linhas.push(`Limites da cena: min ${minTxt} → max ${maxTxt}`);
  }
  for (const item of mapa.nos ?? []) linhas.push(linhaEspacial(item));
  if (mapa.cortados > 0) {
    linhas.push(`  … (+${mapa.cortados} nós omitidos; usa «no» ou «pertoDe» para filtrar)`);
  }
  const alertas = mapa.alertas ?? {};
  if (alertas.flutuando?.length) {
    const textoFlut = alertas.flutuando
      .map((item) => `${item.caminho} (+${item.acimaDoChao} m acima de y=${item.chaoY})`)
      .join(", ");
    linhas.push(`Alertas [FLUTUANDO]: ${textoFlut}`);
  }
  if (alertas.sobrepostos?.length) {
    const textoSob = alertas.sobrepostos
      .map((item) => `${item.a} ∩ ${item.b} (${item.penetracao.join("×")} m)`)
      .join(", ");
    linhas.push(`Alertas [SOBREPOSTOS]: ${textoSob}`);
  }
  if (alertas.foraDaCamara?.length) {
    linhas.push(`Fora da câmara: ${alertas.foraDaCamara.join(", ")}`);
  }
  return linhas.join("\n");
}

/**
 * Posiciona a vista para uma única vista nomeada ou câmara arbitrária e devolve a captura.
 * @param {object} pagina
 * @param {object} cena
 * @param {number | null} idFoco
 * @param {string | object} vistaSpec
 * @param {boolean} isolar
 * @returns {Promise<{ rotulo: string, imagem: Buffer, aviso: string }>}
 */
async function capturarUmaVista(pagina, cena, idFoco, vistaSpec, isolar) {
  let aviso = "";
  let rotulo = typeof vistaSpec === "string" ? vistaSpec : "camara-livre";
  const focoCmd = isolar ? `vista.isolar(${idFoco});` : idFoco ? `vista.escolher([${idFoco}]);` : "";
  if (typeof vistaSpec === "object" && vistaSpec?.de) {
    await pagina.avaliar(`vista.camaraEm(${JSON.stringify(vistaSpec)})`);
    rotulo = `de ${JSON.stringify(vistaSpec.de)} → ${JSON.stringify(vistaSpec.para ?? [0, 0, 0])}`;
  } else if (vistaSpec === "camara") {
    const camId = C.camaraDoJogo(cena.raiz)?._id ?? null;
    if (camId) await pagina.avaliar(`vista.pelaCamara(${camId})`);
    else {
      await pagina.avaliar(`(async () => { vista.perspetiva(); await vista.assentar(${idFoco}); })()`);
      aviso = "Esta cena não tem Camara ativa: mostrada pela câmara do editor.";
    }
  } else if (vistaSpec === "perspetiva") {
    await pagina.avaliar(
      `(async () => { vista.pelaCamara(null); vista.perspetiva(); ${focoCmd} await vista.assentar(${idFoco}); })()`,
    );
  } else if (LADOS[vistaSpec]) {
    const lado = LADOS[vistaSpec];
    await pagina.avaliar(
      `(async () => { vista.pelaCamara(null); ${focoCmd} vista.lado("${lado}"); await vista.assentar(${idFoco}); })()`,
    );
  } else {
    await pagina.avaliar(`(async () => { ${focoCmd} await vista.assentar(${idFoco}); })()`);
  }
  await pausa(450);
  return { rotulo, imagem: await pagina.imagem(), aviso };
}

/**
 * Resolve a lista de vistas a fotografar a partir das opções pedidas.
 * @param {object} opcoes
 * @returns {(string | object)[]}
 */
function vistasPedidas(opcoes) {
  if (opcoes.semImagem) return [];
  if (opcoes.camara) return [opcoes.camara];
  if (Array.isArray(opcoes.vistas) && opcoes.vistas.length) return opcoes.vistas.slice(0, 4);
  if (opcoes.de === "grade") return GRADE_PADRAO;
  return [opcoes.de || "perspetiva"];
}

/**
 * Lê o mapa espacial a partir da câmara ativa do jogo (se existir).
 * @param {object} pagina
 * @param {object} cena
 * @param {object} opcoes
 * @returns {Promise<object>}
 */
async function lerMapaNaPagina(pagina, cena, opcoes) {
  const camId = C.camaraDoJogo(cena.raiz)?._id ?? null;
  if (camId) {
    await pagina.avaliar(`vista.pelaCamara(${camId})`);
    await pausa(120);
  }
  const filtros = {
    no: opcoes.filtroNo ?? null,
    pertoDe: opcoes.pertoDe ?? null,
    limite: opcoes.limite ?? 80,
  };
  return pagina.avaliar(`vista.mapaEspacial(${JSON.stringify(filtros)})`);
}

/**
 * Abre a vista do editor sem janela para ler o mapa espacial e capturar 1 ou várias vistas.
 * @param {object} servidor
 * @param {object} projeto
 * @param {object} cena
 * @param {object} [opcoes]
 * @returns {Promise<object>}
 */
export async function inspecionarVista(servidor, projeto, cena, opcoes = {}) {
  let proxId = 1;
  const numerar = (no) => {
    no._id = proxId++;
    no.filhos?.forEach(numerar);
  };
  numerar(cena.raiz);
  const idFoco = opcoes.no ? C.achar(cena, opcoes.no).no._id : null;
  const pagina = await abrir(servidor.enderecoDaVista(projeto), {
    largura: Math.min(1920, opcoes.largura || 1100),
    altura: Math.min(1200, opcoes.altura || 700),
  });
  try {
    if (!(await pagina.ate("!!window.vista", 25000))) {
      const capErro = opcoes.semImagem
        ? []
        : [{ rotulo: "erro", imagem: await pagina.imagem(), aviso: "A vista não abriu." }];
      return { capturas: capErro, estatisticas: null, mapa: null, falhas: [], consola: pagina.consola };
    }
    const falhas = await pagina.avaliar(`vista.montar(${JSON.stringify(cena.raiz)})`);
    if (opcoes.modo || opcoes.sem) {
      await pagina.avaliar(`vista.verComo(${JSON.stringify({ modo: opcoes.modo, sem: opcoes.sem })})`);
    }
    if (opcoes.etiquetas || opcoes.colisoes) {
      const flags = { etiquetas: !!opcoes.etiquetas, colisoes: !!opcoes.colisoes };
      await pagina.avaliar(`vista.visaoIa(${JSON.stringify(flags)})`);
    }
    await pagina.avaliar(`(async () => { await vista.assentar(${idFoco}); })()`);
    await pausa(500);
    const capturas = [];
    for (const spec of vistasPedidas(opcoes)) {
      capturas.push(await capturarUmaVista(pagina, cena, idFoco, spec, !!opcoes.isolar));
    }
    const estatisticas = await pagina.avaliar("vista.estatisticas()");
    const mapa = opcoes.espacial || opcoes.semImagem ? await lerMapaNaPagina(pagina, cena, opcoes) : null;
    return { capturas, estatisticas, mapa, falhas, consola: pagina.consola };
  } finally {
    await pagina.fechar();
  }
}

/**
 * Resolve a cena principal de um projeto com cenas.
 * @param {object} projeto
 * @returns {string}
 */
export function cenaPrincipalDe(projeto) {
  try {
    return JSON.parse(P.ler(projeto, "projeto.json").texto).cenaPrincipal;
  } catch {
    throw new P.Erro("este projeto não tem cenas (não há projeto.json).");
  }
}
