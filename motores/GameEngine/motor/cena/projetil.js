// Projetil: uma bala, uma flecha ou uma bola de fogo. E o que acontece a quem é atingido.
import { No3D, P } from "./no3d.js";
import { cacheDe } from "./visuais.js";

/** Uma coisa atirada: anda sozinha, acerta no primeiro corpo que encontrar e desaparece. */
export class Projetil extends No3D {
  static juntavel = false;
  static marca = "projetil";
  static descricao =
    "Bala, seta ou bola de fogo. Um Inimigo atira-a sozinho; num guião: projetil.lancar([x, y, z], quem). Com filhos (um modelo, um Fogo), mostra-os em vez da bola.";
  static props = {
    velocidade: P.numero(14, { grupo: "Projétil", min: 0, max: 500, unidade: "m/s" }),
    gravidade: P.numero(0, {
      grupo: "Projétil",
      min: 0,
      max: 100,
      unidade: "m/s²",
      dica: "0 vai a direito. Com 9,8 faz um arco.",
    }),
    dano: P.numero(10, { grupo: "Projétil", min: 0, max: 1e6, passo: 1 }),
    empurrao: P.numero(2, {
      grupo: "Projétil",
      min: 0,
      max: 50,
      unidade: "m/s",
      rotulo: "Empurrão",
    }),
    dura: P.numero(4, { grupo: "Projétil", min: 0.05, max: 120, unidade: "s" }),
    atravessa: P.texto("", {
      grupo: "Projétil",
      rotulo: "Atravessa as camadas",
      dica: "Nomes separados por vírgulas.",
    }),
    raio: P.numero(0.12, { grupo: "Bola", min: 0.01, max: 5, passo: 0.01, unidade: "m" }),
    cor: P.cor("#ffb23e", { grupo: "Bola" }),
  };
  static sinais = ["acertou", "acabou"];
  construir() {
    if (this.filhos.length) return;
    const r = this.jogo.render;
    const k = "projetil" + this.cor;
    const guarda = cacheDe(r);
    this.obj = r.criar(
      (guarda.bolaDoProjetil ??= r.malha.esfera(0.5, 10)),
      (guarda[k] ??= r.material({ cor: this.cor, emissivo: 2.5, brilho: 0 })),
      { sombra: false },
    );
    this.colocado();
  }
  desconstruir() {
    this.obj?.remover();
    this.obj = null;
  }
  colocado() {
    if (this.obj) {
      const [x, y, z] = [this._m[12], this._m[13], this._m[14]];
      this.obj.pos(x, y, z);
      this.obj.escala(this.raio * 2);
    }
  }
  mostrar(v) {
    if (this.obj) this.obj.visivel = v;
  }
  /** direcao no mundo. de: quem atirou, que não leva com ele. */
  lancar(direcao, de = null) {
    const l = Math.hypot(...direcao) || 1;
    this._v = direcao.map((c) => (c / l) * this.velocidade);
    this._de = de;
    this._resta = this.dura;
    this._olha = true;
    return this;
  }
  atualizar(dt) {
    const v = this._v;
    const f = this.jogo.fisica;
    if (!v) return;
    v[1] -= this.gravidade * dt;
    const p = this.mundo;
    const d = [v[0] * dt, v[1] * dt, v[2] * dt];
    const l = Math.hypot(...d);
    let b =
      l > 0
        ? f?.raio(p, d, l + this.raio, this._de?.corpo ?? null, { atravessa: this._camadas() })
        : null;
    const m =
      l > 0 && !this._de?.multidao
        ? Projetil.multidoes?.(this, p, d, b?.distancia ?? l + this.raio)
        : null;
    if (m) {
      m.multidao.levar(m.i, this.dano, { de: this._de ?? this, empurrao: this.empurrao, ponto: p });
      this.emitir("acertou", m.multidao, m.ponto, m.i);
      this.libertar();
      return;
    }
    if (b) {
      const no = b.corpo.dados;
      const onde = p.map((c, i) => c + (d[i] / l) * b.distancia);
      atingir(no, this.dano, { de: this._de ?? this, empurrao: this.empurrao, ponto: onde });
      this.emitir("acertou", no, onde);
      this.libertar();
      return;
    }
    this.porEm(p[0] + d[0], p[1] + d[1], p[2] + d[2]);
    if (this.filhos.length) this.olharPara(p[0] + d[0] * 2, p[1] + d[1] * 2, p[2] + d[2] * 2);
    if ((this._resta -= dt) <= 0) {
      this.emitir("acabou");
      this.libertar();
    }
  }
  _camadas() {
    return (this._lista ??= this.atravessa
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean));
  }
}

/** Faz dano a um nó: ao guião dele, se tiver levar(), ou ao próprio nó. Devolve true se havia a quem. */
export function atingir(no, dano, opcoes = {}) {
  for (let n = no; n; n = n.pai) {
    if (typeof n.guiao?.levar === "function") {
      n.chamar("levar", dano, opcoes);
      return true;
    }
    if (typeof n.levar === "function") {
      n.levar(dano, opcoes);
      return true;
    }
  }
  return false;
}
