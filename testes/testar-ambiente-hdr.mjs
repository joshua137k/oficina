// Mapa de luz (.hdr): lê-se bem, ilumina do lado certo, vê-se refletido no sítio certo, e sem ele nada muda.
//   node testes/testar-ambiente-hdr.mjs [pasta para as imagens, ou -] [parte]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  abrirCena,
  correrPartes,
  criarNo,
  escreverCenas,
  fotografar as tirarFoto,
  pasta,
  semErros,
  verifica,
} from "./jogo-de-prova.mjs";
import { lerHdr } from "../motores/GameEngine/motor/r3d/hdr.js";
import { direcaoNoMapa, luzPara, somarLuz } from "../motores/GameEngine/motor/r3d/luz-difusa.js";

const EXEMPLOS = new URL("../motores/GameEngine/exemplos/ambientes/", import.meta.url);
const [LARGURA, ALTURA] = [256, 128];

// ---------- fazer mapas ----------
/**
 * Pinta um mapa com uma função da direção.
 * @param {(x: number, y: number, z: number) => number[]} cor
 */
function pintar(cor) {
  const dados = new Float32Array(LARGURA * ALTURA * 3);
  for (let y = 0; y < ALTURA; y++) {
    for (let x = 0; x < LARGURA; x++) {
      const direcao = direcaoNoMapa((x + 0.5) / LARGURA, (y + 0.5) / ALTURA);
      dados.set(cor(...direcao), (y * LARGURA + x) * 3);
    }
  }
  return { largura: LARGURA, altura: ALTURA, dados };
}
/** Uma cor em quatro bytes: três cores e o expoente. @param {ArrayLike<number>} cor */
function emRgbe(cor) {
  const maior = Math.max(...cor);
  if (maior < 1e-32) return [0, 0, 0, 0];
  const expoente = Math.floor(Math.log2(maior)) + 1;
  return [...Array.from(cor, (valor) => Math.floor((valor / 2 ** expoente) * 256)), expoente + 128];
}
/** Uma das quatro partes de uma linha, com as repetições juntas. @param {number[]} valores */
function comprimir(valores) {
  const saida = [];
  let soltos = [];
  const largar = () => {
    if (soltos.length) saida.push(soltos.length, ...soltos);
    soltos = [];
  };
  for (let i = 0; i < valores.length;) {
    let quantos = 1;
    while (quantos < 127 && valores[i + quantos] === valores[i]) quantos++;
    if (quantos > 2) {
      largar();
      saida.push(128 + quantos, valores[i]);
      i += quantos;
      continue;
    }
    soltos.push(valores[i++]);
    if (soltos.length === 128) largar();
  }
  largar();
  return saida;
}
/** À moda antiga: um ponto 1, 1, 1, n repete o anterior n vezes. @param {number[][]} pontos */
function comprimirAntigo(pontos) {
  const saida = [];
  for (let i = 0; i < pontos.length;) {
    let quantos = 0;
    while (pontos[i + quantos + 1]?.join() === pontos[i].join()) quantos++;
    saida.push(...pontos[i]);
    if (quantos) saida.push(1, 1, 1, quantos & 255);
    if (quantos > 255) saida.push(1, 1, 1, quantos >> 8);
    i += quantos + 1;
  }
  return saida;
}
/** @param {{ largura: number, altura: number, dados: Float32Array }} imagem @param {string} compressao */
function gravarHdr({ largura, altura, dados }, compressao = "nova") {
  const linhas = [];
  for (let y = 0; y < altura; y++) {
    const pontos = Array.from({ length: largura }, (_, x) => {
      const onde = (y * largura + x) * 3;
      return emRgbe(dados.subarray(onde, onde + 3));
    });
    if (compressao === "nenhuma") linhas.push(pontos.flat());
    else if (compressao === "antiga") linhas.push(comprimirAntigo(pontos));
    else {
      const partes = [0, 1, 2, 3].map((parte) => comprimir(pontos.map((ponto) => ponto[parte])));
      linhas.push([2, 2, largura >> 8, largura & 255, ...partes.flat()]);
    }
  }
  const cabecalho = `#?RADIANCE\n# teste\nFORMAT=32-bit_rle_rgbe\n\n-Y ${altura} +X ${largura}\n`;
  return Buffer.concat([Buffer.from(cabecalho), ...linhas.map((linha) => Buffer.from(linha))]);
}
/** @param {Buffer} ficheiro */
const abrirHdr = (ficheiro) =>
  lerHdr(ficheiro.buffer.slice(ficheiro.byteOffset, ficheiro.byteOffset + ficheiro.length));

