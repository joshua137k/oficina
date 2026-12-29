// Andar pela animação (root motion): a personagem anda o que a animação anda, e os pés não deslizam.
//   node testes/testar-andar-pela-animacao.mjs [pasta para as fotos, ou -] [uma só parte]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  ANDAR,
  CENARIO,
  Esqueleto,
  PARADO,
  abrirSemJanela,
  bloco,
  boneco,
  nasDuas,
  porFisica,
} from "./boneco-de-prova.mjs";
import {
  abrirCena,
  correrPartes,
  criarNo,
  escreverCenas,
  fotografar,
  pasta,
  pausa,
  semErros,
  verifica,
} from "./jogo-de-prova.mjs";
import { guiaDosTipos } from "../programa/nucleo/cenas.mjs";
import { GlbComAnimacoes } from "../programa/nucleo/glb.mjs";
import {
  juntarRotacoes,
  rodarVetor,
  rotacaoContraria,
  rotacaoNoEixo,
} from "../motores/GameEngine/motor/core/vetores.js";
import { ossosDe, rotacaoDe } from "../motores/GameEngine/motor/r3d/ossos.js";

/** Quanto anda, em cada ciclo, a animação que já vai para a frente. Em metros. */
const POR_CICLO = 1.22;
const COM_CAMINHO = "Andar para a frente";
const MEIA_VOLTA = "Virar";
const COM_AS_NOVAS = "modelos/jay-anda.glb";

const pelosPes = { andaPelaAnimacao: "pes" };
const peloOsso = { ficheiro: COM_AS_NOVAS, andaPelaAnimacao: "osso" };
const GRAFO = {
  camadas: [
    {
      nome: "Corpo",
      inicial: "chao",
      estados: {
        chao: {
          mistura: "velocidade",
          pontos: [
            { em: 0, anim: PARADO },
            { em: 1.5, anim: ANDAR },
          ],
        },
      },
      passagens: [],
    },
  ],
};

escreverCenas({
  passos: [
    ...CENARIO,
    boneco("Desliza", { pos: [-1.5, 0.02, 0.1] }),
    boneco("Anda", { pos: [1.5, 0.02, 0.1], modelo: pelosPes }),
  ],
  caminho: [
    ...CENARIO,
    boneco("Anda", { pos: [1, 0.02, 0.1], modelo: peloOsso, props: { animAndar: COM_CAMINHO } }),
    boneco("Vira", {
      pos: [-2, 0.02, 0.1],
      modelo: { ...peloOsso, raizRoda: true },
      props: { animacoes: false },
    }),
    boneco("Parado", { pos: [4, 0.02, 0.1], modelo: peloOsso }),
    criarNo("Modelo", "Sozinho", { pos: [-5, 0, 0.1], ...peloOsso, animacao: COM_CAMINHO }),
  ],
  mundo: [
    ...CENARIO,
    bloco("Parede", [-3, 1, 1.6], [2, 2, 0.4]),
    boneco("NaParede", { pos: [-3, 0.02, 0.1], modelo: pelosPes }),
    boneco("NoAr", { pos: [3, 14, 0.1], modelo: pelosPes, props: { velocidade: 3 } }),
    comGrafo(
      boneco("Grafo", { pos: [0.5, 0.02, 0.1], modelo: pelosPes, props: { velocidade: 1.5 } }),
    ),
  ],
});

/** Põe uma ArvoreDeAnimacao ao lado do Modelo. @param {object} personagem */
function comGrafo(personagem) {
  personagem.filhos.push(criarNo("ArvoreDeAnimacao", "Estados", { grafo: GRAFO }));
  return personagem;
}

