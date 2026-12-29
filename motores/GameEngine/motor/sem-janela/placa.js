// Uma placa gráfica que não existe: responde a tudo o que o desenho lhe pede e não faz nada.
// Assim o motor cria as malhas e os materiais como sempre, e as peças que também têm física nascem inteiras.

/** @type {number} O que se responde a «qual é o máximo de…»: chega para qualquer pergunta. */
const MAXIMO = 4096;

/** As perguntas em que «nada» não serve de resposta. */
const RESPOSTAS = {
  getProgramParameter: () => true,
  getShaderParameter: () => true,
  getQueryParameter: () => true,
  getUniformLocation: () => null,
  getAttribLocation: () => -1,
  getUniformBlockIndex: () => 0,
  getInternalformatParameter: () => [1],
  getContextAttributes: () => ({ antialias: false }),
  getShaderInfoLog: () => "",
  getProgramInfoLog: () => "",
  getError: () => 0,
  isContextLost: () => false,
  // um canvas 2D
  measureText: () => ({ width: 0, actualBoundingBoxAscent: 0, actualBoundingBoxDescent: 0 }),
  getImageData: (_x, _y, largura, altura) => pontosVazios(largura, altura),
  createImageData: (largura, altura) => pontosVazios(largura, altura),
  createLinearGradient: () => ({ addColorStop() {} }),
  createRadialGradient: () => ({ addColorStop() {} }),
  createPattern: () => ({}),
};
/** As constantes que têm de valer zero. */
const ZEROS = new Set(["NONE", "ZERO", "NO_ERROR", "POINTS", "FALSE"]);

/**
 * @param {number} largura
 * @param {number} altura
 * @returns {{ width: number, height: number, data: Uint8ClampedArray }}
 */
function pontosVazios(largura, altura) {
  return { width: largura, height: altura, data: new Uint8ClampedArray(largura * altura * 4) };
}

/**
 * Um contexto de desenho que aceita tudo, WebGL2 ou 2D. As constantes (MAIÚSCULAS) valem um número só delas, o
 * que começa por «create» devolve um objeto, e o resto não faz nada.
 * @param {object} canvas
 * @returns {object}
 */
export function contextoInerte(canvas) {
  const nomes = new Map();
  const perguntar = (constante) => (nomes.get(constante)?.startsWith("MAX_") ? MAXIMO : 0);
  const feito = { canvas, ...RESPOSTAS, getParameter: perguntar };
  const inventar = (nome) => {
    if (/^[A-Z][A-Z0-9_]*$/.test(nome)) {
      if (ZEROS.has(nome)) return 0;
      nomes.set(nomes.size + 1, nome);
      return nomes.size;
    }
    if (nome.startsWith("create") || nome === "fenceSync") return () => ({});
    return () => null;
  };
  return new Proxy(feito, {
    get(alvo, nome) {
      if (typeof nome === "string" && nome !== "then" && !(nome in alvo)) {
        if (nome.startsWith("_")) return undefined;
        alvo[nome] = inventar(nome);
      }
      return alvo[nome];
    },
  });
}
