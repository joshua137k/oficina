// As contas da árvore de animação: as condições das passagens, os pesos das misturas e a troca de estados.
// Não toca em modelos nem na página: serve ao jogo, ao editor e ao MCP.

/** O que a árvore já sabe sozinha, se estiver num Personagem ou num Personagem2D. */
export const DO_PERSONAGEM = {
  velocidade: "A quantos metros por segundo anda, sem contar subir e descer. Nunca é negativo.",
  frente:
    "O mesmo, só para a frente. Negativo: anda para trás. " +
    "Num Personagem2D de plataformas, a frente é para onde está virado (negativo: derrapa ou recua). " +
    "Visto de cima é o eixo Y: positivo anda para cima no ecrã, negativo para baixo.",
  lado:
    "O mesmo, só para a direita. Negativo: para a esquerda. " +
    "Num Personagem2D é sempre o eixo X do ecrã, esteja virado para onde estiver.",
  sobe: "A quantos metros por segundo sobe. Negativo: cai. Num Personagem2D visto de cima é sempre 0.",
  noChao: "Tem os pés no chão? Num Personagem2D visto de cima é sempre sim.",
  trepa: "Está numa escada? Num Personagem2D é o guião que o diz, com aTrepar.",
};

/** Um gatilho por usar apaga-se ao fim destes segundos: um ataque pedido no ar não sai muito depois. */
const DURA_O_GATILHO = 0.3;

const PEDACOS = /\s*(>=|<=|==|!=|[<>=!()]|-?\d+(?:\.\d+)?|[\p{L}_][\p{L}\p{N}_]*)/uy;
const COMPARAR = {
  ">": (um, outro) => um > outro,
  "<": (um, outro) => um < outro,
  ">=": (um, outro) => um >= outro,
  "<=": (um, outro) => um <= outro,
  "=": (um, outro) => um === outro,
  "==": (um, outro) => um === outro,
  "!=": (um, outro) => um !== outro,
};
const FIXOS = new Map([
  ["sim", true],
  ["true", true],
  ["false", false],
]);
const NEGAR = new Set(["!", "nao", "não"]);

/** @typedef {(valores: Record<string, number | boolean>) => number | boolean} Conta */

/** @param {string} texto @returns {string[]} */
function partir(texto) {
  const pedacos = [];
  PEDACOS.lastIndex = 0;
  while (texto.slice(PEDACOS.lastIndex).trim()) {
    const de = PEDACOS.lastIndex;
    const achado = PEDACOS.exec(texto);
    if (!achado) throw new Error(`não percebo «${texto.slice(de).trim()}»`);
    pedacos.push(achado[1]);
  }
  return pedacos;
}

/** Lê uma condição da esquerda para a direita: «ou» é o mais fraco, depois «e», depois as comparações. */
class LeitorDeCondicao {
  /** @type {Set<string>} */
  nomes = new Set();
  /** @type {number} */
  aqui = 0;

  /** @param {string} texto */
  constructor(texto) {
    this.pedacos = partir(texto);
  }
  _ver() {
    return this.pedacos[this.aqui];
  }
  _tirar() {
    return this.pedacos[this.aqui++];
  }

  /** @returns {Conta} */
  ler() {
    if (!this.pedacos.length) throw new Error("está vazia");
    const conta = this._ou();
    if (this._ver() !== undefined) throw new Error(`«${this._ver()}» está a mais`);
    return conta;
  }
  _ou() {
    let conta = this._e();
    while (this._ver() === "ou") {
      this._tirar();
      const [um, outro] = [conta, this._e()];
      conta = (valores) => um(valores) || outro(valores);
    }
    return conta;
  }
  _e() {
    let conta = this._comparacao();
    while (this._ver() === "e") {
      this._tirar();
      const [um, outro] = [conta, this._comparacao()];
      conta = (valores) => um(valores) && outro(valores);
    }
    return conta;
  }
  _comparacao() {
    if (NEGAR.has(this._ver()) && this.pedacos[this.aqui + 1] !== undefined) {
      this._tirar();
      const conta = this._comparacao();
      return (valores) => !conta(valores);
    }
    const um = this._valor();
    const comparar = COMPARAR[this._ver()];
    if (!comparar) return um;
    this._tirar();
    const outro = this._valor();
    return (valores) => comparar(um(valores), outro(valores));
  }
  _valor() {
    const pedaco = this._tirar();
    if (pedaco === undefined) throw new Error("falta o fim");
    if (pedaco === "(") {
      const conta = this._ou();
      if (this._tirar() !== ")") throw new Error("falta fechar um parêntesis");
      return conta;
    }
    if (/^-?\d/.test(pedaco)) return () => Number(pedaco);
    if (FIXOS.has(pedaco)) return () => FIXOS.get(pedaco);
    if (NEGAR.has(pedaco) && pedaco !== "!") return () => false; // «noChao = nao»
    if (!/^[\p{L}_]/u.test(pedaco)) throw new Error(`«${pedaco}» está fora do sítio`);
    this.nomes.add(pedaco);
    return (valores) => valores[pedaco] ?? 0;
  }
}

/** @type {Map<string, { conta: Conta, nomes: Set<string> }>} */
const lidas = new Map();

/**
 * Uma condição como «velocidade > 3 e noChao». Aceita e, ou, nao, parêntesis e > < >= <= = !=.
 * @param {string} texto
 * @returns {{ conta: Conta, nomes: Set<string> }} nomes: os valores de que precisa.
 */
