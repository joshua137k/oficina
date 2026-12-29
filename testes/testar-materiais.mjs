// Os materiais de um .glb trocados por ficheiros .material.json.
//   node testes/testar-materiais.mjs [pasta para as imagens, ou -] [parte]
import { noProjetos } from "../programa/nucleo/pasta-projetos.mjs";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  abrir,
  abrirCena,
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
import { erroNosMateriais, materiaisDoGlb } from "../programa/nucleo/materiais.mjs";
import { mudarFicheiro } from "../programa/nucleo/referencias.mjs";
import { verificarProjeto } from "../programa/nucleo/verificar.mjs";

const ROBO = fileURLToPath(noProjetos("Ilha3D/recursos/robot.glb"));
const VERDE = "recursos/verde.material.json";
const TINTA = "recursos/tinta.material.json";
const RISCAS = "recursos/riscas.material.json";
const NOMES = ["chapa", "escuro", "claro", "visor", "painel"];

const gravarJson = (caminho, valor) =>
  writeFileSync(join(pasta, caminho), JSON.stringify(valor, null, 2));

/** Um quadrado deitado, de 1 m, feito de dois triângulos com um material cada. Sem esqueleto. */
function gravarPlaca() {
  const pontos = Float32Array.from([-0.5, 0, -0.5, -0.5, 0, 0.5, 0.5, 0, 0.5, 0.5, 0, -0.5]);
  const indices = Uint16Array.from([0, 1, 2, 0, 2, 3]);
  const dados = Buffer.concat([Buffer.from(pontos.buffer), Buffer.from(indices.buffer)]);
  const primitivas = [1, 2].map((indice, material) => ({
    attributes: { POSITION: 0 },
    indices: indice,
    material,
  }));
  gravarJson("recursos/placa.gltf", {
    asset: { version: "2.0" },
    buffers: [
      { byteLength: 60, uri: `data:application/octet-stream;base64,${dados.toString("base64")}` },
    ],
    bufferViews: [
      { buffer: 0, byteLength: 48 },
      { buffer: 0, byteOffset: 48, byteLength: 12 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 4, type: "VEC3" },
      { bufferView: 1, componentType: 5123, count: 3, type: "SCALAR" },
      { bufferView: 1, byteOffset: 6, componentType: 5123, count: 3, type: "SCALAR" },
    ],
    materials: [{ name: "um" }, { name: "dois" }],
    meshes: [{ primitives: primitivas }],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
  });
}

copyFileSync(ROBO, join(pasta, "recursos/robot.glb"));
gravarPlaca();
gravarJson(VERDE, { cor: "#10e020", brilho: 0.1 });
gravarJson(TINTA, { corDaPeca: true, brilho: 0.4 });
gravarJson(RISCAS, { shader: "recursos/riscas.glsl" });
writeFileSync(
  join(pasta, "recursos/riscas.glsl"),
  "void superficie(inout Superficie s) {\n" +
    "  s.cor = mix(vec3(1.0, 0.0, 0.0), vec3(1.0), step(0.5, fract(vMundo.y * 6.0)));\n}\n",
);

const robo = (nome, lado, props = {}) =>
  criarNo("Modelo", nome, {
    ficheiro: "recursos/robot.glb",
    animacao: "andar",
    pos: [lado, 0, 0],
    ...props,
  });

const cenario = [
  criarNo("Ambiente", "Ar", { qualidade: "normal" }),
  criarNo("Sol", "Sol", { rot: [-40, 20, 0] }),
  criarNo("Camara", "Camara", { pos: [0, 1.4, 7], rot: [-4, 0, 0] }),
];
const placas = [0, 1, 2, 3].map((i) =>
  criarNo("Modelo", `Placa${i}`, { ficheiro: "recursos/placa.gltf", pos: [i * 1.1 - 1.6, 0, 2] }),
);
escreverCenas({
  jogo: [
    ...cenario,
    robo("Original", -3),
    robo("Verde", -1, { materiais: { chapa: VERDE } }),
    robo("Pintado", 1, { cor: "#3050ff", materiais: { "*": TINTA, visor: VERDE } }),
    robo("Riscado", 3, { materiais: { chapa: RISCAS, claro: RISCAS } }),
  ],
  placas: [...cenario, criarNo("No3D", "Todas", { juntarNoJogo: true, tamanhoZona: 0 }, placas)],
  editor: [...cenario, robo("Robo", 0)],
});

