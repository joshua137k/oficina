// Navegacao: o mapa de por onde se pode andar, saltar, cair e trepar.
import { No3D, P } from "./no3d.js";
import { criarNavegacao } from "../extras/navegacao.js";
import { CorpoAnimado, CorpoDinamico } from "./corpos.js";
import { cacheDe } from "./visuais.js";
import { malhaDasPassagens } from "./ligacoes.js";

export const RAD = Math.PI / 180;

export const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);

export class Navegacao extends No3D {
  static juntavel = false;
  static marca = "navegacao";
  static descricao =
    "O mapa de por onde se anda a pé, lido sozinho da colisão da cena: rampas, andares, portas. Um por zona do jogo. Sem ele os inimigos vão a direito e só se desviam do que têm à frente.";
  static props = {
    tamanho: P.vetor([40, 8, 40], {
      grupo: "Navegação",
      min: 1,
      unidade: "m",
      dica: "A caixa que se lê, à volta do nó. A altura tem de apanhar o chão e os andares de cima.",
    }),
    casa: P.numero(0.3, {
      grupo: "Navegação",
      min: 0.1,
      max: 4,
      passo: 0.05,
      unidade: "m",
      rotulo: "Tamanho da casa",
      dica: "Mais pequena vê melhor as portas, e demora mais a ler.",
    }),
    altura: P.numero(1.8, {
      grupo: "Navegação",
      min: 0.2,
      max: 20,
      unidade: "m",
      rotulo: "Altura de quem anda",
    }),
    degrau: P.numero(0.35, {
      grupo: "Navegação",
      min: 0,
      max: 3,
      passo: 0.05,
      unidade: "m",
      rotulo: "Maior degrau",
    }),
    inclinacao: P.numero(45, {
      grupo: "Navegação",
      min: 1,
      max: 80,
      passo: 1,
      unidade: "°",
      rotulo: "Maior inclinação",
    }),
    saltar: P.numero(0, {
      grupo: "Saltos",
      min: 0,
      max: 20,
      passo: 0.1,
      unidade: "m",
      rotulo: "Saltar buracos até",
      dica: "0: ninguém salta buracos. Cada um só salta os que a sua força e a sua velocidade deixam.",
    }),
    cair: P.numero(0, {
      grupo: "Saltos",
      min: 0,
      max: 50,
      passo: 0.1,
      unidade: "m",
      rotulo: "Descer de um salto até",
      dica: "De que altura se deixam cair para cortar caminho.",
    }),
    trepar: P.numero(0, {
      grupo: "Saltos",
      min: 0,
      max: 20,
      passo: 0.1,
      unidade: "m",
      rotulo: "Saltar para cima até",
      dica: "A altura de um muro ou de um caixote fixo para onde sobem de um salto.",
    }),
    pintar: P.sim(false, {
      grupo: "Navegação",
      rotulo: "Mostrar no jogo",
      dica: "Pinta de verde por onde se pode andar, e de azul os saltos e as escadas.",
    }),
  };
  static sinais = ["pronta"];
  static leves = ["pintar"];
  entrar() {
    super.entrar();
    this.arvore._porNoGrupo("_navegacao", this);
  }
  sair() {
    this.arvore?._tirarDoGrupo("_navegacao", this);
    super.sair();
  }
  construir() {
    this.nav = null;
    this._passos = 0;
    this._tapam = new Map();
    this._ver = 0;
    this._chavePassagens = "[]";
  }
  desconstruir() {
    this.nav = null;
    this._tapam = null;
    this._tirarDesenho();
  }
  _caixa() {
    const [x, y, z] = this.mundo;
    const t = this.tamanho;
    return {
      min: [x - t[0] / 2, y - t[1] / 2, z - t[2] / 2],
      max: [x + t[0] / 2, y + t[1] / 2, z + t[2] / 2],
    };
  }
  cobre(p) {
    const { min, max } = this._limites ?? this._caixa();
    return (
      p[0] >= min[0] &&
      p[0] <= max[0] &&
      p[2] >= min[2] &&
      p[2] <= max[2] &&
      p[1] >= min[1] - 1 &&
      p[1] <= max[1] + 1
    );
  }
  get pronta() {
    return this.nav?.pronta ?? false;
  }
  /** Lê o mundo outra vez: chama-o quando o cenário fixo mudar. Portas e caixotes não precisam. */
  refazer() {
    this.construir();
    return this;
  }
  /** { pontos, completo, comprimento } ou null. */
  caminho(de, ate, opcoes) {
    return this.nav?.caminho(de, ate, opcoes) ?? null;
  }
  acaso(de, distancia, opcoes) {
    return this.nav?.acaso(de, distancia, opcoes) ?? null;
  }

