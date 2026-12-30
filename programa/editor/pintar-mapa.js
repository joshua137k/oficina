// Pintar um Mapa2D: as ferramentas, a paleta de letras e a imagem do tileset, no Inspetor.
// O pincel em si vive na vista 2D (pincel-mapa2d.js), que avisa aqui quando um traço acaba.
import { botao, el, tenta } from "./base.js";
import { E, dizer, doc, enderecoDe, infoDe, quando } from "./estado.js";

/** @typedef {import("../../motores/GameEngine/motor/r2d/mosaicos.js").LetraDoMapa} LetraDoMapa */

const FERRAMENTAS = [
  ["lapis", "Lápis", "Pinta por onde o rato passa (B na vista). Shift apaga, Ctrl apanha"],
  ["borracha", "Borracha", "Apaga por onde o rato passa (E na vista)"],
  ["retangulo", "Retângulo", "Arrasta de um canto ao outro (R na vista). Com o Shift, apaga"],
  ["balde", "Balde", "Enche a zona toda de casas iguais (G na vista)"],
  ["contagotas", "Conta-gotas", "Apanha a letra de uma casa (I na vista)"],
];
const TECLAS = { b: "lapis", e: "borracha", r: "retangulo", g: "balde", i: "contagotas" };
const LETRAS_NOVAS = [..."abcdefghijklmnqrtuvwxyzABCDEFGHIJKLMNQRTUVWXYZ0123456789pos"];
const LADO_DO_BLOCO = 4;
const BRANCO = "#ffffff";

/** O que está na mão. Sem ferramenta, o rato mexe nos nós como sempre. */
const mao = { ferramenta: null, letra: "#" };

/** @type {PainelDePintar | null} O painel que está no Inspetor. */
let painel = null;
quando("doc", () => painel?.atualizar());

/**
 * Pinta uma peça da imagem no fundo de um botão.
 * @param {{ coluna: number, linha: number, bordas: boolean }} mosaico
 * @param {[number, number]} grelha
 * @param {string} imagem
 */
function fundoDoMosaico({ coluna, linha, bordas }, [colunas, linhas], imagem) {
  const peca = bordas ? LADO_DO_BLOCO - 1 : 0; // de um bloco mostra-se a peça sozinha
  const lugar = (n, total) => (total > 1 ? (n / (total - 1)) * 100 : 0);
  return {
    "background-image": `url("${imagem}")`,
    "background-size": `${colunas * 100}% ${linhas * 100}%`,
    "background-position": `${lugar(coluna + peca, colunas)}% ${lugar(linha + peca, linhas)}%`,
  };
}

/** @param {LetraDoMapa} dados @returns {string} */
function descricaoDe({ letra, visivel, solido, sombra }) {
  if (!visivel) return `Letra ${letra}: só uma marca, não se vê no jogo`;
  const partes = [solido && "sólido", sombra && "faz sombra"].filter(Boolean);
  return `Letra ${letra}${partes.length ? `: ${partes.join(", ")}` : ""}`;
}

class PainelDePintar {
  /** @type {LetraDoMapa[]} */
  letras = [];

  /** @type {Set<string>} Letras feitas agora ao carregar na imagem. Enquanto não se usam, podem mudar de mosaico. */
  novas = new Set();

  /** @type {[number, number]} A peça escolhida com as setas, na imagem. */
  cursor = [0, 0];

  /** @type {string} O que a paleta mostra. Só se refaz quando isto muda. */
  mostrado = "";

  /** @type {string} O primeiro erro do tileset, se houver. */
  erro = "";

  /** @type {[number, number]} Colunas e linhas da imagem. */
  grelha = [1, 1];

  /** @type {string} O endereço da imagem do tileset, ou vazio. */
  endereco = "";

  /** @type {boolean} Já se mostrou uma vez: a partir daí, se sair do Inspetor deixa de contar. */
  montado = false;

  /** @param {any} id O número do Mapa2D. */
  constructor(id) {
    this.id = id;
    this.botoes = FERRAMENTAS.map(([nome, texto, dica]) => [
      nome,
      botao(texto, () => this.usar(mao.ferramenta === nome ? null : nome), {
        classe: "cheio",
        dica,
        premido: false,
      }),
    ]);
    this.paleta = el("div.paleta", { role: "group", "aria-label": "Letras do mapa" });
    this.opcoes = el("div.opcoes-do-mosaico");
    this.imagem = el("div.tileset");
    this.nota = el("p.fraco", { role: "status" });
    this.marca = el("input.campo.uma-letra", {
      maxLength: 1,
      spellcheck: false,
      autocomplete: "off",
      placeholder: "P",
      "aria-label": "Pintar com outra letra",
      title: "Uma letra sem mosaico fica como marca, para os guiões: marcas('P')",
      oninput: () => this.marca.value.trim() && this.escolher(this.marca.value),
      onfocus: () => this.marca.select(),
    });
  }

