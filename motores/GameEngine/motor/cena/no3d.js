// A base dos nós de uma cena: propriedades que o editor conhece, sinais por nome, guião e lugar no espaço.
import { No } from "../nos/no.js";
import { Sinal } from "../nos/sinal.js";
import {
  compor,
  decompor,
  deTransformacao,
  GRAUS,
  grausDeQuat,
  identidade,
  inversa,
  multiplicar,
  quatEixo,
  quatEuler,
  quatMultiplicar,
} from "./contas.js";
import { juntarMalhasDoNo } from "./juntar.js";

// ---------- descrição das propriedades (o que o Inspetor mostra) ----------
export const P = {
  numero: (valor, o = {}) => ({ tipo: "numero", valor, passo: 0.1, ...o }),
  inteiro: (valor, o = {}) => ({ tipo: "inteiro", valor, passo: 1, ...o }),
  texto: (valor = "", o = {}) => ({ tipo: "texto", valor, ...o }),
  cor: (valor, o = {}) => ({ tipo: "cor", valor, ...o }),
  sim: (valor, o = {}) => ({ tipo: "sim", valor, ...o }),
  vetor: (valor, o = {}) => ({ tipo: "vetor", valor, passo: 0.1, ...o }),
  opcao: (valor, opcoes, o = {}) => ({ tipo: "opcao", valor, opcoes, ...o }),
  /** Um ficheiro do projeto. aceita: extensões separadas por vírgulas. */
  recurso: (aceita, o = {}) => ({ tipo: "recurso", valor: "", aceita, ...o }),
  /** O caminho para outro nó da cena. */
  no: (o = {}) => ({ tipo: "no", valor: "", ...o }),
  /** O nome de uma animação do modelo escolhido na propriedade «de». */
  animacao: (o = {}) => ({ tipo: "animacao", valor: "", de: "ficheiro", ...o }),
};

/** @type {WeakMap<Error, NoCena>} De que nó veio cada erro, para o depurador o mostrar. */
export const noDoErro = new WeakMap();

const esquemas = new WeakMap();
/** Todas as propriedades de uma classe, com as herdadas primeiro. */
export function esquemaDe(Classe) {
  let e = esquemas.get(Classe);
  if (!e) {
    const pai = Object.getPrototypeOf(Classe);
    e = {
      ...(pai && pai !== Function.prototype ? esquemaDe(pai) : null),
      ...(Object.hasOwn(Classe, "props") ? Classe.props : null),
    };
    esquemas.set(Classe, e);
  }
  return e;
}
/** Todos os sinais de uma classe, com os herdados. */
export function sinaisDe(Classe) {
  const s = new Set();
  for (let c = Classe; c && c !== Function.prototype; c = Object.getPrototypeOf(c))
    if (Object.hasOwn(c, "sinais")) for (const n of c.sinais) s.add(n);
  return [...s];
}

// _mudarLeve só serve a quem o escreveu: uma classe de um jogo que redefine construir() volta a ser refeita, como sempre
const leveDe = new WeakMap();
function sabeMudar(no) {
  const C = no.constructor;
  if (!leveDe.has(C)) {
    let p = Object.getPrototypeOf(no);
    while (p && !Object.hasOwn(p, "construir") && !Object.hasOwn(p, "_mudarLeve"))
      p = Object.getPrototypeOf(p);
    leveDe.set(C, !!p && Object.hasOwn(p, "_mudarLeve"));
  }
  return leveDe.get(C);
}
const copia = (v) => (Array.isArray(v) ? [...v] : v);

/** Liga os sinais de um nó como a cena manda: [{ sinal, para, metodo }]. Guarda a lista, para clonar(). */
export function ligarPelaCena(no, ligacoes) {
  if (!ligacoes?.length) return;
  no._daCena = ligacoes;
  // o erro de uma ligação não é de quem emite. O do método chamado é do nó dele: ver chamar()
  const dono = { _falhou: (e, onde) => !!no.arvore?.aguentar(e, `${no.caminho}, ${onde}`) };
  for (const l of ligacoes)
    no.sinal(l.sinal).ligar(
      (...a) => {
        const alvo = no.obter(l.para || ".");
        if (!alvo)
          throw new Error(
            `ligação do sinal «${l.sinal}» de «${no.caminho}»: não encontrei o nó «${l.para}»`,
          );
        if (alvo.arvore) alvo.chamar(l.metodo, ...a);
      },
      { dono },
    );
}
// Caixa, Caixa2, Caixa3...: um nome que ainda não haja nesse pai
function nomeLivre(nome, pai) {
  if (!pai?.filhos.some((f) => f.nome === nome)) return nome;
  const base = nome.replace(/\d+$/, "") || nome;
  const usados = new Set(pai.filhos.map((f) => f.nome));
  let i = Math.max(2, (pai._clones ??= new Map()).get(base) ?? 2);
  while (usados.has(base + i)) i++;
  pai._clones.set(base, i + 1);
  return base + i;
}

