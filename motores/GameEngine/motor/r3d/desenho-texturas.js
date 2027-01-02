// As texturas do desenho: imagens, ruído, mapas de sombra e sondas de luz.
import { UNIDADE_SONDAS, UNIDADE_RUIDO } from "./desenho-partilhado.js";
import { textura } from "../gl/gl.js";
import { criarAcaso } from "../extras/acaso.js";
import { manterRecorte } from "./recorte.js";
import { mapaDosFios } from "./fios.js";
import { corLinear } from "../core/mat.js";
import { lerHdr } from "./hdr.js";
import { MapaDeLuz } from "./mapa-de-luz.js";

/** O que o Desenho3D sabe de texturas. */
export class DesenhoTexturas {
  _textura3d(l, a, p, dados) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + UNIDADE_SONDAS);
    gl.bindTexture(gl.TEXTURE_3D, t);
    gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA16F, l, a, p);
    gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, l, a, p, gl.RGBA, gl.FLOAT, dados);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const eixo of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R])
      gl.texParameteri(gl.TEXTURE_3D, eixo, gl.CLAMP_TO_EDGE);
    gl.activeTexture(gl.TEXTURE0);
    return t;
  }

  /**
   * Luz indireta assada pelo Light Render: await render.carregarSondas("recursos/luz.sondas.json").
   * Substitui o ambiente (céu e chão) por luz que ressalta nas paredes. forca: multiplica. null tira.
   */
  async carregarSondas(fonte, { forca = 1 } = {}) {
    let j = fonte;
    if (typeof fonte === "string") {
      const r = await fetch(fonte);
      if (!r.ok) throw new Error(`não consegui ler ${fonte} (${r.status})`);
      j = await r.json();
    }
    this.tirarSondas();
    if (!j) return;
    if (j.tipo !== "sondas") throw new Error("isto não é um ficheiro de sondas do Light Render");
    const [nx, ny, nz] = j.n;
    const largura = nx * 6;
    const max = this.gl.getParameter(this.gl.MAX_3D_TEXTURE_SIZE);
    if (largura > max || ny > max || nz > max)
      throw new Error(
        `grelha de sondas grande demais para este aparelho (máx. ${max}); assa com um --passo maior`,
      );
    const dados = new Float32Array(largura * ny * nz * 4);
    for (let s = 0; s < nx * ny * nz; s++) {
      const x = s % nx;
      const y = Math.floor(s / nx) % ny;
      const z = Math.floor(s / (nx * ny));
      for (let f = 0; f < 6; f++) {
        const o = ((z * ny + y) * largura + f * nx + x) * 4;
        for (let c = 0; c < 3; c++) dados[o + c] = j.dados[(s * 6 + f) * 3 + c];
        dados[o + 3] = 1;
      }
    }
    this._sondas = {
      t: this._textura3d(largura, ny, nz, dados),
      origem: j.origem,
      passo: j.passo,
      n: j.n,
      forca,
    };
  }

  tirarSondas() {
    if (this._sondas) this.gl.deleteTexture(this._sondas.t);
    this._sondas = null;
  }

  /**
   * Lê um .hdr para iluminar a cena: render.ambiente = { mapa: await render.carregarAmbiente("recursos/estudio.hdr") }.
   * @param {string} endereco
   * @returns {Promise<MapaDeLuz>}
   */
  async carregarAmbiente(endereco) {
    const resposta = await fetch(endereco);
    if (!resposta.ok) throw new Error(`não consegui ler ${endereco} (${resposta.status})`);
    return this.prepararAmbiente(lerHdr(await resposta.arrayBuffer()));
  }
  /**
   * O mapa de luz de uma imagem já lida: recursos.get("recursos/estudio.hdr"), ou uma feita por código.
   * @param {import("./hdr.js").ImagemDeLuz} imagem
   * @returns {MapaDeLuz} Com a mesma imagem é sempre o mesmo.
   */
  prepararAmbiente(imagem) {
    let mapa = this._mapasDeLuz.get(imagem);
    if (!mapa) this._mapasDeLuz.set(imagem, (mapa = new MapaDeLuz(this.gl, imagem)));
    mapa.preparar();
    return mapa;
  }
  /** A luz de cima e a de baixo, lineares. Com um mapa são as dele, para quem não o sabe ler (fumo, partículas). */
  _coresDoAmbiente() {
    const { mapa, intensidade = 1, ceu, chao } = this.ambiente;
    if (!mapa) return { ceu: corLinear(ceu), chao: corLinear(chao) };
    const para = (y) => mapa.luzPara([0, y, 0]).map((valor) => valor * intensidade);
    return { ceu: para(1), chao: para(-1) };
  }

  // ---------- recursos ----------

  _mapaSombra(tam) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, tam, tam);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { t, fbo, tam };
  }

  /**
   * Textura de cor a partir de uma imagem (ImageBitmap ou {width,height,data}).
   * dados: true para mapas de normais, rugosidade e máscaras (os valores não são cores e não passam por sRGB).
   * anisotropia: 2 a 16 mantém nítido o que se vê de raspão (chão, paredes compridas). O padrão é 1 (desligado).
   */
  textura(imagem, { repetir = true, filtro = "linear", dados = false, anisotropia = 1 } = {}) {
    const gl = this.gl;
    const opcoes = {
      repetir,
      filtro,
      mipmaps: filtro !== "nearest",
      formato: dados ? gl.RGBA8 : gl.SRGB8_ALPHA8,
      anisotropia,
    };
    const t = textura(gl, imagem, opcoes);
    t.imagem = imagem; // para exportar a cena (extras/exportar.js) e para a refazer, se voltar a ser precisa
    t.opcoes = opcoes;
    this._lembrar(this._todasTexturas, t);
    return t;
  }

  _lembrar(lista, x) {
    lista.add(new WeakRef(x));
    if (lista.size < (lista.limite ??= 512)) return;
    for (const r of lista) if (!r.deref()) lista.delete(r);
    lista.limite = Math.max(512, lista.size * 2);
  }

  // a textura na placa; volta a enviá-la se foi libertada e afinal ainda serve
  _naPlaca(t) {
    if (t.t === null) {
      if (!t.imagem?.width) return this.branco.t;
      const n = textura(this.gl, t.imagem, t.opcoes);
      if (t.opcoes.corte && !n.comprimida) manterRecorte(this.gl, n, t.opcoes.corte);
      t.t = n.t;
      t.largura = n.largura;
      t.altura = n.altura;
      t.comprimida = !!n.comprimida;
    }
    t.usada = true;
    return t.t;
  }

  _tirarDaPlaca(t) {
    if (!t.t) return;
    this.gl.deleteTexture(t.t);
    t.t = null;
    const fios = this._fios.get(t);
    if (fios) this._tirarDaPlaca(fios);
  }

  // um cubo de ruído que se repete, com a inclinação já calculada: uma leitura dá a mancha e a ruga, e de longe alisa sozinho
  _criarRuido() {
    if (this._ruido) return;
    const n = 32;
    const sorte = criarAcaso("grao");
    const v = new Float32Array(n * n * n);
    const curva = (t) => t * t * (3 - 2 * t);
    for (const [lado, forca] of [
      [8, 0.65],
      [16, 0.35],
    ]) {
      const g = Float32Array.from({ length: lado ** 3 }, () => sorte.n());
      const passo = lado / n;
      const em = (x, y, z) => g[((z % lado) * lado + (y % lado)) * lado + (x % lado)];
      for (let z = 0, i = 0; z < n; z++)
        for (let y = 0; y < n; y++)
          for (let x = 0; x < n; x++, i++) {
            const X = x * passo;
            const Y = y * passo;
            const Z = z * passo;
            const a = X | 0;
            const b = Y | 0;
            const c = Z | 0;
            const u = curva(X - a);
            const w = curva(Y - b);
            const t = curva(Z - c);
            const m = (p, q, k) => p + (q - p) * k;
            const plano = (k) =>
              m(m(em(a, b, k), em(a + 1, b, k), u), m(em(a, b + 1, k), em(a + 1, b + 1, k), u), w);
            v[i] += m(plano(c), plano(c + 1), t) * forca;
          }
    }
    const d = new Uint8Array(n * n * n * 4);
    const le = (x, y, z) => v[(((z + n) % n) * n + ((y + n) % n)) * n + ((x + n) % n)];
    const byte = (x) => Math.max(0, Math.min(255, Math.round(x * 255)));
    for (let z = 0, i = 0; z < n; z++)
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++, i += 4) {
          d[i] = byte(0.5 + (le(x + 1, y, z) - le(x - 1, y, z)) * 1.5);
          d[i + 1] = byte(0.5 + (le(x, y + 1, z) - le(x, y - 1, z)) * 1.5);
          d[i + 2] = byte(0.5 + (le(x, y, z + 1) - le(x, y, z - 1)) * 1.5);
          d[i + 3] = byte(0.5 + (le(x, y, z) - 0.5) * 1.6);
        }
    const gl = this.gl;
    const t = (this._ruido = gl.createTexture());
    gl.activeTexture(gl.TEXTURE0 + UNIDADE_RUIDO);
    gl.bindTexture(gl.TEXTURE_3D, t);
    gl.texStorage3D(gl.TEXTURE_3D, 6, gl.RGBA8, n, n, n);
    gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, n, n, n, gl.RGBA, gl.UNSIGNED_BYTE, d);
    gl.generateMipmap(gl.TEXTURE_3D);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.activeTexture(gl.TEXTURE0);
  }

  /**
   * A textura de uma imagem. Cada anisotropia tem a sua: dois modelos com a mesma imagem não se estragam um ao outro.
   * @param {object} imagem
   * @param {boolean} [dados]
   * @param {number} [anisotropia]
   */
  _texturaDe(imagem, dados = false, anisotropia = 1) {
    let cache = dados ? this._dadosGpu : this._texturasGpu;
    if (anisotropia > 1) {
      const qual = (dados ? "dados" : "cor") + anisotropia;
      cache = this._nitidasGpu.get(qual);
      if (!cache) this._nitidasGpu.set(qual, (cache = new WeakMap()));
    }
    let t = cache.get(imagem);
    if (!t) cache.set(imagem, (t = this.textura(imagem, { dados, anisotropia })));
    return t;
  }
  // as caches onde a textura de uma imagem pode estar
  _cachesDeImagens() {
    return [this._texturasGpu, this._dadosGpu, ...this._nitidasGpu.values()];
  }

  /**
   * A textura de um recorte suave: ao longe cobre o mesmo que ao perto. É à parte, porque a mesma imagem pode
   * estar noutro material sem isto.
   * @param {object} imagem
   * @param {number} corte
   * @param {number} [anisotropia]
   */
  _texturaRecortada(imagem, corte, anisotropia = 8) {
    let porCorte = this._recortadas.get(imagem);
    if (!porCorte) this._recortadas.set(imagem, (porCorte = new Map()));
    const qual = `${corte} ${anisotropia}`;
    let t = porCorte.get(qual);
    if (!t) {
      porCorte.set(qual, (t = this.textura(imagem, { anisotropia })));
      if (!t.comprimida) {
        t.opcoes.corte = corte;
        manterRecorte(this.gl, t, corte);
      }
    }
    return t;
  }

  /**
   * O mapa dos fios de uma textura de cabelo. Faz-se uma vez; pintar o cabelo de outra cor não o muda.
   * @param {object} t A textura, já com os níveis.
   * @returns {object | null} null: não vem de uma imagem, e não há fios para procurar.
   */
  _mapaDosFios(t) {
    if (!this._fios.has(t)) {
      if (!t.imagem?.width || t.comprimida) return null;
      this._naPlaca(t);
      this._fios.set(t, this.textura(mapaDosFios(this.gl, t), { dados: true }));
    }
    return this._fios.get(t);
  }

  /**
   * Volta a enviar uma imagem ou canvas que mudou (roupa pintada de outra cor, um ecrã dentro do jogo).
   * Todos os materiais que a usam mudam. O tamanho tem de ser o mesmo.
   */
  atualizarTextura(imagem) {
    // a mesma imagem pode lá estar mais do que uma vez, com anisotropias diferentes ou recortada
    const deCor = [...this._nitidasGpu].filter(([qual]) => qual.startsWith("cor"));
    const todas = [this._texturasGpu, ...deCor.map(([, cache]) => cache)];
    const recortadas = this._recortadas.get(imagem)?.values() ?? [];
    const naPlaca = [...todas.map((cache) => cache.get(imagem)), ...recortadas].filter((t) => t?.t);
    for (const t of naPlaca) this._reenviar(imagem, t);
    return naPlaca.length > 0; // false: ainda não foi usada (ou já foi libertada). Vai certa quando for
  }
  _reenviar(imagem, t) {
    if (imagem.width !== t.largura || imagem.height !== t.altura)
      throw new Error("atualizarTextura: a imagem mudou de tamanho");
    this._sombraAntes.mapa = null; // pode ser um recorte que faz sombra
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t.t);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      t.largura,
      t.altura,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      ArrayBuffer.isView(imagem.data) ? imagem.data : imagem,
    );
    if (t.largura > 1 || t.altura > 1) gl.generateMipmap(gl.TEXTURE_2D);
    if (t.opcoes.corte) manterRecorte(gl, t, t.opcoes.corte);
  }

  /** Apaga da placa gráfica a textura de uma imagem (ou o que render.textura() devolveu) que já não vais usar. */
  libertarTextura(imagem) {
    if (imagem?.t !== undefined) return this._tirarDaPlaca(imagem);
    for (const t of this._recortadas.get(imagem)?.values() ?? []) this._tirarDaPlaca(t);
    this._recortadas.delete(imagem);
    for (const cache of this._cachesDeImagens()) {
      const t = cache.get(imagem);
      if (t) {
        this._tirarDaPlaca(t);
        cache.delete(imagem);
      }
    }
  }
}
