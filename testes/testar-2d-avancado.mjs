// Testes avançados 2D: normais automáticas + forcaNormais (Sprite2D, Forma2D, Poligono2D, Mapa2D),
// LuzDirecional2D, cone de lanterna na Luz2D, Ambiente2D (pós-processamento),
// Camara2D (zonaMorta, ativar(), botão do editor), Inimigo2D (patrulha, beiras, visão, ferir/morreu) e fugas de GPU.
//   node Oficina/testes/testar-2d-avancado.mjs [pasta-para-fotos]
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { GRUPOS_DE_TIPOS, TIPOS } from "../motores/GameEngine/motor/cena/cenas.js";

const pastaFotos = process.argv[2] || null;
if (pastaFotos) mkdirSync(pastaFotos, { recursive: true });

const obra = mkdtempSync(join(tmpdir(), "oficina-2d-avancado-"));
const casa = join(obra, "casa");
mkdirSync(casa, { recursive: true });
process.env.OFICINA_CASA = casa;

const { Filho } = await import("../programa/nucleo/filho.mjs");
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");

const mcp = new Filho(
  "oficina",
  join(dirname(fileURLToPath(import.meta.url)), "..", "programa", "nucleo", "mcp.mjs"),
);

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

let sv = null;
try {
  await testar("1. Registo dos 31 nós 2D e novas propriedades em TIPOS e GRUPOS_DE_TIPOS", () => {
    for (const nome of ["LuzDirecional2D", "Ambiente2D", "Inimigo2D", "Dialogo2D", "Junta2D", "MaoDoRato2D"]) {
      assert.ok(TIPOS.has(nome), `Falta ${nome} em TIPOS`);
    }
    const todos2d = [
      ...GRUPOS_DE_TIPOS["2D · Base e câmara"],
      ...GRUPOS_DE_TIPOS["2D · Visuais e luz"],
      ...GRUPOS_DE_TIPOS["2D · Física e som"],
    ];
    assert.equal(todos2d.length, 31, `Esperados 31 nós 2D, encontrados ${todos2d.length}`);
    assert.ok("ordenarPorY" in TIPOS.get("No2D").props);
    assert.ok("normaisAuto" in TIPOS.get("Sprite2D").props);
    assert.ok("forcaNormais" in TIPOS.get("Sprite2D").props);
    assert.ok("normais" in TIPOS.get("Mapa2D").props);
    assert.ok("normaisAuto" in TIPOS.get("Mapa2D").props);
    assert.ok("normaisAuto" in TIPOS.get("Forma2D").props);
    assert.ok("normaisAuto" in TIPOS.get("Poligono2D").props);
    assert.ok("zonaMorta" in TIPOS.get("Camara2D").props);
    assert.ok("abertura" in TIPOS.get("Luz2D").props);
    assert.ok("escalaGravidade" in TIPOS.get("CorpoDinamico2D").props);
  });

  // Cria projeto 2D real via MCP
  const pastaProj = join(obra, "Jogo2DAvancado");
  const criado = await mcp.chamar("oficina_criar", {
    pasta: pastaProj,
    nome: "Jogo 2D Avançado",
    tipo: "jogo2d",
  });
  assert.ok(!criado.isError, textoDe(criado));

  const CENA_COMPLETA = {
    formato: 1,
    raiz: {
      tipo: "No2D",
      nome: "Mundo2D",
      filhos: [
        {
          tipo: "Camara2D",
          nome: "CamaraPrincipal",
          props: {
            pos: [0, 0],
            altura: 10,
            zonaMorta: [1.5, 1],
            fundo: "#090d18",
            ambiente: "#1e2436",
          },
        },
        {
          tipo: "Ambiente2D",
          nome: "Atmosfera",
          props: { efeito: "vinheta", vinheta: 0.45 },
        },
        {
          tipo: "LuzDirecional2D",
          nome: "Sol2D",
          props: { cor: "#ffeed4", intensidade: 0.45, angulo: 35, elevacao: 1.0 },
        },
        {
          tipo: "Luz2D",
          nome: "Lanterna",
          props: {
            pos: [-3.5, 1.5],
            cor: "#ffd166",
            intensidade: 2.0,
            raio: 9,
            altura: 1.2,
            abertura: 65,
            suavidade: 0.3,
            rot: -15,
          },
        },
        {
          tipo: "Mapa2D",
          nome: "ChaoMapa",
          props: {
            pos: [-6, -4],
            linhas: "############\n#..........#",
            tamanho: 1,
            cor: "#64748b",
            normaisAuto: "arredondado",
            forcaNormais: 1.6,
          },
        },
        {
          tipo: "Forma2D",
          nome: "EsferaVolumetrica",
          props: {
            pos: [0, 0.5],
            forma: "circulo",
            tamanho: [2.4, 2.4],
            cor: "#e2e8f0",
            normaisAuto: "arredondado",
            forcaNormais: 1.8,
          },
        },
        {
          tipo: "Poligono2D",
          nome: "Cristal",
          props: {
            pos: [3.2, 0.5],
            formaPronta: "hexagono",
            raio: 1.1,
            cor: "#38bdf8",
            normaisAuto: "arredondado",
            forcaNormais: 1.8,
            sombra: true,
          },
        },
        {
          tipo: "Inimigo2D",
          nome: "Guarda",
          props: { pos: [2, -1.5], patrulha: 3, visao: 5, evitarBeiras: true },
          filhos: [
            {
              tipo: "Forma2D",
              nome: "CorpoVisual",
              props: { tamanho: [0.8, 1.1], cor: "#ef4444", normaisAuto: "arredondado" },
            },
          ],
        },
        {
          tipo: "Dialogo2D",
          nome: "DialogoVN",
          props: { tocarAoComecar: false },
        },
        {
          tipo: "MaoDoRato2D",
          nome: "MaoFisica",
          props: { ligada: true },
        },
      ],
    },
  };
  writeFileSync(join(pastaProj, "cenas", "principal.cena.json"), JSON.stringify(CENA_COMPLETA, null, 2));

  sv = await criarServidor({ porta: 0 });
  const projInfo = sv.API.juntar({ pasta: pastaProj });
  const aberto = sv.API.projeto({ id: projInfo.id });
  const urlJogo = `${aberto.enderecos.jogo}index.html`;
  const urlEditor = `${sv.url}#${projInfo.id}`;

  const pag = await abrir(urlJogo, { largura: 960, altura: 540 });
  try {
    const pronto = await pag.ate("window.__motor?.modo === '2d' && !!window.__arvore?.raiz", 20000);
    assert.ok(pronto, `Jogo 2D não arrancou. Consola: ${JSON.stringify(pag.consola)}`);

    await testar("2. Normais automáticas 2D + forcaNormais + LuzDirecional2D + cone Luz2D (píxeis WebGL2)", async () => {
      const res = await pag.avaliar(`(async () => {
        const { Desenho2D } = await import("./motor/r2d/desenho2d.js");
        const { gerarNormaisDeImagem, ajustarForcaNormais, gerarNormaisForma2D } = await import("./motor/r2d/normais2d.js");
        const canvas = document.createElement("canvas");
        canvas.width = 480;
        canvas.height = 320;
        canvas.style.cssText = "position:fixed;left:0;top:0;width:480px;height:320px;z-index:9999";
        document.body.append(canvas);
        const r = new Desenho2D(canvas);
        r.fundo = "#04060c";
        r.ambiente = [0.05, 0.05, 0.05];
        r.camara.altura = 6;

        // Sprite 2D (esfera/moeda desenhada em canvas) SEM mapa de normais manual
        const sprCanvas = document.createElement("canvas");
        sprCanvas.width = 96;
        sprCanvas.height = 96;
        const ctx = sprCanvas.getContext("2d");
        const grad = ctx.createRadialGradient(48, 48, 6, 48, 48, 42);
        grad.addColorStop(0, "#ffffff");
        grad.addColorStop(0.7, "#cbd5e1");
        grad.addColorStop(1, "#475569");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(48, 48, 42, 0, Math.PI * 2);
        ctx.fill();

        const normAuto = gerarNormaisDeImagem(sprCanvas, { modo: "arredondado", forca: 2.0 });
        const normPlano = ajustarForcaNormais(normAuto, 0);
        const normForte = ajustarForcaNormais(normAuto, 2.2);
        const texAuto = r.textura(sprCanvas, { normais: normAuto });
        const texPlano = r.textura(sprCanvas, { normais: normPlano });
        const texForte = r.textura(sprCanvas, { normais: normForte });
        const texForma = { t: r.disco.t, n: r.textura(gerarNormaisForma2D("circulo", 1.8)).t, largura: 64, altura: 64 };

        const ler = (px, py) => {
          const buf = new Uint8Array(4);
          r.gl.readPixels(px, canvas.height - 1 - py, 1, 1, r.gl.RGBA, r.gl.UNSIGNED_BYTE, buf);
          return (buf[0] + buf[1] + buf[2]) / 3;
        };

        const luz = r.luz({ x: -2.4, y: 0, cor: "#ffffff", intensidade: 1.8, raio: 8, altura: 0.7, sombra: false });
        const medirLados = (tex, lx) => {
          luz.x = lx;
          r.comecar(0);
          r.sprite(tex, 0, 0, 3.0, 3.0);
          r.apresentar();
          return { esq: ler(195, 160), dir: ler(285, 160) };
        };
        const autoEsq = medirLados(texAuto, -2.4);
        const autoDir = medirLados(texAuto, 2.4);
        const planoEsq = medirLados(texPlano, -2.4);
        const forteEsq = medirLados(texForte, -2.4);
        const formaEsq = medirLados(texForma, -2.4);
        const formaDir = medirLados(texForma, 2.4);

        // LuzDirecional2D (sol 2D): 0° (direita) vs 180° (esquerda)
        luz.visivel = false;
        const sol = r.luzDirecional({ angulo: 0, elevacao: 0.5, cor: "#ffffff", intensidade: 1.4 });
        r.comecar(0);
        r.sprite(texForma, 0, 0, 3.0, 3.0);
        r.apresentar();
        const sol0 = { esq: ler(195, 160), dir: ler(285, 160) };
        sol.angulo = 180;
        r.comecar(0);
        r.sprite(texForma, 0, 0, 3.0, 3.0);
        r.apresentar();
        const sol180 = { esq: ler(195, 160), dir: ler(285, 160) };

        // Luz2D em modo cone/lanterna (abertura 50°, apontada para +X)
        sol.visivel = false;
        luz.visivel = true;
        luz.x = 0;
        luz.y = 0;
        luz.abertura = 50;
        luz.direcao = 0;
        luz.suavidade = 0.2;
        luz.altura = 1.5;
        r.comecar(0);
        r.retangulo(0, 0, 8, 5, "#ffffff");
        r.apresentar();
        const coneFrente = ler(330, 160);
        const coneTras = ler(150, 160);
        const coneCima = ler(240, 70);

        canvas.remove();
        return { autoEsq, autoDir, planoEsq, forteEsq, formaEsq, formaDir, sol0, sol180, coneFrente, coneTras, coneCima };
      })()`);

      assert.ok(res.autoEsq.esq > res.autoEsq.dir + 40, `NormaisAuto luz esq: ${JSON.stringify(res.autoEsq)}`);
      assert.ok(res.autoDir.dir > res.autoDir.esq + 40, `NormaisAuto luz dir: ${JSON.stringify(res.autoDir)}`);
      const difForte = res.forteEsq.esq - res.forteEsq.dir;
      const difPlano = res.planoEsq.esq - res.planoEsq.dir;
      assert.ok(difForte > difPlano + 25, `forcaNormais forte (${difForte}) devia superar plano (${difPlano})`);
      assert.ok(res.formaEsq.esq > res.formaEsq.dir + 40, `Forma2D normais esq: ${JSON.stringify(res.formaEsq)}`);
      assert.ok(res.formaDir.dir > res.formaDir.esq + 40, `Forma2D normais dir: ${JSON.stringify(res.formaDir)}`);
      assert.ok(res.sol0.dir > res.sol0.esq + 50, `LuzDirecional2D 0°: ${JSON.stringify(res.sol0)}`);
      assert.ok(res.sol180.esq > res.sol180.dir + 50, `LuzDirecional2D 180°: ${JSON.stringify(res.sol180)}`);
      assert.ok(res.coneFrente > res.coneTras + 60, `Cone frente (${res.coneFrente}) vs trás (${res.coneTras})`);
      assert.ok(res.coneFrente > res.coneCima + 60, `Cone frente (${res.coneFrente}) vs cima (${res.coneCima})`);
    });

    await testar("3. Captura visual da cena 2D (normais, sol 2D, cone de luz e Ambiente2D vinheta/sépia/CRT)", async () => {
      await pausa(300);
      guardarFoto("showcase-normais-luzes.png", await pag.imagem());

      const efeitos = await pag.avaliar(`(async () => {
        const a = window.__arvore;
        const amb = a.cena.obter("Atmosfera");
        const r = a.jogo.render;
        const gl = r.gl;
        const lerEsfera = () => {
          r.comecar(0);
          a.desenhar(1 / 60, 1);
          r.apresentar();
          const w = gl.canvas.width;
          const h = gl.canvas.height;
          const buf = new Uint8Array(4);
          // EsferaVolumetrica está em (0, 0.5), ligeiramente acima do centro do ecrã
          gl.readPixels(Math.floor(w * 0.48), Math.floor(h * 0.55), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf);
          return [...buf];
        };
        amb.efeito = "nenhum";
        const pNormal = lerEsfera();

        amb.efeito = "sepia";
        const pSepia = lerEsfera();

        amb.efeito = "crt";
        const pCrt = lerEsfera();
        await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
        return { pNormal, pSepia, pCrt };
      })()`);
      guardarFoto("showcase-ambiente-crt.png", await pag.imagem());
      assert.ok(efeitos.pSepia[0] > efeitos.pSepia[2] + 15, `Sépia esperado R > B: ${JSON.stringify(efeitos.pSepia)}`);
      await pag.avaliar(`(() => {
        const amb = window.__arvore.cena.obter("Atmosfera");
        amb.efeito = "vinheta";
      })()`);
    });

    await testar("4. Camara2D: ativar() entre múltiplas câmaras e zonaMorta (drag margin)", async () => {
      const res = await pag.avaliar(`(async () => {
        const { Camara2D, No2D } = await import("./motor/cena/index.js");
        const a = window.__arvore;
        const cam1 = a.cena.obter("CamaraPrincipal");
        const alvo = new No2D("AlvoTeste", { pos: [0, 0] });
        const cam2 = new Camara2D("CamaraSecundaria", {
          ativa: false,
          pos: [0, 0],
          seguir: "AlvoTeste",
          suavizar: 0,
          zonaMorta: [2, 2],
          altura: 8,
        });
        a.cena.juntar(alvo);
        a.cena.juntar(cam2);

        let sinalAtivada = 0;
        cam2.sinal("ativada").ligar(() => sinalAtivada++);
        cam2.ativar();
        const cam1Depois = cam1.ativa;
        const cam2Depois = cam2.ativa;

        cam2.desenhar(1 / 60);
        const x0 = a.jogo.render.camara.x;
        alvo.pos[0] = 1.2;
        cam2.desenhar(1 / 60);
        const xDentro = a.jogo.render.camara.x;
        alvo.pos[0] = 4.5;
        cam2.desenhar(1 / 60);
        const xFora = a.jogo.render.camara.x;

        cam1.ativar();
        cam2.libertar();
        alvo.libertar();
        return { sinalAtivada, cam1Depois, cam2Depois, x0, xDentro, xFora };
      })()`);
      assert.equal(res.sinalAtivada, 1);
      assert.equal(res.cam1Depois, false);
      assert.equal(res.cam2Depois, true);
      assert.ok(Math.abs(res.xDentro - res.x0) < 0.01, `Zona morta devia segurar câmara: ${res.x0} -> ${res.xDentro}`);
      assert.ok(Math.abs(res.xFora - 2.5) < 0.05, `Fora da zona morta devia ir para ~2.5, foi ${res.xFora}`);
    });

    await testar("5. Inimigo2D: patrulha, vira nas beiras sem cair, vê/persegue/ataca e ferir()/morreu", async () => {
      const res = await pag.avaliar(`(async () => {
        const { CorpoFixo2D, Inimigo2D, Personagem2D } = await import("./motor/cena/index.js");
        const a = window.__arvore;
        const plataforma = new CorpoFixo2D("PlatIsolada", { pos: [20, 0], tamanho: [4, 0.5] });
        const inimigo = new Inimigo2D("Slime", {
          pos: [20.8, 1.0],
          velocidade: 3.5,
          patrulha: 8,
          evitarBeiras: true,
          visao: 5,
          alcanceAtaque: 1.2,
          vida: 25,
          dano: 10,
          cadencia: 0.2,
        });
        a.cena.juntar(plataforma);
        a.cena.juntar(inimigo);

        const eventos = [];
        for (const s of ["viu", "perdeu", "atacou", "ferido", "morreu"]) {
          inimigo.sinal(s).ligar((...args) => eventos.push({ s, n: args.length }));
        }

        await new Promise((r) => setTimeout(r, 1400));
        const yDepoisPatrulha = inimigo.mundo2d.y;
        const xDepoisPatrulha = inimigo.mundo2d.x;

        const jogador = new Personagem2D("HeroiTeste", { pos: [20, 1.0], controlado: true });
        a.cena.juntar(jogador);
        await new Promise((r) => setTimeout(r, 450));
        const viu = eventos.some((e) => e.s === "viu");

        jogador.porEm(inimigo.mundo2d.x + 0.5, inimigo.mundo2d.y);
        await new Promise((r) => setTimeout(r, 350));
        const atacou = eventos.some((e) => e.s === "atacou");

        inimigo.destruirAoMorrer = true;
        inimigo.ferir(10);
        const vidaMeio = inimigo.vidaAtual;
        inimigo.ferir(20);
        const morto = inimigo.morto;
        const estadoFinal = inimigo.estado;
        await new Promise((r) => setTimeout(r, 80));
        const libertado = !!inimigo.libertado;

        jogador.libertar();
        plataforma.libertar();
        return {
          yDepoisPatrulha,
          xDepoisPatrulha,
          viu,
          atacou,
          vidaMeio,
          morto,
          libertado,
          estadoFinal,
          ferido: eventos.filter((e) => e.s === "ferido").length,
          morreu: eventos.filter((e) => e.s === "morreu").length,
        };
      })()`);
      assert.ok(res.yDepoisPatrulha > 0.2, `Inimigo caiu da beira! y=${res.yDepoisPatrulha}`);
      assert.ok(res.xDepoisPatrulha >= 17.5 && res.xDepoisPatrulha <= 22.5, `Inimigo saiu da plataforma: x=${res.xDepoisPatrulha}`);
      assert.ok(res.viu, "Inimigo2D devia ter emitido sinal «viu»");
      assert.ok(res.atacou, "Inimigo2D devia ter emitido sinal «atacou»");
      assert.equal(res.vidaMeio, 15);
      assert.equal(res.morto, true);
      assert.equal(res.libertado, true);
      assert.equal(res.estadoFinal, "morto");
      assert.equal(res.ferido, 2);
      assert.equal(res.morreu, 1);
    });

    await testar("6. RPG 2D: ordenarPorY (Y-Sort) troca automaticamente quem fica à frente", async () => {
      const res = await pag.avaliar(`(async () => {
        const { No2D, Forma2D } = await import("./motor/cena/index.js");
        const a = window.__arvore;
        const grupo = new No2D("GrupoRPG", { ordenarPorY: true, camada: 5 });
        const arvore = new Forma2D("Arvore", { pos: [0, 0], tamanho: [2, 2], cor: "#10b981", semLuz: true });
        const heroi = new Forma2D("HeroiRPG", { pos: [0, -0.4], tamanho: [1.5, 1.5], cor: "#ef4444", semLuz: true });
        grupo.juntar(arvore);
        grupo.juntar(heroi);
        a.cena.juntar(grupo);

        const camFrente = heroi.mundo2d.camada > arvore.mundo2d.camada;
        const r = a.jogo.render;
        const gl = r.gl;
        const lerCentro = () => {
          r.comecar(0);
          a.desenhar(1 / 60, 1);
          r.apresentar();
          const buf = new Uint8Array(4);
          gl.readPixels(Math.floor(gl.canvas.width / 2), Math.floor(gl.canvas.height / 2), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf);
          return [...buf];
        };
        const corQuandoFrente = lerCentro(); // vermelho (herói) por cima
        heroi.pos[1] = 0.4; // vai para trás da árvore (Y maior)
        const camTras = heroi.mundo2d.camada < arvore.mundo2d.camada;
        const corQuandoTras = lerCentro(); // verde (árvore) por cima

        grupo.libertar();
        return { camFrente, camTras, corQuandoFrente, corQuandoTras };
      })()`);
      assert.equal(res.camFrente, true, "Herói mais abaixo (Y menor) devia ter camada maior");
      assert.equal(res.camTras, true, "Herói mais acima (Y maior) devia ter camada menor");
      assert.ok(res.corQuandoFrente[0] > res.corQuandoFrente[1] + 40, `Esperado vermelho à frente: ${JSON.stringify(res.corQuandoFrente)}`);
      assert.ok(res.corQuandoTras[1] > res.corQuandoTras[0] + 40, `Esperado verde à frente: ${JSON.stringify(res.corQuandoTras)}`);
    });

    await testar("7. Visual Novel & RPG: Dialogo2D com máquina de escrever, escolhas ramificadas, eventos e limpeza DOM", async () => {
      const res = await pag.avaliar(`(async () => {
        const a = window.__arvore;
        const dlg = a.cena.obter("DialogoVN");
        const reg = { falou: 0, escolheu: null, evento: null, acabou: 0 };
        dlg.sinal("falou").ligar(() => reg.falou++);
        dlg.sinal("escolheu").ligar((idx, txt) => (reg.escolheu = { idx, txt }));
        dlg.sinal("evento").ligar((nome, val) => (reg.evento = { nome, val }));
        dlg.sinal("acabou").ligar(() => reg.acabou++);

        dlg.velocidade = 50;
        dlg.iniciar([
          {
            etiqueta: "intro",
            quem: "Lyra",
            texto: "Escolhe o teu caminho na Oficina 2D!",
            escolhas: [
              { texto: "Explorar o castelo", irPara: "castelo", evento: "rota_castelo" },
              { texto: "Ficar na vila", irPara: "vila" },
            ],
          },
          { etiqueta: "castelo", quem: "Lyra", texto: "Entraste no castelo iluminado!", terminar: true },
          { etiqueta: "vila", quem: "Lyra", texto: "A vila está calma.", terminar: true },
        ]);
        const abertoInicio = dlg.aberto;
        // 1º avancar() completa o texto e mostra botões de escolha
        dlg.avancar();
        const botoes = document.querySelectorAll(".oficina-dialogo-2d button").length;
        return { abertoInicio, botoes, reg };
      })()`);
      assert.equal(res.abertoInicio, true);
      assert.equal(res.botoes, 2, "Dialogo2D devia mostrar 2 botões de escolha");
      guardarFoto("showcase-visual-novel.png", await pag.imagem());

      const fim = await pag.avaliar(`(() => {
        const dlg = window.__arvore.cena.obter("DialogoVN");
        let escolheu = null;
        let evento = null;
        let acabou = 0;
        dlg.sinal("escolheu").ligar((idx, txt) => (escolheu = { idx, txt }));
        dlg.sinal("evento").ligar((nome) => (evento = nome));
        dlg.sinal("acabou").ligar(() => acabou++);
        // Clica no botão 0 ("Explorar o castelo")
        document.querySelectorAll(".oficina-dialogo-2d button")[0].click();
        const etiquetaDestino = dlg.falaAtual?.etiqueta;
        const textoDestino = dlg.falaAtual?.texto;
        // Completa texto e fecha no fim
        dlg.avancar();
        dlg.avancar();
        const domRestante = document.querySelectorAll(".oficina-dialogo-2d").length;
        return { escolheu, evento, etiquetaDestino, textoDestino, abertoFim: dlg.aberto, acabou, domRestante };
      })()`);
      assert.equal(fim.etiquetaDestino, "castelo");
      assert.equal(fim.evento, "rota_castelo");
      assert.equal(fim.escolheu?.idx, 0);
      assert.equal(fim.abertoFim, false);
      assert.equal(fim.acabou, 1);
      assert.equal(fim.domRestante, 0, "DOM do Dialogo2D devia ser removido ao fechar");
    });

    await testar("8. Simulação de física 2D: Junta2D (dobradiça pêndulo, motor, mola), escalaGravidade e agarrar com rato", async () => {
      const res = await pag.avaliar(`(async () => {
        const { CorpoDinamico2D, Junta2D } = await import("./motor/cena/index.js");
        const a = window.__arvore;
        const f = a.jogo.fisica;

        // A) Pêndulo: dobradiça presa ao mundo em (-15, 5), peso em (-13, 5) (raio 2m)
        const pesoPendulo = new CorpoDinamico2D("PesoPendulo", { pos: [-13, 5], forma: "bola", raio: 0.4, densidade: 2 });
        const dobradica = new Junta2D("PivoPendulo", { pos: [-15, 5], tipo: "dobradica", peca: "PesoPendulo" });
        a.cena.juntar(pesoPendulo);
        a.cena.juntar(dobradica);

        // B) Roda motorizada: dobradiça com motor de velocidade 360°/s
        const roda = new CorpoDinamico2D("RodaMotor", { pos: [-22, 5], tamanho: [1.2, 0.4], densidade: 1 });
        const motorJunta = new Junta2D("MotorRoda", {
          pos: [-22, 5],
          tipo: "dobradica",
          peca: "RodaMotor",
          motor: "velocidade",
          alvo: 360,
          forca: 120,
        });
        a.cena.juntar(roda);
        a.cena.juntar(motorJunta);

        // C) Mola 2D: peso suspenso por mola em (-28, 5)
        const pesoMola = new CorpoDinamico2D("PesoMola", { pos: [-28, 3.5], forma: "bola", raio: 0.4, densidade: 1 });
        const mola = new Junta2D("MolaTeste", {
          pos: [-28, 5],
          tipo: "mola",
          peca: "PesoMola",
          comprimento: 1.5,
          rigidez: 90,
          amortecimento: 5,
        });
        a.cena.juntar(pesoMola);
        a.cena.juntar(mola);

        // D) Balão (escalaGravidade: -1) e massa > 0
        const balao = new CorpoDinamico2D("Balao", { pos: [-34, 0], forma: "bola", raio: 0.5, escalaGravidade: -1, amortecimentoLinear: 0.5 });
        a.cena.juntar(balao);
        const massaBalao = balao.massa;

        // E) Agarrar corpo com emPonto() + agarrar() + puxar() (como MaoDoRato2D)
        const caixaRato = new CorpoDinamico2D("CaixaRato", { pos: [-40, 0], tamanho: [1.2, 1.2], escalaGravidade: 0 });
        a.cena.juntar(caixaRato);
        await new Promise((r) => setTimeout(r, 80));
        const achadoPonto = f.emPonto(-40, 0);
        const garra = achadoPonto ? f.agarrar(achadoPonto, [-40, 0], { forca: 400, rigidez: 250, amortecimento: 20 }) : null;
        if (garra) garra.puxar(-37, 2);

        await new Promise((r) => setTimeout(r, 700));

        const distPendulo = Math.hypot(pesoPendulo.x - -15, pesoPendulo.y - 5);
        const penduloOscilou = pesoPendulo.y < 4.5 && Math.abs(distPendulo - 2.0) < 0.25;
        const rodaGirou = Math.abs(roda.rot) > 25;
        const molaSegurou = pesoMola.y > 1.0 && pesoMola.y < 4.8;
        const balaoSubiu = balao.y > 1.5;
        const caixaPuxada = caixaRato.x > -38.5 && caixaRato.y > 0.8;

        garra?.remover();
        for (const n of [dobradica, pesoPendulo, motorJunta, roda, mola, pesoMola, balao, caixaRato]) n.libertar();
        return {
          distPendulo,
          penduloOscilou,
          rodaRot: roda.rot,
          rodaGirou,
          molaY: pesoMola.y,
          molaSegurou,
          balaoY: balao.y,
          balaoSubiu,
          massaBalao,
          achouNoPonto: achadoPonto?.dados?.no?.nome ?? null,
          caixaPos: [caixaRato.x, caixaRato.y],
          caixaPuxada,
        };
      })()`);
      assert.ok(res.penduloOscilou, `Pêndulo 2D falhou: dist=${res.distPendulo}`);
      assert.ok(res.rodaGirou, `Motor de dobradiça 2D não rodou: rot=${res.rodaRot}`);
      assert.ok(res.molaSegurou, `Mola 2D não segurou o peso: y=${res.molaY}`);
      assert.ok(res.balaoSubiu && res.massaBalao > 0, `Balão (escalaGravidade:-1) falhou: y=${res.balaoY}, m=${res.massaBalao}`);
      assert.equal(res.achouNoPonto, "CaixaRato", `emPonto devia encontrar CaixaRato, achou ${res.achouNoPonto}`);
      assert.ok(res.caixaPuxada, `Agarrar/puxar 2D não moveu a caixa: ${JSON.stringify(res.caixaPos)}`);
    });

    await testar("9. Consola do jogo 2D limpa (0 erros JS/WebGL)", () => {
      const erros = pag.consola.filter((c) => c.tipo === "erro" && !/favicon/.test(c.texto));
      assert.equal(erros.length, 0, JSON.stringify(erros));
    });
  } finally {
    await pag.fechar();
  }

  // Teste no Editor real
  const pagEd = await abrir(urlEditor, { largura: 1280, altura: 760, quadros: true });
  try {
    await testar("10. Editor real: botão «Ver pela câmara da cena» funciona com Camara2D + gizmos visíveis", async () => {
      await pagEd.ate("document.querySelector('button[title*=\"Ver pela câmara\"]') !== null", 20000);
      await pausa(1000);

      const estadoAntes = await pagEd.avaliar(`(() => {
        const bt = document.querySelector('button[title*="Ver pela câmara"]');
        if (!bt) return { achou: false };
        bt.click();
        return { achou: true, pressed: bt.getAttribute("aria-pressed") };
      })()`);
      await pausa(400);
      const pressedDepois = await pagEd.avaliar(
        `document.querySelector('button[title*="Ver pela câmara"]')?.getAttribute("aria-pressed")`,
      );
      assert.ok(estadoAntes.achou, "Botão «Ver pela câmara da cena» não encontrado");
      assert.equal(pressedDepois, "true", `Botão câmara devia ficar premido (true), ficou ${pressedDepois}`);

      guardarFoto("showcase-editor-2d-camara.png", await pagEd.imagem());

      await pagEd.avaliar(`document.querySelector('button[title*="Ver pela câmara"]')?.click()`);
      await pausa(250);
      const pressedDesligado = await pagEd.avaliar(
        `document.querySelector('button[title*="Ver pela câmara"]')?.getAttribute("aria-pressed")`,
      );
      assert.equal(pressedDesligado, "false");
      const errosEd = pagEd.consola.filter((c) => c.tipo === "erro" && !/favicon/.test(c.texto));
      assert.equal(errosEd.length, 0, JSON.stringify(errosEd));
    });
  } finally {
    await pagEd.fechar();
  }

  await testar("11. oficina_verificar (medir + fugas: 5) com todos os novos nós 2D", async () => {
    const fugas = await mcp.chamar("oficina_verificar", { projeto: pastaProj, medir: true, fugas: 5 });
    const txt = textoDe(fugas);
    assert.ok(!fugas.isError, txt);
    assert.ok(txt.includes("SEM FUGAS"), txt);
    assert.ok(!txt.includes("undefined"), txt);
  });
} finally {
  sv?.parar();
  fechar();
  mcp.fechar();
  rmSync(obra, { recursive: true, force: true });
}

console.log(`\nResumo 2D avançado: ${passou} passaram, ${falhou} falharam.`);
if (falhas.length) {
  for (const f of falhas) console.error(`  - ${f.nome}: ${f.msg}`);
  process.exit(1);
}
