// Personagem: um boneco que anda, salta, sobe escadas e leva dano. Do jogador, ou mandado por um guião.
import { Fisico } from "./corpos-fisicos.js";
import { P } from "./no3d.js";
import { Andador } from "./andar.js";
import { Comandos } from "./comandos.js";
import { acharAnimacao } from "./estados-prontos.js";
import { passoPelaAnimacao } from "./andar-pela-animacao.js";
import { Voo, contaDoSalto, Subida, agarrarEscada } from "./travessias.js";

export class Personagem extends Fisico {
  static juntavel = false;
  static mexe = true;
  static movePelaFisica = true;
  static descricao =
    "Boneco que anda, corre e salta sem atravessar paredes. Os filhos (o modelo) vão com ele e as animações trocam sozinhas.";
  static props = {
    forma: P.opcao("capsula", ["capsula", "caixa", "cilindro"], { grupo: "Forma" }),
    tamanho: P.vetor([0.72, 1.8, 0.72], { grupo: "Forma", min: 0.05, unidade: "m" }),
    centro: P.vetor([0, 0.9, 0], {
      grupo: "Forma",
      unidade: "m",
      dica: "Com metade da altura em Y, a origem do nó fica nos pés.",
    }),
    controlado: P.sim(true, {
      grupo: "Movimento",
      rotulo: "Controlado pelo jogador",
      dica: "Desligado, mexe-o pelo guião com this.no.querer = [x, z].",
    }),
    jogador: P.inteiro(1, {
      grupo: "Movimento",
      min: 1,
      max: 4,
      dica: "Quem o controla. Com um segundo jogador na cena, o primeiro fica com WASD e o segundo com as setas; cada um pode ter o seu comando.",
    }),
    velocidade: P.numero(4.5, { grupo: "Movimento", min: 0, max: 50, unidade: "m/s" }),
    corrida: P.numero(1.7, {
      grupo: "Movimento",
      min: 1,
      max: 5,
      passo: 0.05,
      rotulo: "Vezes a correr",
    }),
    salto: P.numero(8.5, {
      grupo: "Movimento",
      min: 0,
      max: 50,
      unidade: "m/s",
      rotulo: "Força do salto",
    }),
    gravidade: P.numero(22, { grupo: "Movimento", min: 0, max: 100, unidade: "m/s²" }),
    rodarRapido: P.numero(12, {
      grupo: "Movimento",
      min: 0,
      max: 60,
      passo: 1,
      rotulo: "Rapidez a virar-se",
      dica: "0 não roda.",
    }),
    frenteZ: P.sim(true, {
      grupo: "Movimento",
      rotulo: "O modelo olha para +Z",
      dica: "É assim nos .glb do Blender e do Mesh2Motion.",
    }),
    trepa: P.sim(true, {
      grupo: "Movimento",
      rotulo: "Sobe escadas",
      dica: "Só há escadas onde houver um nó Escada.",
    }),
    limiteBaixo: P.numero(-30, {
      grupo: "Movimento",
      min: -1000,
      max: 1000,
      rotulo: "Volta ao início abaixo de",
      unidade: "m",
    }),
    pegadas: P.sim(true, {
      grupo: "Movimento",
      rotulo: "Deixa pegadas",
      dica: "Só se veem num chão que as guarde: Terreno ou Malha com «Guarda pegadas».",
    }),
    vida: P.numero(100, {
      grupo: "Vida",
      min: 0,
      max: 1e6,
      passo: 1,
      dica: "Desce com levar(dano). A zero, emite «morreu» e pára.",
    }),
    vibrar: P.sim(true, {
      grupo: "Vida",
      rotulo: "Vibrar ao levar",
      dica: "O comando ou o telemóvel do jogador que o controla.",
    }),
    intocavel: P.numero(0, {
      grupo: "Vida",
      min: 0,
      max: 60,
      passo: 0.05,
      unidade: "s",
      rotulo: "Intocável depois de levar",
    }),
    animacoes: P.sim(true, { grupo: "Animações", rotulo: "Trocar sozinhas" }),
    animParado: P.animacao({
      grupo: "Animações",
      rotulo: "Parado",
      de: "filho",
      dica: "Vazio procura pelo nome (parado, idle...).",
    }),
    animAndar: P.animacao({ grupo: "Animações", rotulo: "Andar", de: "filho" }),
    animCorrer: P.animacao({ grupo: "Animações", rotulo: "Correr", de: "filho" }),
    animSaltar: P.animacao({ grupo: "Animações", rotulo: "Saltar", de: "filho" }),
    animTrepar: P.animacao({ grupo: "Animações", rotulo: "Trepar", de: "filho" }),
  };
  static sinais = ["saltou", "aterrou", "caiu", "chegou", "semCaminho", "preso", "levou", "morreu"];