/**
 * Refaz um nó e os filhos que herdam o grupo visual dele.
 * @param {No3D} no
 */
function refazerRamo(no) {
  no._reconstruir();
  no._refeito();
  for (const filho of no.filhos)
    if (filho instanceof No3D && !filho.grupoVisual) refazerRamo(filho);
}

/**
 * Nó sem lugar no espaço. Redefine construir() e desconstruir() (chamados ao entrar, ao sair e quando uma
 * propriedade muda com definir()) e atualizar(dt).
 */
export class NoCena extends No {
  static props = {
    nota: P.texto("", {
      grupo: "Nota",
      rotulo: "Nota",
      dica: "Explicação curta do que este nó faz (para o humano e para a IA).",
    }),
  };
  static sinais = [];

  constructor(nome = "", props = null) {
    super(nome);
    this._sinais = {};
    this.guiao = null;
    /** O ficheiro da cena de onde este nó veio, quando é a raiz de uma cena metida dentro de outra. */
    this.cena = null;
    for (const [n, p] of Object.entries(esquemaDe(this.constructor))) this[n] = copia(p.valor);
    if (props) for (const [n, v] of Object.entries(props)) this[n] = copia(v);
  }

  get jogo() {
    return this.arvore?.jogo ?? null;
  }
  get editor() {
    return this.arvore?.editor === true;
  }

  construir() {}
  desconstruir() {}
  /** Quem chama construir() chama por aqui. Um No3D diz primeiro ao desenho em que grupo está. */
  _construir() {
    if (!this._esperarFicheiros()) this.construir();
  }
  _reconstruir() {
    this._desmontar();
    this._construir();
  }
  /** Desfaz o que construir() fez. Se o nó ainda estava à espera dos ficheiros, só desiste deles. */
  _desmontar() {
    if (this._aEspera) this._aEspera = null;
    else this.desconstruir();
  }
  /**
   * Num tipo com «static esperaFicheiros», um ficheiro que ninguém carregou lê-se agora, e o nó monta-se quando ele
   * chegar. No editor não: aí a falta tem de se ver logo.
   * @returns {boolean} true se ficou à espera.
   */
  _esperarFicheiros() {
    const { esperaFicheiros, recursos } = this.constructor;
    if (!esperaFicheiros || this.editor) return false;
    const biblioteca = this.jogo?.recursos;
    const faltam = (recursos?.(this) ?? []).filter((ficheiro) => !biblioteca.tem(ficheiro));
    if (!faltam.length) return false;
    const pedido = (this._aEspera = {});
    const { arvore } = this;
    const quem = `«${this.caminho}» (${this.constructor.name})`;
    biblioteca.lerAtrasados(faltam, quem).then(
      () => this._chegaram(pedido),
      (erro) => {
        if (this._aEspera !== pedido) return;
        const falha = new Error(`${quem}: não consegui ler ${faltam.join(", ")}: ${erro.message}`);
        if (!this._falhou(falha, "a ler os ficheiros", arvore)) throw falha;
      },
    );
    return true;
  }
  /**
   * Os ficheiros por que o nó esperava já cá estão: monta-o, se ele ainda os quiser.
   * @param {object} pedido
   */
  _chegaram(pedido) {
    if (this._aEspera !== pedido || !this.arvore) return;
    this._aEspera = null;
    try {
      this._construir();
      this._refeito();
    } catch (erro) {
      if (!this._falhou(erro, "construir()")) throw erro;
    }
  }
  /** Editor: riscos a mostrar com o nó escolhido, em metros no mundo: [[de, ate, cor], ...]. O ícone é «static marca». */
  riscos() {
    return [];
  }
  entrar() {
    this._construir();
  }
  sair() {
    this._desmontar();
  }

