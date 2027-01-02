// Painel leve «Resumo / Ensaios da IA»: corre ensaios/*.json num clique, mostra notas dos nós e checkpoints.
import { api, avisar, botao, confirmar, el, lembrar, perguntar, puxador, tenta } from "./base.js";
import { E, doc, quando } from "./estado.js";

/**
 * Formata uma data ISO em hora legível curta (DD/MM HH:MM).
 * @param {string} iso
 * @returns {string}
 */
function quandoCurto(iso) {
  if (!iso) return "";
  return iso.slice(5, 16).replace("T", " ").replace("-", "/");
}

/**
 * Encontra um nó na cena aberta pelo caminho completo ("Raiz/Filho/Neto").
 * @param {string} caminho
 * @returns {object | null}
 */
function noPorCaminho(caminho) {
  const atual = doc();
  if (!atual?.raiz) return null;
  const partes = String(caminho || "").split("/").filter(Boolean);
  let no = atual.raiz;
  const inicio = partes[0] === no.nome ? 1 : 0;
  for (let i = inicio; i < partes.length; i++) {
    no = (no.filhos ?? []).find((filho) => filho.nome === partes[i]);
    if (!no) return null;
  }
  return no;
}

/**
 * Constrói o cartão visual de um ensaio da pasta ensaios/.
 * @param {object} item
 * @param {string | undefined} foto
 * @param {boolean} aCorrer
 * @param {(caminho: string) => void} aoCorrer
 * @param {(caminho: string) => void} aoAbrir
 * @returns {HTMLElement}
 */
function cartaoDeEnsaio(item, foto, aCorrer, aoCorrer, aoAbrir) {
  const ultimo = item.ultimo;
  const badge = ultimo
    ? el("span", { class: ultimo.ok ? "ia-badge-ok" : "ia-badge-mal" }, ultimo.ok ? "PASSOU" : "FALHOU")
    : el("span.ia-badge-neutro", "Por correr");
  const resumoUltimo = ultimo
    ? `${ultimo.passou} ok · ${ultimo.falhou} falhas · ${ultimo.errosConsola} erros`
    : "";
  const detalhe = ultimo
    ? `${resumoUltimo} · ${ultimo.fps ?? "?"} fps · ${quandoCurto(ultimo.quando)}`
    : `${item.passos} passos${item.cena ? " · " + item.cena : ""}`;
  const falhas = (ultimo?.afirmacoes ?? []).filter((itemAf) => !itemAf.passou);
  return el(
    "div.ia-cartao",
    el(
      "div.ia-linha",
      badge,
      el("strong", item.nome),
      el("span.fraco.cresce", detalhe),
      botao("Correr", () => aoCorrer(item.caminho), { icone: "jogar", desligado: aCorrer }),
      botao("Abrir JSON", () => aoAbrir(item.caminho), { classe: "so" }),
    ),
    item.descricao && el("p.fraco", item.descricao),
    falhas.length > 0 &&
      el(
        "div.ia-falhas",
        falhas.map((falha) => el("div.ia-falha", `✗ ${falha.nome}: ${falha.detalhe}`)),
      ),
    foto && el("img.ia-foto", { src: `data:image/png;base64,${foto}`, alt: item.nome }),
  );
}

/**
 * Desenha o conteúdo da aba «Ensaios» dentro do corpo do painel.
 * @param {HTMLElement} corpo
 * @param {object} estado
 * @param {object} comandos
 * @param {string} [avisoAtual]
 */
function renderizarEnsaios(corpo, estado, comandos, avisoAtual = "") {
  const total = estado.ensaios.length;
  const contagem = `${total} ${total === 1 ? "ensaio" : "ensaios"} em ensaios/`;
  const barra = el(
    "div.ia-barra",
    botao("Correr todos", comandos.correrTodos, {
      icone: "jogar",
      classe: "forte",
      desligado: estado.aCorrer || !total,
    }),
    botao("Atualizar", comandos.recarregar, { icone: "recarregar", desligado: estado.aCorrer }),
    el("span.fraco", avisoAtual || contagem),
  );
  if (!total) {
    corpo.replaceChildren(
      barra,
      el(
        "p.fraco",
        "Ainda não há ensaios em ensaios/*.json. Pede à IA para criar ensaios com oficina_ensaios ou oficina_jogar.",
      ),
    );
    return;
  }
  const lista = el(
    "div.ia-lista",
    estado.ensaios.map((item) =>
      cartaoDeEnsaio(item, estado.fotos.get(item.caminho), estado.aCorrer, comandos.correrUm, comandos.abrir),
    ),
  );
  corpo.replaceChildren(barra, lista);
}

