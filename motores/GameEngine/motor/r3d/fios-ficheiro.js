// Ler um penteado em fios (.fios): os fios em repouso, as guias que os levam e o que a física precisa de saber.

/** «FIOS» em ASCII, lido em little-endian. */
const ASSINATURA = 0x534f4946;
const VERSAO = 1;

/**
 * Uma cápsula de choque, no espaço da pose de repouso.
 * @typedef {object} CapsulaDoOsso
 * @property {string} osso
 * @property {number[]} de
 * @property {number[]} ate
 * @property {number} raio Em metros.
 */

/**
 * Um penteado, como sai do ficheiro. As posições estão em metros, na pose de repouso da pessoa.
 * @typedef {object} Penteado
 * @property {string} nome
 * @property {string} osso O osso que leva as raízes.
 * @property {number} fios
 * @property {number} pontos Quantos pontos tem cada fio.
 * @property {number} guias
 * @property {number} pontosDaGuia
 * @property {{ min: number[], max: number[] }} caixa
 * @property {{ raiz: number, ponta: number }} grossura O raio do fio, em metros.
 * @property {{ raiz: number[], ponta: number[] }} cor Linear, de 0 a 1.
 * @property {{ rigidez: number, caracol: number, peso: number, aberto: number }} fisica
 * @property {CapsulaDoOsso[]} choque
 * @property {string[]} esconder Os materiais do modelo que estes fios substituem.
 * @property {Uint16Array} posicoes x, y, z e 0 de cada ponto de cada fio, dentro da caixa.
 * @property {Float32Array} repouso x, y, z de cada ponto de cada guia.
 * @property {Uint16Array} quais As 3 guias de cada fio, e 0.
 * @property {Uint8Array} pesos O peso de cada uma (soma 255) e um número ao acaso.
 */

const FISICA = { rigidez: 0.4, caracol: 0, peso: 1, aberto: 0.3 };

/**
 * @param {ArrayBuffer} ficheiro
 * @returns {{ json: any, inicio: number }} inicio: o primeiro byte das listas.
 */
function lerCabecalho(ficheiro) {
  const vista = new DataView(ficheiro);
  if (ficheiro.byteLength < 12 || vista.getUint32(0, true) !== ASSINATURA) {
    throw new Error("isto não é um ficheiro .fios");
  }
  const versao = vista.getUint32(4, true);
  if (versao !== VERSAO) throw new Error(`não sei ler a versão ${versao} de um .fios`);
  const inicio = 12 + vista.getUint32(8, true);
  if (inicio > ficheiro.byteLength || inicio % 4) throw new Error("o ficheiro .fios está cortado");
  const texto = new TextDecoder().decode(new Uint8Array(ficheiro, 12, inicio - 12));
  return { json: JSON.parse(texto), inicio };
}

/**
 * @param {Penteado} penteado
 */
function conferir({ fios, pontos, guias, pontosDaGuia, quais }) {
  if (!(fios > 0 && pontos > 1 && guias > 0 && pontosDaGuia > 2)) {
    throw new Error("o ficheiro .fios não tem fios ou guias que cheguem");
  }
  for (let i = 0; i < quais.length; i++) {
    if (quais[i] >= guias) throw new Error("um fio do .fios segue uma guia que não existe");
  }
}

/**
 * @param {ArrayBuffer} ficheiro
 * @returns {Penteado}
 */
export function lerFios(ficheiro) {
  const { json, inicio } = lerCabecalho(ficheiro);
  const { fios, pontos, guias, pontosDaGuia, listas } = json;
  const lista = (nome, Tipo, numeros) => {
    const { onde } = listas?.[nome] ?? {};
    const fim = inicio + onde + numeros * Tipo.BYTES_PER_ELEMENT;
    if (!(fim <= ficheiro.byteLength))
      throw new Error(`o ficheiro .fios está cortado em «${nome}»`);
    return new Tipo(ficheiro, inicio + onde, numeros);
  };
  const penteado = {
    nome: json.nome ?? "",
    osso: json.osso ?? "head",
    fios,
    pontos,
    guias,
    pontosDaGuia,
    caixa: json.caixa,
    grossura: json.grossura ?? { raiz: 0.00008, ponta: 0.00002 },
    cor: json.cor ?? { raiz: [0.02, 0.012, 0.008], ponta: [0.04, 0.024, 0.015] },
    fisica: { ...FISICA, ...json.fisica },
    choque: json.choque ?? [],
    esconder: json.esconder ?? [],
    posicoes: lista("posicoes", Uint16Array, fios * pontos * 4),
    repouso: lista("guias", Float32Array, guias * pontosDaGuia * 3),
    quais: lista("quais", Uint16Array, fios * 4),
    pesos: lista("pesos", Uint8Array, fios * 4),
  };
  conferir(penteado);
  return penteado;
}

/**
 * Um nome serve a um padrão com asteriscos? "hair__*" serve a "hair__Human.long01".
 * @param {string} nome
 * @param {string[]} padroes
 */
export function serve(nome, padroes) {
  return padroes.some((padrao) => {
    const partes = padrao.split("*").map((parte) => parte.replace(/[.+?^${}()|[\]\\]/g, "\\$&"));
    return new RegExp(`^${partes.join(".*")}$`).test(nome);
  });
}
