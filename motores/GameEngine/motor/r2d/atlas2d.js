// Atlas automático 2D: empacota várias imagens pequenas numa única textura WebGL2 (até 2048×2048)
// com margem extrudida de 1 px (sem sangrar bordas), reduzindo chamadas de desenho no Desenho2D.

const TAMANHO_ATLAS = 2048;
const MAX_ITEM = 512;
const MARGEM = 1;

export class Atlas2D {
  /**
   * @param {WebGL2RenderingContext} gl
   * @param {WebGLTexture} normalPlana Textura de normal plana (1×1 RGB 0.5,0.5,1) partilhada.
   * @param {"linear" | "nearest"} [filtro]
   */
  constructor(gl, normalPlana, filtro = "linear") {
    this.gl = gl;
    this.n = normalPlana;
    this.filtro = filtro;
    this.tamanho = Math.min(TAMANHO_ATLAS, gl.getParameter(gl.MAX_TEXTURE_SIZE) || TAMANHO_ATLAS);
    this.t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.t);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      this.tamanho,
      this.tamanho,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
    const f = filtro === "nearest" ? gl.NEAREST : gl.LINEAR;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this._x = 0;
    this._y = 0;
    this._linhaH = 0;
    this._mapa = new WeakMap();
    this._canvas = null;
    this._ctx = null;
    this.quantos = 0;
  }

  /** Diz se esta imagem cabe e pode ser empacotada no atlas. */
  cabe(imagem) {
    const w = imagem?.naturalWidth || imagem?.width || 0;
    const h = imagem?.naturalHeight || imagem?.height || 0;
    return w > 0 && h > 0 && w <= MAX_ITEM && h <= MAX_ITEM;
  }

  /**
   * Empacota uma imagem (ou devolve a entrada já existente). Devolve null se o atlas estiver cheio.
   * @param {HTMLImageElement | HTMLCanvasElement | ImageBitmap} imagem
   */
  juntar(imagem) {
    if (!this.cabe(imagem)) return null;
    const ja = this._mapa.get(imagem);
    if (ja) return ja;

    const w = imagem.naturalWidth || imagem.width;
    const h = imagem.naturalHeight || imagem.height;
    const bw = w + MARGEM * 2;
    const bh = h + MARGEM * 2;

    if (this._x + bw > this.tamanho) {
      this._x = 0;
      this._y += this._linhaH;
      this._linhaH = 0;
    }
    if (this._y + bh > this.tamanho) return null;

    const px = this._x;
    const py = this._y;
    this._x += bw;
    if (bh > this._linhaH) this._linhaH = bh;

    // Desenha num pequeno canvas com borda de 1 px extrudida para evitar bleed no filtro linear
    if (!this._canvas && typeof document !== "undefined") {
      this._canvas = document.createElement("canvas");
      this._ctx = this._canvas.getContext("2d");
    }
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    if (this._canvas && this._ctx) {
      if (this._canvas.width < bw) this._canvas.width = bw;
      if (this._canvas.height < bh) this._canvas.height = bh;
      const c = this._ctx;
      c.clearRect(0, 0, bw, bh);
      // centro
      c.drawImage(imagem, MARGEM, MARGEM, w, h);
      // extrusão 1 px das 4 bordas
      c.drawImage(imagem, 0, 0, w, 1, MARGEM, 0, w, 1);
      c.drawImage(imagem, 0, h - 1, w, 1, MARGEM, MARGEM + h, w, 1);
      c.drawImage(imagem, 0, 0, 1, h, 0, MARGEM, 1, h);
      c.drawImage(imagem, w - 1, 0, 1, h, MARGEM + w, MARGEM, 1, h);
      const imgData = c.getImageData(0, 0, bw, bh);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, px, py, bw, bh, gl.RGBA, gl.UNSIGNED_BYTE, imgData);
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, px + MARGEM, py + MARGEM, gl.RGBA, gl.UNSIGNED_BYTE, imagem);
    }
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

    const inv = 1 / this.tamanho;
    const entrada = {
      t: this.t,
      n: this.n,
      largura: w,
      altura: h,
      _atlasUv: [
        (px + MARGEM) * inv,
        (py + MARGEM) * inv,
        (px + MARGEM + w) * inv,
        (py + MARGEM + h) * inv,
      ],
    };
    this._mapa.set(imagem, entrada);
    this.quantos++;
    return entrada;
  }

  apagar() {
    this.gl.deleteTexture(this.t);
  }
}