/**
 * Desenha o conteúdo da aba «Resumo / Notas» dentro do corpo do painel.
 * @param {HTMLElement} corpo
 * @param {object | null} contexto
 * @param {() => void} aoRecarregar
 * @param {(notaItem: object) => void} aoFocar
 */
function renderizarResumo(corpo, contexto, aoRecarregar, aoFocar) {
  if (!contexto) return;
  const saude = contexto.saude;
  const contagens =
    `${contexto.cenas.length} cenas · ${contexto.guioes.length} guiões · ${contexto.ensaios.length} ensaios`;
  const resumoTxt = `${contagens}${saude ? " · " + saude.resumo : ""}`;
  const barra = el(
    "div.ia-barra",
    botao("Atualizar", aoRecarregar, { icone: "recarregar" }),
    botao("Verificar cenas", () => E.medir?.abrir?.("verificar"), { icone: "visto" }),
    el("span.fraco", resumoTxt),
  );
  if (!contexto.notas.length) {
    corpo.replaceChildren(
      barra,
      el(
        "p.fraco",
        "Nenhum nó tem «Nota» preenchida ainda. Escolhe um nó e escreve uma nota no topo do Inspetor.",
      ),
    );
    return;
  }
  const lista = el(
    "div.ia-lista",
    contexto.notas.map((item) =>
      el(
        "div.ia-cartao.ia-clicavel",
        { onclick: () => aoFocar(item) },
        el(
          "div.ia-linha",
          el("strong", item.no),
          el("span.ia-badge-neutro", item.tipo),
          el("span.fraco.cresce", item.cena),
        ),
        el("p.ia-nota-texto", item.nota),
      ),
    ),
  );
  corpo.replaceChildren(barra, lista);
}

/**
 * Desenha o conteúdo da aba «Checkpoints» dentro do corpo do painel.
 * @param {HTMLElement} corpo
 * @param {object[]} checkpoints
 * @param {() => void} aoCriar
 * @param {() => void} aoRecarregar
 * @param {(ponto: object) => void} aoRestaurar
 */
function renderizarCheckpoints(corpo, checkpoints, aoCriar, aoRecarregar, aoRestaurar) {
  const barra = el(
    "div.ia-barra",
    botao("Guardar checkpoint", aoCriar, { icone: "guardar", classe: "forte" }),
    botao("Atualizar", aoRecarregar, { icone: "recarregar" }),
    el("span.fraco", `${checkpoints.length} checkpoints guardados (fora da pasta do jogo)`),
  );
  if (!checkpoints.length) {
    corpo.replaceChildren(
      barra,
      el("p.fraco", "Ainda não há checkpoints. Cria um aqui ou pede à IA para usar oficina_checkpoint."),
    );
    return;
  }
  const lista = el(
    "div.ia-lista",
    checkpoints.map((ponto) =>
      el(
        "div.ia-cartao",
        el(
          "div.ia-linha",
          el("span", { class: ponto.autor === "ia" ? "ia-badge-neutro" : "ia-badge-ok" }, ponto.autor.toUpperCase()),
          el("strong", ponto.titulo),
          el("span.fraco.cresce", `${quandoCurto(ponto.quando)} · ${ponto.totalFicheiros} ficheiros`),
          botao("Restaurar", () => aoRestaurar(ponto), { icone: "repor" }),
        ),
        ponto.resumo && el("p.fraco", ponto.resumo),
      ),
    ),
  );
  corpo.replaceChildren(barra, lista);
}

/**
 * Cria os comandos de checkpoints e foco de notas do painel IA.
 * @param {HTMLElement} corpo
 * @param {object} estado
 * @param {object} acoes
 * @param {() => Promise<void>} guardarTudo
 * @param {() => void} aoRecarregar
 * @returns {object}
 */
