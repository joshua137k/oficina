// Provas da luz no cabelo: a faixa atravessada ao fio, a cor do segundo brilho, a luz por trás e o reflexo do ficheiro.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { comparar } from "../imagens.mjs";
import { abrirCena, criarNo, fotografar, pasta, semErros, verifica } from "../jogo-de-prova.mjs";
import { esfera } from "../../motores/GameEngine/motor/r3d/malhas.js";
import { fsMotor } from "../../motores/GameEngine/motor/r3d/shaders.js";
import { assentar, cenario, fazerModelo, fio, redondo } from "./comum.mjs";

const gravar = (caminho, dados) => writeFileSync(join(pasta, caminho), dados);

const semReflexo = {
  name: "Couro",
  pbrMetallicRoughness: { baseColorFactor: [0, 0, 0, 1], metallicFactor: 0, roughnessFactor: 0.4 },
};
const bola = esfera(1, 48, 32);
gravar("recursos/couro.gltf", fazerModelo(bola, semReflexo));
semReflexo.extensions = { KHR_materials_specular: { specularColorFactor: [1, 0, 0] } };
gravar("recursos/couro-vermelho.gltf", fazerModelo(bola, semReflexo));

/** As cenas destas provas. */
export const CENAS = {
  cabelo: cenario("ultra", [0, 0, 0], { sombra: false }),
  reflexo: [
    ...cenario("ultra", [-20, 0, 0], { sombra: false }),
    criarNo("Modelo", "Normal", { ficheiro: "recursos/couro.gltf" }),
    criarNo("Modelo", "Vermelho", { ficheiro: "recursos/couro-vermelho.gltf", visivel: false }),
  ],
};

/**
 * Uma bola com o fio nos meridianos (V da imagem) ou nos paralelos (U), com o sol onde se pede.
 * @param {object} pagina
 * @param {string} nome
 * @param {object} material
 * @param {number[]} sol A direção para onde a luz vai.
 */
async function bolaDeCabelo(pagina, nome, material, sol) {
  const opcoes = { tipo: "cabelo", cor: "#7a4a2a", contraLuz: 0, ...material };
  await pagina.avaliar(`void (() => {
    globalThis.bola?.remover();
    render.sol = { ...render.sol, direcao: ${JSON.stringify(sol)} };
    no("Sol").processar = () => {};
    globalThis.bola = render.criar(render.malha.esfera(1, 64), render.material(${JSON.stringify(opcoes)}));
  })()`);
  await assentar(pagina);
  return fotografar(pagina, nome);
}

/**
 * Só os brilhos: a imagem com eles menos a imagem sem eles, em luz.
 * @param {object} pagina
 * @param {string} nome
 * @param {object} material
 * @param {number[]} sol
 */
async function soBrilhos(pagina, nome, material, sol) {
  const com = await bolaDeCabelo(pagina, nome, material, sol);
  const sem = await bolaDeCabelo(pagina, `${nome}-sem`, { ...material, forcaDoBrilho: 0 }, sol);
  const { cx, cy, raio } = await pagina.avaliar(`(() => {
    const [meio, topo] = [[0, 0, 0], [0, 1, 0]].map((ponto) => render.projetar(ponto, {}));
    const { x: cx, y: cy } = meio;
    return { cx, cy, raio: cy - render.projetar([0, 1, 0], {}).y };
  })()`);
  /** Em x e y de -1 a 1, com y para cima. */
  return (x, y) => {
    const onde = [Math.round(cx + x * raio), Math.round(cy - y * raio)];
    const [de, menos] = [com, sem].map((imagem) =>
      imagem.cor(...onde).map((valor) => (valor / 255) ** 2.2),
    );
    return de.map((valor, i) => valor - menos[i]);
  };
}

/** Onde a linha é mais clara, de -0,9 a 0,9. @param {(aqui: number) => number[]} linha */
function maisClaro(linha) {
  let melhor = { onde: 0, luz: -1 };
  for (let onde = -0.9; onde <= 0.9; onde += 0.01) {
    const luz = linha(onde)[1];
    if (luz > melhor.luz) melhor = { onde: redondo(onde, 2), luz };
  }
  return melhor;
}

