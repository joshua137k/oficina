// Mudar a pose de um osso num instante de uma animação: as contas, o ficheiro .glb, o MCP e o painel do editor.
//   node testes/testar-poses.mjs [pasta para as imagens, ou -] [parte]
import { copyFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { correrPartes, pasta, projeto, verifica } from "./jogo-de-prova.mjs";
import {
  chavesDe,
  comDuracao,
  eGravacao,
  grausDeQuat,
  porChave,
  quatDeGraus,
  rodarMais,
  rotacaoNoModelo,
  tirarChaves,
  valorDoOsso,
  valorEm,
  vezes,
} from "../programa/editor/poses-editar.js";

import { gravarAnimacao, mudarAnimacao, verAnimacoes } from "../programa/nucleo/poses.mjs";

const aqui = dirname(fileURLToPath(import.meta.url));
const ROBO = join(aqui, "../motores/GameEngine/exemplos/blender/robo.glb");
copyFileSync(ROBO, join(pasta, "recursos/robo.glb"));

const PARADO = [0, 0, 0, 1];
const nos = [
  { nome: "raiz", pai: -1, t: [0, 1, 0], r: PARADO, s: [1, 1, 1] },
  { nome: "braco", pai: 0, t: [0, 1, 0], r: PARADO, s: [1, 1, 1] },
];
/** @param {number[]} visto @param {number[]} certo @param {number} [folga] */
const perto = (visto, certo, folga = 0.01) =>
  visto.length === certo.length && visto.every((valor, i) => Math.abs(valor - certo[i]) <= folga);

/** Um canal de rotação à volta de Z. @param {number[]} tempos @param {(tempo: number) => number} graus */
const rodarZ = (tempos, graus, no = 1) => ({
  no,
  alvo: "r",
  tempos: Float32Array.from(tempos),
  valores: Float32Array.from(tempos.flatMap((tempo) => quatDeGraus([0, 0, graus(tempo)]))),
  modo: "LINEAR",
});
const grausEm = (clip, tempo) => grausDeQuat(valorDoOsso(clip, nos, 1, "r", tempo))[2];

function provarContas() {
  verifica("graus e volta", perto(grausDeQuat(quatDeGraus([20, -35, 50])), [20, -35, 50]));
  const vazio = { duracao: 1, canais: [] };
  const chave = (clip, tempo, graus, alcance = 0) =>
    porChave(clip, {
      no: 1,
      alvo: "r",
      tempo,
      valor: quatDeGraus([0, 0, graus]),
      repouso: PARADO,
      alcance,
    });
  const feito = chave(chave(vazio, 0, 0), 0.5, 90);
  verifica(
    "duas chaves fazem um movimento",
    perto([grausEm(feito, 0.25)], [45]),
    grausEm(feito, 0.25),
  );
  verifica("depois da última fica", perto([grausEm(feito, 1)], [90]));
  verifica("a animação de antes não muda", vazio.canais.length === 0);
  verifica("as chaves de um osso", perto(chavesDe(feito, 1), [0, 0.5]), chavesDe(feito, 1));
  const outra = chave(feito, 0.5, 30);
  verifica("pôr outra vez no mesmo instante troca", perto(chavesDe(outra, 1), [0, 0.5]));
  verifica("com o valor novo", perto([grausEm(outra, 0.5)], [30]));
  const sem = tirarChaves(feito, 1, 0.5);
  verifica("tirar uma chave", perto(chavesDe(sem, 1), [0]), chavesDe(sem, 1));
  verifica("tirar a última tira o osso", tirarChaves(sem, 1, 0).canais.length === 0);

  // uma gravação de 30 chaves por segundo, a rodar 60 graus por segundo
  const tempos = Array.from({ length: 31 }, (_, i) => i / 30);
  const gravada = { duracao: 1, canais: [rodarZ(tempos, (tempo) => tempo * 60)] };
  verifica("sabe que é uma gravação", eGravacao(gravada) && !eGravacao(feito));
  const mudada = chave(gravada, 0.5, 60, 0.25);
  verifica("no instante fica o que se pôs", perto([grausEm(mudada, 0.5)], [60], 0.05));
  const meio = grausEm(mudada, 0.5 + 0.125) - 37.5;
  verifica("a meio do alcance, metade da mudança", perto([meio], [15], 0.7), meio);
  verifica(
    "fora do alcance, nada",
    perto([grausEm(mudada, 0.8)], [48], 0.05),
    grausEm(mudada, 0.8),
  );
  const maior = Math.max(
    ...tempos
      .slice(1)
      .map((tempo, i) => Math.abs(grausEm(mudada, tempo) - grausEm(mudada, tempos[i]))),
  );
  verifica("sem saltos entre dois fotogramas", maior < 9, maior);
  const toda = chave(gravada, 0.5, 40, Infinity);
  verifica("a animação toda", perto([grausEm(toda, 0), grausEm(toda, 1)], [10, 70], 0.05));

  const roda = {
    duracao: 1,
    canais: [rodarZ(tempos, (tempo) => Math.sin(tempo * Math.PI * 2) * 30)],
  };
  const fechada = chave(roda, 0, 20, 0.2);
  verifica("num ciclo, o fim acompanha o princípio", perto([grausEm(fechada, 1)], [20], 0.1));

  const curva = {
    no: 1,
    alvo: "t",
    tempos: Float32Array.from([0, 1]),
    valores: Float32Array.from([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0]),
    modo: "CUBICSPLINE",
  };
  verifica(
    "lê as curvas do Blender",
    perto(valorEm(curva, 0.25), [0.3125, 0, 0]),
    valorEm(curva, 0.25),
  );
  const daCurva = porChave(
    { duracao: 1, canais: [curva] },
    { no: 1, alvo: "t", tempo: 0.5, valor: [1, 1, 0], repouso: [0, 1, 0], alcance: 0.1 },
  );
  const longe = valorEm(daCurva.canais[0], 0.25);
  verifica("e mudá-las num sítio não estraga o resto", perto(longe, [0.3125, 0, 0], 0.003), longe);

  // o pai está de lado: rodar nos eixos do modelo não pode depender disso
  const deLado = { duracao: 1, canais: [rodarZ([0], () => 90, 0)] };
  const antes = rotacaoNoModelo(deLado, nos, 1, 0);
  const rodado = porChave(deLado, {
    no: 1,
    alvo: "r",
    tempo: 0,
    valor: rodarMais(deLado, nos, 1, 0, [30, 0, 0]),
    repouso: PARADO,
  });
  const depois = rotacaoNoModelo(rodado, nos, 1, 0);
  // primeiro os 90 graus do pai, depois 30 à volta do X do modelo
  const certo = vezes(quatDeGraus([30, 0, 0]), antes);
  verifica("roda nos eixos do modelo", perto(depois, certo, 1e-5), depois);
  const curta = comDuracao(gravada, 0.5);
  verifica(
    "encurtar corta no sítio certo",
    perto([grausEm(curta, 0.5), chavesDe(curta, 1).at(-1)], [30, 0.5]),
  );
}

async function provarFicheiro() {
  const tamanho = (caminho) => readFileSync(join(pasta, caminho)).length;
  const original = readFileSync(ROBO);
  const antes = await verAnimacoes(projeto, "recursos/robo.glb");
  verifica("lê as animações e os ossos", !!antes.animacoes.andar && antes.ossos.length > 4, antes);
  const poses = [
    { osso: "braco_e", t: 0, repouso: true },
    { osso: "braco_e", t: 0.5, repouso: true, rodar: [0, 0, 80] },
  ];
  const feita = await mudarAnimacao(projeto, "recursos/robo.glb", {
    animacao: "acenar",
    duracao: 1,
    poses,
  });
  const { caminho } = feita;
  verifica("grava num ficheiro ao lado", caminho === "recursos/robo-animado.glb", caminho);
  verifica(
    "o original fica igual",
    original.equals(readFileSync(join(pasta, "recursos/robo.glb"))),
  );
  const depois = await verAnimacoes(projeto, caminho, "acenar");
  verifica(
    "as de antes continuam",
    depois.animacoes.andar === antes.animacoes.andar,
    depois.animacoes,
  );
  verifica("a nova dura o que se pediu", depois.animacoes.acenar === 1, depois.animacoes);
  verifica("com as chaves certas", depois.chaves.braco_e?.join() === "0,0.5,1", depois.chaves);

  // gravar a mesma muitas vezes não pode fazer crescer o ficheiro
  await mudarAnimacao(projeto, caminho, {
    animacao: "acenar",
    poses: [{ osso: "braco_e", t: 0.5, rodar: [0, 0, 1] }],
  });
  const primeiro = tamanho(caminho);
  for (let vez = 0; vez < 4; vez++)
    await mudarAnimacao(projeto, caminho, {
      animacao: "acenar",
      poses: [{ osso: "braco_e", t: 0.5, rodar: [0, 0, 1] }],
    });
  verifica("gravar cinco vezes não o faz crescer", Math.abs(tamanho(caminho) - primeiro) < 64, [
    primeiro,
    tamanho(caminho),
  ]);
  const inteiro = await verAnimacoes(projeto, caminho);
  verifica("e nada se estraga", Object.keys(inteiro.animacoes).length === 3, inteiro.animacoes);

  await mudarAnimacao(projeto, caminho, {
    animacao: "andar torto",
    de: "andar",
    poses: [{ osso: "cabeca", t: 0, rodar: [0, 25, 0], alcance: "tudo" }],
  });
  const copia = await verAnimacoes(projeto, caminho);
  verifica(
    "uma pode começar como cópia de outra",
    copia.animacoes["andar torto"] === copia.animacoes.andar,
    copia.animacoes,
  );

  const recusa = async (nome, frase, fazer) => {
    let dito = "";
    try {
      await fazer();
    } catch (erro) {
      dito = erro.message;
    }
    verifica(nome, frase.test(dito), dito);
  };
  const mudar = (pedido) => () => mudarAnimacao(projeto, caminho, { animacao: "andar", ...pedido });
  await recusa(
    "um osso que não existe diz os que há",
    /cauda.*braco_e/,
    mudar({ poses: [{ osso: "cauda", t: 0, rodar: [0, 0, 0] }] }),
  );
  await recusa(
    "um instante fora da animação",
    /entre 0 e/,
    mudar({ poses: [{ osso: "cabeca", t: 99, rodar: [0, 0, 0] }] }),
  );
  await recusa("uma nova sem duração", /diz a «duracao»/, mudar({ animacao: "outra", poses: [] }));
  const estragado = [{ no: 999, alvo: "r", tempos: [0], valores: [0, 0, 0, 1], modo: "LINEAR" }];
  await recusa("um canal estragado não chega ao ficheiro", /estragado/, () =>
    gravarAnimacao(projeto, caminho, "x", { duracao: 0, canais: estragado }),
  );
  await recusa("nem um caminho fora do projeto", /./, () =>
    gravarAnimacao(projeto, "../../fora.glb", "x", {
      duracao: 0,
      canais: [{ ...estragado[0], no: 0 }],
    }),
  );
}

await correrPartes({ contas: provarContas, ficheiro: provarFicheiro });
