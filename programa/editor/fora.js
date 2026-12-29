// O jogo fora do editor: no navegador, no telemóvel por QR, e com o servidor do projeto a correr.
// Abrir à rede e correr um servidor pedem sempre confirmação; enquanto duram, há um aviso em cima, com o botão para fechar.
import { api, avisar, botao, confirmar, dialogo, el, menuDe, tenta } from "./base.js";
import { E, doc } from "./estado.js";

/** acoes: { guardarTudo, jogar(cena, { dois }), parar() }. Devolve o botão e os avisos para a barra de cima. */
export function foraDoEditor({ guardarTudo, jogar, parar: pararJogo }) {
  let rede = E.p.rede ?? null;
  let servidor = null;
  const jogo = E.p.tipo === "jogo";
  const id = E.p.id;
  const bRede = botao("", () => mostrarRede(), { icone: "telemovel", classe: "ligado" });
  const bServidor = botao("Servidor", (e) => menuDe(e.currentTarget, doServidor()), {
    icone: "servidor",
    classe: "ligado",
    dica: "O servidor do projeto está a correr",
  });
  const pintar = () => {
    bRede.hidden = !rede;
    bServidor.hidden = !servidor?.corre;
    if (rede) {
      bRede.querySelector("span").textContent =
        "Na rede" + (rede.aparelhos ? ` (${rede.aparelhos})` : "");
      bRede.title = `Este projeto está visível em ${rede.ip}. ${rede.aparelhos === 1 ? "Já abriu num aparelho." : rede.aparelhos ? `Já abriu em ${rede.aparelhos} aparelhos.` : "Ainda ninguém o abriu."} Carrega para ver o código ou fechar.`;
    }
  };
  bRede.append(el("span"));
  const verServidor = async () => {
    try {
      servidor = await api("servidor", { id });
    } catch (e) {
      servidor = { erro: e.message };
    }
    if (E.p?.id === id) pintar();
    return servidor;
  };

  const noBrowser = tenta(async (cena = "") => {
    await guardarTudo();
    await api("abrirNoBrowser", { id, cena });
    avisar("Aberto no navegador. Recarrega sozinho quando um ficheiro muda.");
  });

  // ---------- o save, igual no editor e no navegador ----------
  const PESO = (n) => (n < 1024 ? `${n} letras` : `${(n / 1024).toFixed(1).replace(".", ",")} KB`);
  const dia = (t) =>
    new Date(t).toLocaleString("pt-PT", { dateStyle: "short", timeStyle: "short" });
  const verSave = tenta(async () => {
    const parou = await pararJogo(); // a correr, o jogo voltava a escrever o que tem na memória
    if (parou) await new Promise((r) => setTimeout(r, 400)); // o último save do jogo ainda vem a caminho
    const s = await api("save", { id });
    const quer = await dialogo(
      "Save do jogo",
      (fechar) =>
        [
          el(
            "p",
            s.chaves
              ? `Guardado a ${dia(s.quando)}, ${PESO(s.tamanho)}. É o mesmo no editor e no navegador deste PC.`
              : "Este jogo ainda não guardou nada.",
          ),
          el(
            "p.fraco",
            "O telemóvel e o segundo jogador têm cada um o seu. Só entra o que o jogo escreve em localStorage, que é onde o motor guarda o progresso. Se o jogo estiver aberto no navegador, fecha-o antes de mexer aqui.",
          ),
          s.copias.length > 0 && el("h3", "Cópias"),
          s.copias.length > 0 &&
            el(
              "ul.copias-save",
              s.copias.map((c) =>
                el(
                  "li",
                  el("span", dia(c.quando), el("small", `${c.porque}, ${PESO(c.tamanho)}`)),
                  botao("Repor", () => fechar({ copia: c.nome }), { classe: "cheio" }),
                ),
              ),
            ),
        ].filter(Boolean),
      {
        pe: (fechar) =>
          [
            s.chaves > 0 &&
              botao("Começar do zero", () => fechar({ zero: true }), { classe: "cheio perigo" }),
            botao("Fechar", () => fechar(null), { classe: "forte" }),
          ].filter(Boolean),
      },
    );
    if (quer?.copia) {
      await api("saveRepor", { id, copia: quer.copia });
      avisar("Save reposto. O que estava ficou nas cópias.");
    }
    if (
      quer?.zero &&
      (await confirmar(
        "Começar o jogo do zero?",
        "O save sai do editor e do navegador. Fica uma cópia, que podes repor aqui.",
        [{ texto: "Começar do zero", valor: true, perigo: true }],
      ))
    ) {
      await api("saveDoZero", { id, confirmado: true });
      avisar("Da próxima vez o jogo começa do zero. O save ficou nas cópias.");
    }
  });

  // ---------- as bases de dados (AppBridge.db) ----------
  const verDados = tenta(async () => {
    await guardarTudo();
    const bases = await api("dados", { id });
    const linhasDe = (tabela) => (tabela.linhas === 1 ? "1 linha" : `${tabela.linhas} linhas`);
    const zero = await dialogo(
      "Bases de dados",
      () => [
        el(
          "p",
          bases.length
            ? "O que ficou guardado com AppBridge.db() ao correr aqui. É o mesmo no editor e no navegador deste PC."
            : "Ainda não há nenhuma. Nascem quando o projeto usa AppBridge.db() ao correr.",
        ),
        el(
          "p.fraco",
          "São dados de ensaio: a app compilada começa com os dela. O telemóvel e o segundo jogador têm os seus.",
        ),
        ...bases.flatMap((base) => [
          el("h3", base.nome),
          el(
            "ul.copias-save",
            base.tabelas.map((tabela) =>
              el("li", el("span", tabela.nome, el("small", linhasDe(tabela)))),
            ),
          ),
        ]),
      ],
      {
        pe: (fechar) =>
          [
            bases.length > 0 &&
              botao("Esvaziar tudo", () => fechar(true), { classe: "cheio perigo" }),
            botao("Fechar", () => fechar(null), { classe: "forte" }),
          ].filter(Boolean),
      },
    );
    if (!zero) return;
    const certeza = await confirmar(
      "Esvaziar as bases de dados?",
      "O projeto volta a começar sem dados neste PC. O que lá está fica guardado ao lado, em .oficina\\bases.",
      [{ texto: "Esvaziar", valor: true, perigo: true }],
    );
    if (!certeza) return;
    await pararJogo();
    await api("dadosDoZero", { id, confirmado: true });
    avisar("Bases de dados vazias.");
  });

  // ---------- telemóvel ----------
  const fecharRede = tenta(async () => {
    await api("foraDaRede");
    avisar("Fechado: já não se vê na rede");
  });
  const mostrarRede = tenta(async () => {
    if (!rede) return;
    const v = await dialogo(
      "Abrir no telemóvel",
      () => {
        const qr = el("div.qr");
        qr.innerHTML = rede.qr; // vem do núcleo da Oficina, nunca do projeto
        return [
          el(
            "div.com-qr",
            qr,
            el(
              "div",
              el(
                "p",
                "Aponta a câmara do telemóvel ao código. O telemóvel tem de estar na mesma rede.",
              ),
              el("p", el("code.endereco", rede.endereco)),
              botao(
                "Copiar endereço",
                tenta(async () => {
                  await navigator.clipboard.writeText(rede.endereco);
                  avisar("Endereço copiado");
                }),
                { icone: "ficheiro", classe: "cheio" },
              ),
              el(
                "p.fraco",
                "O jogo recarrega sozinho quando um ficheiro muda. Fecha-se quando saíres do projeto.",
              ),
              el(
                "p.fraco",
                "Não abre? O Windows pode ter perguntado se o Node pode usar a rede: aceita só em redes privadas. Numa rede de convidados os aparelhos podem não se ver uns aos outros.",
              ),
              rede.portaMudou &&
                el(
                  "p",
                  "A porta de sempre estava ocupada: desta vez o jogo não vê o que guardou antes neste telemóvel.",
                ),
            ),
          ),
        ];
      },
      {
        largo: true,
        pe: (fechar) => [
          botao("Fechar à rede", () => fechar("fora"), { classe: "cheio perigo" }),
          botao("Continuar aberto", () => fechar(null), { classe: "forte" }),
        ],
      },
    );
    if (v === "fora") await fecharRede();
  });
  const abrirRede = tenta(async () => {
    if (rede) return mostrarRede();
    await guardarTudo();
    const l = await api("redes");
    const cena = jogo && doc() ? doc().ficheiro : null;
    if (!l.length) throw new Error("este PC não está ligado a nenhuma rede");
    const r = await dialogo(
      "Abrir à rede?",
      (fechar, d) => {
        const s = el(
          "select.campo",
          { name: "ip" },
          l.map((x) => el("option", { value: x.ip }, x.texto)),
        );
        const o =
          cena &&
          el(
            "select.campo",
            { name: "cena" },
            el("option", { value: "" }, "O jogo todo"),
            el(
              "option",
              { value: cena },
              `Só a cena aberta (${cena.replace(/^cenas\/|\.cena\.json$/g, "")})`,
            ),
          );
        d.ler = () => ({ ip: s.value, cena: o ? o.value : "" });
        return [
          el(
            "p",
            "Enquanto estiver aberto, quem estiver na mesma rede e tiver o endereço do código pode ver este jogo e os ficheiros dele.",
          ),
          el(
            "p.fraco",
            "Só este projeto, só para ler. O editor, os outros projetos e as pastas do servidor e do backoffice não saem deste PC.",
          ),
          servidor?.corre &&
            el("p", "O servidor do projeto está a correr: quem abrir o jogo também se liga a ele."),
          el("label.linha-campo", el("span", "Rede"), s),
          o && el("label.linha-campo", el("span", "O que se abre"), o),
          el(
            "p.fraco",
            "Assim, sem https, o telemóvel não deixa o jogo usar a câmara, o microfone nem os sensores de movimento.",
          ),
        ];
      },
      {
        pe: (fechar, d) => [
          botao("Cancelar", () => fechar(null), { classe: "cheio" }),
          botao("Abrir à rede", () => fechar(d.ler()), { classe: "forte" }),
        ],
      },
    );
    if (!r) return;
    rede = await api("naRede", { id, ...r, confirmado: true });
    pintar();
    return mostrarRede();
  });

  // ---------- servidor do projeto ----------
  /** true: o servidor está a correr. Da primeira vez, e quando o comando muda, pergunta. */
  async function arrancar() {
    const s = await verServidor();
    if (!s) throw new Error("este projeto não tem servidor. Diz qual é em Projeto, Definições");
    if (s.erro) throw new Error(s.erro);
    if (s.corre) return true;
    if (
      !s.aceite &&
      !(await confirmar(
        "Correr o servidor deste projeto?",
        `Vai correr neste PC, com os teus direitos: ${s.comando}. Só o faças se confias neste projeto. Não volto a perguntar, a não ser que o comando mude.`,
        [{ texto: "Correr", valor: true, forte: true }],
      ))
    )
      return false;
    servidor = await api("servidorArrancar", { id, confirmado: true });
    pintar();
    avisar("Servidor a correr. Os registos estão na Saída.");
    return true;
  }
  const parar = tenta(async () => {
    await api("servidorParar", { id });
  });
  const doServidor = () => [
    { texto: `Porta ${servidor.naPorta}`, desligado: true },
    {
      texto: "Recomeçar o servidor",
      icone: "recarregar",
      fn: tenta(async () => {
        await api("servidorParar", { id });
        await arrancar();
      }),
    },
    { texto: "Parar o servidor", icone: "parar", fn: parar },
  ];
  const dois = tenta(async () => {
    if (servidor && !servidor.corre && !(await arrancar())) return;
    await jogar(null, { dois: true });
  });

  const b = botao(
    "Abrir",
    tenta(async (e) => {
      const alvo = e.currentTarget;
      const s = await verServidor();
      const cena = jogo && doc()?.ficheiro;
      menuDe(
        alvo,
        [
          { texto: jogo ? "O jogo, no navegador" : "No navegador", icone: "fora", fn: () => noBrowser() },
          jogo && {
            texto: "Só esta cena, no navegador",
            icone: "cena",
            desligado: !cena,
            fn: () => noBrowser(cena),
          },
          {
            texto: rede ? "Ver o código QR" : "No telemóvel, por QR",
            icone: "telemovel",
            fn: abrirRede,
          },
          rede && { texto: "Fechar à rede", icone: "parar", fn: fecharRede },
          "-",
          { texto: "Jogar com 2 janelas", icone: "aparelhos", fn: dois },
          { texto: jogo ? "Save do jogo…" : "O que está no localStorage…", icone: "guardar", fn: verSave },
          { texto: "Bases de dados…", icone: "guardar", fn: verDados },
          s &&
            (s.corre
              ? { texto: "Parar o servidor do projeto", icone: "parar", fn: parar }
              : { texto: "Correr o servidor do projeto", icone: "servidor", fn: tenta(arrancar) }),
        ].filter(Boolean),
      );
    }),
    {
      icone: "fora",
      dica: "Abrir no navegador ou no telemóvel, jogar com 2 janelas, correr o servidor do projeto",
    },
  );

  const ouvir = (d) => {
    if (d.t === "rede") {
      rede = d.rede;
      pintar();
    }
    if (
      d.t === "trabalho" &&
      d.nome === "Servidor do projeto" &&
      d.estado &&
      d.estado !== "a correr"
    ) {
      servidor = null;
      verServidor();
      if (d.estado === "falhou")
        avisar("O servidor do projeto parou com um erro. Vê a Saída.", "erro");
    }
  };
  pintar();
  verServidor();
  return {
    els: [bRede, bServidor, b],
    ouvir,
    /** Ao sair do projeto, nada fica aberto. */ async largar() {
      await Promise.allSettled([
        rede && api("foraDaRede"),
        servidor?.corre && api("servidorParar", { id }),
      ]);
    },
  };
}
