// Os nós de ecrã que arrumam outros: Ecra, Painel, Linha, Coluna, Grelha, Margens e Centro.
import {
  NoDeInterface,
  LA,
  LUGARES,
  LUGAR,
  novo,
  UI,
  JUSTIFICAR,
  ALINHAR,
} from "./interface-base.js";
import { P } from "./no3d.js";
import { porTema, escalaDoEcra, FUNDO, rgb } from "./interface-tema.js";

export class Ecra extends NoDeInterface {
  static descricao =
    "A raiz de uma cena de interface. Ocupa o ecrã todo. O resto prende-se aos cantos e lados dele.";
  static marca = "ecra";
  static refaz = ["jogador"];
  static props = {
    tema: P.recurso("json", {
      grupo: "Ecrã",
      dica: "Um ficheiro .tema.json: cores, letra e molduras, para usar em vários ecrãs.",
    }),
    estilo: P.opcao("", ["", "limpo", "consola", "arcada", "bolha", "papel", "classico"], {
      grupo: "Ecrã",
      dica: "O estilo dos menus do motor. É um só para o jogo todo. Vazio: o que estiver.",
    }),
    zonaSegura: P.sim(true, {
      grupo: "Ecrã",
      rotulo: "Zona segura",
      dica: "Deixa livre o recorte da câmara e os cantos redondos do telemóvel.",
    }),
    desenhado: P.vetor([1280, 720], {
      eixos: LA,
      grupo: "Ecrã",
      passo: 1,
      min: 100,
      unidade: "px",
      rotulo: "Desenhado para",
    }),
    ajustar: P.opcao("lado menor", ["nao", "lado menor", "altura", "caber"], {
      grupo: "Ecrã",
      rotulo: "Aumentar e diminuir",
      dica: "Como a interface muda de tamanho num ecrã que não é o do desenho.",
    }),
    escalaMinima: P.numero(0.75, {
      grupo: "Ecrã",
      min: 0.2,
      max: 1,
      passo: 0.05,
      rotulo: "Escala mínima",
      dica: "Para as letras não ficarem ilegíveis num telemóvel.",
    }),
    escalaMaxima: P.numero(0, {
      grupo: "Ecrã",
      min: 0,
      max: 4,
      passo: 0.05,
      rotulo: "Escala máxima",
      dica: "0: sem limite.",
    }),
    jogador: P.inteiro(0, {
      grupo: "Ecrã",
      min: 0,
      max: 4,
      dica: "Com o ecrã dividido, de 1 a 4 fica por cima da parte desse jogador. 0: o ecrã todo.",
    }),
    menu: P.sim(false, {
      grupo: "Ecrã",
      rotulo: "É um menu",
      dica: "As setas, o Enter e o comando andam pelos botões, e o jogo deixa de receber teclas.",
    }),
    pausar: P.sim(false, { grupo: "Ecrã", rotulo: "Pára o jogo", dica: "Só num menu." }),
    canto: P.opcao("cheio", LUGARES, { ...LUGAR, rotulo: "Preso a" }),
  };
  static recursos = (p) => (p.tema ? [p.tema] : []);
  _criar() {
    const e = novo("div", "uc-ecra", (this._dentro = novo("div", "uc-dentro")));
    return e;
  }
  dentroDe() {
    return this._dentro;
  }
  get ehRaiz() {
    return !this._paiUi;
  }
  _mudarLeve(nome) {
    return super._mudarLeve(nome);
  }
  construir() {
    super.construir();
    if (this.ehRaiz && !this.editor) {
      this._ob = new ResizeObserver(() => this._escala());
      this._ob.observe(this.el);
      this._aoEscalaUi = () => this._escala();
      document.addEventListener("ui-escala", this._aoEscalaUi);
    }
    if (this.menu && this.visivel && !this.editor) this.arvore.depois(() => this._pilha(true));
  }
  desconstruir() {
    this._ob?.disconnect();
    if (this._aoEscalaUi) document.removeEventListener("ui-escala", this._aoEscalaUi);
    this._aoEscalaUi = null;
    this._pilha(false);
    super.desconstruir();
  }
  _vestir() {
    super._vestir();
    this.el.classList.toggle("uc-segura", this.zonaSegura && this.ehRaiz);
    if (this.estilo && UI && document.documentElement.dataset.ui !== this.estilo)
      document.documentElement.dataset.ui = this.estilo;
    if (UI && !document.documentElement.dataset.ui) document.documentElement.dataset.ui = "limpo";
    const c = this.arvore.cenas;
    porTema(this.el, this.tema && c.tem(this.tema) ? c.get(this.tema) : null, (f) =>
      c.enderecoDe(f),
    );
    this._escala();
  }
  _escala() {
    if (!this.el || !this.ehRaiz) return;
    const l = this.el.clientWidth;
    const a = this.el.clientHeight;
    const extra = this.editor ? 1 : (UI?.Interface?.atual?.opcoes?.escalaUi ?? 1);
    if (l && a) this._dentro.style.zoom = +(escalaDoEcra(this, l, a) * extra).toFixed(4);
  }
  // um menu entra na pilha de ecrãs do motor: é ela que trata das teclas, do comando, do Esc e da pausa
  _pilha(entra) {
    const ui = this.arvore?._interface ?? (entra ? this._ui : null);
    if (!ui?.abrir) return;
    if (entra && !this._aberto && this.el)
      this._aberto = ui.abrir({
        nome: this.nome,
        tipo: "livre",
        elementoLivre: this.el,
        pausar: this.pausar,
        aoVoltar: false,
      });
    else if (!entra && this._aberto) {
      const e = this._aberto;
      this._aberto = null;
      ui.tirarEcra(e);
      if (this.el && this.arvore) this._encaixar();
    }
  }
  async mostrar(v = true) {
    if (this.menu && v) {
      this.visivel = true;
      if (this.el) this.el.style.display = "";
      this._pilha(true);
      return void (await this._animar(true));
    }
    await super.mostrar(v);
    if (this.menu && !v) this._pilha(false);
  }
}

