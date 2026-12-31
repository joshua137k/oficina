// O painel da ArvoreDeAnimacao, por baixo da vista: o quadro dos estados, os campos ao lado e a experiência no boneco.
import { avisar, botao, el, icone, lembrar, menuDe, perguntar, puxador, tenta } from "./base.js";
import {
  QUALQUER,
  grafoNovo,
  juntarCamada,
  juntarEstado,
  mudarNomeDoEstado,
  mudarNomeDoValor,
  nomeLivre,
  tirarEstado,
} from "./estados-grafo.js";
import {
  camposDaCamada,
  camposDaPassagem,
  camposDoEstado,
  camposDosValores,
} from "./estados-lado.js";
import { NOME_DO_ALVO, alvoDaArvore, passoDoPersonagem, repeticoesDe } from "./estados-modelo.js";
import { quadroDosEstados } from "./estados-quadro.js";
import { E, doc, infoDe, quando, valorDe } from "./estado.js";

const ALTURA = 300;
const MENOR = 180;
const TIPO = "ArvoreDeAnimacao";
/** O que serve de nome a um valor: tem de caber numa condição. */
const NOME_DE_VALOR = /^[\p{L}_][\p{L}\p{N}_]*$/u;
const PALAVRAS = new Set(["e", "ou", "nao", "não", "sim", "true", "false"]);

