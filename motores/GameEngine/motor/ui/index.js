// Interface pronta para jogos: menus, modais, HUD e avisos.
// É HTML por cima do canvas: texto nítido, e não custa nada ao desenho do jogo.
//
//   const ui = await criarInterface({ jogo, nome: "arena", destaque: "#ffcf4a", estilo: "consola" });
//   ui.titulo({ titulo: "Arena", botoes: [{ texto: "Jogar", principal: true, ao: () => ui.fechar() }] });
//   const cristais = ui.hud.contador({ icone: "cristal", valor: "0/8" });   cristais.definir("1/8");
//   ui.ligarPausa({ botoes: () => [{ texto: "Recomeçar", icone: "repetir", ao: recomecar }] });
//   ui.aviso("Gema!");   ui.resultado({ titulo: "Ganhaste!", dados: [["Tempo", "31 s"]], botoes: [...] });
//   if (await ui.confirmar({ titulo: "Sair?" })) sair();
//
// Cada coisa no seu módulo. Este ficheiro só gere a pilha de ecrãs.
//   pecas.js (botões e campos)   hud.js   avisos.js   navegacao.js (teclado e comando)
//   modais/ (um ficheiro por modal, com o seu .css)   css/ (base)   estilos/ (um ficheiro por estilo)
// Um modal teu faz-se com ui.abrir, sem mexer nesta pasta.
//
// Os menus funcionam com rato, toque, teclado (setas, Enter, Esc) e comando.
import { Sinal } from "../nos/sinal.js";
import { criarGuardados } from "../extras/guardar.js";
import { carregarCss, deHtml, el } from "./dom.js";
import { cubo, icone } from "./icones.js";
import { ESTILOS } from "./estilos.js";
import * as pecas from "./pecas.js";
import * as medida from "./personalizar.js";
import { Hud } from "./hud.js";
import { Avisos } from "./avisos.js";
import { ligarComando, ligarTeclado } from "./navegacao.js";
import { ajuda } from "./modais/ajuda.js";
import { confirmar } from "./modais/confirmar.js";
import { definicoes } from "./modais/definicoes.js";
import { dialogo } from "./modais/dialogo.js";
import { graficos } from "./modais/graficos.js";
import { inventario } from "./modais/inventario.js";
import { loja } from "./modais/loja.js";
import { niveis } from "./modais/niveis.js";
import { Legendas, linhasDaLegenda } from "./legendas.js";
import { CANAIS } from "../core/som.js";
import { lingua, t } from "../core/lingua.js";
import { ligarPausa, pausar } from "./modais/pausa.js";
import { resultado } from "./modais/resultado.js";
import { teclas } from "./modais/teclas.js";

export { cubo, icone, ESTILOS, lingua, linhasDaLegenda, pecas, t };

// a ordem conta: base, modais, ecrãs pequenos e só depois os estilos
const FOLHAS = [
  "./css/base.css",
  "./css/pecas.css",
  "./css/hud.css",
  "./css/avisos.css",
  "./modais/grelha.css",
  "./modais/dialogo.css",
  "./css/layout.css",
  "./css/cena.css",
  "./css/pequeno.css",
  ...Object.keys(ESTILOS)
    .filter((n) => n !== "classico")
    .map((n) => `./estilos/${n}.css`),
];

let folhas = null;

/**
 * Opções: jogo (o de criarJogo; sem ele a interface funciona na mesma), nome (para guardar as
 * definições), destaque e tinta (cor principal e cor do texto por cima dela), estilo (um dos
 * ESTILOS; padrão "limpo"), sons (false cala os menus), dono (um guião ou um nó: quando ele sai, a interface
 * desmonta-se sozinha. Sem dono, uma interface feita numa cena fica na página depois de a cena sair: usa-o, ou ui.desligar()).
 */
export async function criarInterface({ dono = null, ...opcoes } = {}) {
  await carregarFolhas();
  const ui = aInterface(opcoes);
  const no = dono?.no ?? dono;
  // a cena pode ter saído enquanto se lia o CSS
  if (no?.libertado) ui.desligar();
  else no?._ligacoes.push(() => ui.desligar());
  return ui;
}
function aInterface(opcoes) {
  // as cenas de interface já criaram uma: o jogo fica com essa, com as opções dele
  if (Interface.atual?._dasCenas) {
    const ui = Interface.atual;
    ui._dasCenas = false;
    ui._configurar({ estilo: ui.estilo, ...opcoes, jogo: opcoes.jogo ?? ui.jogo });
    return ui;
  }
  return new Interface(opcoes);
}
/** O CSS da interface, uma só vez. */
export const carregarFolhas = () => (folhas ??= carregarCss(FOLHAS, import.meta.url));
/** A interface que os nós das cenas usam quando o jogo não criou nenhuma. */
export function interfaceDasCenas(jogo) {
  const ui = new Interface({ jogo, estilo: document.documentElement.dataset.ui ?? "limpo" });
  ui._dasCenas = true;
  return ui;
}

