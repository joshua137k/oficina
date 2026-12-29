// Malha: uma forma simples com material. As malhas iguais são partilhadas.
import {
  cacheDe,
  PROPS_MATERIAL,
  doMaterial,
  materialDoNo,
  comMarcas,
  materialDe,
} from "./materiais.js";
import { No3D, P } from "./no3d.js";
import { usarCampo } from "./fluidos.js";
import { decompor, triangulosDe } from "./contas.js";

// ---------- malhas e materiais partilhados: cópias iguais são uma só chamada de desenho ----------
export function malhaDe(render, forma, lados = 24, divisoes = 1, proporcao = 2) {
  const c = cacheDe(render).malhas;
  const k = `${forma}|${lados}|${divisoes}|${forma === "capsula" ? proporcao.toFixed(3) : ""}`;
  const M = render.malha;
  if (!c.has(k))
    c.set(
      k,
      forma === "esfera"
        ? M.esfera(0.5, lados)
        : forma === "cilindro"
          ? M.cilindro(0.5, 1, lados)
          : forma === "cone"
            ? M.cilindro(0.5, 1, lados, 0)
        : forma === "plano"
          ? M.plano(1, 1, divisoes)
          : forma === "capsula"
            ? M.capsula(0.5, proporcao, lados)
            : forma === "toroide"
              ? M.toroide(0.35, 0.15, lados)
              : forma === "prisma"
                ? M.prisma(1, 1, 1)
                : forma === "tubo"
                  ? M.tubo(0.5, 0.35, 1, lados)
                  : forma === "fita"
                    ? M.fita(0.3, 1, Math.max(4, divisoes), 0.1)
                    : M.caixa(1, 1, 1),
    );
  return c.get(k);
}

export class Malha extends No3D {
  static descricao =
    "Uma forma simples com material: caixa, esfera, cápsula, cilindro, cone, plano, toroide, prisma, tubo ou fita.";
  static props = {
    forma: P.opcao(
      "caixa",
      ["caixa", "esfera", "capsula", "cilindro", "cone", "plano", "toroide", "prisma", "tubo", "fita"],
      { grupo: "Forma" },
    ),
    tamanho: P.vetor([1, 1, 1], { grupo: "Forma", min: 0.001 }),
    lados: P.inteiro(24, { grupo: "Forma", min: 3, max: 96 }),
    divisoes: P.inteiro(1, { grupo: "Forma", min: 1, max: 200, rotulo: "Divisões (plano)" }),
    material: P.recurso("json", {
      grupo: "Material",
      acaba: ".material.json",
      rotulo: "Material partilhado",
      dica: "Um ficheiro .material.json. Todas as peças que o usam mudam com ele, e o material daqui deixa de contar.",
    }),
    ...PROPS_MATERIAL,
    sombra: P.sim(true, { grupo: "Material", rotulo: "Faz sombra" }),
    colisao: P.opcao("nenhuma", ["nenhuma", "fixa"], {
      grupo: "Física",
      rotulo: "Colisão",
      dica: "«fixa» faz dela uma parede ou um chão.",
    }),
    atrito: P.numero(0.6, { grupo: "Física", min: 0, max: 2, passo: 0.05 }),
    ressalto: P.numero(0, { grupo: "Física", min: 0, max: 1, passo: 0.05 }),
  };
  static sinais = ["entrou", "saiu"];
  static recursos = (p) => (p.material ? [p.material] : doMaterial(p));

  construir() {
    const { render, recursos, fisica } = this.jogo;
    const t = this.tamanho;
    const m = (this._mat = materialDoNo(recursos, this));
    if (comMarcas(m)) this._largaMarcas = usarCampo(this, "marcas");
    this._t =
      this.forma === "capsula"
        ? [t[0], t[0], t[2]]
        : this.forma === "plano"
          ? [t[0], 1, t[2]]
          : [...t];
    this.geo = malhaDe(render, this.forma, this.lados, this.divisoes, Math.max(1.001, t[1] / t[0]));
    this.objetos = [
      render.criar(this.geo, materialDe(render, recursos, m), { sombra: this.sombra }),
    ];
    this.objetos[0].cor(m.cor, m.alfa).emissivo(m.emissivo);
    this.colocado();
    if (fisica && this.colisao === "fixa" && this.visivelNoMundo)
      this.corpo = corpoDeMalha(this, fisica);
  }
  _mudarLeve(nome, antes) {
    const o = this.objetos?.[0];
    if (this._mat !== this && nome in PROPS_MATERIAL) {
      // manda o ficheiro: só a cor pode ser da peça
      if (nome === "cor" && o && this._mat?.corDaPeca) {
        this._mat.cor = this.cor;
        o.cor(this.cor, this._mat.alfa);
      }
      return !!o;
    }
    if (
      !o ||
      !(nome === "cor" || nome === "emissivo" || (nome === "alfa" && antes < 1 === this.alfa < 1))
    )
      return false; // opaco e transparente são materiais diferentes
    if (nome === "emissivo") o.emissivo(this.emissivo);
    else o.cor(this.cor, this.alfa);
    return true;
  }
  desconstruir() {
    for (const o of this.objetos ?? []) o.remover();
    this.objetos = null;
    this._largaMarcas?.();
    this._largaMarcas = null;
    this.corpo?.remover();
    this.corpo = null;
  }
  colocado() {
    const o = this.objetos?.[0];
    if (!o) return;
    decompor(this._m, o.t, o.t, o.e, 0, 0, 4, 0);
    o.e[0] *= this._t[0];
    o.e[1] *= this._t[1];
    o.e[2] *= this._t[2];
    o._escrever();
  }
  mostrar(v) {
    for (const o of this.objetos ?? []) o.visivel = v;
  }
}

function corpoDeMalha(no, fisica) {
  const m = Float32Array.from(no.matriz);
  const t = no._t;
  for (let c = 0; c < 3; c++) for (let l = 0; l < 3; l++) m[c * 4 + l] *= t[c];
  const corpo = fisica.criarMalha({
    ...triangulosDe(no.geo, m),
    atrito: no.atrito,
    ressalto: no.ressalto,
    dados: no,
  });
  return ligarContactos(corpo);
}

/** Os contactos da física chegam aos nós como os sinais «entrou» e «saiu», com o outro nó. */
export function ligarContactos(corpo) {
  corpo.aoTocar = (outro, comecou) => {
    const no = corpo.dados;
    if (no && !no.libertado && outro.dados) no.emitir(comecou ? "entrou" : "saiu", outro.dados);
  };
  return corpo;
}
