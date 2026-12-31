// O painel Poses: mudar a mão uma animação de um modelo, ou fazer uma nova. Escolhe-se um osso na vista ou na lista,
// roda-se, e a mudança fica naquele instante. Só ao gravar é que se escreve no ficheiro.
import {
  api,
  avisar,
  botao,
  dialogo,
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
  const faixaEventos = el("div.faixa-eventos", { "aria-label": "Eventos da animação" });
  const faixa = el("div.faixa-poses", regua, faixaEventos);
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
  const eventosDaAnimacao = () => {
    const no = noDe();
    const mapa = no ? (valorDe(no, "eventosAnimacao") ?? {}) : {};
    return Array.isArray(mapa[painel.nome]) ? mapa[painel.nome] : [];
  };
  /** @param {string} titulo @param {(lista: object[]) => void} fn */
  function mudarEventos(titulo, fn) {
    const d = doc();
    const no = noDe();
    if (!d || !no || !painel.nome) return;
    const mapa = structuredClone(valorDe(no, "eventosAnimacao") ?? {});
    const lista = Array.isArray(mapa[painel.nome]) ? mapa[painel.nome] : [];
    fn(lista);
    lista.sort((a, b) => a.t - b.t);
    if (lista.length) mapa[painel.nome] = lista;
    else delete mapa[painel.nome];
    d.mudar(titulo, () => {
      const m = d.no(painel.id);
      if (!m) return;
      const p = { ...m.props };
      if (Object.keys(mapa).length) p.eventosAnimacao = mapa;
      else delete p.eventosAnimacao;
      m.props = p;
    });
    chaveDosEventos = "";
    if (painel.estado) {
      desenharEventos(painel.estado);
      desenharLado(painel.estado);
    }
  }
  const novoEvento = tenta(async () => {
    const d = doc();
    if (!painel.estado || !d || painel.id === null) return;
    const instante = +painel.estado.tempo.toFixed(3);
    const alvos = [];
    (function listar(n) {
      alvos.push({ n, i: infoDe(n) });
      n.filhos?.forEach(listar);
    })(d.raiz);
    const pai = d.paiDe(painel.id);
    const padraoId = pai ? pai._id : painel.id;

    const resposta = await dialogo(`Evento em ${emSegundos(instante)}`, (fechar) => {
      const evInput = el("input.campo", {
        name: "evento",
        placeholder: "ex.: hitbox, passo, som",
        spellcheck: false,
      });
      const selAlvo = el(
        "select.campo",
        { name: "alvo", onchange: () => atualizarMetodos() },
        alvos.map(({ n, i }) =>
          el(
            "option",
            { value: n._id, selected: n._id === padraoId },
            `${n.nome}${i.guiao ? ` (${nomeDe(i.guiao)})` : ""}`,
          ),
        ),
      );
      const dlId = "metodos-ev-" + Math.random().toString(36).slice(2, 7);
      const dl = el("datalist", { id: dlId });
      const metInput = el("input.campo", {
        name: "metodo",
        list: dlId,
        placeholder: "ex.: ativarHitbox ou tocar",
        spellcheck: false,
      });
      const dadosInput = el("input.campo", {
        name: "dados",
        placeholder: 'ex.: [10, "espada"]',
        spellcheck: false,
      });
      const notaMet = el("p.fraco");
      const atualizarMetodos = () => {
        const escolhido = alvos.find((a) => String(a.n._id) === selAlvo.value);
        const mets = escolhido?.i.G?.metodos ?? [];
        dl.replaceChildren(...mets.map((m) => el("option", { value: m })));
        notaMet.textContent = escolhido?.i.guiao
          ? mets.length
            ? "Métodos do guião: " + mets.join(", ")
            : "O guião ainda não tem métodos próprios."
          : "Sem guião: podes chamar métodos do próprio nó (ex.: tocar, definir, libertar).";
      };
      atualizarMetodos();
      const form = el(
        "form",
        {
          onsubmit: (e) => {
            e.preventDefault();
            fechar({
              evento: evInput.value,
              alvoId: /^\d+$/.test(selAlvo.value) ? Number(selAlvo.value) : selAlvo.value,
              metodo: metInput.value,
              dados: dadosInput.value,
            });
          },
        },
        el(
          "label.linha-campo",
          el("span", "Nome do evento (sinal)"),
          evInput,
          el("small", "Opcional. Emite o sinal «evento» no Modelo."),
        ),
        el("label.linha-campo", el("span", "Nó alvo"), selAlvo),
        el("label.linha-campo", el("span", "Chamar método (opcional)"), metInput, dl),
        notaMet,
        el(
          "label.linha-campo",
          el("span", "Argumentos JSON (opcional)"),
          dadosInput,
        ),
        el(
          "div.valor",
          { style: { "justify-content": "flex-end", "margin-top": "6px" } },
          botao("Cancelar", () => fechar(null), { classe: "cheio" }),
          el("button.bt.forte", { type: "submit" }, "Juntar evento"),
        ),
      );
      setTimeout(() => evInput.focus());
      return [form];
    });
    if (!resposta) return;
    const evento = resposta.evento.trim();
    const metodo = resposta.metodo.trim();
    if (!evento && !metodo)
      throw new Error("indica pelo menos um nome de evento ou um método a chamar");
    let dados;
    if (resposta.dados.trim()) {
      dados = JSON.parse(resposta.dados);
      if (!Array.isArray(dados))
        throw new Error("os argumentos têm de ser uma lista JSON, ex.: [10]");
    }
    const caminhoAlvo =
      resposta.alvoId === painel.id ? "." : d.caminho(painel.id, resposta.alvoId);
    const item = { t: instante };
    if (evento) item.evento = evento;
    if (metodo) {
      if (caminhoAlvo && caminhoAlvo !== ".") item.no = caminhoAlvo;
      item.metodo = metodo;
      if (dados?.length) item.dados = dados;
    }
    mudarEventos("Juntar evento de animação", (lista) => lista.push(item));
  });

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

  let chaveDaRegua = "";
  let agulha = null;
  let marcasEl = [];
  /** @param {object} estado */
  function desenharRegua({ duracao, tempo, chaves }) {
    const onde = (instante) => `${(instante / (duracao || 1)) * 100}%`;
    const chave = JSON.stringify([duracao, chaves]);
    if (chave !== chaveDaRegua || !agulha) {
      chaveDaRegua = chave;
      const passo = [0.1, 0.25, 0.5, 1, 2, 5, 10].find((cada) => duracao / cada <= 12) ?? 20;
      const riscos = Array.from({ length: Math.floor(duracao / passo + 0.001) + 1 }, (_, i) =>
        el(
          "span.risco",
          { style: { left: onde(i * passo) } },
          `${+(i * passo).toFixed(2)}`.replace(".", ","),
        ),
      );
      marcasEl = chaves.map((instante) => {
        const m = el("i.marca", { style: { left: onde(instante) } });
        m._t = instante;
        return m;
      });
      agulha = el("b.agulha-poses", { style: { left: onde(tempo) } });
      regua.replaceChildren(...riscos, ...marcasEl, agulha);
    }
    agulha.style.left = onde(tempo);
    for (const m of marcasEl) m.classList.toggle("aqui", Math.abs(m._t - tempo) < PASSO / 2);
    regua.setAttribute("aria-valuemin", "0");
    regua.setAttribute("aria-valuemax", duracao.toFixed(2));
    regua.setAttribute("aria-valuenow", tempo.toFixed(2));
    regua.setAttribute("aria-valuetext", emSegundos(tempo));
  }

  let chaveDosEventos = "";
  let marcasEventosEl = [];
  /** @param {object} estado */
  function desenharEventos({ duracao, tempo }) {
    const listaEv = eventosDaAnimacao();
    const onde = (instante) => `${(instante / (duracao || 1)) * 100}%`;
    const chave = JSON.stringify([duracao, listaEv]);
    if (chave !== chaveDosEventos) {
      chaveDosEventos = chave;
      marcasEventosEl = listaEv.map((ev) => {
        const rotulo = ev.metodo ? `${ev.metodo}()` : ev.evento;
        const b = el(
          "button.marca-evento",
          {
            type: "button",
            style: { left: onde(ev.t) },
            title: `${emSegundos(ev.t)} · ${rotulo}${ev.no ? ` (${ev.no})` : ""}`,
            onclick: () => pedir("irPara", ev.t, false),
          },
          rotulo,
        );
        b._t = ev.t;
        return b;
      });
      faixaEventos.replaceChildren(
        el("span.rotulo-eventos", listaEv.length ? "" : "Eventos (chamar / sinal)"),
        ...marcasEventosEl,
      );
    }
    for (const b of marcasEventosEl) b.classList.toggle("aqui", Math.abs(b._t - tempo) < PASSO / 2);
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
      el(
        "div.lista-eventos",
        el(
          "div.valor",
          el("strong.cresce", "Eventos por frame"),
          botao("Evento aqui", novoEvento, {
            icone: "mais",
            classe: "cheio",
            dica: "Chama um método ou emite um sinal neste instante da animação",
          }),
        ),
        ...eventosDaAnimacao().map((ev, idx) =>
          el(
            "div.item-evento",
            el(
              "button.bt",
              {
                type: "button",
                class: "t-ev",
                title: "Ir para este instante",
                onclick: () => pedir("irPara", ev.t, false),
              },
              emSegundos(ev.t),
            ),
            el(
              "span.nome-ev",
              { title: ev.metodo ? `${ev.no || "."}.${ev.metodo}()` : ev.evento },
              ev.metodo ? `${ev.metodo}()` : ev.evento,
            ),
            botao("", () => mudarEventos("Tirar evento de animação", (l) => l.splice(idx, 1)), {
              icone: "fechar",
              dica: "Remover evento",
            }),
          ),
        ),
      ),
    );
    if (comFoco) lado.querySelector(`[aria-label="${CSS.escape(comFoco)}"]`)?.focus();
  }

  let chaveDaBarra = "";
  let tempoBarra = null;
  /** @param {object} estado */
  function desenharBarra({ toca, tempo, duracao, desfaz, refaz, mudou: porGravar }) {
    const no = noDe();
    const chave = JSON.stringify([
      no?.nome ?? "",
      painel.nome,
      painel.animacoes,
      toca,
      duracao,
      desfaz,
      refaz,
      porGravar,
      painel.aGravar,
    ]);
    if (chave === chaveDaBarra && tempoBarra) {
      tempoBarra.textContent = emSegundos(tempo);
      return;
    }
    chaveDaBarra = chave;
    const naBarra = barra.contains(document.activeElement)
      ? document.activeElement.getAttribute("aria-label")
      : null;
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
    tempoBarra = el("span.fraco.tempo-poses", emSegundos(tempo));
    const abas = acoes.abasAnimacao?.("poses", painel.id);
    barra.replaceChildren(
      ...(abas ? [abas, el("span.risca")] : []),
      icone("personagem"),
      el("strong.quem-anima", { title: painel.ficheiro }, no?.nome ?? ""),
      qual,
      botao("", nova, { icone: "mais", dica: "Animação nova" }),
      el("span.risca"),
      botao(
        "",
        () => pedir("irPara", painel.estado?.tempo ?? tempo, !(painel.estado?.toca ?? toca)),
        {
          icone: toca ? "pausa" : "jogar",
          dica: toca ? "Pausa (Espaço)" : "Tocar (Espaço)",
        },
      ),
      tempoBarra,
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
    if (naBarra) barra.querySelector(`[aria-label="${CSS.escape(naBarra)}"]`)?.focus();
  }

  /** @param {object} estado */
  function mostrar(estado) {
    painel.estado = estado;
    // a tocar, só anda a agulha e o relógio: não se refazem botões nem painéis 60 vezes por segundo
    desenharBarra(estado);
    desenharRegua(estado);
    desenharEventos(estado);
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
    chaveDaBarra = "";
    chaveDaRegua = "";
    chaveDosEventos = "";
    chaveDaLista = "";
    tempoBarra = null;
    agulha = null;
    marcasEl = [];
    marcasEventosEl = [];
    E.vista?.poses("fechar", guardar);
    caixa.hidden = puxa.hidden = nota.hidden = true;
  }
  const fecharPerguntando = tenta(async () => {
    if (painel.estado?.toca) await pedir("irPara", painel.estado.tempo, false);
    if (await podeLargar()) fechar();
  });
  const pararOuFechar = () => {
    if (painel.estado?.toca) pedir("irPara", painel.estado.tempo, false);
    else fecharPerguntando();
  };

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
    if (key === "Escape") return pararOuFechar;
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
    else if (painel.estado) {
      chaveDosEventos = "";
      desenharEventos(painel.estado);
      if (!painel.estado.toca) desenharLado(painel.estado);
    }
  });
  quando("aba", () => fechar(true));

  return {
    el: caixa,
    puxa,
    nota,
    abrirNo,
    fechar: () => fechar(true),
    pararOuFechar,
    tocarOuPausar: () =>
      painel.estado && pedir("irPara", painel.estado.tempo, !painel.estado.toca),
    mudou,
    painel,
    /** Ctrl+Z e Ctrl+Y em qualquer sítio, enquanto se editam poses. @param {number} quanto */
    andarNosPassos: (quanto) => pedir("andarNosPassos", quanto),
    get aberto() {
      return painel.id !== null;
    },
  };
}
