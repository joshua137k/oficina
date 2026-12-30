// Mudar uma árvore de animação: estados, passagens, valores e camadas. Só contas: não toca na página.

export const CAIXA = { largura: 150, altura: 46 };
/** A origem das passagens que valem em qualquer estado. */
export const QUALQUER = "*";
const COLUNA = 250;
const FILA = 82;
const MARGEM = 24;

/** @typedef {[number, number]} Sitio */

/** @param {string} base @param {string[]} usados @returns {string} */
export function nomeLivre(base, usados) {
  if (!usados.includes(base)) return base;
  let vez = 2;
  while (usados.includes(`${base}${vez}`)) vez++;
  return `${base}${vez}`;
}

/** A quantas passagens do primeiro está cada estado. @param {object} camada @returns {Map<string, number>} */
function distancias({ inicial, passagens = [] }) {
  const longe = new Map([[inicial, 0]]);
  const fila = [inicial];
  while (fila.length) {
    const nome = fila.shift();
    for (const { de, para } of passagens) {
      if (de !== nome || longe.has(para)) continue;
      longe.set(para, longe.get(nome) + 1);
      fila.push(para);
    }
  }
  return longe;
}

/**
 * Onde se desenha cada estado. Os que ainda não foram arrumados à mão põem-se sozinhos.
 * @param {object} camada
 * @returns {Map<string, Sitio>} Com «*» também.
 */
export function sitiosDe(camada) {
  const { estados, sitioDeQualquer } = camada;
  const nomes = Object.keys(estados);
  /** @type {Map<string, Sitio>} */
  const sitios = new Map();
  for (const nome of nomes) if (estados[nome].sitio) sitios.set(nome, estados[nome].sitio);
  if (sitioDeQualquer) sitios.set(QUALQUER, sitioDeQualquer);
  const longe = distancias(camada);
  const livre = ([x, y]) =>
    [...sitios.values()].every(
      ([outroX, outroY]) => Math.abs(outroX - x) >= CAIXA.largura || Math.abs(outroY - y) >= FILA,
    );
  const arrumar = (nome, coluna) => {
    if (sitios.has(nome)) return;
    /** @type {Sitio} */
    const sitio = [MARGEM + coluna * COLUNA, MARGEM];
    while (!livre(sitio)) sitio[1] += FILA;
    sitios.set(nome, sitio);
  };
  for (const nome of nomes) arrumar(nome, longe.get(nome) ?? 1);
  arrumar(QUALQUER, 0);
  return sitios;
}

/**
 * Onde a linha entre dois centros sai de uma caixa.
 * @param {Sitio} centro
 * @param {number} dx
 * @param {number} dy
 */
function naBorda([x, y], dx, dy) {
  const paraX = dx ? CAIXA.largura / 2 / Math.abs(dx) : Infinity;
  const paraY = dy ? CAIXA.altura / 2 / Math.abs(dy) : Infinity;
  const quanto = Math.min(paraX, paraY);
  return [x + dx * quanto, y + dy * quanto];
}

/**
 * A linha de uma seta, de borda a borda.
 * @param {Sitio} de
 * @param {Sitio} para
 * @param {number} desvio Para o lado: a ida e a volta não ficam uma em cima da outra.
 * @returns {{ inicio: Sitio, fim: Sitio, meio: Sitio }}
 */
export function linhaDaSeta(de, para, desvio) {
  const longe = Math.hypot(para[0] - de[0], para[1] - de[1]) || 1;
  const [dx, dy] = [(para[0] - de[0]) / longe, (para[1] - de[1]) / longe];
  const centro = ([x, y]) => [
    x + CAIXA.largura / 2 - dy * desvio,
    y + CAIXA.altura / 2 + dx * desvio,
  ];
  const inicio = naBorda(centro(de), dx, dy);
  const fim = naBorda(centro(para), -dx, -dy);
  return { inicio, fim, meio: [(inicio[0] + fim[0]) / 2, (inicio[1] + fim[1]) / 2] };
}

