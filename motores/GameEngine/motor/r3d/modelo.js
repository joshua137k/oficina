// Um modelo .glb no desenho: as partes, os ossos e as animações.
import { identidade, quatEuler, compor, multiplicar, decompor } from "../core/mat.js";
import { NUMEROS_DAS_FORMAS, escreverPesos } from "./formas.js";
import { Camada, Leitor } from "./leitor.js";
import { pose, posesDeRascunho, misturarPoses } from "./poses.js";
import { Raiz } from "./raiz.js";

/** @type {WeakMap<object, number>} Até onde chega cada ficheiro, à escala 1 (ver _alcance). */
const ALCANCES = new WeakMap();

const matriz = identidade();

const raiz = identidade();

const local = identidade();

/** Uma peça com formas e sem esqueleto tem um osso só dela, parado: é com os ossos que os pesos viajam. */
const OSSO_PARADO = Float32Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);

/**
 * @typedef {object} Ajuste Mexe nos ossos depois da animação: pés no chão, cabeça a olhar, ragdoll.
 * @property {number} ordem Os de número mais baixo vão primeiro.
 * @property {(modelo: Modelo) => void} ajustar Muda modelo._mundo. Pode correr mais do que uma vez por fotograma.
 */

/** Um modelo glTF colocado na cena, com as suas animações. */
export class Modelo {
  constructor(desenho, gltf, partes, { pos = [0, 0, 0], rot = [0, 0, 0], escala = 1 } = {}) {
    this.desenho = desenho;
    this.gltf = gltf;
    this._partes = partes; // [{ obj, no, pele, geo }]
    this._p = [...pos];
    this._q = quatEuler(rot[0], rot[1], rot[2]);
    this._e = Array.isArray(escala) ? [...escala] : [escala, escala, escala];
    const n = gltf.nos.length;
    this._pose = [pose(n, gltf.totalDeFormas)];
    /** @type {Leitor} A animação do corpo todo. */
    this.leitor = new Leitor(gltf);
    /** @type {Map<string, Camada>} As que só mexem alguns ossos, pela ordem em que se somam. */
    this.camadas = new Map();
    /** @type {Map<string, number>} Os pesos que o jogo manda, por cima da animação. */
    this._pesos = new Map();
    /** @type {Map<string, number> | null} Os pesos das formas corretivas calculados a partir dos ossos. */
    this._pesosCorretivas = null;
    /** @type {Array<object> | null} Ligações osso -> forma corretiva. */
    this._corretivas = null;
    this._mundo = new Float32Array(n * 16);
    this._paletas = new Map();
    for (const { obj, geo, pele } of partes) {
      if (!geo.formas) continue;
      obj._formas = new Float32Array(NUMEROS_DAS_FORMAS);
      if (pele < 0) obj._ossos = OSSO_PARADO;
    }
    for (const parte of partes)
      if (parte.pele >= 0) {
        let p = this._paletas.get(parte.pele);
        if (!p)
          this._paletas.set(
            parte.pele,
            (p = new Float32Array(gltf.peles[parte.pele].juntas.length * 12)),
          );
        parte.obj._ossos = p;
      }
    this._segue = null;
    this._dobras = null;
    /** @type {import("./modelo-ao-longe.js").ModeloAoLonge | null} O modelo mais simples que o substitui ao longe. */
    this.aoLonge = null;
    /** @type {Raiz | null} Com ela, a animação só anda em passarRaiz(). Ver andarPelaAnimacao(). */
    this.raiz = null;
    /** @type {number} Desenha a pose de há estes segundos: o corpo também se desenha entre dois passos. */
    this.atraso = 0;
    /** @type {Ajuste[]} Quem mexe nos ossos depois da animação, pela ordem em que o fazem. */
    this._ajustes = [];
    this._sujo = true;
    this._atualizar();
  }

