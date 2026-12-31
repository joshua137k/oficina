// FormaColisao, consultas da física, eventos por frame, as pegas e as Poses no editor, e as imagens da Web.
//   node testes/testar-colisoes-e-eventos.mjs [pasta para as imagens, ou -] [parte]
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  abrir,
  abrirCena,
  correrPartes,
  criarNo,
  escreverCenas,
  pasta,
  pausa,
  projeto,
  semErros,
  servidor,
  verifica,
} from "./jogo-de-prova.mjs";
import { exportarHtml } from "../programa/nucleo/exportar-html.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const ROBO = join(AQUI, "../motores/GameEngine/exemplos/blender/robo.glb");
mkdirSync(join(pasta, "recursos"), { recursive: true });
copyFileSync(ROBO, join(pasta, "recursos/robo.glb"));

/** O chão de todas as cenas 3D. */
const chao = () => criarNo("CorpoFixo", "Chao", { pos: [0, -0.5, 0], tamanho: [60, 1, 60] });
/** Uma FormaColisao com o nome e as propriedades dadas. */
const forma = (nome, props = {}) => criarNo("FormaColisao", nome, props);

/**
 * Corre código numa cena aberta, confirma que não houve erros e devolve o resultado.
 * @param {string} cena
 * @param {string} codigo
 * @param {number} [espera] Em milissegundos, antes de correr o código.
 */
async function naCena(cena, codigo, espera = 1200) {
  const pagina = await abrirCena(cena);
  await pausa(espera);
  const resultado = await pagina.avaliar(codigo);
  semErros(pagina, cena);
  return resultado;
}

/** Ficou de pé perto do sítio onde começou? */
const andouPouco = (pos, x) => Math.abs(pos[0] - x) < 0.3 && Math.abs(pos[2]) < 0.3 && pos[1] > -0.2;

/** Uma forma não empurra o corpo que a leva nem lhe conta como um toque. */
async function formasNoProprioCorpo() {
  escreverCenas({
    proprio: [
      chao(),
      criarNo("CorpoDinamico", "Caixa", { pos: [0, 0.6, 0] }, [forma("Golpe")]),
      criarNo("Personagem", "Heroi", { pos: [6, 0.1, 0] }, [
        forma("Junto", { pos: [0, 0.9, 0] }),
        criarNo("Modelo", "Boneco", { ficheiro: "recursos/robo.glb" }, [
          criarNo("PrenderOsso", "Mao", { osso: "braco_d" }, [forma("Espada")]),
        ]),
      ]),
      criarNo("Area", "Zona", { pos: [6, 1, 0], tamanho: [4, 3, 4] }),
    ],
  });
  const obtido = await naCena(
    "proprio",
    `(async () => {
      const antes = {
        caixa: [...no("Caixa").pos],
        heroi: [...no("Heroi").pos],
        naZona: [...no("Zona").dentro].map((quem) => quem.nome).sort(),
      };
      const aSiProprio = [];
      for (const nome of ["Caixa", "Heroi"]) {
        no(nome).sinal("entrou").ligar((quem) => quem.nome === nome && aSiProprio.push(nome));
      }
      const formas = ["Caixa/Golpe", "Heroi/Junto", "Heroi/Boneco/Mao/Espada"].map((caminho) => no(caminho));
      for (const desligada of [true, false]) {
        for (const forma of formas) {
          forma.desligada = desligada;
          forma._mudarLeve("desligada");
        }
        await quadros(15);
      }
      return { ...antes, aSiProprio };
    })()`,
    2500,
  );
  verifica("nenhum corpo «entra» em si próprio", !obtido.aSiProprio.length, obtido.aSiProprio);
  verifica("um CorpoDinamico com uma FormaColisao não voa", andouPouco(obtido.caixa, 0), obtido.caixa);
  verifica("um Personagem com hitboxes não é empurrado por elas", andouPouco(obtido.heroi, 6), obtido.heroi);
  verifica("e a zona vê o Personagem, não as formas soltas dele", obtido.naZona.includes("Heroi"), obtido.naZona);
}

