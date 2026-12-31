// O painel Poses no editor: escolher um osso na vista, rodá-lo com os anéis, desfazer, copiar a pose e gravar no .glb.
//   node testes/testar-poses-editor.mjs [pasta para as imagens, ou -]
import { copyFileSync, existsSync, readFileSync } from "node:fs";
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
import { verAnimacoes } from "../programa/nucleo/poses.mjs";

const aqui = dirname(fileURLToPath(import.meta.url));
const ORIGINAL = join(aqui, "../motores/GameEngine/exemplos/blender/robo.glb");
copyFileSync(ORIGINAL, join(pasta, "recursos/robo.glb"));
escreverCenas({
  editor: [
    criarNo("Ambiente", "Ar", { qualidade: "normal" }),
    criarNo("Modelo", "Boneco", { ficheiro: "recursos/robo.glb", pos: [1, 0, 0], rot: [0, 30, 0] }),
  ],
});
const perto = (visto, certo, folga = 0.6) => Math.abs(visto - certo) <= folga;

async function abrirEditor() {
  const editor = await abrir(`${servidor.url}#${projeto.id}`, {
    largura: 1500,
    altura: 950,
    quadros: true,
  });
  await editor.ate("!!window.__oficina?.E.tipos && !!window.__oficina?.E.vista", 40000);
  await editor.avaliar(`void __oficina.acoes.abrir("cenas/editor.cena.json")`);
  await editor.ate(`__oficina.E.aba?.doc?.raiz.filhos.at(-1)?.nome === "Boneco"`, 20000);
  await editor.avaliar(`void (() => {
    globalThis.boneco = () => __oficina.E.aba.doc.raiz.filhos.at(-1);
    globalThis.estado = () => __oficina.E.poses.painel.estado;
    globalThis.carregar = (nome) =>
      [...document.querySelectorAll(".poses button")]
        .find((botao) => (botao.textContent.trim() || botao.title) === nome).click();
    globalThis.escrever = (nome, valor) => {
      const campo = document.querySelector('.poses [aria-label="' + nome + '"]');
      campo.value = valor;
      campo.dispatchEvent(new Event("change", { bubbles: true }));
    };
    globalThis.escolherOsso = (nome) =>
      [...document.querySelectorAll(".osso")].find((osso) => osso.textContent.startsWith(nome)).click();
  })()`);
  await editor.avaliar(`__oficina.E.vista.focar(boneco()._id)`);
  await editor.avaliar(`void __oficina.acoes.poses(boneco()._id)`);
  await editor.ate(`estado()?.ossos.length > 0`, 10000);
  await pausa(700); // a câmara a chegar ao boneco
  return editor;
}

async function provarPainel() {
  const editor = await abrirEditor();
  const ver = (js) => editor.avaliar(js);
  const naVista = (js) =>
    editor.em(
      /\/vista\//,
      `(() => { const boneco = vista.arvore.cena.obter("Boneco"); return ${js}; })()`,
    );
  const antes = readFileSync(join(pasta, "recursos/robo.glb"));

  // carregar num osso na imagem
  const sitioDe = async (nome) => {
    const [x, y] = await naVista(
      `(() => { const s = vista.arvore.jogo.render.projetar(boneco.modelo.ponto("${nome}"), {}); return [s.x, s.y]; })()`,
    );
    const quadro = await ver(`(() => {
      const { x, y } = document.querySelector(".palco iframe").getBoundingClientRect(); return [x, y]; })()`);
    return [x + quadro[0], y + quadro[1]];
  };
  const braco = await sitioDe("braco_e");
  await editor.rato("mover", ...braco);
  await editor.rato("descer", ...braco);
  await editor.rato("subir", ...braco);
  await editor.ate(`estado().osso !== null`, 3000);
  const nome = await ver(`estado().ossos.find(({ no }) => no === estado().osso)?.nome`);
  verifica("carregar num osso na imagem escolhe-o", nome === "braco_e", nome);
  await fotografar(editor, "poses-osso");

  await ver(`escrever("Rodado (°) X", 40)`);
  await editor.ate(`estado().mudou`, 3000);
  const graus = await ver("estado().graus");
  verifica("escrever um ângulo roda o osso", perto(graus[0], 40), graus);
  const mao = await naVista(`boneco.modelo.leitor.clip.canais.length`);
  verifica("e o boneco mostra-o logo", mao > 0, mao);
  verifica("sem mudar a cena", !(await ver("__oficina.E.aba.doc.porGuardar ?? false")));

  // rodar com os anéis: arrastar à volta do osso
  await pausa(200);
  const anel = await naVista(`(() => {
    const { a, b } = vista.anel?.() ?? {}; return a ? [a.x, a.y, b.x, b.y] : null; })()`);
  if (anel) {
    const quadro = await ver(`(() => {
      const { x, y } = document.querySelector(".palco iframe").getBoundingClientRect(); return [x, y]; })()`);
    const [x, y] = [anel[0] + quadro[0], anel[1] + quadro[1]];
    await editor.rato("mover", x, y);
    await editor.rato("descer", x, y);
    await editor.rato("mover", x + 14, y + 20, { buttons: 1 });
    await editor.rato("mover", x + 26, y + 40, { buttons: 1 });
    await editor.rato("subir", x + 26, y + 40);
    await pausa(200);
  }
  const depois = await ver("estado().graus");
  const rodou = Math.hypot(...depois.map((grau, i) => grau - graus[i]));
  verifica("arrastar um anel também", rodou > 3, { anel, depois });
  await fotografar(editor, "poses-anel");
  await ver(`carregar("Desfazer (Ctrl+Z)")`);
  await pausa(200);
  const desfeito = await ver("estado().graus");
  verifica(
    "desfazer volta atrás um passo",
    perto(desfeito[0], 40) && perto(desfeito[1], graus[1]),
    desfeito,
  );

  // a pose do princípio passa para o meio
  await ver(`carregar("Copiar pose")`);
  await editor.ate(`estado().temCopia`, 2000);
  await ver(`__oficina.E.vista.poses("irPara", 0.5, false).then(() => {})`);
  await editor.ate(`Math.abs(estado().tempo - 0.5) < 0.01`, 2000);
  await ver(`escrever("Até onde muda", "0")`);
  await ver(`carregar("Colar pose")`);
  await pausa(300);
  const colados = await ver("estado().graus");
  verifica("copiar e colar a pose noutro instante", perto(colados[0], 40), colados);

  await ver(`carregar("Gravar")`);
  await editor.ate(`boneco().props.ficheiro === "recursos/robo-animado.glb"`, 6000);
  const ficheiro = await ver("boneco().props.ficheiro");
  verifica("gravar faz um ficheiro ao lado", ficheiro === "recursos/robo-animado.glb", ficheiro);
  verifica("e o original não muda", antes.equals(readFileSync(join(pasta, "recursos/robo.glb"))));
  await editor.ate(`estado() && !estado().mudou`, 4000);
  verifica("o painel continua aberto", await ver("__oficina.E.poses.aberto"));

  await provarNova(editor);
  await provarTocarEPausar(editor);
  semErros(editor, "editor");
  await editor.fechar();
}

