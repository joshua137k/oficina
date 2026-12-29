// Inimigo: um Personagem que vê, ouve, faz ronda, persegue, cerca, ataca e foge.
import { Personagem } from "./corpos.js";
import { P } from "./no3d.js";
import { RAD, dist2 } from "./navegacao.js";
import { navegacaoEm } from "./andar.js";
import { Projetil, atingir } from "./projetil.js";

const LUTA = new Set(["prepara", "recupera"]);

export class Inimigo extends Personagem {
  static marca = "inimigo";
  static descricao =
    "Um Personagem com cabeça: faz ronda, vê, ouve, avisa os outros, persegue pelo caminho mais curto, cerca, ataca de perto ou de longe, foge e volta. Tudo se escolhe aqui; num guião ouve os sinais.";
  static props = {
    controlado: P.sim(false, { grupo: "Movimento", rotulo: "Controlado pelo jogador" }),
    velocidade: P.numero(3.2, { grupo: "Movimento", min: 0, max: 50, unidade: "m/s" }),
    vida: P.numero(30, { grupo: "Vida", min: 0, max: 1e6, passo: 1 }),
    alvo: P.texto("jogador", {
      grupo: "Sentidos",
      rotulo: "Persegue o grupo",
      dica: "Sem ninguém nesse grupo, persegue o Personagem controlado pelo jogador.",
    }),
    ve: P.numero(12, { grupo: "Sentidos", min: 0, max: 500, unidade: "m", rotulo: "Vê até" }),
    angulo: P.numero(110, {
      grupo: "Sentidos",
      min: 1,
      max: 360,
      passo: 1,
      unidade: "°",
      rotulo: "Largura do olhar",
    }),
    ouve: P.numero(5, {
      grupo: "Sentidos",
      min: 0,
      max: 500,
      unidade: "m",
      rotulo: "Ouve até",
      dica: "Só quem anda. Quem corre ouve-se de mais longe; através de uma parede, de mais perto.",
    }),
    reacao: P.numero(0.4, {
      grupo: "Sentidos",
      min: 0,
      max: 10,
      passo: 0.05,
      unidade: "s",
      rotulo: "Tempo a reconhecer",
    }),
    memoria: P.numero(5, {
      grupo: "Sentidos",
      min: 0,
      max: 120,
      passo: 0.5,
      unidade: "s",
      rotulo: "Procura durante",
    }),
    avisa: P.numero(10, {
      grupo: "Sentidos",
      min: 0,
      max: 500,
      unidade: "m",
      rotulo: "Avisa os outros até",
    }),
    ronda: P.opcao("vagueia", ["parado", "vagueia", "pontos"], { grupo: "Ronda" }),
    pontos: P.no({
      grupo: "Ronda",
      rotulo: "Pontos da ronda",
      dica: "Um nó cujos filhos são os pontos, por ordem.",
    }),
    raioRonda: P.numero(6, {
      grupo: "Ronda",
      min: 0.5,
      max: 200,
      unidade: "m",
      rotulo: "Vagueia até",
    }),
    pausa: P.numero(1.5, {
      grupo: "Ronda",
      min: 0,
      max: 60,
      unidade: "s",
      rotulo: "Pára em cada ponto",
    }),
    ritmoRonda: P.numero(0.45, {
      grupo: "Ronda",
      min: 0.05,
      max: 1,
      passo: 0.05,
      rotulo: "Ritmo da ronda",
    }),
    afasta: P.numero(25, {
      grupo: "Ronda",
      min: 0,
      max: 1000,
      unidade: "m",
      rotulo: "Desiste a",
      dica: "Distância ao sítio dele a partir da qual volta para trás. 0: nunca desiste.",
    }),
    ataque: P.opcao("perto", ["nenhum", "perto", "longe"], { grupo: "Ataque" }),
    alcance: P.numero(1.5, {
      grupo: "Ataque",
      min: 0.2,
      max: 200,
      unidade: "m",
      dica: "Entre as bordas dos dois corpos.",
    }),
    dano: P.numero(10, { grupo: "Ataque", min: 0, max: 1e6, passo: 1 }),
    empurrao: P.numero(3, { grupo: "Ataque", min: 0, max: 50, unidade: "m/s", rotulo: "Empurrão" }),
    preparar: P.numero(0.45, {
      grupo: "Ataque",
      min: 0,
      max: 10,
      passo: 0.05,
      unidade: "s",
      rotulo: "Tempo de aviso",
      dica: "Do começo do gesto até ao golpe: é quando o jogador se pode desviar.",
    }),
    intervalo: P.numero(1.3, {
      grupo: "Ataque",
      min: 0,
      max: 60,
      unidade: "s",
      rotulo: "Entre ataques",
    }),
    aoMesmoTempo: P.inteiro(2, {
      grupo: "Ataque",
      min: 1,
      max: 50,
      rotulo: "Atacam ao mesmo tempo",
      dica: "Os outros andam à volta, à espera de vez.",
    }),
    projetil: P.recurso("cena", {
      grupo: "Ataque",
      rotulo: "Cena do projétil",
      dica: "Só no ataque de longe. A raiz tem de ser um Projetil. Vazio: uma bola de luz.",
    }),
    pontaria: P.numero(0.7, {
      grupo: "Ataque",
      min: 0,
      max: 1,
      passo: 0.05,
      dica: "De longe. 0 atira para onde o alvo está; 1 para onde vai estar, se não mudar de direção.",
    }),
    foge: P.numero(0, {
      grupo: "Ataque",
      min: 0,
      max: 100,
      passo: 5,
      unidade: "%",
      rotulo: "Foge abaixo de",
    }),
    atordoa: P.numero(0.25, {
      grupo: "Vida",
      min: 0,
      max: 10,
      passo: 0.05,
      unidade: "s",
      rotulo: "Atordoado ao levar",
    }),
    desaparece: P.numero(3, {
      grupo: "Vida",
      min: 0,
      max: 600,
      unidade: "s",
      rotulo: "Desaparece depois de morto",
      dica: "0: fica.",
    }),
    camada: P.texto("inimigos", { grupo: "Forma", rotulo: "Camada" }),
    animAtacar: P.animacao({
      grupo: "Animações",
      rotulo: "Atacar",
      de: "filho",
      dica: "Vazio procura pelo nome (atacar, attack...).",
    }),
    animLevar: P.animacao({ grupo: "Animações", rotulo: "Levar", de: "filho" }),
    animMorrer: P.animacao({ grupo: "Animações", rotulo: "Morrer", de: "filho" }),
  };
  static sinais = ["mudou", "desconfiou", "viu", "perdeu", "preparou", "atacou", "fugiu"];
  static recursos = (p) => [p.ataque === "longe" && p.projetil].filter(Boolean);

