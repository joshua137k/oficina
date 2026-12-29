// As animações de um Sprite: o que se guarda na cena, as contas do quadro e a validação.
// Não usa o browser: o editor, o MCP e o verificador também a chamam.

/**
 * Uma animação por folha: { andar: { primeiro: 0, quadros: 8, fps: 10, repetir: true } }.
 * @typedef {object} AnimacaoDoSprite
 * @property {number} [primeiro] O primeiro quadro, a contar de 0, da esquerda para a direita e de cima para baixo.
 * @property {number} quadros Quantos quadros tem.
 * @property {number} [fps] Quadros por segundo.
 * @property {boolean} [repetir] Volta ao princípio no fim. Sem isto, repete.
 */

export const FPS_POR_OMISSAO = 10;
/** Somar passos de 1/60 não dá números redondos: o que falta menos do que isto já passou. */
const FOLGA = 1e-6;

/**
 * Em que quadro vai uma animação.
 * @param {AnimacaoDoSprite} animacao
 * @param {number} segundos Desde que começou.
 * @returns {{ quadro: number, acabou: boolean }}
 */
export function quadroEm(
  { primeiro = 0, quadros, fps = FPS_POR_OMISSAO, repetir = true },
  segundos,
) {
  const passados = Math.floor(segundos * fps + FOLGA);
  if (repetir) return { quadro: primeiro + (passados % quadros), acabou: false };
  return { quadro: primeiro + Math.min(passados, quadros - 1), acabou: passados >= quadros };
}

/** @param {unknown} valor */
const eInteiro = (valor, minimo) => Number.isInteger(valor) && valor >= minimo;

/**
 * Diz o que está mal nas animações de um Sprite, ou null.
 * @param {unknown} animacoes
 * @returns {string | null}
 */
export function erroNasAnimacoesDoSprite(animacoes) {
  const eObjeto = (valor) => !!valor && typeof valor === "object" && !Array.isArray(valor);
  if (!eObjeto(animacoes)) return "tem de ser { nome: { primeiro, quadros, fps, repetir } }";
  for (const [nome, animacao] of Object.entries(animacoes)) {
    const mau = (porque) => `animação «${nome}»: ${porque}`;
    if (!eObjeto(animacao)) return mau("tem de ser { primeiro, quadros, fps, repetir }");
    const { primeiro = 0, quadros, fps = FPS_POR_OMISSAO, repetir = true, ...outros } = animacao;
    const aMais = Object.keys(outros)[0];
    if (aMais) return mau(`não conheço «${aMais}». Há: primeiro, quadros, fps, repetir`);
    if (!eInteiro(primeiro, 0)) return mau("«primeiro» tem de ser um número inteiro a partir de 0");
    if (!eInteiro(quadros, 1)) return mau("«quadros» tem de ser um número inteiro a partir de 1");
    if (!(Number.isFinite(fps) && fps > 0)) return mau("«fps» tem de ser maior que 0");
    if (typeof repetir !== "boolean") return mau("«repetir» tem de ser true ou false");
  }
  return null;
}
