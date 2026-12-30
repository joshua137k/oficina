// Largar o que a cena anterior usava (motor/cena/largar.js) e a escala desigual das formas redondas.
//   node testes/testar-largar.mjs [pasta para as imagens, ou -] [parte]
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import {
  abrirCena,
  correrPartes,
  criarNo,
  escreverCenas,
  pasta,
  pausa,
  semErros,
  verifica,
} from "./jogo-de-prova.mjs";

/** Um PNG liso, para não depender de ficheiros de ninguém. */
function png(lado, [vermelho, verde, azul]) {
  const bloco = (nome, dados) => {
    const corpo = Buffer.concat([Buffer.from(nome), dados]);
    const saida = Buffer.alloc(corpo.length + 8);
    saida.writeUInt32BE(dados.length, 0);
    corpo.copy(saida, 4);
    saida.writeUInt32BE(crc32(corpo), corpo.length + 4);
    return saida;
  };
  const cabeca = Buffer.alloc(13);
  cabeca.writeUInt32BE(lado, 0);
  cabeca.writeUInt32BE(lado, 4);
  cabeca.set([8, 2, 0, 0, 0], 8);
  const linha = Buffer.from([0, ...Array(lado).fill([vermelho, verde, azul]).flat()]);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    bloco("IHDR", cabeca),
    bloco("IDAT", deflateSync(Buffer.concat(Array(lado).fill(linha)))),
    bloco("IEND", Buffer.alloc(0)),
  ]);
}

mkdirSync(join(pasta, "recursos"), { recursive: true });
mkdirSync(join(pasta, "guioes"), { recursive: true });
for (const [nome, cor] of Object.entries({
  so_a: [200, 40, 40],
  so_b: [40, 200, 40],
  comum: [40, 40, 200],
  guiao: [200, 200, 40],
  pedida: [40, 200, 200],
})) {
  writeFileSync(join(pasta, `recursos/${nome}.png`), png(64, cor));
}
const ROBO = new URL("../motores/GameEngine/exemplos/modelos/robot.glb", import.meta.url);
copyFileSync(ROBO, join(pasta, "recursos/robot.glb"));
writeFileSync(
  join(pasta, "guioes/precisa.js"),
  `import { Guiao } from "../motor/cena/index.js";
export default class extends Guiao {
  static precarregar = ["recursos/guiao.png"];
}
`,
);

const cubo = (nome, textura, x) => criarNo("Malha", nome, { textura, pos: [x, 0, 0] });
const olhar = () => [
  criarNo("Camara", "Camara", { pos: [0, 1, 7] }),
  criarNo("Sol", "Sol", { rot: [-50, 30, 0] }),
];
const bola = (nome, escala, pos, forma = "bola") =>
  criarNo("CorpoFixo", nome, { forma, escala, pos });
escreverCenas({
  a: [
    ...olhar(),
    cubo("SoA", "recursos/so_a.png", -1),
    cubo("Comum", "recursos/comum.png", 1),
    criarNo("Modelo", "Robo", { ficheiro: "recursos/robot.glb", pos: [0, -1, 0] }),
  ],
  b: [...olhar(), cubo("SoB", "recursos/so_b.png", -1), cubo("Comum", "recursos/comum.png", 1)],
  comGuiao: [
    ...olhar(),
    { ...criarNo("No3D", "Dono"), guiao: { ficheiro: "guioes/precisa.js", props: {} } },
  ],
  formas: [
    ...olhar(),
    bola("Alta", [1, 3, 1], [0, 0, 0]),
    bola("Igual", [2, 2, 2], [0, 10, 0]),
    bola("Larga", [2, 1, 1], [0, 20, 0], "capsula"),
  ],
});

const tem = (pagina) =>
  pagina.avaliar(
    `Object.fromEntries(["so_a", "so_b", "comum", "guiao", "pedida"]
      .map((n) => [n, __arvore.cenas.tem("recursos/" + n + ".png")]))`,
  );

async function trocar(pagina, cena) {
  await pagina.avaliar(`__arvore.irPara("cenas/${cena}.cena.json").then(() => quadros(8))`);
}

