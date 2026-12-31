// Os «olhos»: abre uma página no Chrome (ou Edge) sem janela, tira a imagem e recolhe a consola.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
// uma página com um ciclo sem fim nunca responde: quem espera por ela tem de poder desistir
const comLimite = (promessa, ms, seNao) => {
  let t;
  return Promise.race([
    promessa,
    new Promise((ok, mal) => {
      t = setTimeout(
        () => {
          try {
            ok(seNao());
          } catch (e) {
            mal(e);
          }
        },
        Math.max(0, ms),
      );
    }),
  ]).finally(() => clearTimeout(t));
};
const pf = process.env.ProgramFiles ?? "C:\\Program Files";
const pf86 = process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)";
const CHROME = [
  process.env.CHROME,
  join(pf, "Google/Chrome/Application/chrome.exe"),
  join(pf86, "Google/Chrome/Application/chrome.exe"),
  join(homedir(), "AppData/Local/Google/Chrome/Application/chrome.exe"),
  join(pf86, "Microsoft/Edge/Application/msedge.exe"),
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
];

// Cada perfil do Chrome ocupa dezenas de MB: os que ficam para trás enchem o disco.
const PREFIXO = "oficina-ver-";

/** @param {string} perfil @param {number} [tentativas] o Windows larga os ficheiros um pouco depois */
function apagarPerfil(perfil, tentativas = 10) {
  try {
    rmSync(perfil, { recursive: true, force: true, maxRetries: tentativas, retryDelay: 50 });
  } catch {
    /* ainda está aberto: apaga-o o próximo arranque */
  }
}

/** @param {number} processo @returns {boolean} */
function estaVivo(processo) {
  try {
    process.kill(processo, 0);
    return true;
  } catch (erro) {
    return erro.code === "EPERM";
  }
}

/** Os perfis de quem acabou sem os apagar (programa terminado à força, falhas). */
function apagarPerfisAbandonados() {
  for (const nome of readdirSync(tmpdir())) {
    if (!nome.startsWith(PREFIXO)) continue;
    const dono = Number(nome.slice(PREFIXO.length).split("-")[0]);
    if (Number.isInteger(dono) && dono > 0 && !estaVivo(dono))
      apagarPerfil(join(tmpdir(), nome), 0);
  }
}

/** Fecha o Chrome e apaga o perfil antes de voltar: quem chama pode acabar logo a seguir. */
function terminar({ p, perfil }) {
  if (p.exitCode === null && process.platform === "win32")
    spawnSync("taskkill", ["/pid", String(p.pid), "/t", "/f"], {
      stdio: "ignore",
      windowsHide: true,
    });
  else p.kill("SIGKILL");
  apagarPerfil(perfil);
}

let navegador = null;
let relogio = null;
async function arrancar() {
  const exe = CHROME.find((c) => c && existsSync(c));
  if (!exe) throw new Error("não encontrei o Chrome nem o Edge para tirar a imagem");
  apagarPerfisAbandonados();
  const perfil = mkdtempSync(join(tmpdir(), `${PREFIXO}${process.pid}-`));
  const p = spawn(
    exe,
    [
      ...(process.env.OFICINA_CHROME?.split(" ") ?? []),
      "--headless=new",
      "--remote-debugging-port=0",
      "--user-data-dir=" + perfil,
      "--no-first-run",
      "--no-default-browser-check",
      "--hide-scrollbars",
      "--mute-audio",
      "--enable-gpu",
      "--ignore-gpu-blocklist",
      "--autoplay-policy=no-user-gesture-required",
      "--disable-background-timer-throttling",
      "--disable-backgrounding-occluded-windows",
      "--disable-renderer-backgrounding",
      "about:blank",
    ],
    { stdio: "ignore", windowsHide: true },
  );
  const n = { p, perfil, porta: 0 };
  p.on("exit", () => {
    if (navegador === n) navegador = null;
    setTimeout(() => apagarPerfil(perfil), 500);
  });
  for (let i = 0; i < 100 && !n.porta; i++) {
    await pausa(100);
    try {
      n.porta = Number(readFileSync(join(perfil, "DevToolsActivePort"), "utf8").split("\n")[0]);
    } catch {
      /* ainda não */
    }
  }
  if (!n.porta) {
    terminar(n);
    throw new Error("o Chrome não abriu");
  }
  return n;
}
export function fechar() {
  clearTimeout(relogio);
  if (navegador) terminar(navegador);
  navegador = null;
}
process.on("exit", fechar);

/**
 * Uma página aberta: { pedir, avaliar, imagem, tecla, consola, fechar }.
 * quadros: true segue também os iframes de outras origens (o jogo e a vista dentro do editor): em(/parte do endereço/, js) corre lá dentro.
 */
