// Auditoria completa end-to-end da Oficina (Windows / 2D + correções do motor):
//   1. Luz 2D, sombras dinâmicas, mapas de normais, recorte de sprites, camadas Z, semLuz, alfa (verificado píxel a píxel)
//   2. Física 2D completa: Mapa2D, CorpoFixo2D, CorpoDinamico2D (caixa/bola/cápsula, ressalto, impulso, teletransporte),
//      CorpoAnimado2D + Animador 2D, Personagem2D (plataformas + vista de cima), Area2D (entrou/saiu), Camara2D + HUD + opacidade 0
//   3. Editor real no Chrome: abrir cena 2D, Inspetor (textarea Mapa2D), clicar, arrastar, redimensionar, rodar, setas,
//      Ctrl+Z/Ctrl+Y, isolar (I), Definições do projeto 2D, F5/F8
//   4. Fugas de memória (5 voltas), medir, esperar longo (#35 > 15 s), exportação HTML autónoma
//
//   node testes/auditoria-completa-2d.mjs [pasta-para-fotos] [pasta-do-projeto-fixa]
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync, inflateSync } from "node:zlib";

const pastaFotos = process.argv[2] || null;
const pastaFixa = process.argv[3] || null;
if (pastaFotos) mkdirSync(pastaFotos, { recursive: true });

const obra = pastaFixa ? null : mkdtempSync(join(tmpdir(), "oficina-auditoria-2d-"));
const casa = pastaFixa ? join(pastaFixa, ".casa") : join(obra, "casa");
mkdirSync(casa, { recursive: true });
process.env.OFICINA_CASA = casa;

const { Filho } = await import("../programa/nucleo/filho.mjs");
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");

const mcp = new Filho(
  "oficina",
  join(dirname(fileURLToPath(import.meta.url)), "..", "programa", "nucleo", "mcp.mjs"),
);

let certo = 0;
let mal = 0;
const falhas = [];
const ve = (nome, ok, detalhe = "") => {
  ok ? certo++ : mal++;
  const txt = typeof detalhe === "string" ? detalhe : JSON.stringify(detalhe);
  if (!ok) falhas.push({ nome, detalhe: txt.slice(0, 800) });
  console.log((ok ? "  certo  " : "FALHOU   ") + nome + (ok ? "" : "  " + txt.slice(0, 500)));
};
const textoDe = (r) =>
  (r.content ?? [])
    .filter((c) => c.type === "text")
    .map((c) => c.text)
    .join("\n");
const guardarFoto = (nome, buf) => {
  if (pastaFotos && buf) writeFileSync(join(pastaFotos, nome), buf);
};

// ---------- codificador/descodificador PNG simples (RGBA 8-bit, zero dependências) ----------
const crcTabela = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTabela[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function blocoPng(tipo, dados) {
  const b = Buffer.alloc(12 + dados.length);
  b.writeUInt32BE(dados.length, 0);
  b.write(tipo, 4, 4, "ascii");
  dados.copy(b, 8);
  b.writeUInt32BE(crc32(b.subarray(4, 8 + dados.length)), 8 + dados.length);
  return b;
}
function fazerPng(l, a, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(l, 0);
  ihdr.writeUInt32BE(a, 4);
  ihdr[8] = 8; // 8-bit
  ihdr[9] = 6; // RGBA
  const bruto = Buffer.alloc(a * (1 + l * 4));
  for (let y = 0; y < a; y++) {
    bruto[y * (1 + l * 4)] = 0;
    rgba.copy(bruto, y * (1 + l * 4) + 1, y * l * 4, (y + 1) * l * 4);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    blocoPng("IHDR", ihdr),
    blocoPng("IDAT", deflateSync(bruto)),
    blocoPng("IEND", Buffer.alloc(0)),
  ]);
}
function abrirPng(b) {
  let i = 8;
  let l = 0;
  let a = 0;
  let canais = 4;
  const partes = [];
  while (i < b.length) {
    const n = b.readUInt32BE(i);
    const t = b.toString("latin1", i + 4, i + 8);
    const d = b.subarray(i + 8, i + 8 + n);
    if (t === "IHDR") {
      l = d.readUInt32BE(0);
      a = d.readUInt32BE(4);
      canais = { 2: 3, 6: 4 }[d[9]];
    }
    if (t === "IDAT") partes.push(d);
    i += 12 + n;
  }
  const s = inflateSync(Buffer.concat(partes));
  const passo = l * canais;
  const p = Buffer.alloc(passo * a);
  for (let y = 0; y < a; y++) {
    const filtro = s[y * (passo + 1)];
    for (let x = 0; x < passo; x++) {
      const e = x >= canais ? p[y * passo + x - canais] : 0;
      const c = y ? p[(y - 1) * passo + x] : 0;
      const ec = y && x >= canais ? p[(y - 1) * passo + x - canais] : 0;
      const k = e + c - ec;
      const [pe, pc, pec] = [Math.abs(k - e), Math.abs(k - c), Math.abs(k - ec)];
      p[y * passo + x] =
        s[y * (passo + 1) + 1 + x] +
        [0, e, c, (e + c) >> 1, pe <= pc && pe <= pec ? e : pc <= pec ? c : ec][filtro];
    }
  }
  return { l, a, p, canais };
}
/** Média RGB de uma caixa centrada em coordenadas do mundo (com câmara centrada em 0,0 e altura H). */
function rgbNoMundo(png, wx, wy, camH = 12, camX = 0, camY = 0, raioPx = 6) {
  const aspeto = png.l / png.a;
  const meiaH = camH / 2;
  const meiaL = meiaH * aspeto;
  const cx = Math.round((((wx - camX) / meiaL + 1) * 0.5) * png.l);
  const cy = Math.round(((1 - (wy - camY) / meiaH) * 0.5) * png.a);
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let dy = -raioPx; dy <= raioPx; dy++) {
    for (let dx = -raioPx; dx <= raioPx; dx++) {
      const x = Math.max(0, Math.min(png.l - 1, cx + dx));
      const y = Math.max(0, Math.min(png.a - 1, cy + dy));
      const i = (y * png.l + x) * png.canais;
      r += png.p[i];
      g += png.p[i + 1];
      b += png.p[i + 2];
      n++;
    }
  }
  return { r: r / n, g: g / n, b: b / n, lum: (0.299 * r + 0.587 * g + 0.114 * b) / n };
}

