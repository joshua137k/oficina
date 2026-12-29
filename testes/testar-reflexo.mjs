// O fumo e o fogo no reflexo da água.
//   node testes/testar-reflexo.mjs [pasta para as imagens, ou -] [parte]
//
// A prova: o reflexo tem de ser igual ao que vê uma câmara verdadeira posta debaixo da água, no
// sítio espelhado, com a imagem virada ao contrário. As duas imagens são do mesmo fotograma: a
// segunda câmara é a do jogador 2, com o ecrã dividido.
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
import { BASE_CAM } from "../motores/GameEngine/motor/r3d/desenho-partilhado.js";

const criarCaixa = (nome, pos, cor) => criarNo("Malha", nome, { tamanho: [1, 1, 1], pos, cor });
const iluminar = (qualidade) => [
  criarNo("Ambiente", "Ar", { qualidade }),
  criarNo("Sol", "Sol", { rot: [-50, 35, 0] }),
];
const caixas = [
  criarCaixa("Esquerda", [-3.4, 1.2, 1], "#c0503a"),
  criarCaixa("Meio", [0.2, 1.6, 2], "#3f7fd0"),
  criarCaixa("Direita", [3.6, 1, -1], "#d9a13a"),
];
const volumes = [
  criarNo("Fogo", "Fogueira", { pos: [-1.6, 0.2, 0], altura: 2.4, raio: 0.7, fagulhas: 0 }),
  criarNo("Fumo", "Fumaca", { pos: [2, 0.2, -0.5], altura: 5, densidade: 3 }),
  criarNo("NevoaRasteira", "Nevoa", { pos: [0, 0.2, -4], area: [16, 5], altura: 1.8 }),
];
// não há malha de água: só o nível. Assim nada tapa a câmara que está por baixo
const camaras = [
  criarNo("Camara", "Cima", { jogador: 1, pos: [1, 2.2, 9], rot: [-9, 6, 0] }),
  criarNo("Camara", "Baixo", { jogador: 2, pos: [1, -2.2, 9], rot: [9, 6, 0] }),
];
const lago = (qualidade) => [
  ...iluminar(qualidade),
  criarNo("Malha", "Fundo", { tamanho: [60, 1, 60], pos: [0, -2, 0], cor: "#6b5c48" }),
  criarNo("Agua", "Lago", { tamanho: [60, 60], espelho: true, ondas: 0.15 }),
  criarNo("Camara", "Camara", { pos: [1, 2.6, 9], rot: [-14, 6, 0] }),
  ...caixas,
  ...volumes,
];
escreverCenas({
  espelho: [...iluminar("normal"), ...camaras, ...caixas, ...volumes],
  alta: lago("alta"),
  ultra: lago("ultra"),
});

const LADO = 8; // cada bloco comparado tem 8 × 8 pontos do reflexo

/** Na página: lê o reflexo e a imagem da câmara de baixo no mesmo fotograma, em blocos. */
const PREPARAR = `
  globalThis.lerPontos = (origem, largura, altura) => {
    const { gl } = render;
    const pontos = new Uint8Array(largura * altura * 4);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, origem);
    gl.readPixels(0, 0, largura, altura, gl.RGBA, gl.UNSIGNED_BYTE, pontos);
    return pontos;
  };
  // a média de cada bloco. passo: quantos pontos desta imagem valem um do reflexo
  globalThis.emBlocos = (pontos, largura, passo, colunas, linhas) => {
    const lado = ${LADO} * passo;
    const blocos = [];
    for (let linha = 0; linha < linhas; linha++) {
      for (let coluna = 0; coluna < colunas; coluna++) {
        const soma = [0, 0, 0];
        for (let y = linha * lado; y < (linha + 1) * lado; y++)
          for (let x = coluna * lado; x < (coluna + 1) * lado; x++)
            for (let k = 0; k < 3; k++) soma[k] += pontos[(y * largura + x) * 4 + k];
        blocos.push(soma.map((valor) => valor / (lado * lado)));
      }
    }
    return blocos;
  };
  globalThis.compararReflexo = () => new Promise((pronto) => {
    const desenhar = render._desenharVista;
    let reflexo;
    render._desenharVista = function (qual, ecra) {
      desenhar.call(this, qual, ecra);
      const { l, a, fboCor } = this._espelho;
      const [colunas, linhas] = [Math.floor(l / ${LADO}), Math.floor(a / ${LADO})];
      if (!qual) {
        reflexo = emBlocos(lerPontos(fboCor, l, a), l, 1, colunas, linhas);
        return;
      }
      delete render._desenharVista;
      const pontos = lerPontos(ecra, this.largura, this.altura);
      const direita = emBlocos(pontos, this.largura, 2, colunas, linhas);
      const diferencas = reflexo.map((cor, i) => {
        const coluna = i % colunas;
        const linha = linhas - 1 - Math.floor(i / colunas); // de pernas para o ar
        const outra = direita[linha * colunas + coluna];
        return Math.max(...cor.map((valor, k) => Math.abs(valor - outra[k])));
      });
      const ordenadas = [...diferencas].sort((x, y) => x - y);
      pronto({
        media: ordenadas.reduce((soma, valor) => soma + valor, 0) / ordenadas.length,
        quaseTodos: ordenadas[Math.floor(ordenadas.length * 0.95)],
        blocos: ordenadas.length,
      });
    };
  });
`;

