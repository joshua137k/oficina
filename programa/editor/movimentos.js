// O painel Movimentos: procura entre os movimentos prontos (Mesh2Motion e mocap) e mostra cada um no boneco escolhido, na cena ou no
// visualizador de modelos. Só ao juntar é que se escreve alguma coisa: nasce um «-animado.glb» e o nó passa a usá-lo.
import { BASE, api, avisar, botao, el, icone, lembrar, nomeDe, puxador, tenta } from "./base.js";
import { E, dizer, doc, infoDe, lerFicheiros, quando, valorDe } from "./estado.js";

const ASSUNTOS = {
  abilities: "Habilidades",
  activities: "Atividades",
  combat: "Combate",
  defense: "Defesa",
  melee: "Corpo a corpo",
  ranged: "À distância",
  reactions: "Reações",
  unarmed: "Sem armas",
  emotes: "Gestos",
  emotions: "Emoções",
  idles: "Parado",
  locomotion: "Andar e correr",
  zombie: "Zombie",
  jump: "Saltos",
  dance: "Dança",
  sports: "Desporto",
};
const RIGS = {
  human: "pessoa",
  fox: "raposa",
  horse: "cavalo",
  bird: "pássaro",
  dragon: "dragão",
  kaiju: "kaiju",
  shark: "tubarão",
  snake: "cobra",
  spider: "aranha",
};
const PAGINA = 60;
const limpo = (n) => n.replaceAll("_", " ");
const seg = (v) => (Math.round(v * 10) / 10).toLocaleString("pt-PT") + " s";

