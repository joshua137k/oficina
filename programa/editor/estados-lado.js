// O lado direito do quadro de estados: os campos do estado, da passagem ou da camada, e os valores.
import { botao, el, menuDe } from "./base.js";
import { QUALQUER } from "./estados-grafo.js";

const FADE = 0.2;
/** Os do Personagem que não são números. */
const SIM_OU_NAO = new Set(["noChao", "trepa"]);
/** @typedef {"numero" | "sim" | "gatilho"} TipoDeValor */
const TIPOS_DE_VALOR = [
  ["numero", "Número"],
  ["sim", "Sim ou não"],
  ["gatilho", "Gatilho"],
];

/**
 * @typedef {object} Contexto
 * @property {object} grafo
 * @property {object} camada A que se vê.
 * @property {number} qualCamada
 * @property {string[]} animacoes As do alvo: um Modelo, um SpriteAnimado2D ou um Animador.
 * @property {Record<string, boolean>} repetem As que dizem elas próprias se repetem. As de um Modelo não dizem.
 * @property {string | null} alvo O tipo do que a árvore anima.
 * @property {string[]} ossos Os do modelo.
 * @property {Record<string, string>} doPersonagem Os valores que a árvore sabe sozinha.
 * @property {boolean} aProvar
 * @property {Record<string, number | boolean>} valores Os da experiência.
 * @property {object} mandar As ações do painel.
 */

/** @param {unknown} valor @returns {TipoDeValor} */
const tipoDoValor = (valor) => {
  if (valor === "gatilho") return "gatilho";
  return typeof valor === "boolean" ? "sim" : "numero";
};

/** @param {string} rotulo @param {...(Node | string | null | false)} campo */
const linha = (rotulo, ...campo) =>
  el("label.campo-estado", el("span", rotulo), el("div.valor", campo));

/**
 * @param {string} nome
 * @param {string | number} valor
 * @param {(valor: string) => void} mudar
 * @param {object} [mais]
 */
const texto = (nome, valor, mudar, mais = {}) =>
  el("input.campo", {
    value: valor,
    spellcheck: false,
    "aria-label": nome,
    onchange: (evento) => mudar(evento.target.value.trim()),
    ...mais,
  });

/**
 * @param {string} nome
 * @param {number} valor
 * @param {(valor: number) => void} mudar
 * @param {object} [mais]
 */
const numero = (nome, valor, mudar, mais = {}) =>
  texto(
    nome,
    valor,
    (escrito) => {
      const lido = Number(escrito.replace(",", "."));
      if (escrito !== "" && Number.isFinite(lido)) mudar(lido);
    },
    { class: "num", inputMode: "decimal", ...mais },
  );

/**
 * @param {string} nome
 * @param {string} valor
 * @param {[string, string][]} opcoes
 * @param {(valor: string) => void} mudar
 */
const escolha = (nome, valor, opcoes, mudar) =>
  el(
    "select.campo",
    { "aria-label": nome, onchange: (evento) => mudar(evento.target.value) },
    opcoes.map(([qual, dito]) => el("option", { value: qual, selected: qual === valor }, dito)),
  );

/** @param {string} nome @param {boolean} ligado @param {(ligado: boolean) => void} mudar */
const sim = (nome, ligado, mudar) =>
  el(
    "label.caixa-texto",
    el("input", {
      type: "checkbox",
      checked: ligado,
      onchange: (evento) => mudar(evento.target.checked),
    }),
    nome,
  );

/**
 * As opções, mais a que está escrita se já não existir.
 * @param {string[]} nomes
 * @param {string} [atual]
 * @returns {[string, string][]}
 */
function comAtual(nomes, atual) {
  const opcoes = nomes.map((nome) => [nome, nome]);
  if (atual && !nomes.includes(atual)) opcoes.unshift([atual, `${atual} (não existe)`]);
  if (!atual) opcoes.unshift(["", "Escolhe"]);
  return opcoes;
}

/**
 * Os valores do jogo e os que a árvore sabe sozinha, com o tipo.
 * @param {Contexto} contexto
 * @returns {[string, TipoDeValor][]}
 */
function todosOsValores({ grafo, doPersonagem }) {
  const seus = Object.entries(grafo.valores ?? {}).map(([nome, valor]) => [
    nome,
    tipoDoValor(valor),
  ]);
  const deCasa = Object.keys(doPersonagem)
    .filter((nome) => !(nome in (grafo.valores ?? {})))
    .map((nome) => [nome, SIM_OU_NAO.has(nome) ? "sim" : "numero"]);
  return [...seus, ...deCasa];
}
/** @param {Contexto} contexto @returns {string[]} */
const soNumeros = (contexto) =>
  todosOsValores(contexto)
    .filter(([, tipo]) => tipo === "numero")
    .map(([nome]) => nome);

