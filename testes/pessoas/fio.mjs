// Provas do fio do cabelo nos casos difíceis: buracos na imagem, um grande plano, e materiais sem imagem.
import { comparar } from "../imagens.mjs";
import { abrirCena, fotografar, semErros, verifica } from "../jogo-de-prova.mjs";
import { assentar, cenario, redondo } from "./comum.mjs";

/** As cenas destas provas. */
export const CENAS = { fio: cenario("ultra", [-35, 0, 0], { sombra: false }) };

/** Riscas ao alto ou deitadas, para a página as pintar. `buracos`: linhas em cruz, de um ponto só, sem cabelo. */
const RISCAS = `
  globalThis.riscas = ({ deitadas = false, buracos = false } = {}) => {
    const lado = 256;
    const data = new Uint8Array(lado * lado * 4).fill(255);
    for (let i = 0; i < lado * lado; i++) {
      const [x, y] = [i % lado, Math.floor(i / lado)];
      const claro = 110 + 40 * Math.sin((deitadas ? y : x) * 1.1);
      data.fill(claro, i * 4, i * 4 + 3);
      if (buracos && (x + y) % 6 === 0) data[i * 4 + 3] = 0;
    }
    return { width: lado, height: lado, data };
  };
`;

/** Os pontos sem cabelo não contam como riscas. @param {object} pagina */
async function provarBuracos(pagina) {
  const graus = await pagina.avaliar(`(() => {
    const mapa = render._mapaDosFios(render.textura(riscas({ buracos: true }))).imagem;
    const onde = ((mapa.height >> 1) * mapa.width + (mapa.width >> 1)) * 4;
    const [x, y] = [mapa.data[onde] - 127.5, mapa.data[onde + 1] - 127.5];
    return ((Math.atan2(y, x) * 90) / Math.PI + 180) % 180;
  })()`);
  console.log(`         com buracos, o fio ao alto (90 graus) sai a ${redondo(graus, 1)} graus`);
  verifica("os buracos da imagem não enganam o fio", Math.abs(graus - 90) < 1, graus);
}

/**
 * Uma bola de cabelo com riscas deitadas, vista de tão perto quanto se pede.
 * @param {object} pagina
 * @param {string} nome
 * @param {string} fio
 * @param {number} vezes Quantas vezes mais perto.
 */
async function deitado(pagina, nome, fio, vezes) {
  await pagina.avaliar(`void (() => {
    globalThis.bola?.remover();
    no("Camara").definir("ortografica", ${2.6 / vezes});
    const opcoes = { tipo: "cabelo", textura: riscas({ deitadas: true }), fio: "${fio}", forcaDoBrilho: 2 };
    globalThis.bola = render.criar(render.malha.esfera(1, 64), render.material(opcoes));
  })()`);
  await assentar(pagina);
  return fotografar(pagina, nome);
}

/** @param {object} pagina */
async function provarGrandePlano(pagina) {
  for (const vezes of [1, 200]) {
    const [achado, certo, errado] = [
      await deitado(pagina, `fio-achado-${vezes}`, "imagem", vezes),
      await deitado(pagina, `fio-u-${vezes}`, "u", vezes),
      await deitado(pagina, `fio-v-${vezes}`, "v", vezes),
    ];
    const [longeDoCerto, longeDoErrado] = [certo, errado].map(
      (outra) => comparar(achado, outra, 0).media,
    );
    console.log(
      `         ${vezes} vezes mais perto: diferença para o fio certo ${longeDoCerto}, para o errado ${longeDoErrado}`,
    );
    verifica(`${vezes} vezes mais perto, o fio é o da imagem`, longeDoErrado > longeDoCerto * 5, [
      longeDoCerto,
      longeDoErrado,
    ]);
  }
}

/** O que o ficheiro diz do reflexo, e uma textura que não vem de uma imagem. @param {object} pagina */
async function provarMateriais(pagina) {
  const ver = async (nome, opcoes) => {
    await pagina.avaliar(`void (() => {
      globalThis.bola?.remover();
      no("Camara").definir("ortografica", 2.6);
      const material = render.material({ tipo: "cabelo", cor: "#7a4a2a", contraLuz: 0, ...${opcoes} });
      globalThis.bola = render.criar(render.malha.esfera(1, 64), material);
    })()`);
    await assentar(pagina);
    return fotografar(pagina, nome);
  };
  const semBrilho = await ver("fio-sem-brilho", "{ forcaDoBrilho: 0 }");
  const semReflexo = await ver("fio-sem-reflexo", "{ forcaReflexo: 0 }");
  const diferenca = comparar(semBrilho, semReflexo, 0).media;
  verifica("um cabelo sem reflexo no ficheiro não brilha", diferenca === 0, diferenca);
  const semImagem = await pagina.avaliar(`(() => {
    const { t, largura, altura } = render.textura(riscas());
    return render.material({ tipo: "cabelo", textura: { t, largura, altura } }).pessoa.join();
  })()`);
  verifica("uma textura sem imagem fica com o fio ao alto", semImagem === "CABELO", semImagem);
}

/** Largar a imagem do cabelo larga também o mapa dos fios. @param {object} pagina */
async function provarLargar(pagina) {
  const [antes, com, depois] = await pagina.avaliar(`(() => {
    const quantas = () => render.estatisticas.texturas ?? render._placa.texturas;
    const imagem = riscas();
    const antes = quantas();
    render.material({ tipo: "cabelo", textura: imagem });
    const com = quantas();
    render.libertarTextura(imagem);
    return [antes, com, quantas()];
  })()`);
  verifica("largar a imagem larga o mapa dos fios", com === antes + 2 && depois === antes, [
    antes,
    com,
    depois,
  ]);
}

async function provarFio() {
  const pagina = await abrirCena("fio");
  await pagina.avaliar(`void (() => { ${RISCAS} })()`);
  await provarBuracos(pagina);
  await provarGrandePlano(pagina);
  await provarMateriais(pagina);
  await provarLargar(pagina);
  verifica("sem erros da placa", (await pagina.avaliar("render.gl.getError()")) === 0);
  semErros(pagina, "fio");
  await pagina.fechar();
}

export const PROVAS = { fio: provarFio };
