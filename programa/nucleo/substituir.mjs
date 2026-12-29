// Substituir um texto em todo o projeto: nas cenas, nos guiões e nos outros ficheiros de texto.
// Ou muda tudo, ou não muda nada. O que lá estava fica no lixo da Oficina, e pode voltar atrás.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { CASA } from "./caminhos.mjs";
import { tiposDe, validarNo } from "./cenas.mjs";
import { erroDeSintaxe } from "./legivel.mjs";
import { eDeTexto } from "./procura.mjs";
import * as P from "./projetos.mjs";

/**
 * @typedef {object} Opcoes
 * @property {boolean} [igual] Só o que está escrito exatamente assim. Sem isto, não liga a
 *   maiúsculas nem a acentos.
 * @property {boolean} [palavra] Só palavras inteiras.
 * @property {string[]} [so] Só nestes ficheiros.
 */

/** @typedef {{ linha: number, antes: string, depois: string }} Exemplo */
/** @typedef {{ caminho: string, vezes: number, exemplos: Exemplo[], marca?: string }} Mudado */
/**
 * Troca um texto. vezes: quantas trocou. nomes: quantas deixou, por serem nomes de ficheiros.
 * @typedef {(onde: string) => { texto: string, vezes: number, nomes: number }} Troca
 */

const LETRA = /[\p{L}\p{N}_$]/u;
const ACENTOS = /[\u0300-\u036f]/g;
const EXEMPLOS_POR_FICHEIRO = 3;
const LETRAS_POR_EXEMPLO = 160;

// a identidade do projeto e das apps não se muda assim, e o backoffice/ traz a física do motor
const DE_FORA = /^(projeto|app|package|package-lock)\.json$|^backoffice\//;

const RECIBO = ".substituir.json";

const simples = (letra) => letra.toLowerCase().normalize("NFD").replace(ACENTOS, "");

/**
 * O texto sem maiúsculas nem acentos, e o sítio de onde veio cada letra.
 * @param {string} texto
 */
function dobrar(texto) {
  let dobrado = "";
  const origem = [];
  for (let i = 0; i < texto.length; i++) {
    const letras = simples(texto[i]);
    dobrado += letras;
    for (let k = 0; k < letras.length; k++) origem.push(i);
  }
  origem.push(texto.length);
  return { dobrado, origem };
}

/**
 * Os nomes de ficheiros onde o texto aparece só em parte. Mudar um bocado deles deixava as cenas e o
 * código a apontar para um ficheiro que não existe.
 * @param {string[]} caminhos Os ficheiros do projeto.
 * @param {string} texto
 * @returns {string[]} Já sem maiúsculas nem acentos.
 */
export function nomesAProteger(caminhos, texto) {
  const procurado = dobrar(texto).dobrado;
  const nomes = new Set();
  for (const caminho of caminhos) {
    const inteiro = dobrar(caminho).dobrado;
    const curto = inteiro.split("/").at(-1);
    if (procurado.includes(curto)) continue; // procura-se o ficheiro inteiro: troca-se por outro
    for (const nome of [inteiro, curto]) if (nome.includes(procurado)) nomes.add(nome);
  }
  return [...nomes];
}

/**
 * Os sítios de um texto onde está um destes nomes.
 * @param {string} dobrado
 * @param {string[]} nomes
 * @returns {{ inicio: number, fim: number }[]}
 */
function sitiosDosNomes(dobrado, nomes) {
  const sitios = [];
  for (const nome of nomes) {
    let inicio = dobrado.indexOf(nome);
    while (inicio >= 0) {
      const fim = inicio + nome.length;
      const solto = !LETRA.test(dobrado[inicio - 1] ?? " ") && !LETRA.test(dobrado[fim] ?? " ");
      if (solto) sitios.push({ inicio, fim });
      inicio = dobrado.indexOf(nome, inicio + 1);
    }
  }
  return sitios;
}

/**
 * Uma função que troca todas as vezes que o texto aparece.
 * @param {string} texto
 * @param {string} por
 * @param {Opcoes} [opcoes]
 * @param {string[]} [protegidos] O que nomesAProteger() devolveu.
 * @returns {Troca}
 */
