// Os nós que só se veem ou se ouvem, num jogo sem janela: guardam as propriedades e os sinais, e não fazem mais nada.
// Muda as classes do motor neste programa. Por isso só se importa daqui, e nunca numa página.
import * as cena from "../cena/index.js";

/** O que o motor chama sozinho em cada nó. */
const DO_MOTOR = ["construir", "desconstruir", "atualizar", "desenhar", "colocado", "mostrar"];

/** Os nós que só se veem ou se ouvem, com o que os guiões lhes costumam pedir. */
const SO_SE_VEEM = {
  Ambiente: ["irCom"],
  Cabelo: ["refazer"],
  Decalque: ["encostar", "colar"],
  Fumo: [],
  Liquido: ["lerParedes", "deitar", "empurrar", "limpar", "encher", "refazer"],
  NevoaRasteira: [],
  Particulas: ["rebentar", "usar"],
  Rasto: ["cortar", "limpar", "passarPor"],
  Som: ["tocar", "parar"],
  SondaDeReflexo: ["refazer"],
};

/** O que um nó de interface faz para se mostrar. */
const DA_INTERFACE = [
  "construir",
  "desconstruir",
  "desenhar",
  "_animar",
  "_arrumar",
  "_encaixar",
  "_filhosMudaram",
  "_linguaMudou",
  "_marcar",
  "_pilha",
  "_vestir",
];

function nada() {}
/** @returns {object} O próprio nó, para se poderem encadear pedidos. */
function oProprio() {
  return this;
}
/** @returns {boolean} A propriedade ficou mudada, e não há nada para refazer. */
const jaMudou = () => true;

/**
 * @param {Function} Classe
 * @param {string[]} nomes
 * @param {Function} fazer
 */
function trocar(Classe, nomes, fazer) {
  for (const nome of nomes) {
    if (Object.hasOwn(Classe.prototype, nome)) Classe.prototype[nome] = fazer;
  }
}

/**
 * Uma classe e as de onde ela vem, sem contar com as bases de todos os nós.
 * @param {Function} Classe
 * @returns {Function[]}
 */
function linhagem(Classe) {
  const bases = [cena.No3D, cena.NoCena];
  const todas = [];
  for (let uma = Classe; !bases.includes(uma); uma = Object.getPrototypeOf(uma)) todas.push(uma);
  return todas;
}

function calarOQueSeVe() {
  for (const [nome, pedidos] of Object.entries(SO_SE_VEEM)) {
    const Tipo = cena[nome];
    for (const Classe of linhagem(Tipo)) {
      trocar(Classe, DO_MOTOR, nada);
      trocar(Classe, pedidos, oProprio);
    }
    Tipo.prototype._mudarLeve = jaMudou;
  }
  // uma marca de tiro com prazo tem de sair na mesma, senão juntam-se milhares
  cena.Decalque.prototype.atualizar = function atualizar(dt) {
    this._idade = (this._idade ?? 0) + dt;
    if (this.dura > 0 && this._idade >= this.dura) this.libertar();
  };
  // quem pergunta pela água fica a saber que aqui não há nenhuma
  cena.Liquido.prototype.alturaEm = () => null;
}

/** O fogo acende, apaga e aquece. Só as chamas, a luz e as fagulhas é que não. */
function calarOFogo() {
  const { Fogo } = cena;
  trocar(Fogo, ["desconstruir", "desenhar", "mostrar"], nada);
  Fogo.prototype._mudarLeve = jaMudou;
  Fogo.prototype.construir = function construir() {
    this._vivo ??= this.aceso ? 1 : 0;
  };
}

/** Uma janela que se abre diz que abriu. Mas não pára o jogo dos outros. */
function calarAsJanelas() {
  const { Janela } = cena.TIPOS_DE_INTERFACE;
  Janela.prototype.abrir = function abrir() {
    if (this._aberto) return this;
    this._aberto = true;
    this.emitir("abriu");
    return this;
  };
  Janela.prototype.fechar = function fechar() {
    if (!this._aberto) return this;
    this._aberto = null;
    this.emitir("fechou");
    return this;
  };
  Janela.prototype.mostrar = async function mostrar(sim = true) {
    if (sim) this.abrir();
    else this.fechar();
  };
}

function calarAInterface() {
  const { TIPOS_DE_INTERFACE } = cena;
  for (const Tipo of Object.values(TIPOS_DE_INTERFACE)) {
    for (const Classe of linhagem(Tipo)) {
      trocar(Classe, DA_INTERFACE, nada);
      trocar(Classe, ["_mudarLeve"], jaMudou);
      // sem isto lia-se a pasta motor/ui e as folhas de estilo
      Classe.preparar = () => null;
    }
  }
  const { Botao, Lista } = TIPOS_DE_INTERFACE;
  Botao.prototype.carregar = function carregar() {
    if (!this.desligado) this.emitir("carregado");
  };
  Lista.prototype.porItens = function porItens(itens) {
    this._itens = itens.map((item) => (typeof item === "object" ? item : { texto: String(item) }));
    return this;
  };
  calarAsJanelas();
}

calarOQueSeVe();
calarOFogo();
calarAInterface();
