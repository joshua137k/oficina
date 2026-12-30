// Física: liga o JavaScript ao Rust compilado em backoffice/ (WebAssembly).
// motor "jogo" = Rapier; "real" e "preciso" = a física da Oficina (só 3D), com as mesmas funções.

const TIPOS = { fixo: 0, dinamico: 1, cinematico: 2 };
const FORMAS = { caixa: 0, bola: 1, capsula: 2, cilindro: 3 };

/** Uma medida, posição ou ângulo que não é um número: deixada passar, estragava a física toda. */
export class MedidaInvalida extends Error {
  name = "MedidaInvalida";
}

/**
 * Diz o que está mal, ou "" se estiver tudo certo.
 * @param {Record<string, number | ArrayLike<number>>} valores nome -> número ou lista de números
 */
function naoSaoNumeros(valores) {
  for (const [nome, valor] of Object.entries(valores)) {
    const lista = typeof valor === "object" && valor !== null ? Array.from(valor) : [valor];
    if (!lista.every(Number.isFinite))
      return `«${nome}» tem de ser feito de números, e é [${lista.join(", ")}]`;
  }
  return "";
}

/** Quem é o dono de um corpo, para as mensagens. */
const donoDe = (dados) => (dados?.caminho ?? dados?.nome ? `«${dados.caminho ?? dados.nome}»` : "um corpo");

export class Corpo {
  constructor(mundo, id, dados) {
    this.mundo = mundo;
    this.id = id;
    this.dados = dados;
    /** Função (outro, comecou, sensor) chamada quando começa ou acaba um contacto. */
    this.aoTocar = null;
    this.noChao = false;
    this.vivo = true;
  }
  // posição interpolada, a usar no desenho
  get x() {
    return this.mundo._vista()[this.id * this.mundo._passoSaida];
  }
  get y() {
    return this.mundo._vista()[this.id * this.mundo._passoSaida + 1];
  }
  get z() {
    return this.mundo.d3 ? this.mundo._vista()[this.id * 8 + 2] : 0;
  }
  get angulo() {
    return this.mundo.d3 ? 0 : this.mundo._vista()[this.id * 4 + 2];
  }

