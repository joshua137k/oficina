// Cópias de uma cena com mudanças nos nós de dentro: no jogo, nas ferramentas das IAs, ao mudar nomes e no editor.
//   node testes/testar-dentro.mjs [pasta para as imagens, ou -] [parte]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  abrir,
  abrirCena,
  correrPartes,
  criarNo,
  fotografar,
  pasta,
  pausa,
  projeto,
  semErros,
  servidor,
  verifica,
} from "./jogo-de-prova.mjs";
import * as Cenas from "../programa/nucleo/cenas.mjs";
import { procurar } from "../programa/nucleo/procura.mjs";
import * as Projetos from "../programa/nucleo/projetos.mjs";
import { textosDoProjeto } from "../programa/nucleo/textos.mjs";
import { verificarProjeto } from "../programa/nucleo/verificar.mjs";

const CASTANHO = "#884422";
const VERDE = "#22aa44";
const AZUL = "#2255dd";
const RUA = "cenas/rua.cena.json";
const CASA = "cenas/casa.cena.json";
const PORTA = "cenas/porta.cena.json";

const gravar = (caminho, texto) => writeFileSync(join(pasta, caminho), texto);
const lerTexto = (caminho) => readFileSync(join(pasta, caminho), "utf8");
const lerCena = (caminho) => JSON.parse(lerTexto(caminho));
const gravarCena = (caminho, raiz) => gravar(caminho, JSON.stringify({ formato: 1, raiz }));
const copia = (cena, nome, resto = {}) => ({ cena, nome, ...resto });
const caixa = (nome, cor, pos, tamanho) => criarNo("Malha", nome, { cor, pos, tamanho, brilho: 0 });
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

gravar(
  "guioes/folha.js",
  `import { Guiao, P } from "../motor/cena/index.js";
export default class extends Guiao {
  static propriedades = { voltas: P.numero(1), alvo: P.no() };
}
`,
);
gravar(
  "guioes/contador.js",
  `import { Guiao } from "../motor/cena/index.js";
export default class extends Guiao {
  /** @type {number} */
  vezes = 0;
  contar() {
    this.vezes++;
  }
}
`,
);

/** Uma rua com três casas iguais. A segunda é diferente por dentro, e a porta dela é outra cena. */
function escreverRua() {
  gravarCena(PORTA, {
    ...criarNo("No3D", "Porta", {}, [
      {
        ...caixa("Folha", CASTANHO, [0, 1, 0], [1, 2, 0.1]),
        guiao: { ficheiro: "guioes/folha.js", props: { voltas: 3 } },
      },
      caixa("Batente", "#ffffff", [0, 2.1, 0], [1.2, 0.2, 0.1]),
    ]),
  });
  gravarCena(
    CASA,
    criarNo("No3D", "Casa", {}, [
      caixa("Paredes", "#cccccc", [0, 1.5, 0], [3, 3, 3]),
      copia(PORTA, "Entrada", { props: { pos: [0, 0, 1.6] } }),
      criarNo("Temporizador", "Relogio", { espera: 0.1 }),
      criarNo("Letreiro", "Nome", { texto: "Casa", pos: [0, 4, 0] }),
    ]),
  );
  // uma cena que herda de outra: a raiz dela também é uma cópia
  gravarCena("cenas/torre.cena.json", {
    ...copia(CASA, "Torre"),
    mudancas: { Paredes: { props: { tamanho: [3, 6, 3] } } },
    filhos: [caixa("Telhado", AZUL, [0, 6, 0], [3.4, 0.3, 3.4])],
  });
  gravarCena(
    RUA,
    criarNo("No3D", "Rua", {}, [
      criarNo("Ambiente", "Ar", { qualidade: "baixa" }),
      criarNo("Sol", "Sol", { rot: [-40, 20, 0] }),
      criarNo("Camara", "Camara", { pos: [4, 3, 13], rot: [-4, 0, 0] }),
      { ...criarNo("No3D", "Conta"), guiao: { ficheiro: "guioes/contador.js" } },
      copia(CASA, "Casa1"),
      copia(CASA, "Casa2", {
        props: { pos: [4, 0, 0] },
        mudancas: {
          Paredes: { props: { cor: VERDE }, grupos: ["verdes"] },
          "Entrada/Folha": {
            props: { cor: AZUL },
            guiao: { props: { voltas: 9, alvo: "../../../Conta" } },
          },
          Relogio: { ligacoes: [{ sinal: "fim", para: "../../Conta", metodo: "contar" }] },
          Nome: { props: { texto: "Casa da esquina" } },
        },
        filhos: [caixa("Caixote", CASTANHO, [0, 0.3, 3], [0.6, 0.6, 0.6])],
      }),
      copia("cenas/torre.cena.json", "Torre", { props: { pos: [8, 0, 0] } }),
    ]),
  );
}

