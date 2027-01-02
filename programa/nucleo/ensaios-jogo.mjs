// Ensaios reprodutíveis do projeto (ensaios/*.json): gravação, execução, histórico leve e suite completa.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { CASA } from "./caminhos.mjs";
import * as C from "./cenas.mjs";
import * as P from "./projetos.mjs";
import { abrir, pausa } from "./ver.mjs";
import { contarErro } from "./mcp-depurador.mjs";
import { correrPassoInteracao, esperarArranque, lerMetricas } from "./ensaios-passos.mjs";

const APARELHOS = {
  pc: [1280, 720, 1, false],
  telemovel: [390, 844, 2, true],
  "telemovel-deitado": [844, 390, 2, true],
};
const PASTA_RESULTADOS = join(CASA, "ensaios-resultados");

/**
 * Converte um nome legível em slug seguro para ficheiro em ensaios/.
 * @param {string} nome
 * @returns {string}
 */
function slugDeEnsaio(nome) {
  const limpo = String(nome || "ensaio")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return limpo || "ensaio";
}

/**
 * Caminho relativo normalizado dentro de ensaios/ (acaba sempre em .json).
 * @param {string} nomeOuCaminho
 * @returns {string}
 */
export function caminhoDeEnsaio(nomeOuCaminho) {
  const bruto = String(nomeOuCaminho || "").trim().replaceAll("\\", "/");
  if (!bruto) throw new P.Erro("falta o nome do ensaio");
  if (bruto.startsWith("ensaios/")) {
    const base = bruto.slice("ensaios/".length).replace(/\.json$/i, "");
    if (!base || base.includes("/") || base.includes("..")) {
      throw new P.Erro("caminho de ensaio inválido: " + bruto);
    }
    return `ensaios/${slugDeEnsaio(base)}.json`;
  }
  return `ensaios/${slugDeEnsaio(bruto.replace(/\.json$/i, ""))}.json`;
}

/**
 * Valida a estrutura de um ficheiro de ensaio antes de gravar ou correr.
 * @param {object} dados
 * @returns {object}
 */
export function validarEnsaio(dados) {
  if (!dados || typeof dados !== "object") throw new P.Erro("o ensaio tem de ser um objeto JSON");
  const nome = typeof dados.nome === "string" && dados.nome.trim() ? dados.nome.trim() : "Ensaio";
  const descricao = typeof dados.descricao === "string" ? dados.descricao.trim() : "";
  const cena = typeof dados.cena === "string" && dados.cena.trim() ? dados.cena.trim() : "";
  const aparelho = dados.aparelho ?? "pc";
  if (!APARELHOS[aparelho]) {
    throw new P.Erro(`aparelho inválido: «${aparelho}». Há: ${Object.keys(APARELHOS).join(", ")}`);
  }
  if (!Array.isArray(dados.passos) || !dados.passos.length) {
    throw new P.Erro("um ensaio precisa de pelo menos um passo em «passos»");
  }
  for (let i = 0; i < dados.passos.length; i++) {
    const passo = dados.passos[i];
    if (!passo || typeof passo !== "object" || Array.isArray(passo)) {
      throw new P.Erro(`passo ${i + 1} inválido: tem de ser um objeto`);
    }
  }
  return {
    formato: 1,
    nome,
    descricao,
    ...(cena ? { cena } : {}),
    aparelho,
    ...(dados.servidor ? { servidor: true } : {}),
    passos: dados.passos,
  };
}

/**
 * Lê o registo dos últimos resultados de ensaios deste projeto (guardado fora da pasta do projeto).
 * @param {object} projeto
 * @returns {Record<string, object>}
 */
export function lerUltimosResultados(projeto) {
  const arq = join(PASTA_RESULTADOS, `${projeto.id}.json`);
  if (!existsSync(arq)) return {};
  try {
    return JSON.parse(readFileSync(arq, "utf8")) ?? {};
  } catch {
    return {};
  }
}

/**
 * Guarda o resumo do último resultado de um ensaio fora da pasta do projeto.
 * @param {object} projeto
 * @param {string} caminho
 * @param {object} resumo
 */