export class Interface {
  constructor(opcoes = {}) {
    /** A última interface criada. */
    Interface.atual = this;
    this.toque = matchMedia("(pointer: coarse)").matches;

    this._pilha = [];
    this._pausa = null;
    this.desligada = false;
    this._fim = new AbortController(); // tira de uma vez o que ficou à escuta na página
    this.abriu = new Sinal("abriu");
    this.fechou = new Sinal("fechou"); // já não há menus: o jogo continua

    this._ecras = el("div", "ui-ecras ui-raiz");
    this._avisos = new Avisos();
    this.hud = new Hud(this);
    this._legendas = new Legendas(this);
    document.body.append(
      this.hud.raiz,
      this._ecras,
      this._avisos.raiz,
      this._legendas.raiz,
      this._avisos.cortina,
    );

    this._contadorFps = null;
    this._configurar(opcoes);

    ligarTeclado(this);
    ligarComando(this);
    addEventListener("pointerdown", () => document.body.classList.remove("ui-teclas-ativas"), {
      capture: true,
      signal: this._fim.signal,
    });
  }

  /** Desmonta tudo: menus, HUD, avisos, teclas e comando. O jogo deixa de estar em pausa. Não volta a servir: cria outra. */
  desligar() {
    if (this.desligada) return;
    this.fechar();
    this.desligada = true;
    this._tirarTodos();
    if (this.jogo) {
      this.jogo.pausado = false;
      if (this.jogo.input) this.jogo.input.bloqueado = false;
    } // um ecrã aberto por outro ao fechar não deixa o jogo parado
    this._contadorFps?.();
    this._contadorFps = null;
    this._fim.abort();
    this.hud.desligar();
    this._avisos.desligar();
    this._legendas.desligar();
    this._ecras.remove();
    if (Interface.atual === this) {
      Interface.atual = null;
      document.body.classList.remove("ui-ecra-aberto", "ui-no-titulo", "ui-teclas-ativas");
    }
  }

  _configurar({
    jogo = null,
    nome = "jogo",
    destaque = null,
    tinta = null,
    estilo = "limpo",
    sons = true,
  } = {}) {
    this.estilo = estilo;
    this.jogo = jogo;
    this.sons = sons;
    if (destaque) document.documentElement.style.setProperty("--ui-destaque", destaque);
    if (tinta) document.documentElement.style.setProperty("--ui-tinta", tinta);
    this._guardados = criarGuardados(nome + ":ui", { aoFalhar: null });
    this.opcoes = {
      volume: 0.8,
      musica: 1,
      efeitos: 1,
      voz: 1,
      fps: false,
      limiteFps: null,
      escala: 1,
      escalaUi: 1,
      ...this._guardados.ler("opcoes", {}),
    };
    this._aplicar();
  }

  /** Muda o aspeto de todos os menus e do HUD, mesmo com o jogo a correr. */
  get estilo() {
    return document.documentElement.dataset.ui;
  }
  set estilo(nome) {
    if (!Object.hasOwn(ESTILOS, nome)) {
      console.warn(
        `estilo de interface desconhecido: ${nome} (há: ${Object.keys(ESTILOS).join(", ")})`,
      );
      nome = "limpo";
    }
    document.documentElement.dataset.ui = nome;
  }

  // ---------- pilha de ecrãs ----------

  get aberta() {
    return this._pilha.length > 0;
  }
  /** Nome do ecrã de cima, ou null. */
  get ecraAtual() {
    return this._pilha.at(-1)?.nome ?? null;
  }

  /** Fecha o que houver e mostra este ecrã. */
  mostrar(config) {
    const saidos = this._tirarTodos();
    const ecra = this.abrir(config);
    this._avisarSaida(saidos);
    return ecra;
  }

