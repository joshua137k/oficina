// LOD de um modelo com esqueleto: ao longe desenha-se outro .glb mais simples, com os mesmos ossos.
// Só o de perto tem animação. O de longe copia-lhe a pose, osso a osso, pelo nome.
import { olhoPerto } from "./vistas.js";

/**
 * @typedef {import("./modelo.js").Modelo} Modelo
 * @typedef {{ parte: object, fixo: object, troca: object }} Lugar Uma peça e os grupos de cópias onde pode estar.
 */

/** Só volta ao de perto 10% antes da fronteira: assim não pisca em cima dela. */
const FOLGA = 0.9;

/**
 * De cada nó do modelo de longe ao do mesmo nome no de perto.
 * @param {object} longe O glTF.
 * @param {object} perto O glTF.
 * @returns {number[][]}
 */
function paresDeNos(longe, perto) {
  const porNome = new Map(perto.nos.map(({ nome }, qual) => [nome, qual]));
  const juntas = new Set(longe.peles.flatMap((pele) => pele.juntas));
  const pares = [];
  const faltam = [];
  longe.nos.forEach(({ nome }, qual) => {
    if (nome && porNome.has(nome)) pares.push([qual, porNome.get(nome)]);
    else if (juntas.has(qual)) faltam.push(nome || `(o nó ${qual}, sem nome)`);
  });
  if (faltam.length)
    throw new Error(
      `o modelo de longe tem ossos que o de perto não tem: ${faltam.slice(0, 6).join(", ")}. ` +
        "Exporta os dois do mesmo esqueleto.",
    );
  return pares;
}

/** O par de modelos: escolhe qual se vê e faz a passagem. */
export class ModeloAoLonge {
  /**
   * @param {Modelo} perto
   * @param {Modelo} longe Fica por conta deste: não se mexe à parte.
   * @param {{ desde: number, suave: number }} opcoes Metros, e segundos que a passagem demora.
   */
  constructor(perto, longe, { desde, suave }) {
    /** @type {object} */
    this.desenho = perto.desenho;
    /** @type {Modelo} */
    this.perto = perto;
    /** @type {Modelo} */
    this.longe = longe;
    /** @type {number} */
    this.desde = desde;
    /** @type {number} */
    this.suave = suave;
    /** @type {number[][]} */
    this.pares = paresDeNos(longe.gltf, perto.gltf);
    /** @type {boolean} O jogo quer vê-lo? */
    this.querVisivel = true;
    /** @type {boolean} */
    this.eLonge = false;
    /** @type {number} De 0 a 1 durante a passagem. */
    this.passou = 1;
    /** @type {boolean} */
    this.escolheu = false;
    /** @type {Map<Modelo, Lugar[]>} */
    this.lugares = new Map();
    perto.aoLonge = this;
    // o de longe anda sempre no sítio do de perto
    longe._p = perto._p;
    longe._q = perto._q;
    longe._e = perto._e;
    this.desenho._modelos.delete(longe);
    this.desenho._comLonge.add(this);
    this.prepararLugares();
    this.mostrar(true);
  }

  /** O de perto precisa dos ossos na placa neste fotograma? */
  get precisaDoPerto() {
    return !this.eLonge || this.passou < 1;
  }

  /** Reserva já os grupos da passagem: criá-los a meio do jogo era um soluço. */
  prepararLugares() {
    this.largarLugares();
    for (const modelo of [this.perto, this.longe]) {
      const lugares = modelo._partes.map((parte) => {
        const fixo = parte.obj._lote;
        const troca = this.desenho.comGrupoVisual(fixo.grupoVisual, () =>
          this.desenho._lote(
            parte.geo,
            fixo.material,
            fixo.sombra,
            fixo.pele,
            fixo.juntas,
            "troca",
            fixo.espelhado,
          ),
        );
        troca.trocaLado = true;
        fixo.usos++;
        troca.usos++;
        return { parte, fixo, troca };
      });
      this.lugares.set(modelo, lugares);
    }
  }

