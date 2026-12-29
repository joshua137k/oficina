// Quem anda sozinho: segue um caminho, desvia-se dos outros e das paredes e dá por estar preso. Usado por Personagem.irAte() e pelo Inimigo.

const ANGULOS = [0, 0.32, -0.32, 0.7, -0.7, 1.1, -1.1, 1.6, -1.6, 2.3, -2.3];

/** A Navegacao que cobre este ponto, já lida; ou null. */
export function navegacaoEm(arvore, p) {
  for (const n of arvore._grupos.get("_navegacao") ?? [])
    if (n.nav?.pronta && n.cobre(p)) return n.nav;
  return null;
}

export class Andador {
  constructor(no) {
    this.no = no;
    this.destino = null;
    this.pontos = null;
    this.i = 0;
    /** Por ponto: o salto ou a escada por onde lá se chega, ou null se for a andar. */
    this.trechos = [];
    /** Onde começavam os saltos que falharam: até mudar de destino, não os repete. */
    this._naoDeu = [];
    /** Um nó de que não se desvia (aquele que persegue). */
    this.ignora = null;
    this._evitar = [];
    this._velho = 0;
    this._pensar = 0;
    this._angulo = 0;
    this._dir = [0, 0];
    this._medida = null;
    this._preso = 0;
  }
  get aAndar() {
    return this.destino !== null;
  }
  /** destino: [x, y, z] ou um nó. chegar: a que distância pára. ritmo: 0 a 1 da velocidade. */
  ir(destino, { chegar = 0.35, ritmo = 1, correr = false } = {}) {
    const novo =
      destino !== this.destino &&
      !(
        Array.isArray(destino) &&
        Array.isArray(this.destino) &&
        Math.hypot(destino[0] - this.destino[0], destino[2] - this.destino[2]) < 0.4
      );
    this.destino = destino;
    this.chegar = chegar;
    this.ritmo = ritmo;
    this.correr = correr;
    if (novo) {
      this._naoDeu = [];
      this.pontos = null;
      this._velho = 0;
      this._pensar = 0;
      this._preso = 0;
      this._medida = null;
    }
    return this;
  }
  parar() {
    this.destino = null;
    this.pontos = null;
    this.no.querer = [0, 0];
    this.no.aCorrer = false;
    this._medida = null;
    return this;
  }
  _onde(d) {
    return Array.isArray(d) ? d : (d.agita?.().pe ?? d.mundo);
  }

  // chega ao princípio de um salto ou de uma escada e usa-os. Devolve true enquanto o boneco não anda por si
  _passagem(p, li) {
    const { no } = this;
    if (
      Math.hypot(li.a[0] - p[0], li.a[2] - p[2]) > 0.3 ||
      Math.abs(li.a[1] - p[1]) > 0.7 ||
      !no.noChao
    )
      return false;
    const { dados } = li;
    const sentido = dados?.sentido ?? 1;
    if (li.tipo === "escada" && !dados.no.livre(no, sentido)) {
      no.querer = [0, 0];
      this._medida = null;
      return true;
    } // espera que desçam
    if (li.tipo === "salto" && !no.saltarPara(li.b, { teto: li.teto })) {
      this.pontos = null;
      this._velho = 0;
      return false;
    }
    if (li.tipo === "escada") no.subirPor(dados.no, sentido, li.b);
    this.trechos[this.i] = null;
    this._aPassar = li.tipo === "andar" ? null : li;
    this._deu = li.a;
    dados?.no.emitir("usada", no);
    return li.tipo !== "andar";
  }