  /** Muda uma propriedade e refaz o que depende dela. */
  definir(nome, valor) {
    const antes = this[nome];
    this[nome] = copia(valor);
    if (nome === "nota") return this;
    if (
      this.arvore &&
      !this.constructor.leves?.includes(nome) &&
      !(!this._aEspera && sabeMudar(this) && this._mudarLeve(nome, antes))
    ) {
      this._reconstruir();
      this._refeito();
    }
    return this;
  }
  /** Para redefinir: muda só o que esta propriedade toca, sem refazer o nó, e devolve true. O Animador muda valores a cada fotograma. */
  _mudarLeve(nome, antes) {
    return false;
  }
  _refeito() {}

  /** O sinal com esse nome (nasce na primeira vez). no.sinal("apanhado").ligar((quem) => ...) */
  sinal(nome) {
    return (this._sinais[nome] ??= new Sinal(nome));
  }
  emitir(nome, ...dados) {
    this._sinais[nome]?.emitir(...dados);
  }

  /**
   * Uma cópia deste nó, com os filhos, o guião, os grupos e as ligações da cena (o duplicate() do Godot). Fica junto do original, ou dentro de «em».
   * props muda propriedades só na cópia: inimigo.clonar({ pos: [4, 0, 0], props: { visivel: true } }).
   * Copia as propriedades como estão agora. O que o guião guardou em this não se copia: a cópia começa pelo seu pronto().
   */
  clonar({ em = this.pai, pos = null, nome = null, props = null } = {}) {
    const n = this._copiar();
    if (props) for (const [k, v] of Object.entries(props)) n[k] = copia(v);
    if (pos) n.pos = [...pos];
    n.nome = nome ?? nomeLivre(this.nome, em);
    em?.juntar(n);
    return n;
  }
  _copiar() {
    const props = {};
    const n = new this.constructor(this.nome, null);
    const g = this.guiao;
    for (const k of Object.keys(esquemaDe(this.constructor))) props[k] = this[k];
    for (const [k, v] of Object.entries(props)) n[k] = copia(v);
    n.cena = this.cena;
    n.processo = this.processo;
    for (const q of this.grupos) if (!q.startsWith("_")) n.grupo(q);
    if (g) {
      const c = (n.guiao = new g.constructor(n));
      c.ficheiro = g.ficheiro;
      for (const k of Object.keys(g.constructor.propriedades ?? {})) c[k] = copia(g[k]);
    }
    ligarPelaCena(n, this._daCena);
    // o que um Gerador fez, a cópia dele volta a fazer
    for (const f of this.filhos)
      if (!f._aLibertar && !this._gerados?.includes(f) && f._copiar) n.juntar(f._copiar());
    return n;
  }

  /** Chama um método do guião ou do próprio nó, se existir. */
  chamar(metodo, ...dados) {
    const alvo = typeof this.guiao?.[metodo] === "function" ? this.guiao : this;
    if (typeof alvo[metodo] !== "function")
      throw new Error(`«${this.caminho}» não tem o método ${metodo}()`);
    if (alvo._desligado) return undefined;
    try {
      return this._vigiar(alvo, metodo, alvo[metodo](...dados));
    } catch (e) {
      if (!alvo._falhou(e, metodo + "()")) throw e;
    }
  }

  get caminho() {
    return this.pai && this.pai.pai ? this.pai.caminho + "/" + this.nome : this.nome;
  }

  /** Junta à mensagem o ficheiro, o nó e o método. */
  _assinar(e, onde) {
    if (e instanceof Error && !e.doGuiao) {
      e.doGuiao = true;
      noDoErro.set(e, this);
      try {
        e.message = `[${this.guiao?.ficheiro ?? this.constructor.name} em «${typeof this.caminho === "string" ? this.caminho : this.nome}», ${onde}] ${e.message}`;
      } catch {
        /* há erros do browser que não se mudam */
      }
    }
    return e;
  }
  _falhou(e, onde, arvore = this.arvore) {
    return super._falhou(this._assinar(e, onde), onde, arvore);
  }
  /**
   * Um método «async» que falha também desliga a peça. Em desenvolvimento o erro aparece na consola,
   * e pára o jogo se houver um depurador a olhar.
   */
  _vigiar(dono, metodo, r) {
    const { arvore } = this;
    if (typeof r?.then !== "function" || !arvore) return r;
    return r.then(undefined, (e) => {
      if (dono._falhou(e, metodo + "()", arvore)) return;
      const relogio = arvore.jogo?.relogio;
      // o ciclo do jogo continua a correr: para seguir não é preciso pô-lo a andar
      if (relogio?.vigiado && relogio.erro === null) relogio.pararNoErro(e, () => {});
      throw e;
    });
  }
  _doGuiao(metodo, a, b) {
    const g = this.guiao;
    if (!g || g._desligado || this.editor || typeof g[metodo] !== "function") return;
    const arvore = this.arvore;
    try {
      this._vigiar(g, metodo, g[metodo](a, b));
    } catch (e) {
      if (!g._falhou(e, metodo + "()", arvore)) throw e;
    }
  }

