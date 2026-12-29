// O quadro da árvore de animação no editor: fazer, arrastar, ligar, corrigir e experimentar no boneco.
//   node testes/testar-estados-quadro.mjs [pasta para as imagens, ou -]
import { copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  abrir,
  correrPartes,
  criarNo,
  escreverCenas,
  fotografar,
  pasta,
  pausa,
  projeto,
  semErros,
  servidor,
  verifica,
} from "./jogo-de-prova.mjs";

const aqui = dirname(fileURLToPath(import.meta.url));
copyFileSync(
  join(aqui, "../motores/GameEngine/exemplos/blender/robo.glb"),
  join(pasta, "recursos/robo.glb"),
);
escreverCenas({
  editor: [
    criarNo("Ambiente", "Ar", { qualidade: "normal" }),
    criarNo("Personagem", "Heroi", { velocidade: 4 }, [
      criarNo("Modelo", "Corpo", { ficheiro: "recursos/robo.glb" }, [
        criarNo("ArvoreDeAnimacao", "Estados"),
      ]),
    ]),
  ],
});

/** @param {string} nome @param {unknown} visto @param {unknown} certo */
const eIgual = (nome, visto, certo) =>
  verifica(nome, JSON.stringify(visto) === JSON.stringify(certo), visto);

/** O editor aberto na cena «editor», com a árvore escolhida. */
async function abrirEditor() {
  const editor = await abrir(`${servidor.url}#${projeto.id}`, {
    largura: 1500,
    altura: 950,
    quadros: true,
  });
  const ver = (js) => editor.avaliar(js);
  await editor.ate("!!window.__oficina?.E.tipos && !!window.__oficina?.E.vista", 40000);
  await ver(`void __oficina.acoes.abrir("cenas/editor.cena.json")`);
  await editor.ate(`__oficina.E.aba?.doc?.raiz.filhos.at(-1)?.nome === "Heroi"`, 20000);
  await ver(`void (globalThis.daArvore = () =>
    __oficina.E.aba.doc.raiz.filhos.at(-1).filhos[0].filhos[0])`);
  await ver(`void (globalThis.camada = (qual = 0) => daArvore().props.grafo.camadas[qual])`);
  await ver(`void (globalThis.sitioDe = (seletor) => {
    const { x, y, width, height } = document.querySelector(seletor).getBoundingClientRect();
    return [x + width / 2, y + height / 2];
  })`);
  await ver(`void (globalThis.escrever = (nome, valor) => {
    const campo = document.querySelector('.estados [aria-label="' + nome + '"]');
    campo.value = valor;
    campo.dispatchEvent(new Event("input", { bubbles: true }));
    campo.dispatchEvent(new Event("change", { bubbles: true }));
  })`);
  await ver(`void (globalThis.carregar = (texto) =>
    [...document.querySelectorAll(".estados button, .menu button")]
      .find((botao) => botao.textContent.trim() === texto).click())`);
  await ver(`void __oficina.acoes.escolher([daArvore()._id])`);
  await editor.ate(`/2 animações/.test(document.querySelector(".estados")?.textContent)`, 15000);
  return editor;
}

/**
 * Leva o rato de um sítio ao outro, com o botão carregado.
 * @param {object} editor @param {number[]} de @param {number[]} para
 */
async function arrastar(editor, de, para) {
  await editor.rato("mover", ...de);
  await editor.rato("descer", ...de);
  for (const parte of [0.3, 0.7, 1]) {
    const sitio = de.map((valor, eixo) => valor + (para[eixo] - valor) * parte);
    await editor.rato("mover", ...sitio, { buttons: 1 });
  }
  await editor.rato("subir", ...para);
  await pausa(200);
}