  passo(dt) {
    const { no } = this;
    if (no.travessia) return;
    if (this._aPassar) {
      // acabou de pousar: se não foi onde devia, pensa outra vez
      const b = this._aPassar.b;
      const e = no.agita().pe;
      this._aPassar = null;
      this._medida = null;
      if (Math.hypot(b[0] - e[0], b[2] - e[2]) > 0.8 || Math.abs(b[1] - e[1]) > 0.8) {
        this._naoDeu.push(this._deu);
        this.pontos = null;
        this._velho = 0;
      }
    }
    if (!this.destino) return;
    if (this.destino.libertado) {
      this.parar();
      return;
    }
    const eu = no.agita();
    const p = eu.pe;
    const alvo = this._onde(this.destino);
    const dx = alvo[0] - p[0];
    const dz = alvo[2] - p[2];
    const longe = Math.hypot(dx, dz);
    if (longe <= this.chegar && Math.abs(alvo[1] - p[1]) < eu.altura) {
      this.parar();
      no.emitir("chegou");
      return;
    }
    this._velho -= dt;
    this._pensar -= dt;
    for (const e of this._evitar) e[3] -= dt;
    if (this._evitar.length) this._evitar = this._evitar.filter((e) => e[3] > 0);
    const nav = navegacaoEm(no.arvore, p);
    if (nav) this._rota(nav, p, alvo, eu.raio);
    else this.pontos = null;
    let q = alvo;
    if (this.pontos) {
      const fim = this.pontos.length - 1;
      while (
        this.i < fim &&
        !this.trechos[this.i] &&
        Math.hypot(this.pontos[this.i][0] - p[0], this.pontos[this.i][2] - p[2]) <
          Math.max(0.25, eu.raio * 0.7)
      )
        this.i++;
      const li = this.trechos[this.i];
      if (li && this._passagem(p, li)) return;
      if (!this.pontos) return;
      q = this.trechos[this.i] ? li.a : this.pontos[this.i];
      if (
        !this.completo &&
        !this.trechos[this.i] &&
        this.i === fim &&
        Math.hypot(q[0] - p[0], q[2] - p[2]) < Math.max(0.4, eu.raio)
      ) {
        this.parar();
        no.emitir("semCaminho");
        return;
      }
    }
    const qx = q[0] - p[0];
    const qz = q[2] - p[2];
    const l = Math.hypot(qx, qz) || 1;
    // devagar só ao chegar ao fim, para não passar por cima
    const falta =
      q === alvo || (this.pontos && this.i === this.pontos.length - 1 && !this.trechos[this.i])
        ? l - this.chegar
        : 9;
    const k = this.ritmo * Math.max(0.25, Math.min(1, falta / 0.5 + 0.2));
    if (this._pensar <= 0) {
      this._pensar = 0.09 + Math.random() * 0.03;
      this._dir = this._desviar(nav, p, eu, [qx / l, qz / l], k);
    }
    const a = 1 - Math.exp(-dt * 12);
    const u = no.querer;
    no.querer = [u[0] + (this._dir[0] - u[0]) * a, u[1] + (this._dir[1] - u[1]) * a];
    no.aCorrer = this.correr;
    this._medir(dt, p, eu, q, k);
  }

  _rota(nav, p, alvo, raio) {
    if (this.pontos && this._velho > 0 && this._nav === nav && this._versao === nav.versao) return;
    const f = this._foi;
    const mudou =
      !this.pontos ||
      this._nav !== nav ||
      this._versao !== nav.versao ||
      !f ||
      Math.hypot(alvo[0] - f[0], alvo[1] - f[1], alvo[2] - f[2]) >
        Math.max(0.4, 0.12 * Math.hypot(alvo[0] - p[0], alvo[2] - p[2]));
    this._velho = 0.25 + Math.random() * 0.1;
    if (!mudou) {
      // corta caminho quando já se vê o ponto seguinte
      while (
        this.i < this.pontos.length - 1 &&
        !this._evitar.length &&
        !this.trechos[this.i] &&
        !this.trechos[this.i + 1] &&
        nav.aDireito(p, this.pontos[this.i + 1], raio)
      )
        this.i++;
      return;
    }
    this._nav = nav;
    this._versao = nav.versao;
    this._foi = [...alvo];
    if (!this._evitar.length && nav.aDireito(p, alvo, raio)) {
      this.pontos = [[...alvo]];
      this.trechos = [null];
      this.i = 0;
      this.completo = true;
      return;
    }
    const r = nav.caminho(p, alvo, {
      raio,
      evitar: this._evitar.length ? this._evitar : null,
      pode: (li) =>
        this.no.podePassar(li) &&
        !this._naoDeu.some((a) => Math.hypot(a[0] - li.a[0], a[1] - li.a[1], a[2] - li.a[2]) < 1),
    });
    this.completo = r?.completo ?? true;
    this.pontos = r && r.pontos.length > 1 ? r.pontos.slice(1) : r ? r.pontos : null;
    this.trechos = r && r.pontos.length > 1 ? r.trechos.slice(1) : [null];
    this.i = 0;
  }

