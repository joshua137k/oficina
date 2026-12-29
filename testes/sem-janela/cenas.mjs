// As cenas e os guiões que o testar-sem-janela.mjs corre no browser e sem janela.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { criarNo, escreverCenas, pasta } from "../jogo-de-prova.mjs";

const MOTOR = join(import.meta.dirname, "..", "..", "motores", "GameEngine");

/** @type {number} Quantos passos se comparam: 15 segundos. */
export const PASSOS = 900;

/**
 * Aponta os sinais e, de 60 em 60 passos, onde está cada nó.
 * É o primeiro da cena: acerta o acaso antes de os outros nascerem.
 */
const TESTEMUNHA = `
import { Guiao } from "../motor/cena/index.js";
const SINAIS = {
  Mau: ["desconfiou", "viu", "perdeu", "preparou", "atacou"],
  Heroi: ["levou", "saltou", "aterrou"],
  Zona: ["entrou", "saiu"],
  Relogio: ["fim"],
  Nav: ["pronta"],
  "Sala/Alarme": ["entrou"],
};
const QUEM = ["Mau", "Heroi", "Caixa1", "Caixa2", "Pendulo", "Carga", "Sala/Bola"];
function acasoCerto(semente) {
  let estado = semente;
  return () => {
    estado = (estado * 1664525 + 1013904223) % 4294967296;
    return estado / 4294967296;
  };
}
export default class extends Guiao {
  pronto() {
    Math.random = acasoCerto(7);
    this.passo = 0;
    this.diario = { sinais: [], fotos: {} };
    this.arvore.valores.diario = this.diario;
  }
  escutar() {
    for (const [nome, sinais] of Object.entries(SINAIS))
      for (const sinal of sinais)
        this.ligar(this.obter("../" + nome), sinal, () => this.diario.sinais.push([this.passo, nome + "." + sinal]));
  }
  atualizar() {
    if (this.passo === 0) this.escutar();
    this.passo++;
    this.obter("../Elevador").pos[1] = 0.5 + 2 * Math.sin(this.passo / 60) ** 2;
    if (this.passo % 60) return;
    const foto = {};
    for (const nome of QUEM) foto[nome] = this.obter("../" + nome).mundo.map((valor) => Math.round(valor * 1e6) / 1e6);
    this.diario.fotos[this.passo] = foto;
  }
}
`;

/** O jogador do teste: anda, corre, salta e dispara a horas certas, com os comandos que lhe chegariam da rede. */
const COMANDANTE = `
import { Guiao } from "../motor/cena/index.js";
const PLANO = {
  30: { x: 0, y: 1, rumo: 0, botoes: [] },
  90: { x: 0, y: 1, rumo: 0, botoes: ["correr"] },
  120: { x: 0, y: 1, rumo: 90, botoes: ["correr", "saltar"] },
  125: { x: 1, y: 0, rumo: 90, botoes: [] },
  200: { x: 0, y: 0, rumo: 90, botoes: [] },
};
export default class extends Guiao {
  static precarregar = ["cenas/tiro.cena.json"];
  pronto() {
    this.passo = 0;
  }
  atualizar() {
    this.passo++;
    const comandos = PLANO[this.passo];
    if (comandos) this.no.comandar(comandos);
    if (this.passo !== 260) return;
    const [x, y, z] = this.no.mundo;
    const tiro = this.instanciar("cenas/tiro.cena.json", { pos: [x, y + 1, z] }).obter("Tiro");
    const { diario } = this.arvore.valores;
    this.ligar(tiro, "acertou", () => diario.sinais.push([this.passo, "Tiro.acertou"]));
    tiro.lancar([-1, 0, 0], this.no);
  }
}
`;

/** Só mexe no que se vê e se ouve, e na página: nada disto pode falhar num servidor. */
const VAIDOSO = `
import { Guiao, t } from "../motor/cena/index.js";
export default class extends Guiao {
  async pronto() {
    this.obter("../Po").rebentar(20).usar("Fogueira");
    this.obter("../Musica").tocar();
    this.obter("../Ecra/Placar").escrever(t("Pontos"));
    this.obter("../Ecra/Placar").definir("cor", "#ff0000");
    this.obter("../Ecra").esconder();
    this.obter("../Mala").abrir();
    this.obter("../Mala").fechar();
    this.obter("../Ecra/Lista").porItens(["a", { texto: "b" }]);
    this.jogo.render.camara.fov = 70;
    this.jogo.render.nevoa = { cor: "#ffffff", perto: 1, longe: 20 };
    this.jogo.som.tom(440, 0.1);
    this.jogo.input.vibrar(100);
    const caixa = document.createElement("div");
    caixa.style.color = "red";
    caixa.classList.add("aviso");
    document.body.append(caixa);
    document.querySelector("#placar").textContent = "3";
    document.createElement("canvas").getContext("2d").fillRect(0, 0, 10, 10);
    this.ouvir(window, "resize", () => {});
    requestAnimationFrame(() => {});
    localStorage.setItem("recorde", "3");
    await new Promise((pronto) => {
      const imagem = new Image();
      imagem.onload = pronto;
      imagem.src = "nada.png";
    });
    this.arvore.valores.vaidoso = "cheguei ao fim";
  }
}
`;

