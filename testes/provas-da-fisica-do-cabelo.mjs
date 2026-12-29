// A física do cabelo sem desenho nenhum: corre em Node, com o penteado de prova.
// Usa-se de testar-cabelo.mjs.
import { FisicaDoCabelo, PASSO } from "../motores/GameEngine/motor/r3d/cabelo-fisica.js";
import { lerFios } from "../motores/GameEngine/motor/r3d/fios-ficheiro.js";
import { penteadoDeProva } from "./penteado-de-prova.mjs";

/** @typedef {import("../motores/GameEngine/motor/r3d/cabelo-ar.js").Ar} Ar */
/** @typedef {(nome: string, certo: boolean, extra?: string) => void} Verifica */

const PARADA = matrizGirada(0);

/**
 * Uma matriz em pé, rodada e posta noutro sítio.
 * @param {number} angulo
 * @param {number} [x]
 */
function matrizGirada(angulo, x = 0) {
  const cosseno = Math.cos(angulo);
  const seno = Math.sin(angulo);
  return Float32Array.of(cosseno, 0, -seno, 0, 0, 1, 0, 0, seno, 0, cosseno, 0, x, 0, 0, 1);
}

/**
 * O mesmo ar em todo o lado.
 * @param {number[]} vento
 * @param {number} [graus]
 * @returns {Ar}
 */
function arIgual(vento, graus = 20) {
  return {
    ha: true,
    em(ponto, saida) {
      saida.set(vento);
      saida[3] = graus;
    },
  };
}

/** Em milímetros, para se ler. @param {number} metros */
export const mm = (metros) => `${(metros * 1000).toFixed(1)} mm`;

/**
 * Deixa correr o tempo e guarda o pior que aconteceu.
 * @param {object} [opcoes]
 * @param {number} [opcoes.segundos]
 * @param {Ar | null} [opcoes.ar]
 * @param {(tempo: number) => Float32Array} [opcoes.cabeca]
 * @param {boolean} [opcoes.ombrosParados] Só a cabeça roda.
 * @param {object} [opcoes.propriedades]
 * @param {number} [opcoes.fios] Quantos fios diz o penteado que tem.
 */
function correr(opcoes = {}) {
  const { segundos = 4, ar = null, cabeca = () => PARADA, ombrosParados = false } = opcoes;
  const lido = lerFios(penteadoDeProva({ fios: 300 }).buffer);
  // só conta para o vento que uns tapam aos outros: não é preciso escrevê-los todos
  const penteado = { ...lido, fios: opcoes.fios ?? lido.fios };
  const fisica = new FisicaDoCabelo(penteado, opcoes.propriedades);
  const pior = { estica: 0, entra: 0 };
  for (let passo = 0; passo < Math.round(segundos / PASSO); passo++) {
    const matriz = cabeca(passo * PASSO);
    const daCapsula = ({ osso }) => (osso === "spine" && ombrosParados ? PARADA : matriz);
    fisica.colocar(matriz, penteado.choque.map(daCapsula));
    fisica.avancar(PASSO, ar);
    pior.estica = Math.max(pior.estica, fisica.estica);
    pior.entra = Math.max(pior.entra, fisica.choque.entrada(fisica.x));
  }
  return { fisica, ...pior };
}

/**
 * Quanto saíram as pontas do lugar delas, em média, em metros.
 * @param {FisicaDoCabelo} fisica
 */
function desvioDasPontas({ x, alvo, penteado }) {
  const { guias, pontosDaGuia } = penteado;
  const soma = [0, 0, 0];
  for (let guia = 0; guia < guias; guia++) {
    const ponta = (guia * pontosDaGuia + pontosDaGuia - 1) * 3;
    for (let eixo = 0; eixo < 3; eixo++) soma[eixo] += x[ponta + eixo] - alvo[ponta + eixo];
  }
  return soma.map((valor) => valor / guias);
}

/**
 * O maior número a separar duas listas.
 * @param {ArrayLike<number>} uma
 * @param {ArrayLike<number>} outra
 */
