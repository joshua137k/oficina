// Diagnóstico estático de otimização 3D para cenas e recursos (instancing, relva GPU, luzes e compressão).
import { existsSync, statSync } from "node:fs";
import { lerCabecalho } from "./materiais.mjs";
import * as P from "./projetos.mjs";

const LIMITE_MODELOS_REPETIDOS = 12;
const LIMITE_MALHAS_REPETIDAS = 25;
const LIMITE_ERVA_DISPERSAO = 500;
const LIMITE_SOMBRA_RELVA = 3000;
const LIMITE_BYTES_GLB = 1024 * 1024;
const LIMITE_BYTES_TEXTURA = 1536 * 1024;

/**
 * Percorre uma cena 3D e recolhe métricas úteis para sugestões de otimização.
 * @param {object} raiz
 * @returns {object}
 */
function analisarCena(raiz) {
  const modelos = new Map();
  const malhas = new Map();
  const achados = [];
  let luzes = 0;
  let focosSombra = 0;
  const visitar = (no, caminho, dentroJuntar) => {
    if (!no || typeof no !== "object") return;
    const aqui = caminho ? `${caminho}/${no.nome ?? ""}` : (no.nome ?? "");
    const props = no.props ?? {};
    const juntado = dentroJuntar || !!props.juntarNoJogo;
    const tipo = no.tipo;
    if (tipo === "Modelo" && props.ficheiro && !juntado) {
      modelos.set(props.ficheiro, (modelos.get(props.ficheiro) ?? 0) + 1);
    } else if (tipo === "Malha" && !juntado) {
      const forma = props.forma ?? "caixa";
      malhas.set(forma, (malhas.get(forma) ?? 0) + 1);
    } else if (tipo === "Dispersao" && props.oque === "erva" && (props.quantas ?? 150) >= LIMITE_ERVA_DISPERSAO) {
      achados.push({
        no: aqui,
        mensagem:
          `Dispersao com ${props.quantas} tufos de erva: troca pelo nó Relva ` +
          "(GPU por blocos, vento em ondas, dobra ao passar e menos triângulos em Web/telemóvel).",
      });
    } else if (tipo === "Relva" && props.sombra && (props.quantas ?? 12000) >= LIMITE_SOMBRA_RELVA) {
      achados.push({
        no: aqui,
        mensagem:
          `Relva com sombra ligada (${props.quantas ?? 12000} tufos): ` +
          "desliga «Faz sombra» para poupar GPU em Web e telemóvel.",
      });
    } else if (tipo === "LuzPonto") {
      luzes++;
    } else if (tipo === "LuzFoco") {
      luzes++;
      if (props.sombra) focosSombra++;
    } else if (tipo === "Ambiente" && props.qualidade === "ultra") {
      achados.push({
        no: aqui,
        mensagem:
          "Ambiente fixo em «ultra»: usa «auto» (ou «alta») para manter 60 FPS estáveis entre PC Web e telemóvel.",
      });
    }
    for (const filho of no.filhos ?? []) visitar(filho, aqui, juntado);
  };
  visitar(raiz, "", false);
  return { modelos, malhas, luzes, focosSombra, achados };
}

/**
 * Verifica se um ficheiro .glb/.gltf usa compressão Draco ou meshopt no cabeçalho JSON.
 * @param {string} caminhoAbsoluto
 * @returns {boolean}
 */
function glbComprimido(caminhoAbsoluto) {
  try {
    const cab = lerCabecalho(caminhoAbsoluto);
    const exts = [...(cab.extensionsUsed ?? []), ...(cab.extensionsRequired ?? [])];
    return exts.includes("EXT_meshopt_compression") || exts.includes("KHR_draco_mesh_compression");
  } catch {
    return true;
  }
}

/**
 * Procura modelos e texturas pesados sem compressão no projeto 3D.
 * @param {object} projeto
 * @param {{ cena: string, no: string, mensagem: string }[]} dicas
 */
function analisarRecursosPesados(projeto, dicas) {
  for (const entrada of P.ficheiros(projeto)) {
    if (entrada.pasta) continue;
    const absoluto = P.resolver(projeto, entrada.caminho);
    if (!existsSync(absoluto)) continue;
    const tamanho = statSync(absoluto).size;
    if (/\.glb$/i.test(entrada.caminho) && tamanho > LIMITE_BYTES_GLB && !glbComprimido(absoluto)) {
      const megas = (tamanho / 1048576).toFixed(1);
      dicas.push({
        cena: entrada.caminho,
        no: "",
        mensagem:
          `modelo ${megas} MB sem compressão Draco/meshopt ` +
          "(na exportação HTML é comprimido com meshopt; para menos peso em disco, exporta com Draco ou meshopt).",
      });
    } else if (/\.(png|jpe?g)$/i.test(entrada.caminho) && tamanho > LIMITE_BYTES_TEXTURA) {
      const megas = (tamanho / 1048576).toFixed(1);
      dicas.push({
        cena: entrada.caminho,
        no: "",
        mensagem:
          `textura grande (${megas} MB): converte para .ktx2 (BasisU) ou reduz a resolução ` +
          "para poupar VRAM na Web e em Android.",
      });
    }
  }
}

/**
 * Produz sugestões acionáveis de otimização 3D (instancing, relva GPU, luzes, sombras e compressão de assets)
 * sem gerar falsos erros em cenas válidas.
 * @param {object} projeto
 * @param {Map<string, { raiz: object }>} cenasCarregadas
 * @returns {{ cena: string, no: string, mensagem: string }[]}
 */
export function dicasDeOtimizacao3d(projeto, cenasCarregadas) {
  const dicas = [];
  let temCena3d = false;
  for (const [ficheiro, { raiz }] of cenasCarregadas) {
    if (raiz?.tipo === "No2D" || raiz?.tipo === "Ecra") continue;
    temCena3d = true;
    const analise = analisarCena(raiz);
    for (const item of analise.achados) dicas.push({ cena: ficheiro, no: item.no, mensagem: item.mensagem });
    for (const [glb, contagem] of analise.modelos) {
      if (contagem >= LIMITE_MODELOS_REPETIDOS) {
        dicas.push({
          cena: ficheiro,
          no: "",
          mensagem:
            `${contagem} nós Modelo repetidos de «${glb}»: junta-os com MultiMalha ou Dispersao ` +
            "(ou liga juntarNoJogo no pai) para desenhar numa chamada.",
        });
      }
    }
    for (const [forma, contagem] of analise.malhas) {
      if (contagem >= LIMITE_MALHAS_REPETIDAS) {
        dicas.push({
          cena: ficheiro,
          no: "",
          mensagem:
            `${contagem} nós Malha («${forma}») soltos: agrupa com MultiMalha ou liga juntarNoJogo ` +
            "para reduzir chamadas e CPU.",
        });
      }
    }
    if (analise.focosSombra > 4) {
      dicas.push({
        cena: ficheiro,
        no: "",
        mensagem:
          `${analise.focosSombra} nós LuzFoco com sombra ativa (o motor desenha até 4 sombras de foco ` +
          "por fotograma): desliga sombra nos menos importantes.",
      });
    }
    if (analise.luzes > 8) {
      dicas.push({
        cena: ficheiro,
        no: "",
        mensagem:
          `${analise.luzes} luzes dinâmicas na cena (acima de 8 pesa em telemóvel e nos raios volumétricos; ` +
          "máximo ativo de 32): usa luz assada ou emissivos para pontos distantes.",
      });
    }
  }
  if (temCena3d) analisarRecursosPesados(projeto, dicas);
  return dicas;
}
