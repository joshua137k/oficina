// Testa em WebGL2 real (Chrome):
// 1) Mais de 8 luzes ao mesmo tempo (16 luzes de ponto simultâneas)
// 2) Mais de 2 focos com sombra (4 focos simultâneos com atlas 2x2)
// 3) Luz rebatida em tempo real (render.cinema.luzRebatida / Ambiente.luzRebatida, SSGI colorido)
//   node Oficina/testes/testar-luz-avancada.mjs -
import {
  abrirCena,
  correrPartes,
  criarNo,
  escreverCenas,
  fotografar,
  semErros,
  verifica,
} from "./jogo-de-prova.mjs";
import { assentar } from "./pessoas/comum.mjs";

const pxMundo = async (pagina, img, ponto) => {
  const [x, y] = await pagina.avaliar(
    `(({ x, y }) => [Math.round(x), Math.round(y)])(render.projetar(${JSON.stringify(ponto)}, {}))`,
  );
  return img.cor(x, y);
};

// 1) 16 luzes de ponto ao mesmo tempo
const dezasseisLuzes = [];
for (let i = 0; i < 16; i++) {
  const x = -7.5 + i * 1.0;
  dezasseisLuzes.push(
    criarNo("LuzPonto", `L${i}`, {
      pos: [x, 0.8, 0],
      cor: i % 2 === 0 ? "#ffffff" : "#88ccff",
      intensidade: 3.5,
      alcance: 1.6,
    }),
  );
}

// 2) 4 focos com sombra em atlas 2x2
const quatroFocos = [];
const X_FOCOS = [-4.5, -1.5, 1.5, 4.5];
for (let i = 0; i < 4; i++) {
  const x = X_FOCOS[i];
  quatroFocos.push(
    criarNo("LuzFoco", `F${i}`, {
      pos: [x, 5, 0],
      rot: [-90, 0, 0],
      cor: "#ffffff",
      intensidade: 4.5,
      alcance: 9,
      angulo: 55,
      sombra: true,
    }),
    // Cubo que bloqueia o centro da luz no chão
    criarNo("Malha", `Bloco${i}`, { pos: [x, 2.0, 0], tamanho: [0.7, 0.7, 0.7], cor: "#333333", sombra: true }),
  );
}

escreverCenas({
  luzes16: [
    criarNo("Ambiente", "Ar", {
      qualidade: "alta",
      ceu: "cor",
      horizonte: "#000000",
      luzCeu: "#000000",
      luzChao: "#000000",
      halo: 0,
      vinheta: 0,
      oclusao: 0,
    }),
    criarNo("Sol", "Sol", { intensidade: 0, sombra: false }),
    criarNo("Camara", "Camara", { pos: [0, 7, 11], rot: [-32, 0, 0] }),
    criarNo("Malha", "Chao", { pos: [0, -0.1, 0], tamanho: [20, 0.2, 6], cor: "#dddddd" }),
    ...dezasseisLuzes,
  ],
  focos4: [
    criarNo("Ambiente", "Ar", {
      qualidade: "alta",
      ceu: "cor",
      horizonte: "#000000",
      luzCeu: "#000000",
      luzChao: "#000000",
      halo: 0,
      vinheta: 0,
      oclusao: 0,
    }),
    criarNo("Sol", "Sol", { intensidade: 0, sombra: false }),
    criarNo("Camara", "Camara", { pos: [0, 6.5, 10], rot: [-33, 0, 0] }),
    criarNo("Malha", "Chao", { pos: [0, -0.1, 0], tamanho: [18, 0.2, 8], cor: "#eeeeee", sombra: false }),
    ...quatroFocos,
  ],
  rebate: [
    criarNo("Ambiente", "Ar", {
      qualidade: "alta",
      ceu: "cor",
      horizonte: "#050505",
      luzCeu: "#050505",
      luzChao: "#050505",
      halo: 0,
      vinheta: 0,
      oclusao: 0,
      luzRebatida: 0,
    }),
    criarNo("Sol", "Sol", { intensidade: 0, sombra: false }),
    criarNo("Camara", "Camara", { pos: [0, 1.0, 4.2], rot: [-8, 0, 0] }),
    criarNo("Malha", "ChaoVermelho", { pos: [0, -0.1, 0], tamanho: [8, 0.2, 6], cor: "#ff0808", emissivo: 2.2, brilho: 0 }),
    criarNo("Malha", "ParedeBranca", { pos: [0, 1.4, -1.0], tamanho: [6, 2.8, 0.2], cor: "#ffffff", brilho: 0 }),
  ],
});

