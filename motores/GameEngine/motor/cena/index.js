// Cenas e nós com editor (como no Godot). Um jogo feito no editor só precisa disto:
//   import { correrProjeto } from "./motor/cena/index.js";
//   await correrProjeto();                       // lê projeto.json e abre a cena principal
import { criarJogo } from "../core/jogo.js";
import { Arvore } from "../nos/arvore.js";
import { Biblioteca, TIPOS } from "./cenas.js";
import { EcraDividido } from "./dividido.js";
import { Medidor } from "./medir.js";
import { lingua } from "../core/lingua.js";
import { criarGuardados } from "../extras/guardar.js";
import { ligarPresencaDiscord } from "../extras/discord-presenca.js";
import { interfaceDaArvore } from "./interface.js";
import { Ar } from "./ar.js";
import { largarSemUso } from "./largar.js";
import { avisarMaterial, ficheirosDoMaterial } from "./visuais.js";

export { Biblioteca, GRUPOS_DE_TIPOS, juntarCena, registarTipo, TIPOS } from "./cenas.js";
export { seguirMontado } from "./mudancas.js";
export { esquemaDoGuiao, Guiao } from "./guiao.js";
export { esquemaDe, No3D, NoCena, P, sinaisDe } from "./no3d.js";
export { No2D, ancoraNoMundo, render2dDe, sentidoDaRotacao } from "./no2d.js";
export { Camara2D, Forma2D, Luz2D, LuzDirecional2D, Mapa2D, Sprite2D } from "./visuais2d.js";
export { comMosaico, letrasDoMapa } from "../r2d/mosaicos.js";
export { SpriteAnimado2D } from "./sprite2d-animado.js";
export { Ambiente2D, Linha2D, OclusorLuz2D, Particulas2D, Poligono2D, Rasto2D, Texto2D } from "./efeitos2d.js";
export { Caminho2D, Marcador2D, Paralaxe2D, Projetil2D, Raio2D, SeguirCaminho2D, Som2D } from "./jogo2d-extras.js";
export { Dialogo2D } from "./dialogo2d.js";
export { Navegacao2D } from "./navegacao2d.js";
export {
  Area2D,
  CorpoAnimado2D,
  CorpoDinamico2D,
  CorpoFixo2D,
  Inimigo2D,
  Junta2D,
  MaoDoRato2D,
  Personagem2D,
} from "./corpos2d.js";
export * from "./visuais.js";
export { atingir, Inimigo, Navegacao, Projetil } from "./inteligencia.js";
export { ObstaculoNav } from "./obstaculo-nav.js";
export { convexoDe } from "./convexo.js";
export { Multidao } from "./multidao.js";
export { Escada, Ligacao } from "./ligacoes.js";
export { Liquido } from "./liquido.js";
export { navegacaoEm } from "./andar.js";
export { Agitador, Fogo, Fumo, NevoaRasteira, usarCampo } from "./fluidos.js";
export { Vento } from "./vento.js";
export { Comandos, lerComandos } from "./comandos.js";
export { Cabelo } from "./cabelo.js";
export { SincronizadorRede } from "./rede.js";
export * from "./juntar.js";
export * from "./gerador.js";
export { lingua, t } from "../core/lingua.js";
export { Medidor, objetosDoNo } from "./medir.js";
export * from "./corpos.js";
export * from "./juntas.js";
export * from "./animador.js";
export { ArvoreDeAnimacao } from "./estados.js";
export { PesNoChao } from "./pes-no-chao.js";
export { MaoAgarra } from "./mao-agarra.js";
export { OlharPara } from "./olhar-para.js";
export { OssoComMola } from "./osso-com-mola.js";
export { RostoVivo } from "./rosto-vivo.js";
export { Raio } from "./raio.js";
export { Ragdoll } from "./ragdoll.js";
export { SondaDeReflexo } from "./sonda-de-reflexo.js";
export { Decalque } from "./decalque.js";
export { Rasto } from "./rasto.js";
export { Sprite } from "./sprite.js";
export { Bocados } from "./bocados.js";
export { Caminho3D, SeguirCaminho } from "./caminho.js";
export { MapaDeGrelha } from "./grelha3d.js";
export { Ar, arDe } from "./ar.js";
export { Pluma, potenciaDaChama } from "./calor.js";
export { grafoPronto } from "./estados-prontos.js";
export { erroNoGrafo } from "./estados-validar.js";
export { DO_PERSONAGEM } from "./estados-contas.js";
export * from "./mundo.js";
export * from "./interface.js";
export * as contas from "./contas.js";

