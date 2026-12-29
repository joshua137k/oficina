// Nós em árvore, como no Godot. Um nó é uma peça do jogo com filhos, grupos e um ciclo de vida:
// entrar() -> pronto() -> atualizar(dt) / desenhar(dt, alfa) -> sair()
import { Sinal } from "./sinal.js";
import { Tween } from "./tween.js";

/**
 * class Moeda extends No {
 *   static exportar = ["x", "y", "valor"];           // propriedades guardadas nas cenas
 *   apanhada = new Sinal("apanhada");
 *   entrar() { this.obj = ...; }                      // criar o que se vê (this.arvore já existe)
 *   atualizar(dt) { ... }
 *   sair() { this.obj.remover(); }
 * }
 *
 * processo: "herda" (padrão), "sempre" (corre mesmo em pausa), "pausavel" ou "nunca".
 */
export class No {
  constructor(nome = "", propriedades = null) {
    this.nome = nome;
    this.pai = null;
    this.filhos = [];
    this.arvore = null;
    this.processo = "herda";
    this.libertado = false;
    /** Falhou no aparelho do jogador: deixou de correr. Os filhos continuam. (Com _ para não chocar com um «desligado» do jogo.) */
    this._desligado = false;
    this.grupos = new Set();
    this.naArvore = new Sinal("naArvore");
    this.foraDaArvore = new Sinal("foraDaArvore");
    this._ligacoes = [];
    this._pronto = false;
    this._aLibertar = false;
    this._tweens = [];
    if (propriedades) Object.assign(this, propriedades);
  }

  /** Um erro deste nó. Na versão do jogador desliga-o e devolve true; em desenvolvimento devolve false, e o erro segue. */
  _falhou(e, onde, arvore = this.arvore) {
    if (!arvore?.aguentar(e, `${this.nome || this.constructor.name}, ${onde}`)) return false;
    return (this._desligado = true);
  }

  // para redefinir nas tuas classes
  entrar() {}
  pronto() {}
  atualizar(dt) {}
  desenhar(dt, alfa) {}
  sair() {}

  /** Junta filhos. Devolve o primeiro, para: const m = this.juntar(new Moeda()); */
  juntar(...nos) {
    for (const n of nos) {
      if (n.libertado) throw new Error(`o nó "${n.nome}" já foi libertado`);
      if (n.pai) throw new Error(`o nó "${n.nome}" já tem pai: usa tirar() primeiro`);
      for (let a = this; a; a = a.pai)
        if (a === n) throw new Error("um nó não pode ser filho de si próprio");
      n.pai = this;
      this.filhos.push(n);
      if (this.arvore) n._entrarNa(this.arvore);
    }
    return nos[0];
  }

  /** Tira um filho sem o destruir (pode voltar a ser junto noutro sítio). */
  tirar(no) {
    const i = this.filhos.indexOf(no);
    if (i < 0) return no;
    if (no.arvore) no._sairDaArvore();
    this.filhos.splice(this.filhos.indexOf(no), 1);
    no.pai = null;
    return no;
  }

  /** Destrói o nó no fim do passo (seguro dentro de atualizar e de sinais). */
  libertar() {
    if (this.libertado || this._aLibertar) return;
    this._aLibertar = true;
    if (this.arvore) this.arvore._fila.push(this);
    else this._destruir();
  }

  _destruir() {
    if (this.libertado) return;
    this.pai?.tirar(this);
    for (const f of [...this.filhos]) f._destruir();
    this.libertado = true;
    for (const desligar of this._ligacoes) desligar();
    this._ligacoes.length = 0;
    this._tweens.length = 0;
    this.naArvore.limpar();
    this.foraDaArvore.limpar();
  }

  _entrarNa(arvore) {
    this.arvore = arvore;
    for (const g of this.grupos) arvore._porNoGrupo(g, this);
    arvore._registar(this, true);
    try {
      this.entrar();
    } catch (e) {
      if (!this._falhou(e, "entrar()", arvore)) throw e;
    }
    // entrar() pode ter juntado filhos (já entraram) ou ter tirado o próprio nó
    for (const f of [...this.filhos]) if (!f.arvore && this.arvore) f._entrarNa(arvore);
    if (!this.arvore) return;
    if (!this._pronto) {
      this._pronto = true;
      try {
        this.pronto();
      } catch (e) {
        if (!this._falhou(e, "pronto()", arvore)) throw e;
      }
    }
    this.naArvore.emitir(this);
    arvore.noJuntado.emitir(this);
  }

