// O AnimationPlayer do Godot: linhas do tempo que mudam propriedades de outros nós, tocam clips de modelos e chamam métodos.
import { curvas } from "../extras/tempo.js";
import {
  acertarRepouso,
  guardarRepouso,
  juntarRepouso,
  reporRepouso,
} from "./animador-repouso.js";
import { esquemaDe, NoCena, P } from "./no3d.js";

/**
 * O que se guarda na cena, na propriedade «animacoes» de um Animador:
 *   { "abrir": { duracao: 1.2, ciclo: "nao" | "repete" | "vaivem", pistas: [
 *       { no: "../Porta", prop: "pos", chaves: [{ t: 0, v: [0, 0, 0], c: "suave" }, { t: 1.2, v: [0, 3, 0] }] },
 *       { no: "../Boneco", tipo: "clip", chaves: [{ t: 0.4, v: "acenar", fade: 0.2, velocidade: 1, ciclo: true }] },
 *       { no: "../Som", tipo: "chamar", chaves: [{ t: 0.1, metodo: "tocar", dados: [] }] } ] } }
 * Um «clip» toca uma animação de um Modelo ou de um SpriteAnimado2D.
 * Sem «ciclo», o Modelo repete e o sprite faz o que diz a animação dele.
 * O caminho «no» é a partir do Animador. «c» é a curva dessa chave até à seguinte (por omissão, linear).
 * prop pode ser "guiao:nome", para uma propriedade do guião desse nó.
 */
export const CURVAS = [
  "linear",
  "suave",
  "entrar",
  "sair",
  "mola",
  "ressalto",
  "continua",
  "salto",
];
export const CICLOS = ["nao", "repete", "vaivem"];

// ---------- contas ----------
const eCor = (v) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
const continuo = (v) => typeof v === "number" || Array.isArray(v) || eCor(v);
/** Uma tabela de números: os pesos das caras de um Modelo ({ sorriso: 0.8 }). O que falta vale 0. */
const eTabela = (v) => !!v && typeof v === "object" && !Array.isArray(v);
/**
 * Faz uma conta em cada número de várias tabelas.
 * @param {Record<string, number>[]} tabelas
 * @param {(ler: (tabela: Record<string, number>) => number) => number} conta
 */
