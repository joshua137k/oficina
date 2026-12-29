// Chãos e paredes finos, sem browser, nas duas físicas: aterrar de um salto não os atravessa.
// node testes/testar-chao-fino.mjs [-] [jogo|real]
import {
  correrPartes,
  criarNo,
  escreverCenas,
  pasta,
  projeto,
  servidor,
  verifica,
} from "./jogo-de-prova.mjs";
import { abrirJogo } from "../motores/GameEngine/motor/sem-janela/index.js";

/** Em metros. Um chão fino, um muro e o maior dos que já falhavam. */
const ESPESSURAS = [0.1, 0.5, 1, 1.2];
const SALTOS = 7;
/** Passos a 60 por segundo: chegam para subir, cair e assentar. */
const PASSOS_POR_SALTO = 90;

/** @param {string} nome @param {number[]} pos @param {number[]} tamanho */
const fixa = (nome, pos, tamanho) =>
  criarNo("Malha", nome, { forma: "caixa", pos, tamanho, cor: "#7b8088", colisao: "fixa" });

const jogador = criarNo("Personagem", "Jogador", { pos: [0, 0, 0], controlado: false }, [
  criarNo("Malha", "Corpo", { forma: "capsula", tamanho: [0.6, 1.8, 0.6], pos: [0, 0.9, 0] }),
]);

/** @param {number} espessura */
const nomeDaCena = (espessura) => `chao-${String(espessura).replace(".", "-")}`;

escreverCenas({
  ...Object.fromEntries(
    ESPESSURAS.map((espessura) => [
      nomeDaCena(espessura),
      [
        fixa("Chao", [0, -espessura / 2, 0], [30, espessura, 30]),
        // o muro fica com a face da frente em x = 2
        fixa("Muro", [2 + espessura / 2, 1.5, 0], [espessura, 3, 6]),
        criarNo("CorpoDinamico", "Caixote", { pos: [-4, 2, 0], tamanho: [0.8, 0.8, 0.8] }),
        criarNo("CorpoDinamico", "Bola", { forma: "bola", raio: 0.4, pos: [-6, 2, 0] }),
        jogador,
      ],
    ]),
  ),
});

/** @param {"jogo" | "real"} qual @param {number} espessura */
async function provarChao(qual, espessura) {
  const jogo = await abrirJogo({ pasta, cena: `cenas/${nomeDaCena(espessura)}.cena.json` });
  const boneco = jogo.obter("Jogador");
  const sitio = `${qual}, ${espessura} m`;
  jogo.avancar(30);

  const fundos = [];
  for (let salto = 0; salto < SALTOS; salto++) {
    boneco.saltar();
    let fundo = 0;
    for (let passo = 0; passo < PASSOS_POR_SALTO; passo++) {
      jogo.avancar(1);
      fundo = Math.min(fundo, boneco.mundo[1]);
    }
    fundos.push(Number(fundo.toFixed(3)));
  }
  verifica(
    `${SALTOS} saltos aterram no chão (${sitio})`,
    fundos.every((fundo) => fundo > -0.05) && Math.abs(boneco.mundo[1]) < 0.05,
    { fundos, fim: boneco.mundo },
  );

  const [x] = boneco.mover([5, 0, 0]);
  verifica(`não atravessa o muro (${sitio})`, x > 1.5 && x < 2, x);

  // o caixote tem 0,8 m de lado e a bola 0,5 m de raio
  const alturas = [jogo.obter("Caixote").mundo[1], jogo.obter("Bola").mundo[1]];
  verifica(
    `os corpos soltos ficam pousados (${sitio})`,
    Math.abs(alturas[0] - 0.4) < 0.05 && Math.abs(alturas[1] - 0.5) < 0.05,
    alturas,
  );
  jogo.fechar();
}

/** @param {"jogo" | "real"} qual */
async function provar(qual) {
  const pedido = JSON.stringify({ id: projeto.id, qual });
  await fetch(servidor.url + "api/fisica", { method: "POST", body: pedido });
  for (const espessura of ESPESSURAS) await provarChao(qual, espessura);
}

await correrPartes({ jogo: () => provar("jogo"), real: () => provar("real") });