/** Uma hitbox à frente ou atrás não muda o andar de um Personagem. */
async function andarComHitbox() {
  const heroi = (nome, x, filhos) => criarNo("Personagem", nome, { pos: [x, 0.1, 0] }, filhos);
  escreverCenas({
    andar: [
      chao(),
      heroi("Sem", 0, []),
      heroi("Frente", 8, [forma("Espada", { pos: [0, 0.9, -0.7] })]),
      heroi("Atras", 16, [forma("Escudo", { pos: [0, 0.9, 0.7] })]),
    ],
  });
  const obtido = await naCena(
    "andar",
    `(async () => {
      const nomes = ["Sem", "Frente", "Atras"];
      for (let passo = 0; passo < 90; passo++) {
        for (const nome of nomes) no(nome).comandar({ x: 0, y: 1, rumo: 0, botoes: [] });
        await quadros(1);
      }
      return nomes.map((nome, i) => [no(nome).pos[0] - i * 8, no(nome).pos[2]]);
    })()`,
  );
  const [sem, frente, atras] = obtido;
  const igual = (outro) => Math.abs(outro[0] - sem[0]) < 0.3 && Math.abs(outro[1] - sem[1]) < 0.3;
  verifica("um Personagem com uma hitbox anda como sem ela", igual(frente) && igual(atras), obtido);
}

/** Várias formas a tocar no mesmo dão um só «entrou» e um só «saiu». */
async function umSoEntrou() {
  escreverCenas({
    zona: [
      criarNo("Area", "Zona", { pos: [0, 1, 0] }, [
        forma("A", { pos: [-0.4, 0, 0] }),
        forma("B", { pos: [0.4, 0, 0] }),
      ]),
      criarNo("CorpoAnimado", "Alvo", { pos: [5, 1, 0], tamanho: [0.4, 0.4, 0.4] }),
      criarNo("Area", "Simples", { pos: [12, 1, 0] }),
      criarNo("CorpoAnimado", "Duplo", { pos: [20, 1, 0] }, [
        forma("Peito", { tamanho: [0.5, 0.5, 0.5] }),
        forma("Costas", { tamanho: [0.5, 0.5, 0.5], pos: [0.2, 0, 0] }),
      ]),
    ],
  });
  const obtido = await naCena(
    "zona",
    `(async () => {
      const registo = [];
      for (const nome of ["Zona", "Simples"]) {
        no(nome).sinal("entrou").ligar((quem) => registo.push(nome + " entrou " + quem.nome));
        no(nome).sinal("saiu").ligar((quem) => registo.push(nome + " saiu " + quem.nome));
      }
      const ir = async (quem, x) => { no(quem).pos[0] = x; await quadros(15); };
      await ir("Alvo", 0);
      await ir("Alvo", 1);
      registo.push("com o alvo só numa: " + no("Zona").dentro.size);
      const ligar = async (desligada) => {
        for (const nome of ["Zona/A", "Zona/B"]) {
          no(nome).desligada = desligada;
          no(nome)._mudarLeve("desligada");
        }
        await quadros(15);
      };
      await ligar(true);
      await ligar(false);
      await ir("Alvo", 5);
      await ir("Duplo", 12);
      await ir("Duplo", 20);
      return registo;
    })()`,
  );
  const esperado = [
    "Zona entrou Alvo",
    "com o alvo só numa: 1",
    "Zona saiu Alvo",
    "Zona entrou Alvo",
    "Zona saiu Alvo",
    "Simples entrou Duplo",
    "Simples saiu Duplo",
  ];
  verifica("com várias formas, «entrou» e «saiu» saem uma vez", `${obtido}` === `${esperado}`, obtido);
}

