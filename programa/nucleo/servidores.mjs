// O servidor de um projeto (multijogador, por exemplo): o editor arranca-o, mostra os registos e para-o. Diz-se no projeto.json:
//   "servidor": "servidor/jogo.mjs"
//   "servidor": { "ficheiro": "servidor/jogo.mjs", "argumentos": ["--porta", "{porta}"] }      {porta}: uma livre, escolhida na altura
//   "servidor": { "ficheiro": "servidor/jogo.mjs", "porta": 8770 }                             sempre esta
// Quem serve a sua própria página tem em OFICINA_MOTOR a pasta do motor, porque o projeto não a tem (GUIA.md, «O motor não se copia»).
// A porta vai também em PORT e PORTA. O jogo não precisa de a saber: o que não encontra nos ficheiros, e as ligações WebSocket, vão para o servidor.
// Um servidor corre com os direitos de quem usa o PC. Por isso só arranca depois de uma pessoa o confirmar; se o comando mudar, volta a perguntar-se.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { request } from "node:http";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  MOTOR,
  RAIZ,
  usaMotorDaOficina,
} from "../../motores/GameEngine/ferramentas/partilhado.mjs";
import { CASA } from "./caminhos.mjs";
import * as P from "./projetos.mjs";

const ACEITES = join(CASA, "servidores.json");
const aceites = () => {
  try {
    return JSON.parse(readFileSync(ACEITES, "utf8"));
  } catch {
    return {};
  }
};
const livre = (porta = 0) =>
  new Promise((ok, mal) => {
    const s = createServer();
    s.once("error", mal);
    s.listen(porta, "127.0.0.1", () => {
      const n = s.address().port;
      s.close(() => ok(n));
    });
  });
const responde = (porta) =>
  new Promise((ok) => {
    const s = connect(porta, "127.0.0.1", () => {
      s.destroy();
      ok(true);
    });
    s.on("error", () => ok(false));
  });

/** O que o projeto diz do seu servidor, ou null. */
export function configDe(p) {
  const f = join(p.pasta, "projeto.json");
  if (!existsSync(f)) return null;
  let s;
  try {
    s = JSON.parse(readFileSync(f, "utf8")).servidor;
  } catch (e) {
    throw new P.Erro("projeto.json tem um erro: " + e.message);
  }
  if (!s) return null;
  if (typeof s === "string") s = { ficheiro: s };
  const { ficheiro, argumentos = [], porta = null } = s;
  if (typeof ficheiro !== "string" || !/\.(mjs|cjs|js)$/.test(ficheiro))
    throw new P.Erro("projeto.json: em «servidor», o ficheiro tem de ser .mjs, .cjs ou .js");
  if (!Array.isArray(argumentos) || argumentos.some((a) => typeof a !== "string"))
    throw new P.Erro("projeto.json: em «servidor», os argumentos são uma lista de textos");
  if (porta !== null && !(Number.isInteger(porta) && porta > 1023 && porta < 65536))
    throw new P.Erro("projeto.json: em «servidor», a porta é um número de 1024 a 65535");
  if (!existsSync(P.dentro(p, ficheiro)))
    throw new P.Erro("projeto.json: não existe o servidor " + ficheiro, 404);
  return { ficheiro, argumentos, porta };
}

/** Num projeto sem motor/, o que o servidor importa de lá vem do motor da Oficina. @param {{ pasta: string }} p */
const ligarAoMotor = (p) =>
  usaMotorDaOficina(p.pasta)
    ? ["--import", pathToFileURL(join(RAIZ, "ferramentas", "ligar-ao-motor.mjs")).href]
    : [];

