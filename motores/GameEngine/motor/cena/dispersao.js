// Dispersao: muitas cópias de uma coisa espalhadas: árvores, pedras, erva ou um modelo teu.
import { No3D, P } from "./no3d.js";
import { ArNoNo } from "./ar.js";
import { TABELA_DE_MATERIAIS, ficheirosDaTabela, MateriaisDasCopias } from "./materiais.js";
import { t } from "../core/lingua.js";
import { criarAcaso } from "../extras/acaso.js";
import { ponto, multiplicar, partes } from "./contas.js";
import { cacheDe, malhaDe, ligarContactos } from "./visuais.js";
import { AoLonge, pecaDaFoto, PROPS_AO_LONGE } from "./dispersao-ao-longe.js";

// as formas prontas: [forma, posição, escala, cor, rotação y]
const VERDES = ["#2f7a3a", "#3e8f3f", "#58a344", "#2a6a46"];

const PRONTAS = {
  pinheiro: (s, cor) => [
    ["cilindro", [0, 0.55, 0], [0.3, 1.2, 0.3], "#7a5535"],
    ["cone", [0, 1.7, 0], [2, 1.6, 2], cor, 1],
    ["cone", [0, 2.45, 0], [1.4, 1.12, 1.4], cor, 1],
  ],
  arvore: (s, cor) => [
    ["cilindro", [0, 0.9, 0], [0.34, 1.9, 0.34], "#6f4e33"],
    ["esfera", [0, 2.5, 0], [2.3, 1.9, 2.3], cor, 1],
    ["esfera", [0.6, 2.05, 0.3], [1.4, 1.2, 1.4], cor, 1],
  ],
  pedra: (s) => [
    ["esfera", [0, 0.12, 0], [s.entre(0.7, 1.5), s.entre(0.5, 0.95), s.entre(0.7, 1.5)], "#8b8680"],
  ],
  arbusto: (s, cor) => [
    ["esfera", [0, 0.35, 0], [1.1, 0.8, 1.1], cor, 1],
    ["esfera", [0.4, 0.28, 0.2], [0.7, 0.6, 0.7], cor, 1],
  ],
  erva: (s, cor) => [
    ["cone", [-0.08, 0.16, 0], [0.09, 0.36, 0.09], cor, 1],
    ["cone", [0.07, 0.2, 0.06], [0.09, 0.44, 0.09], cor, 1],
    ["cone", [0.02, 0.14, -0.09], [0.09, 0.3, 0.09], cor, 1],
  ],
};

const LADOS = { cilindro: 6, cone: 7, esfera: 7 };

const ABANAR = `uniform vec2 uVento;
void vertice(inout vec3 pos, inout vec3 normal){
  float f = iPos.x * 0.7 + iPos.z * 0.5 + uTempo * 1.6, k = (pos.y + 0.5) * 0.07;
  pos.x += sin(f) * k + uVento.x * k * 2.4;
  pos.z += cos(f * 0.8) * k * 0.7 + uVento.y * k * 2.4;
}`;

/**
 * Uma matriz direita, rodada à volta de Y.
 * @param {Float32Array} fora Onde fica.
 * @param {number[]} sitio
 * @param {number} volta Radianos.
 * @param {number[]} escala
 */
function matriz(fora, sitio, volta, escala) {
  const cosseno = Math.cos(volta);
  const seno = Math.sin(volta);
  fora.set([cosseno * escala[0], 0, -seno * escala[0], 0]);
  fora.set([0, escala[1], 0, 0], 4);
  fora.set([seno * escala[2], 0, cosseno * escala[2], 0], 8);
  fora.set([sitio[0], sitio[1], sitio[2], 1], 12);
  return fora;
}
/**
 * A matriz de uma parte de um modelo.
 * @param {Float32Array} fora Onde fica.
 * @param {{ t: ArrayLike<number>, e: ArrayLike<number> }} parte O sítio e a rotação (t), e a escala (e).
 */
function daParte(fora, { t, e }) {
  const [x, y, z, giro] = [t[4], t[5], t[6], t[7]];
  const eixos = [
    [1 - 2 * (y * y + z * z), 2 * (x * y + giro * z), 2 * (x * z - giro * y)],
    [2 * (x * y - giro * z), 1 - 2 * (x * x + z * z), 2 * (y * z + giro * x)],
    [2 * (x * z + giro * y), 2 * (y * z - giro * x), 1 - 2 * (x * x + y * y)],
  ];
  eixos.forEach((eixo, qual) => {
    for (let i = 0; i < 3; i++) fora[qual * 4 + i] = eixo[i] * e[qual];
    fora[qual * 4 + 3] = 0;
  });
  fora.set([t[0], t[1], t[2], 1], 12);
  return fora;
}