  construir() {
    super.construir();
    /** parado, ronda, desconfiado, persegue, cerca, prepara, recupera, procura, volta, foge, atordoado, morto */
    this.estado ??= "ronda";
    this.casa ??= this.agita().pe;
    this._olhaCasa ??= this.rot[1];
    this.suspeita = 0;
    this.presa = null;
    this._ultimo = null;
    this._haQuanto = Infinity;
    this._t = 0;
    this._pensa = Math.random() * 0.15;
    this._espera = 0;
    this._ponto = 0;
    this._lado = Math.random() < 0.5 ? 1 : -1;
    this._ignora = 0;
  }
  desconstruir() {
    this._largarVez();
    super.desconstruir();
  }
  _mudarLeve(nome) {
    return !["forma", "tamanho", "centro", "equipa", "camada", "atravessa"].includes(nome);
  }

  /** Muda o que está a fazer. */
  mudar(estado) {
    if (this.estado === estado || (this.morto && estado !== "morto")) return this;
    const antes = this.estado;
    this.estado = estado;
    this._t = 0;
    if (!LUTA.has(estado) && LUTA.has(antes)) this._largarVez();
    this.emitir("mudou", estado, antes);
    return this;
  }
  /** Um barulho neste ponto do mundo: vai lá ver. */
  ouvir(ponto) {
    if (!this.presa && !this.morto && this.estado !== "foge") {
      this._ultimo = [...ponto];
      if (this.estado !== "desconfiado") this.emitir("desconfiou", ponto);
      this.mudar("desconfiado");
      this._foiVer = false;
    }
    return this;
  }
  /** Passa a perseguir este nó, tenha-o visto ou não. */
  perseguir(no, avisar = true) {
    if (this.morto || !no || no.morto) return this;
    const novo = this.presa !== no;
    this.presa = no;
    this.suspeita = 1;
    this._ultimo = no.agita?.().pe ?? no.mundo;
    this._haQuanto = 0;
    if (novo) {
      this.emitir("viu", no);
      if (avisar && this.avisa > 0)
        for (const o of this.arvore._grupos.get("_mexe") ?? [])
          if (
            o !== this &&
            o instanceof Inimigo &&
            !o.presa &&
            o.alvo === this.alvo &&
            o.distancia(this) <= this.avisa
          )
            o.perseguir(no, false);
    }
    if (!LUTA.has(this.estado) && this.estado !== "atordoado" && this.estado !== "foge")
      this.mudar("persegue");
    return this;
  }
  esquecer() {
    if (this.presa) {
      const p = this.presa;
      this.presa = null;
      this._largarVez();
      this.emitir("perdeu", p);
    }
    this.suspeita = 0;
    return this;
  }