/** Os varrimentos param nas malhas, e uma forma com equipa volta depois de desligada. */
async function consultas() {
  escreverCenas({
    consultas: [
      criarNo("CorpoAnimado", "Atras", { pos: [0, 1, -5] }),
      criarNo("CorpoAnimado", "Frente", { pos: [10, 1, -1] }),
      criarNo("CorpoAnimado", "Fino", { pos: [20, 1, -16.4], tamanho: [0.2, 0.2, 0.1] }),
      criarNo("CorpoAnimado", "Equipa", { pos: [-8, 1, 0] }, [forma("Golpe", { equipa: 2 })]),
    ],
  });
  const obtido = await naCena(
    "consultas",
    `(async () => {
      const f = __arvore.jogo.fisica;
      const quem = (h) => h && (h.corpo._meta.malha ? "parede" : h.no.nome);
      const parede = (x) => f.criarMalha({
        vertices: new Float32Array([x-4,-1,-3, x+4,-1,-3, x+4,4,-3, x-4,4,-3]),
        indices: new Uint32Array([0,1,2, 0,2,3]),
      });
      parede(0);
      parede(10);
      await new Promise((pronto) => setTimeout(pronto, 600));
      const golpe = no("Equipa/Golpe");
      const ver = async (desligada) => {
        golpe.desligada = desligada;
        golpe._mudarLeve("desligada");
        await quadros(5);
        return f.sobrepoemEsfera([-8, 1, 0], 1).map(quem);
      };
      return {
        esfera: quem(f.varrerEsfera([0, 1, 0], [0, 1, -6], 0.3)),
        caixa: quem(f.varrerCaixa([0, 1, 0], [0, 1, -6], [0.5, 0.5, 0.5])),
        antesDaParede: quem(f.varrerEsfera([10, 1, 0], [10, 1, -6], 0.3)),
        fino: quem(f.varrerEsfera([20, 1, 0], [20, 1, -100], 0.1)),
        todos: f.varrerEsfera([0, 1, 0], [0, 1, -6], 0.3, { todos: true }).map(quem),
        desligada: await ver(true),
        religada: await ver(false),
      };
    })()`,
  );
  verifica("varrerEsfera pára na malha", obtido.esfera === "parede", obtido);
  verifica("varrerCaixa também", obtido.caixa === "parede", obtido);
  verifica("num varrimento longo, um alvo fino entre duas amostras não escapa", obtido.fino === "Fino", obtido);
  verifica("o que está antes da parede ganha", obtido.antesDaParede === "Frente", obtido);
  verifica("com todos: true vêm por ordem de distância", `${obtido.todos}` === "parede,Atras", obtido.todos);
  verifica("uma hitbox com equipa desligada não se vê", !obtido.desligada.length, obtido.desligada);
  verifica("e volta a ver-se depois de ligada", `${obtido.religada}` === "Golpe", obtido.religada);
}

/** Os eventos por frame saem uma vez por passagem, também ao recomeçar e em ciclo. */
async function eventos() {
  const lista = [
    { t: 0.1, evento: "cedo" },
    { t: 0.8, evento: "tarde" },
  ];
  escreverCenas({
    eventos: [
      criarNo("Modelo", "Boneco", {
        ficheiro: "recursos/robo.glb",
        animacao: "parado",
        eventosAnimacao: { andar: lista },
      }),
    ],
  });
  const obtido = await naCena(
    "eventos",
    `(async () => {
      const boneco = no("Boneco");
      const vistos = [];
      boneco.sinal("evento").ligar((nome) => vistos.push(nome));
      const esperar = (s) => new Promise((pronto) => setTimeout(pronto, s * 1000));
      boneco.tocar("andar", { fade: 0, ciclo: false });
      await esperar(1.4);
      const umaVez = vistos.splice(0);
      boneco.tocar("andar", { fade: 0, ciclo: false, reiniciar: true });
      await esperar(0.35);
      vistos.length = 0;
      boneco.tocar("andar", { fade: 0, ciclo: false, reiniciar: true });
      await esperar(0.04);
      const aoRecomecar = vistos.splice(0);
      boneco.tocar("parado", { fade: 0 });
      await esperar(0.1);
      boneco.tocar("andar", { fade: 0 });
      await esperar(2.35);
      return { umaVez, aoRecomecar, emCiclo: vistos.splice(0) };
    })()`,
  );
  verifica("numa passagem, cada evento sai uma vez", `${obtido.umaVez}` === "cedo,tarde", obtido.umaVez);
  verifica("recomeçar a meio não dispara o do fim", !obtido.aoRecomecar.length, obtido.aoRecomecar);
  verifica("em ciclo, saem a cada volta", `${obtido.emCiclo}` === "cedo,tarde,cedo,tarde,cedo", obtido.emCiclo);
}

