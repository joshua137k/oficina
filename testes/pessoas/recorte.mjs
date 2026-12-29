// Provas do recorte suave: as bordas, a área coberta ao longe, os reflexos dos outros e a sombra.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { abrirCena, criarNo, fotografar, pasta, semErros, verifica } from "../jogo-de-prova.mjs";
import { png as escreverPng } from "../../motores/GameEngine/ferramentas/sprites/png.mjs";
import { PRETO, POR_TRAS, assentar, cenario, fio } from "./comum.mjs";

const gravar = (caminho, dados) => writeFileSync(join(pasta, caminho), dados);

const LADO = 512;
/** Fios de pé: brancos, com 2 a 3 pontos de largura em cada 14, e a borda a desvanecer. */
const DOS_FIOS = 14;
const fios = Buffer.alloc(LADO * LADO * 4, 255);
for (let i = 0; i < LADO * LADO; i++) {
  const doMeio = Math.abs(((i % LADO) % DOS_FIOS) - DOS_FIOS / 2);
  fios[i * 4 + 3] = Math.max(0, Math.min(255, 330 - doMeio * 160));
}
gravar("recursos/fios.png", escreverPng(LADO, LADO, fios));
/** Meia folha, cortada na diagonal. */
const folha = Buffer.alloc(LADO * LADO * 4, 255);
for (let i = 0; i < LADO * LADO; i++) {
  const daBorda = (i % LADO) * 0.7 + 80 - Math.floor(i / LADO);
  folha[i * 4 + 3] = Math.max(0, Math.min(255, 128 + daBorda * 40));
}
gravar("recursos/folha.png", escreverPng(LADO, LADO, folha));

/** Uma folha virada para a câmara, que brilha por si. */
const cartao = (nome, x, imagem, props) =>
  criarNo("Malha", nome, {
    forma: "plano",
    pos: [x, 0, 0],
    rot: [90, 0, 0],
    tamanho: [2, 1, 2],
    cor: "#ffffff",
    textura: `recursos/${imagem}.png`,
    corte: 0.5,
    brilho: 0,
    emissivo: 1,
    ...props,
  });
const cartoes = (imagem, props) => [
  cartao("Duro", -1.2, imagem, props),
  cartao("Suave", 1.2, imagem, { recorteSuave: true, ...props }),
];

/** As cenas destas provas. */
export const CENAS = {
  fios: [...cenario("normal", POR_TRAS, { intensidade: 0 }), ...cartoes("fios")],
  folha: [...cenario("ultra", POR_TRAS, { intensidade: 0 }), ...cartoes("folha", { brilho: 0.8 })],
  sombra: [
    ...cenario("normal", [0, 0, 0], { area: 8 }),
    ...cartoes("fios", { emissivo: 0, cor: PRETO, duplaFace: true }),
    criarNo("Malha", "Parede", {
      pos: [0, 0, -2],
      tamanho: [8, 8, 0.2],
      cor: "#ffffff",
      brilho: 0,
    }),
  ],
};

/**
 * A luz média de cada cartão, de 0 a 1: com fios brancos em fundo preto é a área que eles cobrem.
 * @param {object} pagina
 * @param {string} nome
 */
async function areas(pagina, nome) {
  await assentar(pagina);
  const imagem = await fotografar(pagina, nome);
  const medir = async (meio) => {
    const [[x0, y0], [x1, y1]] = await pagina.avaliar(
      `[[${meio - 1}, 1, 0], [${meio + 1}, -1, 0]].map((ponto) => {
        const { x, y } = render.projetar(ponto, {});
        return [x, y];
      })`,
    );
    let soma = 0;
    let quantos = 0;
    for (let y = Math.ceil(y0); y < y1; y++) {
      for (let x = Math.ceil(x0); x < x1; x++) {
        // sem HDR, a placa junta as amostras já com a curva do ecrã: a média destes valores é a área
        soma += imagem.cor(x, y)[1] / 255;
        quantos++;
      }
    }
    return soma / quantos;
  };
  return { duro: await medir(-1.2), suave: await medir(1.2), imagem };
}

