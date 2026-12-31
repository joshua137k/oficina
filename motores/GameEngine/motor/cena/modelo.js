// Modelo: um ficheiro .glb na cena, com animações e materiais trocados.
import { DT } from "../core/passo.js";
import { No3D, P } from "./no3d.js";
import { TABELA_DE_MATERIAIS, ficheirosDaTabela, MateriaisDoModelo } from "./materiais.js";
import { ligarContactos } from "./malha.js";
import { triangulosDe, decompor } from "./contas.js";
import { realistaDoNo } from "../r3d/pessoas.js";
import { ANDAR_PELA_ANIMACAO, andarSozinho, ligarRaiz, soltarRaiz } from "./andar-pela-animacao.js";

/**
 * O leitor passou pelo instante t entre a última vez e agora?
 * @param {number} t
 * @param {number | null} desde null quando o clip acabou de começar.
 * @param {number} agora
 * @param {number} velocidade Negativa, o clip anda para trás.
 */
function passouPor(t, desde, agora, velocidade) {
  const folga = 1e-6;
  if (velocidade === 0 && desde !== null) return false;
  if (velocidade < 0) {
    if (desde === null) return t >= agora - folga;
    const atras = t < desde - folga;
    const chegou = t >= agora - folga;
    return agora <= desde ? atras && chegou : atras || chegou;
  }
  const chegou = t <= agora + folga;
  if (desde === null) return t >= 0 && chegou;
  const depois = t > desde + folga;
  return agora >= desde ? depois && chegou : depois || chegou;
}

/** Valida «eventosAnimacao» de um Modelo: { nomeClip: [{ t, evento?, no?, metodo?, dados? }] }. */
export function erroNosEventosDaAnimacao(v) {
  const obj = (o) => o && typeof o === "object" && !Array.isArray(o);
  if (!obj(v)) return "tem de ser { nomeDaAnimacao: [{ t, evento, no, metodo, dados }] }";
  for (const [anim, lista] of Object.entries(v)) {
    if (!Array.isArray(lista)) return `animação «${anim}»: tem de ser uma lista de eventos`;
    for (const [i, ev] of lista.entries()) {
      const onde = `animação «${anim}», evento ${i + 1}`;
      if (!obj(ev)) return `${onde}: tem de ser um objeto`;
      if (!Number.isFinite(ev.t) || ev.t < 0)
        return `${onde}: «t» tem de ser um número de segundos >= 0`;
      if (!ev.evento && !ev.metodo)
        return `${onde}: precisa de «evento» ou «metodo»`;
      if (ev.evento !== undefined && typeof ev.evento !== "string")
        return `${onde}: «evento» tem de ser texto`;
      if (ev.no !== undefined && typeof ev.no !== "string")
        return `${onde}: «no» tem de ser texto`;
      if (ev.metodo !== undefined && typeof ev.metodo !== "string")
        return `${onde}: «metodo» tem de ser texto`;
      if (ev.dados !== undefined && !Array.isArray(ev.dados))
        return `${onde}: «dados» tem de ser uma lista`;
    }
  }
  return null;
}

