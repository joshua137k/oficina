// A parte do testar-mosaicos.mjs que usa o editor como uma pessoa:
// escolhe na paleta, pinta com o rato e com o teclado, e desfaz.
import assert from "node:assert/strict";
import { COLUNAS, LINHAS } from "./imagens-de-mosaicos.mjs";

const SHIFT = 8;
const CTRL = 2;
const INICIO = ["..........", "..........", ".####.....", ".####..P..", "##########"];
const FERRAMENTAS = '[aria-label="Ferramenta de pintar"]';
const PREMIDA = `document.querySelector('${FERRAMENTAS} [aria-pressed=true]')?.textContent ?? null`;
const PROPS = {
  pos: [-5, -3],
  linhas: INICIO.join("\n"),
  tileset: "recursos/terra.png",
  grelha: [COLUNAS, LINHAS],
  mosaicos: "#: auto 0,0\n=: 4,0",
  pixelado: true,
};

/** O editor aberto, com as ações de uma pessoa. */
class Pessoa {
  constructor(pagina, pausa) {
    this.pagina = pagina;
    this.pausa = pausa;
  }

  js(codigo) {
    return this.pagina.avaliar(codigo);
  }

  naVista(codigo) {
    return this.pagina.em(/\/vista\//, codigo);
  }

  /** O que está escrito na cena: { linhas, pos, ... }. */
  no(nome = "Mapa") {
    return this.js(`(() => {
      const ver = (no) => no.nome === ${JSON.stringify(nome)} ? no : (no.filhos ?? []).map(ver).find(Boolean);
      return ver(__oficina.E.aba.doc.raiz)?.props;
    })()`);
  }

  async linhas() {
    return (await this.no()).linhas.split("\n");
  }

  passos() {
    return this.js("__oficina.E.aba.doc.passo");
  }

  async escolher(nome) {
    await this.js(`(() => {
      const ver = (no) => no.nome === ${JSON.stringify(nome)} ? no : (no.filhos ?? []).map(ver).find(Boolean);
      __oficina.acoes.escolher([ver(__oficina.E.aba.doc.raiz)._id]);
    })()`);
    await this.pausa(250);
  }

  /** Onde fica, no ecrã, um ponto do mundo. */
  async noEcra(x, y) {
    const quadro = await this.js(`(() => {
      const { left, top, width, height } = document.querySelector('iframe[title^="Vista"]').getBoundingClientRect();
      return { left, top, width, height };
    })()`);
    const { pos, altura } = await this.naVista("vista.olhar()");
    const escala = quadro.height / altura;
    return [
      quadro.left + quadro.width / 2 + (x - pos[0]) * escala,
      quadro.top + quadro.height / 2 - (y - pos[1]) * escala,
    ];
  }

  /** O centro de uma casa, a contar do canto de baixo à esquerda do mapa de partida (-5, -3). */
  casa(coluna, fila) {
    return this.noEcra(PROPS.pos[0] + coluna + 0.5, PROPS.pos[1] + fila + 0.5);
  }

  /** Arrasta o rato por estas casas, com o botão em baixo. */
  async tracar(casas, modifiers = 0) {
    const pontos = [];
    for (const [coluna, fila] of casas) pontos.push(await this.casa(coluna, fila));
    await this.arrastar(pontos, modifiers);
  }

  async arrastar(pontos, modifiers = 0) {
    await this.pagina.rato("mover", ...pontos[0], { modifiers });
    await this.pagina.rato("descer", ...pontos[0], { modifiers });
    for (const ponto of pontos.slice(1))
      await this.pagina.rato("mover", ...ponto, { buttons: 1, modifiers });
    await this.pagina.rato("subir", ...pontos.at(-1), { modifiers });
    await this.pausa(200);
  }

  async carregar(seletor) {
    const [x, y] = await this.js(`(() => {
      const alvo = ${seletor};
      alvo.scrollIntoView({ block: "center" });
      const { left, top, width, height } = alvo.getBoundingClientRect();
      return [left + width / 2, top + height / 2];
    })()`);
    await this.pagina.rato("mover", x, y);
    await this.pagina.rato("descer", x, y);
    await this.pagina.rato("subir", x, y);
    await this.pausa(250);
  }

  ferramenta(texto) {
    return this.carregar(
      `[...document.querySelectorAll('${FERRAMENTAS} button')]
        .find((botao) => botao.textContent.includes("${texto}"))`,
    );
  }

  letra(letra) {
    return this.carregar(`document.querySelector('.mosaico[data-letra="${letra}"]')`);
  }

  async peca(coluna, linha) {
    const [x, y] = await this.js(`(() => {
      const folha = document.querySelector(".folha-de-mosaicos");
      folha.scrollIntoView({ block: "center" });
      const { left, top, width, height } = folha.getBoundingClientRect();
      return [left + (${coluna} + 0.5) / ${COLUNAS} * width, top + (${linha} + 0.5) / ${LINHAS} * height];
    })()`);
    await this.pagina.rato("descer", x, y);
    await this.pagina.rato("subir", x, y);
    await this.pausa(300);
  }

  async atalho(letra, modifiers = CTRL) {
    const tecla = { code: `Key${letra}`, key: letra.toLowerCase(), modifiers };
    const windowsVirtualKeyCode = letra.charCodeAt(0);
    await this.pagina.pedir("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      ...tecla,
      windowsVirtualKeyCode,
    });
    await this.pagina.pedir("Input.dispatchKeyEvent", { type: "keyUp", ...tecla });
    await this.pausa(250);
  }

