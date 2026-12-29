// Vento: sopra para a frente do nó (-Z), com rajadas e turbulência, em toda a cena ou só numa zona.
// Tudo sai do tempo do jogo e da semente: a mesma cena dá o mesmo vento em cada corrida.
import { arDe, CONTA } from "./ar.js";
import { arestasDaCaixa, GRAUS } from "./contas.js";
import { No3D, P } from "./no3d.js";
import { somarRuido, tabelaDeRuido } from "./ruido-do-vento.js";

const COR = "#7fe0ff";
/** A parte de cada intervalo em que há rajada. */
const DURA_A_RAJADA = 0.5;
/** A turbulência muda no lugar, mesmo sem vento, a este ritmo. */
const FERVE = 0.3;
/** O ruído raramente passa de 0,7: assim os picos chegam perto do valor pedido. */
const GANHO_DO_RUIDO = 1.5;

/** 0 antes de 0, 1 depois de 1, sem cantos. @param {number} valor */
function suave(valor) {
  const t = valor < 0 ? 0 : valor > 1 ? 1 : valor;
  return t * t * (3 - 2 * t);
}

/**
 * Um número de 0 a 1 que é sempre o mesmo para estes três.
 * @param {number} periodo
 * @param {number} canal
 * @param {number} semente
 */
function sorte(periodo, canal, semente) {
  let mistura = Math.imul(
    periodo ^ Math.imul(semente + 1, 374761393) ^ Math.imul(canal, 668265263),
    1274126177,
  );
  mistura = Math.imul(mistura ^ (mistura >>> 13), -2048144777);
  return ((mistura ^ (mistura >>> 16)) >>> 0) / 4294967296;
}

export class Vento extends No3D {
  static juntavel = false;
  static marca = "vento";
  static descricao =
    "Vento para a frente do nó (-Z): em toda a cena, numa caixa, numa esfera ou num jato (ventoinha). " +
    "Lê-se com arvore.ar.em(ponto, saida). O fumo, o fogo e as partículas só o seguem com «Segue o vento da cena».";
  static props = {
    ligado: P.sim(true, { grupo: "Vento" }),
    forca: P.numero(3, { grupo: "Vento", min: 0, max: 60, unidade: "m/s", rotulo: "Força" }),
    rajada: P.numero(0, {
      grupo: "Rajadas",
      min: 0,
      max: 60,
      unidade: "m/s",
      rotulo: "Força a mais",
      dica: "O que uma rajada junta, em média, no seu pico.",
    }),
    intervalo: P.numero(4, {
      grupo: "Rajadas",
      min: 0.2,
      max: 600,
      unidade: "s",
      rotulo: "De quanto em quanto tempo",
    }),
    turbulencia: P.numero(0, {
      grupo: "Turbulência",
      min: 0,
      max: 30,
      unidade: "m/s",
      rotulo: "Quanto",
    }),
    tamanhoTurbulencia: P.numero(2, {
      grupo: "Turbulência",
      min: 0.1,
      max: 200,
      unidade: "m",
      rotulo: "Tamanho dos redemoinhos",
    }),
    semente: P.inteiro(1, { grupo: "Turbulência", min: 0, max: 999999 }),
    forma: P.opcao("tudo", ["tudo", "caixa", "esfera", "cone"], {
      grupo: "Zona",
      dica: "«cone» é um jato a partir do nó, para uma ventoinha.",
    }),
    tamanho: P.vetor([6, 3, 6], {
      grupo: "Zona",
      min: 0.1,
      unidade: "m",
      so: { forma: ["caixa"] },
    }),
    raio: P.numero(3, {
      grupo: "Zona",
      min: 0.05,
      max: 500,
      unidade: "m",
      so: { forma: ["esfera", "cone"] },
      dica: "Na esfera, o raio. No jato, o raio à saída.",
    }),
    comprimento: P.numero(5, {
      grupo: "Zona",
      min: 0.1,
      max: 500,
      unidade: "m",
      so: { forma: ["cone"] },
    }),
    abertura: P.numero(20, {
      grupo: "Zona",
      min: 0,
      max: 150,
      passo: 1,
      unidade: "°",
      so: { forma: ["cone"] },
    }),
    borda: P.numero(0.5, {
      grupo: "Zona",
      min: 0.01,
      max: 100,
      unidade: "m",
      rotulo: "Borda suave",
      so: { forma: ["caixa", "esfera", "cone"] },
    }),
  };
  static leves = Object.keys(Vento.props);

  entrar() {
    super.entrar();
    /** @type {() => boolean} */
    this._tirarDoAr = arDe(this.arvore).juntarVento(this);
  }
  sair() {
    this._tirarDoAr?.();
    super.sair();
  }

