// Liquido: água feita de gotas que cai, escorre, enche e salpica.
// Para um mar ou um lago grande usa Agua, que é muito mais barata.
import { calculo } from "../gpu/calculo.js";
import { CASAS_POR_GOTA, Liquido as Simulacao, MAX_CASAS, MAX_FORMAS } from "../gpu/liquido.js";
import { MapaDeAltura } from "../gpu/liquido-altura.js";
import { LeitorDeSolidos } from "../gpu/liquido-solidos.js";
import { CorpoDinamico } from "./corpos.js";
import { formaDoCorpo, pontoNoDisco, seguir } from "./liquido-contas.js";
import { No3D, P } from "./no3d.js";

/** Sem WebGPU, o processador não dá para mais do que isto. */
const MAX_NO_PROCESSADOR = 2500;
/** A física só conhece os corpos depois do primeiro passo. */
const PASSOS_ATE_LER = 3;
/** Quanto tempo por passo se gasta a ler as paredes. */
const MILISSEGUNDOS_A_LER = 6;
/** Mudanças destas propriedades não obrigam a começar de novo. */
const LEVES = [
  "nasce",
  "nasceEm",
  "jato",
  "larguraDoJato",
  "viscosidade",
  "gravidade",
  "boiar",
  "cor",
  "fundura",
  "entorta",
  "brilho",
  "espuma",
];

export class Liquido extends No3D {
  static juntavel = false;
  static marca = "liquido";
  static descricao =
    "Água feita de gotas: cai, escorre, enche o que encontrar e salpica. " +
    "Bate nas paredes e nos corpos, e eles boiam. Com WebGPU aguenta 100 mil gotas. " +
    "Sem ela usa no máximo 2500, maiores. " +
    "É pesada: serve para um pormenor ou uma simulação. A água normal de um jogo é o nó Agua.";
  static props = {
    tamanho: P.vetor([4, 2, 4], {
      grupo: "Água",
      min: 0.2,
      max: 100,
      unidade: "m",
      rotulo: "Caixa",
      dica: "Até onde a água pode ir. O nó fica no meio do chão da caixa. Não roda.",
    }),
    encheAte: P.numero(0.8, {
      grupo: "Água",
      min: 0,
      max: 100,
      passo: 0.1,
      unidade: "m",
      rotulo: "Cheia até",
      dica: "0: começa vazia.",
    }),
    gota: P.numero(0.08, {
      grupo: "Água",
      min: 0.02,
      max: 1,
      passo: 0.01,
      unidade: "m",
      rotulo: "Tamanho da gota",
      dica: "Metade do tamanho são 8 vezes mais gotas para a mesma água.",
    }),
    maximo: P.inteiro(40000, {
      grupo: "Água",
      min: 100,
      max: 200000,
      rotulo: "Máximo de gotas",
      dica: "Quando se acabam, as mais antigas dão lugar às novas.",
    }),
    bordas: P.opcao("paredes", ["paredes", "abertas"], {
      grupo: "Água",
      rotulo: "Lados da caixa",
      dica: "«paredes»: a água não sai da caixa. «abertas»: a que sai desaparece, e o chão tem de ser da cena.",
    }),
    viscosidade: P.numero(0, {
      grupo: "Água",
      min: 0,
      max: 1,
      passo: 0.05,
      dica: "0 é água, 0,5 é óleo, 1 é mel.",
    }),
    gravidade: P.numero(9.8, { grupo: "Água", min: 0, max: 50, unidade: "m/s²" }),

    nasce: P.sim(false, { grupo: "Nascente", rotulo: "Deita água" }),
    nasceEm: P.vetor([0, 1.5, 0], {
      grupo: "Nascente",
      unidade: "m",
      rotulo: "De onde",
      dica: "Em relação ao nó.",
    }),
    jato: P.vetor([0, -1, 0], { grupo: "Nascente", unidade: "m/s", rotulo: "Velocidade" }),
    larguraDoJato: P.numero(0.3, {
      grupo: "Nascente",
      min: 0.02,
      max: 20,
      passo: 0.05,
      unidade: "m",
      rotulo: "Largura",
    }),

    boiar: P.numero(1.6, {
      grupo: "Corpos",
      min: 0,
      max: 5,
      passo: 0.1,
      rotulo: "Os corpos boiam",
      dica: "0: vão ao fundo. 1,5 a 3: boiam. Vale para os CorpoDinamico.",
    }),

    cor: P.cor("#2f8fb8", { grupo: "Aspeto" }),
    fundura: P.numero(1.5, {
      grupo: "Aspeto",
      min: 0.02,
      max: 50,
      passo: 0.1,
      unidade: "m",
      rotulo: "Vê-se através até",
      dica: "Pequeno: leite ou lava. Grande: água limpa.",
    }),
    entorta: P.numero(0.35, {
      grupo: "Aspeto",
      min: 0,
      max: 2,
      passo: 0.05,
      rotulo: "Entorta o fundo",
    }),
    brilho: P.numero(1, { grupo: "Aspeto", min: 0, max: 2, passo: 0.05, rotulo: "Reflexo" }),
    espuma: P.numero(1, { grupo: "Aspeto", min: 0, max: 2, passo: 0.05 }),
    placa: P.opcao("auto", ["auto", "nunca"], {
      grupo: "Desempenho",
      rotulo: "Contas na placa",
      dica: "«auto»: na placa gráfica quando há WebGPU, senão no processador.",
    }),
  };
  static sinais = ["pronta"];

