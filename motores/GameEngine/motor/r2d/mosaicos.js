// O tileset de um Mapa2D: que mosaico da imagem corresponde a cada letra do mapa,
// e a escolha da peça de borda pelos vizinhos.
// Não usa o browser: o editor, o MCP e o verificador também o chamam.

/**
 * Um mosaico da imagem. Coluna e linha contam de 0, a partir do canto de cima à esquerda.
 * @typedef {object} Mosaico
 * @property {number} coluna
 * @property {number} linha
 * @property {boolean} bordas Se for um bloco de 4 × 4 peças, com as bordas escolhidas pelos vizinhos (autotile).
 */

/**
 * Uma letra do mapa, com tudo o que se sabe dela.
 * @typedef {object} LetraDoMapa
 * @property {string} letra
 * @property {string} cor
 * @property {Mosaico | null} mosaico
 * @property {boolean} solido
 * @property {boolean} sombra
 * @property {boolean} decoracao
 * @property {boolean} visivel Se se desenha. As que não se desenham são marcas.
 * @property {boolean} usada Se aparece no mapa.
 */

/** Um bloco com bordas automáticas tem esta largura e esta altura, em mosaicos. */
export const LADO_DO_BLOCO = 4;

/** O que se corta à volta de cada mosaico, em píxeis, para não apanhar a cor do vizinho na imagem. */
const FOLGA_SUAVE = 0.5;
const FOLGA_PIXEL_ART = 0.02;