export class Dispersao extends No3D {
  /** @type {AoLonge | null} */
  _aoLonge = null;
  static juntavel = false;
  static descricao =
    "Espalha muitas cópias (árvores, pedras, um modelo teu) sobre o terreno, quase de graça para a placa gráfica.";
  static props = {
    oque: P.opcao("pinheiro", [...Object.keys(PRONTAS), "modelo"], {
      grupo: "O quê",
      rotulo: "Espalhar",
    }),
    ficheiro: P.recurso("glb,gltf", {
      grupo: "O quê",
      rotulo: "Modelo",
      dica: "Só conta com «modelo» escolhido em cima.",
    }),
    materiais: { ...TABELA_DE_MATERIAIS, grupo: "O quê" },
    cores: P.sim(true, { grupo: "O quê", rotulo: "Variar os verdes" }),
    cor: P.cor("#3e8f3f", { grupo: "O quê" }),
    quantas: P.inteiro(150, { grupo: "Onde", min: 0, max: 20000 }),
    semente: P.inteiro(1, { grupo: "Onde", min: 0, max: 999999 }),
    terreno: P.no({
      grupo: "Onde",
      dica: "Vazio usa o primeiro terreno da cena. Sem terreno, espalha num quadrado plano.",
    }),
    area: P.numero(40, {
      grupo: "Onde",
      min: 1,
      max: 2000,
      passo: 1,
      unidade: "m",
      rotulo: "Lado (sem terreno)",
    }),
    distancia: P.numero(2, {
      grupo: "Onde",
      min: 0,
      max: 100,
      unidade: "m",
      rotulo: "Distância entre elas",
    }),
    alturaMin: P.numero(0.9, {
      grupo: "Onde",
      min: -500,
      max: 500,
      unidade: "m",
      rotulo: "Altura mínima",
    }),
    alturaMax: P.numero(6, {
      grupo: "Onde",
      min: -500,
      max: 500,
      unidade: "m",
      rotulo: "Altura máxima",
    }),
    inclinacaoMax: P.numero(0.22, {
      grupo: "Onde",
      min: 0,
      max: 1,
      passo: 0.01,
      rotulo: "Inclinação máxima",
    }),
    chao: P.opcao("qualquer", ["qualquer", "areia", "relva", "mata", "rocha", "neve", "fundo"], {
      grupo: "Onde",
      rotulo: "Só neste chão",
      dica: "O chão que a altura dá, ou o que pintaste no terreno. Um caminho pintado de areia fica sem árvores se aqui estiver «relva».",
    }),
    clareira: P.numero(0, {
      grupo: "Onde",
      min: 0,
      max: 500,
      unidade: "m",
      rotulo: "Clareira à volta do nó",
    }),
    escalas: P.vetor([0.7, 1.35], {
      grupo: "Tamanho",
      min: 0.01,
      passo: 0.05,
      rotulo: "Escala (de, a)",
    }),
    ...PROPS_AO_LONGE,
    translucido: P.numero(0, {
      grupo: "O quê",
      min: 0,
      max: 2,
      passo: 0.05,
      rotulo: "Folhas deixam passar luz",
    }),
    anisotropia: P.numero(1, {
      grupo: "O quê",
      min: 1,
      max: 16,
      passo: 1,
      rotulo: "Nitidez de lado",
      dica: "Filtro anisotrópico nas texturas do modelo espalhado (1 desliga, 8 é ótimo).",
    }),
    seguirVento: P.sim(false, {
      grupo: "O quê",
      rotulo: "Segue o vento da cena",
      dica: "Inclina as folhas/erva na direção do nó Vento da cena.",
    }),
    sombra: P.sim(true, { grupo: "Tamanho", rotulo: "Faz sombra" }),
    colisao: P.sim(true, { grupo: "Física", rotulo: "Colisão (tronco)" }),
    raioTronco: P.numero(0.2, {
      grupo: "Física",
      min: 0.01,
      max: 20,
      passo: 0.05,
      unidade: "m",
      rotulo: "Raio do tronco",
    }),
  };
  static recursos = (p) =>
    p.oque === "modelo" && p.ficheiro ? [p.ficheiro, ...ficheirosDaTabela(p.materiais)] : [];

