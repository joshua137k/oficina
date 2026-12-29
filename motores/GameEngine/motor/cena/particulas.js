// Particulas: fogo, faíscas, neve, chuva e magia, no processador ou na placa.
import { No3D, P } from "./no3d.js";
import { IMAGENS } from "../extras/imagens-de-particulas.js";
import { VIRADAS } from "../r3d/enxames.js";
import { PRONTAS } from "./efeitos-prontos.js";
import { Particulas3D, ParticulasPlaca, ParticulasImagem } from "../extras/particulas.js";
import { unitario, direcao } from "./contas.js";
import { ArNoNo } from "./ar.js";

const NA_PLACA = { menos: { imagem: ["cubo"] }, so: { naPlaca: [true] } };

const SEM_PLACA = { menos: { naPlaca: [true] } };

const COM_IMAGEM = { menos: { imagem: ["cubo"] } };

// só servem com uma imagem: o Inspetor esconde-as nos cubos
export class Particulas extends No3D {
  static juntavel = false;
  static descricao =
    "Emissor de partículas: fogo, fumo, faíscas, neve, folhas, magia. Com imagens viradas para a câmara, ou cubos que encolhem.";
  static vivoNoEditor = true;
  static props = {
    imagem: P.opcao("cubo", ["cubo", ...IMAGENS, "ficheiro"], {
      grupo: "Imagem",
      dica: "«cubo»: cubos pequenos que encolhem. «ficheiro»: uma imagem tua.",
    }),
    ficheiro: P.recurso("png,webp,jpg,jpeg", {
      grupo: "Imagem",
      so: { imagem: ["ficheiro"] },
      dica: "Com fundo transparente. Pode ter várias imagens em quadrícula.",
    }),
    folha: P.vetor([1, 1], {
      grupo: "Imagem",
      min: 1,
      max: 32,
      passo: 1,
      eixos: ["colunas", "linhas"],
      rotulo: "Quadrícula",
      so: { imagem: ["ficheiro"] },
    }),
    animacao: P.opcao("auto", ["auto", "vida", "repete", "acaso", "parada"], {
      grupo: "Imagem",
      rotulo: "Animação",
      dica: "«vida»: a folha toda, do nascer ao morrer. «repete»: em ciclo. «acaso»: cada partícula fica com uma imagem.",
      ...COM_IMAGEM,
    }),
    ritmo: P.numero(12, {
      grupo: "Imagem",
      min: 0,
      max: 60,
      passo: 1,
      unidade: "/s",
      rotulo: "Imagens por segundo",
      so: { animacao: ["repete"] },
    }),
    virada: P.opcao("camara", VIRADAS, {
      grupo: "Imagem",
      dica: "«de pe» roda só à volta do eixo de cima. «deitada» fica no plano do chão.",
      ...COM_IMAGEM,
    }),
    estica: P.numero(0, {
      grupo: "Imagem",
      min: 0,
      max: 1,
      passo: 0.01,
      rotulo: "Estica com a velocidade",
      unidade: "s",
      ...COM_IMAGEM,
    }),
    base: P.sim(false, {
      grupo: "Imagem",
      rotulo: "Assenta pelo pé",
      dica: "A partícula cresce para cima do sítio onde nasce: chamas, ervas, pilares de luz.",
      ...COM_IMAGEM,
    }),
    suave: P.numero(0.3, {
      grupo: "Imagem",
      min: 0,
      max: 5,
      passo: 0.05,
      unidade: "m",
      rotulo: "Suave ao tocar",
      dica: "Desfaz-se a esta distância do que está atrás, em vez de se ver o corte no chão. Não conta com a qualidade «baixa».",
      ...COM_IMAGEM,
    }),
    ligado: P.sim(true, { grupo: "Emissor" }),
    porSegundo: P.numero(30, {
      grupo: "Emissor",
      min: 0,
      max: 2000,
      passo: 1,
      rotulo: "Por segundo",
      ...SEM_PLACA,
    }),
    maximo: P.inteiro(200, { grupo: "Emissor", min: 1, max: 5000, rotulo: "Máximo", ...SEM_PLACA }),
    rebenta: P.inteiro(0, { grupo: "Emissor", min: 0, max: 5000, rotulo: "De uma vez, ao abrir" }),
    jaCheio: P.sim(false, {
      grupo: "Emissor",
      rotulo: "Começa já cheio",
      dica: "Neve, névoa e fumo que já lá estavam quando a cena abre.",
    }),
    emissor: P.opcao("disco", ["disco", "anel", "esfera", "caixa"], {
      grupo: "Emissor",
      rotulo: "Nasce em",
    }),
    raio: P.numero(0.2, {
      grupo: "Emissor",
      min: 0,
      max: 50,
      unidade: "m",
      menos: { emissor: ["caixa"] },
    }),
    caixa: P.vetor([4, 1, 4], {
      grupo: "Emissor",
      min: 0,
      unidade: "m",
      so: { emissor: ["caixa"] },
    }),
    naPlaca: P.sim(false, {
      grupo: "Muitas",
      rotulo: "Feitas na placa gráfica",
      dica: "Centenas de milhares, sem gastar processador: chuva, neve, poeira, magia. Não se ordenam: ficam melhor pequenas ou a somar luz. Precisa de uma imagem: os cubos não vão.",
    }),
    quantas: P.inteiro(50000, {
      grupo: "Muitas",
      min: 100,
      max: 1000000,
      passo: 100,
      rotulo: "Vivas ao mesmo tempo",
      ...NA_PLACA,
    }),
    bate: P.opcao("nao", ["nao", "salta", "para", "morre"], {
      grupo: "Muitas",
      rotulo: "Ao tocar nas coisas",
      dica: "No que a câmara vê. Não conta com a qualidade «baixa».",
      ...NA_PLACA,
    }),
    salta: P.numero(0.3, {
      grupo: "Muitas",
      min: 0,
      max: 1,
      passo: 0.05,
      rotulo: "Quanto salta",
      menos: { imagem: ["cubo"] },
      so: { naPlaca: [true], bate: ["salta"] },
    }),
    segue: P.sim(false, {
      grupo: "Emissor",
      rotulo: "Vão com o nó",
      dica: "As que já nasceram acompanham o nó quando ele anda.",
      ...COM_IMAGEM,
    }),
    vida: P.vetor([0.5, 1.2], {
      grupo: "Partícula",
      min: 0.01,
      rotulo: "Vida (de, a)",
      unidade: "s",
    }),
    velocidade: P.vetor([1, 2.5], { grupo: "Partícula", rotulo: "Velocidade (de, a)" }),
    abertura: P.numero(40, {
      grupo: "Partícula",
      min: 0,
      max: 360,
      passo: 1,
      unidade: "°",
      dica: "À volta do eixo de cima (Y) do nó. 360 sai para todos os lados.",
    }),
    gravidade: P.numero(0, { grupo: "Partícula", min: -50, max: 50 }),
    atrito: P.numero(1.5, { grupo: "Partícula", min: 0, max: 20, rotulo: "Travagem do ar" }),
    vento: P.vetor([0, 0, 0], {
      grupo: "Partícula",
      unidade: "m/s",
      dica: "Precisa de travagem do ar: é ela que as leva com o vento.",
      ...COM_IMAGEM,
    }),
    segueVento: P.sim(false, {
      grupo: "Partícula",
      rotulo: "Segue o vento da cena",
      dica: "Soma o ar da cena no sítio do nó. Precisa de travagem do ar.",
      ...COM_IMAGEM,
    }),
    turbulencia: P.numero(0, {
      grupo: "Partícula",
      min: 0,
      max: 10,
      passo: 0.05,
      rotulo: "Redemoinhos",
      ...COM_IMAGEM,
    }),
    tamanho: P.vetor([0.08, 0.18], {
      grupo: "Partícula",
      min: 0,
      passo: 0.01,
      rotulo: "Tamanho (de, a)",
      unidade: "m",
    }),
    tamanhoFim: P.numero(1, {
      grupo: "Partícula",
      min: 0,
      max: 20,
      rotulo: "Tamanho no fim",
      unidade: "×",
      ...COM_IMAGEM,
    }),
    roda: P.vetor([0, 0], {
      grupo: "Partícula",
      passo: 5,
      rotulo: "Roda (de, a)",
      unidade: "°/s",
      ...COM_IMAGEM,
    }),
    direita: P.sim(false, {
      grupo: "Partícula",
      rotulo: "Nasce direita",
      dica: "Sem isto, cada uma nasce rodada ao acaso.",
      ...COM_IMAGEM,
    }),
    cor1: P.cor("#ffcf5a", { grupo: "Cores", rotulo: "Cor 1" }),
    cor2: P.cor("#ff7a3d", { grupo: "Cores", rotulo: "Cor 2" }),
    mudaCor: P.sim(false, { grupo: "Cores", rotulo: "Muda de cor", ...COM_IMAGEM }),
    corFim: P.cor("#40404a", { grupo: "Cores", rotulo: "Cor no fim", so: { mudaCor: [true] } }),
    emissivo: P.numero(1, {
      grupo: "Cores",
      min: 0,
      max: 10,
      passo: 0.1,
      rotulo: "Luz própria",
      dica: "Com imagem, acima de 1 fica com halo (qualidade alta).",
    }),
    opacidade: P.numero(1, { grupo: "Cores", min: 0, max: 1, passo: 0.01, ...COM_IMAGEM }),
    aparece: P.numero(0.1, {
      grupo: "Cores",
      min: 0,
      max: 1,
      passo: 0.01,
      rotulo: "Aparece em",
      dica: "A parte da vida que leva a aparecer.",
      ...COM_IMAGEM,
    }),
    desaparece: P.numero(0.4, {
      grupo: "Cores",
      min: 0,
      max: 1,
      passo: 0.01,
      rotulo: "Desaparece em",
      dica: "A parte da vida que leva a desaparecer.",
      ...COM_IMAGEM,
    }),
    soma: P.numero(0, {
      grupo: "Cores",
      min: 0,
      max: 1,
      passo: 0.05,
      rotulo: "Soma luz",
      dica: "0 tapa o que está atrás (fumo, folhas). 1 só junta luz (chamas, faíscas, magia).",
      ...COM_IMAGEM,
    }),
    luz: P.numero(0, {
      grupo: "Cores",
      min: 0,
      max: 1,
      passo: 0.05,
      rotulo: "Recebe a luz da cena",
      dica: "Com 1, o fumo e as folhas ficam claros ao sol e escuros à sombra.",
      ...COM_IMAGEM,
    }),
  };
  /** Pontos de partida prontos a usar (botão «Efeitos prontos» do Inspetor). Num guião: no.usar("Fogueira"). */
  static prontos = PRONTAS;
  static recursos = (p) => (p.imagem === "ficheiro" && p.ficheiro ? [p.ficheiro] : []);