export function servidoresDeProjetos({ trabalho }) {
  const vivos = new Map();
  const aArrancar = new Map(); // id -> { t, porta }
  const assinatura = (p, c) => JSON.stringify([p.pasta, c.ficheiro, c.argumentos, c.porta]);
  const aceite = (p, c) => aceites()[p.id] === assinatura(p, c);
  const estado = (p) => {
    const c = configDe(p);
    const v = vivos.get(p.id);
    return (
      c && {
        ...c,
        comando: ["node", c.ficheiro, ...c.argumentos].join(" "),
        aceite: aceite(p, c),
        corre: !!v,
        naPorta: v?.porta ?? null,
        trabalho: v?.t.id ?? null,
      }
    );
  };

  async function arrancar(p, confirmado) {
    const c = configDe(p);
    if (!c)
      throw new P.Erro(
        "este projeto não tem servidor: diz qual é no campo «servidor» do projeto.json",
      );
    if (vivos.has(p.id)) return estado(p);
    if (!aceite(p, c)) {
      if (confirmado !== true)
        throw new P.Erro(
          "o servidor deste projeto nunca foi confirmado: arranca-o uma vez no editor",
          428,
        );
      writeFileSync(ACEITES, JSON.stringify({ ...aceites(), [p.id]: assinatura(p, c) }, null, 2));
    }
    const acaso = c.porta === null || c.argumentos.some((a) => a.includes("{porta}"));
    const porta = await livre(acaso ? 0 : c.porta).catch(() => {
      throw new P.Erro(
        `a porta ${c.porta} já está ocupada por outro programa. Fecha-o, ou põe "{porta}" nos argumentos do servidor`,
        409,
      );
    });
    const t = trabalho(
      p,
      "Servidor do projeto",
      process.execPath,
      [
        ...ligarAoMotor(p),
        P.dentro(p, c.ficheiro),
        ...c.argumentos.map((a) => a.replaceAll("{porta}", porta)),
      ],
      {
        cwd: p.pasta,
        env: { ...process.env, PORT: String(porta), PORTA: String(porta), OFICINA_MOTOR: MOTOR },
      },
    );
    const v = { t, porta };
    vivos.set(p.id, v);
    t.acabou.then(() => {
      if (vivos.get(p.id) === v) vivos.delete(p.id);
    });
    for (let i = 0; i < 150; i++) {
      if (t.fim)
        throw new P.Erro(
          "o servidor parou ao arrancar: " + (t.registo.slice(-3).join(" ") || "sem mensagens"),
          500,
        );
      if (await responde(porta)) return estado(p);
      await new Promise((ok) => setTimeout(ok, 100));
    }
    t.parar();
    throw new P.Erro(
      `o servidor não abriu a porta ${porta} em 15 s. Ele tem de escutar na porta de PORT${acaso ? " ou de {porta}" : ""}, em 127.0.0.1`,
      500,
    );
  }
  const parar = async (id) => {
    const v = vivos.get(id);
    if (!v) return false;
    v.t.parar();
    await v.t.acabou;
    return true;
  };

  // o servidor só conhece o endereço dele: recebe os pedidos como se fossem feitos diretamente
  const cabecalhos = (h, porta) => {
    const r = { ...h, host: "127.0.0.1:" + porta };
    if (r.origin) r.origin = "http://127.0.0.1:" + porta;
    delete r.referer;
    delete r.cookie;
    return r;
  };
  return {
    estado,
    parar,
    portaDe: (id) => vivos.get(id)?.porta ?? null,
    /** Dois pedidos ao mesmo tempo dão um só servidor. */
    arrancar(p, confirmado) {
      if (!aArrancar.has(p.id))
        aArrancar.set(
          p.id,
          arrancar(p, confirmado).finally(() => aArrancar.delete(p.id)),
        );
      return aArrancar.get(p.id);
    },
    pararTodos() {
      for (const v of vivos.values()) v.t.parar();
    },
    /** Passa um pedido ao servidor do projeto. */
    passar(id, req, res, caminho) {
      const porta = vivos.get(id).porta;
      const q = request(
        {
          host: "127.0.0.1",
          port: porta,
          method: req.method,
          path: caminho,
          headers: cabecalhos(req.headers, porta),
        },
        (r) => {
          res.writeHead(r.statusCode, r.headers);
          r.pipe(res);
        },
      );
      q.on("error", (e) => {
        if (!res.headersSent) {
          res.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("o servidor do projeto não respondeu: " + e.message);
        } else res.destroy();
      });
      res.on("close", () => q.destroy());
      req.pipe(q);
    },
    /** Passa uma ligação WebSocket. */
    passarLigacao(id, req, tomada, cabeca, caminho) {
      const porta = vivos.get(id)?.porta;
      if (!porta) return void tomada.destroy();
      const s = connect(porta, "127.0.0.1", () => {
        s.write(
          `GET ${caminho} HTTP/1.1\r\n${Object.entries(cabecalhos(req.headers, porta))
            .map(([k, v]) => `${k}: ${v}`)
            .join("\r\n")}\r\n\r\n`,
        );
        if (cabeca.length) s.write(cabeca);
        s.pipe(tomada);
        tomada.pipe(s);
      });
      for (const [a, b] of [
        [s, tomada],
        [tomada, s],
      ]) {
        a.on("error", () => b.destroy());
        a.on("close", () => b.destroy());
      }
    },
  };
}
