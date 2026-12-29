#!/usr/bin/env node
// Testes da navegação 3D em grelha.   node ferramentas/testar-nav3d.mjs
import { criarGrelha3D } from "../motor/extras/index.js";

let bem = 0;
let mal = 0;
const ver = (nome, c) => {
  if (c) bem++;
  else {
    mal++;
    console.log("FALHOU: " + nome);
  }
};

// chão plano em y<1, uma parede em x=5 (com altura 6) e uma rampa de degraus do outro lado
const plano = (x, y, z) => y < 1;
const nav = criarGrelha3D({
  min: [0, 0, 0],
  tamanho: [12, 8, 12],
  solido: plano,
  altura: 2,
  salto: 1,
});
const reta = nav.caminho([0.5, 1.5, 0.5], [10.5, 1.5, 10.5]);
ver("há caminho num plano", Array.isArray(reta) && reta.length > 2);
ver("começa e acaba nas casas certas", reta[0][0] === 0.5 && reta.at(-1)[0] === 10.5);
ver(
  "todos os pontos ficam no chão (y = 1)",
  reta.every((p) => p[1] === 1),
);

const parede = (x, y, z) => y < 1 || (x >= 5 && x < 6 && y < 6 && z < 10); // parede com uma passagem em z = 10..11
const n2 = criarGrelha3D({ min: [0, 0, 0], tamanho: [12, 8, 12], solido: parede });
const volta = n2.caminho([0.5, 1.5, 0.5], [10.5, 1.5, 0.5]);
ver("contorna a parede pela passagem", volta && volta.some((p) => p[2] >= 10));
ver("o caminho contornado é mais longo que a linha reta", volta.length > 12);

// degrau de 1 casa: passa. Degrau de 2 casas: não passa com salto = 1
const degrau = (h) => (x, y, z) => y < 1 || (x >= 6 && y < 1 + h);
ver(
  "sobe um degrau de 1 casa",
  criarGrelha3D({ min: [0, 0, 0], tamanho: [12, 8, 4], solido: degrau(1) }).caminho(
    [0.5, 1.5, 0.5],
    [10.5, 2.5, 0.5],
  ) !== null,
);
ver(
  "não sobe um degrau de 2 casas",
  criarGrelha3D({ min: [0, 0, 0], tamanho: [12, 8, 4], solido: degrau(2) }).caminho(
    [0.5, 1.5, 0.5],
    [10.5, 3.5, 0.5],
  ) === null,
);
ver(
  "com salto 2 já sobe",
  criarGrelha3D({ min: [0, 0, 0], tamanho: [12, 8, 4], solido: degrau(2), salto: 2 }).caminho(
    [0.5, 1.5, 0.5],
    [10.5, 3.5, 0.5],
  ) !== null,
);

// tecto baixo: o agente com altura 2 não passa debaixo de um tecto a 1 casa
const tecto = (x, y, z) => y < 1 || (x >= 5 && x < 7 && y >= 2);
ver(
  "não passa debaixo de um tecto baixo",
  criarGrelha3D({ min: [0, 0, 0], tamanho: [12, 6, 1], solido: tecto, altura: 2 }).caminho(
    [0.5, 1.5, 0.5],
    [10.5, 1.5, 0.5],
  ) === null,
);
ver(
  "um agente baixo passa",
  criarGrelha3D({ min: [0, 0, 0], tamanho: [12, 6, 1], solido: tecto, altura: 1 }).caminho(
    [0.5, 1.5, 0.5],
    [10.5, 1.5, 0.5],
  ) !== null,
);

// destino no ar: acha o chão mais perto; destino dentro de uma parede: null
ver("destino no ar encontra o chão", nav.caminho([0.5, 1.5, 0.5], [8.5, 4.5, 8.5]) !== null);
ver("destino fora da grelha dá null", nav.caminho([0.5, 1.5, 0.5], [99, 1.5, 0.5]) === null);

// atualizar: fecha uma passagem e o caminho muda
let aberta = true;
const portao = (x, y, z) => y < 1 || (x >= 5 && x < 6 && y < 6 && !(aberta && z >= 10));
const n3 = criarGrelha3D({ min: [0, 0, 0], tamanho: [12, 8, 12], solido: portao });
ver("com o portão aberto passa", n3.caminho([0.5, 1.5, 0.5], [10.5, 1.5, 0.5]) !== null);
aberta = false;
n3.atualizar([5, 0, 10], [5, 7, 11]);
ver(
  "depois de fechar o portão e atualizar, não passa",
  n3.caminho([0.5, 1.5, 0.5], [10.5, 1.5, 0.5]) === null,
);

let erro = false;
try {
  criarGrelha3D({ tamanho: [1, 1, 1] });
} catch {
  erro = true;
}
ver("sem solido dá erro", erro);

console.log(`${bem} passaram, ${mal} falharam`);
process.exitCode = mal ? 1 : 0;
