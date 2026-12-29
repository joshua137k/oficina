#!/usr/bin/env node
// Servidor MCP (stdio) do motor: uma IA aprende a API, cria e atualiza jogos. Sem dependências.
//   claude mcp add --scope user gameengine -- node <caminho>/GameEngine/ferramentas/mcp.mjs
// Compilar e testar o jogo é com o MCP «appbuilder». Sprites a partir de 3D: ferramentas/sprites/mcp.mjs.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { ESTILOS } from "../motor/ui/estilos.js";
import { criarVidaJa } from "../motor/vida/index.js";
import { executarBlender, resumo as resumoBlender } from "./blender/blender.mjs";
import { usaMotorDaOficina } from "./partilhado.mjs";

const raiz = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), ".."));
const MOTOR_MJS = join(raiz, "ferramentas", "motor.mjs");
const GUIA = join(raiz, "docs", "GUIA.md");

// só o que serve para fazer jogos; nada fora destas pastas é lido
const PASTAS = ["motor", "modelos", "exemplos", "docs", "rust/src", "vida-rust", "ferramentas"];
const SOLTOS = ["README.md", "ARQUITETURA.md"];
const EXTENSOES = new Set([".js", ".mjs", ".md", ".css", ".html", ".json", ".rs", ".toml"]);

const FLUXO = `Como fazer um jogo com este motor:
0. Jogo novo: antes de escrever código, pergunta numa só mensagem (só o que o utilizador ainda não disse): onde se joga (telemóvel/PC, ao alto ou deitado, toque/teclado), o estilo visual, e se quer enviar uma imagem ou vídeo de referência. No Antigravity (ou IA que gere imagens), pergunta também se quer usar o Nano Banana para o conceito e as texturas. Detalhe: \`motor_guia\` com seccao "0".
1. Lê \`motor_guia\` (sem argumentos) e depois só as secções de que precisas.
2. Vê \`motor_exemplos\` e copia padrões do exemplo mais parecido (\`motor_ler\`).
3. Cria o jogo com \`motor_novo\`. O \`estilo\` dos menus muda de jogo para jogo: se o utilizador não o disse, pergunta-lhe.
4. Escreve o jogo em \`jogo.js\` (e ficheiros teus). Imagens e sons em \`recursos/\`. Menus, modais (confirmar, conversa, mochila, loja, níveis) e HUD já existem: \`motor_guia\` com seccao "Interface".
4b. O código tem de se ler: quem faz o jogo abre-o e muda-o. Uma instrução por linha, indentado, nomes inteiros, tipos em JSDoc. Regras: \`motor_guia\` com seccao "23", «Código que se lê». No fim corre \`oficina_codigo\` (MCP oficina).
5. Não cries \`motor/\` no jogo: importa \`./motor/index.js\` na mesma, que a Oficina dá-lhe o motor. O teu Rust vai em \`backoffice/src/jogo.rs\`. Para o ver: \`oficina_jogar\`.
5a-som. Som 3D (eco de sala, abafar atrás de paredes, auscultadores): módulo opcional. Cria o jogo com \`audio3d: true\` e lê \`motor_guia\` com seccao "Áudio 3D". Exemplo: \`caverna-audio\`.
5a-vida. Animais, plantas, terreno, clima, ecossistemas, bichos fantásticos: não inventes números. Usa \`vida_conhecimento\`, \`vida_especie\`, \`vida_mundo\` e \`vida_simular\`, cria o jogo com \`vida: true\` e lê \`motor_guia\` com seccao "Vida". Exemplo: \`exemplos/vida\`.
5a. 3D com muitas cópias a várias distâncias: usa LOD (\`render.lod\`, secção 7) e confirma os triângulos nas estatísticas.
5a-placa. Se o jogo troca de lugar sem ser por cenas, chama \`render.libertarSemUso()\` depois de montar o novo (ou \`render.libertarMaterial(m)\`, um a um). Vai e volta algumas vezes: \`texturas\`, \`malhas\`, \`buffers\` e \`programas\` em \`render.estatisticas\` não podem subir.
5b. Modelos 3D: cria-os no Blender com \`blender_modelo\` (lê \`motor_guia\` com seccao "Blender"). Para FBX/OBJ usa \`blender_converter\`.
6. Compila com \`oficina_compilar\`. Testa com o MCP «appbuilder»: primeiro \`appbuilder_verificar\` (teste de fumo, PASSOU ou FALHOU), depois appbuilder_testar. Confirma 0 erros na consola.
7. Diz o que testaste e o que não testaste.`;