/** Um guião que falha ao terceiro passo. */
const PARTIDO = `
import { Guiao } from "../motor/cena/index.js";
export default class extends Guiao {
  atualizar() {
    this.passos = (this.passos ?? 0) + 1;
    if (this.passos === 3) this.no.naoExiste.rebenta();
  }
}
`;

/** Espera, com «await», por um segundo de jogo e pela cena seguinte. */
const VIAJANTE = `
import { Guiao } from "../motor/cena/index.js";
export default class extends Guiao {
  async pronto() {
    await this.esperar(1);
    this.dados = await this.carregar("recursos/dados.json");
    this.arvore.valores.dados = this.dados;
    await this.irPara("cenas/chegada.cena.json");
  }
}
`;

/** @param {string} nome @param {number[]} pos @param {number[]} tamanho */
const caixa = (nome, pos, tamanho) =>
  criarNo("Malha", nome, { forma: "caixa", pos, tamanho, cor: "#7b8088", colisao: "fixa" });

/** @param {object} no @param {string} ficheiro */
const comGuiao = (no, ficheiro) => ({ ...no, guiao: { ficheiro } });

const boneco = () => [
  criarNo("Malha", "Corpo", { forma: "capsula", tamanho: [0.6, 1.8, 0.6], pos: [0, 0.9, 0] }),
];

/** O cenário que se compara: um inimigo tem de dar a volta ao muro para chegar ao herói. */
const cenario = [
  comGuiao(criarNo("No3D", "Testemunha"), "guioes/testemunha.js"),
  criarNo("Sol", "Sol", { rot: [-50, 35, 0] }),
  criarNo("Camara", "Camara", { pos: [0, 22, 16], rot: [-55, 0, 0] }),
  caixa("Chao", [0, -2, 0], [40, 4, 40]),
  caixa("Muro", [0, 1.5, -2], [0.3, 3, 12]),
  caixa("Alvo", [-9, 1.5, -12], [0.5, 3, 6]),
  criarNo("Navegacao", "Nav", { tamanho: [40, 8, 40], pos: [0, 2, 0] }),
  {
    ...comGuiao(
      criarNo("Personagem", "Heroi", { pos: [8, 0, 0], controlado: false, velocidade: 4 }, boneco()),
      "guioes/comandante.js",
    ),
    grupos: ["jogador"],
  },
  criarNo("Inimigo", "Mau", { pos: [-6, 0, 0], velocidade: 4, ronda: "parado", ouve: 60 }, boneco()),
  criarNo("Area", "Zona", { pos: [8, 1, -3], tamanho: [3, 2, 2] }),
  criarNo("Temporizador", "Relogio", { espera: 1.5 }),
  criarNo("CorpoDinamico", "Caixa1", { pos: [-12, 3, 8], rot: [10, 20, 0] }),
  criarNo("CorpoDinamico", "Caixa2", { pos: [-12.3, 5, 8.2] }),
  criarNo("CorpoDinamico", "Pendulo", { pos: [-14, 4, -10], tamanho: [2, 0.3, 0.3] }),
  criarNo("Junta", "Eixo", { pos: [-15, 4, -10], tipo: "dobradica", peca: "../Pendulo" }),
  criarNo("CorpoAnimado", "Elevador", { pos: [14, 0.5, 12], tamanho: [3, 0.4, 3] }),
  criarNo("CorpoDinamico", "Carga", { pos: [14, 2, 12] }),
  { tipo: "No3D", nome: "Sala", cena: "cenas/sala.cena.json", props: { pos: [12, 0, -12] } },
];

/** Uma cena metida dentro da outra. */
const sala = [
  criarNo("CorpoDinamico", "Bola", { forma: "bola", raio: 0.4, pos: [0, 6, 0] }),
  criarNo("Area", "Alarme", { pos: [0, 1, 0], tamanho: [2, 2, 2] }),
];

