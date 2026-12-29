// De que peças é feito um ragdoll: que osso leva cada uma, a forma dela, o peso e até onde a junta dobra.
// As formas medem-se na malha: cada peça fica do tamanho da parte do corpo que os ossos dela mexem.
import {
  cruzar,
  direcaoDe,
  distanciaEntre,
  escalar,
  medida,
  rodarVetor,
  rotacaoContraria,
  rotacaoEntre,
  semEixo,
  somar,
  tirar,
} from "../core/vetores.js";
import { corpoHumano } from "../r3d/corpo-humano.js";
import { lugarDe, ossosDe, rotacaoDe } from "../r3d/ossos.js";
import { decompor } from "../core/mat.js";

/** @typedef {import("../core/vetores.js").Vetor} Vetor */
/** @typedef {import("../core/vetores.js").Rotacao} Rotacao */

/**
 * @typedef {object} JuntaDaPeca Os sentidos são os da pose de repouso, no espaço do modelo.
 * @property {"rotula" | "dobradica"} tipo
 * @property {Vetor} eixo Rótula: para onde aponta a peça. Dobradiça: o eixo à volta do qual dobra.
 * @property {Vetor} centro Rótula: o meio do cone por onde a peça pode andar.
 * @property {number} abre Rótula: metade do cone, em graus. Dobradiça: quanto dobra.
 * @property {number} torce Rótula: quanto roda sobre si, em graus.
 */

/**
 * @typedef {object} Peca
 * @property {string} nome
 * @property {string} tipo A parte do corpo, sem o lado. «qualquer», num esqueleto que não é de pessoa.
 * @property {number} no O osso que a leva.
 * @property {number} pai Que peça a segura. -1: nenhuma.
 * @property {"caixa" | "capsula"} forma
 * @property {Vetor} medidas Caixa: largura, altura e fundo. Cápsula: diâmetro, altura, diâmetro.
 * @property {Vetor} centro No espaço do osso.
 * @property {Rotacao} rotacao Do espaço da forma para o do osso.
 * @property {number} parte Que parte do peso todo é a dela.
 * @property {JuntaDaPeca | null} junta
 */

/** Que parte do peso do corpo tem cada peça, e a forma dela. */
const FEITIO = {
  anca: { forma: "caixa", parte: 0.15 },
  barriga: { forma: "caixa", parte: 0.14 },
  peito: { forma: "caixa", parte: 0.21 },
  cabeca: { forma: "ovo", parte: 0.08 },
  braco: { forma: "capsula", parte: 0.03 },
  antebraco: { forma: "capsula", parte: 0.02 },
  mao: { forma: "caixa", parte: 0.01 },
  coxa: { forma: "capsula", parte: 0.1 },
  canela: { forma: "capsula", parte: 0.045 },
  pe: { forma: "caixa", parte: 0.015 },
};
/** As peças de um lado, de dentro para fora. */
const DO_LADO = [
  ["braco", "peito"],
  ["antebraco", "braco"],
  ["mao", "antebraco"],
  ["coxa", "anca"],
  ["canela", "coxa"],
  ["pe", "canela"],
];
/** Da malha conta esta parte, para um laço ou um botão não fazerem a peça maior. */
const FATIA = [0.06, 0.94];
/** Um membro é mais fino do que o ponto mais largo dele. */
const LARGURA_DO_MEMBRO = 0.7;
const MENOR_MEDIDA = 0.03;

/**
 * Os ossos que serão peças, por ordem: quem segura vem primeiro.
 * @param {import("../r3d/ossos.js").Ossos} ossos
 * @returns {{ nome: string, tipo: string, no: number, pai: number }[]}
 */
function pecasDeUmaPessoa(ossos) {
  const corpo = corpoHumano(ossos);
  if (corpo.anca === undefined) return [];
  const pecas = [];
  const juntar = (nome, tipo, no, dono) => {
    if (no === undefined) return;
    const pai = dono ? pecas.findIndex((peca) => peca.nome === dono) : -1;
    if (!dono || pai >= 0) pecas.push({ nome, tipo, no, pai });
  };
  const { costas } = corpo;
  juntar("anca", "anca", corpo.anca, "");
  if (costas.length > 1) juntar("barriga", "barriga", costas[0], "anca");
  juntar("peito", "peito", costas.at(-1), costas.length > 1 ? "barriga" : "anca");
  juntar("cabeca", "cabeca", corpo.cabeca, "peito");
  for (const lado of ["esquerda", "direita"]) {
    for (const [parte, dono] of DO_LADO) {
      const doMeio = dono === "peito" || dono === "anca";
      juntar(`${parte} ${lado}`, parte, corpo[lado][parte], doMeio ? dono : `${dono} ${lado}`);
    }
  }
  return pecas;
}