  atualizar(dt) {
    const f = this.jogo.fisica;
    if (!f?.d3) return;
    if (!this.nav) {
      if (++this._passos < 3) return; // a física só conhece os corpos depois do primeiro passo
      const aGerar = (n) => n.aGerar === true || n.filhos.some(aGerar);
      if (this._passos % 10 && this._passos > 3) return;
      if (aGerar(this.arvore.raiz)) return;
      this._limites = this._caixa();
      this.nav = criarNavegacao({
        ...this._limites,
        celula: this.casa,
        altura: this.altura,
        degrau: this.degrau,
        inclinacao: this.inclinacao,
        saltos: { saltar: this.saltar, cair: this.cair, trepar: this.trepar },
        raio: (o, d, m) => f.raio(o, d, m, null, { fixos: true }),
        aceita: (c) => {
          for (let n = c?.dados; n; n = n.pai) if (n.emGrupo?.("sem_navegacao")) return false;
          return true;
        },
      });
    }
    if (!this.nav.pronta) {
      if (this.nav.ler(this._passos++ < 30 ? 8 : 4)) {
        this._tapar();
        this._juntarPassagens();
        this.emitir("pronta");
      }
      return;
    }
    if ((this._ver -= dt) > 0) return;
    this._ver = 0.4;
    this._tapar();
    this._juntarPassagens();
    if (this.pintar) this._desenhar();
    else this._tirarDesenho();
  }
  // as escadas e as ligações da cena, quando mudam
  _juntarPassagens() {
    const lista = [...(this.arvore._grupos.get("_passagens") ?? [])]
      .flatMap((n) => n.passagens())
      .filter((p) => this.cobre(p.a) && this.cobre(p.b));
    const chave = JSON.stringify(
      lista.map((p) =>
        [p.tipo, p.a, p.b, p.custo]
          .flat()
          .map((v) => (typeof v === "number" ? Math.round(v * 20) : v)),
      ),
    );
    if (chave === this._chavePassagens) return;
    this._chavePassagens = chave;
    for (const nome of new Set(this.nav.porPassagens(lista).map((p) => p.dados.no.caminho)))
      console.warn(
        `${this.nome}: «${nome}» não tem chão livre numa das pontas. Os inimigos não a usam.`,
      );
  }
  // portas, caixotes e barris: enquanto estão parados, tapam o sítio onde estão
  _tapar() {
    const visto = new Set();
    for (const n of this.arvore._grupos.get("_mexe") ?? []) {
      if (!(n instanceof CorpoAnimado || n instanceof CorpoDinamico) || !n.corpo || n.equipa)
        continue;
      const m = n.matriz;
      const t = n.tamanho;
      const c = n.centro;
      const meio = [0, 1, 2].map(
        (k) => m[12 + k] + m[k] * c[0] + m[4 + k] * c[1] + m[8 + k] * c[2],
      );
      const lado = [0, 1, 2].map(
        (k) => (Math.abs(m[k]) * t[0] + Math.abs(m[4 + k]) * t[1] + Math.abs(m[8 + k]) * t[2]) / 2,
      );
      if (!this.cobre(meio)) continue;
      visto.add(n);
      const eu = this._tapam.get(n);
      const chave = meio
        .concat(lado)
        .map((v) => Math.round(v * 20))
        .join();
      if (eu?.chave === chave) {
        if (!eu.posto && ++eu.quieto >= 2) {
          this.nav.tapar(eu.de, eu.ate);
          eu.posto = true;
        }
        continue;
      }
      if (eu?.posto) this.nav.tapar(eu.de, eu.ate, false);
      // a folga de quem anda: uma casa de cada lado
      this._tapam.set(n, {
        chave,
        quieto: eu ? 0 : 2,
        posto: false,
        de: meio.map((v, k) => v - lado[k] - (k === 1 ? 0 : 0.3)),
        ate: meio.map((v, k) => v + lado[k] + (k === 1 ? 0 : 0.3)),
      });
      if (!eu) {
        const e = this._tapam.get(n);
        this.nav.tapar(e.de, e.ate);
        e.posto = true;
      }
    }
    for (const [n, e] of this._tapam)
      if (!visto.has(n)) {
        if (e.posto) this.nav.tapar(e.de, e.ate, false);
        this._tapam.delete(n);
      }
  }
  _desenhar() {
    if (this._vDesenho === this.nav.versao) return;
    this._tirarDesenho();
    this._vDesenho = this.nav.versao;
    const v = [[], []];
    const c = this.casa * 0.42;
    this.nav.percorrer((x, y, z, folga, tapada) => v[tapada ? 1 : 0].push([x, y + 0.04, z]), 0.36);
    const r = this.jogo.render;
    this._pintado = v.map((l, i) => {
      if (!l.length) return null;
      const posicao = new Float32Array(l.length * 12);
      const indices = new Uint32Array(l.length * 6);
      const normal = new Float32Array(l.length * 12);
      l.forEach(([x, y, z], n) => {
        posicao.set([x - c, y, z - c, x - c, y, z + c, x + c, y, z + c, x + c, y, z - c], n * 12);
        indices.set(
          [0, 1, 2, 0, 2, 3].map((k) => k + n * 4),
          n * 6,
        );
        for (let k = 0; k < 4; k++) normal[n * 12 + k * 3 + 1] = 1;
      });
      const malha = { posicao, normal, uv: new Float32Array(l.length * 8), indices };
      return {
        malha,
        obj: r
          .criar(
            malha,
            (cacheDe(r)["navegacao" + i] ??= r.material({ transparente: true, emissivo: 0.5 })),
            { sombra: false },
          )
          .cor(i ? "#e0482f" : "#35c26a", 0.4),
      };
    });
    if (!this.nav.passagens.length) return;
    const malha = malhaDasPassagens(this.nav.passagens);
    this._pintado.push({
      malha,
      obj: r
        .criar(malha, (cacheDe(r).navegacaoSaltos ??= r.material({ emissivo: 1 })), {
          sombra: false,
        })
        .cor("#4fb3e0"),
    });
  }
  _tirarDesenho() {
    for (const p of this._pintado ?? [])
      if (p) {
        p.obj.remover();
        this.jogo.render.libertarMalha(p.malha);
      }
    this._pintado = null;
    this._vDesenho = -1;
  }
  riscos() {
    const { min: a, max: b } = this._caixa();
    const s = [];
    const v = (i) => [i & 1 ? b[0] : a[0], i & 2 ? b[1] : a[1], i & 4 ? b[2] : a[2]];
    for (let i = 0; i < 8; i++)
      for (const k of [1, 2, 4]) if (!(i & k)) s.push([v(i), v(i | k), "#35c26a"]);
    return s;
  }
}
