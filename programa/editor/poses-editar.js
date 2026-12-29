// Mudar uma animação à mão: pôr um osso numa pose num instante, com os instantes à volta a acompanhar.
// Só contas: servem à vista do editor, ao MCP e aos testes. Nada aqui muda o clip que recebe: devolve outro.

/** @typedef {[number, number, number, number]} Quat */
/**
 * @typedef {object} Canal O que uma animação faz a uma parte de um osso.
 * @property {number} no O índice do nó.
 * @property {"t" | "r" | "s" | "f"} alvo Posição, rotação, escala, ou as formas.
 * @property {Float32Array} tempos
 * @property {Float32Array} valores
 * @property {string} modo LINEAR, STEP ou CUBICSPLINE.
 */
/** @typedef {{ duracao: number, canais: Canal[] }} Clip */
/** @typedef {{ t: number[], r: number[], s: number[], pai: number, nome: string }} No */

/** Duas chaves mais perto do que isto são a mesma. */
const MESMA = 0.012;
/** Uma curva passa a chaves com este intervalo. */
const PASSO_DA_CURVA = 1 / 30;
/** Com as chaves mais juntas do que isto, a animação vem de uma gravação. */
const JUNTAS = 0.12;
const QUANTOS = { t: 3, r: 4, s: 3 };
const GRAUS = Math.PI / 180;

/** Primeiro a segunda, depois a primeira. @param {number[]} a @param {number[]} b @returns {Quat} */
export const vezes = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
/** @param {number[]} q @returns {Quat} */
export const inverso = (q) => [-q[0], -q[1], -q[2], q[3]];

/** @param {number[]} q @returns {Quat} */
function unitario(q) {
  const tamanho = Math.hypot(...q) || 1;
  return q.map((valor) => valor / tamanho);
}

/**
 * De uma rotação para a outra, pelo caminho mais curto.
 * @param {number[]} de
 * @param {number[]} para
 * @param {number} k
 * @returns {Quat}
 */
function entre(de, para, k) {
  const produto = de.reduce((total, valor, i) => total + valor * para[i], 0);
  const sinal = produto < 0 ? -1 : 1;
  const angulo = Math.acos(Math.min(1, Math.abs(produto)));
  const seno = Math.sin(angulo);
  const [um, outro] =
    seno < 1e-5 ? [1 - k, k] : [Math.sin((1 - k) * angulo) / seno, Math.sin(k * angulo) / seno];
  return unitario(de.map((valor, i) => valor * um + para[i] * outro * sinal));
}

/** Uma rotação à volta dos eixos X, Y e Z, por esta ordem, em graus. @param {number[]} graus @returns {Quat} */
export function quatDeGraus([x, y, z]) {
  const eixo = (qual, graus) => {
    const q = [0, 0, 0, Math.cos((graus * GRAUS) / 2)];
    q[qual] = Math.sin((graus * GRAUS) / 2);
    return q;
  };
  return vezes(eixo(2, z), vezes(eixo(1, y), eixo(0, x)));
}

/** @param {number[]} q @returns {[number, number, number]} */
export function grausDeQuat([x, y, z, w]) {
  const seno = Math.max(-1, Math.min(1, 2 * (w * y - x * z)));
  if (Math.abs(seno) > 0.999999) {
    const resto = Math.atan2(-2 * (x * y - w * z), 1 - 2 * (x * x + z * z));
    return [0, Math.sign(seno) * 90, resto / GRAUS];
  }
  return [
    Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)) / GRAUS,
    Math.asin(seno) / GRAUS,
    Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)) / GRAUS,
  ];
}

/** Um ponto de uma curva cúbica do glTF. @param {Canal} canal @param {number} chave A de trás. @param {number} k */
function naCurva({ alvo, tempos, valores }, chave, k) {
  const quantos = QUANTOS[alvo];
  const outra = Math.min(chave + 1, tempos.length - 1);
  const intervalo = tempos[outra] - tempos[chave];
  const [k2, k3] = [k * k, k * k * k];
  const ler = (qual, parte, i) => valores[(qual * 3 + parte) * quantos + i];
  const ponto = Array.from(
    { length: quantos },
    (_, i) =>
      (2 * k3 - 3 * k2 + 1) * ler(chave, 1, i) +
      (k3 - 2 * k2 + k) * intervalo * ler(chave, 2, i) +
      (3 * k2 - 2 * k3) * ler(outra, 1, i) +
      (k3 - k2) * intervalo * ler(outra, 0, i),
  );
  return alvo === "r" ? unitario(ponto) : ponto;
}

/**
 * O valor de um canal num instante.
 * @param {Canal} canal
 * @param {number} tempo
 * @returns {number[]}
 */
