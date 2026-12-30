// Navegação 2D: nó Navegacao2D (grelha dos sólidos, A*, raio de quem anda), Inimigo2D a contornar paredes,
// desenho do mapa no editor e fugas ao recarregar.
//   node Oficina/testes/testar-navegacao-2d.mjs [pasta-para-fotos]
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { GRUPOS_DE_TIPOS, TIPOS } from "../motores/GameEngine/motor/cena/cenas.js";
import { CorpoFixo2D } from "../motores/GameEngine/motor/cena/corpos2d.js";
import { Navegacao2D } from "../motores/GameEngine/motor/cena/navegacao2d.js";
import { No2D } from "../motores/GameEngine/motor/cena/no2d.js";
import { Mapa2D } from "../motores/GameEngine/motor/cena/visuais2d.js";
import { Navegador2D } from "../motores/GameEngine/motor/extras/navegacao2d.js";
import { Arvore } from "../motores/GameEngine/motor/nos/arvore.js";

const pastaFotos = process.argv[2] || null;
if (pastaFotos) mkdirSync(pastaFotos, { recursive: true });

const obra = mkdtempSync(join(tmpdir(), "oficina-navegacao-2d-"));
const casa = join(obra, "casa");
mkdirSync(casa, { recursive: true });
process.env.OFICINA_CASA = casa;

const { Filho } = await import("../programa/nucleo/filho.mjs");
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");

let passou = 0;
let falhou = 0;
const falhas = [];
async function testar(nome, fn) {
  try {
    await fn();
    passou++;
    console.log("  OK     ", nome);
  } catch (e) {
    falhou++;
    const msg = e?.message || String(e);
    falhas.push({ nome, msg });
    console.error("  FALHOU ", nome, "->", msg);
  }
}

const textoDe = (r) =>
  (r?.content ?? [])
    .filter((c) => c.type === "text")
    .map((c) => c.text)
    .join("\n");

const guardarFoto = (nome, buf) => {
  if (!pastaFotos || !buf) return;
  const dados = typeof buf === "string" ? Buffer.from(buf, "base64") : buf;
  writeFileSync(join(pastaFotos, nome), dados);
};

// ---------- contas do teste, à parte das do motor ----------

/** Uma parede do teste: caixa sem rotação, com o centro e as medidas. */
const parede = (x, y, largura, altura) => {
  return { x, y, meiaLargura: largura / 2, meiaAltura: altura / 2, angulo: 0, raio: 0 };
};

/** A menor distância do caminho às paredes, amostrada de centímetro a centímetro. */
function folgaDoCaminho(pontos, paredes) {
  let menor = Infinity;
  for (let i = 1; i < pontos.length; i++) {
    const [ax, ay] = pontos[i - 1];
    const [bx, by] = pontos[i];
    const passos = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.01));
    for (let t = 0; t <= passos; t++) {
      const x = ax + ((bx - ax) * t) / passos;
      const y = ay + ((by - ay) * t) / passos;
      for (const p of paredes) {
        const foraX = Math.max(Math.abs(x - p.x) - p.meiaLargura, 0);
        const foraY = Math.max(Math.abs(y - p.y) - p.meiaAltura, 0);
        menor = Math.min(menor, Math.hypot(foraX, foraY) - p.raio);
      }
    }
  }
  return menor;
}

const comprimentoDe = (pontos) =>
  pontos.slice(1).reduce((soma, p, i) => soma + Math.hypot(p[0] - pontos[i][0], p[1] - pontos[i][1]), 0);

// corre dentro da vista do editor: a tela GL só se pode ler na mesma tarefa em que foi desenhada
const VER_VISTA_2D = `new Promise((pronto) => {
  const pedirQuadro = window.requestAnimationFrame;
  const ler = () => {
    const telas = [...document.querySelectorAll("canvas")].filter((c) => c.parentElement.style.display === "block");
    const junta = document.createElement("canvas");
    junta.width = telas[0].width;
    junta.height = telas[0].height;
    const g = junta.getContext("2d");
    g.drawImage(telas[0], 0, 0);
    const p = g.getImageData(0, 0, junta.width, junta.height).data;
    // tudo preto: este pedido de fotograma não era o do desenho
    if (!(p[0] + p[1] + p[2])) return null;
    let verdes = 0;
    let vermelhos = 0;
    for (let i = 0; i < p.length; i += 4) {
      // o verde translúcido sobre o azul do editor fica verde-azulado: (19, 49, 47)
      if (p[i + 1] > p[i] + 20) verdes++;
      if (p[i] > p[i + 1] + 30 && p[i] > p[i + 2] + 20) vermelhos++;
    }
    g.drawImage(telas[1], 0, 0, junta.width, junta.height);
    return { verdes, vermelhos, imagem: junta.toDataURL().split(",")[1] };
  };
  window.requestAnimationFrame = (quadro) => pedirQuadro.call(window, (t) => {
    quadro(t);
    const visto = window.requestAnimationFrame === pedirQuadro ? null : ler();
    if (!visto) return;
    window.requestAnimationFrame = pedirQuadro;
    pronto(visto);
  });
})`;