/** Na página: o que cada parte de um modelo tem, pelo nome do material no .glb. */
const LER_PARTES = `
  globalThis.partesDe = (nome) => Object.fromEntries(
    no(nome).modelo._partes.map(({ obj, material }) => [material.nome, {
      material: obj._lote.material.id,
      cor: [...obj.e.slice(4, 8)].map((valor) => +valor.toFixed(2)),
    }]),
  );
  // cada grupo de cópias tem de saber quantos objetos o usam
  globalThis.contasCertas = () => {
    const usos = new Map();
    for (const { modelo } of ["Original", "Verde", "Pintado", "Riscado"].map(no))
      for (const { obj } of modelo._partes) usos.set(obj._lote, (usos.get(obj._lote) ?? 0) + 1);
    return [...usos].every(([lote, quantos]) => lote.usos === quantos);
  };
`;

/**
 * Quantos pontos da imagem passam numa conta.
 * @param {{ largura: number, altura: number, cor: (x: number, y: number) => number[] }} imagem
 * @param {(r: number, g: number, b: number) => boolean} serve
 */
function contar(imagem, serve) {
  let quantos = 0;
  for (let y = 0; y < imagem.altura; y += 2) {
    for (let x = 0; x < imagem.largura; x += 2) {
      const [r, g, b] = imagem.cor(x, y);
      if (serve(r, g, b)) quantos++;
    }
  }
  return quantos;
}
const eVerde = (r, g, b) => g > r + 60 && g > b + 60;

/** @param {string} cena */
async function abrirComPartes(cena) {
  const pagina = await abrirCena(cena);
  await pagina.avaliar(`void (() => { ${LER_PARTES} })()`);
  return { pagina, ler: (nome) => pagina.avaliar(`partesDe("${nome}")`) };
}

async function provarJogo() {
  const { pagina, ler } = await abrirComPartes("jogo");
  const [original, verde, pintado] = [
    await ler("Original"),
    await ler("Verde"),
    await ler("Pintado"),
  ];

  const iguais = NOMES.filter((nome) => original[nome].material === verde[nome].material);
  verifica("só muda o material da tabela", iguais.join() === "escuro,claro,visor,painel", iguais);
  const cores = NOMES.map((nome) => pintado[nome].cor.join());
  verifica(
    "«*» serve aos outros, com a cor do nó, e a linha própria ganha",
    new Set(cores).size === 2 && cores.filter((cor) => cor === cores[3]).length === 1,
    cores,
  );
  const imagem = await fotografar(pagina, "materiais-jogo");
  const verdes = contar(imagem, eVerde);
  verifica("vê-se no ecrã", verdes > 200, verdes);
  const vermelhos = contar(imagem, (r, g, b) => r > g + 90 && r > b + 90);
  verifica("um shader próprio funciona num modelo com esqueleto", vermelhos > 60, vermelhos);
  semErros(pagina, "jogo");
  await pagina.fechar();
}