function maiorDiferenca(uma, outra) {
  let maior = 0;
  for (let i = 0; i < uma.length; i++) maior = Math.max(maior, Math.abs(uma[i] - outra[i]));
  return maior;
}

/** @param {Verifica} verifica */
function provarSossego(verifica) {
  const quieto = correr().fisica;
  const maior = maiorDiferenca(quieto.x, quieto.alvo);
  verifica(`sem nada a mexer, o penteado fica como veio (${mm(maior)})`, maior < 0.0005);
  const cabeca = (tempo) => matrizGirada(tempo < 1 ? Math.sin(tempo * 12) * 0.8 : 0);
  const { fisica } = correr({ cabeca, segundos: 6 });
  const antes = fisica.x.slice();
  let treme = 0;
  for (let i = 0; i < 60; i++) {
    fisica.avancar(PASSO);
    treme = Math.max(treme, maiorDiferenca(antes, fisica.x));
  }
  verifica(`5 s depois de abanar a cabeça, está parado (${mm(treme)} em 1 s)`, treme < 0.002);
}

/** @param {Verifica} verifica */
function provarVento(verifica) {
  const forcas = [1, 3, 6, 12];
  const casos = forcas.map((forca) => correr({ ar: arIgual([forca, 0, 0]) }));
  const pontas = casos.map(({ fisica }) => desvioDasPontas(fisica)[0]);
  const cresce = pontas.every((valor, i) => valor > (pontas[i - 1] ?? 0.002));
  const escrito = forcas.map((forca, i) => `${forca} m/s: ${mm(pontas[i])}`).join(", ");
  verifica(`o vento leva as pontas para o lado dele, e mais com mais vento (${escrito})`, cresce);
  const [x, , z] = desvioDasPontas(correr({ ar: arIgual([0, 0, -6]) }).fisica);
  verifica(`com vento de frente, vão para trás (${mm(z)})`, z < -0.05 && Math.abs(x) < 0.03);
  const semLigar = correr({ ar: arIgual([6, 0, 0]), propriedades: { vento: 0 } }).fisica;
  const mexeu = maiorDiferenca(semLigar.x, semLigar.alvo);
  verifica(`com «vento» a 0, o vento não lhe pega (${mm(mexeu)})`, mexeu < 0.01);
  const estica = Math.max(...casos.map((caso) => caso.estica));
  verifica(`com vento não estica (${(estica * 100).toExponential(1)} %)`, estica < 1e-6);
  const entra = Math.max(...casos.map((caso) => caso.entra));
  verifica(`com vento não entra no corpo mais de 1 cm (${mm(entra)})`, entra < 0.01);
}

/** @param {Verifica} verifica */
function provarAbrigo(verifica) {
  const { ar, x, penteado } = correr({ segundos: 0.2, fios: 40000 }).fisica;
  ar.encher();
  // a meio de cada guia, por ordem: primeiro as que levam com o vento
  const meios = Array.from({ length: penteado.guias }, (_, guia) => {
    const onde = (guia * penteado.pontosDaGuia + 7) * 3;
    return [...x.subarray(onde, onde + 3)];
  }).sort((uma, outra) => uma[0] - outra[0]);
  const tapado = (guias) => {
    const quanto = guias.map((ponto) => ar.abrigo(...ponto, [3, 0, 0], 3));
    return Math.round((quanto.reduce((soma, valor) => soma + valor, 0) / guias.length) * 100);
  };
  const deFora = tapado(meios.slice(0, 20));
  const atras = tapado(meios.slice(-20));
  const numeros = `tapado: ${deFora} % à frente, ${atras} % atrás`;
  verifica(
    `ao cabelo de trás chega menos de metade do vento (${numeros})`,
    100 - atras < (100 - deFora) / 2,
  );
}