function guardarResultado(projeto, caminho, resumo) {
  mkdirSync(PASTA_RESULTADOS, { recursive: true });
  const atual = lerUltimosResultados(projeto);
  atual[caminho] = resumo;
  writeFileSync(join(PASTA_RESULTADOS, `${projeto.id}.json`), JSON.stringify(atual, null, 2) + "\n");
}

/**
 * Lista todos os ensaios guardados em ensaios/*.json com metadados e último resultado conhecido.
 * @param {object} projeto
 * @returns {object[]}
 */
export function listarEnsaios(projeto) {
  const pasta = join(projeto.pasta, "ensaios");
  if (!existsSync(pasta)) return [];
  const ultimos = lerUltimosResultados(projeto);
  const lista = [];
  for (const nome of readdirSync(pasta).sort()) {
    if (!nome.endsWith(".json")) continue;
    const caminho = `ensaios/${nome}`;
    try {
      const dados = JSON.parse(readFileSync(join(pasta, nome), "utf8"));
      lista.push({
        caminho,
        nome: dados.nome || basename(nome, ".json"),
        descricao: dados.descricao || "",
        cena: dados.cena || "",
        aparelho: dados.aparelho || "pc",
        passos: Array.isArray(dados.passos) ? dados.passos.length : 0,
        ultimo: ultimos[caminho] ?? null,
      });
    } catch (erro) {
      lista.push({
        caminho,
        nome: basename(nome, ".json"),
        descricao: "",
        cena: "",
        aparelho: "pc",
        passos: 0,
        erroLeitura: erro.message,
        ultimo: ultimos[caminho] ?? null,
      });
    }
  }
  return lista;
}

/**
 * Lê um ficheiro de ensaio do projeto.
 * @param {object} projeto
 * @param {string} nomeOuCaminho
 * @returns {{ caminho: string, dados: object }}
 */
export function lerEnsaio(projeto, nomeOuCaminho) {
  const caminho = caminhoDeEnsaio(nomeOuCaminho);
  const { texto } = P.ler(projeto, caminho);
  let dados;
  try {
    dados = JSON.parse(texto);
  } catch (erro) {
    throw new P.Erro(`${caminho} não é JSON válido: ${erro.message}`);
  }
  return { caminho, dados: validarEnsaio(dados) };
}

/**
 * Grava um ensaio validado na pasta ensaios/ do projeto.
 * @param {object} projeto
 * @param {string} nomeOuCaminho
 * @param {object} dados
 * @returns {{ caminho: string, dados: object }}
 */
export function gravarEnsaio(projeto, nomeOuCaminho, dados) {
  const caminho = caminhoDeEnsaio(nomeOuCaminho);
  const validado = validarEnsaio(dados);
  P.gravar(projeto, caminho, JSON.stringify(validado, null, 2) + "\n");
  return { caminho, dados: validado };
}

/**
 * Apaga um ficheiro de ensaio da pasta ensaios/ do projeto.
 * @param {object} projeto
 * @param {string} nomeOuCaminho
 * @returns {string}
 */
export function apagarEnsaio(projeto, nomeOuCaminho) {
  const caminho = caminhoDeEnsaio(nomeOuCaminho);
  const real = P.dentro(projeto, caminho);
  if (!existsSync(real)) throw new P.Erro(`não encontrei ${caminho}`, 404);
  rmSync(real);
  return caminho;
}

/**
 * Executa uma sequência de passos e asserções num projeto sem janela (usado por oficina_jogar e pelos ensaios).
 * @param {object} servidor
 * @param {object} projeto
 * @param {object} [opcoes]
 * @returns {Promise<object>}
 */
