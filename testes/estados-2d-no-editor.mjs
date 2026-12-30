// A parte do editor de testar-estados-2d.mjs: os estados e a linha do tempo numa cena 2D, com o rato a sério.
import { abrir, fotografar, pausa, semErros, servidor, verifica } from "./jogo-de-prova.mjs";

const igual = (um, outro) => JSON.stringify(um) === JSON.stringify(outro);
const eIgual = (nome, visto, certo) => verifica(nome, igual(visto, certo), visto);

const PREPARAR = `
  globalThis.daCena = (caminho) => caminho.split("/").reduce(
    (no, nome) => no.filhos.find((filho) => filho.nome === nome), __oficina.E.aba.doc.raiz);
  globalThis.escolher = (caminho) => __oficina.acoes.escolher([daCena(caminho)._id]);
  globalThis.escolhido = () => __oficina.E.aba.doc.escolhido?.nome ?? null;
  globalThis.botaoCom = (texto) => [...document.querySelectorAll("button")]
    .find((botao) => botao.offsetParent && botao.textContent.trim() === texto);
  globalThis.escrever = (nome, valor) => {
    const campo = document.querySelector('.estados [aria-label="' + nome + '"]');
    campo.value = valor;
    campo.dispatchEvent(new Event("input", { bubbles: true }));
    campo.dispatchEvent(new Event("change", { bubbles: true }));
  };
  globalThis.aceso = () => document.querySelector(".caixa-estado.agora")?.dataset.estado;
  globalThis.cantoDaVista = () => {
    const { x, y } = document.querySelector("iframe").getBoundingClientRect();
    return [x, y];
  };
`;

