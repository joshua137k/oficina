// Andar pela animação (root motion): quanto cada animação desloca o corpo, e a pose sem esse deslocamento.
import { compor, decompor, multiplicar } from "../core/mat.js";
import {
  juntarRotacoes,
  rodarVetor,
  rotacaoContraria,
  rotacaoNoEixo,
  tirar,
} from "../core/vetores.js";
import { corpoHumano } from "./corpo-humano.js";
import { lugarDe, ossosDe, rotacaoDe } from "./ossos.js";
import { amostrar, pose } from "./poses.js";

/** @typedef {import("../core/vetores.js").Vetor} Vetor */

/**
 * @typedef {object} Percurso O caminho de uma animação, visto de cima, no espaço do modelo.
 * @property {number} duracao
 * @property {Float32Array} pontos x, z e a volta (radianos), a cada FATIA de segundo, desde o princípio.
 * @property {number} no O osso de onde se tira o deslocamento. -1: a pose fica como está.
 * @property {boolean} anda Vai a algum lado? Uma animação parada não anda.
 * @property {[number, number]} inicio Onde o osso está no princípio da animação: x e z.
 * @property {[number, number]} meio Onde ele fica na pose, quando se lhe tira o caminho.
 */

/** @typedef {"osso" | "pes"} ModoDaRaiz «osso»: o caminho está na animação. «pes»: tira-se dos pés que assentam. */

/** De quanto em quanto tempo se mede a animação, em segundos. */
const FATIA = 1 / 60;
/** Abaixo disto, em relação à altura do modelo, é só o balanço do corpo. */
const E_BALANCO = 0.06;
/** Quanto se alisa a velocidade tirada dos pés, para cada lado, em segundos. */
const ALISAR = 0.1;
/** Um pé mais alto do que isto, em relação à altura do modelo, já não está assente. */
const ASSENTE = 0.012;

/** @param {number} angulo Em radianos. @returns {number} O mesmo, entre -π e π. */
const semVoltas = (angulo) => angulo - Math.round(angulo / (2 * Math.PI)) * 2 * Math.PI;

/** Uma animação lida aos bocadinhos: onde está cada nó em cada instante. */
class Medicao {
  /** @param {object} gltf @param {{ duracao: number, canais: object[] }} clip */
  constructor(gltf, clip) {
    /** @type {object} */
    this.gltf = gltf;
    /** @type {{ duracao: number, canais: object[] }} */
    this.clip = clip;
    /** @type {import("./poses.js").Pose} */
    this.pose = pose(gltf.nos.length, gltf.totalDeFormas);
    /** @type {Float32Array} */
    this.mundo = new Float32Array(gltf.nos.length * 16);
    /** @type {number} */
    this.quantas = Math.max(1, Math.ceil(clip.duracao / FATIA));
  }

  /** @param {number} fatia @param {number[]} nos Os nós de que se quer o lugar, com os pais primeiro. */
  ir(fatia, nos) {
    amostrar(this.gltf, this.clip, (this.clip.duracao * fatia) / this.quantas, this.pose);
    matrizesDe(this.gltf, this.pose, nos, this.mundo);
  }
}

/**
 * @param {object} gltf
 * @param {number} no
 * @returns {number[]} O nó e tudo o que o segura, do princípio até ele.
 */
function linhaAte(gltf, no) {
  const linha = [];
  for (let i = no; i >= 0; i = gltf.nos[i].pai) linha.unshift(i);
  return linha;
}

const local = new Float32Array(16);

/**
 * @param {object} gltf
 * @param {import("./poses.js").Pose} daPose
 * @param {number[]} nos Com os pais primeiro.
 * @param {Float32Array} mundo Onde se escreve.
 */
function matrizesDe(gltf, daPose, nos, mundo) {
  for (const i of nos) {
    compor(local, daPose.t, daPose.r, daPose.s, i * 3, i * 4, i * 3);
    const { pai } = gltf.nos[i];
    if (pai < 0) mundo.set(local, i * 16);
    else multiplicar(mundo, mundo, local, pai * 16, 0, i * 16);
  }
}