// ---------- lógica, em Node ----------

await testar("1. Registo: Navegacao2D nos tipos 2D (32 nós) com as suas propriedades", () => {
  assert.equal(TIPOS.get("Navegacao2D"), Navegacao2D);
  assert.ok(GRUPOS_DE_TIPOS["2D · Física e som"].includes("Navegacao2D"));
  const todos = Object.entries(GRUPOS_DE_TIPOS).filter(([g]) => g.startsWith("2D")).flatMap(([, t]) => t);
  assert.equal(todos.length, 32, `Esperados 32 nós 2D, encontrados ${todos.length}`);
  for (const p of ["casa", "raio", "area", "mostrarNoEditor", "pintar"]) assert.ok(p in Navegacao2D.props, p);
  for (const p of ["precisaVer", "memoria"]) assert.ok(p in TIPOS.get("Inimigo2D").props, p);
});

await testar("2. Caminho à volta de uma parede, sem lá tocar", () => {
  const paredes = [parede(0, 0, 0.5, 6)];
  const nav = new Navegador2D(paredes);
  const pontos = nav.caminho([-3, 0], [3, 0], 0.4);
  assert.ok(pontos, "devia haver caminho");
  assert.deepEqual(pontos[0], [-3, 0]);
  assert.deepEqual(pontos.at(-1), [3, 0]);
  assert.ok(pontos.length >= 3, `devia dobrar a parede: ${JSON.stringify(pontos)}`);
  const folga = folgaDoCaminho(pontos, paredes);
  assert.ok(folga >= 0.4, `o caminho passa a ${folga.toFixed(3)} m da parede (raio 0,4)`);
  // o mais curto contorna a ponta em cerca de 9,4 m; a direito seriam 6
  assert.ok(comprimentoDe(pontos) < 10.5, `caminho comprido demais: ${comprimentoDe(pontos).toFixed(2)} m`);
  assert.deepEqual(nav.caminho([-3, 5], [3, 5], 0.4), [[-3, 5], [3, 5]], "livre: vai a direito");
});

await testar("3. Sem caminho possível: sala fechada e área marcada devolvem null", () => {
  const sala = [parede(0, 2, 4.4, 0.4), parede(0, -2, 4.4, 0.4), parede(-2, 0, 0.4, 4.4), parede(2, 0, 0.4, 4.4)];
  const nav = new Navegador2D(sala);
  assert.equal(nav.caminho([-5, 0], [0, 0], 0.4), null, "de fora para dentro");
  assert.equal(nav.caminho([0, 0], [-5, 0], 0.4), null, "de dentro para fora");
  assert.ok(nav.caminho([-1, -1], [1, 1], 0.4), "dentro da sala anda-se");
  const fechada = new Navegador2D([parede(0, 0, 0.5, 6)], { area: [-4, -3, 4, 3] });
  assert.equal(fechada.caminho([-3, 0], [3, 0], 0.4), null, "a parede atravessa a área toda");
  assert.equal(fechada.caminho([-3, 0], [9, 0], 0.4), null, "destino fora da área");
});

await testar("4. Raio em passagem estreita: 0,8 m passa num corredor de 1 m e 1,1 m não", () => {
  // corredor de 1 m (y de 0 a 1) numa parede grossa entre x = -1 e 1
  const paredes = [parede(0, 5.5, 2, 9), parede(0, -4.5, 2, 9)];
  const nav = new Navegador2D(paredes, { area: [-4, -9, 4, 10] });
  const magro = nav.caminho([-3, 0.5], [3, 0.5], 0.4);
  assert.ok(magro, "raio 0,4 devia passar");
  assert.ok(folgaDoCaminho(magro, paredes) >= 0.4, "sem tocar");
  assert.equal(nav.caminho([-3, 0.5], [3, 0.5], 0.55), null, "raio 0,55 não cabe");
  assert.ok(nav.caminho([-3, 0.5], [3, 0.5], [0.55, 0.4]), "caixa 1,1 × 0,8 passa deitada");
  assert.equal(nav.caminho([-3, 0.5], [3, 0.5], [0.4, 0.55]), null, "caixa 0,8 × 1,1 é alta demais");
  // com outra saída, o gordo dá a volta e o magro vai pelo corredor
  const duas = new Navegador2D(paredes);
  const gordo = duas.caminho([-3, 0.5], [3, 0.5], 0.55);
  assert.ok(comprimentoDe(gordo) > 18, `o gordo devia contornar: ${comprimentoDe(gordo).toFixed(2)} m`);
  assert.ok(comprimentoDe(duas.caminho([-3, 0.5], [3, 0.5], 0.4)) < 6.1);
});