  /** @type {Simulacao | null} */
  simulacao = null;
  /** @type {MapaDeAltura | null} */
  mapa = null;
  /** @type {LeitorDeSolidos | null} Enquanto as paredes não estiverem lidas. */
  leitor = null;
  /** @type {import("../r3d/liquidos.js").Agua | null} */
  desenho = null;
  /** @type {boolean} As paredes já foram lidas e a água já corre. */
  pronta = false;
  /** @type {number} */
  passos = 0;
  /** @type {number} Gotas por nascer: a parte que ainda não dá uma inteira. */
  porNascer = 0;
  /** @type {object[]} Os jatos pedidos por empurrar(), para o passo seguinte. */
  empurroes = [];
  /** @type {WeakMap<object, number[]>} Onde cada corpo estava no passo anterior. */
  ondeEstavam = new WeakMap();
  /** @type {number} Muda cada vez que o nó se monta: o que vinha de trás já não conta. */
  montagem = 0;

  construir() {
    const vez = ++this.montagem;
    this.pronta = false;
    this.passos = 0;
    if (this.editor) {
      this.montar(null);
      this.encher();
      this.desenhar(0);
      return;
    }
    const placa = this.placa === "auto" ? calculo() : Promise.resolve(null);
    placa.then((g) => vez === this.montagem && this.montar(g)).catch((erro) => console.error(erro));
  }

  desconstruir() {
    this.montagem++;
    this.simulacao?.remover();
    if (this.desenho) this.jogo.render.liquidos.tirar(this.desenho);
    this.simulacao = this.mapa = this.leitor = this.desenho = null;
  }

  /** @param {import("../gpu/calculo.js").Calculo | null} placa */
  async montar(placa) {
    const { min, tamanho } = this.caixa();
    const { gota, maximo } = this.medidas(placa !== null || Boolean(this.editor));
    const simulacao = new Simulacao({ min, tamanho, gota, maximo });
    this.simulacao = simulacao;
    this.mapa = new MapaDeAltura(simulacao);
    simulacao.abertas = this.bordas === "abertas";
    this.lerParedes();
    this.desenho = this.jogo.render.liquidos.juntar({
      gotas: new Float32Array(maximo * 4),
      quantas: 0,
      visivel: true,
      origem: simulacao.origem,
      casa: simulacao.casa,
      gota,
      min,
      max: min.map((valor, i) => valor + tamanho[i]),
    });
    if (placa) await simulacao.ligar(placa);
  }

