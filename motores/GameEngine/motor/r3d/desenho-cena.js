// O que se põe na cena: objetos, modelos, níveis de detalhe e luzes.
import { DesenhoVisao } from "./desenho-visao.js";
import { ObjetoLODSuave, ObjetoLOD, Objeto, Modelo, bolaDe } from "./objetos.js";
import { opcoesDoFicheiro } from "./pessoas.js";
import { ModeloAoLonge } from "./modelo-ao-longe.js";
import { simplificar } from "./simplificar.js";
import { dentroDosPlanos } from "./desenho-partilhado.js";

/**
 * A malha de uma peça sem esqueleto. Com pesos, é desenhada como rígida; com formas, tem um osso só
 * dela, porque os pesos das formas viajam com os ossos.
 * @param {{ geo: object, rigida?: object }} parte Uma parte de uma malha do glTF.
 */
function malhaSemPele(parte) {
  const { geo } = parte;
  if (!geo.ossos && !geo.formas) return geo;
  if (parte.rigida) return parte.rigida;
  const numeros = (geo.posicao.length / 3) * 4;
  const deOssoUnico = (_, i) => (i % 4 === 0 ? 1 : 0);
  parte.rigida = {
    ...geo,
    ossos: geo.formas ? new Uint16Array(numeros) : null,
    pesos: geo.formas ? Float32Array.from({ length: numeros }, deOssoUnico) : null,
  };
  return parte.rigida;
}

/** O que se cria e se tira da cena de um Desenho3D. */
export class DesenhoCena extends DesenhoVisao {
  // ---------- cena ----------

  /**
   * Cria (e guarda em cache) níveis de detalhe automáticos para uma malha grande.
   * @param {object} malha
   * @param {object | null} [opcoes]
   * @returns {object}
   */
  _lodAutomatico(malha, opcoes = null) {
    if (!malha?.posicao || malha.niveis) return malha;
    const nt = Math.floor((malha.indices ? malha.indices.length : malha.posicao.length / 3) / 3);
    if (nt < 200) return malha;
    const cache = (this._lodsAuto ??= new WeakMap());
    if (!opcoes && cache.has(malha)) return cache.get(malha);
    const raio = bolaDe({ geo: malha })[3] || 1;
    const d1 = opcoes?.distancias?.[0] ?? Math.max(20, raio * 10);
    const d2 = opcoes?.distancias?.[1] ?? Math.max(50, raio * 24);
    const f1 = opcoes?.fracoes?.[0] ?? 0.5;
    const f2 = opcoes?.fracoes?.[1] ?? 0.16;
    const media = simplificar(malha, f1);
    const simples = simplificar(malha, f2);
    const niveis = [
      { malha, ate: d1 },
      { malha: media, ate: d2 },
      { malha: simples, ate: Infinity },
    ];
    const resultado = this.lod(niveis, { peloTamanho: true });
    if (!opcoes) cache.set(malha, resultado);
    return resultado;
  }

  /**
   * const caixa = render.criar(render.malha.caixa(1, 1, 1), material, { pos, rot, escala, cor, emissivo, sombra, lod });
   * Guarda a malha e o material numa variável e reutiliza-os: é isso que permite desenhar tudo de uma vez.
   * ancora: [x, y, z] de onde se mede a distância do LOD. As peças da mesma árvore levam a mesma: trocam todas juntas.
   * lod: "auto" gera automaticamente níveis simplificados em cache.
   */
  criar(
    malha,
    material = null,
    {
      pos = null,
      rot = null,
      escala = null,
      cor = null,
      emissivo = 0,
      sombra = true,
      ancora = null,
      lod = null,
    } = {},
  ) {
    if (lod && !malha.niveis) {
      malha = this._lodAutomatico(malha, lod === "auto" ? null : lod);
    }
    let o, lote;
    if (malha.niveis) {
      const suave = malha.suave !== null || this.lodSuave > 0;
      const deCada = suave ? this._niveisSuaves : this._niveisSecos;
      const niveis = deCada.call(this, malha.niveis, material, sombra);
      lote = niveis[0].lote;
      o = new (suave ? ObjetoLODSuave : ObjetoLOD)(this, niveis);
      o.peloTamanho = !!malha.peloTamanho;
      o.segundos = malha.suave;
      o.ancora = ancora;
      this._lods.add(o);
      this._lodsVelhos = true;
      this._sombraLongeVelha = true;
    } else {
      lote = this._lote(malha, material ?? this._padrao, sombra);
      lote.trocaLado = true;
      o = new Objeto(this, lote);
    }
    this._usar(o, 1);
    if (pos) o.pos(pos[0], pos[1], pos[2]);
    if (rot) o.rodar(rot[0], rot[1], rot[2]);
    if (escala !== null)
      Array.isArray(escala) ? o.escala(escala[0], escala[1], escala[2]) : o.escala(escala);
    if (cor !== null) o.cor(cor);
    if (emissivo) o.emissivo(emissivo);
    if (!(o instanceof ObjetoLODSuave)) o._lote.juntar(o); // a escala pode tê-lo passado para o grupo das espelhadas
    return o;
  }