/** O caminho de cada animação de um esqueleto. */
export class Raiz {
  /**
   * @param {object} gltf
   * @param {{ modo: ModoDaRaiz, osso?: string, rodar?: boolean }} opcoes osso: vazio, o primeiro que saia do sítio.
   */
  constructor(gltf, { modo, osso = "", rodar = false }) {
    /** @type {object} */
    this.gltf = gltf;
    /** @type {ModoDaRaiz} */
    this.modo = modo;
    /** @type {boolean} */
    this.rodar = rodar;
    /** @type {number} */
    this.osso = osso ? gltf.nos.findIndex((no) => no.nome === osso) : -1;
    if (osso && this.osso < 0) throw new Error(`o osso da raiz «${osso}» não existe no modelo`);
    /** @type {number} */
    this.altura = alturaDoEsqueleto(gltf);
    /** @type {WeakMap<object, Percurso>} */
    this.percursos = new WeakMap();
    /** @type {Float32Array} Para as contas de uma pose. */
    this.mundo = new Float32Array(gltf.nos.length * 16);
    /** @type {{ no: number, linha: number[] }[]} Os pés e as pontas deles. */
    this.apoios = modo === "pes" ? this._acharApoios() : [];
  }

  _acharApoios() {
    const { esquerda, direita } = corpoHumano(ossosDe(this.gltf));
    const nos = [esquerda, direita].flatMap(({ canela, pe, dedos }) =>
      pe === undefined ? [canela] : [pe, dedos],
    );
    const achados = nos.filter((no) => no !== undefined);
    if (achados.length < 2)
      throw new Error(
        "não encontrei os pés deste modelo: usa o modo «osso» para andar pela animação",
      );
    return achados.map((no) => ({ no, linha: linhaAte(this.gltf, no) }));
  }

  /** @param {{ duracao: number, canais: object[] }} clip @returns {Percurso} */
  percurso(clip) {
    let feito = this.percursos.get(clip);
    if (!feito) {
      const medicao = new Medicao(this.gltf, clip);
      feito = this.modo === "pes" ? this._pelosPes(medicao) : this._peloOsso(medicao);
      this.percursos.set(clip, feito);
    }
    return feito;
  }

  /** @param {Medicao} medicao @returns {Percurso} */
  _parado(medicao) {
    const pontos = new Float32Array((medicao.quantas + 1) * 3);
    return {
      duracao: medicao.clip.duracao,
      pontos,
      no: -1,
      anda: false,
      inicio: [0, 0],
      meio: [0, 0],
    };
  }

  /** @param {Medicao} medicao @returns {Percurso} */
  _peloOsso(medicao) {
    const comLugar = new Set(
      medicao.clip.canais.filter(({ alvo }) => alvo === "t").map(({ no }) => no),
    );
    const candidatos =
      this.osso >= 0 ? [this.osso] : this.gltf.ordem.filter((no) => comLugar.has(no)).slice(0, 4);
    for (const no of candidatos) {
      const percurso = this._caminhoDoOsso(medicao, no);
      if (percurso.anda) return percurso;
    }
    return this._parado(medicao);
  }

  /** @param {Medicao} medicao @param {number} no @returns {Percurso} */
  _caminhoDoOsso(medicao, no) {
    const percurso = this._parado(medicao);
    const { pontos } = percurso;
    const linha = linhaAte(this.gltf, no);
    const { repouso } = ossosDe(this.gltf);
    const emRepouso = lugarDe(repouso, no);
    const semRepouso = rotacaoContraria(rotacaoDe(repouso, no));
    let primeiro = null;
    let volta = 0;
    let maisLonge = 0;
    for (let i = 0; i <= medicao.quantas; i++) {
      medicao.ir(i, linha);
      const [x, , z] = lugarDe(medicao.mundo, no);
      const [olhaX, , olhaZ] = rodarVetor(
        juntarRotacoes(rotacaoDe(medicao.mundo, no), semRepouso),
        [0, 0, 1],
      );
      const angulo = Math.atan2(olhaX, olhaZ);
      primeiro ??= { x, z, angulo };
      volta += i ? semVoltas(angulo - primeiro.angulo - volta) : 0;
      pontos.set([x - primeiro.x, z - primeiro.z, this.rodar ? volta : 0], i * 3);
      maisLonge = Math.max(maisLonge, Math.hypot(x - primeiro.x, z - primeiro.z));
    }
    const rodou = this.rodar && Math.abs(volta) > 0.3;
    percurso.anda = maisLonge > this.altura * E_BALANCO || rodou;
    percurso.no = no;
    percurso.inicio = [primeiro.x, primeiro.z];
    // uma animação cortada a meio de uma gravação começa longe: o corpo volta para cima da origem
    const perto = Math.hypot(primeiro.x - emRepouso[0], primeiro.z - emRepouso[2]);
    const longeDemais = perto > this.altura * 0.25;
    percurso.meio = longeDemais ? [emRepouso[0], emRepouso[2]] : percurso.inicio;
    return percurso;
  }

