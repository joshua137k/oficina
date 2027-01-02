// Autocorreção determinística e dicas acionáveis sobre problemas encontrados em verificar.mjs.
import { existsSync } from "node:fs";
import * as C from "./cenas.mjs";
import * as P from "./projetos.mjs";
import { arrumarProjeto } from "./legivel.mjs";
import { criarCheckpoint } from "./checkpoints.mjs";

const REF_PRECARREGAR = /\b(?:recursos\.get|instanciar|irPara)\(\s*["']((?:recursos|cenas)\/[^"']+)["']/g;
const BLOCO_PRECARREGAR = /static\s+precarregar\s*=\s*\[([\s\S]*?)\]\s*;?/;

/**
 * Produz uma dica acionável de correção (ferramenta MCP + ação) para um aviso ou erro do verificador.
 * @param {{ cena?: string, no?: string, mensagem: string, severidade?: string }} item
 * @returns {string}
 */
export function dicaDeCorrecao(item) {
  const msg = item.mensagem || "";
  if (/não existe|falta o ficheiro|não encontrei o ficheiro/i.test(msg)) {
    return "Confirma o caminho em oficina_contexto ou ajusta a propriedade com oficina_cena_mudar.";
  }
  if (/não tem a propriedade/i.test(msg)) {
    return "Consulta oficina_tipos para o tipo do nó e corrige a propriedade com oficina_cena_mudar.";
  }
  if (/Relva com sombra ligada/i.test(msg)) {
    const alvo = item.no || "Relva";
    return `Desliga sombra na Relva («${alvo}») via oficina_cena_mudar ou oficina_corrigir({ otimizarCenas: true }).`;
  }
  if (/fixo em «ultra»/i.test(msg)) {
    return "Troca Ambiente.qualidade para «auto» via oficina_cena_mudar ou oficina_corrigir({ otimizarCenas: true }).";
  }
  if (/troca pelo nó Relva/i.test(msg)) {
    return "Substitui a Dispersao de erva por um nó Relva em oficina_cena_mudar.";
  }
  if (/MultiMalha/i.test(msg)) {
    return "Agrupa as cópias repetidas num único nó MultiMalha via oficina_cena_mudar.";
  }
  if (/ligação|sinal|método/i.test(msg)) {
    return "Verifica o sinal em oficina_tipos ou o método no guião e ajusta via oficina_cena_mudar.";
  }
  return "";
}

/**
 * Deteta recursos referenciados em guioes/*.js que faltam em «static precarregar» e prepara o novo código.
 * @param {object} projeto
 * @returns {{ caminho: string, faltam: string[], novoTexto: string }[]}
 */
function proporPrecarregar(projeto) {
  const mudancas = [];
  for (const item of P.ficheiros(projeto)) {
    if (item.pasta || !item.caminho.startsWith("guioes/") || !/\.m?js$/i.test(item.caminho)) continue;
    const { texto } = P.ler(projeto, item.caminho);
    if (!/export\s+default\s+class\b/.test(texto)) continue;
    const usados = new Set();
    for (const achado of texto.matchAll(REF_PRECARREGAR)) {
      if (existsSync(P.dentro(projeto, achado[1]))) usados.add(achado[1]);
    }
    if (!usados.size) continue;
    const atualMatch = texto.match(BLOCO_PRECARREGAR);
    const existentes = new Set();
    if (atualMatch) {
      for (const literal of atualMatch[1].matchAll(/["']([^"']+)["']/g)) existentes.add(literal[1]);
    }
    const faltam = [...usados].filter((caminhoRec) => !existentes.has(caminhoRec)).sort();
    if (!faltam.length) continue;
    const lista = [...new Set([...existentes, ...faltam])].map((textoItem) => JSON.stringify(textoItem)).join(", ");
    const linhaNova = `  static precarregar = [${lista}];`;
    const novoTexto = atualMatch
      ? texto.replace(BLOCO_PRECARREGAR, linhaNova.trimStart())
      : texto.replace(/(export\s+default\s+class[^{]*\{\r?\n)/, `$1${linhaNova}\n`);
    if (novoTexto !== texto) mudancas.push({ caminho: item.caminho, faltam, novoTexto });
  }
  return mudancas;
}

/**
 * Aplica otimizações seguras em cenas (Relva.sombra=false e Ambiente.qualidade="auto" quando estava em "ultra").
 * @param {object} projeto
 * @param {boolean} experimentar
 * @returns {string[]}
 */
function otimizarCenasSeguras(projeto, experimentar) {
  const acoes = [];
  for (const item of P.ficheiros(projeto)) {
    if (item.pasta || !item.caminho.endsWith(".cena.json")) continue;
    let lida;
    try {
      lida = C.lerCena(projeto, item.caminho);
    } catch {
      continue;
    }
    let mudou = false;
    const visitar = (no, prefixo) => {
      const caminho = prefixo ? `${prefixo}/${no.nome}` : no.nome;
      if (no.tipo === "Relva" && no.props?.sombra === true) {
        no.props.sombra = false;
        mudou = true;
        acoes.push(`${item.caminho} · ${caminho}: Relva.sombra → false`);
      }
      if (no.tipo === "Ambiente" && no.props?.qualidade === "ultra") {
        no.props.qualidade = "auto";
        mudou = true;
        acoes.push(`${item.caminho} · ${caminho}: Ambiente.qualidade → "auto"`);
      }
      for (const filho of no.filhos ?? []) visitar(filho, caminho);
    };
    visitar(lida.cena.raiz, "");
    if (mudou && !experimentar) C.gravarCena(projeto, item.caminho, lida.cena, lida.marca);
  }
  return acoes;
}

/**
 * Corrige automaticamente problemas seguros no projeto (precarregar em guiões, formatação e otimizações de cena).
 * Cria um checkpoint de segurança antes de gravar quando experimentar=false.
 * @param {object} projeto
 * @param {object} [opcoes]
 * @returns {Promise<object>}
 */
export async function autocorrigirProjeto(
  projeto,
  { experimentar = false, precarregar = true, formatarCodigo = true, otimizarCenas = false } = {},
) {
  const listaPre = precarregar ? proporPrecarregar(projeto) : [];
  const cenasPrev = otimizarCenas ? otimizarCenasSeguras(projeto, true) : [];
  const vaiMudarAlgo = listaPre.length > 0 || cenasPrev.length > 0 || formatarCodigo;
  let checkpoint = null;
  if (!experimentar && vaiMudarAlgo) {
    checkpoint = criarCheckpoint(projeto, {
      titulo: "Antes de autocorrigir",
      autor: "ia",
      resumo: "Cópia automática criada por oficina_corrigir.",
    });
  }
  if (!experimentar) {
    for (const item of listaPre) P.gravar(projeto, item.caminho, item.novoTexto);
  }
  const cenasOtimizadas = otimizarCenas ? otimizarCenasSeguras(projeto, experimentar) : [];
  let codigoArrumado = [];
  let codigoFalhou = [];
  if (formatarCodigo && !experimentar) {
    const res = await arrumarProjeto(projeto);
    codigoArrumado = res.mudaram;
    codigoFalhou = res.falharam;
  }
  return {
    experimentar,
    checkpoint,
    precarregar: listaPre.map(({ caminho, faltam }) => ({ caminho, faltam })),
    codigoArrumado,
    codigoFalhou,
    cenasOtimizadas,
  };
}
