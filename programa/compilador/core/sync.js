/* AppBridge.sync: junta a base de dados de dois aparelhos pela rede local, com um código QR.
 * Só entra na app quando o app.json tem "sync" em permissions (o appbuilder junta-o ao bridge.js).
 *
 *   await AppBridge.sync.track({ db: "app", tables: ["notas"] });   // no arranque, depois de criar as tabelas
 *   await AppBridge.sync.open({ db: "app", tables: ["notas"] });    // janela pronta: mostrar ou ler o código
 *
 * Cada tabela precisa de "id TEXT PRIMARY KEY" (ex.: crypto.randomUUID()). Em cada linha ganha a alteração
 * mais recente, também quando é um apagar. Os dados vão cifrados (AES-GCM) com a chave que está no código.
 */
(() => {
  "use strict";
  const A = window.AppBridge;
  if (!A || A.sync) return;

  // ───────────────────────── código QR (modo byte, correção M, versões 1 a 10) ─────────────────────────
  const QR_BLOCKS = [null, [26, 10, 1], [44, 16, 1], [70, 26, 1], [100, 18, 2], [134, 24, 2], [172, 16, 4], [196, 18, 4], [242, 22, 4], [292, 22, 5], [346, 26, 5]];
  const QR_ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
  const QR_MASKS = [
    (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
  ];
  function gfMul(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; }
    return z & 0xff;
  }
  function qrPenalty(m) {
    const n = m.length;
    let p = 0, dark = 0;
    for (let pass = 0; pass < 2; pass++) {
      for (let a = 0; a < n; a++) {
        let line = "";
        for (let b = 0; b < n; b++) line += (pass ? m[b][a] : m[a][b]) ? "1" : "0";
        for (const run of line.match(/0{5,}|1{5,}/g) || []) p += run.length - 2;
        p += 40 * ((line.match(/(?=10111010000|00001011101)/g) || []).length);
      }
    }
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (m[y][x]) dark++;
        if (x < n - 1 && y < n - 1 && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) p += 3;
      }
    }
    return p + 10 * Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5);
  }
  function qrMatrix(text) {
    const data = new TextEncoder().encode(text);
    let v = 1;
    while (v <= 10 && data.length + (v < 10 ? 2 : 3) > QR_BLOCKS[v][0] - QR_BLOCKS[v][1] * QR_BLOCKS[v][2]) v++;
    if (v > 10) throw new Error("AppBridge.sync: texto grande demais para o código QR");
    const [total, ecLen, nBlocks] = QR_BLOCKS[v];
    const cap = total - ecLen * nBlocks;
    const bits = [];
    const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    put(4, 4);
    put(data.length, v < 10 ? 8 : 16);
    for (const b of data) put(b, 8);
    put(0, Math.min(4, cap * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    const words = [];
    for (let i = 0; i < bits.length; i += 8) words.push(parseInt(bits.slice(i, i + 8).join(""), 2));
    for (let pad = 0xec; words.length < cap; pad ^= 0xec ^ 0x11) words.push(pad);

    const gen = new Array(ecLen).fill(0);
    gen[ecLen - 1] = 1;
    for (let i = 0, root = 1; i < ecLen; i++, root = gfMul(root, 2)) {
      for (let j = 0; j < ecLen; j++) { gen[j] = gfMul(gen[j], root); if (j + 1 < ecLen) gen[j] ^= gen[j + 1]; }
    }
    const short = Math.floor(cap / nBlocks), long = cap % nBlocks;
    const blocks = [], eccs = [];
    for (let i = 0, off = 0; i < nBlocks; i++) {
      const block = words.slice(off, (off += short + (i >= nBlocks - long ? 1 : 0)));
      const rest = new Array(ecLen).fill(0);
      for (const b of block) { const f = b ^ rest.shift(); rest.push(0); gen.forEach((g, k) => { rest[k] ^= gfMul(g, f); }); }
      blocks.push(block);
      eccs.push(rest);
    }
    const all = [];
    for (let i = 0; i <= short; i++) for (const b of blocks) if (i < b.length) all.push(b[i]);
    for (let i = 0; i < ecLen; i++) for (const e of eccs) all.push(e[i]);

    const size = 17 + 4 * v;
    const m = Array.from({ length: size }, () => new Array(size).fill(false));
    const fixed = Array.from({ length: size }, () => new Array(size).fill(false));
    const set = (x, y, dark) => { if (x >= 0 && x < size && y >= 0 && y < size) { m[y][x] = !!dark; fixed[y][x] = true; } };
    for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, d !== 2 && d !== 4);
      }
    }
    const al = QR_ALIGN[v], last = al.length - 1;
    al.forEach((ax, i) => al.forEach((ay, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }));
    const format = (mask) => {
      let r = mask; // os bits da correção M são 00
      for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
      const f = ((mask << 10) | r) ^ 0x5412;
      const bit = (i) => (f >>> i) & 1;
      for (let i = 0; i <= 5; i++) set(8, i, bit(i));
      set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
      for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
      for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
      for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
      set(8, size - 8, 1);
    };
    format(0);
    if (v >= 7) {
      let r = v;
      for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
      const f = (v << 12) | r;
      for (let i = 0; i < 18; i++) {
        const a = size - 11 + (i % 3), b = Math.floor(i / 3);
        set(a, b, (f >>> i) & 1);
        set(b, a, (f >>> i) & 1);
      }
    }
    for (let right = size - 1, k = 0; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        for (let j = 0; j < 2; j++) {
          const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
          if (!fixed[y][x] && k < all.length * 8) { m[y][x] = !!((all[k >>> 3] >>> (7 - (k & 7))) & 1); k++; }
        }
      }
    }
    const flip = (mask) => {
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && QR_MASKS[mask](x, y)) m[y][x] = !m[y][x];
    };
    let best = 0, score = Infinity;
    for (let mask = 0; mask < 8; mask++) {
      flip(mask);
      format(mask);
      const p = qrPenalty(m);
      if (p < score) { score = p; best = mask; }
      flip(mask);
    }
    flip(best);
    format(best);
    return m;
  }
  function qrSvg(text) {
    const m = qrMatrix(text), n = m.length + 8;
    let d = "";
    m.forEach((row, y) => row.forEach((dark, x) => { if (dark) d += `M${x + 4} ${y + 4}h1v1h-1z`; }));
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  }

  // ───────────────────────── base de dados ─────────────────────────
  const TABLE = /^[A-Za-z_][A-Za-z0-9_]{0,60}$/;
  const NOW = "CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)";
  const quote = (name) => '"' + String(name).replace(/"/g, '""') + '"';

  function options(o = {}) {
    const tables = [...new Set(o.tables || [])].map(String);
    if (!tables.length) throw new TypeError('AppBridge.sync: indica as tabelas, ex.: { tables: ["notas"] }');
    for (const t of tables) if (!TABLE.test(t) || /^(_ab_|sqlite_)/i.test(t)) throw new TypeError("AppBridge.sync: nome de tabela inválido: " + t);
    return { db: String(o.db || "app"), tables };
  }

  // Prepara o registo de alterações: uma linha em _ab_sync por cada linha criada, mudada ou apagada.
  async function track(opts) {
    const o = options(opts), db = A.db(o.db), info = {};
    await db.exec("CREATE TABLE IF NOT EXISTS _ab_sync(t TEXT NOT NULL, id TEXT NOT NULL, ts INTEGER NOT NULL, del INTEGER NOT NULL, PRIMARY KEY(t, id))");
    for (const t of o.tables) {
      const cols = await db.query(`PRAGMA table_info(${quote(t)})`);
      if (!cols.length) throw new Error(`AppBridge.sync: a tabela "${t}" não existe (cria-a antes de chamar track)`);
      const pk = cols.filter((c) => c.pk);
      if (pk.length !== 1 || pk[0].name !== "id" || !/char|text|clob/i.test(pk[0].type)) {
        throw new Error(`AppBridge.sync: a tabela "${t}" precisa de "id TEXT PRIMARY KEY" (um número automático repete-se entre aparelhos)`);
      }
      if (cols.some((c) => /blob/i.test(c.type))) throw new Error(`AppBridge.sync: a tabela "${t}" tem uma coluna BLOB, que não é sincronizada`);
      info[t] = cols.map((c) => c.name);
      // apagar e inserir, e não "OR REPLACE": o "OR IGNORE" de quem escreve mandaria no do trigger
      const mark = (ref, del) => `DELETE FROM _ab_sync WHERE t = '${t}' AND id = ${ref}.id; INSERT INTO _ab_sync SELECT '${t}', ${ref}.id, ${NOW}, ${del} WHERE ${ref}.id IS NOT NULL;`;
      await db.exec(`CREATE TRIGGER IF NOT EXISTS "_ab_i_${t}" AFTER INSERT ON ${quote(t)} BEGIN ${mark("NEW", 0)} END`);
      await db.exec(`CREATE TRIGGER IF NOT EXISTS "_ab_u_${t}" AFTER UPDATE ON ${quote(t)} BEGIN ${mark("NEW", 0)} END`);
      await db.exec(`CREATE TRIGGER IF NOT EXISTS "_ab_m_${t}" AFTER UPDATE ON ${quote(t)} WHEN OLD.id IS NOT NEW.id BEGIN ${mark("OLD", 1)} END`);
      await db.exec(`CREATE TRIGGER IF NOT EXISTS "_ab_d_${t}" AFTER DELETE ON ${quote(t)} BEGIN ${mark("OLD", 1)} END`);
      // o que já existia antes fica com a data mais antiga possível
      await db.exec(`INSERT INTO _ab_sync SELECT '${t}', id, 1, 0 FROM ${quote(t)} WHERE id IS NOT NULL AND id NOT IN (SELECT id FROM _ab_sync WHERE t = '${t}')`);
    }
    return info;
  }

  async function snapshot(db, info) {
    const records = [];
    for (const t of Object.keys(info)) {
      const meta = await db.query("SELECT id, ts, del FROM _ab_sync WHERE t = ?", [t]);
      const rows = new Map((await db.query(`SELECT * FROM ${quote(t)}`)).map((r) => [String(r.id), r]));
      for (const m of meta) {
        const row = rows.get(String(m.id));
        if (m.del) records.push({ t, id: String(m.id), ts: m.ts, del: 1 });
        else if (row) records.push({ t, id: String(m.id), ts: m.ts, del: 0, row });
      }
    }
    return records;
  }

  async function writeRow(db, t, columns, row) {
    const cols = columns.filter((c) => c !== "id" && Object.prototype.hasOwnProperty.call(row, c));
    const values = cols.map((c) => row[c]);
    const found = cols.length
      ? (await db.exec(`UPDATE ${quote(t)} SET ${cols.map((c) => quote(c) + " = ?").join(", ")} WHERE id = ?`, [...values, row.id])).changes
      : (await db.query(`SELECT 1 AS x FROM ${quote(t)} WHERE id = ?`, [row.id])).length;
    if (!found) await db.exec(`INSERT INTO ${quote(t)} (${["id", ...cols].map(quote).join(", ")}) VALUES (${["id", ...cols].map(() => "?").join(", ")})`, [row.id, ...values]);
  }

  const backupFile = (name) => `sync-backup/${name}.json`;

  // Junta os registos recebidos: só entra o que for mais recente do que o que cá está.
  async function merge(o, info, records) {
    const db = A.db(o.db);
    const local = new Map((await snapshot(db, info)).map((r) => [r.t + "\u0000" + r.id, r]));
    const limit = Date.now() + 86400000;
    const mark = async (r) => {
      await db.exec("DELETE FROM _ab_sync WHERE t = ? AND id = ?", [r.t, r.id]);
      await db.exec("INSERT INTO _ab_sync VALUES (?, ?, ?, ?)", [r.t, r.id, r.ts, r.del ? 1 : 0]);
    };
    const todo = [];
    for (const r of records) {
      if (!(r && info[r.t] && typeof r.id === "string" && r.ts <= limit && (r.del || (r.row && String(r.row.id) === r.id)))) continue;
      const mine = local.get(r.t + "\u0000" + r.id);
      if (mine && r.ts <= mine.ts) continue;
      // igual dos dois lados: só se acerta a data, não conta como alteração
      if (mine && !mine.del === !r.del && (r.del || info[r.t].every((c) => !(c in r.row) || r.row[c] === mine.row[c]))) await mark(r);
      else todo.push(r);
    }
    const skipped = [];
    let applied = 0;
    if (!todo.length) return { applied, skipped };
    const copy = { db: o.db, at: Date.now(), tables: {} };
    for (const t of Object.keys(info)) copy.tables[t] = await db.query(`SELECT * FROM ${quote(t)}`);
    await A.fs.write(backupFile(o.db), JSON.stringify(copy));
    todo.sort((a, b) => (b.del ? 1 : 0) - (a.del ? 1 : 0)); // apagar primeiro: liberta valores únicos
    await db.exec("BEGIN");
    try {
      for (const r of todo) {
        try {
          if (r.del) await db.exec(`DELETE FROM ${quote(r.t)} WHERE id = ?`, [r.id]);
          else await writeRow(db, r.t, info[r.t], r.row);
          await mark(r);
          applied++;
        } catch (e) {
          skipped.push({ t: r.t, id: r.id, error: String((e && e.message) || e) });
          console.warn("AppBridge.sync: linha ignorada", r.t, r.id, e);
        }
      }
    } finally {
      await db.exec("COMMIT"); // nunca ROLLBACK: a app pode ter escrito entretanto
    }
    return { applied, skipped };
  }

  // Volta ao que estava antes da última junção. Conta como alteração nova: passa para o outro aparelho.
  async function undo(name = "app") {
    const text = await A.fs.read(backupFile(name));
    if (!text) return false;
    const copy = JSON.parse(text);
    const info = await track({ db: name, tables: Object.keys(copy.tables) });
    const db = A.db(name);
    await db.exec("BEGIN");
    try {
      for (const t of Object.keys(info)) {
        const keep = new Set(copy.tables[t].map((r) => String(r.id)));
        for (const { id } of await db.query(`SELECT id FROM ${quote(t)}`)) if (!keep.has(String(id))) await db.exec(`DELETE FROM ${quote(t)} WHERE id = ?`, [id]);
        for (const row of copy.tables[t]) await writeRow(db, t, info[t], row);
      }
    } finally {
      await db.exec("COMMIT");
    }
    return true;
  }

  // ───────────────────────── ligação cifrada ─────────────────────────
  const MAX = 32 * 1024 * 1024;
  const utf8 = (s) => new TextEncoder().encode(s);
  const b64url = (u) => btoa(String.fromCharCode(...u)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const unb64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const aesKey = (raw) => crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);

  // Mensagem: [tamanho, 4 bytes][IV, 12 bytes][texto cifrado]. "way" impede que se devolva a mensagem a quem a mandou.
  function channel(sock, key) {
    let chunks = [], have = 0, size = -1, waiting = null, closed = false;
    const join = () => {
      if (chunks.length > 1) {
        const all = new Uint8Array(have);
        chunks.reduce((at, c) => (all.set(c, at), at + c.length), 0);
        chunks = [all];
      }
      return chunks[0];
    };
    const fail = (text) => { if (waiting) { const w = waiting; waiting = null; w.reject(new Error("AppBridge.sync: " + text)); } };
    const pump = () => {
      if (!waiting) return;
      if (size < 0 && have >= 4) {
        const head = join();
        size = new DataView(head.buffer, head.byteOffset).getUint32(0);
        if (size > MAX) { sock.close(); return fail("dados grandes demais"); }
      }
      if (size >= 0 && have >= 4 + size) {
        const all = join(), message = all.slice(4, 4 + size);
        chunks = [all.slice(4 + size)];
        have -= 4 + size;
        size = -1;
        const w = waiting;
        waiting = null;
        w.resolve(message);
      } else if (closed) fail("a ligação foi fechada a meio");
    };
    sock.onmessage = (e) => {
      chunks.push(e.data);
      have += e.data.length;
      if (have > MAX + 16) return void sock.close();
      pump();
    };
    sock.onclose = () => { closed = true; pump(); };
    const next = (timeout) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => fail("o outro aparelho não respondeu"), timeout);
      waiting = { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } };
      pump();
    });
    return {
      async send(way, object) {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: utf8(way) }, key, utf8(JSON.stringify(object))));
        if (data.length + 12 > MAX) throw new Error("AppBridge.sync: base de dados grande demais (máximo 32 MB)");
        const frame = new Uint8Array(16 + data.length);
        new DataView(frame.buffer).setUint32(0, 12 + data.length);
        frame.set(iv, 4);
        frame.set(data, 16);
        for (let i = 0; i < frame.length; i += 262144) await sock.send(frame.subarray(i, i + 262144));
      },
      async receive(way, timeout = 120000) {
        const m = await next(timeout);
        const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: m.subarray(0, 12), additionalData: utf8(way) }, key, m.subarray(12));
        const object = JSON.parse(new TextDecoder().decode(plain));
        if (object && object.error) throw new Error(object.error);
        return object;
      },
    };
  }

  // Só redes privadas (e a Tailscale): um código QR alheio não pode mandar a base de dados para a internet.
  const privateIp = (ip) => /^(10\.\d{1,3}|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.\d{1,3}\.\d{1,3}$/.test(ip);
  const rank = (ip) => (ip.startsWith("192.168.") ? 0 : ip.startsWith("10.") ? 1 : ip.startsWith("172.") ? 2 : 3);

  function finished(result) {
    if (window.__abEvent) window.__abEvent({ type: "sync", ...result });
    return result;
  }

  /** Este aparelho espera pelo outro. Devolve { code, svg, done, close() }. O código vale 5 minutos e um só uso. */
  async function host(opts) {
    const o = options(opts);
    const info = await track(o);
    const raw = crypto.getRandomValues(new Uint8Array(32));
    const key = await aesKey(raw);
    let resolve, reject, busy = false, over = false, server = null, timer = 0;
    const done = new Promise((a, b) => { resolve = a; reject = b; });
    done.catch(() => {});
    const end = (error, result) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      if (server) server.close();
      if (error) reject(error); else resolve(finished(result));
    };
    server = await A.net.tcp.listen(0, { lan: true }, async (sock) => {
      if (busy || over) return void sock.close();
      const ch = channel(sock, key);
      let ours = false;
      try {
        const hello = await ch.receive("g2h", 20000);
        if (busy || over) return void sock.close();
        busy = ours = true;
        clearTimeout(timer);
        if (hello.db !== o.db || String([...hello.tables].sort()) !== String([...o.tables].sort())) {
          await ch.send("h2g", { error: "os dois aparelhos não têm as mesmas tabelas" });
          throw new Error("AppBridge.sync: os dois aparelhos não têm as mesmas tabelas");
        }
        await ch.send("h2g", { now: Date.now() });
        const theirs = await ch.receive("g2h");
        const mine = await merge(o, info, theirs.records);
        await ch.send("h2g", { records: await snapshot(A.db(o.db), info), applied: mine.applied });
        const ack = await ch.receive("g2h");
        end(null, { received: mine.applied, sent: ack.applied, skipped: mine.skipped.length + ack.skipped });
      } catch (e) {
        // quem não tem a chave (ou liga por engano) não gasta o código
        if (ours) end(e);
      } finally {
        sock.close();
      }
    });
    const ips = (await A.net.info()).ips.filter(privateIp).sort((a, b) => rank(a) - rank(b)).slice(0, 4);
    if (!ips.length) {
      end(new Error("AppBridge.sync: este aparelho não está ligado a nenhuma rede local"));
      return done;
    }
    timer = setTimeout(() => end(new Error("AppBridge.sync: o código expirou")), 300000);
    const code = `ABSYNC1:${server.localPort}:${b64url(raw)}:${ips.join(",")}`;
    return { code, svg: qrSvg(code), done, close: () => end(new Error("AppBridge.sync: cancelado")) };
  }

  /** Liga-se ao aparelho que mostra o código. Devolve { sent, received, skipped }. */
  async function join(code, opts) {
    const o = options(opts);
    const m = /^ABSYNC1:(\d{1,5}):([A-Za-z0-9_-]{43}):([0-9.,]{7,80})$/.exec(String(code || "").trim());
    if (!m) throw new Error("AppBridge.sync: este código não é de sincronização");
    const info = await track(o);
    let sock = null;
    for (const ip of m[3].split(",").filter(privateIp)) {
      try { sock = await A.net.tcp.connect(ip, Number(m[1]), { timeout: 4000 }); break; } catch (e) {}
    }
    if (!sock) throw new Error("AppBridge.sync: não consegui ligar. Vê se os dois estão no mesmo Wi-Fi e se o código ainda está no ecrã do outro. No Windows, aceita o aviso da firewall.");
    try {
      const ch = channel(sock, await aesKey(unb64url(m[2])));
      const t0 = Date.now();
      await ch.send("g2h", { db: o.db, tables: o.tables });
      const { now } = await ch.receive("h2g", 20000).catch((e) => {
        throw /fechada/.test(e.message) ? new Error("AppBridge.sync: o outro aparelho recusou este código (errado ou já usado). Gera um novo.") : e;
      });
      // os relógios nunca batem certo: as datas passam para o relógio do outro aparelho e voltam
      const shift = Math.round(now - (t0 + Date.now()) / 2);
      const move = (by) => (r) => (r.ts > 1 && by ? { ...r, ts: r.ts + by } : r);
      await ch.send("g2h", { records: (await snapshot(A.db(o.db), info)).map(move(shift)) });
      const reply = await ch.receive("h2g");
      const mine = await merge(o, info, reply.records.map(move(-shift)));
      await ch.send("g2h", { applied: mine.applied, skipped: mine.skipped.length });
      return finished({ received: mine.applied, sent: reply.applied, skipped: mine.skipped.length });
    } finally {
      sock.close();
    }
  }

  // ───────────────────────── leitor de QR (Android) ─────────────────────────
  const scans = {};
  let scanSeq = 0;
  window.__abScan = (id, value, error) => {
    const s = scans[id];
    if (!s) return;
    delete scans[id];
    if (error) s.reject(new Error("AppBridge.sync: " + error)); else s.resolve(value || null);
  };
  const canScan = () => !!window.NativeScanner;
  /** Abre o leitor do Android. Devolve o texto lido, ou null se o utilizador desistir. */
  function scan() {
    if (!canScan()) return Promise.reject(new Error("AppBridge.sync: este aparelho não lê códigos QR"));
    return new Promise((resolve, reject) => {
      const id = "s" + ++scanSeq;
      scans[id] = { resolve, reject };
      window.NativeScanner.scan(id);
    });
  }

  // ───────────────────────── janela pronta ─────────────────────────
  /** Mostra a janela de sincronização. Resolve com { sent, received, skipped }, ou null se for fechada. */
  function open(opts) {
    const o = options(opts);
    return new Promise((resolve) => {
      const box = document.createElement("div");
      const root = box.attachShadow({ mode: "open" });
      root.innerHTML = `<style>
        .back{position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:2147483647;display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif}
        .card{background:#fff;color:#111;border-radius:16px;padding:20px;width:min(340px,90vw);max-height:92vh;overflow:auto;text-align:center}
        h2{margin:0 0 12px;font-size:19px}
        button{display:block;width:100%;margin-top:10px;padding:12px;border:0;border-radius:10px;background:#2563eb;color:#fff;font-size:16px;cursor:pointer}
        button.quiet{background:#e5e7eb;color:#111}
        input{box-sizing:border-box;width:100%;margin-top:10px;padding:11px;border:1px solid #cbd5e1;border-radius:10px;font-size:14px}
        svg{width:100%;height:auto;margin-top:10px}
        p{margin:10px 0 0;font-size:14px;line-height:1.4;overflow-wrap:anywhere}
        code{display:block;font-size:11px;user-select:all;margin-top:6px;color:#475569}
      </style><div class="back"><div class="card"><h2>Sincronizar</h2><div class="body"></div><p class="state"></p><button class="quiet close">Fechar</button></div></div>`;
      const body = root.querySelector(".body"), state = root.querySelector(".state");
      let hosted = null, result = null, closed = false;
      const say = (text) => { state.textContent = text; };
      const button = (label, action) => {
        const b = document.createElement("button");
        b.textContent = label;
        b.addEventListener("click", action);
        body.appendChild(b);
        return b;
      };
      const show = (r) => {
        result = r;
        body.textContent = "";
        say(`Feito. Recebi ${r.received} e enviei ${r.sent}.` + (r.skipped ? ` ${r.skipped} não entraram.` : ""));
      };
      const problem = (e) => say(String((e && e.message) || e).replace("AppBridge.sync: ", ""));
      const connect = async (code) => {
        if (!code) return;
        say("A sincronizar…");
        try { show(await join(code, o)); } catch (e) { problem(e); }
      };
      button("Mostrar código", async () => {
        body.textContent = "";
        say("A preparar…");
        try {
          hosted = await host(o);
          if (closed) return hosted.close();
          body.innerHTML = hosted.svg;
          const text = document.createElement("code");
          text.textContent = hosted.code;
          body.appendChild(text);
          say("Lê este código no outro aparelho, na mesma rede Wi-Fi.");
          show(await hosted.done);
        } catch (e) {
          body.textContent = "";
          problem(e);
        }
      });
      if (canScan()) {
        button("Ler código", async () => { try { await connect(await scan()); } catch (e) { problem(e); } });
      }
      const input = document.createElement("input");
      input.placeholder = "Ou cola aqui o código";
      input.addEventListener("change", () => connect(input.value));
      body.appendChild(input);
      root.querySelector(".close").addEventListener("click", () => {
        closed = true;
        if (hosted && !result) hosted.close();
        box.remove();
        resolve(result);
      });
      document.body.appendChild(box);
    });
  }

  A.sync = { track: async (opts) => { await track(opts); }, open, host, join, scan, canScan, undo, qrSvg };
})();
