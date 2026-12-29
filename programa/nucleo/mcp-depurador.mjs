// Os passos do oficina_jogar que param o jogo, o avançam, e leem e mudam os valores dos nós e dos guiões.
// Quem sabe do jogo é o motor/cena/depurador.js, que corre na página.

/**
 * @typedef {object} Passo
 * @property {boolean} [pausar] true pára, false continua.
 * @property {number} [avancar] Quantos passos de 1/60 de segundo.
 * @property {string} [ler] O nó.
 * @property {string[]} [campos] Só estes valores do nó a ler.
 * @property {{ no: string, valores: Record<string, any> }} [mudar]
 */

/** @type {number} Um minuto de jogo. */
const MAIS_PASSOS = 3600;
const NOMES = ["pausar", "avancar", "ler", "mudar"];

/** O que o oficina_jogar diz destes passos. */
export const AJUDA_DO_DEPURADOR =
  "Para depurar um jogo: {pausar:true} (false continua), {avancar:30} (dá 30 passos de 1/60 s e fica parado), " +
  "{ler:'Jogador'} (os valores do nó e as variáveis do guião; '' é a raiz; " +
  "com campos:['pos','guiao.vida'], só esses), " +
  "{mudar:{no:'Jogador',valores:{pos:[0,2,0],'guiao.vida':3}}} (só nesta partida). " +
  "Os nós criados por código também servem. Se um guião der erro, a resposta traz os valores do nó dele.";

/** @param {Passo} passo */
export const eDoDepurador = (passo) => NOMES.some((nome) => passo[nome] !== undefined);

/**
 * Corre na página.
 * @param {Passo} passo
 * @returns {Promise<string>}
 */
async function fazerNaPagina({ pausar, avancar, ler, campos, mudar }) {
  const endereco = new URL("./motor/cena/depurador.js", document.baseURI).href;
  const { depuradorDaPagina } = await import(endereco);
  const depurador = depuradorDaPagina();
  const { relogio } = depurador.jogo;
  const onde = () => `passo ${depurador.estado.passo} (${depurador.estado.tempo.toFixed(2)} s)`;
  const feito = [];
  if (mudar) {
    for (const [caminho, valor] of Object.entries(mudar.valores ?? {}))
      feito.push(`${caminho} ${await depurador.mudar(mudar.no, caminho, valor)}`);
    return `Mudei ${mudar.no}: ${feito.join(", ")}`;
  }
  if (ler !== undefined) return depurador.contar(ler, campos);
  if (avancar !== undefined) {
    await relogio.avancar(avancar);
    const emPausa = depurador.estado.pausado ? ". O próprio jogo está em pausa (jogo.pausado)" : "";
    return `Parado no ${onde()}${emPausa}`;
  }
  if (!pausar) {
    relogio.continuar();
    return `A correr desde o ${onde()}`;
  }
  relogio.parar();
  return `Parado no ${onde()}`;
}

/** Corre na página. O erro que parou o jogo, com os valores do nó, ou "". */
async function contarErroNaPagina() {
  if ((window.__motor?.relogio?.erro ?? null) === null) return "";
  const { depuradorDaPagina } = await import(
    new URL("./motor/cena/depurador.js", document.baseURI).href
  );
  return depuradorDaPagina().contarErro();
}

/** @param {Passo} passo */
function validar({ avancar, mudar }) {
  const certo = Number.isInteger(avancar) && avancar > 0 && avancar <= MAIS_PASSOS;
  if (avancar !== undefined && !certo)
    throw new Error(`avancar precisa de um número inteiro de 1 a ${MAIS_PASSOS}`);
  if (mudar && (typeof mudar.no !== "string" || !Object.keys(mudar.valores ?? {}).length))
    throw new Error("mudar precisa de {no:'Jogador',valores:{pos:[0,2,0]}}");
}

/**
 * @param {{ avaliar: (codigo: string) => Promise<any> }} pagina
 * @param {Passo} passo
 * @returns {Promise<string>} O que aconteceu, para a resposta.
 */
export async function depurar(pagina, passo) {
  try {
    validar(passo);
    return await pagina.avaliar(`(${fazerNaPagina})(${JSON.stringify(passo)})`);
  } catch (erro) {
    const mensagem = erro.message.split("\n")[0].replace(/^Error: /, "");
    const semDepurador = /dynamically imported module/.test(mensagem);
    const porque = semDepurador ? "não é um jogo, ou tem uma cópia antiga do motor" : mensagem;
    return `${JSON.stringify(passo)} não deu: ${porque}`;
  }
}

/** @param {{ avaliar: (codigo: string) => Promise<any> }} pagina */
export const contarErro = (pagina) => pagina.avaliar(`(${contarErroNaPagina})()`).catch(() => "");
