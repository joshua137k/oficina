// Correção de cor da imagem acabada: saturação, contraste e temperatura.
// Só entra nos shaders de quem a pede: com os três valores de origem não se faz conta nenhuma.

/**
 * @typedef {{ saturacao: number, contraste: number, ganhos: number[] }} Correcao
 *   ganhos: por quanto se multiplica o vermelho, o verde e o azul (a temperatura).
 */

/** Quanto pesa cada cor na claridade que se vê. */
const CLARIDADE = [0.2126, 0.7152, 0.0722];

/** Quantas vezes o vermelho, o verde e o azul dobram com a temperatura a 1. */
const AQUECER = [0.4, 0.04, -0.62];

/** O código que faz a correção: vec3 corrigir(vec3 cor), com a cor como vai para o ecrã. */
export const GLSL_CORRIGIR = `
uniform vec2 uSaturacaoContraste;
uniform vec3 uGanhos;
vec3 corrigir(vec3 cor){
  // a temperatura é uma luz: multiplica-se em linear
  cor = pow(min(pow(max(cor, 0.0), vec3(2.2)) * uGanhos, 1.0), vec3(1.0 / 2.2));
  // a subir, uma curva em S: aperta o meio sem queimar as pontas
  float contraste = uSaturacaoContraste.y;
  vec3 escuro = 0.5 * pow(2.0 * min(cor, 0.5), vec3(contraste));
  vec3 claro = 1.0 - 0.5 * pow(2.0 * min(1.0 - cor, 0.5), vec3(contraste));
  cor = contraste > 1.0 ? mix(escuro, claro, step(0.5, cor)) : mix(vec3(0.5), cor, contraste);
  float claridade = dot(cor, vec3(${CLARIDADE.join(", ")}));
  vec3 longe = (cor - claridade) * uSaturacaoContraste.x;
  // uma cor que já não cabe no ecrã fica no limite, com o mesmo tom, em vez de virar outra
  float maior = max(longe.r, max(longe.g, longe.b));
  float menor = min(longe.r, min(longe.g, longe.b));
  float cabe = min((1.0 - claridade) / max(maior, 1e-4), claridade / max(-menor, 1e-4));
  return claridade + longe * min(1.0, cabe);
}
`;

/**
 * O que a cena pede, ou null se a imagem fica como está.
 * @param {{ saturacao?: number, contraste?: number, temperatura?: number }} cinema O render.cinema.
 * @returns {Correcao | null}
 */
export function correcaoDe({ saturacao = 1, contraste = 1, temperatura = 0 }) {
  if (saturacao === 1 && contraste === 1 && !temperatura) return null;
  const ganhos = AQUECER.map((dobras) => 2 ** (dobras * temperatura));
  // o cinzento muda de cor, mas não fica mais claro nem mais escuro
  const claridade = ganhos.reduce((soma, ganho, i) => soma + ganho * CLARIDADE[i], 0);
  return {
    saturacao: Math.max(0, saturacao),
    contraste: Math.max(0, contraste),
    ganhos: ganhos.map((ganho) => ganho / claridade),
  };
}

/**
 * Manda os valores a um programa que tem GLSL_CORRIGIR e já está em uso.
 * @param {WebGL2RenderingContext} placa
 * @param {{ u: (nome: string) => WebGLUniformLocation | null }} prog
 * @param {Correcao} correcao
 */
export function porCorrecao(placa, prog, { saturacao, contraste, ganhos }) {
  placa.uniform2f(prog.u("uSaturacaoContraste"), saturacao, contraste);
  placa.uniform3fv(prog.u("uGanhos"), ganhos);
}
