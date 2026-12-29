// Provas do que as pessoas fazem com o mapa de luz, do relevo que «realista» liga, e do fio achado na imagem.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { comparar } from "../imagens.mjs";
import { abrirCena, criarNo, fotografar, pasta, semErros, verifica } from "../jogo-de-prova.mjs";
import { png as escreverPng } from "../../motores/GameEngine/ferramentas/sprites/png.mjs";
import { esfera } from "../../motores/GameEngine/motor/r3d/malhas.js";
import { assentar, cenario, fazerModelo, fio, luzEm, redondo } from "./comum.mjs";

const LADO = 64;
/** Um relevo de ondas, para se ver logo se o mapa de normais está ligado. */
const ondas = Buffer.alloc(LADO * LADO * 4, 255);
for (let i = 0; i < LADO * LADO; i++) {
  ondas[i * 4] = 128 + Math.round(100 * Math.sin(((i % LADO) / LADO) * Math.PI * 16));
  ondas[i * 4 + 1] = 128;
}
const comRelevo = JSON.parse(
  fazerModelo(esfera(1, 48, 32), {
    name: "Roupa",
    normalTexture: { index: 0 },
    pbrMetallicRoughness: { baseColorFactor: [0.5, 0.5, 0.5, 1], metallicFactor: 0 },
  }),
);
const uri = `data:image/png;base64,${escreverPng(LADO, LADO, ondas).toString("base64")}`;
Object.assign(comRelevo, { images: [{ uri }], textures: [{ source: 0 }] });
writeFileSync(join(pasta, "recursos/relevo.gltf"), JSON.stringify(comRelevo));

/** As cenas destas provas. */
export const CENAS = {
  relevo: [
    ...cenario("ultra", [-30, 40, 0], { sombra: false }),
    criarNo("Modelo", "Pessoa", { ficheiro: "recursos/relevo.gltf" }),
  ],
  mapa: [
    ...cenario("ultra", [0, 0, 0], { sombra: false, intensidade: 0 }),
    criarNo("Modelo", "Couro", { ficheiro: "recursos/couro-vermelho.gltf", realista: true }),
  ],
  dentro: [
    ...cenario("ultra", [0, 0, 0], { sombra: false, intensidade: 0 }),
    criarNo("SondaDeReflexo", "Sonda", { tamanho: [8, 8, 8] }),
    criarNo("Modelo", "Couro", { ficheiro: "recursos/couro.gltf", visivel: false }),
  ],
};

async function provarRelevo() {
  const pagina = await abrirCena("relevo");
  const ver = async (mapas, realista) => {
    await pagina.avaliar(`void (() => {
      no("Pessoa").definir("mapas", ${mapas});
      no("Pessoa").definir("realista", ${realista});
    })()`);
    await assentar(pagina);
    return fotografar(pagina, `relevo-${mapas}-${realista}`);
  };
  const [liso, comMapas] = [await ver(false, false), await ver(true, false)];
  const soRealista = await ver(false, true);
  verifica("sem nada, o modelo é liso", comparar(liso, comMapas, 0).media > 1);
  verifica("«realista» sozinho liga o relevo", comparar(soRealista, comMapas, 0).media === 0);
  await pagina.avaliar(`void (() => {
    no("Pessoa").visivel = false;
    render.modelo(no("Pessoa").modelo.gltf, { realista: true });
  })()`);
  await assentar(pagina);
  const porCodigo = await fotografar(pagina, "relevo-codigo");
  verifica("e em render.modelo() também", comparar(porCodigo, comMapas, 0).media === 0);
  semErros(pagina, "relevo");
  await pagina.fechar();
}

/**
 * Põe à volta um mapa preto com uma janela branca à frente, à altura pedida.
 * @param {object} pagina
 * @param {number} altura Em graus acima do horizonte.
 */
const porJanela = (pagina, altura) =>
  pagina.avaliar(`void (() => {
    const [largura, altura] = [128, 64];
    const dados = new Float32Array(largura * altura * 3);
    for (let y = 0; y < altura; y++) {
      for (let x = 0; x < largura; x++) {
        const graus = 90 - ((y + 0.5) / altura) * 180;
        // o meio da imagem é -Z, e a câmara está em +Z: a janela fica nas pontas da imagem
        const deFrente = Math.min(x, largura - x) < largura / 10;
        const onde = (y * largura + x) * 3;
        if (deFrente && Math.abs(graus - ${altura}) < 12) dados.fill(6, onde, onde + 3);
      }
    }
    render.ambiente = { ...render.ambiente, mapa: render.prepararAmbiente({ largura, altura, dados }), intensidade: 1 };
  })()`);

/** Uma bola com este material no lugar da outra. @param {object} pagina @param {object} material */
const porBola = (pagina, material) =>
  pagina.avaliar(`void (() => {
    no("Couro").visivel = false;
    globalThis.bola?.remover();
    globalThis.bola = render.criar(render.malha.esfera(1, 64), render.material(${JSON.stringify(material)}));
  })()`);

/**
 * Fotografa uma bola preta (assim só se vê o reflexo) e devolve quem lê a luz num ponto dela.
 * @param {object} pagina
 * @param {string} nome
 * @param {object} material
 * @param {number} altura A da janela, em graus.
 */
async function bolaNoMapa(pagina, nome, material, altura) {
  await porJanela(pagina, altura);
  await porBola(pagina, { cor: "#000000", ...material });
  await assentar(pagina);
  const imagem = await fotografar(pagina, nome);
  return async (x, y) => (await luzEm(pagina, imagem, [x, y, 0]))[1];
}

