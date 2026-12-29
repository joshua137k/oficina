// Cinemática inversa: dobrar um membro de dois ossos até um ponto, e virar o pescoço e a cabeça para um alvo.
// Mexe em modelo._mundo, depois da animação. Tudo no espaço do modelo.
import {
  anguloEntre,
  cruzar,
  direcaoDe,
  escalar,
  esticar,
  juntarRotacoes,
  medida,
  parteDaRotacao,
  rodarVetor,
  rotacaoContraria,
  rotacaoEntre,
  rotacaoNoEixo,
  semEixo,
  somar,
  tirar,
} from "../core/vetores.js";
import { lugarDe, rodarNos } from "./ossos.js";

/** @typedef {import("../core/vetores.js").Vetor} Vetor */
/** @typedef {import("../core/vetores.js").Rotacao} Rotacao */

/** Um membro nunca estica todo: com a perna a direito, o joelho não sabe para que lado dobrar, e salta. */
const QUASE_ESTICADO = 0.995;
/** Abaixo disto (em relação ao membro) o joelho está a direito, e manda o lado para onde ele deve dobrar. */
const A_DIREITO = 0.06;

/**
 * @typedef {object} Membro
 * @property {number} cima A coxa ou o braço.
 * @property {number} meio A canela ou o antebraço.
 * @property {number} ponta O pé ou a mão.
 */

/**
 * Para que lado sai o joelho ou o cotovelo: para onde a animação o tem. Quase a direito, passa para dobraPara.
 * @param {Vetor} aoMeio Da anca ao joelho.
 * @param {Vetor} aponta Da anca ao pé, com a medida 1.
 * @param {Vetor} dobraPara
 * @param {number} comprimento
 * @returns {Vetor}
 */
function ladoDaDobra(aoMeio, aponta, dobraPara, comprimento) {
  const daAnimacao = semEixo(aoMeio, aponta);
  const certo = direcaoDe(semEixo(dobraPara, aponta), daAnimacao);
  const quanto = Math.min(1, medida(daAnimacao) / (comprimento * A_DIREITO));
  // um joelho para trás, vindo de uma animação má ou de uma perna mais do que esticada, não se segue
  const paraTras = escalar(daAnimacao, certo) < 0;
  const vale = paraTras ? 0 : quanto;
  const misturado = somar(
    esticar(direcaoDe(daAnimacao, certo), vale),
    esticar(certo, 1 - vale + 1e-3),
  );
  return direcaoDe(semEixo(misturado, aponta), certo);
}

/**
 * Dobra um membro até a ponta chegar ao alvo, ou o mais perto que ele alcança.
 * @param {Float32Array} mundo As matrizes dos ossos.
 * @param {import("./ossos.js").Ossos} ossos
 * @param {Membro} membro
 * @param {Vetor} alvo Onde fica a ponta.
 * @param {object} opcoes
 * @param {Vetor} opcoes.dobraPara Para onde sai o joelho ou o cotovelo, se a animação não o diz.
 * @param {number} [opcoes.peso] 0 fica a animação, 1 fica no alvo.
 * @param {boolean} [opcoes.pontaFica] A ponta não roda com o membro: um pé continua como estava.
 * @returns {Rotacao} Quanto a ponta rodou.
 */