  /** Estado exato do último passo: {x, y, [z], vx, vy, [vz], angulo | rotacao} */
  estado() {
    const e = this.mundo.w.estado(this.id);
    return this.mundo.d3
      ? {
          x: e[0],
          y: e[1],
          z: e[2],
          rotacao: [e[3], e[4], e[5], e[6]],
          vx: e[7],
          vy: e[8],
          vz: e[9],
          wx: e[10],
          wy: e[11],
          wz: e[12],
        }
      : { x: e[0], y: e[1], angulo: e[2], vx: e[3], vy: e[4], rodar: e[5] };
  }
  /** Falso, com um aviso na consola (só o primeiro de cada corpo), se algum valor não for um número. */
  _aceita(o_que, valores) {
    const mal = naoSaoNumeros(valores);
    if (mal && !this._avisado) {
      this._avisado = true;
      console.error(`A física recusou ${o_que} em ${donoDe(this.dados)}: ${mal}.`);
    }
    return !mal;
  }
  velocidade(vx, vy, vz = 0) {
    if (!this._aceita("velocidade()", { vx, vy, vz })) return;
    this.mundo.d3
      ? this.mundo.w.velocidade(this.id, vx, vy, vz)
      : this.mundo.w.velocidade(this.id, vx, vy);
  }
  impulso(x, y, z = 0) {
    if (!this._aceita("impulso()", { x, y, z })) return;
    this.mundo.d3 ? this.mundo.w.impulso(this.id, x, y, z) : this.mundo.w.impulso(this.id, x, y);
  }
  velocidadeAngular(w) {
    if (!this._aceita("velocidadeAngular()", { w })) return;
    if (!this.mundo.d3 && this.mundo.w.velocidade_angular) this.mundo.w.velocidade_angular(this.id, w);
  }
  /** Empurrão num ponto do mundo: também faz rodar. */
  impulsoEm(j, p) {
    if (this.mundo.d3) this.mundo.w.impulso_em(this.id, j[0], j[1], j[2], p[0], p[1], p[2]);
    else if (this.mundo.w.impulso_em) this.mundo.w.impulso_em(this.id, j[0], j[1], p[0], p[1]);
  }
  /** Impulso angular (2D: número; 3D: [bx, by, bz]). */
  impulsoRodar(b) {
    if (this.mundo.d3 && this.mundo.w.impulso_rodar) this.mundo.w.impulso_rodar(this.id, b[0], b[1], b[2]);
    else if (!this.mundo.d3 && this.mundo.w.impulso_rodar)
      this.mundo.w.impulso_rodar(this.id, Array.isArray(b) ? b[2] ?? b[0] : b);
  }
  /** Força durante este passo, em newtons. Sem ponto, é no centro. Chama-a em cada passo. */
  forca(f, p = null) {
    if (this.mundo.d3) {
      this.mundo.w.forca(
        this.id,
        f[0],
        f[1],
        f[2],
        !!p,
        p?.[0] ?? 0,
        p?.[1] ?? 0,
        p?.[2] ?? 0,
        0,
        0,
        0,
      );
    } else if (this.mundo.w.forca) {
      this.mundo.w.forca(this.id, f[0], f[1], !!p, p?.[0] ?? 0, p?.[1] ?? 0, 0);
    }
  }
  /** Binário durante este passo, em N·m (2D: número; 3D: [bx, by, bz]). */
  binario(b) {
    if (this.mundo.d3) this.mundo.w.forca(this.id, 0, 0, 0, false, 0, 0, 0, b[0], b[1], b[2]);
    else if (this.mundo.w.forca)
      this.mundo.w.forca(this.id, 0, 0, false, 0, 0, Array.isArray(b) ? b[2] ?? b[0] : b);
  }
  /** Travão do ar e do atrito interno, por segundo: 0 não trava, 1 perde 63% da velocidade em 1 s. */
  amortecer(linear, angular = linear) {
    this.mundo.w.amortecer?.(this.id, linear, angular);
    return this;
  }
  /** Multiplicador de gravidade só neste corpo (2D: 0 = flutua, -1 = balão). */
  escalaGravidade(escala) {
    this.mundo.w.escala_gravidade?.(this.id, escala);
    return this;
  }
  /** Corpos da mesma equipa (1 a 31) não chocam entre si; 0 choca com todos. Para as peças de uma máquina. */
  equipa(n) {
    this.mundo.w.equipa?.(this.id, n);
    return this;
  }
  /**
   * Camadas com nome: sou é a camada deste corpo, atravessa a lista das que ele ignora. corpo.camadas("inimigos", ["inimigos", "moedas"]).
   * Dois corpos chocam se nenhum dos dois ignorar o outro. Não se junta com equipa(). Só 3D.
   */
  camadas(sou, atravessa = []) {
    const m = this.mundo;
    m.w.camadas?.(this.id, sou ? m.bitDaCamada(sou) : 0xffffffff, m._menos(atravessa));
    return this;
  }
  /** Não choca com nada, até à próxima chamada de camadas() ou de equipa(). Só 3D. */
  semChoques() {
    // só está na última camada, e não choca com nenhuma
    this.mundo.w.camadas?.(this.id, 0x80000000, 0);
    return this;
  }
  /** Massa em kg (0 se não for dinâmico; só 3D). */
  get massa() {
    return this.mundo.w.massa(this.id);
  }
  /** 2D: teleportar(x, y, angulo). 3D: teleportar(x, y, z). */
  teleportar(a, b, c = 0) {
    if (!this._aceita("teleportar()", { posicao: [a, b, c] })) return;
    this.mundo.w.posicao(this.id, a, b, c);
  }
  /** Plataformas móveis (corpo cinemático). */
  moverPara(x, y, z = 0) {
    if (!this._aceita("moverPara()", { posicao: [x, y, z] })) return;
    this.mundo.d3
      ? this.mundo.w.mover_para(this.id, x, y, z)
      : this.mundo.w.mover_para(this.id, x, y);
  }
  /** Personagem cinemático: desloca sem atravessar paredes. Atualiza noChao. */
  mover(dx, dy, dz = 0) {
    if (!this._aceita("mover()", { dx, dy, dz })) return this.noChao;
    const dt = this.mundo.dt;
    const r = this.mundo.d3
      ? this.mundo.w.mover_personagem(this.id, dx, dy, dz, dt)
      : this.mundo.w.mover_personagem(this.id, dx, dy, dt);
    this.noChao = (r & 1) !== 0;
    return this.noChao;
  }
  /**
   * Como mover(), mas fica logo feito: estado() já dá o sítio novo. Só 3D.
   * Um movimento grande vai em bocados de 1 m, para não passar através de paredes finas,
   * e empurra o que encontra no máximo a 10 m/s.
   */
  moverJa(dx, dy, dz = 0) {
    if (!this._aceita("mover()", { dx, dy, dz })) return this.noChao;
    const { w, dt } = this.mundo;
    if (!w.mover_ja)
      throw new Error("o backoffice é antigo: corre «node ferramentas/motor.mjs atualizar»");
    const distancia = Math.hypot(dx, dy, dz);
    const bocados = Math.max(1, Math.ceil(distancia));
    const tempo = Math.max(dt, distancia / bocados / 10);
    for (let i = 0; i < bocados; i++)
      this.noChao =
        (w.mover_ja(this.id, dx / bocados, dy / bocados, dz / bocados, tempo) & 1) !== 0;
    return this.noChao;
  }
  remover() {
    if (!this.vivo) return;
    this.vivo = false;
    if (this.mundo.juntas.size)
      for (const j of [...this.mundo.juntas]) if (j.corpos.includes(this)) j.remover();
    this.mundo.w.remover(this.id);
    this.mundo.corpos[this.id] = undefined;
  }
}

