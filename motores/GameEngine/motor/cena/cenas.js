// Cenas em ficheiro (o PackedScene do Godot): carregar tudo o que uma cena usa e criar os nós.
import { Guiao, avisarColisoes, esquemaDoGuiao } from "./guiao.js";
import { ligarPelaCena, NoCena } from "./no3d.js";
import { esquemaDe } from "./no3d.js";
import {
  Agua,
  Ambiente,
  Camara,
  ficheirosDoMaterial,
  LuzFoco,
  LuzPonto,
  Malha,
  Modelo,
  Particulas,
  Sol,
} from "./visuais.js";
import { Area, CorpoAnimado, CorpoDinamico, CorpoFixo, FormaColisao, Personagem } from "./corpos.js";
import { Junta, MaoDoRato } from "./juntas.js";
import { Animador } from "./animador.js";
import { ArvoreDeAnimacao } from "./estados.js";
import { PesNoChao } from "./pes-no-chao.js";
import { PrenderOsso } from "./prender-osso.js";
import { MaoAgarra } from "./mao-agarra.js";
import { OlharPara } from "./olhar-para.js";
import { OssoComMola } from "./osso-com-mola.js";
import { RostoVivo } from "./rosto-vivo.js";
import { Raio } from "./raio.js";
import { Ragdoll } from "./ragdoll.js";
import { Gerador } from "./gerador.js";
import { SondaDeReflexo } from "./sonda-de-reflexo.js";
import { Decalque } from "./decalque.js";
import { Rasto } from "./rasto.js";
import { Cabelo } from "./cabelo.js";
import { SincronizadorRede } from "./rede.js";
import { Sprite } from "./sprite.js";
import { Bocados } from "./bocados.js";
import { Dispersao, Letreiro, MultiMalha, Relva, Som, Temporizador, Terreno } from "./mundo.js";
import { Agitador, Fogo, Fumo, NevoaRasteira } from "./fluidos.js";
import { Vento } from "./vento.js";
import { Inimigo, Navegacao, Projetil } from "./inteligencia.js";
import { ObstaculoNav } from "./obstaculo-nav.js";
import { Escada, Ligacao } from "./ligacoes.js";
import { Caminho3D, SeguirCaminho } from "./caminho.js";
import { MapaDeGrelha } from "./grelha3d.js";
import { Multidao } from "./multidao.js";
import { Liquido } from "./liquido.js";
import { TIPOS_DE_INTERFACE } from "./interface.js";
import { No3D } from "./no3d.js";
import { No2D } from "./no2d.js";
import { Camara2D, Forma2D, Luz2D, LuzDirecional2D, Mapa2D, Painel9Partes2D, Sprite2D } from "./visuais2d.js";
import { SpriteAnimado2D } from "./sprite2d-animado.js";
import { Ambiente2D, Linha2D, OclusorLuz2D, Particulas2D, Poligono2D, Rasto2D, Texto2D } from "./efeitos2d.js";
import { Caminho2D, Marcador2D, Paralaxe2D, Projetil2D, Raio2D, SeguirCaminho2D, Som2D } from "./jogo2d-extras.js";
import { Dialogo2D } from "./dialogo2d.js";
import { Navegacao2D } from "./navegacao2d.js";
import {
  Area2D,
  CorpoAnimado2D,
  CorpoDinamico2D,
  CorpoFixo2D,
  FormaColisao2D,
  Inimigo2D,
  Junta2D,
  MaoDoRato2D,
  Personagem2D,
} from "./corpos2d.js";
import { juntarCena, raizCompleta } from "./mudancas.js";

NoCena.descricao =
  "Nó simples, sem lugar no espaço: serve para juntar outros ou para levar um guião.";
No3D.descricao = "Nó com posição, rotação e escala. Os filhos vão com ele.";