/**
 * As peças de um esqueleto qualquer, pelos nomes dos ossos.
 * @param {import("../r3d/ossos.js").Ossos} ossos
 * @param {string[]} nomes
 * @returns {{ nome: string, tipo: string, no: number, pai: number }[]}
 */
function pecasPelosNomes(ossos, nomes) {
  const pedidos = nomes.map((nome) => {
    const no = ossos.indice(nome);
    if (no < 0) throw new Error(`o osso «${nome}» não existe`);
    return no;
  });
  const porOrdem = ossos.ordem.filter((no) => pedidos.includes(no));
  return porOrdem.map((no) => {
    let dono = ossos.nos[no].pai;
    while (dono >= 0 && !porOrdem.includes(dono)) dono = ossos.nos[dono].pai;
    return { nome: ossos.nos[no].nome, tipo: "qualquer", no, pai: porOrdem.indexOf(dono) };
  });
}

/**
 * Os vértices que cada peça leva, no espaço do osso dela.
 * @param {object} gltf
 * @param {import("../r3d/ossos.js").Ossos} ossos
 * @param {{ no: number }[]} pecas
 * @returns {Vetor[][]}
 */
function pontosDasPecas(gltf, ossos, pecas) {
  const pontos = pecas.map(() => []);
  const pecaDoNo = ossos.nos.map((_, no) => {
    let i = no;
    while (i >= 0 && !pecas.some((peca) => peca.no === i)) i = ossos.nos[i].pai;
    return pecas.findIndex((peca) => peca.no === i);
  });
  for (const { malha, pele } of ossos.nos) {
    if (malha < 0 || pele < 0) continue;
    for (const { geo } of gltf.malhas[malha]) {
      if (geo.ossos) repartirVertices(geo, gltf.peles[pele], { pecas, pecaDoNo, pontos });
    }
  }
  return pontos;
}

/**
 * @param {object} geo
 * @param {{ juntas: number[], inversas: Float32Array }} pele
 * @param {{ pecas: { no: number }[], pecaDoNo: number[], pontos: Vetor[][] }} para
 */
function repartirVertices(geo, pele, { pecas, pecaDoNo, pontos }) {
  const { posicao, ossos, pesos } = geo;
  for (let i = 0; i < posicao.length / 3; i++) {
    let maior = 0;
    for (let k = 1; k < 4; k++) if (pesos[i * 4 + k] > pesos[i * 4 + maior]) maior = k;
    const qual = pecaDoNo[pele.juntas[ossos[i * 4 + maior]]];
    const junta = qual < 0 ? -1 : pele.juntas.indexOf(pecas[qual].no);
    if (junta < 0) continue;
    const inicio = junta * 16;
    const { inversas } = pele;
    const [x, y, z] = [posicao[i * 3], posicao[i * 3 + 1], posicao[i * 3 + 2]];
    pontos[qual].push(
      [0, 1, 2].map(
        (e) =>
          inversas[inicio + e] * x +
          inversas[inicio + 4 + e] * y +
          inversas[inicio + 8 + e] * z +
          inversas[inicio + 12 + e],
      ),
    );
  }
}

/** @param {number[]} valores @param {number} onde De 0 a 1. */
function naFatia(valores, onde) {
  const ordem = [...valores].sort((um, outro) => um - outro);
  return ordem[Math.round((ordem.length - 1) * onde)] ?? 0;
}

/**
 * A caixa à volta dos pontos, com os lados a direito com o modelo.
 * @param {Vetor[]} pontos No espaço do osso.
 * @param {Rotacao} doOsso Como o osso está virado em repouso.
 * @returns {{ medidas: Vetor, centro: Vetor, rotacao: Rotacao }}
 */
function caixaDe(pontos, doOsso) {
  const rotacao = rotacaoContraria(doOsso);
  const virados = pontos.map((ponto) => rodarVetor(doOsso, ponto));
  const limites = [0, 1, 2].map((e) => {
    const valores = virados.map((ponto) => ponto[e]);
    return [naFatia(valores, FATIA[0]), naFatia(valores, FATIA[1])];
  });
  const medidas = limites.map(([de, ate]) => ate - de);
  const meio = limites.map(([de, ate]) => (de + ate) / 2);
  return { medidas, centro: rodarVetor(rotacao, meio), rotacao };
}

/**
 * A cápsula ao longo de um membro, da junta dele até à seguinte.
 * @param {Vetor[]} pontos No espaço do osso.
 * @param {Vetor} fim Onde está a junta seguinte, no espaço do osso.
 * @returns {{ medidas: Vetor, centro: Vetor, rotacao: Rotacao }}
 */
