const $ = (id) => document.getElementById(id);
const log = (m) => { $("log").textContent = m + "\n" + $("log").textContent; };

$("platform").textContent = AppBridge.platform();
$("secure").textContent = window.isSecureContext ? "sim" : "NÃO";

// Persistência: sobrevive a limpar a cache do browser quando é app nativa.
const n = Number(localStorage.getItem("opens") || 0) + 1;
localStorage.setItem("opens", n);
$("count").textContent = n;

$("btn-notify").onclick = () => AppBridge.notify("Olá!", "Notificação vinda de " + AppBridge.platform());
$("btn-vibrate").onclick = () => AppBridge.vibrate(200);
$("btn-save").onclick = async () => {
  const where = await AppBridge.saveFile("hello.txt", "Olá do AppBuilder\n" + new Date().toISOString());
  log("guardado: " + (where || "(download do browser)"));
};
$("btn-sched").onclick = () => {
  AppBridge.schedule("teste", "Agendada", "Passou 1 minuto!", Date.now() + 60_000);
  log("agendada para daqui a 1 minuto (pode fechar a app)");
};
$("btn-daily").onclick = () => {
  AppBridge.schedule("diario", "Lembrete", "Notificação diária", Date.now() + 60_000, { repeat: "daily" });
  log("lembrete diário agendado");
};
$("btn-actions").onclick = () => {
  AppBridge.notify("Lembrete", "Toque ou escolha uma ação", {
    id: "demo", data: { origem: "exemplo", n: 1 },
    actions: [{ id: "abrir", title: "Abrir" }, { id: "adiar", title: "Adiar" }],
  });
};
$("btn-sql").onclick = async () => {
  try {
    const db = AppBridge.db("demo");
    await db.exec("CREATE TABLE IF NOT EXISTS cliques(id INTEGER PRIMARY KEY, quando TEXT)");
    await db.exec("INSERT INTO cliques(quando) VALUES (?)", [new Date().toISOString()]);
    const rows = await db.query("SELECT COUNT(*) AS n FROM cliques");
    log("sqlite: " + rows[0].n + " cliques guardados");
  } catch (e) { log("sqlite falhou: " + e.message); }
};
$("btn-share").onclick = () => AppBridge.share({ title: "AppBuilder", text: "Feito com AppBuilder", url: "https://exemplo.pt" });

AppBridge.onNotification((e) => log("notificação: id=" + e.id + " ação=" + (e.action || "(toque)") + " dados=" + JSON.stringify(e.data)));
AppBridge.onLink((e) => log("link: " + e.url));
AppBridge.onShare((e) => log("partilha: texto=" + JSON.stringify(e.text) + " ficheiros=" + e.files.map((f) => f.name + "(" + f.size + ")").join(",")));

$("btn-camera").onclick = async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true });
    $("video").srcObject = stream;
    $("video").hidden = false;
    await $("video").play();
    log("câmara ok");
  } catch (e) {
    log("câmara falhou: " + e.name);
  }
};