  construir() {
    const { render, recursos } = this.jogo;
    const i = this.imagem;
    this._resto = 0;
    this._sitio = null;
    if (i === "cubo")
      this.po = new Particulas3D(render, { max: this.maximo, emissivo: this.emissivo });
    else {
      const meu = i === "ficheiro";
      if (meu && !this.ficheiro) {
        this.po = null;
        return;
      }
      const Classe = this.naPlaca ? ParticulasPlaca : ParticulasImagem;
      this.po = new Classe(render, {
        max: this.naPlaca ? this.quantas : this.maximo,
        imagem: meu ? recursos.get(this.ficheiro) : i,
        ...(meu
          ? {
              colunas: Math.max(1, Math.round(this.folha[0])),
              linhas: Math.max(1, Math.round(this.folha[1])),
            }
          : null),
      });
      this._jeito();
    }
    if (this.rebenta > 0 && !this.editor) this._abrir = true;
    if (this.jaCheio) this._encher = true;
  }
  desconstruir() {
    this.po?.remover();
    this.po = null;
  }
  _jeito() {
    const e = this.po?.e;
    if (e) {
      e.virada = this.virada;
      e.estica = this.estica;
      e.base = this.base;
      e.suave = this.suave;
      e.luz = this.luz;
      e.ordenar = this.soma < 1;
      e.bate = this.bate;
      e.salta = this.salta;
      if (e.placa) this._opcoesPlaca = null;
    }
  }
  _mudarLeve(nome) {
    if (
      [
        "maximo",
        "naPlaca",
        "quantas",
        "imagem",
        "ficheiro",
        "folha",
        "rebenta",
        "jaCheio",
      ].includes(nome) ||
      (nome === "emissivo" && this.imagem === "cubo")
    )
      return false;
    this._jeito();
    return true;
  }
  /** Põe um dos efeitos prontos: no.usar("Fogueira"). */
  usar(nome) {
    const p = PRONTAS[nome];
    if (!p) throw new Error(`não há o efeito «${nome}». Há: ${Object.keys(PRONTAS).join(", ")}`);
    for (const [k, v] of Object.entries(p)) this[k] = Array.isArray(v) ? [...v] : v;
    if (this.arvore) this._reconstruir();
    return this;
  }
  get _opcoes() {
    const todos = this.abertura >= 360;
    const o = {
      vida: this.vida,
      velocidade: this.velocidade,
      gravidade: this.gravidade,
      atrito: this.atrito,
      tamanho: this.tamanho,
      cor: [this.cor1, this.cor2],
      direcao: todos ? null : unitario(direcao(this._m, [0, 1, 0])),
      abertura: (this.abertura * Math.PI) / 180,
    };
    if (this.imagem !== "cubo")
      Object.assign(o, {
        fim: this.tamanhoFim,
        corFim: this.mudaCor ? this.corFim : null,
        opacidade: this.opacidade,
        aparece: this.aparece,
        desaparece: this.desaparece,
        soma: this.soma,
        brilho: this.emissivo,
        roda: this.roda,
        direita: this.direita,
        vento: this.segueVento ? this._ventoJunto() : this.vento,
        turbulencia: this.turbulencia,
        ...(this.animacao === "auto" ? null : { animacao: this.animacao }),
        ritmo: this.ritmo,
      });
    return o;
  }
  _nascer([x, y, z], o) {
    const a = Math.random() * 6.283;
    const e = this.emissor;
    let d;
    if (e === "caixa") {
      const [l, h, c] = this.caixa;
      d = direcao(this._m, [
        (Math.random() - 0.5) * l,
        (Math.random() - 0.5) * h,
        (Math.random() - 0.5) * c,
      ]);
    } else if (e === "esfera") {
      const u = Math.random() * 2 - 1;
      const r = Math.cbrt(Math.random()) * this.raio;
      const s = Math.sqrt(1 - u * u) * r;
      d = [Math.cos(a) * s, u * r, Math.sin(a) * s];
    } else {
      const r = (e === "anel" ? 1 : Math.sqrt(Math.random())) * this.raio;
      d = [Math.cos(a) * r, 0, Math.sin(a) * r];
    }
    this.po.emitir([x + d[0], y + d[1], z + d[2]], 1, o);
  }
  /** Solta partículas de uma vez, no sítio do nó ou num ponto do mundo. */
  rebentar(quantas = 40, onde = null) {
    if (!this.po) return this;
    if (this.po.jeito) {
      this._daPlaca();
      this.po.emitir(onde ?? this.mundo, quantas);
      return this;
    }
    if (onde || this.imagem === "cubo") this.po.emitir(onde ?? this.mundo, quantas, this._opcoes);
    else {
      const o = this._opcoes;
      const m = this.mundo;
      for (let i = 0; i < quantas; i++) this._nascer(m, o);
    }
    return this;
  }
  // as opções só se voltam a calcular quando o nó roda ou uma propriedade muda
  _daPlaca() {
    const m = this._m;
    const k =
      m[0] +
      m[4] * 3 +
      m[8] * 7 +
      m[1] * 11 +
      m[5] * 13 +
      m[9] * 17 +
      m[2] * 19 +
      m[6] * 23 +
      m[10] * 29;
    if (this._opcoesPlaca === k) return;
    this._opcoesPlaca = k;
    const o = this._opcoes;
    if (o.animacao === undefined) delete o.animacao;
    this.po.jeito({
      ...o,
      forma: this.emissor,
      raio: this.raio,
      caixa: this.caixa,
      eixos: [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]],
      segue: this.segue,
    });
  }
  /** O vento do nó mais o da cena. É sempre o mesmo vetor: as partículas vivas veem-no mudar. */
  _ventoJunto() {
    const junto = (this._junto ??= [0, 0, 0]);
    const ar = (this._ar ??= new ArNoNo()).ler(this);
    for (let i = 0; i < 3; i++) junto[i] = this.vento[i] + ar[i];
    return junto;
  }
  atualizar(dt) {
    if (!this.po) return;
    if (this.segueVento) this._ventoJunto();
    if (this.po.jeito) {
      this._daPlaca();
      const porSegundo = this.quantas / ((this.vida[0] + this.vida[1]) / 2 || 1);
      const m = this.mundo;
      if (this._encher) {
        this._encher = false;
        this.po.encher(m, porSegundo);
      }
      if (this._abrir) {
        this._abrir = false;
        this.po.emitir(m, this.rebenta);
      }
      if (this.segue) {
        const s = this._sitio;
        if (s) this.po.empurrar(m[0] - s[0], m[1] - s[1], m[2] - s[2]);
        this._sitio = [...m];
      }
      if (this.ligado && this.visivelNoMundo) {
        this._resto += dt * porSegundo;
        const n = Math.floor(this._resto);
        if (n > 0) {
          this._resto -= n;
          this.po.emitir(m, n);
        }
      }
      return this.po.atualizar(dt);
    }
    if (this._encher) {
      this._encher = false;
      const passo = 0.05;
      for (let t = Math.min(30, this.vida[1]); t > 0; t -= passo) this._avancar(passo);
    }
    if (this._abrir) {
      this._abrir = false;
      this.rebentar(this.rebenta);
    }
    this._avancar(dt);
  }
  _avancar(dt) {
    if (this.segue && this.po.empurrar) {
      const m = this.mundo;
      const s = this._sitio;
      if (s && (m[0] !== s[0] || m[1] !== s[1] || m[2] !== s[2]))
        this.po.empurrar(m[0] - s[0], m[1] - s[1], m[2] - s[2]);
      this._sitio = [...m];
    }
    if (this.ligado && this.visivelNoMundo) {
      this._resto += dt * this.porSegundo;
      if (this._resto >= 1) {
        const o = this._opcoes;
        const m = this.mundo;
        for (; this._resto >= 1; this._resto--) this._nascer(m, o);
      }
    }
    this.po.atualizar(dt);
  }
  mostrar(v) {
    if (this.po?.e) this.po.e.visivel = v;
  }
  desenhar() {
    this.po?.desenhar();
  }
}