async function provarJogo() {
  escreverRua();
  const pagina = await abrirCena("rua");
  const visto = await pagina.avaliar(`({
    cores: ["Casa1", "Casa2"].map((casa) => no(casa + "/Paredes").cor),
    portas: ["Casa1", "Casa2"].map((casa) => no(casa + "/Entrada/Folha").cor),
    batente: no("Casa2/Entrada/Batente").cor,
    voltas: ["Casa1", "Casa2"].map((casa) => no(casa + "/Entrada/Folha").guiao.voltas),
    grupo: [no("Casa1/Paredes").emGrupo?.("verdes"), no("Casa2/Paredes").emGrupo?.("verdes")],
    vezes: no("Conta").guiao.vezes,
    caixote: !!no("Casa2/Caixote"),
    torre: no("Torre/Paredes").tamanho,
    telhado: !!no("Torre/Telhado"),
  })`);
  verifica("só muda a cópia que se mudou", igual(visto.cores, ["#cccccc", VERDE]), visto.cores);
  verifica("também numa cena dentro da cena", igual(visto.portas, [CASTANHO, AZUL]), visto.portas);
  verifica("o que não se mudou fica como no original", visto.batente === "#ffffff", visto.batente);
  verifica("as propriedades do guião de dentro", igual(visto.voltas, [3, 9]), visto.voltas);
  verifica("os grupos juntam-se", !visto.grupo[0] && visto.grupo[1], visto.grupo);
  verifica("um sinal de dentro chega à cena de fora", visto.vezes > 1, visto.vezes);
  verifica("os nós juntos à cópia continuam lá", visto.caixote);
  verifica("uma cena que herda de outra", igual(visto.torre, [3, 6, 3]) && visto.telhado, visto);
  await fotografar(pagina, "dentro-jogo");
  semErros(pagina, "rua");
  await pagina.fechar();
}

/** Faz operações numa cena como o MCP. */
function mudar(ficheiro, operacoes) {
  const { cena, marca } = Cenas.lerCena(projeto, ficheiro);
  const saber = Cenas.saberDoProjeto(projeto, ficheiro);
  const feito = Cenas.mudar(cena, operacoes, undefined, saber);
  Cenas.gravarCena(projeto, ficheiro, feito.cena, marca);
  const outras = Cenas.acertarOutras(
    projeto,
    ficheiro,
    feito.antes,
    feito.depois,
    undefined,
    saber,
  );
  return { ...feito, outras };
}
const casa = (nome) => Cenas.achar(lerCena(RUA), nome).no;

function recusa(operacao) {
  try {
    mudar(RUA, [operacao]);
    return "";
  } catch (erro) {
    return erro.message;
  }
}

function provarFerramentas() {
  escreverRua();
  const original = lerTexto(CASA);
  mudar(RUA, [
    { op: "definir", no: "Casa1/Entrada/Folha", props: { cor: VERDE } },
    { op: "ligar", no: "Casa1/Relogio", sinal: "fim", para: "../../Conta", metodo: "contar" },
  ]);
  const { mudancas } = casa("Casa1");
  verifica(
    "definir e ligar chegam a um nó de dentro",
    mudancas["Entrada/Folha"].props.cor === VERDE && mudancas.Relogio.ligacoes.length === 1,
    mudancas,
  );
  verifica("a outra cena não muda", lerTexto(CASA) === original);
  mudar(RUA, [{ op: "repor", no: "Casa1/Relogio" }]);
  verifica("repor um nó", igual(Object.keys(casa("Casa1").mudancas), ["Entrada/Folha"]));
  mudar(RUA, [{ op: "repor", no: "Casa1" }]);
  verifica("repor a cópia toda não deixa nada escrito", !("mudancas" in casa("Casa1")));

  const recusas = [
    [{ op: "definir", no: "Casa1/Paredes", props: { voltas: 2 } }, /não tem a propriedade/],
    [{ op: "definir", no: "Casa1/Janela", props: { cor: AZUL } }, /não há «Janela»/],
    [{ op: "definir", no: "Casa1/Paredes", nome: "Muro" }, /só se muda na cena/],
    [{ op: "apagar", no: "Casa1/Paredes" }, /muda essa cena/],
    [
      { op: "juntar", pai: "", no: copia(CASA, "C", { mudancas: { Nada: { props: {} } } }) },
      /não há «Nada»/,
    ],
  ].map(([operacao, certo]) => [recusa(operacao), certo]);
  verifica(
    "recusa o que não se pode fazer, e diz porquê",
    recusas.every(([mensagem, certo]) => certo.test(mensagem)),
    recusas.map(([mensagem]) => mensagem),
  );
  const desenho = Cenas.desenhar(lerCena(RUA).raiz);
  verifica(
    "oficina_cena mostra o que muda lá dentro",
    /\(lá dentro\) Entrada\/Folha/.test(desenho),
  );
}

