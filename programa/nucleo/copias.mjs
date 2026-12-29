// As cópias de recuperação do editor (editor/recuperar.js), fora da pasta do projeto: ~/.oficina/recuperar/<projeto>/<ficheiro e sessão>.json
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { CASA } from "./caminhos.mjs";
import * as P from "./projetos.mjs";

const RAIZ = join(CASA, "recuperar");
const VIVA = 60000;
const pastaDe = (p) => join(RAIZ, p.id);
const nome = (caminho, sessao) =>
  createHash("sha1")
    .update(caminho + "\n" + sessao)
    .digest("hex")
    .slice(0, 20) + ".json";
const ler = (f) => {
  try {
    return JSON.parse(readFileSync(f, "utf8"));
  } catch {
    return null;
  }
};
const corre = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
};

/** sessoes: Map sessão → quantas ligações vivas tem neste núcleo. */
export function copias(sessoes) {
  const minhas = new Map(); // ficheiro -> sessão, das cópias escritas por este núcleo
  // a hora do ficheiro é o sinal de vida para outro núcleo (outra Oficina aberta, ou o MCP)
  const bater = setInterval(() => {
    const t = new Date();
    for (const [f, s] of minhas)
      if (sessoes.has(s))
        try {
          utimesSync(f, t, t);
        } catch {
          minhas.delete(f);
        }
  }, VIVA / 3);
  bater.unref();
  const aberta = (c, f) =>
    sessoes.has(c.sessao) ||
    (c.pid !== process.pid && corre(c.pid) && Date.now() - statSync(f).mtimeMs < VIVA);
  return {
    guardar(p, { caminho, texto, marca, sessao }) {
      P.dentro(p, caminho); // recusa caminhos fora do projeto
      if (typeof texto !== "string" || typeof sessao !== "string")
        throw new P.Erro("falta o texto ou a sessão");
      const d = pastaDe(p);
      const f = join(d, nome(caminho, sessao));
      mkdirSync(d, { recursive: true });
      writeFileSync(
        f + ".novo",
        JSON.stringify({ caminho, marca, sessao, pid: process.pid, quando: Date.now(), texto }),
        { mode: 0o600 },
      );
      renameSync(f + ".novo", f); // de uma vez: um corte a meio não estraga a anterior
      minhas.set(f, sessao);
      return true;
    },
    tirar(p, { caminho, sessao, antigas = false }) {
      const d = pastaDe(p);
      const f = join(d, nome(caminho, sessao));
      const quando = antigas ? ler(f)?.quando : null;
      minhas.delete(f);
      rmSync(f, { force: true });
      // a pessoa já decidiu sobre este ficheiro: as cópias mais velhas, de outros editores já fechados, não podem voltar a aparecer
      if (quando)
        for (const n of readdirSync(d)) {
          const g = join(d, n);
          const c = n.endsWith(".json") ? ler(g) : null;
          if (c?.caminho === caminho && c.quando <= quando && !aberta(c, g))
            rmSync(g, { force: true });
        }
      return true;
    },
    /** As que ficaram de editores já fechados, só a mais nova de cada ficheiro. mudou: o ficheiro já não é o de quando se começou. */
    listar(p) {
      const d = pastaDe(p);
      const l = new Map();
      if (!existsSync(d)) return [];
      for (const n of readdirSync(d)) {
        const f = join(d, n);
        const c = n.endsWith(".json") ? ler(f) : null;
        if (!c?.caminho || aberta(c, f)) continue;
        let disco = null;
        try {
          disco = P.ler(p, c.caminho);
        } catch {
          /* já não existe */
        }
        if (disco?.texto === c.texto) {
          rmSync(f, { force: true });
          continue;
        } // afinal está guardado
        if ((l.get(c.caminho)?.quando ?? 0) < c.quando)
          l.set(c.caminho, {
            caminho: c.caminho,
            sessao: c.sessao,
            quando: c.quando,
            texto: c.texto,
            mudou: !!disco && disco.marca !== c.marca,
          });
      }
      return [...l.values()].sort((a, b) => b.quando - a.quando);
    },
    parar() {
      clearInterval(bater);
    },
  };
}
