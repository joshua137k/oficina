// Multijogador por salas, por cima do servidor em ferramentas/servidor.mjs.
import { Sinal } from "../nos/sinal.js";
import { Ligacao } from "./ligacao.js";

/**
 * const rede = new Multijogador("ws://127.0.0.1:8123");
 * await rede.entrar("sala1", { nome: "Ana" });
 * rede.jogadorEntrou.ligar((j) => ...);   rede.jogadorSaiu.ligar((j) => ...);
 * rede.quando("tiro", (dados, de) => ...);  rede.rpc("tiro", { x: 1 });      // para os outros
 * rede.rpc("ola", {}, id);                                                  // só para um
 * rede.partilhar("porta", "aberta");   // fica na sala: quem entrar depois também recebe
 * rede.partilhadoMudou.ligar((chave, valor, de) => ...);   rede.partilhado.get("porta")
 * rede.souAnfitriao   // o jogador há mais tempo na sala (para decidir coisas, como os inimigos)
 *
 * Se a ligação cair, volta a entrar sozinho na sala (sinais desligado e religado).
 * O servidor só reencaminha: não valida as jogadas. Usa entre pessoas de confiança.
 */
export class Multijogador {
  constructor(url) {
    this.url = url;
    this.id = null;
    this.jogadores = new Map();
    this.partilhado = new Map();
    this.anfitriao = null;
    this.ligado = false;
    this.latencia = 0;
    this.jogadorEntrou = new Sinal("jogadorEntrou");
    this.jogadorSaiu = new Sinal("jogadorSaiu");
    this.anfitriaoMudou = new Sinal("anfitriaoMudou");
    this.partilhadoMudou = new Sinal("partilhadoMudou");
    this.desligado = new Sinal("desligado");
    this.religado = new Sinal("religado");
    this.erro = new Sinal("erro");
    this.estado = new Sinal("estado"); // servidor com autoridade: estado(dados, tick, minhaUltimaEntradaAceite)
    this._seq = 0;
    this._rpcs = new Map();
    this._pendentes = new Map();
    this._ligacao = null;
    this._ping = null;
    this._entrada = null;
  }

  get souAnfitriao() {
    return this.id !== null && this.id === this.anfitriao;
  }

  /** Resolve quando estiver dentro da sala; rejeita ao fim de «limite» ms. */
  entrar(sala, { nome = "jogador", dados = null, limite = 6000 } = {}) {
    this.sair();
    this._entrada = { t: "entrar", sala, nome, dados };
    const lig = (this._ligacao = new Ligacao(this.url, { filaMax: 0 }));
    let vezes = 0;
    return new Promise((resolver, rejeitar) => {
      const prazo = setTimeout(() => {
        this.sair();
        rejeitar(new Error("não foi possível ligar a " + this.url));
      }, limite);
      lig.aberta.ligar(() => lig.enviar(this._entrada));
      lig.erro.ligar((e) => this.erro.emitir(e));
      lig.fechada.ligar((codigo, motivo, vai) => {
        const estava = this.ligado;
        this.ligado = false;
        clearInterval(this._ping);
        if (estava) {
          for (const j of [...this.jogadores.values()]) {
            if (j.id !== this.id) this.jogadorSaiu.emitir(j);
          }
          this.jogadores.clear();
          this.desligado.emitir(codigo, motivo);
        }
        if (!vai && vezes === 0) {
          clearTimeout(prazo);
          rejeitar(new Error(motivo || "ligação recusada por " + this.url));
        }
      });
      lig.mensagem.ligar((m) => {
        if (m.t === "bem-vindo") {
          this.id = m.id;
          this.anfitriao = m.anfitriao;
          this.ligado = true;
          this.jogadores = new Map(m.jogadores.map((j) => [j.id, j]));
          this.partilhado = new Map(m.partilhado);
          this._pendentes.clear();
          clearInterval(this._ping);
          this._ping = setInterval(() => lig.enviar({ t: "ping", c: performance.now() }), 2000);
          lig.enviar({ t: "ping", c: performance.now() });
          const primeira = vezes++ === 0;
          for (const j of m.jogadores) if (j.id !== m.id) this.jogadorEntrou.emitir(j);
          for (const [k, v] of m.partilhado) this.partilhadoMudou.emitir(k, v, null);
          if (primeira) {
            clearTimeout(prazo);
            resolver(this);
          } else this.religado.emitir();
        } else this._receber(m);
      });
    });
  }