  /**
   * Os grupos de cópias de cada nível, quando a troca é de repente.
   * @param {object[]} niveis Os de lod().
   * @param {object | null} material O dos níveis que não trazem um.
   * @param {boolean} sombra
   */
  _niveisSecos(niveis, material, sombra) {
    return niveis.map((nivel) => {
      const doNivel = nivel.material ?? material ?? this._padrao;
      const lote = this._lote(nivel.malha, doNivel, sombra && nivel.sombra !== false);
      lote.deLod = true;
      lote.deNivel = true;
      return { ate: nivel.ate, lote };
    });
  }

  /**
   * Os mesmos, com a troca aos poucos: cada nível tem um grupo para quando está inteiro e outro para a passagem.
   * @param {object[]} niveis Os de lod().
   * @param {object | null} material O dos níveis que não trazem um.
   * @param {boolean} sombra
   */
  _niveisSuaves(niveis, material, sombra) {
    const feitos = [];
    for (const nivel of niveis) {
      const doNivel = nivel.material ?? material ?? this._padrao;
      const loteDe = (comSombra, uso) =>
        this._lote(nivel.malha, doNivel, comSombra, "", 0, uso);
      const lote = loteDe(false, "");
      lote.deNivel = true;
      // dois níveis seguidos com a mesma malha são o mesmo par: passar de um para o outro não é uma troca
      const antes = feitos.at(-1)?.lote === lote ? feitos.at(-1) : null;
      let camara = null;
      if (!nivel.escondido) {
        // um shader completo do jogo não sabe trocar aos poucos
        const troca = doNivel.fragmento ? null : loteDe(false, "troca");
        camara = antes?.camara ?? { fixo: lote, troca };
      }
      let daSombra = null;
      if (sombra && nivel.sombra !== false && !doNivel.transparente) {
        const nova = () => ({ fixo: loteDe(true, "sombra"), troca: loteDe(true, "sombraTroca") });
        daSombra = antes?.sombra ?? nova();
      }
      feitos.push({ ate: nivel.ate, lote, camara, sombra: daSombra, imagem: !!nivel.imagem });
    }
    return feitos;
  }

  /**
   * Níveis de detalhe (LOD): as cópias ao longe usam uma malha mais simples e custam menos.
   *   const arvore = render.lod([
   *     { malha: alta, ate: 20 },                    // até 20 m da câmara
   *     { malha: media, ate: 60, sombra: false },
   *     { malha: baixa, ate: 150, material: liso },  // para lá do último «ate» não é desenhada
   *   ]);
   *   const o = render.criar(arvore, madeira, { pos });
   * Cria-o uma vez e reutiliza-o. Põe ate: Infinity no último nível para nunca desaparecer.
   * peloTamanho: os «ate» valem para escala 1 e crescem com a escala de cada cópia. Usa em pedras e plantas de tamanhos muito diferentes: uma pedra de
   * 20 cm troca cinco vezes mais cedo do que uma de 1 m, e no ecrã parecem trocar ao mesmo tempo.
   * suave: segundos que demora a trocar, só para isto (0 = seca). Sem ele vale o render.lodSuave.
   * Com «suave», um nível pode ter escondido: true (a câmara não vê nada, mas a sombra da malha fica) ou
   * imagem: true (é um impostor: não se mostra em arame nem liso).
   */
  lod(niveis, { peloTamanho = false, suave = null } = {}) {
    if (!niveis?.length) throw new Error("lod: dá pelo menos um nível { malha, ate }");
    niveis.forEach((n, i) => {
      if (!n.malha || !(n.ate > (i ? niveis[i - 1].ate : 0)))
        throw new Error("lod: cada nível precisa de malha e de um «ate» maior do que o anterior");
    });
    if (suave === null && niveis.some((n) => n.escondido || n.imagem))
      throw new Error("lod: «escondido» e «imagem» precisam de «suave»");
    return { niveis: niveis.map((n) => ({ ...n })), peloTamanho, suave };
  }

