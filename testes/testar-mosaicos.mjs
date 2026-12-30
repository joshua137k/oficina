// Tileset, bordas automáticas (autotile) e pintura de um Mapa2D: as contas, o jogo a correr, o editor com o rato
// e o teclado, o MCP, o verificador e as fugas. Os tilesets fazem-se em imagens-de-mosaicos.mjs.
//   node Oficina/testes/testar-mosaicos.mjs [pasta-para-fotos]
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Mapa } from "../motores/GameEngine/motor/r2d/mapa.js";
import {
  comMosaico,
  lerMosaicos,
  mosaicosDaImagem,
  pecaDeBorda,
  verTileset,
} from "../motores/GameEngine/motor/r2d/mosaicos.js";
import { CASAS_NO_MAXIMO, GrelhaDoMapa } from "../programa/editor/grelha-do-mapa.js";
import {
  COLUNAS,
  LINHAS,
  corDaPeca,
  normaisDeMedir,
  tilesetBonito,
  tilesetDeMedir,
} from "./imagens-de-mosaicos.mjs";

const pastaFotos = process.argv[2] || null;
if (pastaFotos) mkdirSync(pastaFotos, { recursive: true });
const obra = mkdtempSync(join(tmpdir(), "oficina-mosaicos-"));
process.env.OFICINA_CASA = join(obra, "casa");
mkdirSync(process.env.OFICINA_CASA);

const { Filho } = await import("../programa/nucleo/filho.mjs");
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const nucleo = join(dirname(fileURLToPath(import.meta.url)), "..", "programa", "nucleo");
const mcp = new Filho("oficina", join(nucleo, "mcp.mjs"));

let passou = 0;
const falhas = [];
async function testar(nome, fn) {
  try {
    await fn();
    passou++;
    console.log("  OK     ", nome);
  } catch (erro) {
    falhas.push(nome);
    console.error("  FALHOU ", nome, "->", erro?.message ?? erro);
  }
}
const textoDe = (resposta) => (resposta?.content ?? []).map((parte) => parte.text ?? "").join("\n");
const foto = async (pagina, nome) => {
  if (pastaFotos) writeFileSync(join(pastaFotos, nome + ".png"), await pagina.imagem());
};
const semErros = (pagina) => {
  const erros = pagina.consola.filter(({ tipo, texto }) => tipo === "erro" && !/favicon/.test(texto));
  assert.equal(erros.length, 0, JSON.stringify(erros));
};

// ---------- as cenas ----------
const MAPA = ["........", ".###..#.", ".###..#.", ".###..#.", "......P.", ".#.===~.", "........"];
const PROPS_DO_MAPA = {
  pos: [-4, -3],
  linhas: MAPA.join("\n"),
  tileset: "recursos/medir.png",
  grelha: [COLUNAS, LINHAS],
  mosaicos: "#: auto 0,0\n=: 4,0\n~: 5,1",
  pixelado: true,
  semLuz: true,
};
const cenaCom = (props, filhos = []) => ({
  formato: 1,
  raiz: {
    tipo: "No2D",
    nome: "Mundo",
    filhos: [
      { tipo: "Camara2D", nome: "Camara", props: { altura: 12, fundo: "#101828", ambiente: "#ffffff" } },
      { tipo: "Mapa2D", nome: "Mapa", props, filhos },
      { tipo: "Forma2D", nome: "Caixa", props: { pos: [6.5, 0], cor: "#f43f5e" } },
    ],
  },
});

// ---------- 1. as contas ----------
await testar("1. a peça de borda sai dos quatro lados (16 combinações, todas diferentes)", () => {
  const vistas = new Set();
  for (let i = 0; i < 16; i++) {
    const lados = { cima: !!(i & 1), direita: !!(i & 2), baixo: !!(i & 4), esquerda: !!(i & 8) };
    vistas.add(pecaDeBorda(lados).join());
  }
  assert.equal(vistas.size, 16);
  const nada = { cima: false, direita: false, baixo: false, esquerda: false };
  assert.deepEqual(pecaDeBorda(nada), [3, 3]);
  assert.deepEqual(pecaDeBorda({ ...nada, direita: true, baixo: true }), [0, 0]);
  assert.deepEqual(pecaDeBorda({ cima: true, direita: true, baixo: true, esquerda: true }), [1, 1]);
  assert.deepEqual(pecaDeBorda({ ...nada, cima: true, esquerda: true }), [2, 2]);
});