async function provarTrocas() {
  const { pagina, ler } = await abrirComPartes("jogo");
  const original = await ler("Original");
  const verdes = contar(await fotografar(pagina, "materiais-antes"), eVerde);

  // a troca a meio não recomeça a animação
  const troca = await pagina.avaliar(`(async () => {
    const original = no("Original");
    const modelo = original.modelo;
    const antes = modelo.tempo;
    original.definir("materiais", { chapa: "${VERDE}" });
    return {
      mesmo: original.modelo === modelo,
      seguiu: modelo.animacao === "andar" && modelo.tempo === antes,
      certas: contasCertas(),
    };
  })()`);
  verifica("trocar a meio do jogo não refaz o modelo", troca.mesmo && troca.seguiu, troca);
  verifica("e as contas dos grupos de cópias ficam certas", troca.certas, troca);
  await pausa(200);
  const depois = contar(await fotografar(pagina, "materiais-troca"), eVerde);
  verifica("e vê-se logo", depois > verdes * 1.5, [verdes, depois]);

  const partilhado = await pagina.avaliar(`(async () => {
    const modelo = no("Verde").modelo;
    await __arvore.mudarMaterial("${VERDE}", { cor: "#ff00ff", alfa: 0.5 });
    return { mesmo: no("Verde").modelo === modelo, cor: partesDe("Verde").chapa.cor };
  })()`);
  verifica(
    "mudarMaterial() chega aos modelos, com a opacidade",
    partilhado.mesmo && partilhado.cor.join() === "1,0,1,0.5",
    partilhado,
  );
  await pagina.avaliar(`void (() => {
    no("Verde").definir("cor", "#808080");
    no("Verde").definir("escala", [-1, 1, 1]);
  })()`);
  await pausa(200);
  const espelhado = await ler("Verde");
  verifica("a tinta do nó não mexe na parte trocada", espelhado.chapa.cor.join() === "1,0,1,0.5");
  verifica("mas pinta as outras", espelhado.claro.cor[0] < 0.3, espelhado.claro);

  const reposto = await pagina.avaliar(`(async () => {
    for (const nome of ["Original", "Verde", "Pintado", "Riscado"]) no(nome).definir("materiais", {});
    await quadros(3);
    return { partes: partesDe("Original"), certas: contasCertas(), espelhado: partesDe("Verde") };
  })()`);
  verifica(
    "sem tabela volta tudo ao material do .glb",
    JSON.stringify(reposto.partes) === JSON.stringify(original) && reposto.certas,
    reposto,
  );
  semErros(pagina, "trocas");
  await pagina.fechar();
}

async function provarPlacas() {
  const { pagina } = await abrirComPartes("placas");
  const contas = await pagina.avaliar(`(async () => {
    const partes = () => no("Todas").filhos.flatMap((placa) => placa.modelo._partes);
    const juntas = partes().filter(({ obj }) => obj._junto).length;
    await __arvore.cenas.ler("${VERDE}");
    no("Todas/Placa1").definir("materiais", { um: "${VERDE}" });
    await quadros(4);
    const visiveis = partes().filter(({ obj }) => obj.visivel).length;
    return { juntas, visiveis, cor: partesDe("Todas/Placa1").um.cor };
  })()`);
  verifica("as placas estavam juntas numa malha só", contas.juntas === 8, contas);
  verifica(
    "trocar o material de uma tira-a da malha junta, e vê-se tudo",
    contas.visiveis === 8 && contas.cor[1] > 0.6,
    contas,
  );
  const verdes = contar(await fotografar(pagina, "materiais-placas"), eVerde);
  verifica("e só essa metade fica verde", verdes > 50, verdes);
  semErros(pagina, "placas");
  await pagina.fechar();
}

async function provarVerificador() {
  verifica("lê os nomes dos materiais do .glb", materiaisDoGlb(ROBO).join() === NOMES.join());
  verifica("e os de um .gltf", materiaisDoGlb(join(pasta, "recursos/placa.gltf")).length === 2);
  verifica("uma tabela certa passa", erroNosMateriais({ chapa: VERDE, "*": TINTA }) === "");
  const erradas = [[], "x", { chapa: 3 }, { chapa: "recursos/robot.glb" }];
  verifica("uma tabela mal feita é recusada", erradas.every(erroNosMateriais));

  const limpo = await verificarProjeto(projeto);
  verifica("o projeto de prova não tem erros", limpo.ok, limpo.erros);
  const materiais = { chapinha: VERDE, visor: "recursos/nada.material.json" };
  escreverCenas({ torta: [robo("Torto", 0, { materiais })] });
  const relatorio = await verificarProjeto(projeto);
  const diz = (lista, texto) => lista.some(({ mensagem }) => mensagem.includes(texto));
  verifica(
    "avisa de um nome que o modelo não tem, e diz os que há",
    diz(relatorio.avisos, "(tem: chapa"),
    relatorio.avisos,
  );
  verifica("e dá erro num ficheiro que falta", diz(relatorio.erros, "nada.material.json"));

  mudarFicheiro(projeto, VERDE, "recursos/erva.material.json");
  const cena = JSON.parse(readFileSync(join(pasta, "cenas/jogo.cena.json"), "utf8"));
  const { chapa } = cena.raiz.filhos.find(({ nome }) => nome === "Verde").props.materiais;
  verifica("mudar o nome do ficheiro acerta a tabela", chapa === "recursos/erva.material.json");
  mudarFicheiro(projeto, "recursos/erva.material.json", VERDE);
}