  /**
   * const m = render.modelo(gltf, { pos, rot, escala, sombra, material, mapas, anisotropia }); m.tocar("andar");
   * mapas: true usa também os mapas de normais e de rugosidade e o metal do ficheiro (por omissão só a cor).
   * realista: true desenha a pele («pele__*») e o cabelo («hair__*») como tal e suaviza os recortes.
   *   Liga também «mapas». Ou diz-se à mão: { "nome no .glb": "pele" | "cabelo" | "nenhum" }. Ver pessoas.js.
   * anisotropia: 1 a 16. Mantém as texturas nítidas quando se veem de lado (a cara de perfil, um chão). 8 chega.
   * longe: { gltf, desde, suave } desenha outro .glb, mais simples e com os mesmos ossos, a partir de «desde» metros. A
   *   passagem demora «suave» segundos (0,4 por omissão). Só o de perto tem animação: o de longe copia-lhe a pose.
   * material: um só para tudo. materiais: (nome no .glb) => material, ou null para ficar o do ficheiro.
   */
  modelo(
    gltf,
    {
      sombra = true,
      material = null,
      mapas = false,
      contorno = 0,
      corContorno = "#ffffff",
      translucido = 0,
      anisotropia = 1,
      materiais = null,
      realista = false,
      peleDupla = false,
      longe = null,
      lod = null,
      ...opcoes
    } = {},
  ) {
    if (longe) {
      const iguais = {
        sombra,
        material,
        mapas,
        contorno,
        corContorno,
        translucido,
        anisotropia,
        peleDupla,
      };
      const deAmbos = { ...iguais, materiais, realista, ...opcoes };
      return this._modeloComLonge(gltf, longe, deAmbos);
    }
    const partes = [];
    const extras =
      contorno > 0 || translucido > 0 || anisotropia > 1 || peleDupla
        ? { contorno, corContorno, translucido, anisotropia, peleDupla }
        : null;
    const extrasDe = (g) => {
      const dePessoa = realista ? opcoesDoFicheiro(g, realista) : null;
      return dePessoa ? { ...extras, ...dePessoa } : extras;
    };
    // uma pessoa sem relevo nem rugosidade não é realista: vêm sempre com ela
    const comMapas = mapas || !!realista;
    const doFicheiro = (g) => material ?? this._materialGltf(g, comMapas, extrasDe(g));
    gltf.ordem.forEach((i) => {
      const no = gltf.nos[i];
      if (no.malha < 0) return;
      for (const prim of gltf.malhas[no.malha]) {
        const pele = no.pele >= 0 && prim.geo.ossos ? no.pele : -1;
        const geo = pele < 0 ? malhaSemPele(prim) : prim.geo;
        const juntas = pele >= 0 ? gltf.peles[pele].juntas.length : Number(!!geo.formas);
        const mat = materiais?.(prim.material.nome) ?? doFicheiro(prim.material);
        let obj;
        if (lod && !juntas) {
          const auto = this._lodAutomatico(geo, lod === "auto" ? null : lod);
          if (auto.niveis) {
            const niveis = this._niveisSecos(auto.niveis, mat, sombra);
            obj = new ObjetoLOD(this, niveis);
            obj.peloTamanho = true;
            this._lods.add(obj);
            this._lodsVelhos = true;
            this._sombraLongeVelha = true;
            this._usar(obj, 1);
          }
        }
        if (!obj) {
          const lote = this._lote(geo, mat, sombra, juntas ? `p${juntas}` : "", juntas);
          lote.trocaLado = true;
          obj = new Objeto(this, lote);
          this._usar(obj, 1);
        }
        partes.push({ obj, no: i, pele, geo, material: prim.material });
      }
    });
    const modelo = new Modelo(this, gltf, partes, opcoes);
    modelo._materialDoFicheiro = doFicheiro;
    for (const p of partes) p.obj._lote.juntar(p.obj);
    this._modelos.add(modelo);
    return modelo;
  }