  /** Há vento neste nó? */
  get sopra() {
    const algum = this.forca > 0 || this.rajada > 0 || this.turbulencia > 0;
    return this.ligado && algum && this.visivelNoMundo;
  }

  /**
   * Quanto deste vento chega ao ponto da conta, de 0 a 1. Fica em CONTA.QUANTO.
   * @param {Float64Array} conta
   */
  _medirZona(conta) {
    conta[CONTA.QUANTO] = 1;
    if (this.forma === "tudo") return;
    const matriz = this.matriz;
    const dx = conta[CONTA.PX] - matriz[12];
    const dy = conta[CONTA.PY] - matriz[13];
    const dz = conta[CONTA.PZ] - matriz[14];
    const borda = Math.max(0.01, this.borda);
    const escalaX = Math.sqrt(matriz[0] ** 2 + matriz[1] ** 2 + matriz[2] ** 2) || 1;
    if (this.forma === "esfera") {
      conta[CONTA.QUANTO] = suave(
        (this.raio * escalaX - Math.sqrt(dx * dx + dy * dy + dz * dz)) / borda,
      );
      return;
    }
    const escalaY = Math.sqrt(matriz[4] ** 2 + matriz[5] ** 2 + matriz[6] ** 2) || 1;
    const escalaZ = Math.sqrt(matriz[8] ** 2 + matriz[9] ** 2 + matriz[10] ** 2) || 1;
    const x = (dx * matriz[0] + dy * matriz[1] + dz * matriz[2]) / escalaX;
    const y = (dx * matriz[4] + dy * matriz[5] + dz * matriz[6]) / escalaY;
    const z = (dx * matriz[8] + dy * matriz[9] + dz * matriz[10]) / escalaZ;
    if (this.forma === "caixa") {
      conta[CONTA.QUANTO] =
        suave(((this.tamanho[0] * escalaX) / 2 - Math.abs(x)) / borda) *
        suave(((this.tamanho[1] * escalaY) / 2 - Math.abs(y)) / borda) *
        suave(((this.tamanho[2] * escalaZ) / 2 - Math.abs(z)) / borda);
      return;
    }
    // o jato: abre com a distância e, para levar o mesmo impulso, abranda na mesma medida
    const aFrente = -z;
    const fim = this.comprimento * escalaZ;
    const saida = this.raio * escalaX;
    const largo = saida + aFrente * Math.tan((this.abertura * GRAUS) / 2);
    const lados = suave((largo - Math.sqrt(x * x + y * y)) / Math.min(borda, largo));
    conta[CONTA.QUANTO] =
      aFrente <= 0 || aFrente >= fim
        ? 0
        : lados * suave(aFrente / borda) * suave((fim - aFrente) / borda) * (saida / largo);
  }

  /**
   * O que a rajada junta, em m/s.
   * @param {Float64Array} conta Em CONTA.EM_X está o instante da rajada neste sítio.
   */
  _somarRajada(conta) {
    const intervalo = Math.max(0.2, this.intervalo);
    const periodo = Math.floor(conta[CONTA.EM_X] / intervalo);
    const dura = intervalo * DURA_A_RAJADA;
    const comeca = periodo * intervalo + sorte(periodo, 1, this.semente) * (intervalo - dura);
    const andou = (conta[CONTA.EM_X] - comeca) / dura;
    if (andou <= 0 || andou >= 1) return;
    const pico = this.rajada * (0.6 + 0.8 * sorte(periodo, 2, this.semente));
    conta[CONTA.GANHO] += pico * (0.5 - 0.5 * Math.cos(andou * 2 * Math.PI));
  }

  /** @param {Float64Array} conta */
  somarVento(conta) {
    this._medirZona(conta);
    const quanto = conta[CONTA.QUANTO];
    if (quanto <= 0) return;
    const matriz = this.matriz;
    const escala = Math.sqrt(matriz[8] ** 2 + matriz[9] ** 2 + matriz[10] ** 2) || 1;
    const frenteX = -matriz[8] / escala;
    const frenteY = -matriz[9] / escala;
    const frenteZ = -matriz[10] / escala;
    conta[CONTA.GANHO] = this.forca;
    if (this.rajada > 0) {
      // a frente da rajada anda com o vento: chega mais tarde a quem está mais à frente
      const longe =
        conta[CONTA.PX] * frenteX + conta[CONTA.PY] * frenteY + conta[CONTA.PZ] * frenteZ;
      conta[CONTA.EM_X] = conta[CONTA.TEMPO] - longe / Math.max(1, this.forca);
      this._somarRajada(conta);
    }
    const forca = conta[CONTA.GANHO] * quanto;
    conta[CONTA.X] += frenteX * forca;
    conta[CONTA.Y] += frenteY * forca;
    conta[CONTA.Z] += frenteZ * forca;
    if (this.turbulencia > 0) this._somarTurbulencia(conta);
  }