  _sairDaArvore() {
    for (const f of [...this.filhos]) if (f.arvore) f._sairDaArvore();
    const arvore = this.arvore;
    try {
      this.sair();
    } catch (e) {
      if (!this._falhou(e, "sair()", arvore)) throw e;
    }
    for (const g of this.grupos) arvore._tirarDoGrupo(g, this);
    arvore._registar(this, false);
    this.arvore = null;
    this.foraDaArvore.emitir(this);
    arvore.noTirado.emitir(this);
  }

  /** Liga um sinal e desliga-o sozinho quando este nó for libertado. */
  ligar(sinal, fn, opcoes) {
    const desligar = sinal.ligar(fn, { dono: this, ...opcoes });
    this._ligacoes.push(desligar);
    return desligar;
  }

  grupo(nome) {
    this.grupos.add(nome);
    this.arvore?._porNoGrupo(nome, this);
    return this;
  }
  foraDoGrupo(nome) {
    this.grupos.delete(nome);
    this.arvore?._tirarDoGrupo(nome, this);
    return this;
  }
  emGrupo(nome) {
    return this.grupos.has(nome);
  }

  /** obter("nivel/porta"): filho por caminho; ".." sobe ao pai. Devolve null se não existir. */
  obter(caminho) {
    let n = this;
    for (const parte of caminho.split("/")) {
      if (!parte || parte === ".") continue;
      n = parte === ".." ? n.pai : n.filhos.find((f) => f.nome === parte);
      if (!n) return null;
    }
    return n;
  }

  /** Primeiro descendente com esse nome, ou que passe na função. */
  encontrar(criterio) {
    const serve = typeof criterio === "function" ? criterio : (n) => n.nome === criterio;
    for (const f of this.filhos) {
      if (serve(f)) return f;
      const r = f.encontrar(serve);
      if (r) return r;
    }
    return null;
  }

  /** Animação ligada a este nó: this.tween().para(this, { y: 3 }, 0.5).chamar(() => this.libertar()) */
  tween() {
    const t = new Tween();
    this._tweens.push(t);
    return t;
  }

  /** await this.esperar(1.5): em tempo de jogo (pára com o nó). Nunca resolve se o nó for libertado. */
  esperar(segundos) {
    return new Promise((resolver) => this.tween().esperar(segundos).chamar(resolver));
  }

  get ativo() {
    for (let n = this; n; n = n.pai) {
      if (n.processo === "sempre") return true;
      if (n.processo === "nunca") return false;
      if (n.processo === "pausavel") break;
    }
    return !this.arvore?.pausada;
  }

  _passo(dt) {
    if (this._aLibertar) return;
    if (this.ativo) {
      if (!this._desligado)
        try {
          this.atualizar(dt);
        } catch (e) {
          if (!this._falhou(e, "atualizar()")) throw e;
        }
      if (this._tweens.length) {
        // uma animação com um erro acaba ali: o nó continua
        for (const t of this._tweens)
          if (!t.acabou)
            try {
              t._avancar(dt);
            } catch (e) {
              if (!this.arvore?.aguentar(e, `${this.nome}, animação`)) throw e;
              t.acabou = true;
            }
        this._tweens = this._tweens.filter((t) => !t.acabou);
      }
    }
    // cópia: atualizar() pode juntar e tirar filhos
    if (this.filhos.length) for (const f of this.filhos.slice()) if (f.arvore) f._passo(dt);
  }

  _desenho(dt, alfa) {
    if (!this._desligado)
      try {
        this.desenhar(dt, alfa);
      } catch (e) {
        if (!this._falhou(e, "desenhar()")) throw e;
      }
    for (let i = 0; i < this.filhos.length; i++) this.filhos[i]._desenho(dt, alfa);
  }
}