  elementos() {
    const outra = el("label.outra-letra", el("span", "Outra letra (marca)"), this.marca);
    const ferramentas = this.botoes.map(([, um]) => um);
    return [
      el("div.pinceis", { role: "group", "aria-label": "Ferramenta de pintar" }, ferramentas),
      this.paleta,
      this.opcoes,
      outra,
      this.imagem,
      this.nota,
    ];
  }

  /** As propriedades do nó, com as de origem por baixo. */
  valores() {
    const no = doc()?.no(this.id);
    return no ? { ...infoDe(no).props, ...no.props } : null;
  }

  /** @param {string | null} ferramenta */
  usar(ferramenta) {
    mao.ferramenta = ferramenta;
    E.vista?.pincelDoMapa(ferramenta ? { id: this.id, ...mao } : null);
    this.marcar();
  }

  /** @param {string} letra */
  escolher(letra) {
    mao.letra = letra;
    const pinta = ["lapis", "retangulo", "balde"].includes(mao.ferramenta);
    this.usar(pinta ? mao.ferramenta : "lapis");
  }

  /** @param {string} nome @param {unknown} valor */
  definir(nome, valor) {
    const documento = doc();
    const omissao = infoDe(documento.no(this.id)).props[nome];
    documento.definir([this.id], nome, valor, omissao, false);
  }

  // ---------- o que se mostra ----------
  async atualizar() {
    if (this.montado && !this.paleta.isConnected) return;
    const valores = this.valores();
    if (!valores || !E.vista) return;
    const lidas = await E.vista.letrasDoMapa(valores);
    if (!lidas) return;
    this.montado = true;
    const mostrar = JSON.stringify([lidas, valores.tileset, valores.grelha, valores.pixelado]);
    if (mostrar === this.mostrado) return this.marcar();
    this.mostrado = mostrar;
    this.letras = lidas.letras;
    this.erro = lidas.erros[0] ?? "";
    this.grelha = valores.grelha.map((n) => Math.max(1, Math.round(n)));
    this.endereco = valores.tileset ? enderecoDe(valores.tileset) : "";
    this.pixelado = valores.pixelado;
    if (!this.letras.some(({ letra }) => letra === mao.letra) && !mao.ferramenta)
      mao.letra = this.letras.find(({ visivel }) => visivel)?.letra ?? "#";
    this.paleta.replaceChildren(...this.letras.map((dados) => this.botaoDaLetra(dados)));
    this.imagem.replaceChildren(...(this.endereco ? [this.folha()] : []));
    this.marcar();
  }

  /** @param {LetraDoMapa} dados */
  botaoDaLetra(dados) {
    const { letra, cor, mosaico, visivel } = dados;
    const fundo = mosaico
      ? fundoDoMosaico(mosaico, this.grelha, this.endereco)
      : { "background-color": visivel ? cor : "transparent" };
    if (mosaico && cor !== BRANCO)
      Object.assign(fundo, { "background-color": cor, "background-blend-mode": "multiply" });
    const classes = [!visivel && "so-marca", this.pixelado && "pixelado"].filter(Boolean);
    return el(
      "button.mosaico",
      {
        type: "button",
        class: classes.join(" "),
        title: descricaoDe(dados),
        "aria-label": descricaoDe(dados),
        "data-letra": letra,
        onclick: () => this.escolher(letra),
      },
      el("span.amostra", { style: fundo }),
      el("span.letra-do-mosaico", letra),
    );
  }

  /** @returns {HTMLElement} A imagem do tileset, onde se carrega numa peça para pintar com ela. */
  folha() {
    const [colunas, linhas] = this.grelha;
    const parte = (total) => `${100 / total}%`;
    this.moldura = el("span.moldura");
    this.mira = el("span.moldura.mira", { hidden: true });
    const riscos = el("span.riscos", {
      style: { "background-size": `${parte(colunas)} ${parte(linhas)}` },
    });
    const foto = el("img", { src: this.endereco, alt: "", draggable: false });
    const folha = el(
      "div.folha-de-mosaicos",
      {
        tabIndex: 0,
        role: "application",
        "aria-label": "Imagem do tileset. Setas para andar, Enter para escolher o mosaico",
        class: this.pixelado ? "pixelado" : "",
        style: { width: `clamp(${colunas * 20}px, 100%, ${colunas * 56}px)` },
        onclick: (evento) => this.carregarNaFolha(evento, folha),
        onkeydown: (evento) => this.teclaNaFolha(evento),
        onblur: () => (this.mira.hidden = true),
      },
      foto,
      riscos,
      this.moldura,
      this.mira,
    );
    return folha;
  }

