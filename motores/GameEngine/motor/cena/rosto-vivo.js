// RostoVivo: dá vida à cara de um Modelo (pestanejar automático e boca a mexer com a fala/volume).
import { NoCena, P } from "./no3d.js";

export class RostoVivo extends NoCena {
  static descricao =
    "Faz um Modelo pestanejar sozinho e mexer a boca conforme o volume da fala (usa shape keys / formas). Põe-no dentro do Modelo.";
  static marca = "pessoa";
  static props = {
    pestanejar: P.sim(true, { grupo: "Olhos", rotulo: "Pestanejar sozinho" }),
    formaOlhos: P.texto("blink", {
      grupo: "Olhos",
      rotulo: "Forma dos olhos",
      dica: "Nome da shape key que fecha os olhos (ex: blink, EyeBlink, piscar). Aceita várias separadas por vírgula.",
    }),
    intervaloMin: P.numero(2.2, { grupo: "Olhos", min: 0.3, max: 30, passo: 0.1, unidade: "s" }),
    intervaloMax: P.numero(5.5, { grupo: "Olhos", min: 0.5, max: 60, passo: 0.1, unidade: "s" }),
    duracaoPiscar: P.numero(0.14, { grupo: "Olhos", min: 0.04, max: 1, passo: 0.01, unidade: "s" }),
    formaBoca: P.texto("mouthOpen", {
      grupo: "Boca",
      rotulo: "Forma da boca",
      dica: "Nome da shape key que abre a boca (ex: mouthOpen, jawOpen, A).",
    }),
    forcaBoca: P.numero(1, { grupo: "Boca", min: 0, max: 2, passo: 0.05 }),
    fala: P.numero(0, {
      grupo: "Boca",
      min: 0,
      max: 1,
      passo: 0.01,
      rotulo: "Nível da fala",
      dica: "Um guião pode pôr 0..1 (ou ligar a um AnalyserNode com ligarAnalisador()).",
    }),
    ligado: P.sim(true, { grupo: "Rosto" }),
  };

  construir() {
    this._atePiscar = this._sortearIntervalo();
    this._aPiscar = -1;
    this._bocaAtual = 0;
    this._analisador = null;
    this._amostras = null;
  }

  _sortearIntervalo() {
    const a = Math.min(this.intervaloMin, this.intervaloMax);
    const b = Math.max(this.intervaloMin, this.intervaloMax);
    return a + Math.random() * (b - a);
  }

  _nomes(texto) {
    return String(texto ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }

  _aplicarFormas(modelo, nomes, peso) {
    const disp = modelo?.formas ?? [];
    for (const n of nomes) if (disp.includes(n)) modelo.forma(n, peso);
  }

  /** Liga um AnalyserNode (Web Audio) para animar a boca automaticamente pelo som. */
  ligarAnalisador(analyser) {
    this._analisador = analyser ?? null;
    this._amostras = analyser ? new Uint8Array(analyser.fftSize || 256) : null;
    return this;
  }

  /** Força um piscar imediato. */
  piscar() {
    this._aPiscar = 0;
    return this;
  }

  _lerNivelFala() {
    if (this._analisador && this._amostras) {
      this._analisador.getByteTimeDomainData(this._amostras);
      let soma = 0;
      for (let i = 0; i < this._amostras.length; i++) {
        const v = (this._amostras[i] - 128) / 128;
        soma += v * v;
      }
      const rms = Math.sqrt(soma / this._amostras.length);
      return Math.min(1, rms * 4.5);
    }
    return Math.max(0, Math.min(1, Number(this.fala) || 0));
  }

  atualizar(dt) {
    if (this.editor || !this.ligado) return;
    const modelo = this.pai?.modelo;
    if (!modelo) return;

    // 1) Pestanejar natural
    let pesoOlho = 0;
    if (this.pestanejar) {
      if (this._aPiscar >= 0) {
        this._aPiscar += dt;
        const d = Math.max(0.04, this.duracaoPiscar);
        const k = this._aPiscar / d;
        if (k >= 1) {
          this._aPiscar = -1;
          this._atePiscar = this._sortearIntervalo();
          pesoOlho = 0;
        } else {
          // Fecha depressa, abre suavemente
          pesoOlho = Math.sin(k * Math.PI);
        }
      } else {
        this._atePiscar -= dt;
        if (this._atePiscar <= 0) this._aPiscar = 0;
      }
      this._aplicarFormas(modelo, this._nomes(this.formaOlhos), pesoOlho);
    }

    // 2) Boca suave guiada pela fala
    const alvo = this._lerNivelFala() * this.forcaBoca;
    const k = Math.min(1, dt * 18);
    this._bocaAtual += (alvo - this._bocaAtual) * k;
    this._aplicarFormas(modelo, this._nomes(this.formaBoca), this._bocaAtual);
  }
}
