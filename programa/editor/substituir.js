// «Substituir em tudo»: mostra o que vai mudar em cada ficheiro, e só muda o que ficar escolhido.
import { api, avisar, botao, confirmar, dialogo, el, tenta } from "./base.js";
import { E } from "./estado.js";

/** @type {{ projeto: string, copia: string } | null} A última, para se poder desfazer. */
let ultima = null;

/** Há uma substituição neste projeto que se possa desfazer? */
export const haParaDesfazer = () => !!ultima && ultima.projeto === E.p?.id;

const contar = (quantos, um, varios) => `${quantos} ${quantos === 1 ? um : varios}`;
const sitios = (quantos) => contar(quantos, "sítio", "sítios");

/**
 * Um ficheiro da lista, com a caixa para o deixar de fora e as primeiras linhas que mudam.
 * @param {{ caminho: string, vezes: number, exemplos: object[] }} mudado
 * @param {() => void} aoEscolher
 */
function linhaDoFicheiro(mudado, aoEscolher) {
  const caixa = el("input", { type: "checkbox", checked: true, onchange: aoEscolher });
  const titulo = el(
    "label.ficheiro-a-mudar",
    caixa,
    el("strong", mudado.caminho),
    el("span.fraco", sitios(mudado.vezes)),
  );
  const exemplos = mudado.exemplos.map(({ linha, antes, depois }) =>
    el(
      "div.exemplo-de-troca",
      el("span.fraco", `linha ${linha}`),
      el("del", antes),
      el("ins", depois),
    ),
  );
  return { mudado, caixa, el: el("div", titulo, exemplos) };
}

/**
 * Mostra o que vai mudar. Resolve com os ficheiros escolhidos, ou null se desistir.
 * @param {string} texto
 * @param {string} por
 * @param {{ mudados: object[], vezes: number, nomes: number }} previsto
 * @returns {Promise<string[] | null>}
 */
function rever(texto, por, previsto) {
  let aceitar;
  const linhas = previsto.mudados.map((mudado) => linhaDoFicheiro(mudado, () => acertar()));
  const escolhidas = () => linhas.filter(({ caixa }) => caixa.checked);
  const acertar = () => {
    const vezes = escolhidas().reduce((soma, { mudado }) => soma + mudado.vezes, 0);
    aceitar.textContent = `Substituir em ${sitios(vezes)}`;
    aceitar.disabled = !vezes;
  };
  const conteudo = () => [
    el("p", por ? `«${texto}» passa a «${por}».` : `«${texto}» é apagado.`),
    previsto.nomes > 0 &&
      el("p.fraco", `Ficam como estão ${sitios(previsto.nomes)} com nomes de ficheiros.`),
    el(
      "div.lista-de-trocas",
      linhas.map((linha) => linha.el),
    ),
  ];
  const botoes = (fechar) => {
    const escolher = () => fechar(escolhidas().map(({ mudado }) => mudado.caminho));
    aceitar = botao("Substituir", escolher, { classe: "forte" });
    acertar();
    return [botao("Cancelar", () => fechar(null), { classe: "cheio" }), aceitar];
  };
  return dialogo("Substituir em tudo", conteudo, { largo: true, pe: botoes });
}

/**
 * Procura, mostra e substitui.
 * @param {string} texto
 * @param {string} por
 * @param {{ igual: boolean, palavra: boolean }} opcoes As mesmas da procura.
 * @param {() => Promise<void>} guardarTudo
 */
export const substituirEmTudo = tenta(async (texto, por, opcoes, guardarTudo) => {
  if (E.abas.some((aba) => aba.sujo)) {
    const pergunta = "A substituição faz-se nos ficheiros guardados.";
    const resposta = await confirmar("Guardar tudo primeiro?", pergunta, [
      { texto: "Guardar e continuar", valor: "sim", forte: true },
    ]);
    if (resposta !== "sim") return;
    await guardarTudo();
  }
  const pedido = { id: E.p.id, texto, por, ...opcoes };
  const previsto = await api("substituir", { ...pedido, experimentar: true });
  if (!previsto.vezes) {
    const porque = previsto.nomes ? " Só aparece em nomes de ficheiros: muda-os com F2." : "";
    avisar(`Não há nada para substituir com «${texto}».${porque}`);
    return;
  }
  const escolhidos = await rever(texto, por, previsto);
  if (!escolhidos) return;
  const feito = await api("substituir", { ...pedido, so: escolhidos });
  ultima = { projeto: E.p.id, copia: feito.copia };
  const ficheiros = contar(feito.mudados.length, "ficheiro", "ficheiros");
  avisar(`Mudei ${sitios(feito.vezes)} em ${ficheiros}. O menu Editar desfaz.`);
});

/** Volta a pôr o que lá estava antes da última substituição. */
export const desfazerSubstituicao = tenta(async () => {
  const { projeto, copia } = ultima;
  const { repostos } = await api("reporAntes", { id: projeto, copia });
  ultima = null;
  avisar(`Desfiz a substituição em ${contar(repostos.length, "ficheiro", "ficheiros")}.`);
});
