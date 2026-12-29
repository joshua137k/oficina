// A janela «Exportar»: para a Web faz-se logo aqui; para Windows, Android e Linux compila-se.
// Onde se compila (neste PC, com um extra ou num servidor) diz o núcleo: ver nucleo/compilador.mjs.
import { api, botao, dialogo, el, icone, tenta } from "./base.js";
import { painelDeEnsaio } from "./ensaio.js";
import { E } from "./estado.js";
import { botaoDoProjetoCompleto } from "./motor.js";
import { seguir } from "./trabalhos.js";

const NOMES = {
  windows: ["Windows", "Um .exe", "app"],
  android: ["Android", "Um .apk assinado", "telemovel"],
  linux: ["Linux", "Um executável", "app"],
};
const ESPERA = {
  aqui: "A compilar neste PC. A primeira vez demora uns minutos: descarrega as bibliotecas que usa.",
  extra: "A enviar para o servidor de compilação. Costuma demorar um a três minutos.",
  servidor: "A enviar para o servidor de compilação. Costuma demorar um a três minutos.",
};

/** @typedef {{ alvo: string, pronto: boolean, falta: { nome: string, megas: number }[] }} Alvo */
/** @typedef {{ modo: "aqui" | "extra" | "servidor", alvos: Alvo[] }} Compilador */
/** @typedef {{ caminho: string, nome: string, tamanho: number }} Ficheiro */

/** @param {string} caminho @param {string} [classe] */
const mostrarNaPasta = (caminho, classe = "forte") =>
  botao("Mostrar na pasta", tenta(() => api("mostrar", { id: E.p.id, caminho })), {
    icone: "pasta",
    classe,
  });

/**
 * Uma das opções grandes.
 * @param {string} nome @param {string} nota @param {string} desenho @param {() => void} fazer
 */
function escolha(nome, nota, desenho, fazer) {
  const cimo = el(
    "strong",
    { style: { display: "flex", gap: "6px", "align-items": "center" } },
    el("span", { style: { width: "16px", display: "flex" } }, icone(desenho)),
    nome,
  );
  return el("button.escolha", { type: "button", onclick: fazer }, cimo, el("small", nota));
}

/** Exporta para a Web e diz onde ficou. @param {HTMLElement} fim */
async function paraAWeb(fim) {
  fim.replaceChildren(el("p.fraco", "A juntar o jogo, o motor e a física…"));
  try {
    const { texto } = await api("exportarHtml", { id: E.p.id });
    fim.replaceChildren(
      el("p", { style: { "white-space": "pre-line" } }, texto),
      el(
        "div.ensaio-botoes",
        botao("Abrir no browser", tenta(() => api("abrirHtml", { id: E.p.id })), { classe: "forte" }),
        mostrarNaPasta("dist/html", "cheio"),
      ),
    );
  } catch (erro) {
    fim.replaceChildren();
    throw erro;
  }
}

/** Explica o que falta para compilar neste PC, e abre o instalador. @param {HTMLElement} fim @param {Alvo} alvo */
function pedirFerramentas(fim, { alvo, falta }) {
  const megas = falta.reduce((soma, ferramenta) => soma + ferramenta.megas, 0);
  const nomes = falta.map(({ nome }) => nome).join(", ") || "SDK do Android";
  fim.replaceChildren(
    el("p", `Para fazer a versão de ${NOMES[alvo][0]} neste PC falta instalar: ${nomes} (cerca de ${megas} MB).`),
    el(
      "p.fraco",
      "Vêm dos sites de quem as faz e ficam na pasta .oficina. A janela que se abre mostra tudo e pergunta antes. " +
        "No fim, volta a abrir «Exportar».",
    ),
    botao("Instalar as ferramentas", tenta(() => api("compiladorInstalar", { alvo })), { classe: "forte" }),
  );
}

/** @param {{ estado: string, ficheiros: Ficheiro[] }} trabalho */
function resultado({ estado, ficheiros }) {
  if (estado !== "pronto")
    return [el("p", { style: { color: "var(--erro)" } }, "Não compilou. O motivo está no registo, em cima.")];
  return ficheiros.map(({ nome, tamanho }) =>
    el(
      "div.valor",
      el("span.cresce", `${nome} (${(tamanho / 1048576).toFixed(1)} MB)`),
      mostrarNaPasta("dist/" + nome),
    ),
  );
}

/** O conteúdo da janela. @param {Compilador} compilador */
function conteudo({ modo, alvos }) {
  const registo = el("div.registo", { hidden: true, tabindex: 0, "aria-label": "Registo da compilação" });
  const fim = el("div");
  const teste = el("input", { type: "checkbox" });
  /** @type {HTMLButtonElement[]} */
  const botoes = [];
  const parar = (parados) => botoes.forEach((b) => (b.disabled = parados));

  const compilar = tenta(async (/** @type {Alvo} */ alvo) => {
    if (!alvo.pronto) return pedirFerramentas(fim, alvo);
    registo.hidden = false;
    registo.textContent = "";
    fim.replaceChildren(el("p.fraco", ESPERA[modo]));
    parar(true);
    try {
      const trabalho = await api("compilar", { id: E.p.id, alvo: alvo.alvo, teste: teste.checked });
      seguir(trabalho, registo, (acabado) => {
        parar(false);
        fim.replaceChildren(...resultado(acabado));
      });
    } catch (erro) {
      parar(false);
      fim.replaceChildren();
      throw erro;
    }
  });
  const web = tenta(async () => {
    registo.hidden = true;
    parar(true);
    await paraAWeb(fim).finally(() => parar(false));
  });

  botoes.push(escolha("Web", "HTML, numa pasta e num .zip", "mundo", web));
  for (const alvo of alvos) {
    const [nome, nota, desenho] = NOMES[alvo.alvo];
    const comFalta = alvo.pronto ? nota : `${nota}. Falta instalar ferramentas`;
    botoes.push(escolha(nome, comFalta, desenho, () => compilar(alvo)));
  }
  return [
    el("div.escolhas", botoes),
    el("label.valor", teste, "Versão de teste para Android (instala-se ao lado da verdadeira)"),
    E.p.motor && botaoDoProjetoCompleto(fim),
    registo,
    fim,
    painelDeEnsaio(alvos.map(({ alvo }) => alvo)),
  ];
}

/** @param {() => Promise<void>} guardarTudo */
export async function exportar(guardarTudo) {
  await guardarTudo();
  const compilador = await api("compiladorInfo");
  return dialogo("Exportar " + E.p.nome, () => conteudo(compilador), { largo: true });
}