/** Uma fuga sobe em quase todas as voltas; o que sobe uma vez e fica é memória guardada de propósito. */
export function fugaEm(valores) {
  let subidas = 0;
  for (let i = 1; i < valores.length; i++) if (valores[i] > valores[i - 1]) subidas++;
  return (
    valores.at(-1) > valores[0] && subidas >= Math.max(1, Math.ceil((valores.length - 1) * 0.6))
  );
}

/** A árvore de nós com cenas em ficheiro. */
export class ArvoreDeCenas extends Arvore {
  /** base: o endereço da pasta do projeto. Sem isto, o da página. */
  constructor(jogo, { editor = false, base = document.baseURI } = {}) {
    super();
    this.editor = editor;
    this.camara = null;
    /** O vento e a temperatura em cada ponto: arvore.ar.em(ponto, saida). */
    this.ar = new Ar(this);
    /** Quem reparte o ecrã entre as câmaras com «jogador». arvore.dividido.camaras: as que estão no ecrã (vazia com um ecrã só). */
    this.dividido = new EcraDividido(this);
    this.cenas = new Biblioteca(jogo.recursos, base);
    /** Ao trocar de cena, tira da memória o que a nova já não usa. Vem de «largarRecursos» no projeto.json. */
    this.largarRecursos = false;
    // os nós leem os ficheiros do projeto pelo nome: jogo.recursos.get("modelos/casa.glb")
    this.jogo = Object.create(jogo, { recursos: { value: this.cenas }, original: { value: jogo } });
    this._depois = [];
    this._esperas = [];
    /** Valores do jogo que a interface mostra sozinha: arvore.valores.vida = 80. Ficam de uma cena para a outra. */
    this.valores = {};
    this._largarLingua = lingua.mudou.ligar(() => {
      (function ver(n) {
        n._linguaMudou?.();
        n.filhos.forEach(ver);
      })(this.raiz);
    });
  }
  /** O jogo só arranca depois desta promessa (menus, sons, dados da rede). Chama-se em pronto(), na primeira cena. */
  esperarPor(promessa) {
    this._esperas.push(promessa);
    return promessa;
  }
  /** Corre uma função quando o que está a ser montado acabar. */
  depois(fn) {
    this._depois.push(fn);
  }
  _acabar() {
    while (this._depois.length) this._depois.shift()();
  }

  ligarAo(jogo) {
    jogo.emPausa = () => this.arrumar();
    jogo.atualizar = (dt) => this.atualizar(dt);
    jogo.desenhar = (dt, alfa) => this.desenhar(dt, alfa);
    return this;
  }
  arrumar() {
    super.arrumar();
    this._acabar();
  }
  /** Destrói a cena e o que vive entre cenas. A árvore já não serve depois disto. */
  fechar() {
    this._largarLingua();
    this._proximaCena = undefined;
    this.raiz._destruir();
    this._fila.length = 0;
    this.cena = null;
  }
  atualizar(dt) {
    this._animar(dt, "fisica");
    super.atualizar(dt);
    this._acabar();
  }
  desenhar(dt, alfa) {
    if (!this.jogo.pausado) this._animar(dt, "imagem");
    if (this.jogo.modo !== "2d") this.dividido.acertar();
    super.desenhar(dt, alfa);
    // depois de as câmaras se mexerem: os sprites viram-se para onde elas ficaram
    for (const sprite of this._grupos.get("_sprites") ?? []) sprite._acertar();
    this._reacao?.correr(this.jogo.pausado ? 0 : dt);
  }
  // antes dos outros nós: o que um Animador muda vê-se no mesmo fotograma, esteja onde estiver na árvore
  _animar(dt, modo) {
    if (this._animadores?.size) for (const a of [...this._animadores]) a._correr(dt, modo);
  }