function capsulaDe(pontos, fim) {
  const comprimento = medida(fim);
  const eixo = direcaoDe(fim);
  const larguras = pontos.map((ponto) => medida(semEixo(ponto, eixo)));
  const deLado = pontos.length ? naFatia(larguras, LARGURA_DO_MEMBRO) : comprimento * 0.2;
  const raio = Math.min(comprimento * 0.4, Math.max(comprimento * 0.1, deLado));
  return {
    medidas: [raio * 2, comprimento, raio * 2],
    centro: fim.map((valor) => valor / 2),
    rotacao: rotacaoEntre([0, 1, 0], eixo),
  };
}

/**
 * Uma cápsula de pé dentro da caixa: a cabeça rebola em vez de assentar numa face.
 * @param {{ medidas: Vetor, centro: Vetor, rotacao: Rotacao }} caixa
 */
function ovoDe({ medidas, centro, rotacao }) {
  const grossura = (medidas[0] + medidas[2]) / 2;
  return { medidas: [grossura, Math.max(medidas[1], grossura * 1.01), grossura], centro, rotacao };
}

/** Os sentidos do corpo, na pose de repouso. */
class Sentidos {
  /**
   * @param {import("../r3d/ossos.js").Ossos} ossos
   * @param {{ nome: string, tipo: string, no: number }[]} pecas
   */
  constructor(ossos, pecas) {
    /** @type {Float32Array} */
    this.repouso = ossos.repouso;
    /** @type {Vetor} */
    this.cima = [0, 1, 0];
    /** @type {Vetor} */
    this.frente = frenteDoCorpo(ossos);
    /** @type {Vetor | null} */
    this.meio = pecas.length ? lugarDe(this.repouso, pecas[0].no) : null;
  }

  /** Para fora do corpo, deste lado. @param {number} no @returns {Vetor} */
  fora(no) {
    const lado = cruzar(this.cima, this.frente);
    const deQueLado = escalar(tirar(lugarDe(this.repouso, no), this.meio), lado);
    return lado.map((valor) => valor * Math.sign(deQueLado || 1));
  }

  /**
   * @param {Vetor} fora
   * @param {number[]} quanto Para fora, para a frente e para cima.
   * @returns {Vetor}
   */
  juntar(fora, [paraFora, paraFrente, paraCima]) {
    return direcaoDe(
      [0, 1, 2].map(
        (e) => fora[e] * paraFora + this.frente[e] * paraFrente + this.cima[e] * paraCima,
      ),
    );
  }
}

/**
 * Para onde o corpo está virado em repouso: para onde apontam os pés. Sem pés, +Z, como é costume nos .glb.
 * @param {import("../r3d/ossos.js").Ossos} ossos
 * @returns {Vetor}
 */
export function frenteDoCorpo(ossos) {
  const corpo = corpoHumano(ossos);
  let soma = [0, 0, 0];
  for (const { pe, dedos } of [corpo.esquerda, corpo.direita]) {
    if (pe === undefined || dedos === undefined) continue;
    soma = somar(soma, tirar(lugarDe(ossos.repouso, dedos), lugarDe(ossos.repouso, pe)));
  }
  return direcaoDe([soma[0], 0, soma[2]], [0, 0, 1]);
}

/**
 * Até onde cada parte dobra. centro: para fora, para a frente e para cima. Nas dobradiças, para onde dobra.
 * @type {Record<string, { centro?: number[], dobraPara?: number, abre: number, torce?: number }>}
 */
const LIMITES = {
  barriga: { centro: [0, 0.2, 1], abre: 22, torce: 20 },
  peito: { centro: [0, 0.1, 1], abre: 18, torce: 20 },
  cabeca: { centro: [0, 0.1, 1], abre: 40, torce: 50 },
  braco: { centro: [0.65, 0.55, -0.35], abre: 80, torce: 80 },
  antebraco: { dobraPara: 1, abre: 128 },
  coxa: { centro: [0.18, 0.75, -1], abre: 58, torce: 35 },
  canela: { dobraPara: -1, abre: 122 },
};
/** O que não está na tabela: anda à volta do sítio onde está em repouso. */
const DOS_OUTROS = { mao: { abre: 45, torce: 35 }, pe: { abre: 32, torce: 20 } };
const DE_QUALQUER = { abre: 45, torce: 35 };

/**
 * @param {{ tipo: string, no: number }} peca
 * @param {Vetor} aponta Para onde ela vai em repouso.
 * @param {Sentidos} sentidos
 * @returns {JuntaDaPeca}
 */
