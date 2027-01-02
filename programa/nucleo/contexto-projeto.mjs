// Contexto completo e compacto de um projeto num único pedido (para qualquer IA perceber o jogo em segundos).
import { existsSync, statSync } from "node:fs";
import { extname } from "node:path";
import * as C from "./cenas.mjs";
import * as P from "./projetos.mjs";
import { listarEnsaios } from "./ensaios-jogo.mjs";
import { listarCheckpoints } from "./checkpoints.mjs";
import { verificarProjeto } from "./verificar.mjs";

const REGEX_PRECARREGAR = /static\s+precarregar\s*=\s*(\[[\s\S]*?\])/;
const REGEX_METODO = /^\s*(?:async\s+)?([a-zA-Z_$][\w$]*)\s*\(([^)]*)\)\s*\{/gm;
const METODOS_IGNORAR = new Set(["if", "for", "while", "switch", "catch", "function", "constructor"]);

/**
 * Extrai metadados essenciais de uma árvore de cena (contagem, câmaras, guiões, ligações e notas).
 * @param {object} raiz
 * @returns {object}
 */
function resumirArvore(raiz) {
  let totalNos = 0;
  let ligacoes = 0;
  const tipos = {};
  const camaras = [];
  const guioes = [];
  const notas = [];
  const visitar = (no, prefixo) => {
    totalNos++;
    const caminho = prefixo ? `${prefixo}/${no.nome}` : no.nome;
    const tipo = no.cena ? `cena:${no.cena}` : (no.tipo ?? "No3D");
    tipos[tipo] = (tipos[tipo] ?? 0) + 1;
    if (no.tipo === "Camara" || no.tipo === "Camara2D") camaras.push(caminho);
    if (no.guiao?.ficheiro) guioes.push({ no: caminho, ficheiro: no.guiao.ficheiro });
    if (typeof no.props?.nota === "string" && no.props.nota.trim()) {
      notas.push({ no: caminho, tipo: no.tipo ?? "No3D", nota: no.props.nota.trim() });
    }
    ligacoes += no.ligacoes?.length ?? 0;
    for (const filho of no.filhos ?? []) visitar(filho, caminho);
  };
  visitar(raiz, "");
  return { totalNos, tipos, camaras, guioes, notas, ligacoes };
}

/**
 * Extrai cabeçalho útil de um ficheiro de guião (precarregar, métodos e número de linhas).
 * @param {object} projeto
 * @param {string} caminho
 * @returns {object}
 */
function resumirGuiao(projeto, caminho) {
  const { texto } = P.ler(projeto, caminho);
  const linhas = texto.split(/\r?\n/).length;
  const precarregar = [];
  const blocoPre = texto.match(REGEX_PRECARREGAR)?.[1];
  if (blocoPre) {
    for (const item of blocoPre.matchAll(/["']([^"']+)["']/g)) precarregar.push(item[1]);
  }
  const metodos = [];
  for (const achado of texto.matchAll(REGEX_METODO)) {
    if (!METODOS_IGNORAR.has(achado[1])) metodos.push(`${achado[1]}(${achado[2].trim()})`);
  }
  const temProps = /static\s+propriedades\s*=/.test(texto);
  return { caminho, linhas, temProps, precarregar, metodos: metodos.slice(0, 12) };
}

/**
 * Classifica os recursos do projeto por tipo com o tamanho em KB.
 * @param {object} projeto
 * @returns {Record<string, { caminho: string, kb: number }[]>}
 */
function resumirRecursos(projeto) {
  const grupos = { modelos: [], imagens: [], audio: [], outros: [] };
  for (const item of P.ficheiros(projeto)) {
    if (item.pasta || !item.caminho.startsWith("recursos/")) continue;
    const ext = extname(item.caminho).toLowerCase();
    let tamanhoKb = 0;
    try {
      tamanhoKb = +(statSync(P.dentro(projeto, item.caminho)).size / 1024).toFixed(1);
    } catch {
      tamanhoKb = 0;
    }
    const entrada = { caminho: item.caminho, kb: tamanhoKb };
    if ([".glb", ".gltf"].includes(ext)) grupos.modelos.push(entrada);
    else if ([".png", ".jpg", ".jpeg", ".webp", ".ktx2", ".hdr", ".svg"].includes(ext)) {
      grupos.imagens.push(entrada);
    } else if ([".ogg", ".mp3", ".wav", ".m4a"].includes(ext)) grupos.audio.push(entrada);
    else grupos.outros.push(entrada);
  }
  return grupos;
}

/**
 * Lê projeto.json de forma segura, devolvendo objeto vazio quando o projeto não tem cenas.
 * @param {object} projeto
 * @returns {object}
 */
function lerProjetoJson(projeto) {
  try {
    return JSON.parse(P.ler(projeto, "projeto.json").texto);
  } catch {
    return {};
  }
}

/**
 * Recolhe o resumo de todas as cenas e notas do projeto.
 * @param {object} projeto
 * @param {object[]} ficheiros
 * @param {string | undefined} cenaPrincipal
 * @param {"resumo" | "completo"} detalhe
 * @returns {{ cenas: object[], notas: object[] }}
 */
function resumirCenasProjeto(projeto, ficheiros, cenaPrincipal, detalhe) {
  const cenas = [];
  const notas = [];
  for (const item of ficheiros.filter((arq) => arq.caminho.endsWith(".cena.json"))) {
    try {
      const { cena } = C.lerCena(projeto, item.caminho);
      const res = resumirArvore(cena.raiz);
      for (const notaItem of res.notas) notas.push({ cena: item.caminho, ...notaItem });
      cenas.push({
        ficheiro: item.caminho,
        principal: item.caminho === cenaPrincipal,
        ...res,
        ...(detalhe === "completo" ? { arvore: C.desenhar(cena.raiz) } : {}),
      });
    } catch (erro) {
      cenas.push({ ficheiro: item.caminho, erro: erro.message });
    }
  }
  return { cenas, notas };
}

/**
 * Recolhe o contexto completo do projeto (config, cenas, notas, guiões, recursos, ensaios, checkpoints e saúde).
 * @param {object} projeto
 * @param {{ detalhe?: "resumo" | "completo" }} [opcoes]
 * @returns {Promise<object>}
 */
export async function contextoDoProjeto(projeto, { detalhe = "resumo" } = {}) {
  const projJson = lerProjetoJson(projeto);
  const ficheiros = P.ficheiros(projeto).filter((arq) => !arq.pasta);
  const { cenas, notas } = resumirCenasProjeto(projeto, ficheiros, projJson.cenaPrincipal, detalhe);
  const guioes = ficheiros
    .filter((arq) => arq.caminho.startsWith("guioes/") && /\.(m?js)$/i.test(arq.caminho))
    .map((arq) => resumirGuiao(projeto, arq.caminho));
  const recursos = resumirRecursos(projeto);
  const ensaios = listarEnsaios(projeto);
  const checkpoints = listarCheckpoints(projeto).slice(0, 8);
  const verificacao = existsSync(P.dentro(projeto, "projeto.json")) ? await verificarProjeto(projeto) : null;
  return {
    projeto: {
      nome: projeto.nome,
      id: projeto.id,
      tipo: projeto.tipo,
      modo: projJson.modo || (projeto.tipo === "jogo2d" ? "2d" : "3d"),
      fisica: projJson.fisica || "jogo",
      cenaPrincipal: projJson.cenaPrincipal || null,
      orcamento: projJson.orcamento || null,
      pasta: projeto.pasta,
      avisoMotor: P.avisoDoMotor(projeto) || null,
    },
    cenas,
    notas,
    guioes,
    recursos,
    ensaios,
    checkpoints,
    saude: verificacao
      ? {
          ok: verificacao.ok,
          resumo: verificacao.resumo,
          erros: verificacao.erros.slice(0, 15),
          avisos: verificacao.avisos.slice(0, 10),
          otimizacao: (verificacao.otimizacao ?? []).slice(0, 10),
          codigoLegivel: verificacao.codigo.length,
        }
      : null,
  };
}

/**
 * Formata secções de ensaios, checkpoints e erros do contexto.
 * @param {object} ctx
 * @param {string[]} linhas
 */
function formatarExtrasContexto(ctx, linhas) {
  if (ctx.ensaios.length) {
    linhas.push("\n## Ensaios (ensaios/*.json)");
    for (const ensaio of ctx.ensaios) {
      const estado = ensaio.ultimo
        ? ensaio.ultimo.ok
          ? `PASSOU (${ensaio.ultimo.passou} ok)`
          : `FALHOU (${ensaio.ultimo.falhou} falhas)`
        : "por correr";
      linhas.push(`- ${ensaio.caminho}: «${ensaio.nome}» (${ensaio.passos} passos) · ${estado}`);
    }
  }
  if (ctx.checkpoints.length) {
    linhas.push("\n## Checkpoints recentes");
    for (const ponto of ctx.checkpoints.slice(0, 5)) {
      const hora = ponto.quando.slice(0, 16).replace("T", " ");
      linhas.push(`- ${ponto.id} [${ponto.autor}] ${ponto.titulo} (${hora})`);
    }
  }
  if (ctx.saude?.erros?.length) {
    linhas.push("\n## Erros atuais");
    for (const erro of ctx.saude.erros.slice(0, 10)) {
      linhas.push(`- [ERRO] ${erro.cena}${erro.no ? " · " + erro.no : ""}: ${erro.mensagem}`);
    }
  }
}

/**
 * Formata o contexto recolhido num resumo textual compacto pronto para consumo por IA.
 * @param {object} ctx
 * @param {"resumo" | "completo"} [detalhe]
 * @returns {string}
 */
export function formatarContexto(ctx, detalhe = "resumo") {
  const info = ctx.projeto;
  const linhas = [
    `# ${info.nome} (${info.tipo}, ${info.modo}, física: ${info.fisica})`,
    `Pasta: ${info.pasta}${info.cenaPrincipal ? ` · Cena principal: ${info.cenaPrincipal}` : ""}`,
  ];
  if (info.avisoMotor) linhas.push(`[MOTOR] ${info.avisoMotor}`);
  if (ctx.saude) {
    const otim = ctx.saude.otimizacao.length ? ` · ${ctx.saude.otimizacao.length} dicas [OTIMIZAR]` : "";
    const leg = ctx.saude.codigoLegivel ? ` · ${ctx.saude.codigoLegivel} ficheiros por arrumar` : "";
    linhas.push(`Saúde: ${ctx.saude.resumo}${otim}${leg}`);
  }
  if (ctx.cenas.length) {
    linhas.push("\n## Cenas");
    for (const cenaItem of ctx.cenas) {
      if (cenaItem.erro) {
        linhas.push(`- ${cenaItem.ficheiro}: ERRO ${cenaItem.erro}`);
        continue;
      }
      const marca = cenaItem.principal ? " [principal]" : "";
      const guioesTxt = cenaItem.guioes.length
        ? ` · guiões: ${cenaItem.guioes.map((item) => `${item.no}→${item.ficheiro}`).join(", ")}`
        : "";
      const linhaCena = `- ${cenaItem.ficheiro}${marca}: ${cenaItem.totalNos} nós, ${cenaItem.ligacoes} ligações`;
      linhas.push(linhaCena + guioesTxt);
      if (detalhe === "completo" && cenaItem.arvore) linhas.push(cenaItem.arvore);
    }
  }
  if (ctx.notas.length) {
    linhas.push("\n## Notas da IA / Humano nos nós");
    for (const notaItem of ctx.notas.slice(0, 30)) {
      linhas.push(`- ${notaItem.cena} · ${notaItem.no} [${notaItem.tipo}]: ${notaItem.nota}`);
    }
  }
  if (ctx.guioes.length) {
    linhas.push("\n## Guiões");
    for (const guiao of ctx.guioes) {
      const pre = guiao.precarregar.length ? ` precarregar=[${guiao.precarregar.join(", ")}]` : "";
      linhas.push(`- ${guiao.caminho} (${guiao.linhas} l): ${guiao.metodos.join(", ") || "sem métodos"}${pre}`);
    }
  }
  const rec = ctx.recursos;
  const totalRec = rec.modelos.length + rec.imagens.length + rec.audio.length + rec.outros.length;
  if (totalRec) {
    const resumoRec = `${rec.modelos.length} modelos, ${rec.imagens.length} imagens, ${rec.audio.length} sons`;
    linhas.push(`\n## Recursos (${totalRec}): ${resumoRec}, ${rec.outros.length} outros`);
    for (const mod of rec.modelos.slice(0, 12)) linhas.push(`  - ${mod.caminho} (${mod.kb} KB)`);
  }
  formatarExtrasContexto(ctx, linhas);
  return linhas.join("\n");
}
