// Uma Multidao que salta buracos, cai de beiras e usa as ligações da cena, na placa e no processador.
// node testes/testar-multidao-saltos.mjs [pasta para as fotos ou -] [só esta parte]
import { readFileSync } from "node:fs";
import { problemas } from "../programa/nucleo/legivel.mjs";
import {
  abrirCena,
  correrPartes,
  criarNo,
  escreverCenas,
  fotografar,
  pausa,
  semErros,
  verifica,
} from "./jogo-de-prova.mjs";

const QUANTOS = 60;

const criarChao = (nome, pos, tamanho) =>
  criarNo("Malha", nome, { pos, tamanho, cor: "#7b8088", colisao: "fixa" });
const base = [
  criarNo("Ambiente", "Ar"),
  criarNo("Sol", "Sol", { rot: [-50, 35, 0], sombra: true }),
  criarNo("Camara", "Camara", { pos: [0, 12, 17], rot: [-36, 0, 0] }),
];
const mapa = (props = {}) => criarNo("Navegacao", "Nav", { tamanho: [34, 14, 18], ...props });
const jogador = (pos) => ({
  ...criarNo("Personagem", "Jogador", { pos, controlado: false, vida: 1e6 }),
  grupos: ["jogador"],
});
const horda = (pos, props = {}) =>
  criarNo("Multidao", "Horda", {
    pos,
    quantos: QUANTOS,
    maximo: 200,
    area: [6, 8],
    dano: 0,
    cor1: "#d2553a",
    cor2: "#e0a13a",
    ...props,
  });
/** Dois chãos com um buraco no meio, e um fosso por baixo. */
const margens = (largura) => [
  criarChao("Esquerda", [-7 - largura / 2, -0.5, 0], [14, 1, 12]),
  criarChao("Direita", [7 + largura / 2, -0.5, 0], [14, 1, 12]),
  criarChao("Fosso", [0, -6.5, 0], [34, 1, 16]),
];
const varanda = [
  criarChao("Chao", [0, -0.5, 0], [34, 1, 16]),
  criarChao("Varanda", [-9, 1.5, 0], [8, 3, 10]),
];
const ligacao = (modo, metros) =>
  criarNo("Ligacao", "Passagem", { pos: [-metros / 2, 0, 0], fim: [metros, 0, 0], modo });

escreverCenas({
  buraco: [...base, ...margens(2.5), mapa({ saltar: 3 }), jogador([10, 0, 0]), horda([-8, 0, 0])],
  quieta: [
    ...base,
    ...margens(2.5),
    mapa({ saltar: 3 }),
    jogador([10, 0, 0]),
    horda([-8, 0, 0], { salto: 0 }),
  ],
  largo: [...base, ...margens(8), mapa({ saltar: 9 }), jogador([10, 0, 0]), horda([-9, 0, 0])],
  queda: [...base, ...varanda, mapa({ cair: 4 }), jogador([10, 0, 0]), horda([-9, 3, 0])],
  ligacao: [
    ...base,
    ...margens(2),
    mapa(),
    ligacao("salto", 3.2),
    jogador([9, 0, 0]),
    horda([-8, 0, 0]),
  ],
  andar: [
    ...base,
    ...margens(3),
    mapa(),
    ligacao("andar", 4.4),
    jogador([9, 0, 0]),
    horda([-8, 0, 0]),
  ],
});

// segue todos, fotograma a fotograma: quem saltou, até onde subiu e até onde desceu
const SEGUIR = `
  globalThis.horda = no("Horda");
  globalThis.visto = { maisAlto: 0, maisBaixo: 9, saltos: 0, maiorPasso: 0, noAr: 0 };
  horda.sinal("saltou").ligar(() => visto.saltos++);
  const antes = [];
  let quando = performance.now();
  const ver = () => {
    let noAr = 0;
    // o mais que se anda neste tempo, a cair ou a saltar: um fotograma preso não é um pulo
    const podia = ((performance.now() - quando) / 1000) * 10;
    quando = performance.now();
    for (let i = 0; i < horda.n; i++) {
      const [x, y, z] = horda.ondeEsta(i);
      visto.maisAlto = Math.max(visto.maisAlto, y);
      visto.maisBaixo = Math.min(visto.maisBaixo, y);
      noAr += horda.saltos.noAr[i];
      const velho = antes[i];
      if (velho) {
        const andou = Math.hypot(x - velho[0], y - velho[1], z - velho[2]);
        visto.maiorPasso = Math.max(visto.maiorPasso, andou - podia);
      }
      antes[i] = [x, y, z];
    }
    visto.noAr = Math.max(visto.noAr, noAr);
    requestAnimationFrame(ver);
  };
  ver();
  globalThis.passaram = (x) => {
    let conta = 0;
    for (let i = 0; i < horda.n; i++) conta += horda.ondeEsta(i)[0] > x;
    return conta;
  };
`;

/**
 * @param {string} cena
 * @param {"placa" | "processador"} [modo]
 */
async function abrirHorda(cena, modo = "placa") {
  const pagina = await abrirCena(cena);
  await pagina.ate("no('Horda')._cheia", 20000);
  if (modo === "processador") {
    await pagina.avaliar(
      "void (no('Horda').enxame.remover(), (no('Horda').enxame.removido = true))",
    );
  }
  await pagina.avaliar(`void (() => { ${SEGUIR} })()`);
  return pagina;
}