  async teclas(...codigos) {
    for (const codigo of codigos) await this.pagina.tecla(codigo, 20);
    await this.pausa(200);
  }
}

async function testarPinturas(pessoa, { testar, foto, pagina }) {
  await testar("14. a paleta mostra as letras do mapa e a imagem do tileset", async () => {
    await pessoa.escolher("Mapa");
    const pronta = `document.querySelectorAll(".mosaico").length >= 3 &&
      !!document.querySelector(".folha-de-mosaicos img")?.naturalWidth`;
    assert.ok(await pagina.ate(pronta));
    const letras = await pessoa.js("[...document.querySelectorAll('.mosaico')].map((b) => b.dataset.letra).sort()");
    assert.deepEqual(letras, ["#", "=", "P"]);
    assert.ok(await pessoa.js("!!document.querySelector('.mosaico.so-marca[data-letra=P]')"));
    await foto(pagina, "editor-1-paleta");
  });

  await testar("15. lápis: um traço pinta as casas todas do caminho e é um passo só", async () => {
    await pessoa.letra("=");
    const antes = await pessoa.passos();
    await pessoa.tracar([[6, 3], [9, 3]]);
    assert.deepEqual(await pessoa.linhas(), ["..........", "......====", ".####.....", ".####..P..", "##########"]);
    assert.equal((await pessoa.passos()) - antes, 1);
    await pessoa.tracar([[0, 4], [2, 4]]);
    assert.equal((await pessoa.linhas())[0], "===.......");
    assert.equal((await pessoa.passos()) - antes, 2);
    await foto(pagina, "editor-2-lapis");
  });

  await testar("16. Ctrl+Z desfaz um traço de cada vez, e Ctrl+Y volta a pô-lo", async () => {
    await pessoa.atalho("Z");
    assert.equal((await pessoa.linhas())[0], "..........");
    assert.equal((await pessoa.linhas())[1], "......====");
    await pessoa.atalho("Z");
    assert.deepEqual(await pessoa.linhas(), INICIO);
    await pessoa.atalho("Y");
    assert.equal((await pessoa.linhas())[1], "......====");
    await pessoa.atalho("Z");
    assert.deepEqual(await pessoa.linhas(), INICIO);
  });

  await testar("17. borracha, e apagar com o Shift no lápis", async () => {
    await pessoa.ferramenta("Borracha");
    await pessoa.tracar([[1, 1], [4, 1]]);
    assert.equal((await pessoa.linhas())[3], ".......P..");
    await pessoa.ferramenta("Lápis");
    await pessoa.tracar([[1, 2], [2, 2]], SHIFT);
    assert.equal((await pessoa.linhas())[2], "...##.....");
    await pessoa.atalho("Z");
    await pessoa.atalho("Z");
    assert.deepEqual(await pessoa.linhas(), INICIO);
  });

  await testar("18. retângulo: vai de canto a canto, encolhe se se voltar atrás, e é um passo só", async () => {
    await pessoa.letra("#");
    await pessoa.ferramenta("Retângulo");
    const antes = await pessoa.passos();
    await pessoa.tracar([[6, 2], [9, 4], [8, 3]]);
    assert.deepEqual((await pessoa.linhas()).slice(0, 3), ["..........", "......###.", ".####.###."]);
    assert.equal((await pessoa.passos()) - antes, 1);
    await pessoa.atalho("Z");
  });

  await testar("19. balde: enche a zona fechada e não passa das paredes", async () => {
    await pessoa.letra("=");
    await pessoa.ferramenta("Balde");
    await pessoa.tracar([[6, 1]]);
    assert.deepEqual(await pessoa.linhas(), ["==========", "==========", "=####=====", "=####==P==", "##########"]);
    await pessoa.atalho("Z");
    assert.deepEqual(await pessoa.linhas(), INICIO);
  });

  await testar("20. conta-gotas: apanha a letra e volta ao lápis; Ctrl faz o mesmo", async () => {
    await pessoa.ferramenta("Conta-gotas");
    await pessoa.tracar([[7, 1]]);
    const escolhida = "document.querySelector('.mosaico[aria-pressed=true]')?.dataset.letra";
    assert.equal(await pessoa.js(escolhida), "P");
    assert.match(await pessoa.js(PREMIDA), /Lápis/);
    await pessoa.tracar([[2, 2]], CTRL);
    assert.equal(await pessoa.js(escolhida), "#");
    assert.deepEqual(await pessoa.linhas(), INICIO);
  });
}

