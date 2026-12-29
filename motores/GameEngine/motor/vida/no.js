// O nó Habitat: um pedaço de mundo vivo da biblioteca VIDA dentro de uma cena.
// Usa-se pondo "motor/vida/no.js" em "modulos", no projeto.json (a Oficina faz isso no menu Projeto).
import { No3D, P, registarTipo, Sol } from "../cena/index.js";
import { criarVida } from "./index.js";
import {
  corLinear,
  criarBichos,
  criarErva,
  malhaAgua,
  malhaChao,
  mistura,
  plantar,
} from "./desenho.js";

const vida = await criarVida();
const CORES = {
  savana: ["#a39a55", "#b3a75a"],
  temperadoOceanico: ["#5f7a3c", "#7d9a4c"],
  mediterranico: ["#93894f", "#a3a05c"],
  boreal: ["#5d6b45", "#75864e"],
  tundra: ["#85835f", "#969a68"],
  estepe: ["#a99c5e", "#b9ac66"],
  deserto: ["#d2b67c", "#b5a468"],
  tropicalHumido: ["#4c6535", "#5f8a3f"],
};
const lerEspecies = (t) => {
  const l = t
    .split(/[,;\n]+/)
    .map((x) => x.trim().match(/^([A-Za-z]+)\s*[x×]?\s*(\d*)$/))
    .filter(Boolean)
    .map((m) => ({ id: m[1], ...(m[2] ? { quantos: +m[2] } : {}) }));
  return l.length ? l : "auto";
};

export class Habitat extends No3D {
  static juntavel = false;
  static descricao =
    "Um sítio vivo com base científica: relevo, clima, plantas e animais que comem, bebem, caçam e fogem. O centro do mapa fica na posição do nó; a rotação e a escala não contam.";
  static props = {
    semente: P.texto("vale", {
      grupo: "Lugar do mundo",
      dica: "A mesma semente dá sempre o mesmo sítio.",
    }),
    clima: P.opcao("temperadoOceanico", Object.keys(CORES), { grupo: "Lugar do mundo" }),
    relevo: P.numero(34, { grupo: "Lugar do mundo", min: 0, max: 300, passo: 1, unidade: "m" }),
    dia: P.inteiro(170, { grupo: "Lugar do mundo", min: 1, max: 365, rotulo: "Dia do ano" }),
    hora: P.numero(9, { grupo: "Lugar do mundo", min: 0, max: 24, passo: 0.5, unidade: "h" }),
    minutosPorDia: P.numero(24, {
      grupo: "Lugar do mundo",
      min: 1,
      max: 1440,
      passo: 1,
      unidade: "min",
      rotulo: "Um dia dura",
    }),
    moverSol: P.sim(true, {
      grupo: "Lugar do mundo",
      rotulo: "O sol segue a hora",
      dica: "Mexe o primeiro nó Sol da cena.",
    }),
    especies: P.texto("", {
      grupo: "Quem lá vive",
      rotulo: "Animais",
      dica: "Vazio: os que vivem nesse clima. Ou por exemplo: lobo 3, veado 12, coelho 30",
    }),
    limite: P.inteiro(120, {
      grupo: "Quem lá vive",
      min: 0,
      max: 600,
      rotulo: "Máximo de animais",
    }),
    mana: P.sim(false, {
      grupo: "Quem lá vive",
      rotulo: "Mundo com magia",
      dica: "Precisa dela para dragões, slimes, golems...",
    }),
    grupoTemido: P.texto("jogador", {
      grupo: "Quem lá vive",
      rotulo: "Dão pelo grupo",
      dica: "Os animais fogem ou enfrentam os nós deste grupo.",
    }),
    arvores: P.inteiro(3, {
      grupo: "Plantas",
      min: 0,
      max: 10,
      rotulo: "Árvores por zona",
      dica: "Menos árvores para telemóveis fracos.",
    }),
    detalheAte: P.numero(24, {
      grupo: "Plantas",
      min: 5,
      max: 120,
      passo: 1,
      unidade: "m",
      rotulo: "Árvores detalhadas até",
      dica: "Mais longe, a árvore é uma forma simples. 24 m serve para telemóveis; 45 m fica melhor no PC.",
    }),
    erva: P.sim(true, { grupo: "Plantas", rotulo: "Erva à volta da câmara" }),
    divisoes: P.inteiro(100, { grupo: "Plantas", min: 20, max: 200, rotulo: "Detalhe do chão" }),
    colisao: P.sim(true, { grupo: "Física", rotulo: "Colisão" }),
  };
  static sinais = ["aconteceu", "atacou"];
  // o que se vê no editor: o sítio e os animais, parados
  static leves = [...No3D.leves, "moverSol", "minutosPorDia", "grupoTemido"];

