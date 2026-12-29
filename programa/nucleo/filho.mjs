// Fala com outro MCP (stdio): é assim que a Oficina junta as ferramentas do motor, do AppBuilder e das animações.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

export class Filho {
  constructor(nome, ficheiro) {
    this.nome = nome;
    this.ficheiro = ficheiro;
    this.p = null;
    this.id = 0;
    this.espera = new Map();
    this.instrucoes = "";
  }
  async _abrir() {
    if (this.p) return this._pronto;
    const p = (this.p = spawn(process.execPath, [this.ficheiro], {
      stdio: ["pipe", "pipe", "ignore"],
      windowsHide: true,
    }));
    const cair = (e) => {
      if (this.p !== p) return;
      this.p = null;
      for (const x of this.espera.values())
        x.mal(
          new Error(`as ferramentas «${this.nome}» fecharam${e?.message ? ": " + e.message : ""}`),
        );
      this.espera.clear();
    };
    p.on("exit", () => cair());
    p.on("error", cair);
    p.stdin.on("error", () => {});
    createInterface({ input: p.stdout }).on("line", (l) => {
      let m;
      try {
        m = JSON.parse(l);
      } catch {
        return;
      }
      const e = this.espera.get(m.id);
      if (!e) return;
      this.espera.delete(m.id);
      m.error ? e.mal(new Error(m.error.message)) : e.ok(m.result);
    });
    this._pronto = this._pedir("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "oficina", version: "1" },
    }).then((r) => {
      this.instrucoes = r.instructions ?? "";
    });
    return this._pronto;
  }
  _pedir(method, params) {
    return new Promise((ok, mal) => {
      const id = ++this.id;
      this.espera.set(id, { ok, mal });
      this.p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  }
  async ferramentas() {
    await this._abrir();
    return (await this._pedir("tools/list", {})).tools;
  }
  async chamar(nome, args) {
    await this._abrir();
    return this._pedir("tools/call", { name: nome, arguments: args ?? {} });
  }
  fechar() {
    const p = this.p;
    this.p = null;
    p?.stdin.end();
    setTimeout(() => p?.kill(), 1500).unref();
  }
}
