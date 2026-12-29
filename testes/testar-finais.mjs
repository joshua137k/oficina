// Testes do lote final prático:
// 1) TRANSMISSAO (KHR_materials_transmission + KHR_materials_ior) e anti-cintilação GGX (J44) em WebGL2 real
//   node Oficina/testes/testar-finais.mjs -
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  abrirCena,
  correrPartes,
  criarNo,
  escreverCenas,
  pasta,
  semErros,
  verifica,
} from "./jogo-de-prova.mjs";
import { opcoesDoFicheiro } from "../motores/GameEngine/motor/r3d/pessoas.js";
import { esfera } from "../motores/GameEngine/motor/r3d/malhas.js";
import { fazerModelo, assentar } from "./pessoas/comum.mjs";

const gravar = (c, d) => writeFileSync(join(pasta, c), d);

// Vidro (TRANSMISSAO + IOR) + Specular AA em WebGL2 real
const bola = esfera(0.6, 24, 16);
gravar(
  "recursos/vidro.gltf",
  fazerModelo(bola, {
    name: "Vidro_Janela",
    pbrMetallicRoughness: {
      baseColorFactor: [0.85, 0.95, 1.0, 1],
      metallicFactor: 0,
      roughnessFactor: 0.08,
    },
    extensions: {
      KHR_materials_transmission: { transmissionFactor: 0.9 },
      KHR_materials_ior: { ior: 1.52 },
    },
  }),
);
const optV = opcoesDoFicheiro({ nome: "Vidro_Janela", corte: 0, transmissao: 0.9, ior: 1.52 }, true);
verifica("opcoesDoFicheiro lê transmissao e ior", optV?.transmissao === 0.9 && optV?.ior === 1.52, optV);

escreverCenas({
  vidro: [
    criarNo("Ambiente", "Ar", { qualidade: "alta", halo: 0, vinheta: 0 }),
    criarNo("Sol", "Sol", { rot: [-45, 35, 0], intensidade: 2 }),
    criarNo("Camara", "Camara", { pos: [0, 0.8, 3.8], rot: [-10, 0, 0] }),
    criarNo("Malha", "Fundo", { pos: [0, 0.5, -1.5], tamanho: [6, 4, 0.2], cor: "#d45544" }),
    criarNo("Modelo", "EsferaVidro", { ficheiro: "recursos/vidro.gltf", realista: true, pos: [0, 0.4, 0] }),
    criarNo("Malha", "MetalPequeno", { pos: [1.3, 0.4, -0.5], forma: "esfera", tamanho: [0.3, 0.3, 0.3], metal: 1, brilho: 0.96, cor: "#ffd580" }),
  ],
});

async function provarVidro() {
  const pagina = await abrirCena("vidro");
  await assentar(pagina);
  const temTrans = await pagina.avaliar(
    `no("EsferaVidro").modelo._partes[0].obj._lote.material.pessoa?.includes("TRANSMISSAO") ?? false`,
  );
  verifica("vidro ativa shader TRANSMISSAO com anti-cintilação GGX", temTrans, { temTrans });
  semErros(pagina, "vidro (TRANSMISSAO + specular AA)");
  await pagina.fechar();
}

await correrPartes({ vidro: provarVidro });
