// Passagens que não se fazem a andar: a Escada de mão, e a Ligacao, um salto posto à mão entre dois pontos.
// A Navegacao junta-as ao mapa sozinha. O jogador também sobe escadas.
import { caixa } from "../r3d/malhas.js";
import { No3D, P } from "./no3d.js";
import { cacheDe } from "./visuais.js";

const VERDE = "#35c26a";
const AZUL = "#4fb3e0";
/** De quantos em quantos metros há um degrau. */
const ENTRE_DEGRAUS = 0.3;
/** Dos dois lados da escada, em metros. */
const GROSSURA = 0.06;

/**
 * Uma passagem como a Navegacao a quer.
 * @typedef {object} Passagem
 * @property {"salto" | "escada" | "andar"} tipo
 * @property {number[]} a Onde começa, no mundo.
 * @property {number[]} b Onde acaba.
 * @property {number} [custo] Em metros de caminho a pé.
 * @property {{ no: No3D, sentido: 1 | -1 }} dados
 */

/** O que a Escada e a Ligacao têm em comum: a Navegacao encontra-as por este grupo. */
class NoDePassagem extends No3D {
  static juntavel = false;

  entrar() {
    super.entrar();
    this.arvore._porNoGrupo("_passagens", this);
  }

  sair() {
    this.arvore?._tirarDoGrupo("_passagens", this);
    super.sair();
  }

  /** @returns {Passagem[]} */
  passagens() {
    return [];
  }

  /**
   * Um ponto deste nó no mundo.
   * @param {number[]} ponto Em relação ao nó.
   * @returns {number[]}
   */
  noMundo([x, y, z]) {
    const matriz = this.matriz;
    return [0, 1, 2].map(
      (eixo) => matriz[eixo] * x + matriz[4 + eixo] * y + matriz[8 + eixo] * z + matriz[12 + eixo],
    );
  }
}

export class Escada extends NoDePassagem {
  static marca = "escada";
  static descricao =
    "De mão. O jogador agarra-a a andar contra ela, e os inimigos usam-na sozinhos com uma Navegacao. " +
    "Põe o nó no chão, encostado à parede, com o lado azul para fora.";
  static props = {
    altura: P.numero(3, {
      grupo: "Escada",
      min: 0.5,
      max: 100,
      passo: 0.1,
      unidade: "m",
      dica: "Até ao chão de cima, ao centímetro.",
    }),
    largura: P.numero(0.6, { grupo: "Escada", min: 0.2, max: 10, passo: 0.05, unidade: "m" }),
    velocidade: P.numero(2, {
      grupo: "Escada",
      min: 0.1,
      max: 20,
      passo: 0.1,
      unidade: "m/s",
      rotulo: "Velocidade a subir",
    }),
    usam: P.opcao("todos", ["todos", "jogador", "ninguém"], {
      grupo: "Escada",
      rotulo: "Quem a usa",
      dica: "«jogador»: os inimigos não sobem por ela.",
    }),
    degraus: P.sim(true, {
      grupo: "Aspeto",
      rotulo: "Desenhar os degraus",
      dica: "Desliga-o se tiveres um modelo teu.",
    }),
    cor: P.cor("#8a6a45", { grupo: "Aspeto" }),
  };
  static sinais = ["agarrou", "largou"];
  static leves = ["velocidade", "usam"];

  /** @type {object | null} */
  malha = null;
  /** @type {object | null} */
  objeto = null;

  entrar() {
    super.entrar();
    this.arvore._porNoGrupo("_escadas", this);
  }

  sair() {
    this.arvore?._tirarDoGrupo("_escadas", this);
    super.sair();
  }

  construir() {
    if (!this.degraus) return;
    const { render } = this.jogo;
    this.malha = malhaDaEscada(this.altura, this.largura);
    const material = (cacheDe(render).escada ??= render.material({ brilho: 0.2 }));
    this.objeto = render.criar(this.malha, material).cor(this.cor);
    this.colocado();
  }

  desconstruir() {
    if (!this.objeto) return;
    this.objeto.remover();
    this.jogo.render.libertarMalha(this.malha);
    this.objeto = this.malha = null;
  }

  colocado() {
    if (!this.objeto) return;
    const [x, y, z] = this.mundo;
    const [foraX, foraZ] = this.fora();
    this.objeto.pos(x, y, z).rodar(0, Math.atan2(foraX, foraZ), 0);
  }

  /** @param {boolean} sim */
  mostrar(sim) {
    if (this.objeto) this.objeto.visivel = sim;
  }

  /** @returns {number[]} Para onde fica quem a sobe, [x, z] no mundo: o lado azul. */
  fora() {
    const matriz = this.matriz;
    const comprimento = Math.hypot(matriz[8], matriz[10]) || 1;
    return [matriz[8] / comprimento, matriz[10] / comprimento];
  }