  /**
   * @param {object} gltf
   * @param {{ gltf: object, desde: number, suave?: number }} longe
   * @param {object} opcoes As de modelo().
   * @returns {Modelo}
   */
  _modeloComLonge(gltf, { gltf: simples, desde, suave = 0.4 }, opcoes) {
    if (!simples || !(desde > 0)) throw new Error("modelo: «longe» precisa de { gltf, desde }");
    const perto = this.modelo(gltf, opcoes);
    const longe = this.modelo(simples, opcoes);
    try {
      new ModeloAoLonge(perto, longe, { desde, suave }); // fica em perto.aoLonge
    } catch (erro) {
      perto.remover();
      longe.remover();
      throw erro;
    }
    return perto;
  }

  /** luz({ tipo: "ponto" | "foco", pos, cor, intensidade, alcance, direcao, angulo (graus), sombra }) */
  luz({
    tipo = "ponto",
    pos = [0, 3, 0],
    cor = "#ffffff",
    intensidade = 1,
    alcance = 10,
    direcao = [0, -1, 0],
    angulo = 50,
    sombra = false,
  } = {}) {
    const l = {
      tipo,
      pos: [...pos],
      cor,
      intensidade,
      alcance,
      direcao: [...direcao],
      angulo,
      sombra,
      visivel: true,
    };
    this.luzes.add(l);
    return l;
  }
  removerLuz(l) {
    this.luzes.delete(l);
  }

  /**
   * Com a câmara e o sol desta imagem já certos: atualiza os modelos que ficaram à espera e que afinal se veem.
   * Conta a imagem, a sombra do sol e das luzes, e o reflexo da água.
   */
  acordarAdiados() {
    if (!this._adiados.size) return;
    const camara = this._planosDe(this._vp, this._planos);
    const { sol } = this;
    let doSol = null;
    if (sol?.sombra && sol.intensidade > 0) {
      this._sombraSol();
      doSol = this._planosDe(this._vpSol, this._planosSombra);
    }
    const luzes = [...this.luzes].filter((luz) => luz.visivel && luz.sombra);
    const agua = this.agua?.espelho ? this.agua.nivel : null;
    for (const modelo of this._adiados) {
      const [x, y, z] = modelo._p;
      const raio = modelo._alcance();
      const seVe =
        dentroDosPlanos(camara, x, y, z, -raio) ||
        (doSol && dentroDosPlanos(doSol, x, y, z, -raio)) ||
        (agua !== null && dentroDosPlanos(camara, x, 2 * agua - y, z, -raio)) ||
        luzes.some(({ pos, alcance }) => Math.hypot(pos[0] - x, pos[1] - y, pos[2] - z) < alcance + raio);
      if (seVe) modelo._atualizar();
    }
  }

  /** Com o ecrã dividido não se poupa: vê-se de vários sítios. */
  acordarTodos() {
    for (const modelo of this._adiados) modelo._atualizar();
  }

  /** Remove todos os objetos, modelos e luzes (mudar de nível). */
  limpar() {
    this._multi.apagarGrupos();
    this._adiados.clear();
    for (const mm of [...this._multiMalhas]) mm.remover();
    for (const l of this._ordem) {
      for (const o of l.objetos) {
        o._i = -1;
        o.vivo = false;
        if (o.dono) o.dono.vivo = false;
      }
      l.apagar();
    }
    for (const o of this._lods) o.vivo = false;
    for (const l of this._lotesLonge.values()) l.apagar();
    this._lotesLonge.clear();
    this._aTrocar.clear();
    this._lodsMudados.clear();
    this._lodsVelhos = true;
    this._sombraLongeVelha = true;
    this._ordem = [];
    this._ativos = [];
    this._ativosSujo = false;
    this._lotes.clear();
    this._seguem.clear();
    this._lods.clear();
    this._modelos.clear();
    this._comLonge.clear();
    this.luzes.clear();
  }
}
