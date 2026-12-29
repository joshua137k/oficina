// CSV: ler e escrever. Aceita vírgula ou ponto e vírgula, e vírgula decimal quando o separador é o ponto e vírgula (Excel em português).
export function lerCsv(texto) {
  texto = texto.replace(/^\uFEFF/, "");
  const primeira = texto.split(/\r?\n/, 1)[0], sep = (primeira.match(/;/g)?.length ?? 0) > (primeira.match(/,/g)?.length ?? 0) ? ";" : ",", linhas = [];
  let l = [], c = "", aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const x = texto[i];
    if (aspas) { if (x !== '"') c += x; else if (texto[i + 1] === '"') { c += '"'; i++; } else aspas = false; }
    else if (x === '"') aspas = true;
    else if (x === sep) { l.push(c); c = ""; }
    else if (x === "\n") { l.push(c); linhas.push(l); l = []; c = ""; }
    else if (x !== "\r") c += x;
  }
  if (c || l.length) { l.push(c); linhas.push(l); }
  const numero = (s) => { const t = s.trim(), n = Number(sep === ";" ? t.replace(",", ".") : t); return t !== "" && Number.isFinite(n) ? n : t; };
  const [cab = [], ...resto] = linhas.filter((r) => r.some((q) => q.trim() !== ""));
  resto.forEach((r, i) => { if (r.length !== cab.length) throw new Error(`CSV: a linha ${i + 2} tem ${r.length} colunas e o cabeçalho tem ${cab.length}`); });
  return { colunas: cab.map((q) => q.trim()), linhas: resto.map((r) => r.map(numero)) };
}
export function escreverCsv(colunas, linhas) {
  const q = (v) => { const s = v === null || v === undefined || Number.isNaN(v) ? "" : String(v); return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return "\uFEFF" + [colunas, ...linhas].map((l) => l.map(q).join(",")).join("\r\n") + "\r\n";
}