  largarLugares() {
    for (const { fixo, troca } of [...this.lugares.values()].flat()) {
      fixo.usos--;
      troca.usos--;
    }
    this.lugares.clear();
  }

  /** @param {boolean} visivel */
  mostrar(visivel) {
    this.querVisivel = visivel;
    this.acabar();
  }

  /** Deixa ficar só o que a distância pede, sem passagem. */
  acabar() {
    this.passou = 1;
    this.porQuanto(this.perto, 0);
    this.porQuanto(this.longe, 0);
    this.verPartes(this.perto, this.querVisivel && !this.eLonge);
    this.verPartes(this.longe, this.querVisivel && this.eLonge);
    // quem passou a ver-se tinha a pose de quando se deixou de ver
    this.perto._atualizar();
  }

  /** @param {Modelo} modelo @param {boolean} visivel */
  verPartes(modelo, visivel) {
    for (const { obj } of modelo._partes) obj.visivel = visivel;
  }

  /**
   * Que parte dos píxeis de um modelo se vê: de 0 a 1 a aparecer, de -1 a 0 a desaparecer. 0 é tudo, sem passagem.
   * @param {Modelo} modelo
   * @param {number} quanto
   */
  porQuanto(modelo, quanto) {
    for (const { parte, fixo, troca } of this.lugares.get(modelo)) {
      const { obj } = parte;
      if (!obj.vivo) continue;
      const espelhado = obj._lote.espelhado;
      let lote = quanto ? troca : fixo;
      if (lote.espelhado !== espelhado) lote = this.desenho._outroLado(lote);
      if (obj._lote !== lote) obj._mudarDeLote(lote);
      obj.t[3] = quanto;
      obj._escrever();
    }
  }

  /**
   * @param {number[][]} olhos Onde está cada câmara. Com o ecrã dividido conta a que está mais perto.
   * @param {number} distancia Quanto os «desde» valem neste aparelho.
   * @param {number} dt
   */
  escolher(olhos, distancia, dt) {
    const [x, y, z] = this.perto._p;
    const olho = olhos.length > 1 ? olhoPerto(olhos, x, y, z) : olhos[0];
    const metros = Math.hypot(olho[0] - x, olho[1] - y, olho[2] - z);
    const fronteira = this.desde * distancia * (this.eLonge ? FOLGA : 1);
    const quer = metros > fronteira;
    if (this.passou >= 1 && quer !== this.eLonge) {
      this.eLonge = quer;
      const devagar = this.suave > 0 && this.escolheu && this.querVisivel && dt > 0;
      if (devagar) this.comecar();
      else this.acabar();
    } else if (this.passou < 1 && dt > 0) this.avancar(dt);
    this.escolheu = true;
  }

  comecar() {
    this.passou = 1e-3;
    this.verPartes(this.perto, true);
    this.verPartes(this.longe, true);
    this.perto._atualizar();
    this.repartir();
  }

  /** @param {number} dt */
  avancar(dt) {
    this.passou += dt / this.suave;
    if (this.passou >= 1) this.acabar();
    else this.repartir();
  }

  /** Cada píxel é de um ou do outro. */
  repartir() {
    const [entra, sai] = this.eLonge ? [this.longe, this.perto] : [this.perto, this.longe];
    this.porQuanto(entra, this.passou);
    this.porQuanto(sai, -this.passou);
  }

  /** O de perto mexeu-se. */
  copiarPose() {
    if (!this.eLonge && this.passou >= 1) return;
    const daqui = this.perto._mundo;
    const paraLa = this.longe._mundo;
    for (const [la, ca] of this.pares) {
      for (let i = 0; i < 16; i++) paraLa[la * 16 + i] = daqui[ca * 16 + i];
    }
    this.longe._escreverPartes();
  }

  /** @param {((nome: string) => object | null) | null} escolher */
  porMateriais(escolher) {
    this.acabar();
    this.longe.porMateriais(escolher);
    this.prepararLugares();
  }

  remover() {
    this.desenho._comLonge.delete(this);
    this.largarLugares();
    this.longe.remover();
  }
}