async function provarQuadro() {
  const editor = await abrirEditor();
  const ver = (js) => editor.avaliar(js);
  await ver(`carregar("Fazer a partir do modelo")`);
  await editor.ate(`!!daArvore().props?.grafo`, 5000);
  eIgual(
    "faz-se sozinho com a velocidade do Personagem",
    await ver("camada().estados.chao.pontos"),
    [
      { em: 0, anim: "parado" },
      { em: 4, anim: "andar" },
    ],
  );
  await ver(`carregar("Estado")`);
  await editor.ate(`!!camada().estados.parado`, 3000);
  verifica("junta-se um estado", await ver(`!!document.querySelector('[data-estado="parado"]')`));

  const antes = await ver(`sitioDe('[data-estado="parado"]')`);
  await arrastar(editor, antes, [antes[0] + 90, antes[1] + 70]);
  const depois = await ver(`sitioDe('[data-estado="parado"]')`);
  eIgual(
    "arrasta-se para arrumar",
    depois.map((valor, eixo) => Math.round(valor - antes[eixo])),
    [90, 70],
  );
  verifica("e o sítio fica na cena", await ver(`Array.isArray(camada().estados.parado.sitio)`));

  const bola = await ver(`sitioDe('[data-estado="chao"] .puxa-seta')`);
  await arrastar(editor, bola, depois);
  const seta = await ver("camada().passagens.at(-1)");
  verifica(
    "puxa-se uma seta de um para o outro",
    seta?.de === "chao" && seta.para === "parado",
    seta,
  );
  await ver(`escrever("Quando", "velocidade > ")`);
  await editor.ate(`/falta o fim/.test(document.querySelector(".erro-estados").textContent)`, 3000);
  const erro = await ver(`document.querySelector(".erro-estados").textContent`);
  verifica("uma condição mal escrita diz o que falta", /falta o fim/.test(erro), erro);
  await ver(`escrever("Quando", "velocidade > 6")`);
  await editor.ate(`!document.querySelector(".erro-estados").textContent`, 3000);
  eIgual(
    "e acertada fica na cena",
    await ver("camada().passagens.at(-1).quando"),
    "velocidade > 6",
  );
  await fotografar(editor, "estados-quadro");

  await ver(`document.querySelector('[data-estado="parado"] .quem-e').click()`);
  await ver(`escrever("Nome do estado", "cansado")`);
  eIgual("mudar o nome muda a seta", await ver("camada().passagens.at(-1).para"), "cansado");
  await ver(`document.querySelector('[data-estado="chao"] .quem-e').click()`);
  await fotografar(editor, "estados-mistura");
  await provarExperiencia(editor);
  semErros(editor, "editor");
  await editor.fechar();
}

/** Mexer nos valores no painel muda o boneco na vista, sem mudar a cena. @param {object} editor */
async function provarExperiencia(editor) {
  const ver = (js) => editor.avaliar(js);
  const naVista = (js) =>
    editor.em(
      /\/vista\//,
      `(() => { const { modelo } = vista.arvore.cena.obter("Heroi/Corpo");
      return ${js}; })()`,
    );
  const cena = await ver("JSON.stringify(daArvore().props)");
  await ver(`__oficina.E.vista.focar(daArvore()._id - 1)`);
  await ver(`carregar("Experimentar")`);
  await editor.ate(
    `document.querySelector(".caixa-estado.agora")?.dataset.estado === "chao"`,
    5000,
  );
  await ver(`escrever("velocidade", 2)`);
  await pausa(400);
  const pesos = await naVista("modelo.leitor.mistura?.pesos");
  eIgual("a 2 m/s, metade parado e metade a andar", pesos, [0.5, 0.5]);
  await ver(`escrever("velocidade", 7)`);
  await editor.ate(
    `document.querySelector(".caixa-estado.agora")?.dataset.estado === "cansado"`,
    3000,
  );
  const aceso = await ver(`document.querySelector(".caixa-estado.agora")?.dataset.estado`);
  eIgual("a passagem acende o outro estado", aceso, "cansado");
  await fotografar(editor, "estados-experimentar");
  await ver(`carregar("Parar")`);
  await pausa(400);
  eIgual("ao parar, o modelo volta ao que é", await naVista("modelo.leitor.animacao"), null);
  verifica("e a cena não mudou", cena === (await ver("JSON.stringify(daArvore().props)")));
}

await correrPartes({ quadro: provarQuadro });
