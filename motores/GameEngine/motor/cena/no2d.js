// A base dos nós 2D numa cena: posição (x, y), rotação em graus, escala (x, y), visibilidade e camada.
import { GRAUS } from "../core/mat.js";
import { NoCena } from "./no3d.js";

/**
 * Devolve o Desenho2D da cena (o do jogo em modo 2D, ou o da vista 2D no editor), ou null.
 * @param {NoCena} no
 */
export function render2dDe(no) {
  const r = no.arvore?.render2d ?? no.jogo?.render;
  return r && typeof r.sprite === "function" ? r : null;
}

/**
 * A âncora de uma imagem, contando com um pai espelhado (escala X negativa).
 * A imagem vira-se à volta do ponto do nó.
 * @param {{ sx: number }} mundo O «mundo2d» do nó.
 * @param {[number, number]} ancora
 */
export const ancoraNoMundo = ({ sx }, ancora) => (sx < 0 ? [1 - ancora[0], ancora[1]] : ancora);

/** Um pai espelhado só num eixo troca o sentido em que os filhos rodam. @param {{ sx: number, sy: number }} mundo */
export const sentidoDaRotacao = ({ sx, sy }) => (sx * sy < 0 ? -1 : 1);

/**
 * Nó com lugar no plano 2D. pos em metros [x, y] (Y para cima), rot em graus, escala [sx, sy].
 * Os filhos seguem o pai, incluindo posição, rotação, escala e camada.
 */
export class No2D extends NoCena {
  static doisD = true;
  static descricao = "Nó 2D com posição (X, Y), rotação, escala e camada. Os filhos vão com ele.";
  static props = {
    pos: {
      tipo: "vetor",
      valor: [0, 0],
      eixos: ["X", "Y"],
      passo: 0.1,
      grupo: "Lugar",
      rotulo: "Posição",
      unidade: "m",
    },
    rot: {
      tipo: "numero",
      valor: 0,
      passo: 1,
      grupo: "Lugar",
      rotulo: "Rotação",
      unidade: "°",
    },
    escala: {
      tipo: "vetor",
      valor: [1, 1],
      eixos: ["X", "Y"],
      passo: 0.05,
      grupo: "Lugar",
      rotulo: "Escala",
      junta: true,
    },
    visivel: { tipo: "sim", valor: true, grupo: "Lugar", rotulo: "Visível" },
    camada: {
      tipo: "inteiro",
      valor: 0,
      passo: 1,
      grupo: "Lugar",
      rotulo: "Camada",
      dica: "Ordem de desenho (Z): números maiores ficam à frente.",
    },
    ordenarPorY: {
      tipo: "sim",
      valor: false,
      grupo: "Lugar",
      rotulo: "Ordenar por Y (RPG)",
      dica: "Em jogos vistos de cima (RPG), quem está mais abaixo (Y menor) desenha-se automaticamente à frente.",
    },
  };
  static leves = ["pos", "rot", "escala", "visivel", "camada", "ordenarPorY"];

  constructor(nome, props) {
    super(nome, props);
    this._pai2 = null;
    this._tMundo = { x: 0, y: 0, rot: 0, sx: 1, sy: 1, camada: 0, ySort: false };
  }

  get x() {
    return this.pos[0];
  }
  set x(v) {
    this.pos[0] = v;
  }
  get y() {
    return this.pos[1];
  }
  set y(v) {
    this.pos[1] = v;
  }

  /** Transformação acumulada no mundo 2D: { x, y, rot (rad), sx, sy, camada, ySort }. */
  get mundo2d() {
    const t = this._tMundo;
    const p = this._pai2;
    const rx = this.rot * GRAUS;
    if (!p) {
      t.x = this.pos[0];
      t.y = this.pos[1];
      t.rot = rx;
      t.sx = this.escala[0];
      t.sy = this.escala[1];
      t.ySort = !!this.ordenarPorY;
      t.camada = t.ySort ? this.camada - Math.round(t.y * 20) * 0.0001 : this.camada;
      return t;
    }
    const pm = p.mundo2d;
    const c = Math.cos(pm.rot);
    const s = Math.sin(pm.rot);
    const lx = this.pos[0] * pm.sx;
    const ly = this.pos[1] * pm.sy;
    t.x = pm.x + c * lx - s * ly;
    t.y = pm.y + s * lx + c * ly;
    t.rot = pm.rot + rx * sentidoDaRotacao(pm);
    t.sx = pm.sx * this.escala[0];
    t.sy = pm.sy * this.escala[1];
    t.ySort = !!this.ordenarPorY || !!pm.ySort;
    const baseCamada = (pm.ySort ? pm.camada + Math.round(pm.y * 20) * 0.0001 : pm.camada) + this.camada;
    t.camada = t.ySort ? baseCamada - Math.round(t.y * 20) * 0.0001 : baseCamada;
    return t;
  }

  /** Posição no mundo [x, y]. */
  get mundo() {
    const m = this.mundo2d;
    return [m.x, m.y];
  }

  /** Visível, contando com os pais. */
  get visivelNoMundo() {
    return this.visivel && (this._pai2?.visivelNoMundo ?? true);
  }

  /** Distância a outro nó 2D ou ponto [x, y], em metros. */
  distancia(no) {
    const a = this.mundo;
    const b = Array.isArray(no) ? no : no.mundo;
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
  }

  /** Põe o nó num ponto [x, y] do mundo, seja qual for o pai. */
  porEm(x, y) {
    if (!this._pai2) {
      this.pos[0] = x;
      this.pos[1] = y;
      return this;
    }
    const pm = this._pai2.mundo2d;
    const dx = x - pm.x;
    const dy = y - pm.y;
    const c = Math.cos(-pm.rot);
    const s = Math.sin(-pm.rot);
    this.pos[0] = (c * dx - s * dy) / (pm.sx || 1);
    this.pos[1] = (s * dx + c * dy) / (pm.sy || 1);
    return this;
  }

  /** Roda o nó para apontar (+X) para o ponto (x, y) do mundo. */
  olharPara(x, y) {
    const m = this.mundo2d;
    const anguloMundo = Math.atan2(y - m.y, x - m.x);
    if (!this._pai2) {
      this.rot = anguloMundo / GRAUS;
      return this;
    }
    const pai = this._pai2.mundo2d;
    const paraTras = pai.sx < 0 ? Math.PI : 0; // num pai virado ao contrário, o +X do nó aponta para o outro lado
    this.rot = ((anguloMundo - paraTras - pai.rot) * sentidoDaRotacao(pai)) / GRAUS;
    return this;
  }

  /** Caixa local [largura, altura] para seleção no editor. Nós visuais/físicos redefinem isto. */
  caixa2d() {
    return [0.8, 0.8];
  }

  _entrarNa(arvore) {
    let p = this.pai;
    while (p && !(p instanceof No2D)) p = p.pai;
    this._pai2 = p ?? null;
    super._entrarNa(arvore);
  }
}