export function valorEm(canal, tempo) {
  const { alvo, tempos, valores, modo } = canal;
  const quantos = QUANTOS[alvo];
  let chave = 0;
  while (chave < tempos.length - 1 && tempos[chave + 1] <= tempo) chave++;
  const outra = Math.min(chave + 1, tempos.length - 1);
  const intervalo = tempos[outra] - tempos[chave];
  const k = intervalo > 0 ? Math.max(0, Math.min(1, (tempo - tempos[chave]) / intervalo)) : 0;
  if (modo === "CUBICSPLINE") return naCurva(canal, chave, k);
  const ler = (qual) => Array.from(valores.subarray(qual * quantos, (qual + 1) * quantos));
  if (modo === "STEP" || k === 0) return ler(chave);
  if (alvo === "r") return entre(ler(chave), ler(outra), k);
  const [de, para] = [ler(chave), ler(outra)];
  return de.map((valor, i) => valor + (para[i] - valor) * k);
}

/** Uma curva feita em chaves, para se poder mudar. @param {Canal} canal @returns {Canal} */
function emChaves(canal) {
  if (canal.modo !== "CUBICSPLINE") return canal;
  const fim = canal.tempos.at(-1);
  const tempos = new Set(canal.tempos);
  for (let tempo = canal.tempos[0]; tempo < fim; tempo += PASSO_DA_CURVA) tempos.add(tempo);
  const ordem = [...tempos].sort((um, outro) => um - outro);
  return fazerCanal(
    canal.no,
    canal.alvo,
    ordem.map((tempo) => ({ tempo, valor: valorEm(canal, tempo) })),
  );
}

/**
 * @param {number} no
 * @param {"t" | "r" | "s"} alvo
 * @param {{ tempo: number, valor: number[] }[]} chaves
 * @returns {Canal}
 */
const fazerCanal = (no, alvo, chaves) => ({
  no,
  alvo,
  tempos: Float32Array.from(chaves.map(({ tempo }) => tempo)),
  valores: Float32Array.from(chaves.flatMap(({ valor }) => valor)),
  modo: "LINEAR",
});

/** @param {Clip} clip @param {number} no @param {string} alvo @returns {Canal | undefined} */
const canalDe = (clip, no, alvo) =>
  clip.canais.find((canal) => canal.no === no && canal.alvo === alvo);

/**
 * Troca um canal, ou junta-o. Sem canal novo, tira-o.
 * @param {Clip} clip
 * @param {number} no
 * @param {string} alvo
 * @param {Canal | null} novo
 * @returns {Clip}
 */
function comCanal(clip, no, alvo, novo) {
  const outros = clip.canais.filter((canal) => canal.no !== no || canal.alvo !== alvo);
  return { ...clip, canais: novo ? [...outros, novo] : outros };
}

/**
 * Uma animação de 24 chaves por segundo veio de uma gravação: mudar só uma chave dá um salto.
 * @param {Clip} clip
 * @returns {boolean}
 */
export function eGravacao({ canais }) {
  const com = canais.filter(({ tempos }) => tempos.length > 2);
  if (!com.length) return false;
  const juntas = com.filter(
    ({ tempos }) => (tempos.at(-1) - tempos[0]) / (tempos.length - 1) < JUNTAS,
  );
  return juntas.length * 2 > com.length;
}

/** Quanto conta uma mudança a esta distância do instante: 1 em cima dele, 0 no fim do alcance. @param {number} distancia @param {number} alcance */
function peso(distancia, alcance) {
  if (alcance === Infinity) return 1;
  if (distancia < MESMA) return 1;
  if (distancia >= alcance) return 0;
  const k = 1 - distancia / alcance;
  return k * k * (3 - 2 * k);
}

/** Acaba como começa? @param {Canal} canal */
function daVolta(canal) {
  const [de, para] = [valorEm(canal, canal.tempos[0]), valorEm(canal, canal.tempos.at(-1))];
  const longe = (sinal) => Math.hypot(...de.map((valor, i) => valor - para[i] * sinal));
  const distancia = canal.alvo === "r" ? Math.min(longe(1), longe(-1)) : longe(1);
  return canal.tempos.length > 2 && distancia < 0.01;
}

/**
 * Põe um osso num valor num instante.
 * @param {Clip} clip
 * @param {object} oque
 * @param {number} oque.no
 * @param {"t" | "r" | "s"} oque.alvo
 * @param {number} oque.tempo
 * @param {number[]} oque.valor
 * @param {number[]} oque.repouso O valor do osso sem animação.
 * @param {number} [oque.alcance] Segundos para cada lado que acompanham. 0: só esta chave. Infinity: a animação toda.
 * @returns {Clip}
 */