// um lado de cada cor: direita vermelha, esquerda verde, frente azul, atrás amarelo, em cima branco, em baixo preto
const CORES = pintar((x, y, z) => {
  const maior = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
  if (maior === Math.abs(y)) return y > 0 ? [0.8, 0.8, 0.8] : [0, 0, 0];
  if (maior === Math.abs(x)) return x > 0 ? [0.8, 0, 0] : [0, 0.8, 0];
  return z < 0 ? [0, 0, 0.8] : [0.8, 0.8, 0];
});
const COR_LISA = [0.5, 0.25, 0.125];
const mapas = {
  cores: CORES,
  liso: pintar(() => COR_LISA),
  // uma luz forte só à direita (+X)
  direita: pintar((x) => (x > 0.8 ? [6, 6, 6] : [0.05, 0.05, 0.05])),
};
for (const [nome, imagem] of Object.entries(mapas)) {
  writeFileSync(join(pasta, `recursos/${nome}.hdr`), gravarHdr(imagem));
}

// ---------- cenas ----------
const bola = (nome, x, props = {}) =>
  criarNo("Malha", nome, {
    forma: "esfera",
    pos: [x, 0, 0],
    tamanho: [2, 2, 2],
    cor: "#ffffff",
    brilho: 0,
    ...props,
  });
const metal = { metal: 1, brilho: 1 };
const ambiente = (mapa, props = {}) =>
  criarNo("Ambiente", "Ar", {
    qualidade: "normal",
    ceu: "cor",
    horizonte: "#000000",
    mapaDeLuz: mapa && `recursos/${mapa}.hdr`,
    ...props,
  });
const camara = criarNo("Camara", "Camara", { pos: [0, 0, 9], rot: [0, 0, 0], fov: 40 });
const quatro = [
  criarNo("Sol", "Sol", { intensidade: 0 }),
  bola("Baca", -3.3),
  bola("Espelho", -1.1, metal),
  bola("MetalBaco", 1.1, { metal: 1, brilho: 0.2 }),
  bola("Plastico", 3.3, { brilho: 0.9 }),
];
const caixa = (nome, pos, tamanho, cor) =>
  criarNo("Malha", nome, { forma: "caixa", pos, tamanho, cor, brilho: 0 });
const cenas = {
  sonda: [
    ambiente("cores", { mapaNoCeu: false }),
    camara,
    bola("Dentro", -2, metal),
    bola("Fora", 2.5, metal),
    caixa("Parede", [-3.6, 0, 0], [0.2, 4, 4], "#ff40ff"),
    criarNo("SondaDeReflexo", "Sonda", {
      pos: [-2, 0, 0],
      ponto: [0, 0, 1.4],
      tamanho: [3, 4, 4],
      margem: 0.1,
    }),
  ],
  semMapa: [ambiente("", { ceu: "gradiente", qualidade: "alta" }), camara, ...quatro],
};
for (const qualidade of ["baixa", "normal", "alta", "ultra"]) {
  cenas[`liso-${qualidade}`] = [ambiente("liso", { qualidade }), camara, ...quatro];
  cenas[`cores-${qualidade}`] = [
    // sem os reflexos de ecrã da «ultra»: esses mostram, e bem, a bola do lado
    ambiente("cores", { qualidade, mapaNoCeu: true, halo: 0, vinheta: 0, reflexos: 0 }),
    camara,
    ...quatro,
  ];
}
cenas.lado = [ambiente("direita"), camara, ...quatro];
escreverCenas(cenas);

/** O píxel onde está um ponto do mundo. @param {object} pagina @param {number[]} ponto */
const sitioDe = (pagina, ponto) =>
  pagina.avaliar(`(() => {
    const { x, y } = render.projetar(${JSON.stringify(ponto)}, {});
    const parte = render.canvas.clientWidth / render.canvas.width;
    return [Math.round(x * parte), Math.round(y * parte)];
  })()`);
