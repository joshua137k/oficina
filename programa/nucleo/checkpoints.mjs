// Checkpoints leves por projeto: guardados fora da pasta do jogo (~/.oficina/checkpoints/<projetoId>/).
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CASA } from "./caminhos.mjs";
import * as P from "./projetos.mjs";

const RAIZ = join(CASA, "checkpoints");
const MAX_CHECKPOINTS = 30;
const EXTENSOES_TEXTO = /\.(cena\.json|material\.json|terreno\.json|json|m?js|css|html?|glsl|md|txt)$/i;
const PASTAS_IGNORADAS = /^(dist|build|motor|backoffice|node_modules|\.git|\.oficina)(\/|$)/;
const MAX_BYTES_FICHEIRO = 512 * 1024;

/**
 * Pasta onde ficam os checkpoints de um projeto.
 * @param {object} projeto
 * @returns {string}
 */
function pastaCheckpoints(projeto) {
  return join(RAIZ, projeto.id);
}

/**
 * Lê todos os ficheiros textuais editáveis do projeto (cenas, guiões, ensaios, config, materiais).
 * Ignora silenciosamente ficheiros inacessíveis ou maiores que 512 KB.
 * @param {object} projeto
 * @returns {Record<string, string>}
 */
function recolherFicheirosEditaveis(projeto) {
  const mapa = {};
  for (const item of P.ficheiros(projeto)) {
    if (item.pasta || PASTAS_IGNORADAS.test(item.caminho) || !EXTENSOES_TEXTO.test(item.caminho)) continue;
    const real = P.dentro(projeto, item.caminho);
    try {
      if (statSync(real).size > MAX_BYTES_FICHEIRO) continue;
      mapa[item.caminho] = readFileSync(real, "utf8");
    } catch {
      continue;
    }
  }
  return mapa;
}

/**
 * Carrega um checkpoint pelo seu identificador.
 * @param {object} projeto
 * @param {string} checkpointId
 * @returns {object}
 */
function carregarCheckpoint(projeto, checkpointId) {
  const limpo = String(checkpointId || "").replace(/[^a-zA-Z0-9_-]/g, "");
  if (!limpo) throw new P.Erro("falta o id do checkpoint");
  const arquivo = join(pastaCheckpoints(projeto), `${limpo}.json`);
  if (!existsSync(arquivo)) throw new P.Erro(`não encontrei o checkpoint «${limpo}»`, 404);
  return JSON.parse(readFileSync(arquivo, "utf8"));
}

/**
 * Remove checkpoints antigos quando se ultrapassa o limite por projeto.
 * @param {string} pasta
 */
function podarAntigos(pasta) {
  const todos = readdirSync(pasta)
    .filter((nome) => nome.endsWith(".json"))
    .map((nome) => {
      const caminho = join(pasta, nome);
      try {
        const dados = JSON.parse(readFileSync(caminho, "utf8"));
        return { caminho, quando: dados.quando || "" };
      } catch {
        return { caminho, quando: "" };
      }
    })
    .sort((a, b) => b.quando.localeCompare(a.quando));
  for (const velho of todos.slice(MAX_CHECKPOINTS)) rmSync(velho.caminho, { force: true });
}

/**
 * Cria um checkpoint com todos os ficheiros editáveis atuais do projeto.
 * @param {object} projeto
 * @param {{ titulo?: string, autor?: "ia" | "humano", resumo?: string }} [opcoes]
 * @returns {{ id: string, titulo: string, autor: string, quando: string, resumo: string, totalFicheiros: number }}
 */
