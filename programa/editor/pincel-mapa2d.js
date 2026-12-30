// O pincel dos mosaicos na vista 2D: pinta um Mapa2D com o rato ou com o teclado e mostra o mosaico antes de o pôr.
// Durante um traço só muda o nó da vista. No fim avisa o editor, que faz disso um passo para desfazer.
import { GrelhaDoMapa, casasEntre } from "./grelha-do-mapa.js";

/** @typedef {import("./grelha-do-mapa.js").Casa} Casa */
/** @typedef {"lapis" | "borracha" | "retangulo" | "balde" | "contagotas"} Ferramenta */

const NOMES = {
  lapis: "Pintar mosaicos",
  borracha: "Apagar mosaicos",
  retangulo: "Retângulo de mosaicos",
  balde: "Encher com mosaicos",
};
const TECLAS = {
  KeyB: "lapis",
  KeyE: "borracha",
  KeyR: "retangulo",
  KeyG: "balde",
  KeyI: "contagotas",
};
const SETAS = {
  ArrowRight: [1, 0],
  ArrowLeft: [-1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
};
const ACIMA_DE_TUDO = 1e6;
/** Abaixo disto, em píxeis, uma casa é pequena de mais para se ver a grelha ou uma letra. */
const CASA_COM_GRELHA = 7;
const CASA_COM_LETRA = 13;

const redondo = (numero) => +numero.toFixed(4);

/** Os nós 2D que vão atrás deste quando ele muda de sítio. @param {object} no @param {Function} No2D */
function seguidores(no, No2D) {
  return (no.filhos ?? []).flatMap((filho) =>
    filho instanceof No2D ? [filho] : seguidores(filho, No2D),
  );
}

export class PincelMapa2D {
  /** @type {{ id: any, ferramenta: Ferramenta, letra: string } | null} */
  _pincel = null;

  /** @type {Casa | null} A casa debaixo do rato, ou a que se escolheu com as setas. */
  _casa = null;

  /**
   * O centro dessa casa no mundo: se o mapa muda de sítio, a casa passa a ser outra.
   * @type {[number, number] | null}
   */
  _centro = null;

  /** @type {boolean} Com o Shift apaga-se. */
  _apagar = false;

  /** @type {object | null} O traço a meio: como o mapa estava e como vai ficando. */
  _traco = null;

  /** @param {{ C: object, nos: Map<any, object>, vista: object, cores: object, camara: object }} ligacoes */
  constructor({ C, nos, vista, cores, camara }) {
    Object.assign(this, { C, nos, vista, cores, camara });
  }

  /** O Mapa2D que se está a pintar, ou null. */
  get no() {
    const no = this._pincel && this.nos.get(this._pincel.id);
    return no instanceof this.C.Mapa2D && no.arvore ? no : null;
  }

  /** @param {{ id: any, ferramenta: Ferramenta, letra: string } | null} pincel null larga-o. */
  ligar(pincel) {
    if (this._traco) this.acabar();
    if (this._pincel?.id !== pincel?.id) this._casa = null;
    this._pincel = pincel;
  }

  /** Largou-se o pincel na vista: o painel tem de saber. */
  largar() {
    if (!this._pincel) return;
    this.ligar(null);
    this.vista.ao.pincelDoMapa?.(null);
  }

  /** @param {{ ferramenta?: Ferramenta, letra?: string }} mudanca */
  _mudar(mudanca) {
    Object.assign(this._pincel, mudanca);
    const { ferramenta, letra } = this._pincel;
    this.vista.ao.pincelDoMapa?.({ ferramenta, letra });
  }

  /** O canto do mapa no mundo quando o traço começou, e o lado de uma casa. */
  _medidas() {
    const { x, y } = this.no.mundo2d;
    return { x: this._traco?.x ?? x, y: this._traco?.y ?? y, lado: this.no.tamanho };
  }

  /** @param {number} ecraX @param {number} ecraY @returns {Casa} */
  _casaEm(ecraX, ecraY) {
    const [mundoX, mundoY] = this.camara.ecraParaMundo(ecraX, ecraY);
    const { x, y, lado } = this._medidas();
    return [Math.floor((mundoX - x) / lado), Math.floor((mundoY - y) / lado)];
  }

  /** @param {Casa} casa */
  _porCasa(casa) {
    const { x, y, lado } = this._medidas();
    this._casa = casa;
    this._centro = [x + (casa[0] + 0.5) * lado, y + (casa[1] + 0.5) * lado];
  }

  /** O mapa cresceu, desfez-se um traço ou mudou-se o nó: a casa é a que está agora no mesmo sítio do mundo. */
  _alinharCasa() {
    if (!this._casa || this._traco || !this.no) return;
    const { x, y, lado } = this._medidas();
    this._casa = [Math.floor((this._centro[0] - x) / lado), Math.floor((this._centro[1] - y) / lado)];
  }

  // ---------- o traço ----------
  /** @param {number} ecraX @param {number} ecraY @param {PointerEvent} evento */
  descer(ecraX, ecraY, { shiftKey, ctrlKey }) {
    this._porCasa(this._casaEm(ecraX, ecraY));
    this._apagar = shiftKey;
    if (ctrlKey || this._pincel.ferramenta === "contagotas") this._apanhar();
    else this._comecar();
  }

  /** @param {number} ecraX @param {number} ecraY @param {PointerEvent} evento */
  mover(ecraX, ecraY, { shiftKey }) {
    const casa = this._casaEm(ecraX, ecraY);
    if (!this._traco) this._apagar = shiftKey;
    this._irPara(casa);
  }

  sair() {
    if (!this._traco) this._casa = null;
  }

  /** @param {Casa} casa */
  _irPara(casa) {
    const de = this._casa ?? casa;
    this._porCasa(casa);
    if (this._traco && (de[0] !== casa[0] || de[1] !== casa[1])) this._continuar(de);
  }

  _apanhar() {
    const letra = new GrelhaDoMapa(this.no.linhas).ler(this._casa);
    const { ferramenta } = this._pincel;
    if (/[.\s]/.test(letra)) return;
    this._mudar({ letra, ferramenta: ferramenta === "contagotas" ? "lapis" : ferramenta });
  }

  _comecar() {
    const { no } = this;
    const { x, y } = no.mundo2d;
    const atras = seguidores(no, this.C.No2D);
    this._traco = {
      x,
      y,
      ferramenta: this._pincel.ferramenta,
      apagar: this._apagar || this._pincel.ferramenta === "borracha",
      inicio: this._casa,
      linhas: no.linhas,
      pos: [...no.pos],
      atras: atras.map((filho) => ({ filho, pos: [...filho.pos], mundo: [...filho.mundo] })),
      // um filho que vem de outra cena não se pode acertar: aí o mapa só cresce para a direita e para cima
      paraTras: atras.every((filho) => filho._id !== undefined),
      grelha: null,
    };
    this._traco.grelha = this._novaGrelha();
    this._continuar(this._casa);
  }

  _novaGrelha() {
    return new GrelhaDoMapa(this._traco.linhas, { paraTras: this._traco.paraTras });
  }

  /** @param {Casa} de Onde o rato estava. */
  _continuar(de) {
    const traco = this._traco;
    if (traco.ferramenta === "retangulo") traco.grelha = this._novaGrelha();
    const letra = traco.apagar ? traco.grelha.vazio : this._pincel.letra;
    if (traco.ferramenta === "retangulo") traco.grelha.retangulo(traco.inicio, this._casa, letra);
    else if (traco.ferramenta === "balde") traco.grelha.encher(this._casa, letra);
    else for (const casa of casasEntre(de, this._casa)) traco.grelha.por(casa, letra);
    this._porNoNo(traco.grelha.texto(), traco.grelha.origem);
  }

  /**
   * Mostra o mapa do traço no nó. Se ele cresceu para trás, o nó recua e os filhos ficam onde estavam.
   * @param {string} linhas
   * @param {Casa} origem
   */
  _porNoNo(linhas, [coluna, fila]) {
    const { no } = this;
    const { x, y, pos, atras } = this._traco;
    if (this._traco.texto === linhas && this._estaCerto()) return;
    this._traco.texto = linhas;
    no.pos = [...pos];
    for (const { filho, pos: era } of atras) filho.pos = [...era];
    if (coluna || fila) {
      no.porEm(x + coluna * no.tamanho, y + fila * no.tamanho);
      no.pos = no.pos.map(redondo);
      for (const { filho, mundo } of atras) {
        filho.porEm(...mundo);
        filho.pos = filho.pos.map(redondo);
      }
    }
    this._traco.posAgora = String(no.pos);
    no.linhas = linhas;
    no._reconstruir();
  }

  /** O nó está como o traço o deixou? */
  _estaCerto() {
    const { texto, posAgora } = this._traco;
    return this.no.linhas === texto && String(this.no.pos) === posAgora;
  }

  acabar() {
    this.acertar();
    const traco = this._traco;
    const { no } = this;
    this._traco = null;
    if (!traco || !no || traco.texto === undefined) return;
    if (traco.grelha.texto() === new GrelhaDoMapa(traco.linhas).texto()) return;
    const mudancas = [{ id: no._id, props: { linhas: traco.texto } }];
    if (traco.grelha.origem.some(Boolean)) {
      mudancas[0].props.pos = [...no.pos];
      for (const { filho } of traco.atras)
        mudancas.push({ id: filho._id, props: { pos: [...filho.pos] } });
    }
    this.vista.ao.pintouMapa?.(mudancas, NOMES[traco.apagar ? "borracha" : traco.ferramenta]);
  }

  /** O traço não fica: o mapa volta a ser o que era. */
  cancelar() {
    const traco = this._traco;
    if (traco && this.no) this._porNoNo(traco.linhas, [0, 0]);
    this._traco = null;
  }

  // ---------- teclado ----------
  /** @param {KeyboardEvent} evento @returns {boolean} Se a tecla era do pincel. */
  tecla(evento) {
    if (!this.no) return false;
    if (evento.key === "Shift" && !this._traco) this._apagar = evento.type === "keydown";
    if (evento.type !== "keydown") return false;
    this._alinharCasa();
    if (evento.ctrlKey || evento.metaKey || evento.altKey) return !!this._traco; // a meio de um traço não se desfaz
    const { code } = evento;
    if (code === "Escape") this._traco ? this.cancelar() : this.largar();
    else if (this._traco && !SETAS[code] && code !== "Enter") return true;
    else if (TECLAS[code]) this._mudar({ ferramenta: TECLAS[code] });
    else if (SETAS[code]) this._andar(SETAS[code]);
    else if (code === "Enter") this._carregar();
    else if (code === "Delete" && this._casa) this._apagarAqui();
    else return false;
    evento.preventDefault();
    return true;
  }

  /** @param {Casa} passo */
  _andar([coluna, fila]) {
    const casa = this._casa ?? [-coluna, -fila];
    this._irPara([casa[0] + coluna, casa[1] + fila]);
    this.camara.mostrar(...this._centro);
  }

  /** O Enter faz de botão do rato: no retângulo, o primeiro põe um canto e o segundo o outro. */
  _carregar() {
    if (!this._casa) this._porCasa([0, 0]);
    if (this._pincel.ferramenta === "contagotas") return this._apanhar();
    if (!this._traco) this._comecar();
    else return this.acabar();
    if (this._pincel.ferramenta !== "retangulo") this.acabar();
  }

  _apagarAqui() {
    const { ferramenta } = this._pincel;
    this._pincel.ferramenta = "borracha";
    this._comecar();
    this.acabar();
    this._pincel.ferramenta = ferramenta;
  }

  // ---------- o que se vê ----------
  /** Antes de cada imagem: uma mudança antiga que o editor ainda estava a mandar não apaga o traço a meio. */
  acertar() {
    const traco = this._traco;
    this._alinharCasa();
    if (!traco || traco.texto === undefined || !this.no || this._estaCerto()) return;
    this._porNoNo(traco.texto, traco.grelha.origem);
  }

  /** O mosaico por pôr, meio transparente, já com a peça de borda que lhe calhava. @param {object} render */
  desenharPrevia(render) {
    const { no, _casa: casa } = this;
    if (!no?._mapa || !casa || this._traco || this._apagar) return;
    if (!["lapis", "retangulo", "balde"].includes(this._pincel.ferramenta)) return;
    const mosaico = no._mapa.mosaicos[this._pincel.letra];
    if (!mosaico) return;
    const { x, y, lado } = this._medidas();
    const [coluna, fila] = casa;
    render.sprite(
      mosaico.textura ?? render.branco,
      x + (coluna + 0.5) * lado,
      y + (fila + 0.5) * lado,
      lado,
      lado,
      {
        quadro: no._mapa.quadroDe(mosaico, coluna, fila),
        cor: mosaico.cor,
        alfa: 0.75,
        camada: ACIMA_DE_TUDO,
        semLuz: no.semLuz,
      },
    );
  }

  /**
   * A grelha das casas, as letras que são só marcas, e a casa debaixo do rato.
   * @param {CanvasRenderingContext2D} tela
   */
  desenharMarcas(tela) {
    const { no } = this;
    if (!no?._mapa) return;
    const mapa = no._mapa;
    const { x, y } = no.mundo2d;
    const [esquerda, cima] = this.camara.mundoParaEcra(x, y + mapa.altura);
    const [direita, baixo] = this.camara.mundoParaEcra(x + mapa.largura, y);
    const lado = (direita - esquerda) / mapa.colunas;
    const area = { esquerda, cima, direita, baixo, lado };
    if (lado >= CASA_COM_GRELHA) this._desenharGrelha(tela, mapa, area);
    if (lado >= CASA_COM_LETRA) this._desenharLetras(tela, mapa, area);
    tela.strokeStyle = this.cores.sel;
    tela.lineWidth = 1.5;
    tela.strokeRect(esquerda, cima, direita - esquerda, baixo - cima);
    if (this._casa) this._desenharCasa(tela);
  }

  /** @param {CanvasRenderingContext2D} tela @param {object} mapa @param {object} area Em píxeis do ecrã. */
  _desenharGrelha(tela, mapa, { esquerda, cima, direita, baixo, lado }) {
    tela.strokeStyle = "rgba(255, 255, 255, 0.16)";
    tela.lineWidth = 1;
    tela.beginPath();
    for (let coluna = 1; coluna < mapa.colunas; coluna++) {
      const x = Math.round(esquerda + coluna * lado) + 0.5;
      tela.moveTo(x, cima);
      tela.lineTo(x, baixo);
    }
    for (let linha = 1; linha < mapa.filas; linha++) {
      const y = Math.round(cima + linha * lado) + 0.5;
      tela.moveTo(esquerda, y);
      tela.lineTo(direita, y);
    }
    tela.stroke();
  }

  /** @param {CanvasRenderingContext2D} tela @param {object} mapa @param {object} area Em píxeis do ecrã. */
  _desenharLetras(tela, mapa, { esquerda, cima, lado }) {
    tela.font = `600 ${Math.min(18, lado * 0.6)}px "Cascadia Code", Consolas, monospace`;
    tela.textAlign = "center";
    tela.textBaseline = "middle";
    tela.lineWidth = 3;
    tela.strokeStyle = "#171a20";
    tela.fillStyle = this.cores.livre;
    const { clientWidth: largura, clientHeight: altura } = tela.canvas;
    mapa.linhas.forEach((linha, indice) => {
      const y = cima + (indice + 0.5) * lado;
      if (y < 0 || y > altura) return;
      for (let coluna = 0; coluna < linha.length; coluna++) {
        const letra = linha[coluna];
        const x = esquerda + (coluna + 0.5) * lado;
        const deFora = x < 0 || x > largura;
        if (letra === "." || letra === " " || mapa.mosaicos[letra] || deFora) continue;
        tela.strokeText(letra, x, y);
        tela.fillText(letra, x, y);
      }
    });
  }

  /** @param {CanvasRenderingContext2D} tela */
  _desenharCasa(tela) {
    const traco = this._traco;
    const { ferramenta, letra } = this._pincel;
    const { x, y, lado } = this._medidas();
    const canto = traco?.ferramenta === "retangulo" ? traco.inicio : this._casa;
    const colunas = [Math.min(canto[0], this._casa[0]), Math.max(canto[0], this._casa[0]) + 1];
    const filas = [Math.min(canto[1], this._casa[1]), Math.max(canto[1], this._casa[1]) + 1];
    const [ecraX, ecraY] = this.camara.mundoParaEcra(x + colunas[0] * lado, y + filas[1] * lado);
    const [fimX, fimY] = this.camara.mundoParaEcra(x + colunas[1] * lado, y + filas[0] * lado);
    const apaga = traco ? traco.apagar : this._apagar || ferramenta === "borracha";
    tela.lineWidth = 2;
    tela.strokeStyle = apaga ? "#ff8a8f" : this.cores.ativo;
    tela.strokeRect(ecraX, ecraY, fimX - ecraX, fimY - ecraY);
    if (apaga) {
      tela.beginPath();
      tela.moveTo(ecraX, ecraY);
      tela.lineTo(fimX, fimY);
      tela.moveTo(fimX, ecraY);
      tela.lineTo(ecraX, fimY);
      tela.stroke();
    }
    const medida = `${colunas[1] - colunas[0]} × ${filas[1] - filas[0]}`;
    const marca = !apaga && !traco && ferramenta !== "contagotas" && !this.no._mapa.mosaicos[letra];
    if (traco?.grelha.recusou) this._escrever(tela, "O mapa não pode crescer para aqui", fimX + 8, ecraY);
    else if (traco?.ferramenta === "retangulo") this._escrever(tela, medida, fimX + 8, ecraY);
    else if (marca) this._escrever(tela, `marca ${letra}`, fimX + 8, ecraY);
  }

  /** @param {CanvasRenderingContext2D} tela @param {string} texto @param {number} x @param {number} y */
  _escrever(tela, texto, x, y) {
    tela.font = '12px "Segoe UI", system-ui, sans-serif';
    tela.textAlign = "left";
    tela.textBaseline = "top";
    tela.fillStyle = "#22262e";
    tela.fillRect(x, y, tela.measureText(texto).width + 12, 20);
    tela.fillStyle = "#e6e9ef";
    tela.fillText(texto, x + 6, y + 3);
  }
}