const TIPOS_JUNTA = { soldada: 0, dobradica: 1, calha: 2, rotula: 3, cilindrica: 4, corda: 5 };
const TIPOS_JUNTA_2D = { soldada: 0, dobradica: 1, calha: 2, corda: 3, mola: 4 };

/** Uma ligação entre dois corpos. Cria-se com fisica.junta({...}). Ângulos em radianos, distâncias em metros. */
export class Junta {
  constructor(mundo, id, corpos) {
    this.mundo = mundo;
    this.id = id;
    this.corpos = corpos;
    this.viva = true;
  }
  /**
   * motor({ velocidade: 2, forca: 50 })     roda (ou desliza) a essa velocidade com força até 50 (N, ou N·m numa dobradiça)
   * motor({ posicao: 1.2, forca: 50 })      vai para essa posição e fica lá: mola com rigidez e amortecimento
   * motor({ velocidade: 0, forca: 5 })      travão, ou atrito da junta
   */
  motor({
    posicao = null,
    velocidade = 0,
    forca = Infinity,
    rigidez = null,
    amortecimento = null,
  } = {}) {
    const max = Math.min(forca, 1e9);
    const k = rigidez ?? Math.min(max, 1e6) * 20;
    const c = amortecimento ?? k * 0.1;
    if (this.viva)
      this.mundo.w.junta_motor(this.id, posicao == null ? 1 : 2, posicao ?? velocidade, max, k, c);
    return this;
  }
  /** Tira o motor: a junta mexe-se à vontade. */
  soltar() {
    if (this.viva) this.mundo.w.junta_motor(this.id, 0, 0, 0, 0, 0);
    return this;
  }
  /** Até onde pode ir. Sem argumentos, tira os limites. */
  limites(min = 1, max = 0) {
    if (this.viva) this.mundo.w.junta_limites(this.id, min, max);
    return this;
  }
  /** Esta junta passa a valer razao × outra + desvio (engrenagens, garras, cremalheiras). */
  copiar(outra, razao = 1, desvio = 0) {
    if (this.mundo.w.junta_copiar(this.id, outra.id, razao, desvio) < 0)
      throw new Error("só dobradiças, calhas e cilíndricas podem copiar ou ser copiadas");
    return this;
  }
  /** Só nas cordas: encurta ou alarga (guincho). */
  comprimento(l) {
    if (this.viva) this.mundo.w.junta_comprimento(this.id, l);
    return this;
  }
  /** O último passo: { posicao, velocidade, motor, batente, forca: [x,y,z], binario: [x,y,z] }. Forças em N e binários em N·m, que a junta faz na peça. */
  estado() {
    const e = this.viva ? this.mundo.w.junta_estado(this.id) : [];
    return {
      posicao: e[0] ?? 0,
      velocidade: e[1] ?? 0,
      motor: e[2] ?? 0,
      batente: e[3] ?? 0,
      forca: [e[4] ?? 0, e[5] ?? 0, e[6] ?? 0],
      binario: [e[7] ?? 0, e[8] ?? 0, e[9] ?? 0],
    };
  }
  remover() {
    if (!this.viva) return;
    this.viva = false;
    this.mundo.juntas.delete(this);
    this.mundo.w.remover_junta(this.id);
  }
}

