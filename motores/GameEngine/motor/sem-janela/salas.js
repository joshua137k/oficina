// O servidor de salas do motor/net/multijogador.js, em Node e sem dependências:
//   import { criarServidor } from "./motor/sem-janela/salas.js";
//
// Por defeito só reencaminha mensagens. Com a opção `mundo` (servidor com autoridade) corre a simulação
// de cada sala: os clientes enviam entradas e o servidor decide o que acontece (docs/GUIA.md, secções 15 e 26).
// Não tem contas nem palavra-passe: qualquer pessoa que chegue ao endereço entra.
// Para a Internet (ou Android) mete-o atrás de um proxy com TLS (wss://).
// Da linha de comandos: node ferramentas/servidor.mjs
import { createServer } from "node:http";
import { createHash } from "node:crypto";

const LIMITE_MENSAGEM = 64 * 1024;
const MAX_LIGACOES = 256;
const MAX_POR_SALA = 32;
const MAX_CHAVES = 100_000;
const MAX_SALAS = 100;
const POR_SEGUNDO = 300;

// ---------- WebSocket (RFC 6455, só texto) ----------

function quadro(opcode, dados) {
  const n = dados.length;
  const extra = n < 126 ? 0 : n < 65536 ? 2 : 8;
  const cab = Buffer.alloc(2 + extra);
  cab[0] = 0x80 | opcode;
  if (n < 126) cab[1] = n;
  else if (n < 65536) {
    cab[1] = 126;
    cab.writeUInt16BE(n, 2);
  } else {
    cab[1] = 127;
    cab.writeBigUInt64BE(BigInt(n), 2);
  }
  return Buffer.concat([cab, dados]);
}

function ligacaoWs(socket, aoTexto, aoFechar) {
  let pendente = Buffer.alloc(0);
  let partes = [];
  let tamanho = 0;
  let fechada = false;
  const ws = {
    vivo: true,
    enviar(texto) {
      if (fechada) return;
      // quem não consegue acompanhar é desligado em vez de encher a memória
      if (socket.writableLength > 4 * 1024 * 1024) return ws.fechar(1013, "ligação lenta");
      socket.write(quadro(1, Buffer.from(texto)));
    },
    ping() {
      if (!fechada) socket.write(quadro(9, Buffer.alloc(0)));
    },
    fechar(codigo = 1000, motivo = "") {
      if (fechada) return;
      const m = Buffer.from(motivo).subarray(0, 120);
      const d = Buffer.alloc(2 + m.length);
      d.writeUInt16BE(codigo, 0);
      m.copy(d, 2);
      socket.end(quadro(8, d));
      terminar();
    },
  };
  function terminar() {
    if (fechada) return;
    fechada = true;
    aoFechar();
    setTimeout(() => socket.destroy(), 1000).unref();
  }
  socket.on("data", (pedaco) => {
    if (fechada) return;
    pendente = Buffer.concat([pendente, pedaco]);
    while (!fechada) {
      if (pendente.length < 2) return;
      const fim = (pendente[0] & 0x80) !== 0;
      const opcode = pendente[0] & 0x0f;
      const mascarado = (pendente[1] & 0x80) !== 0;
      let n = pendente[1] & 0x7f;
      let i = 2;
      if (pendente[0] & 0x70 || !mascarado) return ws.fechar(1002, "quadro inválido");
      if (n === 126) {
        if (pendente.length < 4) return;
        n = pendente.readUInt16BE(2);
        i = 4;
      } else if (n === 127) {
        if (pendente.length < 10) return;
        const grande = pendente.readBigUInt64BE(2);
        n = grande > BigInt(LIMITE_MENSAGEM) ? LIMITE_MENSAGEM + 1 : Number(grande);
        i = 10;
      }
      if (n > LIMITE_MENSAGEM) return ws.fechar(1009, "mensagem grande demais");
      if (pendente.length < i + 4 + n) return;
      const mascara = pendente.subarray(i, i + 4);
      const dados = Buffer.from(pendente.subarray(i + 4, i + 4 + n));
      for (let k = 0; k < dados.length; k++) dados[k] ^= mascara[k & 3];
      pendente = pendente.subarray(i + 4 + n);
      if (opcode >= 8) {
        if (!fim || n > 125) return ws.fechar(1002, "controlo inválido");
        if (opcode === 8) return ws.fechar(1000);
        if (opcode === 9) socket.write(quadro(10, dados));
        else if (opcode === 10) ws.vivo = true;
        else return ws.fechar(1002, "controlo desconhecido");
        continue;
      }
      if (opcode === 2) return ws.fechar(1003, "só texto");
      if ((opcode === 0) !== partes.length > 0 || opcode > 2)
        return ws.fechar(1002, "fragmento fora de ordem");
      partes.push(dados);
      tamanho += dados.length;
      if (tamanho > LIMITE_MENSAGEM) return ws.fechar(1009, "mensagem grande demais");
      if (!fim) continue;
      const texto = Buffer.concat(partes).toString("utf8");
      partes = [];
      tamanho = 0;
      aoTexto(texto);
    }
  });
  socket.on("error", terminar);
  socket.on("close", terminar);
  socket.on("end", terminar);
  return ws;
}