await testar("2. ler e escrever «mosaicos», e dizer o que está mal", () => {
  const { mosaicos, erros } = lerMosaicos("#: auto 0,0\n=:4,0 ; ::1, 2\n\n");
  assert.deepEqual(erros, []);
  assert.deepEqual(mosaicos["#"], { coluna: 0, linha: 0, bordas: true });
  assert.deepEqual(mosaicos[":"], { coluna: 1, linha: 2, bordas: false });
  assert.equal(lerMosaicos("# 0 0").erros.length, 1);
  assert.equal(comMosaico("#: 1,1", "a", { coluna: 2, linha: 3, bordas: true }), "#: 1,1\na: auto 2,3");
  assert.equal(comMosaico("#: 1,1", "#", null), "");
  const props = { tileset: "t.png", grelha: [8, 4], mosaicos: "#: auto 5,0\n=: 7,3" };
  assert.match(verTileset(props).erros.join(), /«#».*sai da imagem/);
  assert.equal(verTileset({ ...props, mosaicos: "=: 7,3" }).erros.length, 0);
  assert.equal(verTileset({ ...props, tileset: "" }).avisos.length, 1);
});

await testar("3. a grelha de texto: crescer, encher e apagar sem mexer nas outras casas", () => {
  const grelha = new GrelhaDoMapa("#..\n#.#");
  assert.equal(grelha.por([-2, -1], "a"), true);
  assert.deepEqual(grelha.origem, [-2, -1]);
  assert.equal(grelha.texto(), "..#..\n..#.#\na....");
  assert.equal(grelha.ler([0, 0]), "#");
  assert.equal(grelha.ler([2, 0]), "#");
  assert.equal(grelha.por([50, 50], "."), false);
  assert.equal(grelha.por([1, 1], "."), false);
  const cheia = new GrelhaDoMapa("....\n.##.\n....");
  cheia.encher([0, 0], "x");
  assert.equal(cheia.texto(), "xxxx\nx##x\nxxxx");
  cheia.encher([9, 9], "y");
  assert.equal(cheia.texto(), "xxxx\nx##x\nxxxx");
  const longe = new GrelhaDoMapa("#");
  assert.equal(longe.por([CASAS_NO_MAXIMO, 1], "#"), false);
  assert.equal(longe.recusou, true);
  assert.equal(longe.texto(), "#");
  const presa = new GrelhaDoMapa("#", { paraTras: false });
  assert.equal(presa.por([-1, 0], "#"), false);
  assert.equal(presa.por([1, 0], "#"), true);
});

await testar("4. o tileset não mexe na colisão, nas sombras nem nas marcas do Mapa", () => {
  const textura = { largura: 128, altura: 64 };
  const base = { "#": { solido: true, sombra: true }, "=": { solido: true } };
  const daImagem = mosaicosDaImagem({ ...PROPS_DO_MAPA }, textura);
  const com = Object.fromEntries(Object.entries(base).map(([k, v]) => [k, { ...v, ...daImagem[k] }]));
  const semTileset = new Mapa({ linhas: MAPA, mosaicos: base });
  const comTileset = new Mapa({ linhas: MAPA, mosaicos: com });
  assert.deepEqual(comTileset._solidos, semTileset._solidos);
  assert.deepEqual(comTileset._sombras, semTileset._sombras);
  assert.deepEqual(comTileset.marcas("P"), semTileset.marcas("P"));
  const solto = new Mapa({ linhas: ["#"], mosaicos: { "#": { quadro: [1, 2, 3, 4] } } });
  assert.deepEqual(solto.quadroDe(solto.mosaicos["#"], 0, 0), [1, 2, 3, 4]);
});

let servidor = null;
try {
  // ---------- o projeto ----------
  const projeto = join(obra, "JogoDeMosaicos");
  const criado = await mcp.chamar("oficina_criar", { pasta: projeto, nome: "Mosaicos", tipo: "jogo2d" });
  assert.ok(!criado.isError, textoDe(criado));
  mkdirSync(join(projeto, "recursos"), { recursive: true });
  writeFileSync(join(projeto, "recursos", "medir.png"), tilesetDeMedir());
  writeFileSync(join(projeto, "recursos", "normais.png"), normaisDeMedir());
  writeFileSync(join(projeto, "recursos", "terra.png"), tilesetBonito());
  const cena = join(projeto, "cenas", "principal.cena.json");
  const gravar = (dados) => writeFileSync(cena, JSON.stringify(dados, null, 2));
  gravar(cenaCom(PROPS_DO_MAPA));

  await testar("5. MCP: oficina_tipos explica o tileset e oficina_cena_mudar recusa o que não percebe", async () => {
    const tipos = textoDe(await mcp.chamar("oficina_tipos", { tipo: "Mapa2D" }));
    for (const dito of ["tileset", "mosaicos", "grelha", "auto 0,0", "3,3 é um bloco sozinho"])
      assert.ok(tipos.includes(dito), `falta «${dito}» em: ${tipos.slice(0, 1500)}`);
    const mudar = (props) =>
      mcp.chamar("oficina_cena_mudar", {
        projeto,
        cena: "cenas/principal.cena.json",
        operacoes: [{ op: "definir", no: "Mapa", props }],
      });
    const mau = await mudar({ mosaicos: "# zero zero" });
    assert.ok(mau.isError && /não percebo/.test(textoDe(mau)), textoDe(mau));
    const bom = await mudar({ mosaicos: PROPS_DO_MAPA.mosaicos });
    assert.ok(!bom.isError, textoDe(bom));
  });

  await testar("6. oficina_verificar aponta um mosaico fora da imagem", async () => {
    gravar(cenaCom({ ...PROPS_DO_MAPA, mosaicos: "#: auto 6,0" }));
    const mal = textoDe(await mcp.chamar("oficina_verificar", { projeto }));
    assert.match(mal, /sai da imagem/);
    gravar(cenaCom(PROPS_DO_MAPA));
    const bem = textoDe(await mcp.chamar("oficina_verificar", { projeto }));
    assert.doesNotMatch(bem, /sai da imagem|tileset/);
  });

  servidor = await criarServidor({ porta: 0 });
  const { id } = servidor.API.juntar({ pasta: projeto });
  const aberto = servidor.API.projeto({ id });

  // ---------- no jogo ----------
  const jogo = await abrir(`${aberto.enderecos.jogo}index.html`, { largura: 960, altura: 720 });
  try {
    assert.ok(
      await jogo.ate("window.__motor?.modo === '2d' && !!window.__arvore?.cena?.obter('Mapa')", 20000),
      `o jogo não arrancou: ${JSON.stringify(jogo.consola)}`,
    );
    // casas: [coluna, fila] a contar de baixo. Devolve a cor no centro de cada uma
    await jogo.avaliar(`globalThis.coresEm = (casas) => {
      const { jogo: j, cena } = window.__arvore;
      const { render: r } = j;
      const { gl } = r;
      const mapa = cena.obter("Mapa");
      r.comecar(0);
      window.__arvore.desenhar(1 / 60, 1);
      r.apresentar();
      const [meiaL, meiaA] = r.meiaVista();
      return casas.map(([coluna, fila]) => {
        const x = mapa.mundo[0] + (coluna + 0.5) * mapa.tamanho - r.camara.x;
        const y = mapa.mundo[1] + (fila + 0.5) * mapa.tamanho - r.camara.y;
        const cor = new Uint8Array(4);
        const px = Math.floor((x / meiaL + 1) / 2 * gl.canvas.width);
        const py = Math.floor((y / meiaA + 1) / 2 * gl.canvas.height);
        gl.readPixels(px, py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, cor);
        return [...cor].slice(0, 3);
      });
    }`);
    const cores = (casas) => jogo.avaliar(`coresEm(${JSON.stringify(casas)})`);
    const perto = (a, b, folga = 3) => a.every((n, i) => Math.abs(n - b[i]) <= folga);

    await testar("7. píxeis: um quadrado, a coluna, a peça só, o mosaico simples e o vazio", async () => {
      // casa do mapa → peça da imagem
      const esperado = [
        [[1, 5], [0, 0]],
        [[2, 5], [1, 0]],
        [[3, 5], [2, 0]],
        [[1, 4], [0, 1]],
        [[2, 4], [1, 1]],
        [[3, 4], [2, 1]],
        [[1, 3], [0, 2]],
        [[2, 3], [1, 2]],
        [[3, 3], [2, 2]],
        [[6, 5], [3, 0]],
        [[6, 4], [3, 1]],
        [[6, 3], [3, 2]],
        [[1, 1], [3, 3]],
        [[3, 1], [4, 0]],
        [[5, 1], [4, 0]],
        [[6, 1], [5, 1]],
      ];
      const lidas = await cores(esperado.map(([casa]) => casa));
      esperado.forEach(([casa, peca], i) => {
        const certa = corDaPeca(...peca);
        assert.ok(perto(lidas[i], certa), `casa ${casa}: ${lidas[i]}, e a peça ${peca} é ${certa}`);
      });
      const [vazia, marca] = await cores([[0, 0], [6, 2]]);
      assert.ok(perto(vazia, [16, 24, 40]) && perto(marca, [16, 24, 40]), `${vazia} / ${marca}`);
    });

    await testar("8. píxeis: a fila (peças da linha 3) e a borda muda quando o mapa muda", async () => {
      await jogo.avaliar(`window.__arvore.cena.obter("Mapa").definir("linhas", "###.\\n....\\n.#.."); null`);
      const [a, b, c, so] = await cores([[0, 2], [1, 2], [2, 2], [1, 0]]);
      assert.ok(perto(a, corDaPeca(0, 3)) && perto(b, corDaPeca(1, 3)), `${a} ${b}`);
      assert.ok(perto(c, corDaPeca(2, 3)) && perto(so, corDaPeca(3, 3)), `${c} ${so}`);
      await jogo.avaliar(`window.__arvore.cena.obter("Mapa").definir("linhas", "###.\\n.#..\\n.#.."); null`);
      const [meio, coluna] = await cores([[1, 2], [1, 1]]);
      assert.ok(perto(meio, corDaPeca(1, 0)) && perto(coluna, corDaPeca(3, 1)), `${meio} ${coluna}`);
    });

    await testar("9. sem tileset fica como era: cor por letra, e a cor base não tinge os mosaicos", async () => {
      const lido = await jogo.avaliar(`(() => {
        const mapa = window.__arvore.cena.obter("Mapa");
        mapa.definir("linhas", "#=.");
        const com = coresEm([[0, 0], [1, 0]]);
        mapa.definir("cores", "=:#ff0000");
        const tingido = coresEm([[1, 0]])[0];
        mapa.definir("tileset", "");
        const sem = coresEm([[0, 0], [1, 0]]);
        return { com, tingido, sem };
      })()`);
      assert.ok(perto(lido.com[0], corDaPeca(3, 3)), `${lido.com}`);
      assert.ok(perto(lido.tingido, [corDaPeca(4, 0)[0], 0, 0]), `${lido.tingido}`);
      assert.ok(perto(lido.sem[0], [0x5c, 0x6f, 0x8c]) && perto(lido.sem[1], [255, 0, 0]), `${lido.sem}`);
    });

    await testar("10. colisão igual com e sem tileset, e um peso pousa no mesmo sítio", async () => {
      const lido = await jogo.avaliar(`(async () => {
        const { CorpoDinamico2D } = await import("./motor/cena/index.js");
        const { cena, jogo: j } = window.__arvore;
        const mapa = cena.obter("Mapa");
        mapa.definir("linhas", ${JSON.stringify(MAPA.join("\n"))});
        const medir = async (tileset) => {
          mapa.definir("tileset", tileset);
          const peso = new CorpoDinamico2D("Peso", { pos: [-2, 4.5], tamanho: [0.6, 0.6] });
          cena.juntar(peso);
          await new Promise((ok) => setTimeout(ok, 1500));
          const { y } = peso.mundo2d;
          peso.libertar();
          return { y, corpos: mapa._corpos.length, solidos: JSON.stringify(mapa._mapa._solidos) };
        };
        return [await medir(""), await medir("recursos/medir.png")];
      })()`);
      const [sem, com] = lido;
      assert.equal(com.corpos, sem.corpos);
      assert.equal(com.solidos, sem.solidos);
      assert.ok(Math.abs(com.y - sem.y) < 0.01, `pousou em ${sem.y} e em ${com.y}`);
      assert.ok(Math.abs(com.y - 3.3) < 0.05, `o peso devia parar em 3,3 e está em ${com.y}`);
    });

    await testar("11. mapa de normais do tileset: cada mosaico responde à luz com as normais dele", async () => {
      const lido = await jogo.avaliar(`(async () => {
        const { LuzDirecional2D } = await import("./motor/cena/index.js");
        const { cena, cenas } = window.__arvore;
        await cenas.ler("recursos/normais.png");
        const mapa = cena.obter("Mapa");
        const sol = new LuzDirecional2D("Sol", { angulo: 180, elevacao: 0.4, intensidade: 1, cor: "#ffffff" });
        cena.juntar(sol);
        cena.obter("Camara").ambiente = "#000000";
        mapa.definir("semLuz", false);
        mapa.definir("mosaicos", "a: 3,1\\nb: 4,1");
        mapa.definir("linhas", "ab");
        const semNormais = coresEm([[0, 0], [1, 0]]);
        mapa.definir("normais", "recursos/normais.png");
        const comNormais = coresEm([[0, 0], [1, 0]]);
        sol.libertar();
        cena.obter("Camara").ambiente = "#ffffff";
        return { semNormais, comNormais };
      })()`);
      const luz = ([cor], [base]) => cor / base;
      const [a, b] = [corDaPeca(3, 1), corDaPeca(4, 1)];
      const planas = lido.semNormais.map((cor, i) => luz(cor, [a, b][i]));
      const viradas = lido.comNormais.map((cor, i) => luz(cor, [a, b][i]));
      assert.ok(Math.abs(planas[0] - planas[1]) < 0.05, `sem normais: ${planas}`);
      assert.ok(viradas[0] > viradas[1] + 0.5, `com normais, a esquerda devia brilhar: ${viradas}`);
    });

    await testar("12. refazer o mapa 60 vezes não deixa texturas nem corpos para trás", async () => {
      const lido = await jogo.avaliar(`(() => {
        const { cena, jogo: j } = window.__arvore;
        const mapa = cena.obter("Mapa");
        const { gl } = j.render;
        let texturas = 0;
        const { createTexture, deleteTexture } = gl;
        gl.createTexture = (...a) => (texturas++, createTexture.apply(gl, a));
        gl.deleteTexture = (...a) => (texturas--, deleteTexture.apply(gl, a));
        mapa.definir("linhas", "ab\\n##");
        const corpos = mapa._corpos.length;
        for (let i = 0; i < 60; i++) mapa.definir("linhas", i % 2 ? "ab\\n##" : "ba\\n##");
        delete gl.createTexture;
        delete gl.deleteTexture;
        return { texturas, corpos, depois: mapa._corpos.length };
      })()`);
      assert.deepEqual(lido, { texturas: 0, corpos: 1, depois: 1 });
    });

    await testar("13. consola do jogo sem erros", () => semErros(jogo));
  } finally {
    await jogo.fechar();
  }

  await import("./mosaicos-no-editor.mjs").then(({ testarNoEditor }) =>
    testarNoEditor({ testar, foto, semErros, abrir, pausa, servidor, id, cena, gravar, cenaCom }),
  );

  await testar("31. oficina_verificar com 5 recargas: SEM FUGAS", async () => {
    gravar(cenaCom(PROPS_DO_MAPA));
    const dito = textoDe(await mcp.chamar("oficina_verificar", { projeto, medir: true, fugas: 5 }));
    assert.ok(dito.includes("SEM FUGAS"), dito);
    assert.ok(!dito.includes("undefined"), dito);
  });
  assert.ok(readFileSync(cena, "utf8").includes("Mapa2D"));
} finally {
  servidor?.parar();
  fechar();
  mcp.fechar();
  rmSync(obra, { recursive: true, force: true });
}

console.log(`\nMosaicos: ${passou} passaram, ${falhas.length} falharam.`);
if (falhas.length) process.exitCode = 1;