export class Fisica {
  constructor(rust, { d3, gravidade, motor = "jogo" }) {
    this.rust = rust;
    this.d3 = d3;
    const real = motor !== "jogo";
    if (real && !d3) throw new Error("a física real só existe em 3D");
    const nome = real ? "Mundo3DReal" : d3 ? "Mundo3D" : "Mundo2D";
    if (!rust[nome])
      throw new Error(
        `o backoffice não tem ${nome}: em backoffice/Cargo.toml usa default = ["fisica${real ? "real" : d3 ? "3d" : "2d"}"]` +
          (d3
            ? ` (ou corre «motor.mjs atualizar <pasta> --fisica ${real ? "real" : "jogo"}»)`
            : ""),
      );
    const g = gravidade ?? (d3 ? [0, -20, 0] : [0, -25]);
    this.gravidade = g;
    this.w = real
      ? new rust.Mundo3DReal(g[0], g[1], g[2], motor === "preciso")
      : d3
        ? new rust.Mundo3D(g[0], g[1], g[2])
        : new rust.Mundo2D(g[0], g[1]);
    this._passoSaida = d3 ? 8 : 4;
    this.corpos = [];
    this.juntas = new Set();
    this.dt = 1 / 60;
    this._memoria = rust.memoria();
    this._f32 = null;
    this._sujo = true;
    this._p = new Float32Array(d3 ? 17 : 13);
  }

  /**
   * criar({ tipo: "dinamico", forma: "caixa", pos: [x, y], tamanho: [largura, altura] })
   * forma "bola": raio. "capsula": raio, altura (total). "cilindro" (3D): raio, altura.
   * Outras opções: angulo (2D) ou rotacao [eixo*ângulo] (3D), densidade, atrito, ressalto,
   * sensor, travarRotacao, ccd (para objetos muito rápidos), dados (o que quiseres).
   */
  criar({
    tipo = "dinamico",
    forma = "caixa",
    pos = [0, 0, 0],
    tamanho = [1, 1, 1],
    raio = 0.5,
    altura = 2,
    angulo = 0,
    rotacao = [0, 0, 0],
    densidade = 1,
    atrito = 0.6,
    ressalto = 0,
    sensor = false,
    travarRotacao = false,
    ccd = false,
    dados = null,
  } = {}) {
    if (!(tipo in TIPOS)) throw new Error("tipo de corpo desconhecido: " + tipo);
    if (!(forma in FORMAS)) throw new Error("forma desconhecida: " + forma);
    const usadas = { densidade, atrito, ressalto, pos: this.d3 ? [pos[0], pos[1], pos[2]] : [pos[0], pos[1]] };
    Object.assign(usadas, this.d3 ? { rotacao } : { angulo });
    if (forma === "caixa") usadas.tamanho = this.d3 ? [tamanho[0], tamanho[1], tamanho[2] ?? 1] : [tamanho[0], tamanho[1]];
    else usadas.raio = raio;
    if (forma === "capsula" || forma === "cilindro") usadas.altura = altura;
    const mal = naoSaoNumeros(usadas);
    if (mal) throw new MedidaInvalida(`A física recusou o corpo de ${donoDe(dados)}: ${mal}.`);
    const p = this._p;
    let a = raio;
    let b = Math.max(0.001, altura / 2 - raio);
    let c = 0;
    if (forma === "caixa") {
      a = tamanho[0] / 2;
      b = tamanho[1] / 2;
      c = (tamanho[2] ?? 1) / 2;
    }
    if (forma === "cilindro") b = altura / 2;
    if (this.d3)
      p.set([
        TIPOS[tipo],
        FORMAS[forma],
        pos[0],
        pos[1],
        pos[2],
        rotacao[0],
        rotacao[1],
        rotacao[2],
        a,
        b,
        c,
        densidade,
        atrito,
        ressalto,
        +sensor,
        +travarRotacao,
        +ccd,
      ]);
    else
      p.set([
        TIPOS[tipo],
        FORMAS[forma],
        pos[0],
        pos[1],
        angulo,
        a,
        b,
        densidade,
        atrito,
        ressalto,
        +sensor,
        +travarRotacao,
        +ccd,
      ]);
    const id = this.w.criar(p);
    const corpo = new Corpo(this, id, dados);
    this.corpos[id] = corpo;
    this._sujo = true;
    return corpo;
  }