  get x() {
    return this._p[0];
  }
  get y() {
    return this._p[1];
  }
  get z() {
    return this._p[2];
  }
  get animacoes() {
    return Object.keys(this.gltf.animacoes);
  }
  /** Quantos segundos dura uma animação. @param {string} nome @returns {number} */
  duracao(nome) {
    return this.gltf.animacoes[nome]?.duracao ?? 0;
  }
  /**
   * Dá a este modelo, e só a ele, mais uma animação: de outro ficheiro com o mesmo esqueleto, ou feita no jogo.
   * @param {string} nome
   * @param {{ duracao: number, canais: object[] }} clip Como em gltf.animacoes.
   */
  juntarAnimacao(nome, clip) {
    this.gltf = { ...this.gltf, animacoes: { ...this.gltf.animacoes, [nome]: clip } };
    this.leitor.gltf = this.gltf;
    for (const { leitor } of this.camadas.values()) leitor.gltf = this.gltf;
    return this;
  }
  /** Junta quem mexe nos ossos depois da animação. @param {Ajuste} ajuste */
  juntarAjuste(ajuste) {
    if (this._ajustes.includes(ajuste)) return;
    this._ajustes = [...this._ajustes, ajuste].sort((um, outro) => um.ordem - outro.ordem);
    this._sujo = true;
  }
  /** @param {Ajuste} ajuste */
  tirarAjuste(ajuste) {
    this._ajustes = this._ajustes.filter((outro) => outro !== ajuste);
    this._sujo = true;
  }

  /**
   * Andar pela animação (root motion). A pose fica no sítio, e passarRaiz(dt) avança a animação e diz quanto o
   * corpo andou. Tem de se chamar uma vez por passo do jogo. null: volta ao que era.
   * @param {{ modo: import("./raiz.js").ModoDaRaiz, osso?: string, rodar?: boolean } | null} opcoes
   */
  andarPelaAnimacao(opcoes) {
    this.raiz = opcoes ? new Raiz(this.gltf, opcoes) : null;
    this.leitor.raiz = this.raiz;
    this.atraso = 0;
    this._sujo = true;
    return this;
  }

  /**
   * Avança a animação um passo do jogo.
   * @param {number} dt
   * @returns {number[]} O que o corpo andou: x e z no espaço do modelo, e a volta em radianos.
   */
  passarRaiz(dt) {
    this._passarTempo(dt);
    return this.leitor.andou;
  }

  /** O nome da animação que está a tocar, ou null. */
  get animacao() {
    return this.leitor.animacao;
  }
  /** Em que segundo vai. */
  get tempo() {
    return this.leitor.tempo;
  }
  set tempo(segundos) {
    this.leitor.tempo = segundos;
  }
  /** Uma animação sem ciclo chegou ao fim? */
  get acabou() {
    return this.leitor.acabou;
  }

  pos(x, y, z) {
    this._p[0] = x;
    this._p[1] = y;
    this._p[2] = z;
    this._sujo = true;
    return this;
  }
  rodar(x, y, z) {
    quatEuler(x, y, z, this._q);
    this._sujo = true;
    return this;
  }
  rotacao(q) {
    for (let i = 0; i < 4; i++) this._q[i] = q[i];
    this._sujo = true;
    return this;
  }
  escala(x, y = x, z = x) {
    this._e[0] = x;
    this._e[1] = y;
    this._e[2] = z;
    this._sujo = true;
    return this;
  }
  cor(c, alfa = 1) {
    for (const p of this.todasAsPartes) p.obj.cor(c, alfa);
    return this;
  }
  emissivo(v) {
    for (const p of this.todasAsPartes) p.obj.emissivo(v);
    return this;
  }
  /** As peças deste modelo e as do que o substitui ao longe. */
  get todasAsPartes() {
    return this.aoLonge ? [...this._partes, ...this.aoLonge.longe._partes] : this._partes;
  }

  /**
   * Troca os materiais sem refazer o modelo: a animação continua onde ia.
   * @param {((nome: string) => object | null) | null} escolher O material para cada nome no .glb. Com null fica o do ficheiro.
   */
  porMateriais(escolher) {
    this.aoLonge?.acabar();
    for (const { obj, geo, material } of this._partes) {
      if (!obj.vivo) continue;
      const velho = obj._lote;
      const novo = escolher?.(material.nome) ?? this._materialDoFicheiro(material);
      if (novo === velho.material) continue;
      obj._junto?.grupo.soltar(obj, !obj._junto.escondida); // sai da malha grande onde estava junto
      const lote = this.desenho.comGrupoVisual(velho.grupoVisual, () =>
        this.desenho._lote(geo, novo, velho.sombra, velho.pele, velho.juntas),
      );
      lote.trocaLado = true;
      obj._mudarDeLote(velho.espelhado ? this.desenho._outroLado(lote) : lote);
    }
    this.aoLonge?.porMateriais(escolher);
    this._sujo = true;
    return this;
  }
  set visivel(v) {
    if (this.aoLonge) this.aoLonge.mostrar(v);
    else for (const p of this._partes) p.obj.visivel = v;
    this._sujo = true;
  }
  get visivel() {
    return this.aoLonge?.querVisivel ?? this._partes.some((p) => p.obj.visivel);
  }

