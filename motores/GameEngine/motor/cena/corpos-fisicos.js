// Paredes, caixotes, plataformas que andam e zonas que dizem quem lá entrou.
import { P, No3D } from "./no3d.js";
import { partes, eixoDeQuat, compor } from "./contas.js";
import { ligarContactos } from "./visuais.js";
import { mudouOToque } from "./toques.js";
import { MedidaInvalida } from "../core/fisica.js";

const FORMA = {
  forma: P.opcao("caixa", ["caixa", "bola", "capsula", "cilindro"], { grupo: "Forma" }),
  tamanho: P.vetor([1, 1, 1], {
    grupo: "Forma",
    min: 0.001,
    unidade: "m",
    dica: "Bola: a largura é o diâmetro. Cápsula e cilindro: largura e altura.",
  }),
  centro: P.vetor([0, 0, 0], {
    grupo: "Forma",
    unidade: "m",
    dica: "Desloca a forma em relação ao nó. Um modelo com a origem nos pés pede metade da altura em Y.",
  }),
  equipa: P.inteiro(0, {
    grupo: "Forma",
    min: 0,
    max: 31,
    dica: "Corpos da mesma equipa (1 a 31) não chocam entre si: serve para as peças de uma máquina. 0 choca com todos.",
  }),
  camada: P.texto("", {
    grupo: "Forma",
    dica: "Um nome à tua escolha: «inimigos», «moedas». Os outros corpos podem atravessá-la. Vazio: choca com todos.",
  }),
  atravessa: P.texto("", {
    grupo: "Forma",
    rotulo: "Atravessa as camadas",
    dica: "Nomes separados por vírgulas. Basta um dos dois corpos atravessar o outro.",
  }),
};