export class Painel extends NoDeInterface {
  static descricao =
    "Uma caixa com fundo e moldura. Os filhos ficam presos aos cantos e lados dela.";
  static props = {
    fundo: P.opcao("tema", ["tema", "cor", "nenhum"], FUNDO),
    cor: P.cor("#101426", FUNDO),
    corOpacidade: P.numero(0.9, {
      ...FUNDO,
      min: 0,
      max: 1,
      passo: 0.05,
      rotulo: "Opacidade da cor",
    }),
    cantos: P.numero(12, {
      ...FUNDO,
      min: 0,
      max: 200,
      passo: 1,
      unidade: "px",
      dica: "Só com fundo «cor».",
    }),
    margem: P.numero(0, { ...FUNDO, min: 0, max: 200, passo: 1, unidade: "px" }),
    cortar: P.sim(false, { ...FUNDO, rotulo: "Cortar o que sai fora" }),
    deslizar: P.sim(false, {
      ...FUNDO,
      rotulo: "Deslizar se não couber",
      dica: "Mostra barra de rolagem quando o conteúdo passa do tamanho.",
    }),
    molduraLargura: P.numero(0, {
      ...FUNDO,
      min: 0,
      max: 32,
      passo: 1,
      unidade: "px",
      rotulo: "Espessura da moldura",
      dica: "0: usa o tema (ou sem moldura).",
    }),
    molduraCor: P.cor("#4a5270", { ...FUNDO, rotulo: "Cor da moldura" }),
    degrade: P.sim(false, { ...FUNDO, rotulo: "Degradê no fundo" }),
    corFim: P.cor("#060812", { ...FUNDO, rotulo: "Segunda cor do degradê" }),
    degradeAngulo: P.numero(180, {
      ...FUNDO,
      min: 0,
      max: 360,
      passo: 1,
      unidade: "°",
      rotulo: "Ângulo do degradê",
    }),
  };
  _vestir() {
    super._vestir();
    const s = this.el.style;
    const f = this.fundo;
    this.el.classList.toggle("ui-lay-painel", f === "tema");
    this.el.classList.toggle("uc-tapa", f !== "nenhum");
    if (f === "cor") {
      const c1 = `rgba(${rgb(this.cor)}, ${this.corOpacidade})`;
      s.background = this.degrade
        ? `linear-gradient(${this.degradeAngulo}deg, ${c1}, rgba(${rgb(this.corFim)}, ${this.corOpacidade}))`
        : c1;
    } else {
      s.background = "";
    }
    s.borderRadius = f === "cor" ? this.cantos + "px" : "";
    s.border = this.molduraLargura > 0 ? `${this.molduraLargura}px solid ${this.molduraCor}` : "";
    s.padding = this.margem ? this.margem + "px" : "";
    s.overflow = this.deslizar ? "auto" : this.cortar ? "hidden" : "";
  }
}