async function provar16Luzes() {
  const pagina = await abrirCena("luzes16");
  await assentar(pagina);
  const usadas = await pagina.avaliar("render._luzesUsadas.length");
  verifica("usa todas as 16 luzes ao mesmo tempo (> 8)", usadas === 16, { usadas });
  const img = await fotografar(pagina, "luzes16");
  const esq = await pxMundo(pagina, img, [-7.5, 0, 0]);
  const dir = await pxMundo(pagina, img, [7.5, 0, 0]);
  const meio = await pxMundo(pagina, img, [0.5, 0, 0]);
  verifica("luz #1 (extrema esquerda) ilumina o chão", esq[0] > 60, { esq });
  verifica("luz #16 (extrema direita) ilumina o chão", dir[2] > 60, { dir });
  verifica("luz do meio ilumina o chão", meio[2] > 60, { meio });
  semErros(pagina, "luzes16");
  await pagina.fechar();
}

async function provar4Focos() {
  const pagina = await abrirCena("focos4");
  await assentar(pagina);
  const nFocos = await pagina.avaliar("render._focosComSombra.length");
  const tamAtlas = await pagina.avaliar("render._mapaFocos[0].tam");
  verifica("4 focos com sombra ativos em simultâneo (> 2)", nFocos === 4, { nFocos });
  verifica("atlas 2x2 alocado a 2× resolução por foco", tamAtlas === 2048, { tamAtlas });
  const img = await fotografar(pagina, "focos4");
  for (let i = 0; i < 4; i++) {
    const x = X_FOCOS[i];
    const sombra = await pxMundo(pagina, img, [x, 0, 0]);
    const fora = await pxMundo(pagina, img, [x, 0, 1.3]);
    const lumS = (sombra[0] + sombra[1] + sombra[2]) / 3;
    const lumF = (fora[0] + fora[1] + fora[2]) / 3;
    verifica(`foco #${i + 1} projeta sombra real (fora > sombra)`, lumF > lumS + 40 && lumF > 80, {
      sombra,
      fora,
      lumS,
      lumF,
    });
  }
  semErros(pagina, "focos4");
  await pagina.fechar();
}

async function provarRebate() {
  const pagina = await abrirCena("rebate");
  await assentar(pagina);
  const imgSem = await fotografar(pagina, "rebate-off");
  const pParede = [0, 0.55, -0.9];
  const corSem = await pxMundo(pagina, imgSem, pParede);

  await pagina.avaliar("no('Ar').luzRebatida = 1.4; no('Ar')._ar();");
  await pagina.avaliar("quadros(6)");
  const imgCom = await fotografar(pagina, "rebate-on");
  const corCom = await pxMundo(pagina, imgCom, pParede);

  const tintSem = corSem[0] - corSem[2];
  const tintCom = corCom[0] - corCom[2];
  verifica(
    "luz rebatida do chão vermelho aquece/tinge a parede branca em tempo real",
    tintCom > tintSem + 8 && corCom[0] > corSem[0] + 5,
    { corSem, corCom, tintSem, tintCom },
  );
  semErros(pagina, "rebate");
  await pagina.fechar();
}

await correrPartes({
  luzes16: provar16Luzes,
  focos4: provar4Focos,
  rebate: provarRebate,
});