function criarComandosPonte(corpo, estado, acoes, guardarTudo, aoRecarregar) {
  const redesenharChecks = () =>
    renderizarCheckpoints(corpo, estado.checkpoints, ponte.criarManual, aoRecarregar, ponte.restaurar);
  const ponte = {
    focarNota: tenta(async (notaItem) => {
      if (doc()?.ficheiro !== notaItem.cena) await acoes.abrir(notaItem.cena);
      const alvo = noPorCaminho(notaItem.no);
      if (alvo) {
        acoes.escolher([alvo._id]);
        E.vista?.focar(alvo._id);
      }
    }),
    criarManual: tenta(async () => {
      await guardarTudo();
      const dados = await perguntar(
        "Guardar checkpoint",
        [
          { nome: "titulo", rotulo: "Título", valor: "Checkpoint manual", obrigatorio: true },
          { nome: "resumo", rotulo: "Resumo (opcional)", valor: "" },
        ],
        { botao: "Guardar" },
      );
      if (!dados?.titulo?.trim()) return;
      await api("checkpointCriar", {
        id: E.p.id,
        titulo: dados.titulo.trim(),
        resumo: dados.resumo?.trim() || "Criado no editor pelo utilizador.",
      });
      avisar("Checkpoint guardado");
      estado.checkpoints = await api("checkpointsListar", { id: E.p.id });
      redesenharChecks();
    }),
    restaurar: tenta(async (ponto) => {
      const msg =
        `Restaurar o checkpoint «${ponto.titulo}»? ` +
        "Uma cópia de segurança do estado atual é guardada automaticamente antes.";
      const aceite = await confirmar("Restaurar checkpoint", msg, [{ texto: "Restaurar", valor: true, forte: true }]);
      if (!aceite) return;
      await guardarTudo();
      const res = await api("checkpointRestaurar", { id: E.p.id, checkpointId: ponto.id });
      avisar(`Restaurado (${res.repostos.length} ficheiros repostos)`);
      estado.checkpoints = await api("checkpointsListar", { id: E.p.id });
      redesenharChecks();
    }),
  };
  return ponte;
}

/**
 * Cria os comandos assíncronos do painel IA (carregar, correr ensaios, checkpoints e foco em notas).
 * @param {HTMLElement} corpo
 * @param {object} estado
 * @param {object} acoes
 * @param {() => Promise<void>} guardarTudo
 * @returns {object}
 */
function criarComandosIa(corpo, estado, acoes, guardarTudo) {
  const recarregar = tenta(async () => {
    if (!E.p) return;
    if (estado.aba === "ensaios") {
      estado.ensaios = await api("ensaiosListar", { id: E.p.id });
      renderizarEnsaios(corpo, estado, comandos);
    } else if (estado.aba === "resumo") {
      corpo.replaceChildren(el("p.fraco", "A ler o resumo do projeto…"));
      estado.contexto = await api("contextoProjeto", { id: E.p.id });
      renderizarResumo(corpo, estado.contexto, recarregar, ponte.focarNota);
    } else {
      estado.checkpoints = await api("checkpointsListar", { id: E.p.id });
      renderizarCheckpoints(corpo, estado.checkpoints, ponte.criarManual, recarregar, ponte.restaurar);
    }
  });
  const ponte = criarComandosPonte(corpo, estado, acoes, guardarTudo, recarregar);
  const comandos = {
    abrir: (caminho) => acoes.abrir(caminho),
    recarregar,
    correrUm: tenta(async (caminho) => {
      if (estado.aCorrer) return;
      await guardarTudo();
      estado.aCorrer = true;
      renderizarEnsaios(corpo, estado, comandos, `A correr ${caminho}…`);
      try {
        const res = await api("ensaiosCorrer", { id: E.p.id, caminho });
        if (res.fotos?.length) estado.fotos.set(caminho, res.fotos.at(-1).png);
        estado.ensaios = await api("ensaiosListar", { id: E.p.id });
        avisar(res.ok ? `${res.nome}: passou (${res.passou} ok)` : `${res.nome}: falhou`, res.ok ? "" : "erro");
      } finally {
        estado.aCorrer = false;
        if (estado.aberta && estado.aba === "ensaios") renderizarEnsaios(corpo, estado, comandos);
      }
    }),
    correrTodos: tenta(async () => {
      if (estado.aCorrer) return;
      await guardarTudo();
      estado.aCorrer = true;
      renderizarEnsaios(corpo, estado, comandos, "A correr todos os ensaios do projeto…");
      try {
        const todos = await api("ensaiosCorrerTodos", { id: E.p.id });
        for (const item of todos.resultados ?? []) {
          if (item.fotoFinal) estado.fotos.set(item.caminho, item.fotoFinal);
        }
        estado.ensaios = await api("ensaiosListar", { id: E.p.id });
        avisar(`Ensaios: ${todos.passaram}/${todos.total} passaram`, todos.falharam ? "erro" : "");
      } finally {
        estado.aCorrer = false;
        if (estado.aberta && estado.aba === "ensaios") renderizarEnsaios(corpo, estado, comandos);
      }
    }),
  };
  return comandos;
}