/**
 * As animações de uma mistura e onde está cada uma.
 * @param {Contexto} contexto
 * @param {object} estado
 * @param {string} nome
 */
function camposDaMistura(contexto, estado, nome) {
  const { alvo, animacoes, mandar } = contexto;
  const noPlano = Array.isArray(estado.mistura);
  const mudar = (dito, fn) => mandar.mudar(dito, (_, camada) => fn(camada.estados[nome]));
  const valores = [estado.mistura].flat().map((valor, i) =>
    escolha(`Valor ${i + 1} da mistura`, valor, comAtual(soNumeros(contexto), valor), (novo) =>
      mudar("Valor da mistura", (dele) => {
        if (noPlano) dele.mistura[i] = novo;
        else dele.mistura = novo;
      }),
    ),
  );
  const pontos = estado.pontos.map((ponto, i) =>
    el(
      "li",
      escolha(`Animação ${i + 1}`, ponto.anim, comAtual(animacoes, ponto.anim), (anim) =>
        mudar("Animação da mistura", (dele) => (dele.pontos[i].anim = anim)),
      ),
      [ponto.em].flat().map((em, eixo) =>
        numero(`Onde está a animação ${i + 1}${noPlano ? `, valor ${eixo + 1}` : ""}`, em, (novo) =>
          mudar("Sítio na mistura", (dele) => {
            if (noPlano) dele.pontos[i].em[eixo] = novo;
            else dele.pontos[i].em = novo;
          }),
        ),
      ),
      botao("", () => mudar("Tirar da mistura", (dele) => dele.pontos.splice(i, 1)), {
        icone: "fechar",
        dica: `Tirar a animação ${i + 1}`,
        desligado: estado.pontos.length < 2,
      }),
    ),
  );
  const juntar = () =>
    mudar("Juntar à mistura", (dele) => {
      const maior = Math.max(...dele.pontos.map(({ em }) => [em].flat()[0]));
      dele.pontos.push({ em: noPlano ? [maior + 1, 0] : maior + 1, anim: animacoes[0] ?? "" });
    });
  return [
    linha(noPlano ? "Valores" : "Valor", valores),
    el("ul.pontos", pontos),
    botao("Animação", juntar, { icone: "mais", classe: "cheio" }),
    alvo === "SpriteAnimado2D" && el("p.fraco", "Um sprite mostra a animação que estiver mais perto."),
  ].filter(Boolean);
}

/** @param {Contexto} contexto @param {object} estado @param {string} nome */
function camposDaAnimacao({ animacoes, repetem, mandar }, estado, nome) {
  const mudar = (dito, fn) => mandar.mudar(dito, (_, camada) => fn(camada.estados[nome]));
  return [
    linha(
      "Animação",
      escolha("Animação", estado.anim ?? "", comAtual(animacoes, estado.anim), (anim) =>
        mudar("Animação do estado", (dele) => {
          dele.anim = anim;
          // cada animação sabe se repete: o que se tinha dito para a outra já não serve
          if (repetem[anim] === false) dele.ciclo = false;
          else if (anim in repetem) delete dele.ciclo;
        }),
      ),
    ),
    sim("Repete", estado.ciclo ?? repetem[estado.anim] ?? true, (repete) =>
      mudar("Repetir", (dele) => {
        if (!repete) dele.ciclo = false;
        else if (repetem[estado.anim] === false) dele.ciclo = true;
        else delete dele.ciclo;
      }),
    ),
  ];
}

const MODOS = [
  ["anim", "Uma animação"],
  ["linha", "Mistura por um valor"],
  ["plano", "Mistura por dois valores"],
];
const modoDe = ({ anim, mistura }) => {
  if (mistura) return Array.isArray(mistura) ? "plano" : "linha";
  return anim === undefined ? "vazio" : "anim";
};

/**
 * Um estado com outra forma, sem perder a animação nem o sítio.
 * @param {object} estado
 * @param {string} modo
 * @param {string[]} animacoes
 */