async function memoria3d() {
  const pagina = await abrirCena("a");
  verifica(
    "o projeto novo vem com largarRecursos",
    await pagina.avaliar("__arvore.largarRecursos === true"),
  );
  await pagina.avaliar(`globalThis.fraca = new WeakRef(__arvore.cenas.get("recursos/so_a.png")); 0`);
  await pagina.avaliar(`globalThis.fracaModelo = new WeakRef(__arvore.cenas.get("recursos/robot.glb")); 0`);
  await pagina.avaliar(`__arvore.cenas.ler("recursos/pedida.png").then(() => 0)`);
  const antes = await pagina.avaliar("__arvore.contarVivos()");

  await trocar(pagina, "b");
  const naB = await tem(pagina);
  verifica("sai o que só a cena anterior usava", !naB.so_a, naB);
  verifica("fica o que as duas usam e o que a nova traz", naB.comum && naB.so_b, naB);
  verifica("fica o que o código pediu", naB.pedida, naB);
  verifica(
    "a cena anterior sai da cache",
    await pagina.avaliar(`!__arvore.cenas.cenas.has("cenas/a.cena.json")`),
  );
  await pagina.pedir("HeapProfiler.enable");
  // o coletor pode segurar um valor por uma ou duas voltas
  for (let volta = 0; volta < 6 && !(await pagina.avaliar("fraca.deref() === undefined")); volta++) {
    await pagina.pedir("HeapProfiler.collectGarbage");
    await pausa(300);
  }
  verifica("a imagem sai mesmo da memória", await pagina.avaliar("fraca.deref() === undefined"));
  verifica("o modelo .glb também", await pagina.avaliar("fracaModelo.deref() === undefined"));

  await trocar(pagina, "a");
  const naA = await tem(pagina);
  verifica("voltar atrás lê outra vez", naA.so_a && naA.comum && !naA.so_b, naA);
  const depois = await pagina.avaliar("__arvore.contarVivos()");
  verifica(
    "ida e volta não deixa texturas nem ficheiros a mais",
    depois.texturas <= antes.texturas && depois.ficheiros <= antes.ficheiros,
    { antes, depois },
  );

  await trocar(pagina, "comGuiao");
  await trocar(pagina, "comGuiao");
  const comGuiao = await tem(pagina);
  verifica("o precarregar de um guião vivo fica", comGuiao.guiao, comGuiao);
  await trocar(pagina, "b");
  const semGuiao = await tem(pagina);
  verifica("e sai quando o guião já não está", !semGuiao.guiao, semGuiao);
  await trocar(pagina, "comGuiao");
  verifica("e volta a ser lido com o guião", (await tem(pagina)).guiao);
  semErros(pagina, "memória 3D");
  await pagina.fechar();
}

async function semLargar() {
  const pagina = await abrirCena("a");
  await pagina.avaliar("__arvore.largarRecursos = false");
  await trocar(pagina, "b");
  const naB = await tem(pagina);
  verifica("sem a opção, nada sai (como antes)", naB.so_a && naB.so_b, naB);
  const largado = await pagina.avaliar("__arvore.largarSemUso()");
  verifica("um guião pode pedir à mão", largado.ficheiros >= 1 && largado.cenas >= 1, largado);
  semErros(pagina, "sem a opção");
  await pagina.fechar();
}

async function formas() {
  const pagina = await abrirCena("formas");
  // um raio que vem da esquerda bate a uma distância do centro igual ao raio da forma
  const raioDe = (y) =>
    pagina.avaliar(
      `(() => { const t = __arvore.jogo.fisica.raio([-20, ${y}, 0], [1, 0, 0], 40);
        return t ? 20 - t.distancia : null; })()`,
    );
  const perto = (valor, esperado) => valor !== null && Math.abs(valor - esperado) < 0.02;
  const alta = await raioDe(0);
  verifica("bola (1, 3, 1): o raio é o do eixo maior, 1,5", perto(alta, 1.5), alta);
  const igual = await raioDe(10);
  verifica("bola (2, 2, 2): raio 1, como antes", perto(igual, 1), igual);
  const larga = await raioDe(20);
  verifica("cápsula (2, 1, 1): raio 1", perto(larga, 1), larga);
  const avisos = pagina.consola.filter((l) => /não se achata/.test(l.texto));
  verifica("avisa das duas desiguais e não da igual", avisos.length === 2, avisos);
  await pagina.fechar();
}

async function memoria2d() {
  const projeto = JSON.parse(readFileSync(join(pasta, "projeto.json"), "utf8"));
  // o projeto de prova só traz a física 3D: aqui só se desenha
  writeFileSync(join(pasta, "projeto.json"), JSON.stringify({ ...projeto, modo: "2d", fisica: "nenhuma" }));
  const sprite = (nome, textura) => criarNo("Sprite2D", nome, { textura });
  for (const [cena, textura] of [
    ["plano_a", "recursos/so_a.png"],
    ["plano_b", "recursos/so_b.png"],
  ]) {
    const raiz = criarNo("No2D", "Raiz", {}, [criarNo("Camara2D", "Camara"), sprite("S", textura)]);
    writeFileSync(join(pasta, `cenas/${cena}.cena.json`), JSON.stringify({ formato: 1, raiz }));
  }
  const pagina = await abrirCena("plano_a");
  const imagens = () => pagina.avaliar("render._cacheTex2d?.size ?? 0");
  const naA = await imagens();
  await trocar(pagina, "plano_b");
  await trocar(pagina, "plano_a");
  await trocar(pagina, "plano_b");
  const depois = await imagens();
  verifica("o 2D não acumula texturas de cenas antigas", naA === 1 && depois === 1, { naA, depois });
  semErros(pagina, "memória 2D");
  await pagina.fechar();
}

await correrPartes({ memoria3d, semLargar, formas, memoria2d });
