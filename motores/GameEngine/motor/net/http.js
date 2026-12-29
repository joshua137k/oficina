// Pedidos HTTP (o HTTPRequest do Godot).

/**
 * const r = await pedir("https://exemplo.pt/recordes", { json: { pontos: 10 } });
 * if (r.ok) console.log(r.dados);
 * Nunca lança exceções por falha de rede: devolve { ok: false, estado: 0, erro }.
 * O servidor tem de permitir pedidos de outra origem (CORS).
 */
export async function pedir(
  url,
  { metodo = null, json = undefined, corpo = undefined, cabecalhos = {}, limite = 10000 } = {},
) {
  const controlo = new AbortController();
  const prazo = setTimeout(() => controlo.abort(), limite);
  try {
    const r = await fetch(url, {
      method: metodo ?? (json !== undefined || corpo !== undefined ? "POST" : "GET"),
      headers:
        json !== undefined ? { "Content-Type": "application/json", ...cabecalhos } : cabecalhos,
      body: json !== undefined ? JSON.stringify(json) : corpo,
      signal: controlo.signal,
    });
    const texto = await r.text();
    let dados = texto;
    if ((r.headers.get("content-type") || "").includes("json")) {
      try {
        dados = JSON.parse(texto);
      } catch {}
    }
    return { ok: r.ok, estado: r.status, dados, erro: r.ok ? null : `HTTP ${r.status}` };
  } catch (e) {
    return {
      ok: false,
      estado: 0,
      dados: null,
      erro: e.name === "AbortError" ? "tempo esgotado" : String(e.message ?? e),
    };
  } finally {
    clearTimeout(prazo);
  }
}
