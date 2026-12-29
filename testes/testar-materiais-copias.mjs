// A tabela «materiais» numa Multidao e numa Dispersao: as cópias ficam como um Modelo com a mesma.
//   node testes/testar-materiais-copias.mjs [pasta para as imagens, ou -] [parte]
import { noProjetos } from "../programa/nucleo/pasta-projetos.mjs";
import { copyFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  abrirCena,
  correrPartes,
  criarNo,
  escreverCenas,
  fotografar,
  pasta,
  pausa,
  projeto,
  semErros,
  verifica,
} from "./jogo-de-prova.mjs";
import { verificarProjeto } from "../programa/nucleo/verificar.mjs";

const ROBO = fileURLToPath(noProjetos("Ilha3D/recursos/robot.glb"));
const VERDE = "recursos/verde.material.json";
const TINTA = "recursos/tinta.material.json";
const TABELA = { chapa: VERDE };

copyFileSync(ROBO, join(pasta, "recursos/robot.glb"));
writeFileSync(join(pasta, VERDE), JSON.stringify({ cor: "#10e020", brilho: 0.1 }));
writeFileSync(join(pasta, TINTA), JSON.stringify({ corDaPeca: true, brilho: 0.1 }));

const cenario = [
  criarNo("Ambiente", "Ar", { qualidade: "normal" }),
  criarNo("Sol", "Sol", { rot: [-40, 20, 0] }),
  criarNo("Camara", "Camara", { pos: [0, 1.4, 6], rot: [-6, 0, 0] }),
];
const doRobo = { ficheiro: "recursos/robot.glb", materiais: TABELA };
const bosque = {
  ...doRobo,
  oque: "modelo",
  quantas: 6,
  area: 5,
  distancia: 1.2,
  escalas: [1, 1],
  colisao: false,
};
escreverCenas({
  multidao: [
    ...cenario,
    criarNo("Modelo", "Modelo", { ...doRobo, pos: [-1.5, 0, 0] }),
    criarNo("Multidao", "Horda", { ...doRobo, quantos: 0, maximo: 20, escalaBoneco: [1, 1] }),
  ],
  dispersao: [...cenario, criarNo("Dispersao", "Bosque", bosque)],
});

/**
 * Os pontos verdes de uma metade da imagem: quantos são, e a cor média deles.
 * @param {{ largura: number, altura: number, cor: (x: number, y: number) => number[] }} imagem
 * @param {"esquerda" | "direita"} lado
 */
function verdesDe(imagem, lado) {
  const meio = Math.floor(imagem.largura / 2);
  const inicio = lado === "esquerda" ? 0 : meio;
  const soma = [0, 0, 0];
  let quantos = 0;
  for (let y = 0; y < imagem.altura; y++) {
    for (let x = inicio; x < inicio + meio; x++) {
      const cor = imagem.cor(x, y);
      if (cor[1] < cor[0] + 60 || cor[1] < cor[2] + 60) continue;
      quantos++;
      for (let canal = 0; canal < 3; canal++) soma[canal] += cor[canal];
    }
  }
  return { quantos, media: soma.map((valor) => Math.round(valor / Math.max(1, quantos))) };
}

/** A maior diferença entre duas cores, de 0 a 255. */
const diferenca = (uma, outra) => Math.max(...uma.map((valor, i) => Math.abs(valor - outra[i])));

async function provarMultidao() {
  const pagina = await abrirCena("multidao");
  await pagina.ate("no('Horda')._cheia", 10000);
  await pagina.avaliar(`void (() => {
    globalThis.horda = no("Horda");
    horda.juntar(1.5, 0, 0, { cor: "#ffffff", solto: true });
    horda.enxame.por(0, 1.5, 0, 0, 0.35, 0);
  })()`);
  await pausa(500);
  const imagem = await fotografar(pagina, "copias-multidao");
  const modelo = verdesDe(imagem, "esquerda");
  const boneco = verdesDe(imagem, "direita");
  const visto = { modelo, boneco };
  verifica("a chapa do boneco fica verde", boneco.quantos > 300, visto);
  verifica(
    "tão grande como no Modelo",
    Math.abs(boneco.quantos / modelo.quantos - 1) < 0.35,
    visto,
  );
  verifica("e da mesma cor", diferenca(modelo.media, boneco.media) < 20, visto);

  const trocou = await pagina.avaliar(`(async () => {
    await __arvore.mudarMaterial("${VERDE}", { cor: "#ff00ff" });
    return { vivos: horda.vivos, onde: horda.ondeEsta(0) };
  })()`);
  await pausa(300);
  const depois = verdesDe(await fotografar(pagina, "copias-multidao-troca"), "direita");
  const virado = await pagina.avaliar("horda.enxame.vel[2]");
  verifica("sem alvo, ninguém se vira", Math.abs(virado) < 0.01, virado);
  // sobra a luz verde do painel do robô, que não é da chapa
  verifica("mudar o ficheiro muda a multidão", depois.quantos < 30, depois);
  verifica("sem a refazer", trocou.vivos === 1 && Math.abs(trocou.onde[0] - 1.5) < 0.2, trocou);
  const semTabela = await pagina.avaliar(`(async () => {
    horda.definir("materiais", {});
    await quadros(3);
    return { vivos: horda.vivos, copias: horda._perto.n + horda._longe.n };
  })()`);
  verifica("tirar a tabela também", semTabela.vivos === 1 && semTabela.copias === 1, semTabela);
  semErros(pagina, "multidao");
  await pagina.fechar();
}

async function provarDispersao() {
  const pagina = await abrirCena("dispersao");
  const cores = `[...new Set(no("Bosque").objetos.map((objeto) =>
    [...objeto.e.slice(4, 8)].map((valor) => +valor.toFixed(2)).join()))]`;
  const visto = await pagina.avaliar(`({ quantos: no("Bosque").sitios.length, cores: ${cores} })`);
  verifica("espalha as cópias com a cor do ficheiro", visto.cores.length === 2, visto);
  const verdes = verdesDe(await fotografar(pagina, "copias-dispersao"), "esquerda");
  verifica("e vê-se", verdes.quantos > 100, verdes);
  const sitios = "JSON.stringify(no('Bosque').sitios)";
  const antes = await pagina.avaliar(sitios);
  const tinta = await pagina.avaliar(`(async () => {
    await __arvore.cenas.ler("${TINTA}");
    no("Bosque").definir("materiais", { chapa: "${TINTA}" });
    return ${cores}.length;
  })()`);
  verifica("«Cada peça com a sua cor» varia os verdes de cópia para cópia", tinta > 2, tinta);
  await pagina.avaliar("void no('Bosque').definir('materiais', {})");
  verifica("sem tabela ficam nos mesmos sítios", (await pagina.avaliar(sitios)) === antes);
  semErros(pagina, "dispersao");
  await pagina.fechar();
}

async function provarVerificador() {
  const limpo = await verificarProjeto(projeto);
  verifica("o verificador aceita a tabela nos dois", limpo.ok && !limpo.avisos.length, limpo);
  const torta = { ...bosque, materiais: { chapinha: VERDE } };
  escreverCenas({ torta: [criarNo("Dispersao", "Torta", torta)] });
  const { avisos } = await verificarProjeto(projeto);
  const avisou = avisos.some(({ mensagem }) => mensagem.includes("(tem: chapa"));
  verifica("e avisa de um nome que o modelo não tem", avisou, avisos);
}

await correrPartes({
  multidao: provarMultidao,
  dispersao: provarDispersao,
  verificador: provarVerificador,
});
