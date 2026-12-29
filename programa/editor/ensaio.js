// Na janela «Exportar»: abrir a app compilada num ambiente de teste (Windows, emulador Android, Linux),
// ver a imagem e os erros, e perguntar se quem compila está pronto.
import { api, botao, el, tenta } from "./base.js";
import { E } from "./estado.js";

const ALVOS = [
  ["windows", "Testar no Windows"],
  ["android", "Testar no emulador Android"],
  ["linux", "Testar no Linux"],
];

/**
 * @typedef {object} Resposta
 * @property {Array<{ type: string, text?: string, data?: string, mimeType?: string }>} content
 * @property {boolean} [isError]
 */

/**
 * @param {HTMLElement} saida
 * @param {Resposta} resposta
 */
function mostrar(saida, { content, isError }) {
  saida.replaceChildren(
    ...content.map((parte) =>
      parte.type === "image"
        ? el("img.ensaio-ecra", {
            src: `data:${parte.mimeType};base64,${parte.data}`,
            alt: "Imagem da app de teste",
          })
        : el(
            "pre.registo",
            { tabindex: 0, style: isError ? { color: "var(--erro)" } : {} },
            parte.text,
          ),
    ),
  );
}

/**
 * @param {HTMLElement} saida
 * @param {string} alvo
 */
async function testarNo(saida, alvo) {
  saida.replaceChildren(el("p.fraco", "A compilar e a abrir. Pode demorar alguns minutos."));
  const pedido = { id: E.p.id, acao: "abrir", alvo };
  let resposta = await api("testar", pedido);
  // compilar e arrancar o emulador demora mais do que um pedido: pergunta-se outra vez
  while (saida.isConnected && resposta.content[0]?.text?.startsWith("A preparar")) {
    mostrar(saida, resposta);
    resposta = await api("testar", pedido);
  }
  mostrar(saida, resposta);
}

/** @param {HTMLElement} saida */
async function fecharApp(saida) {
  mostrar(saida, await api("testar", { id: E.p.id, acao: "fechar" }));
}

/** @param {HTMLElement} saida */
async function verServidor(saida) {
  saida.replaceChildren(el("p.fraco", "A perguntar a quem compila…"));
  const { dePe, linhas } = await api("compilador");
  saida.replaceChildren(
    el("p", dePe ? "Quem compila respondeu." : "Quem compila não respondeu."),
    el("pre.registo", { tabindex: 0 }, linhas.join("\n")),
  );
}

/** @param {string[]} alvos Os que se podem compilar @returns {HTMLElement} */
export function painelDeEnsaio(alvos) {
  const saida = el("div.ensaio");
  /** @type {HTMLButtonElement[]} */
  const botoes = [];
  // enquanto um pedido corre, os outros botões esperam
  const comBotoesParados = tenta(
    /** @param {() => Promise<void>} pedido */
    async (pedido) => {
      botoes.forEach((b) => (b.disabled = true));
      try {
        await pedido();
      } finally {
        botoes.forEach((b) => (b.disabled = false));
      }
    },
  );
  botoes.push(
    ...ALVOS.filter(([alvo]) => alvos.includes(alvo)).map(([alvo, rotulo]) =>
      botao(rotulo, () => comBotoesParados(() => testarNo(saida, alvo)), { classe: "cheio" }),
    ),
    botao("Fechar a app de teste", () => comBotoesParados(() => fecharApp(saida)), {
      classe: "cheio",
    }),
    botao("Ver quem compila", () => comBotoesParados(() => verServidor(saida)), {
      classe: "cheio",
    }),
  );
  return el("div.ensaio", el("div.ensaio-botoes", botoes), saida);
}
