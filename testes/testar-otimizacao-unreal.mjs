// Prova integrada de otimização 3D e visual estilo Unreal Engine:
//   1. MultiMalha (estilo Godot MultiMesh): buffers GPU compactos, blocos, frustum culling, API manual e 0 fugas
//   2. Relva GPU por chunks: 20 000 tufos, vento, reação ao jogador, LOD automático (baixa/normal/alta) e 0 fugas
//   3. Visual estilo Unreal: GTAO, Karis 13-tap Bloom, SkyAtmosphere físico (dia vs pôr-do-sol), presets do Ambiente
//   4. Diagnóstico 3D em verificar.mjs e contabilização em Medidor (medir.js)
// Uso: node testes/testar-otimizacao-unreal.mjs
import http from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { verificarProjeto } from "../programa/nucleo/verificar.mjs";
import * as P from "../programa/nucleo/projetos.mjs";
import { TIPOS, GRUPOS_DE_TIPOS } from "../motores/GameEngine/motor/cena/cenas.js";
import { ESTILOS_AMBIENTE } from "../motores/GameEngine/motor/cena/ambiente.js";
import { fazerGlb } from "../programa/nucleo/glb.mjs";

const { abrir } = await import("../programa/nucleo/ver.mjs");
const MOTOR = fileURLToPath(new URL("../motores/GameEngine/", import.meta.url));
const ROBO = fileURLToPath(new URL("../motores/GameEngine/exemplos/blender/robo.glb", import.meta.url));
const CAPTURA_DIR = process.env.CAPTURA_DIR || "";

/** Constrói um .glb mínimo com 2 nós (pai em [0,0,0] e filho deslocado em [0,4,0]) para testar hierarquia. */
function criarGlbHierarquia() {
  const pos = new Float32Array([-0.8, -0.8, 0, 0.8, -0.8, 0, 0.8, 0.8, 0, -0.8, 0.8, 0]);
  const norm = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const idx = new Uint16Array([0, 1, 2, 0, 2, 3]);
  const bin = Buffer.concat([Buffer.from(pos.buffer), Buffer.from(norm.buffer), Buffer.from(idx.buffer)]);
  const json = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      { name: "Pai", children: [1] },
      { name: "FilhoAlto", mesh: 0, translation: [0, 4, 0] },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }],
    materials: [
      {
        name: "Branco",
        pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 1 },
        doubleSided: true,
        extensions: { KHR_materials_unlit: {} },
      },
    ],
    extensionsUsed: ["KHR_materials_unlit"],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 4, type: "VEC3" },
      { bufferView: 1, componentType: 5126, count: 4, type: "VEC3" },
      { bufferView: 2, componentType: 5123, count: 6, type: "SCALAR" },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: pos.byteLength },
      { buffer: 0, byteOffset: pos.byteLength, byteLength: norm.byteLength },
      { buffer: 0, byteOffset: pos.byteLength + norm.byteLength, byteLength: idx.byteLength },
    ],
    buffers: [{ byteLength: bin.length }],
  };
  return fazerGlb(json, bin);
}
const GLB_HIERARQUIA = criarGlbHierarquia();

let certos = 0;
let falhados = 0;

/**
 * Regista o resultado de uma verificação.
 * @param {string} nome
 * @param {boolean} passou
 * @param {unknown} [visto]
 */
function verifica(nome, passou, visto) {
  if (passou) certos++;
  else falhados++;
  console.log(passou ? `  certo  ${nome}` : `FALHOU   ${nome}  ${JSON.stringify(visto)}`);
}

const TIPOS_MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".glb": "model/gltf-binary",
  ".png": "image/png",
};

const PAGINA = `<!doctype html><meta charset="utf-8">
<style>html,body,canvas{margin:0;width:100%;height:100%;overflow:hidden;background:#000}</style>
<canvas id="c" width="640" height="360"></canvas>
<script>
window.__erros = [];
addEventListener("error", (e) => window.__erros.push(e.message));
addEventListener("unhandledrejection", (e) => window.__erros.push(String(e.reason)));
</script>`;

console.log("\n1. Registo de tipos e diagnóstico estático 3D (verificar.mjs)");
verifica("TIPOS regista MultiMalha e Relva", TIPOS.has("MultiMalha") && TIPOS.has("Relva"));
verifica(
  "GRUPOS_DE_TIPOS inclui MultiMalha e Relva em «O que se vê»",
  GRUPOS_DE_TIPOS["O que se vê"].includes("MultiMalha") && GRUPOS_DE_TIPOS["O que se vê"].includes("Relva"),
);
verifica(
  "ESTILOS_AMBIENTE inclui presets realistas e estilizados",
  ["cinematico", "dia_sol", "por_do_sol", "nevoeiro", "noite_neon", "estilizado", "ghibli"].every(
    (k) => !!ESTILOS_AMBIENTE[k],
  ),
);