  _candidatos() {
    const g = this.arvore._grupos.get(this.alvo);
    if (g?.size) return [...g];
    return [...(this.arvore._grupos.get("_mexe") ?? [])].filter((n) => n._temJogador && n !== this);
  }
  _olhos(m) {
    return [m.pe[0], m.pe[1] + m.altura * 0.88, m.pe[2]];
  }
  _corpoDe(no) {
    return no.agita?.() ?? { pe: no.mundo, raio: 0.3, altura: 1.2 };
  }
  /** Vê este nó daqui? Pessoas e coisas que se mexem não tapam; paredes e portas sim. */
  veDaqui(no) {
    const f = this.jogo.fisica;
    if (!f) return true;
    const eu = this._olhos(this.agita());
    const m = this._corpoDe(no);
    for (const h of [0.8, 0.45]) {
      const a = [m.pe[0], m.pe[1] + m.altura * h, m.pe[2]];
      const d = a.map((v, i) => v - eu[i]);
      const l = Math.hypot(...d);
      let r = f.raio(eu, d, l, this.corpo);
      let voltas = 0;
      let de = eu;
      let falta = l;
      while (r && r.corpo !== no.corpo && r.corpo.dados?.aAndarA && voltas++ < 3) {
        const k = r.distancia + 0.02;
        de = de.map((v, i) => v + (d[i] / l) * (k + r.corpo.dados.agita().raio * 2));
        falta -= k + r.corpo.dados.agita().raio * 2;
        r = falta > 0 ? f.raio(de, d, falta, this.corpo) : null;
      }
      if (!r || r.corpo === no.corpo || r.distancia > falta - 0.15) return true;
    }
    return false;
  }
  _perceber(dt) {
    const eu = this.agita();
    const yaw = this.rot[1] * RAD + (this.frenteZ ? 0 : Math.PI);
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    this._haQuanto += dt;
    this.aVer = false;
    if (this._ignora > 0) {
      this._ignora -= dt;
      return;
    }
    const lista = this.presa ? [this.presa] : this._candidatos();
    let maior = 0;
    let quem = null;
    let som = null;
    for (const n of lista) {
      if (!n.arvore || n.morto || n === this) {
        if (n === this.presa) {
          this.esquecer();
          this.mudar("volta");
        }
        continue;
      }
      const m = this._corpoDe(n);
      const dx = m.pe[0] - eu.pe[0];
      const dz = m.pe[2] - eu.pe[2];
      const d = Math.hypot(dx, dz);
      const alerta = this.presa ? 1.35 : 1;
      const dentro =
        d <= this.ve * alerta &&
        (this.presa ||
          (dx * fx + dz * fz) / (d || 1) >= Math.cos(Math.min(180, this.angulo / 2) * RAD));
      const vejo = (dentro || d < eu.raio + m.raio + 0.5) && this.veDaqui(n);
      if (vejo) {
        const g = d < eu.raio + m.raio + 0.5 ? 4 : 1.4 - d / Math.max(this.ve, 0.1);
        if (g > maior) {
          maior = g;
          quem = n;
        }
      }
      const v = Math.hypot(...(n.aAndarA ?? [0, 0]));
      if (!vejo && v > 0.6) {
        const longe = this.ouve * (n.aCorrer ? 1.7 : 1);
        if (d <= longe && (d <= longe * 0.55 || this.veDaqui(n))) som = m.pe;
      }
    }
    if (quem) {
      this.aVer = true;
      this.suspeita = Math.min(
        1,
        this.suspeita + (this.reacao > 0 ? (dt * maior) / this.reacao : 1),
      );
      if (this.presa || this.suspeita >= 1) {
        if (this.presa) {
          this._haQuanto = 0;
          const m = this._corpoDe(quem);
          this._ultimo = m.pe;
          this._rumo = quem.aAndarA ?? [0, 0];
          if (["procura", "desconfiado"].includes(this.estado)) this.mudar("persegue");
        } else this.perseguir(quem);
      } else if (this.suspeita > 0.45 && this.estado === "ronda")
        this._virar(this._corpoDe(quem).pe);
    } else {
      this.suspeita = Math.max(0, this.suspeita - dt * 0.4);
      if (som) {
        if (this.presa) {
          this._ultimo = som;
        } else if (this.estado !== "foge") this.ouvir(som);
      }
    }
  }
  _virar(p, quanto = 1) {
    const e = this.mundo;
    this._olha = [p[0] - e[0], p[2] - e[2], quanto];
  }