  pronto() {
    this._doGuiao("pronto");
  }

  _sairDaArvore() {
    this._doGuiao("sair");
    super._sairDaArvore();
  }

  _passo(dt) {
    if (this._aLibertar || !this.arvore) return;
    if (this.editor) {
      if (this.constructor.vivoNoEditor) this.atualizar(dt);
      for (const f of this.filhos.slice()) if (f.arvore) f._passo(dt);
      return;
    }
    if (this.guiao && this.ativo) this._doGuiao("atualizar", dt);
    if (this.arvore) super._passo(dt);
  }

  _desenho(dt, alfa) {
    this._doGuiao("desenhar", dt, alfa);
    super._desenho(dt, alfa);
  }

  _destruir() {
    if (this.libertado) return;
    super._destruir();
    for (const s of Object.values(this._sinais)) s.limpar();
  }
}

const I = identidade();

/**
 * Nó com lugar no espaço. pos em metros, rot em graus, escala. Podes mudar tudo diretamente (no.pos[1] += dt):
 * o motor dá pela mudança e leva os filhos atrás.
 */
export class No3D extends NoCena {
  static props = {
    pos: {
      tipo: "vetor",
      valor: [0, 0, 0],
      passo: 0.1,
      grupo: "Lugar",
      rotulo: "Posição",
      unidade: "m",
    },
    rot: {
      tipo: "vetor",
      valor: [0, 0, 0],
      passo: 1,
      grupo: "Lugar",
      rotulo: "Rotação",
      unidade: "°",
    },
    escala: {
      tipo: "vetor",
      valor: [1, 1, 1],
      passo: 0.05,
      grupo: "Lugar",
      rotulo: "Escala",
      junta: true,
    },
    visivel: { tipo: "sim", valor: true, grupo: "Lugar", rotulo: "Visível" },
    grupoVisual: {
      tipo: "texto",
      valor: "",
      grupo: "Lugar",
      rotulo: "Grupo visual",
      dica: "Um nome à tua escolha, como telhados. Uma Camara com este nome em «Não vê» não mostra este nó nem os filhos. A sombra fica.",
    },
    juntarNoJogo: {
      tipo: "sim",
      valor: false,
      grupo: "Desempenho",
      rotulo: "Juntar no jogo",
      dica: "No jogo, agrupa as malhas paradas aqui dentro por material e por zona, para fazer menos chamadas de desenho. No editor continuam separadas.",
    },
    tamanhoZona: {
      tipo: "numero",
      valor: 28,
      min: 0,
      max: 500,
      passo: 1,
      unidade: "m",
      grupo: "Desempenho",
      rotulo: "Tamanho da zona",
      dica: "0 junta tudo numa só malha por material. Maior que 0 divide em zonas quadradas, para a câmara só desenhar o que está à frente.",
    },
  };
  static leves = ["pos", "rot", "escala", "visivel", "juntarNoJogo", "tamanhoZona"];

  constructor(nome, props) {
    super(nome, props);
    this._m = identidade();
    this._local = identidade();
    this._feito = new Float64Array(9).fill(NaN);
    this._quat = null;
    this._quatMudou = false;
    this._versao = 0;
    this._vPai = -1;
    this._pai3 = null;
    this._visto = null;
    this._juntos = null; // as malhas grandes (juntar.js)
    this._porJuntar = this._pediu = false;
  }

  get x() {
    return this.pos[0];
  }
  set x(v) {
    this.pos[0] = v;
  }
  get y() {
    return this.pos[1];
  }
  set y(v) {
    this.pos[1] = v;
  }
  get z() {
    return this.pos[2];
  }
  set z(v) {
    this.pos[2] = v;
  }