/** Tocar, pausar com o rato (sem o botão ser recriado a 60 fps) e fechar com Esc. @param {object} editor */
async function provarTocarEPausar(editor) {
  const ver = (js) => editor.avaliar(js);
  await ver(`carregar("Tocar (Espaço)")`);
  await editor.ate(`estado()?.toca === true`, 3000);
  const mesmoBotao = await ver(`(() => {
    const achar = () => [...document.querySelectorAll(".poses button")]
      .find((b) => b.title === "Pausa (Espaço)");
    window.__btPausa = achar();
    return !!window.__btPausa;
  })()`);
  await pausa(250);
  const manteve = await ver(`(() => {
    const atual = [...document.querySelectorAll(".poses button")]
      .find((b) => b.title === "Pausa (Espaço)");
    return atual && atual === window.__btPausa;
  })()`);
  verifica("a tocar não recria o botão de pausa a cada fotograma", mesmoBotao && manteve);
  const posPausa = await ver(`(() => {
    const r = window.__btPausa.getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2];
  })()`);
  await editor.rato("mover", ...posPausa);
  await editor.rato("descer", ...posPausa);
  await pausa(80);
  await editor.rato("subir", ...posPausa);
  await editor.ate(`estado()?.toca === false`, 3000);
  verifica("clicar em Pausa pára a animação", (await ver("estado()?.toca")) === false);
  await ver(`carregar("Fechar as poses")`);
  await editor.ate(`!__oficina.E.poses.aberto`, 3000);
  verifica("fechar as poses fecha o painel", !(await ver("__oficina.E.poses.aberto")));
}

/** Uma animação feita do princípio. @param {object} editor */
async function provarNova(editor) {
  const ver = (js) => editor.avaliar(js);
  await ver(`carregar("Animação nova")`);
  await editor.ate(`!!document.querySelector("dialog[open] input[name=nome]")`, 3000);
  await ver(`void (() => {
    const { elements } = document.querySelector("dialog[open] form");
    elements.nome.value = "acenar";
    elements.duracao.value = "0.8";
    document.querySelector("dialog[open] form").requestSubmit();
  })()`);
  await editor.ate(`__oficina.E.poses.painel.nome === "acenar" && estado().duracao === 0.8`, 4000);
  await ver(`escolherOsso("braco_d")`);
  await editor.ate(`estado().osso !== null`, 2000);
  await ver(`carregar("Pôr chave")`);
  await editor.ate(`estado().chaves.length === 1`, 2000);
  await ver(`__oficina.E.vista.poses("irPara", 0.4, false).then(() => {})`);
  await editor.ate(`Math.abs(estado().tempo - 0.4) < 0.01`, 2000);
  await ver(`escrever("Rodado (°) Z", 90)`);
  await editor.ate(`estado().chaves.length === 2`, 2000);
  await ver(`carregar("Evento aqui")`);
  await editor.ate(`!!document.querySelector("dialog[open] input[name=evento]")`, 3000);
  await ver(`void (() => {
    const { elements } = document.querySelector("dialog[open] form");
    elements.evento.value = "hitbox";
    elements.metodo.value = "bater";
    document.querySelector("dialog[open] form").requestSubmit();
  })()`);
  await editor.ate(`boneco().props.eventosAnimacao?.acenar?.length === 1`, 3000);
  const temMarca = await ver(`!!document.querySelector(".faixa-eventos .marca-evento")`);
  verifica("evento por frame fica gravado no Modelo e aparece na pista", temMarca);
  await fotografar(editor, "poses-nova");
  await ver(`carregar("Gravar")`);
  await editor.ate(`!estado().mudou`, 5000);
  const caminho = "recursos/robo-animado.glb";
  verifica("não nasce outro ficheiro", !existsSync(join(pasta, "recursos/robo-animado-2.glb")));
  const { animacoes, chaves } = await verAnimacoes(projeto, caminho, "acenar");
  verifica(
    "a nova ficou no modelo, com as outras",
    Object.keys(animacoes).sort().join() === "acenar,andar,parado",
    animacoes,
  );
  verifica("dura o que se pediu", animacoes.acenar === 0.8, animacoes);
  verifica("com as chaves do osso", chaves.braco_d?.length === 3, chaves);
}

await correrPartes({ painel: provarPainel });
