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
 * @param {(no: object) => void} saber.refazerModelo
 * @param {(onde: (string | null)[] | null) => void} saber.avisar Os estados de agora, por camada. null: acabou.
 */
export function provaDeEstados({ obter, refazerModelo, avisar }) {
  /** @type {Prova | null} */
  let prova = null;

  function parar() {
    if (!prova) return;
    const no = obter(prova.id);
    prova = null;
    const modelo = no?.alvo;
    no?._largar();
    if (modelo?.modelo) refazerModelo(modelo);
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

  return { comecar, parar, porValor, passar, ir };
}
