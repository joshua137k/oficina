// O painel Poses: mudar a mão uma animação de um modelo, ou fazer uma nova. Escolhe-se um osso na vista ou na lista,
// roda-se, e a mudança fica naquele instante. Só ao gravar é que se escreve no ficheiro.
import {
  api,
  avisar,
  botao,
  el,
  icone,
  lembrar,
  nomeDe,
  perguntar,
  puxador,
  tenta,
} from "./base.js";
import { E, doc, infoDe, lerFicheiros, quando, valorDe } from "./estado.js";

const ALTURA = 250;
const MENOR = 170;
const PASSO = 1 / 30;
const DURACAO_NOVA = 1;
const TUDO = "tudo";
const ALCANCES = [
  ["0", "Só este instante"],
  ["0.1", "0,1 s à volta"],
  ["0.25", "0,25 s à volta"],
  ["0.5", "0,5 s à volta"],
  [TUDO, "A animação toda"],
];

/** @param {number} segundos */
const emSegundos = (segundos) => `${segundos.toFixed(2).replace(".", ",")} s`;

/**
 * Os ossos pela ordem do esqueleto, com o avanço de cada um.
 * @param {{ no: number, nome: string, pai: number }[]} ossos
 */
function porOrdem(ossos) {
  const existe = new Set(ossos.map(({ no }) => no));
  const filhosDe = Map.groupBy(ossos, ({ pai }) => (existe.has(pai) ? pai : -1));
  const lista = [];
  const juntar = (pai, avanco) => {
    for (const osso of filhosDe.get(pai) ?? []) {
      lista.push({ ...osso, avanco });
      juntar(osso.no, avanco + 1);
    }
  };
  juntar(-1, 0);
  return lista;
}

