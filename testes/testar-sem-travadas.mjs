// A meio do jogo o motor não pára à espera de um sombreador, não o compila duas vezes, e não lê a página a cada pergunta.
// Conta esperas, compilações e leituras, e não milissegundos: o resultado é o mesmo numa máquina rápida ou lenta.
//   node testes/testar-sem-travadas.mjs [--motor <pasta do GameEngine>]      (--motor serve para comparar com uma versão antiga)
import http from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const { abrir, fechar } = await import("../programa/nucleo/ver.mjs");
const posicao = process.argv.indexOf("--motor");
const MOTOR =
  posicao > 0
    ? process.argv[posicao + 1]
    : fileURLToPath(new URL("../motores/GameEngine/", import.meta.url));
const TIPOS = { ".js": "text/javascript", ".wasm": "application/wasm" };
const PAGINA =
  "<!doctype html><link rel=icon href='data:,'><body style='margin:0'><canvas width=1280 height=720></canvas>";

const servidor = http
  .createServer((pedido, resposta) => {
    const caminho = pedido.url.split("?")[0];
    if (caminho === "/") {
      resposta.writeHead(200, { "content-type": "text/html" });
      return resposta.end(PAGINA);
    }
    const ficheiro = join(MOTOR, caminho);
    if (!caminho.startsWith("/motor/") || !existsSync(ficheiro)) {
      resposta.writeHead(404);
      return resposta.end();
    }
    resposta.writeHead(200, { "content-type": TIPOS[extname(ficheiro)] ?? "application/octet-stream" });
    resposta.end(readFileSync(ficheiro));
  })
  .listen(0, "127.0.0.1");
await new Promise((pronto) => servidor.on("listening", pronto));

let certos = 0;
let falhados = 0;

/**
 * @param {string} nome
 * @param {boolean} passou
 * @param {unknown} [visto] O que se viu, para quando falha.
 */
function verifica(nome, passou, visto) {
  if (passou) certos++;
  else falhados++;
  console.log(passou ? `  certo  ${nome}` : `FALHOU   ${nome}  ${JSON.stringify(visto)}`);
}

// Na página ficam: R (o motor), esperas (quantas vezes se parou à espera da placa, por sítio), ligados (programas
// compilados), quadro() (desenha um fotograma e deixa a placa trabalhar) e ate(condicao) (desenha até ela ser verdade).
const PREPARAR = `
  const P = WebGL2RenderingContext.prototype;
  const esperas = { cor: 0, sombra: 0, ecra: 0 };
  const contas = { ligados: 0 };
  let paralelo = null;
  for (const [funcao, estado] of [["getProgramParameter", "LINK_STATUS"], ["getShaderParameter", "COMPILE_STATUS"]]) {
    const original = P[funcao];
    P[funcao] = function (objeto, qual) {
      paralelo ??= this.getExtension("KHR_parallel_shader_compile");
      if (qual === this[estado] && paralelo && !original.call(this, objeto, paralelo.COMPLETION_STATUS_KHR)) {
        const pilha = new Error().stack;
        esperas[/pos\\.js/.test(pilha) ? "ecra" : /_desenharSombra|_desenharLonge|desenho-sombras/.test(pilha) ? "sombra" : "cor"]++;
      }
      return original.call(this, objeto, qual);
    };
  }
  const ligar = P.linkProgram;
  P.linkProgram = function (programa) {
    contas.ligados++;
    return ligar.call(this, programa);
  };
  const { Desenho3D } = await import("/motor/r3d/desenho3d.js");
  const tela = document.querySelector("canvas");
  const R = new Desenho3D(tela);
  let tempo = 0;
  const quadro = async () => {
    R.comecar((tempo += 1 / 60));
    R.apresentar(1 / 60);
    await new Promise(requestAnimationFrame);
  };
  const ate = async (condicao, limite = 600) => {
    for (let k = 0; k < limite; k++) {
      await quadro();
      if (condicao()) return true;
    }
    return false;
  };
  const limpar = () => {
    esperas.cor = esperas.sombra = esperas.ecra = 0;
  };
  R.qualidade = "alta";
  R.camara.pos = [0, 7, 9];
  R.camara.alvo = [0, 0, 0];
  R.criar(R.malha.caixa(30, 0.2, 30), R.material({ cor: "#a09070" }), { pos: [0, -0.1, 0] });
  for (let k = 0; k < 5; k++) await quadro();
`;

/**
 * Cada prova corre numa página limpa.
 * @param {string} codigo Corre na página, depois de PREPARAR, e devolve o que se mediu.
 */
async function prova(codigo) {
  const pagina = await abrir(`http://127.0.0.1:${servidor.address().port}/`);
  try {
    const visto = await pagina.avaliar(`(async () => { ${PREPARAR} ${codigo} })()`);
    const consola = pagina.consola.filter((x) => x.tipo === "erro").map((x) => x.texto);
    return { ...visto, consola };
  } finally {
    await pagina.fechar();
  }
}

