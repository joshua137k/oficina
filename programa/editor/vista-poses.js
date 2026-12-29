// Editar uma animação na vista: os ossos por cima do boneco, o osso escolhido com os anéis de rodar, e as chaves.
// Só muda o modelo desenhado. O ficheiro só muda quando o painel pede para gravar.
import {
  chavesDe,
  comDuracao,
  eGravacao,
  grausDeQuat,
  inverso,
  porChave,
  quatDeGraus,
  tirarChaves,
  valorDoOsso,
  vezes,
} from "./poses-editar.js";

const NOME = "(a editar)";
/** Os instantes certos: 30 por segundo. */
const POR_SEGUNDO = 30;
const PASSOS_GUARDADOS = 200;
const ALCANCE_DE_GRAVACAO = 0.25;
/** A quantos pontos de um osso se pode carregar. */
const PERTO_DO_OSSO = 14;
const CORES = { osso: "#5ed0ff", escolhido: "#ff9d3c", fundo: "#14181f" };

/**
 * O osso escolhido, com o feitio de um nó da cena: as setas da vista mexem nele como num nó qualquer.
 * As posições e as rotações são as do osso dentro do pai dele.
 */
class OssoEscolhido {
  /** @param {EditorDePoses} editor @param {number} no */
  constructor(editor, no) {
    /** @type {EditorDePoses} */
    this.editor = editor;
    /** @type {number} */
    this.no = no;
    /** @type {boolean} */
    this.eOsso = true;
    /** @type {string} */
    this._id = "osso";
  }
  get matriz() {
    return this.editor.matrizDo(this.no);
  }
  get mundo() {
    return [...this.matriz.subarray(12, 15)];
  }
  get _pai3() {
    const { pai } = this.editor.nos[this.no];
    return { matriz: pai < 0 ? this.editor.dono.matriz : this.editor.matrizDo(pai) };
  }
  get pos() {
    return this.editor.valor("t");
  }
  /** @param {number[]} valor */
  set pos(valor) {
    this._porSeMudou("t", valor);
  }
  get rot() {
    return grausDeQuat(this.editor.valor("r"));
  }
  /** @param {number[]} graus */
  set rot(graus) {
    this.editor.por("r", quatDeGraus(graus));
  }
  get escala() {
    return this.editor.valor("s");
  }
  /** @param {number[]} valor */
  set escala(valor) {
    this._porSeMudou("s", valor);
  }
  /** Rodar um osso não lhe pode criar chaves de posição. @param {"t" | "s"} alvo @param {number[]} valor */
  _porSeMudou(alvo, valor) {
    const antes = this.editor.valor(alvo);
    if (valor.some((numero, i) => Math.abs(numero - antes[i]) > 2e-4)) this.editor.por(alvo, valor);
  }
}

export class EditorDePoses {
  /** @type {object | null} O nó Modelo. null: não se está a editar. */
  dono = null;
  /** @type {OssoEscolhido | null} */
  osso = null;
  /** @type {import("./poses-editar.js").Clip} */
  clip = { duracao: 0, canais: [] };
  /** @type {import("./poses-editar.js").Clip[]} O clip depois de cada mudança. */
  _passos = [];
  /** @type {number} */
  _passo = 0;
  /** @type {import("./poses-editar.js").Clip | null} O clip quando se carregou nas setas. */
  _antes = null;
  /** @type {number} */
  tempo = 0;
  /** @type {boolean} */
  toca = false;
  /** @type {number} Segundos para cada lado que acompanham uma mudança. */
  alcance = 0;
  /** @type {{ no: number, alvo: "t" | "r", valor: number[] }[] | null} A pose copiada. */
  _copia = null;
  /** @type {Map<string, import("./poses-editar.js").Clip[]>} O que ficou por gravar, por ficheiro e animação. */
  _rascunhos = new Map();
  /** @type {string} */
  _chave = "";
  /** @type {number} O nó Modelo. */
  _id = 0;
  /** @type {number[]} Os que se podem escolher. Sem esqueleto, as peças. */
  ossos = [];
  /** @type {{ no: number, x: number, y: number }[]} Onde estão os ossos no ecrã. */
  _pontos = [];
  /** @type {boolean} Há algo novo para dizer ao painel. */
  _dizer = false;