  /**
   * Numa animação «no sítio», o pé que assenta desliza para trás: o corpo anda o mesmo para a frente.
   * @param {Medicao} medicao
   * @returns {Percurso}
   */
  _pelosPes(medicao) {
    const { quantas } = medicao;
    const lugares = this.apoios.map(() => []);
    for (let i = 0; i <= quantas; i++) {
      this.apoios.forEach(({ no, linha }, qual) => {
        medicao.ir(i, linha);
        lugares[qual].push(lugarDe(medicao.mundo, no));
      });
    }
    const baixos = lugares.map((lista) => Math.min(...lista.map(([, y]) => y)));
    const assente = this.altura * ASSENTE;
    const passos = [];
    for (let i = 0; i < quantas; i++) {
      const passo = { x: 0, z: 0, peso: 0 };
      lugares.forEach((lista, qual) => {
        const alto = Math.max(lista[i][1], lista[i + 1][1]) - baixos[qual];
        const peso = Math.exp(-((alto / assente) ** 2));
        passo.x -= (lista[i + 1][0] - lista[i][0]) * peso;
        passo.z -= (lista[i + 1][2] - lista[i][2]) * peso;
        passo.peso += peso;
      });
      passos.push(passo);
    }
    return this._somarPassos(medicao, passos);
  }

  /** @param {Medicao} medicao @param {{ x: number, z: number, peso: number }[]} passos @returns {Percurso} */
  _somarPassos(medicao, passos) {
    const percurso = this._parado(medicao);
    const { pontos } = percurso;
    const largura = Math.round(ALISAR / FATIA);
    const quantos = passos.length;
    const soma = (de, ate) => {
      const total = { x: 0, z: 0, peso: 1e-6 };
      for (let i = de; i <= ate; i++) {
        const passo = passos[((i % quantos) + quantos) % quantos];
        total.x += passo.x;
        total.z += passo.z;
        total.peso += passo.peso;
      }
      return total;
    };
    const geral = soma(0, quantos - 1);
    let maisLonge = 0;
    passos.forEach((_, i) => {
      const perto = soma(i - largura, i + largura);
      // sem nenhum pé no chão (a correr), segue à velocidade média
      const vale = Math.min(1, perto.peso / largura);
      const passo = (eixo) =>
        (perto[eixo] / perto.peso) * vale + (geral[eixo] / geral.peso) * (1 - vale);
      pontos[i * 3 + 3] = pontos[i * 3] + passo("x");
      pontos[i * 3 + 4] = pontos[i * 3 + 1] + passo("z");
      maisLonge = Math.max(maisLonge, Math.hypot(pontos[i * 3 + 3], pontos[i * 3 + 4]));
    });
    percurso.anda = maisLonge > this.altura * E_BALANCO;
    return percurso;
  }

  /**
   * Quanto o corpo anda de um instante a outro, no espaço do modelo virado como estava no primeiro.
   * @param {{ duracao: number, canais: object[] }} clip
   * @param {number} de Em segundos.
   * @param {number} ate Sem dar a volta: pode passar da duração, ou ser menor (para trás).
   * @param {boolean} ciclo
   * @returns {Vetor} x, z e a volta em radianos.
   */
  entre(clip, de, ate, ciclo) {
    const percurso = this.percurso(clip);
    if (!percurso.anda) return [0, 0, 0];
    const antes = lugarNoCaminho(percurso, de, ciclo);
    const depois = lugarNoCaminho(percurso, ate, ciclo);
    const [x, z] = virar(depois[0] - antes[0], depois[1] - antes[1], -antes[2]);
    return [x, z, depois[2] - antes[2]];
  }

  /**
   * Tira a uma pose o caminho que ela já andou: o boneco fica no sítio, e quem anda é a personagem.
   * @param {{ duracao: number, canais: object[] }} clip
   * @param {number} tempo
   * @param {import("./poses.js").Pose} daPose
   */
  tirarDaPose(clip, tempo, daPose) {
    const percurso = this.percurso(clip);
    if (!percurso.anda || percurso.no < 0) return;
    const { no, meio, inicio } = percurso;
    matrizesDe(this.gltf, daPose, linhaAte(this.gltf, no), this.mundo);
    const [andouX, andouZ, volta] = dentroDoCaminho(percurso, tempo);
    const [x, y, z] = lugarDe(this.mundo, no);
    const [ficaX, ficaZ] = virar(x - inicio[0] - andouX, z - inicio[1] - andouZ, -volta);
    this._escrever(daPose, no, [meio[0] + ficaX, y, meio[1] + ficaZ], volta);
  }