  /**
   * Põe um ecrã por cima do atual. config: { nome, tipo: "janela" | "titulo" | "dialogo", larga,
   * titulo, realce, subtitulo, simbolo (ícone grande), conteudo: [elementos], botoes: [{ texto,
   * icone, principal, perigo, ao }], rodape, aoVoltar (false = não se pode voltar atrás),
   * aoSair (o ecrã saiu, seja como for), pausar (parar o jogo e calar o som dele), comSom (com pausar: o som do jogo continua) }
   */
  abrir(config) {
    const {
      tipo = "janela",
      titulo,
      realce,
      subtitulo,
      simbolo,
      conteudo = [],
      botoes = [],
      rodape,
      larga = false,
    } = config;
    // ui.livre dá o elemento todo: sem caixa, cabeça nem botões do motor
    const caixa =
      config.elementoLivre ??
      this._montarCaixa({ titulo, realce, subtitulo, simbolo, conteudo, botoes, rodape });

    const raiz = el("div", `ui-ecra ${tipo}${larga ? " larga" : ""}`, caixa);
    raiz.dataset.nome = config.nome ?? titulo ?? "ecra";
    if (this._pilha.length) this._pilha.at(-1).raiz.hidden = true;
    const ecra = { ...config, tipo, nome: config.nome ?? titulo ?? "ecra", raiz };
    this._pilha.push(ecra);
    this._ecras.append(raiz);
    this._estado();
    // quem usa teclado ou comando começa no botão principal
    const alvo =
      raiz.querySelector(".ui-botao.principal") ?? raiz.querySelector("button:not(:disabled)");
    alvo?.focus({ preventScroll: true });
    this.abriu.emitir(ecra.nome);
    return ecra;
  }

  _montarCaixa({ titulo, realce, subtitulo, simbolo, conteudo, botoes, rodape }) {
    const caixa = el("div", "ui-caixa");
    if (simbolo) caixa.append(el("div", "ui-simbolo", deHtml(icone(simbolo))));
    if (titulo || subtitulo) {
      const h = titulo && el("h1", "", titulo, realce && el("em", "", realce));
      caixa.append(el("div", "ui-cabeca", h, subtitulo && el("p", "", subtitulo)));
    }
    if (conteudo.length) caixa.append(el("div", "ui-conteudo", ...conteudo));
    if (botoes.some(Boolean)) {
      const lista = el("div", "ui-botoes");
      botoes.filter(Boolean).forEach((b, i) => {
        const botao = b instanceof Node ? b : this.botao(b.texto, b.ao, b);
        botao.style.setProperty("--i", i);
        lista.append(botao);
      });
      caixa.append(lista);
    }
    if (rodape) caixa.append(el("div", "ui-rodape", rodape));
    return caixa;
  }

  /** Volta ao ecrã anterior (ou ao jogo, se era o único). */
  voltar() {
    const ecra = this._pilha.at(-1);
    if (!ecra || ecra.aoVoltar === false) return;
    this._pilha.pop().raiz.remove();
    const baixo = this._pilha.at(-1);
    if (baixo) {
      baixo.raiz.hidden = false;
      baixo.raiz.querySelector("button:not(:disabled)")?.focus({ preventScroll: true });
    }
    this._estado();
    ecra.aoVoltar?.();
    this._avisarSaida([ecra]);
    if (!this.aberta) this.fechou.emitir();
  }

  /** Tira um ecrã, esteja ou não por cima dos outros. */
  tirarEcra(ecra) {
    const i = this._pilha.indexOf(ecra);
    if (i < 0) return;
    const cima = i === this._pilha.length - 1;
    this._pilha.splice(i, 1);
    ecra.raiz.remove();
    const baixo = this._pilha.at(-1);
    if (cima && baixo) {
      baixo.raiz.hidden = false;
      baixo.raiz.querySelector("button:not(:disabled)")?.focus({ preventScroll: true });
    }
    this._estado();
    this._avisarSaida([ecra]);
    if (!this.aberta) this.fechou.emitir();
  }

  /** Fecha todos os menus. */
  fechar() {
    if (!this._pilha.length) return;
    const saidos = this._tirarTodos();
    this._estado();
    this._avisarSaida(saidos);
    if (!this.aberta) this.fechou.emitir();
  }

  _tirarTodos() {
    const saidos = this._pilha;
    for (const e of saidos) e.raiz.remove();
    this._pilha = [];
    return saidos;
  }

  _avisarSaida(ecras) {
    // um erro num modal não deixa os outros por avisar
    for (const e of ecras) {
      try {
        e.aoSair?.();
      } catch (erro) {
        console.error(erro);
      }
    }
  }