export function criarCheckpoint(projeto, { titulo = "Checkpoint", autor = "ia", resumo = "" } = {}) {
  const pasta = pastaCheckpoints(projeto);
  mkdirSync(pasta, { recursive: true });
  const quando = new Date().toISOString();
  const id = `${quando.slice(0, 19).replace(/[-:T]/g, "")}-${randomBytes(2).toString("hex")}`;
  const ficheiros = recolherFicheirosEditaveis(projeto);
  const registo = {
    id,
    titulo: String(titulo || "Checkpoint").trim().slice(0, 120),
    autor: autor === "humano" ? "humano" : "ia",
    quando,
    resumo: String(resumo || "").trim().slice(0, 400),
    ficheiros,
  };
  writeFileSync(join(pasta, `${id}.json`), JSON.stringify(registo));
  podarAntigos(pasta);
  return {
    id: registo.id,
    titulo: registo.titulo,
    autor: registo.autor,
    quando: registo.quando,
    resumo: registo.resumo,
    totalFicheiros: Object.keys(ficheiros).length,
  };
}

/**
 * Lista os checkpoints do projeto, do mais recente para o mais antigo, ignorando ficheiros corrompidos.
 * @param {object} projeto
 * @returns {object[]}
 */
export function listarCheckpoints(projeto) {
  const pasta = pastaCheckpoints(projeto);
  if (!existsSync(pasta)) return [];
  const lista = [];
  for (const nome of readdirSync(pasta)) {
    if (!nome.endsWith(".json")) continue;
    try {
      const dados = JSON.parse(readFileSync(join(pasta, nome), "utf8"));
      lista.push({
        id: dados.id,
        titulo: dados.titulo,
        autor: dados.autor,
        quando: dados.quando,
        resumo: dados.resumo || "",
        totalFicheiros: Object.keys(dados.ficheiros ?? {}).length,
      });
    } catch {
      continue;
    }
  }
  return lista.sort((a, b) => b.quando.localeCompare(a.quando));
}

/**
 * Compara um checkpoint com o estado atual dos ficheiros do projeto.
 * @param {object} projeto
 * @param {string} checkpointId
 * @returns {object}
 */
export function compararCheckpoint(projeto, checkpointId) {
  const ponto = carregarCheckpoint(projeto, checkpointId);
  const atuais = recolherFicheirosEditaveis(projeto);
  const guardados = ponto.ficheiros ?? {};
  const alterados = [];
  const novosAgora = [];
  const apagadosAgora = [];
  for (const [caminho, texto] of Object.entries(guardados)) {
    if (!(caminho in atuais)) apagadosAgora.push(caminho);
    else if (atuais[caminho] !== texto) alterados.push(caminho);
  }
  for (const caminho of Object.keys(atuais)) {
    if (!(caminho in guardados)) novosAgora.push(caminho);
  }
  return {
    id: ponto.id,
    titulo: ponto.titulo,
    quando: ponto.quando,
    alterados: alterados.sort(),
    novosAgora: novosAgora.sort(),
    apagadosAgora: apagadosAgora.sort(),
  };
}

/**
 * Restaura um checkpoint gravando primeiro um checkpoint de segurança do estado atual.
 * @param {object} projeto
 * @param {string} checkpointId
 * @returns {object}
 */
export function restaurarCheckpoint(projeto, checkpointId) {
  const ponto = carregarCheckpoint(projeto, checkpointId);
  const seguranca = criarCheckpoint(projeto, {
    titulo: `Antes de restaurar «${ponto.titulo}»`,
    autor: "humano",
    resumo: `Cópia automática antes de voltar ao checkpoint ${ponto.id}.`,
  });
  const atuais = recolherFicheirosEditaveis(projeto);
  const guardados = ponto.ficheiros ?? {};
  const repostos = [];
  const removidos = [];
  for (const [caminho, texto] of Object.entries(guardados)) {
    if (atuais[caminho] !== texto) {
      P.gravar(projeto, caminho, texto);
      repostos.push(caminho);
    }
  }
  for (const caminho of Object.keys(atuais)) {
    if (!(caminho in guardados)) {
      rmSync(P.dentro(projeto, caminho), { force: true });
      removidos.push(caminho);
    }
  }
  return {
    restaurado: ponto.id,
    titulo: ponto.titulo,
    seguranca,
    repostos: repostos.sort(),
    removidos: removidos.sort(),
  };
}