export function painelMovimentos(acoes) {
  // alvo: { id, ficheiro, vista }: um nó da cena (id) ou um ficheiro aberto no visualizador (id null)
  const M = {
    alvo: null,
    rig: null,
    certos: 0,
    total: 0,
    itens: [],
    quantos: 0,
    assuntos: {},
    texto: "",
    assunto: "",
    livres: false,
    ve: null,
    toca: false,
    t: 0,
    velocidade: 1,
    cesto: new Set(),
  };
  let rigDaProcura = null;
  let vezAlvo = 0;
  let vezLista = 0;
  let vezVer = 0;
  let vezJunta = false;
  let lista;
  let lado;
  let conta;
  let tempo;
  let leTempo;
  let bToca;
  const caixa = el("section.fundo.linha-tempo.movimentos", {
    "aria-label": "Movimentos",
    hidden: true,
  });
  const barra = el("div.cabeca");
  const corpo = el("div");
  const nota = el(
    "span.isolado",
    { hidden: true, role: "status" },
    "Estás a ver um movimento, não a cena",
  );
  const altura = () => lembrar.ler("movimentos", 260);
  const porAltura = () => {
    caixa.style.height = altura() + "px";
  };
  const puxa = puxador(
    "h",
    () => caixa.offsetHeight,
    (h, dy) => {
      lembrar.por("movimentos", Math.max(150, Math.min(innerHeight - 320, h - dy)));
      porAltura();
    },
  );
  puxa.hidden = true;
  caixa.append(barra, corpo);
  const noDe = () => (M.alvo?.id == null ? null : (doc()?.no(M.alvo.id) ?? null));
  const item = (n) => M.itens.find((i) => i.nome === n);

  // ---------- o boneco ----------
  async function comecar(alvo) {
    const v = ++vezAlvo;
    pararDeVer();
    E.linha.fechar();
    E.estados.fechar();
    E.poses.fechar();
    Object.assign(M, { alvo, rig: null, itens: [], cesto: new Set() });
    caixa.hidden = puxa.hidden = false;
    porAltura();
    desenhar("A ver os ossos do modelo…");
    let r;
    try {
      const ossos = await alvo.vista.ossos(alvo.id);
      r = { ossos: ossos.length, ...(await api("esqueleto", { ossos })) };
    } catch (e) {
      if (v === vezAlvo) desenhar("Não consegui ler os ossos deste modelo: " + e.message);
      return;
    }
    if (v !== vezAlvo) return;
    Object.assign(M, { rig: r.rig, certos: r.certos, total: r.total });
    if (!r.rig)
      return desenhar(
        r.ossos
          ? `Estes movimentos não servem neste modelo: só ${r.certos} dos ${r.total} ossos têm o nome que eles usam. Servem nos bonecos do Mesh2Motion e nos personagens feitos pela Oficina.`
          : "Este modelo não tem ossos. Põe-lhos no Mesh2Motion ou no Blender e abre-o outra vez.",
      );
    if (r.rig !== rigDaProcura) {
      rigDaProcura = r.rig;
      M.texto = M.assunto = "";
    } // o que se procurava era para outro esqueleto
    desenhar();
    await procurar();
  }
  const abrirNo = tenta(async (id) => {
    const n = doc()?.no(id);
    const f = n && valorDe(n, "ficheiro");
    if (!f) throw new Error("escolhe primeiro o ficheiro deste modelo no Inspetor");
    if (M.alvo?.id === id && M.alvo.ficheiro === f && M.alvo.vista === E.vista) return;
    await acoes.fila();
    if (!E.vista) throw new Error("a vista 3D não está aberta");
    await comecar({ id, ficheiro: f, vista: E.vista });
  });
  const abrirFicheiro = tenta((ficheiro, vista) => comecar({ id: null, ficheiro, vista }));
  function fechar() {
    if (!M.alvo) return;
    vezAlvo++;
    pararDeVer();
    M.alvo = null;
    caixa.hidden = puxa.hidden = true;
  }

  // ---------- procurar ----------
  async function procurar(mais = false) {
    const v = ++vezLista;
    const r = await api("movimentos", {
      rig: M.rig,
      texto: M.texto,
      assunto: M.assunto,
      livres: M.livres,
      desde: mais ? M.itens.length : 0,
      limite: PAGINA,
    });
    if (v !== vezLista || !M.alvo) return;
    M.quantos = r.total;
    M.assuntos = r.assuntos;
    M.itens = mais ? [...M.itens, ...r.itens] : r.itens;
    desenharLista(mais);
  }

  // ---------- ver no boneco ----------
  const ver = tenta(async (nome) => {
    const i = item(nome);
    const a = M.alvo;
    const v = ++vezVer;
    if (!i || !a) return;
    const r = await fetch(`${BASE}movimento/${M.rig}/${encodeURIComponent(nome)}`);
    if (!r.ok) throw new Error("não consegui ler este movimento");
    const dados = await r.arrayBuffer();
    if (v !== vezVer || a !== M.alvo) return;
    await a.vista.ensaiar(a.id, dados, { ciclo: true, velocidade: M.velocidade });
    if (v !== vezVer) return;
    M.ve = i;
    M.t = 0;
    M.toca = true;
    nota.hidden = a.id === null;
    marcar();
    desenharLado();
  });
  function pararDeVer() {
    vezVer++;
    if (!M.ve) return;
    M.alvo?.vista.ensaiar(null);
    M.ve = null;
    M.toca = false;
    nota.hidden = true;
    if (lista) {
      marcar();
      desenharLado();
    }
  }
  const tocar = () => {
    if (!M.ve) return;
    M.toca = !M.toca;
    M.alvo.vista.ensaioEm(null, M.toca, M.velocidade);
    verTempo();
  };
  /** Dito pela vista em cada fotograma. t é null se o boneco desapareceu. */
  function instante(t, toca) {
    if (!M.ve) return;
    if (t === null) return fechar();
    M.t = t;
    M.toca = toca;
    verTempo();
  }
  function verTempo() {
    if (!M.ve || !tempo?.isConnected) return;
    if (document.activeElement !== tempo || M.toca) tempo.value = M.t;
    leTempo.textContent = `${M.t.toFixed(2).replace(".", ",")} de ${M.ve.duracao.toFixed(2).replace(".", ",")} s`;
    if (bToca.dataset.toca !== String(M.toca)) {
      bToca.dataset.toca = M.toca;
      bToca.replaceChildren(icone(M.toca ? "pausa" : "jogar"));
      bToca.title = M.toca ? "Pausa (Espaço)" : "Tocar (Espaço)";
      bToca.setAttribute("aria-label", bToca.title);
    }
  }

  // ---------- juntar ----------
  const juntar = tenta(async () => {
    const a = M.alvo;
    const nomes = [...M.cesto];
    const d = doc();
    if (!nomes.length || vezJunta) return;
    vezJunta = true;
    try {
      const r = await api("juntarMovimentos", {
        id: E.p.id,
        caminho: a.ficheiro,
        rig: M.rig,
        nomes,
      });
      pararDeVer();
      const quais =
        r.juntos.length === 1 ? `«${limpo(r.juntos[0])}»` : `${r.juntos.length} movimentos`;
      if (!r.juntos.length)
        return avisar(
          nomes.length === 1
            ? "O modelo já tem este movimento"
            : "O modelo já tem estes movimentos",
        );
      await lerFicheiros();
      M.cesto.clear();
      if (a.id === null) {
        a.ficheiro = r.caminho;
        avisar(`${quais} em ${nomeDe(r.caminho)}`);
        fechar();
        return void (await acoes.abrir(r.caminho));
      }
      a.ficheiro = r.caminho;
      if (doc() === d && d.no(a.id))
        d.mudar("Juntar movimentos", () => {
          const n = d.no(a.id);
          n.props = {
            ...n.props,
            ficheiro: r.caminho,
            ...(valorDe(n, "animacao") ? {} : { animacao: r.juntos[0] }),
          };
        });
      avisar(`${quais} em ${nomeDe(r.caminho)}`);
      desenhar();
      desenharLista();
    } finally {
      vezJunta = false;
    }
  });

  // ---------- desenho ----------
  function desenhar(mensagem = null) {
    const n = noDe();
    const titulo = n?.nome ?? nomeDe(M.alvo.ficheiro);
    const abas = acoes.abasAnimacao?.("movimentos", M.alvo?.id);
    barra.replaceChildren(
      ...(abas ? [abas, el("span.risca")] : []),
      icone("personagem"),
      el("strong.quem-anima", { title: M.alvo.ficheiro }, titulo),
    );
    const fecha = botao("", fechar, { icone: "fechar", dica: "Fechar os movimentos" });
    if (mensagem) {
      lista = null;
      barra.append(el("span.cresce"), fecha);
      corpo.className = "vazio";
      corpo.replaceChildren(el("p", mensagem));
      return;
    }
    let espera;
    const q = el("input.campo.procura", {
      type: "search",
      value: M.texto,
      placeholder: "Procurar: andar, espada, dança",
      "aria-label": "Procurar movimentos",
      oninput: () => {
        M.texto = q.value;
        clearTimeout(espera);
        espera = setTimeout(tenta(procurar), 200);
      },
      onkeydown: (e) => {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          lista.querySelector(".quem-e")?.focus();
        }
      },
    });
    const s = el("select.campo.assunto", {
      "aria-label": "Assunto",
      onchange: () => {
        M.assunto = s.value;
        tenta(procurar)();
      },
    });
    const livres = el(
      "label.caixa-texto",
      {
        title:
          "Só os que se podem usar num jogo à venda. Esconde os de licença não comercial ou por confirmar",
      },
      el("input", {
        type: "checkbox",
        checked: M.livres,
        onchange: (e) => {
          M.livres = e.target.checked;
          tenta(procurar)();
        },
      }),
      "Só uso comercial",
    );
    conta = el("span.fraco", { role: "status" });
    barra.append(
      el(
        "span.fraco.ossos",
        { title: "Quantos ossos do movimento existem neste modelo" },
        `${RIGS[M.rig] ?? M.rig}, ${M.certos} de ${M.total} ossos`,
      ),
      el("span.risca"),
      q,
      s,
      livres,
      el("span.cresce"),
      conta,
      M.alvo.id === null
        ? ""
        : botao("", () => E.vista?.focar(M.alvo.id), {
            icone: "procurar",
            dica: "Focar este modelo na vista (F)",
          }),
      fecha,
    );
    lista = el("div.lista-mov", { role: "group", "aria-label": "Movimentos encontrados" });
    lado = el("div.lado-chave");
    corpo.className = "corpo-mov";
    corpo.replaceChildren(lista, lado);
    desenharLado();
  }
  function linhaDe(i) {
    const c = el("input", {
      type: "checkbox",
      checked: M.cesto.has(i.nome),
      "aria-label": "Escolher " + limpo(i.nome),
      onchange: () => {
        c.checked ? M.cesto.add(i.nome) : M.cesto.delete(i.nome);
        desenharLado();
      },
    });
    return el(
      "div.mov",
      { "data-nome": i.nome },
      c,
      el(
        "button.quem-e",
        {
          type: "button",
          "aria-pressed": "false",
          title: "Ver no modelo",
          onclick: () => ver(i.nome),
        },
        el("strong", limpo(i.nome)),
      ),
      el("small", i.livre ? i.fonte : [icone("aviso"), i.fonte]),
      el("small", seg(i.duracao)),
    );
  }
  function desenharLista(mais = false) {
    if (!lista) return;
    const s = barra.querySelector(".assunto");
    const ha = Object.entries(M.assuntos).sort((a, b) => b[1] - a[1]);
    s.hidden = !ha.length;
    s.replaceChildren(
      el("option", { value: "" }, "Todos os assuntos"),
      ...ha.map(([k, n]) =>
        el("option", { value: k, selected: k === M.assunto }, `${ASSUNTOS[k] ?? k} (${n})`),
      ),
    );
    conta.textContent =
      M.quantos === 1 ? "1 movimento" : `${M.quantos.toLocaleString("pt-PT")} movimentos`;
    lista.querySelector(".mais-mov")?.remove();
    if (mais) lista.append(...M.itens.slice(lista.children.length).map(linhaDe));
    else {
      lista.replaceChildren(...M.itens.map(linhaDe));
      lista.scrollTop = 0;
    }
    if (!M.itens.length)
      lista.replaceChildren(
        el("p.fraco.nada", "Nenhum com estas palavras. Tenta uma só, em português ou em inglês."),
      );
    if (M.itens.length < M.quantos)
      lista.append(
        botao(
          `Mostrar mais ${Math.min(PAGINA, M.quantos - M.itens.length)}`,
          tenta(() => procurar(true)),
          { classe: "cheio mais-mov" },
        ),
      );
    marcar();
  }
  function marcar() {
    for (const l of lista.querySelectorAll(".mov")) {
      const v = l.dataset.nome === M.ve?.nome;
      l.classList.toggle("sel", v);
      l.querySelector(".quem-e").setAttribute("aria-pressed", String(v));
    }
  }
  function desenharLado() {
    const L = [];
    if (M.ve) {
      bToca = botao("", tocar, { icone: "pausa", dica: "Pausa (Espaço)" });
      delete bToca.dataset.toca;
      leTempo = el("span.fraco");
      tempo = el("input", {
        type: "range",
        min: 0,
        max: M.ve.duracao,
        step: "any",
        value: M.t,
        "aria-label": "Instante do movimento",
        oninput: () => {
          M.toca = false;
          M.t = +tempo.value;
          M.alvo.vista.ensaioEm(M.t, false, M.velocidade);
          verTempo();
        },
      });
      const v = el(
        "select.campo",
        {
          "aria-label": "Velocidade",
          onchange: () => {
            M.velocidade = +v.value;
            M.alvo.vista.ensaioEm(null, M.toca, M.velocidade);
          },
        },
        [0.25, 0.5, 1, 1.5, 2].map((x) =>
          el("option", { value: x, selected: x === M.velocidade }, x.toLocaleString("pt-PT") + "×"),
        ),
      );
      L.push(
        el("strong", limpo(M.ve.nome)),
        tempo,
        el(
          "div.valor",
          bToca,
          botao("", pararDeVer, { icone: "parar", dica: "Parar: o modelo volta ao que é (Esc)" }),
          v,
          leTempo,
        ),
        el("p.fraco", `${M.ve.fonte}. ${M.ve.licenca}.`),
      );
    } else
      L.push(
        el(
          "p.fraco",
          "Carrega num movimento para o ver no modelo. Marca os que queres e junta-os.",
        ),
      );
    if (M.cesto.size)
      L.push(
        el(
          "ul.cesto",
          { "aria-label": "Escolhidos" },
          [...M.cesto].map((n) =>
            el(
              "li",
              el("span", limpo(n)),
              botao(
                "",
                () => {
                  M.cesto.delete(n);
                  const c = lista.querySelector(`[data-nome="${CSS.escape(n)}"] input`);
                  if (c) c.checked = false;
                  desenharLado();
                },
                { icone: "fechar", dica: "Tirar " + limpo(n) },
              ),
            ),
          ),
        ),
      );
    if (M.cesto.size)
      L.push(
        botao(
          M.cesto.size === 1 ? "Juntar 1 ao modelo" : `Juntar ${M.cesto.size} ao modelo`,
          juntar,
          { icone: "mais", classe: "forte" },
        ),
      );
    lado.replaceChildren(...L);
    verTempo();
  }

  caixa.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && M.ve && !e.target.matches("input[type=search]")) {
      e.preventDefault();
      e.stopPropagation();
      return pararDeVer();
    }
    if (!e.target.matches(".quem-e")) return;
    const l = [...lista.querySelectorAll(".quem-e")];
    const i = l.indexOf(e.target);
    const vai = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: l.length - 1 }[e.key];
    if (vai !== undefined) {
      e.preventDefault();
      e.stopPropagation();
      if (vai < 0) return barra.querySelector(".procura").focus();
      const b = l[Math.min(vai, l.length - 1)];
      b.focus();
      b.click();
    } else if (e.key === " " && M.ve) {
      e.preventDefault();
      e.stopPropagation();
      tocar();
    }
  });

  // segue o boneco escolhido; um nó de outro tipo não o fecha
  quando("escolha", () => {
    const n = doc()?.escolhido;
    if (
      !caixa.hidden &&
      M.alvo?.id !== null &&
      n &&
      doc().escolhidos.length === 1 &&
      infoDe(n).tipo === "Modelo" &&
      valorDe(n, "ficheiro")
    )
      abrirNo(n._id);
  });
  quando("doc", () => {
    if (caixa.hidden || M.alvo.id === null) return;
    const n = noDe();
    if (!n) return fechar();
    const f = valorDe(n, "ficheiro");
    if (f !== M.alvo.ficheiro) return f ? abrirNo(n._id) : fechar();
    const t = barra.querySelector(".quem-anima");
    if (t && t.textContent !== n.nome) t.textContent = n.nome;
  });
  quando("aba", () => {
    if (M.alvo && (M.alvo.id === null || !noDe())) fechar();
  });

  return {
    el: caixa,
    puxa,
    nota,
    abrirNo,
    abrirFicheiro,
    fechar,
    pararDeVer,
    instante,
    estado: M,
    get aberto() {
      return !caixa.hidden;
    },
  };
}