await testar("5. Cantos, paredes finas, bolas e caixas rodadas", () => {
  const paredes = [parede(0, 0, 1, 1), parede(1, 1, 1, 1)];
  const nav = new Navegador2D(paredes);
  const pontos = nav.caminho([1, 0], [0, 1], 0.2);
  assert.ok(pontos && folgaDoCaminho(pontos, paredes) >= 0.2, "não corta pelo canto entre os dois blocos");
  assert.ok(comprimentoDe(pontos) > 3, `tinha de dar a volta: ${comprimentoDe(pontos).toFixed(2)}`);
  const fina = [parede(0, 0, 0.05, 4)];
  const volta = new Navegador2D(fina).caminho([-1, 0], [1, 0], 0);
  assert.ok(folgaDoCaminho(volta, fina) > 0 && comprimentoDe(volta) > 4, "parede de 5 cm não se atravessa");
  const bola = [{ x: 0, y: 0, meiaLargura: 0, meiaAltura: 0, angulo: 0, raio: 2 }];
  const redondo = new Navegador2D(bola).caminho([-4, 0], [4, 0], 0.3);
  assert.ok(folgaDoCaminho(redondo, bola) >= 0.3, `bola: folga ${folgaDoCaminho(redondo, bola).toFixed(3)}`);
  const rodada = [{ x: 0, y: 0, meiaLargura: 3, meiaAltura: 0.25, angulo: Math.PI / 4, raio: 0 }];
  const torto = new Navegador2D(rodada);
  assert.equal(torto.livre([1.5, 1.5], 0.3), false, "em cima da barra a 45°");
  assert.equal(torto.livre([1.5, -1.5], 0.3), true, "ao lado da barra a 45°");
  assert.ok(torto.caminho([-2, 2], [2, -2], 0.3).length > 2);
});

await testar("6. Destino e partida encostados à parede não atravessam para o outro lado", () => {
  const paredes = [parede(0, 0, 0.2, 8)];
  const nav = new Navegador2D(paredes);
  const pontos = nav.caminho([-3, 0], [0.3, 0], 0.55);
  assert.ok(pontos, "devia chegar perto");
  const fim = pontos.at(-1);
  assert.ok(fim[0] > 0.1 && Math.hypot(fim[0] - 0.3, fim[1]) < 0.6, `acaba do lado certo: ${JSON.stringify(fim)}`);
  const encostado = nav.caminho([-0.4, 0], [3, 0], 0.55);
  assert.ok(encostado && encostado[1][0] < -0.1, `sai do lado em que está: ${JSON.stringify(encostado)}`);
});

await testar("7. Numa árvore: lê Mapa2D e CorpoFixo2D, refaz com refazer() e sozinho com o tempo", () => {
  const arvore = new Arvore();
  const raiz = new No2D("Mundo");
  const linhas = "......#.....\n......#.....\n......#.....\n............";
  const mapa = new Mapa2D("Mapa", { pos: [-6, -4], linhas, tamanho: 1 });
  const porta = new CorpoFixo2D("Porta", { pos: [0.5, -3.5], tamanho: [1, 1] });
  const nav = new Navegacao2D("Nav", { area: [12, 4], pos: [0, -2] });
  raiz.juntar(mapa);
  raiz.juntar(porta);
  raiz.juntar(nav);
  arvore.raiz.juntar(raiz);
  assert.equal(arvore.grupo("_navegacao2d")[0], nav);
  assert.equal(nav.caminho([-4, -2], [4, -2]), null, "mapa + porta fecham a área");
  porta.libertar();
  arvore.arrumar();
  nav.atualizar(0.2);
  assert.equal(nav.caminho([-4, -2], [4, -2]), null, "antes de meio segundo usa o mapa lido");
  nav.atualizar(0.4);
  assert.ok(nav.caminho([-4, -2], [4, -2]), "meio segundo depois vê a porta aberta");
  const tapa = new CorpoFixo2D("Tapa", { pos: [0.5, -3.5], tamanho: [1, 1] });
  raiz.juntar(tapa);
  assert.ok(nav.refazer().caminho([-4, -2], [4, -2]) === null, "refazer() lê já");
  nav.libertar();
  arvore.arrumar();
  assert.equal(arvore.grupo("_navegacao2d").length, 0, "sai do grupo ao ser libertado");
});

