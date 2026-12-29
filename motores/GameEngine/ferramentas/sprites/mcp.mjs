#!/usr/bin/env node
// Servidor MCP (stdio) da ferramenta de sprites. Sem dependências.
//   claude mcp add motor-sprites -- node <caminho>/ferramentas/sprites/mcp.mjs
import { readFileSync, statSync } from "node:fs";
import { createInterface } from "node:readline";
import { gerarFolha, informacao } from "./gerar.mjs";

const FERRAMENTAS = [
  {
    name: "sprites_info",
    description:
      "Lê um modelo 3D (.glb/.gltf) e diz que animações tem, o tamanho e o número de vértices e ossos. Usa antes de sprites_gerar.",
    inputSchema: {
      type: "object",
      properties: { modelo: { type: "string", description: "Caminho absoluto do modelo" } },
      required: ["modelo"],
    },
  },
  {
    name: "sprites_gerar",
    description:
      "Transforma um modelo 3D numa folha de sprites 2D (PNG + JSON, e mapa de normais opcional) para o motor GameEngine. Devolve a imagem para conferires.",
    inputSchema: {
      type: "object",
      properties: {
        modelo: { type: "string", description: "Caminho absoluto do .glb/.gltf" },
        saida: { type: "string", description: "Caminho absoluto de saída, sem extensão" },
        tamanho: { type: "integer", description: "Altura de cada quadro em píxeis (padrão 128)" },
        direcoes: {
          type: "array",
          items: { type: "number" },
          description: "Graus: 0 direita, 90 de costas, 180 esquerda, 270 de frente (padrão [270])",
        },
        animacoes: {
          type: "array",
          description: "Padrão: todas",
          items: {
            type: "object",
            properties: {
              nome: { type: "string" },
              quadros: { type: "integer" },
              ciclo: { type: "boolean" },
            },
            required: ["nome"],
          },
        },
        fps: {
          type: "number",
          description: "Quadros por segundo quando não há `quadros` (padrão 12)",
        },
        elevacao: {
          type: "number",
          description: "Graus da câmara acima do horizonte (padrão 10; vista de cima 45 a 60)",
        },
        normais: {
          type: "boolean",
          description: "Gravar também o mapa de normais (luzes 2D dinâmicas)",
        },
        luz: {
          type: "string",
          enum: ["plana", "cozida"],
          description: "plana = só cores (padrão com normais)",
        },
        sombra: { type: "boolean" },
        pixelArt: { type: "boolean" },
        rodarModelo: { type: "number", description: "Graus a somar se o modelo não olhar para +Z" },
      },
      required: ["modelo", "saida"],
    },
  },
];

async function chamar(nome, args) {
  if (nome === "sprites_info")
    return [{ type: "text", text: JSON.stringify(await informacao(args.modelo)) }];
  if (nome === "sprites_gerar") {
    const r = await gerarFolha(args);
    const partes = [
      {
        type: "text",
        text: JSON.stringify({ ficheiros: r.ficheiros, folha: r.folha, dados: r.dados }),
      },
    ];
    if (statSync(r.ficheiros.imagem).size < 700000) {
      partes.push({
        type: "image",
        mimeType: "image/png",
        data: readFileSync(r.ficheiros.imagem).toString("base64"),
      });
    }
    return partes;
  }
  throw new Error("ferramenta desconhecida: " + nome);
}

const enviar = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");

createInterface({ input: process.stdin }).on("line", async (linha) => {
  let m;
  try {
    m = JSON.parse(linha);
  } catch {
    return;
  }
  if (m.id === undefined) return; // notificações
  if (m.method === "initialize") {
    enviar({
      id: m.id,
      result: {
        protocolVersion: m.params?.protocolVersion ?? "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "motor-sprites", version: "0.1.0" },
      },
    });
  } else if (m.method === "tools/list") {
    enviar({ id: m.id, result: { tools: FERRAMENTAS } });
  } else if (m.method === "tools/call") {
    try {
      enviar({
        id: m.id,
        result: { content: await chamar(m.params.name, m.params.arguments ?? {}) },
      });
    } catch (e) {
      enviar({
        id: m.id,
        result: { isError: true, content: [{ type: "text", text: "erro: " + e.message }] },
      });
    }
  } else if (m.method === "ping") enviar({ id: m.id, result: {} });
  else enviar({ id: m.id, error: { code: -32601, message: "método desconhecido: " + m.method } });
});