  /** @returns {{ min: number[], tamanho: number[] }} A caixa no mundo. */
  caixa() {
    const [x, y, z] = this.mundo;
    const [largura, altura, fundo] = this.tamanho;
    return { min: [x - largura / 2, y, z - fundo / 2], tamanho: [largura, altura, fundo] };
  }

  /**
   * O tamanho e o número das gotas: maiores quando o aparelho não dá para tantas.
   * @param {boolean} comPlaca
   * @returns {{ gota: number, maximo: number }}
   */
  medidas(comPlaca) {
    const [largura, altura, fundo] = this.tamanho;
    const maximo = comPlaca ? this.maximo : Math.min(this.maximo, MAX_NO_PROCESSADOR);
    const cheia = largura * fundo * Math.min(this.encheAte, altura);
    // as gotas arrumam-se em filas certas: uma fila a mais em cada lado já não cabia
    const paraCaber = comPlaca ? 0 : Math.cbrt((cheia * 1.25) / maximo);
    const paraAGrelha = Math.cbrt((largura * altura * fundo) / MAX_CASAS) / CASAS_POR_GOTA;
    const gota = Math.max(this.gota, paraCaber, paraAGrelha);
    if (paraAGrelha > this.gota) {
      console.warn(
        `${this.nome}: a caixa é grande de mais para gotas de ${this.gota} m. Ficam com ${gota.toFixed(2)} m.`,
      );
    }
    return { gota, maximo };
  }

  /** @returns {boolean} As contas estão a ser feitas na placa gráfica? */
  get naPlaca() {
    return this.simulacao?.naPlaca ?? false;
  }

  /** @returns {number} Quantas gotas há. */
  get quantas() {
    if (!this.simulacao) return 0;
    const { pos, usadas } = this.simulacao;
    let conta = 0;
    for (let i = 0; i < usadas; i++) if (pos[i * 4 + 3] > 0) conta++;
    return conta;
  }

  // ---------- as paredes ----------

  lerParedes() {
    const { casas, origem, casa, abertas } = this.simulacao;
    const { fisica } = this.jogo;
    const raio = fisica?.d3
      ? (de, para, max, ignorar) => fisica.raio(de, para, max, ignorar, { fixos: true })
      : null;
    this.leitor = new LeitorDeSolidos({ casas, origem, casa, abertas, raio });
    this.simulacao.porSolidos(this.leitor.solidos);
  }

  /** Lê as paredes outra vez: chama-o quando o cenário fixo mudar. Portas e caixotes não precisam. */
  refazer() {
    if (this.simulacao) this.lerParedes();
    return this;
  }

  // ---------- pôr, tirar e empurrar água ----------

  /** Enche a caixa até «Cheia até». */
  encher() {
    const { gota, maximo } = this.simulacao;
    const { min, tamanho } = this.caixa();
    const ate = Math.min(this.encheAte, tamanho[1]);
    const pontos = [];
    // um pouco fora do sítio, para não caírem em fila
    const tremer = () => (Math.random() - 0.5) * gota * 0.2;
    for (let y = gota / 2; y - gota / 2 < ate; y += gota) {
      // a camada de cima pode não caber inteira: nasce só a parte que falta para a altura pedida
      const parte = Math.min(1, (ate - (y - gota / 2)) / gota);
      for (let x = gota / 2; x < tamanho[0]; x += gota) {
        for (let z = gota / 2; z < tamanho[2]; z += gota) {
          if (Math.random() >= parte) continue;
          pontos.push([min[0] + x + tremer(), min[1] + y + tremer(), min[2] + z + tremer()]);
        }
      }
    }
    if (pontos.length > maximo) {
      const cabem = `Cabem ${maximo} gotas e eram precisas ${pontos.length}`;
      console.warn(
        `${this.nome}: não enche até ${ate} m. ${cabem}: aumenta «Máximo de gotas» ou «Tamanho da gota».`,
      );
      pontos.length = maximo;
    }
    this.simulacao.nascer(pontos);
    this.simulacao.acalmar();
    return this;
  }