/** @param {object} pagina @param {object} imagem @param {number[]} ponto */
const corEm = async (pagina, imagem, ponto) => imagem.cor(...(await sitioDe(pagina, ponto)));
/** @param {number[]} uma @param {number[]} outra */
const longe = (uma, outra) => Math.max(...uma.map((valor, i) => Math.abs(valor - outra[i])));
/** Uma cor linear como o ecrã a mostra sem HDR. @param {number[]} cor */
const noEcra = (cor) => cor.map((valor) => Math.round(Math.min(valor, 1) ** (1 / 2.2) * 255));

/** Mudar de variante compila outros programas: até estarem prontos, a imagem sai como antes. */
const ASSENTAR = "(async () => { do await quadros(4); while (render._aCompilar); })()";
/** Fotografa quando a imagem já é a certa. @param {object} pagina @param {string} nome */
async function fotografar(pagina, nome) {
  await pagina.avaliar(ASSENTAR);
  return tirarFoto(pagina, nome);
}

// ---------- partes ----------
function provarLeitor() {
  for (const compressao of ["nova", "antiga", "nenhuma"]) {
    let pior = 0;
    for (const imagem of [CORES, pintar((x, y, z) => [x + 1, (y + 1) * 40, (z + 1) * 0.001])]) {
      const lida = abrirHdr(gravarHdr(imagem, compressao));
      const certa = lida.largura === LARGURA && lida.altura === ALTURA;
      if (!certa) pior = Infinity;
      for (let i = 0; i < imagem.dados.length; i += 3) {
        const maior = Math.max(...imagem.dados.subarray(i, i + 3), 1e-9);
        for (let canal = 0; canal < 3; canal++) {
          pior = Math.max(pior, Math.abs(imagem.dados[i + canal] - lida.dados[i + canal]) / maior);
        }
      }
    }
    verifica(`lê os pontos certos (compressão ${compressao})`, pior <= 1 / 128, pior);
  }
  const falha = (ficheiro) => {
    try {
      abrirHdr(ficheiro);
      return "";
    } catch (erro) {
      return erro.message;
    }
  };
  verifica("recusa o que não é .hdr", /não é um ficheiro/.test(falha(Buffer.from("olá\n\n"))));
  const cortado = gravarHdr(CORES).subarray(0, 4000);
  verifica("diz que o ficheiro está cortado", /cortado|estragado/.test(falha(cortado)));
}

/**
 * A conta sem atalhos: soma o mapa todo, cada ponto com o seu ângulo.
 * @param {{ largura: number, altura: number, dados: Float32Array }} imagem
 * @param {number[]} normal
 */
function integral({ largura, altura, dados }, [nx, ny, nz]) {
  const soma = [0, 0, 0];
  let total = 0;
  for (let y = 0; y < altura; y++) {
    const area = Math.sin(((y + 0.5) / altura) * Math.PI);
    for (let x = 0; x < largura; x++) {
      const [dx, dy, dz] = direcaoNoMapa((x + 0.5) / largura, (y + 0.5) / altura);
      const quanto = Math.max(0, dx * nx + dy * ny + dz * nz) * area;
      total += area;
      for (let canal = 0; canal < 3; canal++) {
        soma[canal] += dados[(y * largura + x) * 3 + canal] * quanto;
      }
    }
  }
  return soma.map((valor) => (valor * 4) / total);
}
const NORMAIS = [
  [0, 1, 0],
  [0, -1, 0],
  [1, 0, 0],
  [-1, 0, 0],
  [0, 0, 1],
  [0, 0, -1],
  [0.6, 0.48, 0.64],
  [-0.64, 0.6, -0.48],
];
/** O maior erro, em parte da luz da direção mais iluminada. @param {object} imagem */
function erroDe(imagem) {
  const numeros = somarLuz(imagem);
  const certas = NORMAIS.map((normal) => integral(imagem, normal));
  const maisForte = Math.max(...certas.flat());
  const erros = NORMAIS.map((normal, i) => longe(luzPara(numeros, normal), certas[i]));
  return Math.max(...erros) / maisForte;
}
function provarHarmonicos() {
  const suave = pintar((x, y, z) => [1 + x, 1 + 0.5 * y * z, 1 + 0.4 * (x * x - y * y) + 0.3 * z]);
  const erroSuave = erroDe(suave);
  verifica("num mapa suave, igual à integral direta", erroSuave < 0.002, erroSuave);
  const lisa = luzPara(somarLuz(mapas.liso), [0.6, 0.48, 0.64]);
  verifica("um mapa de uma cor dá essa cor", longe(lisa, COR_LISA) < 1e-4, lisa);
  for (const nome of ["estudio", "rua-de-dia", "interior"]) {
    const erro = erroDe(abrirHdr(readFileSync(new URL(`${nome}.hdr`, EXEMPLOS))));
    console.log(`         ${nome}: erro máximo de ${(erro * 100).toFixed(2)} % da luz mais forte`);
    // com nove números, uma só lâmpada pequena no escuro erra até 9 %: é o limite do método
    verifica(`${nome}: perto da integral direta`, erro < 0.09, erro);
  }
}