/** Os tipos de nó que uma cena pode ter, por ordem do menu «Juntar nó». */
export const TIPOS = new Map(
  Object.entries({
    No: NoCena,
    No3D,
    No2D,
    Sprite2D,
    SpriteAnimado2D,
    Painel9Partes2D,
    Forma2D,
    Poligono2D,
    Camara2D,
    Paralaxe2D,
    Ambiente2D,
    Luz2D,
    LuzDirecional2D,
    OclusorLuz2D,
    Mapa2D,
    Texto2D,
    Dialogo2D,
    Linha2D,
    Rasto2D,
    Particulas2D,
    Caminho2D,
    SeguirCaminho2D,
    Marcador2D,
    CorpoFixo2D,
    CorpoDinamico2D,
    CorpoAnimado2D,
    Personagem2D,
    Inimigo2D,
    Area2D,
    FormaColisao2D,
    Junta2D,
    MaoDoRato2D,
    Raio2D,
    Projetil2D,
    Som2D,
    Navegacao2D,
    Gerador,
    Bocados,
    Caminho3D,
    SeguirCaminho,
    MapaDeGrelha,
    Malha,
    Modelo,
    Cabelo,
    SincronizadorRede,
    Terreno,
    Dispersao,
    MultiMalha,
    Relva,
    Decalque,
    Rasto,
    Sprite,
    Agua,
    Liquido,
    Particulas,
    NevoaRasteira,
    Fumo,
    Fogo,
    Agitador,
    Vento,
    Sol,
    LuzPonto,
    LuzFoco,
    SondaDeReflexo,
    Ambiente,
    Camara,
    CorpoFixo,
    CorpoDinamico,
    CorpoAnimado,
    Personagem,
    Area,
    FormaColisao,
    Junta,
    MaoDoRato,
    Raio,
    Inimigo,
    Multidao,
    Navegacao,
    ObstaculoNav,
    Escada,
    Ligacao,
    Projetil,
    Animador,
    ArvoreDeAnimacao,
    PesNoChao,
    PrenderOsso,
    MaoAgarra,
    OlharPara,
    OssoComMola,
    RostoVivo,
    Ragdoll,
    Som,
    Temporizador,
    Letreiro,
    ...TIPOS_DE_INTERFACE,
  }),
);
export const GRUPOS_DE_TIPOS = {
  Base: ["No3D", "No", "Gerador", "Bocados", "Caminho3D", "SeguirCaminho", "MapaDeGrelha"],
  "2D · Base e câmara": [
    "No2D",
    "Camara2D",
    "Paralaxe2D",
    "Marcador2D",
    "Caminho2D",
    "SeguirCaminho2D",
  ],
  "2D · Visuais e luz": [
    "Sprite2D",
    "SpriteAnimado2D",
    "Painel9Partes2D",
    "Forma2D",
    "Poligono2D",
    "Mapa2D",
    "Texto2D",
    "Dialogo2D",
    "Linha2D",
    "Rasto2D",
    "Particulas2D",
    "Luz2D",
    "LuzDirecional2D",
    "OclusorLuz2D",
    "Ambiente2D",
  ],
  "2D · Física e som": [
    "CorpoFixo2D",
    "CorpoDinamico2D",
    "CorpoAnimado2D",
    "Personagem2D",
    "Inimigo2D",
    "Area2D",
    "FormaColisao2D",
    "Junta2D",
    "MaoDoRato2D",
    "Raio2D",
    "Projetil2D",
    "Som2D",
    "Navegacao2D",
  ],
  "O que se vê": [
    "Malha",
    "Modelo",
    "Cabelo",
    "Terreno",
    "Dispersao",
    "MultiMalha",
    "Relva",
    "Decalque",
    "Rasto",
    "Sprite",
    "Agua",
    "Particulas",
  ],
  "Fumo, fogo e o que reage": ["Liquido", "NevoaRasteira", "Fumo", "Fogo", "Agitador", "Vento"],
  "Luz e câmara": ["Sol", "LuzPonto", "LuzFoco", "Ambiente", "SondaDeReflexo", "Camara"],
  Física: [
    "CorpoFixo",
    "CorpoDinamico",
    "CorpoAnimado",
    "Personagem",
    "Area",
    "FormaColisao",
    "Junta",
    "MaoDoRato",
    "Raio",
  ],
  Inimigos: ["Inimigo", "Multidao", "Navegacao", "ObstaculoNav", "Escada", "Ligacao", "Projetil"],
  "Ossos do modelo": ["PrenderOsso", "PesNoChao", "MaoAgarra", "OlharPara", "OssoComMola", "RostoVivo", "Ragdoll"],
  "Som e tempo": ["Animador", "ArvoreDeAnimacao", "Som", "Temporizador", "SincronizadorRede"],
  Interface: ["Ecra", "Painel", "Texto", "TextoRico", "Imagem", "Botao", "Barra", "Janela", "Letreiro", "Seguidor3D", "Carta", "Tabela"],
  "Arrumar a interface": ["Linha", "Coluna", "Grelha", "Margens", "Centro", "Lista", "Separadores", "Repetidor"],
  "Campos da interface": ["Deslizar", "CampoDeTexto", "Interruptor", "Seletor", "Cor"],
};
/** Junta um tipo de nó teu: registarTipo("Porta", Porta, "Física"). */
export function registarTipo(nome, Classe, grupo = "Outros") {
  if (!(Classe.prototype instanceof NoCena))
    throw new Error(`${nome} tem de estender NoCena ou No3D`);
  TIPOS.set(nome, Classe);
  if (!(GRUPOS_DE_TIPOS[grupo] ??= []).includes(nome)) GRUPOS_DE_TIPOS[grupo].push(nome);
}