export function porChave(clip, { no, alvo, tempo, valor, repouso, alcance = 0 }) {
  const velho = canalDe(clip, no, alvo);
  if (!velho && (alcance === 0 || alcance === Infinity))
    return comCanal(clip, no, alvo, fazerCanal(no, alvo, [{ tempo, valor }]));
  const canal = velho ? emChaves(velho) : fazerCanal(no, alvo, [{ tempo: 0, valor: repouso }]);
  const { duracao } = clip;
  const volta = alcance > 0 && daVolta(canal);
  const distancia = (outro) => {
    const direta = Math.abs(outro - tempo);
    return volta ? Math.min(direta, duracao - direta) : direta;
  };
  const tempos = Array.from(canal.tempos);
  const juntar = (novo) => {
    if (novo < 0 || novo > duracao) return;
    if (!tempos.some((outro) => Math.abs(outro - novo) < MESMA)) tempos.push(novo);
  };
  juntar(tempo);
  if (alcance > 0 && alcance !== Infinity) [tempo - alcance, tempo + alcance].forEach(juntar);
  tempos.sort((um, outro) => um - outro);
  const antes = valorEm(canal, tempo);
  const diferenca = alvo === "r" ? vezes(valor, inverso(antes)) : null;
  const chaves = tempos.map((outro) => {
    const era = valorEm(canal, outro);
    const conta = peso(distancia(outro), alcance);
    if (!conta) return { tempo: outro, valor: era };
    if (Math.abs(outro - tempo) < MESMA) return { tempo: outro, valor };
    if (diferenca) {
      return { tempo: outro, valor: unitario(vezes(entre([0, 0, 0, 1], diferenca, conta), era)) };
    }
    return { tempo: outro, valor: era.map((numero, i) => numero + (valor[i] - antes[i]) * conta) };
  });
  return comCanal(clip, no, alvo, fazerCanal(no, alvo, chaves));
}

/**
 * Tira as chaves de um osso num instante.
 * @param {Clip} clip
 * @param {number} no
 * @param {number} tempo
 * @returns {Clip}
 */
export function tirarChaves(clip, no, tempo) {
  let novo = clip;
  for (const canal of clip.canais) {
    if (canal.no !== no || canal.alvo === "f") continue;
    const direito = emChaves(canal);
    const chaves = Array.from(direito.tempos, (outro) => ({
      tempo: outro,
      valor: valorEm(direito, outro),
    })).filter((chave) => Math.abs(chave.tempo - tempo) >= MESMA);
    if (chaves.length === direito.tempos.length) continue;
    novo = comCanal(
      novo,
      no,
      canal.alvo,
      chaves.length ? fazerCanal(no, canal.alvo, chaves) : null,
    );
  }
  return novo;
}

/** Os instantes onde um osso tem chaves. @param {Clip} clip @param {number} no @returns {number[]} */
export function chavesDe(clip, no) {
  const canais = clip.canais.filter((canal) => canal.no === no && canal.alvo !== "f");
  const tempos = canais
    .flatMap((canal) => Array.from(canal.tempos))
    .sort((um, outro) => um - outro);
  return tempos.filter((tempo, i) => !i || tempo - tempos[i - 1] >= MESMA);
}

/**
 * O valor de um osso num instante, com ou sem canal.
 * @param {Clip} clip
 * @param {No[]} nos
 * @param {number} no
 * @param {"t" | "r" | "s"} alvo
 * @param {number} tempo
 * @returns {number[]}
 */
export function valorDoOsso(clip, nos, no, alvo, tempo) {
  const canal = canalDe(clip, no, alvo);
  return canal ? valorEm(canal, tempo) : Array.from(nos[no][alvo]);
}

/**
 * Quanto está um osso rodado, nos eixos do modelo.
 * @param {Clip} clip
 * @param {No[]} nos
 * @param {number} no
 * @param {number} tempo
 * @returns {Quat}
 */
export function rotacaoNoModelo(clip, nos, no, tempo) {
  /** @type {Quat} */
  let soma = [0, 0, 0, 1];
  for (let osso = no; osso >= 0; osso = nos[osso].pai)
    soma = vezes(valorDoOsso(clip, nos, osso, "r", tempo), soma);
  return soma;
}

/**
 * A rotação que um osso passa a ter se rodar mais um bocado, nos eixos do modelo: X para o lado, Y para cima, Z para a frente.
 * @param {Clip} clip @param {No[]} nos @param {number} no @param {number} tempo
 * @param {number[]} graus
 * @returns {Quat}
 */
export function rodarMais(clip, nos, no, tempo, graus) {
  const agora = valorDoOsso(clip, nos, no, "r", tempo);
  const { pai } = nos[no];
  const doPai = pai >= 0 ? rotacaoNoModelo(clip, nos, pai, tempo) : [0, 0, 0, 1];
  const rodado = vezes(quatDeGraus(graus), vezes(doPai, agora));
  return unitario(vezes(inverso(doPai), rodado));
}

/**
 * Muda a duração. As chaves que ficam de fora perdem-se.
 * @param {Clip} clip
 * @param {number} duracao
 * @returns {Clip}
 */
export function comDuracao(clip, duracao) {
  const canais = clip.canais.map((canal) => {
    if (canal.alvo === "f" || canal.tempos.at(-1) <= duracao + MESMA) return canal;
    const direito = emChaves(canal);
    const chaves = Array.from(direito.tempos)
      .filter((tempo) => tempo < duracao - MESMA)
      .concat(duracao)
      .map((tempo) => ({ tempo, valor: valorEm(direito, tempo) }));
    return fazerCanal(canal.no, canal.alvo, chaves);
  });
  return { duracao, canais };
}