const projeto = pastaFixa ? join(pastaFixa, "MiniJogo2D") : join(obra, "MiniJogo2D");
let sv = null;
let svHtml = null;

try {
  console.log("\n=== 1. Criar minijogo 2D e gerar texturas + mapa de normais ===");
  const criado = await mcp.chamar("oficina_criar", {
    nome: "MiniJogo 2D Auditoria",
    tipo: "jogo2d",
    pasta: projeto,
  });
  ve("projeto jogo2d criado", !criado.isError, textoDe(criado));

  // Gera folha 64x32 (esquerda vermelho vivo, direita ciano vivo) + disco branco 64x64 + normal map hemisférico 64x64
  mkdirSync(join(projeto, "recursos"), { recursive: true });
  {
    const folha = Buffer.alloc(64 * 32 * 4);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 64; x++) {
        const i = (y * 64 + x) * 4;
        if (x < 32) {
          folha[i] = 240; folha[i + 1] = 40; folha[i + 2] = 40; folha[i + 3] = 255;
        } else {
          folha[i] = 30; folha[i + 1] = 230; folha[i + 2] = 240; folha[i + 3] = 255;
        }
      }
    }
    writeFileSync(join(projeto, "recursos", "folha.png"), fazerPng(64, 32, folha));

    const disco = Buffer.alloc(64 * 64 * 4);
    const normais = Buffer.alloc(64 * 64 * 4);
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        const nx = (x + 0.5) / 32 - 1;
        const ny = 1 - (y + 0.5) / 32;
        const r2 = nx * nx + ny * ny;
        const i = (y * 64 + x) * 4;
        if (r2 <= 1) {
          const nz = Math.sqrt(Math.max(0, 1 - r2));
          disco[i] = 230; disco[i + 1] = 230; disco[i + 2] = 235; disco[i + 3] = 255;
          normais[i] = Math.round((nx * 0.5 + 0.5) * 255);
          normais[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
          normais[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
          normais[i + 3] = 255;
        } else {
          disco[i + 3] = 0;
          normais[i] = 128; normais[i + 1] = 128; normais[i + 2] = 255; normais[i + 3] = 255;
        }
      }
    }
    writeFileSync(join(projeto, "recursos", "esfera.png"), fazerPng(64, 64, disco));
    writeFileSync(join(projeto, "recursos", "esfera_normais.png"), fazerPng(64, 64, normais));
  }

  // ---------- CENA 1: Estúdio de Luz 2D, Sombras Dinâmicas, Normais, Sprites e Camadas ----------
  console.log("\n=== 2. Auditoria de Luz 2D, Sombras, Mapas de Normais, Sprites e Camadas ===");
  writeFileSync(
    join(projeto, "cenas", "luz2d.cena.json"),
    JSON.stringify(
      {
        formato: 1,
        raiz: {
          tipo: "No2D",
          nome: "EstudioLuz",
          filhos: [
            {
              tipo: "Camara2D",
              nome: "Camara",
              props: { altura: 12, fundo: "#05060a", ambiente: "#101218" },
            },
            {
              tipo: "Forma2D",
              nome: "FundoBranco",
              props: { pos: [0, 0], tamanho: [22, 13], cor: "#ffffff", camada: -5 },
            },
            {
              tipo: "Luz2D",
              nome: "LuzPrincipal",
              props: { pos: [-4, 0], cor: "#ffeedd", intensidade: 2.2, raio: 15, altura: 1.2, sombra: true },
            },
            {
              tipo: "Forma2D",
              nome: "ParedeSombra",
              props: { pos: [0, 0], tamanho: [1.0, 4.0], cor: "#223044", sombra: true, camada: 1 },
            },
            // Esfera com mapa de normais em (-4, 3.2): vamos testar luz à esquerda (-7, 3.2) e depois à direita (-1, 3.2)
            {
              tipo: "Sprite2D",
              nome: "EsferaNormal",
              props: {
                pos: [-4, 3.2],
                tamanho: [2.6, 2.6],
                textura: "recursos/esfera.png",
                normais: "recursos/esfera_normais.png",
                camada: 2,
              },
            },
            // Recorte quadro 0 (vermelho) em (-7.5, -3.5) e quadro 1 (ciano) em (-5.0, -3.5), semLuz para cor pura
            {
              tipo: "Sprite2D",
              nome: "QuadroVermelho",
              props: {
                pos: [-7.5, -3.5],
                tamanho: [1.6, 1.6],
                textura: "recursos/folha.png",
                quadro: [0, 0, 32, 32],
                semLuz: true,
                pixelado: true,
                camada: 3,
              },
            },
            {
              tipo: "Sprite2D",
              nome: "QuadroCiano",
              props: {
                pos: [-5.0, -3.5],
                tamanho: [1.6, 1.6],
                textura: "recursos/folha.png",
                quadro: [32, 0, 32, 32],
                semLuz: true,
                pixelado: true,
                camada: 3,
              },
            },
            // Camadas Z: magenta em camada 1, verde em camada 5 na mesma posição (6.5, -3.5)
            {
              tipo: "Forma2D",
              nome: "CamadaTras",
              props: { pos: [6.5, -3.5], tamanho: [2.0, 2.0], cor: "#ff00ff", semLuz: true, camada: 1 },
            },
            {
              tipo: "Forma2D",
              nome: "CamadaFrente",
              props: { pos: [6.5, -3.5], tamanho: [2.0, 2.0], cor: "#00ff44", semLuz: true, camada: 5 },
            },
            // Sprite semLuz dentro da sombra (3.5, 0) tem de continuar brilhante!
            {
              tipo: "Forma2D",
              nome: "BrilhoNaSombra",
              props: { pos: [5.5, 0], forma: "circulo", tamanho: [1.2, 1.2], cor: "#ffee00", semLuz: true, camada: 4 },
            },
          ],
        },
      },
      null,
      2,
    ),
  );

  const jogLuz = await mcp.chamar("oficina_jogar", {
    projeto,
    cena: "cenas/luz2d.cena.json",
    passos: [
      { esperar: 300 },
      { foto: true },
      // Mover luz para a esquerda da EsferaNormal (-7, 3.2) -> lado esquerdo da esfera mais claro que o direito
      { js: "(() => { const l = __arvore.cena.obter('LuzPrincipal'); l.pos = [-7, 3.2]; return true; })()" },
      { esperar: 250 },
      { foto: true },
      // Mover luz para a direita da EsferaNormal (-1, 3.2) -> lado direito da esfera mais claro que o esquerdo
      { js: "(() => { const l = __arvore.cena.obter('LuzPrincipal'); l.pos = [-1, 3.2]; return true; })()" },
      { esperar: 250 },
      { foto: true },
      // Desligar a luz (visivel = false) -> cena fica escura (só ambiente)
      { js: "(() => { const l = __arvore.cena.obter('LuzPrincipal'); l.visivel = false; return true; })()" },
      { esperar: 250 },
    ],
  });
  const luzTxt = textoDe(jogLuz);
  ve("cena luz2d correu com 0 erros", !jogLuz.isError && luzTxt.includes("Consola: 0 erros."), luzTxt);
  const imgsLuz = (jogLuz.content ?? []).filter((c) => c.type === "image").map((c) => Buffer.from(c.data, "base64"));
  ve("cena luz2d devolveu 4 capturas", imgsLuz.length === 4, imgsLuz.length);

  if (imgsLuz.length === 4) {
    guardarFoto("01-luz2d-sombras.png", imgsLuz[0]);
    guardarFoto("02-luz2d-normal-esq.png", imgsLuz[1]);
    guardarFoto("03-luz2d-normal-dir.png", imgsLuz[2]);
    guardarFoto("04-luz2d-apagada.png", imgsLuz[3]);

    const p0 = abrirPng(imgsLuz[0]);
    const iluminado = rgbNoMundo(p0, -2.0, 0);
    const sombra = rgbNoMundo(p0, 2.5, 0);
    const foraSombra = rgbNoMundo(p0, 0.5, 3.5);
    const qVerm = rgbNoMundo(p0, -7.5, -3.5);
    const qCiano = rgbNoMundo(p0, -5.0, -3.5);
    const zFrente = rgbNoMundo(p0, 6.5, -3.5);
    const brilhoSombra = rgbNoMundo(p0, 5.5, 0);

    ve("Luz 2D ilumina o lado virado para a luz (lum > 140)", iluminado.lum > 140, iluminado);
    ve("Sombra dinâmica 2D escurece atrás do oclusor (lum < 50)", sombra.lum < 50, sombra);
    ve("Fora do cone de sombra volta a estar iluminado (> sombra + 35)", foraSombra.lum > sombra.lum + 35, { foraSombra, sombra });
    ve("Sprite2D quadro [0,0,32,32] desenha vermelho puro", qVerm.r > 180 && qVerm.g < 70 && qVerm.b < 70, qVerm);
    ve("Sprite2D quadro [32,0,32,32] desenha ciano puro", qCiano.r < 70 && qCiano.g > 170 && qCiano.b > 170, qCiano);
    ve("Camada Z: camada 5 (verde) fica à frente da camada 1 (magenta)", zFrente.g > 180 && zFrente.r < 70, zFrente);
    ve("semLuz: true brilha mesmo dentro da sombra", brilhoSombra.r > 190 && brilhoSombra.g > 180, brilhoSombra);

    const pEsq = abrirPng(imgsLuz[1]);
    const esfEsq1 = rgbNoMundo(pEsq, -4.8, 3.2);
    const esfDir1 = rgbNoMundo(pEsq, -3.2, 3.2);
    ve("Mapa de normais 2D: luz à esquerda ilumina mais o lado esquerdo", esfEsq1.lum > esfDir1.lum + 25, { esfEsq1, esfDir1 });

    const pDir = abrirPng(imgsLuz[2]);
    const esfEsq2 = rgbNoMundo(pDir, -4.8, 3.2);
    const esfDir2 = rgbNoMundo(pDir, -3.2, 3.2);
    ve("Mapa de normais 2D: luz à direita ilumina mais o lado direito", esfDir2.lum > esfEsq2.lum + 25, { esfEsq2, esfDir2 });

    const pApag = abrirPng(imgsLuz[3]);
    const apagado = rgbNoMundo(pApag, -2.0, 0);
    ve("Luz2D.visivel = false apaga a iluminação (lum < 35)", apagado.lum < 35, apagado);
  }

  // ---------- CENA 2: Minijogo 2D completo de Física, Plataformas, Animador, Sinais e HUD ----------
  console.log("\n=== 3. Auditoria de Física 2D completa, Animador 2D, Sinais e HUD ===");
  writeFileSync(
    join(projeto, "guioes", "zona_teste.js"),
    `// zona_teste.js: conta entradas e saídas na Area2D e regista em arvore.valores.
import { Guiao } from "../motor/cena/index.js";

export default class ZonaTeste extends Guiao {
  pronto() {
    this.arvore.valores.entradas = 0;
    this.arvore.valores.saidas = 0;
    this.arvore.valores.pontos = 0;
    this.arvore.valores.vida = 80;
    this.no.sinal("entrou").ligar((quem) => {
      if (quem?.nome !== "Jogador") return;
      this.arvore.valores.entradas += 1;
      this.arvore.valores.pontos += 10;
    });
    this.no.sinal("saiu").ligar((quem) => {
      if (quem?.nome !== "Jogador") return;
      this.arvore.valores.saidas += 1;
    });
  }
}
`,
  );

  writeFileSync(
    join(projeto, "cenas", "principal.cena.json"),
    JSON.stringify(
      {
        formato: 1,
        raiz: {
          tipo: "No2D",
          nome: "Arena2D",
          filhos: [
            {
              tipo: "Camara2D",
              nome: "Camara",
              props: { altura: 13, seguir: "../Jogador", suavizar: 10, fundo: "#0c1222", ambiente: "#5c6884" },
            },
            {
              tipo: "Mapa2D",
              nome: "Mapa",
              props: {
                pos: [-10, -5],
                tamanho: 1,
                cor: "#3c4b66",
                solido: "#=",
                sombra: "#=",
                linhas: [
                  "########################",
                  "#......................#",
                  "#......................#",
                  "#.......====...........#",
                  "#......................#",
                  "#......................#",
                  "#......................#",
                  "#......................#",
                  "#....P.................#",
                  "########################",
                ].join("\n"),
              },
            },
            {
              tipo: "Personagem2D",
              nome: "Jogador",
              props: { pos: [-5, -3], velocidade: 7, salto: 13, gravidade: 25 },
              filhos: [
                { tipo: "Forma2D", nome: "Corpo", props: { tamanho: [0.7, 1.3], cor: "#38bdf8", camada: 3 } },
                { tipo: "Luz2D", nome: "Lanterna", props: { cor: "#bae6fd", intensidade: 1.4, raio: 8, altura: 2 } },
              ],
            },
            {
              tipo: "Area2D",
              nome: "ZonaPonto",
              props: { pos: [-2.2, -3.2], tamanho: [1.5, 1.6] },
              guiao: { ficheiro: "guioes/zona_teste.js" },
              filhos: [
                { tipo: "Forma2D", nome: "Marca", props: { tamanho: [1.5, 1.6], cor: "#22c55e", alfa: 0.45, semLuz: true, camada: 1 } },
              ],
            },
            {
              tipo: "CorpoDinamico2D",
              nome: "BolaQuica",
              props: { pos: [3, 1], forma: "bola", raio: 0.5, ressalto: 0.85, densidade: 1 },
              filhos: [
                { tipo: "Forma2D", nome: "Visual", props: { forma: "circulo", tamanho: [1, 1], cor: "#f97316", camada: 2 } },
              ],
            },
            {
              tipo: "CorpoDinamico2D",
              nome: "CapsulaReta",
              props: { pos: [5, 1], forma: "capsula", raio: 0.35, altura: 1.2, travarRotacao: true },
              filhos: [
                { tipo: "Forma2D", nome: "Visual", props: { tamanho: [0.7, 1.2], cor: "#a855f7", camada: 2 } },
              ],
            },
            {
              tipo: "CorpoAnimado2D",
              nome: "PlataformaMovel",
              props: { pos: [1, -2.5], tamanho: [3, 0.5] },
              filhos: [
                { tipo: "Forma2D", nome: "Visual", props: { tamanho: [3, 0.5], cor: "#eab308", sombra: true, camada: 2 } },
              ],
            },
            {
              tipo: "Animador",
              nome: "AnimPlataforma",
              props: {
                inicial: "vaivem",
                passo: "fisica",
                animacoes: {
                  vaivem: {
                    duracao: 1.6,
                    ciclo: "vaivem",
                    pistas: [
                      {
                        no: "../PlataformaMovel",
                        prop: "pos",
                        chaves: [
                          { t: 0, v: [1, -1.8], c: "suave" },
                          { t: 1.6, v: [1, 1.2] },
                        ],
                      },
                    ],
                  },
                },
              },
            },
            {
              tipo: "Ecra",
              nome: "Hud",
              filhos: [
                {
                  tipo: "Painel",
                  nome: "Topo",
                  props: { canto: "cima-esquerda", desvio: [16, 16], medida: [210, 72] },
                  filhos: [
                    { tipo: "Texto", nome: "Pontos", props: { texto: "Pontos: {}", vemDe: "pontos", canto: "cima-esquerda", desvio: [10, 8] } },
                    { tipo: "Barra", nome: "Vida", props: { vemDe: "vida", maximoDaBarra: 100, canto: "baixo-esquerda", desvio: [10, 10], medida: [180, 16] } },
                  ],
                },
                {
                  tipo: "Painel",
                  nome: "PainelZero",
                  props: { opacidade: 0, medida: [80, 40] },
                },
              ],
            },
          ],
        },
      },
      null,
      2,
    ),
  );

  // Cena 3: Vista de cima (masmorra sem gravidade)
  writeFileSync(
    join(projeto, "cenas", "masmorra.cena.json"),
    JSON.stringify(
      {
        formato: 1,
        raiz: {
          tipo: "No2D",
          nome: "Masmorra",
          filhos: [
            { tipo: "Camara2D", nome: "Camara", props: { altura: 10, fundo: "#12101a", ambiente: "#605a78" } },
            {
              tipo: "Personagem2D",
              nome: "Heroi",
              props: { pos: [0, 0], vistaDeCima: true, velocidade: 6 },
              filhos: [
                { tipo: "Forma2D", nome: "Corpo", props: { forma: "circulo", tamanho: [0.9, 0.9], cor: "#34d399", camada: 2 } },
                { tipo: "Luz2D", nome: "Tocha", props: { cor: "#ffaa44", intensidade: 1.5, raio: 6 } },
              ],
            },
            { tipo: "CorpoFixo2D", nome: "ParedeNorte", props: { pos: [0, 2.5], tamanho: [8, 0.8] }, filhos: [{ tipo: "Forma2D", nome: "Muro", props: { tamanho: [8, 0.8], cor: "#64748b", sombra: true } }] },
          ],
        },
      },
      null,
      2,
    ),
  );

  const verif = await mcp.chamar("oficina_verificar", { projeto });
  ve("oficina_verificar 0 problemas em todas as 3 cenas 2D", !verif.isError && /0 erros|sem problemas|tudo certo|nada/i.test(textoDe(verif)), textoDe(verif));

  const cod = await mcp.chamar("oficina_codigo", { projeto });
  ve("oficina_codigo 0 avisos no minijogo 2D", !cod.isError && textoDe(cod).includes("Nada a dizer"), textoDe(cod));

  const jogArena = await mcp.chamar("oficina_jogar", {
    projeto,
    passos: [
      { esperar: 400 },
      { js: "JSON.stringify({ x: __arvore.cena.obter('Jogador').x, y: __arvore.cena.obter('Jogador').y, noChao: __arvore.cena.obter('Jogador').noChao, platY: __arvore.cena.obter('PlataformaMovel').y, marcas: __arvore.cena.obter('Mapa').marcas('P'), op0: getComputedStyle(__arvore.cena.obter('Hud/PainelZero').el).opacity })" },
      // Anda para a direita atravessando ZonaPonto (entra e sai!)
      { tecla: "KeyD", ms: 900 },
      { foto: true },
      { js: "JSON.stringify({ x: __arvore.cena.obter('Jogador').x, entradas: __arvore.valores.entradas, saidas: __arvore.valores.saidas, pontos: __arvore.valores.pontos, camX: __motor.render.camara.x, hudTxt: __arvore.cena.obter('Hud/Topo/Pontos').el.textContent })" },
      // Salta com Space (recua 150 ms para espaço aberto antes de saltar)
      { tecla: "KeyA", ms: 250 },
      { tecla: "Space", ms: 140 },
      { esperar: 180 },
      { js: "JSON.stringify({ ySalto: __arvore.cena.obter('Jogador').y, noChaoSalto: __arvore.cena.obter('Jogador').noChao })" },
      { esperar: 700 },
      // Testa impulso + teletransporte + travarRotacao + plataforma animada
      { js: "(() => { const b = __arvore.cena.obter('BolaQuica'); b.empurrar(0, 8); const c = __arvore.cena.obter('CapsulaReta'); const plat = __arvore.cena.obter('PlataformaMovel'); return JSON.stringify({ platYDepois: plat.y, capsRot: c.rot, bolaVy: b.velocidade[1] }); })()" },
      { js: "(() => { const b = __arvore.cena.obter('BolaQuica'); b.teleportar(8, 2, 0); return JSON.stringify({ x: b.x, y: b.y }); })()" },
      // Anda contra a parede esquerda do Mapa2D para provar colisão sólida
      { tecla: "KeyA", ms: 2200 },
      { js: "JSON.stringify({ xParede: __arvore.cena.obter('Jogador').x })" },
    ],
  });
  const arenaTxt = textoDe(jogArena);
  ve("minijogo Arena2D correu com 0 erros", !jogArena.isError && arenaTxt.includes("Consola: 0 erros."), arenaTxt);
  const imgsArena = (jogArena.content ?? []).filter((c) => c.type === "image").map((c) => Buffer.from(c.data, "base64"));
  if (imgsArena[0]) guardarFoto("05-arena2d-jogo.png", imgsArena[0]);
  if (imgsArena[1]) guardarFoto("06-arena2d-final.png", imgsArena[1]);

  const extrairJson = (padrao) => {
    const m = arenaTxt.match(padrao);
    if (!m) return null;
    try {
      return JSON.parse(JSON.parse(m[1]));
    } catch {
      return null;
    }
  };
  const jIni = extrairJson(/op0.*= ("\{.*?\}")/);
  const jDir = extrairJson(/hudTxt.*= ("\{.*?\}")/);
  const jSalto = extrairJson(/noChaoSalto.*= ("\{.*?\}")/);
  const jDin = extrairJson(/bolaVy.*= ("\{.*?\}")/);
  const jTele = extrairJson(/teleportar\(8, 2, 0\).*= ("\{.*?\}")/);
  const jPar = extrairJson(/xParede.*= ("\{.*?\}")/);

  ve("Personagem2D aterrou no Mapa2D (noChao=true)", jIni?.noChao === true, jIni);
  ve("Mapa2D.marcas('P') devolveu coordenadas no mundo", Array.isArray(jIni?.marcas) && jIni.marcas.length === 1, jIni?.marcas);
  ve("Bug #37 em cena real: PainelZero tem opacity '0'", jIni?.op0 === "0", jIni);
  ve("Area2D disparou entrou E saiu ao atravessar", jDir?.entradas >= 1 && jDir?.saidas >= 1 && jDir?.pontos >= 10, jDir);
  ve("HUD Texto atualizou pontos vindos do sinal Area2D", /10/.test(jDir?.hudTxt ?? ""), jDir);
  ve("Camara2D seguiu o Personagem2D para a direita", jDir && jDir.camX > -4.5, jDir);
  ve("Personagem2D saltou com Space (y subiu > 1.2 m)", jSalto && jIni && jSalto.ySalto > jIni.y + 1.2, { jIni, jSalto });
  ve("Animador + CorpoAnimado2D moveu a plataforma em Y", jDin && jIni && Math.abs(jDin.platYDepois - jIni.platY) > 0.2, { jIni, jDin });
  ve("CorpoDinamico2D.travarRotacao manteve rot ≈ 0", jDin && Math.abs(jDin.capsRot) < 1, jDin);
  ve("CorpoDinamico2D.empurrar(0, 8) deu velocidade positiva em Y", jDin && jDin.bolaVy > 1, jDin);
  ve("CorpoDinamico2D.teleportar(8, 2) moveu o corpo", jTele && Math.abs(jTele.x - 8) < 0.1 && Math.abs(jTele.y - 2) < 0.1, jTele);
  ve("Mapa2D bloqueou Personagem2D na parede esquerda (x > -9.2)", jPar && jPar.xParede > -9.2 && jPar.xParede < -7.5, jPar);

  // Testa cena 3: Vista de cima (sem gravidade)
  const jogTop = await mcp.chamar("oficina_jogar", {
    projeto,
    cena: "cenas/masmorra.cena.json",
    passos: [
      { esperar: 300 },
      { js: "JSON.stringify({ y0: __arvore.cena.obter('Heroi').y })" },
      { tecla: "KeyW", ms: 600 },
      { js: "JSON.stringify({ y1: __arvore.cena.obter('Heroi').y })" },
    ],
  });
  const topTxt = textoDe(jogTop);
  const y0m = topTxt.match(/y0.*= ("\{.*?\}")/);
  const y1m = topTxt.match(/y1.*= ("\{.*?\}")/);
  const y0 = y0m ? JSON.parse(JSON.parse(y0m[1])).y0 : NaN;
  const y1 = y1m ? JSON.parse(JSON.parse(y1m[1])).y1 : NaN;
  ve("Personagem2D vistaDeCima: 0 erros, não cai com gravidade e pára na parede norte", !jogTop.isError && topTxt.includes("Consola: 0 erros.") && Math.abs(y0) < 0.05 && y1 > 1.2 && y1 < 2.2, { y0, y1, topTxt });

  // ---------- PARTE 4: Editor real da Oficina aberto no Chrome ----------
  console.log("\n=== 4. Auditoria do Editor real da Oficina numa cena 2D ===");
  sv = await criarServidor({ porta: 0 });
  const projInfo = sv.API.juntar({ pasta: projeto });
  const pag = await abrir(`${sv.url}#${projInfo.id}`, { largura: 1360, altura: 820, quadros: true });
  try {
    const abriu = await pag.ate("!!document.querySelector('.arvore .item')", 20000);
    ve("Editor abriu projeto 2D e carregou árvore de nós", !!abriu);
    await pausa(800);
    const temVista2d = await pag.ate(
      "document.body.classList.contains('vista-jogo-2d')",
      15000,
      /\/vista\//,
    );
    ve("Editor ativou automaticamente a vista 2D de jogo", !!temVista2d);
    await pausa(400);
    guardarFoto("07-editor-2d.png", await pag.imagem());

    // Barra de estado mostra sprites
    const statusTxt = await pag.avaliar("document.querySelector('.numeros-bt')?.textContent ?? ''");
    ve("Barra de estado do editor mostra contagem de sprites", /sprites/i.test(statusTxt), statusTxt);

    // Escolher Mapa na árvore -> Inspetor mostra textarea para Mapa2D.linhas
    await pag.avaliar(`(() => {
      const item = [...document.querySelectorAll('.arvore .item')].find(e => e.textContent.trim().startsWith('Mapa'));
      item?.click();
    })()`);
    await pausa(300);
    const temTextarea = await pag.avaliar("!!document.querySelector('.inspetor textarea, textarea.campo')");
    ve("Inspetor mostra textarea multilinha para Mapa2D.linhas", !!temTextarea);

    // Escolher BolaQuica na árvore -> usar seta direita (nudge +0.1) -> Ctrl+Z desfaz!
    await pag.avaliar(`(() => {
      const item = [...document.querySelectorAll('.arvore .item')].find(e => e.textContent.trim().startsWith('BolaQuica'));
      item?.click();
    })()`);
    await pausa(300);
    const xAntes = await pag.em(/\/vista\//, "window.vista ? __vistaPos ?? null : null").catch(() => null);
    // Focar no canvas da vista 2D e carregar ArrowRight
    const retVista = await pag.avaliar(`(() => {
      const r = document.querySelector('iframe.vista, .palco iframe').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await pag.rato("mover", retVista.x, retVista.y);
    await pag.rato("descer", retVista.x, retVista.y);
    await pag.rato("subir", retVista.x, retVista.y);
    await pausa(150);
    // Re-seleciona BolaQuica para garantir que está escolhida e aplica seta + tecla I (isolar)
    await pag.avaliar(`(() => {
      const item = [...document.querySelectorAll('.arvore .item')].find(e => e.textContent.trim().startsWith('BolaQuica'));
      item?.click();
    })()`);
    await pausa(200);
    await pag.em(/\/vista\//, "document.querySelector('canvas[tabindex]')?.focus()");
    await pag.tecla("ArrowRight");
    await pausa(300);
    const xDepoisSeta = await pag.avaliar(`(() => {
      const campos = [...document.querySelectorAll('.inspetor input.campo, input.campo')];
      return campos.map(c => c.value).slice(0, 6);
    })()`);
    ve("Seta direita na vista 2D moveu BolaQuica (+0.1 em X: 3 -> 3.1)", xDepoisSeta.includes("3.1"), xDepoisSeta);

    // Ctrl+Z desfaz para 3
    await pag.pedir("Input.dispatchKeyEvent", { type: "keyDown", key: "z", code: "KeyZ", modifiers: 2, windowsVirtualKeyCode: 90 });
    await pag.pedir("Input.dispatchKeyEvent", { type: "keyUp", key: "z", code: "KeyZ", modifiers: 2, windowsVirtualKeyCode: 90 });
    await pausa(300);
    const xDesfeito = await pag.avaliar(`(() => [...document.querySelectorAll('input.campo')].map(c => c.value).slice(0, 6))()`);
    ve("Ctrl+Z desfez o movimento na vista 2D (3.1 -> 3)", xDesfeito.includes("3") && !xDesfeito.includes("3.1"), xDesfeito);

    // Abrir Definições do projeto -> confirmar que NÃO mostra física "real" (só 3D)
    await pag.avaliar(`(() => {
      const bt = [...document.querySelectorAll('button')].find(b => /Projeto/i.test(b.textContent));
      bt?.click();
    })()`);
    await pausa(200);
    await pag.avaliar(`(() => {
      const bt = [...document.querySelectorAll('.menu button, [role=menuitem]')].find(b => /Definições/i.test(b.textContent));
      bt?.click();
    })()`);
    await pausa(300);
    const opcoesFisica = await pag.avaliar(`(() => {
      const dlg = document.querySelector('dialog:modal');
      return dlg ? [...dlg.querySelectorAll('option')].map(o => o.value + ':' + o.textContent) : [];
    })()`);
    ve(
      "Definições do projeto 2D oferece física 2D e NÃO oferece física real 3D",
      opcoesFisica.some((o) => o.startsWith("jogo:")) && !opcoesFisica.some((o) => o.startsWith("real:")),
      opcoesFisica,
    );
    await pag.tecla("Escape");
    await pausa(200);

    // F5 joga o jogo 2D dentro do editor, F8 pára!
    await pag.tecla("F5");
    const correuNoEditor = await pag.ate("window.__motor?.modo === '2d' && window.__motor?.tempo > 0.2", 20000, /\/p\//);
    ve("F5 correu o jogo 2D dentro do editor", !!correuNoEditor);
    await pag.tecla("F8");
    await pausa(400);

    const errosEd = pag.consola.filter((c) => c.tipo === "erro" && !/favicon/.test(c.texto));
    ve("Consola do editor 2D com 0 erros", errosEd.length === 0, errosEd);
  } finally {
    await pag.fechar();
  }

  // ---------- PARTE 5: Medição, Fugas de Memória (5 voltas), Esperar Longo (#35) e Exportação HTML ----------
  console.log("\n=== 5. Auditoria de Fugas de Memória, Esperar Longo (#35) e Exportação HTML ===");
  const fugas = await mcp.chamar("oficina_verificar", { projeto, medir: true, fugas: 5 });
  const fugasTxt = textoDe(fugas);
  ve(
    "oficina_verificar (medir + fugas: 5) no jogo 2D passou sem fugas e sem 'undefined'",
    !fugas.isError && fugasTxt.includes("SEM FUGAS") && !fugasTxt.includes("undefined"),
    fugasTxt,
  );

  // Bug #35: esperar > 15000 ms (16500 ms) deve correr > 16 s de jogo sem congelar
  const tIni = Date.now();
  const jogLongo = await mcp.chamar("oficina_jogar", {
    projeto,
    cena: "cenas/masmorra.cena.json",
    passos: [
      { esperar: 16500 },
      { js: "window.__motor.tempo" },
    ],
  });
  const dtLongo = Date.now() - tIni;
  const longoTxt = textoDe(jogLongo);
  const mTempo = longoTxt.match(/window\.__motor\.tempo = (\d+(?:\.\d+)?)/);
  const tempoJogo = mTempo ? +mTempo[1] : 0;
  ve(
    "Bug #35: esperar: 16500 (> 15 s) correu > 15.5 s reais sem congelar",
    !jogLongo.isError && longoTxt.includes("Consola: 0 erros.") && dtLongo >= 16000 && tempoJogo >= 15.5,
    { dtLongo, tempoJogo, longoTxt },
  );

  // Exportação HTML autónoma + abrir num servidor HTTP limpo sem a Oficina!
  const expHtml = await mcp.chamar("oficina_exportar_html", { projeto });
  const expTxt = textoDe(expHtml);
  const pastaHtml = join(projeto, "dist", "html");
  ve("oficina_exportar_html do jogo 2D criou pasta dist/html", !expHtml.isError && existsSync(join(pastaHtml, "index.html")), expTxt);

  if (existsSync(join(pastaHtml, "index.html"))) {
    const TIPOS = {
      ".html": "text/html; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".mjs": "text/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".json": "application/json; charset=utf-8",
      ".wasm": "application/wasm",
      ".png": "image/png",
    };
    svHtml = createServer((req, res) => {
      const u = new URL(req.url, "http://x").pathname;
      const rel = u === "/" ? "index.html" : u.replace(/^\/+/, "");
      const f = join(pastaHtml, rel);
      if (!existsSync(f)) {
        res.writeHead(404);
        return res.end("404");
      }
      res.writeHead(200, { "Content-Type": TIPOS[extname(f)] ?? "application/octet-stream" });
      res.end(readFileSync(f));
    });
    await new Promise((r) => svHtml.listen(0, "127.0.0.1", r));
    const portaHtml = svHtml.address().port;
    const pagHtml = await abrir(`http://127.0.0.1:${portaHtml}/`, { largura: 1280, altura: 720 });
    try {
      const okHtml = await pagHtml.ate("window.__motor?.modo === '2d' && window.__motor?.tempo > 0.4", 20000);
      guardarFoto("08-exportado-html-2d.png", await pagHtml.imagem());
      const errsHtml = pagHtml.consola.filter((c) => c.tipo === "erro" && !/favicon/.test(c.texto));
      ve("Jogo 2D exportado para HTML corre sozinho (sem Oficina) com 0 erros", !!okHtml && errsHtml.length === 0, errsHtml);
    } finally {
      await pagHtml.fechar();
    }
  }
} finally {
  svHtml?.close();
  sv?.parar();
  fechar();
  mcp.fechar();
  if (obra) rmSync(obra, { recursive: true, force: true });
}

console.log(`\n========================================`);
console.log(`AUDITORIA COMPLETA: ${certo} certos, ${mal} falhados`);
if (falhas.length) {
  console.log("Falhas:");
  for (const f of falhas) console.log(`  - ${f.nome}: ${f.detalhe}`);
}
process.exitCode = mal ? 1 : 0;
