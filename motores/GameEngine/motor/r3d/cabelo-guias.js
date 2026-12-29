// Um meio passo de uma guia, ponto a ponto: o peso e o ar, a mola do penteado, e o choque com o comprimento certo.
// Correm dezenas de milhares de vezes por fotograma: por isso escrevem em listas já feitas e não criam nada.
import { LEITURAS } from "./cabelo-ar.js";

/** @typedef {import("./cabelo-fisica.js").FisicaDoCabelo} FisicaDoCabelo */

/**
 * Os números de um meio passo, iguais para todas as guias.
 * @typedef {object} ContasDoPasso
 * @property {number} dt Segundos.
 * @property {number} queda O que o peso faz andar.
 * @property {number} fica A parte da velocidade que não se perde.
 * @property {number} segura Quanto do penteado se segura contra o peso.
 * @property {number} dobra A mola de cada dobra, de 0 a 1.
 * @property {Float64Array} volta A mola que puxa cada ponto ao lugar dele, de 0 a 1.
 * @property {number} leve Quanto o ar o leva.
 * @property {Float64Array} giro A rotação da cabeça, nove números.
 */

/** De ponta, o ar pega num fio com esta parte da força que faz de lado. */
const ARRASTO_DE_PONTA = 0.12;

/** Quanto anda o ponto neste meio passo. */
const anda = new Float64Array(3);
/** A direção do fio nesse ponto. */
const fio = new Float64Array(3);
/** O vento nesse ponto. */
const sopro = new Float64Array(3);
/** A rotação do bocado da guia que se está a contar. */
const q = new Float64Array(4);
const deAntes = new Float64Array(3);
/** Para onde o bocado estaria virado se a guia não se dobrasse ali. */
const quer = new Float64Array(3);

/**
 * Roda q o que for preciso para levar a direção (ax, ay, az) para (bx, by, bz), sem torcer.
 * @param {number} ax
 * @param {number} ay
 * @param {number} az
 * @param {number} bx
 * @param {number} by
 * @param {number} bz
 */
function acompanhar(ax, ay, az, bx, by, bz) {
  const w = 1 + ax * bx + ay * by + az * bz;
  if (w < 1e-4) return; // dobrado para trás de todo: qualquer lado serve, fica o que estava
  const x = ay * bz - az * by;
  const y = az * bx - ax * bz;
  const z = ax * by - ay * bx;
  const k = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
  const qx = q[0];
  const qy = q[1];
  const qz = q[2];
  const qw = q[3];
  q[0] = (w * qx + x * qw + y * qz - z * qy) * k;
  q[1] = (w * qy - x * qz + y * qw + z * qx) * k;
  q[2] = (w * qz + x * qy - y * qx + z * qw) * k;
  q[3] = (w * qw - x * qx - y * qy - z * qz) * k;
}

/**
 * O vento num ponto da guia, entre as leituras feitas ao longo dela. Na raiz não há: o ar pára na pele.
 * @param {Float64Array} vento
 * @param {number} guia
 * @param {number} onde De 0 (raiz) a 1 (ponta).
 */
function lerSopro(vento, guia, onde) {
  const lugar = onde * LEITURAS - 1;
  const uma = Math.floor(lugar);
  const entre = lugar - uma;
  const o = (guia * LEITURAS + uma) * 4;
  for (let eixo = 0; eixo < 3; eixo++) {
    const antes = uma >= 0 ? vento[o + eixo] : 0;
    const depois = uma + 1 < LEITURAS ? vento[o + 4 + eixo] : antes;
    sopro[eixo] = antes + (depois - antes) * entre;
  }
}

/**
 * O ar leva o fio: de lado empurra tudo, de ponta quase escorrega. A conta não passa da velocidade do vento, por
 * mais forte que ele seja.
 * @param {ContasDoPasso} contas
 */
function soprar({ dt, leve }) {
  const ux = sopro[0] * dt - anda[0];
  const uy = sopro[1] * dt - anda[1];
  const uz = sopro[2] * dt - anda[2];
  const depressa = Math.sqrt(ux * ux + uy * uy + uz * uz) / dt;
  const arrasto = (0.3 + 0.32 * depressa) * leve * dt;
  const deLado = arrasto / (1 + arrasto);
  const aoLongo = ux * fio[0] + uy * fio[1] + uz * fio[2];
  const dePonta = deLado * (ARRASTO_DE_PONTA - 1) * aoLongo;
  anda[0] += ux * deLado + fio[0] * dePonta;
  anda[1] += uy * deLado + fio[1] * dePonta;
  anda[2] += uz * deLado + fio[2] * dePonta;
}