export class Modelo extends No3D {
  static descricao = "Um modelo .glb (Blender, Mesh2Motion...), com as suas animações.";
  static props = {
    ficheiro: P.recurso("glb,gltf", { grupo: "Modelo" }),
    animacao: P.animacao({ grupo: "Modelo", rotulo: "Animação" }),
    velocidade: P.numero(1, { grupo: "Modelo", min: 0, max: 5, passo: 0.05 }),
    cor: P.cor("#ffffff", { grupo: "Modelo", rotulo: "Tinta" }),
    emissivo: P.numero(0, { grupo: "Modelo", min: 0, max: 10, passo: 0.05, rotulo: "Luz própria" }),
    mapas: P.sim(false, {
      grupo: "Modelo",
      rotulo: "Relevo, rugosidade e metal",
      dica: "Usa também os mapas de normais, de rugosidade e o metal que o .glb traz. Sem isto, só a cor.",
    }),
    realista: P.sim(false, {
      grupo: "Modelo",
      rotulo: "Realista",
      dica:
        "Para pessoas: a luz passa por baixo da pele, e o cabelo tem bordas suaves e brilho em faixa. São os " +
        "materiais «pele__…» e «hair__…», como saem do criador de personagens. Liga também o relevo. " +
        "Na qualidade «baixa» não conta.",
    }),
    materiaisDePele: P.texto("", {
      grupo: "Modelo",
      rotulo: "Também são pele",
      dica: "Com «Realista»: os nomes de outros materiais do .glb que são pele, separados por vírgulas.",
    }),
    materiaisDeCabelo: P.texto("", {
      grupo: "Modelo",
      rotulo: "Também são cabelo",
      dica: "Com «Realista»: os nomes de outros materiais do .glb que são cabelo, separados por vírgulas.",
    }),
    materiaisDeOlho: P.texto("", {
      grupo: "Modelo",
      rotulo: "Também são olhos",
      dica: "Com «Realista»: os nomes de outros materiais do .glb que são olhos, separados por vírgulas.",
    }),
    peleDupla: P.sim(false, {
      grupo: "Modelo",
      rotulo: "Preservar volume nas dobras",
      dica: "Usa quaterniões duais na deformação por ossos: evita estrangular pulsos e cotovelos ao torcer.",
    }),
    anisotropia: P.numero(1, {
      grupo: "Modelo",
      min: 1,
      max: 16,
      passo: 1,
      rotulo: "Nitidez de lado",
      dica:
        "Mantém a textura nítida quando se vê de lado: a cara de perfil, um chão até ao fundo. " +
        "1 está desligado, 8 chega quase sempre. Chama-se filtro anisotrópico.",
    }),
    contorno: P.numero(0, {
      grupo: "Modelo",
      min: 0,
      max: 4,
      passo: 0.05,
      rotulo: "Luz de contorno",
      dica: "Acende as margens: um boneco escuro deixa de se perder no fundo.",
    }),
    corContorno: P.cor("#cfe4ff", { grupo: "Modelo", rotulo: "Cor do contorno" }),
    translucido: P.numero(0, {
      grupo: "Modelo",
      min: 0,
      max: 2,
      passo: 0.05,
      rotulo: "Deixa passar luz",
    }),
    materiais: { ...TABELA_DE_MATERIAIS, grupo: "Modelo" },
    formas: {
      tipo: "formas",
      valor: {},
      de: "ficheiro",
      grupo: "Modelo",
      rotulo: "Caras e formas",
      dica:
        'As «shape keys» do Blender: { "sorriso": 0.8 }. 0 não se vê, 1 vê-se toda. ' +
        'Valem por cima da animação. Num guião: no.forma("sorriso", 0.8).',
    },
    sombra: P.sim(true, { grupo: "Modelo", rotulo: "Faz sombra" }),
    eventosAnimacao: {
      tipo: "eventosAnimacao",
      valor: {},
      grupo: "Modelo",
      rotulo: "Eventos da animação",
      dica:
        'Eventos por instante em cada clip: { "Atacar": [{ t: 0.24, evento: "hitbox", no: "..", metodo: "ativarHitbox", dados: [] }] }. ' +
        "Disparam o sinal «evento» e chamam o método no instante exato (também na Árvore de Animação).",
    },
    ...ANDAR_PELA_ANIMACAO,
    ficheiroLonge: P.recurso("glb,gltf", {
      grupo: "Ao longe",
      rotulo: "Modelo simples",
      dica:
        "Outro .glb com menos triângulos e os mesmos ossos (os mesmos nomes), que se desenha ao longe. " +
        "Segue a animação deste. Vazio: é sempre este.",
    }),
    lodAuto: P.sim(false, {
      grupo: "Ao longe",
      rotulo: "Níveis automáticos",
      dica: "Simplifica as malhas grandes automaticamente ao longe, sem precisar de outro .glb.",
    }),
    longeDesde: P.numero(20, {
      grupo: "Ao longe",
      min: 1,
      max: 5000,
      passo: 1,
      unidade: "m",
      rotulo: "A partir de",
      dica: "Metros da câmara a que passa para o modelo simples.",
    }),
    trocaSuave: P.numero(0.4, {
      grupo: "Ao longe",
      min: 0,
      max: 5,
      passo: 0.1,
      unidade: "s",
      rotulo: "Troca suave",
      dica: "Segundos que demora a passar de um para o outro. 0 é de repente.",
    }),
    colisao: P.opcao("nenhuma", ["nenhuma", "fixa"], {
      grupo: "Física",
      rotulo: "Colisão",
      dica: "«fixa» usa os triângulos do modelo: para cenários que não se mexem.",
    }),
    atrito: P.numero(0.6, { grupo: "Física", min: 0, max: 2, passo: 0.05 }),
  };
  static sinais = ["entrou", "saiu", "evento"];
  static esperaFicheiros = true;
  static recursos = (p) =>
    [p.ficheiro, p.ficheiroLonge, ...ficheirosDaTabela(p.materiais)].filter(Boolean);

