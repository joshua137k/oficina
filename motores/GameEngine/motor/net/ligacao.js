// WebSocket com sinais e religação automática (o WebSocketPeer do Godot, sem ter de o "sondar").
import { Sinal } from "../nos/sinal.js";

/**
 * const ws = new Ligacao("wss://exemplo.pt/jogo");
 * ws.mensagem.ligar((dados) => ...);   // objetos já convertidos de JSON
 * ws.enviar({ ola: 1 });               // se ainda não estiver ligada, fica em fila
 * Sinais: aberta, fechada(codigo, motivo, vaiReligar), mensagem(dados), erro(texto)
 *
 * Nas apps Android só funciona wss:// (o sistema bloqueia ligações sem cifra).
 * json: false envia e recebe texto ou binário tal e qual.
 */
export class Ligacao {
  constructor(
    url,
    { religar = true, json = true, filaMax = 100, atrasoMax = 8000, abrir = true } = {},
  ) {
    this.url = url;
    this.religar = religar;
    this.json = json;
    this.filaMax = filaMax;
    this.atrasoMax = atrasoMax;
    this.aberta = new Sinal("aberta");
    this.fechada = new Sinal("fechada");
    this.mensagem = new Sinal("mensagem");
    this.erro = new Sinal("erro");
    this.estado = "fechada"; // "a ligar" | "aberta" | "fechada"
    this._ws = null;
    this._fila = [];
    this._tentativas = 0;
    this._espera = null;
    this._querFechar = false;
    if (abrir) this.abrir();
  }

  abrir() {
    if (this._ws) return this;
    this._querFechar = false;
    clearTimeout(this._espera);
    this.estado = "a ligar";
    let ws;
    try {
      ws = new WebSocket(this.url);
    } catch (e) {
      // endereço mal escrito ou ligação proibida: não vale a pena insistir
      this.estado = "fechada";
      queueMicrotask(() => {
        this.erro.emitir(String(e.message ?? e));
        this.fechada.emitir(0, "endereço inválido", false);
      });
      return this;
    }
    ws.binaryType = "arraybuffer";
    this._ws = ws;
    ws.onopen = () => {
      this.estado = "aberta";
      this._tentativas = 0;
      this.aberta.emitir();
      const fila = this._fila;
      this._fila = [];
      for (const d of fila) this.enviar(d);
    };
    ws.onmessage = (e) => {
      let dados = e.data;
      if (this.json) {
        try {
          dados = JSON.parse(e.data);
        } catch {
          return this.erro.emitir("mensagem que não é JSON");
        }
      }
      this.mensagem.emitir(dados);
    };
    ws.onerror = () => this.erro.emitir("falha na ligação a " + this.url);
    ws.onclose = (e) => {
      if (this._ws !== ws) return;
      this._ws = null;
      this.estado = "fechada";
      const vai = this.religar && !this._querFechar && e.code !== 1008;
      if (vai) {
        // espera cada vez mais, com um pouco de acaso para os jogadores não voltarem todos ao mesmo tempo
        const atraso =
          Math.min(this.atrasoMax, 400 * 2 ** this._tentativas++) * (0.8 + Math.random() * 0.4);
        this._espera = setTimeout(() => this.abrir(), atraso);
      }
      this.fechada.emitir(e.code, e.reason, vai);
    };
    return this;
  }

  /** true se foi enviada já; false se ficou em fila ou foi descartada. */
  enviar(dados) {
    if (this.estado === "aberta" && this._ws.readyState === 1) {
      this._ws.send(this.json ? JSON.stringify(dados) : dados);
      return true;
    }
    if (this._fila.length < this.filaMax) this._fila.push(dados);
    return false;
  }

  fechar(codigo = 1000, motivo = "") {
    this._querFechar = true;
    clearTimeout(this._espera);
    this._fila.length = 0;
    this._ws?.close(codigo, motivo);
  }
}