/** @param {Verifica} verifica */
function provarCabeca(verifica) {
  const cabeca = (tempo) => matrizGirada(Math.sin(tempo * 9.4) * 1.05);
  const roda = correr({ cabeca, ombrosParados: true });
  verifica(
    "a cabeça a rodar 60° para cada lado, 1,5 vezes por segundo: não estica",
    roda.estica < 1e-6,
  );
  verifica(`e o cabelo não entra no corpo mais de 1 cm (${mm(roda.entra)})`, roda.entra < 0.01);
  const anda = correr({ segundos: 0.5, cabeca: (tempo) => matrizGirada(0, tempo * 1.5) });
  const ficou = desvioDasPontas(anda.fisica)[0];
  verifica(`a arrancar para a direita, o cabelo fica para trás (${mm(ficou)})`, ficou < -0.02);
  const pular = (tempo) => matrizGirada(tempo > 1 ? 2 : 0, tempo > 1 ? 50 : 0);
  const salta = correr({ segundos: 3, cabeca: pular });
  const longe = maiorDiferenca(salta.fisica.x, salta.fisica.alvo);
  verifica(
    `ser posto a 50 m não o faz explodir (${mm(longe)})`,
    longe < 0.001 && salta.estica < 1e-6,
  );
  const ar = arIgual([4, 0, 0]);
  const { fisica } = correr({ ar, segundos: 1 });
  fisica.avancar(30, ar);
  verifica(
    "um fotograma de 30 segundos também não",
    fisica.estica < 1e-6 && fisica.x.every(Number.isFinite),
  );
}

/** @param {Verifica} verifica */
function provarCalor(verifica) {
  const quente = { ar: arIgual([0, 3, 0], 500), segundos: 3 };
  const semOpcao = correr(quente).fisica;
  const subiu = desvioDasPontas(semOpcao)[1];
  verifica(`por cima de calor, o cabelo sobe (${mm(subiu)})`, subiu > 0.003);
  const inteiros = semOpcao.fogo.estado.every((valor, i) => i % 4 > 0 || valor === 1);
  verifica("sem a opção, não arde", inteiros);
  const arde = correr({ ...quente, propriedades: { queima: true } }).fisica;
  const restos = arde.fogo.estado.filter((_, i) => i % 4 === 0);
  const media = restos.reduce((soma, valor) => soma + valor, 0) / restos.length;
  const resta = `fica ${Math.round(media * 100)} % em 3 s`;
  verifica(`com a opção, encurta e fica em brasa (${resta})`, media < 0.8 && arde.fogo.acesas > 0);
  const propriedades = { queima: true, molhado: 1 };
  const molhado = correr({ ...quente, segundos: 1, propriedades }).fisica;
  verifica("molhado, demora mais a pegar", molhado.fogo.acesas === 0);
}

/** @param {Verifica} verifica */
function provarMolhado(verifica) {
  const desceu = desvioDasPontas(correr({ propriedades: { molhado: 1 } }).fisica)[1];
  verifica(`molhado cai mais (${mm(desceu)})`, desceu < -0.01);
  const ar = arIgual([5, 0, 0]);
  const seco = desvioDasPontas(correr({ ar }).fisica)[0];
  const molhado = desvioDasPontas(correr({ ar, propriedades: { molhado: 1 } }).fisica)[0];
  verifica(`e o vento leva-o menos (${mm(molhado)} contra ${mm(seco)})`, molhado < seco * 0.8);
}

/** @param {Verifica} verifica */
function provarIgual(verifica) {
  const cabeca = (tempo) => matrizGirada(Math.sin(tempo * 5) * 0.5);
  const opcoes = { ar: arIgual([5, 0, 2]), cabeca };
  const uma = correr(opcoes).fisica.lugares;
  const outra = correr(opcoes).fisica.lugares;
  verifica("duas corridas iguais dão os mesmos números, todos", maiorDiferenca(uma, outra) === 0);
}

/** @param {Verifica} verifica */
export function provarFisica(verifica) {
  provarSossego(verifica);
  provarVento(verifica);
  provarAbrigo(verifica);
  provarCabeca(verifica);
  provarCalor(verifica);
  provarMolhado(verifica);
  provarIgual(verifica);
}