/** O editor aberto na cena «editor», e o que se faz nele. @param {object} projeto */
async function abrirEditor(projeto) {
  const editor = await abrir(`${servidor.url}#${projeto.id}`, {
    largura: 1500,
    altura: 950,
    quadros: true,
  });
  const ver = (js) => editor.avaliar(js);
  const naVista = (js) => editor.em(/\/vista\//, js);
  await editor.ate("!!window.__oficina?.E.tipos && !!window.__oficina?.E.vista", 40000);
  await ver(`void __oficina.acoes.abrir("cenas/editor.cena.json")`);
  await editor.ate(`__oficina.E.aba?.doc?.raiz.filhos.at(-1)?.nome === "Boneco"`, 20000);
  await ver(`void (() => { ${PREPARAR} })()`);
  await pausa(600);
  await naVista(`void (globalThis.no = (caminho) => vista.arvore.cena.obter(caminho))`);
  await naVista(`void (globalThis.noEcra = (x, y) => {
    const { pos, altura } = vista.olhar();
    const porMetro = innerHeight / altura;
    return [innerWidth / 2 + (x - pos[0]) * porMetro, innerHeight / 2 - (y - pos[1]) * porMetro];
  })`);
  /** Um sítio do mundo, em píxeis da página do editor. */
  const sitio = async (js) => {
    const [x, y] = await naVista(`(() => { const [x, y] = ${js}; return noEcra(x, y); })()`);
    const [esquerda, cima] = await ver("cantoDaVista()");
    return [x + esquerda, y + cima];
  };
  const arrastar = async (de, ...para) => {
    await editor.rato("mover", ...de);
    await editor.rato("descer", ...de);
    for (const onde of para) await editor.rato("mover", ...onde, { buttons: 1 });
    await editor.rato("subir", ...para.at(-1));
    await pausa(300);
  };
  const carregar = async (texto) => {
    await ver(`botaoCom(${JSON.stringify(texto)}).click()`);
    await pausa(250);
  };
  return { editor, ver, naVista, sitio, arrastar, carregar };
}

/** Os estados de um sprite: fazê-los sozinhos e experimentá-los. */
async function provarEstadosDoSprite({ editor, ver, naVista, carregar }) {
  const FOLHA = `no("Heroi/Folha")`;
  const antes = await naVista(`(() => { const folha = ${FOLHA}; const era = folha._tempo;
    folha.tocar("parado", { reiniciar: true }); return era; })()`);
  await pausa(1000);
  const andou = await naVista(`(() => { const t = ${FOLHA}._tempo; ${FOLHA}.parar(); return t; })()`);
  verifica("no editor o sprite anda à velocidade certa", andou > 0.8 && andou < 1.3, { antes, andou });

  await ver(`void escolher("Heroi/Estados")`);
  await editor.ate(`/O sprite traz 5 animações/.test(document.querySelector(".estados")?.textContent)`, 8000);
  const vazio = await ver(`document.querySelector(".estados").textContent`);
  verifica("o painel conta as animações do sprite", /O sprite traz 5 animações/.test(vazio), vazio);
  await fotografar(editor, "editor-sprite-vazio");
  await carregar("Fazer a partir do sprite");
  await ver(`void (globalThis.grafo = () => daCena("Heroi/Estados").props.grafo.camadas[0])`);
  eIgual("e faz-se com a velocidade do Personagem2D", await ver("grafo().estados.chao.pontos"), [
    { em: 0, anim: "parado" },
    { em: 3, anim: "andar" },
    { em: 6, anim: "correr" },
  ]);
  await carregar("Estado");
  const novo = await ver(`(() => { const nome = Object.keys(grafo().estados).at(-1);
    return grafo().estados[nome]; })()`);
  eIgual("junta-se um estado", novo.anim, "parado");
  const doNovo = `(({ anim, ciclo }) => [anim, ciclo ?? null])(Object.values(grafo().estados).at(-1))`;
  await ver(`escrever("Animação", "atacar")`);
  eIgual("escolhida uma que não repete, o estado di-lo", await ver(doNovo), ["atacar", false]);
  await ver(`escrever("Animação", "andar")`);
  eIgual("e uma que repete tira-o", await ver(doNovo), ["andar", null]);

  const cena = await ver(`JSON.stringify(daCena("Heroi"))`);
  await carregar("Experimentar");
  await editor.ate(`aceso() === "chao"`, 5000);
  await ver(`escrever("velocidade", 6)`);
  await pausa(300);
  eIgual("experimentar mostra-se na vista 2D", await naVista(`${FOLHA}.aTocar`), "correr");
  await fotografar(editor, "editor-sprite-a-experimentar");
  await carregar("Parar");
  eIgual("ao parar, o sprite volta ao que é", await naVista(`[${FOLHA}.aTocar, ${FOLHA}._estados]`), [null, null]);
  verifica("e a cena não mudou", cena === (await ver(`JSON.stringify(daCena("Heroi"))`)));
}

/** Os estados de um Animador: a experiência mexe nas peças e devolve-as. */
async function provarEstadosDoBoneco({ editor, ver, naVista, carregar }) {
  const cena = await ver(`JSON.stringify(daCena("Boneco"))`);
  await ver(`void escolher("Boneco/Estados")`);
  await pausa(400);
  await carregar("Experimentar");
  await editor.ate(`aceso() === "chao"`, 5000);
  await ver(`escrever("passo", 1)`);
  await pausa(300);
  const pose = await naVista(`[no("Boneco/Tronco/Perna").rot, no("Boneco/Tronco").pos[1]]`);
  eIgual("a experiência move as peças", pose, [40, 0.2]);
  await fotografar(editor, "editor-boneco-a-experimentar");
  await carregar("Parar");
  const depois = await naVista(`[no("Boneco/Tronco/Perna").rot, no("Boneco/Tronco").pos[1]]`);
  eIgual("ao parar, voltam ao sítio", depois, [0, 0]);
  verifica("e a cena não mudou", cena === (await ver(`JSON.stringify(daCena("Boneco"))`)));
}

/** Gravar uma chave a rodar o braço com o rato. */
async function provarLinhaDoTempo({ editor, ver, naVista, sitio, arrastar, carregar }) {
  const BRACO = `no("Boneco/Tronco/Braco")`;
  await ver(`void escolher("Boneco/Anim")`);
  await pausa(500);
  verifica("escolher o Animador abre a linha do tempo", await ver(`!!botaoCom("Gravar")`));
  await ver(`void (globalThis.pistas = () => daCena("Boneco/Anim").props.animacoes.parado.pistas)`);
  await carregar("Gravar");
  const meio = await sitio(`[${BRACO}.mundo2d.x, ${BRACO}.mundo2d.y - 0.4]`);
  await arrastar(meio, meio);
  eIgual("carregar numa peça da vista escolhe-a", await ver("escolhido()"), "Braco");
  await fotografar(editor, "editor-boneco-escolhido");

  // a pega de rodar está 22 píxeis acima da caixa, e a caixa começa no ombro
  const ombro = await sitio(`[${BRACO}.mundo2d.x, ${BRACO}.mundo2d.y]`);
  const volta = (graus, raio) => {
    const angulo = (graus * Math.PI) / 180;
    return [ombro[0] - Math.sin(angulo) * raio, ombro[1] - Math.cos(angulo) * raio];
  };
  await arrastar(volta(0, 22), volta(20, 60), volta(45, 60), volta(70, 60));
  const pista = await ver(`pistas().find(({ no }) => no === "../Tronco/Braco")`);
  const valor = pista?.chaves[0].v;
  verifica("rodar com o rato põe uma chave de «rot»", pista?.prop === "rot" && Math.abs(valor - 70) < 2, pista);
  const lugar = await naVista(`(() => {
    const { x, y } = ${BRACO}.mundo2d;
    const mao = no("Boneco/Tronco/Braco/Mao").mundo2d;
    return [x, y, Math.hypot(mao.x - x, mao.y - y), mao.x - x, ${BRACO}.rot];
  })()`);
  const certo = Math.sin((lugar[4] * Math.PI) / 180) * 0.9;
  const noOmbro = lugar[0] === 2.35 && lugar[1] === 0.5 && Math.abs(lugar[2] - 0.9) < 1e-6;
  verifica("o ombro não sai do sítio e a mão vai atrás", noOmbro && Math.abs(lugar[3] - certo) < 1e-6, lugar);
  eIgual("a cena guarda o braço como estava", await ver(`daCena("Boneco/Tronco/Braco").props.rot ?? 0`), 0);
  await fotografar(editor, "editor-boneco-chave");
  const PERNA = `no("Boneco/Tronco/Perna").mundo2d`;
  const perna = await sitio(`[${PERNA}.x, ${PERNA}.y - 0.6]`);
  await arrastar(perna, perna);
  await arrastar(perna, [perna[0] + 40, perna[1]]);
  const daPerna = await ver(`pistas().find(({ no, prop }) => no === "../Tronco/Perna" && prop === "pos")`);
  verifica("arrastar põe uma chave de «pos»", daPerna?.chaves[0].v[0] > 0.1, daPerna);
  await carregar("Gravar");
  await provarTocar({ editor, ver, naVista });
}

/** A linha do tempo a tocar, com um clip de um sprite, e a cena a voltar ao que é. */
async function provarTocar({ editor, ver, naVista }) {
  await ver(`void escolher("Boneco/Anim")`);
  const id = await ver(`daCena("Boneco/Anim")._id`);
  await naVista(`void vista.tocarLinha(${id}, "acenar", 0)`);
  await pausa(700);
  const fim = await naVista(`[no("Boneco/Tronco/Braco").rot, no("Boneco/Balao").aTocar]`);
  eIgual("tocar anda na vista 2D, e o clip do sprite também", fim, [90, "atacar"]);
  await fotografar(editor, "editor-boneco-tocou");
  await naVista(`void vista.instante(null)`);
  const volta = await naVista(`[no("Boneco/Tronco/Braco").rot, no("Boneco/Tronco/Perna").pos,
    no("Boneco/Balao").aTocar]`);
  eIgual("fechada, a cena volta ao que é", volta, [0, [0, -0.6], null]);
}

/** @param {object} projeto */
export async function provarEditor(projeto) {
  const mao = await abrirEditor(projeto);
  await provarEstadosDoSprite(mao);
  await provarEstadosDoBoneco(mao);
  await provarLinhaDoTempo(mao);
  semErros(mao.editor, "editor");
  await mao.editor.fechar();
}
