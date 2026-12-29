#!/usr/bin/env node
// Cria e valida modelos 3D com o Blender (modo de fundo) para o motor. Sem dependências.
//   node ferramentas/blender/blender.mjs info
//   node ferramentas/blender/blender.mjs modelo <script.py> --saida <modelo.glb> [--previa <png>] [--vistas frente,lado,cima,3/4] [--quadro 12]
//   node ferramentas/blender/blender.mjs validar <modelo.glb> [--previa <png>]
//   node ferramentas/blender/blender.mjs converter <modelo.fbx|obj|stl|ply|dae|usd|gltf> --saida <modelo.glb> [--previa <png>]
// Variável BLENDER = caminho do blender.exe (se não for encontrado sozinho).
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));

export function acharBlender() {
  const candidatos = [process.env.BLENDER];
  for (const base of [
    process.env.ProgramFiles,
    process.env["ProgramFiles(x86)"],
    join(process.env.LOCALAPPDATA || "", "Programs"),
  ]) {
    const pasta = base && join(base, "Blender Foundation");
    if (pasta && existsSync(pasta)) {
      // da versão mais recente para a mais antiga
      for (const d of readdirSync(pasta).sort((a, b) =>
        b.localeCompare(a, undefined, { numeric: true }),
      ))
        candidatos.push(join(pasta, d, "blender.exe"));
    }
  }
  candidatos.push("/usr/bin/blender", "/Applications/Blender.app/Contents/MacOS/Blender");
  const achado = candidatos.find((c) => c && existsSync(c));
  if (achado) return achado;
  const r = spawnSync("blender", ["--version"], { encoding: "utf8" });
  if (r.status === 0) return "blender";
  throw new Error(
    "Não encontrei o Blender. Instala-o ou define a variável BLENDER com o caminho do blender.exe.",
  );
}

/** Corre o Blender com um pedido e devolve o relatório. Lança se o Blender falhar. */
export function executarBlender(pedido, { tempoMax = 180000 } = {}) {
  const exe = acharBlender();
  // o Blender não entende nomes curtos do Windows (UTILIZ~1): usa o caminho real dos ficheiros que já existem
  const real = (c) => (c && existsSync(c) ? realpathSync.native(c) : c);
  pedido = { ...pedido, script: real(pedido.script), importar: real(pedido.importar) };
  const pasta = mkdtempSync(join(tmpdir(), "motor-blender-"));
  const relatorio = join(pasta, "relatorio.json");
  try {
    const r = spawnSync(
      exe,
      ["-b", "--factory-startup", "--python-exit-code", "1", "--python", join(aqui, "executar.py")],
      {
        encoding: "utf8",
        timeout: tempoMax,
        windowsHide: true,
        maxBuffer: 20e6,
        env: { ...process.env, MOTOR_BLENDER_PEDIDO: JSON.stringify({ ...pedido, relatorio }) },
      },
    );
    if (r.error) throw new Error(`o Blender não correu: ${r.error.message}`);
    const rel = existsSync(relatorio) ? JSON.parse(readFileSync(relatorio, "utf8")) : null;
    if (!rel)
      throw new Error(
        `o Blender terminou sem relatório (código ${r.status}):\n${(r.stderr || r.stdout || "").slice(-1500)}`,
      );
    rel.versao = (r.stdout.match(/Blender (\d+\.\d+(?:\.\d+)?)/) || [])[1] ?? null;
    return rel;
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
}

export function resumo(rel) {
  if (!rel.ok) return `FALHOU\n${rel.erro}`;
  const m = rel.modelo;
  const l = [`OK${rel.versao ? ` (Blender ${rel.versao})` : ""}`];
  if (rel.ficheiro)
    l.push(`Ficheiro: ${rel.ficheiro} (${Math.round(rel.tamanho_bytes / 1024)} KB)`);
  l.push(
    `Triângulos: ${m.triangulos} · malhas: ${m.malhas.length} · ossos: ${m.ossos} · animações: ${m.animacoes.join(", ") || "nenhuma"}`,
  );
  l.push(
    `Materiais: ${m.materiais.join(", ") || "nenhum"} · texturas: ${m.texturas.join(", ") || "nenhuma"}`,
  );
  if (m.caixa) l.push(`Tamanho (m): ${m.caixa.tamanho.join(" × ")}`);
  l.push(m.avisos.length ? "AVISOS:\n- " + m.avisos.join("\n- ") : "Sem avisos para o motor.");
  if (rel.previa_erro) l.push(`Pré-visualização falhou: ${rel.previa_erro}`);
  return l.join("\n");
}

function argumentos(lista) {
  const pos = [];
  const opc = {};
  for (let i = 0; i < lista.length; i++) {
    if (lista[i].startsWith("--")) opc[lista[i].slice(2)] = lista[++i];
    else pos.push(lista[i]);
  }
  return { pos, opc };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, ...resto] = process.argv.slice(2);
  const { pos, opc } = argumentos(resto);
  const abs = (p) => (isAbsolute(p) ? p : resolve(process.cwd(), p));
  try {
    if (cmd === "info") {
      const exe = acharBlender();
      console.log(
        `Blender: ${exe}\n${spawnSync(exe, ["--version"], { encoding: "utf8" }).stdout.split("\n")[0]}`,
      );
    } else if (cmd === "modelo" && pos[0] && opc.saida) {
      const rel = executarBlender({
        script: abs(pos[0]),
        saida: abs(opc.saida),
        previa: opc.previa && abs(opc.previa),
        vistas: opc.vistas?.split(","),
        quadro: opc.quadro && Number(opc.quadro),
      });
      console.log(resumo(rel));
      process.exit(rel.ok ? 0 : 1);
    } else if (cmd === "converter" && pos[0] && opc.saida) {
      const rel = executarBlender({
        importar: abs(pos[0]),
        saida: abs(opc.saida),
        previa: opc.previa && abs(opc.previa),
        vistas: opc.vistas?.split(","),
        quadro: opc.quadro && Number(opc.quadro),
      });
      console.log(resumo(rel));
      process.exit(rel.ok ? 0 : 1);
    } else if (cmd === "validar" && pos[0]) {
      const rel = executarBlender({
        importar: abs(pos[0]),
        previa: opc.previa && abs(opc.previa),
        vistas: opc.vistas?.split(","),
        quadro: opc.quadro && Number(opc.quadro),
      });
      console.log(resumo(rel));
      process.exit(rel.ok ? 0 : 1);
    } else {
      console.log(
        "uso:\n  info\n  modelo <script.py> --saida <modelo.glb> [--previa <png>] [--vistas frente,lado,cima,3/4] [--quadro n]\n  validar <modelo.glb> [--previa <png>]\n  converter <fbx|obj|stl|ply|dae|usd|gltf> --saida <modelo.glb> [--previa <png>]",
      );
      process.exit(2);
    }
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