// ---------- sombras ----------
{
  // um material que mexe os vértices tem um programa de sombra só dele: aparece a meio do jogo
  const visto = await prova(`
    const folha = R.material({ cor: "#308040", vertice: "void vertice(inout vec3 pos, inout vec3 normal){ pos.x += 0.1 * sin(uTempo + pos.y); }" });
    limpar();
    R.criar(R.malha.caixa(2, 2, 2), folha, { pos: [0, 1.5, 0] });
    const sombras = () => [...R._programasSombra.values()];
    const chegou = await ate(() => sombras().length > 0 && sombras().every((p) => !p.porLigar));
    return { chegou, esperas: { ...esperas }, programas: sombras().length };
  `);
  verifica("um objeto novo a meio do jogo não faz esperar pela sombra dele", visto.esperas.sombra === 0, visto.esperas);
  verifica("e o programa da sombra acaba por chegar", visto.chegou && visto.programas > 0, visto);
  verifica("sem erros (sombras)", !visto.consola.length, visto.consola.slice(0, 2));
}

// ---------- largar um material acabado de nascer ----------
{
  // a sombra dele ainda está a compilar quando o material se vai embora
  const visto = await prova(`
    R.gl.getError();
    for (let vez = 0; vez < 5; vez++) {
      const material = R.material({ vertice: "void vertice(inout vec3 pos, inout vec3 normal){ pos.x += 0." + (vez + 1) + " * sin(uTempo); }" });
      R.criar(R.malha.caixa(1, 1, 1), material, { pos: [0, 1, 0] });
      await quadro();
      R.libertarMaterial(material);
    }
    for (let k = 0; k < 20; k++) await quadro();
    return { erro: R.gl.getError() };
  `);
  verifica("libertar um material logo a seguir a criá-lo não deixa erros de WebGL", visto.erro === 0, visto.erro);
}

// ---------- efeitos de ecrã ----------
{
  const visto = await prova(`
    const extensao = R.gl.getExtension("KHR_parallel_shader_compile");
    // um pedaço de jogo sem raios de sol: é o tempo que a placa tem para os compilar ao lado
    await ate(() => {
      const passe = R._pos?.pRaios;
      return passe && R.gl.getProgramParameter(passe.p, extensao.COMPLETION_STATUS_KHR);
    }, 300);
    limpar();
    R.ar = { cor: "#ffffff", densidade: 0.02, raios: 1 };
    await quadro();
    return { logo: !!R._pos.raios, esperas: { ...esperas } };
  `);
  verifica("ligar os raios de sol a meio do jogo não pára à espera", visto.esperas.ecra === 0, visto.esperas);
  verifica("e os raios entram logo na imagem seguinte", visto.logo, visto);
  verifica("sem erros (efeitos de ecrã)", !visto.consola.length, visto.consola.slice(0, 2));
}

// ---------- voltar a um lugar ----------
{
  const visto = await prova(`
    const folha = "void vertice(inout vec3 pos, inout vec3 normal){ pos.x += 0.1 * sin(uTempo + pos.y); }";
    const montar = () => [
      R.criar(R.malha.caixa(1, 1, 1), R.material({ vertice: folha }), { pos: [-2, 1, 0] }),
      R.criar(R.malha.esfera(0.6, 12), R.material({ ruido: 0.4, translucido: 0.4 }), { pos: [2, 1, 0] }),
    ];
    const visitar = async () => {
      const objetos = montar();
      await ate(() => [...R._programasVivos.values()].every((p) => !p.porLigar));
      for (let k = 0; k < 5; k++) await quadro();
      for (const objeto of objetos) objeto.remover();
      await quadro();
      R.libertarSemUso();
    };
    await visitar();
    const primeira = contas.ligados;
    await visitar();
    await visitar();
    const depois = contas.ligados - primeira;
    // o que o jogo manda libertar sai mesmo da placa
    const material = R.material({ vertice: "void vertice(inout vec3 pos, inout vec3 normal){ pos.y += 0.05; }" });
    R.criar(R.malha.caixa(1, 1, 1), material, { pos: [0, 1, 0] });
    await quadro();
    const vivos = R.estatisticas.programas;
    R.libertarMaterial(material);
    return { depois, sairam: vivos - R.estatisticas.programas };
  `);
  verifica("voltar duas vezes ao mesmo lugar não compila nenhum programa", visto.depois === 0, visto.depois);
  verifica("libertarMaterial continua a tirar os programas da placa", visto.sairam > 0, visto.sairam);
  verifica("sem erros (voltar a um lugar)", !visto.consola.length, visto.consola.slice(0, 2));
}

// ---------- o tamanho do ecrã ----------
{
  const visto = await prova(`
    let leituras = 0;
    const original = Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth");
    Object.defineProperty(tela, "clientWidth", { get() { leituras++; return original.get.call(this); } });
    R.comecar(tempo);
    leituras = 0;
    for (let k = 0; k < 100; k++) R.lugarDaVista();
    const numFotograma = leituras;
    tela.style.width = "640px";
    R.comecar(tempo);
    return { numFotograma, largura: R.lugarDaVista().largura };
  `);
  verifica("100 perguntas pelo lugar da vista leem a página uma vez, no máximo", visto.numFotograma <= 1, visto.numFotograma);
  verifica("e no fotograma seguinte vem o tamanho novo", visto.largura === 640, visto.largura);
  verifica("sem erros (tamanho do ecrã)", !visto.consola.length, visto.consola.slice(0, 2));
}

await fechar?.();
servidor.close();
console.log(`\n${certos} certos, ${falhados} falhados`);
process.exit(falhados ? 1 : 0);