  // ---- a vez de atacar: só alguns de cada vez, os outros cercam
  _pedirVez() {
    const v = (this.arvore._vezes ??= new WeakMap());
    const p = this.presa;
    let s = v.get(p);
    if (!s) v.set(p, (s = new Set()));
    for (const o of s) if (!o.arvore || o.morto || o.presa !== p) s.delete(o);
    if (s.has(this)) return true;
    if (s.size >= this.aoMesmoTempo) return false;
    s.add(this);
    this._vezDe = p;
    return true;
  }
  _largarVez() {
    if (this._vezDe) {
      this.arvore?._vezes?.get(this._vezDe)?.delete(this);
      this._vezDe = null;
    }
  }

  atualizar(dt) {
    if (this._temJogador) return super.atualizar(dt);
    if (this.morto) {
      this._t += dt;
      if (this.desaparece > 0 && this._t > this.desaparece) this.libertar();
      return;
    }
    this._t += dt;
    this._espera -= dt;
    this._olha = null;
    if ((this._pensa -= dt) <= 0) {
      const p = 0.1 + Math.random() * 0.04;
      this._perceber(p - this._pensa);
      this._pensa = p;
    }
    if (!this.travessia) this["_" + this.estado]?.(dt); // a meio de um salto ou de uma escada não muda de ideias
    if (!this.arvore) return;
    super.atualizar(dt);
    // parado a olhar para alguém
    if (this._olha && this.rodarRapido > 0) {
      const alvo = Math.atan2(this._olha[0], this._olha[1]) / RAD + (this.frenteZ ? 0 : 180);
      const dif = ((alvo - this.rot[1] + 540) % 360) - 180;
      this.rot[1] += dif * Math.min(1, dt * this.rodarRapido * this._olha[2]);
    }
  }
  // ---- o que faz em cada estado
  _ronda() {
    const a = this._andador;
    if (a?.aAndar || this._espera > 0) return;
    if (this.ronda === "parado") {
      if (dist2(this.agita().pe, this.casa) > 0.8)
        this.irAte(this.casa, { ritmo: this.ritmoRonda });
      else {
        const y = (this._olhaCasa + (this.frenteZ ? 0 : 180)) * RAD;
        this._olha = [Math.sin(y), Math.cos(y), 0.3];
      }
      return;
    }
    if (this._aCaminho) {
      this._aCaminho = false;
      this._espera = this.pausa * (0.6 + Math.random() * 0.8);
      if (this._espera > 0) return;
    }
    let p = null;
    if (this.ronda === "pontos") {
      const l = this.pontos ? this.obter(this.pontos)?.filhos.filter((n) => n.mundo) : null;
      if (l?.length) p = l[this._ponto++ % l.length].mundo;
    }
    p ??= this._acaso(this.casa, this.raioRonda);
    if (p) {
      this._aCaminho = true;
      this.irAte(p, { ritmo: this.ritmoRonda });
    } else this._espera = 1;
  }
  _acaso(de, r) {
    const n = navegacaoEm(this.arvore, de);
    if (n) return n.acaso(de, r, { raio: this.agita().raio });
    const a = Math.random() * 6.283;
    const d = r * Math.sqrt(Math.random());
    return [de[0] + Math.cos(a) * d, de[1], de[2] + Math.sin(a) * d];
  }
  _desconfiado() {
    if (!this._foiVer) {
      this._foiVer = true;
      this.irAte(this._ultimo, { ritmo: Math.min(1, this.ritmoRonda * 1.4), chegar: 0.8 });
      this._chegou = -1;
      return;
    }
    if (this._andador?.aAndar && this._t < 15) return;
    if (this._chegou < 0) this._chegou = this._t;
    const t = this._t - this._chegou;
    const y = this.rot[1] * RAD + (this.frenteZ ? 0 : Math.PI) + Math.sin(t * 2.2) * 0.8;
    this._olha = [Math.sin(y), Math.cos(y), 0.25];
    if (t > 2.5) this.mudar("volta");
  }
  _persegue(dt) {
    const p = this.presa;
    if (!p) return void this.mudar("volta");
    const eu = this.agita();
    const m = this._corpoDe(p);
    const d = dist2(eu.pe, m.pe) - eu.raio - m.raio;
    const vejo = this._haQuanto < 0.5;
    this._andar().ignora = p;
    if (this.foge > 0 && this.vida < (this.vidaMax * this.foge) / 100) {
      this._largarVez();
      this.emitir("fugiu");
      return void this.mudar("foge");
    }
    if (this.afasta > 0 && dist2(eu.pe, this.casa) > this.afasta) {
      this._ignora = 4;
      this.esquecer();
      return void this.mudar("volta");
    }
    if (!vejo) {
      this._largarVez();
      // vai até onde o viu pela última vez, e mais um pouco para onde ele ia
      if (!this._foiAo || this._foiAo !== this._ultimo) {
        this._foiAo = this._ultimo;
        const r = this._rumo ?? [0, 0];
        const n = navegacaoEm(this.arvore, eu.pe);
        const q = [this._ultimo[0] + r[0] * 0.6, this._ultimo[1], this._ultimo[2] + r[1] * 0.6];
        this.irAte(n && !n.aDireito(this._ultimo, q, eu.raio) ? this._ultimo : q, { chegar: 0.6 });
      } else if (!this._andador.aAndar) {
        this._voltas = 0;
        this.mudar("procura");
      }
      return;
    }
    this._foiAo = null;
    if (this.ataque === "nenhum") {
      if (d > this.alcance) this.irAte(p, { chegar: this.alcance + eu.raio + m.raio });
      else {
        this._parar();
        this._virar(m.pe);
      }
      return;
    }
    if (
      Math.abs(m.pe[1] - eu.pe[1]) > Math.max(eu.altura, this.ataque === "longe" ? this.alcance : 0)
    )
      return void this.irAte(p);
    if (this.ataque === "longe") return this._deLonge(p, eu, m, d);
    if (!this._pedirVez()) return this._cercar(p, eu, m, d);
    if (d > this.alcance * 0.85) this.irAte(p, { chegar: this.alcance * 0.7 + eu.raio + m.raio });
    else {
      this._parar();
      this._virar(m.pe);
      if (this._espera <= 0 && this._deFrente(m.pe) > 0.7) this._comecar();
    }
  }
  _deFrente(p) {
    const e = this.mundo;
    const y = this.rot[1] * RAD + (this.frenteZ ? 0 : Math.PI);
    const l = Math.hypot(p[0] - e[0], p[2] - e[2]) || 1;
    return ((p[0] - e[0]) * Math.sin(y) + (p[2] - e[2]) * Math.cos(y)) / l;
  }
  _cercar(p, eu, m, d) {
    const R = this.alcance + 1.6 + eu.raio + m.raio;
    const a = Math.atan2(eu.pe[2] - m.pe[2], eu.pe[0] - m.pe[0]);
    if (d > this.alcance + 4) return void this.irAte(p, { chegar: R });
    if (this._andador?.aAndar && this._trocar > this._t && this._trocar - this._t < 1.4)
      return void this._virar(m.pe, 0.8);
    if (Math.random() < 0.15) this._lado = -this._lado;
    this._trocar = this._t + 0.9 + Math.random() * 0.5;
    const b = a + this._lado * (0.5 + Math.random() * 0.4);
    const q = [m.pe[0] + Math.cos(b) * R, m.pe[1], m.pe[2] + Math.sin(b) * R];
    const n = navegacaoEm(this.arvore, eu.pe);
    if (n && !n.aDireito(eu.pe, q, eu.raio)) {
      this._lado = -this._lado;
      this._parar();
      this._virar(m.pe);
      return;
    }
    this.irAte(q, { ritmo: 0.55, chegar: 0.3 });
  }
  _deLonge(p, eu, m, d) {
    if (d > this.alcance || !this.aVer)
      return void this.irAte(p, { chegar: this.alcance * 0.85 + eu.raio + m.raio });
    if (d < this.alcance * 0.35 && this._espera > 0.2) {
      // perto demais: recua, se houver para onde
      const l = dist2(eu.pe, m.pe) || 1;
      const q = [
        eu.pe[0] + ((eu.pe[0] - m.pe[0]) / l) * 2.5,
        eu.pe[1],
        eu.pe[2] + ((eu.pe[2] - m.pe[2]) / l) * 2.5,
      ];
      const n = navegacaoEm(this.arvore, eu.pe);
      if (!n || n.aDireito(eu.pe, q, eu.raio)) return void this.irAte(q, { chegar: 0.3 });
    }
    if (this._espera <= 0) {
      this._parar();
      this._virar(m.pe, 1.5);
      if (this._deFrente(m.pe) > 0.9 && this._pedirVez()) this._comecar();
      return;
    }
    if (!this._andador?.aAndar) this._virar(m.pe);
  }
  _comecar() {
    this._parar();
    this.mudar("prepara");
    this._tocarUma("atacar");
    this.emitir("preparou", this.presa);
  }
  _prepara() {
    const p = this.presa;
    if (!p?.arvore || p.morto) return void this.mudar("persegue");
    if (this._t < this.preparar * 0.65) this._virar(this._corpoDe(p).pe, 0.7); // no fim já não vira: dá para se desviar
    if (this._t < this.preparar) return;
    this.golpe(p);
    if (!this.arvore) return;
    this._espera = this.intervalo * (0.85 + Math.random() * 0.3);
    this.mudar("recupera");
  }
  /** O golpe em si. Redefine-o para um ataque teu. */
  golpe(p) {
    const eu = this.agita();
    const m = this._corpoDe(p);
    if (this.ataque === "longe") {
      const n =
        this.projetil && this.arvore.cenas.cenas.has(this.projetil)
          ? this.arvore.cenas.criar({ cena: this.projetil })
          : new Projetil("Tiro");
      const y = this.rot[1] * RAD + (this.frenteZ ? 0 : Math.PI);
      const o = [
        eu.pe[0] + Math.sin(y) * (eu.raio + 0.25),
        eu.pe[1] + eu.altura * 0.68,
        eu.pe[2] + Math.cos(y) * (eu.raio + 0.25),
      ];
      const alvo = [m.pe[0], m.pe[1] + m.altura * 0.55, m.pe[2]];
      const v = n.velocidade || 14;
      const u = p.aAndarA ?? [0, 0];
      let t = dist2(o, alvo) / v;
      n.dano = this.dano;
      n.empurrao = this.empurrao;
      // aponta para onde ele vai estar, e mais alto se o projétil cair
      for (let i = 0; i < 3; i++)
        t = Math.min(
          2.5,
          Math.hypot(
            alvo[0] + u[0] * t * this.pontaria - o[0],
            alvo[2] + u[1] * t * this.pontaria - o[2],
          ) / v,
        );
      const k = t * this.pontaria;
      const dir = [
        alvo[0] + u[0] * k - o[0],
        alvo[1] - o[1] + 0.5 * (n.gravidade ?? 0) * t * t,
        alvo[2] + u[1] * k - o[2],
      ];
      (this.arvore.cena ?? this.pai).juntar(n);
      n.porEm?.(...o);
      n.lancar?.(dir, this);
      this.emitir("atacou", p, n);
      return;
    }
    const d = dist2(eu.pe, m.pe) - eu.raio - m.raio;
    const certo =
      d <= this.alcance * 1.15 &&
      this._deFrente(m.pe) > 0.4 &&
      Math.abs(m.pe[1] - eu.pe[1]) < eu.altura;
    if (certo) atingir(p, this.dano, { de: this, empurrao: this.empurrao });
    this.emitir("atacou", p, certo);
  }
  _recupera() {
    if (this._t > Math.max(0.3, Math.min(0.6, this.intervalo * 0.4))) this.mudar("persegue");
  }
  _procura() {
    if (this._haQuanto > this.memoria + 1) {
      this.esquecer();
      return void this.mudar("volta");
    }
    if (this._andador?.aAndar || this._espera > 0) return;
    if (this._aCaminho) {
      this._aCaminho = false;
      this._espera = 0.7;
      return;
    }
    const p = this._acaso(this._ultimo, 5);
    if (p) {
      this._aCaminho = true;
      this.irAte(p, { ritmo: 0.7 });
    }
  }
  _volta() {
    if (!this._regressa) {
      this._regressa = true;
      this._aCaminho = false;
      const p = this.ronda === "pontos" ? null : this.casa;
      if (p) this.irAte(p, { ritmo: Math.min(1, this.ritmoRonda * 1.3), chegar: 0.7 });
      else this._parar();
      return;
    }
    if (this._andador?.aAndar && this._t < 60) return;
    this._regressa = false;
    this.mudar("ronda");
  }
  _foge() {
    const p = this.presa;
    if (!p?.arvore || p.morto || (this._t > 3 && dist2(this.mundo, p.mundo) > this.ve * 1.2)) {
      this._ignora = 2;
      this.esquecer();
      return void this.mudar("volta");
    }
    if (this._andador?.aAndar && this._t < (this._novo ?? 0)) return;
    this._novo = this._t + 1.6;
    const e = this.agita().pe;
    const q = p.mundo;
    let melhor = null;
    let nota = -Infinity;
    for (let i = 0; i < 10; i++) {
      const s = this._acaso(e, 12);
      if (!s) continue;
      const l =
        dist2(s, q) -
        (((s[0] - e[0]) * (q[0] - e[0]) + (s[2] - e[2]) * (q[2] - e[2])) /
          (dist2(s, e) * dist2(e, q) || 1)) *
          5;
      if (l > nota) {
        nota = l;
        melhor = s;
      }
    }
    if (melhor) this.irAte(melhor);
  }
  _atordoado() {
    this._parar();
    if (this._t > this.atordoa) {
      if (this.presa) this.mudar("persegue");
      else this.mudar("ronda");
    }
  }
  _parar() {
    if (this._andador?.aAndar) this._andador.parar();
    else this.querer = [0, 0];
  }