  construir() {
    const r = this.jogo.render;
    const [chao, verde] = CORES[this.clima];
    const h = (this.habitat = vida.habitat({
      semente: this.semente,
      clima: this.clima,
      mana: this.mana ? 1 : 0,
      especies: lerEspecies(this.especies),
      hora: this.hora % 24,
      dia: this.dia,
      limite: this.limite,
      escala: 1440 / this.minutosPorDia,
      geologia: { relevo: this.relevo },
    }));
    const m = this.mundo;
    const O = (this._origem = [m[0] - h.tamanho / 2, m[1], m[2] - h.tamanho / 2]);
    this.tamanho = h.tamanho;
    const cena = (this._cena = { render: r, mate: r.material({ brilho: 0 }), origem: O });
    const erva = h.camada("erva").valores;
    const folhas = h.camada("folhas").valores;
    const agua = h.camada("agua").valores;
    const neve = h.camada("neve").valores;
    const c0 = corLinear(chao);
    const terra = corLinear("#8f7a58");
    const sombra = corLinear("#5b5236");
    const branco = corLinear("#eef2f6");
    const areia = corLinear("#a8966a");
    const limite = h.casas - 1;
    const geo = malhaChao({
      tamanho: h.tamanho,
      divisoes: Math.round(this.divisoes),
      altura: (x, z) => h.altura(x, z),
      corDe: (x, z) => {
        const c =
          Math.min(limite, Math.floor(z / h.celula)) * h.casas +
          Math.min(limite, Math.floor(x / h.celula));
        if (agua[c]) return areia;
        const cor = mistura(
          mistura(terra, c0, Math.min(1, erva[c] / 130)),
          sombra,
          Math.min(0.45, folhas[c] / 900),
        );
        return neve[c] > 5 ? mistura(cor, branco, Math.min(0.9, neve[c] / 40)) : cor;
      },
    });
    this._malhas = [geo];
    this.objetos = [r.criar(geo, cena.mate, { pos: O })];
    const mar = malhaAgua(h);
    if (mar) {
      this._malhas.push(mar);
      this.objetos.push(
        r.criar(
          mar,
          r.material({
            brilho: 0.8,
            transparente: true,
            superficie: "void superficie(inout Superficie s){ s.alfa = 0.8; }",
          }),
          { pos: O, sombra: false },
        ),
      );
    }
    if (this.arvores) {
      const p = plantar(cena, vida, h, {
        porCasa: Math.round(this.arvores),
        minimo: 1.5,
        perto: this.detalheAte,
        longe: this.editor ? 4000 : 320,
      });
      this.objetos.push(...p.objetos);
      this._malhas.push(...p.malhas);
    }
    this._erva = this.erva ? criarErva(cena, h, verde) : null;
    this._fabrica = criarBichos(cena);
    this._corpos = new Map();
    this._tempo = 0;
    this._espera = 0;
    const f = this.jogo.fisica;
    if (f && this.colisao) {
      const v = Float32Array.from(geo.posicao);
      for (let i = 0; i < v.length; i++) v[i] += O[i % 3];
      this.corpo = f.criarMalha({ vertices: v, indices: geo.indices, dados: this });
    }
    this.arvore._porNoGrupo("_terreno", this);
    this.mostrar(this.visivelNoMundo !== false);
    if (this.editor) this._desenharBichos();
  }
  desconstruir() {
    this.arvore?._tirarDoGrupo("_terreno", this);
    for (const o of this.objetos ?? []) o.remover();
    for (const c of this._corpos?.values() ?? []) c.corpo.remover();
    this._erva?.remover();
    for (const g of this._malhas ?? []) this.jogo.render.libertarMalha(g);
    this.corpo?.remover();
    this.habitat = this.objetos = this._corpos = this._erva = this._malhas = this.corpo = null;
  }
  colocado() {
    const o = this._origem;
    const m = this.mundo;
    if (
      this.objetos &&
      o &&
      (Math.abs(m[0] - this.tamanho / 2 - o[0]) > 1e-4 ||
        Math.abs(m[1] - o[1]) > 1e-4 ||
        Math.abs(m[2] - this.tamanho / 2 - o[2]) > 1e-4)
    ) {
      clearTimeout(this._adiado);
      this._adiado = setTimeout(() => {
        if (this.arvore) this._reconstruir();
      }, 250);
    }
  }
  mostrar(v) {
    for (const o of this.objetos ?? []) o.visivel = v;
    for (const c of this._corpos?.values() ?? []) c.corpo.visivel(v);
    this._visto = v;
  }