async function provarEspelho() {
  const pagina = await abrirCena("espelho", 1026, 512);
  await pagina.avaliar(`void (() => { ${PREPARAR}
    render.ajustes = { espelho: true };
    render.agua = { nivel: 0, espelho: true, causticas: 0 };
  })()`);
  await pausa(500);
  const comTudo = await pagina.avaliar("compararReflexo()");
  await fotografar(pagina, "reflexo-espelho");
  // para saber quanto vale a diferença: sem volumes nenhuns, e só com o reflexo sem eles
  const semReflexo = await pagina.avaliar(`(async () => {
    render.volumes.noEspelho = () => false;
    const visto = await compararReflexo();
    delete render.volumes.noEspelho;
    return visto;
  })()`);
  const soCaixas = await pagina.avaliar(`(async () => {
    for (const nome of ["Fogueira", "Fumaca", "Nevoa"]) no(nome).definir("visivel", false);
    await quadros(3);
    return compararReflexo();
  })()`);
  console.log("  com fumo e fogo:", JSON.stringify(comTudo));
  console.log("  reflexo sem eles (como era antes):", JSON.stringify(semReflexo));
  console.log("  só as caixas:", JSON.stringify(soCaixas));
  verifica("sem volumes, o reflexo é o da câmara de baixo", soCaixas.media < 1.5, soCaixas);
  verifica(
    "com fumo, fogo e névoa também",
    comTudo.media < soCaixas.media + 1.5 && comTudo.quaseTodos < 8,
    comTudo,
  );
  verifica("e antes não era", semReflexo.media > comTudo.media * 3, [semReflexo, comTudo]);
  const erroGl = await pagina.avaliar("render.gl.getError()");
  verifica("sem erros da placa", erroGl === 0, erroGl);
  semErros(pagina, "espelho");
  await pagina.fechar();
}

/**
 * Quantos pontos azuis fortes há: os da caixa do meio, fora de água.
 * @param {{ largura: number, altura: number, cor: (x: number, y: number) => number[] }} imagem
 */
function contarCaixa(imagem) {
  let quantos = 0;
  for (let y = 0; y < imagem.altura; y += 2) {
    for (let x = 0; x < imagem.largura; x += 2) {
      const [vermelho, , azul] = imagem.cor(x, y);
      if (azul > vermelho + 110 && vermelho < 60 && y < imagem.altura / 2) quantos++;
    }
  }
  return quantos;
}

/** @param {string} qualidade */
async function provarAgua(qualidade) {
  const pagina = await abrirCena(qualidade, 1280, 720);
  await pausa(600);
  const imagem = await fotografar(pagina, `reflexo-${qualidade}`);
  const daCaixa = contarCaixa(imagem);
  verifica("a cena por cima da água fica inteira", daCaixa > 1000, daCaixa);
  // o fundo do lago não reflete através da água: a caixa da direita aparecia outra vez mais abaixo
  const [aqui, aoLado] = [imagem.cor(875, 610), imagem.cor(1000, 610)];
  const desvio = Math.max(...aqui.map((valor, i) => Math.abs(valor - aoLado[i])));
  verifica("cada caixa reflete-se uma só vez", desvio < 12, [aqui, aoLado]);
  const reposto = await pagina.avaliar(`({
    altura: render._dados[${BASE_CAM + 1}], camara: render.camara.pos[1],
  })`);
  verifica(
    "depois do reflexo, a câmara volta ao sítio (senão o fogo aparece mais acima)",
    Math.abs(reposto.altura - reposto.camara) < 1e-3,
    reposto,
  );
  const escondida = await pagina.avaliar(`(async () => {
    no("Lago").definir("visivel", false);
    await quadros(3);
    const sem = render._comEspelho;
    no("Lago").definir("visivel", true);
    await quadros(3);
    return { sem, com: render._comEspelho };
  })()`);
  verifica("uma água escondida não espelha", !escondida.sem && escondida.com, escondida);
  const contas = await pagina.avaliar(`(async () => {
    // tudo debaixo de água: não se gasta nada com o reflexo
    for (const nome of ["Fogueira", "Fumaca", "Nevoa"]) no(nome).pos = [0, -12, 0];
    await quadros(4);
    let desenhou = null;
    const { noEspelho } = Object.getPrototypeOf(render.volumes);
    render.volumes.noEspelho = function (...tudo) {
      desenhou = noEspelho.apply(this, tudo);
      return desenhou;
    };
    await quadros(3);
    delete render.volumes.noEspelho;
    return { desenhou, erroGl: render.gl.getError() };
  })()`);
  verifica("debaixo de água não entram no reflexo", contas.desenhou === false, contas);
  verifica("sem erros da placa", contas.erroGl === 0, contas);
  semErros(pagina, qualidade);
  await pagina.fechar();
}

await correrPartes({
  espelho: provarEspelho,
  alta: () => provarAgua("alta"),
  ultra: () => provarAgua("ultra"),
});