  /**
   * Corpo fixo com a forma de uma malha (terreno, cenário). Só 3D.
   * criarMalha({ vertices: Float32Array, indices: Uint32Array, pos, atrito, ressalto, dados })
   */
  criarMalha({ vertices, indices, pos = [0, 0, 0], atrito = 0.7, ressalto = 0, dados = null }) {
    if (!this.d3) throw new Error("criarMalha só existe na física 3D");
    if (!this.w.criar_malha)
      throw new Error("o backoffice é antigo: corre «node ferramentas/motor.mjs atualizar»");
    const mal = naoSaoNumeros({ pos, atrito, ressalto, vertices });
    if (mal) throw new MedidaInvalida(`A física recusou a malha de ${donoDe(dados)}: ${mal.slice(0, 160)}.`);
    const id = this.w.criar_malha(vertices, indices, pos[0], pos[1], pos[2], atrito, ressalto);
    if (id < 0)
      throw new Error("a malha de colisão não é válida (índices fora dos vértices ou vazia)");
    const corpo = new Corpo(this, id, dados);
    this.corpos[id] = corpo;
    this._sujo = true;
    return corpo;
  }

  /** Muda a gravidade do mundo em tempo real (2D: [gx, gy]). */
  definirGravidade(gx, gy) {
    this.gravidade = [gx, gy];
    if (!this.d3 && this.w.gravidade) this.w.gravidade(gx, gy);
  }

  /** Devolve o corpo dinâmico 2D sob o ponto (x, y), ou null. */
  emPonto(x, y) {
    if (this.d3 || !this.w.em_ponto) return null;
    const id = this.w.em_ponto(x, y);
    return id >= 0 ? (this.corpos[id] ?? null) : null;
  }

  /**
   * Liga dois corpos, no lugar onde estão agora (2D e 3D). a: o suporte (null é o mundo). b: a peça.
   * 3D: "soldada", "dobradica", "calha", "rotula", "cilindrica", "corda".
   * 2D: "soldada", "dobradica", "calha", "corda", "mola".
   */
  junta({
    tipo = "dobradica",
    a = null,
    b,
    ponto = null,
    eixo = null,
    ponto2 = null,
    comprimento = null,
    rigidez = 40,
    amortecimento = 4,
    limites = null,
    motor = null,
    chocam = false,
  }) {
    if (!this.w.criar_junta)
      throw new Error("o backoffice é antigo: corre «node ferramentas/motor.mjs atualizar»");
    if (!b?.vivo || (a && !a.vivo)) throw new Error("a junta precisa de corpos vivos");
    if (!this.d3) {
      if (!(tipo in TIPOS_JUNTA_2D)) throw new Error("tipo de junta 2D desconhecido: " + tipo);
      const centro = (c) => {
        const e = c.estado();
        return [e.x, e.y];
      };
      const p = ponto ?? centro(b);
      const q = ponto2 ?? centro(b);
      const ex = eixo ?? [1, 0];
      const l = comprimento ?? Math.hypot(p[0] - q[0], p[1] - q[1]);
      const id = this.w.criar_junta(
        new Float32Array([
          TIPOS_JUNTA_2D[tipo],
          a ? a.id : -1,
          b.id,
          p[0],
          p[1],
          ex[0],
          ex[1],
          +chocam,
          q[0],
          q[1],
          l,
          rigidez,
          amortecimento,
        ]),
      );
      if (id < 0) throw new Error("a junta 2D não pôde ser criada");
      const j = new Junta(this, id, [a, b]);
      this.juntas.add(j);
      if (limites) j.limites(limites[0], limites[1]);
      if (motor) j.motor(motor);
      return j;
    }
    if (!(tipo in TIPOS_JUNTA)) throw new Error("tipo de junta desconhecido: " + tipo);
    const centro = (c) => {
      const e = c.estado();
      return [e.x, e.y, e.z];
    };
    const p = ponto ?? centro(b);
    const q = ponto2 ?? centro(b);
    const ex = eixo ?? [0, 1, 0];
    const l = comprimento ?? Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    const id = this.w.criar_junta(
      new Float32Array([TIPOS_JUNTA[tipo], a ? a.id : -1, b.id, ...p, ...ex, +chocam, ...q, l]),
    );
    if (id < 0) throw new Error("a junta não pôde ser criada");
    const j = new Junta(this, id, [a, b]);
    this.juntas.add(j);
    if (limites) j.limites(limites[0], limites[1]);
    if (motor) j.motor(motor);
    return j;
  }