  /**
   * Põe uma moldura à volta de uma ou de várias peças da imagem.
   * @param {HTMLElement} moldura
   * @param {[number, number]} peca
   * @param {number} [lado]
   */
  emoldurar(moldura, [coluna, linha], lado = 1) {
    const [colunas, linhas] = this.grelha;
    Object.assign(moldura.style, {
      left: `${(coluna / colunas) * 100}%`,
      top: `${(linha / linhas) * 100}%`,
      width: `${(lado / colunas) * 100}%`,
      height: `${(lado / linhas) * 100}%`,
    });
    moldura.hidden = false;
  }

  /** Acende o que está escolhido, sem refazer a paleta. */
  marcar() {
    for (const [nome, um] of this.botoes)
      um.setAttribute("aria-pressed", String(mao.ferramenta === nome));
    for (const um of this.paleta.children)
      um.setAttribute("aria-pressed", String(um.dataset.letra === mao.letra));
    const dados = this.letras.find(({ letra }) => letra === mao.letra);
    if (document.activeElement !== this.marca)
      this.marca.value = dados?.visivel ? "" : mao.letra;
    if (this.endereco) {
      const { mosaico } = dados ?? {};
      if (mosaico)
        this.emoldurar(
          this.moldura,
          [mosaico.coluna, mosaico.linha],
          mosaico.bordas ? LADO_DO_BLOCO : 1,
        );
      else this.moldura.hidden = true;
    }
    this.mostrarOpcoes(dados);
    this.nota.textContent = this.explicacao(dados);
    this.nota.classList.toggle("com-erro", !!this.erro);
  }

  /** @param {LetraDoMapa | undefined} dados @returns {string} O que fazer a seguir, ou o que está mal. */
  explicacao(dados) {
    if (this.erro) return `Mosaico de cada letra: ${this.erro}`;
    if (this.endereco && dados?.visivel && !dados.mosaico)
      return `Carrega num mosaico da imagem para o dar à letra ${dados.letra}.`;
    if (this.endereco && !mao.ferramenta)
      return "Carrega num mosaico da imagem, ou numa letra, e pinta na vista.";
    if (!mao.ferramenta) return "Escolhe uma letra e pinta na vista. Fora do mapa, ele cresce.";
    return "Cada traço desfaz-se com Ctrl+Z. Fora do mapa, ele cresce. Esc larga o pincel.";
  }

  // ---------- o que uma letra é ----------
  /** @param {LetraDoMapa | undefined} dados */
  mostrarOpcoes(dados) {
    if (!dados) return this.opcoes.replaceChildren();
    const { letra, solido, sombra, decoracao, visivel, mosaico } = dados;
    const interruptor = (texto, ligado, muda, dica, desligado = false) =>
      el(
        "label",
        { title: dica },
        el("input", {
          type: "checkbox",
          checked: ligado,
          disabled: desligado,
          onchange: (evento) => tenta(muda)(evento.target.checked),
        }),
        texto,
      );
    const naLista = (nome) => (sim) => {
      const outras = [...this.valores()[nome]].filter((uma) => uma !== letra).join("");
      this.definir(nome, sim ? outras + letra : outras);
    };
    const cabe = mosaico && this.cabeUmBloco(mosaico);
    this.opcoes.replaceChildren(
      el("strong", `Letra ${letra}`),
      interruptor("Sólido", solido, naLista("solido"), "Tem colisão"),
      interruptor("Faz sombra", sombra, naLista("sombra"), "Tapa as luzes 2D"),
      mosaico
        ? interruptor(
            "Bordas automáticas",
            mosaico.bordas,
            (bordas) => this.darMosaico(letra, { ...mosaico, bordas }),
            cabe || mosaico.bordas
              ? "O mosaico é o canto de cima à esquerda de um bloco de 4 × 4 peças"
              : "Um bloco de 4 × 4 peças não cabe na imagem a partir daqui",
            !cabe && !mosaico.bordas,
          )
        : interruptor(
            "Visível",
            visivel,
            naLista("decoracao"),
            solido ? "Uma letra sólida vê-se sempre" : "Vê-se, mesmo sem ser sólida",
            visivel && !decoracao,
          ),
    );
  }

  /** @param {{ coluna: number, linha: number }} mosaico @returns {boolean} */
  cabeUmBloco({ coluna, linha }) {
    const [colunas, linhas] = this.grelha;
    return coluna + LADO_DO_BLOCO <= colunas && linha + LADO_DO_BLOCO <= linhas;
  }