  /** Troca de cena: await arvore.irPara("cenas/nivel2.cena.json"). Também acaba com o jogo em pausa: a cena nova fica à espera de jogo.pausado = false. */
  async irPara(ficheiro) {
    await this.cenas.cena(ficheiro);
    const no = this.cenas.criar({ cena: ficheiro });
    const pronto = new Promise((r) => this.cenaMudou.ligar(() => r(no), { umaVez: true }));
    this.mudarCena(no);
    this.pausada = false;
    // fora do ciclo do jogo (no arranque) troca já
    if (!this._aCorrer) {
      this._limpar();
      this._acabar();
    }
    const montada = await pronto;
    if (this._aCorrer && this.jogo?.render?.pronto) {
      await this.jogo.render.pronto(null, (m) => m.visivel !== false);
    }
    return montada;
  }
  /** Tira da memória o que já ninguém usa. @returns {{ ficheiros: number, cenas: number, guioes: number }} */
  largarSemUso() {
    return largarSemUso(this);
  }
  _varrer() {
    // primeiro os ficheiros: assim a placa já não os encontra em uso
    if (this.largarRecursos) this.largarSemUso();
    super._varrer();
  }
  async recomecar() {
    return this.irPara(this.cena.cena);
  }

  /**
   * Muda um material partilhado em todas as peças que o usam: await arvore.mudarMaterial("recursos/pedra.material.json", { cor: "#556677" }).
   * Só vale para esta partida: o ficheiro fica como está.
   */
  async mudarMaterial(ficheiro, valores) {
    const m = { ...(await this.cenas.ler(ficheiro)), ...valores };
    for (const f of ficheirosDoMaterial(m)) await this.cenas.ler(f);
    this.cenas._valores.set(ficheiro, m);
    avisarMaterial(this.raiz, ficheiro);
  }

  /**
   * Recarrega um guião em quente (hot-reload) preservando o estado serializável dos nós que o usam.
   * @param {string} ficheiro Ex.: "guioes/jogador.js"
   * @returns {Promise<number>} Quantos nós foram recarregados.
   */
  async recarregarGuiao(ficheiro) {
    this.cenas.guioes.delete(ficheiro);
    const velha = this.cenas.versao;
    this.cenas.versao = String(Date.now());
    let Nova;
    try {
      Nova = await this.cenas.guiao(ficheiro);
    } finally {
      this.cenas.versao = velha;
    }
    let count = 0;
    const visitar = (no) => {
      if (no.guiao?.ficheiro === ficheiro) {
        const antigo = no.guiao;
        const estado = {};
        for (const [k, v] of Object.entries(antigo)) {
          if (k === "no" || k === "ficheiro" || k === "jogo" || k === "arvore" || k === "_desligado")
            continue;
          if (typeof v === "function") continue;
          if (
            v === null ||
            typeof v === "number" ||
            typeof v === "string" ||
            typeof v === "boolean" ||
            (Array.isArray(v) && v.every((x) => typeof x !== "function"))
          ) {
            estado[k] = Array.isArray(v) ? [...v] : v;
          }
        }
        try {
          antigo.sair?.();
        } catch (e) {
          console.error(e);
        }
        const novo = new Nova(no);
        novo.ficheiro = ficheiro;
        Object.assign(novo, estado);
        no.guiao = novo;
        try {
          novo.pronto?.();
        } catch (e) {
          console.error(e);
        }
        count++;
      }
      for (const f of no.filhos) visitar(f);
    };
    visitar(this.raiz);
    return count;
  }

  /** Quanto gasta a cena e cada nó desde a última pergunta (ver Medidor.ler). A primeira resposta ainda não tem tempos: pergunta outra vez daí a um segundo. */
  diagnostico(quantos) {
    return (this._medidor ??= new Medidor(this)).ler(quantos);
  }

