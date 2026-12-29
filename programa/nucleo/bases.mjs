// AppBridge.db() em «Correr»: SQLite a sério, com o mesmo contrato das apps compiladas, sem compilar.
// Cada projeto tem as suas bases em CASA/bases/<id>/<lugar>/. O lugar separa quem não deve ver os dados do outro:
//   p  o editor e o navegador, os mesmos dados nos dois
//   q  o segundo jogador
//   t  o telemóvel
//   ia os testes e as IA, num browser sem janela: em memória, para nunca mexerem nos dados de quem usa a app
import { fork } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { CASA, NUCLEO } from "./caminhos.mjs";
import { Erro } from "./projetos.mjs";

const FILHO = join(NUCLEO, "bases-filho.mjs");
/** Os testes baixam-no, para não esperarem por ele. */
const DEMORA_MAXIMA = Number(process.env.OFICINA_SQL_LIMITE) || 15000;
/** Quanto tempo sem uso até se largar a base em memória dos testes. */
const DESCANSO_DOS_TESTES = 60000;

const pastaDoProjeto = (id) => join(CASA, "bases", id);

/**
 * O que falta no app.json para a app compilada ter SQLite. O texto é o que ela daria.
 * @param {{ pasta: string }} projeto
 */
function semPermissao(projeto) {
  const { permissions = [] } = JSON.parse(readFileSync(join(projeto.pasta, "app.json"), "utf8"));
  return !permissions.some((permissao) => permissao === "sqlite" || permissao === "sync");
}

/** Fala com um processo de bases de dados, e arranca-o quando é preciso. */
class Processo {
  /** @param {string} pasta A pasta das bases, ou :memory: */
  constructor(pasta) {
    this.pasta = pasta;
    this.filho = null;
    this.numero = 0;
    /** @type {Map<number, { responder: (resposta: object) => void, relogio: NodeJS.Timeout }>} */
    this.pedidos = new Map();
    this.descanso = null;
  }

  arrancar() {
    if (this.filho) return;
    if (this.pasta !== ":memory:") mkdirSync(this.pasta, { recursive: true });
    const filho = fork(FILHO, [this.pasta], {
      execArgv: ["--no-warnings"],
      stdio: ["ignore", "ignore", "inherit", "ipc"],
      windowsHide: true,
    });
    filho.on("message", ({ numero, resposta }) => this.acabar(numero, resposta));
    filho.on("error", () => this.cair(filho, "a base de dados não arrancou"));
    filho.on("exit", () => this.cair(filho, "a base de dados parou a meio"));
    this.filho = filho;
  }

  /** @param {number} numero @param {object} resposta */
  acabar(numero, resposta) {
    const pedido = this.pedidos.get(numero);
    if (!pedido) return;
    clearTimeout(pedido.relogio);
    this.pedidos.delete(numero);
    pedido.responder(resposta);
  }

  /** O processo morreu: quem estava à espera fica a saber, e o pedido seguinte arranca outro. */
  cair(filho, porque) {
    if (this.filho !== filho) return;
    this.filho = null;
    for (const numero of [...this.pedidos.keys()]) this.acabar(numero, { error: porque });
  }

  /** @param {{ nome: string, sql: string, parametros: unknown[] }} pedido @returns {Promise<object>} */
  pedir(pedido) {
    this.arrancar();
    if (this.pasta === ":memory:") {
      clearTimeout(this.descanso);
      this.descanso = setTimeout(() => this.parar(), DESCANSO_DOS_TESTES);
      this.descanso.unref();
    }
    const { filho } = this;
    const numero = ++this.numero;
    return new Promise((responder) => {
      const relogio = setTimeout(() => {
        this.cair(
          filho,
          `a consulta demorou mais de ${DEMORA_MAXIMA / 1000} s e foi parada: ${pedido.sql.slice(0, 200)}`,
        );
        filho.kill("SIGKILL");
      }, DEMORA_MAXIMA);
      this.pedidos.set(numero, { responder, relogio });
      filho.send({ numero, ...pedido }, (erro) => erro && this.cair(filho, erro.message));
    });
  }

  /** Fecha as bases em ordem. @returns {Promise<void>} */
  parar() {
    const { filho } = this;
    clearTimeout(this.descanso);
    if (!filho) return Promise.resolve();
    this.cair(filho, "a base de dados foi fechada");
    return new Promise((acabou) => {
      filho.once("exit", () => acabou());
      if (filho.connected) filho.disconnect();
      setTimeout(() => filho.kill("SIGKILL"), 2000).unref();
    });
  }
}

/** As bases de dados de todos os projetos de um servidor da Oficina. */
export function basesDeProjetos() {
  /** @type {Map<string, Processo>} */
  const processos = new Map();
  const processoDe = (id, lugar) => {
    const chave = `${id}/${lugar}`;
    if (!processos.has(chave))
      processos.set(
        chave,
        new Processo(lugar === "ia" ? ":memory:" : join(pastaDoProjeto(id), lugar)),
      );
    return processos.get(chave);
  };

  return {
    /**
     * O que a página de um projeto pede.
     * @param {{ id: string, pasta: string }} projeto
     * @param {"p" | "q" | "t" | "ia"} lugar
     * @param {{ nome: string, sql: string, parametros: unknown[] }} pedido
     */
    async pedir(projeto, lugar, pedido) {
      const { nome, sql, parametros } = pedido ?? {};
      if (typeof nome !== "string" || typeof sql !== "string" || !Array.isArray(parametros))
        throw new Erro("pedido inválido à base de dados");
      if (semPermissao(projeto))
        return { error: 'SQLite não incluído: acrescente "sqlite" às permissões no app.json' };
      return processoDe(projeto.id, lugar).pedir({ nome, sql, parametros });
    },

    /** As bases que a app criou no editor e no navegador, com as tabelas. @param {string} id */
    async estado(id) {
      const pasta = join(pastaDoProjeto(id), "p");
      if (!existsSync(pasta)) return [];
      const nomes = readdirSync(pasta)
        .map((ficheiro) => ficheiro.match(/^ab_(.+)\.db$/)?.[1])
        .filter(Boolean);
      const perguntar = (nome, sql) =>
        processoDe(id, "p").pedir({ nome, sql, parametros: [] });
      return Promise.all(
        nomes.map(async (nome) => {
          const { rows = [], error } = await perguntar(
            nome,
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY name",
          );
          const tabelas = [];
          for (const { name } of rows) {
            const aspas = `"${name.replaceAll('"', '""')}"`;
            const contagem = await perguntar(nome, `SELECT count(*) AS quantas FROM ${aspas}`);
            tabelas.push({ nome: name, linhas: contagem.rows?.[0].quantas ?? null });
          }
          const tamanho = statSync(join(pasta, `ab_${nome}.db`)).size;
          return { nome, tamanho, tabelas, erro: error ?? null };
        }),
      );
    },

    /** Começar com as bases vazias. As de agora ficam ao lado, numa pasta com a data. @param {string} id */
    async doZero(id) {
      const pasta = join(pastaDoProjeto(id), "p");
      await processos.get(`${id}/p`)?.parar();
      if (existsSync(pasta)) renameSync(pasta, join(pastaDoProjeto(id), `antes-${Date.now()}`));
    },

    /** @returns {Promise<unknown>} */
    pararTodas: () => Promise.all([...processos.values()].map((processo) => processo.parar())),
  };
}