  // o terreno pode vir depois na árvore: espera que a cena esteja toda montada
  construir() {
    if (this._pronto || this._refazer) this._espalhar();
  }
  pronto() {
    this.arvore.depois(() => this.arvore && this._criarNoGrupo(() => this._espalhar()));
    super.pronto();
  }

  _pontos() {
    const t = (this.terreno ? this.obter(this.terreno) : null) ?? this.arvore.grupo("_terreno")[0];
    const s = criarAcaso(this.semente);
    const saida = [];
    const [cx, , cz] = this.mundo;
    const n = Math.round(this.quantas);
    const longe = (x, z) => this.clareira <= 0 || Math.hypot(x - cx, z - cz) >= this.clareira;
    this._no = t?.dados ? t : null;
    if (t?.dados)
      return t.dados
        .pontos(n, {
          minAltura: this.alturaMin,
          maxAltura: this.alturaMax,
          maxInclinacao: this.inclinacaoMax,
          distancia: this.distancia,
          semente: this.semente + "-d",
        })
        .map((p) => ponto(t.matriz, p))
        .filter(
          (p) =>
            longe(p[0], p[2]) && (this.chao === "qualquer" || t.chaoEm(p[0], p[2]) === this.chao),
        );
    for (let k = 0; k < n * 20 && saida.length < n; k++) {
      const p = [s.entre(-0.5, 0.5) * this.area, 0, s.entre(-0.5, 0.5) * this.area];
      if (
        this.distancia > 0 &&
        saida.some((q) => (q[0] - p[0]) ** 2 + (q[2] - p[2]) ** 2 < this.distancia ** 2)
      )
        continue;
      saida.push(p);
    }
    return saida.map((p) => ponto(this.matriz, p)).filter((p) => longe(p[0], p[2]));
  }