  /** O que está vivo agora. Se um destes números sobe a cada troca de cena, alguma coisa não foi devolvida. */
  contarVivos() {
    const { render: r, fisica } = this.jogo ?? {};
    const e = r?.estatisticas ?? {};
    let nos = 0;
    (function ver(n) {
      nos++;
      n.filhos.forEach(ver);
    })(this.raiz);
    let grupos = 0;
    for (const g of this._grupos.values()) grupos += g.size;
    return {
      texturas: e.texturas ?? 0,
      malhas: e.malhas ?? 0,
      buffers: e.buffers ?? 0,
      programas: e.programas ?? 0,
      memoriaGpu: r?.memoriaGpu?.() ?? 0,
      nos,
      grupos,
      animacoes: this._tweens.length,
      ficheiros: this.cenas._valores.size,
      luzes: r?.luzes?.size ?? 0,
      modelos: r?._modelos?.size ?? 0,
      objetosQueSeguem: r?._seguem?.size ?? 0,
      corpos: fisica?.corpos?.filter(Boolean).length ?? 0,
      pagina: document.getElementsByTagName("*").length,
    };
  }
  /** Sai da cena, entra outra vez e espera que assente. Devolve contarVivos(). */
  async darUmaVolta(ficheiro = this.cena?.cena) {
    const r = this.jogo?.render;
    const quadro = () =>
      new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    this.mudarCena(
      this.cenas.criar({ tipo: this.jogo?.modo === "2d" ? "No2D" : "No3D", nome: "Vazio" }),
    );
    if (!this._aCorrer) {
      this._limpar();
      this._acabar();
    }
    await quadro();
    r?.libertarSemUso?.();
    await this.irPara(ficheiro);
    // os geradores acabam depois de a cena abrir
    const aGerar = (n) => n.aGerar === true || n.filhos.some(aGerar);
    for (const fim = performance.now() + 15000; aGerar(this.raiz) && performance.now() < fim;)
      await quadro();
    await quadro();
    r?.libertarSemUso?.();
    return this.contarVivos();
  }
  /** Entra e sai de uma cena N vezes e compara o que ficou vivo. A primeira volta não conta: enche o que se guarda de propósito. */
  async testarFugas(vezes = 5, ficheiro = this.cena?.cena) {
    if (!ficheiro) throw new Error("testarFugas: indica o ficheiro da cena");
    const antes = await this.darUmaVolta(ficheiro);
    const voltas = [];
    for (let i = 1; i <= vezes; i++)
      voltas.push({ volta: i, ...(await this.darUmaVolta(ficheiro)) });
    const depois = voltas.at(-1);
    const diferenca = Object.fromEntries(Object.keys(antes).map((k) => [k, depois[k] - antes[k]]));
    const sobem = Object.keys(antes).filter((k) => fugaEm([antes, ...voltas].map((v) => v[k])));
    return { ok: !sobem.length, sobem, vezes, antes, depois, diferenca, voltas };
  }

  /** Onde os letreiros e botões vivem, por cima do jogo. jogador: só por cima da parte dele, com o ecrã dividido. */
  camadaUi(jogador = 0) {
    if (jogador > 0 && !this.editor) return this.dividido.camada(jogador);
    if (!this._ui) {
      this._ui = document.createElement("div");
      this._ui.className = "motor-letreiros";
      this._ui.style.cssText =
        "position:fixed;inset:0;pointer-events:none;z-index:4;overflow:hidden";
      document.body.appendChild(this._ui);
    }
    return this._ui;
  }
}

export const PROJETO = {
  modo: "3d",
  cenaPrincipal: "cenas/principal.cena.json",
  cenaDeAbertura: "",
  tempoDeAbertura: 0,
  globais: {},
  gravidade: [0, -20, 0],
  resolucao: 1.5,
  limiteFps: 60,
  texturasNoTelemovel: 1024,
  largarRecursos: false,
  fisica: "jogo",
  orcamento: { triangulos: 300000, chamadas: 150, memoriaMb: 256, msCpu: 16.6 },
  toque: { alavanca: true, botoes: [{ nome: "saltar", icone: "saltar" }] },
  entradas: { correr: ["ShiftLeft", "pad10"] },
};

/** As línguas do projeto: a primeira é aquela em que o jogo foi escrito, as outras leem-se de textos/<língua>.json. A escolha do jogador fica guardada. */
async function porLinguas(linguas, base) {
  const g = criarGuardados("lingua", { aoFalhar: null });
  lingua.configurar({
    original: linguas[0],
    disponiveis: linguas,
    ler: async (l) => {
      const r = await fetch(new URL(`textos/${l}.json`, base));
      if (!r.ok) throw new Error(`falta o ficheiro textos/${l}.json`);
      return r.json();
    },
  });
  const quer = g.ler("escolhida", null);
  await lingua.mudar(linguas.includes(quer) ? quer : lingua.doAparelho());
  lingua.mudou.ligar((l) => g.escrever("escolhida", l));
}