async function testarCrescer(pessoa, { testar, foto, pagina }) {
  await testar("21. pintar fora faz o mapa crescer; as outras casas e os filhos não se mexem", async () => {
    await pessoa.tracar([[-2, -1]]);
    let props = await pessoa.no();
    assert.deepEqual(props.pos, [-7, -4]);
    assert.deepEqual(props.linhas.split("\n"), [...INICIO.map((linha) => ".." + linha), "#..........."]);
    assert.deepEqual((await pessoa.no("Moeda")).pos, [4, 5], "a moeda tinha de ficar no mesmo sítio do mundo");
    await pessoa.tracar([[11, 6]]);
    props = await pessoa.no();
    assert.deepEqual(props.pos, [-7, -4]);
    const linhas = props.linhas.split("\n");
    assert.equal(linhas.length, 8);
    assert.equal(linhas[0], ".............#");
    assert.equal(linhas.at(-2), "..##########");
    await foto(pagina, "editor-3-cresceu");
    await pessoa.atalho("Z");
    await pessoa.atalho("Z");
    assert.deepEqual((await pessoa.no()).pos, PROPS.pos);
    assert.deepEqual((await pessoa.no("Moeda")).pos, [2, 4]);
    assert.deepEqual(await pessoa.linhas(), INICIO);
  });

  await testar("22. apagar fora do mapa não faz nada, nem cria um passo", async () => {
    const antes = await pessoa.passos();
    await pessoa.tracar([[-3, 2]], SHIFT);
    assert.equal(await pessoa.passos(), antes);
  });

  await testar("23. Esc a meio de um traço deixa o mapa como estava", async () => {
    const antes = await pessoa.passos();
    const de = await pessoa.casa(6, 3);
    const ate = await pessoa.casa(12, 3);
    await pagina.rato("mover", ...de);
    await pagina.rato("descer", ...de);
    await pagina.rato("mover", ...ate, { buttons: 1 });
    await pessoa.pausa(150);
    await foto(pagina, "editor-4-traco-a-meio");
    await pessoa.teclas("Escape");
    await pagina.rato("subir", ...ate);
    await pessoa.pausa(200);
    assert.equal(await pessoa.passos(), antes);
    assert.deepEqual(await pessoa.linhas(), INICIO);
  });
}