  construir() {
    this.corpo = this._criarCorpo("cinematico");
    /** O salto com sítio certo ou a escada em que vai agora, ou null (ver travessias.js). */
    this.travessia = null;
    const inp = this.jogo.input;
    if (this.controlado && !this.editor && inp && this.jogador > inp.jogadores) {
      inp.jogadores = this.jogador;
      inp._daCena = true;
    }
    /** Para onde quer ir, [x, z] no mundo, entre 0 e 1. Só conta se não for controlado pelo jogador. */
    this.querer = [0, 0];
    this.aCorrer = false;
    this.vy = 0;
    this.noAr = 0;
    this._inicio = this.mundo;
    /** A velocidade com que anda agora, [x, z] em m/s. */
    this.aAndarA = [0, 0];
    this.vidaMax ??= this.vida;
    this.morto ??= false;
    this._empurrado ??= [0, 0];
    this._salvo = 0;
    /** @type {boolean} Não anda nem cai, e nada choca com ele: leva-o outro nó (um Ragdoll). Ver suspender(). */
    this.suspenso = false;
    this._dito = [...this.pos];
  }
  desconstruir() {
    super.desconstruir();
    // o segundo jogador saiu: as setas voltam ao primeiro
    const i = this.jogo?.input;
    if (i?._daCena && this.jogador > 1)
      i.jogadores = Math.max(
        1,
        ...[...(this.arvore?._grupos.get("_mexe") ?? [])].map((n) =>
          n !== this && n.controlado ? (n.jogador ?? 1) : 1,
        ),
      );
  }
  _mudarLeve(nome) {
    return [
      "controlado",
      "velocidade",
      "corrida",
      "salto",
      "gravidade",
      "rodarRapido",
      "frenteZ",
      "limiteBaixo",
      "animacoes",
      "pegadas",
      "vida",
      "intocavel",
      "jogador",
      "vibrar",
      "trepa",
    ].includes(nome);
  }
  /** Entrega o corpo a outro nó, ou volta a mandar nele. @param {boolean} sim */
  suspender(sim) {
    this.suspenso = sim;
    this.travessia = null;
    this.vy = 0;
    this.aAndarA = [0, 0];
    if (sim) this.corpo?.semChoques();
    else this._porCamadas(this.corpo);
    return this;
  }
  get noChao() {
    return this.corpo?.noChao ?? false;
  }
  /**
   * Manda nesta personagem como se fosse um jogador, com comandos que vêm da rede ou de um guião:
   *   personagem.comandar({ x: 0, y: 1, rumo: 90, botoes: ["correr"] });
   * Ficam assim até à próxima chamada. null devolve-a ao teclado deste aparelho, ou ao guião. Ver comandos.js.
   * @param {import("./comandos.js").DadosDeComandos | null} dados
   */
  comandar(dados) {
    if (dados) (this._comandada ??= new Comandos()).mudar(dados);
    else this._comandada = null;
    return this;
  }
  /** Anda pelos comandos de um jogador, deste aparelho ou de outro. */
  get _temJogador() {
    return this.controlado || !!this._comandada;
  }
  _passo(dt) {
    this._comandada?._passo();
    super._passo(dt);
  }
  /** O input de quem o controla (eixo, botao, premido, vibrar...). */
  get comandos() {
    if (this._comandada) return this._comandada;
    const i = this.jogo.input;
    return this.jogador > 1 && i.jogador ? i.jogador(this.jogador) : i;
  }
  agita() {
    return { ...super.agita(), pegadas: this.pegadas ? "pés" : "nenhuma", noChao: this.noChao };
  }
  /** Para onde é «em frente» para quem o controla, [x, z]: o lado para onde a câmara dele olha. */
  _frenteDoJogador() {
    if (this._comandada) return this._comandada.frente;
    const cam = this.arvore.dividido?.olhoDoJogador(this.jogador) ?? this.jogo.render.camara;
    const x = cam.alvo[0] - cam.pos[0];
    const z = cam.alvo[2] - cam.pos[2];
    const l = Math.hypot(x, z) || 1;
    return [x / l, z / l];
  }
  _andar() {
    return (this._andador ??= new Andador(this));
  }
  /**
   * Vai até um ponto do mundo ou atrás de um nó, pelo caminho mais curto (com uma Navegacao na cena), a desviar-se dos outros.
   * { chegar: 0.35 (m), ritmo: 1, correr: false }. Sinais: «chegou», «semCaminho» (parou no sítio mais perto) e «preso».
   */
  irAte(destino, opcoes) {
    this._andar().ir(destino, opcoes);
    return this;
  }
  parar() {
    this._andador?.parar();
    this.querer = [0, 0];
    return this;
  }
  /** Tira vida. { de: quem bateu, empurrao: m/s, ponto }. Devolve false se não contou (morto ou intocável). */
  levar(dano, { de = null, empurrao = 0 } = {}) {
    if (this.morto || this._salvo > 0) return false;
    this.vida = Math.max(0, this.vida - Math.max(0, dano));
    this._salvo = this.intocavel;
    if (empurrao > 0 && de?.mundo) {
      const a = this.mundo;
      const b = de.mundo;
      const x = a[0] - b[0];
      const z = a[2] - b[2];
      const l = Math.hypot(x, z) || 1;
      this._empurrado = [(x / l) * empurrao, (z / l) * empurrao];
    }
    this.morto = this.vida <= 0;
    if (this.controlado && this.vibrar)
      this.comandos.vibrar?.({
        ms: this.morto ? 420 : 160,
        forte: Math.min(1, 0.35 + (dano / Math.max(1, this.vidaMax)) * 2),
        fraco: 0.5,
      });
    this.emitir("levou", dano, de);
    if (this.morto) {
      this.querer = [0, 0];
      this._andador?.parar();
      this.emitir("morreu", de);
    }
    return true;
  }
  curar(vida) {
    if (!this.morto) this.vida = Math.min(this.vidaMax, this.vida + vida);
    return this;
  }
  /** Volta à vida, no sítio onde começou ou noutro. */
  reviver(onde = this._inicio) {
    this.morto = false;
    this.vida = this.vidaMax;
    this._empurrado = [0, 0];
    this.vy = 0;
    if (onde) this.porEm(...onde);
    return this;
  }
  saltar(forca = this.salto) {
    this.vy = forca;
    this.noAr = 1;
    this.emitir("saltou");
    return this;
  }
  /** Salta de maneira a cair neste ponto do mundo. false: está no ar, ou não tem força nem velocidade para lá chegar. */
  saltarPara(ponto, { teto = Infinity } = {}) {
    const conta =
      this.noChao && !this.morto && !this.travessia
        ? this._contaDoSalto(this.agita().pe, ponto, teto)
        : null;
    if (!conta) return false;
    this.saltar(conta.forca);
    this.travessia = new Voo(this, [...ponto], conta.tempo);
    return true;
  }
  _contaDoSalto(de, ate, teto) {
    return contaDoSalto({
      distancia: Math.hypot(ate[0] - de[0], ate[2] - de[2]),
      sobe: ate[1] - de[1],
      velocidade: this.velocidade * Math.max(1, this.corrida),
      gravidade: this.gravidade,
      salto: this.salto,
      teto,
    });
  }
  /** Agarra uma Escada e segue até ao fim dela. sentido: 1 sobe, -1 desce. ate: onde fica de pé. */
  subirPor(escada, sentido = 1, ate = null) {
    if (!this.travessia && !this.morto) this._agarrar(new Subida(this, escada, { sentido, ate }));
    return this;
  }
  _agarrar(subida) {
    this.travessia = subida;
    subida.escada.emitir("agarrou", this);
  }
  /** Consegue usar esta passagem do mapa (um salto, uma escada)? Redefine-o para um boneco que voa ou que não salta. */
  podePassar(p) {
    return p.tipo === "salto"
      ? this._contaDoSalto(p.a, p.b, p.teto) !== null
      : p.tipo !== "escada" || this.trepa;
  }
  // o salto e a escada andam por aqui: [x, z] em m/s, sem a gravidade
  moverCorpo(anda, vy, dt) {
    this.corpo.mover(anda[0] * dt, vy * dt, anda[1] * dt);
    this.aAndarA[0] = anda[0];
    this.aAndarA[1] = anda[1];
  }
  virarPara([x, z], dt) {
    if (!(this.rodarRapido > 0) || Math.hypot(x, z) < 0.05) return;
    const alvo = (Math.atan2(x, z) * 180) / Math.PI + (this.frenteZ ? 0 : 180);
    const dif = ((alvo - this.rot[1] + 540) % 360) - 180;
    this.rot[1] += dif * Math.min(1, dt * this.rodarRapido);
  }
  _atravessar(dt, quer) {
    const t = this.travessia;
    const continua = !this.morto && t.passo(dt, quer);
    if (!this.corpo) return;
    if (t.escada) {
      this.vy = continua ? 0 : Math.max(0, this.vy);
      this.noAr = 0;
    } else this.noAr = this.noChao ? 0 : this.noAr + dt;
    this.forca = 0;
    if (!continua) {
      this.travessia = null;
      t.escada?.emitir("largou", this);
    }
  }
  teleportar(x, y, z) {
    this.porEm(x, y, z);
    return this;
  }