export function lerCondicao(texto) {
  if (!lidas.has(texto)) {
    const leitor = new LeitorDeCondicao(texto);
    lidas.set(texto, { conta: leitor.ler(), nomes: leitor.nomes });
  }
  return lidas.get(texto);
}

/** @param {{ em: number, anim: string }[]} pontos @param {number} valor */
function pesosNumaLinha(pontos, valor) {
  const ordem = [...pontos].sort((um, outro) => um.em - outro.em);
  const depois = ordem.findIndex((ponto) => ponto.em > valor);
  if (depois === 0) return { [ordem[0].anim]: 1 };
  if (depois < 0) return { [ordem.at(-1).anim]: 1 };
  const [um, outro] = [ordem[depois - 1], ordem[depois]];
  const k = (valor - um.em) / (outro.em - um.em);
  return somarPesos([
    [um.anim, 1 - k],
    [outro.anim, k],
  ]);
}

/** A mesma animação pode estar em dois pontos. @param {[string, number][]} pares */
function somarPesos(pares) {
  /** @type {Record<string, number>} */
  const pesos = {};
  for (const [anim, peso] of pares) if (peso > 0) pesos[anim] = (pesos[anim] ?? 0) + peso;
  return pesos;
}

/**
 * Pesos num plano. Cada ponto perde força a caminho de cada um dos outros («gradient band», de Rune Johansen):
 * em cima de um ponto só conta ele, e passa-se de uns para os outros sem saltos.
 * @param {{ em: [number, number], anim: string }[]} pontos
 * @param {[number, number]} valor
 */
function pesosNumPlano(pontos, [x, y]) {
  const forcas = pontos.map(({ em: [ax, ay] }) => {
    const perdas = pontos.map(({ em: [bx, by] }) => {
      const [dx, dy] = [bx - ax, by - ay];
      const longe = dx * dx + dy * dy;
      return longe ? 1 - ((x - ax) * dx + (y - ay) * dy) / longe : 1;
    });
    return Math.max(0, Math.min(1, ...perdas));
  });
  const soma = forcas.reduce((total, forca) => total + forca, 0) || 1;
  return somarPesos(pontos.map(({ anim }, i) => [anim, forcas[i] / soma]));
}

/**
 * Quanto conta cada animação de uma mistura.
 * @param {{ mistura: string | [string, string], pontos: object[] }} estado
 * @param {Record<string, number | boolean>} valores
 * @returns {Record<string, number>}
 */
export function pesosDaMistura({ mistura, pontos }, valores) {
  const ler = (nome) => Number(valores[nome] ?? 0);
  if (Array.isArray(mistura)) return pesosNumPlano(pontos, mistura.map(ler));
  return pesosNumaLinha(pontos, ler(mistura));
}

/**
 * @typedef {object} Passagem
 * @property {string} de Um estado, ou «*» para qualquer um.
 * @property {string} para
 * @property {string} [quando] Uma condição.
 * @property {boolean} [noFim] Só quando a animação do estado chega ao fim.
 * @property {number} [fade] Segundos.
 */

/**
 * A primeira passagem que se pode fazer agora, ou null.
 * @param {{ passagens?: Passagem[] }} camada
 * @param {string} estado O de agora.
 * @param {Record<string, number | boolean>} valores
 * @param {boolean} acabou A animação do estado chegou ao fim?
 * @returns {Passagem | null}
 */
export function passagemAFazer({ passagens = [] }, estado, valores, acabou) {
  const serve = ({ de, para, quando, noFim }) => {
    if (de !== estado && !(de === "*" && para !== estado)) return false;
    if (noFim && !acabou) return false;
    return quando ? !!lerCondicao(quando).conta(valores) : !!noFim;
  };
  return passagens.find(serve) ?? null;
}

/** Os valores de um jogo: números, sim ou não, e gatilhos (ligam-se uma vez e apagam-se ao serem usados). */
export class Valores {
  /** @type {Record<string, number | boolean>} */
  agora = {};
  /** @type {Map<string, number>} Os gatilhos ligados, e quantos segundos ainda duram. */
  _ligados = new Map();

  /** @param {Record<string, number | boolean | "gatilho">} [comeco] */
  constructor(comeco = {}) {
    /** @type {Set<string>} */
    this.gatilhos = new Set(Object.keys(comeco).filter((nome) => comeco[nome] === "gatilho"));
    for (const [nome, valor] of Object.entries(comeco)) {
      this.agora[nome] = valor === "gatilho" ? false : valor;
    }
  }
  /** @param {string} nome */
  ligar(nome) {
    this.agora[nome] = true;
    this._ligados.set(nome, DURA_O_GATILHO);
  }
  /** Os que uma condição usou. @param {string | undefined} quando */
  gastar(quando) {
    if (!quando) return;
    for (const nome of lerCondicao(quando).nomes) if (this._ligados.has(nome)) this._apagar(nome);
  }
  /** @param {number} dt */
  passar(dt) {
    for (const [nome, falta] of this._ligados) {
      if (falta > dt) this._ligados.set(nome, falta - dt);
      else this._apagar(nome);
    }
  }
  /** @param {string} nome */
  _apagar(nome) {
    this.agora[nome] = false;
    this._ligados.delete(nome);
  }
}