  levar(dano, opcoes = {}) {
    if (!super.levar(dano, opcoes)) return false;
    if (this.morto) {
      this._largarVez();
      this._parar();
      this.mudar("morto");
      this._tocarUma("morrer");
      this.corpo?.remover();
      this.corpo = null; // já ninguém tropeça nele
      return true;
    }
    if (this.atordoa > 0) {
      this._tocarUma("levar");
      this.mudar("atordoado");
    }
    const de = opcoes.de;
    if (!this.presa && de && de !== this && !(de instanceof Inimigo) && de.mundo)
      this.perseguir(de);
    return true;
  }
  _tocarUma(qual) {
    this._mod ??= this.encontrar((n) => n.modelo && n.tocar);
    const m = this._mod;
    const dado = { atacar: this.animAtacar, levar: this.animLevar, morrer: this.animMorrer }[qual];
    if (!m?.modelo) return;
    if (m._estados) return void (m._estados.tem(qual) && m._estados.ligar(qual));
    const nome =
      dado && m.animacoes.includes(dado) ? dado : m.animacoes.find((a) => GESTOS[qual].test(a));
    if (!nome) return;
    const dura = m.modelo.duracao(nome);
    // o gesto acaba com o golpe: acelera-se ou atrasa-se para bater certo com o tempo de aviso
    const vel =
      qual === "atacar" && dura && this.preparar > 0
        ? Math.max(0.5, Math.min(3, (dura * 0.5) / this.preparar))
        : 1;
    m.tocar(nome, { ciclo: false, reiniciar: true, fade: 0.08, velocidade: vel });
    this._gesto = qual === "morrer" ? Infinity : dura ? dura / vel : 0.4;
    this._comecouGesto = this.jogo.render.tempo;
  }
  _animar(correr) {
    if (this._gesto && this.jogo.render.tempo - this._comecouGesto < this._gesto) return;
    this._gesto = 0;
    super._animar(correr);
  }

