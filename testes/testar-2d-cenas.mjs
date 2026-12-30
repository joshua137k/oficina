// Testa as correções do motor (opacidade 0, rotação por eixo/quaternião, esperar longo) e o suporte completo a jogos 2D com cenas e editor.
//   node testes/testar-2d-cenas.mjs
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { quatEixo, quatMultiplicar } from "../motores/GameEngine/motor/core/mat.js";
import { No3D } from "../motores/GameEngine/motor/cena/no3d.js";
import { No2D } from "../motores/GameEngine/motor/cena/no2d.js";
import { TIPOS } from "../motores/GameEngine/motor/cena/cenas.js";

const obra = mkdtempSync(join(tmpdir(), "oficina-2d-teste-"));
process.env.OFICINA_CASA = join(obra, "casa");
mkdirSync(process.env.OFICINA_CASA);

const { Filho } = await import("../programa/nucleo/filho.mjs");
const mcp = new Filho(
  "oficina",
  join(dirname(fileURLToPath(import.meta.url)), "..", "programa", "nucleo", "mcp.mjs"),
);

let certo = 0;
let mal = 0;
const ve = (nome, ok, detalhe = "") => {
  ok ? certo++ : mal++;
  console.log((ok ? "  certo  " : "FALHOU   ") + nome + (ok ? "" : "  " + String(detalhe).slice(0, 600)));
};
const textoDe = (r) =>
  (r.content ?? [])
    .filter((c) => c.type === "text")
    .map((c) => c.text)
    .join("\n");