await testar("8. Mapa grande: 100 × 100 m, casas de 0,25 m, abaixo de 1 s", () => {
  const paredes = [parede(0, 0, 0.1, 0.1), parede(100, 100, 0.1, 0.1)];
  for (let i = 1; i < 10; i++) paredes.push(parede(i * 10, i % 2 ? 45 : 55, 1, 90));
  const nav = new Navegador2D(paredes);
  const t0 = performance.now();
  const pontos = nav.caminho([5, 50], [95, 50], 0.4);
  const primeira = performance.now() - t0;
  const t1 = performance.now();
  nav.caminho([5, 50], [95, 50], 0.4);
  const segunda = performance.now() - t1;
  console.log(`          primeira procura ${primeira.toFixed(0)} ms (com a grelha), seguinte ${segunda.toFixed(0)} ms`);
  assert.ok(pontos && folgaDoCaminho(pontos, paredes) >= 0.4);
  assert.ok(primeira < 1000 && segunda < 1000, `lento: ${primeira.toFixed(0)} ms e ${segunda.toFixed(0)} ms`);
});

// ---------- o inimigo no jogo, com a física a sério ----------

// 16 × 10; a parede do meio deixa 2 m por cima e 1 m por baixo
const LINHAS = [
  "################",
  "#..............#",
  "#..............#",
  "#......#.......#",
  "#......#.......#",
  "#......#.......#",
  "#......#.......#",
  "#......#.......#",
  "#..............#",
  "################",
].join("\n");

const CENA = {
  formato: 1,
  raiz: {
    tipo: "No2D",
    nome: "Mundo2D",
    filhos: [
      { tipo: "Camara2D", nome: "Camara", props: { pos: [4, 0], altura: 14, ambiente: "#ffffff" } },
      { tipo: "Mapa2D", nome: "Mapa", props: { pos: [-8, -5], linhas: LINHAS, tamanho: 1 } },
      { tipo: "Navegacao2D", nome: "Nav" },
    ],
  },
};

