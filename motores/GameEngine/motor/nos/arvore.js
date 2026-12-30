// A árvore do jogo (SceneTree): raiz, cena atual, grupos, pausa e áreas.
import { No } from "./no.js";
import { Sinal } from "./sinal.js";
import { Tween } from "./tween.js";

/**
 * const arvore = new Arvore().ligarAo(jogo);   // corre sozinha com o ciclo do jogo
 * arvore.mudarCena(new Nivel1());
 * arvore.grupo("inimigos")          arvore.chamarGrupo("inimigos", "assustar", 2)
 * arvore.pausada = true;            // os nós com processo "sempre" continuam (menus)
 * arvore.autoload("pontos", new Pontos());  arvore.global.pontos   // vive entre cenas
 * await arvore.temporizador(2).esperar();
 */
export class Arvore {
  constructor() {
    this._pausada = false;
    this.cena = null;
    this.global = {};
    this.noJuntado = new Sinal("noJuntado");
    this.noTirado = new Sinal("noTirado");
    this.cenaMudou = new Sinal("cenaMudou");
    this._grupos = new Map();
    this._areas = new Set();
    this._fila = [];
    this._proximaCena = undefined;
    this._tweens = [];
    this._sobras = 0; // fotogramas até varrer o que a cena anterior deixou na placa
    this.raiz = new No("raiz", { processo: "pausavel" });
    this.raiz._entrarNa(this);
  }

  /** Corre a árvore com o jogo. O que já estiver em jogo.atualizar/desenhar continua a ser chamado. */
  ligarAo(jogo) {
    this.jogo = jogo;
    jogo.emPausa = () => this.arrumar();
    const atualizar = jogo.atualizar;
    const desenhar = jogo.desenhar;
    jogo.atualizar = (dt) => {
      atualizar?.(dt);
      this.atualizar(dt);
    };
    jogo.desenhar = (dt, alfa) => {
      desenhar?.(dt, alfa);
      this.desenhar(dt, alfa);
    };
    return this;
  }

  /** Pára os nós e cala o som do jogo. Os nós com processo "sempre" continuam. */
  get pausada() {
    return this._pausada;
  }
  set pausada(v) {
    this._pausada = !!v;
    const j = this.jogo;
    if (j?._acertarSom) {
      (j.original ?? j)._arvorePausada = this._pausada;
      j._acertarSom();
    }
  }

  /** Um erro numa peça (nó ou guião). true: ficou registado e a peça desliga-se. false: deixa-o seguir (em desenvolvimento). */
  aguentar(erro, onde) {
    return this.jogo?.aguentar?.(erro, onde) === true;
  }

  /** O que está à espera do fim do passo: nós libertados e a troca de cena. O jogo chama-o também em pausa. */
  arrumar() {
    this._limpar();
  }

  atualizar(dt) {
    this.raiz._passo(dt);
    if (this._tweens.length) {
      if (!this.pausada)
        for (const t of this._tweens)
          if (!t.acabou)
            try {
              t._avancar(dt);
            } catch (e) {
              if (!this.aguentar(e, "animação da árvore")) throw e;
              t.acabou = true;
            }
      this._tweens = this._tweens.filter((t) => !t.acabou);
    }
    this._detetar();
    this._limpar();
  }

  desenhar(dt, alfa) {
    this.raiz._desenho(dt, alfa);
    // a cena nova já está montada: o que era só da antiga sai da placa
    if (this._sobras && !--this._sobras) this._varrer();
  }

  /** Depois de uma troca de cena: tira da placa o que era só da antiga. */
  _varrer() {
    this.jogo?.render?.libertarSemUso?.();
  }

  _limpar() {
    while (this._fila.length) this._fila.shift()._destruir();
    if (this._proximaCena !== undefined) {
      const nova = this._proximaCena;
      this._proximaCena = undefined;
      if (this.cena) this._sobras = 2;
      this.cena?._destruir();
      this.cena = nova;
      if (nova) this.raiz.juntar(nova);
      this.cenaMudou.emitir(nova);
    }
  }

  /** Destrói a cena atual e mete a nova, no fim do passo. */
  mudarCena(no) {
    this._proximaCena = no;
    return no;
  }

  autoload(nome, no) {
    if (this.global[nome]) throw new Error("já existe um autoload chamado " + nome);
    this.global[nome] = no;
    no.nome ||= nome;
    return this.raiz.juntar(no);
  }

  grupo(nome) {
    return [...(this._grupos.get(nome) ?? [])];
  }
  primeiro(nome) {
    return this._grupos.get(nome)?.values().next().value ?? null;
  }
  chamarGrupo(nome, metodo, ...args) {
    for (const n of this.grupo(nome)) if (!n.libertado) n[metodo]?.(...args);
  }

  /** Sinal que dispara uma vez daqui a «segundos» (pára com a pausa). */
  temporizador(segundos) {
    const fim = new Sinal("fim");
    this.tween()
      .esperar(segundos)
      .chamar(() => fim.emitir());
    return fim;
  }

  tween() {
    const t = new Tween();
    this._tweens.push(t);
    return t;
  }

  _porNoGrupo(nome, no) {
    let g = this._grupos.get(nome);
    if (!g) this._grupos.set(nome, (g = new Set()));
    g.add(no);
  }
  _tirarDoGrupo(nome, no) {
    this._grupos.get(nome)?.delete(no);
  }

  _registar(no, entrou) {
    if (!no.eArea) return;
    if (entrou) this._areas.add(no);
    else {
      this._areas.delete(no);
      // quem a estava a tocar fica a saber que ela saiu
      for (const outra of [...no._dentro]) {
        no._dentro.delete(outra);
        if (!no.libertado) no.areaSaiu.emitir(outra);
      }
      for (const a of this._areas) if (a._dentro.delete(no)) a.areaSaiu.emitir(no);
    }
  }

  _detetar() {
    if (this._areas.size < 2) return;
    const areas = [...this._areas];
    for (const a of areas) {
      if (!a.mascara || !a.arvore || !a.ativo) continue;
      for (const b of areas) {
        if (a === b || !(a.mascara & b.camada) || !b.arvore) continue;
        const toca = a.toca(b);
        const tocava = a._dentro.has(b);
        if (toca && !tocava) {
          a._dentro.add(b);
          a.areaEntrou.emitir(b);
        } else if (!toca && tocava) {
          a._dentro.delete(b);
          a.areaSaiu.emitir(b);
        }
        if (!a.arvore) break;
      }
    }
  }
}