/** O mesmo das formas no próprio corpo, num projeto 2D. */
async function doisD() {
  const pasta2 = join(pasta, "..", "jogo2d");
  const pedido = JSON.stringify({ tipo: "jogo2d", nome: "Dois", pasta: pasta2 });
  const outro = await (await fetch(servidor.url + "api/criar", { method: "POST", body: pedido })).json();
  const golpe = () => criarNo("FormaColisao2D", "Golpe", { pos: [0.3, 0] });
  const filhos = [
    criarNo("CorpoFixo2D", "Chao", { pos: [0, -3], tamanho: [40, 1] }),
    criarNo("CorpoDinamico2D", "Caixa", { pos: [0, -2] }, [golpe()]),
    criarNo("Personagem2D", "Heroi", { pos: [6, 0] }, [golpe()]),
  ];
  const cena = { formato: 1, raiz: { tipo: "No2D", nome: "Raiz", filhos } };
  writeFileSync(join(pasta2, "cenas/dois.cena.json"), JSON.stringify(cena));
  const endereco = `${servidor.enderecoDoJogo(outro)}index.html?cena=cenas/dois.cena.json`;
  const pagina = await abrir(endereco, { largura: 800, altura: 500 });
  await pausa(4000);
  const obtido = await pagina.avaliar(`(() => {
    const no = (nome) => window.__arvore.cena.obter(nome);
    const aSiProprio = ["Caixa", "Heroi"].filter((nome) => no(nome)._toques?.has(no(nome)));
    return { caixa: [...no("Caixa").pos], heroi: [...no("Heroi").pos], aSiProprio };
  })()`);
  verifica("em 2D, também nenhum «entra» em si próprio", !obtido.aSiProprio.length, obtido.aSiProprio);
  verifica("em 2D, um corpo dinâmico com uma forma não voa", Math.abs(obtido.caixa[0]) < 0.5, obtido.caixa);
  verifica("nem um Personagem2D", Math.abs(obtido.heroi[0] - 6) < 0.5, obtido.heroi);
  semErros(pagina, "2D");
}

/**
 * Abre o editor numa cena e espera que a vista a tenha.
 * @param {string} cena
 * @param {string} ultimo O nome do último nó da cena.
 * @param {number} largura Da janela.
 */
async function abrirEditor(cena, ultimo, largura) {
  const editor = await abrir(`${servidor.url}#${projeto.id}`, { largura, altura: 900, quadros: true });
  await editor.ate("!!window.__oficina?.E.tipos && !!window.__oficina?.E.vista", 40000);
  await editor.avaliar(`void __oficina.acoes.abrir("cenas/${cena}.cena.json")`);
  await editor.ate(`__oficina.E.aba?.doc?.raiz.filhos.at(-1)?.nome === "${ultimo}"`, 20000);
  return editor;
}

/** Arrastar a pega de uma FormaColisao grava o tamanho, e desfaz-se. */
async function pegas() {
  escreverCenas({ pegas: [criarNo("Area", "Zona", { pos: [0, 1, 0] }, [forma("Forma")])] });
  const editor = await abrirEditor("pegas", "Zona", 1440);
  const no = "__oficina.E.aba.doc.raiz.filhos.at(-1).filhos[0]";
  await editor.avaliar(`void __oficina.acoes.escolher([${no}._id])`);
  await editor.avaliar(`__oficina.E.vista.focar(${no}._id)`);
  await pausa(1500);
  const quadro = await editor.avaliar(`(() => {
    const { x, y } = document.querySelector(".palco iframe").getBoundingClientRect(); return [x, y]; })()`);
  const topo = await editor.em(
    /\/vista\//,
    `(() => { const s = vista.arvore.jogo.render.projetar([0, 1.5, 0], {}); return [s.x, s.y]; })()`,
  );
  const x = quadro[0] + topo[0];
  const y = quadro[1] + topo[1];
  await editor.rato("mover", x, y);
  await editor.rato("descer", x, y);
  for (let passo = 1; passo <= 8; passo++) await editor.rato("mover", x, y - passo * 10, { buttons: 1 });
  await editor.rato("subir", x, y - 80);
  await pausa(600);
  const depois = await editor.avaliar(`${no}.props?.tamanho ?? null`);
  verifica("arrastar a pega de cima grava o tamanho novo", depois?.[1] > 1.05, depois);
  await editor.avaliar(`void __oficina.E.aba.doc.desfazer()`);
  await pausa(300);
  const desfeito = await editor.avaliar(`${no}.props?.tamanho ?? null`);
  verifica("e desfaz-se", !desfeito || desfeito[1] === 1, desfeito);
}