export async function executarPassos(servidor, projeto, opcoes = {}) {
  const inicio = Date.now();
  const dim = APARELHOS[opcoes.aparelho ?? "pc"] ?? APARELHOS.pc;
  const tipos = await C.tiposDe(projeto);
  if (tipos.preso) throw new P.Erro("não abri a página, porque ficava presa: " + tipos.avisos.join("; "));
  const servProj = opcoes.servidor ? await servidor.API.servidorArrancar({ id: projeto.id }) : null;
  const fecharServProj = async () => {
    if (!servProj) return [];
    const trab = servidor.trabalhos.get(servProj.trabalho);
    await servidor.API.servidorParar({ id: projeto.id });
    return trab.registo.slice(-15);
  };
  const sufixo = opcoes.cena ? "?cena=" + encodeURIComponent(opcoes.cena) : "";
  const pagina = await abrir(`${servidor.enderecoDoJogo(projeto)}index.html${sufixo}`, {
    largura: dim[0],
    altura: dim[1],
    escala: dim[2],
    movel: dim[3],
  });
  const estado = { fotos: [], notas: [], afirmacoes: [] };
  try {
    const pronto = await esperarArranque(pagina, projeto.tipo !== "app", projeto.rust ? 200000 : 25000);
    if (!pronto) {
      estado.notas.push("O jogo não chegou a arrancar.");
      estado.afirmacoes.push({ nome: "Arranque do jogo", passou: false, detalhe: "não arrancou a tempo" });
    }
    await pausa(400);
    const passos = opcoes.passos ?? [];
    for (let i = 0; i < passos.length; i++) {
      if (!(await correrPassoInteracao(pagina, passos[i], i, estado))) break;
    }
    estado.fotos.push({ rotulo: "final", buffer: await pagina.imagem() });
    const erroDep = await contarErro(pagina);
    if (erroDep) estado.notas.push(erroDep);
    const metricas = await lerMetricas(pagina);
    const registoServidor = servProj ? await fecharServProj() : [];
    const errosConsola = pagina.consola.filter((linha) => linha.tipo === "erro" && !/favicon/.test(linha.texto));
    const falhou = estado.afirmacoes.filter((item) => !item.passou).length;
    const passou = estado.afirmacoes.filter((item) => item.passou).length;
    return {
      ok: pronto && falhou === 0 && errosConsola.length === 0,
      duracaoMs: Date.now() - inicio,
      passou,
      falhou,
      afirmacoes: estado.afirmacoes,
      fotos: estado.fotos,
      notas: estado.notas,
      metricas,
      consola: pagina.consola,
      errosConsola: errosConsola.length,
      registoServidor,
    };
  } finally {
    await pagina.fechar();
    await fecharServProj();
  }
}

/**
 * Corre um ensaio guardado em ensaios/*.json e regista o último resultado para o editor e a IA.
 * @param {object} servidor
 * @param {object} projeto
 * @param {string} nomeOuCaminho
 * @returns {Promise<object>}
 */
export async function correrEnsaio(servidor, projeto, nomeOuCaminho) {
  const { caminho, dados } = lerEnsaio(projeto, nomeOuCaminho);
  const res = await executarPassos(servidor, projeto, {
    cena: dados.cena || undefined,
    aparelho: dados.aparelho || "pc",
    servidor: !!dados.servidor,
    passos: dados.passos,
  });
  const resumo = {
    caminho,
    nome: dados.nome,
    ok: res.ok,
    quando: new Date().toISOString(),
    duracaoMs: res.duracaoMs,
    passou: res.passou,
    falhou: res.falhou,
    errosConsola: res.errosConsola,
    fps: res.metricas?.fps ?? null,
    afirmacoes: res.afirmacoes,
  };
  guardarResultado(projeto, caminho, resumo);
  return { caminho, dados, ...res, resumo };
}

/**
 * Corre todos os ensaios da pasta ensaios/ de um projeto por ordem alfabética.
 * @param {object} servidor
 * @param {object} projeto
 * @returns {Promise<{ ok: boolean, total: number, passaram: number, falharam: number, resultados: object[] }>}
 */
export async function correrTodosEnsaios(servidor, projeto) {
  const lista = listarEnsaios(projeto);
  const resultados = [];
  for (const item of lista) {
    if (item.erroLeitura) {
      resultados.push({
        caminho: item.caminho,
        nome: item.nome,
        ok: false,
        duracaoMs: 0,
        passou: 0,
        falhou: 1,
        errosConsola: 0,
        afirmacoes: [{ nome: "Leitura JSON", passou: false, detalhe: item.erroLeitura }],
        fotos: [],
      });
      continue;
    }
    resultados.push(await correrEnsaio(servidor, projeto, item.caminho));
  }
  const passaram = resultados.filter((item) => item.ok).length;
  return {
    ok: resultados.length > 0 && passaram === resultados.length,
    total: resultados.length,
    passaram,
    falharam: resultados.length - passaram,
    resultados,
  };
}