/** Lê projeto.json e põe o jogo a correr. cena: abre outra cena em vez da principal. */
export async function correrProjeto({
  projeto = "projeto.json",
  cena = null,
  base = document.baseURI,
} = {}) {
  const r = await fetch(new URL(projeto, base));
  const dados = { ...PROJETO, ...(r.ok ? await r.json() : null) };
  for (const m of dados.modulos ?? []) await import(new URL(m, base).href); // tipos de nó próprios (registarTipo)
  const modo = dados.modo === "2d" ? "2d" : "3d";
  const jogo = await criarJogo({
    modo,
    fisica:
      dados.fisica === "nenhuma"
        ? false
        : {
            gravidade: dados.gravidade ?? (modo === "2d" ? [0, -25] : [0, -20, 0]),
            motor: modo === "2d" ? "jogo" : (dados.fisica ?? "jogo"),
          },
    maxDpr: dados.resolucao,
    limiteFps: dados.limiteFps,
    desenvolvimento: dados.desenvolvimento,
    ecraDeErro: dados.ecraDeErro,
  });
  for (const [n, t] of Object.entries(dados.entradas ?? {})) jogo.input.acao(n, t);
  if (matchMedia("(pointer: coarse)").matches) jogo.recursos.maxImagem = dados.texturasNoTelemovel;
  if (modo === "3d") jogo.render.compilarEmParalelo = true; // os shaders compilam todos ao mesmo tempo
  if (dados.linguas?.length > 1)
    await porLinguas(dados.linguas, base).catch((e) => console.error(e));
  const arvore = new ArvoreDeCenas(jogo).ligarAo(jogo);
  jogo.arvore = arvore;
  arvore.largarRecursos = dados.largarRecursos === true;
  arvore.discord = ligarPresencaDiscord(arvore, dados);
  window.__arvore = arvore; // para os testes automáticos
  // no aparelho do jogador, um ficheiro ou um guião em falta não pode impedir a cena de abrir
  if (!jogo.desenvolvimento)
    arvore.cenas.aoFalhar = (e, d) => jogo.aguentar(e, `a abrir «${d.nome ?? "?"}»`);
  // o que o jogador mudou nas definições (volumes, teclas, gráficos) vale desde o primeiro instante, mesmo que esta cena não tenha interface
  if (criarGuardados("jogo:ui", { aoFalhar: null }).ler("opcoes", null))
    arvore.esperarPor(interfaceDaArvore(arvore));
  // quanto demorou cada parte do arranque, em ms desde que a página abriu
  const fases = (jogo.estatisticas.fases = { motor: Math.round(performance.now()) });
  const fase = (n) => {
    fases[n] = Math.round(performance.now());
  };
  const abertura = !cena && dados.cenaDeAbertura ? dados.cenaDeAbertura : null;
  const alvo = cena ?? dados.cenaPrincipal;
  let inicioAbertura = 0;
  try {
    if (abertura) {
      inicioAbertura = performance.now();
      await arvore.cenas.cena(abertura);
      await arvore.irPara(abertura);
      arvore._aCorrer = true;
      jogo.iniciar();
    }
    for (const [nome, ficheiro] of Object.entries(dados.globais ?? {})) {
      if (!ficheiro || arvore.global[nome]) continue;
      await arvore.cenas.cena(ficheiro);
      arvore.autoload(nome, arvore.cenas.criar({ cena: ficheiro, nome }));
    }
    await arvore.cenas.cena(alvo);
    fase("ficheiros");
    if (abertura && dados.tempoDeAbertura > 0) {
      const falta = dados.tempoDeAbertura * 1000 - (performance.now() - inicioAbertura);
      if (falta > 0) await new Promise((ok) => setTimeout(ok, falta));
    }
    await arvore.irPara(alvo);
    fase("nos");
    // o que está escondido compila depois de o jogo abrir
    await jogo.render.pronto?.(null, (m) => m.visivel !== false);
    fase("shaders");
    await Promise.all(arvore._esperas);
    fase("esperas");
  } catch (e) {
    jogo.falhar?.(e);
    throw e;
  }
  if (dados.toque) jogo.input.controlosTacteis(dados.toque);
  if (!abertura) {
    arvore._aCorrer = true;
    jogo.iniciar();
  }
  requestAnimationFrame(() => requestAnimationFrame(() => jogo.render.pronto?.()));
  return { jogo, arvore };
}