const aqui = dirname(fileURLToPath(import.meta.url));
const mcp = new Filho("oficina", join(aqui, "..", "programa", "nucleo", "mcp.mjs"));
let sv = null;
try {
  const pastaProj = join(obra, "JogoNavegacao");
  const criado = await mcp.chamar("oficina_criar", { pasta: pastaProj, nome: "Navegação 2D", tipo: "jogo2d" });
  assert.ok(!criado.isError, textoDe(criado));
  writeFileSync(join(pastaProj, "cenas", "principal.cena.json"), JSON.stringify(CENA, null, 2));

  sv = await criarServidor({ porta: 0 });
  const projInfo = sv.API.juntar({ pasta: pastaProj });
  const aberto = sv.API.projeto({ id: projInfo.id });

  const pag = await abrir(`${aberto.enderecos.jogo}index.html`, { largura: 960, altura: 540 });
  try {
    const pronto = await pag.ate("window.__motor?.modo === '2d' && !!window.__arvore?.raiz", 20000);
    assert.ok(pronto, `Jogo 2D não arrancou. Consola: ${JSON.stringify(pag.consola)}`);

    // um herói parado e um inimigo; corre até atacar ou passar o tempo, a ver se entra nalguma parede
    await pag.avaliar(`(async () => {
      const C = await import("./motor/cena/index.js");
      const a = window.__arvore;
      const solidos = a.cena.obter("Mapa")._mapa._solidos.map((b) => [b.x - 8, b.y - 5, b.l / 2, b.a / 2]);
      window.__prova = {
        C,
        a,
        criar(heroi, inimigo, props = {}) {
          const h = new C.Personagem2D("Heroi", { pos: heroi, vistaDeCima: true });
          const i = new C.Inimigo2D("Guarda", { pos: inimigo, vistaDeCima: true, patrulha: 0, visao: 30, ...props });
          a.cena.juntar(h);
          a.cena.juntar(i);
          const eventos = [];
          for (const s of ["viu", "perdeu", "atacou"]) i.sinal(s).ligar(() => eventos.push(s));
          return { h, i, eventos };
        },
        async correr(i, ate, limite) {
          const fim = performance.now() + limite;
          let dentro = 0;
          let cima = -Infinity;
          while (performance.now() < fim && !ate()) {
            const e = i.corpo.estado();
            cima = Math.max(cima, e.y);
            for (const [x, y, l, h] of solidos)
              dentro = Math.max(dentro, Math.min(l + 0.4 - Math.abs(e.x - x), h + 0.55 - Math.abs(e.y - y)));
            await new Promise((r) => requestAnimationFrame(r));
          }
          const e = i.corpo.estado();
          return { dentro, cima, x: e.x, y: e.y };
        },
      };
    })()`);

    await testar("9. Inimigo chega ao jogador atrás de uma parede (física a sério)", async () => {
      const r = await pag.avaliar(`(async () => {
        const p = window.__prova;
        const { h, i, eventos } = p.criar([3.5, -1], [-4.5, -1], { precisaVer: false });
        const inicio = performance.now();
        const fim = await p.correr(i, () => eventos.includes("atacou"), 12000);
        const tempo = (performance.now() - inicio) / 1000;
        h.libertar();
        i.libertar();
        return { ...fim, eventos, tempo, hx: h.mundo[0] };
      })()`);
      const entrou = r.dentro.toFixed(3);
      console.log(`          chegou em ${r.tempo.toFixed(1)} s; entrou ${entrou} m na parede no pior caso`);
      assert.ok(r.eventos.includes("atacou"), `não chegou: ${JSON.stringify(r)}`);
      assert.ok(r.x > -0.5, `tinha de passar a parede: x=${r.x}`);
      assert.ok(r.cima > 1.4, `tinha de contornar por cima (por baixo não cabe): y máximo ${r.cima}`);
      assert.ok(r.dentro < 0.03, `entrou ${r.dentro} m dentro de uma parede`);
    });

    await testar("10. Sem o nó Navegacao2D fica preso na parede, como antes", async () => {
      const r = await pag.avaliar(`(async () => {
        const p = window.__prova;
        const nav = p.a.cena.obter("Nav");
        p.a._tirarDoGrupo("_navegacao2d", nav);
        const { h, i, eventos } = p.criar([3.5, -1], [-4.5, -1], { precisaVer: false });
        const fim = await p.correr(i, () => eventos.includes("atacou"), 5000);
        p.a._porNoGrupo("_navegacao2d", nav);
        h.libertar();
        i.libertar();
        return { ...fim, eventos };
      })()`);
      assert.ok(!r.eventos.includes("atacou"), JSON.stringify(r));
      assert.ok(r.x < -1.3, `devia ficar do lado de cá da parede: x=${r.x}`);
    });

    await testar("11. Vê o jogador, este esconde-se atrás da parede e é seguido sem o perder", async () => {
      const r = await pag.avaliar(`(async () => {
        const p = window.__prova;
        const { h, i, eventos } = p.criar([3.5, 2.8], [-4.5, 2.8]);
        await p.correr(i, () => eventos.includes("viu"), 3000);
        const viu = eventos.includes("viu");
        h.teleportar(1.5, -1);
        const fim = await p.correr(i, () => eventos.includes("atacou"), 12000);
        h.libertar();
        i.libertar();
        return { ...fim, viu, eventos };
      })()`);
      assert.ok(r.viu, "devia ver o herói no corredor de cima");
      assert.ok(r.eventos.includes("atacou"), `não o apanhou: ${JSON.stringify(r)}`);
      assert.ok(!r.eventos.includes("perdeu"), `perdeu-o pelo caminho: ${JSON.stringify(r.eventos)}`);
      assert.ok(r.dentro < 0.03, `entrou ${r.dentro} m dentro de uma parede`);
    });

    await testar("12. Se o alvo desaparece, procura, desiste («perdeu») e volta ao posto", async () => {
      const r = await pag.avaliar(`(async () => {
        const p = window.__prova;
        const { h, i, eventos } = p.criar([1.5, 2.8], [-5.5, -2], { memoria: 6 });
        h.teleportar(-1.5, 2.8);
        await p.correr(i, () => eventos.includes("viu"), 3000);
        await p.correr(i, () => Math.abs(i.mundo[0] + 5.5) > 0.6 || Math.abs(i.mundo[1] + 2) > 0.6, 3000);
        h.teleportar(30, 30);
        await p.correr(i, () => eventos.includes("perdeu"), 10000);
        const perdeu = eventos.includes("perdeu");
        const fim = await p.correr(i, () => Math.hypot(i.mundo[0] + 5.5, i.mundo[1] + 2) < 0.1, 12000);
        const estado = i.estado;
        h.libertar();
        i.libertar();
        return { ...fim, perdeu, estado, eventos };
      })()`);
      assert.ok(r.perdeu, `devia desistir: ${JSON.stringify(r)}`);
      assert.ok(Math.hypot(r.x + 5.5, r.y + 2) < 0.3, `devia voltar ao posto (-5.5, -2): ${r.x}, ${r.y}`);
      assert.equal(r.estado, "patrulha");
      assert.equal(r.eventos.filter((e) => e === "perdeu").length, 1);
    });

    await testar("13. Mapa pintado no jogo e consola sem erros", async () => {
      await pag.avaliar(`window.__prova.a.cena.obter("Nav").pintar = true`);
      await pausa(400);
      guardarFoto("navegacao-no-jogo.png", await pag.imagem());
      const erros = pag.consola.filter((c) => c.tipo === "erro" && !/favicon/.test(c.texto));
      assert.equal(erros.length, 0, JSON.stringify(erros));
    });
  } finally {
    await pag.fechar();
  }

  const pagEd = await abrir(`${sv.url}#${projInfo.id}`, { largura: 1280, altura: 760, quadros: true });
  try {
    await testar("14. Editor: o mapa de navegação desenha-se (e some com «Mostrar no editor» desligado)", async () => {
      await pagEd.ate("document.body.classList.contains('vista-jogo-2d')", 30000, /\/vista\//);
      await pausa(1000);
      const com = await pagEd.em(/\/vista\//, VER_VISTA_2D);
      guardarFoto("navegacao-no-editor.png", com.imagem);
      const semNo = structuredClone(CENA);
      semNo.raiz.filhos.at(-1).props = { mostrarNoEditor: false };
      writeFileSync(join(pastaProj, "cenas", "principal.cena.json"), JSON.stringify(semNo, null, 2));
      await pausa(2500);
      const sem = await pagEd.em(/\/vista\//, VER_VISTA_2D);
      guardarFoto("navegacao-no-editor-desligado.png", sem.imagem);
      console.log(`          pixéis com o mapa: ${com.verdes} verdes, ${com.vermelhos} vermelhos; desligado: ` +
        `${sem.verdes} e ${sem.vermelhos}`);
      assert.ok(com.verdes > 5000 && com.vermelhos > 2000, `o mapa não se vê: ${com.verdes}, ${com.vermelhos}`);
      assert.ok(sem.verdes < 200 && sem.vermelhos < 200, `devia sumir: ${sem.verdes}, ${sem.vermelhos}`);
      const erros = pagEd.consola.filter((c) => c.tipo === "erro" && !/favicon/.test(c.texto));
      assert.equal(erros.length, 0, JSON.stringify(erros));
    });
  } finally {
    await pagEd.fechar();
  }

  await testar("15. oficina_verificar (medir + fugas: 5) com Navegacao2D e um inimigo a usá-la", async () => {
    const cena = structuredClone(CENA);
    cena.raiz.filhos.at(-1).props = { pintar: true };
    cena.raiz.filhos.push(
      { tipo: "Personagem2D", nome: "Heroi", props: { pos: [3.5, -1], vistaDeCima: true } },
      {
        tipo: "Inimigo2D",
        nome: "Guarda",
        props: { pos: [-4.5, -1], vistaDeCima: true, precisaVer: false, visao: 30 },
      },
    );
    writeFileSync(join(pastaProj, "cenas", "principal.cena.json"), JSON.stringify(cena, null, 2));
    const fugas = await mcp.chamar("oficina_verificar", { projeto: pastaProj, medir: true, fugas: 5 });
    const txt = textoDe(fugas);
    assert.ok(!fugas.isError, txt);
    assert.ok(txt.includes("SEM FUGAS"), txt);
  });
} finally {
  sv?.parar();
  fechar();
  mcp.fechar();
  rmSync(obra, { recursive: true, force: true });
}

console.log(`\nResumo navegação 2D: ${passou} passaram, ${falhou} falharam.`);
if (falhas.length) {
  for (const f of falhas) console.error(`  - ${f.nome}: ${f.msg}`);
  process.exit(1);
}
