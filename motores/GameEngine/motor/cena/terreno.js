// Terreno: o chão do mundo, com relevo, pintura, escultura e marcas.
import { No3D, P } from "./no3d.js";
import { TIPOS_DE_CHAO, SUPERFICIE_COM_MARCAS, valoresDoChao, usarCampo } from "./fluidos.js";
import { criarTerreno } from "../extras/terreno.js";
import { cacheDe, ligarContactos } from "./visuais.js";
import { triangulosDe, decompor, ponto, inversa } from "./contas.js";
import { t } from "../core/lingua.js";
import { Dispersao } from "./dispersao.js";

export class Terreno extends No3D {
  static juntavel = false;
  static descricao =
    "Terreno gerado por uma semente (a mesma dá sempre a mesma paisagem), que se esculpe e pinta à mão por cima. O mar fica em y = 0.";
  static props = {
    semente: P.inteiro(1, { grupo: "Terreno", min: 0, max: 999999 }),
    tamanho: P.numero(90, { grupo: "Terreno", min: 4, max: 2000, passo: 1, unidade: "m" }),
    divisoes: P.inteiro(90, {
      grupo: "Terreno",
      min: 4,
      max: 400,
      rotulo: "Divisões",
      dica: "Os triângulos são divisões × divisões × 2.",
    }),
    altura: P.numero(9, { grupo: "Terreno", min: 0, max: 500, passo: 0.5, unidade: "m" }),
    relevo: P.numero(26, {
      grupo: "Terreno",
      min: 1,
      max: 500,
      passo: 1,
      unidade: "m",
      rotulo: "Largura dos montes",
    }),
    ilha: P.sim(true, { grupo: "Terreno", dica: "As bordas descem para o mar." }),
    escultura: P.recurso("json", {
      grupo: "Terreno",
      dica: "Um ficheiro .terreno.json com o que foi esculpido e pintado à mão. Nasce sozinho à primeira pincelada. Dois terrenos com o mesmo ficheiro ficam com a mesma escultura.",
    }),
    areia: P.cor("#d9c58c", { grupo: "Cores" }),
    relva: P.cor("#5f9a45", { grupo: "Cores" }),
    mata: P.cor("#3f7a38", { grupo: "Cores" }),
    rocha: P.cor("#7d776e", { grupo: "Cores" }),
    neve: P.cor("#eef2f6", { grupo: "Cores" }),
    fundo: P.cor("#a89468", { grupo: "Cores", rotulo: "Fundo do mar" }),
    ruido: P.numero(0, {
      grupo: "Cores",
      min: 0,
      max: 1,
      passo: 0.05,
      rotulo: "Grão",
      dica: "Ruído procedural na cor e na luz: o chão liso ganha terra, areia e pedra.",
    }),
    escalaRuido: P.numero(1, {
      grupo: "Cores",
      min: 0.05,
      max: 50,
      passo: 0.05,
      unidade: "m",
      rotulo: "Tamanho do grão",
    }),
    marcas: P.opcao("nenhum", TIPOS_DE_CHAO, {
      grupo: "Cores",
      rotulo: "Guarda pegadas",
      dica: "O chão fica marcado por quem anda e pelo que rola.",
    }),
    colisao: P.sim(true, { grupo: "Física", rotulo: "Colisão" }),
  };
  static recursos = (p) => (p.escultura ? [p.escultura] : []);
  construir() {
    const r = this.jogo.render;
    const { areia, relva, mata, rocha, neve, fundo } = this;
    this.dados = criarTerreno({
      tamanho: this.tamanho,
      divisoes: Math.round(this.divisoes),
      semente: this.semente,
      altura: this.altura,
      escala: this.relevo,
      ilha: this.ilha,
      escultura:
        this._tocado?.lerEscultura() ??
        (this.escultura ? this.jogo.recursos.get(this.escultura) : null),
      cores: { areia, relva, mata, rocha, neve, fundo },
    });
    this.geo = this.dados.malha;
    this.objetos = [
      r.criar(
        this.geo,
        (cacheDe(r)[
          "terreno" +
            (this.ruido > 0 ? this.ruido + "|" + this.escalaRuido : "") +
            (this.marcas !== "nenhum" ? this.marcas : "")
        ] ??= r.material({
          brilho: 0,
          ruido: this.ruido,
          escalaRuido: this.escalaRuido,
          ...(this.marcas !== "nenhum"
            ? { superficie: SUPERFICIE_COM_MARCAS, uniforms: valoresDoChao(r, this.marcas) }
            : null),
        })),
      ),
    ];
    if (this.marcas !== "nenhum") this._largaMarcas = usarCampo(this, "marcas");
    this.colocado();
    this._porCorpo();
    this.arvore._porNoGrupo("_terreno", this);
  }
  _porCorpo() {
    const f = this.jogo.fisica;
    this.corpo?.remover();
    this.corpo = null;
    if (f && this.colisao)
      this.corpo = ligarContactos(
        f.criarMalha({
          ...triangulosDe(
            { posicao: this.dados.colisao.vertices, indices: this.dados.colisao.indices },
            this.matriz,
          ),
          dados: this,
        }),
      );
  }
  desconstruir() {
    this.arvore?._tirarDoGrupo("_terreno", this);
    this._largaMarcas?.();
    this._largaMarcas = null;
    if (this.geo) this.jogo.render.libertarMalha(this.geo);
    this.corpo?.remover();
    this.corpo = this.objetos = this.geo = null;
  }
  colocado() {
    const o = this.objetos?.[0];
    if (!o) return;
    decompor(this._m, o.t, o.t, o.e, 0, 0, 4, 0);
    o._escrever();
    this._inv = null;
  }
  mostrar(v) {
    if (this.objetos) this.objetos[0].visivel = v;
  }
  /** Altura do chão, no mundo, por baixo de um ponto. Fora do terreno devolve -Infinity. */
  alturaEm(x, z) {
    if (!this.dados) return -Infinity;
    const l = ponto((this._inv ??= inversa(this._m)), [x, 0, z]);
    const meio = this.tamanho / 2;
    if (Math.abs(l[0]) > meio || Math.abs(l[2]) > meio) return -Infinity;
    return ponto(this._m, [l[0], this.dados.alturaEm(l[0], l[2]), l[2]])[1];
  }
  /** O chão que está por baixo de um ponto do mundo: "areia", "relva", "mata", "rocha", "neve", "fundo", ou a cor com que foi pintado. Fora do terreno, null. */
  chaoEm(x, z) {
    if (!this.dados) return null;
    const l = ponto((this._inv ??= inversa(this._m)), [x, 0, z]);
    const meio = this.tamanho / 2;
    return Math.abs(l[0]) > meio || Math.abs(l[2]) > meio ? null : this.dados.chaoEm(l[0], l[2]);
  }
  /** Onde um raio (no mundo) toca neste terreno: { ponto, distancia } ou null. Não vê o que está por cima dele. */
  raio(origem, direcao, max = 4000) {
    if (!this.dados) return null;
    const inv = (this._inv ??= inversa(this._m));
    const o = ponto(inv, origem);
    const f = ponto(
      inv,
      [0, 1, 2].map((i) => origem[i] + direcao[i]),
    );
    const d = [f[0] - o[0], f[1] - o[1], f[2] - o[2]];
    const k = Math.hypot(...d);
    const c = Math.hypot(...direcao);
    if (!(k > 0)) return null;
    const t = this.dados.raio(
      o,
      d.map((v) => v / k),
      (max * k) / c,
    );
    return t === Infinity
      ? null
      : {
          ponto: ponto(
            this._m,
            [0, 1, 2].map((i) => o[i] + (d[i] / k) * t),
          ),
          distancia: (t * c) / k,
        };
  }
  /**
   * Uma pincelada no mundo, também durante o jogo: terreno.esculpir(x, z, { modo: "descer", raio: 2, forca: 0.5 }).
   * modo: subir, descer, alisar, aplanar (alvo: altura no mundo), rugoso, pintar (tinta: "relva" ou "#rrggbb"), repor. Ver o GUIA.
   * A colisão e o que está espalhado por cima acertam-se no fim da imagem, uma só vez. Uma Navegacao precisa de refazer().
   */
  esculpir(x, z, { raio = 5, forca, alvo = null, ate = null, alvoAte = null, ...resto } = {}) {
    if (!this.dados) return false;
    const inv = (this._inv ??= inversa(this._m));
    const l = ponto(inv, [x, 0, z]);
    const k = Math.hypot(inv[0], inv[1], inv[2]);
    const ky = Math.hypot(inv[4], inv[5], inv[6]);
    if (forca !== undefined)
      resto.forca = ["subir", "descer", "rugoso"].includes(resto.modo ?? "subir")
        ? forca * ky
        : forca;
    return this._mudou(
      this.dados.esculpir(l[0], l[2], {
        raio: raio * k,
        alvo: alvo === null ? null : ponto(inv, [x, alvo, z])[1],
        ate: ate && ((q) => [q[0], q[2]])(ponto(inv, [ate[0], 0, ate[1]])),
        alvoAte: ate && alvoAte !== null ? ponto(inv, [ate[0], alvoAte, ate[1]])[1] : null,
        ocultador: false,
        ...resto,
      }),
    );
  }
  _mudarLeve(nome) {
    if (nome === "escultura") this._tocado = null;
    return false;
  }
  /** O que está esculpido e pintado agora, para guardar (num ficheiro .terreno.json, ou no save). */
  lerEscultura() {
    return this.dados?.lerEscultura() ?? {};
  }
  /** Troca a escultura toda pela que veio de lerEscultura(). */
  porEscultura(escultura) {
    return this.dados ? this._mudou(this.dados.porEscultura(escultura)) : false;
  }
  _mudou(r) {
    if (!r) return false;
    this._tocado = this.dados; // mudar outra propriedade refaz o terreno: não se perde o que foi escavado
    this.jogo.render.atualizarParte(this.geo, r.partes);
    if (!this._porAcertar) {
      this._porAcertar = true;
      this.arvore.depois(() => {
        this._porAcertar = false;
        if (this.arvore && this.dados) this._acertar();
      });
    }
    return true;
  }
  _acertar() {
    this.dados.ocultar();
    this.jogo.render.atualizarParte(this.geo, []);
    if (!this._semCorpo) this._porCorpo();
    (function ver(n, t) {
      if (typeof n._assentar === "function") n._assentar(t);
      n.filhos.forEach((f) => ver(f, t));
    })(this.arvore.raiz, this);
  }
}
