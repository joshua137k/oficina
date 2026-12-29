// Andar pela animação (root motion): o passo do boneco é que leva a personagem, e os pés deixam de deslizar.
// O modelo avança a animação no passo do jogo e guarda quanto ela o levou. O Personagem anda isso, com a física.
import { P } from "./no3d.js";

const GRAUS = 180 / Math.PI;
/** Segundos a pedir para andar, com uma animação que não sai do sítio, até haver um aviso. */
const ATE_AVISAR = 1;

/** As propriedades do nó Modelo. */
export const ANDAR_PELA_ANIMACAO = {
  andaPelaAnimacao: P.opcao("nao", ["nao", "osso", "pes"], {
    grupo: "Andar pela animação",
    rotulo: "Anda pela animação",
    dica:
      "A animação é que leva a personagem (root motion): a velocidade é a dos passos, e os pés não deslizam. " +
      "«osso»: o ficheiro já anda para a frente, e o deslocamento passa para a personagem. «pes»: as animações são " +
      "no sítio, e mede-se quanto os pés empurram o chão. A «Velocidade» do Personagem deixa de contar no chão.",
  }),
  ossoDaRaiz: P.texto("", {
    grupo: "Andar pela animação",
    rotulo: "Osso que anda",
    dica: "Com «osso»: o nome do que leva o corpo. Vazio: o primeiro que sai do sítio, quase sempre a raiz ou a anca.",
  }),
  raizRoda: P.sim(false, {
    grupo: "Andar pela animação",
    rotulo: "Também roda",
    dica: "Com «osso»: uma animação que se vira também vira a personagem. Liga-o para golpes e meias-voltas.",
  }),
};

/** @param {import("./modelo.js").Modelo} no O nó Modelo, acabado de criar. */
export function ligarRaiz(no) {
  if (no.editor) return;
  try {
    const { andaPelaAnimacao: modo, ossoDaRaiz: osso, raizRoda: rodar } = no;
    no.modelo.andarPelaAnimacao({ modo, osso, rodar });
  } catch (erro) {
    console.error(`${no.caminho}: ${erro.message}`);
    return;
  }
  /** O que a animação andou no último passo, no mundo: x e z em metros, e a volta em graus. */
  no._andou = [0, 0, 0];
  let quem = no.pai;
  while (quem && !quem.aAndarA) quem = quem.pai;
  no._quemAnda = quem ?? null;
  if (quem) quem._raiz = no;
}

/** @param {import("./modelo.js").Modelo} no */
export function soltarRaiz(no) {
  if (no._quemAnda?._raiz === no) {
    no._quemAnda._raiz = null;
    no._quemAnda.velocidadePedida = null;
  }
  no._quemAnda = null;
}

/**
 * Avança a animação um passo. Sem um Personagem por cima, anda o próprio nó.
 * @param {import("./modelo.js").Modelo} no
 * @param {number} dt
 */
export function andarSozinho(no, dt) {
  const [x, z, volta] = no.modelo.passarRaiz(dt);
  const matriz = no._quemAnda ? no.matriz : no._local;
  const paraX = matriz[0] * x + matriz[8] * z;
  const paraZ = matriz[2] * x + matriz[10] * z;
  if (no._quemAnda) {
    no._andou = [paraX, paraZ, volta * GRAUS];
    return;
  }
  no.pos[0] += paraX;
  no.pos[2] += paraZ;
  no.rot[1] += volta * GRAUS;
}

/**
 * A velocidade de um Personagem levado pela animação. No ar manda quem o controla.
 * @param {import("./personagem.js").Personagem} quem
 * @param {number} dt
 * @param {number[]} quer A velocidade que ele teria sem isto, em m/s.
 * @param {boolean} correr
 * @returns {number[]} [x, z] em m/s.
 */
export function passoPelaAnimacao(quem, dt, quer, correr) {
  const no = quem._raiz;
  quem.velocidadePedida = quer;
  // a animação deste passo escolhe-se já: senão o primeiro passo ainda era o de estar parado
  if (quem.animacoes) quem._animar(correr);
  if (!quem.noChao && quem.noAr > 0.1) {
    quem._ondeIa = null;
    return quer;
  }
  const [x, z, volta] = no._andou;
  quem.rot[1] += volta;
  const parado = Math.hypot(quer[0], quer[1]) < 0.1 || no.modelo.leitor.anda;
  quem._semAndar = parado ? 0 : (quem._semAndar ?? 0) + dt;
  if (quem._semAndar > ATE_AVISAR && !quem._avisouRaiz) {
    quem._avisouRaiz = true;
    console.warn(
      `${no.caminho}: a animação «${no.modelo.animacao}» não sai do sítio, e a personagem não anda. ` +
        "Se as animações são no sítio, usa «pes» em «Anda pela animação».",
    );
  }
  const [faltaX, faltaZ] = oQueFaltou(quem, dt, Math.hypot(x, z));
  return [(x + faltaX) / dt, (z + faltaZ) / dt];
}

/**
 * O que o passo anterior não andou. A física «jogo» às vezes trava um passo contra o chão, e o pé escorregava.
 * @param {import("./personagem.js").Personagem} quem
 * @param {number} dt
 * @param {number} passo Quanto a animação anda agora, em metros. O acerto nunca é maior.
 * @returns {number[]} [x, z] em metros.
 */
function oQueFaltou(quem, dt, passo) {
  const { x, z } = quem.corpo.estado();
  const antes = quem._ondeIa;
  quem._ondeIa = { x, z };
  if (!antes) return [0, 0];
  const [pediuX, pediuZ] = quem.aAndarA;
  const falta = [pediuX * dt - (x - antes.x), pediuZ * dt - (z - antes.z)];
  const quanto = Math.hypot(...falta);
  // mudou de sítio, ou está contra uma parede
  if (quanto < 1e-5 || quanto > passo * 2.5) return [0, 0];
  const cabe = Math.min(1, passo / quanto);
  return [falta[0] * cabe, falta[1] * cabe];
}