const nomes = (t) =>
  String(t ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

export class Fisico extends No3D {
  static fisico = true;
  static props = { ...FORMA };
  static sinais = ["entrou", "saiu"];

  // o centro da forma no mundo, e as medidas com a escala do nó
  _lugar() {
    const { pos, quat, escala } = partes(this.matriz);
    const t = this.tamanho.map((v, i) => Math.abs(v * escala[i]));
    const c = this.centro;
    const m = this._m;
    this._escalaMundo = escala;
    const centro = [0, 1, 2].map((k) => pos[k] + m[k] * c[0] + m[4 + k] * c[1] + m[8 + k] * c[2]);
    return { centro, quat, t };
  }
  /**
   * Bola, cápsula e cilindro são redondos: não se achatam. Com a escala desigual, o raio cobre o eixo maior.
   * @param {number[]} medidas O tamanho já com a escala do nó.
   * @returns {number} O raio, em metros.
   */
  _raioDaForma(medidas) {
    if (this.forma === "caixa") return medidas[0] / 2;
    const [x, y, z] = this._escalaMundo.map(Math.abs);
    const redondos = this.forma === "bola" ? [x, y, z] : [x, z];
    const maior = Math.max(...redondos);
    if (maior - Math.min(...redondos) > maior * 0.001 && !this._avisouDaEscala) {
      this._avisouDaEscala = true;
      console.warn(
        `«${this.caminho}»: a forma «${this.forma}» não se achata, e a escala é desigual ` +
          `(${[x, y, z].map((v) => +v.toFixed(2)).join(", ")}). Ficou com o raio do eixo maior. ` +
          "Usa a forma «caixa» ou a mesma escala nos eixos.",
      );
    }
    return (Math.abs(this.tamanho[0]) * maior) / 2;
  }
  _criarCorpo(tipo, extra = {}) {
    const f = this.jogo.fisica;
    if (!f) return null;
    const { centro, quat, t } = this._lugar();
    const raio = this._raioDaForma(t);
    let c;
    try {
      c = f.criar({
        tipo,
        forma: this.forma,
        pos: centro,
        rotacao: eixoDeQuat(quat),
        tamanho: t,
        raio,
        altura: Math.max(t[1], this.forma === "capsula" ? raio * 2.004 : 0.001),
        dados: this,
        ...extra,
      });
    } catch (erro) {
      if (!(erro instanceof MedidaInvalida)) throw erro;
      console.error(erro.message);
      return null;
    }
    if (this.equipa || this.camada || this.atravessa) this._porCamadas(c);
    ligarContactos(c);
    c.aoTocar = (outro, comecou) => this._aoTocar(c, outro, comecou);
    return c;
  }
  /**
   * O corpo deste nó começou ou deixou de tocar noutro. Quem tem FormaColisao conta como o nó que as leva.
   * @param {import("../core/fisica.js").Corpo} meu
   * @param {import("../core/fisica.js").Corpo} outro
   * @param {boolean} comecou
   */
  _aoTocar(meu, outro, comecou) {
    const alvo = outro.dados;
    if (this.libertado || !alvo || alvo._corpoDono?.() === this) return;
    const quem = alvo._paiFisico ?? alvo;
    if (mudouOToque(this, quem, meu, outro, comecou)) this.emitir(comecou ? "entrou" : "saiu", quem);
  }
  /** Com o que choca, como dizem as propriedades. @param {import("../core/fisica.js").Corpo | null} corpo */
  _porCamadas(corpo) {
    if (this.equipa) corpo?.equipa(this.equipa);
    else corpo?.camadas(this.camada.trim(), nomes(this.atravessa));
  }
  /** Este nó tem filhos FormaColisao (estilo Godot)? */
  _temFormasFilhas() {
    return this.filhos.some((f) => f.constructor.formaColisao);
  }
  desconstruir() {
    this.corpo?.remover();
    this.corpo = null;
  }
  // quem anda mexe no fumo, na água e no chão (ver fluidos.js)
  entrar() {
    super.entrar();
    if (this.constructor.mexe) this.arvore._porNoGrupo("_mexe", this);
  }
  sair() {
    this.arvore?._tirarDoGrupo("_mexe", this);
    super.sair();
  }
  /** O que este corpo faz ao fumo, à água e ao chão. Redefine-o para mudar. */
  agita() {
    const m = this.matriz;
    const t = this.tamanho;
    const c = this.centro;
    const e = Math.hypot(m[4], m[5], m[6]);
    const l = Math.hypot(m[0], m[1], m[2]);
    const alt = t[1] * e;
    return {
      pe: [m[12] + m[4] * c[1], m[13] + m[5] * c[1] - alt / 2, m[14] + m[6] * c[1]],
      raio: (Math.max(t[0], t[2]) * l) / 2,
      altura: alt,
      fumo: 1,
      agua: 1,
      pegadas: "nenhuma",
      noChao: false,
    };
  }
  // alguém mudou pos à mão desde o último passo: o corpo é que vai atrás, no passo seguinte
  _mudado() {
    const d = this._dito;
    const p = this.pos;
    return p[0] !== d[0] || p[1] !== d[1] || p[2] !== d[2];
  }
  // a rotação e a posição interpoladas do corpo passam a ser as do nó
  _seguirCorpo(rodar) {
    const v = this.corpo.mundo._vista();
    const o = this.corpo.id * 8;
    const c = this.centro;
    const q = rodar ? [v[o + 4], v[o + 5], v[o + 6], v[o + 7]] : partes(this._m).quat;
    const m = (this._ma ??= new Float32Array(16));
    compor(m, [0, 0, 0], q, this._escalaMundo);
    const p = [0, 1, 2].map((k) => v[o + k] - (m[k] * c[0] + m[4 + k] * c[1] + m[8 + k] * c[2]));
    this._receberMundo(p, q, rodar);
  }
}

export class CorpoFixo extends Fisico {
  static descricao = "Um obstáculo que não se mexe: parede, chão, móvel.";
  static props = {
    atrito: P.numero(0.6, { grupo: "Física", min: 0, max: 2, passo: 0.05 }),
    ressalto: P.numero(0, { grupo: "Física", min: 0, max: 1, passo: 0.05 }),
  };
  construir() {
    if (this._temFormasFilhas()) return;
    this.corpo = this._criarCorpo("fixo", { atrito: this.atrito, ressalto: this.ressalto });
  }
}

export class CorpoDinamico extends Fisico {
  static juntavel = false;
  static mexe = true;
  static movePelaFisica = true;
  static descricao = "Um objeto que cai, rola e leva empurrões. Os filhos vão com ele.";
  static props = {
    densidade: P.numero(1, {
      grupo: "Física",
      min: 0.001,
      max: 30000,
      passo: 0.1,
      unidade: "kg/m³",
      dica: "Peso de cada metro cúbico. Num jogo, 1 chega. A valer: madeira 600, água 1000, betão 2400, aço 7850.",
    }),
    atrito: P.numero(0.6, { grupo: "Física", min: 0, max: 2, passo: 0.05 }),
    ressalto: P.numero(0, { grupo: "Física", min: 0, max: 1, passo: 0.05 }),
    travaoLinear: P.numero(0, {
      grupo: "Física",
      min: 0,
      max: 100,
      passo: 0.05,
      unidade: "1/s",
      rotulo: "Travão do andar",
      dica: "Resistência do ar. Com 1, perde 63% da velocidade num segundo.",
    }),
    travaoAngular: P.numero(0, {
      grupo: "Física",
      min: 0,
      max: 100,
      passo: 0.05,
      unidade: "1/s",
      rotulo: "Travão do rodar",
      dica: "Acalma correntes, pêndulos e o que não para de rodar.",
    }),
    travarRotacao: P.sim(false, { grupo: "Física", rotulo: "Não roda" }),
    rasto: P.sim(true, {
      grupo: "Física",
      rotulo: "Deixa rasto",
      dica: "Ao rolar ou arrastar-se num chão que guarde pegadas.",
    }),
    rapido: P.sim(false, {
      grupo: "Física",
      rotulo: "Muito rápido",
      dica: "Para balas: não atravessa paredes finas.",
    }),
  };
  construir() {
    this.corpo = this._criarCorpo("dinamico", {
      densidade: this.densidade,
      atrito: this.atrito,
      ressalto: this.ressalto,
      travarRotacao: this.travarRotacao,
      ccd: this.rapido,
    });
    if (this.travaoLinear || this.travaoAngular)
      this.corpo?.amortecer(this.travaoLinear, this.travaoAngular);
    this._dito = [...this.pos];
  }
  agita() {
    const a = super.agita();
    const r = this.jogo.render;
    const f = this.jogo.fisica;
    // o corpo roda: o que conta é a parte de baixo, seja qual for a face
    if (this.corpo && this.forma !== "bola") {
      const m = this.matriz;
      const t = this.tamanho;
      a.altura = Math.abs(m[1]) * t[0] + Math.abs(m[5]) * t[1] + Math.abs(m[9]) * t[2];
      a.pe[1] = m[13] - a.altura / 2;
    }
    if (!this.rasto || !this.corpo || !f || !r._campo?.usa("marcas")) return a;
    return {
      ...a,
      raio: a.raio * 0.55,
      raioInteiro: a.raio,
      pegadas: "rasto",
      noChao: !!f.raio([a.pe[0], a.pe[1] + 0.1, a.pe[2]], [0, -1, 0], 0.18, this.corpo),
    };
  }
  /** Empurrão no centro, no mundo. */
  empurrar(x, y, z) {
    this.corpo?.impulso(x, y, z);
    return this;
  }
  get velocidade() {
    const e = this.corpo?.estado();
    return e ? [e.vx, e.vy, e.vz] : [0, 0, 0];
  }
  set velocidade(v) {
    this.corpo?.velocidade(v[0], v[1], v[2]);
  }
  atualizar() {
    // quem mudou pos à mão quer teletransportar
    const p = this.pos;
    if (this.corpo && this._mudado()) {
      const { centro } = this._lugar();
      this.corpo.teleportar(...centro);
      this.corpo.velocidade(0, 0, 0);
      this._dito = [...p];
      this._saltou = true;
    }
  }
  _colocar(avisar) {
    if (this.corpo && this._dito && !this._saltou && !this._mudado()) {
      this._seguirCorpo(!this.travarRotacao);
      this._dito[0] = this.pos[0];
      this._dito[1] = this.pos[1];
      this._dito[2] = this.pos[2];
    }
    return super._colocar(avisar);
  }
  _desenho(dt, alfa) {
    this._saltou = false;
    super._desenho(dt, alfa);
  }
  /** Muda de sítio e fica parado. */
  teleportar(x, y, z) {
    this.porEm(x, y, z);
    return this;
  }
}

export class CorpoAnimado extends Fisico {
  static juntavel = false;
  static mexe = true;
  static descricao =
    "Plataforma ou porta: mexe-a pelo guião (this.no.pos) e ela empurra o que encontrar. Não roda na física.";
  static props = { atrito: P.numero(0.8, { grupo: "Física", min: 0, max: 2, passo: 0.05 }) };
  construir() {
    if (this._temFormasFilhas()) return;
    this.corpo = this._criarCorpo("cinematico", { atrito: this.atrito });
  }
  _passo(dt) {
    super._passo(dt);
    if (this.corpo && !this.editor) {
      this._colocar();
      this.corpo.moverPara(...this._lugar().centro);
    }
  }
}

export class Area extends Fisico {
  static descricao = "Zona invisível que avisa quem entra e quem sai (sinais «entrou» e «saiu»).";
  static props = { ativa: P.sim(true, { grupo: "Física" }) };
  construir() {
    this.dentro = new Set();
    if (this.ativa && !this._temFormasFilhas())
      this.corpo = this._criarCorpo("cinematico", { sensor: true });
  }
  emitir(nome, outro, ...r) {
    if (nome === "entrou") this.dentro.add(outro);
    if (nome === "saiu") this.dentro.delete(outro);
    super.emitir(nome, outro, ...r);
  }
  _passo(dt) {
    super._passo(dt);
    if (this.corpo && !this.editor) {
      this._colocar();
      if (this._vCorpo !== this._versao) {
        this._vCorpo = this._versao;
        this.corpo.moverPara(...this._lugar().centro);
      }
    }
  }
}

export class FormaColisao extends Fisico {
  static formaColisao = true;
  static descricao =
    "Forma de colisão filha (estilo Godot CollisionShape3D). Num CorpoFixo, CorpoAnimado ou Area faz formas compostas. " +
    "Num Personagem, num CorpoDinamico ou nos filhos deles é uma hitbox: só deteta, para não empurrar o próprio corpo.";
  static props = {
    desligada: P.sim(false, {
      grupo: "Forma",
      rotulo: "Desligada",
      dica: "Quando desligada, não colide nem dispara eventos. Ideal para hitboxes ativadas por animação.",
    }),
    sensor: P.sim(false, {
      grupo: "Forma",
      rotulo: "Só deteta (sensor)",
      dica:
        "Deteta contactos sem empurrar (emite «entrou» e «saiu»). " +
        "Numa Area, num Personagem e num CorpoDinamico é sempre assim.",
    }),
    corDebug: P.cor("#4fd1ff", { grupo: "Forma", rotulo: "Cor no depurador" }),
  };

  construir() {
    this._paiFisico = this.pai instanceof Fisico ? this.pai : null;
    const ehArea = this._paiFisico instanceof Area;
    const ehSensor = this.sensor || ehArea || !!this._corpoDono()?.constructor.movePelaFisica;
    const ehFixo = this._paiFisico instanceof CorpoFixo && !ehSensor;
    if (ehArea && !this._paiFisico.ativa) return;
    this._movel = !ehFixo;
    const tipo = ehFixo ? "fixo" : "cinematico";
    const extra = {
      sensor: ehSensor,
      atrito: this._paiFisico?.atrito ?? 0.6,
      ressalto: this._paiFisico?.ressalto ?? 0,
    };
    this.corpo = this._criarCorpo(tipo, extra);
    this._aplicarEstado();
  }
  /**
   * O corpo a que esta forma pertence: o primeiro nó físico acima dela.
   * @returns {Fisico | null}
   */
  _corpoDono() {
    let no = this.pai;
    while (no && !(no instanceof Fisico)) no = no.pai;
    return no;
  }
  /**
   * Ignora o próprio corpo. O sinal sai na forma e, se for filha direta, também no nó que a leva.
   * @param {import("../core/fisica.js").Corpo} meu
   * @param {import("../core/fisica.js").Corpo} outro
   * @param {boolean} comecou
   */
  _aoTocar(meu, outro, comecou) {
    const alvo = outro.dados;
    const dono = this._corpoDono();
    if (this.libertado || !alvo) return;
    if (dono && (alvo === dono || alvo._corpoDono?.() === dono)) return;
    const quem = alvo._paiFisico ?? alvo;
    const sinal = comecou ? "entrou" : "saiu";
    if (mudouOToque(this, quem, meu, outro, comecou)) this.emitir(sinal, quem, outro);
    const pai = this._paiFisico;
    if (pai && mudouOToque(pai, quem, meu, outro, comecou)) pai.emitir(sinal, quem, this);
  }
  _aplicarCamadas() {
    if (!this.corpo) return;
    const eq = this.equipa || this._paiFisico?.equipa || 0;
    const cam = (this.camada || this._paiFisico?.camada || "").trim();
    const atr = this.atravessa || this._paiFisico?.atravessa || "";
    if (eq) this.corpo.equipa(eq);
    else this.corpo.camadas(cam, nomes(atr));
  }
  _aplicarEstado() {
    if (!this.corpo) return;
    if (this.desligada) this.corpo.semChoques();
    else this._aplicarCamadas();
  }
  _mudarLeve(nome) {
    if (nome === "desligada") {
      this._aplicarEstado();
      return true;
    }
    if (nome === "corDebug") return true;
    return false;
  }
  _passo(dt) {
    super._passo(dt);
    if (this.corpo && !this.editor && this._movel) {
      this._colocar();
      if (this._vCorpo !== this._versao) {
        this._vCorpo = this._versao;
        this.corpo.moverPara(...this._lugar().centro);
      }
    }
  }
}
