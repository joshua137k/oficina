// A qualidade do desenho: os níveis, os ajustes do jogador, o modo «auto» e os modos do editor.
import { DesenhoMalhas } from "./desenho-malhas.js";
import { NIVEIS, ORDEM_NIVEIS, MODOS, ESCALAS } from "./desenho-partilhado.js";

/** Multiplicadores de distância do LOD que o modo «auto» experimenta quando o processador atrasa. */
const DETALHES_AUTO = [1, 0.75, 0.55, 0.35];

/**
 * O nível mais alto a que o modo «auto» pode chegar, em ORDEM_NIVEIS. Num ecrã de toque é o «normal»: a «alta» traz
 * oclusão, halo e luz rebatida, que se pagam por píxel, e um telemóvel não aguenta isso muito tempo.
 * @returns {number}
 */
const tetoDoAuto = () =>
  ORDEM_NIVEIS.indexOf(globalThis.matchMedia?.("(pointer: coarse)").matches ? "normal" : "alta");

/** O que o Desenho3D sabe de qualidade. */
export class DesenhoQualidade extends DesenhoMalhas {
  // ---------- qualidade ----------

  /** "baixa" | "normal" | "alta" | "ultra" (ou "raytrace") | "auto". Ler devolve o nível em uso. */
  get qualidade() {
    return this._nivel;
  }
  set qualidade(v) {
    if (v === "raytrace") v = "ultra";
    if (v === "auto") {
      this._auto = {
        soma: 0,
        n: 0,
        bons: 0,
        teto: tetoDoAuto(),
        escala: 0,
        tetoEscala: 0,
        detalhe: 0,
        tetoDetalhe: 0,
      };
      v = "normal";
    } else this._auto = null;
    this.escalaAuto = 1;
    this._detalheAuto = 1;
    if (!NIVEIS[v])
      throw new Error(
        `qualidade "${v}" não existe. Há: ${ORDEM_NIVEIS.join(", ")}, raytrace, auto`,
      );
    this._aplicarNivel(v);
  }
  /**
   * Maneira simples de desenhar, para ferramentas (é o que o editor usa): null é a do jogo.
   * "textura": texturas e código dos materiais, com uma luz de trabalho. "solido": cor lisa, também nos materiais com código próprio.
   * "arame": só as arestas. Nenhuma tem sombras, névoa, luzes da cena, espelho de água nem acabamento.
   */
  get modo() {
    return this._modo;
  }
  set modo(v) {
    v ||= null;
    if (v && !Object.hasOwn(MODOS, v))
      throw new Error(`modo "${v}" não existe. Há: ${Object.keys(MODOS).join(", ")}, ou null`);
    if (v === this._modo) return;
    this._modo = v;
    this._sombraAntes.mapa = null; // o mapa do sol ficou para trás: refaz-se
    if (v !== "arame")
      for (const m of this._comArestas ?? []) {
        this.gl.deleteBuffer(m.arestas.b);
        m.arestas = null;
      }
    if (v !== "arame") this._comArestas = null;
  }
  /** As três arestas de cada triângulo, para desenhar com linhas. */
  _arestasDe(m) {
    const gl = this.gl;
    const i = m.geo.indices;
    const n = m.n;
    if (m.arestas && !m.geo.viva) return m.arestas;
    const d = m.tipo === gl.UNSIGNED_SHORT ? new Uint16Array(n * 2) : new Uint32Array(n * 2);
    for (let k = 0, o = 0; k < n; k += 3) {
      const a = i[k];
      const b = i[k + 1];
      const c = i[k + 2];
      d[o++] = a;
      d[o++] = b;
      d[o++] = b;
      d[o++] = c;
      d[o++] = c;
      d[o++] = a;
    }
    m.arestas ??= { b: gl.createBuffer(), n: 0 };
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.arestas.b);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, d, m.geo.viva ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    m.arestas.n = d.length;
    (this._comArestas ??= new Set()).add(m);
    return m.arestas;
  }
  /** O que o jogador escolheu no menu, ou null. Ganha sempre à qualidade que a cena pede. null volta à da cena. */
  get qualidadeDoJogador() {
    return this._doJogador ?? null;
  }
  set qualidadeDoJogador(v) {
    const pedida = v || this._daCena;
    if (pedida) this.qualidade = pedida; // valida antes de guardar
    this._doJogador = v || null;
  }
  /** A qualidade que uma cena pede (nó Ambiente). Só vale se o jogador não escolheu outra. */
  qualidadeDaCena(v) {
    this._daCena = v;
    if (!this._doJogador) this.qualidade = v;
  }
  /** true se o jogador escolheu "auto". */
  get qualidadeAutomatica() {
    return !!this._auto;
  }

  /**
   * Afinações do jogador por cima da qualidade. Só conta o que lá puseres; {} volta ao nível puro.
   * sombras: tamanho do mapa do sol (1024 a 8192) | oclusao, halo, reflexos, vinheta: true/false | detalhe: multiplica as distâncias do LOD.
   */
  get ajustes() {
    return this._ajustes;
  }
  set ajustes(v) {
    this._ajustes = { ...(v || {}) };
    this._aplicarNivel(this._nivel);
  }

  /** Opções efetivas do nível atual com os ajustes do jogador por cima. */
  get opcoesNivel() {
    return this._opcoesNivel();
  }

  // o nível em uso com as afinações do jogador por cima
  _opcoesNivel(nome = this._nivel) {
    if (nome === this._nivel && this._opcoes) return this._opcoes;
    const n = NIVEIS[nome];
    const a = this._ajustes;
    const o = { ...n };
    if (a.sombras) {
      o.sol = a.sombras;
      o.foco = Math.min(2048, Math.max(512, a.sombras / 2));
      if (a.sombras >= 2048) o.amostras = Math.max(o.amostras, 12);
    }
    for (const k of ["oclusao", "sombraContacto", "halo", "reflexos", "raios", "espelho"])
      if (a[k] !== undefined) o[k] = !!a[k];
    for (const k of ["detalhe", "minPixeis", "ervaDistancia", "ervaDensidade", "alcanceSombra", "areaSombra"])
      if (Number.isFinite(a[k])) o[k] = a[k];
    // estes efeitos precisam do acabamento em HDR
    if (a.oclusao || a.halo || a.reflexos || a.raios) o.hdr = o.ggx = true;
    return o;
  }

  _aplicarNivel(v) {
    this._opcoes = null;
    const gl = this.gl;
    const n = this._opcoesNivel(v);
    const trocar = (m, tam) => {
      if (m.tam === tam) return m;
      gl.deleteFramebuffer(m.fbo);
      gl.deleteTexture(m.t);
      return this._mapaSombra(tam);
    };
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this._mapaSol = trocar(this._mapaSol, Math.min(n.sol, max));
    if (this._mapaSolFixo && this._mapaSolFixo.tam !== this._mapaSol.tam) {
      gl.deleteFramebuffer(this._mapaSolFixo.fbo);
      gl.deleteTexture(this._mapaSolFixo.t);
      this._mapaSolFixo = null;
    }
    this._mapaFocos = this._mapaFocos.map((m) => trocar(m, Math.min(n.foco * 2, max)));
    if (this._mapaLonge.tam > 1) this._mapaLonge = trocar(this._mapaLonge, 1);
    this._sombraLongeVelha = true;
    this._nivel = v;
    this._opcoes = n;
  }

  /**
   * Decide se o atraso atual vem sobretudo do processador (CPU) ou da placa gráfica (GPU).
   * @param {number} alvoFps
   * @returns {boolean}
   */
  _atrasoDeCpu(alvoFps) {
    const orcamento = 1000 / alvoFps;
    const msCpu = this._jogo?.estatisticas?.msCpu ?? 0;
    const msGpu = this.estatisticas?.msGpu;
    if (Number.isFinite(msGpu) && msGpu > 0) {
      return msCpu > msGpu * 1.15 && msCpu > orcamento * 0.6;
    }
    return msCpu > orcamento * 0.72;
  }

  /**
   * Alivia a carga quando o jogo cai abaixo do limite de fotogramas escolhido.
   * @param {object} a Estado do modo automático.
   * @param {number} i Índice do nível atual em ORDEM_NIVEIS.
   * @param {boolean} cpuLenta
   */
  _aliviarAuto(a, i, cpuLenta) {
    a.bons = 0;
    if (cpuLenta && a.detalhe < DETALHES_AUTO.length - 1) {
      a.detalhe++;
      a.tetoDetalhe = a.detalhe;
      this._detalheAuto = DETALHES_AUTO[a.detalhe];
      return;
    }
    if (i > 0) {
      a.teto = i - 1;
      this._aplicarNivel(ORDEM_NIVEIS[i - 1]);
    } else if (a.escala < ESCALAS.length - 1) {
      a.tetoEscala = ++a.escala;
      this.escalaAuto = ESCALAS[a.escala];
    }
  }

  // sobe ou desce de nível pela média dos fotogramas face ao limite escolhido, distinguindo CPU e GPU
  _ajustarSozinho(dt) {
    const a = this._auto;
    if (!a || dt <= 0 || dt > 0.25) return;
    a.soma += dt;
    a.n++;
    if (a.soma < 2) return;
    const media = a.soma / a.n;
    const i = ORDEM_NIVEIS.indexOf(this._nivel);
    a.soma = 0;
    a.n = 0;
    const limite = this._jogo?.limiteFps;
    // acima de 60 não se baixa a qualidade: o ecrã pode nem dar mais, e isso não é um atraso
    const alvoFps = limite > 0 ? Math.min(limite, 60) : 60;
    const lento = media > 1 / (alvoFps * 0.85);
    const bom = media < 1 / (alvoFps * 0.95);
    if (lento) {
      this._aliviarAuto(a, i, this._atrasoDeCpu(alvoFps));
      return;
    }
    if (!bom) {
      a.bons = 0;
      return;
    }
    if (++a.bons < 3) return;
    a.bons = 0;
    if (a.escala > a.tetoEscala) {
      this.escalaAuto = ESCALAS[--a.escala];
    } else if (a.detalhe > a.tetoDetalhe) {
      this._detalheAuto = DETALHES_AUTO[--a.detalhe];
    } else if (i < a.teto) {
      this._aplicarNivel(ORDEM_NIVEIS[i + 1]);
    }
  }
}