  /** @param {string} letra @param {{ coluna: number, linha: number, bordas: boolean }} mosaico */
  async darMosaico(letra, mosaico) {
    const texto = await E.vista.comMosaico(this.valores().mosaicos, letra, mosaico);
    this.definir("mosaicos", texto);
  }

  /** @param {MouseEvent} evento @param {HTMLElement} folha */
  carregarNaFolha(evento, folha) {
    const { left, top, width, height } = folha.getBoundingClientRect();
    const [colunas, linhas] = this.grelha;
    const casa = (n, total) => Math.max(0, Math.min(total - 1, Math.floor(n * total)));
    this.cursor = [
      casa((evento.clientX - left) / width, colunas),
      casa((evento.clientY - top) / height, linhas),
    ];
    tenta(() => this.escolherPeca(this.cursor))();
  }

  /** @param {KeyboardEvent} evento */
  teclaNaFolha(evento) {
    const andar = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const passo = andar[evento.key];
    if (evento.key === "Enter" || evento.key === " ")
      tenta(() => this.escolherPeca(this.cursor))();
    else if (passo) {
      this.cursor = this.cursor.map((n, i) =>
        Math.max(0, Math.min(this.grelha[i] - 1, n + passo[i])),
      );
      this.emoldurar(this.mira, this.cursor);
    } else return;
    evento.preventDefault();
    evento.stopPropagation();
  }

  /**
   * Pinta com uma peça da imagem. Se ainda não é de nenhuma letra, dá-a à escolhida ou a uma nova.
   * @param {[number, number]} peca
   */
  async escolherPeca([coluna, linha]) {
    const dona = this.letras.find(({ mosaico }) => {
      if (!mosaico) return false;
      const lado = mosaico.bordas ? LADO_DO_BLOCO : 1;
      const dentro = (n, principio) => n >= principio && n < principio + lado;
      return dentro(coluna, mosaico.coluna) && dentro(linha, mosaico.linha);
    });
    if (dona) return this.escolher(dona.letra);
    const letra = this.letraParaPeca();
    await this.darMosaico(letra, { coluna, linha, bordas: false });
    this.escolher(letra);
  }

  /** @returns {string} A letra escolhida, se ainda não tem mosaico, ou uma livre. */
  letraParaPeca() {
    const dados = this.letras.find(({ letra }) => letra === mao.letra);
    const porEstrear = this.novas.has(mao.letra) && !dados?.usada && !dados?.solido;
    if (dados?.visivel && (!dados.mosaico || porEstrear)) return mao.letra;
    const ocupadas = new Set(this.letras.map(({ letra }) => letra));
    const livre = LETRAS_NOVAS.find((letra) => !ocupadas.has(letra));
    if (!livre) throw new Error("já não há letras livres neste mapa: usa outro Mapa2D");
    this.novas.add(livre);
    return livre;
  }
}

/**
 * A vista mudou de ferramenta ou de letra, ou largou o pincel (null).
 * @param {{ ferramenta: string, letra: string } | null} escolha
 */
export function pincelDoMapaMudou(escolha) {
  Object.assign(mao, escolha ?? { ferramenta: null });
  painel?.marcar();
}

/**
 * Um traço acabou na vista: é um passo só, com o mapa e o que se teve de acertar por ele crescer.
 * @param {{ id: any, props: object }[]} mudancas
 * @param {string} nome
 */
export function pintouMapa(mudancas, nome) {
  const documento = doc();
  if (!documento) return;
  documento.mudar(nome, () => {
    for (const { id, props } of mudancas) {
      const no = documento.no(id);
      if (no) no.props = { ...no.props, ...props };
    }
  });
  dizer("aovivo");
}

/**
 * As teclas do pincel também servem com o Inspetor à frente.
 * @param {string} tecla
 * @returns {boolean} Se era do pincel.
 */
export function teclaDePintar(tecla) {
  if (!mao.ferramenta || !painel?.paleta.isConnected) return false;
  if (tecla === "escape") painel.usar(null);
  else if (TECLAS[tecla]) painel.usar(TECLAS[tecla]);
  else return false;
  return true;
}

/**
 * O grupo «Pintar mosaicos» do Inspetor, ou null se este nó não for um Mapa2D.
 * @param {object} no
 * @param {object} info
 * @param {{ abrirGrupo: (nome: string, elementos: HTMLElement[]) => HTMLElement }} ajudas
 */
export function painelPintar(no, info, { abrirGrupo }) {
  if (info.tipo !== "Mapa2D" || !("tileset" in info.props)) return null; // um motor antigo não o tem
  const novas = painel?.id === no._id ? painel.novas : null;
  painel = new PainelDePintar(no._id);
  if (novas) painel.novas = novas;
  tenta(() => painel.atualizar())();
  return abrirGrupo("Pintar mosaicos", painel.elementos());
}