/** @param {object} acoes As do editor. */
export function painelPoses(acoes) {
  const painel = {
    /** @type {number | null} O nó Modelo. */
    id: null,
    /** @type {string} */
    ficheiro: "",
    /** @type {string} O nome com que se grava. */
    nome: "",
    /** @type {string[]} */
    animacoes: [],
    /** @type {object | null} O que a vista diz. */
    estado: null,
    aGravar: false,
  };
  const caixa = el("section.fundo.linha-tempo.poses", { "aria-label": "Poses", hidden: true });
  const barra = el("div.cabeca");
  const lista = el("div.lista-ossos", { role: "listbox", "aria-label": "Ossos" });
  const regua = el("div.regua-poses", {
    tabindex: 0,
    role: "slider",
    "aria-label": "Instante da animação",
  });
  const faixa = el("div.faixa-poses", regua);
  const lado = el("div.lado-chave");
  const corpo = el("div.corpo-poses", lista, faixa, lado);
  const nota = el(
    "span.isolado",
    { hidden: true, role: "status" },
    "Estás a editar uma animação, não a cena",
  );
  const porAltura = () => (caixa.style.height = `${lembrar.ler("poses", ALTURA)}px`);
  const puxa = puxador(
    "h",
    () => caixa.offsetHeight,
    (altura, dy) => {
      lembrar.por("poses", Math.max(MENOR, Math.min(innerHeight - 260, altura - dy)));
      porAltura();
    },
  );
  puxa.hidden = true;
  caixa.append(barra, corpo);

  const noDe = () => (painel.id === null ? null : (doc()?.no(painel.id) ?? null));

  // ---------- falar com a vista ----------
  /** @param {string} qual Um método do EditorDePoses. @param {...unknown} dados */
  const pedir = tenta(async (qual, ...dados) => {
    const estado = await E.vista?.poses(qual, ...dados);
    if (estado && painel.id !== null) mostrar(estado);
  });
  /** Dito pela vista quando algo muda lá. @param {object | null} estado null: o nó desapareceu. */
  function mudou(estado) {
    if (painel.id === null) return;
    if (!estado) return fechar();
    mostrar(estado);
  }

  // ---------- desenhar ----------
  let chaveDaLista = "";
  /** @param {object} estado */
  function desenharLista({ ossos, osso, mexidos }) {
    const chave = JSON.stringify([ossos, mexidos]);
    if (chave !== chaveDaLista) {
      chaveDaLista = chave;
      const comChaves = new Set(mexidos);
      lista.replaceChildren(
        ...porOrdem(ossos).map(({ no, nome, avanco }) => {
          const linha = el(
            "button.osso",
            {
              type: "button",
              role: "option",
              style: { "padding-left": `${10 + avanco * 12}px` },
              title: comChaves.has(no) ? "Esta animação mexe-o" : "Esta animação não lhe mexe",
              onclick: () => pedir("escolher", no),
            },
            el("span", nome),
            comChaves.has(no) && el("small", "◆"),
          );
          linha.dataset.no = String(no);
          return linha;
        }),
      );
    }
    for (const linha of lista.children) {
      const sel = linha.dataset.no === String(osso);
      if (sel && linha.getAttribute("aria-selected") !== "true")
        linha.scrollIntoView({ block: "nearest" });
      linha.setAttribute("aria-selected", String(sel));
    }
  }

  /** @param {object} estado */
  function desenharRegua({ duracao, tempo, chaves }) {
    const onde = (instante) => `${(instante / (duracao || 1)) * 100}%`;
    const passo = [0.1, 0.25, 0.5, 1, 2, 5, 10].find((cada) => duracao / cada <= 12) ?? 20;
    const riscos = Array.from({ length: Math.floor(duracao / passo + 0.001) + 1 }, (_, i) =>
      el(
        "span.risco",
        { style: { left: onde(i * passo) } },
        `${+(i * passo).toFixed(2)}`.replace(".", ","),
      ),
    );
    const marcas = chaves.map((instante) =>
      el("i.marca", {
        class: Math.abs(instante - tempo) < PASSO / 2 ? "aqui" : "",
        style: { left: onde(instante) },
      }),
    );
    regua.replaceChildren(
      ...riscos,
      ...marcas,
      el("b.agulha-poses", { style: { left: onde(tempo) } }),
    );
    regua.setAttribute("aria-valuemin", "0");
    regua.setAttribute("aria-valuemax", duracao.toFixed(2));
    regua.setAttribute("aria-valuenow", tempo.toFixed(2));
    regua.setAttribute("aria-valuetext", emSegundos(tempo));
  }

  /**
   * Três números ao lado uns dos outros.
   * @param {string} rotulo
   * @param {number[]} valores
   * @param {(valores: number[]) => void} mudar
   * @param {number} passo
   */
  const tresNumeros = (rotulo, valores, mudar, passo) =>
    el(
      "div.campo-estado",
      el("span", rotulo),
      el(
        "div.valor",
        valores.map((valor, eixo) =>
          el("input.campo", {
            type: "number",
            step: passo,
            value: valor,
            class: "eixo-" + "xyz"[eixo],
            "aria-label": `${rotulo} ${"XYZ"[eixo]}`,
            onchange: (evento) => {
              const novo = evento.target.valueAsNumber;
              if (Number.isFinite(novo)) mudar(valores.with(eixo, novo));
            },
          }),
        ),
      ),
    );

  /** @param {object} estado */
  function desenharLado(estado) {
    const { osso, ossos, graus, pos, chaves, tempo, alcance, temCopia } = estado;
    const comFoco = lado.contains(document.activeElement)
      ? document.activeElement.getAttribute("aria-label")
      : null;
    const daVolta = el(
      "select.campo",
      {
        "aria-label": "Até onde muda",
        onchange: () => pedir("porAlcance", daVolta.value === TUDO ? null : Number(daVolta.value)),
      },
      ALCANCES.map(([valor, dito]) =>
        el("option", { value: valor, selected: valor === String(alcance ?? TUDO) }, dito),
      ),
    );
    const temChave = chaves.some((instante) => Math.abs(instante - tempo) < PASSO / 2);
    const doOsso =
      osso === null
        ? [el("p.fraco", "Escolhe um osso na vista ou na lista. Depois roda-o com os anéis.")]
        : [
            el("strong", ossos.find(({ no }) => no === osso)?.nome),
            tresNumeros("Rodado (°)", graus, (novos) => pedir("porGraus", novos), 1),
            tresNumeros("Posição (m)", pos, (novos) => pedir("porPosicao", novos), 0.01),
            el(
              "div.valor",
              botao("Pôr chave", () => pedir("porChaveAqui"), {
                classe: "cheio",
                dica: "Fixa este osso como está, neste instante",
                desligado: temChave,
              }),
              botao("Tirar chave", () => pedir("tirarChaveAqui"), {
                classe: "cheio",
                desligado: !temChave,
              }),
            ),
          ];
    lado.replaceChildren(
      ...doOsso,
      el("label.campo-estado", el("span", "Muda"), daVolta),
      el(
        "div.valor",
        botao("Copiar pose", () => pedir("copiar"), {
          classe: "cheio",
          dica: "A pose do corpo todo neste instante",
        }),
        botao("Colar pose", () => pedir("colar"), { classe: "cheio", desligado: !temCopia }),
      ),
    );
    if (comFoco) lado.querySelector(`[aria-label="${CSS.escape(comFoco)}"]`)?.focus();
  }

  /** @param {object} estado */
  function desenharBarra({ toca, tempo, duracao, desfaz, refaz, mudou: porGravar }) {
    const no = noDe();
    const qual = el(
      "select.campo.qual",
      { "aria-label": "Animação", onchange: () => trocar(qual.value) },
      painel.animacoes.map((nome) => el("option", { selected: nome === painel.nome }, nome)),
      !painel.animacoes.includes(painel.nome) && el("option", { selected: true }, painel.nome),
    );
    const dura = el("input.campo.num", {
      value: duracao.toFixed(2).replace(".", ","),
      "aria-label": "Duração em segundos",
      title: "Quanto dura",
      onchange: () => {
        const novo = Number(dura.value.replace(",", "."));
        if (novo > 0) pedir("mudarDuracao", novo);
      },
    });
    barra.replaceChildren(
      icone("personagem"),
      el("strong.quem-anima", { title: painel.ficheiro }, no?.nome ?? ""),
      qual,
      botao("", nova, { icone: "mais", dica: "Animação nova" }),
      el("span.risca"),
      botao("", () => pedir("irPara", tempo, !toca), {
        icone: toca ? "pausa" : "jogar",
        dica: toca ? "Pausa (Espaço)" : "Tocar (Espaço)",
      }),
      el("span.fraco.tempo-poses", emSegundos(tempo)),
      el("span.fraco", "de"),
      dura,
      el("span.risca"),
      botao("", () => pedir("andarNosPassos", -1), {
        icone: "desfazer",
        dica: "Desfazer (Ctrl+Z)",
        desligado: !desfaz,
      }),
      botao("", () => pedir("andarNosPassos", 1), {
        icone: "refazer",
        dica: "Refazer (Ctrl+Y)",
        desligado: !refaz,
      }),
      el("span.cresce"),
      botao("Gravar", () => gravar(painel.nome), {
        icone: "guardar",
        classe: "forte",
        desligado: !porGravar || painel.aGravar,
        dica: "Escreve a animação no ficheiro do modelo",
      }),
      botao("Gravar com outro nome", gravarComo, { classe: "cheio", desligado: painel.aGravar }),
      botao("", fecharPerguntando, { icone: "fechar", dica: "Fechar as poses" }),
    );
  }

  /** @param {object} estado */
  function mostrar(estado) {
    painel.estado = estado;
    // a tocar, só anda a agulha: não se refaz o resto 60 vezes por segundo
    const naBarra = barra.contains(document.activeElement)
      ? document.activeElement.getAttribute("aria-label")
      : null;
    desenharBarra(estado);
    if (naBarra) barra.querySelector(`[aria-label="${CSS.escape(naBarra)}"]`)?.focus();
    desenharRegua(estado);
    if (estado.toca) return;
    desenharLista(estado);
    desenharLado(estado);
  }

  // ---------- abrir, trocar e fechar ----------
  const porGravar = () => !!painel.estado?.mudou;
  /** @returns {Promise<boolean>} Pode-se largar o que está por gravar? */
  async function podeLargar() {
    if (!porGravar()) return true;
    const resposta = await perguntar("Largar as mudanças?", [], {
      texto: `«${painel.nome}» tem mudanças por gravar. Se continuares, perdem-se.`,
      botao: "Largar",
    });
    return !!resposta;
  }
  /** @param {string} nome @param {boolean} [eNova] @param {number} [duracao] */
  async function editar(nome, eNova = false, duracao = DURACAO_NOVA) {
    painel.nome = nome;
    chaveDaLista = "";
    mostrar(await E.vista.poses("abrir", painel.id, eNova ? null : nome, duracao));
  }
  /** @param {string} nome */
  const trocar = tenta(async (nome) => {
    if (await podeLargar()) await editar(nome);
    else mostrar(painel.estado);
  });
  const nova = tenta(async () => {
    if (!(await podeLargar())) return;
    const resposta = await perguntar("Animação nova", [
      { nome: "nome", rotulo: "Nome", tipo: "texto", valor: "", obrigatorio: true },
      { nome: "duracao", rotulo: "Segundos", tipo: "numero", valor: DURACAO_NOVA },
    ]);
    if (!resposta) return;
    if (painel.animacoes.includes(resposta.nome))
      throw new Error(`o modelo já tem «${resposta.nome}»`);
    await editar(resposta.nome, true, resposta.duracao > 0 ? resposta.duracao : DURACAO_NOVA);
  });
  /** @param {number} id O nó Modelo. */
  const abrirNo = tenta(async (id) => {
    const no = doc()?.no(id);
    const ficheiro = no && valorDe(no, "ficheiro");
    if (!ficheiro) throw new Error("escolhe primeiro o ficheiro deste modelo no Inspetor");
    if (!(await podeLargar())) return;
    await acoes.fila();
    if (!E.vista) throw new Error("a vista 3D não está aberta");
    E.linha.fechar();
    E.movimentos.fechar();
    E.estados.fechar();
    painel.animacoes = await E.vista.animacoes(ficheiro);
    Object.assign(painel, { id, ficheiro });
    caixa.hidden = puxa.hidden = nota.hidden = false;
    porAltura();
    acoes.ferramenta("rodar");
    const preferida = valorDe(no, "animacao");
    const [primeira] = painel.animacoes;
    if (primeira) await editar(painel.animacoes.includes(preferida) ? preferida : primeira);
    else await editar("nova", true);
  });
  /** @param {boolean} [guardar] Volta a aparecer quando se abrir outra vez esta animação. */
  function fechar(guardar = false) {
    if (painel.id === null) return;
    if (guardar && porGravar())
      avisar(`«${painel.nome}» ficou por gravar. Abre-a outra vez para continuar`);
    Object.assign(painel, { id: null, estado: null });
    E.vista?.poses("fechar", guardar);
    caixa.hidden = puxa.hidden = nota.hidden = true;
  }
  const fecharPerguntando = tenta(async () => {
    if (await podeLargar()) fechar();
  });

  // ---------- gravar ----------
  /** @param {string} nome */
  const gravar = tenta(async (nome) => {
    const documento = doc();
    const { id, ficheiro } = painel;
    painel.aGravar = true;
    try {
      const clip = await E.vista.poses("paraGravar");
      const { caminho } = await api("gravarAnimacao", {
        id: E.p.id,
        caminho: ficheiro,
        nome,
        ...clip,
      });
      await lerFicheiros();
      if (painel.id !== id || doc() !== documento) return;
      painel.nome = nome;
      if (!painel.animacoes.includes(nome)) painel.animacoes.push(nome);
      painel.ficheiro = caminho;
      await E.vista.poses("gravado");
      if (caminho !== ficheiro)
        documento.mudar("Modelo com a animação", () => {
          const no = documento.no(id);
          no.props = { ...no.props, ficheiro: caminho };
        });
      avisar(`«${nome}» gravada em ${nomeDe(caminho)}`);
    } finally {
      painel.aGravar = false;
      if (painel.estado) desenharBarra(painel.estado);
    }
  });
  const gravarComo = tenta(async () => {
    const campos = [
      { nome: "nome", rotulo: "Nome", tipo: "texto", valor: `${painel.nome}2`, obrigatorio: true },
    ];
    const resposta = await perguntar("Gravar com outro nome", campos);
    if (resposta) await gravar(resposta.nome);
  });

  // ---------- a régua e as teclas ----------
  /** @param {PointerEvent} evento */
  function irAoRato(evento) {
    const { left, width } = regua.getBoundingClientRect();
    const parte = Math.max(0, Math.min(1, (evento.clientX - left) / width));
    pedir("irPara", parte * painel.estado.duracao, false);
  }
  regua.addEventListener("pointerdown", (evento) => {
    regua.setPointerCapture(evento.pointerId);
    irAoRato(evento);
  });
  regua.addEventListener("pointermove", (evento) => {
    if (regua.hasPointerCapture(evento.pointerId)) irAoRato(evento);
  });
  /** A chave a seguir, ou a de antes. @param {number} sentido */
  function outraChave(sentido) {
    const { chaves, tempo } = painel.estado;
    const depois = chaves.filter((instante) => (instante - tempo) * sentido > PASSO / 2);
    const certa = sentido > 0 ? depois[0] : depois.at(-1);
    if (certa !== undefined) pedir("irPara", certa, false);
  }
  /** @param {KeyboardEvent} evento @returns {(() => void) | null} */
  function acaoDaTecla({ key, ctrlKey, metaKey, shiftKey, target }) {
    const { tempo, toca, duracao } = painel.estado;
    const comando = ctrlKey || metaKey;
    const letra = key.toLowerCase();
    if (comando && letra === "z") return () => pedir("andarNosPassos", shiftKey ? 1 : -1);
    if (comando && letra === "y") return () => pedir("andarNosPassos", 1);
    if (target.matches("input, select")) return null;
    if (key === " " && !target.matches("button")) return () => pedir("irPara", tempo, !toca);
    if (key === "ArrowLeft")
      return () => (shiftKey ? outraChave(-1) : pedir("irPara", tempo - PASSO, false));
    if (key === "ArrowRight")
      return () => (shiftKey ? outraChave(1) : pedir("irPara", tempo + PASSO, false));
    if (key === "Home") return () => pedir("irPara", 0, false);
    if (key === "End") return () => pedir("irPara", duracao, false);
    if (key === "Delete") return () => pedir("tirarChaveAqui");
    return null;
  }
  caixa.addEventListener("keydown", (evento) => {
    const fazer = painel.estado && acaoDaTecla(evento);
    if (!fazer) return;
    evento.preventDefault();
    evento.stopPropagation();
    fazer();
  });

  quando("doc", () => {
    const no = noDe();
    if (painel.id === null) return;
    if (!no || infoDe(no).tipo !== "Modelo") return fechar();
    // trocaram-lhe o ficheiro: já não é este boneco
    if (valorDe(no, "ficheiro") !== painel.ficheiro && !painel.aGravar) fechar();
  });
  quando("aba", () => fechar(true));

  return {
    el: caixa,
    puxa,
    nota,
    abrirNo,
    fechar: () => fechar(true),
    mudou,
    painel,
    /** Ctrl+Z e Ctrl+Y em qualquer sítio, enquanto se editam poses. @param {number} quanto */
    andarNosPassos: (quanto) => pedir("andarNosPassos", quanto),
    get aberto() {
      return painel.id !== null;
    },
  };
}