/** Junta ao boneco uma animação que vai para a frente e outra que se vira 90°, feitas a partir das que ele tem. */
async function fazerAsAnimacoes() {
  const jogo = await abrirSemJanela("passos", "jogo");
  const { gltf } = jogo.obter("Anda/Jay").modelo;
  jogo.fechar();
  const ossos = ossosDe(gltf);
  const raiz = gltf.animacoes[ANDAR].canais.find(({ alvo }) => alvo === "t").no;
  const { pai, t: lugar, r: rotacao } = gltf.nos[raiz];
  const semOPai = rotacaoContraria(rotacaoDe(ossos.repouso, pai));
  const escala = Math.hypot(...ossos.repouso.slice(pai * 16, pai * 16 + 3));
  const paraAFrente = rodarVetor(semOPai, [0, 0, POR_CICLO / escala]);
  const paraCima = rodarVetor(semOPai, [0, 1, 0]);
  /** Troca a pista de um osso por outra, com 31 instantes. comoFica recebe a parte da animação, de 0 a 1. */
  const mudar = ({ duracao, canais }, alvo, comoFica) => {
    const partes = Array.from({ length: 31 }, (_, i) => i / 30);
    const tempos = Float32Array.from(partes, (parte) => parte * duracao);
    const valores = Float32Array.from(partes.flatMap(comoFica));
    const outros = canais.filter((canal) => canal.no !== raiz || canal.alvo !== alvo);
    return [...outros, { no: raiz, alvo, tempos, valores, modo: "LINEAR" }];
  };
  const novo = new GlbComAnimacoes(readFileSync(join(pasta, "modelos/jay.glb")));
  const andar = mudar(gltf.animacoes[ANDAR], "t", (parte) =>
    [...lugar].map((valor, eixo) => valor + paraAFrente[eixo] * parte),
  );
  const virar = mudar(gltf.animacoes[PARADO], "r", (parte) =>
    juntarRotacoes(rotacaoNoEixo(paraCima, (parte * Math.PI) / 2), [...rotacao]),
  );
  novo.juntar(COM_CAMINHO, andar);
  novo.juntar(MEIA_VOLTA, virar);
  writeFileSync(join(pasta, COM_AS_NOVAS), novo.fechar());
}

/**
 * Quanto escorregam os pés assentes, em m/s, enquanto o jogo anda.
 * @param {object} jogo
 * @param {object} modelo O nó.
 * @param {number} passos
 */
function escorregar(jogo, modelo, passos) {
  const esqueleto = new Esqueleto(modelo);
  const { esquerda, direita } = esqueleto.corpo;
  const apoios = [esquerda.pe, direita.pe, esquerda.dedos, direita.dedos];
  const lugares = [];
  for (let passo = 0; passo < passos; passo++) {
    jogo.avancar(1);
    lugares.push(apoios.map((osso) => esqueleto.lugar(osso)));
  }
  let soma = 0;
  let quantos = 0;
  apoios.forEach((_, qual) => {
    const baixo = Math.min(...lugares.map((lugar) => lugar[qual][1])) + 0.008;
    for (let i = 1; i < lugares.length; i++) {
      const [antes, agora] = [lugares[i - 1][qual], lugares[i][qual]];
      if (antes[1] > baixo || agora[1] > baixo) continue;
      soma += Math.hypot(agora[0] - antes[0], agora[2] - antes[2]) * 60;
      quantos++;
    }
  });
  return soma / quantos;
}

/** @param {object} modelo O nó. @param {string} nome @returns {number} Metros por ciclo. */
function porCiclo(modelo, nome) {
  const { raiz, gltf } = modelo.modelo;
  const clip = gltf.animacoes[nome];
  return Math.hypot(...raiz.entre(clip, 0, clip.duracao, true).slice(0, 2));
}

/** @param {string} qual */
async function provarPassos(qual) {
  const jogo = await abrirSemJanela("passos", qual);
  const [desliza, anda] = ["Desliza", "Anda"].map((nome) => jogo.obter(nome));
  const modelo = anda.obter("Jay");
  jogo.avancar(60);
  verifica(`${qual}: parado, não sai do sítio`, Math.abs(anda.pos[2] - 0.1) < 0.02, anda.pos);
  desliza.querer = [0, 1];
  anda.querer = [0, 1];
  jogo.avancar(60);
  const ciclo = modelo.modelo.duracao(ANDAR);
  const passos = Math.round(ciclo * 2 * 60);
  const antes = [desliza.pos[2], anda.pos[2]];
  const escorrega = escorregar(jogo, modelo, passos);
  const andou = anda.pos[2] - antes[1];
  const daAnimacao = porCiclo(modelo, ANDAR) * 2;
  const erro = Math.abs(andou / daAnimacao - 1);
  const texto = `${andou.toFixed(2)} m, a animação ${daAnimacao.toFixed(2)} m`;
  verifica(`${qual}: anda o que a animação anda (${texto})`, erro < 0.03, erro);
  const semIsto = (desliza.pos[2] - antes[0]) / (passos / 60);
  verifica(
    `${qual}: sem isto, vai à «Velocidade»`,
    Math.abs(semIsto - desliza.velocidade) < 0.3,
    semIsto,
  );
  const deslizava = escorregar(jogo, desliza.obter("Jay"), passos);
  const comparar = `${escorrega.toFixed(2)} m/s; sem isto, ${deslizava.toFixed(2)}`;
  verifica(
    `${qual}: os pés quase não escorregam (${comparar})`,
    escorrega < 0.2 && deslizava > 1.5,
  );
  anda.querer = [0, 0];
  jogo.avancar(40);
  const parou = anda.pos[2];
  jogo.avancar(60);
  verifica(`${qual}: larga-se, e para`, Math.abs(anda.pos[2] - parou) < 0.02, anda.pos[2] - parou);
  jogo.fechar();
}