/** @param {object} pagina */
async function provarCabeloNoMapa(pagina) {
  const claro = async (luz) => {
    let melhor = { onde: 0, luz: -1 };
    for (let y = -0.8; y <= 0.8; y += 0.04) {
      const aqui = await luz(0, y);
      if (aqui > melhor.luz) melhor = { onde: redondo(y, 2), luz: aqui };
    }
    return melhor;
  };
  const cabelo = { tipo: "cabelo", forcaDoBrilho: 2, larguraDoBrilho: 0.1 };
  const direito = await bolaNoMapa(pagina, "mapa-cabelo", cabelo, 0);
  const meio = await claro(direito);
  const aoLado = (await direito(0.45, meio.onde)) / meio.luz;
  const aoLongo = (await direito(0, meio.onde - 0.45)) / meio.luz;
  console.log(
    `         mapa no cabelo: ao lado ${redondo(aoLado)}, ao longo do fio ${redondo(aoLongo)}`,
  );
  verifica("no cabelo, o mapa também faz faixa", aoLado > aoLongo * 1.5, [aoLado, aoLongo]);
  const alto = await claro(await bolaNoMapa(pagina, "mapa-cabelo-alto", cabelo, 50));
  verifica("e sobe com a janela", alto.onde > meio.onde + 0.15, [meio, alto]);
}

/** @param {object} pagina */
async function provarPeleNoMapa(pagina) {
  // na imagem HDR, antes da curva de cinema, que não é proporcional à luz
  const comoPele = async (tipo) => {
    await bolaNoMapa(pagina, `mapa-pele-${tipo}`, { tipo, brilho: 0.5, atravessa: 0 }, 0);
    return pagina.avaliar(`(() => {
      const { gl } = render;
      const ponto = new Float32Array(4);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, render._pos.cena.fbo);
      gl.readPixels(render.largura >> 1, render.altura >> 1, 1, 1, gl.RGBA, gl.FLOAT, ponto);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      return ponto[1];
    })()`);
  };
  const [normal, pele] = [await comoPele(""), await comoPele("pele")];
  console.log(`         reflexo do mapa na pele / sem pele: ${redondo(pele / normal)}`);
  verifica("a pele reflete o mapa, 0,7 do normal", Math.abs(pele / normal - 0.7) < 0.02, [
    normal,
    pele,
  ]);
}

async function provarMapa() {
  const pagina = await abrirCena("mapa");
  await porJanela(pagina, 0);
  await assentar(pagina);
  const couro = await luzEm(pagina, await fotografar(pagina, "mapa-couro"), [0, 0, 1]);
  verifica(
    "a cor do reflexo do ficheiro conta com o mapa",
    couro[0] > 0.01 && couro[1] < couro[0] / 20,
    fio(couro),
  );

  await provarCabeloNoMapa(pagina);
  await provarPeleNoMapa(pagina);
  verifica("sem erros da placa", (await pagina.avaliar("render.gl.getError()")) === 0);
  await provarFio(pagina);
  semErros(pagina, "mapa");
  await pagina.fechar();
}

/** Numa sala com uma sonda, o cabelo reflete a sala e não o mapa que está lá fora. */
async function provarDentro() {
  const pagina = await abrirCena("dentro");
  const cabelo = { tipo: "cabelo", forcaDoBrilho: 2, larguraDoBrilho: 0.1 };
  const maior = async (nome) => {
    const luz = await bolaNoMapa(pagina, nome, cabelo, 0);
    const valores = [];
    for (let y = -0.6; y <= 0.6; y += 0.1) valores.push(await luz(0, y));
    return Math.max(...valores);
  };
  const comSonda = await maior("mapa-dentro");
  await pagina.avaliar("void (no('Sonda').visivel = false)");
  const semSonda = await maior("mapa-fora");
  verifica("dentro de uma sonda, o cabelo não reflete o mapa", comSonda < semSonda / 4, [
    comSonda,
    semSonda,
  ]);
  semErros(pagina, "dentro");
  await pagina.fechar();
}

/** O ângulo do fio que o motor acha em riscas com um ângulo conhecido. @param {object} pagina */
async function provarFio(pagina) {
  const achados = await pagina.avaliar(`[0, 35, 90, 140].map((graus) => {
    const lado = 256;
    const angulo = (graus * Math.PI) / 180;
    const data = new Uint8Array(lado * lado * 4).fill(255);
    for (let i = 0; i < lado * lado; i++) {
      const [x, y] = [i % lado, Math.floor(i / lado)];
      const atravessado = y * Math.cos(angulo) - x * Math.sin(angulo);
      // por cima das riscas, um brilho largo deitado, como os que vêm pintados nas imagens de cabelo
      const brilho = 60 * Math.sin((y / lado) * Math.PI * 4);
      data.fill(110 + 40 * Math.sin(atravessado * 1.1) + brilho, i * 4, i * 4 + 3);
    }
    const mapa = render._mapaDosFios(render.textura({ width: lado, height: lado, data })).imagem;
    const onde = ((mapa.height >> 1) * mapa.width + (mapa.width >> 1)) * 4;
    const [x, y] = [mapa.data[onde] - 127.5, mapa.data[onde + 1] - 127.5];
    return { graus, achado: ((Math.atan2(y, x) * 90) / Math.PI + 180) % 180 };
  })`);
  const erros = achados.map(({ graus, achado }) => {
    const longe = Math.abs(graus - achado);
    return Math.min(longe, 180 - longe);
  });
  console.log(`         erro do ângulo do fio, em graus: ${fio(erros)}`);
  verifica("o motor acha o fio na imagem", Math.max(...erros) < 6, achados);
}

export const PROVAS = { relevo: provarRelevo, mapa: provarMapa, dentro: provarDentro };
