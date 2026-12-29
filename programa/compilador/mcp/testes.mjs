// Validação das apps compiladas pelo AppBuilder, para uma IA ver e conduzir a app:
//   windows  neste PC, inspecionada por CDP (porta só em 127.0.0.1)
//   android  no emulador deste PC (adb + CDP na versão de teste). Nunca usa telemóveis ligados.
//   linux    num desktop XFCE em Docker, por SSH na Tailscale (xdotool + xwd)
// Nada aqui escuta na rede: corre dentro do MCP (stdio). Só interno/Tailscale, por desenho.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

const SDK = process.env.ANDROID_HOME || path.join(os.homedir(), 'AppData', 'Local', 'Android', 'Sdk');
const ADB = path.join(SDK, 'platform-tools', 'adb.exe');
const EMULATOR = path.join(SDK, 'emulator', 'emulator.exe');
const SYS32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const SSH = path.join(SYS32, 'OpenSSH', 'ssh.exe');
const SCP = path.join(SYS32, 'OpenSSH', 'scp.exe');
const LINUX_HOST = process.env.APPBUILDER_LINUX_SSH || '';
const LINUX_BOX = process.env.APPBUILDER_LINUX_CONTAINER || 'linux_de_testes';
export const PLATFORMS = ['windows', 'android', 'linux'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function run(cmd, args, { input, timeout = 60000, binary = false, env, cwd } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { windowsHide: true, env, cwd, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    const out = [];
    const err = [];
    const timer = setTimeout(() => { child.kill(); reject(new Error(`Demorou demasiado: ${path.basename(cmd)}`)); }, timeout);
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      const o = Buffer.concat(out);
      resolve({ code, out: binary ? o : o.toString('utf8'), err: Buffer.concat(err).toString('utf8') });
    });
    if (input !== undefined) child.stdin.end(input);
  });
}

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

/* ───────────── PNG ───────────── */
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function pngChunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  let c = 0xffffffff;
  for (const b of body) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE((c ^ 0xffffffff) >>> 0);
  return Buffer.concat([len, body, crc]);
}
const pngSize = (png) => ({ w: png.readUInt32BE(16), h: png.readUInt32BE(20) });

// Captura X11 (xwd) -> PNG. Só TrueColor de 24/32 bits, que é o que o desktop usa.
export function xwdToPng(buf) {
  const be = buf.readUInt32BE(4) === 7;
  const u = (i) => (be ? buf.readUInt32BE(i * 4) : buf.readUInt32LE(i * 4));
  const [headerSize, width, height, byteOrder, bpp, bytesPerLine, nColors] = [u(0), u(4), u(5), u(7), u(11), u(12), u(19)];
  if (bpp !== 32 && bpp !== 24) throw new Error(`Captura com ${bpp} bits não suportada.`);
  const start = headerSize + nColors * 12;
  const step = bpp / 8;
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    for (let x = 0; x < width; x++) {
      const p = start + y * bytesPerLine + x * step;
      const q = row + 1 + x * 3;
      if (byteOrder === 0) { raw[q] = buf[p + 2]; raw[q + 1] = buf[p + 1]; raw[q + 2] = buf[p]; } else {
        const o = step === 4 ? 1 : 0;
        raw[q] = buf[p + o]; raw[q + 1] = buf[p + o + 1]; raw[q + 2] = buf[p + o + 2];
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib.deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0))]);
}