async function provarLiso() {
  for (const qualidade of ["baixa", "normal"]) {
    const pagina = await abrirCena(`liso-${qualidade}`, 1000, 400);
    const imagem = await fotografar(pagina, `hdr-liso-${qualidade}`);
    const certa = noEcra(COR_LISA);
    for (const [nome, x] of [
      ["Baca", -3.3],
      ["Espelho", -1.1],
      ["MetalBaco", 1.1],
    ]) {
      const cor = await corEm(pagina, imagem, [x, 0, 1]);
      verifica(`${qualidade}: a bola «${nome}» fica da cor do mapa`, longe(cor, certa) <= 6, {
        cor,
        certa,
      });
    }
    semErros(pagina, `liso, ${qualidade}`);
    await pagina.fechar();
  }
}

/** Quanto um canal ganha aos outros. @param {number[]} cor @param {number} canal */
const ganha = (cor, canal) => cor[canal] - Math.max(...cor.filter((_, i) => i !== canal));

/** @param {string} qualidade */
async function provarEspelho(qualidade) {
  const pagina = await abrirCena(`cores-${qualidade}`, 1000, 400);
  const imagem = await fotografar(pagina, `hdr-espelho-${qualidade}`);
  // numa bola de espelho, a normal a meio caminho entre o olho e um lado mostra esse lado
  const meio = Math.SQRT1_2 * 1.02;
  const sitios = {
    direita: [-1.1 + meio, 0, 0.7],
    esquerda: [-1.1 - meio, 0, 0.7],
    centro: [-1.1, 0, 1],
    alto: [-1.1, meio, 0.7],
    baixo: [-1.1, -meio, 0.7],
  };
  const cores = {};
  for (const [nome, ponto] of Object.entries(sitios)) {
    cores[nome] = await corEm(pagina, imagem, ponto);
  }
  verifica(
    "o lado direito do espelho mostra a direita do mapa",
    ganha(cores.direita, 0) > 80,
    cores,
  );
  verifica("o esquerdo mostra a esquerda", ganha(cores.esquerda, 1) > 80, cores);
  const amarelo = cores.centro[0] > 120 && cores.centro[1] > 120 && cores.centro[2] < 60;
  verifica("o meio mostra o que está atrás da câmara", amarelo, cores);
  verifica("em cima vê-se o alto", Math.min(...cores.alto) > 120, cores);
  verifica("em baixo vê-se o chão", Math.max(...cores.baixo) < 60, cores);
  const fundo = imagem.cor(500, 20);
  verifica("como céu, em frente vê-se a frente do mapa", ganha(fundo, 2) > 80, fundo);

  await pagina.avaliar(`void no("Ar").definir("rodarMapa", 90)`);
  const rodada = await fotografar(pagina, `hdr-espelho-${qualidade}-90`);
  // 90 graus à volta de Y levam a direita (+X) para a frente (-Z), e o que estava atrás para a direita
  const [centro, ceu] = [await corEm(pagina, rodada, sitios.centro), rodada.cor(500, 20)];
  verifica("a 90°, o meio do espelho mostra a esquerda do mapa", ganha(centro, 1) > 80, centro);
  verifica("e o céu em frente a direita dele", ganha(ceu, 0) > 80, ceu);
  verifica("sem erros da placa", (await pagina.avaliar("render.gl.getError()")) === 0);
  semErros(pagina, `espelho, ${qualidade}`);
  return pagina;
}

