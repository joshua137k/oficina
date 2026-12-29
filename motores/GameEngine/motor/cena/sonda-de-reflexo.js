// SondaDeReflexo: o que brilha dentro da caixa reflete o sítio onde está, e não só o céu.
import { No3D, P } from "./no3d.js";
import { arestasDaCaixa, inversa, ponto } from "./contas.js";

/** No editor a cena está sempre a mudar: a imagem repete-se de vez em quando (em fotogramas). */
const NO_EDITOR = 90;

export class SondaDeReflexo extends No3D {
  static marca = "sonda";
  static descricao =
    "Tira uma imagem do que está à volta e mostra-a no que brilha dentro da caixa: chão polido, " +
    "metal. Usa uma por sala. Até 8 por cena.";
  static props = {
    tamanho: P.vetor([10, 4, 10], {
      grupo: "Reflexo",
      min: 0.1,
      unidade: "m",
      dica: "A caixa: põe-na do tamanho da sala, com as paredes da caixa em cima das paredes.",
    }),
    ponto: P.vetor([0, 0, 0], {
      grupo: "Reflexo",
      rotulo: "Tirada daqui",
      unidade: "m",
      dica: "De onde se tira a imagem, a contar do nó. Muda-o se o nó ficar dentro de um objeto.",
    }),
    margem: P.numero(0.5, {
      grupo: "Reflexo",
      min: 0,
      max: 50,
      unidade: "m",
      dica: "Fora da caixa, o reflexo desvanece-se nesta distância.",
    }),
    paredes: P.sim(true, {
      grupo: "Reflexo",
      rotulo: "Bate nas paredes",
      dica: "Acerta o reflexo com as paredes da caixa. Desliga-o ao ar livre.",
    }),
    forca: P.numero(1, { grupo: "Reflexo", min: 0, max: 5, passo: 0.05, rotulo: "Força" }),
    nitidez: P.opcao("256", ["128", "256", "512", "1024"], {
      grupo: "Imagem",
      dica: "O lado da imagem, em píxeis. Vale o maior de todas as sondas da cena.",
    }),
    longe: P.numero(200, {
      grupo: "Imagem",
      min: 1,
      max: 5000,
      passo: 1,
      unidade: "m",
      rotulo: "Vê até",
    }),
    viva: P.sim(false, {
      grupo: "Imagem",
      rotulo: "Mostra o que se mexe",
      dica: "Repete a imagem sem parar. Desenha a cena mais uma vez em cada fotograma.",
    }),
  };

  construir() {
    /** @type {import("../r3d/arredores.js").Sonda | null} */
    this.sonda = this.jogo.render.arredores.juntar(this._dados());
    if (!this.sonda) console.warn(`«${this.nome}»: só pode haver 8 sondas de reflexo numa cena`);
  }
  _dados() {
    const { tamanho, ponto, margem, forca, longe } = this;
    const matriz = this._m;
    const meio = tamanho.map((metros) => Math.max(0.05, metros / 2));
    const [x, y, z] = ponto;
    const noMundo = (linha) =>
      matriz[linha] * x + matriz[4 + linha] * y + matriz[8 + linha] * z + matriz[12 + linha];
    const daCaixa = Float32Array.from(matriz);
    for (let i = 0; i < 12; i++) daCaixa[i] *= meio[i >> 2];
    const escala = [0, 4, 8].map((i) => Math.hypot(matriz[i], matriz[i + 1], matriz[i + 2]));
    let cada = this.viva ? 1 : 0;
    if (this.arvore.editor) cada ||= NO_EDITOR;
    return {
      caixa: inversa(daCaixa),
      centro: [noMundo(0), noMundo(1), noMundo(2)],
      meio: meio.map((metros, eixo) => metros * escala[eixo]),
      margem,
      forca,
      longe,
      naCaixa: this.paredes,
      lado: Number(this.nitidez),
      cada,
      visivel: this.visivelNoMundo,
    };
  }
  /** Tira outra vez a imagem, por exemplo depois de abrir uma porta ou de acender a luz. */
  refazer() {
    if (this.sonda) this.sonda.espera = Math.min(this.sonda.espera, 1);
  }
  _mudarLeve() {
    this.colocado();
    return true;
  }
  colocado() {
    if (!this.sonda) return;
    Object.assign(this.sonda, this._dados());
    this.refazer();
  }
  /** O que o editor desenha quando está escolhida: a caixa, e uma cruz de onde se tira a imagem. */
  riscos() {
    const meio = this.tamanho.map((metros) => metros / 2);
    const cruz = [0, 1, 2].map((eixo) => {
      const braco = [0, 0, 0].with(eixo, 0.15);
      const outro = this.ponto.map((metros, i) => metros - braco[i]);
      return [
        ponto(this._m, outro),
        ponto(
          this._m,
          this.ponto.map((metros, i) => metros + braco[i]),
        ),
      ];
    });
    return [...arestasDaCaixa(this._m, meio), ...cruz];
  }
  /** @param {boolean} visivel */
  mostrar(visivel) {
    if (this.sonda) this.sonda.visivel = visivel;
  }
  desconstruir() {
    if (this.sonda) this.jogo.render.arredores.tirar(this.sonda);
    this.sonda = null;
  }
}
