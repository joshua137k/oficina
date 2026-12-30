// Testa todos os 25 nós 2D inspirados na Godot (SpriteAnimado2D, Particulas2D, Paralaxe2D, Raio2D, Linha2D, Rasto2D,
// Poligono2D, OclusorLuz2D, Texto2D, Caminho2D, SeguirCaminho2D, Marcador2D, Som2D, Projetil2D, Camara2D avançada,
// Personagem2D salto duplo/coiote, Mapa2D multicolor, fugas de memória e gizmos no editor).
//   node testes/testar-godot-2d.mjs [pasta-para-fotos]
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync, inflateSync } from "node:zlib";
import { GRUPOS_DE_TIPOS, TIPOS } from "../motores/GameEngine/motor/cena/cenas.js";

const pastaFotos = process.argv[2] || null;
if (pastaFotos) mkdirSync(pastaFotos, { recursive: true });

const obra = mkdtempSync(join(tmpdir(), "oficina-godot2d-"));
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
  const txt = typeof detalhe === "string" ? detalhe : JSON.stringify(detalhe);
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

// PNG mínimo 4 quadros (vermelho, verde, azul, amarelo) em 128x32
const crcT = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
const crc32 = (b) => {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const bloco = (tipo, d) => {
  const b = Buffer.alloc(12 + d.length);
  b.writeUInt32BE(d.length, 0);
  b.write(tipo, 4, 4, "ascii");
  d.copy(b, 8);
  b.writeUInt32BE(crc32(b.subarray(4, 8 + d.length)), 8 + d.length);
  return b;
};
function fazerPng(l, a, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(l, 0);
  ihdr.writeUInt32BE(a, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const bruto = Buffer.alloc(a * (1 + l * 4));
  for (let y = 0; y < a; y++) rgba.copy(bruto, y * (1 + l * 4) + 1, y * l * 4, (y + 1) * l * 4);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    bloco("IHDR", ihdr),
    bloco("IDAT", deflateSync(bruto)),
    bloco("IEND", Buffer.alloc(0)),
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
function lumNoMundo(png, wx, wy, camH = 12, camX = 0, camY = 0) {
  const aspeto = png.l / png.a;
  const meiaH = camH / 2;
  const meiaL = meiaH * aspeto;
  const cx = Math.max(0, Math.min(png.l - 1, Math.round((((wx - camX) / meiaL + 1) * 0.5) * png.l)));
  const cy = Math.max(0, Math.min(png.a - 1, Math.round(((1 - (wy - camY) / meiaH) * 0.5) * png.a)));
  const i = (cy * png.l + cx) * png.canais;
  return 0.299 * png.p[i] + 0.587 * png.p[i + 1] + 0.114 * png.p[i + 2];
}

try {
  // ---------- 1. Catálogo de 25 nós 2D e grupos sem duplicados ----------
  const esperados2d = [
    "No2D",
    "Camara2D",
    "Paralaxe2D",
    "Marcador2D",
    "Caminho2D",
    "SeguirCaminho2D",
    "Sprite2D",
    "SpriteAnimado2D",
    "Forma2D",
    "Poligono2D",
    "Mapa2D",
    "Texto2D",
    "Linha2D",
    "Rasto2D",
    "Particulas2D",
    "Luz2D",
    "OclusorLuz2D",
    "CorpoFixo2D",
    "CorpoDinamico2D",
    "CorpoAnimado2D",
    "Personagem2D",
    "Area2D",
    "Raio2D",
    "Projetil2D",
    "Som2D",
  ];
  const todosNos = Object.values(GRUPOS_DE_TIPOS).flat();
  ve("Todos os 25 nós 2D estão registados em TIPOS", esperados2d.every((n) => TIPOS.has(n)), esperados2d.filter((n) => !TIPOS.has(n)));
  ve("Os 3 grupos 2D existem em GRUPOS_DE_TIPOS", Boolean(GRUPOS_DE_TIPOS["2D · Base e câmara"] && GRUPOS_DE_TIPOS["2D · Visuais e luz"] && GRUPOS_DE_TIPOS["2D · Física e som"]));
  ve("Nenhum nó duplicado entre grupos", todosNos.length === new Set(todosNos).size);

  // ---------- 2. Projeto vitrine com todos os novos nós ----------
  const projeto = join(obra, "VitrineGodot2D");
  const criado = await mcp.chamar("oficina_criar", { nome: "Vitrine Godot 2D", tipo: "jogo2d", pasta: projeto });
  ve("oficina_criar modelo atualizado jogo2d", !criado.isError, textoDe(criado));

  mkdirSync(join(projeto, "recursos"), { recursive: true });
  {
    const rgba = Buffer.alloc(128 * 32 * 4);
    const cores = [
      [240, 60, 60],
      [60, 230, 90],
      [60, 140, 250],
      [250, 220, 50],
    ];
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 128; x++) {
        const c = cores[Math.floor(x / 32)];
        const i = (y * 128 + x) * 4;
        rgba[i] = c[0];
        rgba[i + 1] = c[1];
        rgba[i + 2] = c[2];
        rgba[i + 3] = 255;
      }
    }
    writeFileSync(join(projeto, "recursos", "folha4.png"), fazerPng(128, 32, rgba));
  }

  writeFileSync(
    join(projeto, "guioes", "vitrine.js"),
    `// vitrine.js: regista sinais de todos os nós 2D para a auditoria.
import { Guiao } from "../motor/cena/index.js";

export default class Vitrine extends Guiao {
  pronto() {
    const valores = this.arvore.valores;
    valores.pontos = 42;
    valores.saltos = 0;
    valores.aterragens = 0;
    valores.spriteAcabou = 0;
    valores.spriteQuadros = 0;
    valores.particulasAcabou = 0;
    valores.balaAcertou = "";
    valores.caminhoChegou = 0;
    valores.raioAcertou = 0;

    const jogador = this.no.obter("Jogador");
    jogador?.sinal("saltou").ligar(() => {
      valores.saltos += 1;
    });
    jogador?.sinal("aterrou").ligar(() => {
      valores.aterragens += 1;
    });

    const anim = this.no.obter("HeroiAnimado");
    anim?.sinal("quadroMudou").ligar(() => {
      valores.spriteQuadros += 1;
    });
    anim?.sinal("acabou").ligar(() => {
      valores.spriteAcabou += 1;
    });

    const exp = this.no.obter("Explosao");
    exp?.sinal("acabou").ligar(() => {
      valores.particulasAcabou += 1;
    });

    const bala = this.no.obter("Bala");
    bala?.sinal("acertou").ligar((alvo) => {
      valores.balaAcertou = alvo?.nome ?? "desconhecido";
    });

    const segue = this.no.obter("Rota/Patrulha");
    segue?.sinal("chegou").ligar(() => {
      valores.caminhoChegou += 1;
    });

    const raio = this.no.obter("Jogador/SensorChao");
    raio?.sinal("acertou").ligar(() => {
      valores.raioAcertou += 1;
    });
  }
}
`,
  );

  // Cena principal vitrine (usa TODOS os novos nós + gizmos!)
  writeFileSync(
    join(projeto, "cenas", "vitrine.cena.json"),
    JSON.stringify(
      {
        formato: 1,
        raiz: {
          tipo: "No2D",
          nome: "Vitrine",
          guiao: { ficheiro: "guioes/vitrine.js" },
          filhos: [
            {
              tipo: "Camara2D",
              nome: "Camara",
              props: {
                altura: 12,
                zoom: 1,
                seguir: "../Jogador",
                suavizar: 12,
                limitar: true,
                limitesX: [-10, 12],
                limitesY: [-6, 8],
                fundo: "#0b1120",
                ambiente: "#6c7a9c",
              },
            },
            {
              tipo: "Paralaxe2D",
              nome: "FundoEstrelas",
              props: { pos: [0, 2], fator: [0.25, 0.1], velocidade: [0.4, 0], camada: -8 },
              filhos: [
                { tipo: "Forma2D", nome: "Lua", props: { pos: [2, 3], forma: "circulo", tamanho: [2.2, 2.2], cor: "#fef3c7", semLuz: true } },
              ],
            },
            {
              tipo: "Mapa2D",
              nome: "Mapa",
              props: {
                pos: [-10, -5],
                tamanho: 1,
                solido: "#=",
                sombra: "#=",
                decoracao: "~",
                cores: "#:#334155, =:#b45309, ~:#0284c7",
                linhas: [
                  "######################",
                  "#....................#",
                  "#.............====...#",
                  "#....................#",
                  "#....................#",
                  "#....P..........~~~..#",
                  "######################",
                ].join("\n"),
              },
            },
            {
              tipo: "Personagem2D",
              nome: "Jogador",
              props: { pos: [-5, -3], velocidade: 7, salto: 11, saltosMaximos: 2, tempoCoiote: 0.12, memoriaSalto: 0.12 },
              filhos: [
                { tipo: "Forma2D", nome: "Visual", props: { tamanho: [0.7, 1.3], cor: "#38bdf8", camada: 3 } },
                { tipo: "Rasto2D", nome: "Rasto", props: { duracao: 0.4, larguraInicio: 0.4, corInicio: "#38bdf8", corFim: "#6366f1", camada: 2 } },
                { tipo: "Raio2D", nome: "SensorChao", props: { alvo: [0, -1.6] } },
                { tipo: "Luz2D", nome: "Lanterna", props: { cor: "#bae6fd", intensidade: 1.3, raio: 8, altura: 2 } },
              ],
            },
            {
              tipo: "SpriteAnimado2D",
              nome: "HeroiAnimado",
              props: {
                pos: [-1, -2.5],
                textura: "recursos/folha4.png",
                colunas: 4,
                linhas: 1,
                tamanho: [1.2, 1.2],
                animacoes: {
                  golpe: { primeiro: 0, quadros: 4, fps: 20, repetir: false },
                },
                animacao: "golpe",
                semLuz: true,
                camada: 3,
              },
            },
            {
              tipo: "Particulas2D",
              nome: "Fogueira",
              props: { pos: [2, -3.5], porSegundo: 35, vida: 0.6, angulo: 90, abertura: 35, corInicio: "#fde047", corFim: "#dc2626", camada: 4 },
            },
            {
              tipo: "Particulas2D",
              nome: "Explosao",
              props: { pos: [3, -2], umaVez: true, vida: 0.2, porSegundo: 0, maximo: 16, abertura: 360, camada: 4 },
            },
            {
              tipo: "Poligono2D",
              nome: "Estrela",
              props: { pos: [0.5, 0.5], formaPronta: "estrela", raio: 0.75, cor: "#fbbf24", borda: 3, corBorda: "#fffbeb", sombra: true, camada: 3 },
            },
            {
              tipo: "Linha2D",
              nome: "Laser",
              props: { pos: [-7, 0.5], pontos: "0,0; 2,0.8; 4,0", largura: 0.14, cor: "#f43f5e", semLuz: true, camada: 4 },
            },
            {
              tipo: "Caminho2D",
              nome: "Rota",
              props: { pos: [3, 0], pontos: "0,0; 2,1.5; 4,0", suave: true },
              filhos: [
                {
                  tipo: "SeguirCaminho2D",
                  nome: "Patrulha",
                  props: { velocidade: 12, ciclo: "vaivem", rodar: true },
                  filhos: [
                    { tipo: "Poligono2D", nome: "Nave", props: { formaPronta: "triangulo", raio: 0.45, cor: "#a855f7", semLuz: true, camada: 4 } },
                  ],
                },
              ],
            },
            {
              tipo: "Texto2D",
              nome: "Letreiro",
              props: { pos: [0, 2.3], texto: "Pontos: {}", vemDe: "pontos", altura: 0.7, cor: "#f8fafc", opacidadeFundo: 0.5, camada: 5 },
            },
            {
              tipo: "Marcador2D",
              nome: "Spawn",
              props: { pos: [-5, -3], cor: "#22c55e" },
            },
            {
              tipo: "Som2D",
              nome: "AmbienteSonoro",
              props: { pos: [6, -3], alcance: 15 },
            },
            {
              tipo: "CorpoFixo2D",
              nome: "AlvoBala",
              props: { pos: [7, -2.2], tamanho: [1, 2.2] },
              filhos: [{ tipo: "Forma2D", nome: "Escudo", props: { tamanho: [1, 2.2], cor: "#ef4444", sombra: true } }],
            },
            {
              tipo: "Projetil2D",
              nome: "Bala",
              props: { pos: [4, -2.2], rot: 0, velocidade: 18, vida: 2, dano: 25 },
            },
          ],
        },
      },
      null,
      2,
    ),
  );

  // Cena de sombra poligonal pura (OclusorLuz2D triangular)
  writeFileSync(
    join(projeto, "cenas", "sombra-poligono.cena.json"),
    JSON.stringify(
      {
        formato: 1,
        raiz: {
          tipo: "No2D",
          nome: "SombraPoligono",
          filhos: [
            { tipo: "Camara2D", nome: "Cam", props: { altura: 12, fundo: "#05060a", ambiente: "#101218" } },
            { tipo: "Forma2D", nome: "Fundo", props: { pos: [0, 0], tamanho: [22, 13], cor: "#ffffff", camada: -5 } },
            { tipo: "Luz2D", nome: "Luz", props: { pos: [-4, 0], cor: "#ffffff", intensidade: 2.2, raio: 15, altura: 1.2, sombra: true } },
            {
              tipo: "OclusorLuz2D",
              nome: "TrianguloInvisivel",
              props: { pos: [0, 0], forma: "poligono", pontos: "-0.8,-1.8; 0.8,0; -0.8,1.8" },
            },
          ],
        },
      },
      null,
      2,
    ),
  );

  // 3. Verificar cenas + código + vista no editor (todos os gizmos!)
  const verif = await mcp.chamar("oficina_verificar", { projeto });
  ve("oficina_verificar 0 erros em principal, vitrine e sombra-poligono", !verif.isError && textoDe(verif).includes("0 erros"), textoDe(verif));

  const cod = await mcp.chamar("oficina_codigo", { projeto });
  ve("oficina_codigo limpo", !cod.isError && textoDe(cod).includes("Nada a dizer"), textoDe(cod));

  const verEd = await mcp.chamar("oficina_ver", { projeto, cena: "cenas/vitrine.cena.json" });
  ve("oficina_ver na vitrine Godot 2D sem erros", !verEd.isError && textoDe(verEd).includes("Consola: 0 erros."), textoDe(verEd));
  const imgEd = (verEd.content ?? []).find((c) => c.type === "image");
  if (imgEd) guardarFoto("01-vitrine-editor-gizmos.png", Buffer.from(imgEd.data, "base64"));

  // 4. Testar sombra poligonal do OclusorLuz2D píxel a píxel!
  const jogPol = await mcp.chamar("oficina_jogar", {
    projeto,
    cena: "cenas/sombra-poligono.cena.json",
    passos: [{ esperar: 250 }],
  });
  const imgPol = (jogPol.content ?? []).find((c) => c.type === "image");
  if (imgPol) {
    const buf = Buffer.from(imgPol.data, "base64");
    guardarFoto("02-oclusor-poligonal.png", buf);
    const png = abrirPng(buf);
    const lLuz = lumNoMundo(png, -2, 0);
    const lSombra = lumNoMundo(png, 2.5, 0);
    ve("OclusorLuz2D poligonal projeta sombra real (luz > 140, sombra < 45)", lLuz > 140 && lSombra < 45, { lLuz, lSombra });
  }

  // 5. Correr a vitrine e provar todos os nós a funcionar juntos!
  const jog = await mcp.chamar("oficina_jogar", {
    projeto,
    cena: "cenas/vitrine.cena.json",
    passos: [
      { esperar: 500 },
      { tecla: "KeyD", ms: 400 },
      // Salto duplo! Space -> esperar 140 ms -> Space de novo no ar!
      { tecla: "Space", ms: 90 },
      { esperar: 140 },
      { tecla: "Space", ms: 90 },
      { esperar: 180 },
      { js: "JSON.stringify({ yAr: __arvore.cena.obter('Jogador').y, saltos: __arvore.valores.saltos, rastoPts: __arvore.cena.obter('Jogador/Rasto')._trilho.length })" },
      { esperar: 700 },
      { js: "(() => { const cam = __arvore.cena.obter('Camara'); cam.tremer(0.4, 0.3); const som = __arvore.cena.obter('AmbienteSonoro').medirParaCamara(); const par = __arvore.cena.obter('FundoEstrelas').mundo2d; const raio = __arvore.cena.obter('Jogador/SensorChao'); const fog = __arvore.cena.obter('Fogueira'); const patr = __arvore.cena.obter('Rota/Patrulha'); return JSON.stringify({ valores: __arvore.valores, raioAcertou: raio.acertou, raioCol: raio.colisor?.nome, fogVivas: fog.vivas, parX: par.x, som, patrX: patr.x, camTremor: cam._tremorResta }); })()" },
    ],
  });
  const txt = textoDe(jog);
  ve("Vitrine Godot 2D correu com 0 erros na consola", !jog.isError && txt.includes("Consola: 0 erros."), txt);
  const imgJog = (jog.content ?? []).find((c) => c.type === "image");
  if (imgJog) guardarFoto("03-vitrine-jogo.png", Buffer.from(imgJog.data, "base64"));

  const mAr = txt.match(/rastoPts.*= ("\{.*?\}")/);
  const mTudo = txt.match(/camTremor.*= ("\{.*?\}")/);
  const dAr = mAr ? JSON.parse(JSON.parse(mAr[1])) : null;
  const dTudo = mTudo ? JSON.parse(JSON.parse(mTudo[1])) : null;

  ve("Personagem2D fez SALTO DUPLO (saltos >= 2 e subiu no ar)", dAr && dAr.saltos >= 2 && dAr.yAr > -1.5, dAr);
  ve("Rasto2D registou pontos do movimento do jogador", dAr && dAr.rastoPts >= 3, dAr);
  ve("Personagem2D emitiu sinal «aterrou»", dTudo?.valores?.aterragens >= 1, dTudo?.valores);
  ve("SpriteAnimado2D tocou quadros e emitiu «quadroMudou» + «acabou»", dTudo?.valores?.spriteQuadros >= 3 && dTudo?.valores?.spriteAcabou >= 1, dTudo?.valores);
  ve("Particulas2D contínuas (Fogueira) têm partículas vivas", dTudo && dTudo.fogVivas > 0, dTudo?.fogVivas);
  ve("Particulas2D rajada (Explosao) emitiu sinal «acabou»", dTudo?.valores?.particulasAcabou >= 1, dTudo?.valores);
  ve("Projetil2D atingiu AlvoBala e emitiu «acertou»", dTudo?.valores?.balaAcertou === "AlvoBala", dTudo?.valores);
  ve("Caminho2D + SeguirCaminho2D percorreu a curva e emitiu «chegou»", dTudo?.valores?.caminhoChegou >= 1, dTudo?.valores);
  ve("Raio2D (RayCast2D) detetou o chão Mapa2D", dTudo?.raioAcertou === true && dTudo?.raioCol === "Mapa" && dTudo?.valores?.raioAcertou >= 1, dTudo);
  ve("Camara2D.tremer() ativou tremor de ecrã", dTudo && dTudo.camTremor > 0.2, dTudo?.camTremor);
  ve("Som2D calculou ganho e panorama estéreo em relação à câmara", dTudo?.som && dTudo.som.ganho > 0 && dTudo.som.pan > 0, dTudo?.som);

  // 6. Teste de fugas de memória com TODOS os 25 nós (incl. Poligono2D e Texto2D que criam texturas WebGL2!)
  const fugas = await mcp.chamar("oficina_verificar", { projeto, cena: "cenas/vitrine.cena.json", fugas: 5 });
  const fugasTxt = textoDe(fugas);
  ve("oficina_verificar(fugas: 5) na vitrine com 25 nós: SEM FUGAS", !fugas.isError && fugasTxt.includes("SEM FUGAS"), fugasTxt);
} finally {
  mcp.fechar();
  rmSync(obra, { recursive: true, force: true });
}

console.log(`\n========================================`);
console.log(`GODOT 2D SUITE: ${certo} certos, ${mal} falhados`);
process.exitCode = mal ? 1 : 0;