  _receber(m) {
    if (m.t === "rpc") this._rpcs.get(m.n)?.(m.d, m.de);
    else if (m.t === "entrou") {
      this.jogadores.set(m.j.id, m.j);
      this.jogadorEntrou.emitir(m.j);
    } else if (m.t === "saiu") {
      const j = this.jogadores.get(m.id);
      this.jogadores.delete(m.id);
      if (j) this.jogadorSaiu.emitir(j);
      if (m.anfitriao !== this.anfitriao) {
        this.anfitriao = m.anfitriao;
        this.anfitriaoMudou.emitir(m.anfitriao);
      }
    } else if (m.t === "partilhar") {
      // enquanto houver uma escrita minha a caminho, ela é a mais recente: o que chega antes é antigo
      const aCaminho = this._pendentes.get(m.k) ?? 0;
      if (m.de === this.id && aCaminho) {
        if (aCaminho > 1) return void this._pendentes.set(m.k, aCaminho - 1);
        this._pendentes.delete(m.k);
      } else if (aCaminho) return;
      if (m.v === null) this.partilhado.delete(m.k);
      else this.partilhado.set(m.k, m.v);
      this.partilhadoMudou.emitir(m.k, m.v, m.de);
    } else if (m.t === "estado") this.estado.emitir(m.d, m.k, m.a?.[this.id] ?? 0);
    else if (m.t === "pong") this.latencia = Math.round(performance.now() - m.c);
    else if (m.t === "erro") this.erro.emitir(m.m);
  }

  quando(nome, fn) {
    this._rpcs.set(nome, fn);
    return this;
  }

  rpc(nome, dados = null, para = null) {
    if (this.ligado) this._ligacao.enviar({ t: "rpc", n: nome, d: dados, para });
  }

  /**
   * Servidor com autoridade: pede uma ação (andar, saltar, atirar...). O servidor decide e responde com o estado
   * pelo sinal `estado`. Devolve o número da entrada (para a previsão no cliente: ver criarPrevisao).
   */
  enviarEntrada(dados) {
    if (!this.ligado) return 0;
    const n = ++this._seq;
    this._ligacao.enviar({ t: "entrada", n, d: dados });
    return n;
  }

  /** valor null apaga a chave. Todos recebem as mudanças pela mesma ordem (a do servidor). */
  partilhar(chave, valor) {
    if (!this.ligado) return;
    this._pendentes.set(chave, (this._pendentes.get(chave) ?? 0) + 1);
    if (valor === null) this.partilhado.delete(chave);
    else this.partilhado.set(chave, valor);
    this._ligacao.enviar({ t: "partilhar", k: chave, v: valor });
  }

  sair() {
    clearInterval(this._ping);
    this._ligacao?.fechar();
    this._ligacao = null;
    this.ligado = false;
    this.id = this.anfitriao = null;
    this.jogadores.clear();
    this.partilhado.clear();
  }
}

/**
 * Suaviza o que chega pela rede: mostra os outros um pouco atrasados e interpola entre mensagens.
 * const s = criarSuavizador(0.12);
 * ao receber: s.juntar([x, y, z, angulo])      ao desenhar: const v = s.ler();  // null se ainda não há nada
 * angulos: índices que são ângulos em radianos (dão a volta pelo lado mais curto).
 */
export function criarSuavizador(atraso = 0.12, angulos = []) {
  const fila = [];
  const saida = [];
  return {
    juntar(valores, agora = performance.now() / 1000) {
      fila.push({ t: agora, v: valores });
      if (fila.length > 30) fila.shift();
    },
    ler(agora = performance.now() / 1000) {
      if (!fila.length) return null;
      const t = agora - atraso;
      while (fila.length > 2 && fila[1].t <= t) fila.shift();
      const a = fila[0];
      const b = fila[1] ?? a;
      const k = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 1;
      saida.length = a.v.length;
      for (let i = 0; i < a.v.length; i++) {
        let d = b.v[i] - a.v[i];
        if (angulos.includes(i)) d = Math.atan2(Math.sin(d), Math.cos(d));
        saida[i] = a.v[i] + d * k;
      }
      return saida;
    },
  };
}
