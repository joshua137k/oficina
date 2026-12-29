// Raio: o nó RayCast3D da cena. Verifica o que está à frente na física e emite entrou/saiu.
import { No3D, P } from "./no3d.js";

export class Raio extends No3D {
  static descricao =
    "Um raio da física a partir do nó (como o RayCast3D do Godot). Consulta colide, ponto, normal, distancia e no.";
  static props = {
    direcao: P.vetor([0, 0, -1], {
      grupo: "Raio",
      passo: 0.1,
      rotulo: "Direção local",
      dica: "No espaço do nó. [0, 0, -1] é para a frente.",
    }),
    comprimento: P.numero(10, {
      grupo: "Raio",
      min: 0.01,
      max: 1000,
      passo: 0.1,
      unidade: "m",
    }),
    ligado: P.sim(true, { grupo: "Raio" }),
    ignorarPai: P.sim(true, {
      grupo: "Raio",
      rotulo: "Ignorar o pai",
      dica: "Não acerta no corpo físico do nó pai.",
    }),
  };
  static sinais = ["entrou", "saiu"];

  construir() {
    this._acerto = null;
    this._ultimoNo = null;
  }

  /** @returns {boolean} */
  get colide() {
    return !!this._acerto;
  }
  /** @returns {number} */
  get distancia() {
    return this._acerto?.distancia ?? this.comprimento;
  }
  /** @returns {[number, number, number] | null} */
  get ponto() {
    return this._acerto?.ponto ?? null;
  }
  /** @returns {[number, number, number] | null} */
  get normal() {
    return this._acerto?.normal ?? null;
  }
  /** @returns {object | null} */
  get corpo() {
    return this._acerto?.corpo ?? null;
  }
  /** @returns {object | null} */
  get no() {
    return this._acerto?.corpo?.dados ?? null;
  }

  /** Lança o raio agora mesmo (útil depois de mover o nó no mesmo passo). */
  atualizarAgora() {
    const fisica = this.jogo?.fisica;
    if (!fisica || !this.ligado) {
      this._acerto = null;
      this._notificar(null);
      return null;
    }
    const m = this.matriz;
    const origem = [m[12], m[13], m[14]];
    const [dx, dy, dz] = this.direcao;
    const dir = [
      m[0] * dx + m[4] * dy + m[8] * dz,
      m[1] * dx + m[5] * dy + m[9] * dz,
      m[2] * dx + m[6] * dy + m[10] * dz,
    ];
    const ignorar = this.ignorarPai ? (this.pai?.corpo ?? null) : null;
    this._acerto = fisica.raio(origem, dir, this.comprimento, ignorar);
    this._notificar(this.no);
    return this._acerto;
  }

  _notificar(atual) {
    if (atual === this._ultimoNo) return;
    if (this._ultimoNo) this.emitir("saiu", this._ultimoNo);
    this._ultimoNo = atual;
    if (atual) this.emitir("entrou", atual);
  }

  atualizar() {
    if (!this.editor) this.atualizarAgora();
  }

  /** Desenha o raio no editor quando o nó está selecionado. */
  riscos() {
    const m = this.matriz;
    const o = [m[12], m[13], m[14]];
    const [dx, dy, dz] = this.direcao;
    const l = Math.hypot(dx, dy, dz) || 1;
    const d = [
      (m[0] * dx + m[4] * dy + m[8] * dz) / l,
      (m[1] * dx + m[5] * dy + m[9] * dz) / l,
      (m[2] * dx + m[6] * dy + m[10] * dz) / l,
    ];
    const fim = [o[0] + d[0] * this.comprimento, o[1] + d[1] * this.comprimento, o[2] + d[2] * this.comprimento];
    return [[o, fim, this.colide ? "#ff6b6b" : "#54e08a"]];
  }
}
