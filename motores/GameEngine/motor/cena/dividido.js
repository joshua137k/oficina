// O ecrã dividido numa cena: cada Camara com um «jogador» fica com a sua parte do ecrã, e cada
// Camara com um «canto» fica por cima, em pequeno (um mapa, um retrovisor).
import { olhoPerto, repartir } from "../r3d/vistas.js";

/** @typedef {import("../r3d/vistas.js").Olho} Olho */
/** @typedef {import("../r3d/vistas.js").Lugar} Lugar */

/** Onde uma Camara pequena pode ficar. */
export const CANTOS = [
  "nenhum",
  "em cima à esquerda",
  "em cima à direita",
  "em baixo à esquerda",
  "em baixo à direita",
];

/**
 * O lugar de uma Camara num canto, em partes do ecrã (de 0 a 1).
 * @param {{ canto: string, tamanhoNoCanto: number, formato: number, margem: number }} no
 * @param {Lugar} parte Onde ela cabe: o ecrã todo, ou a parte do jogador dela. Em píxeis.
 * @param {number} largura Do ecrã, em píxeis.
 * @param {number} altura
 * @returns {Lugar}
 */
export function lugarNoCanto(no, parte, largura, altura) {
  const margem = (no.margem / 100) * parte.altura;
  const alto = Math.min((no.tamanhoNoCanto / 100) * parte.altura, parte.altura - margem * 2);
  const largo = Math.min(alto * no.formato, parte.largura - margem * 2);
  const x = no.canto.endsWith("direita") ? parte.largura - margem - largo : margem;
  const y = no.canto.startsWith("em baixo") ? parte.altura - margem - alto : margem;
  return {
    x: (parte.x + x) / largura,
    y: (parte.y + y) / altura,
    largura: largo / largura,
    altura: alto / altura,
  };
}

/** Diz a cada nó que câmara é a dele. Há um por árvore de cenas. */
export class EcraDividido {
  /** @param {object} arvore A ArvoreDeCenas. */
  constructor(arvore) {
    /** @type {object} */
    this.arvore = arvore;
    /** @type {object[]} As câmaras que dividem o ecrã agora, por ordem. Vazia: um ecrã só. */
    this.camaras = [];
    /** @type {object[]} As câmaras que estão num canto, por cima das outras. */
    this.cantos = [];
    /** @type {Map<object, Olho>} */
    this.olhos = new Map();
    /** @type {HTMLElement[]} A camada de letreiros de cada jogador. */
    this.camadas = [];
    /** @type {string} Para que ecrã as camadas foram arrumadas. */
    this.desenhoDasCamadas = "";
  }

  get render() {
    return this.arvore.jogo?.render;
  }

  /** Vê quem está a jogar e reparte o ecrã. Corre antes de os nós se desenharem. */
  acertar() {
    const { arvore, render } = this;
    if (arvore.editor || !render?.canvas || !("vistas" in render)) return;
    const porJogador = new Map();
    const ativas = [...(arvore._grupos.get("_camaras") ?? [])].filter((no) => no.ativa);
    for (const no of ativas) if (no.jogador > 0 && !no.noCanto) porJogador.set(no.jogador, no);
    const todas = [...porJogador.values()].sort((uma, outra) => uma.jogador - outra.jogador);
    // a câmara principal era de um jogador que saiu: fica a do primeiro que ainda cá está
    const saiu = !arvore.camara || (arvore.camara.jogador > 0 && !todas.includes(arvore.camara));
    if (saiu && todas.length) arvore.camara = todas[0];
    // uma câmara sem jogador (a de uma cena de vídeo) fica com o ecrã todo
    const divide = todas.length > 1 && todas.includes(arvore.camara);
    // o mapa de um jogador só se vê enquanto ele joga
    const aJogar = (no) => !no.jogador || porJogador.has(no.jogador);
    // sem nenhum nó Camara a mandar, por baixo do canto fica a câmara que o guião move (render.camara)
    this.mudar(divide ? todas : [], ativas.filter((no) => no.noCanto && aJogar(no)));
    if (divide) render.arrumarVistas = todas[0].arrumar;
    this.arrumarCantos();
    this.arrumarCamadas();
  }

  /**
   * @param {object[]} camaras As que dividem o ecrã.
   * @param {object[]} [cantos] As que ficam por cima.
   */
  mudar(camaras, cantos = []) {
    const { render } = this;
    const todas = [...camaras, ...cantos];
    const antes = [...this.camaras, ...this.cantos];
    const iguais =
      camaras.length === this.camaras.length &&
      todas.length === antes.length &&
      todas.every((no, i) => no === antes[i]);
    // sem câmaras a mais não se mexe em render.vistas: pode ser o guião a usá-las
    if (iguais && (!todas.length || render.vistas)) return;
    this.camaras = camaras;
    this.cantos = cantos;
    this.olhos.clear();
    todas.forEach((no, i) => {
      const { pos, alvo } = render.camara;
      const principal = !i && camaras.length;
      const copia = { ...render.camara, pos: [...pos], alvo: [...alvo] };
      this.olhos.set(no, principal ? render.camara : copia);
    });
    const olhos = todas.map((no) => this.olhos.get(no));
    // sem ecrã dividido, por baixo dos cantos está a câmara do jogo
    if (cantos.length && !camaras.length) olhos.unshift(render.camara);
    render.vistas = olhos.length
      ? olhos.map((olho) => ({ camara: olho, antes: () => this.levarCeu(olho) }))
      : null;
  }