/**
 * O que segura o penteado contra o peso. Só segura enquanto o fio está virado como no penteado.
 * Junta logo a tensão que o fio tem em repouso: achada só no fim, com o ponto já fora do sítio, o cabelo ia fugindo.
 * @param {FisicaDoCabelo} fisica
 * @param {number} o
 * @param {boolean} prende O ponto anterior está preso à cabeça.
 * @param {number} queda O que o peso faz andar esta guia.
 * @param {ContasDoPasso} contas
 */
function segurar({ x, direcoes, tensao, segura: forcas }, o, prende, queda, { giro: g, segura }) {
  const dx = direcoes[o];
  const dy = direcoes[o + 1];
  const dz = direcoes[o + 2];
  const igual =
    fio[0] * (g[0] * dx + g[1] * dy + g[2] * dz) +
    fio[1] * (g[3] * dx + g[4] * dy + g[5] * dz) +
    fio[2] * (g[6] * dx + g[7] * dy + g[8] * dz);
  if (igual <= 0) return;
  // muito perto de igual conta como igual, para em repouso as contas darem zero
  const forca = queda * segura * (igual > 0.9999 ? 1 : igual);
  const sx = forcas[o];
  const sy = forcas[o + 1];
  const sz = forcas[o + 2];
  const puxa = tensao[o / 3];
  anda[0] += (g[0] * sx + g[1] * sy + g[2] * sz - fio[0] * puxa) * forca;
  anda[1] += (g[3] * sx + g[4] * sy + g[5] * sz - fio[1] * puxa) * forca;
  anda[2] += (g[6] * sx + g[7] * sy + g[8] * sz - fio[2] * puxa) * forca;
  if (prende) return;
  x[o - 3] += fio[0] * puxa * forca;
  x[o - 2] += fio[1] * puxa * forca;
  x[o - 1] += fio[2] * puxa * forca;
}

/**
 * O peso, o ar e o balanço que a guia já trazia.
 * @param {FisicaDoCabelo} fisica
 * @param {number} guia
 * @param {ContasDoPasso} contas
 */
export function moverGuia(fisica, guia, contas) {
  const { x, ant, alvo, ar } = fisica;
  const { pontosDaGuia } = fisica.penteado;
  const base = guia * pontosDaGuia * 3;
  const queda = contas.queda * fisica.pesa[guia];
  if (!ar.ha) sopro.fill(0);
  for (let o = base; o < base + 6; o++) {
    ant[o] = x[o];
    x[o] = alvo[o];
  }
  for (let i = 2; i < pontosDaGuia; i++) {
    const o = base + i * 3;
    // a direção do fio antes de se mexer: o ponto de trás já andou, o «ant» dele é que serve
    let soma = 0;
    for (let eixo = 0; eixo < 3; eixo++) {
      fio[eixo] = x[o + eixo] - ant[o - 3 + eixo];
      soma += fio[eixo] * fio[eixo];
      anda[eixo] = (x[o + eixo] - ant[o + eixo]) * contas.fica;
    }
    const k = 1 / (Math.sqrt(soma) || 1e-9);
    fio[0] *= k;
    fio[1] *= k;
    fio[2] *= k;
    // sem vento, o ar parado também trava
    if (ar.ha) lerSopro(ar.vento, guia, i / (pontosDaGuia - 1));
    soprar(contas);
    anda[1] -= queda;
    if (contas.segura > 0) segurar(fisica, o, i === 2, queda, contas);
    for (let eixo = 0; eixo < 3; eixo++) {
      ant[o + eixo] = x[o + eixo];
      x[o + eixo] += anda[eixo];
    }
  }
}

/**
 * O fio trava-se a si próprio: cada ponto aproxima-se da velocidade dos vizinhos. As dobras miudinhas, de ponto em
 * ponto, param logo, e o balanço da guia inteira fica como estava. O que um ponto ganha, os outros perdem.
 * @param {FisicaDoCabelo} fisica
 * @param {number} primeiro O primeiro ponto da guia.
 * @param {number} quanto De 0 a 0,25: com 0,25, um ziguezague pára num passo.
 */
export function alisar({ x, ant, penteado }, primeiro, quanto) {
  const base = primeiro * 3;
  const fim = base + (penteado.pontosDaGuia - 1) * 3;
  for (let eixo = 0; eixo < 3; eixo++) {
    let antes = x[base + 3 + eixo] - ant[base + 3 + eixo];
    let esta = x[base + 6 + eixo] - ant[base + 6 + eixo];
    for (let o = base + 6 + eixo; o <= fim + eixo; o += 3) {
      const depois = o + 3 <= fim + eixo ? x[o + 3] - ant[o + 3] : esta;
      ant[o] -= (antes + depois - 2 * esta) * quanto;
      antes = esta;
      esta = depois;
    }
  }
}

/**
 * Leva uma direção pela rotação do bocado anterior. O resultado fica em «quer».
 * @param {Float64Array} direcoes
 * @param {number} o
 */