/* ───────────── CDP (Windows e Android) ───────────── */
async function cdpOpen(port, match, estado = () => '') {
  if (typeof WebSocket === 'undefined') throw new Error('Os testes precisam do Node.js 22 ou superior.');
  let page = null;
  let vistas = null;   // páginas que a inspeção listou (null = a inspeção nunca respondeu)
  let ultimoErro = '';
  const t0 = Date.now();
  // 60 s: o 1.º arranque de um .exe novo pode ser lento (antivírus a examiná-lo, WebView2 a criar o perfil)
  for (let i = 0; i < 120 && !page; i++) {
    const fim = estado();   // texto se o processo da app já terminou
    if (fim) break;
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(2000) })).json();
      vistas = list.map((p) => `${p.type}:${String(p.url).slice(0, 80)}`);
      page = list.find((p) => p.type === 'page' && match(p.url));
    } catch (e) { ultimoErro = String(e && e.message || e).slice(0, 80); /* ainda a arrancar */ }
    if (!page) await sleep(500);
  }
  if (!page) {
    const fim = estado();
    const porque = fim ? fim
      : vistas === null ? `a inspeção (porta ${port}) nunca respondeu${ultimoErro ? ' (' + ultimoErro + ')' : ''}: o WebView2 não abriu ou não aceitou a porta de depuração`
      : `a inspeção respondeu mas sem a página da app; páginas vistas: ${vistas.length ? vistas.join(', ') : '(nenhuma)'}`;
    throw new Error(`A página da app não apareceu para inspeção ao fim de ${Math.round((Date.now() - t0) / 1000)} s: ${porque}.`);
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', () => rej(new Error('Não consegui ligar à inspeção da página.')), { once: true });
  });
  const logs = [];
  const pending = new Map();
  let n = 0;
  // o favicon em falta não é um erro da app
  const add = (line) => { if (line.includes('/favicon.ico')) return; logs.push(line.slice(0, 600)); if (logs.length > 300) logs.shift(); };
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id) { const p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } return; }
    if (m.method === 'Runtime.consoleAPICalled') add(`[console.${m.params.type}] ${m.params.args.map((a) => a.value ?? a.description ?? a.type).join(' ')}`);
    if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; add(`[ERRO JS] ${d.exception?.description || d.text} (${d.url || ''}:${d.lineNumber})`); }
    if (m.method === 'Log.entryAdded') add(`[${m.params.entry.level}] ${m.params.entry.text} ${m.params.entry.url || ''}`);
  });
  const send = (method, params = {}, timeout = 15000) => new Promise((res, rej) => {
    const id = ++n;
    const timer = setTimeout(() => { pending.delete(id); rej(new Error(`A app não respondeu (${method}).`)); }, timeout);
    pending.set(id, { res: (v) => { clearTimeout(timer); res(v); }, rej: (e) => { clearTimeout(timer); rej(e); } });
    ws.send(JSON.stringify({ id, method, params }));
  });
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  // Não recarregamos a página: um reload a meio do arranque abortava a compilação de WebAssembly
  // («WebAssembly compilation aborted») e dava um erro falso. O Runtime.enable e o Log.enable já repetem
  // as mensagens e as exceções que aconteceram antes de nos ligarmos.
  await sleep(1000);

  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, 30000);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value === undefined ? r.result.description ?? null : r.result.value;
  };
  const locate = (selector, label) => evaluate(`(() => {
    const sel = ${JSON.stringify(selector || '')}, txt = ${JSON.stringify((label || '').toLowerCase())};
    const el = sel ? document.querySelector(sel)
      : [...document.querySelectorAll('button,a,input,label,summary,select,textarea,[role=button],[onclick]')]
          .find((e) => (e.innerText || e.value || e.getAttribute('aria-label') || e.placeholder || '').toLowerCase().includes(txt));
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, d: (el.innerText || el.value || el.tagName).slice(0, 60), w: r.width };
  })()`);
  const click = async (x, y) => {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };
  return { send, evaluate, locate, click, logs, type: (t) => send('Input.insertText', { text: t }), close: () => { try { ws.close(); } catch { /* já fechado */ } } };
}

async function tapDom(cdp, { seletor, texto }) {
  const el = await cdp.locate(seletor, texto);
  if (!el) throw new Error(`Não encontrei ${seletor ? `o seletor ${seletor}` : `um elemento com o texto «${texto}»`}.`);
  if (!el.w) throw new Error(`O elemento «${el.d}» está escondido.`);
  await cdp.click(el.x, el.y);
  return `Toquei em «${el.d}».`;
}