  /** Diz a cada canto onde fica. O ecrã e as propriedades da Camara podem ter mudado. */
  arrumarCantos() {
    const { render, camaras, cantos } = this;
    if (!cantos.length) return;
    const { width, height } = render.canvas;
    const lugares = repartir(camaras.length, width, height, render.arrumarVistas);
    const primeiro = render.vistas.length - cantos.length;
    cantos.forEach((no, i) => {
      const doJogador = camaras.findIndex(({ jogador }) => jogador === no.jogador);
      const parte = lugares[doJogador] ?? { x: 0, y: 0, largura: width, altura: height };
      const vista = render.vistas[primeiro + i];
      vista.lugar = lugarNoCanto(no, parte, width, height);
      vista.aCada = no.aCada;
    });
  }

  /**
   * O céu anda com a câmara: antes de cada parte, vai para a dela.
   * @param {Olho} olho
   */
  levarCeu(olho) {
    for (const ceu of this.arvore._grupos.get("_ceus") ?? []) ceu.irCom(olho);
  }

  /**
   * Onde esta Camara escreve o que vê, ou null se não está no ecrã.
   * @param {object} no
   * @returns {Olho | null}
   */
  olhoDe(no) {
    const olho = this.olhos.get(no) ?? null;
    if (olho || this.camaras.length) return olho;
    return this.arvore.camara === no ? this.render.camara : null;
  }

  /**
   * A câmara por onde este jogador vê o jogo.
   * @param {number} jogador
   * @returns {Olho}
   */
  olhoDoJogador(jogador) {
    const no = this.camaras.find((camara) => camara.jogador === jogador);
    return this.olhos.get(no) ?? this.render.camara;
  }

  /**
   * Um ponto do mundo, visto da câmara mais perto e posto à volta da primeira. É assim que se ouve:
   * o som só tem um par de ouvidos, e cada jogador tem de ouvir o que está ao pé dele.
   * @param {number[]} ponto
   * @returns {number[]}
   */
  ondeSeOuve(ponto) {
    if (!this.camaras.length) return ponto;
    const olhos = this.camaras.map((no) => this.olhos.get(no));
    const perto = olhoPerto(
      olhos.map((olho) => olho.pos),
      ...ponto,
    );
    const dele = olhos.find((olho) => olho.pos === perto);
    if (dele === olhos[0]) return ponto;
    const volta = rumo(olhos[0]) - rumo(dele);
    const [x, y, z] = ponto.map((valor, eixo) => valor - perto[eixo]);
    const { pos } = olhos[0];
    return [
      pos[0] + x * Math.cos(volta) + z * Math.sin(volta),
      pos[1] + y,
      pos[2] - x * Math.sin(volta) + z * Math.cos(volta),
    ];
  }

  /**
   * A camada de letreiros de um jogador, por cima da parte dele.
   * @param {number} jogador
   * @returns {HTMLElement}
   */
  camada(jogador) {
    if (!this.camadas[jogador]) {
      const camada = document.createElement("div");
      camada.className = "motor-letreiros-jogador";
      camada.style.cssText = "position:absolute;overflow:hidden;pointer-events:none";
      this.arvore.camadaUi().appendChild(camada);
      this.camadas[jogador] = camada;
      this.desenhoDasCamadas = "";
    }
    this.arrumarCamadas();
    return this.camadas[jogador];
  }

  /** Põe cada camada por cima da parte do seu jogador. Quem não joga não tem letreiros. */
  arrumarCamadas() {
    if (!this.camadas.length) return;
    const { clientWidth, clientHeight } = this.render.canvas;
    const { arrumarVistas } = this.render;
    const jogadores = this.camaras.map((no) => no.jogador);
    const desenho = [clientWidth, clientHeight, arrumarVistas, ...jogadores].join();
    if (desenho === this.desenhoDasCamadas) return;
    this.desenhoDasCamadas = desenho;
    const lugares = repartir(jogadores.length, clientWidth, clientHeight, arrumarVistas);
    this.camadas.forEach((camada, jogador) => {
      const qual = jogadores.indexOf(jogador);
      const lugar = lugares[Math.max(0, qual)];
      camada.style.display = qual >= 0 || (!jogadores.length && jogador === 1) ? "" : "none";
      camada.style.left = `${lugar.x}px`;
      camada.style.top = `${lugar.y}px`;
      camada.style.width = `${lugar.largura}px`;
      camada.style.height = `${lugar.altura}px`;
    });
  }
}

/**
 * Para onde uma câmara olha, em radianos à volta do eixo de cima.
 * @param {Olho} olho
 * @returns {number}
 */
function rumo({ pos, alvo }) {
  return Math.atan2(alvo[0] - pos[0], alvo[2] - pos[2]);
}