function juntaDaPeca({ tipo, no }, aponta, sentidos) {
  const limites = LIMITES[tipo];
  if (!limites) {
    const { abre, torce } = DOS_OUTROS[tipo] ?? DE_QUALQUER;
    return { tipo: "rotula", eixo: aponta, centro: aponta, abre, torce };
  }
  if (limites.dobraPara) {
    const para = sentidos.frente.map((valor) => valor * limites.dobraPara);
    const eixo = direcaoDe(cruzar(aponta, para), [1, 0, 0]);
    return { tipo: "dobradica", eixo, centro: aponta, abre: limites.abre, torce: 0 };
  }
  const centro = sentidos.juntar(sentidos.fora(no), limites.centro);
  const deMembro = tipo === "braco" || tipo === "coxa";
  const eixo = deMembro ? aponta : sentidos.cima;
  return { tipo: "rotula", eixo, centro, abre: limites.abre, torce: limites.torce };
}

/**
 * O fim de um membro, no espaço do osso dele: a peça que ele segura, ou o meio dos pontos.
 * @param {object[]} pecas
 * @param {number} qual
 * @param {Vetor[]} pontos
 * @param {import("../r3d/ossos.js").Ossos} ossos
 * @returns {Vetor}
 */
function fimDaPeca(pecas, qual, pontos, ossos) {
  const { no, tipo } = pecas[qual];
  const segura = pecas.filter((peca) => peca.pai === qual);
  if (segura.length === 1 && tipo !== "anca") {
    const dali = tirar(lugarDe(ossos.repouso, segura[0].no), lugarDe(ossos.repouso, no));
    return semVolta(ossos, no, dali);
  }
  if (!pontos.length) return [0, MENOR_MEDIDA * 4, 0];
  const meio = pontos.reduce(somar).map((valor) => (valor / pontos.length) * 2);
  return distanciaEntre(meio, [0, 0, 0]) > 1e-4 ? meio : [0, MENOR_MEDIDA * 4, 0];
}

/**
 * Do espaço do modelo, em repouso, para o do osso.
 * @param {import("../r3d/ossos.js").Ossos} ossos
 * @param {number} no
 * @param {Vetor} vetor
 * @returns {Vetor}
 */
function semVolta(ossos, no, vetor) {
  const virado = rodarVetor(rotacaoContraria(rotacaoDe(ossos.repouso, no)), vetor);
  const escala = escalaDoNo(ossos.repouso, no);
  return virado.map((valor) => valor / escala);
}

/**
 * @param {Float32Array} matrizes
 * @param {number} no
 * @returns {number}
 */
export function escalaDoNo(matrizes, no) {
  const escala = [1, 1, 1];
  decompor(matrizes, [0, 0, 0], [0, 0, 0, 1], escala, no * 16);
  return Math.abs(escala[1]) || 1;
}

/**
 * O plano de um ragdoll. Sem nomes de ossos, procura as partes de uma pessoa.
 * @param {object} gltf
 * @param {string[]} [nomes]
 * @returns {Peca[]}
 */
export function planoDoRagdoll(gltf, nomes = []) {
  const ossos = ossosDe(gltf);
  const pecas = nomes.length ? pecasPelosNomes(ossos, nomes) : pecasDeUmaPessoa(ossos);
  if (pecas.length < 2)
    throw new Error(
      "não encontrei os ossos de uma pessoa neste modelo. Escreve em «Ossos» os nomes dos que caem, " +
        `separados por vírgulas. Há: ${ossos.nos
          .map((no) => no.nome)
          .filter(Boolean)
          .join(", ")}`,
    );
  const pontos = pontosDasPecas(gltf, ossos, pecas);
  const sentidos = new Sentidos(ossos, pecas);
  const soma = pecas.reduce((total, { tipo }) => total + (FEITIO[tipo]?.parte ?? 0.05), 0);
  return pecas.map((peca, qual) => {
    const { forma, parte } = FEITIO[peca.tipo] ?? { forma: "capsula", parte: 0.05 };
    const doOsso = rotacaoDe(ossos.repouso, peca.no);
    const fim = fimDaPeca(pecas, qual, pontos[qual], ossos);
    const deCapsula = forma === "capsula" || pontos[qual].length < 8;
    let feitio = deCapsula ? capsulaDe(pontos[qual], fim) : caixaDe(pontos[qual], doOsso);
    if (!deCapsula && forma === "ovo") feitio = ovoDe(feitio);
    const aponta = direcaoDe(rodarVetor(doOsso, fim));
    return {
      nome: peca.nome,
      tipo: peca.tipo,
      no: peca.no,
      pai: peca.pai,
      forma: deCapsula || forma === "ovo" ? "capsula" : "caixa",
      ...feitio,
      parte: parte / soma,
      junta: peca.pai < 0 ? null : juntaDaPeca(peca, aponta, sentidos),
    };
  });
}