async function provarBaixa() {
  const pagina = await abrirCena("cores-baixa", 1000, 400);
  const imagem = await fotografar(pagina, "hdr-baixa");
  const lido = await pagina.avaliar(
    `render._dados[render._dados.length - 1] === 0 && render.ambiente.mapa.numeros[0] > 0`,
  );
  verifica("na qualidade baixa os materiais não leem o reflexo", lido);
  const direita = await corEm(pagina, imagem, [-0.4, 0, 0.7]);
  const esquerda = await corEm(pagina, imagem, [-1.8, 0, 0.7]);
  const certo = ganha(direita, 0) > 0 && ganha(esquerda, 1) > 0;
  verifica("mas um metal não fica preto: mostra a luz de cada lado", certo, { direita, esquerda });
  semErros(pagina, "baixa");
  await pagina.fechar();
}

async function provarLado() {
  const pagina = await abrirCena("lado", 1000, 400);
  const lados = async (nome) => {
    const imagem = await fotografar(pagina, nome);
    const [esquerda, direita] = [
      await corEm(pagina, imagem, [-4.1, 0, 0.6]),
      await corEm(pagina, imagem, [-2.5, 0, 0.6]),
    ];
    return [esquerda[0], direita[0]];
  };
  const antes = await lados("hdr-lado-0");
  verifica("a luz à direita ilumina o lado direito", antes[1] > antes[0] + 60, antes);
  await pagina.avaliar(`void no("Ar").definir("rodarMapa", 180)`);
  const depois = await lados("hdr-lado-180");
  verifica("a 180°, ilumina o esquerdo", depois[0] > depois[1] + 60, depois);
  await pagina.avaliar(`void no("Ar").definir("forcaDoMapa", 0)`);
  const apagado = await lados("hdr-lado-apagado");
  verifica("com a força a 0 fica tudo às escuras", Math.max(...apagado) < 5, apagado);
  semErros(pagina, "lado");
  await pagina.fechar();
}

async function provarSonda() {
  const pagina = await abrirCena("sonda", 1000, 500);
  await pagina.avaliar("quadros(70)");
  const imagem = await fotografar(pagina, "hdr-sonda");
  const dentro = await corEm(pagina, imagem, [-2.72, 0, 0.7]);
  const fora = await corEm(pagina, imagem, [1.78, 0, 0.7]);
  verifica(
    "dentro da caixa manda a sonda: vê-se a parede",
    dentro[0] > dentro[1] + 40 && dentro[2] > dentro[1] + 40,
    dentro,
  );
  verifica("fora dela, o mapa", ganha(fora, 1) > 80, fora);
  verifica("sem erros da placa", (await pagina.avaliar("render.gl.getError()")) === 0);
  semErros(pagina, "sonda");
  await pagina.fechar();
}