  _estado() {
    if (this.desligada) return; // um temporizador antigo já não manda no jogo
    const aberta = this.aberta;
    const noTitulo = this._pilha.some((e) => e.tipo === "titulo");
    document.body.classList.toggle("ui-ecra-aberto", aberta);
    document.body.classList.toggle("ui-no-titulo", noTitulo);
    const jogo = this.jogo;
    if (!jogo) return;
    jogo.input.bloqueado = aberta;
    jogo.somNaPausa = this._pilha.some((e) => e.pausar && e.comSom);
    jogo.pausado = this._pilha.some((e) => e.pausar);
    if (aberta) {
      jogo.input.soltarRato();
    } else {
      jogo.input.limpar();
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    }
  }

  // ---------- definições guardadas ----------

  _mudar(nome, valor) {
    this.opcoes[nome] = valor;
    this._guardados.escrever("opcoes", this.opcoes);
    this._aplicar();
  }

  _aplicar() {
    const jogo = this.jogo;
    this._legendas.aplicar(this.opcoes);
    if (!jogo) return;
    jogo.som.volume = this.opcoes.volume;
    for (const c of CANAIS) jogo.som.mudarVolume?.(c, this.opcoes[c]);
    jogo.escala = this.opcoes.escala;
    if (this.opcoes.limiteFps !== null && this.opcoes.limiteFps !== undefined)
      jogo.limiteFps = Number(this.opcoes.limiteFps) || 0;
    const escalaUi = Number(this.opcoes.escalaUi ?? 1) || 1;
    if (this._escalaUi !== escalaUi) {
      this._escalaUi = escalaUi;
      document.documentElement.style.setProperty("--uc-escala-jogador", String(escalaUi));
      document.dispatchEvent(new CustomEvent("ui-escala", { detail: escalaUi }));
    }
    if (jogo.input && "todasAsTrocas" in jogo.input) {
      jogo.input.vibracao = this.opcoes.vibracao !== false;
      const k = JSON.stringify(this.opcoes.teclas ?? []);
      if (k !== (this._teclasPostas ?? "[]")) {
        this._teclasPostas = k;
        jogo.input.todasAsTrocas = this.opcoes.teclas;
      }
    }
    // só se aplica quando muda (o modo automático tem memória). O motor lembra-se dela: a qualidade das cenas já não a troca
    const g = this.opcoes.graficos;
    if (g && g !== this._graficos && jogo.render && "qualidade" in jogo.render)
      jogo.render.qualidadeDoJogador = this._graficos = g;
    const a = this.opcoes.ajustes;
    const chave = JSON.stringify(a ?? {});
    if (jogo.render && "ajustes" in jogo.render && chave !== (this._ajustes ?? "{}")) {
      this._ajustes = chave;
      jogo.render.ajustes = a;
    }
    if (this.opcoes.fps && !this._contadorFps) {
      const t = this.hud.miudo({ canto: "baixo-dir" });
      const relogio = setInterval(() => t.definir(`${jogo.estatisticas.fps} fps`), 500);
      this._contadorFps = () => {
        clearInterval(relogio);
        t.remover();
      };
    } else if (!this.opcoes.fps && this._contadorFps) {
      this._contadorFps();
      this._contadorFps = null;
    }
  }

  /** O menu de definições só fala de voz e de legendas a quem já as teve. Fica guardado. */
  _usaLegendas() {
    if (!this.opcoes.temLegendas) this._mudar("temLegendas", true);
  }
  _usaVoz() {
    if (!this.opcoes.temVoz) this._mudar("temVoz", true);
  }

  // ---------- ecrãs prontos (modais/) ----------

  /** O ecrã inicial do jogo, por cima do jogo a correr atrás. */
  titulo(config) {
    return this.mostrar({ nome: "titulo", tipo: "titulo", aoVoltar: false, ...config });
  }
  resultado(config) {
    return resultado(this, config);
  }
  ligarPausa(config) {
    ligarPausa(this, config);
  }
  pausar() {
    pausar(this);
  }
  ajuda(lista, config) {
    return ajuda(this, lista, config);
  }
  definicoes(extra) {
    return definicoes(this, extra);
  }
  /** Mudar as teclas e os botões do comando. */
  teclas() {
    return teclas(this);
  }
  /** Sombras, detalhe ao longe, reflexos... O jogo junta os seus com ui.graficosExtra = () => [ui.interruptor(...)]. */
  graficos(extra) {
    return graficos(this, extra);
  }
  confirmar(config) {
    return confirmar(this, config);
  }
  dialogo(falas, config) {
    return dialogo(this, falas, config);
  }
  inventario(config) {
    return inventario(this, config);
  }
  loja(config) {
    return loja(this, config);
  }
  niveis(config) {
    return niveis(this, config);
  }