/** @param {string} qual */
async function provarCaminho(qual) {
  const jogo = await abrirSemJanela("caminho", qual);
  const anda = jogo.obter("Anda");
  const modelo = anda.obter("Jay");
  const esqueleto = new Esqueleto(modelo);
  jogo.avancar(30);
  anda.querer = [0, 1];
  jogo.avancar(60);
  const passos = Math.round(modelo.modelo.duracao(COM_CAMINHO) * 3 * 60);
  const de = anda.pos[2];
  let salto = 0;
  let longe = 0;
  let antes = null;
  for (let passo = 0; passo < passos; passo++) {
    jogo.avancar(1);
    const [, , z] = esqueleto.lugar(esqueleto.corpo.anca);
    if (antes !== null) salto = Math.max(salto, Math.abs(z - antes));
    antes = z;
    longe = Math.max(longe, Math.abs(z - anda.pos[2]));
  }
  const andou = anda.pos[2] - de;
  const texto = `${andou.toFixed(2)} de ${(POR_CICLO * 3).toFixed(2)} m`;
  verifica(
    `${qual}: três ciclos, três vezes o caminho (${texto})`,
    Math.abs(andou / POR_CICLO / 3 - 1) < 0.03,
  );
  verifica(`${qual}: o boneco não foge do corpo (${(longe * 100).toFixed(0)} cm)`, longe < 0.2);
  verifica(`${qual}: sem saltos no fim do ciclo (${(salto * 100).toFixed(1)} cm)`, salto < 0.045);
  jogo.fechar();
}

/** Uma animação que se vira também vira a personagem, e o corpo não dá a volta duas vezes. @param {string} qual */
async function provarVirar(qual) {
  const jogo = await abrirSemJanela("caminho", qual);
  const vira = jogo.obter("Vira");
  const modelo = vira.obter("Jay");
  const { anca } = new Esqueleto(modelo).corpo;
  jogo.avancar(30);
  const semRepouso = rotacaoContraria(rotacaoDe(ossosDe(modelo.modelo.gltf).repouso, anca));
  /** Para onde a anca está virada, dentro do modelo, em graus. */
  const doBoneco = () => {
    const rotacao = juntarRotacoes(rotacaoDe(modelo.modelo._mundo, anca), semRepouso);
    const [x, , z] = rodarVetor(rotacao, [0, 0, 1]);
    return (Math.atan2(x, z) * 180) / Math.PI;
  };
  const deInicio = doBoneco();
  modelo.modelo.tocar(MEIA_VOLTA, { ciclo: false, fade: 0 });
  let maisTorto = 0;
  for (let passo = 0; passo < modelo.modelo.duracao(MEIA_VOLTA) * 60 + 5; passo++) {
    jogo.avancar(1);
    maisTorto = Math.max(maisTorto, Math.abs(doBoneco() - deInicio));
  }
  const volta = vira.rot[1];
  verifica(
    `${qual}: a personagem virou-se com a animação (${volta.toFixed(1)}°)`,
    Math.abs(volta - 90) < 2,
  );
  verifica(
    `${qual}: e o boneco não se vira por cima disso (${maisTorto.toFixed(1)}°)`,
    maisTorto < 8,
  );
  jogo.fechar();
}