const texto = (descricao) => ({ type: "string", description: descricao });
const FERRAMENTAS = [
  {
    name: "motor_guia",
    description:
      "COMEÇA AQUI para fazer um jogo (2D ou 3D). Sem argumentos: fluxo de trabalho, regras base e índice do guia. Com «seccao» (número ou parte do título): essa secção.",
    inputSchema: {
      type: "object",
      properties: { seccao: texto('Número ou parte do título, ex: "6" ou "Interface"') },
    },
  },
  {
    name: "motor_exemplos",
    description: "Lista os jogos de exemplo e os pontos de partida, com o que cada um mostra.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "motor_pesquisar",
    description:
      "Procura no guia, no código do motor e nos exemplos. Devolve ficheiro:linha. Todas as palavras têm de estar na mesma linha.",
    inputSchema: {
      type: "object",
      properties: { texto: texto('Ex: "particulas", "ui.hud", "export class Mapa"') },
      required: ["texto"],
    },
  },
  {
    name: "motor_ler",
    description:
      "Lê um ficheiro do motor (motor/, exemplos/, modelos/, docs/, rust/src/). Usa o caminho devolvido por motor_pesquisar.",
    inputSchema: {
      type: "object",
      properties: {
        ficheiro: texto('Caminho relativo ao motor, ex: "exemplos/arena-3d/jogo.js"'),
        de: { type: "integer", description: "Primeira linha (padrão 1)" },
        linhas: { type: "integer", description: "Quantas linhas (padrão 200, máximo 500)" },
      },
      required: ["ficheiro"],
    },
  },
  {
    name: "motor_novo",
    description:
      "Cria um jogo novo (com título, pausa e definições já feitos) numa pasta que não exista ou esteja vazia.",
    inputSchema: {
      type: "object",
      properties: {
        pasta: texto("Caminho absoluto da pasta do jogo"),
        tipo: { type: "string", enum: ["2d", "3d"] },
        estilo: {
          type: "string",
          enum: Object.keys(ESTILOS),
          description:
            "Aspeto dos menus. Não escolhas sempre o mesmo. " +
            Object.entries(ESTILOS)
              .map(([n, d]) => `${n}: ${d}`)
              .join(" | "),
        },
        nome: texto("Nome do jogo (padrão: nome da pasta)"),
        id: texto("Identificador da app, ex: pt.exemplo.meujogo"),
        vida: {
          type: "boolean",
          description:
            'true = junta a biblioteca opcional VIDA: geologia, clima, plantas, animais, ecossistemas e criaturas fantásticas. Lê motor_guia seccao "Vida".',
        },
        audio3d: {
          type: "boolean",
          description:
            'true = junta o módulo opcional de áudio 3D com acústica de sala (eco, abafar atrás de paredes, som binaural). Lê motor_guia seccao "Áudio 3D".',
        },
      },
      required: ["pasta", "tipo", "estilo"],
    },
  },
  {
    name: "blender_modelo",
    description:
      'Cria um modelo 3D no Blender (instalado neste PC, em modo de fundo) a partir de um script Python e exporta um .glb que o motor lê (sem compressão, Y para cima, com ossos e animações). Devolve o relatório (triângulos, ossos, animações, avisos para o motor) e uma pré-visualização de vários lados. No script usa `from motor_blender import *`: lê `motor_guia` com seccao "Blender" antes.',
    inputSchema: {
      type: "object",
      properties: {
        script: texto("Código Python do modelo (usa motor_blender). Alternativa: «ficheiro»."),
        ficheiro: texto("Caminho absoluto de um .py já escrito (alternativa a «script»)"),
        saida: texto("Caminho absoluto do .glb a criar, ex: C:\jogos\arena\recursos\robo.glb"),
        vistas: {
          type: "array",
          items: { type: "string", enum: ["frente", "lado", "cima", "tras", "3/4"] },
          description: "Lados da pré-visualização (padrão: frente, lado, cima, 3/4)",
        },
        quadro: {
          type: "integer",
          description: "Fotograma da animação a mostrar na pré-visualização",
        },
        previa: {
          type: "boolean",
          description: "false = sem pré-visualização (mais rápido). Padrão: true",
        },
      },
      required: ["saida"],
    },
  },
  {
    name: "blender_validar",
    description:
      "Abre um .glb ou .gltf que já existe (feito noutro programa ou descarregado) no Blender e diz se o motor o lê bem: triângulos, ossos, animações, texturas e avisos. Devolve a pré-visualização.",
    inputSchema: {
      type: "object",
      properties: {
        ficheiro: texto("Caminho absoluto do .glb ou .gltf"),
        vistas: {
          type: "array",
          items: { type: "string", enum: ["frente", "lado", "cima", "tras", "3/4"] },
        },
        quadro: { type: "integer" },
      },
      required: ["ficheiro"],
    },
  },
  {
    name: "blender_converter",
    description:
      "Converte um modelo FBX, OBJ, STL, PLY, DAE (Collada), USD ou glTF para .glb, no formato que o motor lê (o motor não lê FBX nem OBJ diretamente). Usa o Blender deste PC. Devolve o relatório e a pré-visualização.",
    inputSchema: {
      type: "object",
      properties: {
        ficheiro: texto("Caminho absoluto do modelo (fbx, obj, stl, ply, dae, usd, gltf)"),
        saida: texto("Caminho absoluto do .glb a criar"),
        quadro: {
          type: "integer",
          description: "Fotograma da animação a mostrar na pré-visualização",
        },
      },
      required: ["ficheiro", "saida"],
    },
  },
  {
    name: "motor_atualizar",
    description:
      "Anota num jogo a versão de agora do motor (motor.json), e junta-lhe módulos opcionais. O jogo usa sempre o motor da Oficina: não há nada a copiar. Num jogo antigo que ainda tenha a pasta motor/, troca essa cópia pela de agora; não toca em jogo.js nem em backoffice/src/jogo.rs. Para ele deixar de ter cópia: oficina_motor com passar.",
    inputSchema: {
      type: "object",
      properties: {
        pasta: texto("Caminho absoluto da pasta do jogo"),
        vida: {
          type: "boolean",
          description:
            'true = junta a biblioteca opcional VIDA: geologia, clima, plantas, animais, ecossistemas e criaturas fantásticas. Lê motor_guia seccao "Vida".',
        },
        audio3d: {
          type: "boolean",
          description:
            "true = junta (ou renova) o módulo opcional de áudio 3D. Se o jogo já o tem, é renovado sempre.",
        },
      },
      required: ["pasta"],
    },
  },
  {
    name: "vida_conhecimento",
    description:
      "Biblioteca de ciência para jogos: leis com fórmula, validade e fonte (erosão, clima, solo, árvores, metabolismo, velocidade, passada, caça, densidades), árvores, rochas, climas, biomas, estudos e física da magia. Com «lei» e «args» calcula um valor. Usa-a em vez de inventar números.",
    inputSchema: {
      type: "object",
      properties: {
        tema: {
          type: "string",
          enum: ["leis", "arvores", "rochas", "climas", "biomas", "comidas", "estudos", "modelos"],
          description: "O que listar (padrão: leis)",
        },
        procurar: texto('Palavras a procurar nas leis e nos estudos, ex: "velocidade", "dragao"'),
        lei: texto(
          'Id de uma lei para calcular, ex: "velocidadeMaxima". Num modelo de populações: o nome do modelo, com tema "modelos"',
        ),
        args: { type: "object", description: 'Argumentos da lei ou do modelo, ex: { "M": 120 }' },
      },
    },
  },
  {
    name: "vida_especie",
    description:
      "Ficha de uma espécie real (lobo, zebra, elefante...) ou fantástica (dragao, slime, golem, vampiro...): massa, dieta, quem come e quem a come, velocidade, gestação, gasto diário, explicação científica e o que é inventado. Sem argumentos: a lista. Com «ficha» completa uma espécie tua a partir da massa e da dieta.",
    inputSchema: {
      type: "object",
      properties: {
        especie: texto('Id, ex: "lobo" ou "dragao"'),
        bioma: texto('Só as deste bioma, ex: "savana"'),
        ficha: {
          type: "object",
          description:
            "Espécie nova: { id, massa (kg), dieta: { erva, folhas, frutos, insetos, algas, carne, mana }, ... }",
        },
      },
    },
  },
  {
    name: "vida_mundo",
    description:
      "Cria um mundo (rochas, erosão, rios, lagos, clima, solo, plantas) e resume-o: altura, biomas, rochas, árvores, quem lá pode viver. Serve para escolher a semente e as opções antes de escrever o jogo.",
    inputSchema: {
      type: "object",
      properties: {
        semente: texto("Qualquer texto"),
        clima: texto("Ex: temperadoOceanico, savana, boreal, tundra, deserto, tropicalHumido"),
        geologia: {
          type: "object",
          description:
            "{ casas (até 96), celula (m), tipo: ilha|costa|continente, historia: sedimentar|antiga|vulcanica, relevo (m) }",
        },
        mana: { type: "number", description: "0 = mundo real (padrão)" },
      },
    },
  },
  {
    name: "vida_simular",
    description:
      "Corre um ecossistema durante anos e diz quem persiste, quem desaparece, quantos ficam e de que morreram. Usa-a para confirmar que a lista de espécies de um jogo se aguenta. Demora cerca de 1 segundo por ano.",
    inputSchema: {
      type: "object",
      properties: {
        clima: texto("Ex: savana"),
        especies: {
          type: "array",
          items: {},
          description: "Ids ou fichas; sem isto, as próprias do clima",
        },
        anos: { type: "number", description: "1 a 30 (padrão 10)" },
        semente: texto("Qualquer texto"),
        geologia: { type: "object", description: "Como em vida_mundo (até 48 casas)" },
        mana: { type: "number" },
      },
    },
  },
];