  /** Tira a água toda. */
  limpar() {
    this.simulacao?.limpar();
    return this;
  }

  /**
   * Deita água num ponto do mundo durante este passo: uma mangueira, um balde, um cano roto.
   * Chama-o em cada atualizar().
   * @param {number[]} ponto
   * @param {number[]} velocidade Em m/s. Quanto mais depressa e mais larga, mais água sai.
   * @param {number} largura Do jato, em metros.
   * @returns {number} Quantas gotas nasceram.
   */
  deitar(ponto, velocidade, largura = 0.2) {
    if (!this.pronta) return 0;
    const { gota } = this.simulacao;
    const rapidez = Math.hypot(...velocidade);
    const raio = Math.max(largura, gota) / 2;
    const andaNumPasso = rapidez / 60;
    this.porNascer += (Math.PI * raio * raio * andaNumPasso) / gota ** 3;
    const quantas = Math.floor(this.porNascer);
    this.porNascer -= quantas;
    const direcao = velocidade.map((valor) => valor / (rapidez || 1));
    const pontos = Array.from({ length: quantas }, () =>
      pontoNoDisco(ponto, direcao, raio, Math.random() * andaNumPasso),
    );
    return this.simulacao.nascer(pontos, velocidade);
  }

  /**
   * Leva a água que está nesta bola à velocidade dada, durante este passo: uma explosão, um remo, um feitiço.
   * @param {number[]} ponto No mundo.
   * @param {number} raio Em metros.
   * @param {number[]} velocidade Em m/s.
   */
  empurrar(ponto, raio, velocidade) {
    this.empurroes.push({ ponto, raio, velocidade });
    return this;
  }

  /**
   * @param {number} x No mundo.
   * @param {number} z
   * @returns {number | null} A altura da água no mundo, ou null se ali não houver.
   */
  alturaEm(x, z) {
    return this.mapa?.em(x, z) ?? null;
  }

  // ---------- cada passo ----------

  atualizar() {
    const { simulacao } = this;
    if (!simulacao) return;
    if (this.leitor && !this.acabarDeLer()) return;
    simulacao.gravidade = [0, -this.gravidade, 0];
    simulacao.viscosidade = this.viscosidade;
    if (this.nasce) {
      const [x, y, z] = this.mundo;
      this.deitar(
        [x + this.nasceEm[0], y + this.nasceEm[1], z + this.nasceEm[2]],
        this.jato,
        this.larguraDoJato,
      );
    }
    simulacao.formas = this.formas();
    simulacao.passo();
    if (this.boiar > 0) this.fazerBoiar();
  }

  /** @returns {boolean} As paredes já estão lidas? */
  acabarDeLer() {
    if (++this.passos < PASSOS_ATE_LER) return false;
    if (!this.leitor.ler(MILISSEGUNDOS_A_LER)) return this.pronta;
    this.simulacao.porSolidos(this.leitor.solidos);
    this.leitor = null;
    if (this.pronta) return true;
    this.pronta = true;
    this.encher();
    this.emitir("pronta");
    return true;
  }

  /** @returns {import("../gpu/liquido.js").Forma[]} Os corpos e os empurrões que tocam na água. */
  formas() {
    const formas = this.empurroes.map(({ ponto, raio, velocidade }) =>
      this.criarForma({ centro: ponto, raio, velocidade, jato: true }),
    );
    this.empurroes = [];
    for (const no of this.arvore._grupos.get("_mexe") ?? []) {
      if (formas.length >= MAX_FORMAS) break;
      const corpo = formaDoCorpo(no);
      if (!this.tocaNaCaixa(corpo)) continue;
      const antes = this.ondeEstavam.get(no) ?? corpo.centro;
      this.ondeEstavam.set(no, corpo.centro);
      const velocidade = corpo.centro.map((valor, i) => (valor - antes[i]) * 60);
      formas.push(this.criarForma({ ...corpo, velocidade }));
    }
    return formas;
  }