/** Os ficheiros que um conjunto de propriedades usa. */
export const usados = (Classe, dados) => {
  const p = {};
  for (const [n, e] of Object.entries(esquemaDe(Classe))) p[n] = dados.props?.[n] ?? e.valor;
  return Classe.recursos?.(p) ?? [];
};

/** Os ficheiros do projeto, lidos uma só vez. */
export class Biblioteca {
  constructor(recursos, base = document.baseURI) {
    this.recursos = recursos;
    this.base = base;
    this._aLer = new Map();
    this._valores = new Map();
    /** Os ficheiros de que já se avisou que chegaram tarde. @type {Set<string>} */
    this._avisados = new Set();
    /** O que o código pediu com ler(): nunca se larga (ver largar.js). */
    this.fixos = new Set();
    /** Quantas cenas estão a ser lidas agora: enquanto houver alguma, não se larga nada. */
    this.aCarregar = 0;
    this.guioes = new Map();
    this.cenas = new Map();
    /** Versão do jogador: recebe os erros de ficheiros e tipos em falta, em vez de a cena não abrir. (erro, dados do nó) => {} */
    this.aoFalhar = null;
    /** Muda para obrigar os guiões a serem lidos outra vez (editor). */
    this.versao = "";
  }
  enderecoDe(ficheiro) {
    return new URL(ficheiro, this.base).href + (this.versao ? "?v=" + this.versao : "");
  }
  get(ficheiro) {
    if (!this._valores.has(ficheiro))
      throw new Error(
        `«${ficheiro}» ainda não foi carregado (num guião, junta-o a «static precarregar»)`,
      );
    return this._valores.get(ficheiro);
  }
  tem(ficheiro) {
    return this._valores.has(ficheiro);
  }
  /**
   * Lê a meio do jogo o que um nó pediu sem estar carregado, e avisa o autor uma vez por ficheiro.
   * @param {string[]} ficheiros
   * @param {string} quem O nó que os pediu, para o aviso.
   * @returns {Promise<void>}
   */
  async lerAtrasados(ficheiros, quem) {
    for (const ficheiro of ficheiros) {
      if (this._avisados.has(ficheiro)) continue;
      this._avisados.add(ficheiro);
      console.warn(
        `«${ficheiro}» só começou a ser lido agora, e ${quem} aparece com atraso. ` +
          "Num guião, junta-o a «static precarregar»",
      );
    }
    await Promise.all(ficheiros.map((ficheiro) => this._ler(ficheiro)));
  }
  /** Um pedido do código: o ficheiro fica até o jogo acabar. */
  ler(ficheiro) {
    this.fixos.add(ficheiro);
    return this._ler(ficheiro);
  }
  /** Para montar uma cena ou um guião: pode largar-se quando já nada o usar. */
  _ler(ficheiro) {
    let p = this._aLer.get(ficheiro);
    if (!p)
      this._aLer.set(
        ficheiro,
        (p = this.recursos.ler(this.enderecoDe(ficheiro)).then(
          async (v) => {
            if (ficheiro.endsWith(".material.json"))
              await Promise.all(ficheirosDoMaterial(v).map((f) => this._ler(f))); // as imagens que ele usa
            this._valores.set(ficheiro, v);
            return v;
          },
          (e) => {
            this._aLer.delete(ficheiro);
            throw e;
          },
        )),
      );
    return p;
  }
  esquecer(ficheiro) {
    this._aLer.delete(ficheiro);
    this._valores.delete(ficheiro);
    this.guioes.delete(ficheiro);
    this.cenas.delete(ficheiro);
  }