/** A barra das Poses não deixa botões fora do painel. */
async function barraDasPoses() {
  escreverCenas({ poses: [criarNo("Modelo", "Boneco", { ficheiro: "recursos/robo.glb" })] });
  for (const largura of [1280, 1440]) {
    const editor = await abrirEditor("poses", "Boneco", largura);
    await editor.avaliar(`void __oficina.acoes.poses(__oficina.E.aba.doc.raiz.filhos.at(-1)._id)`);
    await editor.ate(`__oficina.E.poses.painel.estado?.ossos.length > 0`, 10000);
    await pausa(500);
    const fora = await editor.avaliar(`(() => {
      const painel = document.querySelector(".poses").getBoundingClientRect();
      return [...document.querySelectorAll(".poses .cabeca button")]
        .filter((botao) => botao.getBoundingClientRect().right > painel.right + 1)
        .map((botao) => botao.textContent.trim() || botao.title);
    })()`);
    verifica(`a ${largura} px, os botões das Poses estão todos à vista`, !fora.length, fora);
    await editor.fechar();
  }
}

/** Um PNG com ruído, pesado em PNG e leve em WebP, feito pelo próprio browser. */
const PNG_PESADO = `(() => {
  const tela = document.createElement("canvas");
  tela.width = tela.height = 600;
  const pincel = tela.getContext("2d");
  for (let y = 0; y < 600; y += 2)
    for (let x = 0; x < 600; x += 2) {
      pincel.fillStyle = "rgb(" + ((x * y) % 251) + "," + ((x + y * 7) % 241) + "," + ((x * 13) % 239) + ")";
      pincel.fillRect(x, y, 2, 2);
    }
  return tela.toDataURL("image/png").split(",")[1];
})()`;

/** A exportação para a Web põe o conteúdo em WebP sem mudar nomes nem o projeto. */
async function imagensDaWeb() {
  escreverCenas({ vazia: [] });
  const pagina = await abrirCena("vazia");
  const pesado = Buffer.from(await pagina.avaliar(PNG_PESADO), "base64");
  const imagens = ["recursos/a.png", "recursos/data.png", "recursos/passo1.png", "recursos/textura.png"];
  for (const nome of imagens) writeFileSync(join(pasta, nome), pesado);
  writeFileSync(join(pasta, "recursos/nivel.json"), JSON.stringify({ fundo: "a.png" }));
  writeFileSync(join(pasta, "recursos/m.gltf"), JSON.stringify({ images: [{ uri: "textura.png" }] }));
  const destino = join(pasta, "..", "site");
  const feito = await exportarHtml(pasta, destino, undefined, { comZip: false });
  const saidas = imagens.map((nome) => readFileSync(join(destino, nome)));
  const emWebp = saidas.filter((bytes) => bytes.toString("latin1", 8, 12) === "WEBP");
  verifica("as imagens pesadas vão em WebP, com o nome de sempre", emWebp.length === 4, feito.avisos);
  verifica("e ficam mais leves", saidas[0].length < pesado.length * 0.85, saidas[0].length);
  verifica("o projeto não muda", readFileSync(join(pasta, "recursos/a.png")).equals(pesado));
  const abre = await pagina.avaliar(`(async () => {
    const resposta = await fetch("data:image/png;base64,${saidas[0].toString("base64")}");
    return (await createImageBitmap(await resposta.blob())).width;
  })()`);
  verifica("o browser abre um WebP chamado .png", abre === 600, abre);
  await pausa(1000);
}

await correrPartes({
  formasNoProprioCorpo,
  andarComHitbox,
  umSoEntrou,
  consultas,
  eventos,
  doisD,
  pegas,
  barraDasPoses,
  imagensDaWeb,
});