export function fazerTroca(texto, por, { igual = false, palavra = false } = {}, protegidos = []) {
  const procurado = dobrar(texto).dobrado;
  const contarLetra = (onde, lugar) => palavra && LETRA.test(onde[lugar] ?? " ");
  return (onde) => {
    const { dobrado, origem } = dobrar(onde);
    if (!dobrado.includes(procurado)) return { texto: onde, vezes: 0, nomes: 0 };
    const sitios = sitiosDosNomes(dobrado, protegidos);
    let novo = "";
    let copiado = 0;
    let vezes = 0;
    let nomes = 0;
    let lugar = dobrado.indexOf(procurado);
    while (lugar >= 0) {
      const ate = lugar + procurado.length;
      const inicio = origem[lugar];
      const fim = origem[ate];
      const serve =
        (!igual || onde.slice(inicio, fim) === texto) &&
        !contarLetra(onde, inicio - 1) &&
        !contarLetra(onde, fim);
      const deFicheiro = serve && sitios.some((sitio) => sitio.inicio <= lugar && ate <= sitio.fim);
      if (deFicheiro) nomes++;
      if (serve && !deFicheiro) {
        novo += onde.slice(copiado, inicio) + por;
        copiado = fim;
        vezes++;
      }
      lugar = dobrado.indexOf(procurado, serve ? ate : lugar + 1);
    }
    return { texto: novo + onde.slice(copiado), vezes, nomes };
  };
}

/** Os nomes das propriedades de um guião mudam com ele; os do motor não. */
const NOMES_QUE_MUDAM = new Set(["guiao.props"]);
/** O tipo de um nó é do motor. */
const VALORES_DO_MOTOR = new Set(["tipo"]);

/**
 * Troca nos textos de um nó de uma cena, e nos filhos dele.
 * @param {object} no
 * @param {Troca} trocar
 */
function trocarNoNo(no, trocar) {
  const texto = (valor) => trocar(valor).texto;
  const dentro = (valor, sitio) => {
    if (typeof valor === "string") return texto(valor);
    if (Array.isArray(valor)) return valor.map((cada) => dentro(cada, sitio));
    if (!valor || typeof valor !== "object") return valor;
    const pares = Object.entries(valor).map(([nome, cada]) => [
      NOMES_QUE_MUDAM.has(sitio) ? texto(nome) : nome,
      dentro(cada, `${sitio}.${nome}`),
    ]);
    return Object.fromEntries(pares);
  };
  for (const [nome, valor] of Object.entries(no)) {
    if (nome === "filhos") for (const filho of valor) trocarNoNo(filho, trocar);
    else if (nome === "mudancas") {
      // o que uma cópia muda lá dentro: a chave é um caminho, feito com os nomes dos nós
      for (const mudanca of Object.values(valor)) trocarNoNo(mudanca, trocar);
      const pares = Object.entries(valor).map(([caminho, mudanca]) => [texto(caminho), mudanca]);
      no.mudancas = Object.fromEntries(pares);
    } else if (!VALORES_DO_MOTOR.has(nome)) no[nome] = dentro(valor, nome);
  }
}

/**
 * Troca nos valores de um JSON sem lhe mexer no arranjo. Os nomes só mudam nas traduções, onde são
 * as frases do jogo.
 * @param {string} texto
 * @param {Troca} trocar
 * @param {boolean} comNomes
 */
function trocarNoJson(texto, trocar, comNomes) {
  return texto.replace(/"(?:[^"\\]|\\.)*"(\s*:)?/g, (inteiro, doisPontos) => {
    if (doisPontos && !comNomes) return inteiro;
    const valor = inteiro.slice(0, inteiro.length - (doisPontos?.length ?? 0));
    const feito = trocar(JSON.parse(valor));
    return feito.vezes ? JSON.stringify(feito.texto) + (doisPontos ?? "") : inteiro;
  });
}

/**
 * O que está mal numa cena, ou "".
 * @param {object} cena
 * @param {object} tipos
 */
function erroDaCena(cena, tipos) {
  try {
    validarNo(cena.raiz, "", tipos);
    return "";
  } catch (erro) {
    return erro.message;
  }
}

/**
 * Um JSON lido, ou null se tiver um erro.
 * @param {string} texto
 */
function lerJson(texto) {
  try {
    return JSON.parse(texto);
  } catch {
    return null;
  }
}

const escreverCena = (cena) => JSON.stringify(cena, null, 2) + "\n";