  riscos() {
    const m = this.agita();
    const [x, y, z] = m.pe;
    const h = y + m.altura * 0.88;
    const s = [];
    const yaw = this.rot[1] * RAD + (this.frenteZ ? 0 : Math.PI);
    const meio = Math.min(180, this.angulo / 2) * RAD;
    const N = 16;
    const p = (a, r, alt) => [x + Math.sin(a) * r, alt, z + Math.cos(a) * r];
    for (let i = 0; i < N; i++)
      s.push([
        p(yaw - meio + (2 * meio * i) / N, this.ve, h),
        p(yaw - meio + (2 * meio * (i + 1)) / N, this.ve, h),
        "#ffd84a",
      ]);
    if (this.angulo < 360)
      s.push(
        [[x, h, z], p(yaw - meio, this.ve, h), "#ffd84a"],
        [[x, h, z], p(yaw + meio, this.ve, h), "#ffd84a"],
      );
    const roda = (r, cor) => {
      for (let i = 0; i < 32; i++)
        s.push([p((i * Math.PI) / 16, r, y + 0.05), p(((i + 1) * Math.PI) / 16, r, y + 0.05), cor]);
    };
    if (this.ouve > 0) roda(this.ouve, "#5ed0ff");
    if (this.ataque !== "nenhum") roda(this.alcance + m.raio, "#ff5a4a");
    if (this.ronda === "vagueia") roda(this.raioRonda, "#35c26a");
    if (this.ronda === "pontos" && this.pontos) {
      const l =
        this.obter(this.pontos)
          ?.filhos.filter((n) => n.mundo)
          .map((n) => n.mundo) ?? [];
      l.forEach((q, i) => l.length > 1 && s.push([q, l[(i + 1) % l.length], "#35c26a"]));
    }
    return s;
  }
}

const GESTOS = {
  atacar: /atac|attack|punch|slash|soco|golpe|swing/i,
  levar: /levar|hit|hurt|dano|damage/i,
  morrer: /morr|die|death|dead/i,
};