const NO_EDITOR = `
  globalThis.robo = () => __oficina.E.aba.doc.raiz.filhos.find(({ nome }) => nome === "Robo");
  globalThis.linha = (nome) => [...document.querySelectorAll(".prop")]
    .find((prop) => prop.querySelector(".rotulo")?.textContent.trim() === nome);
  globalThis.carregar = (texto) => [...document.querySelectorAll(".menu button, dialog button")]
    .find((botao) => botao.textContent.trim() === texto).click();
`;

async function provarEditor() {
  const editor = await abrir(`${servidor.url}#${projeto.id}`, {
    largura: 1440,
    altura: 1000,
    quadros: true,
  });
  await editor.ate("!!window.__oficina?.E.vista", 35000);
  await editor.avaliar("void __oficina.acoes.abrir('cenas/editor.cena.json')");
  await editor.ate("__oficina.E.aba?.doc?.raiz.filhos.some((no) => no.nome === 'Robo')", 20000);
  await editor.avaliar(`void (() => { ${NO_EDITOR} __oficina.acoes.escolher([robo()._id]); })()`);
  const linhas = NOMES.map((nome) => `linha("${nome}")`).join(" && ");
  verifica("há uma linha por material do .glb", await editor.ate(`!!(${linhas})`, 15000));
  verifica("e uma para os outros", await editor.avaliar("!!linha('Os outros')"));

  const materialNaVista = (nome) =>
    editor.em(
      /\/vista\//,
      `(() => {
        const partes = [...vista.jogo.render._modelos].flatMap((modelo) => modelo._partes);
        return partes.find(({ material }) => material.nome === "${nome}")?.obj.e.slice(4, 7).join();
      })()`,
    );
  const antes = await materialNaVista("chapa");
  await editor.avaliar("linha('chapa').querySelector('.bt').click()");
  await pausa(200);
  await editor.avaliar(`carregar("${VERDE}")`);
  await pausa(700);
  const tabela = await editor.avaliar("robo().props.materiais");
  verifica("escolher no menu escreve na tabela", tabela?.chapa === VERDE, tabela);
  verifica("e a vista muda logo", (await materialNaVista("chapa")) !== antes);
  verifica(
    "os campos do ficheiro aparecem",
    (await editor.ate("!!linha('Brilho')", 5000)) ||
      (await editor.avaliar("!!document.querySelector('#p-material-brilho')")),
  );
  await fotografar(editor, "materiais-editor");

  await editor.avaliar(
    "linha('visor').querySelector('[aria-label^=\"Fazer um material\"]').click()",
  );
  await pausa(300);
  await editor.avaliar("carregar('Criar')");
  await pausa(900);
  const feito = JSON.parse(readFileSync(join(pasta, "recursos/visor.material.json"), "utf8"));
  verifica("«mais» faz um ficheiro com a cor que a parte tinha", feito.cor === "#7ff3ff", feito);
  await editor.avaliar("__oficina.E.aba.doc.desfazer(), __oficina.E.aba.doc.desfazer(), 0");
  await pausa(500);
  verifica(
    "Ctrl+Z desfaz as trocas",
    (await editor.avaliar("robo().props.materiais === undefined")) &&
      (await materialNaVista("chapa")) === antes,
  );
  semErros(editor, "editor");
  await editor.fechar();
}

await correrPartes({
  jogo: provarJogo,
  trocas: provarTrocas,
  placas: provarPlacas,
  verificador: provarVerificador,
  editor: provarEditor,
});