function rodarDirecao(direcoes, o) {
  const dx = direcoes[o];
  const dy = direcoes[o + 1];
  const dz = direcoes[o + 2];
  const cx = q[1] * dz - q[2] * dy + q[3] * dx;
  const cy = q[2] * dx - q[0] * dz + q[3] * dy;
  const cz = q[0] * dy - q[1] * dx + q[3] * dz;
  quer[0] = dx + 2 * (q[1] * cz - q[2] * cy);
  quer[1] = dy + 2 * (q[2] * cx - q[0] * cz);
  quer[2] = dz + 2 * (q[0] * cy - q[1] * cx);
}
/**
 * Junta à rotação q o que o bocado que acaba em o virou em relação a «quer».
 * @param {Float64Array} x
 * @param {number} o
 */
function acompanharBocado(x, o) {
  const bx = x[o] - x[o - 3];
  const by = x[o + 1] - x[o - 2];
  const bz = x[o + 2] - x[o - 1];
  const k = 1 / (Math.sqrt(bx * bx + by * by + bz * bz) || 1e-9);
  acompanhar(quer[0], quer[1], quer[2], bx * k, by * k, bz * k);
}

/**
 * A mola do penteado: cada bocado quer a direção que tinha em relação ao anterior, e perto da raiz o seu lugar.
 * Dobrar empurra os três pontos, e as três forças somam zero: a empurrar só o da ponta, o cabelo ganhava energia do
 * nada e nunca mais parava.
 * @param {FisicaDoCabelo} fisica
 * @param {number} primeiro O primeiro ponto da guia.
 * @param {ContasDoPasso} contas
 */
export function darForma(fisica, primeiro, { dobra, volta }) {
  const { x, alvo, direcoes, comprimentos, escala } = fisica;
  const { pontosDaGuia } = fisica.penteado;
  const curto = fisica.curto[primeiro / pontosDaGuia];
  q.set(fisica.cabeca.q);
  for (let i = 1; i < pontosDaGuia; i++) {
    const o = (primeiro + i) * 3;
    rodarDirecao(direcoes, o);
    if (i > 1) {
      const tamanho = comprimentos[primeiro + i] * escala;
      const puxa = volta[i] + (1 - volta[i]) * curto;
      // os dois primeiros pontos estão presos à cabeça e não cedem
      const parte = dobra / (i === 2 ? 1 : i === 3 ? 5 : 6);
      for (let eixo = 0; eixo < 3; eixo++) {
        const falta = (x[o - 3 + eixo] + quer[eixo] * tamanho - x[o + eixo]) * parte;
        if (i > 3) x[o - 6 + eixo] += falta;
        if (i > 2) x[o - 3 + eixo] -= 2 * falta;
        x[o + eixo] += falta;
        x[o + eixo] += (alvo[o + eixo] - x[o + eixo]) * puxa;
      }
    }
    acompanharBocado(x, o);
  }
}

/**
 * A rotação de cada bocado em relação ao repouso: os fios precisam dela para levarem a sua forma própria.
 * @param {FisicaDoCabelo} fisica
 * @param {number} primeiro O primeiro ponto da guia.
 */
export function medirGiros(fisica, primeiro) {
  const { x, direcoes, giros } = fisica;
  q.set(fisica.cabeca.q);
  for (let i = 1; i < fisica.penteado.pontosDaGuia; i++) {
    const o = (primeiro + i) * 3;
    rodarDirecao(direcoes, o);
    acompanharBocado(x, o);
    for (let eixo = 0; eixo < 4; eixo++) giros[(primeiro + i) * 4 + eixo] = q[eixo];
  }
}

/**
 * Põe um ponto à distância certa do anterior.
 * @param {Float64Array} x
 * @param {number} o
 * @param {number} tamanho
 */
function porComprimento(x, o, tamanho) {
  const dx = x[o] - x[o - 3];
  const dy = x[o + 1] - x[o - 2];
  const dz = x[o + 2] - x[o - 1];
  const k = tamanho / (Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9);
  x[o] = x[o - 3] + dx * k;
  x[o + 1] = x[o - 2] + dy * k;
  x[o + 2] = x[o - 1] + dz * k;
}

/**
 * A velocidade de um ponto que tocou numa cápsula: não vai contra ela, e o atrito trava o que escorrega.
 * @param {FisicaDoCabelo} fisica
 * @param {number} o
 * @param {number} tocou A cápsula.
 */
