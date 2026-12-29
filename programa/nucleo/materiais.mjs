// A tabela «materiais» de um Modelo: { "nome no .glb": "recursos/x.material.json" }.
import { closeSync, openSync, readFileSync, readSync } from "node:fs";
import { OS_OUTROS } from "../../motores/GameEngine/motor/cena/materiais.js";

const MARCA_DO_GLB = 0x46546c67;
const TAMANHO_DO_CABECALHO = 20;

/**
 * Diz o que está mal na forma da tabela, ou "".
 * @param {unknown} tabela
 */
export function erroNosMateriais(tabela) {
  if (!tabela || typeof tabela !== "object" || Array.isArray(tabela)) {
    return "tem de ser { nome do material no .glb: ficheiro .material.json }";
  }
  for (const [nome, ficheiro] of Object.entries(tabela)) {
    if (typeof ficheiro !== "string") return `«${nome}» tem de ser o caminho de um ficheiro`;
    if (ficheiro && !ficheiro.endsWith(".material.json")) {
      return `«${nome}» tem de ser um ficheiro .material.json (tem ${ficheiro})`;
    }
  }
  return "";
}

/**
 * O JSON de um .glb ou .gltf. De um .glb só lê o princípio: o resto pode ter centenas de MB.
 * @param {string} caminho
 */
export function lerCabecalho(caminho) {
  const aberto = openSync(caminho, "r");
  try {
    const cabecalho = Buffer.alloc(TAMANHO_DO_CABECALHO);
    const lidos = readSync(aberto, cabecalho, 0, TAMANHO_DO_CABECALHO, 0);
    if (lidos === TAMANHO_DO_CABECALHO && cabecalho.readUInt32LE(0) === MARCA_DO_GLB) {
      const texto = Buffer.alloc(cabecalho.readUInt32LE(12));
      readSync(aberto, texto, 0, texto.length, TAMANHO_DO_CABECALHO);
      return JSON.parse(texto.toString("utf8"));
    }
  } finally {
    closeSync(aberto);
  }
  return JSON.parse(readFileSync(caminho, "utf8"));
}

/**
 * Os nomes dos materiais de um modelo.
 * @param {string} caminho
 * @returns {string[]}
 */
export function materiaisDoGlb(caminho) {
  const materiais = lerCabecalho(caminho).materials ?? [];
  return [...new Set(materiais.map((material) => material.name || ""))];
}

/**
 * Os nomes da tabela que o modelo não tem.
 * @param {Record<string, string>} tabela
 * @param {string[]} nomes Os que o modelo tem.
 */
export const nomesAMais = (tabela, nomes) =>
  Object.keys(tabela).filter((nome) => nome !== OS_OUTROS && !nomes.includes(nome));