  /** Matriz do nó no mundo (16 números, por colunas). */
  get matriz() {
    this._pai3?.matriz;
    this._colocar();
    return this._m;
  }
  /** Posição no mundo, [x, y, z]. */
  get mundo() {
    const m = this.matriz;
    return [m[12], m[13], m[14]];
  }
  /** Para onde o nó está virado (o eixo -Z), no mundo. */
  get frente() {
    const m = this.matriz;
    const l = Math.hypot(m[8], m[9], m[10]) || 1;
    return [-m[8] / l, -m[9] / l, -m[10] / l];
  }
  /** Visível, contando com os pais. */
  get visivelNoMundo() {
    return this.visivel && (this._pai3?.visivelNoMundo ?? true);
  }
  /** O grupo visual deste nó: o dele ou, se não tiver, o do pai mais perto que tenha um. */
  get grupoVisualNoMundo() {
    return this.grupoVisual || (this._pai3?.grupoVisualNoMundo ?? "");
  }
  _construir() {
    if (!this._esperarFicheiros()) this._criarNoGrupo(() => this.construir());
  }
  /**
   * O que se desenhar de novo fora de construir() cria-se por aqui, para ficar no grupo visual.
   * @param {() => void} fazer
   */
  _criarNoGrupo(fazer) {
    const render = this.jogo?.render;
    if (render?.comGrupoVisual) render.comGrupoVisual(this.grupoVisualNoMundo, fazer);
    else fazer();
  }
  /** Muda uma propriedade. O grupo visual também é dos filhos: refazem-se com ele. */
  definir(nome, valor) {
    if (nome !== "grupoVisual") return super.definir(nome, valor);
    const antes = this.grupoVisual;
    this.grupoVisual = valor;
    if (this.arvore && antes !== valor) refazerRamo(this);
    return this;
  }
  /** Distância a outro nó, em metros. */
  distancia(no) {
    const a = this.mundo;
    const b = Array.isArray(no) ? no : no.mundo;
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  }

  /** Põe o nó num ponto do mundo, seja qual for o pai. */
  porEm(x, y, z) {
    if (!this._pai3) {
      this.pos[0] = x;
      this.pos[1] = y;
      this.pos[2] = z;
      return this;
    }
    const i = inversa(this._pai3.matriz);
    for (let k = 0; k < 3; k++) this.pos[k] = i[k] * x + i[4 + k] * y + i[8 + k] * z + i[12 + k];
    return this;
  }