function travar({ ant, choque, propriedades }, o, tocou) {
  for (let eixo = 0; eixo < 3; eixo++) deAntes[eixo] = ant[o + eixo];
  choque.arrastar(tocou, deAntes);
  const { normal } = choque;
  let contra = 0;
  for (let eixo = 0; eixo < 3; eixo++) {
    // o que a cápsula andou ali, e o que o ponto andou a mais do que ela
    deAntes[eixo] -= ant[o + eixo];
    anda[eixo] -= deAntes[eixo];
    contra += anda[eixo] * normal[eixo];
  }
  const fica = 1 - propriedades.atrito;
  for (let eixo = 0; eixo < 3; eixo++) {
    const aoLado = (anda[eixo] - normal[eixo] * contra) * fica;
    anda[eixo] = deAntes[eixo] + aoLado + normal[eixo] * Math.max(0, contra);
  }
}

/**
 * Da raiz para a ponta: cada ponto fora das cápsulas e à distância certa do anterior. Ser posto no sítio não dá
 * velocidade: só o ponto de baixo cede, e contar isso como movimento punha o cabelo a tremer em cima dos ombros.
 * @param {FisicaDoCabelo} fisica
 * @param {number} primeiro
 */
export function fecharGuia(fisica, primeiro) {
  const { x, ant, choque, comprimentos, escala } = fisica;
  const { pontosDaGuia } = fisica.penteado;
  for (let i = 2; i < pontosDaGuia; i++) {
    const ponto = primeiro + i;
    const o = ponto * 3;
    const tamanho = comprimentos[ponto] * escala;
    for (let eixo = 0; eixo < 3; eixo++) anda[eixo] = x[o + eixo] - ant[o + eixo];
    porComprimento(x, o, tamanho);
    let tocou = -1;
    for (let vez = 0; vez < 3 && choque.perto[ponto]; vez++) {
      const qual = choque.empurrar(x, ponto);
      if (qual < 0) break;
      tocou = qual;
      porComprimento(x, o, tamanho);
    }
    if (tocou >= 0) travar(fisica, o, tocou);
    for (let eixo = 0; eixo < 3; eixo++) ant[o + eixo] = x[o + eixo] - anda[eixo];
  }
}

/**
 * Escreve os pontos e as rotações presos à cabeça: na placa, voltam para onde ela estiver.
 * @param {FisicaDoCabelo} fisica
 */
export function escreverGuias(fisica) {
  const { x, giros, ar, cabeca, _ultimos: ultimos } = fisica;
  const [lugares, rotacoes] = ultimos;
  const { pontosDaGuia } = fisica.penteado;
  const [ax, ay, az, aw] = cabeca.q;
  for (let i = 0; i < x.length / 3; i++) {
    const o = i * 3;
    const px = (x[o] - cabeca.p[0]) / cabeca.e;
    const py = (x[o + 1] - cabeca.p[1]) / cabeca.e;
    const pz = (x[o + 2] - cabeca.p[2]) / cabeca.e;
    // pela rotação ao contrário
    const cx = az * py - ay * pz + aw * px;
    const cy = ax * pz - az * px + aw * py;
    const cz = ay * px - ax * py + aw * pz;
    const onde = i * 4;
    lugares[onde] = px + 2 * (az * cy - ay * cz);
    lugares[onde + 1] = py + 2 * (ax * cz - az * cx);
    lugares[onde + 2] = pz + 2 * (ay * cx - ax * cy);
    const qual = i % pontosDaGuia;
    const leitura = Math.max(0, Math.ceil((qual / (pontosDaGuia - 1)) * LEITURAS) - 1);
    const guia = (i - qual) / pontosDaGuia;
    lugares[onde + 3] = ar.ha ? ar.vento[(guia * LEITURAS + leitura) * 4 + 3] : 0;
    // a rotação de um ponto está a meio da dos dois bocados que nele se juntam
    const de = (qual ? i : i + 1) * 4;
    const ate = (qual && qual < pontosDaGuia - 1 ? i + 1 : de / 4) * 4;
    escreverRotacao(rotacoes, onde, giros, de, ate, -ax, -ay, -az, aw);
  }
}

/**
 * @param {Float32Array} para
 * @param {number} onde
 * @param {Float64Array} giros
 * @param {number} de
 * @param {number} ate
 * @param {number} ax A rotação da cabeça, ao contrário.
 * @param {number} ay
 * @param {number} az
 * @param {number} aw
 */
function escreverRotacao(para, onde, giros, de, ate, ax, ay, az, aw) {
  const bx = giros[de] + giros[ate];
  const by = giros[de + 1] + giros[ate + 1];
  const bz = giros[de + 2] + giros[ate + 2];
  const bw = giros[de + 3] + giros[ate + 3];
  const k = 1 / (Math.sqrt(bx * bx + by * by + bz * bz + bw * bw) || 1);
  para[onde] = (aw * bx + ax * bw + ay * bz - az * by) * k;
  para[onde + 1] = (aw * by - ax * bz + ay * bw + az * bx) * k;
  para[onde + 2] = (aw * bz + ax * by - ay * bx + az * bw) * k;
  para[onde + 3] = (aw * bw - ax * bx - ay * by - az * bz) * k;
}