/**
 * O texto novo de um ficheiro, já verificado. Um ficheiro que já tinha um erro não impede os outros.
 * @param {string} caminho
 * @param {string} antes
 * @param {Troca} trocar
 * @param {object} tipos Os tipos de nó do projeto.
 * @returns {{ texto: string, arrumado?: string }} arrumado: o que lá estava, com as linhas partidas
 *   como no texto novo.
 */
function trocarNoFicheiro(caminho, antes, trocar, tipos) {
  const recusar = (erro) => {
    throw new P.Erro(`não mudei nada: ${caminho} ficava com um erro (${erro})`);
  };
  if (caminho.endsWith(".cena.json")) {
    const cena = lerJson(antes);
    if (!cena?.raiz) return { texto: antes };
    const arrumado = escreverCena(cena);
    const jaTinha = erroDaCena(cena, tipos);
    trocarNoNo(cena.raiz, trocar);
    const erro = !jaTinha && erroDaCena(cena, tipos);
    if (erro) recusar(erro);
    return { texto: escreverCena(cena), arrumado };
  }
  if (/\.(json|webmanifest)$/i.test(caminho) && lerJson(antes) !== null) {
    return { texto: trocarNoJson(antes, trocar, caminho.startsWith("textos/")) };
  }
  const { texto } = trocar(antes);
  if (texto !== antes && /\.m?js$/i.test(caminho) && !erroDeSintaxe(antes)) {
    const erro = erroDeSintaxe(texto);
    if (erro) recusar(erro);
  }
  return { texto };
}

/**
 * As primeiras linhas que mudam, para se ver antes de aceitar.
 * @param {string} antes
 * @param {string} depois
 * @returns {Exemplo[]}
 */
function exemplosDe(antes, depois) {
  const novas = depois.split(/\r?\n/);
  const curta = (linha) => linha.trim().slice(0, LETRAS_POR_EXEMPLO);
  return antes
    .split(/\r?\n/)
    .map((velha, i) => ({ linha: i + 1, antes: curta(velha), depois: curta(novas[i]) }))
    .filter((exemplo) => exemplo.antes !== exemplo.depois)
    .slice(0, EXEMPLOS_POR_FICHEIRO);
}

/**
 * Guarda o que lá estava numa pasta do lixo da Oficina.
 * @param {object} projeto
 * @param {{ caminho: string, antes: string }[]} mudancas
 * @returns {string} A pasta.
 */
function guardarAntes(projeto, mudancas) {
  const quando = new Date().toISOString().replace(/[:.]/g, "-");
  const destino = join(CASA, "lixo", `${quando}-substituir-${basename(projeto.pasta)}`);
  for (const { caminho, antes } of mudancas) {
    const copia = join(destino, caminho);
    mkdirSync(dirname(copia), { recursive: true });
    writeFileSync(copia, antes);
  }
  return destino;
}

/**
 * Grava tudo. Se um ficheiro falhar, os outros voltam ao que eram.
 * @param {object} projeto
 * @param {{ caminho: string, antes: string, texto: string }[]} mudancas
 */
function gravarTudo(projeto, mudancas) {
  const feitas = [];
  try {
    for (const mudanca of mudancas) {
      const { marca } = P.gravar(projeto, mudanca.caminho, mudanca.texto);
      feitas.push({ ...mudanca, marca });
    }
  } catch (erro) {
    for (const { caminho, antes } of feitas) P.gravar(projeto, caminho, antes);
    throw new P.Erro(`não consegui gravar, e deixei tudo como estava: ${erro.message}`);
  }
  return feitas;
}

/**
 * O que muda em cada ficheiro, sem gravar nada.
 * @param {object} projeto
 * @param {(caminho: string, antes: string, contar: Troca) => { texto: string, arrumado?: string }} mudar
 * @param {Troca} trocar
 * @param {string[]} [escolhidos]
 */
function calcular(projeto, mudar, trocar, escolhidos) {
  const mudancas = [];
  let nomes = 0;
  for (const { pasta, caminho, tamanho } of P.ficheiros(projeto)) {
    if (pasta || DE_FORA.test(caminho) || !eDeTexto(caminho, tamanho)) continue;
    if (escolhidos && !escolhidos.includes(caminho)) continue;
    const antes = readFileSync(join(projeto.pasta, caminho), "utf8");
    let vezes = 0;
    const contar = (onde) => {
      const feito = trocar(onde);
      vezes += feito.vezes;
      nomes += feito.nomes;
      return feito;
    };
    const { texto, arrumado = antes } = mudar(caminho, antes, contar);
    if (vezes) mudancas.push({ caminho, antes, arrumado, texto, vezes });
  }
  return { mudancas, nomes };
}