  /**
   * @param {object} saber
   * @param {(id: number) => object | undefined} saber.obter
   * @param {(no: object) => void} saber.refazerModelo
   * @param {(gltf: object) => string[]} saber.ossosDe
   * @param {(a: Float32Array, b: Float32Array, c: Float32Array) => Float32Array} saber.multiplicar
   * @param {(estado: object | null) => void} saber.avisar
   */
  constructor(saber) {
    /** @type {object} */
    this.saber = saber;
  }

  get modelo() {
    return this.dono?.modelo ?? null;
  }
  get nos() {
    return this.modelo.gltf.nos;
  }
  get aberto() {
    return !!this.modelo;
  }

  /**
   * Começa a editar uma animação de um Modelo.
   * @param {number} id
   * @param {string | null} nome null: uma animação nova, vazia.
   * @param {number} duracao A da nova.
   */
  abrir(id, nome, duracao) {
    this.fechar(true);
    const dono = this.saber.obter(id);
    if (!dono?.modelo) throw new Error("o modelo não está na cena");
    const { animacoes, nos } = dono.modelo.gltf;
    if (nome !== null && !animacoes[nome]) throw new Error(`o modelo não tem a animação «${nome}»`);
    this.dono = dono;
    this._id = id;
    this.clip = nome === null ? { duracao, canais: [] } : animacoes[nome];
    this.alcance = eGravacao(this.clip) ? ALCANCE_DE_GRAVACAO : 0;
    this._chave = `${dono.ficheiro}|${nome}`;
    this._passos = this._rascunhos.get(this._chave) ?? [this.clip];
    this._rascunhos.delete(this._chave);
    this._passo = this._passos.length - 1;
    this.clip = this._passos[this._passo];
    this.tempo = 0;
    this.toca = false;
    const nomes = new Set(this.saber.ossosDe(dono.modelo.gltf));
    this.ossos = nos.flatMap((no, i) => ((nomes.size ? nomes.has(no.nome) : no.nome) ? [i] : []));
    this.escolher(null);
    this._mostrar();
    return this.estado();
  }
  /** @param {boolean} [guardar] O que está por gravar espera pela próxima vez que se abra esta animação. */
  fechar(guardar = false) {
    if (!this.dono) return;
    const { dono } = this;
    if (guardar && this._passo > 0)
      this._rascunhos.set(this._chave, this._passos.slice(0, this._passo + 1));
    this.dono = null;
    this.osso = null;
    this._pontos = [];
    if (dono.modelo) this.saber.refazerModelo(dono);
  }

  /** O que o painel mostra. */
  estado() {
    const no = this.osso?.no ?? null;
    return {
      duracao: this.clip.duracao,
      tempo: this.tempo,
      toca: this.toca,
      alcance: this.alcance === Infinity ? null : this.alcance,
      ossos: this.ossos.map((qual) => ({
        no: qual,
        nome: this.nos[qual].nome,
        pai: this.nos[qual].pai,
      })),
      osso: no,
      graus: no === null ? null : this._grausDoRepouso(no).map((grau) => +grau.toFixed(1) || 0),
      pos: no === null ? null : this.valor("t").map((metro) => +metro.toFixed(4) || 0),
      chaves: no === null ? [] : chavesDe(this.clip, no),
      mexidos: [...new Set(this.clip.canais.map((canal) => canal.no))],
      desfaz: this._passo > 0,
      refaz: this._passo < this._passos.length - 1,
      mudou: this._passos[this._passo] !== this._passos[0],
      temCopia: !!this._copia,
    };
  }
  /** Quanto o osso está rodado em relação ao repouso. @param {number} no */
  _grausDoRepouso(no) {
    const { r: repouso } = this.nos[no];
    return grausDeQuat(vezes(inverso(repouso), this.valor("r")));
  }

  /** @param {"t" | "r" | "s"} alvo @returns {number[]} O do osso escolhido, agora. */
  valor(alvo) {
    return valorDoOsso(this.clip, this.nos, this.osso.no, alvo, this.tempo);
  }

  _mostrar() {
    const { modelo } = this;
    if (modelo.gltf.animacoes[NOME] !== this.clip) modelo.juntarAnimacao(NOME, this.clip);
    modelo.camadas.clear();
    modelo.pose(NOME, this.tempo, { ciclo: false });
    this._dizer = true;
  }