const enfeites = [
  caixa("Chao", [0, -2, 0], [40, 4, 40]),
  criarNo("Ambiente", "Ar"),
  criarNo("Particulas", "Po", { porSegundo: 200 }),
  criarNo("Som", "Musica", { auto: true }),
  criarNo("Cabelo", "Cabelo"),
  criarNo("Fogo", "Fogo"),
  criarNo("Liquido", "Tanque"),
  criarNo("Agua", "Lago", { pos: [0, 1, 10], tamanho: [8, 8] }),
  criarNo("Letreiro", "Letras", { texto: "Olá" }),
  criarNo("Janela", "Mala"),
  criarNo("Ecra", "Ecra", {}, [criarNo("Texto", "Placar"), criarNo("Lista", "Lista")]),
  comGuiao(criarNo("No3D", "Vaidoso"), "guioes/vaidoso.js"),
];

/** @param {string} caminho @param {string} texto */
function escrever(caminho, texto) {
  mkdirSync(dirname(join(pasta, caminho)), { recursive: true });
  writeFileSync(join(pasta, caminho), texto);
}

/**
 * O código que o guia dá como exemplo: corre-se tal e qual.
 * @param {string} nome A primeira linha dele: "servidor.mjs", "guioes/na-rede.js"
 * @returns {string}
 */
export function exemploDoGuia(nome) {
  const guia = readFileSync(join(MOTOR, "docs", "GUIA.md"), "utf8").replaceAll("\r\n", "\n");
  const inicio = guia.indexOf("```js\n// " + nome);
  if (inicio < 0) throw new Error(`o guia já não tem o exemplo ${nome}`);
  return guia.slice(inicio + 6, guia.indexOf("\n```", inicio) + 1);
}

/** Escreve tudo no projeto de prova. */
export function escreverProva() {
  escrever("guioes/testemunha.js", TESTEMUNHA);
  escrever("guioes/comandante.js", COMANDANTE);
  escrever("guioes/vaidoso.js", VAIDOSO);
  escrever("guioes/partido.js", PARTIDO);
  escrever("guioes/viajante.js", VIAJANTE);
  escrever("guioes/na-rede.js", exemploDoGuia("guioes/na-rede.js"));
  escrever("servidor.mjs", exemploDoGuia("servidor.mjs"));
  escrever("recursos/dados.json", JSON.stringify({ vida: 12 }));
  escreverCenas({
    cenario,
    sala,
    enfeites,
    tiro: [criarNo("Projetil", "Tiro", { velocidade: 12 })],
    partida: [
      caixa("Chao", [0, -2, 0], [40, 4, 40]),
      criarNo("CorpoDinamico", "Caixa", { pos: [0, 5, 0] }),
      comGuiao(criarNo("No3D", "Partido"), "guioes/partido.js"),
    ],
    boiar: [
      criarNo("Agua", "Lago", { pos: [0, 0, 0], tamanho: [20, 20], boiar: 2 }),
      criarNo("CorpoDinamico", "Tronco", { pos: [0, 1, 0], densidade: 0.4 }),
      criarNo("CorpoDinamico", "Pedra", { pos: [40, 1, 0] }),
    ],
    multidao: [
      caixa("Chao", [0, -2, 0], [40, 4, 40]),
      criarNo("Navegacao", "Nav", { tamanho: [40, 8, 40], pos: [0, 2, 0] }),
      {
        ...criarNo("Personagem", "Heroi", { pos: [12, 0, 0], controlado: false }, boneco()),
        grupos: ["jogador"],
      },
      criarNo("Multidao", "Horda", { quantos: 200, pos: [-10, 0, 0] }),
    ],
    viagem: [comGuiao(criarNo("No3D", "Viajante"), "guioes/viajante.js")],
    chegada: [criarNo("No3D", "Fim")],
    vazia: [caixa("Chao", [0, -2, 0], [40, 4, 40])],
    arena: [
      caixa("Chao", [0, -2, 0], [40, 4, 40]),
      criarNo("Navegacao", "Nav", { tamanho: [40, 8, 40], pos: [0, 2, 0] }),
      {
        ...criarNo("Inimigo", "Mau", { pos: [-12, 0, -12], ouve: 60 }, boneco()),
        grupos: ["monstros"],
      },
    ],
    visto: boneco(),
    cliente: [
      criarNo("Sol", "Sol", { rot: [-50, 35, 0] }),
      criarNo("Camara", "Camara", { pos: [0, 12, 14], rot: [-40, 0, 0] }),
      caixa("Chao", [0, -2, 0], [40, 4, 40]),
      comGuiao(criarNo("No3D", "Rede"), "guioes/na-rede.js"),
    ],
  });
  const jogador = { ...criarNo("Personagem", "Jogador", {}, boneco()), grupos: ["jogador"] };
  escrever("cenas/jogador.cena.json", JSON.stringify({ formato: 1, raiz: jogador }));
}