async function provarProcura() {
  escreverRua();
  const { nos } = procurar(projeto, "esquina");
  verifica("procurar encontra o que está mudado", nos[0]?.onde === "lá dentro, Nome: props", nos);
  const textos = await textosDoProjeto(projeto);
  verifica("os textos mudados também se traduzem", textos.has("Casa da esquina"));
}

function provarNomes() {
  escreverRua();
  mudar(RUA, [{ op: "definir", no: "Conta", nome: "Placar" }]);
  const { mudancas } = casa("Casa2");
  verifica(
    "um nó desta cena muda de nome: os caminhos lá de dentro vão atrás",
    mudancas.Relogio.ligacoes[0].para === "../../Placar" &&
      mudancas["Entrada/Folha"].guiao.props.alvo === "../../../Placar",
    mudancas,
  );
  const { outras } = mudar(CASA, [
    { op: "definir", no: "Entrada", nome: "PortaDaRua" },
    { op: "definir", no: "Paredes", nome: "Muros" },
  ]);
  const depois = casa("Casa2").mudancas;
  verifica(
    "um nó da outra cena muda de nome: a mudança continua nele",
    depois["PortaDaRua/Folha"]?.props.cor === AZUL && depois.Muros?.props.cor === VERDE,
    depois,
  );
  verifica(
    "em todas as cenas que a usam",
    outras.mudadas.length === 2 && !!lerCena("cenas/torre.cena.json").raiz.mudancas.Muros,
    outras,
  );
  mudar(PORTA, [{ op: "definir", no: "Folha", nome: "Tabua" }]);
  verifica(
    "e através de duas cenas",
    casa("Casa2").mudancas["PortaDaRua/Tabua"]?.guiao.props.alvo === "../../../Placar",
    casa("Casa2").mudancas,
  );
}

async function provarVerificador() {
  escreverRua();
  const limpo = await verificarProjeto(projeto);
  verifica("uma rua certa não tem queixas", !limpo.erros.length && !limpo.avisos.length, [
    limpo.erros,
    limpo.avisos,
  ]);
  const cena = lerCena(RUA);
  Cenas.achar(cena, "Casa2").no.mudancas = {
    Chamine: { props: { cor: AZUL } },
    Paredes: { props: { cor: "azul" } },
    "Entrada/Folha": { guiao: { props: { alvo: "../../../Ninguem" } } },
    Relogio: { ligacoes: [{ sinal: "fim", para: "../../Conta", metodo: "somar" }] },
  };
  gravar(RUA, JSON.stringify(cena));
  const { erros, avisos } = await verificarProjeto(projeto);
  const mensagens = [...erros, ...avisos].map(({ no, mensagem }) => `${no}: ${mensagem}`);
  const esperadas = [
    /Casa2: muda «Chamine», que já não existe/,
    /Casa2\/Paredes: «cor» tem de ser uma cor/,
    /Casa2\/Entrada\/Folha: guião, «alvo» aponta para .*Ninguem/,
    /Casa2\/Relogio: ligação de «fim»: «Conta» não tem o método somar/,
  ];
  verifica(
    "um nó que já não há, uma cor, um caminho e um método errados",
    esperadas.every((certa) => mensagens.some((mensagem) => certa.test(mensagem))),
    mensagens,
  );
  verifica("e mais nada", mensagens.length === esperadas.length, mensagens);
}

const NO_EDITOR = `
  globalThis.documento = () => __oficina.E.aba.doc;
  globalThis.filho = (nome) => documento().raiz.filhos.find((no) => no.nome === nome);
  globalThis.linha = (nome, vez = 0) =>
    [...document.querySelectorAll('[aria-label="Nós da cena"] .item')]
      .filter((item) => item.querySelector(".texto")?.textContent === nome)[vez];
  globalThis.doMenu = (texto) =>
    [...document.querySelectorAll("[role=menuitem], .menu button")]
      .find((botao) => botao.textContent.includes(texto));
`;