const ENTRADA = /^(\S)\s*:\s*(auto\s+)?(\d+)\s*,\s*(\d+)$/i;
const COR = /^\s*(.)\s*[:=]\s*(#[0-9a-f]{6})\s*$/i;

/** @param {unknown} texto @returns {string[]} */
const letrasDe = (texto) => [...String(texto ?? "")];

/** Interpreta "#:#rrggbb, =:#112233". @param {unknown} texto @returns {Object<string, string>} */
export function lerMapaDeCores(texto) {
  const cores = {};
  for (const parte of String(texto ?? "").split(/[,;\n]+/)) {
    const achado = COR.exec(parte);
    if (achado) cores[achado[1]] = achado[2].toLowerCase();
  }
  return cores;
}

/**
 * Lê a propriedade «mosaicos»: uma entrada por linha (ou separadas por ;), com a letra, a coluna e a linha.
 * "#: auto 0,0" é um bloco de 4 × 4 com bordas automáticas; "=: 4,0" é um mosaico só.
 * @param {unknown} texto
 * @returns {{ mosaicos: Object<string, Mosaico>, erros: string[] }}
 */
export function lerMosaicos(texto) {
  const mosaicos = {};
  const erros = [];
  for (const parte of String(texto ?? "").split(/[;\n]+/)) {
    const entrada = parte.trim();
    if (!entrada) continue;
    const achado = ENTRADA.exec(entrada);
    if (!achado) {
      erros.push(`não percebo «${entrada}». Escreve «#: 2,0» ou «#: auto 0,0»`);
      continue;
    }
    const [, letra, bordas, coluna, linha] = achado;
    if (mosaicos[letra]) erros.push(`a letra «${letra}» está repetida: vale a última`);
    mosaicos[letra] = { coluna: Number(coluna), linha: Number(linha), bordas: !!bordas };
  }
  return { mosaicos, erros };
}

/** @param {Object<string, Mosaico>} mosaicos @returns {string} O texto da propriedade «mosaicos». */
export function escreverMosaicos(mosaicos) {
  return Object.entries(mosaicos)
    .map(([letra, m]) => `${letra}: ${m.bordas ? "auto " : ""}${m.coluna},${m.linha}`)
    .join("\n");
}

/**
 * O mesmo texto com o mosaico de uma letra trocado, junto ou tirado.
 * @param {string} texto
 * @param {string} letra
 * @param {Mosaico | null} mosaico
 * @returns {string}
 */
export function comMosaico(texto, letra, mosaico) {
  const { mosaicos } = lerMosaicos(texto);
  if (mosaico) mosaicos[letra] = mosaico;
  else delete mosaicos[letra];
  return escreverMosaicos(mosaicos);
}

/** @param {unknown} valor @returns {[number, number]} Colunas e linhas da imagem, sempre 1 ou mais. */
export function lerGrelha(valor) {
  const inteiro = (n) => Math.max(1, Math.round(Number(n)) || 1);
  return [inteiro(valor?.[0]), inteiro(valor?.[1])];
}

/**
 * A posição, num bloco de 4, da peça que tem ou não vizinho antes e depois.
 * @param {boolean} antes À esquerda, ou em cima.
 * @param {boolean} depois À direita, ou em baixo.
 * @returns {number} 0 é o princípio, 1 o meio, 2 o fim e 3 uma peça sozinha.
 */
function posicaoNoBloco(antes, depois) {
  if (antes && depois) return 1;
  if (depois) return 0;
  return antes ? 2 : 3;
}

/**
 * A peça de um bloco com bordas automáticas, pelos quatro lados.
 * @param {{ cima: boolean, direita: boolean, baixo: boolean, esquerda: boolean }} vizinhos
 * @returns {[number, number]} A coluna e a linha dentro do bloco.
 */
export function pecaDeBorda({ cima, direita, baixo, esquerda }) {
  return [posicaoNoBloco(esquerda, direita), posicaoNoBloco(cima, baixo)];
}

/**
 * O recorte de um mosaico, em píxeis da imagem.
 * @param {{ largura: number, altura: number }} textura
 * @param {[number, number]} grelha
 * @param {number} coluna
 * @param {number} linha
 * @param {boolean} pixelado
 * @returns {number[]} [x, y, largura, altura]
 */
function recorteDe(textura, [colunas, linhas], coluna, linha, pixelado) {
  const largura = textura.largura / colunas;
  const altura = textura.altura / linhas;
  const folga = Math.min(pixelado ? FOLGA_PIXEL_ART : FOLGA_SUAVE, largura / 4, altura / 4);
  return [
    coluna * largura + folga,
    linha * altura + folga,
    largura - folga * 2,
    altura - folga * 2,
  ];
}

/** Um mosaico cabe na imagem? @param {Mosaico} mosaico @param {[number, number]} grelha */
function cabeNaGrelha({ coluna, linha, bordas }, [colunas, linhas]) {
  const lado = bordas ? LADO_DO_BLOCO : 1;
  return coluna + lado <= colunas && linha + lado <= linhas;
}

/**
 * O que o Mapa precisa de saber para desenhar cada letra que tem mosaico.
 * @param {{ mosaicos: string, grelha: number[], pixelado: boolean }} propriedades
 * @param {{ largura: number, altura: number }} textura
 * @returns {Object<string, object>} letra → { textura, quadro } ou { textura, pecas, terreno }
 */
export function mosaicosDaImagem({ mosaicos: texto, grelha: valor, pixelado }, textura) {
  const grelha = lerGrelha(valor);
  const prontos = {};
  for (const [letra, mosaico] of Object.entries(lerMosaicos(texto).mosaicos)) {
    if (!cabeNaGrelha(mosaico, grelha)) continue;
    const { coluna, linha, bordas } = mosaico;
    const recorte = (c, l) => recorteDe(textura, grelha, coluna + c, linha + l, pixelado);
    if (!bordas) {
      prontos[letra] = { textura, quadro: recorte(0, 0) };
      continue;
    }
    const lados = Array.from({ length: LADO_DO_BLOCO }, (_, i) => i);
    // letras com o mesmo bloco são o mesmo terreno: ligam-se umas às outras
    prontos[letra] = {
      textura,
      pecas: lados.map((l) => lados.map((c) => recorte(c, l))),
      terreno: `${coluna},${linha}`,
    };
  }
  return prontos;
}

/**
 * O que está mal no tileset de um Mapa2D.
 * @param {object} propriedades As do nó, com as que faltam já preenchidas.
 * @returns {{ erros: string[], avisos: string[] }}
 */
export function verTileset({ tileset, grelha: valor, mosaicos: texto }) {
  const { mosaicos, erros } = lerMosaicos(texto);
  const avisos = [];
  const letras = Object.entries(mosaicos);
  if (!tileset) {
    if (letras.length) avisos.push("«mosaicos» não faz nada sem um «tileset»");
    return { erros, avisos };
  }
  if (!Array.isArray(valor) || !valor.every((n) => Number.isInteger(n) && n > 0))
    erros.push("«grelha» tem de ter dois números inteiros a partir de 1: colunas e linhas");
  if (!letras.length)
    avisos.push("há um «tileset», mas nenhuma letra em «mosaicos»: a imagem não se vê");
  const [colunas, linhas] = lerGrelha(valor);
  for (const [letra, mosaico] of letras) {
    if (cabeNaGrelha(mosaico, [colunas, linhas])) continue;
    const { coluna, linha, bordas } = mosaico;
    const oQue = bordas ? "o bloco de 4 × 4 que começa em" : "o mosaico";
    erros.push(
      `«${letra}»: ${oQue} ${coluna},${linha} sai da imagem (${colunas} colunas × ${linhas} linhas)`,
    );
  }
  return { erros, avisos };
}

/**
 * As letras que um Mapa2D conhece ou usa, para a paleta do editor.
 * @param {object} propriedades As do nó, com as que faltam já preenchidas.
 * @returns {{ letras: LetraDoMapa[], erros: string[] }}
 */
export function letrasDoMapa(propriedades) {
  const { tileset, linhas, solido, sombra, decoracao, cor, cores } = propriedades;
  const paleta = lerMapaDeCores(cores);
  const { mosaicos } = lerMosaicos(propriedades.mosaicos);
  const solidos = new Set(letrasDe(solido));
  const sombras = new Set(letrasDe(sombra));
  const decoracoes = new Set(letrasDe(decoracao));
  const usadas = new Set(letrasDe(linhas));
  for (const branco of ["\r", "\n"]) usadas.delete(branco);
  const todas = new Set([
    ...solidos,
    ...Object.keys(mosaicos),
    ...sombras,
    ...decoracoes,
    ...Object.keys(paleta),
    ...usadas,
  ]);
  const letras = [...todas].map((letra) => {
    const mosaico = tileset ? (mosaicos[letra] ?? null) : null;
    const desenhada = solidos.has(letra) || sombras.has(letra) || decoracoes.has(letra);
    return {
      letra,
      cor: paleta[letra] ?? (mosaico ? "#ffffff" : cor),
      mosaico,
      solido: solidos.has(letra),
      sombra: sombras.has(letra),
      decoracao: decoracoes.has(letra),
      visivel: desenhada || !!mosaico,
      usada: usadas.has(letra),
    };
  });
  return {
    letras: letras.filter(({ letra, visivel }) => visivel || !/[.\s]/.test(letra)),
    erros: verTileset(propriedades).erros,
  };
}