  /**
   * Agarra um corpo dinâmico por um ponto do mundo, com uma mola até «forca» newtons (rato, íman, mão).
   * Devolve { puxar(x, y[, z]), estado(), remover() }.
   */
  agarrar(corpo, ponto, { forca = null, rigidez = null, amortecimento = null } = {}) {
    if (!this.w.agarrar) return null;
    const m = Math.max(corpo.massa || 1, 1e-3);
    const k = rigidez ?? m * 400;
    const c = amortecimento ?? 2 * Math.sqrt(k * m);
    const fMax = forca ?? m * 200;
    const id = this.d3
      ? this.w.agarrar(corpo.id, ponto[0], ponto[1], ponto[2], fMax, k, c)
      : this.w.agarrar(corpo.id, ponto[0], ponto[1], fMax, k, c);
    if (id < 0) return null;
    const j = new Junta(this, id, [null, corpo]);
    j.puxar = this.d3
      ? (x, y, z) => {
          if (j.viva) this.w.junta_puxar(id, x, y, z);
        }
      : (x, y) => {
          if (j.viva) this.w.junta_puxar(id, x, y);
        };
    this.juntas.add(j);
    return j;
  }

  /** O bit de uma camada com nome: nasce na primeira vez. Até 15 camadas por jogo. */
  bitDaCamada(nome) {
    this._camadas ??= new Map();
    let b = this._camadas.get(nome);
    if (b === undefined) {
      if (this._camadas.size >= 15)
        throw new Error(`há camadas de colisão a mais (o máximo são 15): «${nome}»`);
      this._camadas.set(nome, (b = (1 << (16 + this._camadas.size)) >>> 0));
    }
    return b;
  }
  _menos(nomes) {
    let m = 0xffffffff;
    for (const n of nomes) m &= ~this.bitDaCamada(n);
    return m >>> 0;
  }

  /**
   * Primeiro corpo ao longo de um raio: { corpo, distancia, normal } ou null.
   * Só 3D: { atravessa: ["inimigos"], fixos: true } passa por essas camadas e por tudo o que se possa mexer.
   */
  raio(origem, direcao, max = 100, ignorar = null, filtro = null) {
    if (filtro && this.w.raio_em) {
      const [x, y, z] = direcao;
      const c = Math.hypot(x, y, z) || 1;
      const r = this.w.raio_em(
        origem[0],
        origem[1],
        origem[2],
        x / c,
        y / c,
        z / c,
        max,
        ignorar ? ignorar.id : -1,
        filtro.atravessa ? this._menos(filtro.atravessa) : 0xffffffff,
        !!filtro.fixos,
      );
      return r.length
        ? { corpo: this.corpos[r[0]], distancia: r[1], normal: [r[2], r[3], r[4]] }
        : null;
    }
    const l = Math.hypot(...direcao) || 1;
    const d = direcao.map((v) => v / l);
    const i = ignorar ? ignorar.id : -1;
    const r = this.d3
      ? this.w.raio(origem[0], origem[1], origem[2], d[0], d[1], d[2], max, i)
      : this.w.raio(origem[0], origem[1], d[0], d[1], max, i);
    return r.length
      ? { corpo: this.corpos[r[0]], distancia: r[1], normal: Array.from(r.slice(2)) }
      : null;
  }

  limpar() {
    for (const c of this.corpos) c?.remover();
  }

  _passo(dt) {
    this.dt = dt;
    this.w.passo(dt);
    const e = this.w.eventos();
    for (let i = 0; i < e.length; i += 4) {
      const a = this.corpos[e[i + 1]];
      const b = this.corpos[e[i + 2]];
      if (!a || !b) continue;
      const comecou = e[i] === 1;
      const sensor = e[i + 3] === 1;
      a.aoTocar?.(b, comecou, sensor);
      if (b.vivo && a.vivo) b.aoTocar?.(a, comecou, sensor);
    }
  }

  _interpolar(alfa) {
    this.w.interpolar(alfa);
  }

  /** Posições interpoladas, lidas diretamente da memória do WebAssembly (sem cópias). */
  _vista() {
    const f = this._f32;
    // a vista só se refaz se a memória cresceu ou se foi criado um corpo
    if (!f || this._sujo || f.buffer !== this._memoria.buffer) {
      this._sujo = false;
      this._f32 = new Float32Array(this._memoria.buffer, this.w.ponteiro(), this.w.comprimento());
    }
    return this._f32;
  }
}