  /** Acompanha um corpo da física. Para personagens: { deslocamento: [0, -meiaAltura, 0], rodar: false }. */
  seguir(corpo, { deslocamento = null, rodar = false } = {}) {
    this._segue = corpo ? { corpo, d: deslocamento, rodar } : null;
    return this;
  }

  /** Atualiza já a pose, os ossos e as matrizes das partes deste modelo. */
  atualizar() {
    this._atualizar();
    return this;
  }
  /**
   * Liga uma forma (shape key) corretiva ao ângulo relativo de rotação de um osso (ex: cotovelo/ombro/pulso).
   * @param {string} forma Nome da forma no glTF.
   * @param {string} osso Nome do osso.
   * @param {number} [deGraus=0] Ângulo em que a forma começa (0).
   * @param {number} [ateGraus=120] Ângulo em que a forma chega ao máximo.
   * @param {{ eixo?: "x" | "y" | "z" | "total", pesoMax?: number }} [opcoes]
   */
  formaPorOsso(forma, osso, deGraus = 0, ateGraus = 120, { eixo = "total", pesoMax = 1 } = {}) {
    if (!this.formas.includes(forma)) {
      const ha = this.formas.join(", ") || "nenhuma";
      throw new Error(`formaPorOsso: o modelo não tem a forma «${forma}». Há: ${ha}`);
    }
    const idx = this.gltf.nos.findIndex((n) => n.nome === osso);
    if (idx < 0) throw new Error(`formaPorOsso: o osso «${osso}» não existe`);
    const qRest = this.gltf.nos[idx].r ?? [0, 0, 0, 1];
    this._corretivas ??= [];
    this._corretivas = this._corretivas.filter((c) => !(c.forma === forma && c.osso === osso));
    this._corretivas.push({
      forma,
      osso,
      idx,
      deGraus,
      ateGraus,
      eixo,
      pesoMax,
      qRest: [qRest[0], qRest[1], qRest[2], qRest[3]],
    });
    this._sujo = true;
    return this;
  }
  _aplicarFormasPorOsso() {
    if (!this._corretivas?.length) {
      if (this._pesosCorretivas) this._pesosCorretivas.clear();
      return;
    }
    const poseAtual = this._pose?.[0];
    if (!poseAtual?.r) return;
    const mapa = (this._pesosCorretivas ??= new Map());
    mapa.clear();
    for (const c of this._corretivas) {
      const i = c.idx * 4;
      const cx = poseAtual.r[i];
      const cy = poseAtual.r[i + 1];
      const cz = poseAtual.r[i + 2];
      const cw = poseAtual.r[i + 3];
      // Rotação relativa face à pose de repouso: q_rel = conj(qRest) * q_cur
      const [rx, ry, rz, rw] = c.qRest;
      const qx = rw * cx - rx * cw - ry * cz + rz * cy;
      const qy = rw * cy - ry * cw - rz * cx + rx * cz;
      const qz = rw * cz - rz * cw - rx * cy + ry * cx;
      const qw = rw * cw + rx * cx + ry * cy + rz * cz;
      let graus;
      if (c.eixo === "x") graus = (2 * Math.atan2(Math.abs(qx), Math.abs(qw)) * 180) / Math.PI;
      else if (c.eixo === "y") graus = (2 * Math.atan2(Math.abs(qy), Math.abs(qw)) * 180) / Math.PI;
      else if (c.eixo === "z") graus = (2 * Math.atan2(Math.abs(qz), Math.abs(qw)) * 180) / Math.PI;
      else graus = (2 * Math.acos(Math.max(-1, Math.min(1, Math.abs(qw)))) * 180) / Math.PI;
      const den = c.ateGraus - c.deGraus || 1;
      const t = Math.max(0, Math.min(1, (graus - c.deGraus) / den));
      const peso = t * c.pesoMax;
      const ant = mapa.get(c.forma) ?? 0;
      if (peso > ant) mapa.set(c.forma, peso);
    }
  }
  /** Limites aproximados no mundo a partir das posições dos ossos/origem. */
  limites() {
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    const m = this._mundo;
    for (let i = 0; i < m.length; i += 16) {
      const x = m[i + 12], y = m[i + 13], z = m[i + 14];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    if (!Number.isFinite(minX)) return null;
    return {
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
      centro: [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2],
      tamanho: [maxX - minX, maxY - minY, maxZ - minZ],
    };
  }
  /** A animação atual repete em ciclo? */
  get ciclo() {
    return this.leitor.ciclo;
  }
  set ciclo(v) {
    this.leitor.ciclo = !!v;
  }
  /** Velocidade da animação principal (1 = normal). */
  get velocidade() {
    return this.leitor.velocidade;
  }
  set velocidade(velocidade) {
    this.leitor.velocidade = velocidade;
    if (velocidade) this.leitor.parado = false;
  }
  /** Devolve a camada de animação com esse nome ("" é a camada principal), ou null. */
  camadaAtual(qual = "") {
    return this.camadas.get(qual) ?? null;
  }

  // os nomes que estas coisas tinham antes: há jogos que os usam
  get _ciclo() {
    return this.leitor.ciclo;
  }
  get _velocidade() {
    return this.leitor.velocidade;
  }
  set _velocidade(velocidade) {
    this.velocidade = velocidade;
  }
  get _camada() {
    return this.camadas.get("") ?? null;
  }

  /** Troca de animação com uma transição de `fade` segundos. Chamar com a mesma não a reinicia. */
  tocar(nome, opcoes) {
    if (this.leitor.tocar(nome, opcoes)) this._sujo = true;
    return this;
  }

  parar() {
    this.leitor.parar();
    this._sujo = true;
    return this;
  }

  /**
   * Mistura animações por pesos, como o BlendSpace1D do Godot: modelo.misturar({ andar: 0.3, correr: 0.7 }).
   * Chama-a a cada fotograma com pesos novos (por exemplo pela velocidade). As fases ficam sincronizadas
   * mesmo que as animações tenham durações diferentes. `tocar(...)` sai deste modo.
   */
  misturar(pesos, opcoes) {
    this.leitor.misturar(pesos, opcoes);
    this._sujo = true;
    return this;
  }

  /**
   * Animação por cima só em alguns ossos, como o filtro do AnimationTree do Godot: as pernas correm
   * e o tronco atira. modelo.camada("atirar", { ossos: ["tronco"], peso: 1 }). Os filhos dos ossos também entram.
   * modelo.camada(null) tira a camada.
   * @param {string | Record<string, number> | null} nome Uma animação, ou várias com pesos, como em misturar().
   * @param {object} [opcoes]
   * @param {string[]} [opcoes.ossos]
   * @param {number} [opcoes.peso] 0 não se vê, 1 tapa a animação do corpo.
   * @param {boolean} [opcoes.ciclo]
   * @param {number} [opcoes.velocidade]
   * @param {number} [opcoes.fade] Segundos para entrar, sair ou trocar de animação. 0: logo.
   * @param {boolean} [opcoes.reiniciar] Recomeça a animação, se já estiver a tocar.
   * @param {string} [opcoes.qual] O nome da camada. Podes ter várias: braços, cabeça, respirar.
   */
  camada(nome, { ossos, peso = 1, fade = 0, qual = "", ...opcoes } = {}) {
    this._sujo = true;
    const velha = this.camadas.get(qual);
    if (nome === null) {
      if (velha && fade > 0) velha.sair(fade);
      else this.camadas.delete(qual);
      return this;
    }
    const camada = velha ?? new Camada(this.gltf);
    if (ossos || !velha) camada.porOssos(ossos ?? []);
    camada.tocar(nome, { ...opcoes, fade });
    camada.entrar(peso, fade);
    this.camadas.set(qual, camada);
    return this;
  }

  /**
   * Roda um osso (e tudo o que ele leva) por cima da animação: inclinar o tronco para onde se aponta, virar a cabeça
   * para alguém. modelo.dobrar("tronco", [inclinar, virar, tombar]) em radianos, nos eixos do modelo e não do osso.
   * Fica até mudar. modelo.dobrar("tronco", null) tira a dobra desse osso.
   */
  dobrar(osso, angulos) {
    const no = this.gltf.nos.findIndex((n) => n.nome === osso);
    if (no < 0)
      throw new Error(
        `dobrar: o osso "${osso}" não existe. Há: ${this.gltf.nos
          .map((n) => n.nome)
          .filter(Boolean)
          .join(", ")}`,
      );
    if (!angulos || !(angulos[0] || angulos[1] || angulos[2])) {
      if (this._dobras?.delete(no)) {
        this._sujo = true;
        if (!this._dobras.size) this._dobras = null;
      }
      return this;
    }
    const q = quatEuler(angulos[0], angulos[1], angulos[2]);
    const m = new Float32Array(16);
    compor(m, [0, 0, 0], q, [1, 1, 1]);
    (this._dobras ??= new Map()).set(no, m);
    this._sujo = true;
    return this;
  }

  /** Os nomes das formas do modelo (sorriso, piscar...). @returns {string[]} */
  get formas() {
    return this.gltf.formas;
  }

  /**
   * Quanto se vê de uma forma: modelo.forma("sorriso", 0.8). Vale por cima da animação e fica até mudar.
   * Com null, a animação volta a mandar.
   * @param {string} nome
   * @param {number | null} peso 0 não se vê, 1 vê-se toda. Passar de 1 exagera; abaixo de 0 faz o contrário.
   */
  forma(nome, peso) {
    if (!this.formas.includes(nome)) {
      const ha = this.formas.join(", ") || "nenhuma";
      throw new Error(`o modelo não tem a forma «${nome}». Há: ${ha}`);
    }
    if ((this._pesos.get(nome) ?? null) === peso) return this;
    if (peso === null) this._pesos.delete(nome);
    else this._pesos.set(nome, peso);
    this._sujo = true;
    return this;
  }

  /** O peso que uma forma tem agora, da animação, das corretivas ou do jogo. @param {string} nome @returns {number} */
  pesoDaForma(nome) {
    if (this._pesos.has(nome)) return this._pesos.get(nome);
    if (this._pesosCorretivas?.has(nome)) return this._pesosCorretivas.get(nome);
    for (const { formas } of this.gltf.nos) {
      const qual = formas?.nomes.indexOf(nome) ?? -1;
      if (qual >= 0) return this._pose[0].f[formas.de + qual];
    }
    return 0;
  }

  /** Os pesos de cada peça, prontos para a placa. */
  _escreverFormas() {
    for (const { obj, no, geo } of this._partes) {
      if (!obj._formas) continue;
      const { nomes, de } = this.gltf.nos[no].formas;
      const pesos = nomes.map(
        (nome, i) =>
          this._pesos.get(nome) ??
          this._pesosCorretivas?.get(nome) ??
          this._pose[0].f[de + i],
      );
      escreverPesos(pesos, geo.posicao.length / 3, obj._formas);
    }
  }

  /** Põe a animação num instante exato (usado pela ferramenta de sprites). */
  instante(nome, tempo) {
    this.leitor.pose(nome, tempo, { ciclo: false });
    this._atualizar();
    return this;
  }

  /**
   * Uma animação num instante, misturada com outra: é o que uma linha do tempo precisa. O tempo pode passar da duração.
   * de: { nome, tempo, ciclo } e k (0 = só a de trás, 1 = só esta). velocidade 0 fica parada; outra continua a partir daqui.
   */
  pose(nome, tempo, opcoes) {
    this.leitor.pose(nome, tempo, opcoes);
    this._sujo = true;
    return this;
  }

  _avancar(dt) {
    if (this._segue?.corpo.vivo) {
      const s = this._segue;
      const c = s.corpo;
      const v = c.mundo._vista();
      const o = c.id * 8;
      const p = this._p;
      let x = v[o];
      let y = v[o + 1];
      let z = v[o + 2];
      if (s.d) {
        x += s.d[0];
        y += s.d[1];
        z += s.d[2];
      }
      if (x !== p[0] || y !== p[1] || z !== p[2]) {
        p[0] = x;
        p[1] = y;
        p[2] = z;
        this._sujo = true;
      }
      if (s.rodar) {
        for (let i = 0; i < 4; i++) this._q[i] = v[o + 4 + i];
        this._sujo = true;
      }
    }
    if (this.raiz || this._ajustes.length) this._sujo = true;
    if (dt > 0 && !this.raiz) this._passarTempo(dt);
    if (!this._sujo) return;
    if (this._podeAdiarAtualizacao()) this.desenho._adiados.add(this);
    else this._atualizar();
  }

  /**
   * Os ossos de um modelo que não se via na última imagem podem esperar pela câmara desta: ver acordarAdiados() do desenho.
   * @returns {boolean}
   */
  _podeAdiarAtualizacao() {
    if (!this._jaAtualizou || this.raiz || this._ajustes.length || this.aoLonge) return false;
    const [x, y, z] = this._p;
    return this.desenho._vez > 0 && !this.desenho.aVista(x, y, z, this._alcance());
  }

  /** Até onde o modelo chega à volta da origem dele, em metros, com folga para as poses. @returns {number} */
  _alcance() {
    const e = this._e;
    const escala = Math.max(Math.abs(e[0]), Math.abs(e[1]), Math.abs(e[2]));
    let raio = ALCANCES.get(this.gltf);
    if (raio === undefined) {
      const { min, max } = this.limitesAtuais();
      const cantos = [0, 1, 2].map((k) => Math.max(Math.abs(min[k] - this._p[k]), Math.abs(max[k] - this._p[k])));
      raio = Math.hypot(...cantos) / (escala || 1);
      ALCANCES.set(this.gltf, raio);
    }
    return raio * escala * 1.5 + 1;
  }

  /** @param {number} dt */
  _passarTempo(dt) {
    if (this.leitor.avancar(dt)) this._sujo = true;
    for (const [qual, camada] of this.camadas) {
      if (camada.avancar(dt)) this._sujo = true;
      if (camada.saiu) this.camadas.delete(qual);
    }
  }

  _atualizar() {
    this._sujo = false;
    this.desenho?._adiados.delete(this); // sem desenho só se calcula a pose
    this._jaAtualizou = true;
    const g = this.gltf;
    const [a] = this._pose;
    this.leitor.escrever(a, this.atraso);
    const [, porCima] = posesDeRascunho(g);
    for (const { leitor, peso, mascara } of this.camadas.values()) {
      if (peso <= 0) continue;
      leitor.escrever(porCima);
      misturarPoses(g, a, porCima, peso, mascara);
    }
    if (g.totalDeFormas) {
      this._aplicarFormasPorOsso();
      this._escreverFormas();
    }
    const mundo = this._mundo;
    for (const i of g.ordem) {
      compor(local, a.t, a.r, a.s, i * 3, i * 4, i * 3);
      const pai = g.nos[i].pai;
      if (pai < 0) mundo.set(local, i * 16);
      else multiplicar(mundo, mundo, local, pai * 16, 0, i * 16);
      const dobra = this._dobras?.get(i);
      if (dobra) {
        // roda sem sair do sítio
        const o = i * 16;
        const x = mundo[o + 12];
        const y = mundo[o + 13];
        const z = mundo[o + 14];
        multiplicar(matriz, dobra, mundo, 0, o, 0);
        mundo.set(matriz, o);
        mundo[o + 12] = x;
        mundo[o + 13] = y;
        mundo[o + 14] = z;
      }
    }
    for (const ajuste of this._ajustes) ajuste.ajustar(this);
    if (this.aoLonge) {
      this.aoLonge.copiarPose();
      if (!this.aoLonge.precisaDoPerto) return;
    }
    this._escreverPartes();
  }

  /** Da pose para a placa: os ossos de cada pele e o sítio de cada peça. */
  _escreverPartes() {
    const g = this.gltf;
    const mundo = this._mundo;
    compor(raiz, this._p, this._q, this._e);
    for (const [indice, paleta] of this._paletas) {
      const pele = g.peles[indice];
      for (let j = 0; j < pele.juntas.length; j++) {
        multiplicar(matriz, mundo, pele.inversas, pele.juntas[j] * 16, j * 16, 0);
        const o = j * 12;
        for (let l = 0; l < 3; l++) {
          paleta[o + l * 4] = matriz[l];
          paleta[o + l * 4 + 1] = matriz[4 + l];
          paleta[o + l * 4 + 2] = matriz[8 + l];
          paleta[o + l * 4 + 3] = matriz[12 + l];
        }
      }
    }
    for (const { obj, no, pele } of this._partes) {
      if (pele >= 0) {
        // os ossos já estão no espaço do modelo
        obj.t[0] = this._p[0];
        obj.t[1] = this._p[1];
        obj.t[2] = this._p[2];
        obj.t[4] = this._q[0];
        obj.t[5] = this._q[1];
        obj.t[6] = this._q[2];
        obj.t[7] = this._q[3];
        obj.e[0] = this._e[0];
        obj.e[1] = this._e[1];
        obj.e[2] = this._e[2];
      } else {
        multiplicar(matriz, raiz, mundo, 0, no * 16, 0);
        decompor(matriz, obj.t, obj.t, obj.e, 0, 0, 4, 0);
      }
      obj._escrever();
    }
  }

  /** Caixa envolvente da pose atual, no mundo (calcula no CPU: não usar a cada fotograma). */
  limitesAtuais() {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    compor(raiz, this._p, this._q, this._e);
    for (const { no, pele, geo } of this._partes) {
      const p = geo.posicao;
      const paleta = pele >= 0 ? this._paletas.get(pele) : null;
      if (!paleta) multiplicar(matriz, raiz, this._mundo, 0, no * 16, 0);
      const m = paleta ? raiz : matriz;
      for (let v = 0; v < p.length / 3; v++) {
        let x = p[v * 3];
        let y = p[v * 3 + 1];
        let z = p[v * 3 + 2];
        if (paleta) {
          let sx = 0;
          let sy = 0;
          let sz = 0;
          for (let k = 0; k < 4; k++) {
            const w = geo.pesos[v * 4 + k];
            if (!w) continue;
            const o = geo.ossos[v * 4 + k] * 12;
            sx += w * (paleta[o] * x + paleta[o + 1] * y + paleta[o + 2] * z + paleta[o + 3]);
            sy += w * (paleta[o + 4] * x + paleta[o + 5] * y + paleta[o + 6] * z + paleta[o + 7]);
            sz += w * (paleta[o + 8] * x + paleta[o + 9] * y + paleta[o + 10] * z + paleta[o + 11]);
          }
          x = sx;
          y = sy;
          z = sz;
        }
        for (let e = 0; e < 3; e++) {
          const r = m[e] * x + m[4 + e] * y + m[8 + e] * z + m[12 + e];
          if (r < min[e]) min[e] = r;
          if (r > max[e]) max[e] = r;
        }
      }
    }
    return { min, max };
  }

  /**
   * Onde está agora, no mundo, um ponto preso a um osso: modelo.ponto("mao_d", [0, 0.9, 0]) (a ponta de uma espada).
   * O ponto é dado no espaço do osso; com { repouso: true }, no espaço do modelo na pose de repouso.
   * `fora` evita criar um array novo a cada fotograma.
   */
  ponto(osso, [x, y, z] = [0, 0, 0], { repouso = false, fora = [0, 0, 0] } = {}) {
    const no = this.gltf.nos.findIndex((n) => n.nome === osso);
    if (no < 0)
      throw new Error(
        `ponto: o osso "${osso}" não existe. Há: ${this.gltf.nos
          .map((n) => n.nome)
          .filter(Boolean)
          .join(", ")}`,
      );
    if (this._sujo) this._atualizar();
    if (repouso) {
      const pele = this.gltf.peles.find((p) => p.juntas.includes(no));
      if (!pele)
        throw new Error(
          `ponto: o osso "${osso}" não pertence a nenhuma pele; dá o ponto no espaço do osso`,
        );
      const m = pele.inversas;
      const o = pele.juntas.indexOf(no) * 16;
      [x, y, z] = [0, 1, 2].map(
        (e) => m[o + e] * x + m[o + 4 + e] * y + m[o + 8 + e] * z + m[o + 12 + e],
      );
    }
    compor(raiz, this._p, this._q, this._e);
    multiplicar(matriz, raiz, this._mundo, 0, no * 16, 0);
    for (let e = 0; e < 3; e++)
      fora[e] = matriz[e] * x + matriz[4 + e] * y + matriz[8 + e] * z + matriz[12 + e];
    return fora;
  }

  remover() {
    this.aoLonge?.remover();
    this.aoLonge = null;
    for (const p of this._partes) p.obj.remover();
    this.desenho._modelos.delete(this);
    this.desenho._adiados.delete(this);
  }
}