/** Um Modelo sem Personagem anda sozinho; e uma animação que não sai do sítio dá um aviso. */
async function provarSozinho() {
  const jogo = await abrirSemJanela("caminho", "jogo");
  const sozinho = jogo.obter("Sozinho");
  const de = sozinho.pos[2];
  const passos = Math.round(sozinho.modelo.duracao(COM_CAMINHO) * 60);
  jogo.avancar(passos);
  const andou = sozinho.pos[2] - de;
  verifica(
    `um Modelo sozinho também anda (${andou.toFixed(2)} m)`,
    Math.abs(andou / POR_CICLO - 1) < 0.03,
  );
  const avisos = [];
  const { warn } = console;
  console.warn = (texto) => avisos.push(texto);
  jogo.obter("Parado").querer = [0, 1];
  jogo.avancar(150);
  console.warn = warn;
  const certo = avisos.length === 1 && avisos[0].includes("não sai do sítio");
  verifica("uma animação no sítio, com «osso», avisa uma vez", certo, avisos);
  jogo.fechar();
}

/** @param {string} qual */
async function provarMundo(qual) {
  const jogo = await abrirSemJanela("mundo", qual);
  const [naParede, noAr, grafo] = ["NaParede", "NoAr", "Grafo"].map((nome) => jogo.obter(nome));
  for (const quem of [naParede, noAr, grafo]) quem.querer = [0, 1];
  jogo.avancar(30);
  const de = noAr.pos[2];
  jogo.avancar(20);
  const noArVai = (noAr.pos[2] - de) * 3;
  verifica(
    `${qual}: no ar, manda quem a controla (${noArVai.toFixed(2)} m/s)`,
    Math.abs(noArVai - 3) < 0.2,
  );
  jogo.avancar(60);
  const doGrafo = grafo.pos[2];
  const ciclo = grafo.obter("Jay").modelo.duracao(ANDAR);
  jogo.avancar(Math.round(ciclo * 2 * 60));
  const andou = grafo.pos[2] - doGrafo;
  const daAnimacao = porCiclo(grafo.obter("Jay"), ANDAR) * 2;
  const texto = `${andou.toFixed(2)} de ${daAnimacao.toFixed(2)} m`;
  verifica(
    `${qual}: com uma ArvoreDeAnimacao também (${texto})`,
    Math.abs(andou / daAnimacao - 1) < 0.04,
  );
  jogo.avancar(120);
  const z = naParede.pos[2];
  verifica(`${qual}: não atravessa a parede (z ${z.toFixed(2)})`, z > 0.6 && z < 1.4);
  jogo.fechar();
}

function provarTipos() {
  const guia = guiaDosTipos("Modelo");
  const novas = ["andaPelaAnimacao", "ossoDaRaiz", "raizRoda"];
  verifica(
    "a IA encontra as propriedades no Modelo",
    novas.every((nome) => guia.includes(nome)),
  );
}

/** Na janela: parado no depurador não anda, e passo a passo anda o mesmo do que sem janela. @param {string} qual */
async function provarDepurador(qual) {
  await porFisica(qual);
  const pagina = await abrirCena("passos");
  const onde = () => pagina.avaliar(`no("Anda").pos[2]`);
  const avancar = async (passos) => {
    await pagina.avaliar(`void __arvore.jogo.relogio.avancar(${passos})`);
    await pausa(400 + passos * 10);
  };
  await pagina.avaliar(`void __arvore.jogo.relogio.parar()`);
  await pagina.avaliar(`void (no("Anda").querer = [0, 1])`);
  await avancar(60);
  const antes = await onde();
  await pausa(400);
  verifica(`${qual}: parado, não anda`, antes === (await onde()));
  const duracao = await pagina.avaliar(`no("Anda/Jay").modelo.duracao("${ANDAR}")`);
  await avancar(Math.round(duracao * 60));
  const andou = (await onde()) - antes;
  verifica(
    `${qual}: passo a passo, anda um ciclo (${andou.toFixed(2)} m)`,
    andou > 1.05 && andou < 1.3,
  );
  await fotografar(pagina, `passos-${qual}`);
  semErros(pagina, `passos, ${qual}`);
}

await fazerAsAnimacoes();
await correrPartes({
  passos: nasDuas(provarPassos),
  caminho: nasDuas(provarCaminho),
  virar: nasDuas(provarVirar),
  sozinho: provarSozinho,
  mundo: nasDuas(provarMundo),
  tipos: provarTipos,
  depurador: nasDuas(provarDepurador),
});
