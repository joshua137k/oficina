// O foco de uma Camara: as propriedades do desfoque, e a distância até ao que está nítido.
import { P } from "./no3d.js";

/** @typedef {import("../r3d/vistas.js").Olho & { foco?: import("../r3d/lente.js").Foco | null }} Olho */

/** O mais perto que se foca, em metros. */
const MINIMO = 0.05;

export const PROPS_DO_FOCO = {
  desfoque: P.numero(0, {
    grupo: "Foco",
    min: 0,
    max: 1,
    passo: 0.05,
    rotulo: "Desfoque",
    dica:
      "Quanto se desfoca o que está longe do ponto de foco, como numa máquina fotográfica. 0 está desligado e não " +
      "custa nada. 0,3 é discreto, num jogo; 0,6 a 1 é para menus, diálogos e cenas de vídeo.",
  }),
  focarNo: P.no({
    grupo: "Foco",
    rotulo: "Focar o nó",
    dica: "O que fica nítido. Vai com ele quando se mexe. Vazio: usa a distância de foco.",
  }),
  distanciaDeFoco: P.numero(8, {
    grupo: "Foco",
    min: MINIMO,
    max: 5000,
    passo: 0.5,
    unidade: "m",
    rotulo: "Distância de foco",
    dica: "Metros da câmara ao que fica nítido. Não conta com um nó em «Focar o nó».",
  }),
  zonaNitida: P.numero(2, {
    grupo: "Foco",
    min: 0,
    max: 1000,
    passo: 0.5,
    unidade: "m",
    rotulo: "Zona nítida",
    dica: "Quantos metros ficam nítidos à volta do ponto de foco, metade para cada lado.",
  }),
  rapidezDoFoco: P.numero(6, {
    grupo: "Foco",
    min: 0,
    max: 60,
    passo: 0.5,
    rotulo: "Rapidez a focar",
    dica: "Ao mudar de nó, o foco passa de um para o outro. 2 é uma passagem de cinema; 0 muda logo.",
  }),
};

/**
 * Quantos metros um ponto está para a frente de uma câmara.
 * @param {Olho} olho
 * @param {number[]} ponto
 * @returns {number}
 */
function paraAFrente({ pos, alvo }, ponto) {
  const frente = alvo.map((valor, eixo) => valor - pos[eixo]);
  const comprimento = Math.hypot(...frente) || 1;
  const soma = frente.reduce((total, valor, eixo) => total + valor * (ponto[eixo] - pos[eixo]), 0);
  return soma / comprimento;
}

/** O foco de uma Camara: lembra-se de onde ia, para passar de um nó a outro aos poucos. */
export class FocoDaCamara {
  /** @type {number | null} Metros, agora. */
  distancia = null;

  /**
   * Escreve no olho o que a lente tem de fazer neste fotograma. O olho já está no sítio.
   * @param {object} no A Camara.
   * @param {Olho} olho
   * @param {number} dt
   */
  aplicar(no, olho, dt) {
    if (!(no.desfoque > 0)) {
      olho.foco = null;
      this.distancia = null;
      return;
    }
    const alvo = no.focarNo ? no.obter(no.focarNo) : null;
    alvo?._colocar?.();
    const quer = alvo?.mundo ? paraAFrente(olho, alvo.mundo) : no.distanciaDeFoco;
    const antes = this.distancia ?? quer;
    const parte = no.rapidezDoFoco > 0 ? 1 - Math.exp(-dt * no.rapidezDoFoco) : 1;
    this.distancia = Math.max(MINIMO, antes + (quer - antes) * parte);
    olho.foco = { desfoque: no.desfoque, distancia: this.distancia, zona: no.zonaNitida };
  }
}