  /** @returns {{ baixo: number, cima: number }} As alturas das duas pontas, no mundo. */
  alturas() {
    const baixo = this.mundo[1];
    return { baixo, cima: baixo + this.altura };
  }

  /**
   * @param {number} afastado Para fora da escada, em metros. Menos de 0: para o lado da parede.
   * @param {number} altura No mundo.
   * @returns {number[]}
   */
  ponto(afastado, altura) {
    const [x, , z] = this.mundo;
    const [foraX, foraZ] = this.fora();
    return [x + foraX * afastado, altura, z + foraZ * afastado];
  }

  /** @returns {number[]} Onde se fica de pé, em cima. */
  topo() {
    return this.ponto(-0.7, this.alturas().cima);
  }

  /** @returns {number[]} Onde se fica de pé, em baixo. */
  pe() {
    return this.ponto(0.6, this.alturas().baixo);
  }

  /**
   * O sítio na escada, a esta altura, de um boneco com este raio.
   * @param {number} altura No mundo.
   * @param {number} raio
   * @returns {number[]}
   */
  naLinha(altura, raio) {
    return this.ponto(raio + GROSSURA + 0.04, altura);
  }

  /**
   * Quem está aqui e anda para ali agarra a escada?
   * @param {number[]} pes
   * @param {number} raio
   * @param {number[]} quer Para onde anda, [x, z].
   * @returns {1 | -1 | 0} 1: sobe. -1: desce. 0: não a agarra.
   */
  agarra(pes, raio, quer) {
    if (this.usam === "ninguém") return 0;
    const [x, , z] = this.mundo;
    const [foraX, foraZ] = this.fora();
    const { baixo, cima } = this.alturas();
    const afastado = (pes[0] - x) * foraX + (pes[2] - z) * foraZ;
    const aoLado = Math.abs((pes[0] - x) * foraZ - (pes[2] - z) * foraX);
    if (aoLado > this.largura / 2 + 0.2) return 0;
    const paraFora = (quer[0] * foraX + quer[1] * foraZ) / Math.hypot(...quer);
    const emBaixo = pes[1] > baixo - 0.3 && pes[1] < cima - 0.4;
    if (emBaixo && paraFora < -0.6 && afastado > 0 && afastado < raio + 0.35) return 1;
    const emCima = Math.abs(pes[1] - cima) < 0.3;
    return emCima && paraFora > 0.6 && afastado < 0.1 && afastado > -raio - 0.3 ? -1 : 0;
  }

  /**
   * Está livre para quem quer ir neste sentido? Dois que se cruzam não cabem.
   * @param {import("./corpos.js").Personagem} quem
   * @param {1 | -1} sentido
   * @returns {boolean}
   */
  livre(quem, sentido) {
    for (const outro of this.arvore._grupos.get("_mexe") ?? []) {
      const subida = outro.travessia;
      if (outro !== quem && subida?.escada === this && subida.sentido !== sentido) return false;
    }
    return true;
  }

  passagens() {
    if (this.usam !== "todos") return [];
    const [fundo, topo] = [this.pe(), this.topo()];
    const custo = this.altura * 1.5 + 2;
    return [
      { tipo: "escada", a: fundo, b: topo, custo, dados: { no: this, sentido: 1 } },
      { tipo: "escada", a: topo, b: fundo, custo, dados: { no: this, sentido: -1 } },
    ];
  }

  riscos() {
    const { baixo, cima } = this.alturas();
    const meio = (baixo + cima) / 2;
    return [
      [this.pe(), this.ponto(0.6, cima), AZUL],
      [this.ponto(0.6, cima), this.topo(), AZUL],
      [this.ponto(0, meio), this.ponto(0.6, meio), AZUL],
    ];
  }
}

export class Ligacao extends NoDePassagem {
  static marca = "ligacao";
  static descricao =
    "Uma passagem posta à mão entre dois pontos, para inimigos e para quem usa irAte(): " +
    "um salto, um atalho, um portal. " +
    "A Navegacao também descobre saltos sozinha: usa este nó onde ela não chega.";
  static props = {
    fim: P.vetor([0, 0, 3], {
      grupo: "Ligação",
      unidade: "m",
      rotulo: "Até",
      dica: "Onde acaba, em relação ao nó. As duas pontas precisam de chão.",
    }),
    modo: P.opcao("salto", ["salto", "andar"], {
      grupo: "Ligação",
      dica: "«salto»: salta até lá. «andar»: vai a direito, mesmo sem chão no mapa.",
    }),
    duasMaos: P.sim(true, { grupo: "Ligação", rotulo: "Nos dois sentidos" }),
    ativa: P.sim(true, {
      grupo: "Ligação",
      dica: "Desliga-a enquanto não se pode passar: uma ponte levantada, por exemplo.",
    }),
    custo: P.numero(0, {
      grupo: "Ligação",
      min: 0,
      max: 1000,
      passo: 0.5,
      unidade: "m",
      rotulo: "Custo a mais",
      dica: "Quantos metros a pé vale. Com mais custo, preferem dar a volta.",
    }),
  };
  static sinais = ["usada"];
  static leves = ["fim", "modo", "duasMaos", "ativa", "custo"];