export function dobrarMembro(
  mundo,
  ossos,
  membro,
  alvo,
  { dobraPara, peso = 1, pontaFica = false },
) {
  const anca = lugarDe(mundo, membro.cima);
  const joelho = lugarDe(mundo, membro.meio);
  const pontaAgora = lugarDe(mundo, membro.ponta);
  const daCoxa = medida(tirar(joelho, anca));
  const daCanela = medida(tirar(pontaAgora, joelho));
  const inteiro = daCoxa + daCanela;
  const aponta = direcaoDe(tirar(pontaAgora, anca));
  const paraOAlvo = tirar(alvo, anca);
  const vai = direcaoDe(paraOAlvo, aponta);
  const longe = Math.min(
    inteiro * QUASE_ESTICADO,
    Math.max(medida(paraOAlvo), Math.abs(daCoxa - daCanela) * 1.02 + inteiro * 0.02),
  );

  // o membro inteiro vira-se para o alvo, e o joelho vira-se com ele
  const eixoDeLado = direcaoDe(cruzar(dobraPara, aponta), [1, 0, 0]);
  const vira = rotacaoEntre(aponta, vai, eixoDeLado);
  const lado = ladoDaDobra(tirar(joelho, anca), aponta, dobraPara, inteiro);
  const ladoNovo = direcaoDe(semEixo(rodarVetor(vira, lado), vai));

  // a lei dos cossenos: a que distância ao longo do membro fica o joelho, e quanto sai para o lado
  const aoLongo = (daCoxa * daCoxa - daCanela * daCanela + longe * longe) / (2 * longe);
  const sai = Math.sqrt(Math.max(0, daCoxa * daCoxa - aoLongo * aoLongo));
  const joelhoNovo = somar(esticar(vai, aoLongo), esticar(ladoNovo, sai));
  const daCanelaNova = tirar(esticar(vai, longe), joelhoNovo);

  const comVira = rodarVetor(vira, tirar(joelho, anca));
  const coxaRoda = juntarRotacoes(rotacaoEntre(direcaoDe(comVira), direcaoDe(joelhoNovo)), vira);
  const canelaVirada = rodarVetor(coxaRoda, tirar(pontaAgora, joelho));
  const canelaRoda = juntarRotacoes(
    rotacaoEntre(direcaoDe(canelaVirada), direcaoDe(daCanelaNova)),
    coxaRoda,
  );
  const [umaParte, outraParte] = [parteDaRotacao(coxaRoda, peso), parteDaRotacao(canelaRoda, peso)];
  rodarNos(mundo, ossos.ramo(membro.cima), anca, umaParte);
  const falta = juntarRotacoes(outraParte, rotacaoContraria(umaParte));
  rodarNos(mundo, ossos.ramo(membro.meio), lugarDe(mundo, membro.meio), falta);
  if (!pontaFica) return outraParte;
  const contraria = rotacaoContraria(outraParte);
  rodarNos(mundo, ossos.ramo(membro.ponta), lugarDe(mundo, membro.ponta), contraria);
  return [0, 0, 0, 1];
}

// ---------- olhar ----------

/**
 * Os sentidos do corpo no espaço do modelo.
 * @typedef {object} Eixos
 * @property {Vetor} cima
 * @property {Vetor} frente
 */

/**
 * Para que lado e a que altura aponta uma direção, em radianos: [virar, levantar].
 * @param {Vetor} direcao
 * @param {Eixos} eixos
 * @returns {[number, number]}
 */
export function angulosDe(direcao, { cima, frente }) {
  const lado = cruzar(cima, frente);
  const naFrente = escalar(direcao, frente);
  const deLado = escalar(direcao, lado);
  const noAlto = escalar(direcao, cima);
  return [Math.atan2(deLado, naFrente), Math.atan2(noAlto, Math.hypot(naFrente, deLado))];
}

/**
 * Virar e levantar, sem tombar a cabeça para o ombro.
 * @param {[number, number]} angulos
 * @param {Eixos} eixos
 * @returns {Rotacao}
 */
function rotacaoDosAngulos([virar, levantar], { cima, frente }) {
  const lado = cruzar(cima, frente);
  return juntarRotacoes(rotacaoNoEixo(cima, virar), rotacaoNoEixo(lado, -levantar));
}

/**
 * Vira os ossos do pescoço para a cabeça ficar a olhar para uns ângulos. Cada osso leva uma parte da volta.
 * @param {Float32Array} mundo
 * @param {import("./ossos.js").Ossos} ossos
 * @param {{ no: number, ate: number }[]} cadeia De baixo para cima. ate: que parte da volta já está dada nele.
 * @param {{ de: [number, number], para: [number, number], eixos: Eixos }} volta
 */
export function virarCabeca(mundo, ossos, cadeia, { de, para, eixos }) {
  const agora = rotacaoDosAngulos(de, eixos);
  const toda = juntarRotacoes(rotacaoDosAngulos(para, eixos), rotacaoContraria(agora));
  let dada = [0, 0, 0, 1];
  for (const { no, ate } of cadeia) {
    const quer = parteDaRotacao(toda, ate);
    const falta = juntarRotacoes(quer, rotacaoContraria(dada));
    rodarNos(mundo, ossos.ramo(no), lugarDe(mundo, no), falta);
    dada = quer;
  }
}

/**
 * Quantos graus dobra um membro no meio: 0 a direito, 90 em ângulo reto.
 * @param {Float32Array} mundo
 * @param {Membro} membro
 * @returns {number}
 */
export function dobraDoMembro(mundo, { cima, meio, ponta }) {
  const joelho = lugarDe(mundo, meio);
  const daCoxa = tirar(joelho, lugarDe(mundo, cima));
  return (anguloEntre(daCoxa, tirar(lugarDe(mundo, ponta), joelho)) * 180) / Math.PI;
}