  async guiao(ficheiro) {
    if (!this.guioes.has(ficheiro)) {
      const m = await import(this.enderecoDe(ficheiro)).catch((e) => {
        throw new Error(`guião ${ficheiro}: ${e.message}`);
      });
      if (typeof m.default !== "function")
        throw new Error(`guião ${ficheiro}: falta «export default class extends Guiao»`);
      this.guioes.set(ficheiro, m.default);
      for (const f of m.default.precarregar ?? [])
        await (f.endsWith(".cena.json") ? this.cena(f) : this._ler(f));
    }
    return this.guioes.get(ficheiro);
  }

  /** Lê uma cena e tudo o que ela usa. */
  async cena(ficheiro, pais = []) {
    if (pais.includes(ficheiro))
      throw new Error(
        `a cena ${ficheiro} contém-se a si própria: ${[...pais, ficheiro].join(" → ")}`,
      );
    if (!this.cenas.has(ficheiro)) {
      this.aCarregar++;
      try {
        await this._lerCena(ficheiro, pais);
      } finally {
        this.aCarregar--;
      }
    }
    return this.cenas.get(ficheiro);
  }

  async _lerCena(ficheiro, pais) {
    const r = await this.recursos.pedir(this.enderecoDe(ficheiro));
    if (!r.ok) throw new Error(`não consegui ler a cena ${ficheiro} (${r.status})`);
    const j = await r.json();
    if (!j?.raiz) throw new Error(`${ficheiro} não é uma cena (falta «raiz»)`);
    await this.preparar(j.raiz, [...pais, ficheiro]);
    this.cenas.set(ficheiro, j);
  }

  /** Carrega o que uma descrição de nó (e os filhos) usa. */
  async preparar(dados, pais = [], tolerante = this.aoFalhar) {
    const faz = async (p) => {
      try {
        await p;
      } catch (e) {
        if (!tolerante) throw e;
        tolerante(e, dados);
      }
    };
    const lista = [];
    if (dados.cena) lista.push(faz(this.cena(dados.cena, pais)));
    else {
      const C = TIPOS.get(dados.tipo ?? "No3D");
      if (!C) lista.push(faz(Promise.reject(new Error(`tipo de nó desconhecido: ${dados.tipo}`))));
      else {
        for (const f of usados(C, dados))
          lista.push(faz(f.endsWith(".cena.json") ? this.cena(f, pais) : this._ler(f)));
        const p = C.preparar?.(dados.props); // o que o tipo precisa além de ficheiros (a interface, por exemplo)
        if (p) lista.push(faz(p));
      }
    }
    if (dados.guiao?.ficheiro) lista.push(faz(this.guiao(dados.guiao.ficheiro)));
    for (const f of dados.filhos ?? []) lista.push(this.preparar(f, pais, tolerante));
    await Promise.all(lista);
    if (dados.cena && (dados.props || dados.mudancas))
      await this._prepararMudancas(dados, pais, tolerante, faz);
  }