  construir() {
    this._evEstado = new Map();
    if (!this.ficheiro) return;
    (this._materiais ??= new MateriaisDoModelo(this)).ler();
    const { render, recursos, fisica } = this.jogo;
    this.modelo = render.modelo(recursos.get(this.ficheiro), {
      sombra: this.sombra,
      mapas: this.mapas,
      realista: realistaDoNo(this),
      peleDupla: this.peleDupla,
      anisotropia: this.anisotropia,
      contorno: this.contorno,
      corContorno: this.corContorno,
      translucido: this.translucido,
      materiais: this._materiais.escolher,
      lod: !this.ficheiroLonge && this.lodAuto ? "auto" : null,
      longe: this.ficheiroLonge
        ? {
            gltf: recursos.get(this.ficheiroLonge),
            desde: this.longeDesde,
            suave: this.trocaSuave,
          }
        : null,
    });
    this._materiais.pintar();
    this._porFormas();
    if (this.andaPelaAnimacao !== "nao") ligarRaiz(this);
    if (this.animacao && this.modelo.animacoes.includes(this.animacao))
      this.modelo.tocar(this.animacao, { velocidade: this.velocidade });
    if (this._porTocar) this.tocar(...this._porTocar);
    this._porTocar = null;
    this.colocado();
    if (fisica && this.colisao === "fixa") {
      this.modelo._atualizar();
      this.corpos = this.modelo._partes.map(({ obj, geo }) => {
        const m = new Float32Array(16);
        const t = obj.t;
        const e = obj.e;
        comporDe(m, t, e);
        return ligarContactos(
          fisica.criarMalha({ ...triangulosDe(geo, m), atrito: this.atrito, dados: this }),
        );
      });
    }
  }
  _mudarLeve(nome) {
    if (!this.modelo) return false;
    if (nome === "cor" || nome === "emissivo") this._materiais.pintar();
    else if (nome === "materiais") this._materiais.trocar();
    else if (nome === "formas") this._porFormas();
    else if (nome === "velocidade") this.modelo._velocidade = this.velocidade;
    else if (nome === "eventosAnimacao") return true;
    else return false;
    return true;
  }
  /** Os pesos da propriedade «formas». As que o modelo não tem não contam: o ficheiro pode ter mudado. */
  _porFormas() {
    for (const nome of this.modelo.formas) this.modelo.forma(nome, this.formas?.[nome] ?? null);
  }
  desconstruir() {
    this._evEstado?.clear();
    soltarRaiz(this);
    this.modelo?.remover();
    this.modelo = null;
    this._materiais?.largar();
    for (const c of this.corpos ?? []) c.remover();
    this.corpos = null;
  }
  /** @param {number} [dt] Sem argumentos, atualiza já as matrizes e ossos do modelo. */
  atualizar(dt) {
    if (dt === undefined) {
      this.modelo?.atualizar();
      return this;
    }
    if (this.modelo?.raiz) andarSozinho(this, dt);
    this._verificarEventos();
  }
  desenhar(dt, alfa) {
    // o corpo de um Personagem desenha-se entre os dois últimos passos: a pose também
    if (this._quemAnda) this.modelo.atraso = (2 - alfa) * DT;
    this._verificarEventos();
  }
  /** Dispara eventos por frame configurados em «eventosAnimacao» no leitor principal e nas camadas. */
  _verificarEventos() {
    if (this.editor || !this.modelo || !this.eventosAnimacao) return;
    const mapa = this.eventosAnimacao;
    if (!Object.keys(mapa).length) return;
    const leitores = [["", this.modelo.leitor]];
    if (this.modelo.camadas) {
      for (const [nome, camada] of this.modelo.camadas) leitores.push([nome, camada.leitor]);
    }
    for (const [chave, leitor] of leitores) this._eventosDoLeitor(chave, leitor);
  }
  /**
   * Os eventos por que um leitor passou desde a última vez.
   * @param {string} chave «» para o corpo, o nome da camada para as outras.
   * @param {import("../r3d/leitor.js").Leitor} leitor
   */
  _eventosDoLeitor(chave, leitor) {
    if (!leitor?.animacao) return void this._evEstado.delete(chave);
    const { animacao, tempo, arranques, ciclo } = leitor;
    const velocidade = leitor.velocidade ?? 1;
    const antes = this._evEstado.get(chave);
    this._evEstado.set(chave, { leitor, animacao, tempo, arranques });
    const recuou = !!antes && (velocidade >= 0 ? tempo < antes.tempo : tempo > antes.tempo);
    const comecou =
      !antes ||
      antes.leitor !== leitor ||
      antes.animacao !== animacao ||
      antes.arranques !== arranques ||
      (recuou && !ciclo);
    const desde = comecou ? null : antes.tempo;
    const disparar = (this.eventosAnimacao[animacao] ?? []).filter((ev) =>
      passouPor(ev.t, desde, tempo, velocidade),
    );
    disparar.sort((a, b) => (velocidade < 0 ? b.t - a.t : a.t - b.t));
    for (const ev of disparar) this._dispararEvento(ev, animacao);
  }
  /**
   * Emite o sinal «evento» e chama o método que o evento pede.
   * @param {{ evento?: string, no?: string, metodo?: string, dados?: unknown[] }} ev
   * @param {string} animacao
   */
  _dispararEvento(ev, animacao) {
    if (ev.evento) this.emitir("evento", ev.evento, animacao, ev);
    if (!ev.metodo) return;
    const alvo = !ev.no || ev.no === "." ? this : this.obter(ev.no);
    alvo?.chamar?.(ev.metodo, ...(ev.dados ?? []));
  }
  colocado() {
    if (!this.modelo) return;
    const p = (this._p ??= [0, 0, 0]);
    const q = (this._q ??= [0, 0, 0, 1]);
    const e = (this._e ??= [1, 1, 1]);
    decompor(this._m, p, q, e);
    this.modelo.pos(p[0], p[1], p[2]).rotacao(q).escala(e[0], e[1], e[2]);
  }
  mostrar(v) {
    if (this.modelo) this.modelo.visivel = v;
  }
  get objetos() {
    return this.modelo?._partes.map((p) => p.obj) ?? null;
  }
  get animacoes() {
    return this.modelo?.animacoes ?? [];
  }
  /**
   * Troca de animação com uma transição suave: no.tocar("correr", { ciclo, velocidade, fade }).
   * Se o modelo ainda está a ser lido, começa quando ele chegar.
   */
  tocar(nome, opcoes) {
    if (this._aEspera) this._porTocar = [nome, opcoes];
    this.modelo?.tocar(nome, { velocidade: this.velocidade, ...opcoes });
    return this;
  }
  /** Limites aproximados do modelo no mundo ({ min, max, centro, tamanho }). */
  limites() {
    return this.modelo?.limites() ?? null;
  }
  /** Liga uma forma corretiva ao ângulo de rotação de um osso (ex: cotovelo/pulso). */
  formaPorOsso(forma, osso, deGraus = 0, ateGraus = 120, opcoes = undefined) {
    this.modelo?.formaPorOsso(forma, osso, deGraus, ateGraus, opcoes);
    return this;
  }
  /** A camada de animação com esse nome ("" é a principal), ou null. */
  camadaAtual(qual = "") {
    return this.modelo?.camadaAtual(qual) ?? null;
  }
  /** A animação atual está em ciclo? */
  get ciclo() {
    return this.modelo?.ciclo ?? false;
  }
  set ciclo(v) {
    if (this.modelo) this.modelo.ciclo = v;
  }
  /** Os nomes das formas que o modelo tem (sorriso, piscar...). @returns {string[]} */
  get nomesDasFormas() {
    return this.modelo?.formas ?? [];
  }
  /**
   * Quanto se vê de uma forma: no.forma("sorriso", 0.8). Fica até mudar; com null, manda a animação.
   * @param {string} nome
   * @param {number | null} peso
   */
  forma(nome, peso) {
    this.modelo?.forma(nome, peso);
    return this;
  }
}

function comporDe(m, t, e) {
  const [x, y, z, w] = [t[4], t[5], t[6], t[7]];
  m.set([
    (1 - 2 * (y * y + z * z)) * e[0],
    2 * (x * y + w * z) * e[0],
    2 * (x * z - w * y) * e[0],
    0,
    2 * (x * y - w * z) * e[1],
    (1 - 2 * (x * x + z * z)) * e[1],
    2 * (y * z + w * x) * e[1],
    0,
    2 * (x * z + w * y) * e[2],
    2 * (y * z - w * x) * e[2],
    (1 - 2 * (x * x + y * y)) * e[2],
    0,
    t[0],
    t[1],
    t[2],
    1,
  ]);
}