/** Uma passagem em poucas palavras. @param {{ quando?: string, noFim?: boolean }} passagem */
export function resumoDaPassagem({ quando, noFim }) {
  if (noFim) return quando ? `no fim, se ${quando}` : "no fim";
  return quando || "falta a condição";
}

/** Um estado em poucas palavras. @param {object} estado */
export function resumoDoEstado({ anim, mistura, pontos = [] }) {
  if (mistura) return `${pontos.length} por ${[mistura].flat().join(" e ")}`;
  return anim || "vazio";
}

/**
 * Põe um estado novo.
 * @param {object} camada
 * @param {object} estado
 * @param {string} [base]
 * @returns {string} O nome dele.
 */
export function juntarEstado(camada, estado, base = "estado") {
  const nome = nomeLivre(base, Object.keys(camada.estados));
  camada.estados[nome] = estado;
  return nome;
}

/**
 * Troca uma chave sem mudar a ordem.
 * @param {Record<string, unknown>} tabela
 * @param {string} antes
 * @param {string} depois
 */
const trocarChave = (tabela, antes, depois) =>
  Object.fromEntries(
    Object.entries(tabela).map(([nome, valor]) => [nome === antes ? depois : nome, valor]),
  );

/** @param {object} camada @param {string} antes @param {string} depois */
export function mudarNomeDoEstado(camada, antes, depois) {
  const trocar = (nome) => (nome === antes ? depois : nome);
  camada.estados = trocarChave(camada.estados, antes, depois);
  camada.inicial = trocar(camada.inicial);
  for (const passagem of camada.passagens ?? []) {
    passagem.de = trocar(passagem.de);
    passagem.para = trocar(passagem.para);
  }
}

/** Tira um estado e as passagens dele. @param {object} camada @param {string} nome */
export function tirarEstado(camada, nome) {
  delete camada.estados[nome];
  camada.passagens = (camada.passagens ?? []).filter(
    ({ de, para }) => de !== nome && para !== nome,
  );
  if (camada.inicial === nome) [camada.inicial] = Object.keys(camada.estados);
}

/**
 * Muda o nome de um valor em todo o lado onde se usa.
 * @param {object} grafo
 * @param {string} antes
 * @param {string} depois
 */
export function mudarNomeDoValor(grafo, antes, depois) {
  const trocar = (nome) => (nome === antes ? depois : nome);
  const naCondicao = (texto) => texto.replace(/[\p{L}_][\p{L}\p{N}_]*/gu, trocar);
  grafo.valores = trocarChave(grafo.valores, antes, depois);
  for (const { estados, passagens = [] } of grafo.camadas) {
    for (const estado of Object.values(estados)) {
      const { mistura, velocidade } = estado;
      if (mistura) estado.mistura = Array.isArray(mistura) ? mistura.map(trocar) : trocar(mistura);
      if (typeof velocidade === "string") estado.velocidade = trocar(velocidade);
    }
    for (const passagem of passagens) {
      if (passagem.quando) passagem.quando = naCondicao(passagem.quando);
    }
  }
}

/** Uma árvore com um só estado. @param {object} [estado] */
export const grafoNovo = (estado = { anim: "" }) => ({
  valores: {},
  camadas: [{ nome: "Corpo", inicial: "inicio", estados: { inicio: estado }, passagens: [] }],
});

/**
 * Junta uma camada que só mexe alguns ossos.
 * @param {object} grafo
 * @param {string[]} ossos
 * @returns {number} Qual é.
 */
export function juntarCamada(grafo, ossos) {
  const nomes = grafo.camadas.map(({ nome }) => nome);
  grafo.camadas.push({
    nome: nomeLivre("Camada", nomes),
    ossos,
    inicial: "nada",
    estados: { nada: {} },
    passagens: [],
  });
  return grafo.camadas.length - 1;
}