  /**
   * Uma cópia com outro modelo ou outra textura, na raiz ou lá dentro: carrega o que mudou.
   * @param {import("./mudancas.js").No} copia
   * @param {string[]} pais as cenas por onde se passou, para achar ciclos
   * @param {Function | null} tolerante
   * @param {(promessa: Promise<any>) => Promise<void>} faz
   */
  async _prepararMudancas(copia, pais, tolerante, faz) {
    const raiz = this.raizDe(copia.cena);
    if (!raiz) return;
    const junta = juntarCena(raiz, copia);
    const Classe = TIPOS.get(junta.tipo ?? "No3D");
    for (const ficheiro of Classe ? usados(Classe, junta) : [])
      await faz(ficheiro.endsWith(".cena.json") ? this.cena(ficheiro, pais) : this._ler(ficheiro));
    const daCena = raiz.filhos ?? [];
    const mudados = junta.filhos.filter((filho, i) => i < daCena.length && filho !== daCena[i]);
    await Promise.all(mudados.map((filho) => this.preparar(filho, pais, tolerante)));
  }

  /**
   * A raiz de uma cena já lida, com a cena de onde herda por baixo.
   * @param {string} ficheiro
   * @returns {import("./mudancas.js").No | null} null se não estiver lida
   */
  raizDe(ficheiro) {
    return raizCompleta(ficheiro, (cena) => this.cenas.get(cena)?.raiz);
  }

  /** Cria os nós (tudo já tem de estar carregado). aoCriar(no, dados) é chamado para cada um. */
  criar(dados, aoCriar = null, dentroDe = null, dentroDaCena = false) {
    let d = dados;
    let quantosDaCena = 0; // os primeiros filhos vêm da cena; os outros são de quem a usa
    if (dados.cena) {
      const raiz = this.raizDe(dados.cena);
      quantosDaCena = raiz?.filhos?.length ?? 0;
      if (raiz) d = juntarCena(raiz, dados);
      else {
        const e = new Error(
          `a cena ${dados.cena} ainda não foi carregada (num guião, junta-a a «static precarregar»)`,
        );
        if (!this.aoFalhar || !dentroDaCena) throw e; // a falha já ficou registada em preparar()
        d = vazio(dados);
      }
    }
    if (!TIPOS.has(d.tipo ?? "No3D")) {
      if (!this.aoFalhar) throw new Error(`tipo de nó desconhecido: ${d.tipo}`);
      d = vazio(d);
    }
    const C = TIPOS.get(d.tipo ?? "No3D");
    const no = new C(d.nome ?? d.tipo ?? "No3D", d.props);
    no.cena = dados.cena ?? null;
    aoCriar?.(no, dentroDe ? null : dados, dentroDe);
    for (const g of d.grupos ?? []) no.grupo(g);
    if (d.guiao?.ficheiro) {
      const G = this.guioes.get(d.guiao.ficheiro);
      if (G) {
        const g = (no.guiao = new G(no));
        g.ficheiro = d.guiao.ficheiro;
        avisarColisoes(G, d.guiao.ficheiro);
        for (const [n, e] of Object.entries(esquemaDoGuiao(G))) {
          const v = d.guiao.props?.[n] ?? e.valor;
          g[n] = Array.isArray(v) ? [...v] : v;
        }
      }
    }
    ligarPelaCena(no, d.ligacoes);
    for (const [i, filho] of (d.filhos ?? []).entries())
      no.juntar(this.criar(filho, aoCriar, i < quantosDaCena ? no : dentroDe, true));
    return no;
  }
}

/** O lugar de um nó que não se conseguiu criar: os filhos e quem o procura pelo nome continuam a funcionar. */
const vazio = (d) => ({
  ...d,
  tipo: "No3D",
  props: Object.fromEntries(
    ["pos", "rot", "escala", "visivel"]
      .filter((k) => d.props?.[k] !== undefined)
      .map((k) => [k, d.props[k]]),
  ),
});

export { Guiao, juntarCena };