  /** Escolhe, à volta da direção que quer, a que não vai bater em ninguém nos próximos instantes. */
  _desviar(nav, p, eu, d, k) {
    const { no } = this;
    const v = no.velocidade * (this.correr ? no.corrida : 1) * k;
    const f = no.jogo.fisica;
    const perto = [];
    const minha = no.aAndarA ?? [0, 0];
    for (const o of no.arvore._grupos.get("_mexe") ?? []) {
      if (o === no || o === this.ignora || !o.aAndarA || o.morto || !o.corpo) continue;
      const m = o.agita();
      const x = m.pe[0] - p[0];
      const z = m.pe[2] - p[2];
      if (Math.abs(m.pe[1] - p[1]) > eu.altura || Math.hypot(x, z) > 2.5 + v * 1.2) continue;
      perto.push([x, z, o.aAndarA, m.raio + eu.raio + 0.08, o._andador?.aAndar === true]);
    }
    for (const ob of no.arvore._grupos.get("_obstaculosNav") ?? []) {
      if (!ob.ligado || !ob.visivel) continue;
      const om = ob.mundo;
      const x = om[0] - p[0];
      const z = om[2] - p[2];
      if (Math.abs(om[1] - p[1]) > Math.max(eu.altura, ob.altura) || Math.hypot(x, z) > ob.raio + 2.5 + v * 1.2)
        continue;
      perto.push([x, z, [0, 0], ob.raio + eu.raio + 0.12, false]);
    }
    let melhor = Infinity;
    let sai = [0, 0];
    let angulo = 0;
    const prova = (a, ritmo) => {
      const c = Math.cos(a);
      const s = Math.sin(a);
      const x = d[0] * c - d[1] * s;
      const z = d[0] * s + d[1] * c;
      const vx = x * v * ritmo;
      const vz = z * v * ritmo;
      let custo =
        Math.abs(a) * 0.6 +
        (a < 0 ? 0.06 : 0) +
        (1 - ritmo) * 1.3 +
        Math.abs(a - this._angulo) * 0.12;
      for (const [ox, oz, ov, R, anda] of perto) {
        // quem também se desvia faz metade do trabalho
        const rx = (anda ? 2 * vx - minha[0] : vx) - ov[0];
        const rz = (anda ? 2 * vz - minha[1] : vz) - ov[1];
        const B = ox * rx + oz * rz;
        const D = ox * ox + oz * oz;
        const A = rx * rx + rz * rz;
        if (D < R * R) {
          if (B > 0) custo += 3 * (B / (Math.sqrt(D * A) || 1));
          continue;
        }
        if (B <= 0 || A < 1e-6) continue;
        const q = B * B - A * (D - R * R);
        if (q < 0) continue;
        const t = (B - Math.sqrt(q)) / A;
        if (t < 1.4) custo += (1.4 - t) * 2.4;
      }
      if (custo >= melhor) return;
      if (ritmo > 0) {
        const l = Math.max(eu.raio + 0.35, v * 0.4);
        if (nav) {
          if (a && !nav.aDireito(p, [p[0] + x * l, p[1], p[2] + z * l], eu.raio * 0.8)) custo += 3;
        } else if (f) {
          for (const h of [0.35, 0.75]) {
            const r = f.raio([p[0], p[1] + eu.altura * h, p[2]], [x, 0, z], l + eu.raio, no.corpo);
            if (
              r &&
              !r.corpo.dados?.aAndarA &&
              r.corpo.dados !== this.destino &&
              r.normal[1] < 0.6
            ) {
              custo += 3 * (1.2 - r.distancia / (l + eu.raio));
              break;
            }
          }
          // um buraco à frente: sem mapa, não se atira
          if (
            custo < melhor &&
            no.noChao &&
            !f.raio(
              [p[0] + x * (eu.raio + 0.3), p[1] + 0.5, p[2] + z * (eu.raio + 0.3)],
              [0, -1, 0],
              2,
              no.corpo,
            )
          )
            custo += 5;
        }
      }
      if (custo < melhor) {
        melhor = custo;
        sai = [x * k * ritmo, z * k * ritmo];
        angulo = a;
      }
    };
    for (const a of ANGULOS) prova(a, 1);
    if (melhor > 0.8) {
      for (const a of [0, 0.7, -0.7]) prova(a, 0.45);
      prova(0, 0);
    }
    this._angulo = angulo;
    return sai;
  }

  // anda há um bocado e não saiu do sítio? contorna o que está à frente
  _medir(dt, p, eu, q, k) {
    const m = (this._medida ??= { t: 0, x: p[0], z: p[2] });
    if ((m.t += dt) < 0.9) return;
    const andou = Math.hypot(p[0] - m.x, p[2] - m.z);
    const devia = this.no.velocidade * k * m.t;
    this._medida = null;
    if (andou > devia * 0.2) {
      this._preso = 0;
      return;
    }
    const x = q[0] - p[0];
    const z = q[2] - p[2];
    const l = Math.hypot(x, z) || 1;
    const d = eu.raio + 0.45;
    this._evitar.push([p[0] + (x / l) * d, p[2] + (z / l) * d, eu.raio + 0.45, 4]);
    this._velho = 0;
    this.pontos = null;
    this._angulo = this._preso % 2 ? 1.1 : -1.1;
    if (++this._preso >= 4) {
      this._preso = 0;
      this.no.emitir("preso");
    }
  }
}
