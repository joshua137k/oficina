// O motor de um projeto, no editor: o aviso de que mudou, a passagem de uma cópia para o motor da Oficina, e exportar o
// projeto completo. Um projeto não tem o motor lá dentro: ver motores/GameEngine/ferramentas/partilhado.mjs.
import { api, avisar, botao, confirmar, dialogo, el, tenta } from "./base.js";
import { E, saida } from "./estado.js";

/**
 * O que está no motor.json do projeto, comparado com o motor de agora.
 * @typedef {{ proprio: boolean, mudou: boolean, antes: string | null, desde: string | null, agora: string }} Motor
 */

/**
 * Guarda tudo, faz o que se lhe pede e volta a abrir o projeto. Devolve o que se fez.
 * @typedef {(fazer: () => Promise<any>) => Promise<any>} Depois
 */

/**
 * O que a «Saída» diz ao abrir o projeto, ou "".
 * @returns {string}
 */
export function avisoAoAbrir() {
  /** @type {Motor | null} */
  const motor = E.p.motor;
  if (!motor) return "";
  if (motor.proprio)
    return (
      "Este projeto tem a sua própria cópia do motor, e usa essa. " +
      "No menu Projeto podes passá-lo a usar o motor da Oficina."
    );
  if (!motor.mudou) return "";
  return `${E.p.avisoDoMotor} Experimenta o jogo e depois, no menu Projeto, diz que já o viste com este motor.`;
}

/** Pergunta e passa o projeto a usar o motor da Oficina. @param {Depois} depois */
async function usarOMotorDaOficina(depois) {
  const { texto, visto } = await api("motorPassar", { id: E.p.id, experimentar: true });
  const porExplicar = visto.mudado.length + visto.so.length;
  const conteudo = () => [
    el(
      "p",
      "A cópia do motor sai deste projeto e vai para o lixo da Oficina. " +
        "O teu código, as cenas, o jogo.rs e a escolha da física não mudam.",
    ),
    porExplicar > 0 &&
      el(
        "p",
        { style: { color: "var(--erro)" } },
        "Há ficheiros mudados à mão, ou que só existem aqui. Vê-os antes: deixam de ser usados.",
      ),
    el("div.registo", { tabindex: 0, "aria-label": "O que é diferente" }, texto),
  ];
  const quer = await dialogo("Usar o motor da Oficina", conteudo, {
    largo: true,
    pe: (fechar) => [
      botao("Cancelar", () => fechar(false), { classe: "cheio" }),
      botao(porExplicar ? "Passar mesmo assim" : "Passar", () => fechar(true), {
        classe: porExplicar ? "cheio perigo" : "forte",
      }),
    ],
  });
  if (!quer) return;
  const passar = () => api("motorPassar", { id: E.p.id, aceitar: porExplicar > 0 });
  saida("sistema", (await depois(passar)).texto);
  avisar("O projeto usa agora o motor da Oficina");
}

/** @param {Depois} depois */
async function atualizarACopia(depois) {
  const quer = await confirmar(
    "Atualizar a cópia do motor deste projeto?",
    "A pasta motor/ é trocada pela mais nova. O teu código e as tuas cenas não mudam.",
    [{ texto: "Atualizar", valor: true, forte: true }],
  );
  if (!quer) return;
  await anotarOuTrocar(depois);
  avisar("Cópia do motor atualizada");
}

/** Troca a cópia do motor pela de agora. Num projeto sem cópia, anota a versão de agora. @param {Depois} depois */
async function anotarOuTrocar(depois) {
  saida("sistema", await depois(() => api("motor", { id: E.p.id })));
}

/**
 * As linhas do menu Projeto sobre o motor.
 * @param {Depois} depois
 * @returns {object[]}
 */
export function menuDoMotor(depois) {
  /** @type {Motor | null} */
  const motor = E.p.motor;
  if (!motor) return [];
  if (motor.proprio) {
    const diferentes = E.p.motorVelho;
    return [
      {
        texto: "Usar o motor da Oficina",
        icone: "recarregar",
        dica: "Este projeto ainda tem uma cópia do motor",
        fn: tenta(() => usarOMotorDaOficina(depois)),
      },
      {
        texto: diferentes
          ? `Atualizar a cópia do motor (${diferentes} ficheiros mudaram)`
          : "A cópia do motor está atualizada",
        icone: "recarregar",
        desligado: !diferentes,
        fn: tenta(() => atualizarACopia(depois)),
      },
    ];
  }
  return [
    {
      texto: motor.mudou ? "Já vi este projeto com o motor novo" : "Usa o motor da Oficina",
      icone: "recarregar",
      dica: `Versão ${motor.agora}`,
      desligado: !motor.mudou,
      fn: tenta(() => anotarOuTrocar(depois)),
    },
  ];
}

/**
 * Exporta o projeto com o motor lá dentro. Mostra onde ficou em «fim».
 * @param {HTMLElement} fim
 * @returns {HTMLElement} O botão
 */
export function botaoDoProjetoCompleto(fim) {
  const vai = async () => {
    fim.replaceChildren(
      el(
        "p.fraco",
        "A juntar o projeto e o motor. Se o Rust mudou, a primeira vez demora uns minutos…",
      ),
    );
    try {
      const { texto } = await api("exportar", { id: E.p.id });
      const mostrar = () => api("mostrar", { id: E.p.id, caminho: "dist/projeto-completo" });
      fim.replaceChildren(
        el("p", { style: { "white-space": "pre-line" } }, texto),
        botao("Mostrar na pasta", tenta(mostrar), { icone: "pasta", classe: "forte" }),
      );
    } catch (erro) {
      fim.replaceChildren();
      throw erro;
    }
  };
  return botao("Projeto completo, com o motor", tenta(vai), {
    icone: "pasta",
    classe: "cheio",
    dica: "Uma pasta que corre e compila sem a Oficina",
  });
}