function comOModo({ anim, pontos, sitio }, modo, animacoes) {
  const primeira = anim ?? pontos?.[0]?.anim ?? animacoes[0] ?? "";
  const formas = {
    vazio: {},
    anim: { anim: primeira },
    linha: { mistura: "velocidade", pontos: [{ em: 0, anim: primeira }] },
    plano: { mistura: ["lado", "frente"], pontos: [{ em: [0, 0], anim: primeira }] },
  };
  return { ...formas[modo], ...(sitio && { sitio }) };
}

/** @param {Contexto} contexto @param {string} nome @returns {Node[]} */
export function camposDoEstado(contexto, nome) {
  const { camada, qualCamada, animacoes, mandar } = contexto;
  const estado = camada.estados[nome];
  const modo = modoDe(estado);
  const modos = qualCamada > 0 ? [["vazio", "Vazio: não mexe nada"], ...MODOS] : MODOS;
  const outros = Object.keys(camada.estados).filter((outro) => outro !== nome);
  const velocidade = (escrito) =>
    mandar.mudar("Velocidade do estado", (_, dela) => {
      const lido = Number(escrito.replace(",", "."));
      const nova = escrito === "" ? 1 : Number.isFinite(lido) ? lido : escrito;
      if (nova === 1) delete dela.estados[nome].velocidade;
      else dela.estados[nome].velocidade = nova;
    });
  return [
    linha(
      "Estado",
      texto("Nome do estado", nome, (novo) => mandar.nomeDoEstado(nome, novo)),
    ),
    linha(
      "Toca",
      escolha("O que toca", modo, modos, (novo) =>
        mandar.mudar("Tipo do estado", (_, dela) => {
          dela.estados[nome] = comOModo(dela.estados[nome], novo, animacoes);
        }),
      ),
    ),
    ...(modo === "anim" ? camposDaAnimacao(contexto, estado, nome) : []),
    ...(estado.mistura ? camposDaMistura(contexto, estado, nome) : []),
    modo !== "vazio" &&
      linha(
        "Velocidade",
        texto("Velocidade", estado.velocidade ?? 1, velocidade, {
          title: "1 é a normal. Também pode ser o nome de um valor",
        }),
      ),
    el(
      "div.valor",
      botao(
        "Passagem para",
        (evento) =>
          menuDe(
            evento.currentTarget,
            outros.map((outro) => ({ texto: outro, fn: () => mandar.ligar(nome, outro) })),
          ),
        { icone: "sinal", classe: "cheio", desligado: !outros.length },
      ),
      botao("Começa aqui", () => mandar.comecar(nome), {
        classe: "cheio",
        desligado: camada.inicial === nome,
      }),
      botao("", () => mandar.tirarEstado(nome), {
        icone: "fechar",
        dica: "Apagar este estado (Delete)",
        desligado: !outros.length,
      }),
    ),
  ].filter(Boolean);
}

/** @param {Contexto} contexto @param {number} qual @returns {Node[]} */
export function camposDaPassagem(contexto, qual) {
  const { camada, mandar } = contexto;
  const passagem = camada.passagens[qual];
  const { de, para, quando = "", noFim = false, fade = FADE } = passagem;
  const mudar = (dito, fn) => mandar.mudar(dito, (_, dela) => fn(dela.passagens[qual]));
  const condicao = (escrito) =>
    mudar("Condição", (dela) => {
      if (escrito) dela.quando = escrito;
      else delete dela.quando;
    });
  const valores = todosOsValores(contexto).map(([nome]) => nome);
  const andar = (quanto) => mandar.ordemDaPassagem(qual, qual + quanto);
  return [
    el("strong", `${de === QUALQUER ? "Qualquer estado" : de} → ${para}`),
    linha("Quando", texto("Quando", quando, condicao, { placeholder: "velocidade > 3 e noChao" })),
    el("p.fraco", `Valores: ${valores.join(", ")}. Junta com e, ou, nao.`),
    sim("Só quando a animação acaba", noFim, (ligado) =>
      mudar("Esperar pelo fim", (dela) => {
        if (ligado) dela.noFim = true;
        else delete dela.noFim;
      }),
    ),
    linha(
      "Mistura (s)",
      numero("Segundos de mistura", fade, (novo) =>
        mudar("Tempo da passagem", (dela) => (dela.fade = Math.max(0, novo))),
      ),
    ),
    el(
      "div.valor",
      botao("Ver antes", () => andar(-1), {
        classe: "cheio",
        dica: "Se duas passagens servem, faz-se a que se vê primeiro",
        desligado: qual === 0,
      }),
      botao("Ver depois", () => andar(1), {
        classe: "cheio",
        desligado: qual === camada.passagens.length - 1,
      }),
      botao("", () => mandar.tirarPassagem(qual), {
        icone: "fechar",
        dica: "Apagar esta passagem (Delete)",
      }),
    ),
  ];
}

