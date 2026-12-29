// Testes do Lote 2 médio da lista Godot:
// arvore.recarregarGuiao (hot-reload preservando estado) e sintaxe de ferramentas-godot.js.
//   node Oficina/testes/testar-godot-medio-2.mjs -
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

// Guião para testar hot-reload em Node/browser
writeFileSync(
  join(pasta, "guioes/contador-hr.js"),
  `import { Guiao } from "../motor/cena/index.js";
export default class ContadorHR extends Guiao {
  pontos = 0;
  nome = "Ana";
  pronto() { this.chamouPronto = (this.chamouPronto ?? 0) + 1; }
  versao() { return 1; }
}
`,
);

escreverCenas({
  area: [
    criarNo("Ambiente", "Ar", { qualidade: "alta", halo: 0, vinheta: 0 }),
    criarNo("Camara", "Camara", { pos: [0, 1.5, 5], alvo: [0, 1, 0] }),
    criarNo("Malha", "Chao", { tamanho: [10, 0.2, 10], pos: [0, -0.1, 0], cor: "#808080" }),
    {
      tipo: "No3D",
      nome: "Heroi",
      props: {},
      guiao: { ficheiro: "guioes/contador-hr.js", props: {} },
    },
  ],
});

async function testarWebGL2() {
  const pagina = await abrirCena("area");
  const info = await pagina.avaliar(`(async () => {
    const h = no("Heroi");
    h.guiao.pontos = 42;
    h.guiao.nome = "Marta";
    await quadros(4);
    const n = await __arvore.recarregarGuiao("guioes/contador-hr.js");
    return {
      recarregados: n,
      pontosDepois: h.guiao.pontos,
      nomeDepois: h.guiao.nome,
      chamouPronto: h.guiao.chamouPronto,
    };
  })()`);
  verifica("recarregarGuiao recarrega o nó preservando estado", info.recarregados === 1 && info.pontosDepois === 42 && info.nomeDepois === "Marta", info);
  verifica("recarregarGuiao chama pronto() no novo guião", info.chamouPronto >= 1, info);
  semErros(pagina, "area (recarregarGuiao)");
  await pagina.fechar();
}

await correrPartes({ webgl2: testarWebGL2 });