class Contentor extends Painel {
  static props = {
    fundo: P.opcao("nenhum", ["nenhum", "tema", "cor"], FUNDO),
    espaco: P.numero(8, {
      grupo: "Arrumar",
      min: 0,
      max: 200,
      passo: 1,
      unidade: "px",
      rotulo: "Espaço entre filhos",
    }),
  };
  get fluem() {
    return true;
  }
  _vestir() {
    super._vestir();
    this.el.style.gap = this.espaco + "px";
  }
}

export class Fila extends Contentor {
  static props = {
    filhosNoEixo: P.opcao("inicio", Object.keys(JUSTIFICAR), {
      grupo: "Arrumar",
      rotulo: "Juntar os filhos",
    }),
    filhosAoLado: P.opcao("meio", ["inicio", "meio", "fim", "encher"], {
      grupo: "Arrumar",
      rotulo: "Alinhar os filhos",
    }),
    quebrar: P.sim(false, { grupo: "Arrumar", rotulo: "Mudar de linha se não couber" }),
  };
  _vestir() {
    super._vestir();
    const s = this.el.style;
    s.justifyContent = JUSTIFICAR[this.filhosNoEixo];
    s.alignItems = ALINHAR[this.filhosAoLado];
    s.flexWrap = this.quebrar ? "wrap" : "";
  }
}

export class Linha extends Fila {
  static descricao = "Põe os filhos lado a lado.";
  static marca = "linha";
  /** Os filhos ficam lado a lado? */
  get deitada() {
    return true;
  }
  _criar() {
    return novo("div", "ui-lay ui-lay-h");
  }
}

export class Coluna extends Fila {
  static descricao = "Põe os filhos uns por baixo dos outros.";
  static marca = "coluna";
  static props = {
    filhosAoLado: P.opcao("encher", ["encher", "inicio", "meio", "fim"], {
      grupo: "Arrumar",
      rotulo: "Alinhar os filhos",
    }),
  };
  _criar() {
    return novo("div", "ui-lay ui-lay-v");
  }
}

export class Grelha extends Contentor {
  static descricao = "Põe os filhos em quadrados, por colunas.";
  static marca = "grelha";
  static props = {
    colunas: P.inteiro(4, { grupo: "Arrumar", min: 1, max: 40 }),
    colunaMinima: P.numero(0, {
      grupo: "Arrumar",
      min: 0,
      max: 600,
      passo: 1,
      unidade: "px",
      rotulo: "Largura mínima",
      dica: "0: o número de colunas é fixo. Senão cabem as que couberem.",
    }),
  };
  _criar() {
    return novo("div", "ui-lay ui-lay-grelha");
  }
  _vestir() {
    super._vestir();
    this.el.style.gridTemplateColumns =
      this.colunaMinima > 0
        ? `repeat(auto-fill, minmax(${this.colunaMinima}px, 1fr))`
        : `repeat(${this.colunas}, minmax(0, 1fr))`;
  }
}

export class Margens extends Contentor {
  static descricao = "Deixa espaço à volta do que tem dentro.";
  static marca = "margens";
  static props = {
    margens: P.vetor([16, 16, 16, 16], {
      eixos: ["C", "D", "B", "E"],
      grupo: "Arrumar",
      passo: 1,
      min: 0,
      unidade: "px",
      dica: "Cima, direita, baixo e esquerda.",
    }),
  };
  _criar() {
    return novo("div", "ui-lay ui-lay-v");
  }
  _vestir() {
    super._vestir();
    this.el.style.padding = this.margens.map((m) => m + "px").join(" ");
  }
}

export class Centro extends Contentor {
  static descricao = "Põe os filhos no meio.";
  static marca = "centro";
  static props = { canto: P.opcao("cheio", LUGARES, { ...LUGAR, rotulo: "Preso a" }) };
  _criar() {
    return novo("div", "ui-lay ui-lay-v uc-centro");
  }
}