export function painelEstados(acoes) {
  const painel = {
    /** @type {number | null} O nó que se vê. */
    id: null,
    qualCamada: 0,
    /** @type {import("./estados-quadro.js").Escolha} */
    escolha: null,
    /** @type {string | null} De onde vêm as animações: o .glb, ou a lista que está na cena. null: por ler. */
    fonte: null,
    /** @type {"Modelo" | "SpriteAnimado2D" | "Animador" | null} O que a árvore anima. */
    alvo: null,
    /** @type {string[]} */
    animacoes: [],
    /** @type {Record<string, boolean>} As que já dizem se repetem: as de um sprite e as de um Animador. */
    repetem: {},
    /** @type {string[]} */
    ossos: [],
    /** @type {Record<string, string>} */
    doPersonagem: {},
    aProvar: false,
    /** @type {Record<string, number | boolean>} */
    valores: {},
    /** @type {(string | null)[]} O estado de cada camada, a experimentar. */
    onde: [],
  };
  let vezDoErro = 0;

  const caixa = el("section.fundo.linha-tempo.estados", { "aria-label": "Estados", hidden: true });
  const barra = el("div.cabeca");
  const lado = el("div.lado-chave");
  const erro = el("span.erro-estados", { role: "status" });
  const nota = el(
    "span.isolado",
    { hidden: true, role: "status" },
    "Estás a experimentar os estados, não a ver a cena",
  );
  const quadro = quadroDosEstados({
    escolher,
    arrumar: (nome, sitio) =>
      mudar("Arrumar estados", (_, camada) => {
        if (nome === QUALQUER) camada.sitioDeQualquer = sitio;
        else camada.estados[nome].sitio = sitio;
      }),
    ligar,
  });
  const corpo = el("div.corpo-estados", quadro.el, lado);
  const vazio = el("div.vazio", { hidden: true });
  const porAltura = () => (caixa.style.height = `${lembrar.ler("estados", ALTURA)}px`);
  const puxa = puxador(
    "h",
    () => caixa.offsetHeight,
    (altura, dy) => {
      lembrar.por("estados", Math.max(MENOR, Math.min(innerHeight - 260, altura - dy)));
      porAltura();
    },
  );
  puxa.hidden = true;
  caixa.append(barra, corpo, vazio);

  const noDe = () => (painel.id === null ? null : (doc()?.no(painel.id) ?? null));
  const grafoDe = () => valorDe(noDe(), "grafo") ?? {};
  const camadaDe = () => grafoDe().camadas?.[painel.qualCamada];

  // ---------- mudar ----------
  /**
   * Um passo que se pode desfazer.
   * @param {string} titulo
   * @param {(grafo: object, camada: object) => void} fazer Muda uma cópia do grafo.
   */
  function mudar(titulo, fazer) {
    const grafo = structuredClone(grafoDe());
    grafo.valores ??= {};
    const camada = grafo.camadas?.[painel.qualCamada];
    if (camada) camada.passagens ??= [];
    fazer(grafo, camada);
    porGrafo(titulo, grafo);
  }
  /** @param {string} titulo @param {object} grafo */
  function porGrafo(titulo, grafo) {
    const documento = doc();
    documento.mudar(titulo, () => {
      const no = documento.no(painel.id);
      no.props = { ...no.props, grafo };
    });
  }
  /** @param {import("./estados-quadro.js").Escolha} escolha */
  function escolher(escolha) {
    painel.escolha = escolha;
    if (painel.aProvar && escolha?.tipo === "estado")
      E.vista?.irNaProva(escolha.nome, camadaDe().nome);
    desenhar();
  }
  /** Um estado que toca uma animação. Se ela não repete, o estado di-lo: só assim pode ter passagens no fim. */
  const estadoCom = (anim) => ({ anim, ...(painel.repetem[anim] === false && { ciclo: false }) });
  /** @param {string} de @param {string} para */
  function ligar(de, para) {
    const quantas = camadaDe().passagens?.length ?? 0;
    painel.escolha = { tipo: "passagem", qual: quantas };
    const { ciclo, anim } = camadaDe().estados[de] ?? {};
    const acaba = !!anim && ciclo === false;
    mudar("Passagem nova", (_, camada) =>
      camada.passagens.push({ de, para, ...(acaba ? { noFim: true } : { quando: "false" }) }),
    );
    lado.querySelector('[aria-label="Quando"]')?.select();
  }
  /** @param {string} antes @param {string} depois */
  function nomeDoEstado(antes, depois) {
    if (depois === antes) return;
    if (!depois || depois === QUALQUER || depois in camadaDe().estados) {
      desenhar(true);
      return avisar(depois ? `já há um estado «${depois}»` : "o estado precisa de um nome", "erro");
    }
    painel.escolha = { tipo: "estado", nome: depois };
    mudar("Nome do estado", (_, camada) => mudarNomeDoEstado(camada, antes, depois));
  }
  /** @param {string} antes @param {string} depois */
  function nomeDoValor(antes, depois) {
    if (depois === antes) return;
    const serve = NOME_DE_VALOR.test(depois) && !PALAVRAS.has(depois);
    if (!serve || depois in (grafoDe().valores ?? {})) {
      desenhar(true);
      return avisar(
        serve ? `já há o valor «${depois}»` : "usa só letras e números, sem espaços",
        "erro",
      );
    }
    mudar("Nome do valor", (grafo) => mudarNomeDoValor(grafo, antes, depois));
  }
  const mandar = {
    mudar,
    ligar,
    nomeDoEstado,
    nomeDoValor,
    comecar: (nome) => mudar("Primeiro estado", (_, camada) => (camada.inicial = nome)),
    tirarEstado(nome) {
      painel.escolha = null;
      mudar("Apagar estado", (_, camada) => tirarEstado(camada, nome));
    },
    tirarPassagem(qual) {
      painel.escolha = null;
      mudar("Apagar passagem", (_, camada) => camada.passagens.splice(qual, 1));
    },
    ordemDaPassagem(antes, depois) {
      painel.escolha = { tipo: "passagem", qual: depois };
      mudar("Ordem das passagens", (_, { passagens }) =>
        passagens.splice(depois, 0, ...passagens.splice(antes, 1)),
      );
    },
    juntarValor: () =>
      mudar("Valor novo", ({ valores }) => {
        valores[nomeLivre("valor", Object.keys(valores))] = 0;
      }),
    tirarValor: (nome) => mudar("Apagar valor", ({ valores }) => delete valores[nome]),
    /** Um valor da experiência: não muda a cena. */
    provar(nome, valor) {
      if (grafoDe().valores?.[nome] !== "gatilho") painel.valores[nome] = valor;
      E.vista?.valorDaProva(nome, valor);
    },
  };

  function estadoNovo() {
    const { animacoes, qualCamada } = painel;
    const usadas = new Set(Object.values(camadaDe().estados).map(({ anim }) => anim));
    const anim = animacoes.find((nome) => !usadas.has(nome)) ?? animacoes[0] ?? "";
    const comum = qualCamada > 0 ? { anim, ciclo: false } : estadoCom(anim);
    mudar("Estado novo", (_, camada) => {
      painel.escolha = { tipo: "estado", nome: juntarEstado(camada, comum, anim || "estado") };
    });
  }

  // ---------- as camadas ----------
  /** @param {number} qual */
  function verCamada(qual) {
    painel.qualCamada = qual;
    painel.escolha = null;
    desenhar();
  }
  const mudarNomeDaCamada = tenta(async () => {
    const { nome } = camadaDe();
    const campos = [
      { nome: "nome", rotulo: "Nome", tipo: "texto", valor: nome, obrigatorio: true },
    ];
    const resposta = await perguntar("Nome da camada", campos);
    if (!resposta || resposta.nome === nome) return;
    if (grafoDe().camadas.some((camada) => camada.nome === resposta.nome))
      throw new Error(`já há uma camada «${resposta.nome}»`);
    mudar("Nome da camada", (_, camada) => (camada.nome = resposta.nome));
  });
  const menuDasCamadas = (evento) =>
    menuDe(evento.currentTarget, [
      {
        texto: "Camada nova",
        icone: "mais",
        dica:
          painel.alvo === "Modelo"
            ? "Outra animação por cima, só em alguns ossos: correr e atacar ao mesmo tempo"
            : "Só num Modelo com ossos. Aqui, usa outra árvore com outro Animador",
        desligado: painel.alvo !== "Modelo" || !painel.ossos.length,
        fn: () => {
          mudar("Camada nova", (grafo) => {
            painel.qualCamada = juntarCamada(grafo, [painel.ossos[0]]);
          });
          verCamada(painel.qualCamada);
        },
      },
      { texto: "Mudar o nome", icone: "guiao", fn: mudarNomeDaCamada },
      "-",
      {
        texto: "Apagar esta camada",
        icone: "fechar",
        perigo: true,
        desligado: painel.qualCamada === 0,
        fn: () => {
          const qual = painel.qualCamada;
          painel.qualCamada = 0;
          painel.escolha = null;
          mudar("Apagar camada", ({ camadas }) => camadas.splice(qual, 1));
        },
      },
    ]);

  // ---------- experimentar ----------
  const provar = tenta(async () => {
    if (painel.aProvar) return pararDeProvar();
    if (!E.vista) throw new Error("a vista da cena não está aberta");
    await E.vista.provarEstados(painel.id);
    painel.aProvar = true;
    painel.valores = { noChao: true };
    for (const [nome, valor] of Object.entries(grafoDe().valores ?? {}))
      if (valor !== "gatilho") painel.valores[nome] = valor;
    painel.escolha = null;
    desenhar();
  });
  function pararDeProvar() {
    if (!painel.aProvar) return;
    painel.aProvar = false;
    painel.onde = [];
    E.vista?.provarEstados();
    desenhar();
  }
  /** Dito pela vista quando a árvore muda de estado. @param {(string | null)[] | null} onde */
  function mudouDeEstado(onde) {
    if (!painel.aProvar) return;
    if (!onde) return pararDeProvar();
    painel.onde = onde;
    quadro.acender(onde[painel.qualCamada]);
  }

  // ---------- desenhar ----------
  function contexto() {
    return { ...painel, grafo: grafoDe(), camada: camadaDe(), mandar };
  }
  function desenharBarra() {
    const no = noDe();
    const { camadas = [] } = grafoDe();
    const titulo = el("strong.quem-anima", { title: "A árvore que este quadro mostra" }, no.nome);
    const fecha = botao("", fechar, { icone: "fechar", dica: "Fechar os estados" });
    const abas = acoes?.abasAnimacao?.("estados", painel.id);
    if (!camadas.length) {
      barra.replaceChildren(...(abas ? [abas, el("span.risca")] : []), icone("estados"), titulo, el("span.cresce"), fecha);
      return;
    }
    const camada = el(
      "select.campo.qual",
      { "aria-label": "Camada", onchange: () => verCamada(camada.selectedIndex) },
      camadas.map(({ nome }, qual) => el("option", { selected: qual === painel.qualCamada }, nome)),
    );
    barra.replaceChildren(
      ...(abas ? [abas, el("span.risca")] : []),
      icone("estados"),
      titulo,
      camada,
      botao("", menuDasCamadas, { icone: "mais", dica: "Camada nova, mudar o nome, apagar" }),
      el("span.risca"),
      botao("Estado", estadoNovo, { icone: "mais", classe: "cheio" }),
      botao(painel.aProvar ? "Parar" : "Experimentar", provar, {
        icone: painel.aProvar ? "parar" : "jogar",
        classe: "cheio",
        premido: painel.aProvar,
        dica: "Mexer nos valores e ver o boneco responder, sem correr o jogo",
      }),
      el("span.cresce"),
      erro,
      fecha,
    );
  }

  const pronto = tenta(async () => {
    const no = noDe();
    const grafo = await E.vista?.grafoPronto(painel.animacoes, passoDoPersonagem(doc(), no));
    const nome = NOME_DO_ALVO[painel.alvo];
    if (!grafo) throw new Error(`não consegui ler as animações do ${nome}`);
    if (noDe() === no) porGrafo(`Estados do ${nome}`, grafo);
  });
  /** O que falta para haver o que animar. */
  function semAnimacoes() {
    if (painel.alvo) return `O ${NOME_DO_ALVO[painel.alvo]} que esta árvore anima ainda não tem animações.`;
    return (
      "Não encontrei o que animar. Põe esta árvore dentro de um Modelo, de um SpriteAnimado2D ou de um nó " +
      "com um Animador, ou escolhe o alvo no Inspetor."
    );
  }
  function desenharVazio() {
    const quantas = painel.animacoes.length;
    const nome = NOME_DO_ALVO[painel.alvo] ?? "modelo";
    vazio.replaceChildren(
      el(
        "p",
        quantas
          ? `Ainda não tem estados. O ${nome} traz ${quantas === 1 ? "1 animação" : `${quantas} animações`}.`
          : semAnimacoes(),
      ),
      el(
        "div.valor",
        botao(`Fazer a partir do ${nome}`, pronto, {
          icone: "estados",
          classe: "forte",
          desligado: !quantas,
          dica: "Liga parado, andar, correr, saltar e trepar pelos nomes das animações",
        }),
        botao(
          "Começar do zero",
          () => porGrafo("Primeiro estado", grafoNovo(estadoCom(painel.animacoes[0] ?? ""))),
          { classe: "cheio" },
        ),
      ),
    );
  }

  function desenharLado() {
    const saber = contexto();
    const { escolha, qualCamada, aProvar } = painel;
    const campos = [];
    if (escolha?.tipo === "estado" && !aProvar) campos.push(...camposDoEstado(saber, escolha.nome));
    else if (escolha?.tipo === "passagem" && !aProvar)
      campos.push(...camposDaPassagem(saber, escolha.qual));
    else {
      if (qualCamada > 0 && !aProvar) campos.push(...camposDaCamada(saber));
      campos.push(...camposDosValores(saber));
    }
    const comFoco = lado.contains(document.activeElement)
      ? document.activeElement.getAttribute("aria-label")
      : null;
    lado.replaceChildren(...campos);
    if (comFoco) lado.querySelector(`[aria-label="${CSS.escape(comFoco)}"]`)?.focus();
  }

  /** O que está mal, dito pelas regras do motor. */
  const conferir = tenta(async () => {
    const vez = ++vezDoErro;
    const mal = (await E.vista?.erroNoGrafo(grafoDe())) ?? "";
    if (vez !== vezDoErro) return;
    erro.textContent = mal;
    erro.title = mal;
  });

  /** Uma escolha de algo que já não existe não vale. */
  function acertarEscolha() {
    const { camadas = [] } = grafoDe();
    if (painel.qualCamada >= camadas.length) painel.qualCamada = 0;
    const { escolha } = painel;
    const camada = camadaDe();
    const ha =
      escolha?.tipo === "estado"
        ? escolha.nome in (camada?.estados ?? {})
        : !!camada?.passagens?.[escolha?.qual];
    if (!ha) painel.escolha = null;
  }

  let montado = "";
  /** @param {boolean} [sempre] Mesmo que nada tenha mudado: um campo ficou com um texto que não valeu. */
  function desenhar(sempre = false) {
    const no = noDe();
    if (!no || infoDe(no).tipo !== TIPO) return fechar();
    acertarEscolha();
    const { onde, valores, ...resto } = painel;
    const agora = JSON.stringify([resto, no.nome, grafoDe()]);
    if (agora === montado && !sempre) return;
    montado = agora;
    const temEstados = !!grafoDe().camadas?.length;
    corpo.hidden = !temEstados;
    vazio.hidden = temEstados;
    nota.hidden = !painel.aProvar;
    desenharBarra();
    if (!temEstados) return desenharVazio();
    quadro.mostrar(camadaDe(), painel.escolha, onde[painel.qualCamada] ?? null);
    desenharLado();
    conferir();
  }

  /** As animações do alvo, e os ossos se for um Modelo. Só se leem quando mudam. */
  const lerAlvo = tenta(async () => {
    const no = noDe();
    const alvo = no && alvoDaArvore(doc(), no);
    const tipo = alvo ? infoDe(alvo).tipo : null;
    const ficheiro = tipo === "Modelo" ? valorDe(alvo, "ficheiro") || "" : "";
    const repetem = alvo && tipo !== "Modelo" ? repeticoesDe(alvo) : {};
    const fonte = JSON.stringify([tipo, ficheiro, repetem]);
    if (!E.vista || fonte === painel.fonte) return;
    painel.fonte = fonte;
    const lidos = ficheiro ? await E.vista.animacoesEOssos(ficheiro) : null;
    if (painel.fonte !== fonte) return;
    painel.alvo = tipo;
    painel.repetem = repetem;
    painel.animacoes = lidos?.animacoes ?? Object.keys(repetem);
    painel.ossos = lidos?.ossos ?? [];
    painel.doPersonagem = await E.vista.valoresDoPersonagem();
    if (painel.id !== null) desenhar();
  });

  // ---------- abrir e fechar ----------
  /** @param {number} id */
  function abrir(id) {
    E.linha?.fechar();
    E.movimentos?.fechar();
    E.poses?.fechar();
    if (painel.id !== id) {
      pararDeProvar();
      Object.assign(painel, { id, qualCamada: 0, escolha: null, fonte: null });
    }
    caixa.hidden = puxa.hidden = false;
    porAltura();
    desenhar();
    lerAlvo();
  }
  function fechar() {
    if (painel.id === null) return;
    painel.aProvar && E.vista?.provarEstados();
    Object.assign(painel, { id: null, aProvar: false, onde: [], escolha: null });
    montado = "";
    caixa.hidden = puxa.hidden = nota.hidden = true;
  }

  let ultimo = null;
  function verEscolhido() {
    const documento = doc();
    const no = documento?.escolhido;
    const id = no?._id ?? null;
    if (id !== ultimo && no && documento.escolhidos.length === 1 && infoDe(no).tipo === TIPO)
      abrir(id);
    ultimo = id;
  }
  quando("escolha", verEscolhido);
  quando("aba", () => {
    fechar();
    ultimo = null;
    verEscolhido();
  });
  for (const sinal of ["doc", "info", "tipos"])
    quando(sinal, () => {
      if (painel.id === null) return;
      desenhar();
      lerAlvo();
    });

  caixa.addEventListener("keydown", (evento) => {
    const { escolha } = painel;
    if (evento.target.matches("input, select, textarea")) return;
    if (evento.key === "Escape" && (escolha || painel.aProvar)) {
      if (escolha) escolher(null);
      else pararDeProvar();
    } else if (evento.key === "Delete" && escolha?.tipo === "passagem") {
      mandar.tirarPassagem(escolha.qual);
    } else if (evento.key === "Delete" && escolha && Object.keys(camadaDe().estados).length > 1) {
      mandar.tirarEstado(escolha.nome);
    } else return;
    evento.preventDefault();
    evento.stopPropagation();
  });

  return { el: caixa, puxa, nota, abrir, fechar, pararDeProvar, mudouDeEstado, painel };
}