  passagens() {
    if (!this.ativa) return [];
    const { modo: tipo } = this;
    const inicio = this.mundo;
    const fim = this.noMundo(this.fim);
    const longe = Math.hypot(...fim.map((valor, eixo) => valor - inicio[eixo]));
    const custo = longe * 1.2 + 1.5 + this.custo;
    const ida = { tipo, a: inicio, b: fim, custo, dados: { no: this, sentido: 1 } };
    const volta = { tipo, a: fim, b: inicio, custo, dados: { no: this, sentido: -1 } };
    return this.duasMaos ? [ida, volta] : [ida];
  }

  riscos() {
    return arco(this.mundo, this.noMundo(this.fim), this.modo === "salto" ? 0.8 : 0).map(
      ([de, ate]) => [de, ate, this.ativa ? VERDE : "#888888"],
    );
  }
}

/**
 * Um arco em riscos, para o editor.
 * @param {number[]} partida
 * @param {number[]} chegada
 * @param {number} alto Em metros.
 * @returns {number[][][]}
 */
function arco(partida, chegada, alto) {
  const bocados = 12;
  const ponto = (parte) =>
    [0, 1, 2].map(
      (eixo) =>
        partida[eixo] +
        (chegada[eixo] - partida[eixo]) * parte +
        (eixo === 1 ? 4 * alto * parte * (1 - parte) : 0),
    );
  return Array.from({ length: bocados }, (_, i) => [ponto(i / bocados), ponto((i + 1) / bocados)]);
}

/**
 * As passagens do mapa em fitas, para a Navegacao as mostrar no jogo.
 * @param {import("../extras/navegacao-saltos.js").Passagem[]} passagens
 * @returns {{ posicao: Float32Array, normal: Float32Array, uv: Float32Array, indices: Uint32Array }}
 */
export function malhaDasPassagens(passagens) {
  const riscos = passagens.flatMap(({ a: partida, b: chegada, tipo }) => {
    const alto = tipo === "salto" ? 0.5 : 0;
    const [ladoX, ladoZ] = [chegada[2] - partida[2], partida[0] - chegada[0]];
    const metade = 0.03 / (Math.hypot(ladoX, ladoZ) || 1);
    return arco(partida, chegada, alto).map((pontas) => ({
      pontas,
      lado: [ladoX * metade, ladoZ * metade],
    }));
  });
  const cantos = riscos.flatMap(({ pontas, lado: [ladoX, ladoZ] }) =>
    pontas.flatMap(([x, y, z]) => [
      [x - ladoX, y + 0.06, z - ladoZ],
      [x + ladoX, y + 0.06, z + ladoZ],
    ]),
  );
  return {
    posicao: new Float32Array(cantos.flat()),
    normal: new Float32Array(cantos.flatMap(() => [0, 1, 0])),
    uv: new Float32Array(cantos.length * 2),
    // dos dois lados: vista de baixo também se vê
    indices: new Uint32Array(
      riscos.flatMap((_, i) => [0, 1, 2, 1, 3, 2, 0, 2, 1, 1, 2, 3].map((canto) => canto + i * 4)),
    ),
  };
}

/**
 * Dois lados e os degraus, com a origem no chão.
 * @param {number} altura
 * @param {number} largura
 * @returns {{ posicao: Float32Array, normal: Float32Array, uv: Float32Array, indices: Uint32Array }}
 */
function malhaDaEscada(altura, largura) {
  const pecas = [-1, 1].map((lado) => ({
    forma: caixa(0.06, altura, GROSSURA),
    x: (lado * largura) / 2,
    y: altura / 2,
  }));
  for (let y = ENTRE_DEGRAUS; y < altura; y += ENTRE_DEGRAUS) {
    pecas.push({ forma: caixa(largura, 0.04, GROSSURA * 0.7), x: 0, y });
  }
  const juntar = (campo, Tipo, mudar) =>
    Tipo.from(pecas.flatMap((peca, qual) => Array.from(peca.forma[campo], mudar(peca, qual))));
  const igual = () => (valor) => valor;
  const pontosPorPeca = pecas[0].forma.posicao.length / 3;
  return {
    posicao: juntar(
      "posicao",
      Float32Array,
      ({ x, y }) =>
        (valor, i) =>
          valor + [x, y, 0][i % 3],
    ),
    normal: juntar("normal", Float32Array, igual),
    uv: juntar("uv", Float32Array, igual),
    indices: juntar("indices", Uint32Array, (_, qual) => (valor) => valor + qual * pontosPorPeca),
  };
}
