// OssoComMola: movimento secundário com mola (rabo de cavalo, saia, capa, cauda, acessórios).
import { juntarRotacoes, rodarVetor, rotacaoContraria, somar, tirar } from "../core/vetores.js";
import { lugarDe, rotacaoDe } from "../r3d/ossos.js";
import { AjusteDoModelo, nomesDoTexto } from "./ajuste-do-modelo.js";
import { P } from "./no3d.js";

/** @typedef {import("../core/vetores.js").Vetor} Vetor */

const compr = (v) => Math.hypot(v[0], v[1], v[2]) || 1;
const norm = (v) => {
  const l = compr(v);
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** Quaternião mínimo que roda o vetor unitário `de` até `para`. */
function quatDePara(de, para) {
  const d = de[0] * para[0] + de[1] * para[1] + de[2] * para[2];
  if (d < -0.9999) {
    const eixo = Math.abs(de[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const cx = de[1] * eixo[2] - de[2] * eixo[1];
    const cy = de[2] * eixo[0] - de[0] * eixo[2];
    const cz = de[0] * eixo[1] - de[1] * eixo[0];
    const l = Math.hypot(cx, cy, cz) || 1;
    return [cx / l, cy / l, cz / l, 0];
  }
  const cx = de[1] * para[2] - de[2] * para[1];
  const cy = de[2] * para[0] - de[0] * para[2];
  const cz = de[0] * para[1] - de[1] * para[0];
  const w = 1 + d;
  const l = Math.hypot(cx, cy, cz, w) || 1;
  return [cx / l, cy / l, cz / l, w / l];
}

export class OssoComMola extends AjusteDoModelo {
  static descricao =
    "Dá balanço com mola a uma cadeia de ossos (rabo de cavalo, saia, capa, cauda). Põe-no dentro do Modelo.";
  static ordem = 30;
  static props = {
    ossos: P.texto("", {
      grupo: "Mola",
      dica: "Nomes dos ossos separados por vírgulas, da raiz à ponta (ex: hair_01, hair_02).",
    }),
    rigidez: P.numero(12, { grupo: "Mola", min: 0.5, max: 100, passo: 0.5 }),
    amortecimento: P.numero(0.25, { grupo: "Mola", min: 0.01, max: 1, passo: 0.01 }),
    gravidade: P.numero(0.3, { grupo: "Mola", min: -5, max: 5, passo: 0.05 }),
    seguirVento: P.sim(true, { grupo: "Mola", rotulo: "Segue o vento da cena" }),
    anguloMaximo: P.numero(45, {
      grupo: "Mola",
      min: 5,
      max: 120,
      passo: 1,
      unidade: "°",
      rotulo: "Ângulo máximo",
    }),
    comprimentoPonta: P.numero(0.15, {
      grupo: "Mola",
      min: 0.02,
      max: 2,
      passo: 0.01,
      unidade: "m",
      rotulo: "Comprimento da ponta",
    }),
  };

  construir() {
    super.construir();
    /** @type {{ no: number, pos: Vetor, vel: Vetor, dirLocal: Vetor, comprimento: number }[]} */
    this._elos = [];
    this._dt = 0;
    /** @type {Float32Array} Onde o ar escreve o vento de cada elo: [vx, vy, vz, graus]. */
    this._vento = new Float32Array(4);
  }

  _mudarLeve(nome) {
    return ["ligado", "peso", "rigidez", "amortecimento", "gravidade", "seguirVento", "anguloMaximo"].includes(nome);
  }

  preparar(modelo) {
    const ossos = this._ossos;
    const nomes = nomesDoTexto(this.ossos);
    if (!nomes.length) throw new Error("OssoComMola: indica pelo menos um osso em «Ossos»");
    const indices = nomes.map((n) => {
      const i = ossos.indice(n);
      if (i < 0) throw new Error(`OssoComMola: não encontrei o osso «${n}»`);
      return i;
    });
    this._indices = indices;
    this._elos = [];
    if (modelo?._mundo) this._iniciarElos(modelo._mundo);
  }

  _iniciarElos(mundo) {
    this._elos = this._indices.map((no, k) => {
      const p = lugarDe(mundo, no);
      const q = rotacaoDe(mundo, no);
      let dirMundo = [0, -1, 0];
      let comprimento = this.comprimentoPonta;
      if (k + 1 < this._indices.length) {
        const diff = tirar(lugarDe(mundo, this._indices[k + 1]), p);
        comprimento = compr(diff);
        dirMundo = norm(diff);
      }
      const dirLocal = norm(rodarVetor(rotacaoContraria(q), dirMundo));
      const ponta = somar(p, [dirMundo[0] * comprimento, dirMundo[1] * comprimento, dirMundo[2] * comprimento]);
      return { no, pos: ponta, vel: [0, 0, 0], dirLocal, comprimento };
    });
  }

  atualizar(dt) {
    this._dt = dt;
    super.atualizar?.(dt);
  }

  ajustar(modelo) {
    if (!this._indices?.length || !this.ligado || this._quanto <= 0) return;
    if (!this._elos.length) this._iniciarElos(modelo._mundo);
    const dt = Math.min(this._dt || 1 / 60, 0.05);
    const mundo = modelo._mundo;
    const ar = this.seguirVento ? this.arvore?.ar : null;
    const maxCos = Math.cos((this.anguloMaximo * Math.PI) / 180);
    const amort = Math.max(0, 1 - this.amortecimento * Math.min(1, dt * 10));
    const grav = this.gravidade * -9.8;

    for (const elo of this._elos) {
      const p = lugarDe(mundo, elo.no);
      const q = rotacaoDe(mundo, elo.no);
      const alvoDir = norm(rodarVetor(q, elo.dirLocal));
      const alvoPos = somar(p, [
        alvoDir[0] * elo.comprimento,
        alvoDir[1] * elo.comprimento,
        alvoDir[2] * elo.comprimento,
      ]);

      // Força da mola + gravidade + vento
      let fx = (alvoPos[0] - elo.pos[0]) * this.rigidez;
      let fy = (alvoPos[1] - elo.pos[1]) * this.rigidez + grav * elo.comprimento;
      let fz = (alvoPos[2] - elo.pos[2]) * this.rigidez;
      if (ar?.ha) {
        const w = ar.em(elo.pos, this._vento);
        fx += w[0] * 0.4;
        fy += w[1] * 0.4;
        fz += w[2] * 0.4;
      }

      elo.vel[0] = (elo.vel[0] + fx * dt) * amort;
      elo.vel[1] = (elo.vel[1] + fy * dt) * amort;
      elo.vel[2] = (elo.vel[2] + fz * dt) * amort;
      elo.pos[0] += elo.vel[0] * dt;
      elo.pos[1] += elo.vel[1] * dt;
      elo.pos[2] += elo.vel[2] * dt;

      // Mantém comprimento e respeita o ângulo máximo em relação à pose da animação
      let dir = norm(tirar(elo.pos, p));
      const dot = dir[0] * alvoDir[0] + dir[1] * alvoDir[1] + dir[2] * alvoDir[2];
      if (dot < maxCos) {
        const t = (maxCos - dot) / (1 - dot + 1e-6);
        dir = norm([
          dir[0] + (alvoDir[0] - dir[0]) * t,
          dir[1] + (alvoDir[1] - dir[1]) * t,
          dir[2] + (alvoDir[2] - dir[2]) * t,
        ]);
      }
      elo.pos[0] = p[0] + dir[0] * elo.comprimento;
      elo.pos[1] = p[1] + dir[1] * elo.comprimento;
      elo.pos[2] = p[2] + dir[2] * elo.comprimento;

      const delta = quatDePara(alvoDir, dir);
      const qNova = juntarRotacoes(delta, q);
      const m = modelo._mundo;
      const off = elo.no * 16;
      const [qx, qy, qz, qw] = qNova;
      const sx = Math.hypot(m[off], m[off + 1], m[off + 2]) || 1;
      const sy = Math.hypot(m[off + 4], m[off + 5], m[off + 6]) || 1;
      const sz = Math.hypot(m[off + 8], m[off + 9], m[off + 10]) || 1;
      m[off] = (1 - 2 * (qy * qy + qz * qz)) * sx;
      m[off + 1] = 2 * (qx * qy + qw * qz) * sx;
      m[off + 2] = 2 * (qx * qz - qw * qy) * sx;
      m[off + 4] = 2 * (qx * qy - qw * qz) * sy;
      m[off + 5] = (1 - 2 * (qx * qx + qz * qz)) * sy;
      m[off + 6] = 2 * (qy * qz + qw * qx) * sy;
      m[off + 8] = 2 * (qx * qz + qw * qy) * sz;
      m[off + 9] = 2 * (qy * qz - qw * qx) * sz;
      m[off + 10] = (1 - 2 * (qx * qx + qy * qy)) * sz;
    }
  }
}