/**
 * Cria o contentor redimensionável e as abas do painel IA.
 * @param {HTMLElement} corpo
 * @param {(qual?: string) => void} aoAbrir
 * @param {() => void} aoFechar
 * @returns {{ caixa: HTMLElement, puxa: HTMLElement, abas: [string, HTMLElement][] }}
 */
function criarEstruturaPainel(corpo, aoAbrir, aoFechar) {
  const caixa = el("section.fundo.medir.ia-painel", {
    hidden: true,
    "aria-label": "Resumo e Ensaios da IA",
    style: { height: lembrar.ler("iaPainel", 250) + "px" },
  });
  const puxa = puxador(
    "h",
    () => caixa.offsetHeight,
    (alturaAtual, delta) => {
      const nova = Math.max(150, Math.min(innerHeight - 240, alturaAtual - delta));
      lembrar.por("iaPainel", nova);
      caixa.style.height = nova + "px";
    },
  );
  puxa.hidden = true;
  const abas = [
    ["ensaios", botao("Ensaios", () => aoAbrir("ensaios"), { icone: "visto" })],
    ["resumo", botao("Resumo / Notas", () => aoAbrir("resumo"), { icone: "procurar" })],
    ["checkpoints", botao("Checkpoints", () => aoAbrir("checkpoints"), { icone: "guardar" })],
  ];
  for (const [, botaoAba] of abas) botaoAba.setAttribute("role", "tab");
  caixa.append(
    el(
      "div.cabeca",
      el("div.valor", { role: "tablist" }, ...abas.map(([, botaoAba]) => botaoAba)),
      el("span.cresce"),
      botao("", aoFechar, { icone: "fechar", dica: "Fechar" }),
    ),
    corpo,
  );
  return { caixa, puxa, abas };
}

/**
 * Constrói o painel inferior integrado de Resumo / Ensaios da IA e Checkpoints.
 * @param {object} acoes
 * @param {{ guardarTudo: () => Promise<void> }} opcoes
 * @returns {object}
 */
export function painelIa(acoes, { guardarTudo }) {
  const estado = {
    aberta: false,
    aba: "ensaios",
    ensaios: [],
    fotos: new Map(),
    contexto: null,
    checkpoints: [],
    aCorrer: false,
  };
  const corpo = el("div.medir-corpo.ia-corpo");
  const comandos = criarComandosIa(corpo, estado, acoes, guardarTudo);
  let estrutura = null;
  const abrir = (qual = "ensaios") => {
    E.medir?.fechar?.();
    estado.aberta = true;
    estado.aba = qual;
    estrutura.caixa.hidden = estrutura.puxa.hidden = false;
    for (const [nomeAba, botaoAba] of estrutura.abas) {
      botaoAba.setAttribute("aria-selected", String(estado.aba === nomeAba));
    }
    comandos.recarregar();
  };
  const fechar = () => {
    estado.aberta = false;
    estrutura.caixa.hidden = estrutura.puxa.hidden = true;
  };
  estrutura = criarEstruturaPainel(corpo, abrir, fechar);
  quando("projeto", () => {
    Object.assign(estado, { ensaios: [], contexto: null, checkpoints: [] });
    estado.fotos.clear();
    fechar();
  });
  const alternar = (qual = "ensaios") => (estado.aberta && estado.aba === qual ? fechar() : abrir(qual));
  return { el: estrutura.caixa, puxa: estrutura.puxa, abrir, fechar, alternar };
}
