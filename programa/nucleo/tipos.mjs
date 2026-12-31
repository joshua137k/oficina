// Os tipos de nó próprios de um projeto (os «modulos» do projeto.json). É código do projeto: corre noutro processo, só com
// licença para ler a pasta dele, e com um limite de tempo. Se falhar, ficam os tipos do motor e um aviso a dizer porquê.
import { spawn } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { MOTOR, NUCLEO } from "./caminhos.mjs";
import * as P from "./projetos.mjs";

const FILHO = join(NUCLEO, "tipos-filho.mjs");
/** O que o processo à parte precisa de ler para um projeto sem motor/ usar o da Oficina. */
const LIGAR = [
  join(MOTOR, "motor", "*"),
  ...["ligar-ao-motor.mjs", "partilhado.mjs"].map((nome) => join(MOTOR, "ferramentas", nome)),
];
const LIMITE = 8000;
const boa = (e) =>
  e &&
  typeof e === "object" &&
  typeof e.tipo === "string" &&
  (e.tipo !== "opcao" || Array.isArray(e.opcoes)) &&
  (e.tipo !== "vetor" || Array.isArray(e.valor));

/**
 * { tipos: [{ nome, props, sinais, metodos, descricao, grupo }], avisos: [texto], preso: módulo que nunca acaba | null, guioes }
 * guioes (lista de ficheiros): lê também estes guiões, e devolve em «guioes» um Map: ficheiro -> { props, sinais, metodos } | { erro, grave }.
 */
export async function tiposDoProjeto(p, limite = LIMITE, guioes = []) {
  const r = { tipos: [], avisos: [], preso: null, guioes: new Map() };
  let j;
  try {
    j = JSON.parse(P.ler(p, "projeto.json").texto);
  } catch (e) {
    if (e.codigo !== 404) r.avisos.push("não li o projeto.json: " + e.message);
    return r;
  }
  if (!Array.isArray(j.modulos ?? [])) {
    r.avisos.push("«modulos» no projeto.json tem de ser uma lista de ficheiros .js");
    return r;
  }
  const bons = [];
  for (const m of j.modulos ?? []) {
    try {
      if (!existsSync(P.resolver(p, m))) throw new Error("o ficheiro não existe");
      bons.push(m);
    } catch (e) {
      r.avisos.push(`não li o módulo ${JSON.stringify(m)}: ${e.message}`);
    }
  }
  if (!bons.length && !guioes.length) return r;

  const pasta = realpathSync(p.pasta);
  const fecha = process.allowedNodeEnvironmentFlags.has("--permission")
    ? ["--permission", ...[join(pasta, "*"), FILHO, ...LIGAR].map((c) => "--allow-fs-read=" + c)]
    : [];
  // só o que o Windows precisa: as variáveis de ambiente de quem usa a Oficina não são da conta do projeto
  const env = Object.fromEntries(
    ["SystemRoot", "windir", "PATH", "TEMP", "TMP"]
      .filter((k) => process.env[k])
      .map((k) => [k, process.env[k]]),
  );
  let atual = null;
  let acabou = false;
  let stderr = "";
  await new Promise((ok) => {
    const f = spawn(
      process.execPath,
      ["--no-warnings", ...fecha, FILHO, pasta, JSON.stringify(bons), JSON.stringify(guioes)],
      { cwd: pasta, env, windowsHide: true, stdio: ["ignore", "ignore", "pipe", "ipc"] },
    );
    const relogio = setTimeout(() => {
      r.preso = atual ?? bons[0] ?? guioes[0];
      f.kill("SIGKILL");
      ok();
    }, limite);
    const matar = () => f.kill("SIGKILL");
    const fim = () => {
      clearTimeout(relogio);
      process.off("exit", matar);
      ok();
    };
    process.on("exit", matar); // se a Oficina fechar a meio, um módulo em ciclo não fica a correr sozinho
    f.stderr.on("data", (d) => {
      stderr = (stderr + d).slice(-2000);
    });
    f.on("message", (m) => {
      if (m?.comeca) atual = m.comeca;
      else if (m?.fim) acabou = true;
      else if (m?.motor) {
        acabou = true;
        r.avisos.push("não li os módulos do projeto, porque o motor dele não abriu: " + m.motor);
      } else if (m?.guiao) {
        atual = null;
        r.guioes.set(
          m.guiao,
          m.erro
            ? { erro: m.erro, grave: !!m.grave }
            : {
                props: Object.fromEntries(Object.entries(m.props ?? {}).filter(([, e]) => boa(e))),
                sinais: m.sinais ?? [],
                metodos: m.metodos ?? [],
                precarregar: m.precarregar ?? [],
              },
        );
      } else if (m?.modulo) {
        atual = null;
        for (const t of Array.isArray(m.tipos) ? m.tipos : [])
          r.tipos.push({
            ...t,
            props: Object.fromEntries(Object.entries(t.props ?? {}).filter(([, e]) => boa(e))),
          });
        if (m.erro) r.avisos.push(`o módulo ${m.modulo} falhou: ${m.erro}`);
      }
    });
    f.on("error", (e) => {
      acabou = true;
      r.avisos.push("não consegui ler os módulos do projeto: " + e.message);
      fim();
    });
    // código 13: o Node viu que o «await» do módulo nunca vai chegar
    f.on("close", (c) => {
      if (c === 13) r.preso = atual;
      fim();
    });
  });
  if (r.preso)
    r.avisos.push(
      `${guioes.includes(r.preso) ? "o guião" : "o módulo"} ${r.preso} nunca acaba de carregar, e parei-o (limite: ${limite / 1000} s). Procura um ciclo sem fim ou um «await» que nunca chega`,
    );
  else if (!acabou)
    r.avisos.push(
      `a leitura dos módulos do projeto parou a meio${atual ? `, em ${atual}` : ""}${
        stderr.trim()
          ? ": " +
            stderr
              .trim()
              .split("\n")
              .find((l) => /Error|Warning/.test(l))
              ?.trim()
              .slice(0, 300)
          : ""
      }`,
    );
  return r;
}