const linhasDe = (ficheiro) => readFileSync(ficheiro, "utf8").split(/\r?\n/);
const relativo = (f) => relative(raiz, f).split(sep).join("/");
const semAcentos = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

function seccoes() {
  const partes = readFileSync(GUIA, "utf8").split(/^(?=## )/m);
  return {
    intro: partes[0].trim(),
    lista: partes
      .slice(1)
      .map((t) => ({ titulo: t.slice(3, t.indexOf("\n")).trim(), texto: t.trim() })),
  };
}

function guia({ seccao }) {
  const { intro, lista } = seccoes();
  const indice = lista.map((s) => s.titulo).join("\n");
  if (seccao === undefined || String(seccao).trim() === "") {
    const base = lista.filter((s) => /^[012]\./.test(s.titulo)).map((s) => s.texto);
    return [FLUXO, intro, ...base, "Índice (pede com «seccao»):\n" + indice].join("\n\n");
  }
  const q = semAcentos(String(seccao).trim());
  const achadas = /^\d+$/.test(q)
    ? lista.filter((s) => s.titulo.startsWith(q + "."))
    : lista.filter((s) => semAcentos(s.titulo).includes(q));
  if (!achadas.length) throw new Error(`não há secção «${seccao}». Existem:\n${indice}`);
  return achadas.map((s) => s.texto).join("\n\n");
}

// cópias do motor dentro dos jogos, compilações e binários ficam de fora
function ignorado(rel) {
  return (
    /(^|\/)(dist|target|pkg|node_modules)(\/|$)/.test(rel) ||
    /^exemplos\/[^/]+\/(motor|backoffice)(\/|$)/.test(rel)
  );
}

function* ficheiros(pasta) {
  for (const e of readdirSync(pasta, { withFileTypes: true })) {
    const caminho = join(pasta, e.name);
    if (ignorado(relativo(caminho))) continue;
    if (e.isDirectory()) yield* ficheiros(caminho);
    else if (e.isFile() && EXTENSOES.has(extname(e.name))) yield caminho;
  }
}

function pesquisar({ texto: pedido }) {
  const palavras = semAcentos(String(pedido ?? ""))
    .split(/\s+/)
    .filter(Boolean);
  if (!palavras.length) throw new Error("falta o texto a procurar");
  const achados = [];
  let total = 0;
  // o guia primeiro, depois o motor, os pontos de partida e os exemplos
  for (const f of [
    GUIA,
    ...["motor", "modelos", "exemplos", "rust/src"].flatMap((p) => [...ficheiros(join(raiz, p))]),
  ]) {
    linhasDe(f).forEach((linha, i) => {
      const l = semAcentos(linha);
      if (!palavras.every((p) => l.includes(p))) return;
      if (++total <= 40) achados.push(`${relativo(f)}:${i + 1}: ${linha.trim().slice(0, 160)}`);
    });
  }
  if (!total)
    return "nada encontrado. Tenta uma palavra só (os nomes da API são em português, sem acentos).";
  return (
    achados.join("\n") +
    (total > 40 ? `\n(mais ${total - 40} resultados: junta outra palavra)` : "")
  );
}

function ler({ ficheiro, de = 1, linhas = 200 }) {
  const pedido = String(ficheiro ?? "").replaceAll("\\", "/");
  const alvo = resolve(raiz, pedido);
  if (!existsSync(alvo) || !statSync(alvo).isFile()) throw new Error("não existe: " + pedido);
  const rel = relativo(realpathSync(alvo));
  const permitido =
    SOLTOS.includes(rel) ||
    (PASTAS.some((p) => rel.startsWith(p + "/")) && EXTENSOES.has(extname(rel)));
  if (!permitido || /(^|\/)(dist|target|pkg|node_modules)\//.test(rel))
    throw new Error("ficheiro não permitido: " + pedido);
  const todas = linhasDe(alvo);
  const inicio = Math.max(1, Math.trunc(de) || 1);
  const fim = Math.min(
    todas.length,
    inicio - 1 + Math.min(500, Math.max(1, Math.trunc(linhas) || 200)),
  );
  const corpo = todas
    .slice(inicio - 1, fim)
    .map((l, i) => `${inicio + i}\t${l}`)
    .join("\n");
  return `${rel} (linhas ${inicio}-${fim} de ${todas.length})\n${corpo}`;
}

// o comentário do topo de cada jogo.js diz o que ele mostra
function resumo(pastaRel) {
  const f = join(raiz, pastaRel, "jogo.js");
  if (!existsSync(f)) return null;
  const comentario = [];
  for (const l of linhasDe(f)) {
    if (!l.startsWith("//")) break;
    comentario.push(l.replace(/^\/\/\s?/, ""));
  }
  return `${pastaRel}/jogo.js (${linhasDe(f).length} linhas)\n  ${comentario.join("\n  ")}`;
}

function exemplos() {
  return ["modelos", "exemplos"]
    .flatMap((p) =>
      readdirSync(join(raiz, p))
        .sort()
        .map((n) => resumo(`${p}/${n}`)),
    )
    .filter(Boolean)
    .join("\n\n");
}

function pastaAbsoluta(pasta) {
  if (typeof pasta !== "string" || !isAbsolute(pasta))
    throw new Error("«pasta» tem de ser um caminho absoluto");
  return resolve(pasta);
}

function motorMjs(args) {
  try {
    return execFileSync(process.execPath, [MOTOR_MJS, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 60000,
    }).trim();
  } catch (e) {
    throw new Error(String(e.stderr || e.message).trim());
  }
}

function novo({ pasta, tipo, estilo, nome, id, audio3d, vida }) {
  const alvo = pastaAbsoluta(pasta);
  if (tipo !== "2d" && tipo !== "3d") throw new Error("«tipo» tem de ser 2d ou 3d");
  if (!Object.hasOwn(ESTILOS, estilo ?? ""))
    throw new Error("«estilo» tem de ser um de: " + Object.keys(ESTILOS).join(", "));
  // o modelo escreveria por cima de index.html e de jogo.js
  if (existsSync(alvo) && (!statSync(alvo).isDirectory() || readdirSync(alvo).length)) {
    throw new Error(
      "a pasta já tem ficheiros: escolhe uma pasta nova ou vazia (para um jogo que já existe usa motor_atualizar)",
    );
  }
  if (id && !/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/i.test(id))
    throw new Error("«id» inválido, ex: pt.exemplo.meujogo");
  const args = ["novo", alvo, "--estilo", estilo];
  if (tipo === "3d") args.push("--3d");
  if (nome) args.push("--nome", String(nome));
  if (id) args.push("--id", id);
  if (audio3d) args.push("--audio3d");
  if (vida) args.push("--vida");
  motorMjs(args);
  return `Jogo ${tipo.toUpperCase()} criado em ${alvo}\nEscreve em jogo.js. O motor não está na pasta, e não a cries: o jogo usa o da Oficina.\nPróximo: oficina_jogar com projeto="${alvo}" e, para um .exe, oficina_compilar.`;
}

function atualizar({ pasta, audio3d, vida }) {
  const alvo = pastaAbsoluta(pasta);
  const indice = join(alvo, "motor", "index.js");
  // num jogo com cópia, motor_atualizar apaga <pasta>/motor: só em jogos deste motor
  const copiaDeste = existsSync(indice) && readFileSync(indice, "utf8").includes("criarJogo");
  const daOficina = !existsSync(join(alvo, "motor")) && usaMotorDaOficina(alvo);
  if (!existsSync(join(alvo, "app.json")) || !(copiaDeste || daOficina))
    throw new Error("não é um jogo deste motor (faltam app.json e motor.json): " + alvo);
  return motorMjs([
    "atualizar",
    alvo,
    ...(audio3d ? ["--audio3d"] : []),
    ...(vida ? ["--vida"] : []),
  ]);
}

// Blender: corre código Python do utilizador no Blender local, como o appbuilder corre as apps dele.
function respostaBlender(rel, png) {
  const partes = [{ type: "text", text: resumoBlender(rel) }];
  if (rel.previa && existsSync(png))
    partes.push({
      type: "image",
      mimeType: "image/png",
      data: readFileSync(png).toString("base64"),
    });
  return { partes, erro: !rel.ok };
}

function blenderModelo({ script, ficheiro, saida, vistas, quadro, previa = true }) {
  if (typeof saida !== "string" || !isAbsolute(saida) || !/\.glb$/i.test(saida))
    throw new Error("«saida» tem de ser um caminho absoluto que acabe em .glb");
  if (!script && !ficheiro)
    throw new Error("falta o «script» (código Python) ou o «ficheiro» (.py)");
  const pasta = mkdtempSync(join(tmpdir(), "motor-bl-"));
  try {
    let py = ficheiro;
    if (script) {
      py = join(pasta, "modelo.py");
      writeFileSync(py, String(script), "utf8");
    } else if (!isAbsolute(py) || !/\.py$/i.test(py) || !existsSync(py))
      throw new Error("«ficheiro» tem de ser um .py que exista, com caminho absoluto");
    const png = join(pasta, "previa.png");
    const rel = executarBlender({
      script: py,
      saida: resolve(saida),
      previa: previa ? png : undefined,
      vistas,
      quadro,
    });
    return respostaBlender(rel, png);
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
}

function blenderValidar({ ficheiro, vistas, quadro }) {
  if (
    typeof ficheiro !== "string" ||
    !isAbsolute(ficheiro) ||
    !/\.(glb|gltf)$/i.test(ficheiro) ||
    !existsSync(ficheiro)
  )
    throw new Error("«ficheiro» tem de ser um .glb ou .gltf que exista, com caminho absoluto");
  const pasta = mkdtempSync(join(tmpdir(), "motor-bl-"));
  try {
    const png = join(pasta, "previa.png");
    const rel = executarBlender({ importar: resolve(ficheiro), previa: png, vistas, quadro });
    return respostaBlender(rel, png);
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
}

function blenderConverter({ ficheiro, saida, quadro }) {
  if (
    typeof ficheiro !== "string" ||
    !isAbsolute(ficheiro) ||
    !/\.(glb|gltf|fbx|obj|stl|ply|dae|usd|usdc|usda)$/i.test(ficheiro) ||
    !existsSync(ficheiro)
  ) {
    throw new Error(
      "«ficheiro» tem de existir, com caminho absoluto, e ser glb, gltf, fbx, obj, stl, ply, dae ou usd",
    );
  }
  if (typeof saida !== "string" || !isAbsolute(saida) || !/\.glb$/i.test(saida))
    throw new Error("«saida» tem de ser um caminho absoluto que acabe em .glb");
  const pasta = mkdtempSync(join(tmpdir(), "motor-bl-"));
  try {
    const png = join(pasta, "previa.png");
    const rel = executarBlender({
      importar: resolve(ficheiro),
      saida: resolve(saida),
      previa: png,
      quadro,
    });
    return respostaBlender(rel, png);
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
}

// Biblioteca VIDA: o mesmo vida.wasm dos jogos, carregado só quando alguém a usa.
let nucleoVida = null;
const vida = () =>
  (nucleoVida ??= criarVidaJa(readFileSync(join(raiz, "motor", "vida", "vida.wasm"))));
const curto = (v) =>
  JSON.stringify(v, (_, x) =>
    typeof x === "number" && !Number.isInteger(x) ? +x.toPrecision(5) : x,
  );
const linhasJson = (o) =>
  Object.entries(o)
    .map(([k, v]) => `${k}: ${curto(v)}`)
    .join("\n");

function vidaConhecimento({ tema = "leis", procurar, lei, args = {} }) {
  const v = vida();
  if (tema === "modelos") {
    if (!lei)
      return "Modelos (dá o nome em «lei» e os valores em «args»): logistico(N,r,K) allee(N,r,K,A) lotkaVolterra(N,P,r,a,e,m) rosenzweigMacArthur(N,P,r,K,a,h,e,m) competicao(N,P,r1,r2,K1,K2,a12,a21) sir(S,I,R,b,g) zombies(S,Z,b,k) vampiros(H,V,r,K,a,c,m) ilhas(p,c,e). Todos aceitam «tempo».";
    const r = v.modelo(lei, args);
    const n = r.serie.length;
    return `${r.equacao}\n[tempo, valores...]\n${r.serie
      .filter((_, i) => i % Math.ceil(n / 20) === 0)
      .map(curto)
      .join("\n")}\nfim: ${curto(r.fim)}`;
  }
  if (lei) return curto(v.lei(lei, args));
  if (tema === "estudos") return linhasJson(v.estudos(procurar));
  if (tema !== "leis") {
    if (!["arvores", "rochas", "climas", "biomas", "comidas"].includes(tema))
      throw new Error("«tema» desconhecido: " + tema);
    return linhasJson(v[tema]());
  }
  const l = v.leis(procurar);
  if (!Object.keys(l).length) return "Nenhuma lei com essas palavras. Sem «procurar» vês todas.";
  // sem pesquisa, só o índice: a ficha completa de todas é grande
  return procurar
    ? linhasJson(l)
    : "id (argumentos): nome. Usa «procurar» para a fórmula e a fonte.\n" +
        Object.entries(l)
          .map(([k, f]) => `${f.area} | ${k}(${f.argumentos.join(", ")}): ${f.nome}`)
          .join("\n");
}
function vidaEspecie({ especie, bioma, ficha }) {
  const v = vida();
  if (especie || ficha) return linhasJson(v.especie(ficha ?? especie));
  return v
    .especies({ bioma })
    .map(
      (e) =>
        `${e.id}: ${e.nome}, ${e.massa} kg, ${e.nivelTrofico}${e.fantastico ? ", FICÇÃO" : ""} (${e.biomas.join(", ")})`,
    )
    .join("\n");
}
function opcoesMundo({ semente = "1", clima, geologia = {}, mana, especies }, maximo) {
  if ((geologia.casas ?? 0) > maximo) throw new Error(`«casas» vai até ${maximo} nesta ferramenta`);
  return {
    semente,
    ...(clima ? { clima } : {}),
    geologia: { casas: Math.min(48, maximo), celula: 500, ...geologia },
    ...(mana === undefined ? {} : { mana }),
    ...(especies ? { especies } : {}),
  };
}
function vidaMundo(a) {
  const m = vida().mundo(opcoesMundo(a, 96));
  try {
    const biomas = Object.keys(m.resumo.biomas);
    const quem = vida()
      .especies()
      .filter((e) => e.biomas.some((b) => biomas.includes(b)) && (!e.fantastico || a.mana > 0))
      .map((e) => e.id);
    return `${linhasJson(m.resumo)}\npodemViverAqui: ${quem.join(", ")}`;
  } finally {
    m.libertar();
  }
}
function vidaSimular(a) {
  const anos = a.anos ?? 10;
  if (!(anos >= 1 && anos <= 30)) throw new Error("«anos» vai de 1 a 30");
  const m = vida().mundo({
    ...opcoesMundo({ geologia: { casas: 32 }, ...a }, 48),
    especies: a.especies ?? "auto",
  });
  try {
    m.passo(Math.round(anos * 365));
    const r = m.avaliar();
    const e = m.estado();
    return [
      `Ao fim de ${anos} anos persistem ${r.persistem} de ${r.total}, em ${e.terraKm2} km².`,
      ...r.avisos.map((x) => "aviso: " + (typeof x === "string" ? x : curto(x))),
      ...r.especies.map(
        (x, i) =>
          `${x.id}: ${x.estado}; início ${curto(x.inicio)}, fim ${curto(x.fim)}, mínimo ${curto(x.minimo)}, máximo ${curto(x.maximo)}; mortes ${curto(e.especies[i].mortos)}`,
      ),
    ].join("\n");
  } finally {
    m.libertar();
  }
}

const ACOES = {
  vida_conhecimento: vidaConhecimento,
  vida_especie: vidaEspecie,
  vida_mundo: vidaMundo,
  vida_simular: vidaSimular,
  blender_converter: blenderConverter,
  blender_modelo: blenderModelo,
  blender_validar: blenderValidar,
  motor_guia: guia,
  motor_exemplos: exemplos,
  motor_pesquisar: pesquisar,
  motor_ler: ler,
  motor_novo: novo,
  motor_atualizar: atualizar,
};

const enviar = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");

createInterface({ input: process.stdin }).on("line", (linha) => {
  let m;
  try {
    m = JSON.parse(linha);
  } catch {
    return;
  }
  if (m?.id === undefined) return; // notificações
  if (m.method === "initialize") {
    enviar({
      id: m.id,
      result: {
        protocolVersion: m.params?.protocolVersion ?? "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "gameengine", version: "0.1.0" },
        instructions:
          "Motor de jogos 2D/3D da Oficina (JavaScript + WebGL2, física em Rust). Para fazer um jogo, chama primeiro motor_guia.\n\n" +
          FLUXO,
      },
    });
  } else if (m.method === "tools/list") {
    enviar({ id: m.id, result: { tools: FERRAMENTAS } });
  } else if (m.method === "tools/call") {
    try {
      const acao = Object.hasOwn(ACOES, m.params?.name) ? ACOES[m.params.name] : null;
      if (!acao) throw new Error("ferramenta desconhecida: " + m.params?.name);
      const r = acao(m.params.arguments ?? {});
      if (typeof r === "string")
        enviar({ id: m.id, result: { content: [{ type: "text", text: r }] } });
      else enviar({ id: m.id, result: { isError: r.erro === true, content: r.partes } });
    } catch (e) {
      enviar({
        id: m.id,
        result: { isError: true, content: [{ type: "text", text: "erro: " + e.message }] },
      });
    }
  } else if (m.method === "ping") enviar({ id: m.id, result: {} });
  else enviar({ id: m.id, error: { code: -32601, message: "método desconhecido: " + m.method } });
});