  /** @param {import("./poses.js").Pose} daPose @param {number} no @param {Vetor} lugar @param {number} volta */
  _escrever(daPose, no, lugar, volta) {
    const { pai } = this.gltf.nos[no];
    const doPai = { lugar: [0, 0, 0], rotacao: [0, 0, 0, 1], escala: [1, 1, 1] };
    if (pai >= 0) decompor(this.mundo, doPai.lugar, doPai.rotacao, doPai.escala, pai * 16);
    const semOPai = rotacaoContraria(doPai.rotacao);
    const dentro = rodarVetor(semOPai, tirar(lugar, doPai.lugar));
    for (let i = 0; i < 3; i++) daPose.t[no * 3 + i] = dentro[i] / doPai.escala[i];
    if (!volta) return;
    const semVolta = rotacaoNoEixo([0, 1, 0], -volta);
    const virado = juntarRotacoes(semVolta, rotacaoDe(this.mundo, no));
    daPose.r.set(juntarRotacoes(semOPai, virado), no * 4);
  }
}

/**
 * @param {number} x
 * @param {number} z
 * @param {number} volta Em radianos, à volta do eixo que aponta para cima.
 * @returns {[number, number]}
 */
export function virar(x, z, volta) {
  const seno = Math.sin(volta);
  const cosseno = Math.cos(volta);
  return [x * cosseno + z * seno, z * cosseno - x * seno];
}

/**
 * Dois caminhos seguidos: o segundo parte de onde o primeiro acabou.
 * @param {Vetor} um
 * @param {Vetor} outro
 */
function seguidos([x, z, volta], outro) {
  const [maisX, maisZ] = virar(outro[0], outro[1], volta);
  return [x + maisX, z + maisZ, volta + outro[2]];
}

/** O caminho ao contrário. @param {Vetor} caminho */
function deVolta([x, z, volta]) {
  const [paraX, paraZ] = virar(-x, -z, -volta);
  return [paraX, paraZ, -volta];
}

/**
 * @param {Percurso} percurso
 * @param {number} tempo Dentro da duração.
 * @returns {Vetor} x, z e a volta.
 */
function dentroDoCaminho({ duracao, pontos }, tempo) {
  const fatias = pontos.length / 3 - 1;
  const onde = duracao > 0 ? Math.max(0, Math.min(1, tempo / duracao)) * fatias : 0;
  const antes = Math.min(fatias - 1, Math.floor(onde));
  const quanto = onde - antes;
  return [0, 1, 2].map((e) => {
    const valor = pontos[antes * 3 + e];
    return valor + (pontos[antes * 3 + 3 + e] - valor) * quanto;
  });
}

/**
 * O mesmo, a contar com as voltas já dadas à animação.
 * @param {Percurso} percurso
 * @param {number} tempo
 * @param {boolean} ciclo
 */
function lugarNoCaminho(percurso, tempo, ciclo) {
  const { duracao } = percurso;
  if (!ciclo || !(duracao > 0)) return dentroDoCaminho(percurso, tempo);
  const voltas = Math.floor(tempo / duracao);
  const inteiro = dentroDoCaminho(percurso, duracao);
  const cada = voltas < 0 ? deVolta(inteiro) : inteiro;
  let lugar = [0, 0, 0];
  for (let i = 0; i < Math.abs(voltas); i++) lugar = seguidos(lugar, cada);
  return seguidos(lugar, dentroDoCaminho(percurso, tempo - voltas * duracao));
}

/** @param {object} gltf @returns {number} Do osso mais baixo ao mais alto, em repouso. */
function alturaDoEsqueleto(gltf) {
  const { repouso } = ossosDe(gltf);
  const juntas = gltf.peles.flatMap((pele) => pele.juntas);
  const alturas = (juntas.length ? juntas : gltf.ordem).map((no) => repouso[no * 16 + 13]);
  return Math.max(0.1, Math.max(...alturas) - Math.min(...alturas));
}