try {
  // ---------- 1. Bug #33: rotação por eixo e quaternião ----------
  {
    const q = quatEixo([0, 1, 0], Math.PI / 2);
    ve("mat.quatEixo 90° em Y", Math.abs(q[1] - Math.SQRT1_2) < 1e-6 && Math.abs(q[3] - Math.SQRT1_2) < 1e-6, q);

    const q2 = quatMultiplicar([0, 0, 0, 1], q, q);
    ve("mat.quatMultiplicar 90° * 90° = 180°", Math.abs(q2[1] - 1) < 1e-6 && Math.abs(q2[3]) < 1e-6, q2);

    const no = new No3D("Raio");
    no.rodarEixo([0, 1, 0], 90);
    // frente (-Z) rodada 90° em Y aponta para -X
    const f1 = no.frente;
    ve("No3D.rodarEixo 90° em Y vira frente para -X", Math.abs(f1[0] + 1) < 1e-4 && Math.abs(f1[2]) < 1e-4, f1);

    // girar à volta do eixo de vista (frente) não muda a direção da frente, mas roda o vetor cima (Y)
    no.girarEixo(f1, 90);
    const f2 = no.frente;
    const m = no.matriz;
    // coluna Y da matriz (m[4], m[5], m[6]) deve rodar de [0,1,0] para [0,0,-1] (90° à volta de -X)
    ve(
      "No3D.girarEixo à volta do eixo de vista mantém frente e roda cima",
      Math.abs(f2[0] + 1) < 1e-4 && Math.abs(m[5]) < 1e-4 && Math.abs(Math.abs(m[6]) - 1) < 1e-4,
      { f2, cima: [m[4], m[5], m[6]] },
    );
  }

  // ---------- 2. Hierarquia 2D (No2D) ----------
  {
    const pai = new No2D("Pai", { pos: [10, 5], rot: 90, escala: [2, 2], camada: 3 });
    const filho = new No2D("Filho", { pos: [1, 0], rot: 0, camada: 1 });
    pai.juntar(filho);
    filho._pai2 = pai;
    const m = filho.mundo2d;
    // (1, 0) escalado por 2 = (2, 0), rodado +90° = (0, 2), somado a (10, 5) = (10, 7)
    ve(
      "No2D hierarquia pai->filho (pos, rot, escala, camada)",
      Math.abs(m.x - 10) < 1e-5 && Math.abs(m.y - 7) < 1e-5 && m.camada === 4,
      m,
    );
    for (const nome of [
      "No2D",
      "Sprite2D",
      "Forma2D",
      "Camara2D",
      "Luz2D",
      "Mapa2D",
      "CorpoFixo2D",
      "CorpoDinamico2D",
      "Personagem2D",
      "Area2D",
    ]) {
      ve(`TIPOS tem ${nome}`, TIPOS.has(nome));
    }
  }

  // ---------- 3. Projeto 2D com cenas via MCP (fora de projetos/) ----------
  const pasta2d = join(obra, "meu-jogo-2d");
  const criado = await mcp.chamar("oficina_criar", {
    nome: "Plataforma 2D",
    tipo: "jogo2d",
    pasta: pasta2d,
  });
  ve("oficina_criar tipo jogo2d", !criado.isError && textoDe(criado).includes("cenas/principal.cena.json"), textoDe(criado));

  // Junta também um CorpoDinamico2D + Mapa2D + Painel UI com opacidade 0 (Bug #37!)
  const mudou = await mcp.chamar("oficina_cena_mudar", {
    projeto: pasta2d,
    operacoes: [
      {
        op: "juntar",
        pai: "",
        no: {
          tipo: "CorpoDinamico2D",
          nome: "CaixaCai",
          props: { pos: [-6, 3], tamanho: [1, 1] },
          filhos: [{ tipo: "Forma2D", nome: "Corpo", props: { tamanho: [1, 1], cor: "#f43f5e" } }],
        },
      },
      {
        op: "juntar",
        pai: "",
        no: {
          tipo: "Ecra",
          nome: "Hud",
          filhos: [
            {
              tipo: "Painel",
              nome: "InvisivelPorOpacidade",
              props: { opacidade: 0, medida: [120, 40] },
            },
          ],
        },
      },
    ],
  });
  ve("oficina_cena_mudar junta nós 2D e UI opacidade 0", !mudou.isError, textoDe(mudou));

  const verif = await mcp.chamar("oficina_verificar", { projeto: pasta2d });
  ve("oficina_verificar 0 problemas no projeto 2D", !verif.isError && /0 erros|tudo certo|sem problemas|nada/i.test(textoDe(verif)), textoDe(verif));

  const cod = await mcp.chamar("oficina_codigo", { projeto: pasta2d });
  ve("oficina_codigo limpo no modelo jogo2d", !cod.isError && textoDe(cod).includes("Nada a dizer"), textoDe(cod));

  // ---------- 4. oficina_ver na cena 2D (também valida #36 fora de projetos/) ----------
  const vista = await mcp.chamar("oficina_ver", { projeto: pasta2d });
  const vistaTxt = textoDe(vista);
  ve(
    "oficina_ver na cena 2D sem erros (e sem 404 dentro.js)",
    !vista.isError && vistaTxt.includes("Consola: 0 erros.") && (vista.content ?? []).some((c) => c.type === "image"),
    vistaTxt,
  );

  const vistaCam = await mcp.chamar("oficina_ver", { projeto: pasta2d, de: "camara" });
  ve(
    "oficina_ver de:camara numa cena com Camara2D",
    !vistaCam.isError && textoDe(vistaCam).includes("Consola: 0 erros."),
    textoDe(vistaCam),
  );

  // ---------- 5. oficina_jogar no jogo 2D + Bug #37 (opacidade: 0) ----------
  const jogou = await mcp.chamar("oficina_jogar", {
    projeto: pasta2d,
    passos: [
      { js: "window.__motor.modo" },
      { js: "getComputedStyle(window.__arvore.cena.obter('Hud/InvisivelPorOpacidade').el).opacity" },
      { js: "window.__arvore.cena.obter('CaixaCai').y" },
      { js: "window.__arvore.cena.obter('Jogador').x" },
      { tecla: "KeyD", ms: 600 },
      { esperar: 400 },
      { js: "window.__arvore.cena.obter('Jogador').x" },
      { js: "window.__arvore.cena.obter('CaixaCai').y" },
    ],
  });
  const jogTxt = textoDe(jogou);
  ve("oficina_jogar no jogo 2D com 0 erros na consola", !jogou.isError && jogTxt.includes("Consola: 0 erros."), jogTxt);
  ve("motor arrancou em modo 2d", jogTxt.includes('window.__motor.modo = "2d"'), jogTxt);
  ve(
    "Bug #37: nó de interface com opacidade: 0 tem computed opacity '0'",
    jogTxt.includes('opacity = "0"') || jogTxt.includes(').opacity = "0"'),
    jogTxt,
  );

  const xMatches = [...jogTxt.matchAll(/obter\('Jogador'\)\.x = (-?\d+(?:\.\d+)?)/g)].map((m) => +m[1]);
  ve(
    "Personagem2D moveu para a direita com KeyD",
    xMatches.length === 2 && xMatches[1] > xMatches[0] + 0.5,
    xMatches,
  );

  const yMatches = [...jogTxt.matchAll(/obter\('CaixaCai'\)\.y = (-?\d+(?:\.\d+)?)/g)].map((m) => +m[1]);
  ve(
    "CorpoDinamico2D caiu de y=3 e pousou no CorpoFixo2D (y ≈ -1.9)",
    yMatches.length === 2 && yMatches[1] < 0 && Math.abs(yMatches[1] - -1.9) < 0.25,
    yMatches,
  );
} finally {
  mcp.fechar();
  rmSync(obra, { recursive: true, force: true });
}

console.log(`\n${certo} certos, ${mal} falhados`);
process.exitCode = mal ? 1 : 0;