  _espalhar() {
    this._limpar();
    const { render, recursos, fisica } = this.jogo;
    const s = criarAcaso(this.semente + "-forma");
    const c = cacheDe(render);
    const objs = (this.objetos = []);
    const corpos = (this.corpos = []);
    const baco = (c.baco ??= render.material({ brilho: 0 }));
    const folha = (this._folha =
      this.seguirVento
        ? render.material({
            brilho: 0,
            vertice: ABANAR,
            desloca: 0.3,
            translucido: this.translucido,
            uniforms: { uVento: [0, 0] },
          })
        : (c["folha" + this.translucido] ??= render.material({
            brilho: 0,
            vertice: ABANAR,
            desloca: 0.3,
            translucido: this.translucido,
            uniforms: { uVento: [0, 0] },
          })));
    let pecas = null;
    if (this.oque === "modelo") {
      if (!this.ficheiro) return;
      (this._materiais ??= new MateriaisDasCopias(this, {
        comCor: false,
        refazer: () => this.objetos && this._criarNoGrupo(() => this._espalhar()),
      })).ler();
      const molde = render.modelo(recursos.get(this.ficheiro), {
        materiais: this._materiais.escolher,
        anisotropia: this.anisotropia,
      });
      pecas = molde._partes.map(({ obj, geo, material }) => ({
        props: this._materiais.propsDe(material.nome),
        geo: geo.ossos ? { ...geo, ossos: null, pesos: null } : geo,
        mat: obj._lote.material,
        t: [...obj.t],
        e: [...obj.e],
      }));
      molde.remover();
    }
    // num servidor não há quem a veja
    const comFoto = this.imagemDesde > 0 && !this.jogo.semJanela;
    const daFoto = comFoto ? this._pecasDaFoto(pecas, baco, folha) : null;
    const aoLonge = (this._aoLonge = new AoLonge(
      render,
      this,
      daFoto,
      this.cores ? VERDES : [this.cor],
    ));
    const M = new Float32Array(16);
    const L = new Float32Array(16);
    const R = new Float32Array(16);
    const daPeca = pecas?.some((q) => q.props?.corDaPeca);
    const juntar = (geo, mat, base, local, cor, props = null) => {
      multiplicar(R, base, local);
      const o = render.criar(aoLonge.malhaDe(geo), mat, {
        sombra: this.sombra,
        ancora: aoLonge.suave ? this.sitios.at(-1) : null,
      });
      const { pos, quat, escala } = partes(R);
      o.pos(...pos)
        .rotacao(quat)
        .escala(...escala);
      if (cor) o.cor(cor, props?.alfa ?? 1);
      if (props) o.emissivo(props.emissivo);
      objs.push(o);
    };
    this.sitios = []; // onde ficou cada uma: [x, y, z, escala]
    for (const p of this._pontos()) {
      const k = s.entre(this.escalas[0], this.escalas[1]);
      const ang = s.n() * 6.283;
      matriz(M, p, ang, [k, k, k]);
      this.sitios.push([...p, k]);
      const verde = daPeca ? (this.cores ? s.escolher(VERDES) : this.cor) : null;
      let cor = verde;
      if (pecas)
        for (const q of pecas) {
          const tinta = q.props && (q.props.corDaPeca ? verde : q.props.cor);
          juntar(q.geo, q.mat, M, daParte(L, q), tinta, q.props);
        }
      else {
        cor = this.cores ? s.escolher(VERDES) : this.cor;
        for (const [forma, pos, esc, tinta, verde] of PRONTAS[this.oque](s, cor))
          juntar(
            malhaDe(render, forma, LADOS[forma]),
            verde ? folha : baco,
            M,
            matriz(L, pos, 0, esc),
            tinta,
          );
      }
      const imagem = aoLonge.criarImagem(this.sitios.at(-1), ang, cor);
      if (imagem) objs.push(imagem);
      if (fisica && this.colisao && this.oque !== "erva")
        corpos.push(
          ligarContactos(
            this.oque === "pedra"
              ? fisica.criar({ tipo: "fixo", forma: "bola", pos: p, raio: 0.45 * k, dados: this })
              : fisica.criar({
                  tipo: "fixo",
                  forma: "cilindro",
                  pos: [p[0], p[1] + 0.9 * k, p[2]],
                  raio: this.raioTronco * k,
                  altura: 1.8 * k,
                  dados: this,
                }),
          ),
        );
    }
    this.mostrar(this.visivelNoMundo);
  }
  /**
   * As malhas de uma cópia, para lhe tirar a fotografia. null: cada cópia é diferente das outras.
   * @param {object[] | null} pecas As do modelo.
   * @param {object} baco
   * @param {object} folha
   */
  _pecasDaFoto(pecas, baco, folha) {
    const { render } = this.jogo;
    if (pecas)
      return pecas.map((q) => {
        const cor = q.props?.cor ?? null;
        const local = daParte(new Float32Array(16), q);
        return pecaDaFoto(q.geo, q.mat, local, cor, !!q.props?.corDaPeca);
      });
    if (this.oque === "pedra") return null;
    return PRONTAS[this.oque](null, "#ffffff").map(([forma, pos, esc, cor, verde]) => {
      const local = matriz(new Float32Array(16), pos, 0, esc);
      const material = verde ? folha : baco;
      return pecaDaFoto(malhaDe(render, forma, LADOS[forma]), material, local, cor, !!verde);
    });
  }
  // o terreno mudou de altura por baixo delas: cada uma sobe ou desce com ele
  _assentar(terreno) {
    if (this._no !== terreno || !this.sitios?.length || !this.objetos) return;
    const porSitio = this.objetos.length / this.sitios.length;
    const comCorpo = this.corpos.length === this.sitios.length;
    this.sitios.forEach((s, i) => {
      const y = terreno.alturaEm(s[0], s[2]);
      const dy = y - s[1];
      if (!Number.isFinite(dy) || Math.abs(dy) < 1e-4) return;
      s[1] = y;
      for (let k = i * porSitio; k < (i + 1) * porSitio; k++) {
        const o = this.objetos[k];
        o.t[1] += dy;
        o._escrever();
      }
      if (comCorpo)
        this.corpos[i].teleportar(s[0], this.oque === "pedra" ? y : y + 0.9 * s[3], s[2]);
    });
  }
  _limpar() {
    for (const o of this.objetos ?? []) o.remover();
    for (const c of this.corpos ?? []) c.remover();
    this.objetos = this.corpos = null;
    this._aoLonge?.largar();
    this._aoLonge = null;
  }
  desconstruir() {
    this._limpar();
    this._materiais?.largar();
  }
  desenhar() {
    if (!this.seguirVento || !this._folha?.uniforms || this.editor) return;
    const ar = this.arvore?.ar;
    if (!ar?.ha) {
      this._folha.uniforms.uVento[0] = 0;
      this._folha.uniforms.uVento[1] = 0;
      return;
    }
    const w = (this._arAqui ??= new ArNoNo()).ler(this);
    this._folha.uniforms.uVento[0] = w[0];
    this._folha.uniforms.uVento[1] = w[2];
  }
  mostrar(v) {
    for (const o of this.objetos ?? []) o.visivel = v;
  }
}
