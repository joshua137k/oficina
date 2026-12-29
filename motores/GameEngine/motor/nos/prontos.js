// Nós prontos: temporizador (Timer) e área de deteção (Area2D / Area3D).
import { No } from "./no.js";
import { Sinal } from "./sinal.js";

/**
 * const t = this.juntar(new Temporizador("disparo", { espera: 0.5 }));
 * this.ligar(t.fim, () => this.disparar());
 * umaVez: true para disparar só uma vez. auto: false para só começar com t.comecar().
 */
export class Temporizador extends No {
  static exportar = ["espera", "umaVez", "auto"];
  constructor(nome = "temporizador", propriedades = null) {
    super(nome);
    this.espera = 1;
    this.umaVez = false;
    this.auto = true;
    this.fim = new Sinal("fim");
    this.resta = 0;
    if (propriedades) Object.assign(this, propriedades);
  }
  pronto() {
    if (this.auto) this.comecar();
  }
  comecar(segundos = this.espera) {
    this.resta = Math.max(1e-6, segundos);
    return this;
  }
  parar() {
    this.resta = 0;
    return this;
  }
  get parado() {
    return this.resta <= 0;
  }
  atualizar(dt) {
    if (this.resta <= 0) return;
    this.resta -= dt;
    if (this.resta > 1e-9) return;
    this.resta = this.umaVez ? 0 : this.resta + this.espera;
    this.fim.emitir(this);
  }
}

/**
 * Zona que avisa quando outra área entra ou sai, sem precisar da física. Serve em 2D e 3D.
 *   const a = jogador.juntar(new Area("corpo", { raio: 0.5, camada: 1, mascara: 0 }));
 *   const m = moeda.juntar(new Area("zona", { raio: 0.4, camada: 2, mascara: 1 }));
 *   moeda.ligar(m.areaEntrou, (outra) => outra.pai ...);
 * camada: onde a área está. mascara: o que ela deteta (0 = não deteta nada).
 * Posição: a da área (x, y, z) somada à do pai. Forma: raio, ou tamanho [l, a, p] (caixa).
 */
export class Area extends No {
  static exportar = ["x", "y", "z", "raio", "tamanho", "camada", "mascara"];
  constructor(nome = "area", propriedades = null) {
    super(nome);
    this.eArea = true;
    this.x = 0;
    this.y = 0;
    this.z = 0;
    this.raio = 0.5;
    this.tamanho = null;
    this.camada = 1;
    this.mascara = 1;
    this.areaEntrou = new Sinal("areaEntrou");
    this.areaSaiu = new Sinal("areaSaiu");
    this._dentro = new Set();
    if (propriedades) Object.assign(this, propriedades);
  }
  get mundoX() {
    return this.x + (this.pai?.x ?? 0);
  }
  get mundoY() {
    return this.y + (this.pai?.y ?? 0);
  }
  get mundoZ() {
    return this.z + (this.pai?.z ?? 0);
  }
  /** Áreas que estão dentro desta agora. */
  get dentro() {
    return [...this._dentro];
  }

  toca(o) {
    const dx = o.mundoX - this.mundoX;
    const dy = o.mundoY - this.mundoY;
    const dz = o.mundoZ - this.mundoZ;
    if (!this.tamanho && !o.tamanho) {
      const r = this.raio + o.raio;
      return dx * dx + dy * dy + dz * dz <= r * r;
    }
    if (this.tamanho && o.tamanho) {
      return (
        Math.abs(dx) <= (this.tamanho[0] + o.tamanho[0]) / 2 &&
        Math.abs(dy) <= (this.tamanho[1] + o.tamanho[1]) / 2 &&
        Math.abs(dz) <= ((this.tamanho[2] ?? 1) + (o.tamanho[2] ?? 1)) / 2
      );
    }
    const caixa = this.tamanho ? this : o;
    const bola = this.tamanho ? o : this;
    const s = this.tamanho ? 1 : -1;
    // ponto da caixa mais perto do centro da bola
    const perto = (d, meio) => Math.max(0, Math.abs(d * s) - meio);
    const px = perto(dx, caixa.tamanho[0] / 2);
    const py = perto(dy, caixa.tamanho[1] / 2);
    const pz = perto(dz, (caixa.tamanho[2] ?? 1) / 2);
    return px * px + py * py + pz * pz <= bola.raio * bola.raio;
  }
}