  /**
   * Os metros que os redemoinhos já andaram. Quando um guião muda a força, continuam de onde iam, sem saltar.
   * @param {number} tempo
   */
  _caminho(tempo) {
    if (this._forcaVista !== this.forca) {
      /** @type {number} O que acertar para não saltar. */
      this._desvio =
        this._forcaVista === undefined ? 0 : this._desvio + (this._forcaVista - this.forca) * tempo;
      /** @type {number} */
      this._forcaVista = this.forca;
    }
    return tempo * this.forca + this._desvio;
  }

  /**
   * Redemoinhos que o vento leva consigo. A média é zero: não mudam a força.
   * @param {Float64Array} conta
   */
  _somarTurbulencia(conta) {
    if (this._sementeDoRuido !== this.semente) {
      /** @type {number} */
      this._sementeDoRuido = this.semente;
      /** @type {ReturnType<typeof tabelaDeRuido>} */
      this._ruido = tabelaDeRuido(this.semente);
    }
    const matriz = this.matriz;
    const escala = Math.sqrt(matriz[8] ** 2 + matriz[9] ** 2 + matriz[10] ** 2) || 1;
    const tamanho = Math.max(0.1, this.tamanhoTurbulencia);
    const andou = this._caminho(conta[CONTA.TEMPO]) / escala;
    conta[CONTA.EM_X] = (conta[CONTA.PX] + matriz[8] * andou) / tamanho;
    conta[CONTA.EM_Y] =
      (conta[CONTA.PY] + matriz[9] * andou) / tamanho + conta[CONTA.TEMPO] * FERVE;
    conta[CONTA.EM_Z] = (conta[CONTA.PZ] + matriz[10] * andou) / tamanho;
    conta[CONTA.GANHO] = this.turbulencia * GANHO_DO_RUIDO * conta[CONTA.QUANTO];
    somarRuido(this._ruido, conta);
  }

  /** O que o editor desenha quando está escolhido: a zona e setas para onde sopra. */
  riscos() {
    const riscos = [];
    if (this.forma === "caixa") {
      riscos.push(
        ...arestasDaCaixa(
          this.matriz,
          [...this.tamanho].map((metros) => metros / 2),
        ),
      );
    } else if (this.forma === "esfera") {
      for (const [um, outro] of [
        [0, 1],
        [1, 2],
        [0, 2],
      ])
        this._roda(riscos, um, outro, this.raio, 0);
    } else if (this.forma === "cone") {
      const fim = this.raio + this.comprimento * Math.tan((this.abertura * GRAUS) / 2);
      this._roda(riscos, 0, 1, this.raio, 0);
      this._roda(riscos, 0, 1, fim, -this.comprimento);
      for (const [x, y] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const inicio = this._noMundo(x * this.raio, y * this.raio, 0);
        riscos.push([inicio, this._noMundo(x * fim, y * fim, -this.comprimento), COR]);
      }
    }
    for (const [x, y] of [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ])
      this._seta(riscos, x * 0.8, y * 0.8);
    return riscos;
  }
  /**
   * Um ponto do espaço do nó, no mundo.
   * @param {number} x
   * @param {number} y
   * @param {number} z
   */
  _noMundo(x, y, z) {
    const matriz = this.matriz;
    return [0, 1, 2].map(
      (i) => matriz[i] * x + matriz[4 + i] * y + matriz[8 + i] * z + matriz[12 + i],
    );
  }
  /**
   * Um círculo num plano do nó.
   * @param {Array} riscos
   * @param {number} primeiro
   * @param {number} segundo
   * @param {number} raio
   * @param {number} fundo
   */
  _roda(riscos, primeiro, segundo, raio, fundo) {
    const ponto = (angulo) => {
      const local = [0, 0, fundo];
      local[primeiro] += Math.cos(angulo) * raio;
      local[segundo] += Math.sin(angulo) * raio;
      return this._noMundo(...local);
    };
    for (let i = 0; i < 24; i++) {
      riscos.push([ponto((i * Math.PI) / 12), ponto(((i + 1) * Math.PI) / 12), COR]);
    }
  }
  /**
   * Uma seta de 1,5 m a apontar para a frente.
   * @param {Array} riscos
   * @param {number} x
   * @param {number} y
   */
  _seta(riscos, x, y) {
    const ponta = this._noMundo(x, y, -1.5);
    riscos.push([this._noMundo(x, y, 0), ponta, COR]);
    riscos.push([ponta, this._noMundo(x + 0.2, y, -1.15), COR]);
    riscos.push([ponta, this._noMundo(x - 0.2, y, -1.15), COR]);
  }
}