async function provarFaixa() {
  const pagina = await abrirCena("cabelo");
  const DE_FRENTE = [0, 0, -1];
  const DE_CIMA = [0, -0.6, -0.8];
  const frente = await soBrilhos(pagina, "cabelo-frente", {}, DE_FRENTE);
  const cima = await soBrilhos(pagina, "cabelo-cima", {}, DE_CIMA);
  const [meio, alto] = [frente, cima].map((luz) => maisClaro((y) => luz(0, y)));
  const razao = (luz, { onde }) => luz(0.4, onde)[1] / luz(0, onde)[1];
  const cai = frente(0, meio.onde - 0.4)[1] / meio.luz;
  console.log(`         faixa em y = ${meio.onde}; com o sol 37° mais alto, em y = ${alto.onde}`);
  console.log(
    `         ao lado, na faixa: ${redondo(razao(frente, meio), 2)}; ao longo do fio: ${redondo(cai, 2)}`,
  );
  verifica("o brilho é uma faixa atravessada ao fio", razao(frente, meio) > cai * 2, cai);
  verifica("e anda quando a luz sobe", alto.onde > meio.onde + 0.15, [meio, alto]);

  const deitado = await soBrilhos(pagina, "cabelo-u", { fio: "u" }, DE_FRENTE);
  const [aoLado, acima] = [deitado(0.4, 0)[1], deitado(0, 0.4)[1]].map(
    (luz) => luz / deitado(0, 0)[1],
  );
  verifica("com fio «u», a faixa fica de pé", acima > aoLado * 1.5, fio([acima, aoLado]));

  const estreito = await soBrilhos(pagina, "cabelo-fino", { larguraDoBrilho: 0.2 }, DE_FRENTE);
  const fino = maisClaro((y) => estreito(0, y));
  verifica(
    "a largura do brilho muda a faixa",
    estreito(0, fino.onde - 0.3)[1] / fino.luz < frente(0, meio.onde - 0.3)[1] / meio.luz,
  );
  // o brilho branco fica para o lado da raiz (em cima, nesta bola), e o da cor do cabelo para o da ponta
  const vermelho = ([r, , b]) => r / Math.max(b, 1e-4);
  const doisLados = [0.05, -0.1].map((y) => vermelho(estreito(0, y)));
  console.log(`         vermelho/azul no brilho branco e no da cor: ${fio(doisLados)}`);
  verifica("o segundo brilho tem a cor do cabelo", doisLados[1] > doisLados[0] * 1.2, doisLados);
  await provarContraLuz(pagina);
  semErros(pagina, "cabelo");
  await pagina.fechar();
}

/** Contra a luz, as margens acendem. @param {object} pagina */
async function provarContraLuz(pagina) {
  const POR_TRAS = [0.1, 0, 1];
  const margem = async (contraLuz) => {
    const nome = `cabelo-tras-${contraLuz}`;
    const imagem = await bolaDeCabelo(pagina, nome, { contraLuz, forcaDoBrilho: 0 }, POR_TRAS);
    const [x, y] = await pagina.avaliar(
      "(({ x, y }) => [Math.round(x), Math.round(y)])(render.projetar([0.97, 0, 0], {}))",
    );
    return imagem.cor(x, y)[0];
  };
  const [sem, com] = [await margem(0), await margem(1)];
  verifica("contra a luz, a margem do cabelo acende", com > sem + 20, [sem, com]);
  verifica("sem erros da placa", (await pagina.avaliar("render.gl.getError()")) === 0);

  const comBaixa = async (tipo) => {
    await pagina.avaliar('void (render.qualidade = "baixa")');
    return bolaDeCabelo(pagina, `cabelo-baixa-${tipo}`, { tipo }, [0, 0, -1]);
  };
  const [normal, cabelo] = [await comBaixa(""), await comBaixa("cabelo")];
  verifica("na «baixa» o cabelo é um material normal", comparar(normal, cabelo, 0).media === 0);
  const programa = fsMotor(["CABELO", "MAPA_DOS_FIOS", "MAPA_AMBIENTE", "COBERTURA"], null);
  const leitores = programa.match(/uniform (highp )?sampler\w+ [^;]+/g).join();
  const quantos = new Set(leitores.match(/\bu[A-Z]\w+/g)).size;
  verifica("o cabelo cabe nas 16 texturas", quantos <= 16, quantos);
}

async function provarReflexo() {
  const pagina = await abrirCena("reflexo");
  const ver = async (nome, realista) => {
    await pagina.avaliar(`void (() => {
      for (const qual of ["Normal", "Vermelho"]) {
        no(qual).definir("mapas", true);
        no(qual).definir("realista", ${realista});
        no(qual).definir("visivel", qual === "${nome}");
      }
    })()`);
    await assentar(pagina);
    return fotografar(pagina, `reflexo-${nome}-${realista}`);
  };
  const semNada = [await ver("Normal", false), await ver("Vermelho", false)];
  verifica(
    "sem «realista», o reflexo do ficheiro não conta",
    comparar(...semNada, 0).media === 0,
    comparar(...semNada, 0),
  );
  const [normal, vermelho] = [await ver("Normal", true), await ver("Vermelho", true)];
  const maior = (imagem, canal) => {
    let valor = 0;
    for (let y = 0; y < imagem.altura; y += 2)
      for (let x = 0; x < imagem.largura; x += 2) valor = Math.max(valor, imagem.cor(x, y)[canal]);
    return valor;
  };
  const cores = [normal, vermelho].map((imagem) => [0, 1, 2].map((canal) => maior(imagem, canal)));
  console.log(`         reflexo mais claro: normal ${cores[0]}, vermelho ${cores[1]}`);
  verifica(
    "com «realista», o reflexo sai com a cor do ficheiro",
    cores[1][0] > 30 && cores[1][1] < 5,
  );
  verifica("e o normal fica branco", cores[0][1] > 30, cores[0]);
  semErros(pagina, "reflexo");
  await pagina.fechar();
}

export const PROVAS = { cabelo: provarFaixa, reflexo: provarReflexo };