/**
 * Recusa um pedido sem sentido.
 * @param {unknown} texto
 * @param {unknown} por
 */
function verificarPedido(texto, por) {
  if (typeof texto !== "string" || !texto.trim()) throw new P.Erro("escreve o que queres mudar");
  if (typeof por !== "string") throw new P.Erro("falta o texto novo");
  if (/[\r\n]/.test(texto + por)) throw new P.Erro("só substituo dentro de uma linha");
  if (!dobrar(texto).dobrado) throw new P.Erro("esse texto só tem acentos");
  if (texto === por) throw new P.Erro("o texto novo é igual ao antigo");
}

/**
 * Substitui um texto em todo o projeto.
 * @param {object} projeto
 * @param {string} texto
 * @param {string} por
 * @param {Opcoes & { experimentar?: boolean }} [opcoes] experimentar: diz o que mudava, sem gravar.
 * @returns {Promise<{ mudados: Mudado[], vezes: number, nomes: number, copia: string | null }>}
 *   nomes: sítios que ficaram, por serem nomes de ficheiros. copia: a pasta com o que lá estava,
 *   para reporAntes().
 */
export async function substituir(projeto, texto, por, opcoes = {}) {
  verificarPedido(texto, por);
  const { experimentar = false, so } = opcoes;
  const caminhos = P.ficheiros(projeto).filter((ficheiro) => !ficheiro.pasta);
  const protegidos = nomesAProteger(
    caminhos.map((ficheiro) => ficheiro.caminho),
    texto,
  );
  const trocar = fazerTroca(texto, por, opcoes, protegidos);
  const tipos = await tiposDe(projeto);
  const mudar = (caminho, antes, contar) => trocarNoFicheiro(caminho, antes, contar, tipos);
  const { mudancas, nomes } = calcular(projeto, mudar, trocar, so);

  const resumir = ({ caminho, arrumado, texto: depois, vezes, marca }) => ({
    caminho,
    vezes,
    exemplos: exemplosDe(arrumado, depois),
    ...(marca && { marca }),
  });
  const vezes = mudancas.reduce((soma, mudanca) => soma + mudanca.vezes, 0);
  if (experimentar || !vezes) return { mudados: mudancas.map(resumir), vezes, nomes, copia: null };

  const copia = guardarAntes(projeto, mudancas);
  const feitas = gravarTudo(projeto, mudancas);
  const ficheiros = feitas.map(({ caminho, marca }) => ({ caminho, marca }));
  writeFileSync(join(copia, RECIBO), JSON.stringify({ projeto: projeto.id, ficheiros }));
  return { mudados: feitas.map(resumir), vezes, nomes, copia };
}

/**
 * Desfaz uma substituição. Se algum ficheiro mudou entretanto, não mexe em nada.
 * @param {object} projeto
 * @param {string} copia O que substituir() devolveu.
 * @returns {{ repostos: string[] }}
 */
export function reporAntes(projeto, copia) {
  const recibo = join(CASA, "lixo", basename(String(copia)), RECIBO);
  if (!existsSync(recibo)) throw new P.Erro("já não tenho a cópia dessa substituição", 404);
  const { projeto: id, ficheiros } = JSON.parse(readFileSync(recibo, "utf8"));
  if (id !== projeto.id) throw new P.Erro("essa substituição é de outro projeto");
  const mudou = ficheiros.filter(({ caminho, marca }) => {
    const ficheiro = P.dentro(projeto, caminho);
    return !existsSync(ficheiro) || P.marcaDe(readFileSync(ficheiro)) !== marca;
  });
  if (mudou.length) {
    const quais = mudou.map(({ caminho }) => caminho).join(", ");
    throw new P.Erro(`não desfiz: mudaram depois da substituição: ${quais}`, 409);
  }
  const mudancas = ficheiros.map(({ caminho }) => ({
    caminho,
    antes: readFileSync(P.dentro(projeto, caminho), "utf8"),
    texto: readFileSync(join(dirname(recibo), caminho), "utf8"),
  }));
  gravarTudo(projeto, mudancas);
  return { repostos: mudancas.map(({ caminho }) => caminho) };
}