  // ---------- peças (pecas.js) ----------

  botao(texto, ao, config) {
    return pecas.botao(this, texto, ao, config);
  }
  deslizador(rotulo, config) {
    return pecas.deslizador(this, rotulo, config);
  }
  interruptor(rotulo, config) {
    return pecas.interruptor(this, rotulo, config);
  }
  escolha(rotulo, pares, config) {
    return pecas.escolha(this, rotulo, pares, config);
  }
  campo(rotulo, config) {
    return pecas.campo(rotulo, config);
  }
  comandos(lista) {
    return pecas.comandos(lista);
  }
  texto(conteudo, classe = "") {
    return el("div", classe, conteudo);
  }

  // ---------- interface à medida (personalizar.js) ----------

  /** Estilo novo: ui.registarEstilo("neon", { descricao, variaveis, css: "& .ui-botao { ... }" }); ui.estilo = "neon". */
  registarEstilo(nome, config) {
    medida.registarEstilo(nome, config);
  }
  /** Muda cores, letra e raios já: ui.tema({ destaque: "#f0f", letra: "Orbitron, sans-serif", raio: "4px" }). */
  tema(variaveis) {
    medida.tema(variaveis);
  }
  /** Ecrã sem a caixa do motor: ui.livre({ nome, elemento, pausar }). */
  livre(config) {
    return medida.livre(this, config);
  }
  caixaH(filhos, config) {
    return medida.caixa("h", filhos, config);
  }
  caixaV(filhos, config) {
    return medida.caixa("v", filhos, config);
  }
  grelha(colunas, filhos, config) {
    return medida.grelha(colunas, filhos, config);
  }
  painel(filhos, config) {
    return medida.painel(filhos, config);
  }
  margem(filho, valor) {
    return medida.margem(filho, valor);
  }
  espacador() {
    return medida.espacador();
  }
  rotulo(texto, config) {
    return medida.rotulo(texto, config);
  }
  barra(valor, config) {
    return medida.barra(valor, config);
  }

  // ---------- avisos (avisos.js) e sons ----------

  /** O que alguém diz, em baixo no ecrã: ui.legenda("Pára!", { quem: "Guarda", segundos: 3 }). Devolve a função que a tira. */
  legenda(texto, config) {
    return this._legendas.por(texto, config);
  }
  /** Fala com som e legenda. dados: recursos.get("fala1"). texto: uma ou mais linhas, com ou sem tempos ("0 Olá\n2.5 Adeus"). A promessa acaba com a fala. */
  async falar(dados, texto = "", { quem = "", cor = "", volume = 1 } = {}) {
    this._usaVoz();
    const som = this.jogo.som;
    const duracao = (await som._canal()._descodificar(dados)).duration;
    const chave = {};
    let parado = false;
    let relogio = 0;
    const linhas = linhasDaLegenda(t(texto), duracao);
    const ctx = som._canal().ctx;
    const inicio = ctx.currentTime;
    await new Promise((fim) => {
      som.tocar(dados, {
        volume,
        canal: "voz",
        aoAcabar: () => {
          parado = true;
          fim();
        },
      });
      const ver = () => {
        if (parado || this.desligada) return;
        const s = ctx.currentTime - inicio;
        const l = linhas.find((x) => s >= x.em && s < x.ate);
        if (l !== relogio) {
          relogio = l;
          l ? this.legenda(l.texto, { quem, cor, chave }) : this._legendas.tirar(chave);
        }
        requestAnimationFrame(ver);
      };
      ver();
    });
    this._legendas.tirar(chave);
  }
  aviso(texto, config) {
    this._avisos.aviso(texto, config);
  }
  anuncio(titulo, subtitulo, config) {
    this._avisos.anuncio(titulo, subtitulo, config);
  }
  transicao(fn) {
    return this._avisos.transicao(fn);
  }

  /** Os sons dos menus: "carregar", "mover", "abrir". */
  som(qual) {
    if (!this.sons || !this.jogo) return;
    const [f, ate, d, volume] = {
      carregar: [520, 840, 0.07, 0.09],
      mover: [380, 420, 0.035, 0.05],
      abrir: [300, 520, 0.12, 0.07],
    }[qual];
    this.jogo.som.tom(f, d, { tipo: "triangle", ate, volume });
  }
}
