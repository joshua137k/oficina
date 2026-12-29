// As luzes da cena: ponto, foco e sol.
import { No3D, P } from "./no3d.js";
import { unitario, direcao } from "./contas.js";

// ---------- luzes ----------
class Luz extends No3D {
  static props = {
    cor: P.cor("#ffe2b0", { grupo: "Luz" }),
    intensidade: P.numero(1.5, { grupo: "Luz", min: 0, max: 50, passo: 0.05 }),
    alcance: P.numero(10, { grupo: "Luz", min: 0.1, max: 200, unidade: "m" }),
  };
  construir() {
    this.luz = this.jogo.render.luz(this._opcoes());
    this.colocado();
    this.mostrar(this.visivelNoMundo);
  }
  _mudarLeve(nome) {
    if (!this.luz || !(nome in this.luz) || nome === "sombra") return false;
    this.luz[nome] = this[nome];
    return true;
  }
  desconstruir() {
    if (this.luz) this.jogo.render.removerLuz(this.luz);
    this.luz = null;
  }
  colocado() {
    if (!this.luz) return;
    const m = this._m;
    this.luz.pos[0] = m[12];
    this.luz.pos[1] = m[13];
    this.luz.pos[2] = m[14];
    this.luz.direcao = unitario(direcao(m, [0, 0, -1]));
  }
  mostrar(v) {
    if (this.luz) this.luz.visivel = v;
  }
}

export class LuzPonto extends Luz {
  static descricao = "Luz que sai de um ponto para todos os lados (lâmpada, fogueira).";
  static props = {
    sombra: P.sim(false, {
      grupo: "Luz",
      dica: "Sombra omnidirecional 360° (atlas 3×2). O motor aceita uma luz de ponto com sombra ao mesmo tempo.",
    }),
  };
  _opcoes() {
    return {
      tipo: "ponto",
      cor: this.cor,
      intensidade: this.intensidade,
      alcance: this.alcance,
      sombra: this.sombra,
    };
  }
}

export class LuzFoco extends Luz {
  static descricao =
    "Luz em cone, virada para a frente do nó. Pode fazer sombra (lanterna, holofote).";
  static props = {
    angulo: P.numero(45, { grupo: "Luz", min: 2, max: 170, passo: 1, unidade: "°" }),
    sombra: P.sim(false, {
      grupo: "Luz",
      dica: "O motor aceita quatro focos com sombra ao mesmo tempo (atlas 2×2).",
    }),
  };
  _opcoes() {
    return {
      tipo: "foco",
      cor: this.cor,
      intensidade: this.intensidade,
      alcance: this.alcance,
      angulo: this.angulo,
      sombra: this.sombra,
    };
  }
}

export class Sol extends No3D {
  static descricao =
    "Luz do sol: chega a todo o lado, na direção para onde o nó está virado. Só um por cena.";
  static props = {
    cor: P.cor("#fff2dd", { grupo: "Luz" }),
    intensidade: P.numero(1, { grupo: "Luz", min: 0, max: 10, passo: 0.05 }),
    sombra: P.sim(true, { grupo: "Sombras", rotulo: "Faz sombra" }),
    area: P.numero(30, {
      grupo: "Sombras",
      min: 2,
      max: 400,
      passo: 1,
      unidade: "m",
      rotulo: "Área nítida",
      dica: "Menor dá sombras mais definidas, mas só perto da câmara.",
    }),
    longe: P.numero(0, {
      grupo: "Sombras",
      min: 0,
      max: 2000,
      passo: 5,
      unidade: "m",
      rotulo: "Sombra ao longe",
      dica: "0 desliga. Um segundo mapa de sombra, para paisagens grandes.",
    }),
  };
  construir() {
    this.colocado();
  }
  _mudarLeve() {
    this.colocado();
    return true;
  }
  desconstruir() {
    const r = this.jogo?.render;
    if (r) r.sol = { ...r.sol, intensidade: 0, sombra: false };
  }
  colocado() {
    this.jogo.render.sol = {
      direcao: unitario(direcao(this._m, [0, 0, -1])),
      cor: this.cor,
      intensidade: this.visivelNoMundo ? this.intensidade : 0,
      sombra: this.sombra,
      area: this.area,
      centro: null,
      longe: this.longe,
    };
  }
  mostrar() {
    this.colocado();
  }
}