/**
 * Mexer num valor enquanto se experimenta.
 * @param {Contexto} contexto
 * @param {string} nome
 * @param {"numero" | "sim" | "gatilho"} tipo
 */
function controloDe({ valores, mandar }, nome, tipo) {
  if (tipo === "gatilho")
    return botao("Ligar", () => mandar.provar(nome, true), { classe: "cheio" });
  if (tipo === "sim") return sim("sim", !!valores[nome], (ligado) => mandar.provar(nome, ligado));
  const dito = el("span.fraco", String(valores[nome] ?? 0));
  const cursor = el("input", {
    type: "range",
    min: /^(frente|lado|sobe)$/.test(nome) ? -8 : 0,
    max: 8,
    step: 0.1,
    value: valores[nome] ?? 0,
    "aria-label": nome,
    oninput: () => {
      dito.textContent = cursor.value;
      mandar.provar(nome, Number(cursor.value));
    },
  });
  return [cursor, dito];
}

const COMECO = { numero: 0, sim: false, gatilho: "gatilho" };

/**
 * Um valor do jogo: nome, tipo e com quanto começa.
 * @param {Contexto} contexto
 * @param {string} nome
 * @param {number | boolean | "gatilho"} valor
 */
function linhaDoValor({ mandar }, nome, valor) {
  const tipo = tipoDoValor(valor);
  const mudar = (novo) => mandar.mudar("Valor", (grafo) => (grafo.valores[nome] = novo));
  return el(
    "li",
    texto(`Nome do valor ${nome}`, nome, (novo) => mandar.nomeDoValor(nome, novo)),
    escolha(`Tipo de ${nome}`, tipo, TIPOS_DE_VALOR, (novo) => mudar(COMECO[novo])),
    tipo === "numero" && numero(`Começo de ${nome}`, valor, mudar),
    tipo === "sim" && sim("sim", valor, mudar),
    botao("", () => mandar.tirarValor(nome), { icone: "fechar", dica: `Tirar o valor ${nome}` }),
  );
}

/** Os valores do jogo. A experimentar, mexem o boneco. @param {Contexto} contexto @returns {Node[]} */
export function camposDosValores(contexto) {
  const { grafo, doPersonagem, aProvar, mandar } = contexto;
  const seus = Object.entries(grafo.valores ?? {});
  if (aProvar)
    return todosOsValores(contexto).map(([nome, tipo]) =>
      el("div.campo-estado", el("span", nome), el("div.valor", controloDe(contexto, nome, tipo))),
    );
  return [
    el("strong", "Valores"),
    el(
      "ul.pontos",
      seus.map(([nome, valor]) => linhaDoValor(contexto, nome, valor)),
    ),
    botao("Valor", mandar.juntarValor, { icone: "mais", classe: "cheio" }),
    el(
      "p.fraco",
      'O guião muda-os com por("armado", true) e ligar("atacar"). Dentro de um Personagem já há: ',
      Object.entries(doPersonagem).map(([nome, dito], i) => [
        i ? ", " : "",
        el("span", { title: dito }, nome),
      ]),
      ".",
    ),
  ];
}

/** Os ossos de uma camada que não é a primeira. @param {Contexto} contexto @returns {Node[]} */
export function camposDaCamada({ camada, ossos, mandar }) {
  const juntar = (evento) =>
    menuDe(
      evento.currentTarget,
      ossos
        .filter((osso) => !camada.ossos.includes(osso))
        .map((osso) => ({
          texto: osso,
          fn: () => mandar.mudar("Osso da camada", (_, dela) => dela.ossos.push(osso)),
        })),
    );
  return [
    el("strong", `Ossos de «${camada.nome}»`),
    el(
      "ul.pontos",
      camada.ossos.map((osso, i) =>
        el(
          "li",
          el("span.cresce", ossos.includes(osso) ? osso : `${osso} (o modelo não tem)`),
          botao("", () => mandar.mudar("Osso da camada", (_, dela) => dela.ossos.splice(i, 1)), {
            icone: "fechar",
            dica: `Tirar ${osso}`,
            desligado: camada.ossos.length < 2,
          }),
        ),
      ),
    ),
    botao("Osso", juntar, { icone: "mais", classe: "cheio", desligado: !ossos.length }),
    el("p.fraco", "Mexe estes ossos e os que estão presos a eles."),
  ];
}