async function provarFios() {
  const pagina = await abrirCena("fios");
  const longeDaqui = (metros) => pagina.avaliar(`void (no("Camara").ortografica = ${metros})`);
  const medidas = {};
  for (const [nome, suave] of [
    ["muitas", true],
    ["uma", false],
  ]) {
    // sem anti-serrilhado o motor usa o grão: aqui muda-se só a escolha dele
    await pagina.avaliar(`void (render.suave = ${suave})`);
    for (const metros of [2.6, 10, 30]) {
      await longeDaqui(metros);
      const { duro, suave: macio } = await areas(pagina, `pessoas-fios-${nome}-${metros}`);
      (medidas[nome] ??= []).push([duro, macio]);
    }
  }
  console.log("         área coberta (duro, suave) a 1×, 4× e 12× a distância");
  console.log(`         com MSAA: ${medidas.muitas.map(fio).join(" | ")}`);
  console.log(`         sem MSAA: ${medidas.uma.map(fio).join(" | ")}`);
  const [[aoPerto]] = medidas.muitas;
  for (const [nome, valores] of Object.entries(medidas)) {
    const suaves = valores.map(([, suave]) => suave / aoPerto);
    verifica(
      `ao longe o recorte suave cobre o mesmo (${nome} amostras)`,
      suaves.every((valor) => Math.abs(valor - 1) < 0.2),
      fio(suaves),
    );
  }
  // acertar o alfa não pode mexer na cor: as duas texturas têm o mesmo vermelho, verde e azul
  const mudou = await pagina.avaliar(`(() => {
    const { gl } = render;
    const lado = 64;
    const data = Uint8Array.from({ length: lado * lado * 4 }, (_, i) => (i * 97 + (i >> 5) * 31) & 255);
    const imagem = { width: lado, height: lado, data };
    const leitura = gl.createFramebuffer();
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, leitura);
    const ler = ({ t }) => {
      const pontos = new Uint8Array(16 * 16 * 4);
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 2);
      gl.readPixels(0, 0, 16, 16, gl.RGBA, gl.UNSIGNED_BYTE, pontos);
      return pontos;
    };
    const normal = render._texturaDe(imagem);
    const recortada = render._texturaRecortada(imagem, 0.7);
    const [antes, depois] = [ler(normal), ler(recortada)];
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.deleteFramebuffer(leitura);
    const longe = [0, 0];
    antes.forEach((valor, i) => {
      const qual = i % 4 === 3 ? 1 : 0;
      longe[qual] = Math.max(longe[qual], Math.abs(valor - depois[i]));
    });
    return { cor: longe[0], alfa: longe[1] };
  })()`);
  verifica("o acerto do alfa não mexe na cor", mudou.cor === 0 && mudou.alfa > 0, mudou);
  semErros(pagina, "fios");
  await pagina.fechar();
}

async function provarFolha() {
  const pagina = await abrirCena("folha");
  const intermedios = async (nome) => {
    const { imagem } = await areas(pagina, nome);
    const conta = [0, 0];
    const maior = Math.max(...imagem.cor(300, 120));
    for (let y = 0; y < imagem.altura; y++) {
      for (let x = 0; x < imagem.largura; x++) {
        const valor = imagem.cor(x, y)[1];
        if (valor > maior * 0.15 && valor < maior * 0.9) conta[x < imagem.largura / 2 ? 0 : 1]++;
      }
    }
    return conta;
  };
  const [duro, suave] = await intermedios("pessoas-folha");
  console.log(`         píxeis intermédios na borda: duro ${duro}, suave ${suave}`);
  verifica("o recorte suave dá píxeis intermédios na borda", suave > duro + 150, [duro, suave]);

  // o alfa da imagem HDR é o brilho que os reflexos de ecrã leem: 0,8 × 0,9
  const brilhos = await pagina.avaliar(`(() => {
    const { gl } = render;
    const valores = [];
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, render._pos.cena.fbo);
    for (const x of [-0.6, 1.8, 3]) {
      const ecra = render.projetar([x, 0.7, 0], {});
      const ponto = new Float32Array(4);
      const y = render.altura - Math.round(ecra.y);
      gl.readPixels(Math.round(ecra.x), y, 1, 1, gl.RGBA, gl.FLOAT, ponto);
      valores.push(+ponto[3].toFixed(3));
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    return valores;
  })()`);
  verifica(
    "o brilho para os reflexos fica como estava",
    Math.abs(brilhos[1] - brilhos[0]) < 0.01,
    brilhos,
  );
  verifica("e chega ao que tem de ser", Math.abs(brilhos[1] - 0.72) < 0.01, brilhos);
  verifica("sem erros da placa", (await pagina.avaliar("render.gl.getError()")) === 0);
  semErros(pagina, "folha");
  await pagina.fechar();
}

async function provarSombra() {
  const pagina = await abrirCena("sombra");
  // o sol vem de cima: a sombra cai na parede mais abaixo do que os cartões, e vê-se inteira
  await pagina.avaliar(`void (() => {
    no("Sol").rot = [-50, 0, 0];
    no("Camara").pos = [0, -1.2, 5];
    no("Camara").ortografica = 5;
  })()`);
  await assentar(pagina);
  const imagem = await fotografar(pagina, "pessoas-sombra");
  const escuro = async (meio, largura = 0.9) => {
    let soma = 0;
    let quantos = 0;
    const cantos = `[[${meio - largura}, -1.6, 0], [${meio + largura}, -2.8, 0]].map((p) => render.projetar(p, {}))`;
    const [de, ate] = await pagina.avaliar(`${cantos}.map(({ x, y }) => [x, y])`);
    for (let y = Math.ceil(de[1]); y < ate[1]; y++) {
      for (let x = Math.ceil(de[0]); x < ate[0]; x++) {
        soma += imagem.cor(x, y)[1];
        quantos++;
      }
    }
    return soma / quantos / 255;
  };
  // entre as duas sombras não há nada: é a parede ao sol
  const aoSol = await escuro(0, 0.1);
  const [duro, suave] = [await escuro(-1.2), await escuro(1.2)].map((luz) => 1 - luz / aoSol);
  const vistas = fio([duro, suave]);
  console.log(`         escuro da sombra: duro ${vistas[0]}, suave ${vistas[1]}`);
  verifica(
    "a sombra do recorte suave não perde fios",
    suave >= duro - 0.01 && suave > 0.05,
    vistas,
  );
  semErros(pagina, "sombra");
  await pagina.fechar();
}

export const PROVAS = { fios: provarFios, folha: provarFolha, sombra: provarSombra };