  /** @param {{ centro: number[], meio: number[], raio: number }} corpo */
  tocaNaCaixa({ centro, meio, raio }) {
    const { min, tamanho } = this.caixa();
    const alcance = Math.hypot(...meio) + raio;
    return centro.every(
      (valor, i) => valor > min[i] - alcance && valor < min[i] + tamanho[i] + alcance,
    );
  }

  /** @param {object} medidas No mundo. @returns {import("../gpu/liquido.js").Forma} Em casas. */
  criarForma({ centro, raio, velocidade, meio = [0, 0, 0], quat = [0, 0, 0, 1], jato = false }) {
    const { casa, velocidadeEmCasas } = this.simulacao;
    return {
      centro: this.simulacao.paraCasas(centro),
      quat,
      meio: meio.map((metros) => metros / casa),
      raio: raio / casa,
      vel: velocidade.map((metros) => Math.min(0.9, Math.max(-0.9, metros * velocidadeEmCasas))),
      jato,
    };
  }

  /** O que está dentro de água sobe até ficar meio de fora, e vai com as ondas. */
  fazerBoiar() {
    const { fisica } = this.jogo;
    const peso = -(fisica?.gravidade?.[1] ?? -20);
    for (const no of this.arvore._grupos.get("_mexe") ?? []) {
      if (!(no instanceof CorpoDinamico) || !no.corpo) continue;
      const { pe, altura, raio, raioInteiro } = no.agita();
      const agua = this.mapa.aVolta(pe[0], pe[2], (raioInteiro ?? raio) + this.simulacao.casa);
      if (!agua) continue;
      const dentro = Math.min(1, (agua.altura - pe[1]) / Math.max(altura, 0.05));
      if (dentro <= 0) continue;
      const estado = no.corpo.estado();
      const massa = no.corpo.massa;
      no.corpo.forca([
        massa * dentro * (-estado.vx - peso * agua.inclinacao[0]),
        massa * dentro * (peso * this.boiar - estado.vy * 3),
        massa * dentro * (-estado.vz - peso * agua.inclinacao[1]),
      ]);
      const trava = -massa * dentro * 0.4;
      no.corpo.binario?.([estado.wx * trava, estado.wy * trava, estado.wz * trava]);
    }
  }

  // ---------- desenhar ----------

  /** @param {number} dt */
  desenhar(dt) {
    const { desenho, simulacao } = this;
    if (!desenho) return;
    desenho.visivel = this.visivelNoMundo;
    desenho.cor = this.cor;
    desenho.fundura = this.fundura;
    desenho.entorta = this.entorta;
    desenho.brilho = this.brilho;
    desenho.espuma = this.espuma;
    desenho.quantas = simulacao.usadas;
    seguir(desenho.gotas, simulacao.pos, simulacao.usadas * 4, dt > 0 ? 1 - Math.exp(-dt * 40) : 1);
  }

  /** @param {boolean} visivel */
  mostrar(visivel) {
    if (this.desenho) this.desenho.visivel = visivel;
  }

  /** @param {string} nome @returns {boolean} */
  _mudarLeve(nome) {
    return LEVES.includes(nome);
  }

  /** No editor, a água vai com o nó. */
  colocado() {
    if (!this.editor || !this.desenho) return;
    const { min, tamanho } = this.caixa();
    this.desenho.origem = min.map((valor) => valor - this.simulacao.casa);
    this.desenho.min = min;
    this.desenho.max = min.map((valor, i) => valor + tamanho[i]);
  }

  /** O que o editor risca à volta: a caixa. */
  riscos() {
    const { min, tamanho } = this.caixa();
    const canto = (i) => [0, 1, 2].map((eixo) => min[eixo] + ((i >> eixo) & 1) * tamanho[eixo]);
    const riscos = [];
    for (let i = 0; i < 8; i++) {
      for (const lado of [1, 2, 4])
        if (!(i & lado)) riscos.push([canto(i), canto(i | lado), "#4fb3e0"]);
    }
    return riscos;
  }
}
