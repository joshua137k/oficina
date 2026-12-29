#!/usr/bin/env node
// Transforma um modelo 3D (.glb/.gltf) numa folha de sprites 2D.
import { gerarFolha, informacao } from "./gerar.mjs";

const AJUDA = `uso:
  node cli.mjs info <modelo.glb>
  node cli.mjs gerar <modelo.glb> [opções]

opções:
  --saida <caminho>      sem extensão (padrão: ao lado do modelo)
  --tamanho <px>         altura de cada quadro (padrão 128)
  --direcoes <n|graus>   1, 2, 4, 8, 16 ou lista "0,180" (padrão 1 = de frente)
                         0 = para a direita, 90 = de costas, 180 = esquerda, 270 = de frente
  --animacoes <lista>    "parado:8,andar:8,saltar:6:uma" (padrão: todas; "uma" = não repete)
  --fps <n>              quadros por segundo quando não dizes quantos (padrão 12)
  --elevacao <graus>     câmara acima do horizonte (padrão 10; vista de cima: 45 a 60)
  --normais              grava também o mapa de normais para as luzes 2D
  --luz <plana|cozida>   plana = só cores (padrão com --normais); cozida = luz pintada no sprite
  --sombra               o modelo faz sombra em si próprio (só com luz cozida)
  --pixel-art            sem suavização nas bordas
  --rodar-modelo <graus> se o modelo não olhar para +Z`;

const [comando, modelo, ...resto] = process.argv.slice(2);
const opcoes = {};
for (let i = 0; i < resto.length; i++) {
  const m = /^--(.+)$/.exec(resto[i]);
  if (!m) {
    console.error("opção desconhecida: " + resto[i] + "\n\n" + AJUDA);
    process.exit(1);
  }
  const nome = m[1].replace(/-(\w)/g, (_, c) => c.toUpperCase());
  if (["normais", "sombra", "pixelArt"].includes(nome)) opcoes[nome] = true;
  else if (
    ["saida", "tamanho", "direcoes", "animacoes", "fps", "elevacao", "luz", "rodarModelo"].includes(
      nome,
    )
  )
    opcoes[nome] = resto[++i];
  else {
    console.error("opção desconhecida: --" + m[1] + "\n\n" + AJUDA);
    process.exit(1);
  }
}

try {
  if (comando === "info" && modelo) console.log(JSON.stringify(await informacao(modelo), null, 2));
  else if (comando === "gerar" && modelo) {
    const r = await gerarFolha({ ...opcoes, modelo });
    console.log(
      JSON.stringify(
        {
          ficheiros: r.ficheiros,
          folha: r.folha,
          quadro: [r.dados.largura, r.dados.altura],
          animacoes: Object.keys(r.dados.animacoes),
          direcoes: r.dados.direcoes,
        },
        null,
        2,
      ),
    );
  } else {
    console.log(AJUDA);
    process.exit(comando ? 1 : 0);
  }
} catch (e) {
  console.error("erro: " + e.message);
  process.exit(1);
}