  /** Muda o osso escolhido, sem o guardar como um passo. @param {"t" | "r" | "s"} alvo @param {number[]} valor */
  por(alvo, valor) {
    const { no } = this.osso;
    const { [alvo]: repouso } = this.nos[no];
    this.clip = porChave(this._antes ?? this.clip, {
      no,
      alvo,
      tempo: this.tempo,
      valor,
      repouso: Array.from(repouso),
      alcance: this.alcance,
    });
    this._mostrar();
  }
  /** O clip de agora passa a ser um passo que se pode desfazer. */
  guardarPasso() {
    if (this.clip === this._passos[this._passo]) return;
    this._passos = [...this._passos.slice(0, this._passo + 1), this.clip].slice(-PASSOS_GUARDADOS);
    this._passo = this._passos.length - 1;
    this._dizer = true;
  }
  /** @param {number} quanto -1: desfazer. 1: refazer. */
  andarNosPassos(quanto) {
    const passo = this._passo + quanto;
    if (!this._passos[passo]) return this.estado();
    this._passo = passo;
    this.clip = this._passos[passo];
    this.tempo = Math.min(this.tempo, this.clip.duracao);
    this._mostrar();
    return this.estado();
  }

  // ---------- as setas da vista ----------
  /** Carregou-se nas setas: cada movimento do rato conta a partir daqui. */
  comecarArrasto() {
    this.toca = false;
    this._antes = this.clip;
  }
  /** @param {boolean} cancelar */
  acabarArrasto(cancelar) {
    if (cancelar && this._antes) this.clip = this._antes;
    this._antes = null;
    this._mostrar();
    this.guardarPasso();
  }

  // ---------- o que o painel pede ----------
  /** @param {number | null} no */
  escolher(no) {
    this.osso = no === null ? null : new OssoEscolhido(this, no);
    this._dizer = true;
    return this.estado();
  }
  /** @param {number} tempo @param {boolean} toca */
  irPara(tempo, toca) {
    const { duracao } = this.clip;
    const certo = toca ? tempo : Math.round(tempo * POR_SEGUNDO) / POR_SEGUNDO;
    this.tempo = Math.max(0, Math.min(duracao, certo));
    if (toca && this.tempo >= duracao) this.tempo = 0;
    this.toca = toca;
    this._mostrar();
    return this.estado();
  }
  /** @param {number | null} segundos null: a animação toda. */
  porAlcance(segundos) {
    this.alcance = segundos ?? Infinity;
    return this.estado();
  }
  /** @param {number[]} graus Em relação ao repouso. */
  porGraus(graus) {
    if (this.osso) {
      this.por("r", vezes(this.nos[this.osso.no].r, quatDeGraus(graus)));
      this.guardarPasso();
    }
    return this.estado();
  }
  /** @param {number[]} pos */
  porPosicao(pos) {
    if (this.osso) {
      this.por("t", pos);
      this.guardarPasso();
    }
    return this.estado();
  }
  /** @param {import("./poses-editar.js").Clip} clip */
  _trocar(clip) {
    this.clip = clip;
    this.tempo = Math.min(this.tempo, clip.duracao);
    this._mostrar();
    this.guardarPasso();
    return this.estado();
  }
  /** Fixa o osso como está, neste instante. */
  porChaveAqui() {
    if (!this.osso) return this.estado();
    const era = this.alcance;
    this.alcance = 0;
    this.por("r", this.valor("r"));
    this.alcance = era;
    return this._trocar(this.clip);
  }
  tirarChaveAqui() {
    return this.osso
      ? this._trocar(tirarChaves(this.clip, this.osso.no, this.tempo))
      : this.estado();
  }
  /** @param {number} duracao */
  mudarDuracao(duracao) {
    return this._trocar(comDuracao(this.clip, duracao));
  }
  /** Guarda a pose de todos os ossos neste instante. */
  copiar() {
    const ler = (no, alvo) => ({
      no,
      alvo,
      valor: valorDoOsso(this.clip, this.nos, no, alvo, this.tempo),
    });
    const comPosicao = (no) =>
      this.clip.canais.some((canal) => canal.no === no && canal.alvo === "t");
    this._copia = this.ossos.flatMap((no) =>
      comPosicao(no) ? [ler(no, "r"), ler(no, "t")] : [ler(no, "r")],
    );
    return this.estado();
  }
  /** Põe a pose copiada neste instante. */
  colar() {
    let { clip } = this;
    for (const { no, alvo, valor } of this._copia ?? []) {
      const { [alvo]: repouso } = this.nos[no];
      const { tempo, alcance } = this;
      clip = porChave(clip, { no, alvo, tempo, valor, repouso: Array.from(repouso), alcance });
    }
    return this._trocar(clip);
  }
  /** O clip em números simples, para gravar. */
  paraGravar() {
    const canais = this.clip.canais.map(({ no, alvo, tempos, valores, modo }) => ({
      no,
      alvo,
      modo,
      tempos: Array.from(tempos),
      valores: Array.from(valores),
    }));
    return { duracao: this.clip.duracao, canais };
  }
  /** O que está agora é o que ficou no ficheiro. */
  gravado() {
    this._passos = [this.clip];
    this._passo = 0;
    this._dizer = true;
  }

