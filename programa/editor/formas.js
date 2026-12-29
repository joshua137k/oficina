// As caras de um modelo, no Inspetor: um cursor por cada forma («shape key») do .glb.
import { el, tenta } from "./base.js";
import { E, valorDe } from "./estado.js";

const UM_PESO = { tipo: "numero", valor: 0, min: 0, max: 1, passo: 0.01 };

/**
 * O campo «formas» de um Modelo: uma linha por forma do .glb.
 * Com o peso que o ficheiro já traz (quase sempre 0), a forma sai da tabela.
 * @param {object} esquema
 * @param {(pesos: Record<string, number>) => void} mudar
 * @param {object} contexto
 * @param {() => object} contexto.no O nó que se está a ver.
 * @param {(esquema: object, mudar: (peso: number) => void) => object} contexto.campo Faz um campo.
 */
export function campoDasFormas(esquema, mudar, { no, campo }) {
  const caixa = el("div");
  /** @type {Record<string, number>} */
  let pesos = {};
  /** @type {Record<string, number>} Os que o ficheiro traz. */
  let deOrigem = {};
  /** @type {Map<string, object>} */
  let campos = new Map();
  let vez = 0;
  let mostrado = null;

  /** @param {string} nome @param {number} peso */
  const por = (nome, peso) => {
    const { [nome]: _, ...outros } = pesos;
    mudar(peso === (deOrigem[nome] ?? 0) ? outros : { ...outros, [nome]: peso });
  };
  const mostrarPesos = () =>
    campos.forEach((linha, nome) => linha.por(pesos[nome] ?? deOrigem[nome] ?? 0));

  /** @param {string} nome @param {boolean} falta */
  const linhaDe = (nome, falta) => {
    const linha = campo(UM_PESO, (peso) => por(nome, peso));
    campos.set(nome, linha);
    const rotulo = falta ? `${nome} (o modelo não tem)` : nome;
    linha.entrada.setAttribute("aria-label", nome);
    return el("div.prop", el("div.rotulo", el("span", rotulo)), linha.el);
  };

  const encher = tenta(async (ficheiro) => {
    const esta = ++vez;
    const doModelo = ficheiro ? await E.vista?.formasDoModelo?.(ficheiro) : {};
    if (esta !== vez) return;
    if (!doModelo) mostrado = null; // a vista ainda está a abrir: tenta outra vez a seguir
    deOrigem = doModelo ?? {};
    const nomes = Object.keys(deOrigem);
    const aMais = Object.keys(pesos).filter((nome) => !nomes.includes(nome));
    campos = new Map();
    const linhas = [
      ...nomes.map((nome) => linhaDe(nome, false)),
      ...aMais.map((nome) => linhaDe(nome, !!doModelo)),
    ];
    const vazio = el("p.fraco", "Este modelo não tem nenhuma.");
    caixa.replaceChildren(...(linhas.length ? linhas : [vazio]));
    mostrarPesos();
  });

  return {
    el: caixa,
    alta: true,
    por(valor) {
      pesos = valor ?? {};
      const ficheiro = valorDe(no(), esquema.de ?? "ficheiro") ?? "";
      if (ficheiro !== mostrado) {
        mostrado = ficheiro;
        encher(ficheiro);
      } else mostrarPesos();
    },
  };
}