  /** Altura do chão no mundo. Fora do mapa devolve -Infinity. */
  alturaEm(x, z) {
    const o = this._origem;
    const a = x - o[0];
    const b = z - o[2];
    return this.habitat && a >= 0 && b >= 0 && a <= this.tamanho && b <= this.tamanho
      ? this.habitat.altura(a, b) + o[1]
      : -Infinity;
  }
  /** Os animais, com x, y, z no mundo. */
  animais() {
    const o = this._origem;
    return this.habitat
      .animais()
      .map((a) => ({ ...a, x: a.x + o[0], y: a.y + o[1], z: a.z + o[2] }));
  }
  /** Põe animais num sítio do mundo: habitat.por("lobo", 2, x, z). */
  por(especie, quantos, x, z) {
    return this.habitat.por(especie, quantos, x - this._origem[0], z - this._origem[2]);
  }

  atualizar(dt) {
    const h = this.habitat;
    const o = this._origem;
    if (!h) return;
    if (this.grupoTemido)
      h.ameacas(
        this.arvore
          .grupo(this.grupoTemido)
          .filter((n) => n.mundo)
          .map((n) => {
            const m = n.mundo;
            const a = (n._antesHabitat ??= [...m]);
            const v = Math.hypot(m[0] - a[0], m[2] - a[2]) / dt;
            n._antesHabitat = [...m];
            return { x: m[0] - o[0], z: m[2] - o[2], v: Math.min(v, 40), raio: 25, massa: 70 };
          }),
      );
    h.passo(dt);
    this._tempo += dt;
    if ((this._espera -= dt) > 0) return;
    this._espera = 0.5;
    for (const e of h.eventos(true)) {
      const x = { ...e, x: e.x + o[0], z: e.z + o[2] };
      this.emitir("aconteceu", x);
      if (e.tipo === "ataque") this.emitir("atacou", x);
    }
    if (this.moverSol) {
      const sol = (this._sol ??= (function ver(n) {
        if (n instanceof Sol) return n;
        for (const f of n.filhos) {
          const s = ver(f);
          if (s) return s;
        }
        return null;
      })(this.arvore.cena));
      const a = h.ambiente();
      if (sol) {
        this._forca ??= sol.intensidade;
        const g = ((a.hora - 6) / 12) * 180;
        const alto = Math.sin((g * Math.PI) / 180);
        sol.rot = [-Math.max(6, Math.asin(Math.max(0, alto)) * 57.3), g < 90 ? -90 : 90, 0];
        sol.definir("intensidade", this._forca * (0.06 + 0.94 * Math.min(1, a.luz)));
      }
    }
  }
  desenhar() {
    if (!this.habitat || this._visto === false) return;
    const c = this.jogo.render.camara.pos;
    const o = this._origem;
    this._erva?.atualizar(c[0] - o[0], c[2] - o[2]);
    if (!this.editor) this._desenharBichos();
  }
  _desenharBichos() {
    const h = this.habitat;
    const v = h.vista();
    const l = h.largura;
    const o = this._origem;
    const r = this.jogo.render;
    const cam = r.camara.pos;
    const sombraAte = r.sol?.sombra ? r.sol.area : 0;
    const vivos = new Set();
    for (let i = 0; i < v.length; i += l) {
      const id = v[i];
      const especie = h.especies[v[i + 1]];
      vivos.add(id);
      let k = this._corpos.get(id);
      if (!k)
        this._corpos.set(
          id,
          (k = {
            corpo: this._fabrica.criar(especie),
            patas: [
              [0, 0],
              [0, 0],
              [0, 0],
              [0, 0],
            ],
            some: false,
          }),
        );
      k.x = v[i + 2];
      k.y = v[i + 3];
      k.z = v[i + 4];
      k.rumo = v[i + 5];
      k.velocidade = v[i + 6];
      k.acao = h.acoes[v[i + 7]];
      k.massa = v[i + 8];
      k.macho = v[i + 16] > 0;
      k.fase = v[i + 17];
      k.voa = v[i + 18] === 4 && especie.classe !== "peixe";
      k.tempo = this._tempo + id;
      for (let p = 0; p < 4; p++) {
        k.patas[p][0] = v[i + 20 + p * 2];
        k.patas[p][1] = v[i + 21 + p * 2];
      }
      // longe de mais para se ver: não vale a pena mexer
      const longe = Math.hypot(k.x + o[0] - cam[0], k.z + o[2] - cam[2]);
      const some = !this.editor && longe > 60 + k.corpo.tam * 220;
      // atrás da câmara e sem sombra que chegue à vista: fica como estava
      if (
        !some &&
        !k.some &&
        k.feito &&
        longe > sombraAte &&
        !r.aVista(k.x + o[0], k.y + o[1], k.z + o[2], 2 + k.corpo.tam * 3)
      )
        continue;
      k.feito = true;
      if (!some) k.corpo.por(k);
      else if (!k.some) k.corpo.visivel(false);
      k.some = some;
    }
    for (const [id, k] of this._corpos)
      if (!vivos.has(id)) {
        k.corpo.remover();
        this._corpos.delete(id);
      }
  }
}
registarTipo("Habitat", Habitat, "Vida");
