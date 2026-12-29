// ObstaculoNav: obstáculo dinâmico (cilindro) que os inimigos/NPCs evitam em tempo real sem refazer o mapa.
import { No3D, P } from "./no3d.js";

export class ObstaculoNav extends No3D {
  static descricao =
    "Obstáculo móvel para a navegação: inimigos e personagens com irAte() desviam-se dele em tempo real.";
  static marca = "caixa";
  static props = {
    raio: P.numero(0.8, { grupo: "Obstáculo", min: 0.1, max: 20, passo: 0.05, unidade: "m" }),
    altura: P.numero(2, { grupo: "Obstáculo", min: 0.1, max: 20, passo: 0.1, unidade: "m" }),
    ligado: P.sim(true, { grupo: "Obstáculo", rotulo: "Ativo" }),
  };

  construir() {
    this.grupo("_obstaculosNav");
  }

  desconstruir() {
    this._grupos?.delete?.("_obstaculosNav");
    this.arvore?._grupos?.get("_obstaculosNav")?.delete(this);
  }

  riscos() {
    const r = this.raio;
    const h = this.altura;
    const segs = 16;
    const out = [];
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      const x0 = Math.cos(a0) * r;
      const z0 = Math.sin(a0) * r;
      const x1 = Math.cos(a1) * r;
      const z1 = Math.sin(a1) * r;
      out.push([x0, 0, z0, x1, 0, z1]);
      out.push([x0, h, z0, x1, h, z1]);
      if (i % 4 === 0) out.push([x0, 0, z0, x0, h, z0]);
    }
    return { linhas: out, cor: "#f59e0b" };
  }
}
