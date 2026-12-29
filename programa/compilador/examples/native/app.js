const $ = (id) => document.getElementById(id);
const log = (...a) => { const l = $("log"); l.textContent += a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ") + "\n"; l.scrollTop = l.scrollHeight; };
$("platform").textContent = AppBridge.platform();

let motor = null;
let contagem = null; // AbortController da contagem em curso
let ticks = 0;

async function abrir() {
  if (motor && !motor.closed) return motor;
  motor = await AppBridge.native("motor");
  $("estado").textContent = "a correr";
  motor.on("progresso", (d) => { $("barra").value = d.feito / d.total; });
  motor.on("tick", () => { ticks++; });
  motor.onExit((i) => { $("estado").textContent = "terminou (código " + i.code + ")"; log("onExit", i); });
  log("módulo pronto", motor.info);
  return motor;
}

function acao(id, fn) {
  $(id).addEventListener("click", async () => {
    try { await fn(); } catch (e) { log("✗", e.name + ": " + e.message, e.code ? "[" + e.code + "]" : ""); }
  });
}

acao("btn-abrir", abrir);
acao("btn-sistema", async () => log("sistema", await (await abrir()).call("sistema")));
acao("btn-somar", async () => log("1 + 2 =", await (await abrir()).call("somar", { a: 1, b: 2 })));
acao("btn-falhar", async () => log(await (await abrir()).call("falhar")));
acao("btn-contar", async () => {
  const m = await abrir();
  contagem = new AbortController();
  $("barra").value = 0;
  log("contar:", await m.call("contar", { ate: 20, passoMs: 100 }, { signal: contagem.signal }));
});
acao("btn-cancelar", async () => { if (contagem) contagem.abort(); });
acao("btn-timeout", async () => log(await (await abrir()).call("contar", { ate: 20, passoMs: 100 }, { timeout: 300 })));
acao("btn-rajada", async () => {
  const m = await abrir();
  ticks = 0;
  const t0 = performance.now();
  await m.call("rajada");
  setTimeout(() => log("rajada: " + ticks + " eventos em " + Math.round(performance.now() - t0) + " ms"), 300);
});
acao("btn-abortar", async () => log(await (await abrir()).call("abortar")));
acao("btn-parar", async () => { if (motor) { await motor.stop(); log("stop feito"); } });