  /**
   * Anda já, sem atravessar paredes, e diz onde ficou, no mundo: const [x, y, z] = personagem.mover([1, 0, 0]).
   * Não conta a gravidade nem a velocidade: é o deslocamento que se pede, em metros.
   * @param {number[]} deslocamento [dx, dy, dz]
   * @returns {number[]}
   */
  mover([dx, dy = 0, dz = 0]) {
    const corpo = this.corpo;
    if (!corpo) return [...this.mundo];
    const { centro } = this._lugar();
    if (this._mudado()) {
      corpo.teleportar(...centro);
      this._dito = [...this.pos];
    }
    const origem = this.mundo;
    const desvio = [0, 1, 2].map((k) => centro[k] - origem[k]);
    corpo.moverJa(dx, dy, dz);
    const { x, y, z } = corpo.estado();
    const fim = [x - desvio[0], y - desvio[1], z - desvio[2]];
    this.porEm(...fim);
    this._dito = [...this.pos];
    this._saltou = true;
    return fim;
  }

  atualizar(dt) {
    const c = this.corpo;
    if (!c || this.suspenso) return;
    const p = this.pos;
    if (this._mudado()) {
      c.teleportar(...this._lugar().centro);
      this._dito = [...p];
      this._saltou = true;
      this.vy = 0;
      this.travessia = null;
    }
    this._salvo -= dt;
    if (!this._temJogador && !this.morto) this._andador?.passo(dt);
    if (!this.arvore || !this.corpo) return; // um sinal pode ter acabado com ele
    let [mx, mz] = this.querer;
    let correr = this.aCorrer;
    if (this.morto) mx = mz = 0;
    else if (this._temJogador) {
      const inp = this.comandos;
      const x = inp.eixo("x");
      const y = inp.eixo("y");
      // o movimento é relativo à câmara
      const [fx, fz] = this._frenteDoJogador();
      mx = fx * y - fz * x;
      mz = fz * y + fx * x;
      correr = inp.botao("correr");
      if (this.noChao && inp.premido("saltar") && this.salto > 0) this.saltar();
    }
    if (this._temJogador && this.trepa && !this.travessia && !this.morto) {
      const s = agarrarEscada(this, [mx, mz]);
      if (s) this._agarrar(s);
    }
    if (this.travessia) {
      this._atravessar(dt, [mx, mz]);
      if (!this.arvore || !this.corpo) return;
      if (c.estado().y < this.limiteBaixo) {
        this.travessia = null;
        this.porEm(...this._inicio);
        this.emitir("caiu");
      }
      if (this.animacoes) this._animar(false);
      return;
    }
    const l = Math.hypot(mx, mz);
    const k = l > 1 ? 1 / l : 1;
    const v = this.velocidade * (correr ? this.corrida : 1);
    this.forca = Math.min(1, l);
    this.vy = Math.max(-50, this.vy - this.gravidade * dt);
    if (c.noChao && this.vy < 0) this.vy = -4;
    const antes = c.noChao;
    const e = this._empurrado;
    let quer = [mx * k * v, mz * k * v];
    if (this._raiz) quer = passoPelaAnimacao(this, dt, quer, correr);
    const andaX = quer[0] + e[0];
    const andaZ = quer[1] + e[1];
    c.mover(andaX * dt, this.vy * dt, andaZ * dt);
    this.aAndarA[0] = andaX;
    this.aAndarA[1] = andaZ;
    if (e[0] || e[1]) {
      const t = Math.exp(-dt * 7);
      e[0] = Math.abs(e[0] * t) < 0.05 ? 0 : e[0] * t;
      e[1] = Math.abs(e[1] * t) < 0.05 ? 0 : e[1] * t;
    }
    this.noAr = c.noChao ? 0 : this.noAr + dt;
    if (!antes && c.noChao) this.emitir("aterrou");
    if (l > 0.05 && this.rodarRapido > 0) {
      const alvo = (Math.atan2(mx, mz) * 180) / Math.PI + (this.frenteZ ? 0 : 180);
      const dif = ((alvo - this.rot[1] + 540) % 360) - 180;
      this.rot[1] += dif * Math.min(1, dt * this.rodarRapido);
    }
    if (c.estado().y < this.limiteBaixo) {
      this.porEm(...this._inicio);
      this.emitir("caiu");
    }
    if (this.animacoes) this._animar(correr);
  }
  _animar(correr) {
    this._mod ??= this.encontrar((n) => n.modelo && n.tocar);
    const m = this._mod;
    if (!m?.modelo || m._estados) return; // com uma ArvoreDeAnimacao, manda ela
    if (this._nomes?.de !== m) {
      const acha = (n, dado) =>
        dado && m.animacoes.includes(dado)
          ? dado
          : acharAnimacao(n, m.animacoes);
      this._nomes = {
        de: m,
        parado: acha("parado", this.animParado),
        andar: acha("andar", this.animAndar),
        correr: acha("correr", this.animCorrer),
        saltar: acha("saltar", this.animSaltar),
        trepar: acha("trepar", this.animTrepar),
      };
    }
    const n = this._nomes;
    if (this.travessia?.trepa && n.trepar) m.tocar(n.trepar, { velocidade: this.travessia.ritmo });
    else if (this.noAr > 0.15 && n.saltar) m.tocar(n.saltar, { ciclo: false });
    else if (this.forca > 0.1 && correr && n.correr) m.tocar(n.correr);
    else if (this.forca > 0.1 && n.andar)
      m.tocar(n.andar, { velocidade: Math.max(0.5, this.forca) * (correr ? this.corrida : 1) });
    else if (n.parado) m.tocar(n.parado);
  }
  _colocar(avisar) {
    if (this.corpo && this._dito && !this._saltou && !this._mudado()) {
      this._seguirCorpo(false);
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
}