  /** Quaternião local [x, y, z, w]. */
  get quat() {
    if (this._quat) return [...this._quat];
    return quatEuler(this.rot[0] * GRAUS, this.rot[1] * GRAUS, this.rot[2] * GRAUS);
  }
  /** Define a rotação local diretamente por quaternião [x, y, z, w] (evita gimbal lock de Euler). */
  rotacao(q) {
    const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
    this._quat = [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
    this._quatMudou = true;
    grausDeQuat(this._quat, this.rot);
    this._feito[3] = this.rot[0];
    this._feito[4] = this.rot[1];
    this._feito[5] = this.rot[2];
    return this;
  }
  /** Define a rotação local à volta de um eixo [x, y, z] por um ângulo em graus. */
  rodarEixo(eixo, graus) {
    return this.rotacao(quatEixo(eixo, graus * GRAUS));
  }
  /** Roda mais um ângulo (em graus) à volta de um eixo [x, y, z] (pai, ou local se local=true). */
  girarEixo(eixo, graus, local = false) {
    const passo = quatEixo(eixo, graus * GRAUS);
    const atual = this.quat;
    const fim = local ? quatMultiplicar([0, 0, 0, 1], atual, passo) : quatMultiplicar([0, 0, 0, 1], passo, atual);
    return this.rotacao(fim);
  }

  /** Vira a frente (-Z) para um ponto do mundo. */
  olharPara(x, y, z) {
    const [a, b, c] = this.mundo;
    const dx = x - a;
    const dy = y - b;
    const dz = z - c;
    this.rot[0] = (Math.atan2(dy, Math.hypot(dx, dz)) * 180) / Math.PI;
    this.rot[1] = (Math.atan2(-dx, -dz) * 180) / Math.PI;
    this.rot[2] = 0;
    return this;
  }

  _entrarNa(arvore) {
    let p = this.pai;
    while (p && !(p instanceof No3D)) p = p.pai;
    this._pai3 = p ?? null;
    this._vPai = -1;
    this._feito.fill(NaN);
    this.arvore = arvore; // para a matriz já estar certa em construir()
    this._colocar(false);
    super._entrarNa(arvore);
    if (this.juntarNoJogo) this._pedirJuntar();
  }
  // no fim do que está a ser montado, e uma só vez
  _pedirJuntar() {
    if (this._pediu || this.editor || !this.arvore) return;
    this._pediu = true;
    const faz = () => {
      this._pediu = false;
      this.juntarMalhas();
    };
    if (this.arvore.depois) this.arvore.depois(faz);
    else faz();
  }

  // refaz a matriz se o nó ou o pai mudaram; devolve true se mudou
  _colocar(avisar = true) {
    const f = this._feito;
    const p = this.pos;
    const r = this.rot;
    const e = this.escala;
    const pai = this._pai3;
    const rotIgual = f[3] === r[0] && f[4] === r[1] && f[5] === r[2];
    const igual =
      !this._quatMudou &&
      f[0] === p[0] &&
      f[1] === p[1] &&
      f[2] === p[2] &&
      rotIgual &&
      f[6] === e[0] &&
      f[7] === e[1] &&
      f[8] === e[2];
    if (igual && this._vPai === (pai ? pai._versao : 0)) return false;
    if (!igual) {
      if (!rotIgual && !this._quatMudou) this._quat = null;
      this._quatMudou = false;
      f.set(p, 0);
      f.set(r, 3);
      f.set(e, 6);
      if (this._quat) compor(this._local, p, this._quat, e);
      else deTransformacao(this._local, p, r, e);
    }
    this._vPai = pai ? pai._versao : 0;
    multiplicar(this._m, pai ? pai._m : I, this._local);
    this._versao++;
    if (avisar) this.colocado();
    return true;
  }

  /** O lugar no mundo mudou (this._m já está certo). Para redefinir. */
  colocado() {}
  /** A visibilidade mudou. Para redefinir. */
  mostrar(v) {}

  // o lugar passa a ser o que a física diz: guarda-o em pos e rot, no espaço do pai
  _receberMundo(pos, quat, comRotacao = true) {
    this.porEm(pos[0], pos[1], pos[2]);
    if (comRotacao) {
      if (!this._pai3) grausDeQuat(quat, this.rot);
      else {
        const i = inversa(this._pai3.matriz);
        const pq = [0, 0, 0, 1];
        const ps = [1, 1, 1];
        const pp = [0, 0, 0];
        decompor(i, pp, pq, ps);
        const [ax, ay, az, aw] = pq;
        const [bx, by, bz, bw] = quat;
        grausDeQuat(
          [
            aw * bx + ax * bw + ay * bz - az * by,
            aw * by - ax * bz + ay * bw + az * bx,
            aw * bz + ax * by - ay * bx + az * bw,
            aw * bw - ax * bx - ay * by - az * bz,
          ],
          this.rot,
        );
      }
    }
  }

  /**
   * No jogo, agrupa as malhas paradas aqui dentro por material e por zona. No editor não faz nada.
   * Corre sozinho com juntarNoJogo ligado. Chama-o outra vez se juntares peças novas depois de a cena abrir.
   */
  juntarMalhas() {
    if (this.editor || !this.arvore || this.libertado) return null;
    this.separarMalhas();
    this._porJuntar = !this.visivelNoMundo; // escondido: junta-se quando aparecer
    if (this._porJuntar) return null;
    const { juntos, ...resumo } = juntarMalhasDoNo(this, { tamanhoZona: this.tamanhoZona });
    this._juntos = juntos;
    return (this._juntasResumo = resumo);
  }
  /** Desfaz: cada peça volta a desenhar-se sozinha. */
  separarMalhas() {
    for (const j of this._juntos ?? []) j.desfazer();
    this._juntos = null;
  }

  _sairDaArvore() {
    for (const j of this._juntos ?? []) j.largar(); // as peças vão-se já a seguir
    this._juntos = null;
    super._sairDaArvore();
  }

  _desenho(dt, alfa) {
    this._colocar();
    const v = this.visivelNoMundo;
    if (v !== this._visto) {
      this._visto = v;
      this.mostrar(v);
    }
    super._desenho(dt, alfa);
    if (this._porJuntar && v) this.juntarMalhas();
    if (this._juntos) for (const j of this._juntos) j.arrumar();
  }

  _refeito() {
    this._visto = null;
  } // o que foi refeito tem de voltar a saber se se vê
}
