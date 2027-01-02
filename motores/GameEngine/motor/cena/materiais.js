// Os materiais das cenas: as propriedades, os ficheiros .material.json e quem fica com que material.
import { No3D, P } from "./no3d.js";
import { SUPERFICIE_COM_MARCAS, TIPOS_DE_CHAO, usarCampo, valoresDoChao } from "./fluidos.js";
import { corLinear } from "../core/mat.js";
import { TIPOS_DE_PESSOA } from "../r3d/pessoas.js";

const caches = new WeakMap();

/**
 * O que as cenas guardam em cada desenho, para que cópias iguais sejam uma só chamada.
 * @param {object} render
 * @returns {{ malhas: Map<string, object>, materiais: Map<string, object> }}
 */
export function cacheDe(render) {
  let cache = caches.get(render);
  if (!cache) {
    cache = { malhas: new Map(), materiais: new Map() };
    caches.set(render, cache);
  }
  return cache;
}

/**
 * Um ficheiro .glsl pode trazer as duas funções: antes de cada uma escreve «//! superficie» ou
 * «//! vertice».
 * @param {string} texto
 * @returns {{ superficie?: string, vertice?: string }}
 */
export function lerShader(texto) {
  if (!texto) return {};
  const pedacos = texto.split(/^[ \t]*\/\/![ \t]*(superficie|vertice)[ \t]*$/m);
  if (pedacos.length === 1) {
    return /void\s+vertice\s*\(/.test(texto) ? { vertice: texto } : { superficie: texto };
  }
  const funcoes = {};
  for (let i = 1; i < pedacos.length; i += 2) {
    funcoes[pedacos[i]] = pedacos[0] + "\n" + pedacos[i + 1];
  }
  return funcoes;
}

const IMAGEM = "png,jpg,jpeg,webp,ktx2";

export const PROPS_MATERIAL = {
  cor: P.cor("#c9ced6", { grupo: "Material" }),
  textura: P.recurso(IMAGEM, { grupo: "Material" }),
  repetir: P.vetor([1, 1], { grupo: "Material", rotulo: "Repetir textura" }),
  normais: P.recurso(IMAGEM, { grupo: "Material", rotulo: "Mapa de normais" }),
  rugosidade: P.recurso(IMAGEM, {
    grupo: "Material",
    rotulo: "Mapa de rugosidade",
    dica: "Preto brilha, branco é baço. Separa o cromado da ferrugem na mesma peça.",
  }),
  metal: P.numero(0, {
    grupo: "Material",
    min: 0,
    max: 1,
    passo: 0.01,
    dica:
      "1 é metal: perde a cor lisa e reflete o que está à volta, tingido pela cor. " +
      "Ouro, cobre e aço são a cor certa com o metal a 1. No meio só faz sentido em sujidade e ferrugem.",
  }),
  mapaMetal: P.recurso(IMAGEM, {
    grupo: "Material",
    rotulo: "Mapa de metal",
    dica:
      "Branco é metal, preto não é. Multiplica «metal»: com ele a 0 não se vê. " +
      "Pode ser a mesma imagem do mapa de rugosidade, como sai do Blender.",
  }),
  brilho: P.numero(0.2, {
    grupo: "Material",
    min: 0,
    max: 1,
    passo: 0.01,
    dica: "0 é baço. Perto de 1 reflete (com a qualidade ultra).",
  }),
  emissivo: P.numero(0, {
    grupo: "Material",
    min: 0,
    max: 10,
    passo: 0.05,
    rotulo: "Luz própria",
  }),
  alfa: P.numero(1, { grupo: "Material", min: 0, max: 1, passo: 0.01, rotulo: "Opacidade" }),
  duplaFace: P.sim(false, { grupo: "Material", rotulo: "Duas faces" }),
  semLuz: P.sim(false, {
    grupo: "Material",
    rotulo: "Sem luz (unlit)",
    dica: "Mostra a cor e a textura puras, sem sombras nem luzes da cena (ideal para arte pintada à mão ou anime).",
  }),
  corte: P.numero(0, {
    grupo: "Material",
    min: 0,
    max: 1,
    passo: 0.05,
    rotulo: "Recortar pela imagem",
    dica: "Não desenha os pontos da textura com menos opacidade do que isto. 0,5 para folhas e redes.",
  }),
  recorteSuave: P.sim(false, {
    grupo: "Material",
    rotulo: "Recorte suave",
    dica: "Com «Recortar pela imagem»: bordas lisas, e a folhagem ou o cabelo não emagrecem ao longe.",
  }),
  ruido: P.numero(0, {
    grupo: "Superfície",
    min: 0,
    max: 1,
    passo: 0.05,
    rotulo: "Grão",
    dica: "Ruído procedural na cor e na luz: um laranja liso vira areia, um cinzento vira pedra.",
  }),
  escalaRuido: P.numero(0.5, {
    grupo: "Superfície",
    min: 0.01,
    max: 50,
    passo: 0.05,
    unidade: "m",
    rotulo: "Tamanho do grão",
  }),
  translucido: P.numero(0, {
    grupo: "Superfície",
    min: 0,
    max: 2,
    passo: 0.05,
    rotulo: "Deixa passar luz",
    dica: "O sol por trás atravessa: folhas, bandeiras, velas de barco, cera.",
  }),
  contorno: P.numero(0, {
    grupo: "Superfície",
    min: 0,
    max: 4,
    passo: 0.05,
    rotulo: "Luz de contorno",
    dica: "Acende as margens e separa a peça do fundo.",
  }),
  corContorno: P.cor("#cfe4ff", { grupo: "Superfície", rotulo: "Cor do contorno" }),
  pessoa: P.opcao("nenhuma", ["nenhuma", ...TIPOS_DE_PESSOA], {
    grupo: "Superfície",
    rotulo: "De pessoa",
    dica:
      "«pele»: a luz passa por baixo, a sombra tem uma borda quente e as orelhas acendem contra a luz. " +
      "«cabelo»: brilhos em faixa, atravessados ao fio.",
  }),
  marcas: P.opcao("nenhum", TIPOS_DE_CHAO, {
    grupo: "Superfície",
    rotulo: "Guarda pegadas",
    dica:
      "O chão fica marcado por quem anda e pelo que rola. " +
      "Não conta com um shader próprio que tenha superficie().",
  }),
  shader: P.recurso("glsl", { grupo: "Material", rotulo: "Shader próprio" }),
  anisotropia: P.numero(1, {
    grupo: "Material",
    min: 1,
    max: 16,
    passo: 1,
    rotulo: "Nitidez de lado",
    dica: "Filtro anisotrópico para manter a textura nítida vista de lado (1 desliga, 8 é ótimo).",
  }),
};

/** Um material partilhado: um ficheiro .material.json com estas propriedades. */
export const MATERIAL = {
  ...PROPS_MATERIAL,
  corDaPeca: P.sim(false, {
    grupo: "Material",
    rotulo: "Cada peça com a sua cor",
    dica: "O material dá tudo menos a cor, que fica a de cada nó.",
  }),
};

/**
 * @param {object} material As propriedades de um material.
 * @returns {boolean}
 */
export const comMarcas = (material) =>
  !!material.marcas && material.marcas !== "nenhum" && !material.shader;

/** Os ficheiros que as propriedades de um material usam. */
export const doMaterial = (props) =>
  [props.textura, props.normais, props.rugosidade, props.mapaMetal, props.shader].filter(Boolean);

/** Os ficheiros que um material partilhado usa. */
export const ficheirosDoMaterial = (material) =>
  material && typeof material === "object" ? doMaterial(material) : [];

/**
 * As opções de render.material() que correspondem às propriedades de uma cena.
 * @param {object} render
 * @param {{ get(ficheiro: string): unknown }} recursos
 * @param {object} props
 */
function opcoesDoMaterial(render, recursos, props) {
  const opcoes = {
    nome: props.shader || "",
    cor: "#ffffff",
    brilho: props.brilho,
    metal: props.metal,
    transparente: props.alfa < 1 || !!props.colado,
    colado: !!props.colado,
    duplaFace: props.duplaFace,
    semLuz: !!props.semLuz,
    ruido: props.ruido,
    escalaRuido: props.escalaRuido,
    translucido: props.translucido,
    contorno: props.contorno,
    corContorno: props.corContorno,
    tipo: props.pessoa === "nenhuma" ? "" : props.pessoa,
    anisotropia: props.anisotropia ?? 1,
  };
  if (props.textura) {
    opcoes.textura = recursos.get(props.textura);
    opcoes.repetir = props.repetir;
    opcoes.corte = props.corte;
    opcoes.recorteSuave = props.recorteSuave;
  }
  if (props.normais) opcoes.normais = recursos.get(props.normais);
  if (props.rugosidade) opcoes.rugosidade = recursos.get(props.rugosidade);
  if (props.mapaMetal) {
    const eOMesmo = props.mapaMetal === props.rugosidade;
    opcoes.mapaMetal = eOMesmo ? "rugosidade" : recursos.get(props.mapaMetal);
  }
  if (comMarcas(props)) {
    opcoes.superficie = SUPERFICIE_COM_MARCAS;
    opcoes.uniforms = valoresDoChao(render, props.marcas);
  }
  const shader = lerShader(props.shader ? recursos.get(props.shader) : "");
  return Object.assign(opcoes, shader);
}

/**
 * A cor, a opacidade e a luz própria, para um material que as traz dentro dele. As cópias de uma
 * multidão partilham a tinta por todas as partes: a cor de cada parte tem de vir do material.
 * @param {object} props
 */
const coresDentro = ({ cor, corDaPeca, alfa, emissivo }) => ({
  corLinear: [...corLinear(corDaPeca ? "#ffffff" : cor), alfa],
  emissivo,
});

/**
 * O material da placa para estas propriedades. Com valores iguais é sempre o mesmo. A cor, a
 * opacidade e a luz própria não contam, a não ser com comCor: são de cada peça.
 * @param {object} render
 * @param {{ get(ficheiro: string): unknown }} recursos
 * @param {object} props
 * @param {boolean} [comCor]
 */
export function materialDe(render, recursos, props, comCor = false) {
  const { materiais } = cacheDe(render);
  const cores = comCor ? coresDentro(props) : null;
  const chave = JSON.stringify([
    cores,
    props.textura,
    props.repetir,
    props.corte,
    props.normais,
    props.brilho,
    props.alfa < 1,
    props.duplaFace,
    !!props.semLuz,
    props.shader,
    props.rugosidade,
    props.ruido,
    props.ruido > 0 && props.escalaRuido,
    props.translucido,
    props.contorno,
    props.contorno > 0 && props.corContorno,
    comMarcas(props) && props.marcas,
    props.metal,
    props.metal > 0 && props.mapaMetal,
    !!props.colado,
    props.pessoa,
    props.corte > 0 && props.recorteSuave,
  ]);
  if (!materiais.has(chave)) {
    const opcoes = opcoesDoMaterial(render, recursos, props);
    materiais.set(chave, render.material({ ...opcoes, ...cores }));
  }
  return materiais.get(chave);
}

/**
 * As propriedades de um .material.json, com o valor de origem no que ele não diz.
 * @param {{ get(ficheiro: string): unknown }} recursos
 * @param {string} ficheiro
 */
function lerMaterial(recursos, ficheiro) {
  const escrito = recursos.get(ficheiro);
  const props = {};
  for (const [nome, esquema] of Object.entries(MATERIAL)) {
    props[nome] = escrito?.[nome] ?? esquema.valor;
  }
  return props;
}

/**
 * As propriedades de material que valem para um nó: as do ficheiro, se tiver um, ou as dele.
 * @param {{ get(ficheiro: string): unknown }} recursos
 * @param {No3D} no
 */
export function materialDoNo(recursos, no) {
  if (!no.material) return no;
  const props = lerMaterial(recursos, no.material);
  if (props.corDaPeca) props.cor = no.cor;
  return props;
}

/** Na tabela de um Modelo, a linha dos materiais que não têm uma linha sua. */
export const OS_OUTROS = "*";

/**
 * O ficheiro que substitui um material de um modelo, ou "".
 * @param {Record<string, string> | null | undefined} tabela
 * @param {string} nome O nome do material no .glb.
 */
export const ficheiroPara = (tabela, nome) =>
  (tabela && Object.hasOwn(tabela, nome) ? tabela[nome] : tabela?.[OS_OUTROS]) || "";

/** Os ficheiros de uma tabela de materiais, cada um uma vez. */
export const ficheirosDaTabela = (tabela) => [
  ...new Set(Object.values(tabela ?? {}).filter(Boolean)),
];

/** A propriedade «materiais» de um nó que mostra um .glb. */
export const TABELA_DE_MATERIAIS = {
  tipo: "materiais",
  valor: {},
  de: "ficheiro",
  rotulo: "Materiais",
  dica:
    "Troca os materiais do .glb por ficheiros .material.json: " +
    '{ "nome no .glb": "recursos/x.material.json" }. A linha «*» serve aos outros todos.',
};

/** Os materiais partilhados de um nó Modelo: a tabela «materiais», do nome no .glb ao ficheiro. */
export class MateriaisDoModelo {
  /** @type {No3D} */
  no;
  /** @type {Map<string, object>} De cada ficheiro às propriedades dele. */
  lidos = new Map();
  /** @type {(() => void) | null} */
  largarMarcas = null;

  /** @param {No3D} no O nó Modelo. */
  constructor(no) {
    this.no = no;
  }

  /** Volta a ler os ficheiros da tabela. */
  ler() {
    const { recursos } = this.no.jogo;
    this.lidos.clear();
    for (const ficheiro of ficheirosDaTabela(this.no.materiais)) {
      this.lidos.set(ficheiro, lerMaterial(recursos, ficheiro));
    }
    const marca = [...this.lidos.values()].some(comMarcas);
    if (marca && !this.largarMarcas) this.largarMarcas = usarCampo(this.no, "marcas");
    else if (!marca) this.largar();
  }

  /**
   * As propriedades do material que substitui este, ou undefined se fica o do modelo.
   * @param {string} nome
   */
  propsDe(nome) {
    return this.lidos.get(ficheiroPara(this.no.materiais, nome));
  }

  /**
   * O que render.modelo() e modelo.porMateriais() pedem: o material para cada nome, ou null.
   * @type {(nome: string) => object | null}
   */
  escolher = (nome) => {
    const props = this.propsDe(nome);
    return props ? materialDe(this.no.jogo.render, this.no.jogo.recursos, props) : null;
  };

  /** A cor, a opacidade e a luz de cada parte. Numa parte substituída, manda o ficheiro. */
  pintar() {
    const { no } = this;
    for (const { obj, material } of no.modelo.todasAsPartes) {
      const props = this.propsDe(material.nome);
      const cor = props && !props.corDaPeca ? props.cor : no.cor;
      obj.cor(cor, props?.alfa ?? 1).emissivo(props?.emissivo ?? no.emissivo);
    }
  }

  /** A tabela ou um ficheiro dela mudou. O modelo não se refaz: a animação continua. */
  trocar() {
    this.ler();
    this.no.modelo.porMateriais(this.escolher);
    this.pintar();
    this.no._refeito?.();
  }

  largar() {
    this.largarMarcas?.();
    this.largarMarcas = null;
  }
}

/** A mesma tabela num nó que mostra muitas cópias do .glb: uma Dispersao ou uma Multidao. */
export class MateriaisDasCopias extends MateriaisDoModelo {
  /** @type {boolean} */
  comCor = false;
  /** @type {() => void} */
  refazer = () => {};

  /**
   * @param {No3D} no
   * @param {object} opcoes
   * @param {boolean} opcoes.comCor O material traz a cor dentro dele, porque a de cada cópia é uma
   *   tinta por cima de todas as partes.
   * @param {() => void} opcoes.refazer Volta a fazer as cópias com os materiais novos.
   */
  constructor(no, { comCor, refazer }) {
    super(no);
    this.comCor = comCor;
    this.refazer = refazer;
  }

  /** @type {(nome: string) => object | null} */
  escolher = (nome) => {
    const props = this.propsDe(nome);
    const { render, recursos } = this.no.jogo;
    return props ? materialDe(render, recursos, props, this.comCor) : null;
  };

  /** A tabela ou um ficheiro dela mudou. */
  trocar() {
    this.ler();
    this.refazer();
    this.no._refeito?.();
  }
}

/**
 * Um material partilhado mudou: diz a cada nó que o usa, a partir deste.
 * @param {No3D} no
 * @param {string} ficheiro
 */
export function avisarMaterial(no, ficheiro) {
  if (no.arvore && no.material === ficheiro) {
    no._reconstruir();
    no._refeito?.();
  } else if (no._materiais && ficheirosDaTabela(no.materiais).includes(ficheiro)) {
    no._materiais.trocar();
  }
  for (const filho of no.filhos) avisarMaterial(filho, ficheiro);
}
