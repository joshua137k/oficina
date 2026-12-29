/* AppBuilder bridge — injetado automaticamente antes do app.js.
 * Mesma API no browser, Windows, Linux e Android.
 * No browser usa Web APIs; nas shells encaminha para código nativo. */
(function () {
  if (window.AppBridge) return;

  const nativeAndroid = () => window.NativeAndroid;
  const nativeDesktop = () => window.NativeDesktop;

  function platform() {
    if (window.__NATIVE_PLATFORM__) return window.__NATIVE_PLATFORM__;
    if (window.NativeAndroid) return "android";
    if (window.NativeDesktop) return "desktop";
    return "browser";
  }

  // string | ArrayBuffer | TypedArray | Blob  ->  base64
  async function toBase64(content) {
    let bytes;
    if (typeof content === "string") bytes = new TextEncoder().encode(content);
    else if (content instanceof Blob) bytes = new Uint8Array(await content.arrayBuffer());
    else if (Object.prototype.toString.call(content) === "[object ArrayBuffer]") bytes = new Uint8Array(content);
    else if (ArrayBuffer.isView(content)) bytes = new Uint8Array(content.buffer, content.byteOffset, content.byteLength);
    else bytes = new TextEncoder().encode(String(content));
    let bin = "";
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
    }
    return btoa(bin);
  }

  const SKEY = "__ab_sched";
  const timers = {};
  function armFallback(id) {
    const all = JSON.parse(localStorage.getItem(SKEY) || "{}");
    const s = all[id];
    if (!s) return;
    clearTimeout(timers[id]);
    const delay = Math.max(0, s.at - Date.now());
    timers[id] = setTimeout(() => {
      window.AppBridge.notify(s.title, s.body, s.options);
      if (s.repeat > 0) { s.at += s.repeat; all[id] = s; } else delete all[id];
      localStorage.setItem(SKEY, JSON.stringify(all));
      armFallback(id);
    }, Math.min(delay, 2 ** 31 - 1));
  }
  // re-arma o que ficou guardado (só fora do Android)
  setTimeout(() => {
    if (window.NativeAndroid) return;
    try { Object.keys(JSON.parse(localStorage.getItem(SKEY) || "{}")).forEach(armFallback); } catch (e) {}
  }, 0);

  const handlers = {};
  const modules = {};
  const pending = [];
  // Chamadas nativas assíncronas (fetch, pickFile). Android: o shell responde com um evento "__result".
  // Windows/Linux: a função ligada devolve uma Promise.
  const calls = {};
  let callSeq = 0;
  function settle(id, json) {
    const c = calls[id];
    if (!c) return;
    delete calls[id];
    if (c.cleanup) c.cleanup();
    let r = json;
    try { if (typeof json === "string") r = JSON.parse(json); } catch (err) { return c.reject(err); }
    if (r && r.error) c.reject(new Error(r.error)); else c.resolve(r);
  }
  window.__abSettle = settle;
  window.__abProgress = (id, loaded, total) => {
    const c = calls[id];
    if (c && c.onProgress) { try { c.onProgress(loaded, total); } catch (err) { console.error(err); } }
  };
  function nativeAsync(name, payload, signal, onProgress) {
    const n = nativeAndroid() || nativeDesktop();
    const id = "c" + (++callSeq) + "_" + Math.random().toString(36).slice(2, 8);
    payload.id = id;
    return new Promise((resolve, reject) => {
      if (!n || typeof n[name] !== "function") return reject(new Error("AppBridge." + name + ": esta app foi compilada com uma versão antiga do AppBuilder. Compile-a de novo."));
      if (signal && signal.aborted) return reject(new DOMException("Aborted", "AbortError"));
      calls[id] = { resolve, reject, onProgress };
      if (signal) {
        const onAbort = () => {
          if (!calls[id]) return;
          delete calls[id];
          try { if (n.cancel) n.cancel(id); } catch (e) {}
          reject(new DOMException("Aborted", "AbortError"));
        };
        signal.addEventListener("abort", onAbort, { once: true });
        calls[id].cleanup = () => signal.removeEventListener("abort", onAbort);
      }
      try {
        // O resultado chega por "__result" (Android) ou por window.__abSettle (Windows/Linux); aqui só apanhamos falhas.
        const ret = n[name](id, JSON.stringify(payload));
        if (ret && typeof ret.then === "function") ret.then(null, (err) => settle(id, { error: String(err && err.message || err) }));
      } catch (err) { settle(id, { error: String(err && err.message || err) }); }
    });
  }
  // Chamadas síncronas (Android) ou com Promise (Windows/Linux): fs e secureStore.
  async function nativeSync(name, ...args) {
    const n = nativeAndroid() || nativeDesktop();
    if (!n || typeof n[name] !== "function") throw new Error("AppBridge." + name + ": esta app foi compilada com uma versão antiga do AppBuilder. Compile-a de novo.");
    const r = JSON.parse(await n[name](...args.map((a) => String(a == null ? "" : a))));
    if (r && r.error) throw new Error(r.error);
    return r;
  }
  function fromBase64(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  const hasNative = (fn) => { const n = nativeAndroid() || nativeDesktop(); return !!(n && typeof n[fn] === "function"); };

  function deliver(e) {
    if (e.type === "__result") return settle(e.id, e.result);
    if (e.type === "__progress") return window.__abProgress(e.id, e.loaded, e.total);
    if (e.type === "__ws") return window.__abWs(e.id, e);
    if (e.type === "__net") return window.__abNet(e.id, e);
    if (e.type === "__ble") return window.__abBle(e.id, e);
    const hs = handlers[e.type];
    if (hs && hs.length) hs.forEach((cb) => { try { cb(e); } catch (err) { console.error(err); } });
    else pending.push(e);
  }
  window.__abEvent = deliver; // Windows/Linux: toques em notificações
  // o shell Android chama window.__abDrain() quando chegam eventos novos
  window.__abDrain = () => {
    if (!window.NativeAndroid || !window.NativeAndroid.takeEvents) return;
    let events = [];
    try { events = JSON.parse(window.NativeAndroid.takeEvents()); } catch (err) { console.error(err); }
    // um evento com erro não pode levar os seguintes atrás: já saíram da fila nativa
    events.forEach((e) => { try { deliver(e); } catch (err) { console.error(err); } });
  };
  window.__abDrain();

  // Barra de título própria ("titlebar": "custom" no app.json; só Windows e Linux). No resto tudo devolve false.
  const customBar = () => window.__NATIVE_TITLEBAR__ === "custom" && hasNative("sys");
  function windowOp(op) {
    if (!customBar()) return false;
    nativeSync("sys", "window", op).catch((e) => console.error(e));
    return true;
  }
  const WINDOW = {
    get custom() { return customBar(); },
    drag: () => windowOp("drag"),
    minimize: () => windowOp("minimize"),
    maximize: () => windowOp("maximize"),
    close: () => windowOp("close"),
  };
  // [data-app-drag] arrasta a janela e dois cliques maximizam. O arrasto só começa quando o rato se mexe,
  // senão o ciclo do sistema "engolia" o segundo clique.
  const inDragRegion = (t) => !!(t && t.closest && t.closest("[data-app-drag]") && !t.closest("button, input, textarea, select, a"));
  document.addEventListener("mousedown", (e) => {
    if (e.button !== 0 || !customBar() || !inDragRegion(e.target)) return;
    e.preventDefault(); // não selecionar o texto da barra
    const x = e.screenX, y = e.screenY;
    const stop = () => {
      document.removeEventListener("mousemove", move, true);
      document.removeEventListener("mouseup", stop, true);
    };
    const move = (m) => {
      if (!(m.buttons & 1)) return stop();
      if (Math.abs(m.screenX - x) + Math.abs(m.screenY - y) < 4) return;
      stop();
      WINDOW.drag();
    };
    document.addEventListener("mousemove", move, true);
    document.addEventListener("mouseup", stop, true);
  });
  document.addEventListener("dblclick", (e) => { if (e.button === 0 && inDragRegion(e.target)) WINDOW.maximize(); });

  // Ecrã ligado: nas apps nativas é uma opção da janela; no browser usa a Screen Wake Lock API (e volta a pedi-la ao regressar ao separador).
  let wakeWanted = false, wakeSentinel = null;
  async function webWake() {
    if (!wakeWanted || wakeSentinel || !navigator.wakeLock || document.visibilityState !== "visible") return;
    try {
      wakeSentinel = await navigator.wakeLock.request("screen");
      wakeSentinel.addEventListener("release", () => { wakeSentinel = null; });
    } catch (e) { wakeSentinel = null; }
  }
  document.addEventListener("visibilitychange", () => { if (wakeWanted && !hasNative("sys")) webWake(); });
  const asciiHeaders = (h, who) => {
    const out = [];
    if (h) new Headers(h).forEach((v, k) => {
      if (/[^	 -~]/.test(v)) throw new TypeError("AppBridge." + who + ": o cabeçalho " + k + " só pode ter caracteres ASCII");
      out.push([k, v]);
    });
    return out;
  };

  // ficheiros para partilhar: caminhos de AppBridge.fs, File ou Blob. Só o Android tem folha de partilha de ficheiros.
  let shareSeq = 0;
  async function shareFiles(data) {
    const AB = window.AppBridge;
    const items = [].concat(data.files);
    if (nativeAndroid()) {
      try { await AB.fs.remove("__share"); } catch (e) {}
      const paths = [];
      for (const f of items) {
        if (typeof f === "string") paths.push(f);
        else {
          const name = String(f.name || "ficheiro").replace(/[^\w.\- ]+/g, "_").replace(/^\.+/, "_");
          const p = "__share/" + (++shareSeq) + "/" + name;
          await AB.fs.write(p, f);
          paths.push(p);
        }
      }
      const r = JSON.parse(await nativeAndroid().share(JSON.stringify({ title: data.title, text: data.text, url: data.url, files: paths })) || "{}");
      if (r && r.error) throw new Error(r.error);
      return "partilhado";
    }
    const files = [];
    for (const f of items) {
      if (typeof f !== "string") files.push(f);
      else { const b = await AB.fs.read(f, "blob"); if (!b) throw new Error("AppBridge.share: o ficheiro " + f + " não existe"); files.push(new File([b], f.split("/").pop())); }
    }
    if (navigator.canShare && navigator.canShare({ files })) return navigator.share({ title: data.title, text: data.text, files });
    throw new Error("AppBridge.share: partilhar ficheiros só funciona no Android. Usa AppBridge.saveFileAs ou AppBridge.openFile.");
  }
  const BLOCKED_OPEN = /\.(exe|msi|bat|cmd|com|scr|ps1|vbs|vbe|js|jse|wsf|hta|jar|lnk|reg|dll|sh|run|appimage|desktop|apk)$/i;

  // WebSocket nativo: mesma API do WebSocket do browser (+ cabeçalhos). Os eventos chegam por window.__abWs.
  const wsMap = {};
  window.__abWs = (id, e) => { const w = wsMap[id]; if (w) w._native(e); };
  class ABWebSocket extends EventTarget {
    constructor(url, protocols, opts) {
      const u = new URL(String(url), location.href);
      if (!hasNative("wsOpen") || !/^wss?:$/.test(u.protocol)) return new window.WebSocket(url, protocols);   // browser, ou esquema que o nativo não trata
      super();
      opts = opts || {};
      this.url = u.href;
      this.readyState = 0;
      this.protocol = "";
      this.extensions = "";
      this.bufferedAmount = 0;
      this.binaryType = "blob";
      this.onopen = this.onmessage = this.onerror = this.onclose = null;
      this._id = "w" + (++callSeq) + "_" + Math.random().toString(36).slice(2, 8);
      this._queue = Promise.resolve();
      const protos = protocols === undefined ? [] : [].concat(protocols).map(String);
      const headers = asciiHeaders(opts.headers, "WebSocket");
      wsMap[this._id] = this;
      const n = nativeAndroid() || nativeDesktop();
      try {
        const ret = n.wsOpen(this._id, JSON.stringify({ url: u.href, protocols: protos, headers }));
        if (ret && ret.then) ret.then(null, (err) => this._native({ kind: "error", message: String(err && err.message || err) }));
      } catch (err) { setTimeout(() => this._native({ kind: "error", message: String(err && err.message || err) }), 0); }
    }
    _fire(type, ev) {
      this.dispatchEvent(ev);
      const h = this["on" + type];
      if (typeof h === "function") { try { h.call(this, ev); } catch (err) { console.error(err); } }
    }
    _native(e) {
      if (e.kind === "open") {
        this.readyState = 1; this.protocol = e.protocol || "";
        this._fire("open", new Event("open"));
      } else if (e.kind === "message") {
        let data = e.data;
        if (e.binary) { const b = fromBase64(data); data = this.binaryType === "arraybuffer" ? b.buffer : new Blob([b]); }
        this._fire("message", new MessageEvent("message", { data }));
      } else if (e.kind === "error") {
        this._fire("error", new Event("error"));
      } else if (e.kind === "close") {
        if (this.readyState === 3) return;
        this.readyState = 3;
        delete wsMap[this._id];
        this._fire("close", new CloseEvent("close", { code: e.code || 1006, reason: e.reason || "", wasClean: !!e.clean }));
      }
    }
    send(data) {
      if (this.readyState === 0) throw new DOMException("ainda a ligar", "InvalidStateError");
      if (this.readyState !== 1) return;
      const n = nativeAndroid() || nativeDesktop();
      this._queue = this._queue.then(async () => {
        const msg = typeof data === "string" ? { data } : { data: await toBase64(data), binary: true };
        const ret = n.wsSend(this._id, JSON.stringify(msg));
        if (ret && ret.then) await ret;
      }).catch((err) => this._native({ kind: "error", message: String(err && err.message || err) }));
    }
    close(code, reason) {
      if (this.readyState >= 2) return;
      this.readyState = 2;
      const n = nativeAndroid() || nativeDesktop();
      try { n.wsClose(this._id, JSON.stringify({ code: code === undefined ? 1000 : code, reason: reason || "" })); } catch (err) {}
    }
  }
  ABWebSocket.CONNECTING = 0; ABWebSocket.OPEN = 1; ABWebSocket.CLOSING = 2; ABWebSocket.CLOSED = 3;

  // ───────────────────────── Rede: TCP, UDP e servidor HTTP nativos ─────────────────────────
  // Os eventos chegam por window.__abNet(id, evento). Uma ligação, um servidor ou um socket UDP = um objeto com id.
  const netMap = {};
  let netSeq = 0;
  window.__abNet = (id, e) => { const o = netMap[id]; if (o) o._native(e); };
  const netNative = () => {
    if (!hasNative("netOpen")) throw new Error("AppBridge.net só funciona nas apps compiladas (Android, Windows, Linux) com o AppBuilder mais recente");
    return nativeAndroid() || nativeDesktop();
  };
  async function netCall(fn, id, obj) {
    const r = await netNative()[fn](id, JSON.stringify(obj || {}));
    if (r) { try { const o = JSON.parse(r); if (o && o.error) throw new Error(o.error); } catch (err) { if (err instanceof SyntaxError) return; throw err; } }
  }
  const netPort = (p, who) => {
    p = Number(p);
    if (!Number.isInteger(p) || p < 0 || p > 65535) throw new TypeError("AppBridge.net." + who + ": a porta tem de estar entre 0 e 65535");
    return p;
  };

  class ABNetObj extends EventTarget {
    constructor(id) {
      super();
      this._id = id || "n" + (++netSeq) + "_" + Math.random().toString(36).slice(2, 8);
      this.closed = false;
      this._queue = Promise.resolve();
      this._ready = null;
      netMap[this._id] = this;
    }
    _fire(type, props) {
      const ev = new Event(type);
      if (props) Object.assign(ev, props);
      if (props && props.data instanceof Uint8Array) {
        const u = props.data;
        Object.defineProperty(ev, "text", { get() { return new TextDecoder().decode(u); } });
      }
      this.dispatchEvent(ev);
      const h = this["on" + type];
      if (typeof h === "function") { try { h.call(this, ev); } catch (err) { console.error(err); } }
      return ev;
    }
    _open(obj) {
      return new Promise((resolve, reject) => {
        this._ready = { resolve, reject };
        let ret;
        try { ret = netNative().netOpen(this._id, JSON.stringify(obj)); } catch (err) { this._fail(err); return; }
        if (ret && ret.then) ret.then(null, (err) => this._fail(err));
      });
    }
    _fail(err) {
      if (this._ready) { const r = this._ready; this._ready = null; delete netMap[this._id]; this.closed = true; r.reject(err instanceof Error ? err : new Error(String(err))); }
      else this._fire("error", { error: err, message: String(err && err.message || err) });
    }
    _native(e) {
      if (e.kind === "ready") {
        this.localAddress = e.localAddress || ""; this.localPort = e.localPort || 0;
        this.remoteAddress = e.remoteAddress || ""; this.remotePort = e.remotePort || 0;
        if (this._ready) { const r = this._ready; this._ready = null; r.resolve(this); }
      } else if (e.kind === "error") {
        this._fail(new Error(e.message || "erro de rede"));
      } else if (e.kind === "close") {
        if (this._ready) this._fail(new Error(e.message || "a ligação foi fechada"));
        if (this.closed) return;
        this.closed = true;
        delete netMap[this._id];
        this._fire("close", {});
      } else this._handle(e);
    }
    _handle() {}
    _send(obj) {
      if (this.closed) return Promise.reject(new Error("AppBridge.net: o socket está fechado"));
      const p = this._queue.then(() => netCall("netSend", this._id, obj));
      this._queue = p.catch(() => {});
      return p;
    }
    close() {
      if (this.closed || this._closing) return;
      this._closing = true;
      try { const r = netNative().netClose(this._id, "{}"); if (r && r.then) r.then(null, () => {}); } catch (err) {}
    }
  }

  // Sockets que recebem dados (TCP e UDP). O "ready" e os primeiros "data" podem chegar no mesmo lote, antes de o
  // await de connect()/open() continuar. Por isso close/error esperam um ciclo depois do "ready", e os dados ficam
  // guardados até haver um ouvinte de "message" (onmessage ou addEventListener), mesmo que só apareça mais tarde.
  const NET_INBOX_MAX = 16 * 1024 * 1024; // sem ouvinte guarda no máximo isto (saem os dados mais antigos)
  class ABStream extends ABNetObj {
    constructor(id) {
      super(id);
      this._onmessage = null;
      this._listened = false;
      this._inbox = [];
      this._inboxBytes = 0;
      this._held = null;
      this._flushing = false;
    }
    get onmessage() { return this._onmessage; }
    set onmessage(fn) { this._onmessage = typeof fn === "function" ? fn : null; this._flushSoon(); }
    addEventListener(type, fn, opts) {
      super.addEventListener(type, fn, opts);
      if (type === "message" && fn) { this._listened = true; this._flushSoon(); }
    }
    _heard() { return this._listened || !!this._onmessage; }
    _message(props) {
      if (this._heard() && !this._inbox.length) return this._fire("message", props);
      this._inbox.push(props);
      this._inboxBytes += props.data.length;
      while (this._inboxBytes > NET_INBOX_MAX && this._inbox.length > 1) this._inboxBytes -= this._inbox.shift().data.length;
      this._flushSoon();
    }
    // Um por microtarefa: quem espera só a primeira mensagem ainda vai a tempo de ouvir as seguintes.
    _flushSoon() {
      if (this._flushing || !this._inbox.length || !this._heard()) return;
      this._flushing = true;
      queueMicrotask(() => {
        this._flushing = false;
        if (!this._inbox.length || !this._heard()) return;
        const props = this._inbox.shift();
        this._inboxBytes -= props.data.length;
        this._fire("message", props);
        this._flushSoon();
      });
    }
    _native(e) {
      if (this._held) return void this._held.push(e);
      const opening = e.kind === "ready" && !!this._ready;
      super._native(e);
      if (!opening) return;
      this._held = [];
      setTimeout(() => {
        const held = this._held;
        this._held = null;
        held.forEach((x) => super._native(x));
      }, 0);
    }
  }

  // Ligação TCP (cliente, ou uma ligação aceite por um servidor). Eventos: message (e.data Uint8Array, e.text), close, error.
  class ABSocket extends ABStream {
    send(data) { return (async () => this._send({ data: await toBase64(data) }))(); }
    _handle(e) { if (e.kind === "data") this._message({ data: fromBase64(e.data) }); }
  }

  class ABTcpServer extends ABNetObj {
    _handle(e) {
      if (e.kind !== "connection") return;
      const s = new ABSocket(e.conn);
      s.localAddress = this.localAddress; s.localPort = this.localPort;
      s.remoteAddress = e.remoteAddress || ""; s.remotePort = e.remotePort || 0;
      this._fire("connection", { socket: s });
    }
  }

  // Socket UDP. send(host, porta, dados). Evento message: e.data, e.text, e.address, e.port.
  class ABUdp extends ABStream {
    send(host, port, data) { return (async () => this._send({ host: String(host), port: netPort(port, "udp.send"), data: await toBase64(data) }))(); }
    _handle(e) { if (e.kind === "message") this._message({ data: fromBase64(e.data), address: e.address, port: e.port }); }
  }

  async function httpReply(res) {
    if (res === undefined || res === null) return { status: 204, headers: [], data: "" };
    let status = 200, headers = {}, body = res;
    if (typeof Response !== "undefined" && res instanceof Response) {
      status = res.status; res.headers.forEach((v, k) => { headers[k] = v; }); body = await res.arrayBuffer();
    } else if (typeof res === "object" && !(res instanceof Blob) && !ArrayBuffer.isView(res) && !(res instanceof ArrayBuffer) && ("status" in res || "body" in res || "headers" in res)) {
      status = res.status || 200; headers = res.headers || {}; body = res.body;
    }
    let ct = "";
    if (body === undefined || body === null) body = "";
    else if (typeof body === "string") ct = "text/plain; charset=utf-8";
    else if (body instanceof Blob) ct = body.type || "application/octet-stream";
    else if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) ct = "application/octet-stream";
    else { body = JSON.stringify(body); ct = "application/json; charset=utf-8"; }
    const hs = [];
    let hasCT = false;
    for (const [k, v] of Object.entries(headers)) {
      if (/[\r\n]/.test(k + v)) throw new TypeError("AppBridge.net.http: cabeçalho inválido");
      hs.push([k, String(v)]);
      if (k.toLowerCase() === "content-type") hasCT = true;
    }
    if (!hasCT && ct) hs.push(["content-type", ct]);
    return { status: Number(status), headers: hs, data: await toBase64(body) };
  }

  class ABHttpServer extends ABNetObj {
    constructor(handler) { super(); this._handler = handler; }
    _handle(e) { if (e.kind === "request") this._request(e); }
    async _request(e) {
      const body = e.data ? fromBase64(e.data) : new Uint8Array(0);
      const headers = {};
      for (const [k, v] of e.headers || []) { const l = k.toLowerCase(); headers[l] = headers[l] ? headers[l] + ", " + v : v; }
      const u = new URL(e.path, "http://localhost");
      const req = {
        method: e.method, path: u.pathname, search: u.search, query: Object.fromEntries(u.searchParams), headers, body,
        remoteAddress: e.remoteAddress || "",
        text: () => new TextDecoder().decode(body),
        json: () => JSON.parse(new TextDecoder().decode(body)),
      };
      let out;
      try { out = await httpReply(await this._handler(req)); }
      catch (err) { out = await httpReply({ status: 500, body: "Erro no servidor: " + String(err && err.message || err) }); }
      try { await netCall("netSend", e.req, out); } catch (err) { console.error(err); }
    }
  }

  const NET = {
    tcp: {
      /** Liga a um servidor TCP. opts: { tls: false, timeout: 15000 }. */
      async connect(host, port, opts = {}) {
        const s = new ABSocket();
        await s._open({ kind: "tcp", host: String(host), port: netPort(port, "tcp.connect"), tls: !!opts.tls, timeout: opts.timeout || 15000 });
        return s;
      },
      /** Abre um servidor TCP. opts: { lan: false } (true = aceita ligações de outros aparelhos). onConnection(socket). port 0 = porta livre. */
      async listen(port, opts, onConnection) {
        if (typeof opts === "function") { onConnection = opts; opts = {}; }
        const srv = new ABTcpServer();
        if (typeof onConnection === "function") srv.onconnection = (ev) => onConnection(ev.socket);
        await srv._open({ kind: "tcpListen", port: netPort(port, "tcp.listen"), lan: !!(opts && opts.lan) });
        return srv;
      },
    },
    udp: {
      /** Abre um socket UDP. opts: { port: 0, lan: true, broadcast: false }. lan:false = só deste aparelho. */
      async open(opts = {}) {
        const u = new ABUdp();
        await u._open({ kind: "udp", port: netPort(opts.port || 0, "udp.open"), lan: opts.lan !== false, broadcast: !!opts.broadcast });
        return u;
      },
    },
    http: {
      /** Servidor HTTP. handler(req) devolve string, objeto (JSON), bytes ou { status, headers, body }. opts: { lan: false }. */
      async listen(port, handler, opts = {}) {
        if (typeof handler !== "function") throw new TypeError("AppBridge.net.http.listen: o 2.º argumento é a função que responde aos pedidos");
        const srv = new ABHttpServer(handler);
        await srv._open({ kind: "http", port: netPort(port, "http.listen"), lan: !!opts.lan });
        return srv;
      },
    },
    /** Endereços IPv4 deste aparelho na rede (para dizer a outros aparelhos onde ligar). */
    async info() {
      netNative();
      const r = await nativeSync("sys", "netinfo", "");
      return { ips: r.ips || [] };
    },
  };

  // ───────────────────────── Bluetooth Low Energy (só Android; papel «central») ─────────────────────────
  const bleMap = {};
  let bleSeq = 0;
  window.__abBle = (id, e) => { const o = bleMap[id]; if (o) o._native(e); };
  const bleUuid = (u) => {
    const x = String(u).toLowerCase();
    if (/^[0-9a-f]{4}$/.test(x)) return "0000" + x + "-0000-1000-8000-00805f9b34fb";
    if (/^[0-9a-f]{8}$/.test(x)) return x + "-0000-1000-8000-00805f9b34fb";
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x)) return x;
    throw new TypeError("UUID Bluetooth inválido: " + u + " (usa 4, 8 ou 32 dígitos hexadecimais com hífenes)");
  };
  const bleCall = (op, payload, signal) => {
    if (!hasNative("ble")) return Promise.reject(new Error("AppBridge.ble só funciona nas apps Android compiladas com o AppBuilder mais recente (e com \"bluetooth\" em permissions no app.json)"));
    return nativeAsync("ble", Object.assign({ op }, payload), signal);
  };

  class BleDevice extends EventTarget {
    constructor(did) {
      super();
      this._did = did;
      this.connected = true;
      this.id = ""; this.name = ""; this.mtu = 23;
      this._subs = {};
      this.ondisconnect = null;
    }
    _native(e) {
      if (e.kind === "notify") {
        const set = this._subs[e.service + "|" + e.char];
        if (set) { const data = fromBase64(e.data); set.forEach((cb) => { try { cb(data); } catch (err) { console.error(err); } }); }
      } else if (e.kind === "disconnected") {
        if (!this.connected) return;
        this.connected = false;
        delete bleMap[this._did];
        const ev = new Event("disconnect"); ev.message = e.message || "";
        this.dispatchEvent(ev);
        if (typeof this.ondisconnect === "function") { try { this.ondisconnect(ev); } catch (err) { console.error(err); } }
      }
    }
    /** Serviços e características: [{ uuid, primary, characteristics: [{ uuid, properties: ["read","write","notify",...] }] }] */
    async services() { return (await bleCall("services", { did: this._did })).services; }
    /** Lê uma característica. Devolve Uint8Array. */
    async read(service, char) { return fromBase64((await bleCall("read", { did: this._did, service: bleUuid(service), char: bleUuid(char) })).data); }
    /** Escreve bytes (texto, Uint8Array, ArrayBuffer ou Blob). { response: false } = sem resposta (mais rápido). Máx. MTU-3 bytes por escrita. */
    async write(service, char, data, opts = {}) {
      await bleCall("write", { did: this._did, service: bleUuid(service), char: bleUuid(char), data: await toBase64(data), response: opts.response !== false });
    }
    /** Recebe notificações: cb(Uint8Array). Devolve uma função async que cancela a subscrição. */
    async subscribe(service, char, cb) {
      const s = bleUuid(service), c = bleUuid(char), key = s + "|" + c;
      let set = this._subs[key];
      if (!set) {
        await bleCall("subscribe", { did: this._did, service: s, char: c });
        set = this._subs[key] = new Set();
      }
      set.add(cb);
      return async () => {
        const cur = this._subs[key];
        if (!cur || !cur.delete(cb) || cur.size) return;
        delete this._subs[key];
        if (this.connected) { try { await bleCall("unsubscribe", { did: this._did, service: s, char: c }); } catch (err) {} }
      };
    }
    /** Força do sinal (dBm). */
    async rssi() { return (await bleCall("rssi", { did: this._did })).rssi; }
    async disconnect() {
      if (!this.connected) return;
      try { await bleCall("disconnect", { did: this._did }); } catch (err) {}
      this._native({ kind: "disconnected", message: "" });
    }
  }

  const BLE = {
    /** { supported, enabled, declared }: o aparelho tem BLE, está ligado, a app declarou "bluetooth" em permissions. */
    async isAvailable() {
      if (!hasNative("ble")) return { supported: false, enabled: false, declared: false, reason: "AppBridge.ble só funciona no Android" };
      return bleCall("state", {});
    },
    /**
     * Procura aparelhos durante opts.duration ms (500 a 60000, defeito 5000). Devolve [{ id, name, rssi, services, connectable, manufacturerData }]
     * por força de sinal. opts: { services: ["180f"], name: "parte do nome", onDevice(d), signal }.
     * Tem de ser chamado a partir de um toque. O Android pede a permissão na 1.ª vez.
     */
    async scan(opts = {}) {
      const sid = "s" + (++bleSeq) + "_" + Math.random().toString(36).slice(2, 8);
      const services = [].concat(opts.services || []).map(bleUuid);
      const listener = { _native: (e) => { if (e.kind === "device" && typeof opts.onDevice === "function") { try { opts.onDevice(e.device); } catch (err) { console.error(err); } } } };
      bleMap[sid] = listener;
      const onAbort = () => { bleCall("scanStop", { sid }).catch(() => {}); };
      if (opts.signal) opts.signal.addEventListener("abort", onAbort, { once: true });
      try {
        return (await bleCall("scan", { sid, services, name: opts.name || "", duration: opts.duration || 5000 })).devices;
      } finally {
        delete bleMap[sid];
        if (opts.signal) opts.signal.removeEventListener("abort", onAbort);
      }
    },
    /** Liga ao aparelho (id = endereço de scan()). opts: { timeout: 15000 }. Descobre os serviços e devolve um BleDevice. */
    async connect(id, opts = {}) {
      const did = "d" + (++bleSeq) + "_" + Math.random().toString(36).slice(2, 8);
      const dev = new BleDevice(did);
      bleMap[did] = dev;
      try {
        const r = await bleCall("connect", { did, address: String(id), timeout: opts.timeout || 15000 });
        dev.id = r.id; dev.name = r.name || ""; dev.mtu = r.mtu || 23;
        return dev;
      } catch (err) { delete bleMap[did]; throw err; }
    },
    /** "180f" -> "0000180f-0000-1000-8000-00805f9b34fb" */
    uuid: bleUuid,
  };

  // ───────────────────────── Módulos nativos (só Windows e Linux) ─────────────────────────
  // Um módulo é um executável embutido na app (pasta nativo/ do projeto) que corre como processo filho e fala por
  // stdin/stdout, um objeto JSON por linha. Não abre portas. Os resultados e eventos chegam por window.__abNative.
  const natPending = {};   // id da chamada -> { resolve, reject, cleanup }
  const natByInst = {};    // id da página -> módulo
  const natMods = {};      // nome -> módulo que corre
  const natOpening = {};   // nome -> Promise do módulo
  let natSeq = 0;
  const natId = (p) => p + (++natSeq) + "_" + Math.random().toString(36).slice(2, 8);
  const NAT_EVENT_BUFFER = 256;
  function natErr(o) {
    const e = new Error(String((o && o.message) || o || "erro do módulo nativo"));
    if (o && typeof o === "object") for (const k of Object.keys(o)) if (k !== "message" && k !== "name" && k !== "stack") e[k] = o[k];
    return e;
  }
  function natFail(id, err) {
    const c = natPending[id];
    if (!c) return;
    delete natPending[id];
    c.cleanup();
    c.reject(err instanceof Error || err instanceof DOMException ? err : new Error(String(err && err.message || err)));
  }
  window.__abNative = (inst, items) => {
    for (const it of items) {
      if (it.k === "r") {
        const c = natPending[it.id];
        if (!c) continue;
        delete natPending[it.id];
        c.cleanup();
        if (it.error) c.reject(natErr(it.error)); else c.resolve(it.result);
      } else {
        const m = natByInst[inst];
        if (m) m._item(it);
      }
    }
  };
  function natInvoke(fn, payload, opts = {}) {
    const n = nativeDesktop();
    const id = natId("k");
    payload.key = window.__abNativeKey;
    return new Promise((resolve, reject) => {
      if (opts.signal && opts.signal.aborted) return reject(new DOMException("Aborted", "AbortError"));
      let timer = null, onAbort = null;
      const cleanup = () => {
        if (timer) clearTimeout(timer);
        if (onAbort) opts.signal.removeEventListener("abort", onAbort);
      };
      const cancel = (err) => {
        if (!natPending[id]) return;
        delete natPending[id];
        cleanup();
        try { n.nativeCancel(id, JSON.stringify({ key: payload.key, inst: payload.inst })); } catch (e) {}
        reject(err);
      };
      natPending[id] = { resolve, reject, cleanup };
      if (opts.signal) {
        onAbort = () => cancel(new DOMException("Aborted", "AbortError"));
        opts.signal.addEventListener("abort", onAbort, { once: true });
      }
      if (opts.timeout > 0) {
        timer = setTimeout(() => cancel(Object.assign(new Error("AppBridge.native: «" + payload.method + "» demorou mais de " + opts.timeout + " ms"), { code: "timeout" })), opts.timeout);
      }
      let ret;
      try { ret = n[fn](id, JSON.stringify(payload)); } catch (err) { return natFail(id, err); }
      // Resposta síncrona só em caso de erro: {"error": "..."}; o resultado chega por __abNative.
      Promise.resolve(ret).then((r) => {
        if (!r) return;
        let o = null;
        try { o = JSON.parse(r); } catch (e) { return; }
        if (o && o.error) natFail(id, new Error(o.error));
      }, (err) => natFail(id, err));
    });
  }

  class ABNativeModule {
    constructor(name, inst) {
      this.name = name;
      this._inst = inst;
      this.info = null;      // dados do evento "ready" (por ex. { protocol: 1 })
      this.closed = false;
      this._exited = false;
      this._exitInfo = null;
      this._on = {};
      this._buf = {};
      this._exit = [];
    }
    /** Chama um método do módulo. opts: { timeout (ms), signal (AbortSignal) }. Rejeita se o módulo devolver erro. */
    call(method, params, opts = {}) {
      if (this.closed) return Promise.reject(new Error("AppBridge.native: o módulo «" + this.name + "» já terminou"));
      return natInvoke("nativeCall", { inst: this._inst, method: String(method), params: params === undefined ? {} : params }, opts);
    }
    /** Ouve um evento do módulo; devolve a função que deixa de ouvir. Eventos que chegam antes do primeiro ouvinte ficam guardados (máx. 256). */
    on(event, fn) {
      if (typeof fn !== "function") throw new TypeError("AppBridge.native: on(evento, função)");
      (this._on[event] || (this._on[event] = [])).push(fn);
      const held = this._buf[event];
      if (held && held.length) {
        delete this._buf[event];
        queueMicrotask(() => held.forEach((d) => { try { fn(d); } catch (err) { console.error(err); } }));
      }
      return () => { const l = this._on[event]; if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } };
    }
    /** Chama fn({ code, message? }) quando o módulo termina (por stop(), por falha ou ao fechar a app). Não reinicia sozinho. */
    onExit(fn) {
      if (typeof fn !== "function") throw new TypeError("AppBridge.native: onExit(função)");
      if (this._exited) { const i = this._exitInfo; queueMicrotask(() => { try { fn(i); } catch (err) { console.error(err); } }); }
      else this._exit.push(fn);
      return () => { const i = this._exit.indexOf(fn); if (i >= 0) this._exit.splice(i, 1); };
    }
    /** Fecha o stdin do módulo e espera que saia (3 s; depois é terminado). */
    async stop() {
      if (this.closed) return;
      this.closed = true;
      await natInvoke("nativeStop", { inst: this._inst });
    }
    _item(it) {
      if (it.k === "e") {
        const hs = this._on[it.n];
        if (hs && hs.length) {
          hs.slice().forEach((cb) => { try { cb(it.d); } catch (err) { console.error(err); } });
        } else {
          const b = this._buf[it.n] || (this._buf[it.n] = []);
          b.push(it.d);
          if (b.length > NAT_EVENT_BUFFER) b.shift();
        }
      } else if (it.k === "x") {
        this.closed = true;
        this._exited = true;
        this._exitInfo = it.msg ? { code: it.code, message: it.msg } : { code: it.code };
        delete natByInst[this._inst];
        if (natMods[this.name] === this) { delete natMods[this.name]; delete natOpening[this.name]; }
        const hs = this._exit.splice(0);
        hs.forEach((cb) => { try { cb(this._exitInfo); } catch (err) { console.error(err); } });
      }
    }
  }

  function nativeModule(name) {
    if (!hasNative("nativeOpen")) {
      const p = platform();
      return Promise.reject(new Error(p === "android" ? "AppBridge.native: ainda não funciona no Android (só em Windows e Linux)"
        : p === "browser" ? "AppBridge.native: só funciona nas apps compiladas para Windows e Linux (não no browser)"
        : "AppBridge.native: esta app foi compilada com uma versão antiga do AppBuilder. Compile-a de novo."));
    }
    if (!window.__abNativeKey) return Promise.reject(new Error("AppBridge.native: só a página da própria app pode usar módulos nativos"));
    name = String(name);
    if (natMods[name] && natOpening[name]) return natOpening[name];
    const inst = natId("m");
    const mod = new ABNativeModule(name, inst);
    natByInst[inst] = mod;
    natMods[name] = mod;
    const forget = () => { delete natByInst[inst]; if (natMods[name] === mod) { delete natMods[name]; delete natOpening[name]; } };
    const p = natInvoke("nativeOpen", { name, inst }).then((info) => { mod.info = info; return mod; }, (err) => { forget(); throw err; });
    natOpening[name] = p;
    return p;
  }

  window.AppBridge = {
    isNative: () => platform() !== "browser",
    platform,

    /**
     * Janela com barra de título própria (app.json "titlebar": "custom"; Windows e Linux).
     *   <header data-app-drag> ... <button onclick="AppBridge.window.close()">×</button></header>
     *   AppBridge.window.custom;   // true quando a barra é da app (mostra os teus botões só assim)
     *   AppBridge.window.minimize(); .maximize() (alterna com restaurar); .close(); .drag() (num mousedown)
     * No Android, no browser e em apps antigas devolvem false, sem erro.
     */
    window: WINDOW,

    /**
     * Notificação nativa; no browser usa a Web Notification API.
     * options: { id, tag, data, actions: [{id, title}], icon, image, subtitle, priority, silent, ongoing,
     *            progress, color, smallIcon, channel }  (o que cada sistema mostra: README, "Notificações").
     * Tocar na notificação ou numa ação gera o evento "notification" (AppBridge.onNotification).
     */
    async notify(title, body = "", options = {}) {
      if (nativeAndroid()) {
        nativeAndroid().notify(String(title), String(body), JSON.stringify(options));
      } else if (nativeDesktop()) {
        await nativeDesktop().notify(String(title), String(body), JSON.stringify(options));
      } else if ("Notification" in window) {
        if (Notification.permission !== "granted") await Notification.requestPermission();
        if (Notification.permission === "granted") new Notification(title, { body, ...options });
      }
    },

    /**
     * Agenda uma notificação. when = Date | ms epoch | string de data.
     * opts.repeat = "hourly" | "daily" | "weekly" | ms.
     * Android: AlarmManager (funciona com a app fechada e após reboot).
     * Browser/Desktop: só enquanto a app estiver aberta.
     */
    schedule(id, title, body, when, opts = {}) {
      const at = when instanceof Date ? when.getTime() : typeof when === "number" ? when : Date.parse(when);
      if (!Number.isFinite(at)) throw new Error("data inválida");
      const R = { hourly: 3600e3, daily: 86400e3, weekly: 604800e3 };
      const repeat = typeof opts.repeat === "number" ? opts.repeat : R[opts.repeat] || 0;
      if (nativeAndroid()) {
        nativeAndroid().schedule(String(id), String(title), String(body), at, repeat, JSON.stringify(opts.options || {}));
        return;
      }
      const all = JSON.parse(localStorage.getItem(SKEY) || "{}");
      all[id] = { title, body, at, repeat, options: opts.options };
      localStorage.setItem(SKEY, JSON.stringify(all));
      armFallback(id);
    },

    cancelSchedule(id) {
      if (nativeAndroid()) return nativeAndroid().cancelSchedule(String(id));
      const all = JSON.parse(localStorage.getItem(SKEY) || "{}");
      delete all[id];
      localStorage.setItem(SKEY, JSON.stringify(all));
      clearTimeout(timers[id]);
    },

    /** Vibração / feedback háptico (no-op onde não existe). */
    vibrate(ms = 100) {
      if (nativeAndroid()) nativeAndroid().vibrate(ms);
      else if (navigator.vibrate) navigator.vibrate(ms);
    },

    /** Guarda um ficheiro em Transferências. Devolve o caminho (nativo) ou undefined (browser). */
    async saveFile(filename, content) {
      if (nativeAndroid()) {
        const where = nativeAndroid().saveFile(filename, await toBase64(content));
        if (!where) throw new Error("AppBridge.saveFile: não foi possível guardar " + filename);
        return where;
      }
      if (nativeDesktop()) return nativeDesktop().saveFile(filename, await toBase64(content));
      const blob = content instanceof Blob ? content : new Blob([content], { type: "application/octet-stream" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    },

    /** Procura atualização OTA agora (também corre ao arrancar). Emite "appbridge:update" quando há uma pronta. */
    checkUpdate() {
      if (nativeAndroid()) nativeAndroid().checkUpdate();
      else if (nativeDesktop()) nativeDesktop().checkUpdate();
    },
    onUpdate(cb) { window.addEventListener("appbridge:update", cb); },
    /** Aplica a atualização recarregando a interface. */
    reload() { location.reload(); },

    /** Abre a folha de partilha. data = { title, text, url }. Fora do Android usa navigator.share ou copia. */
    async share(data) {
      if (data && data.files && data.files.length) return shareFiles(data);
      if (nativeAndroid()) return nativeAndroid().share(JSON.stringify(data || {}));
      if (navigator.share) return navigator.share(data);
      const text = [data && data.text, data && data.url].filter(Boolean).join("\n");
      if (navigator.clipboard) await navigator.clipboard.writeText(text);
      return "copiado";
    },

    /**
     * SQLite nativo: const db = AppBridge.db("app");
     *   await db.exec("CREATE TABLE IF NOT EXISTS t(id INTEGER PRIMARY KEY, nome TEXT)");
     *   await db.exec("INSERT INTO t(nome) VALUES (?)", ["ana"]);   // { changes, lastId }
     *   const rows = await db.query("SELECT * FROM t WHERE nome = ?", ["ana"]);
     * Uma instrução por chamada. Existe nas apps compiladas e em «Correr», na Oficina; num browser normal, não.
     */
    db(name = "app") {
      const call = async (sql, params = []) => {
        const n = nativeAndroid() || nativeDesktop() || window.__abEnsaio;   // __abEnsaio: posto pela Oficina, em «Correr»
        if (!n || !n.sql) throw new Error("SQLite só está disponível nas apps nativas e em «Correr», na Oficina");
        const r = JSON.parse(await n.sql(String(name), String(sql), JSON.stringify(params)));
        if (r.error) throw new Error(r.error);
        return r;
      };
      return { exec: call, query: async (sql, params) => (await call(sql, params)).rows || [] };
    },

    /**
     * Eventos nativos: "share" { text, subject, files:[{name,type,size,data(base64)}] },
     * "link" { url }, "notification" { id, action, data }.
     * Eventos que chegaram antes de haver ouvinte ficam guardados até alguém os pedir.
     */
    on(type, cb) {
      (handlers[type] = handlers[type] || []).push(cb);
      const rest = pending.filter((e) => e.type === type);
      pending.splice(0, pending.length, ...pending.filter((e) => e.type !== type));
      rest.forEach((e) => cb(e));
    },
    onShare(cb) { this.on("share", cb); },
    onLink(cb) { this.on("link", cb); },
    onNotification(cb) { this.on("notification", cb); },

    /**
     * Carrega o módulo WebAssembly compilado a partir da pasta backoffice/ (Rust).
     *   const m = await AppBridge.module("backoffice");
     *   m.fft_magnitude(new Float64Array(4096));
     */
    module(name = "backoffice") {
      if (!modules[name]) {
        modules[name] = import(`/ab-runtime/${name}/${name}.js`).then(async (m) => { await m.default(); return m; });
        modules[name].catch(() => { delete modules[name]; });
      }
      return modules[name];
    },

    /**
     * Carrega WebAssembly já compilado, de qualquer linguagem (C/C++ com Emscripten, Zig, Go/TinyGo,
     * AssemblyScript, .NET...). Põe o .wasm na pasta da app e chama:
     *   const { instance, exports } = await AppBridge.wasm("wasm/calc.wasm", { env: { log: console.log } });
     * Usa instantiateStreaming e, se o servidor do shell não enviar o tipo application/wasm, volta ao ArrayBuffer.
     * Para módulos com código de ligação próprio (.js do Emscripten ou do wasm-bindgen), importa esse .js normalmente.
     */
    async wasm(url, imports = {}) {
      const href = new URL(url, location.href).href;
      let result;
      try {
        result = await WebAssembly.instantiateStreaming(fetch(href), imports);
      } catch (e) {
        const r = await fetch(href);
        if (!r.ok) throw new Error(`AppBridge.wasm: não encontrei ${url} (${r.status})`);
        result = await WebAssembly.instantiate(await r.arrayBuffer(), imports);
      }
      return { instance: result.instance, module: result.module, exports: result.instance.exports };
    },

    /**
     * Ecrã inteiro. No Android esconde (on) ou repõe (off) as barras de estado e de navegação, como
     * "fullscreen": true no app.json. Devolve se ficou em ecrã inteiro.
     */
    async fullscreen(on = true) {
      // o WebView do Android não faz requestFullscreen: quem mexe nas barras é a MainActivity
      if (window.NativeScreen) { window.NativeScreen.fullscreen(!!on); return !!on; }
      const d = document;
      try {
        if (on && !d.fullscreenElement) await d.documentElement.requestFullscreen();
        else if (!on && d.fullscreenElement) await d.exitFullscreen();
      } catch (e) { return false; }
      return !!d.fullscreenElement;
    },

    /** Abre um URL no browser do sistema. */
    openExternal(url) {
      if (nativeAndroid()) return nativeAndroid().openExternal(String(url));
      if (nativeDesktop()) return nativeDesktop().openExternal(String(url));
      window.open(url, "_blank", "noopener");
    },

    /**
     * fetch sem CORS. Mesma assinatura e mesmo Response que window.fetch.
     *   const r = await AppBridge.fetch("https://api.exemplo.pt/x", { method: "POST", body: JSON.stringify(o),
     *                                    headers: { "content-type": "application/json" }, timeout: 15000 });
     * Nas apps nativas o pedido sai do código nativo: não há CORS nem conteúdo misto, e podes definir
     * cabeçalhos como User-Agent. Não há cookies. A resposta fica toda em memória (máx. 20 MB) e não há streaming.
     * Extra: init.timeout (ms, 30000 por omissão). No Android só há https: o sistema bloqueia http em claro.
     * PATCH no Android depende do sistema e pode falhar. Aceita init.signal (AbortController).
     * Pedidos para a própria app, outros esquemas e o browser (appbuilder serve) usam o window.fetch normal.
     */
    async fetch(input, init = {}) {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      if (!hasNative("http") || url.origin === location.origin || !/^https?:$/.test(url.protocol)) {
        return window.fetch(input, init);
      }
      const method = String(init.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
      const headers = new Headers(input instanceof Request ? input.headers : undefined);
      if (init.headers) new Headers(init.headers).forEach((v, k) => headers.set(k, v));
      headers.forEach((v, k) => { if (/[^	 -~]/.test(v)) throw new TypeError("AppBridge.fetch: o cabeçalho " + k + " só pode ter caracteres ASCII"); });
      let body = "";
      if (method !== "GET" && method !== "HEAD") {
        // Request serializa string, URLSearchParams, FormData, Blob e ArrayBuffer e escolhe o content-type.
        const r = new Request(url.href, { method, body: init.body !== undefined ? init.body : (input instanceof Request ? input.body : null), duplex: "half" });
        const buf = await r.arrayBuffer();
        if (buf.byteLength) body = await toBase64(buf);
        const ct = r.headers.get("content-type");
        if (ct && !headers.has("content-type")) headers.set("content-type", ct);
      }
      const hdr = [];
      headers.forEach((v, k) => hdr.push([k, v]));
      const signal = init.signal || (input instanceof Request ? input.signal : undefined);
      const r = await nativeAsync("http", {
        url: url.href, method, headers: hdr, body,
        redirect: init.redirect || "follow",
        timeout: Math.min(Math.max(Number(init.timeout) || 30000, 1), 300000),
      }, signal);
      const rh = new Headers();
      (r.headers || []).forEach(([k, v]) => { try { rh.append(k, v); } catch (e) {} });
      const noBody = [101, 204, 205, 304].includes(r.status) || method === "HEAD";
      // Android devolve o corpo em base64; Windows/Linux devolvem um URL local de leitura única.
      const bytes = noBody ? null : r.bodyUrl ? new Uint8Array(await (await window.fetch(r.bodyUrl)).arrayBuffer()) : fromBase64(r.body || "");
      const res = new Response(bytes, {
        status: r.status >= 200 && r.status <= 599 ? r.status : 502, statusText: r.statusText || "", headers: rh,
      });
      Object.defineProperty(res, "url", { value: r.url || url.href });
      return res;
    },

    /**
     * Escolhe ficheiros do disco com o seletor do sistema. Devolve um File (ou null se cancelar);
     * com { multiple: true } devolve um array de File.
     *   const f = await AppBridge.pickFile({ accept: [".csv", "image/*"] });
     *   const texto = await f.text();
     * accept: string ou array com extensões (".csv") e/ou tipos MIME ("image/*"). No Windows/Linux só as extensões
     * e os tipos image/*, audio/*, video/*, text/*, application/pdf e application/json afinam o filtro.
     * Tem de ser chamado a partir de um toque ou clique (como <input type=file>).
     */
    async pickFile(opts = {}) {
      const accept = [].concat(opts.accept || []).filter(Boolean).map(String);
      const multiple = !!opts.multiple;
      let files;
      if (hasNative("pickFile")) {
        const r = await nativeAsync("pickFile", { accept, multiple });
        files = await Promise.all((r.files || []).map(async (f) => {
          const blob = await (await window.fetch(f.url)).blob();
          return new File([blob], f.name, { type: f.type || blob.type, lastModified: f.modified || Date.now() });
        }));
      } else {
        files = await new Promise((resolve) => {
          const inp = document.createElement("input");
          inp.type = "file";
          inp.multiple = multiple;
          if (accept.length) inp.accept = accept.join(",");
          inp.style.display = "none";
          document.body.appendChild(inp);
          const done = (list) => { inp.remove(); resolve(list); };
          inp.addEventListener("change", () => done(Array.from(inp.files || [])));
          inp.addEventListener("cancel", () => done([]));
          inp.click();
        });
      }
      return multiple ? files : files[0] || null;
    },

    /**
     * Ficheiros privados da app (pasta só dela, apagada ao desinstalar). Caminhos relativos com "/"; não há "..".
     *   await AppBridge.fs.write("dados/lista.json", JSON.stringify(x));      // cria as pastas que faltam
     *   const x = await AppBridge.fs.read("dados/lista.json", "json");        // "text" (omissão) | "json" | "bytes" | "blob"
     *   await AppBridge.fs.list("dados");   // [{ name, dir, size, modified }]
     *   await AppBridge.fs.stat("dados/lista.json");   // { dir, size, modified } ou null
     *   await AppBridge.fs.remove("dados");            // ficheiro ou pasta (com tudo dentro)
     * read devolve null se o ficheiro não existe. Máx. 20 MB por ficheiro lido. No browser usa o OPFS.
     * Para dados com estrutura prefere AppBridge.db(). Para dar um ficheiro ao utilizador usa saveFile.
     */
    fs: {
      async write(path, content) {
        const b64 = await toBase64(content);
        if (hasNative("fs")) return nativeSync("fs", "write", path, b64);
        const { dir, name } = await opfsParent(path, true);
        const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
        await w.write(fromBase64(b64));
        await w.close();
        return { size: fromBase64(b64).length };
      },
      async read(path, as = "text") {
        let bytes;
        if (hasNative("fs")) {
          const r = await nativeSync("fs", "read", path, "");
          if (!r.exists) return null;
          bytes = fromBase64(r.data);
        } else {
          try {
            const { dir, name } = await opfsParent(path, false);
            bytes = new Uint8Array(await (await (await dir.getFileHandle(name)).getFile()).arrayBuffer());
          } catch (e) { if (e && (e.name === "NotFoundError" || e.name === "TypeMismatchError")) return null; throw e; }
        }
        if (as === "bytes") return bytes;
        if (as === "blob") return new Blob([bytes]);
        const text = new TextDecoder().decode(bytes);
        return as === "json" ? JSON.parse(text) : text;
      },
      async list(path = "") {
        if (hasNative("fs")) return (await nativeSync("fs", "list", path, "")).entries;
        let dir;
        try { dir = (await opfsParent(path ? path + "/x" : "x", false)).dir; } catch (e) { return []; }
        const out = [];
        for await (const [name, h] of dir.entries()) {
          if (h.kind === "file") { const f = await h.getFile(); out.push({ name, dir: false, size: f.size, modified: f.lastModified }); }
          else out.push({ name, dir: true, size: 0, modified: 0 });
        }
        return out;
      },
      async stat(path) {
        if (hasNative("fs")) { const r = await nativeSync("fs", "stat", path, ""); return r.exists ? { dir: r.dir, size: r.size, modified: r.modified } : null; }
        try {
          const { dir, name } = await opfsParent(path, false);
          try { const f = await (await dir.getFileHandle(name)).getFile(); return { dir: false, size: f.size, modified: f.lastModified }; }
          catch (e) { await dir.getDirectoryHandle(name); return { dir: true, size: 0, modified: 0 }; }
        } catch (e) { return null; }
      },
      async exists(path) { return (await this.stat(path)) !== null; },
      async remove(path) {
        if (hasNative("fs")) return (await nativeSync("fs", "remove", path, "")).removed;
        try { const { dir, name } = await opfsParent(path, false); await dir.removeEntry(name, { recursive: true }); return true; }
        catch (e) { return false; }
      },
    },

    /**
     * Cofre para segredos (tokens, chaves de API, palavras-passe). Valores são texto.
     *   await AppBridge.secureStore.set("token", "abc");
     *   const t = await AppBridge.secureStore.get("token");   // null se não existe
     *   await AppBridge.secureStore.remove("token");
     *   await AppBridge.secureStore.keys();
     * Android: cifrado com uma chave do Android Keystore (AES-256-GCM, a chave não sai do aparelho).
     * Windows: cifrado com a DPAPI (só o mesmo utilizador do Windows lê). Linux: cifrado com uma chave guardada no
     * cofre do sistema (libsecret/secret-tool) ou, sem ele, num ficheiro só do utilizador (mais fraco).
     * No browser (appbuilder serve) NÃO é seguro: grava em claro no localStorage. Só serve para desenvolver;
     * AppBridge.secureStore.secure diz se o cofre é real.
     */
    secureStore: {
      get secure() { return hasNative("secure"); },
      async set(key, value) {
        if (typeof value !== "string") throw new TypeError("secureStore.set: o valor tem de ser texto (usa JSON.stringify)");
        if (hasNative("secure")) { await nativeSync("secure", "set", key, value); return; }
        localStorage.setItem("__ab_secure:" + key, value);
      },
      async get(key) {
        if (hasNative("secure")) { const r = await nativeSync("secure", "get", key, ""); return r.exists ? r.value : null; }
        return localStorage.getItem("__ab_secure:" + key);
      },
      async remove(key) {
        if (hasNative("secure")) { await nativeSync("secure", "remove", key, ""); return; }
        localStorage.removeItem("__ab_secure:" + key);
      },
      async keys() {
        if (hasNative("secure")) return (await nativeSync("secure", "keys", "", "")).keys;
        return Object.keys(localStorage).filter((k) => k.startsWith("__ab_secure:")).map((k) => k.slice(12));
      },
    },

    /**
     * Área de transferência do sistema (não precisa de um clique, ao contrário do navigator.clipboard).
     *   await AppBridge.clipboard.writeText("olá");   const t = await AppBridge.clipboard.readText();   // "" se vazia
     * Só texto. No Android 10+ a leitura só funciona com a app à frente. No Linux precisa de wl-clipboard, xclip ou xsel;
     * sem eles (e no browser) usa o navigator.clipboard, que pode pedir permissão.
     */
    clipboard: {
      async readText() {
        if (hasNative("sys")) {
          try { return (await nativeSync("sys", "clipboardRead", "")).text || ""; }
          catch (e) { if (!navigator.clipboard) throw e; }
        }
        return navigator.clipboard.readText();
      },
      async writeText(text) {
        text = String(text);
        if (hasNative("sys")) {
          try { await nativeSync("sys", "clipboardWrite", text); return; }
          catch (e) { if (!navigator.clipboard) throw e; }
        }
        await navigator.clipboard.writeText(text);
      },
    },

    /**
     * Mantém o ecrã (e o computador) ligados enquanto a app precisa: jogos, painéis de monitorização, leitura de código.
     *   await AppBridge.wakeLock.request();  ...  await AppBridge.wakeLock.release();   AppBridge.wakeLock.active
     * Acaba sozinho quando a app fecha. Deixa ligado só o tempo necessário: gasta bateria.
     */
    wakeLock: {
      get active() { return wakeWanted; },
      async request() {
        wakeWanted = true;
        if (hasNative("sys")) {
          try { await nativeSync("sys", "wake", "1"); return true; } catch (e) { if (!navigator.wakeLock) { wakeWanted = false; throw e; } }
        }
        await webWake();
        return !!wakeSentinel;
      },
      async release() {
        wakeWanted = false;
        if (wakeSentinel) { try { await wakeSentinel.release(); } catch (e) {} wakeSentinel = null; }
        if (hasNative("sys")) { try { await nativeSync("sys", "wake", "0"); } catch (e) {} }
      },
    },

    /**
     * Estado do aparelho e da ligação.
     *   const d = await AppBridge.device.info();
     *   // { platform, os, osVersion, model, language, online, battery: { level: 0..1, charging } | null }
     *   AppBridge.device.online;                                  // true/false agora
     *   const parar = AppBridge.device.onOnlineChange((online) => ...);   parar();
     * battery é null quando não há bateria (PC de secretária) ou o sistema não a diz. A deteção de ligação é a do
     * browser embutido: diz se há rede, não se a Internet chega ao servidor. Para isso trata o erro do fetch.
     */
    device: {
      get online() { return navigator.onLine; },
      onOnlineChange(cb) {
        const on = () => cb(true), off = () => cb(false);
        window.addEventListener("online", on);
        window.addEventListener("offline", off);
        return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
      },
      async info() {
        let n = {};
        if (hasNative("sys")) { try { n = await nativeSync("sys", "device", ""); } catch (e) {} }
        else if (navigator.getBattery) {
          try { const b = await navigator.getBattery(); n.battery = { level: b.level, charging: b.charging }; } catch (e) {}
        }
        return {
          platform: platform(),
          os: n.os || "", osVersion: n.osVersion || "", model: n.model || "",
          language: navigator.language || "", online: navigator.onLine,
          battery: n.battery || null,
        };
      },
    },

    /**
     * Descarrega um ficheiro grande direto para o disco (não passa pela memória; sem limite de 20 MB).
     *   const r = await AppBridge.download("https://exemplo.pt/mapa.zip", "mapas/lisboa.zip", {
     *     onProgress: (feito, total) => ..., headers: { Authorization: "Bearer ..." }, timeout: 30000, signal });
     *   // r = { path, size, status }
     * path é um caminho dentro da pasta privada da app (o mesmo de AppBridge.fs). Com { toDownloads: true } o path é só o
     * nome do ficheiro e vai para a pasta Transferências do utilizador (r.path mostra onde ficou).
     * total é 0 quando o servidor não diz o tamanho. timeout é o tempo sem receber dados (30 s por omissão).
     * Se o servidor responder com erro (≥ 400) dá erro "HTTP 404" e não grava nada. Não há cookies.
     * No browser (appbuilder serve) grava no OPFS, ou descarrega pelo browser com toDownloads.
     */
    async download(url, path, opts = {}) {
      const u = new URL(String(url), location.href);
      const onProgress = typeof opts.onProgress === "function" ? opts.onProgress : undefined;
      if (hasNative("download") && u.origin !== location.origin && /^https?:$/.test(u.protocol)) {
        return nativeAsync("download", {
          url: u.href, path: String(path), toDownloads: !!opts.toDownloads, headers: asciiHeaders(opts.headers, "download"),
          timeout: Math.min(Math.max(Number(opts.timeout) || 30000, 1), 300000),
        }, opts.signal, onProgress);
      }
      const res = await window.fetch(u.href, { headers: opts.headers, signal: opts.signal });
      if (res.status >= 400) throw new Error("HTTP " + res.status);
      const total = Number(res.headers.get("content-length")) || 0;
      let done = 0;
      const chunks = [];
      let w = null;
      if (!opts.toDownloads) { const { dir, name } = await opfsParent(path, true); w = await (await dir.getFileHandle(name, { create: true })).createWritable(); }
      try {
        const rd = res.body.getReader();
        for (;;) {
          const { done: end, value } = await rd.read();
          if (end) break;
          done += value.length;
          if (w) await w.write(value); else chunks.push(value);
          if (onProgress) onProgress(done, total);
        }
        if (w) await w.close();
      } catch (e) { if (w) { try { await w.abort(); } catch (e2) {} } throw e; }
      if (!w) {
        const name = String(path).split(/[\\/]/).pop() || "download";
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob(chunks));
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        return { path: name, size: done, status: res.status };
      }
      return { path: String(path), size: done, status: res.status };
    },

    /**
     * «Guardar como…»: o utilizador escolhe a pasta e o nome. Devolve { name, size, path? } ou null se cancelar.
     *   const r = await AppBridge.saveFileAs("relatorio.pdf", bytes);   // texto, ArrayBuffer, Uint8Array ou Blob
     * path só existe no Windows e no Linux (no Android o sistema não o diz). opts.mime afina o tipo (Android).
     * Tem de ser chamado a partir de um toque ou clique. Para gravar sem perguntar usa saveFile.
     */
    async saveFileAs(name, content, opts = {}) {
      const nm = String(name || "ficheiro").split(/[\\/]/).pop();
      if (hasNative("saveAs")) {
        const r = await nativeAsync("saveAs", { name: nm, mime: opts.mime || "", data: await toBase64(content) });
        return r.saved ? { name: r.name || nm, size: r.size, path: r.path || undefined } : null;
      }
      const blob = content instanceof Blob ? content : new Blob([content]);
      if (window.showSaveFilePicker) {
        try {
          const h = await window.showSaveFilePicker({ suggestedName: nm });
          const w = await h.createWritable(); await w.write(blob); await w.close();
          return { name: h.name, size: blob.size };
        } catch (e) { if (e && e.name === "AbortError") return null; throw e; }
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob); a.download = nm;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      return { name: nm, size: blob.size };
    },

    /**
     * Abre um ficheiro com a app do sistema (PDF, Excel, imagem...).
     *   await AppBridge.openFile("relatorios/a.pdf");                     // ficheiro da pasta privada (AppBridge.fs)
     *   await AppBridge.openFile(r.path, { downloads: true });            // o que o download com toDownloads gravou
     * Só abre ficheiros da pasta privada da app ou das Transferências (com downloads:true conta só o nome do ficheiro).
     * Por segurança recusa programas e scripts (.exe, .bat, .msi, .ps1, .js, .sh, .apk...). Dá erro se nenhuma app abre o tipo.
     */
    async openFile(path, opts = {}) {
      path = String(path);
      if (BLOCKED_OPEN.test(path)) throw new Error("AppBridge.openFile: este tipo de ficheiro não pode ser aberto por aqui");
      if (hasNative("sys")) { await nativeSync("sys", "open", JSON.stringify({ path, downloads: !!opts.downloads })); return; }
      if (opts.downloads) throw new Error("AppBridge.openFile: no browser só abre ficheiros da pasta privada");
      const b = await this.fs.read(path, "blob");
      if (!b) throw new Error("AppBridge.openFile: o ficheiro não existe");
      window.open(URL.createObjectURL(b), "_blank");
    },

    /**
     * WebSocket nativo: a mesma API do WebSocket do browser, sem CORS nem conteúdo misto.
     *   const ws = new AppBridge.WebSocket("wss://servidor/ws", ["v1"], { headers: { Authorization: "Bearer ..." } });
     *   ws.onopen = () => ws.send("olá"); ws.onmessage = (e) => console.log(e.data); ws.onclose = (e) => console.log(e.code);
     * Aceita texto, ArrayBuffer, Uint8Array e Blob; ws.binaryType = "arraybuffer" ou "blob" (omissão).
     * Extra: o 3.º argumento { headers } (só ASCII). No Android só wss: o sistema bloqueia ws em claro.
     * No browser (appbuilder serve) é o WebSocket normal. Não religa sozinho: faz tu a ligação de novo no onclose.
     */
    WebSocket: ABWebSocket,

    /**
     * Rede nativa: clientes e servidores TCP, UDP e HTTP (só nas apps compiladas).
     *   const s = await AppBridge.net.tcp.connect("192.168.1.5", 9000); s.onmessage = (e) => console.log(e.text); await s.send("olá");
     *   const srv = await AppBridge.net.http.listen(8080, (req) => ({ ok: true, caminho: req.path }), { lan: true });
     *   const u = await AppBridge.net.udp.open({ port: 5000 }); u.onmessage = (e) => ...; await u.send("255.255.255.255", 5000, "olá");
     * Servidores só aceitam este aparelho, salvo com { lan: true }. Nada funciona com a app fechada.
     */
    net: NET,

    /**
     * Bluetooth Low Energy (só Android; precisa de "bluetooth" em permissions no app.json).
     *   const lista = await AppBridge.ble.scan({ services: ["180f"], duration: 5000 });
     *   const d = await AppBridge.ble.connect(lista[0].id);
     *   const nivel = (await d.read("180f", "2a19"))[0];                 // bateria %
     *   const parar = await d.subscribe("180d", "2a37", (bytes) => {});  // notificações
     *   await d.write("ffe0", "ffe1", new Uint8Array([1]), { response: false });  await d.disconnect();
     */
    ble: BLE,

    /**
     * Módulo nativo: um executável embutido na app (pasta nativo/), sem portas nem servidor. Só em Windows e Linux;
     * precisa de "permissions": ["native"] e "native": ["nome"] no app.json. Arranca na primeira chamada.
     *   const m = await AppBridge.native("motor");                        // espera o "ready" do módulo
     *   const r = await m.call("somar", { a: 1, b: 2 }, { timeout: 5000, signal });
     *   const parar = m.on("progresso", (dados) => {});   m.onExit(({ code }) => {});   await m.stop();
     * O módulo corre com os direitos do utilizador. Protocolo e SDK: README, «Módulos nativos».
     */
    native: nativeModule,
  };

  // OPFS (só no browser): resolve "a/b/c.txt" para { dir: pasta "a/b", name: "c.txt" }
  async function opfsParent(path, create) {
    if (!navigator.storage || !navigator.storage.getDirectory) throw new Error("AppBridge.fs: este browser não tem OPFS");
    const parts = String(path).split(/[\\/]+/).filter(Boolean);
    if (!parts.length || parts.some((p) => p === "." || p === "..")) throw new Error("caminho inválido");
    let dir = await navigator.storage.getDirectory();
    for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p, { create });
    return { dir, name: parts[parts.length - 1] };
  }
})();
