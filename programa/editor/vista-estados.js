// Experimentar uma árvore de animação na vista, sem correr o jogo: os valores vêm do painel e o boneco responde.

/**
 * @typedef {object} Prova
 * @property {number} id O nó ArvoreDeAnimacao.
 * @property {Record<string, number | boolean>} valores Os que o painel mudou.
 * @property {object | null} dos Os valores do nó onde já foram postos: um nó refeito perde-os.
 * @property {string} dito Os estados que o painel já sabe.
 */

/**
 * @param {object} saber
 * @param {(id: number) => object | undefined} saber.obter O nó da cena com este número.
 * @param {(no: object) => void} saber.refazerModelo Volta a montar o nó, como a cena o tem.
 * @param {(onde: (string | null)[] | null) => void} saber.avisar Os estados de agora, por camada. null: acabou.
 */
export function provaDeEstados({ obter, refazerModelo, avisar }) {
  /** @type {Prova | null} */
  let prova = null;

  /**
   * Os nós que as pistas «clip» de um Animador puseram a tocar.
   * @param {object} animador
   * @returns {Set<object>}
   */
  function tocadosPor(animador) {
    const pistas = Object.values(animador.animacoes).flatMap((animacao) => animacao.pistas ?? []);
    const clips = pistas.filter(({ tipo }) => tipo === "clip");
    return new Set(clips.map(({ no }) => animador.obter(no)).filter(Boolean));
  }

  /** O alvo volta a ser o que a cena diz. @param {object} alvo Um Modelo, um SpriteAnimado2D ou um Animador. */
  function repor(alvo) {
    if (!alvo.reporRepouso) return refazerModelo(alvo);
    alvo.reporRepouso();
    tocadosPor(alvo).forEach(refazerModelo);
  }

  function parar() {
    if (!prova) return;
    const no = obter(prova.id);
    prova = null;
    const alvo = no?._comecada ? no._dono : null;
    no?._largar();
    if (alvo?.arvore) repor(alvo);
    avisar(null);
  }

  /** @param {number} id */
  function comecar(id) {
    parar();
    prova = { id, valores: { noChao: true }, dos: null, dito: "" };
  }

  /** @param {string} nome @param {number | boolean} valor */
  function porValor(nome, valor) {
    const no = prova && obter(prova.id);
    if (!no?.tem(nome)) return;
    no.por(nome, valor);
    // um gatilho gasta-se: não se volta a pôr
    if (!no._valores.gatilhos.has(nome)) prova.valores[nome] = valor;
  }

  /** @param {number} dt */
  function passar(dt) {
    if (!prova) return;
    const no = obter(prova.id);
    if (!no) return parar();
    if (no._valores !== prova.dos) {
      prova.dos = no._valores;
      Object.entries(prova.valores).forEach(([nome, valor]) => porValor(nome, valor));
    }
    const animador = no._comecada && no._dono.reporRepouso ? no._dono : null;
    if (animador?.aTocar) animador._avancar(dt); // no editor os animadores não andam sozinhos
    no.passar(dt, { lerPersonagem: false });
    const onde = no.estados;
    const dito = JSON.stringify(onde);
    if (dito === prova.dito) return;
    prova.dito = dito;
    avisar(onde);
  }

  /** @param {string} estado @param {string} camada */
  function ir(estado, camada) {
    if (prova) obter(prova.id)?.ir(estado, { camada });
  }

  /**
   * A cena mudou durante a experiência. O valor novo é o que fica quando ela acabar.
   * @param {object} no
   * @param {string} prop
   * @param {unknown} valor
   */
  function mudouNaCena(no, prop, valor) {
    const arvore = prova && obter(prova.id);
    if (arvore?._comecada) arvore._dono.acertarRepouso?.(no, prop, valor);
  }

  return { comecar, parar, porValor, passar, ir, mudouNaCena };
}
