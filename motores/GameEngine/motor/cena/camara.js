// Camara: por onde se vê o jogo. Fica parada, segue um nó, divide o ecrã ou fica num canto.
import { No3D, P } from "./no3d.js";
import { ARRUMACOES } from "../r3d/vistas.js";
import { raioDaCamara, tocarNoPlanoY } from "../r3d/raio-do-ecra.js";
import { CANTOS } from "./dividido.js";
import { FocoDaCamara, PROPS_DO_FOCO } from "./foco-da-camara.js";

const NO_CANTO = { menos: { canto: ["nenhum"] } };

/**
 * @param {string} texto Nomes separados por vírgulas.
 * @returns {string[]}
 */
export const lerGrupos = (texto) =>
  texto
    .split(",")
    .map((nome) => nome.trim())
    .filter(Boolean);

export class Camara extends No3D {
  static descricao = "O ponto de vista do jogo. Olha para a frente do nó (-Z), ou segue outro nó.";
  static props = {
    ativa: P.sim(true, { grupo: "Câmara" }),
    fov: P.numero(55, {
      grupo: "Câmara",
      min: 5,
      max: 150,
      passo: 1,
      unidade: "°",
      rotulo: "Abertura",
    }),
    perto: P.numero(0.1, { grupo: "Câmara", min: 0.01, max: 10, passo: 0.01, unidade: "m" }),
    longe: P.numero(300, { grupo: "Câmara", min: 1, max: 10000, passo: 10, unidade: "m" }),
    ortografica: P.numero(0, {
      grupo: "Câmara",
      min: 0,
      max: 500,
      unidade: "m",
      rotulo: "Sem perspetiva",
      dica: "Altura visível em metros. 0 usa perspetiva.",
    }),
    naoVe: P.texto("", {
      grupo: "Câmara",
      rotulo: "Não vê",
      dica: "Grupos visuais que esta câmara não mostra, separados por vírgulas: telhados, marcas do mapa.",
    }),
    jogador: P.inteiro(0, {
      grupo: "Ecrã dividido",
      min: 0,
      max: 4,
      dica: "0: o ecrã todo. Com duas ou mais câmaras de 1 a 4, cada uma fica com a sua parte do ecrã.",
    }),
    arrumar: P.opcao("auto", ARRUMACOES, {
      grupo: "Ecrã dividido",
      rotulo: "Com dois jogadores",
      dica: "«auto»: lado a lado num ecrã deitado. Com três ou quatro são sempre quatro cantos.",
      so: { jogador: [1] },
    }),
    canto: P.opcao("nenhum", CANTOS, {
      grupo: "Num canto",
      dica: "Mostra o que esta câmara vê em pequeno, por cima do jogo: um mapa visto de cima, um retrovisor. Com «jogador», fica na parte dele.",
    }),
    tamanhoNoCanto: P.numero(28, {
      grupo: "Num canto",
      min: 5,
      max: 100,
      passo: 1,
      unidade: "%",
      rotulo: "Altura no ecrã",
      ...NO_CANTO,
    }),
    formato: P.numero(1, {
      grupo: "Num canto",
      min: 0.2,
      max: 6,
      passo: 0.1,
      rotulo: "Largura por altura",
      dica: "1 é um quadrado. 3 é uma faixa deitada, como um retrovisor.",
      ...NO_CANTO,
    }),
    margem: P.numero(3, {
      grupo: "Num canto",
      min: 0,
      max: 40,
      passo: 0.5,
      unidade: "%",
      ...NO_CANTO,
    }),
    aCada: P.inteiro(2, {
      grupo: "Num canto",
      min: 1,
      max: 60,
      rotulo: "Desenhar a cada",
      unidade: "fotogramas",
      dica: "Desenha a cena outra vez. Com 2 ou mais, custa menos: entretanto fica a imagem anterior.",
      ...NO_CANTO,
    }),
    seguir: P.no({ grupo: "Seguir", rotulo: "Nó a seguir" }),
    seguirTambem: P.no({
      grupo: "Seguir",
      rotulo: "E também",
      dica: "Um segundo jogador: a câmara fica no meio dos dois e afasta-se com eles.",
    }),
    distancia: P.numero(9, { grupo: "Seguir", min: 0, max: 200, unidade: "m" }),
    altura: P.numero(1, {
      grupo: "Seguir",
      min: -20,
      max: 50,
      unidade: "m",
      rotulo: "Altura do alvo",
    }),
    inclinacao: P.numero(32, {
      grupo: "Seguir",
      min: -89,
      max: 89,
      passo: 1,
      unidade: "°",
      rotulo: "Inclinação",
    }),
    suavidade: P.numero(8, {
      grupo: "Seguir",
      min: 0.5,
      max: 60,
      passo: 0.5,
      dica: "Maior segue mais de perto.",
    }),
    orbitar: P.sim(true, { grupo: "Seguir", rotulo: "Rodar com o rato ou o dedo" }),
    paredes: P.sim(false, {
      grupo: "Seguir",
      rotulo: "Chegar-se nas paredes",
      dica: "Se uma colisão tapar o nó seguido, a câmara vem para a frente dela.",
    }),
    ...PROPS_DO_FOCO,
  };
  construir() {
    this._alvo = null;
    this._jaOlhou = false;
    this._foco = new FocoDaCamara();
    this.volta = this.rot[1];
    this.subida = this.inclinacao;
    if (!this.editor) this.arvore._porNoGrupo("_camaras", this);
    if (!this.editor && this.ativa && !this.noCanto) this.usar();
  }
  /** Está em pequeno, por cima das outras? */
  get noCanto() {
    return this.canto !== "nenhum";
  }
  desconstruir() {
    this.arvore?._tirarDoGrupo("_camaras", this);
    if (this.arvore?.camara === this) {
      this.arvore.camara = null;
      this.jogo.render.camara.foco = null; // quem vier a seguir pode não ser uma Camara
    }
  }
  _mudarLeve(nome) {
    return nome !== "ativa" && nome !== "inclinacao" && nome !== "jogador" && nome !== "canto";
  } // o resto é lido a cada fotograma
  /** Passa a ser esta a câmara do jogo. */
  usar() {
    this.arvore.camara = this;
    return this;
  }
  /** @returns {string[]} Os grupos visuais que esta câmara não mostra. */
  get gruposQueNaoVe() {
    if (this._naoVeDe !== this.naoVe) {
      this._naoVeDe = this.naoVe;
      this._gruposQueNaoVe = lerGrupos(this.naoVe);
    }
    return this._gruposQueNaoVe;
  }
  aplicar(c, m = this._m) {
    c.naoVe = this.gruposQueNaoVe;
    c.fov = this.fov;
    c.perto = this.perto;
    c.longe = this.longe;
    c.ortografica = this.ortografica || null;
    c.pos[0] = m[12];
    c.pos[1] = m[13];
    c.pos[2] = m[14];
    const f = this.frente;
    c.alvo = [m[12] + f[0], m[13] + f[1], m[14] + f[2]];
  }
  desenhar(dt) {
    // uma Arvore simples, sem cenas, não divide o ecrã
    const dividido = this.arvore.dividido;
    const c = this.editor
      ? null
      : dividido
        ? dividido.olhoDe(this)
        : this.arvore.camara === this
          ? this.jogo.render.camara
          : null;
    if (!c) return;
    this._jaOlhou = true;
    const a = this.seguir ? this.obter(this.seguir) : null;
    if (a) this._seguirNo(a, c, dt, dividido);
    else this.aplicar(c);
    this.focar(c, dt);
  }
  /**
   * O raio que sai desta câmara por um ponto do ecrã: serve para fisica.raio(). Funciona com e sem perspetiva.
   * @param {number} x Em píxeis, como em this.input.rato.x.
   * @param {number} y Em píxeis, como em this.input.rato.y.
   * @returns {{ origem: number[], direcao: number[] }}
   */
  ecraParaRaio(x, y) {
    const { render } = this.jogo;
    const noEcra = this._jaOlhou ? this._olhoNoEcra() : null;
    const vista = noEcra ? (render.vistas ?? []).findIndex(({ camara }) => camara === noEcra) : 0;
    const olho = noEcra ?? { pos: [0, 0, 0] };
    if (!noEcra) this.aplicar(olho, this.matriz);
    return raioDaCamara(olho, render.lugarDaVista(Math.max(0, vista)), x, y);
  }
  /**
   * Onde um ponto do ecrã toca num plano deitado: o chão de um tabuleiro, de uma cidade, de um jogo de estratégia.
   * @param {number} x Em píxeis, como em this.input.rato.x.
   * @param {number} y Em píxeis, como em this.input.rato.y.
   * @param {number} [altura] O y do plano, em metros.
   * @returns {number[] | null} [x, y, z] no mundo, ou null se esse ponto do ecrã não aponta para o plano.
   */
  ecraParaPlanoY(x, y, altura = 0) {
    return tocarNoPlanoY(this.ecraParaRaio(x, y), altura);
  }
  /** @returns {object | null} O olho por onde esta câmara se está a ver agora, ou null se não está no ecrã. */
  _olhoNoEcra() {
    const { dividido } = this.arvore;
    if (dividido) return dividido.olhoDe(this);
    return this.arvore.camara === this ? this.jogo.render.camara : null;
  }
  /**
   * Escreve num olho, que já está no sítio, o que o desfoque desta câmara pede.
   * @param {object} olho
   * @param {number} [dt] Segundos desde a última vez. Infinity: foca logo.
   */
  focar(olho, dt = Infinity) {
    this._foco.aplicar(this, olho, dt);
  }
  /**
   * Põe o olho atrás do nó seguido.
   * @param {No3D} a
   * @param {object} c O olho.
   * @param {number} dt
   * @param {object | null} dividido
   */
  _seguirNo(a, c, dt, dividido) {
    const inp = this.jogo.input;
    const render = this.jogo.render;
    const partes = dividido?.camaras ?? [];
    const meu = partes.indexOf(this);
    if (this.orbitar && !this.noCanto && !inp.bloqueado && !this.arvore.maoOcupada) {
      // o rato arrastado, ou o dedo que não está na alavanca
      const p = partes.length
        ? [...inp.ponteiros.values()].find((q) => render.vistaEm(q.x, q.y) === meu)
        : inp.ponteiros.values().next().value;
      if (p && this._dedo) {
        this.volta -= (p.x - this._dedo[0]) * 0.3;
        this.subida = Math.max(-10, Math.min(85, this.subida + (p.y - this._dedo[1]) * 0.25));
      }
      this._dedo = p ? [p.x, p.y] : null;
      const comando = this.jogador > 1 && partes.length ? inp.jogador(this.jogador) : inp;
      if (comando.olharX) this.volta -= comando.olharX * dt * 140;
    }
    a._colocar();
    const b = this.seguirTambem ? this.obter(this.seguirTambem) : null;
    b?._colocar();
    const m = b ? a.mundo.map((v, i) => (v + b.mundo[i]) / 2) : a.mundo;
    const longe = b ? Math.hypot(...a.mundo.map((v, i) => v - b.mundo[i])) : 0;
    this._afasta =
      (this._afasta ?? longe) + (longe - (this._afasta ?? longe)) * (1 - Math.exp(-dt * 3));
    const [x, y, z] = m;
    const alvo = (this._alvo ??= [x, y + this.altura, z]);
    const k = 1 - Math.exp(-dt * this.suavidade);
    alvo[0] += (x - alvo[0]) * k;
    alvo[1] += (y + this.altura - alvo[1]) * k;
    alvo[2] += (z - alvo[2]) * k;
    const v = (this.volta * Math.PI) / 180;
    const s = (this.subida * Math.PI) / 180;
    const d = this.distancia + (b ? this._afasta * 0.9 : 0);
    let px = alvo[0] + Math.sin(v) * Math.cos(s) * d;
    let py = alvo[1] + Math.sin(s) * d;
    let pz = alvo[2] + Math.cos(v) * Math.cos(s) * d;
    // uma parede no caminho: a câmara fica à frente dela
    if (this.paredes && this.jogo.fisica && d > 0) {
      const f = this._distanciaLivre(alvo, [px, py, pz], d, a.corpo ?? null, dt) / d;
      px = alvo[0] + (px - alvo[0]) * f;
      py = alvo[1] + (py - alvo[1]) * f;
      pz = alvo[2] + (pz - alvo[2]) * f;
    }
    // não atravessa o terreno
    for (const t of this.arvore.grupo("_terreno")) py = Math.max(py, t.alturaEm(px, pz) + 0.4);
    c.naoVe = this.gruposQueNaoVe;
    c.fov = this.fov;
    c.perto = this.perto;
    c.longe = this.longe;
    c.ortografica = this.ortografica || null;
    c.pos[0] = px;
    c.pos[1] = py;
    c.pos[2] = pz;
    c.alvo = [...alvo];
  }
  /**
   * A que distância do alvo a câmara pode ficar sem uma parede pelo meio.
   * @param {number[]} alvo O ponto para onde olha.
   * @param {number[]} olho Onde a câmara ficaria sem paredes.
   * @param {number} d A distância do alvo ao olho, maior que zero.
   * @param {object | null} corpo O corpo do nó seguido: o raio não lhe acerta.
   * @param {number} dt Segundos desde a última vez.
   * @returns {number} Metros.
   */
  _distanciaLivre(alvo, olho, d, corpo, dt) {
    const direcao = [olho[0] - alvo[0], olho[1] - alvo[1], olho[2] - alvo[2]];
    const toque = this.jogo.fisica.raio(alvo, direcao, d, corpo);
    const quer = toque ? Math.max(0.5, toque.distancia - 0.25) : d;
    // na primeira conta ainda não há distância anterior
    const antes = this._d ?? d;
    // chega-se logo, afasta-se devagar
    if (quer < antes) this._d = quer;
    else this._d = antes + (quer - antes) * (1 - Math.exp(-dt * 4));
    return this._d;
  }
}