/**
 * Espera que a condição se cumpra. Devolve se cumpriu.
 * @param {object} pagina
 * @param {string} condicao
 * @param {number} [tempo]
 */
const chega = (pagina, condicao, tempo = 20000) =>
  pagina.ate(condicao, tempo).then(Boolean, () => false);

/** @param {"placa" | "processador"} modo */
async function provarBuraco(modo) {
  const pagina = await abrirHorda("buraco", modo);
  await chega(pagina, "passaram(1) >= 10 && horda.saltos.voos.size >= 3");
  await fotografar(pagina, `multidao-salta-${modo}`);
  const passaram = await chega(pagina, `passaram(1.2) === ${QUANTOS}`);
  const visto = await pagina.avaliar(
    "({ ...visto, quantos: passaram(1.2), placa: horda.naPlaca })",
  );
  verifica("faz as contas onde devia", visto.placa === (modo === "placa"), visto);
  verifica("todos passam o buraco", passaram, visto);
  verifica("cada um saltou uma vez", visto.saltos === QUANTOS, visto);
  verifica("sobem no ar", visto.maisAlto > 0.4 && visto.maisAlto < 2.2, visto);
  verifica("ninguém cai no fosso", visto.maisBaixo > -0.2, visto);
  verifica("ninguém dá pulos no desenho", visto.maiorPasso < 0.3, visto);
  await chega(pagina, "horda.saltos.voos.size === 0");
  await pausa(800);
  const alturas = "Array.from({ length: horda.n }, (_, i) => Math.abs(horda.ondeEsta(i)[1]))";
  const longe = await pagina.avaliar(`Math.max(...${alturas})`);
  verifica("ficam de pé no chão do outro lado", longe < 0.1, longe);
  semErros(pagina, "buraco");
  await pagina.fechar();
}

async function provarSemPassagem() {
  for (const [cena, porque] of [
    ["quieta", "com a força do salto a 0 ninguém salta"],
    ["largo", "um buraco de 8 m é demais, e ficam na beira"],
  ]) {
    const pagina = await abrirHorda(cena);
    await pausa(6000);
    const visto = await pagina.avaliar("({ ...visto, quantos: passaram(0) })");
    verifica(porque, visto.saltos === 0 && visto.quantos === 0, visto);
    verifica("sem cair", visto.maisBaixo > -0.2, visto);
    await pagina.fechar();
  }
}

async function provarQueda() {
  const pagina = await abrirHorda("queda");
  await chega(pagina, "passaram(-4) >= 10 && horda.saltos.voos.size >= 3");
  await fotografar(pagina, "multidao-cai");
  const desceram = await chega(pagina, `passaram(-4) === ${QUANTOS} && !horda.saltos.voos.size`);
  const visto = await pagina.avaliar("({ ...visto, quantos: passaram(-4) })");
  verifica("deixam-se cair da varanda de 3 m", desceram, visto);
  verifica("sem atravessar o chão", visto.maisBaixo > -0.2, visto);
  await pagina.fechar();
}

async function provarLigacao() {
  const pagina = await abrirHorda("ligacao");
  await pagina.avaliar("void no('Passagem').sinal('usada').ligar(() => (visto.usada = true))");
  const passaram = await chega(pagina, `passaram(1.5) === ${QUANTOS}`, 45000);
  const visto = await pagina.avaliar("({ ...visto, quantos: passaram(1.5) })");
  verifica("usam um salto posto à mão", passaram, visto);
  verifica("e o nó Ligacao sabe", visto.usada === true, visto);
  await pagina.fechar();
}

async function provarAndar() {
  const pagina = await abrirHorda("andar");
  const passaram = await chega(pagina, "passaram(1.5) >= 5", 20000);
  const visto = await pagina.avaliar("({ ...visto, quantos: passaram(1.5) })");
  verifica("numa ligação «andar» vão a direito", passaram && visto.maisAlto < 0.2, visto);
  await pagina.fechar();
}

async function provarMortos() {
  const pagina = await abrirHorda("buraco");
  await chega(pagina, "horda.saltos.voos.size >= 1");
  const morto = await pagina.avaliar(
    "(() => { const [i] = horda.saltos.voos.keys(); horda.levar(i, 999); return i; })()",
  );
  const pousou = await chega(pagina, `!horda.saltos.noAr[${morto}]`, 3000);
  verifica("quem morre no ar acaba de cair", pousou);
  const sumiu = await chega(pagina, `horda.estado[${morto}] !== 2`, 8000);
  verifica("e depois desaparece", sumiu);
  await pagina.avaliar("void horda.limpar()");
  verifica(
    "limpar() tira também os que voam",
    (await pagina.avaliar("horda.saltos.voos.size")) === 0,
  );
  semErros(pagina, "mortos");
  await pagina.fechar();
}

function provarCodigo() {
  const caminho = "../motores/GameEngine/motor/cena/multidao-saltos.js";
  const achados = problemas(readFileSync(new URL(caminho, import.meta.url), "utf8"));
  verifica("multidao-saltos.js cumpre as regras do código que se lê", !achados.length, achados);
}

await correrPartes({
  placa: () => provarBuraco("placa"),
  processador: () => provarBuraco("processador"),
  parados: provarSemPassagem,
  queda: provarQueda,
  ligacao: provarLigacao,
  andar: provarAndar,
  mortos: provarMortos,
  codigo: provarCodigo,
});