async function provarEditor() {
  escreverRua();
  const editor = await abrir(`${servidor.url}#${projeto.id}`, {
    largura: 1440,
    altura: 900,
    quadros: true,
  });
  const js = (codigo) => editor.avaliar(codigo);
  const naVista = (codigo) => editor.em(/\/vista\//, codigo);
  await editor.ate("!!window.__oficina?.E.vista", 35000);
  await js(`void __oficina.acoes.abrir('${RUA}')`);
  await editor.ate("__oficina.E.aba?.doc?.raiz.nome === 'Rua'", 20000);
  await js(`void (() => { ${NO_EDITOR} })()`);
  await editor.ate("!!linha('Entrada') && !!__oficina.E.tipos", 35000);

  verifica(
    "uma cópia já mudada mostra o que tem dentro; as outras não",
    await js("!!linha('Entrada') && !linha('Entrada', 1) && !!linha('Caixote')"),
  );
  verifica(
    "e marca o que é diferente",
    (await js("!!linha('Paredes').querySelector('.mudado')")) &&
      !(await js("!!linha('Batente').querySelector('.mudado')")),
  );
  await provarMenuEInspetor(editor, js, naVista);
  await provarNaVista(editor, js, naVista);
  await provarDesfazer(editor, js, naVista);
  await fotografar(editor, "dentro-editor");
  semErros(editor, "editor");

  await editor.fechar();
}

/** Abre a primeira casa pelo menu e muda a cor da porta no Inspetor. */
async function provarMenuEInspetor(editor, js, naVista) {
  await js("void __oficina.acoes.escolher([filho('Casa1')._id])");
  await js("__oficina.acoes.menuDoNo(300, 300)");
  await editor.ate("!!doMenu('Editar o que está dentro')", 3000);
  await js("doMenu('Editar o que está dentro').click()");
  verifica("o menu abre a cópia", !!(await editor.ate("!!linha('Folha', 1)", 5000)));

  await js("linha('Folha').click()");
  const id = await js("documento().escolhidos[0]");
  verifica("clicar na árvore escolhe um nó de dentro", /^\d+>Entrada\/Folha$/.test(id), id);
  verifica(
    "o Inspetor diz de onde vem e não deixa mudar o nome",
    await js(
      `/só muda em «Casa1»/.test(document.querySelector("p.de-dentro")?.textContent) &&
       document.querySelector('[aria-label="Nome do nó"]').disabled`,
    ),
  );
  await fotografar(editor, "dentro-inspetor");
  await js(`documento().definir(["${id}"], "cor", "${VERDE}", "${CASTANHO}")`);
  await js("__oficina.acoes.fila()");
  const cores = await naVista(CORES_DAS_PORTAS);
  verifica("a vista mostra a cor nova só nessa casa", igual(cores, [VERDE, AZUL]), cores);
  const escrita = await js("filho('Casa1').mudancas");
  verifica(
    "a cor fica escrita na cópia",
    igual(escrita, { "Entrada/Folha": { props: { cor: VERDE } } }),
    escrita,
  );
  await js(`documento().definir(["${id}"], "cor", "${CASTANHO}", "${CASTANHO}")`);
  verifica("a cor do original não se escreve", !(await js("!!filho('Casa1').mudancas")));
  await js(`__oficina.acoes.nome("${id}", "Outra")`).catch(() => {});
  await js(`documento().escolhidos = ["${id}"]; documento().apagar(); documento().duplicar()`);
  verifica(
    "não se apaga, não se duplica e não muda de nome",
    (await js("documento().raiz.filhos.length")) === 7 && (await js("!!linha('Folha', 1)")),
  );
}

/** Clicar numa parte de uma cópia aberta, e arrastá-la, só mexe nessa cópia. */
async function provarNaVista(editor, js, naVista) {
  await js("void __oficina.acoes.escolher([])");
  await naVista(`void vista.focar(vista.arvore.cena.obter("Casa1/Paredes")._id)`);
  await pausa(900);
  const [x, y] = await sitioDoNo(js, naVista, "Casa1/Paredes");
  await clicar(editor, x, y);
  const escolhido = await js("documento().escolhido?.nome");
  const daCopia = await js("documento().escolhido?.copia?.nome");
  verifica(
    "clicar na vista escolhe o nó de dentro da cópia aberta",
    escolhido && daCopia === "Casa1",
    [escolhido, daCopia],
  );

  await js("void __oficina.acoes.escolher([documento().raiz.filhos.at(-1)._id])");
  const antes = [0, 1.5, 0];
  const depois = [0, 2.5, 0];
  const paredes = await js("filho('Casa1')._id + '>Paredes'");
  await naVista(
    `void vista.arvore.cena.obter("Casa1/Paredes").definir("pos", ${JSON.stringify(depois)})`,
  );
  const lugar = (pos) => ({ pos, rot: [0, 0, 0], escala: [1, 1, 1] });
  const arrasto = [{ id: paredes, antes: lugar(antes), depois: lugar(depois) }];
  await naVista(`void vista.ao.transformou(${JSON.stringify(arrasto)}, false)`);
  await editor.ate("!!filho('Casa1').mudancas?.Paredes", 3000);
  const mudancas = await js("filho('Casa1').mudancas");
  verifica(
    "arrastar grava o lugar na cópia",
    igual(mudancas?.Paredes?.props?.pos, depois),
    mudancas,
  );
}

/** Desfazer, fechar a cópia, repor e guardar. */
async function provarDesfazer(editor, js, naVista) {
  const alturas = `["Casa1", "Casa2"].map((casa) =>
    vista.arvore.cena.obter(casa + "/Paredes").pos[1])`;
  await js("void documento().desfazer()");
  await js("__oficina.acoes.fila()");
  verifica("desfazer volta ao lugar da cena original", igual(await naVista(alturas), [1.5, 1.5]));
  await js("__oficina.acoes.abrirCopia(filho('Casa1')._id, false)");
  verifica("esconder tira os nós da árvore", !(await js("!!linha('Folha', 1)")));
  await js("void documento().refazer()");
  await js("__oficina.acoes.fila()");
  verifica("refazer chega a uma cópia fechada", igual(await naVista(alturas), [2.5, 1.5]));

  await js("void documento().reporCopia(filho('Casa2')._id)");
  await js("__oficina.acoes.fila()");
  const cores = await naVista(CORES_DAS_PORTAS);
  verifica("repor tudo volta ao original", igual(cores, [CASTANHO, CASTANHO]), cores);
  verifica(
    "e o que está mudado na outra continua",
    igual(await naVista(alturas), [2.5, 1.5]),
    await naVista(alturas),
  );
  await js("__oficina.guardarTudo().then(() => 1)");
  await pausa(300);
  verifica(
    "guardar escreve-o no ficheiro",
    igual(casa("Casa1").mudancas, { Paredes: { props: { pos: [0, 2.5, 0] } } }) &&
      !("mudancas" in casa("Casa2")),
    casa("Casa1").mudancas,
  );
}

const CORES_DAS_PORTAS = `["Casa1", "Casa2"].map((casa) =>
  vista.arvore.cena.obter(casa + "/Entrada/Folha").cor)`;

/** Onde está um nó no ecrã, em pontos da página do editor. */
async function sitioDoNo(js, naVista, caminho) {
  const [esquerda, topo] = await js(`(() => {
    const quadro = document.querySelector('iframe[title^="Vista"]').getBoundingClientRect();
    return [quadro.left, quadro.top];
  })()`);
  const [x, y] = await naVista(`(() => {
    const { mundo } = vista.arvore.cena.obter("${caminho}");
    const ponto = vista.jogo.render.projetar(mundo, {});
    return [ponto.x, ponto.y];
  })()`);
  return [esquerda + x, topo + y];
}

async function clicar(editor, x, y) {
  await editor.rato("mover", x, y);
  await editor.rato("descer", x, y);
  await editor.rato("subir", x, y);
  await pausa(200);
}

function provarFicheirosIguais() {
  const daOficina = (caminho) => readFileSync(new URL(`../${caminho}`, import.meta.url), "utf8");
  const partilhado = daOficina("motores/GameEngine/motor/cena/mudancas.js");
  verifica(
    "mudancas.js é igual no motor e no editor",
    partilhado === daOficina("programa/editor/mudancas.js"),
  );
}

await correrPartes({
  iguais: provarFicheirosIguais,
  jogo: provarJogo,
  ferramentas: provarFerramentas,
  procura: provarProcura,
  nomes: provarNomes,
  verificador: provarVerificador,
  editor: provarEditor,
});
