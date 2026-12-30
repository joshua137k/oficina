// Painel HTML embutido para o utilizador ver o estado da ponte e configurar o Application ID do Discord.
pub const PAGINA: &str = r#"<!doctype html>
<html lang="pt">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Oficina Discord Bridge</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #171a20;
      --card: #1f242d;
      --border: #313846;
      --text: #eef1f6;
      --muted: #9aa3b2;
      --accent: #f0883e;
      --ok: #3fb950;
      --warn: #d29922;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      background: var(--bg);
      color: var(--text);
      font-family: system-ui, -apple-system, sans-serif;
      display: grid;
      place-items: center;
      padding: 24px;
    }
    main {
      width: min(560px, 100%);
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 24px;
      display: flex;
      flex-direction: column;
      gap: 18px;
    }
    h1 { margin: 0; font-size: 22px; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .badge {
      font-size: 13px;
      font-weight: 600;
      padding: 4px 10px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--bg);
    }
    .badge.ok { color: var(--ok); border-color: rgba(63,185,80,0.45); }
    .badge.warn { color: var(--warn); border-color: rgba(210,153,34,0.45); }
    .bloco {
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .rotulo { font-size: 12px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .valor { font-size: 16px; font-weight: 600; }
    .sub { font-size: 14px; color: var(--muted); }
    label { font-size: 14px; color: var(--muted); display: flex; flex-direction: column; gap: 6px; }
    input {
      background: var(--bg);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 10px 12px;
      font-size: 15px;
      font-family: ui-monospace, Consolas, monospace;
    }
    .acoes { display: flex; flex-wrap: wrap; gap: 10px; }
    button {
      padding: 10px 16px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--text);
      font-weight: 600;
      font-size: 14px;
      cursor: pointer;
    }
    button.primario { background: var(--accent); border-color: var(--accent); color: #14171c; }
    button.perigo { color: #f87171; border-color: rgba(248,113,113,0.35); margin-left: auto; }
    button:hover { filter: brightness(1.08); }
    .linha-toggle {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      cursor: pointer;
      flex-direction: row;
      color: var(--text);
    }
    .linha-toggle input[type="checkbox"] {
      width: 20px;
      height: 20px;
      accent-color: var(--accent);
      cursor: pointer;
    }
    .erro { color: #f87171; font-size: 13px; min-height: 18px; }
  </style>
</head>
<body>
  <main>
    <h1>
      <span>Oficina Discord</span>
      <span id="badge" class="badge warn">A ligar...</span>
    </h1>
    <p class="sub" style="margin:0">
      Mostra automaticamente no Discord os jogos feitos na Oficina que abres no navegador.
      Podes fechar este separador — o programa fica discreto na bandeja junto ao relógio do Windows.
    </p>

    <div class="bloco">
      <span class="rotulo">Jogo atual</span>
      <div id="jogo" class="valor">Nenhum jogo da Oficina detetado</div>
      <div id="detalhe" class="sub">Abre um jogo feito na Oficina (ex.: Dobre) no navegador.</div>
    </div>

    <div class="bloco">
      <label class="linha-toggle">
        <span>
          <strong>Iniciar automaticamente com o Windows</strong><br>
          <span class="sub">Arranca em segundo plano quando ligas o PC (sem abrir janelas).</span>
        </span>
        <input id="chkArranque" type="checkbox">
      </label>
    </div>

    <label>
      Discord Application ID (padrão para jogos sem ID próprio)
      <input id="appId" type="text" placeholder="Ex.: 1234567890123456789">
    </label>

    <div class="acoes">
      <button type="button" class="primario" id="btGuardar">Guardar ID</button>
      <button type="button" id="btTestar">Testar «Dobre»</button>
      <button type="button" id="btLimpar">Limpar estado</button>
      <button type="button" class="perigo" id="btSair">Encerrar</button>
    </div>
    <div id="erro" class="erro"></div>
  </main>

  <script>
    const elBadge = document.getElementById("badge");
    const elJogo = document.getElementById("jogo");
    const elDetalhe = document.getElementById("detalhe");
    const elAppId = document.getElementById("appId");
    const elChkArranque = document.getElementById("chkArranque");
    const elErro = document.getElementById("erro");
    let preenchido = false;

    async function atualizar() {
      try {
        const r = await fetch("/estado");
        const e = await r.json();
        elBadge.textContent = e.discordLigado ? "Discord ligado" : "A aguardar Discord";
        elBadge.className = "badge " + (e.discordLigado ? "ok" : "warn");
        elChkArranque.checked = Boolean(e.iniciarComWindows);
        if (!preenchido && e.appIdPadrao) {
          elAppId.value = e.appIdPadrao;
          preenchido = true;
        }
        if (e.jogo) {
          elJogo.textContent = e.jogo;
          elDetalhe.textContent = [e.detalhe, e.estado].filter(Boolean).join(" · ") || "Em jogo no navegador";
        } else {
          elJogo.textContent = "Nenhum jogo da Oficina detetado";
          elDetalhe.textContent = "Abre um jogo feito na Oficina (ex.: Dobre) no navegador.";
        }
        elErro.textContent = e.erro || "";
      } catch {
        elBadge.textContent = "Desligado";
        elBadge.className = "badge warn";
      }
    }

    elChkArranque.onchange = async () => {
      const r = await fetch("/arranque", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ativo: elChkArranque.checked }),
      });
      const j = await r.json().catch(() => ({}));
      if (!j.ok && j.erro) elErro.textContent = j.erro;
      atualizar();
    };

    document.getElementById("btSair").onclick = async () => {
      await fetch("/sair", { method: "POST" }).catch(() => {});
      elBadge.textContent = "Encerrado";
      elBadge.className = "badge warn";
    };

    document.getElementById("btGuardar").onclick = async () => {
      await fetch("/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appId: elAppId.value.trim() }),
      });
      atualizar();
    };

    document.getElementById("btTestar").onclick = async () => {
      await fetch("/presenca", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jogo: "Dobre",
          detalhe: "Na Praça da Cidade",
          estado: "A jogar no navegador (Oficina)",
        }),
      });
      atualizar();
    };

    document.getElementById("btLimpar").onclick = async () => {
      await fetch("/limpar", { method: "POST" });
      atualizar();
    };

    atualizar();
    setInterval(atualizar, 2000);
  </script>
</body>
</html>
"#;