/* ───────────── Windows ───────────── */
async function openWindows(file) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'abteste-'));
  const port = await freePort();
  // Dados isolados (LOCALAPPDATA): o teste não toca nos dados reais da app.
  // Não mudar o USERPROFILE: com ele alterado o WebView2 deixa de responder à inspeção.
  const env = {
    ...process.env,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
    LOCALAPPDATA: path.join(dir, 'localappdata'),
  };
  fs.mkdirSync(env.LOCALAPPDATA);
  const child = spawn(file, [], { env, cwd: dir, stdio: 'ignore' });
  const kill = async () => {
    if (child.exitCode === null) await run(path.join(SYS32, 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F']).catch(() => {});
    for (let i = 0; i < 10; i++) { try { fs.rmSync(dir, { recursive: true, force: true }); break; } catch { await sleep(500); } }
  };
  let cdp;
  try { cdp = await cdpOpen(port, (u) => u.startsWith('http://127.0.0.1:'), () => (child.exitCode !== null ? `o processo da app terminou sozinho (código ${child.exitCode}); se abre e fecha logo, veja a pasta de dados em ${path.join(dir, 'localappdata')}` : '')); } catch (e) { await kill(); throw e; }
  let ratio = 1;
  return {
    alvo: 'windows',
    info: `Windows: ${path.basename(file)} (dados da app isolados; «guardar ficheiro» escreve nas Transferências reais)`,
    async screenshot() {
      ratio = Number(await cdp.evaluate('window.devicePixelRatio')) || 1;
      const r = await cdp.send('Page.captureScreenshot', { format: 'png' }, 20000);
      return Buffer.from(r.data, 'base64');
    },
    async tap(a) {
      if (a.seletor || a.texto) return tapDom(cdp, a);
      await cdp.click(a.x / ratio, a.y / ratio);
      return `Cliquei em (${a.x}, ${a.y}).`;
    },
    type: (t) => cdp.type(t),
    scroll: (dir) => cdp.evaluate(`window.scrollBy(0, ${dir === 'cima' ? '-' : ''}innerHeight * 0.7)`),
    js: (code) => cdp.evaluate(code),
    async logs() {
      return `${child.exitCode === null ? '[processo: a correr]' : `[processo: terminou com código ${child.exitCode}]`}\n${cdp.logs.join('\n') || '(consola sem mensagens)'}`;
    },
    errors: () => cdp.logs.filter((l) => /^\[(ERRO JS|error|console\.error)/.test(l)),
    async close() { cdp.close(); await kill(); },
  };
}

/* ───────────── Android (emulador) ───────────── */
const adb = (args, opt) => run(ADB, args, opt);
async function emulatorSerial() {
  const r = await adb(['devices']);
  return (r.out.match(/^(emulator-\d+)\s+device\s*$/m) || [])[1] || null;
}
async function ensureEmulator() {
  if (!fs.existsSync(ADB) || !fs.existsSync(EMULATOR)) throw new Error(`Não encontro o Android SDK em ${SDK}.`);
  let serial = await emulatorSerial();
  if (!serial) {
    const list = (await run(EMULATOR, ['-list-avds'])).out.split(/\r?\n/).filter((l) => /^[A-Za-z0-9_.-]+$/.test(l));
    const avd = process.env.APPBUILDER_AVD || list[0];
    if (!avd) throw new Error('Não há nenhum emulador criado (Android Studio → Device Manager).');
    spawn(EMULATOR, ['-avd', avd, '-no-boot-anim', '-no-audio'], { detached: true, stdio: 'ignore' }).unref();
  }
  for (let i = 0; i < 90; i++) {
    serial = await emulatorSerial();
    if (serial && (await adb(['-s', serial, 'shell', 'getprop', 'sys.boot_completed'])).out.trim() === '1') return serial;
    await sleep(3000);
  }
  throw new Error('O emulador não acabou de arrancar.');
}

async function openAndroid(file, cfg, opts) {
  const serial = await ensureEmulator();
  const s = (args, opt) => adb(['-s', serial, ...args], opt);
  const pkg = `${cfg.id}.teste`;
  if (!/^[a-z][a-z0-9_.]+$/.test(pkg)) throw new Error('id da app inválido.');
  const inst = await s(['install', '-r', file], { timeout: 180000 });
  if (!/Success/.test(inst.out)) throw new Error(`Falhou a instalação: ${(inst.out + inst.err).slice(0, 300)}`);
  if (opts.limpar) await s(['shell', 'pm', 'clear', pkg]);
  await s(['shell', 'input', 'keyevent', 'KEYCODE_WAKEUP']);
  await s(['shell', 'wm', 'dismiss-keyguard']);
  await s(['shell', 'am', 'force-stop', pkg]);
  await s(['logcat', '-c']);
  await s(['shell', 'am', 'start', '-n', `${pkg}/appbuilder.shell.MainActivity`]);
  let pid = '';
  for (let i = 0; i < 40 && !pid; i++) { await sleep(500); pid = (await s(['shell', 'pidof', pkg])).out.trim().split(/\s+/)[0] || ''; }
  if (!/^\d+$/.test(pid)) throw new Error('A app não arrancou no emulador.');
  const fwd = await s(['forward', 'tcp:0', `localabstract:webview_devtools_remote_${pid}`]);
  const port = Number(fwd.out.trim());
  let cdp = null;
  let cdpError = '';
  try { cdp = await cdpOpen(port, (u) => u.startsWith('https://appassets.androidplatform.net/')); } catch (e) { cdpError = e.message; }
  const needDom = () => { if (!cdp) throw new Error(`Sem inspeção da página (${cdpError}). Usa x/y.`); return cdp; };
  return {
    alvo: 'android',
    info: `Android (emulador ${serial}): ${path.basename(file)}, pacote ${pkg}`,
    async screenshot() { return (await s(['exec-out', 'screencap', '-p'], { binary: true, timeout: 30000 })).out; },
    async tap(a) {
      if (a.tecla) {
        await s(['shell', 'input', 'keyevent', a.tecla === 'voltar' ? 'KEYCODE_BACK' : 'KEYCODE_HOME']);
        return `Carreguei em ${a.tecla}.`;
      }
      if (a.seletor || a.texto) return tapDom(needDom(), a);
      await s(['shell', 'input', 'tap', String(a.x), String(a.y)]);
      return `Toquei em (${a.x}, ${a.y}).`;
    },
    type: (t) => needDom().type(t),
    async scroll(dir) {
      const [from, to] = dir === 'cima' ? ['600', '1700'] : ['1700', '600'];
      await s(['shell', 'input', 'swipe', '540', from, '540', to, '300']);
    },
    js: (code) => needDom().evaluate(code),
    async logs() {
      const alive = (await s(['shell', 'pidof', pkg])).out.trim();
      // só erros: os avisos do emulador são ruído que gasta contexto à IA
      const cat = (await s(['logcat', '-d', `--pid=${pid}`, '-v', 'brief', '*:E'], { timeout: 30000 })).out.split('\n')
        // fora o ruído; do carregador de ficheiros fica só a linha que diz qual falta (menos o favicon)
        .filter((l) => !/^-+ beginning|Pinning is deprecated|favicon\.ico/.test(l) && (!l.includes('WebViewAssetLoader') || l.includes('Error opening asset path')))
        .slice(-15).join('\n');
      const crash = (await s(['logcat', '-d', '-s', 'AndroidRuntime:E'])).out.split('\n').filter((l) => l.startsWith('E/')).slice(-15).join('\n');
      const notif = (await s(['shell', 'dumpsys', 'notification', '--noredact'], { timeout: 30000 })).out;
      const titles = [];
      let mine = false;
      for (const line of notif.split('\n')) {
        if (line.includes('NotificationRecord(')) mine = line.includes(`pkg=${pkg} `);
        const m = mine && line.match(/android\.(title|text)=String \((.*)\)\s*$/);
        if (m) titles.push(`${m[1]}: ${m[2]}`);
      }
      return [
        alive ? '[processo: a correr]' : '[processo: PAROU]',
        `--- consola da página:\n${cdp ? cdp.logs.join('\n') || '(sem mensagens)' : `(sem inspeção: ${cdpError})`}`,
        `--- notificações da app no sistema:\n${[...new Set(titles)].join('\n') || '(nenhuma)'}`,
        crash ? `--- FALHAS (AndroidRuntime):\n${crash}` : '',
        `--- logcat (erros):\n${cat.trim() || '(nada)'}`,
      ].filter(Boolean).join('\n');
    },
    errors: () => (cdp ? cdp.logs.filter((l) => /^\[(ERRO JS|error|console\.error)/.test(l)) : []),
    async close() {
      if (cdp) cdp.close();
      await s(['forward', '--remove', `tcp:${port}`]).catch(() => {});
      await s(['shell', 'am', 'force-stop', pkg]).catch(() => {});
    },
  };
}

/* ───────────── Linux (desktop XFCE em Docker, por SSH) ───────────── */
const sshArgs = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', LINUX_HOST];
async function remote(cmd, opt = {}) {
  const r = await run(SSH, [...sshArgs, cmd], opt);
  if (r.code === 255) throw new Error(`Não chego a ${LINUX_HOST}. Confirma a Tailscale.`);
  return r;
}

async function openLinux(file) {
  if (!/^[A-Za-z0-9._-]+$/.test(LINUX_BOX)) throw new Error('Nome do container inválido.');
  const dir = `/tmp/ab-teste-${crypto.randomBytes(6).toString('hex')}`;
  const box = LINUX_BOX;
  // nas duas pontas só entram valores gerados aqui (dir aleatório) ou validados: nada vindo da IA
  const inBox = (script) => `docker exec -u abc -e DISPLAY=:1 ${box} sh -c '${script}'`;
  const cleanup = () => remote(`docker exec ${box} sh -c 'pkill -xf ${dir}/app; sleep 1; rm -rf ${dir}'; rm -rf ${dir}`).catch(() => {});
  await remote(`mkdir -p ${dir}`);
  const cp = await run(SCP, ['-q', '-o', 'BatchMode=yes', file, `${LINUX_HOST}:${dir}/app`], { timeout: 180000 });
  if (cp.code !== 0) throw new Error(`Falhou a cópia para o desktop Linux: ${cp.err.slice(0, 200)}`);
  const setup = await remote(`docker exec ${box} mkdir -p ${dir}/data && docker cp ${dir}/app ${box}:${dir}/app && docker exec ${box} chmod -R 777 ${dir} && docker exec -d -u abc -e DISPLAY=:1 -e XDG_DATA_HOME=${dir}/data ${box} sh -c 'exec ${dir}/app > ${dir}/log.txt 2>&1'`, { timeout: 90000 });
  if (setup.code !== 0) { await cleanup(); throw new Error(`Falhou o arranque no desktop Linux: ${setup.err.slice(0, 300)}`); }
  const found = await remote(inBox(`for i in $(seq 1 30); do P=$(pgrep -xf ${dir}/app | head -1); [ -n "$P" ] && W=$(xdotool search --onlyvisible --pid $P 2>/dev/null | tail -1); [ -n "$W" ] && break; sleep 1; done; echo "$W"; tail -5 ${dir}/log.txt`), { timeout: 60000 });
  const win = (found.out.split('\n')[0] || '').trim();
  if (!/^\d+$/.test(win)) { await cleanup(); throw new Error(`A janela não apareceu no desktop Linux. Saída:\n${found.out.slice(0, 600)}`); }
  await sleep(2000);
  return {
    alvo: 'linux',
    info: `Linux (container ${box}): ${path.basename(file)}. Só capturas e coordenadas; sem inspeção da página.`,
    async screenshot() {
      const r = await remote(inBox(`xdotool windowactivate --sync ${win} 2>/dev/null; sleep 0.4; xwd -silent -id ${win}`), { binary: true, timeout: 60000 });
      if (r.code !== 0 || r.out.length < 200) throw new Error('Não consegui capturar a janela (a app fechou?). Vê appbuilder_registos.');
      return xwdToPng(r.out);
    },
    async tap(a) {
      if (a.seletor || a.texto) throw new Error('No Linux só há coordenadas: usa x e y da última captura.');
      // a pausa é precisa: o WebKit ignora um clique no mesmo instante em que o rato chega
      await remote(inBox(`xdotool windowactivate --sync ${win}; xdotool mousemove --window ${win} ${a.x} ${a.y}; sleep 0.3; xdotool click 1`));
      return `Cliquei em (${a.x}, ${a.y}).`;
    },
    // o texto vai por stdin, nunca na linha de comandos
    type: async (t) => { await remote(`docker exec -i -u abc -e DISPLAY=:1 ${box} xdotool type --delay 20 --file -`, { input: t }); },
    // roda do rato (botão 4 = cima, 5 = baixo) no meio da janela
    scroll: async (dir) => { await remote(inBox(`xdotool windowactivate --sync ${win}; xdotool mousemove --window ${win} 200 360 click --repeat 6 --delay 80 ${dir === 'cima' ? 4 : 5}`)); },
    js: async () => { throw new Error('No Linux não há inspeção da página. Usa o Windows ou o Android para appbuilder_js.'); },
    async logs() {
      const r = await remote(inBox(`pgrep -xf ${dir}/app >/dev/null && echo "[processo: a correr]" || echo "[processo: PAROU]"; tail -n 60 ${dir}/log.txt | grep -v libEGL; echo "--- bases de dados SQLite criadas:"; find ${dir}/data -name "*.db" -printf "%f %s bytes\\n"`));
      return r.out.trim();
    },
    errors: () => [],
    close: cleanup,
  };
}

/* ───────────── Ferramentas MCP ───────────── */
export const TEST_GUIDE = `Como validar uma app do AppBuilder (faz isto antes de dizeres que está pronta).

1. appbuilder_testar {pasta, alvo} para cada plataforma pedida (windows, android, linux). Compila, abre a app e mostra o ecrã.
   Se responder «a preparar», chama outra vez com os mesmos argumentos.
2. Arranque: o ecrã tem conteúdo (não está em branco), o título e o texto são os esperados.
3. appbuilder_registos {alvo}: não há [ERRO JS], o processo continua a correr.
4. Para CADA botão ou função da app: appbuilder_tocar (por texto ou seletor) e confirma o resultado no ecrã novo.
   No Windows e no Android confirma também o estado com appbuilder_js (ex.: document.querySelector("#total").textContent).
5. Persistência: se a app guarda dados, muda algo, appbuilder_js "location.reload()" e confirma que ficou.
6. Volta a ver appbuilder_registos no fim.
7. appbuilder_fechar.
8. Relatório: uma tabela por plataforma com o que testaste, o resultado e a prova. Escreve o que NÃO testaste.

Por plataforma:
- windows: abre uma janela no PC do utilizador (não mexe no rato). Os dados da app ficam isolados, mas «guardar
  ficheiro» e as notificações são reais (Transferências e Windows do utilizador): diz-lhe o que ficou lá.
  Os pedidos de permissão do Windows (câmara, microfone) não aparecem nas capturas.
- android: emulador deste PC (arranca sozinho; 1 a 2 min). Instala uma versão de teste «(teste)», à parte da real.
  Diálogos do sistema (permissões) não são da página: toca-lhes com x,y da captura. tecla "voltar" ou "inicio" disponíveis.
  Em appbuilder_registos aparecem as notificações que a app publicou. A vibração não se sente; a câmara é simulada.
  Usa limpar:true para começar como numa instalação nova.
- linux: um desktop XFCE em Docker, por SSH. Só capturas e cliques por x,y (da captura) e escrever texto. Sem DOM nem appbuilder_js.

Jogos e apps com estado medível: usa primeiro appbuilder_verificar {pasta, alvo: windows|android}. Faz o teste de fumo
(arranque, consola, ecrã, e para jogos do motor: erros, fps, tempo a avançar) e diz PASSOU ou FALHOU. Podes juntar
teclas e verificacoes (expressões JS). Depois confirma o aspeto com a captura e testa o resto à mão com appbuilder_tocar.

Notificações agendadas: agenda para daqui a 1 minuto, espera e confirma em appbuilder_registos (Android).
Nunca digas que passou sem teres visto o ecrã ou o valor.`;

const ALVO = { type: 'string', enum: PLATFORMS, description: 'Plataforma (pode omitir-se se só houver uma app aberta)' };
export const TEST_TOOLS = [
  { name: 'appbuilder_validar_guia', description: 'Explica como validar uma app em Windows, Android (emulador) e Linux antes de a dar como pronta. Lê isto antes de testar.', inputSchema: { type: 'object', properties: {} } },
  {
    name: 'appbuilder_testar',
    description: 'Compila (por omissão) e abre a app num ambiente de teste: windows (neste PC), android (emulador deste PC) ou linux (desktop XFCE interno). Devolve uma captura do ecrã e os erros. Se responder «a preparar», chama outra vez com os mesmos argumentos.',
    inputSchema: {
      type: 'object',
      properties: {
        pasta: { type: 'string', description: 'Caminho absoluto da pasta do projeto no PC' },
        alvo: { type: 'string', enum: PLATFORMS },
        compilar: { type: 'boolean', description: 'false = usa o que já está em dist\\ (padrão: true)' },
        limpar: { type: 'boolean', description: 'android: apaga os dados da app de teste antes de abrir' },
      },
      required: ['pasta', 'alvo'],
    },
  },
  {
    name: 'appbuilder_verificar',
    description: 'Teste de fumo automático (windows ou android): compila, abre, espera, e dá PASSOU ou FALHOU com a prova: página responde, consola sem erros, ecrã com conteúdo e, se for um jogo do motor, estatisticas.erros = 0, fps, tempo a avançar e arranque rápido. Podes enviar teclas e expressões JS que têm de dar verdadeiro. Devolve também uma captura. Se responder «a preparar», chama outra vez.',
    inputSchema: {
      type: 'object',
      properties: {
        pasta: { type: 'string', description: 'Caminho absoluto da pasta do projeto no PC' },
        alvo: { type: 'string', enum: ['windows', 'android'] },
        compilar: { type: 'boolean', description: 'false = usa o que já está em dist\\ (padrão: true)' },
        limpar: { type: 'boolean', description: 'android: apaga os dados da app de teste antes de abrir' },
        espera: { type: 'number', description: 'Segundos a esperar depois de abrir (1 a 30, padrão 4)' },
        fps_minimo: { type: 'number', description: 'Mínimo de fotogramas por segundo (padrão 30 no windows, 20 no android)' },
        jogo: { type: 'boolean', description: 'true = falha se a página não tiver o motor de jogos (window.__motor)' },
        teclas: { type: 'array', description: 'Teclas a carregar antes das verificações', items: { type: 'object', properties: { codigo: { type: 'string', description: 'ex.: KeyD, Space, ArrowRight' }, ms: { type: 'number', description: 'tempo carregada (padrão 300)' } }, required: ['codigo'] } },
        verificacoes: { type: 'array', description: 'Expressões JavaScript que têm de dar verdadeiro depois das teclas', items: { type: 'object', properties: { nome: { type: 'string' }, js: { type: 'string', description: 'ex.: window.__motor.estatisticas.fps > 30' } }, required: ['js'] } },
      },
      required: ['pasta', 'alvo'],
    },
  },
  { name: 'appbuilder_ecra', description: 'Nova captura do ecrã da app aberta.', inputSchema: { type: 'object', properties: { alvo: ALVO } } },
  {
    name: 'appbuilder_tocar',
    description: 'Interage com a app e devolve o ecrã novo. Toca por seletor CSS ou texto visível (windows/android) ou por x,y em píxeis da última captura. escrever: texto a escrever no campo com foco (depois do toque, se houver). rolar: baixo/cima, para chegar ao que está fora do ecrã. tecla: voltar/inicio (android).',
    inputSchema: {
      type: 'object',
      properties: { alvo: ALVO, seletor: { type: 'string' }, texto: { type: 'string' }, x: { type: 'integer' }, y: { type: 'integer' }, escrever: { type: 'string' }, rolar: { type: 'string', enum: ['baixo', 'cima'] }, tecla: { type: 'string', enum: ['voltar', 'inicio'] } },
    },
  },
  { name: 'appbuilder_js', description: 'Corre JavaScript dentro da página da app de teste (windows e android) e devolve o resultado. Serve para confirmar valores e estado.', inputSchema: { type: 'object', properties: { alvo: ALVO, codigo: { type: 'string' } }, required: ['codigo'] } },
  { name: 'appbuilder_registos', description: 'Consola, erros, estado do processo e (android) notificações publicadas pela app.', inputSchema: { type: 'object', properties: { alvo: ALVO } } },
  { name: 'appbuilder_fechar', description: 'Fecha a app de teste e limpa os dados temporários. Sem alvo fecha todas.', inputSchema: { type: 'object', properties: { alvo: ALVO } } },
];

/**
 * deps: { check(pasta) -> app.json, build(pasta, alvo, compilar) -> caminho do ficheiro, text(t, isError) }
 */
export function createTests(deps) {
  const sessions = new Map();
  const preparing = new Map();
  const open = { windows: openWindows, android: openAndroid, linux: openLinux };
  const { text } = deps;

  async function screen(session, note) {
    const png = await session.screenshot();
    const { w, h } = pngSize(png);
    const errors = session.errors();
    const lines = [note, session.info, `Captura ${w}x${h}; x,y contam em píxeis desta imagem.`,
      errors.length ? `ERROS na página (${errors.length}):\n${errors.slice(-5).join('\n')}` : (session.alvo === 'linux' ? 'Erros: ver appbuilder_registos.' : 'Sem erros de JavaScript na consola.')];
    return { content: [{ type: 'image', data: png.toString('base64'), mimeType: 'image/png' }, { type: 'text', text: lines.filter(Boolean).join('\n') }] };
  }

  function pick(alvo) {
    if (alvo) {
      const s = sessions.get(alvo);
      if (!s) throw new Error(`Não há app aberta em ${alvo}. Usa appbuilder_testar.`);
      return s;
    }
    if (sessions.size === 1) return sessions.values().next().value;
    throw new Error(sessions.size ? `Há várias apps abertas (${[...sessions.keys()].join(', ')}): indica o alvo.` : 'Não há nenhuma app aberta. Usa appbuilder_testar.');
  }

  // Compila (se for preciso) e abre a app. Devolve { s } com a sessão, ou { reply } com a resposta MCP a dar já.
  async function ensure(args) {
    const alvo = String(args.alvo || '');
    if (!PLATFORMS.includes(alvo)) return { reply: text('alvo tem de ser windows, android ou linux.', true) };
    let cfg;
    try { cfg = deps.check(args.pasta); } catch (e) { return { reply: text(e.message, true) }; }
    let job = preparing.get(alvo);
    if (job && job.pasta !== args.pasta) return { reply: text(`Ainda estou a preparar outra app em ${alvo}. Espera um pouco.`, true) };
    if (!job) {
      job = { pasta: args.pasta, done: false, error: null };
      preparing.set(alvo, job);
      job.promise = (async () => {
        const old = sessions.get(alvo);
        if (old) { sessions.delete(alvo); await old.close(); }
        const file = await deps.build(args.pasta, alvo, args.compilar !== false);
        sessions.set(alvo, await open[alvo](file, cfg, { limpar: args.limpar === true }));
      })().catch((e) => { job.error = e; }).finally(() => { job.done = true; });
    }
    await Promise.race([job.promise, sleep(45000)]);
    if (!job.done) return { reply: text(`A preparar ${alvo} (a compilar ou a arrancar). Chama a mesma ferramenta outra vez com os mesmos argumentos.`) };
    preparing.delete(alvo);
    if (job.error) return { reply: text(`Não consegui testar em ${alvo}: ${job.error.message}`, true) };
    return { s: sessions.get(alvo) };
  }

  async function test(args) {
    const r = await ensure(args);
    return r.reply || screen(r.s, 'App aberta.');
  }

  /**
   * Teste de fumo automático (windows e android): arranca, espera, lê o estado do motor (window.__motor),
   * carrega teclas, corre as verificações do chamador e dá «PASSOU» ou «FALHOU» com a prova.
   */
  async function verify(args) {
    const r = await ensure(args);
    if (r.reply) return r.reply;
    const s0 = r.s;
    // js() pode falhar logo (sem inspeção da página): trata o erro como falha da verificação, não como falha do teste
    const s = { ...s0, js: async (code) => s0.js(code) };
    if (s.alvo === 'linux') return text('No Linux não há inspeção da página: usa windows ou android para appbuilder_verificar.', true);
    const wait = Math.min(Math.max(Number(args.espera) || 4, 1), 30);
    const minFps = Number.isFinite(args.fps_minimo) ? args.fps_minimo : (s.alvo === 'android' ? 20 : 30);
    await sleep(wait * 1000);
    const rows = [];
    const check = (nome, ok, prova) => rows.push({ nome, ok, prova });

    // 1. a página arrancou
    const page = await s.js(`({ titulo: document.title, corpo: (document.body?.innerText || '').trim().length,
      canvas: !!document.querySelector('canvas'), motor: !!window.__motor })`).catch((e) => ({ erro: e.message }));
    check('A página responde', !page.erro, page.erro || `título «${page.titulo}», ${page.corpo} caracteres de texto, canvas: ${page.canvas}`);

    // 2. estado do motor de jogos (se for um jogo)
    let motor = null;
    if (page.motor) {
      motor = await s.js(`(async () => {
        const m = window.__motor, e = m.estatisticas || {};
        const t0 = typeof m.tempo === 'number' ? m.tempo : null;
        await new Promise((r) => setTimeout(r, 1000));
        const e1 = m.estatisticas || {};
        return { fps: e1.fps, erros: e1.erros, msArranque: e1.msArranque, msCpu: e1.msCpu, msFisica: e1.msFisica,
                 pausado: !!m.pausado, avancou: t0 === null ? null : m.tempo > t0 };
      })()`).catch((e) => ({ erro: e.message }));
      if (motor.erro) check('Estado do motor', false, motor.erro);
      else {
        check('Motor sem erros', motor.erros === 0, `estatisticas.erros = ${motor.erros}`);
        check(`Fotogramas por segundo ≥ ${minFps}`, motor.fps >= minFps, `fps = ${motor.fps}`);
        if (motor.avancou !== null) check('O tempo do jogo avança', motor.avancou || motor.pausado, `jogo.tempo ${motor.avancou ? 'avançou' : 'parado'}${motor.pausado ? ' (jogo em pausa)' : ''}`);
        check('Arranque rápido (< 5 s)', motor.msArranque < 5000, `msArranque = ${Math.round(motor.msArranque)} ms`);
      }
    } else if (args.jogo === true) {
      check('Existe window.__motor', false, 'a página não tem o motor de jogos');
    }

    // 3. teclas pedidas
    const keys = Array.isArray(args.teclas) ? args.teclas.slice(0, 20) : [];
    for (const k of keys) {
      const code = String(k.codigo || '').replace(/[^A-Za-z0-9]/g, '');
      const ms = Math.min(Math.max(Number(k.ms) || 300, 30), 5000);
      await s.js(`window.dispatchEvent(new KeyboardEvent('keydown', { code: '${code}', key: '${code}', bubbles: true }))`);
      await sleep(ms);
      await s.js(`window.dispatchEvent(new KeyboardEvent('keyup', { code: '${code}', key: '${code}', bubbles: true }))`);
    }
    if (keys.length) check(`Teclas enviadas (${keys.map((k) => k.codigo).join(', ')})`, true, 'keydown + keyup na window');

    // 4. verificações do chamador: expressões JS que têm de dar verdadeiro
    for (const v of (Array.isArray(args.verificacoes) ? args.verificacoes.slice(0, 30) : [])) {
      try {
        const val = await s.js(`(async () => (${String(v.js)}))()`);
        check(String(v.nome || v.js).slice(0, 80), Boolean(val) && val !== 'false', `valor: ${JSON.stringify(val)}`);
      } catch (e) { check(String(v.nome || v.js).slice(0, 80), false, e.message); }
    }

    // 5. consola e ecrã
    const errors = s.errors();
    check('Consola sem erros de JavaScript', errors.length === 0, errors.length ? errors.slice(-3).join(' | ') : '0 erros');
    const png = await s.screenshot();
    const { w, h } = pngSize(png);
    const density = png.length / (w * h);
    check('O ecrã tem conteúdo (não é uma cor só)', density > 0.004, `PNG de ${Math.round(png.length / 1024)} KB para ${w}x${h}`);

    const failed = rows.filter((x) => !x.ok);
    const lines = [`${failed.length ? 'FALHOU' : 'PASSOU'} em ${s.alvo}: ${rows.length - failed.length} de ${rows.length} verificações.`, '',
      ...rows.map((x) => `${x.ok ? '✓' : '✗'} ${x.nome} — ${x.prova}`), '',
      'Não verificado: o aspeto e a jogabilidade (vê a captura), outras plataformas, som e toque no ecrã.'];
    return { content: [{ type: 'image', data: png.toString('base64'), mimeType: 'image/png' }, { type: 'text', text: lines.join('\n') }] };
  }

  async function call(name, args) {
    if (name === 'appbuilder_validar_guia') return text(TEST_GUIDE);
    if (name === 'appbuilder_testar') return test(args);
    if (name === 'appbuilder_verificar') return verify(args);
    if (name === 'appbuilder_fechar') {
      const list = args.alvo ? [args.alvo] : [...sessions.keys()];
      const closed = [];
      for (const a of list) { const s = sessions.get(a); if (s) { sessions.delete(a); await s.close(); closed.push(a); } }
      return text(closed.length ? `Fechado: ${closed.join(', ')}.` : 'Não havia nada aberto.');
    }
    const s = pick(args.alvo);
    if (name === 'appbuilder_ecra') return screen(s);
    if (name === 'appbuilder_registos') return text(await s.logs());
    if (name === 'appbuilder_js') {
      const v = await s.js(String(args.codigo || ''));
      return text(typeof v === 'string' ? v.slice(0, 8000) : String(JSON.stringify(v, null, 1)).slice(0, 8000));
    }
    if (name === 'appbuilder_tocar') {
      const point = Number.isInteger(args.x) && Number.isInteger(args.y) && args.x >= 0 && args.y >= 0 && args.x < 20000 && args.y < 20000;
      let note = '';
      if (args.tecla || args.seletor || args.texto || point) {
        note = await s.tap({ seletor: args.seletor, texto: args.texto, x: point ? args.x : undefined, y: point ? args.y : undefined, tecla: args.tecla });
      } else if (!args.escrever && !args.rolar) {
        return text('Indica seletor, texto, x e y, rolar, tecla ou escrever.', true);
      }
      if (args.rolar) { await s.scroll(args.rolar === 'cima' ? 'cima' : 'baixo'); note += ` Rolei para ${args.rolar}.`; }
      if (args.escrever) { await sleep(300); await s.type(String(args.escrever)); note += ' Escrevi o texto.'; }
      await sleep(900);
      return screen(s, note.trim());
    }
    return null;
  }

  const closeAll = async () => { for (const s of sessions.values()) await s.close().catch(() => {}); sessions.clear(); };
  return { call, closeAll };
}