// ---------- salas ----------

/**
 * criarServidor({ porta, host, registo, mundo, taxa, rpc, http })
 * http: um servidor de node:http que já exista. As salas entram pela mesma porta da página e um só túnel ou proxy chega.
 * mundo: (sala) => ({ entrou(j), saiu(j), entrada(j, dados), passo(dt), estado(), fim() })  — servidor com autoridade.
 *   Uma instância por sala. O servidor chama passo(dt) `taxa` vezes por segundo (padrão 20) e envia estado() a todos.
 *   entrada(j, dados) recebe o que o cliente pediu (andar, saltar...). VALIDA lá: nunca confies no que chega.
 * rpc: false desliga rpc e partilhar (só entradas e estado), para jogos em que o cliente não manda em nada.
 */
export function criarServidor({
  porta = 8123,
  host = "127.0.0.1",
  registo = null,
  mundo = null,
  taxa = 20,
  rpc = true,
  http: dado = null,
} = {}) {
  const salas = new Map(); // nome -> { jogadores: Map(id -> cliente), partilhado: Map }
  const clientes = new Set();
  let proximoId = 1;

  const difundir = (sala, mensagem, menos = null) => {
    const texto = JSON.stringify(mensagem);
    for (const c of sala.jogadores.values()) if (c !== menos) c.ws.enviar(texto);
  };
  const responder = (c, m) => c.ws.enviar(JSON.stringify(m));
  const anfitriao = (sala) => sala.jogadores.keys().next().value ?? null;

  function sairDaSala(c) {
    const sala = c.sala;
    if (!sala) return;
    c.sala = null;
    sala.jogadores.delete(c.id);
    sala.acks?.delete(c.id);
    try {
      sala.mundo?.saiu?.(c.info);
    } catch (e) {
      registo?.(`erro no mundo (saiu): ${e.message}`);
    }
    registo?.(`saiu ${c.id} de ${sala.nome}`);
    if (!sala.jogadores.size) {
      // o que era partilhado perde-se com a sala vazia
      try {
        sala.mundo?.fim?.();
      } catch {
        /* a sala acabou */
      }
      salas.delete(sala.nome);
    }
    if (sala.jogadores.size) difundir(sala, { t: "saiu", id: c.id, anfitriao: anfitriao(sala) });
  }

  function tratar(c, texto) {
    const agora = Date.now();
    if (agora - c.janela >= 1000) {
      c.janela = agora;
      c.contagem = 0;
    }
    if (++c.contagem > POR_SEGUNDO) return c.ws.fechar(1008, "demasiadas mensagens");
    let m;
    try {
      m = JSON.parse(texto);
    } catch {
      return c.ws.fechar(1008, "não é JSON");
    }
    if (!m || typeof m !== "object") return c.ws.fechar(1008, "mensagem inválida");

    if (m.t === "entrar") {
      sairDaSala(c);
      const nome = String(m.sala ?? "").slice(0, 64);
      if (!nome) return responder(c, { t: "erro", m: "falta o nome da sala" });
      let sala = salas.get(nome);
      if (!sala) {
        if (salas.size >= MAX_SALAS) return c.ws.fechar(1008, "demasiadas salas");
        salas.set(
          nome,
          (sala = {
            nome,
            jogadores: new Map(),
            partilhado: new Map(),
            mundo: mundo ? mundo(nome) : null,
            acks: new Map(),
            tick: 0,
          }),
        );
      }
      if (sala.jogadores.size >= MAX_POR_SALA) return c.ws.fechar(1008, "sala cheia");
      c.sala = sala;
      c.info = { id: c.id, nome: String(m.nome ?? "jogador").slice(0, 32), dados: m.dados ?? null };
      sala.jogadores.set(c.id, c);
      try {
        sala.mundo?.entrou?.(c.info);
      } catch (e) {
        registo?.(`erro no mundo (entrou): ${e.message}`);
      }
      responder(c, {
        t: "bem-vindo",
        id: c.id,
        anfitriao: anfitriao(sala),
        jogadores: [...sala.jogadores.values()].map((x) => x.info),
        partilhado: [...sala.partilhado],
      });
      difundir(sala, { t: "entrou", j: c.info }, c);
      registo?.(`entrou ${c.id} (${c.info.nome}) em ${nome}`);
    } else if (m.t === "ping") responder(c, { t: "pong", c: m.c });
    else if (!c.sala) responder(c, { t: "erro", m: "ainda não entraste numa sala" });
    else if (m.t === "entrada") {
      if (!c.sala.mundo)
        return responder(c, { t: "erro", m: "este servidor não tem mundo com autoridade" });
      const dados = m.d ?? null;
      if (JSON.stringify(dados).length > 1024)
        return responder(c, { t: "erro", m: "entrada grande demais" });
      if (Number.isSafeInteger(m.n)) c.sala.acks.set(c.id, m.n);
      try {
        c.sala.mundo.entrada?.(c.info, dados);
      } catch (e) {
        registo?.(`erro no mundo (entrada): ${e.message}`);
      }
    } else if (!rpc && (m.t === "rpc" || m.t === "partilhar"))
      return responder(c, { t: "erro", m: "rpc desligado neste servidor" });
    else if (m.t === "rpc") {
      const saida = { t: "rpc", n: String(m.n ?? "").slice(0, 64), d: m.d ?? null, de: c.id };
      if (m.para === null || m.para === undefined) difundir(c.sala, saida, c);
      else c.sala.jogadores.get(m.para)?.ws.enviar(JSON.stringify(saida));
    } else if (m.t === "partilhar") {
      const k = String(m.k ?? "").slice(0, 128);
      const v = m.v ?? null;
      const p = c.sala.partilhado;
      if (v === null) p.delete(k);
      else if (p.has(k) || p.size < MAX_CHAVES) p.set(k, v);
      else return responder(c, { t: "erro", m: "estado da sala cheio" });
      // também volta para quem enviou: assim todos acabam com o mesmo valor
      difundir(c.sala, { t: "partilhar", k, v, de: c.id });
    }
  }

  const http =
    dado ??
    createServer((pedido, resposta) => {
      resposta.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      resposta.end(
        `Servidor de salas do GameEngine: ${salas.size} salas, ${clientes.size} ligações.\n`,
      );
    });
  http.on("upgrade", (pedido, socket) => {
    const chave = pedido.headers["sec-websocket-key"];
    if (
      !chave ||
      String(pedido.headers.upgrade).toLowerCase() !== "websocket" ||
      clientes.size >= MAX_LIGACOES
    )
      return socket.destroy();
    const aceitar = createHash("sha1")
      .update(chave + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")
      .digest("base64");
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${aceitar}\r\n\r\n`,
    );
    socket.setNoDelay(true);
    const c = { id: proximoId++, sala: null, info: null, janela: 0, contagem: 0, ws: null };
    c.ws = ligacaoWs(
      socket,
      (t) => tratar(c, t),
      () => {
        clientes.delete(c);
        sairDaSala(c);
      },
    );
    clientes.add(c);
  });

  // servidor com autoridade: o tempo passa aqui e todos recebem o mesmo estado
  let relogio = null;
  if (mundo) {
    const dt = 1 / taxa;
    relogio = setInterval(() => {
      for (const sala of salas.values()) {
        try {
          sala.mundo.passo?.(dt);
          sala.tick++;
          difundir(sala, {
            t: "estado",
            k: sala.tick,
            a: Object.fromEntries(sala.acks),
            d: sala.mundo.estado(),
          });
        } catch (e) {
          registo?.(`erro no mundo (${sala.nome}): ${e.message}`);
        }
      }
    }, 1000 / taxa);
    relogio.unref();
  }

  const batimento = setInterval(() => {
    for (const c of clientes) {
      if (!c.ws.vivo) {
        c.ws.fechar(1001, "sem resposta");
        continue;
      }
      c.ws.vivo = false;
      c.ws.ping();
    }
  }, 15000);
  batimento.unref();

  return new Promise((resolver, rejeitar) => {
    http.once("error", rejeitar);
    const pronto = () =>
      resolver({
        porta: http.address().port,
        salas,
        clientes,
        /** Corta todas as ligações (para testar a religação). */
        cortar() {
          for (const c of [...clientes]) c.ws.fechar(1001, "a reiniciar");
        },
        parar() {
          clearInterval(batimento);
          clearInterval(relogio);
          this.cortar();
          http.closeAllConnections?.();
          return new Promise((r) => http.close(() => r()));
        },
      });
    if (dado?.listening) pronto();
    else http.listen(porta, host, pronto);
  });
}