  // ---------- em cada fotograma ----------
  /** @param {number} dt */
  passar(dt) {
    if (!this.dono) return;
    // o nó refez-se (mudou uma propriedade): a edição volta a pôr-se nele
    const dono = this.saber.obter(this._id);
    if (!dono) {
      this.dono = null;
      this.osso = null;
      return this.saber.avisar(null);
    }
    this.dono = dono;
    if (!dono.modelo) return;
    if (this.toca) {
      this.tempo += dt;
      if (this.tempo >= this.clip.duracao) this.tempo %= this.clip.duracao || 1;
      this._mostrar();
    } else if (dono.modelo.gltf.animacoes[NOME] !== this.clip) this._mostrar();
    if (!this._dizer) return;
    this._dizer = false;
    this.saber.avisar(this.estado());
  }

  /** Onde está um osso no mundo. @param {number} no @returns {Float32Array} */
  matrizDo(no) {
    const { modelo, dono } = this;
    if (modelo._sujo) modelo._atualizar();
    const doOsso = modelo._mundo.subarray(no * 16, no * 16 + 16);
    return this.saber.multiplicar(new Float32Array(16), dono.matriz, doOsso);
  }

  /**
   * Desenha os ossos por cima da imagem.
   * @param {CanvasRenderingContext2D} tela
   * @param {(ponto: number[]) => { x: number, y: number } | null} noEcra
   */
  desenhar(tela, noEcra) {
    if (!this.aberto) return;
    const sitios = new Map();
    for (const no of this.ossos) {
      const sitio = noEcra([...this.matrizDo(no).subarray(12, 15)]);
      if (sitio) sitios.set(no, { no, x: sitio.x, y: sitio.y });
    }
    this._pontos = [...sitios.values()];
    tela.lineWidth = 2;
    for (const [no, sitio] of sitios) {
      const pai = sitios.get(this.nos[no].pai);
      if (!pai) continue;
      tela.strokeStyle = this.osso?.no === pai.no ? CORES.escolhido : CORES.osso;
      tela.globalAlpha = 0.8;
      tela.beginPath();
      tela.moveTo(pai.x, pai.y);
      tela.lineTo(sitio.x, sitio.y);
      tela.stroke();
    }
    tela.globalAlpha = 1;
    for (const { no, x, y } of this._pontos) {
      const escolhido = this.osso?.no === no;
      tela.fillStyle = escolhido ? CORES.escolhido : CORES.osso;
      tela.strokeStyle = CORES.fundo;
      tela.lineWidth = 1.5;
      tela.beginPath();
      tela.arc(x, y, escolhido ? 6 : 4, 0, 7);
      tela.fill();
      tela.stroke();
    }
  }

  /** Carregou-se na imagem: escolhe o osso mais perto. @param {number} x @param {number} y */
  carregar(x, y) {
    let melhor = null;
    let distancia = PERTO_DO_OSSO;
    for (const ponto of this._pontos) {
      const longe = Math.hypot(ponto.x - x, ponto.y - y);
      if (longe >= distancia) continue;
      distancia = longe;
      melhor = ponto.no;
    }
    if (melhor !== null) this.escolher(melhor);
  }
}
