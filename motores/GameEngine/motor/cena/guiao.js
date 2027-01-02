// A classe de onde partem os guiões (os «scripts» do Godot).
/**
 *   // guioes/moeda.js
 *   import { Guiao } from "../motor/cena/index.js";
 *   export default class extends Guiao {
 *     static propriedades = { valor: 1, cor: "#ffcc00", velocidade: { tipo: "numero", valor: 90, min: 0, max: 360 } };
 *     static sinais = ["apanhada"];
 *     static precarregar = ["cenas/faisca.cena.json"];   // para as poderes instanciar em jogo
 *     pronto() { this.ligar("entrou", (quem) => { if (quem.emGrupo("jogador")) { this.emitir("apanhada", this.valor); this.no.libertar(); } }); }
 *     atualizar(dt) { this.no.rot[1] += this.velocidade * dt; }
 *   }
 * As propriedades aparecem no Inspetor e cada nó guarda os seus valores.
 */
export class Guiao {
  static propriedades = {};
  static sinais = [];
  static precarregar = [];

  constructor(no) {
    this.no = no;
  }

  /** Um erro deste guião. No aparelho do jogador fica desligado (o nó continua) e devolve true; em desenvolvimento devolve false. */
  _falhou(e, onde, arvore = this.no.arvore) {
    this.no._assinar(e, onde);
    if (!arvore?.aguentar(e, `${this.ficheiro ?? "guião"} em «${this.no.caminho}», ${onde}`))
      return false;
    return (this._desligado = true);
  }

  get jogo() {
    return this.no.arvore?.jogo ?? null;
  }
  get arvore() {
    return this.no.arvore;
  }
  get input() {
    return this.jogo.input;
  }
  get fisica() {
    return this.jogo?.fisica ?? null;
  }

  /** Outro nó da cena, por caminho a partir deste: this.obter("../Jogador"). Com «/» no início parte da raiz da cena. */
  obter(caminho) {
    return caminho.startsWith("/")
      ? (this.arvore.cena?.obter(caminho.slice(1)) ?? null)
      : this.no.obter(caminho);
  }
  /** Os nós de um grupo. */
  grupo(nome) {
    return this.arvore.grupo(nome);
  }
  emitir(sinal, ...dados) {
    this.no.emitir(sinal, ...dados);
  }
  /** Liga um sinal deste nó, ou de outro: this.ligar("entrou", fn) ou this.ligar(outro, "entrou", fn). Desliga-se sozinho. */
  ligar(a, b, c) {
    return typeof a === "string"
      ? this.no.ligar(this.no.sinal(a), b, { dono: this })
      : this.no.ligar(a.sinal(b), c, { dono: this });
  }
  /** Um evento da página ou do browser, que se desliga sozinho quando o nó sai: this.ouvir(window, "blur", fn). */
  ouvir(alvo, evento, fn, opcoes) {
    const desligar = () => alvo.removeEventListener(evento, fn, opcoes);
    if (this.no.libertado) return desligar; // saiu enquanto o guião esperava por outra coisa
    alvo.addEventListener(evento, fn, opcoes);
    this.no._ligacoes.push(desligar);
    return desligar;
  }
  esperar(segundos) {
    return this.no.esperar(segundos);
  }
  /** Mete uma cena (já carregada com «precarregar» ou carregar()) na cena aberta, ou dentro do nó «em». Para copiar um nó que já existe: no.clonar(). */
  instanciar(ficheiro, { em = this.arvore.cena, pos = null } = {}) {
    const n = this.arvore.cenas.criar({ cena: ficheiro });
    if (pos) n.pos = [...pos];
    em.juntar(n);
    return n;
  }
  /** Lê uma cena ou outro ficheiro a meio do jogo: await this.carregar("cenas/chefe.cena.json"), e depois instanciar(). */
  carregar(ficheiro) {
    const { cenas } = this.arvore;
    if (!ficheiro.endsWith(".cena.json")) return cenas.ler(ficheiro);
    cenas.fixos.add(ficheiro);
    return cenas.cena(ficheiro);
  }
  /** Muda para outra cena. */
  irPara(ficheiro) {
    return this.arvore.irPara(ficheiro);
  }
}

/** As propriedades de uma classe de guião, na mesma forma que as dos nós. */
export function esquemaDoGuiao(Classe) {
  const saida = {};
  for (const [nome, d] of Object.entries(Classe?.propriedades ?? {})) {
    const descricao = d && typeof d === "object" && !Array.isArray(d);
    if (descricao && "tipo" in d) {
      saida[nome] = {
        valor:
          { numero: 0, inteiro: 0, sim: false, cor: "#ffffff", vetor: [0, 0, 0] }[d.tipo] ?? "",
        ...d,
      };
      continue;
    }
    // { valor: 4, min: 0 } sem «tipo»: o tipo vem do valor. Sem isto a propriedade passava a ser o próprio objeto
    if (descricao && "valor" in d) {
      saida[nome] = { tipo: tipoDe(d.valor), passo: 0.1, ...d };
      continue;
    }
    saida[nome] = { tipo: tipoDe(d), valor: d, passo: 0.1 };
  }
  return saida;
}

/** O tipo que o Inspetor mostra para um valor. */
function tipoDe(valor) {
  if (typeof valor === "number") return "numero";
  if (typeof valor === "boolean") return "sim";
  if (Array.isArray(valor)) return "vetor";
  return /^#[0-9a-f]{6}$/i.test(valor) ? "cor" : "texto";
}

/** O que o motor passa a cada método que chama num guião. Cada lista: os nomes aceites para esse argumento. */
const TEMPO = ["dt", "_dt", "delta", "_", "segundos", "passo", "tempo"];
const CHAMADOS = { pronto: [], sair: [], atualizar: [TEMPO], desenhar: [TEMPO, ["alfa", "alpha", "_alfa", "_"]] };
const vistas = new WeakSet();

/** Os nomes dos argumentos de um método, lidos do código dele. */
function argumentosDe(metodo) {
  const lista = String(metodo).match(/^[^(]*\(([^)]*)\)/)?.[1] ?? "";
  return lista
    .split(",")
    .map((um) => um.split("=")[0].trim())
    .filter(Boolean);
}

/**
 * Um método do guião com o nome de um que o motor chama, mas à espera de outra coisa: avisa, uma vez por classe.
 * @param {Function} Classe
 * @param {string} ficheiro
 */
export function avisarColisoes(Classe, ficheiro) {
  if (vistas.has(Classe)) return;
  vistas.add(Classe);
  for (const [nome, aceites] of Object.entries(CHAMADOS)) {
    const metodo = Classe.prototype[nome];
    if (typeof metodo !== "function" || metodo === Guiao.prototype[nome]) continue;
    const argumentos = argumentosDe(metodo);
    if (argumentos.every((um, i) => aceites[i]?.includes(um))) continue;
    console.warn(
      `${ficheiro}: o motor chama ${nome}() sozinho, com outros argumentos que ${nome}(${argumentos.join(", ")}). ` +
        "Se é um método teu, muda-lhe o nome.",
    );
  }
}