/** Pôr e tirar um mapa não pode deixar rasto: nem na imagem, nem na placa. */
async function provarSemMapa() {
  const pagina = await abrirCena("semMapa", 1000, 400);
  const antes = await fotografar(pagina, "hdr-sem-mapa");
  const contar = `({ texturas: render.estatisticas.texturas, variante: render._variante & 1024 })`;
  const contasAntes = await pagina.avaliar(contar);
  verifica("sem mapa, os programas não o trazem", contasAntes.variante === 0, contasAntes);
  await pagina.avaliar(`(async () => {
    await __arvore.jogo.recursos.ler("recursos/cores.hdr");
    no("Ar").definir("mapaDeLuz", "recursos/cores.hdr");
  })()`);
  await pagina.avaliar(ASSENTAR);
  const comMapa = await pagina.avaliar(contar);
  verifica("com mapa há mais uma textura na placa", comMapa.texturas === contasAntes.texturas + 1, {
    contasAntes,
    comMapa,
  });
  verifica("e os programas passam a lê-lo", comMapa.variante === 1024, comMapa);
  await pagina.avaliar(`void no("Ar").definir("mapaDeLuz", "")`);
  await pagina.avaliar(ASSENTAR);
  const contasDepois = await pagina.avaliar(contar);
  const iguais = contasDepois.texturas === contasAntes.texturas && contasDepois.variante === 0;
  verifica("tirado o mapa, a textura e os programas voltam ao que eram", iguais, contasDepois);
  const depois = await fotografar(pagina, "hdr-sem-mapa-depois");
  let mudaram = 0;
  for (let y = 0; y < antes.altura; y++) {
    for (let x = 0; x < antes.largura; x++) {
      if (longe(antes.cor(x, y), depois.cor(x, y)) > 0) mudaram++;
    }
  }
  verifica("e a imagem é a mesma, píxel a píxel", mudaram === 0, mudaram);
  semErros(pagina, "sem mapa");
  await pagina.fechar();
}

/** O programa mais cheio que o motor faz tem de caber nas 16 texturas que qualquer placa dá. */
async function provarLugares() {
  const pagina = await abrirCena("cores-alta", 600, 300);
  const contas = await pagina.avaliar(`(() => {
    const { gl } = render;
    const imagem = { width: 1, height: 1, data: new Uint8Array(4) };
    const cheio = render.material({
      textura: imagem, normais: { ...imagem }, rugosidade: { ...imagem }, metal: 1,
      mapaMetal: { ...imagem }, mapaEmissivo: { ...imagem }, ruido: 1, translucido: 1, contorno: 1, espelho: true,
      superficie: "void superficie(inout Superficie s){ s.cor += texture(uEspelho, vUv).rgb; }",
    });
    const programa = render._programa(cheio, 0, false, false, 2 | 4 | 8 | 16 | 32 | 512 | 1024);
    const nomes = [];
    const deTextura = [gl.SAMPLER_2D, gl.SAMPLER_3D, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_2D_ARRAY];
    for (let i = 0; i < gl.getProgramParameter(programa.p, gl.ACTIVE_UNIFORMS); i++) {
      const { type, name } = gl.getActiveUniform(programa.p, i);
      if (deTextura.includes(type)) nomes.push(name);
    }
    render.libertarMaterial(cheio);
    return nomes;
  })()`);
  console.log(`         o material mais cheio lê ${contas.length} texturas: ${contas.join(", ")}`);
  verifica(
    "cabe nas 16 garantidas",
    contas.length <= 16 && contas.includes("uMapaReflexo"),
    contas,
  );
  semErros(pagina, "lugares");
  await pagina.fechar();
}

/** Uma placa que não desenha em HDR: o reflexo fica cortado no branco, mas aparece. */
async function provarSemHdr() {
  const pagina = await abrirCena("cores-normal", 1000, 400);
  await pagina.avaliar(`(async () => {
    const { gl } = render;
    const pedir = gl.getExtension;
    gl.getExtension = function (nome) { return /color_buffer/.test(nome) ? null : pedir.call(this, nome); };
    render.ambiente.mapa.libertar();
    await quadros(5);
    gl.getExtension = pedir;
  })()`);
  const imagem = await fotografar(pagina, "hdr-sem-hdr");
  const direita = await corEm(pagina, imagem, [-0.4, 0, 0.7]);
  verifica("sem HDR na placa, o espelho mostra o mapa", ganha(direita, 0) > 80, direita);
  verifica("sem erros da placa", (await pagina.avaliar("render.gl.getError()")) === 0);
  semErros(pagina, "sem HDR");
  await pagina.fechar();
}

await correrPartes({
  leitor: provarLeitor,
  harmonicos: provarHarmonicos,
  liso: provarLiso,
  normal: async () => (await provarEspelho("normal")).fechar(),
  alta: async () => (await provarEspelho("alta")).fechar(),
  ultra: async () => (await provarEspelho("ultra")).fechar(),
  baixa: provarBaixa,
  lado: provarLado,
  sonda: provarSonda,
  semMapa: provarSemMapa,
  lugares: provarLugares,
  semHdr: provarSemHdr,
});