const dirTemp = mkdtempSync(join(tmpdir(), "oficina-otim-"));
try {
  const projLimpo = join(dirTemp, "limpo");
  mkdirSync(join(projLimpo, "cenas"), { recursive: true });
  writeFileSync(join(projLimpo, "app.json"), JSON.stringify({ name: "Limpo3D", id: "pt.teste.limpo3d" }));
  writeFileSync(join(projLimpo, "projeto.json"), JSON.stringify({ nome: "Limpo3D", cenaPrincipal: "cenas/principal.cena.json" }));
  writeFileSync(
    join(projLimpo, "cenas/principal.cena.json"),
    JSON.stringify({
      raiz: {
        nome: "Mundo",
        tipo: "No3D",
        filhos: [
          { nome: "Sol", tipo: "Sol", props: { rot: [-45, 35, 0] } },
          { nome: "Ambiente", tipo: "Ambiente", props: { estilo: "cinematico", qualidade: "auto" } },
          { nome: "Camara", tipo: "Camara", props: { pos: [0, 4, 10] } },
          { nome: "Terreno", tipo: "Terreno", props: { tamanho: 60, divisoes: 40 } },
          { nome: "Relva", tipo: "Relva", props: { quantas: 15000, estilo: "laminas", verAte: 55 } },
          { nome: "Pedras", tipo: "MultiMalha", props: { oque: "esfera", quantas: 600, verAte: 80 } },
        ],
      },
    }),
  );
  const resLimpo = await verificarProjeto(P.achar(projLimpo));
  verifica("cena 3D otimizada (Relva + MultiMalha + estilo cinematico) passa com 0 erros, 0 avisos, 0 otimizacao", resLimpo.ok && resLimpo.erros.length === 0 && resLimpo.avisos.length === 0 && resLimpo.otimizacao.length === 0, resLimpo);

  const projPesado = join(dirTemp, "pesado");
  mkdirSync(join(projPesado, "cenas"), { recursive: true });
  mkdirSync(join(projPesado, "recursos"), { recursive: true });
  writeFileSync(join(projPesado, "app.json"), JSON.stringify({ name: "Pesado3D", id: "pt.teste.pesado3d" }));
  writeFileSync(join(projPesado, "recursos/robo.glb"), readFileSync(ROBO));
  writeFileSync(join(projPesado, "projeto.json"), JSON.stringify({ nome: "Pesado3D", cenaPrincipal: "cenas/principal.cena.json" }));
  const filhosPesados = [
    { nome: "Ambiente", tipo: "Ambiente", props: { qualidade: "ultra" } },
    { nome: "ErvaAntiga", tipo: "Dispersao", props: { oque: "erva", quantas: 1200 } },
    { nome: "RelvaSombra", tipo: "Relva", props: { quantas: 8000, sombra: true } },
    { nome: "Foco1", tipo: "LuzFoco", props: { sombra: true } },
    { nome: "Foco2", tipo: "LuzFoco", props: { sombra: true } },
    { nome: "Foco3", tipo: "LuzFoco", props: { sombra: true } },
    { nome: "Foco4", tipo: "LuzFoco", props: { sombra: true } },
    { nome: "Foco5", tipo: "LuzFoco", props: { sombra: true } },
  ];
  for (let i = 0; i < 14; i++) {
    filhosPesados.push({ nome: `Robo${i}`, tipo: "Modelo", props: { ficheiro: "recursos/robo.glb" } });
  }
  for (let i = 0; i < 7; i++) {
    filhosPesados.push({ nome: `Ponto${i}`, tipo: "LuzPonto" });
  }
  writeFileSync(join(projPesado, "cenas/principal.cena.json"), JSON.stringify({ raiz: { nome: "Mundo", tipo: "No3D", filhos: filhosPesados } }));
  const resPesado = await verificarProjeto(P.achar(projPesado));
  const textosOtim = resPesado.otimizacao.map((o) => o.mensagem).join("\n");
  verifica("verificarProjeto deteta Modelos repetidos e sugere MultiMalha/Dispersao", /MultiMalha/.test(textosOtim), textosOtim);
  verifica("verificarProjeto deteta Dispersao de erva e sugere nó Relva", /troca pelo nó Relva/.test(textosOtim), textosOtim);
  verifica("verificarProjeto deteta Relva com sombra ligada", /Relva com sombra ligada/.test(textosOtim), textosOtim);
  verifica("verificarProjeto deteta excesso de LuzFoco com sombra e excesso de luzes", /LuzFoco com sombra/.test(textosOtim) && /luzes dinâmicas/.test(textosOtim), textosOtim);
  verifica("verificarProjeto sugere «auto» quando Ambiente está fixo em «ultra»", /«auto»/.test(textosOtim), textosOtim);

  const servidor = http.createServer((req, res) => {
    const url = (req.url || "/").split("?")[0];
    if (url === "/" || url === "/index.html") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(PAGINA);
    }
    if (url === "/f/hierarquia.glb") {
      res.writeHead(200, { "Content-Type": "model/gltf-binary" });
      return res.end(GLB_HIERARQUIA);
    }
    if (url === "/f/robo.glb") {
      res.writeHead(200, { "Content-Type": "model/gltf-binary" });
      return res.end(readFileSync(ROBO));
    }
    const caminho = join(MOTOR, url.replace(/^\/+/, ""));
    if (!existsSync(caminho)) {
      res.writeHead(404);
      return res.end("404");
    }
    res.writeHead(200, { "Content-Type": TIPOS_MIME[extname(caminho)] || "application/octet-stream" });
    res.end(readFileSync(caminho));
  });
  await new Promise((r) => servidor.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${servidor.address().port}`;

  const pagina = await abrir(baseUrl + "/", { largura: 640, altura: 360 });
  await pagina.avaliar(`(async () => {
    const [{ criarJogo }, cena, { Desenho3D }] = await Promise.all([
      import("/motor/core/jogo.js"),
      import("/motor/cena/index.js"),
      import("/motor/r3d/desenho3d.js"),
    ]);
    window.__M = { ...cena, criarJogo, Desenho3D };
  })()`);
  const correr = (fn) => pagina.avaliar(`(${fn.toString()})()`);

  try {
    console.log("\n2. MultiMalha GPU (blocos, frustum culling, API manual e limpeza)");
    const resMulti = await correr(async () => {
      const { Desenho3D } = window.__M;
      const canvas = document.getElementById("c");
      const R = new Desenho3D(canvas);
      R.qualidade = "normal";
      R.fundo = "#000000";
      R.sol = { direcao: [-0.3, -1, -0.4], cor: "#ffffff", intensidade: 1.2, sombra: false, area: 30, centro: null };
      R.camara.pos = [0, 8, 26];
      R.camara.alvo = [0, 0, 0];

      const mat = R.material({ cor: "#ffffff", semLuz: true });
      const mm = R.multiMalha(R.malha.caixa(0.6, 0.6, 0.6), mat, { capacidade: 2000, verAte: 80 });
      for (let i = 0; i < 2000; i++) {
        const gx = ((i % 50) - 25) * 1.6;
        const gz = (Math.floor(i / 50) - 20) * 1.6;
        mm.definir(i, { pos: [gx, 0, gz], escala: 0.6, cor: "#33bb66" });
      }
      mm.particionar(16, 42);
      R.comecar(0);
      R.apresentar(1 / 60);
      const chamadasFrente = mm.ultimasChamadas;
      const instFrente = mm.ultimasInstancias;
      const lotesCpu = R._ordem.length;

      R.camara.pos = [0, 8, 48];
      R.camara.alvo = [0, 8, 80];
      R.comecar(0.05);
      R.apresentar(1 / 60);
      const chamadasTras = mm.ultimasChamadas;
      const instTras = mm.ultimasInstancias;

      const antesSemUso = R.libertarSemUso();
      R.camara.pos = [0, 0, 5];
      R.camara.alvo = [0, 0, 0];
      mm.remover();

      const mmManual = R.multiMalha(R.malha.caixa(2, 2, 2), mat, { capacidade: 2 });
      mmManual.definir(0, { pos: [0, 0, 0], escala: 1.5, cor: "#ff2222" });
      mmManual.definir(1, { pos: [0, 0, 0.5], escala: 1.5, cor: "#22ff22" });
      mmManual.esconder(1);
      mmManual.enviar();
      R.comecar(0.1);
      R.apresentar(1 / 60);
      const px = new Uint8Array(4);
      R.gl.readPixels(320, 180, 1, 1, R.gl.RGBA, R.gl.UNSIGNED_BYTE, px);

      // Mover instância manual para longe (x=50) e confirmar que a esfera de frustum é recalculada + malha.usos válido
      const usosValido = mmManual.malha.usos === undefined || Number.isFinite(mmManual.malha.usos);
      mmManual.definir(0, { pos: [50, 0, 0], escala: 1.5, cor: "#ff2222" });
      mmManual.enviar();
      R.camara.pos = [50, 0, 5];
      R.camara.alvo = [50, 0, 0];
      R.comecar(0.12);
      R.apresentar(1 / 60);
      const pxMovido = new Uint8Array(4);
      R.gl.readPixels(320, 180, 1, 1, R.gl.RGBA, R.gl.UNSIGNED_BYTE, pxMovido);

      const buffersAntes = R.estatisticas.buffers;
      mmManual.remover();
      const buffersDepois = R.estatisticas.buffers;
      const erros = window.__erros.splice(0);
      return {
        chamadasFrente,
        instFrente,
        lotesCpu,
        chamadasTras,
        instTras,
        antesSemUso,
        pixelManual: [...px],
        pixelMovido: [...pxMovido],
        usosValido,
        buffersLiberados: buffersAntes - buffersDepois,
        erros,
      };
    });
    verifica("MultiMalha desenha 2000 cópias em poucos blocos sem criar Lotes/Objetos JS", resMulti.instFrente > 500 && resMulti.chamadasFrente > 0 && resMulti.chamadasFrente <= 30 && resMulti.lotesCpu === 0, resMulti);
    verifica("Frustum culling de blocos corta instâncias atrás da câmara", resMulti.chamadasTras === 0 && resMulti.instTras === 0, resMulti);
    verifica("libertarSemUso não destrói malha/material de MultiMalha ativa", resMulti.antesSemUso.malhas === 0, resMulti.antesSemUso);
    verifica("API manual definir() + esconder() desenha a instância vermelha no ecrã", resMulti.pixelManual[0] > 200 && resMulti.pixelManual[1] < 40, resMulti.pixelManual);
    verifica("Mover instância manual para x=50 atualiza a esfera de frustum e mantém malha.usos sem NaN", resMulti.usosValido && resMulti.pixelMovido[0] > 200 && resMulti.pixelMovido[1] < 40, { usosValido: resMulti.usosValido, pixelMovido: resMulti.pixelMovido });
    verifica("MultiMalha.remover() devolve buffers GPU sem erros", resMulti.buffersLiberados >= 2 && resMulti.erros.length === 0, resMulti);

    console.log("\n3. Relva GPU por chunks, vento, reação ao jogador, LOD mobile e Medidor");
    const resRelva = await correr(async () => {
      const { criarJogo, ArvoreDeCenas, Medidor, No3D, Terreno, Sol, Camara, Ambiente, Relva, Personagem, MultiMalha } = window.__M;
      const canvas = document.getElementById("c");
      const jogo = await criarJogo({ canvas, modo: "3d", fisica: false });
      const arvore = new ArvoreDeCenas(jogo);
      const raiz = new No3D("Mundo");
      raiz.juntar(new Sol("Sol", { rot: [-40, 30, 0], intensidade: 1.2 }));
      const amb = new Ambiente("Ambiente", { qualidade: "alta", estilo: "dia_sol" });
      raiz.juntar(amb);
      raiz.juntar(new Camara("Camara", { pos: [0, 2.2, 8], olharPara: [0, 0.5, 0] }));
      const relva = new Relva("Relva", {
        quantas: 20000,
        area: 48,
        altura: 0.65,
        largura: 0.12,
        verAte: 55,
        tamanhoBloco: 16,
        corBase: "#246622",
        corPonta: "#8ee642",
        chao: "qualquer",
      });
      raiz.juntar(relva);
      const pedras = new MultiMalha("Pedras", { oque: "esfera", quantas: 120, area: 30, escalas: [0.3, 0.7] });
      raiz.juntar(pedras);
      const jogador = new Personagem("Jogador", { pos: [0, 0.9, 2] });
      raiz.juntar(jogador);
      arvore.mudarCena(raiz);
      arvore.arrumar();
      await jogo.render.pronto();

      jogo.render.camara.pos = [0, 2.0, 7];
      jogo.render.camara.alvo = [0, 0.35, 0];
      const quadro = (t) => {
        arvore.desenhar(1 / 60, 1);
        jogo.render.comecar(t);
        jogo.render.apresentar(1 / 60);
      };
      quadro(0);
      quadro(0.05);
      const pxRelva = new Uint8Array(4);
      jogo.render.gl.readPixels(320, 120, 1, 1, jogo.render.gl.RGBA, jogo.render.gl.UNSIGNED_BYTE, pxRelva);
      const altaStats = { ...relva.estatisticas, contagem: relva.contagem, pisar: [...relva._pisar[0]] };

      const medidor = new Medidor(arvore);
      medidor.ligar();
      quadro(0.1);
      const leitura = medidor.ler();
      medidor.desligar();
      const noRelvaMedido = leitura.porNo.find((n) => n.tipo === "Relva");
      const noMultiMedido = leitura.porNo.find((n) => n.tipo === "MultiMalha");

      jogo.render.qualidade = "normal";
      quadro(0.15);
      const normalStats = { ...relva.estatisticas };

      jogo.render.qualidade = "baixa";
      quadro(0.2);
      const baixaStats = { ...relva.estatisticas };

      const bufAntes = jogo.render.estatisticas.buffers;
      relva.libertar();
      pedras.libertar();
      arvore.arrumar();
      const bufDepois = jogo.render.estatisticas.buffers;
      arvore.fechar();
      const erros = window.__erros.splice(0);
      return {
        altaStats,
        normalStats,
        baixaStats,
        pxRelva: [...pxRelva],
        noRelvaMedido,
        noMultiMedido,
        buffersLiberados: bufAntes - bufDepois,
        erros,
      };
    });
    verifica("Relva gera 20 000 tufos e desenha em poucos blocos (chamadas <= 20)", resRelva.altaStats.contagem === 20000 && resRelva.altaStats.chamadas > 0 && resRelva.altaStats.chamadas <= 20, resRelva.altaStats);
    verifica("Relva desenha lâminas verdes visíveis no WebGL2", resRelva.pxRelva[1] > resRelva.pxRelva[0] && resRelva.pxRelva[1] > resRelva.pxRelva[2] && resRelva.pxRelva[1] > 40, resRelva.pxRelva);
    verifica("Relva deteta Personagem próximo para dobrar as lâminas (uPisar0)", resRelva.altaStats.pisar[3] > 0.5 && Math.abs(resRelva.altaStats.pisar[2] - 2) < 0.01, resRelva.altaStats.pisar);
    verifica("Qualidade baixa/normal reduz automaticamente a densidade da Relva (mobile)", resRelva.baixaStats.instancias < resRelva.normalStats.instancias && resRelva.normalStats.instancias < resRelva.altaStats.instancias, { alta: resRelva.altaStats.instancias, normal: resRelva.normalStats.instancias, baixa: resRelva.baixaStats.instancias });
    verifica("Medidor contabiliza Relva e MultiMalha em porNo com triângulos e chamadas", (resRelva.noRelvaMedido?.triangulos ?? 0) > 1000 && (resRelva.noMultiMedido?.triangulos ?? 0) > 100, { relva: resRelva.noRelvaMedido, multi: resRelva.noMultiMedido });
    verifica("Libertar Relva e MultiMalha devolve os buffers GPU sem erros", resRelva.buffersLiberados >= 4 && resRelva.erros.length === 0, resRelva);

    console.log("\n4. Visual estilo Unreal: GTAO, Karis Bloom, SkyAtmosphere físico e Presets");
    const resVisual = await correr(async () => {
      const { criarJogo, ArvoreDeCenas, No3D, Malha, Sol, Camara, Ambiente, Terreno, Relva, MultiMalha, ESTILOS_AMBIENTE } = window.__M;
      const canvas = document.getElementById("c");
      const jogo = await criarJogo({ canvas, modo: "3d", fisica: false });
      const R = jogo.render;
      const arvore = new ArvoreDeCenas(jogo);

      // 4A. Teste GTAO (canto interior mais escuro que superfície aberta)
      R.qualidade = "alta";
      R.sol = { direcao: [0, -1, 0], cor: "#ffffff", intensidade: 0.4, sombra: false, area: 20, centro: null };
      R.ambiente = { ceu: "#d8d8d8", chao: "#d8d8d8" };
      R.cinema = { ...R.cinema, oclusao: 2.0, halo: 0, vinheta: 0, exposicao: 1.0, tom: "agx", nitidez: 0, sombraContacto: 0 };
      const matBranco = R.material({ cor: "#cccccc", brilho: 0 });
      R.criar(R.malha.caixa(12, 0.2, 12), matBranco, { pos: [0, -0.1, 0], sombra: false });
      R.criar(R.malha.caixa(12, 5, 0.2), matBranco, { pos: [0, 2.5, -2.0], sombra: false });
      R.criar(R.malha.caixa(0.2, 5, 12), matBranco, { pos: [-2.0, 2.5, 0], sombra: false });
      R.camara.pos = [2.2, 2.2, 2.2];
      R.camara.alvo = [-1.85, 0.15, -1.85];
      await R.pronto();
      R.comecar(0);
      R.apresentar(1 / 60);
      const gl = R.gl;
      const lerPx = (x, y) => {
        const b = new Uint8Array(4);
        gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, b);
        return b[0] + b[1] + b[2];
      };
      const cantoComGtao = lerPx(320, 180);
      R.cinema.oclusao = 0;
      R.comecar(0.05);
      R.apresentar(1 / 60);
      const cantoSemGtao = lerPx(320, 180);

      // 4B. Teste Karis 13-tap Bloom
      R.limpar();
      R.fundo = "#000000";
      R.sol = { direcao: [0, -1, 0], cor: "#ffffff", intensidade: 0, sombra: false, area: 20, centro: null };
      R.ambiente = { ceu: "#000000", chao: "#000000" };
      R.cinema = { ...R.cinema, oclusao: 0, halo: 1.8, vinheta: 0, exposicao: 1.0, tom: "agx" };
      const matBrilha = R.material({ cor: "#ffaa44", emissivo: 8, semLuz: true });
      R.criar(R.malha.esfera(0.5), matBrilha, { pos: [0, 0, 0], sombra: false });
      R.camara.pos = [0, 0, 5];
      R.camara.alvo = [0, 0, 0];
      R.comecar(0.1);
      R.apresentar(1 / 60);
      const haloVizinho = lerPx(375, 180);
      R.cinema.halo = 0;
      R.comecar(0.15);
      R.apresentar(1 / 60);
      const semHaloVizinho = lerPx(375, 180);

      // 4C. Teste SkyAtmosphere físico (meio-dia azul vs pôr-do-sol quente) + todos os 7 presets
      R.limpar();
      const raiz = new No3D("Mundo");
      const solNo = new Sol("Sol", { rot: [-65, 20, 0], intensidade: 1.2 });
      const ambNo = new Ambiente("Ambiente", { estilo: "dia_sol" });
      const camNo = new Camara("Camara", { pos: [0, 2, 0], olharPara: [0, 6, -10] });
      raiz.juntar(solNo);
      raiz.juntar(ambNo);
      raiz.juntar(camNo);
      arvore.mudarCena(raiz);
      arvore.arrumar();
      await R.pronto();

      R.camara.pos = [0, 2, 0];
      R.camara.alvo = [0, 7, -10];
      arvore.desenhar(1 / 60, 1);
      R.comecar(0.2);
      R.apresentar(1 / 60);
      const ceuDia = new Uint8Array(4);
      gl.readPixels(320, 260, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, ceuDia);

      solNo.rot = [-4, 0, 0];
      ambNo.definir("estilo", "por_do_sol");
      arvore.arrumar();
      R.camara.pos = [0, 2, 0];
      R.camara.alvo = [0, 2.5, -10];
      arvore.desenhar(1 / 60, 1);
      R.comecar(0.25);
      R.apresentar(1 / 60);
      const ceuOcaso = new Uint8Array(4);
      gl.readPixels(320, 190, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, ceuOcaso);

      const presetsOk = {};
      for (const nome of Object.keys(ESTILOS_AMBIENTE)) {
        ambNo.definir("estilo", nome);
        arvore.arrumar();
        arvore.desenhar(1 / 60, 1);
        R.comecar(0.3);
        R.apresentar(1 / 60);
        presetsOk[nome] = {
          tom: R.cinema.tom,
          contacto: R.cinema.sombraContacto,
          fxaa: R.cinema.suavizar,
          nitidez: R.cinema.nitidez,
          glErro: gl.getError(),
        };
      }

      // Override manual tem prioridade sobre o preset
      ambNo.definir("estilo", "cinematico");
      ambNo.definir("halo", 1.75);
      arvore.arrumar();
      const overrideHalo = R.cinema.halo;

      // 4D. Cena vitrine para inspeção visual opcional (Terreno + 20k Relva + MultiMalha + Presets)
      const capturas = {};
      arvore.fechar();
      const arvCena = new ArvoreDeCenas(jogo);
      const cena = new No3D("Vitrine");
      const solV = new Sol("Sol", { rot: [-28, 35, 0], intensidade: 1.35, cor: "#fff1d6", area: 45, longe: 140 });
      const ambV = new Ambiente("Ambiente", { estilo: "cinematico" });
      cena.juntar(solV);
      cena.juntar(ambV);
      cena.juntar(new Camara("Camara", { pos: [0, 5.5, 16], olharPara: [0, 2.2, -10] }));
      cena.juntar(new Terreno("Terreno", { tamanho: 90, divisoes: 80, altura: 8, relevo: 24, semente: 7, ilha: false, ruido: 0.25 }));
      cena.juntar(
        new Relva("Relva", {
          quantas: 24000,
          estilo: "laminas",
          altura: 0.55,
          largura: 0.09,
          chao: "qualquer",
          alturaMin: -20,
          alturaMax: 30,
          verAte: 70,
          corBase: "#2b5e24",
          corPonta: "#96d652",
          translucido: 0.9,
        }),
      );
      cena.juntar(
        new MultiMalha("Monolitos", {
          oque: "caixa",
          quantas: 90,
          area: 60,
          escalas: [0.8, 2.4],
          cor: "#b9b4aa",
          variarCor: true,
          corB: "#7d8084",
          chao: "qualquer",
          alturaMin: -20,
          alturaMax: 30,
          clareira: 7,
          sombra: true,
        }),
      );
      arvCena.mudarCena(cena);
      arvCena.arrumar();
      await R.pronto();
      for (const [tag, est, rotSol] of [
        ["cinematico", "cinematico", [-30, 32, 0]],
        ["por_do_sol", "por_do_sol", [-7, 8, 0]],
        ["ghibli", "ghibli", [-38, 40, 0]],
      ]) {
        solV.rot = rotSol;
        ambV.definir("estilo", est);
        arvCena.arrumar();
        R.camara.pos = [0, 5.5, 16];
        R.camara.alvo = [0, 2.4, -12];
        arvCena.desenhar(1 / 60, 1);
        R.comecar(1.2);
        R.apresentar(1 / 60);
        capturas[tag] = canvas.toDataURL("image/png");
      }
      arvCena.fechar();
      const erros = window.__erros.splice(0);
      return {
        cantoComGtao,
        cantoSemGtao,
        haloVizinho,
        semHaloVizinho,
        ceuDia: [...ceuDia],
        ceuOcaso: [...ceuOcaso],
        presetsOk,
        overrideHalo,
        capturas,
        erros,
      };
    });

    verifica("GTAO escurece o canto interior face à mesma cena sem oclusão", resVisual.cantoComGtao < resVisual.cantoSemGtao - 15, { com: resVisual.cantoComGtao, sem: resVisual.cantoSemGtao });
    verifica("Karis 13-tap Bloom cria halo suave à volta de objeto HDR emissivo", resVisual.haloVizinho > resVisual.semHaloVizinho + 15, { com: resVisual.haloVizinho, sem: resVisual.semHaloVizinho });
    verifica("SkyAtmosphere físico desenha céu azul de dia (B > R)", resVisual.ceuDia[2] > resVisual.ceuDia[0] + 20, resVisual.ceuDia);
    verifica("SkyAtmosphere físico aquece o horizonte no pôr-do-sol (R > B)", resVisual.ceuOcaso[0] > resVisual.ceuOcaso[2] + 25, resVisual.ceuOcaso);
    verifica(
      "Todos os 7 presets do Ambiente aplicam AgX e desenham sem erros WebGL",
      Object.values(resVisual.presetsOk).every((p) => p.tom === "agx" && p.glErro === 0),
      resVisual.presetsOk,
    );
    verifica("Override manual de propriedade no Ambiente vence o preset", Math.abs(resVisual.overrideHalo - 1.75) < 1e-4, resVisual.overrideHalo);
    verifica("Sem erros na consola ou WebGL no teste visual completo", resVisual.erros.length === 0, resVisual.erros);

    console.log("\n5. Regressões adversariais (Decalque+MultiMalha, Relva 180°, glTF hierarquia, LuzPonto sombra, Ambiente defaults)");
    const resAdv = await correr(async () => {
      const { criarJogo, ArvoreDeCenas, No3D, Camara, Ambiente, MultiMalha, Relva, Decalque, LuzPonto, Malha } = window.__M;
      const { carregarGltf } = await import("/motor/r3d/gltf.js");
      const canvas = document.getElementById("c");
      const jogo = await criarJogo({ canvas, modo: "3d", fisica: false });
      const R = jogo.render;
      const gl = R.gl;
      const lerPx = (x = 320, y = 180) => {
        const b = new Uint8Array(4);
        gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, b);
        return [...b];
      };

      // 5A. Decalque (colado:true) + MultiMalha opaca: instância vermelha à frente (z=-1) tapa verde atrás (z=-3)
      R.acabamento = false;
      R.fundo = "#000000";
      R.sol = { direcao: [0, -1, 0], cor: "#ffffff", intensidade: 0, sombra: false, area: 20, centro: null };
      R.ambiente = { ceu: "#000000", chao: "#000000" };
      const matDecal = R.material({ cor: "#2222ff", transparente: true, colado: true, semLuz: true });
      R.criar(R.malha.plano(1, 1), matDecal, { pos: [0, -3, -4], sombra: false });
      const matOpaco = R.material({ cor: "#ffffff", semLuz: true });
      const mmProf = R.multiMalha(R.malha.caixa(2.5, 2.5, 0.2), matOpaco, { capacidade: 2 });
      mmProf.definir(0, { pos: [0, 0, -1], cor: "#ee2222" });
      mmProf.definir(1, { pos: [0, 0, -3], cor: "#22ee22" });
      mmProf.enviar();
      R.camara.pos = [0, 0, 4];
      R.camara.alvo = [0, 0, -2];
      R.comecar(0);
      R.apresentar(1 / 60);
      const pxDecalDepth = lerPx(320, 180);
      mmProf.remover();

      // 5B. Relva com rotação Y = 180° deve inclinar para o MESMO lado do mundo (+X) sob pisar/vento
      R.limpar();
      R.fundo = "#000000";
      R.sol = { direcao: [0, -1, 0], cor: "#ffffff", intensidade: 0, sombra: false, area: 20, centro: null };
      R.ambiente = { ceu: "#000000", chao: "#000000" };
      const { criarMalhaRelva, VERTICE_RELVA } = await import("/motor/cena/relva-malha.js");
      const { eulerParaQuat } = await import("/motor/r3d/multimalha.js");
      const geoR = criarMalhaRelva("laminas", 1.5, 0.28);
      const pisarUm = new Float32Array([-0.5, 0.2, 0, 2.5]);
      const semPisar = new Float32Array([0, -100, 0, 0]);
      const matR = R.material({
        cor: "#00ff00",
        semLuz: true,
        duplaFace: true,
        vertice: VERTICE_RELVA,
        uniforms: {
          uVento: [1, 0],
          uForcaVento: 0,
          uAlcance: 0,
          uDobrar: 1.5,
          uPisar0: pisarUm,
          uPisar1: semPisar,
          uPisar2: semPisar,
          uPisar3: semPisar,
        },
      });
      const medirCentroX = async (rotGraus) => {
        const mm = R.multiMalha(geoR, matR, { capacidade: 1, sombra: false });
        mm.definir(0, { pos: [0, 0, 0], quat: eulerParaQuat([0, rotGraus, 0]), escala: 1, cor: "#ffffff" });
        mm.enviar();
        await R.pronto();
        R.camara.pos = [0, 0.75, 4.5];
        R.camara.alvo = [0, 0.75, 0];
        R.comecar(0.1);
        R.apresentar(1 / 60);
        const buf = new Uint8Array(640 * 360 * 4);
        gl.readPixels(0, 0, 640, 360, gl.RGBA, gl.UNSIGNED_BYTE, buf);
        mm.remover();
        let somaX = 0;
        let conta = 0;
        for (let y = 0; y < 360; y++) {
          for (let x = 0; x < 640; x++) {
            const g = buf[(y * 640 + x) * 4 + 1];
            if (g > 40) {
              somaX += x;
              conta++;
            }
          }
        }
        return conta ? somaX / conta : -1;
      };
      const centroX0 = await medirCentroX(0);
      const centroX180 = await medirCentroX(180);

      // 5C. MultiMalha com oque="modelo": hierarquia glTF (FilhoAlto em y=4), cor [1,1,1] e 5 reconstruções sem fuga
      R.limpar();
      const arvAdv = new ArvoreDeCenas(jogo);
      await Promise.all([
        arvAdv.cenas.ler("/f/hierarquia.glb"),
        arvAdv.cenas.ler("/f/robo.glb"),
      ]);
      const raizAdv = new No3D("Adv");
      const mmHier = new MultiMalha("Hier", { oque: "modelo", ficheiro: "/f/hierarquia.glb", modo: "manual", quantas: 1, sombra: false });
      const mmRobo = new MultiMalha("RoboMM", { oque: "modelo", ficheiro: "/f/robo.glb", modo: "grelha", quantas: 4, espaco: 2, sombra: false });
      const ambAdv = new Ambiente("AmbAdv", { estilo: "por_do_sol", nevoa: false, qualidade: "normal" });
      raizAdv.juntar(mmHier);
      raizAdv.juntar(mmRobo);
      raizAdv.juntar(ambAdv);
      arvAdv.mudarCena(raizAdv);
      arvAdv.arrumar();
      await R.pronto();
      const nevoaOverride = R.nevoa?.densidade ?? 0;
      const qualOverride = R.qualidade;
      mmHier.definir(0, { pos: [0, 0, 0], escala: 1 });
      mmHier.enviar();
      const corHier = mmHier.ler(0).cor;
      R.acabamento = false;
      R.fundo = "#000000";
      R.camara.pos = [0, 4, 4];
      R.camara.alvo = [0, 4, 0];
      R.comecar(0.2);
      R.apresentar(1 / 60);
      const pxHierAlto = lerPx(320, 180);
      const bufsAntesRebuild = R.estatisticas.buffers;
      for (let k = 0; k < 5; k++) mmRobo._montar();
      const bufsDepoisRebuild = R.estatisticas.buffers;
      arvAdv.fechar();

      // 5D. LuzPonto com sombra=true projeta sombra de MultiMalha numa parede
      R.limpar();
      R.acabamento = false;
      R.qualidade = "alta";
      R.fundo = "#000000";
      R.sol = { direcao: [0, -1, 0], cor: "#ffffff", intensidade: 0, sombra: false, area: 20, centro: null };
      R.ambiente = { ceu: "#000000", chao: "#000000" };
      R.luz({ tipo: "ponto", pos: [0, 0, 4], cor: "#ffffff", intensidade: 30, alcance: 20, sombra: true });
      const matParede = R.material({ cor: "#ffffff", brilho: 0 });
      R.criar(R.malha.caixa(12, 12, 0.2), matParede, { pos: [0, 0, -2], sombra: false });
      const mmSombra = R.multiMalha(R.malha.caixa(1.6, 1.6, 0.4), matParede, { capacidade: 1, sombra: true });
      mmSombra.definir(0, { pos: [0, 0, 1.5], cor: "#ffffff" });
      mmSombra.enviar();
      R.camara.pos = [0, 0, 0];
      R.camara.alvo = [0, 0, -2];
      await R.pronto();
      R.comecar(0.3);
      R.apresentar(1 / 60);
      const pxComSombra = lerPx(320, 180);
      mmSombra.visivel = false;
      R.comecar(0.35);
      R.apresentar(1 / 60);
      const pxSemSombra = lerPx(320, 180);
      mmSombra.remover();
      const erros = window.__erros.splice(0);
      return {
        pxDecalDepth,
        centroX0,
        centroX180,
        corHier,
        pxHierAlto,
        bufsAntesRebuild,
        bufsDepoisRebuild,
        nevoaOverride,
        qualOverride,
        pxComSombra,
        pxSemSombra,
        erros,
      };
    });
    verifica("Decalque (colado:true) não corrompe profundidade nem blend da MultiMalha opaca", resAdv.pxDecalDepth[0] > 200 && resAdv.pxDecalDepth[1] < 40, resAdv.pxDecalDepth);
    verifica("Relva rodada 180° inclina para o mesmo lado (+X) do mundo ao ser pisada", resAdv.centroX0 > 325 && resAdv.centroX180 > 325 && Math.abs(resAdv.centroX0 - resAdv.centroX180) < 12, { x0: resAdv.centroX0, x180: resAdv.centroX180 });
    verifica("MultiMalha oque='modelo' mantém cor [1,1,1], preserva hierarquia glTF (y=4) e não vaza buffers em 5 rebuilds", resAdv.corHier[0] > 0.99 && resAdv.pxHierAlto[0] > 230 && resAdv.bufsDepoisRebuild === resAdv.bufsAntesRebuild, { corHier: resAdv.corHier, pxHierAlto: resAdv.pxHierAlto, bufsAntes: resAdv.bufsAntesRebuild, bufsDepois: resAdv.bufsDepoisRebuild });
    verifica("Ambiente permite forçar valores padrão (nevoa:false, qualidade:'normal') sobre o preset", resAdv.nevoaOverride === 0 && resAdv.qualOverride === "normal", { nevoa: resAdv.nevoaOverride, qual: resAdv.qualOverride });
    verifica("LuzPonto com sombra projeta sombra de MultiMalha na parede atrás", resAdv.pxSemSombra[0] > resAdv.pxComSombra[0] + 40, { comSombra: resAdv.pxComSombra, semSombra: resAdv.pxSemSombra });
    verifica("Sem erros nos testes adversariais", resAdv.erros.length === 0, resAdv.erros);

    if (CAPTURA_DIR) {
      mkdirSync(CAPTURA_DIR, { recursive: true });
      for (const [tag, dataUrl] of Object.entries(resVisual.capturas)) {
        const base64 = dataUrl.replace(/^data:image\/png;base64,/, "");
        writeFileSync(join(CAPTURA_DIR, `${tag}.png`), Buffer.from(base64, "base64"));
      }
    }
  } finally {
    await pagina.fechar();
    servidor.close();
  }
} finally {
  rmSync(dirTemp, { recursive: true, force: true });
}

console.log(`\n${certos} certos, ${falhados} falhados`);
process.exit(falhados ? 1 : 0);