export async function abrir(
  url,
  { largura = 1280, altura = 720, escala = 1, movel = false, quadros = false } = {},
) {
  clearTimeout(relogio);
  navegador ??= await arrancar();
  const alvo = await (
    await fetch(`http://127.0.0.1:${navegador.porta}/json/new?about:blank`, { method: "PUT" })
  ).json();
  const ws = new WebSocket(alvo.webSocketDebuggerUrl);
  const espera = new Map();
  const consola = [];
  await new Promise((r, m) => {
    ws.onopen = r;
    ws.onerror = () => m(new Error("não consegui falar com o Chrome"));
  });
  const dentro = new Map(); // sessão -> { id, url } de cada iframe de outra origem
  let id = 0;
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) {
      const e = espera.get(d.id);
      espera.delete(d.id);
      d.error ? e?.mal(new Error(d.error.message)) : e?.ok(d.result);
      return;
    }
    if (d.method === "Target.attachedToTarget") {
      const t = d.params.targetInfo;
      if (t.type === "iframe") {
        dentro.set(d.params.sessionId, { id: t.targetId, url: t.url });
        for (const [m, p] of [["Runtime.enable"], ["Log.enable"], SEGUIR])
          pedir(m, p, d.params.sessionId).catch(() => {});
      }
    }
    if (d.method === "Target.detachedFromTarget") {
      dentro.delete(d.params.sessionId);
      for (const [i, e] of espera)
        if (e.sessao === d.params.sessionId) {
          espera.delete(i);
          e.mal(new Error("o quadro fechou"));
        }
    }
    if (d.method === "Target.targetInfoChanged")
      for (const q of dentro.values())
        if (q.id === d.params.targetInfo.targetId) q.url = d.params.targetInfo.url;
    if (d.method === "Runtime.consoleAPICalled")
      consola.push({
        tipo: d.params.type === "error" ? "erro" : d.params.type === "warning" ? "aviso" : "info",
        texto: d.params.args.map((a) => a.value ?? a.description ?? "").join(" "),
      });
    if (d.method === "Runtime.exceptionThrown")
      consola.push({
        tipo: "erro",
        texto: d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text,
      });
    if (d.method === "Log.entryAdded" && d.params.entry.level === "error")
      consola.push({ tipo: "erro", texto: `${d.params.entry.text} ${d.params.entry.url ?? ""}` });
    if (d.method === "Page.javascriptDialogOpening")
      pedir("Page.handleJavaScriptDialog", { accept: true }).catch(() => {});
    if (consola.length > 500) consola.splice(0, 250);
  };
  const SEGUIR = [
    "Target.setAutoAttach",
    { autoAttach: true, waitForDebuggerOnStart: false, flatten: true },
  ];
  const pedir = (method, params = {}, sessao) =>
    new Promise((ok, mal) => {
      espera.set(++id, { ok, mal, sessao });
      ws.send(JSON.stringify({ id, method, params, sessionId: sessao }));
    });
  const correr = async (js, sessao) => {
    const r = await pedir(
      "Runtime.evaluate",
      { expression: js, awaitPromise: true, returnByValue: true },
      sessao,
    );
    if (r.exceptionDetails)
      throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result?.value;
  };
  await Promise.all([pedir("Page.enable"), pedir("Runtime.enable"), pedir("Log.enable")]);
  await pedir("Emulation.setDeviceMetricsOverride", {
    width: largura,
    height: altura,
    deviceScaleFactor: escala,
    mobile: movel,
  });
  if (movel)
    await pedir("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  if (quadros) {
    await pedir("Target.setDiscoverTargets", { discover: true }).catch(() => {});
    await pedir(...SEGUIR);
  }
  await pedir("Page.navigate", { url });
  await pedir("Page.bringToFront").catch(() => {});
  return {
    pedir,
    consola,
    avaliar: (js) => correr(js),
    /** Corre dentro do último iframe de outra origem com este endereço. */
    em(qual, js) {
      const s = [...dentro].filter(([, q]) => qual.test(q.url)).at(-1)?.[0];
      return s
        ? correr(js, s)
        : Promise.reject(
            new Error(
              "não há esse quadro: " +
                qual +
                " em " +
                [...dentro.values()].map((q) => q.url).join(" "),
            ),
          );
    },
    async ate(js, ms = 20000, qual = null) {
      const fim = Date.now() + ms;
      for (;;) {
        try {
          const v = await comLimite(
            qual ? this.em(qual, js) : this.avaliar(js),
            fim - Date.now(),
            () => null,
          );
          if (v) return v;
        } catch {
          /* a página está a mudar */
        }
        if (Date.now() > fim) return null;
        await pausa(100);
      }
    },
    async imagem(ms = 30000) {
      return Buffer.from(
        (
          await comLimite(pedir("Page.captureScreenshot", { format: "png" }), ms, () => {
            throw new Error("a página não responde: há código preso num ciclo sem fim");
          })
        ).data,
        "base64",
      );
    },
    async tecla(code, ms = 60) {
      const key = code === "Space" ? " " : code.replace(/^Key|^Digit/, "");
      const base = {
        code,
        key: key.length === 1 ? key.toLowerCase() : key,
        windowsVirtualKeyCode:
          code === "Space"
            ? 32
            : key.length === 1
              ? key.toUpperCase().charCodeAt(0)
              : ({
                  ArrowLeft: 37,
                  ArrowUp: 38,
                  ArrowRight: 39,
                  ArrowDown: 40,
                  Enter: 13,
                  Escape: 27,
                  Tab: 9,
                  Delete: 46,
                  ShiftLeft: 16,
                }[code] ?? 0),
      };
      await pedir("Input.dispatchKeyEvent", { type: "keyDown", ...base });
      await pausa(ms);
      await pedir("Input.dispatchKeyEvent", { type: "keyUp", ...base });
    },
    async rato(tipo, x, y, extra = {}) {
      await pedir("Input.dispatchMouseEvent", {
        type: {
          mover: "mouseMoved",
          descer: "mousePressed",
          subir: "mouseReleased",
          roda: "mouseWheel",
        }[tipo],
        x,
        y,
        button: tipo === "mover" && !extra.buttons ? "none" : "left",
        clickCount: tipo === "mover" ? 0 : 1,
        ...extra,
      });
    },
    async fechar() {
      try {
        await fetch(`http://127.0.0.1:${navegador?.porta}/json/close/${alvo.id}`);
      } catch {
        /* já fechou */
      }
      ws.close();
      clearTimeout(relogio);
      relogio = setTimeout(fechar, 60000);
      relogio.unref?.();
    },
  };
}
export { pausa };