function porNome(tabelas, conta) {
  const nomes = new Set(tabelas.flatMap(Object.keys));
  return Object.fromEntries([...nomes].map((nome) => [nome, conta((tabela) => tabela[nome] ?? 0)]));
}
const rgb = (c) => {
  const n = parseInt(c.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
const hex = (l) =>
  "#" +
  l
    .map((x) =>
      Math.max(0, Math.min(255, Math.round(x)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");
/** De a para b. O que não se pode misturar (texto, sim/não) passa logo a b. */
export function misturarValores(a, b, k) {
  if (typeof a === "number" && typeof b === "number") return a + (b - a) * k;
  if (Array.isArray(a) && Array.isArray(b))
    return b.map((v, i) => (a[i] ?? v) + (v - (a[i] ?? v)) * k);
  if (eCor(a) && eCor(b)) return hex(misturarValores(rgb(a), rgb(b), k));
  if (eTabela(a) && eTabela(b)) return porNome([a, b], (ler) => ler(a) + (ler(b) - ler(a)) * k);
  return b;
}
/** Curva de Bézier como a do CSS: [x1, y1, x2, y2]. */
function bezier([x1, y1, x2, y2], x) {
  const em = (a, b, t) => 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t;
  let de = 0;
  let ate = 1;
  let t = x;
  for (let i = 0; i < 24; i++) {
    const e = em(x1, x2, t) - x;
    if (Math.abs(e) < 1e-6) break;
    if (e > 0) ate = t;
    else de = t;
    t = (de + ate) / 2;
  }
  return em(y1, y2, t);
}
/** Quanto do caminho está feito, com k de 0 a 1. */
export const pelaCurva = (c, k) =>
  Array.isArray(c) ? bezier(c, k) : (curvas[c] ?? curvas.linear)(k);

// somar passos de 1/60 não dá números redondos: 30 passos são 0,49999999999999994 s. O que está a menos disto é o mesmo instante
const E = 1e-9;
const encostar = (x, ...marcas) => marcas.find((m) => Math.abs(x - m) < E) ?? x;

// a chave que manda no instante t (a última que já passou), ou -1
function chaveEm(chaves, t) {
  let a = 0;
  let b = chaves.length - 1;
  if (!chaves.length || t < chaves[0].t) return -1;
  while (a < b) {
    const m = (a + b + 1) >> 1;
    if (chaves[m].t <= t) a = m;
    else b = m - 1;
  }
  return a;
}
/** O valor de uma pista de propriedade no instante t (em segundos), ou undefined se não tiver chaves. */
export function valorEm({ chaves }, t) {
  if (!chaves?.length) return undefined;
  if (eTabela(chaves[0].v)) {
    const deCada = (ler) => ({ chaves: chaves.map((chave) => ({ ...chave, v: ler(chave.v) })) });
    return porNome(
      chaves.map((chave) => chave.v),
      (ler) => valorEm(deCada(ler), t),
    );
  }
  const i = chaveEm(chaves, t);
  const a = chaves[Math.max(0, i)];
  const b = chaves[i + 1];
  if (i < 0 || !b || a.c === "salto" || !continuo(a.v)) return a.v;
  const d = b.t - a.t;
  const k = d > 0 ? (t - a.t) / d : 1;
  if (a.c !== "continua") return misturarValores(a.v, b.v, pelaCurva(a.c, k));
  // passa por todas as chaves sem parar em nenhuma (Hermite, com a inclinação tirada das vizinhas)
  const n = (v) => (eCor(v) ? rgb(v) : Array.isArray(v) ? v : [v]);
  const z = chaves[i - 1] ?? a;
  const e = chaves[i + 2] ?? b;
  const A = n(a.v);
  const B = n(b.v);
  const Z = n(z.v);
  const F = n(e.v);
  const k2 = k * k;
  const k3 = k2 * k;
  const r = A.map((p, j) => {
    const m0 = ((B[j] - Z[j]) / (b.t - z.t || 1)) * d;
    const m1 = ((F[j] - p) / (e.t - a.t || 1)) * d;
    return (
      (2 * k3 - 3 * k2 + 1) * p +
      (k3 - 2 * k2 + k) * m0 +
      (-2 * k3 + 3 * k2) * B[j] +
      (k3 - k2) * m1
    );
  });
  return eCor(a.v) ? hex(r) : Array.isArray(a.v) ? r : r[0];
}

/** Diz o que está mal numas «animacoes», ou null. É o que o editor e o MCP usam antes de gravar. */
export function erroNasAnimacoes(v) {
  const obj = (o) => o && typeof o === "object" && !Array.isArray(o);
  if (!obj(v)) return "tem de ser { nome: { duracao, ciclo, pistas } }";
  for (const [nome, a] of Object.entries(v)) {
    const mau = (q) => `animação «${nome}»: ${q}`;
    if (!obj(a)) return mau("tem de ser { duracao, ciclo, pistas }");
    if (!(Number.isFinite(a.duracao) && a.duracao > 0))
      return mau("«duracao» tem de ser um número de segundos maior que 0");
    if (a.ciclo !== undefined && !CICLOS.includes(a.ciclo))
      return mau("«ciclo» tem de ser " + CICLOS.join(", "));
    if (!Array.isArray(a.pistas)) return mau("falta a lista «pistas»");
    for (const [i, p] of a.pistas.entries()) {
      const pm = (q) => mau(`pista ${i + 1}${obj(p) && p.no ? ` («${p.no}»)` : ""}: ${q}`);
      if (!obj(p) || typeof p.no !== "string" || !p.no)
        return pm("falta «no», o caminho a partir do Animador, por exemplo «../Porta»");
      if (p.tipo !== undefined && !["prop", "clip", "chamar"].includes(p.tipo))
        return pm("«tipo» tem de ser prop, clip ou chamar");
      const tipo = p.tipo ?? "prop";
      if (tipo === "prop" && (typeof p.prop !== "string" || !p.prop))
        return pm("falta «prop», a propriedade que muda");
      if (!Array.isArray(p.chaves)) return pm("falta a lista «chaves»");
      let antes = -Infinity;
      let feitio = null;
      for (const c of p.chaves) {
        if (!obj(c) || !Number.isFinite(c.t) || c.t < 0)
          return pm("cada chave precisa de «t», em segundos, a partir de 0");
        if (c.t < antes)
          return pm(`as chaves têm de estar por ordem de tempo (${c.t} vem depois de ${antes})`);
        antes = c.t;
        if (tipo === "chamar") {
          if (typeof c.metodo !== "string" || !c.metodo)
            return pm("cada chave precisa de «metodo»");
          if (c.dados !== undefined && !Array.isArray(c.dados))
            return pm("«dados» tem de ser uma lista");
          continue;
        }
        if (tipo === "clip") {
          if (typeof c.v !== "string" || !c.v)
            return pm("cada chave precisa de «v», o nome da animação do modelo");
          for (const k of ["fade", "velocidade"])
            if (c[k] !== undefined && !Number.isFinite(c[k]))
              return pm(`«${k}» tem de ser um número`);
          continue;
        }
        if (
          c.v === undefined ||
          c.v === null ||
          (typeof c.v === "number" && !Number.isFinite(c.v)) ||
          (Array.isArray(c.v) && !c.v.every(Number.isFinite)) ||
          (eTabela(c.v) && !Object.values(c.v).every(Number.isFinite))
        )
          return pm("cada chave precisa de «v», o valor");
        const f = Array.isArray(c.v) ? "lista de " + c.v.length : typeof c.v;
        if (feitio && f !== feitio) return pm("os valores têm de ser todos do mesmo tipo");
        feitio = f;
        if (
          c.c !== undefined &&
          !CURVAS.includes(c.c) &&
          !(
            Array.isArray(c.c) &&
            c.c.length === 4 &&
            c.c.every(Number.isFinite) &&
            c.c[0] >= 0 &&
            c.c[0] <= 1 &&
            c.c[2] >= 0 &&
            c.c[2] <= 1
          )
        )
          return pm(
            `a curva «c» tem de ser ${CURVAS.join(", ")} ou [x1, y1, x2, y2], com x1 e x2 entre 0 e 1`,
          );
      }
    }
  }
  return null;
}

const FICHEIRO = /^[^\s:]+\.(glb|gltf|png|jpe?g|webp|hdr|mp3|ogg|wav|m4a|glsl)$/i;
/** Como uma animação acaba, com o «ciclo» de quem a toca: true repete, false toca uma vez, sem nada vale o dela. */
function cicloPedido(ciclo, dela = "nao") {
  if (ciclo === undefined || ciclo === null) return dela;
  if (!ciclo) return "nao";
  return dela === "nao" ? "repete" : dela;
}
const chaveDe = (p) => `${p.no}|${p.tipo ?? "prop"}|${p.prop ?? ""}`;

export class Animador extends NoCena {
  static descricao =
    "Linha do tempo: muda propriedades de outros nós com chaves e curvas, " +
    "toca animações de modelos e de sprites, e chama métodos num instante.";
  static props = {
    animacoes: { tipo: "animacoes", valor: {}, grupo: "Animador", rotulo: "Animações" },
    inicial: P.animacao({
      grupo: "Animador",
      rotulo: "Começa com",
      de: "eu",
      dica: "Vazio: fica parado até um guião chamar tocar(nome).",
    }),
    velocidade: P.numero(1, {
      grupo: "Animador",
      min: -5,
      max: 5,
      passo: 0.05,
      dica: "Negativa anda para trás.",
    }),
    mistura: P.numero(0, {
      grupo: "Animador",
      min: 0,
      max: 10,
      passo: 0.05,
      unidade: "s",
      rotulo: "Tempo de mistura",
      dica: "Ao trocar de animação, passa de uma para a outra em tantos segundos.",
    }),
    passo: P.opcao("auto", ["auto", "imagem", "fisica"], {
      grupo: "Animador",
      rotulo: "Avança com",
      dica: "«imagem» é mais fluido. «fisica» serve para plataformas que empurram corpos. «auto» escolhe.",
    }),
  };
  static leves = ["inicial", "velocidade", "mistura", "passo"];
  static sinais = ["comecou", "acabou"];
  /** Os ficheiros que as chaves põem nos nós (texturas, sons): têm de estar lidos antes de o jogo começar. */
  static recursos = (p) => [
    ...new Set(
      Object.values(p.animacoes ?? {})
        .flatMap((a) =>
          (a.pistas ?? [])
            .filter((x) => (x.tipo ?? "prop") === "prop")
            .flatMap((x) => (x.chaves ?? []).map((c) => c.v)),
        )
        .filter((v) => typeof v === "string" && FICHEIRO.test(v)),
    ),
  ];

  construir() {
    this._alvos = new Map();
    this._avisados = new Set();
    this._camadas = [];
    this._fila = [];
    this._modo = "imagem";
    /** Um objeto novo de cada vez que o nó se monta: a ArvoreDeAnimacao sabe por ele que tem de recomeçar. */
    this._montagem = {};
    /** @type {Map<string, import("./animador-repouso.js").EmRepouso>} Só uma ArvoreDeAnimacao o enche. */
    this._repouso ??= new Map();
    /** Pára no instante em que está. */
    this.pausado = false;
    if (this.editor) return;
    (this.arvore._animadores ??= new Set()).add(this);
    if (this.inicial) {
      if (this.animacoes[this.inicial]) this.tocar(this.inicial, { fade: 0 });
      else
        console.error(`«${this.caminho}»: começa com a animação «${this.inicial}», que não existe`);
    }
  }
  desconstruir() {
    this.arvore?._animadores?.delete(this);
    this._camadas = [];
    this._alvos = new Map();
  }

  // ---------- o que os guiões usam ----------
  get nomes() {
    return Object.keys(this.animacoes);
  }
  /** O nome da animação que está a tocar, ou null. */
  get atual() {
    return this._camadas.at(-1)?.nome ?? null;
  }
  get aTocar() {
    return this._camadas.length > 0 && !this.pausado;
  }
  /** Onde vai a animação atual, em segundos. */
  get tempo() {
    const c = this._camadas.at(-1);
    return c ? this._instante(c) : 0;
  }
  set tempo(t) {
    this.irPara(t);
  }

  /**
   * animador.tocar("abrir", { fade: 0.3, velocidade: 2, desde: 0.5 }). Com a mesma animação a tocar, só muda a velocidade;
   * reiniciar: true começa do princípio. Velocidade negativa começa no fim. await animador.sinal("acabou").esperar() espera pelo fim.
   * ciclo: true repete e false toca uma vez, diga a animação o que disser. repouso: ver guardarRepouso().
   */
  tocar(
    nome,
    {
      fade = this.mistura,
      velocidade = 1,
      desde = null,
      reiniciar = false,
      ciclo = null,
      repouso = false,
    } = {},
  ) {
    const a = this._ter(nome);
    const c = this._camadas.at(-1);
    this.pausado = false;
    if (c?.nome === nome && !reiniciar && desde === null) {
      c.velocidade = velocidade;
      return this;
    }
    this._fila = [];
    this._por({
      nome,
      partes: [{ nome, a, peso: 1 }],
      velocidade,
      fade,
      cicloPedido: ciclo,
      repouso,
      fase: desde ?? (velocidade * this.velocidade < 0 ? a.duracao : 0),
    });
    if (desde) this._camadas.at(-1).saltou = true; // os clips que já deviam ir a meio
    this.emitir("comecou", nome);
    return this;
  }
  /** Muda a velocidade da que está a tocar, sem a recomeçar. @param {number} velocidade */
  mudarRitmo(velocidade) {
    const c = this._camadas.at(-1);
    if (c) c.velocidade = velocidade;
    return this;
  }
  /**
   * Guarda como estão agora as propriedades que estas animações mudam.
   * Uma animação tocada com «repouso: true» devolve ao sítio as que ela própria não muda.
   * A ArvoreDeAnimacao faz as duas coisas sozinha.
   * @param {string[]} [nomes]
   */
  guardarRepouso(nomes = this.nomes) {
    guardarRepouso(this, nomes);
    return this;
  }
  /** Pára, volta a pôr o que guardarRepouso() guardou, e esquece-o. */
  reporRepouso() {
    this.parar();
    reporRepouso(this);
    return this;
  }
  /**
   * Outro valor de repouso para uma propriedade já guardada.
   * @param {object} no
   * @param {string} prop
   * @param {unknown} valor
   */
  acertarRepouso(no, prop, valor) {
    acertarRepouso(this, no, prop, valor);
    return this;
  }
  /** Toca esta quando a atual acabar (uma animação em ciclo acaba no fim da volta). */
  depois(nome) {
    this._ter(nome);
    if (this._camadas.length) this._fila.push(nome);
    else this.tocar(nome);
    return this;
  }
  /** Pára. As propriedades ficam como estão. */
  parar() {
    this._camadas = [];
    this._fila = [];
    return this;
  }
  /** Salta para um instante da animação atual, sem chamar os métodos que ficam pelo caminho. */
  irPara(t) {
    const c = this._camadas.at(-1);
    if (!c) return this;
    c.fase = Math.max(0, Math.min(t, c.duracao));
    c.novo = true;
    c.saltou = true;
    this._aplicar();
    return this;
  }
  /**
   * Mistura animações por pesos, como o BlendSpace1D do Godot: animador.misturar({ devagar: 0.3, depressa: 0.7 }).
   * Chama-a quando os pesos mudam (até a cada passo). As voltas ficam certas umas com as outras, mesmo com durações diferentes.
   * reiniciar: true começa outra mistura, a passar da que lá estava. ciclo e repouso: como em tocar().
   */
  misturar(
    pesos,
    {
      velocidade = 1,
      fade = this.mistura,
      reiniciar = false,
      ciclo = null,
      repouso = false,
    } = {},
  ) {
    const nomes = Object.keys(pesos).filter((n) => pesos[n] > 0);
    if (!nomes.length) throw new Error("misturar: dá pelo menos um peso maior que 0");
    const soma = nomes.reduce((t, n) => t + pesos[n], 0);
    const partes = nomes.map((n) => ({ nome: n, a: this._ter(n), peso: pesos[n] / soma }));
    const c = this._camadas.at(-1);
    this.pausado = false;
    if (c?.mistura && !reiniciar) {
      const era = c.duracao;
      const iguais =
        c.partes.length === partes.length && partes.every((p, i) => p.nome === c.partes[i].nome);
      c.partes = partes;
      c.velocidade = velocidade;
      if (!iguais) c.pistas = null;
      this._medir(c);
      c.fase *= c.duracao / era;
      return this;
    }
    this._fila = [];
    this._por({
      mistura: true,
      partes,
      velocidade,
      fade,
      cicloPedido: ciclo,
      repouso,
      fase: 0,
    });
    return this;
  }

  // ---------- por dentro ----------
  _ter(nome) {
    const a = this.animacoes[nome];
    if (!a)
      throw new Error(
        `«${this.caminho}» não tem a animação «${nome}». Há: ${this.nomes.join(", ") || "nenhuma"}`,
      );
    return a;
  }
  _medir(c) {
    const maior = c.partes.reduce((m, p) => (p.peso > m.peso ? p : m));
    c.duracao = c.partes.reduce((t, p) => t + p.peso * p.a.duracao, 0);
    c.ciclo = cicloPedido(c.cicloPedido, maior.a.ciclo);
    c.maior = maior;
    c.nome = maior.nome;
  }
  _por(c) {
    this._medir(c);
    c.peso = c.fade > 0 ? 0 : 1;
    c.novo = true;
    c.de = new Map();
    if (c.peso === 1) this._camadas = [];
    this._camadas.push(c);
    this._porEscolher = true;
  }
  // as propriedades que uma camada muda, com a pista de cada parte
  _pistas(c) {
    if (c.pistas) return c.pistas;
    const m = new Map();
    c.partes.forEach((p, i) => {
      for (const x of p.a.pistas)
        if ((x.tipo ?? "prop") === "prop" && x.chaves.length) {
          const k = chaveDe(x);
          if (!m.has(k)) m.set(k, { k, no: x.no, prop: x.prop, fontes: [] });
          m.get(k).fontes.push([i, x]);
        }
    });
    if (c.repouso) juntarRepouso(m, this._repouso, c.partes.length);
    return (c.pistas = [...m.values()]);
  }
  /** O nó de um caminho. Se nunca existiu, avisa uma vez. Se já foi libertado, não diz nada. */
  _alvo(caminho) {
    let n = this._alvos.get(caminho);
    if (n && !n.libertado) return n;
    const houve = !!n;
    n = this.obter(caminho);
    if (n) this._alvos.set(caminho, n);
    else if (!houve && !this._avisados.has(caminho)) {
      this._avisados.add(caminho);
      console.error(`«${this.caminho}»: não encontrei o nó «${caminho}» de uma pista`);
    }
    return n;
  }
  _tem(n, prop) {
    if (doGuiao(prop) ? n.guiao : prop in n) return true;
    const k = n.caminho + "|" + prop;
    if (!this._avisados.has(k)) {
      this._avisados.add(k);
      console.error(
        `«${this.caminho}»: «${n.caminho}» não tem a propriedade «${prop}» de uma pista`,
      );
    }
    return false;
  }
  _instante(c) {
    return c.fase > c.duracao ? 2 * c.duracao - c.fase : c.fase;
  }
  _escolherPasso() {
    this._porEscolher = false;
    if (this.passo !== "auto") return (this._modo = this.passo);
    const fisico = (n) => !!n && (!!n.constructor.fisico || n.filhos.some(fisico));
    this._modo = this._camadas.some((c) =>
      this._pistas(c).some(
        (p) => ["pos", "rot", "escala"].includes(p.prop) && fisico(this._alvo(p.no)),
      ),
    )
      ? "fisica"
      : "imagem";
  }

  /** A árvore chama isto antes de os nós correrem («fisica») ou de se desenharem («imagem»). */
  _correr(dt, modo) {
    if (this._desligado || !this._camadas.length || this.pausado || !this.ativo) return;
    try {
      if (this._porEscolher) this._escolherPasso();
      if (modo === this._modo) this._avancar(dt);
    } catch (e) {
      if (!this._falhou(e, "animação")) throw e;
    }
  }
  _avancar(dt) {
    const cima = this._camadas.at(-1);
    let acabou = false;
    for (const c of this._camadas.slice()) {
      const fim = this._andar(c, dt * this.velocidade * c.velocidade, c === cima);
      if (this._camadas.at(-1) !== cima || !this.arvore) return; // um método chamado trocou a animação ou tirou o nó
      if (c === cima) acabou = fim && (c.ciclo !== "nao" || c.peso >= 1); // mais curta do que a mistura: espera que ela acabe
    }
    if (cima.peso < 1) cima.peso = Math.min(1, cima.peso + dt / cima.fade);
    this._aplicar();
    if (cima.peso >= 1 && this._camadas.length > 1) this._camadas = [cima];
    if (!acabou || (cima.ciclo !== "nao" && !this._fila.length)) return;
    const seguinte = this._fila.shift();
    if (!seguinte) this._camadas = [];
    this.emitir("acabou", cima.nome);
    if (seguinte && this._camadas.at(-1) === cima) {
      const resto = this._fila;
      this.tocar(seguinte, { reiniciar: true });
      this._fila = resto;
    }
  }
  // anda no tempo e diz se chegou ao fim. avisa: dispara as chamadas e os clips por onde passa
  _andar(c, d, avisa) {
    const D = c.duracao;
    const passa = (a, b, comeco) => {
      if (avisa) this._passar(c, a, b, comeco);
    };
    const vivo = () => !avisa || this._camadas.at(-1) === c;
    let novo = c.novo;
    if (c.saltou && avisa) {
      this._porClips(c);
      novo = false;
      c.saltou = false;
    }
    c.novo = false;
    if (c.ciclo === "nao") {
      const f = c.fase;
      c.fase = encostar(Math.max(0, Math.min(D, f + d)), 0, D);
      passa(f, c.fase, novo);
      return d > 0 ? c.fase === D : d < 0 ? c.fase === 0 : false;
    }
    const P_ = c.ciclo === "vaivem" ? 2 * D : D;
    let falta = Math.abs(d) > 4 * P_ ? d % P_ : d;
    let volta = false;
    for (let i = 0; i < 12 && (falta !== 0 || novo); i++) {
      const f = c.fase;
      const dentro = f > D || (f === D && c.ciclo === "vaivem" && falta > 0) ? [D, P_] : [0, D];
      const alvo = encostar(Math.max(dentro[0], Math.min(dentro[1], f + falta)), ...dentro);
      const t = (x) => (dentro[0] >= D ? 2 * D - x : x);
      falta -= alvo - f;
      if (Math.abs(falta) < E) falta = 0;
      c.fase = alvo;
      passa(t(f), t(alvo), novo);
      novo = false;
      if (!vivo()) return false;
      if (d > 0 && alvo >= P_) {
        c.fase = 0;
        volta = true;
        novo = c.ciclo === "repete";
        if (!falta) break;
      } else if (d < 0 && alvo <= 0) {
        c.fase = P_;
        volta = true;
        novo = c.ciclo === "repete";
        if (!falta) break;
      }
    }
    c.novo = novo;
    return volta;
  }
  // dispara as chaves de chamar e de clip entre dois instantes, por ordem
  _passar(c, de, ate, comeco) {
    const e = c.maior.a.duracao / c.duracao;
    const a = de * e;
    const b = ate * e;
    const tras = b < a;
    const l = [];
    for (const p of c.maior.a.pistas)
      if (p.tipo === "chamar" || p.tipo === "clip")
        for (const k of p.chaves)
          if (
            (comeco && Math.abs(k.t - a) <= E) ||
            (tras ? k.t < a - E && k.t >= b - E : k.t > a + E && k.t <= b + E)
          )
            l.push([k, p]);
    if (!l.length) return;
    l.sort((x, y) => (tras ? y[0].t - x[0].t : x[0].t - y[0].t));
    for (const [k, p] of l) {
      const n = this._alvo(p.no);
      if (!n?.arvore) continue;
      if (p.tipo === "chamar" && this.editor) continue; // a experimentar estados não se corre o código do jogo
      if (p.tipo === "clip")
        n.tocar?.(k.v, {
          ciclo: k.ciclo,
          velocidade: Math.abs(this.velocidade * c.velocidade) * (k.velocidade ?? 1),
          fade: k.fade ?? 0.2,
          reiniciar: true,
        });
      else n.chamar(k.metodo, ...(k.dados ?? []));
      if (this._camadas.at(-1) !== c) return;
    }
  }
  _porClips(c) {
    const t = this._instante(c) * (c.maior.a.duracao / c.duracao);
    for (const p of c.maior.a.pistas)
      if (p.tipo === "clip")
        posarClip(this._alvo(p.no), p, t, Math.abs(this.velocidade * c.velocidade));
  }

  _aplicar() {
    const saida = new Map();
    for (const c of this._camadas) {
      const t = this._instante(c) / c.duracao;
      for (const p of this._pistas(c)) {
        const n = this._alvo(p.no);
        if (!n || !this._tem(n, p.prop)) continue;
        let v;
        let soma = 0;
        for (const [i, x] of p.fontes) {
          const parte = c.partes[i];
          const w = valorEm(x, t * parte.a.duracao);
          soma += parte.peso;
          v = v === undefined ? w : misturarValores(v, w, parte.peso / soma);
        }
        if (c.peso < 1) {
          if (!c.de.has(p.k)) {
            const era = lerProp(n, p.prop);
            c.de.set(p.k, Array.isArray(era) ? [...era] : era);
          }
          v = misturarValores(saida.get(p.k)?.[2] ?? c.de.get(p.k), v, c.peso);
        }
        saida.set(p.k, [n, p.prop, v]);
      }
    }
    for (const [n, prop, v] of saida.values()) porProp(n, prop, v);
  }
}

// ---------- ler e pôr propriedades ----------
const doGuiao = (prop) => (prop.startsWith("guiao:") ? prop.slice(6) : null);
export function lerProp(n, prop) {
  const g = doGuiao(prop);
  return g ? n.guiao?.[g] : n[prop];
}
export function porProp(n, prop, v) {
  const g = doGuiao(prop);
  if (g) {
    if (n.guiao) n.guiao[g] = Array.isArray(v) ? [...v] : v;
    return;
  }
  const era = n[prop];
  if (
    typeof v === "number" &&
    Number.isInteger(era) &&
    esquemaDe(n.constructor)[prop]?.tipo === "inteiro"
  )
    v = Math.round(v);
  if (Array.isArray(v) ? Array.isArray(era) && v.every((x, i) => x === era[i]) : v === era) return;
  n.definir(prop, v);
}
/** Quem sabe pôr-se numa pose: o modelo desenhado de um Modelo, ou o próprio SpriteAnimado2D. */
const quemPosa = (n) => n?.modelo ?? (typeof n?.pose === "function" ? n : null);
/**
 * Põe um Modelo ou um SpriteAnimado2D como um clip o deixa no instante t da linha do tempo.
 * Num Modelo já conta a mistura com o clip anterior.
 * false: ainda não começou nenhum.
 */
function posarClip(n, pista, t, velocidade = 0) {
  const quem = quemPosa(n);
  if (!quem) return false;
  const nomes = Array.isArray(n.animacoes) ? n.animacoes : Object.keys(n.animacoes ?? {});
  const i = chaveEm(pista.chaves, t);
  if (i < 0) return false;
  const k = pista.chaves[i];
  const z = pista.chaves[i - 1];
  const ha = (x) => x && nomes.includes(x.v);
  const em = (x) => (t - x.t) * (x.velocidade ?? 1);
  const fade = k.fade ?? 0.2;
  if (!ha(k)) return false;
  quem.pose(k.v, em(k), {
    ciclo: k.ciclo,
    velocidade: velocidade * (k.velocidade ?? 1),
    de: ha(z) ? { nome: z.v, tempo: em(z), ciclo: z.ciclo ?? true } : null,
    k: fade > 0 ? Math.min(1, (t - k.t) / fade) : 1,
  });
  return true;
}
/**
 * Editor: põe a cena como a animação a deixa no instante t, sem chamar métodos.
 * aoMexer(no, prop) é chamado antes de cada mudança (prop é null nos clips). Devolve, por pista, { no, valor } ou { no, clip },
 * e null se o nó ou a propriedade não existem.
 */
export function mostrarInstante(animador, nome, t, aoMexer = () => {}) {
  return (animador.animacoes[nome]?.pistas ?? []).map((p) => {
    const n = animador.obter(p.no);
    const tipo = p.tipo ?? "prop";
    if (!n || (tipo === "prop" && !doGuiao(p.prop) && !(p.prop in n))) return null;
    if (tipo === "chamar" || !p.chaves.length) return { no: n };
    if (tipo === "clip") {
      aoMexer(n, null);
      return { no: n, clip: posarClip(n, p, t) };
    }
    const valor = valorEm(p, t);
    if (!doGuiao(p.prop)) {
      aoMexer(n, p.prop);
      porProp(n, p.prop, valor);
    }
    return { no: n, valor };
  });
}