async function testarPaleta(pessoa, { testar, foto, pagina }) {
  await testar("24. carregar numa peça da imagem cria uma letra e pinta-se com ela", async () => {
    await pessoa.peca(5, 0);
    assert.match((await pessoa.no()).mosaicos, /^a: 5,0$/m);
    await pessoa.peca(6, 0);
    assert.match((await pessoa.no()).mosaicos, /^a: 6,0$/m, "por estrear, a letra nova muda de mosaico");
    await pessoa.tracar([[5, 1], [6, 1]]);
    assert.equal((await pessoa.linhas())[3], ".####aaP..");
    await pessoa.peca(5, 0);
    await pessoa.tracar([[5, 2]]);
    const { mosaicos, linhas } = await pessoa.no();
    assert.match(mosaicos, /^b: 5,0$/m);
    assert.equal(linhas.split("\n")[2], ".####b....");
  });

  await testar("25. os interruptores mudam «sólido» e as bordas automáticas da letra", async () => {
    const ligar = (texto) =>
      pessoa.carregar(
        `[...document.querySelectorAll(".opcoes-do-mosaico label")]
          .find((um) => um.textContent.includes("${texto}"))
          .querySelector("input")`,
      );
    await pessoa.letra("a");
    await ligar("Sólido");
    assert.equal((await pessoa.no()).solido, "#=a");
    await pessoa.letra("#");
    await ligar("Bordas automáticas");
    assert.match((await pessoa.no()).mosaicos, /^#: 0,0$/m);
    await ligar("Bordas automáticas");
    assert.match((await pessoa.no()).mosaicos, /^#: auto 0,0$/m);
    await foto(pagina, "editor-5-letras-novas");
  });

  await testar("26. teclado: setas, Enter pinta, Delete apaga, dois Enter fazem um retângulo", async () => {
    await pessoa.letra("#");
    await pagina.rato("mover", ...(await pessoa.casa(6, 3)));
    await pessoa.js(`document.querySelector('iframe[title^="Vista"]').focus()`);
    await pessoa.teclas("ArrowRight", "ArrowRight", "Enter");
    assert.equal((await pessoa.linhas())[1], "........#.");
    await pessoa.teclas("Delete");
    assert.equal((await pessoa.linhas())[1], "..........");
    await pessoa.teclas("KeyR", "Enter", "ArrowRight", "ArrowUp", "Enter");
    assert.deepEqual((await pessoa.linhas()).slice(0, 2), ["........##", "........##"]);
    assert.deepEqual((await pessoa.no()).pos, PROPS.pos, "as setas não podem mover o nó");
  });
}

async function testarSemPincel(pessoa, { testar, foto, pagina }) {
  await testar("27. Esc larga o pincel, e o rato volta a mover e a escolher nós", async () => {
    await pessoa.teclas("Escape");
    assert.equal(await pessoa.js(PREMIDA), null);
    const linhas = await pessoa.linhas();
    await pessoa.tracar([[2, 0], [4, 1]]);
    assert.deepEqual((await pessoa.no()).pos, [-3, -2]);
    assert.deepEqual(await pessoa.linhas(), linhas);
    await pessoa.atalho("Z");
    assert.deepEqual((await pessoa.no()).pos, PROPS.pos);
    await pessoa.arrastar([await pessoa.noEcra(6.5, 0), await pessoa.noEcra(7.5, 1)]);
    assert.deepEqual((await pessoa.no("Caixa")).pos, [7.5, 1]);
    await pessoa.atalho("Z");
    await foto(pagina, "editor-6-sem-pincel");
  });

  await testar("28. mudar de nó ou de ferramenta larga o pincel; o Espaço anda com a vista e larga-se", async () => {
    await pessoa.escolher("Mapa");
    await pessoa.ferramenta("Lápis");
    await pessoa.escolher("Caixa");
    await pessoa.escolher("Mapa");
    assert.equal(await pessoa.js(PREMIDA), null);
    await pessoa.ferramenta("Lápis");
    await pessoa.js(`document.querySelector('iframe[title^="Vista"]').focus()`);
    await pessoa.teclas("Space");
    const antes = await pessoa.linhas();
    await pessoa.tracar([[5, 4]]);
    assert.notDeepEqual(await pessoa.linhas(), antes, "depois de largar o Espaço, tem de voltar a pintar");
    await pessoa.atalho("Z");
    await pessoa.teclas("KeyW");
    assert.equal(await pessoa.js(PREMIDA), null);
  });
}

async function testarSemTileset(pessoa, { testar, foto, pagina }) {
  await testar("29. sem tileset pinta-se com cores; dentro de um pai deslocado cresce bem", async () => {
    await pessoa.escolher("Tijolos");
    assert.equal(await pessoa.js("document.querySelectorAll('.folha-de-mosaicos').length"), 0);
    await pessoa.letra("=");
    // o pai está em (2, 3) e o mapa em (1, 1): a casa 0,0 dele começa em (3, 4)
    const casas = [await pessoa.noEcra(3.5, 5.5), await pessoa.noEcra(1.5, 5.5)];
    await pessoa.arrastar(casas);
    const { linhas, pos } = await pessoa.no("Tijolos");
    assert.equal(linhas, "===..\n..##=");
    assert.deepEqual(pos, [-1, 1]);
    const visivel = `[...document.querySelectorAll(".opcoes-do-mosaico label")]
      .find((um) => um.textContent.includes("Visível")).querySelector("input")`;
    assert.deepEqual(await pessoa.js(`[${visivel}.checked, ${visivel}.disabled]`), [true, true]);
    await foto(pagina, "editor-7-sem-tileset");
    // o mapa andou 2 casas para trás: a casa das setas tem de continuar no mesmo sítio do mundo
    await pessoa.js(`document.querySelector('iframe[title^="Vista"]').focus()`);
    await pessoa.teclas("ArrowUp", "Enter");
    assert.equal((await pessoa.no("Tijolos")).linhas, "=....\n===..\n..##=");
    await pessoa.atalho("Z");
    await pessoa.atalho("Z");
    assert.deepEqual((await pessoa.no("Tijolos")).pos, [1, 1]);
  });
}

/** @param {object} ajudas O que o testar-mosaicos.mjs partilha. */
export async function testarNoEditor(ajudas) {
  const { testar, semErros, abrir, pausa, servidor, id, gravar, cenaCom } = ajudas;
  const aspeto = { forma: "circulo", tamanho: [0.6, 0.6], cor: "#facc15" };
  const cena = cenaCom(PROPS, [{ tipo: "Forma2D", nome: "Moeda", props: { pos: [2, 4], ...aspeto } }]);
  const tijolos = { pos: [1, 1], linhas: "##=", cores: "=:#f59e0b" };
  cena.raiz.filhos.push({
    tipo: "No2D",
    nome: "Pai",
    props: { pos: [2, 3] },
    filhos: [{ tipo: "Mapa2D", nome: "Tijolos", props: tijolos }],
  });
  gravar(cena);
  const pagina = await abrir(`${servidor.url}#${id}`, { largura: 1440, altura: 900, quadros: true });
  try {
    assert.ok(await pagina.ate("window.__oficina?.E.vista && !!__oficina.E.aba?.doc", 25000), "o editor não abriu");
    await pausa(1500);
    const pessoa = new Pessoa(pagina, pausa);
    const tudo = { ...ajudas, pagina };
    await testarPinturas(pessoa, tudo);
    await testarCrescer(pessoa, tudo);
    await testarPaleta(pessoa, tudo);
    await testarSemPincel(pessoa, tudo);
    await testarSemTileset(pessoa, tudo);
    await testar("30. consola do editor sem erros", () => semErros(pagina));
  } finally {
    await pagina.fechar();
  }
}
